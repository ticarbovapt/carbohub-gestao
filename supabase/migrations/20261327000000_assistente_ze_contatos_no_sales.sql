-- ═════════════════════════════════════════════════════════════════════════════
-- Assistente do CarboZé (o Zé) — os contatos COMERCIAIS viram card no Carbo Sales
-- (29/12/2026)
--
-- Pedido do dono do processo: quem escolhe "Quero ser parceiro" no Zé ouve "o
-- nosso time comercial entrará em contato", e o contato tem de estar no Sales
-- para o vendedor chamar. A compra de 500 mL e de 1 L (fora do site) promete a
-- mesma coisa e vai para a mesma fila. O SAC entra na 20261328.
--
-- ── O que muda ──────────────────────────────────────────────────────────────
--   f16   funil novo em `crm_sales_leads`: "Assistente · Contatos", com as
--         MESMAS etapas do Inbound (f11). Aparece só no Sales, em
--         /assistente/contatos — não entra em Funis nem no "Todos".
--   carbo_assistente_envios          um registro por conversa enviada (o que o
--                                    chat mandou, e em que card virou).
--   carbo_assistente_lead(...)   grava o envio e cria o card. Só a edge
--                                    function `ze-chat-lead` chama.
--   carbo_assistente_lead_pegar(id)  o vendedor assume o card da fila.
--
-- ── Quem vê ─────────────────────────────────────────────────────────────────
-- O card nasce SEM DONO: todo mundo que tem o Carbo Sales vê a fila. Assumido,
-- vale a regra de sempre (o dono e o gestor). As policies são NOVAS e somam às
-- que existem: nenhuma das antigas é reescrita.
--   · mover um card sem dono já o assume (gatilho), para dois vendedores não
--     chamarem a mesma pessoa. O gestor move sem virar dono.
--
-- ⚠️ `created_by` é nulo: quem criou foi o chat. `source = 'assistente_ze'`.
-- ⚠️ A mesma pessoa que preenche de novo (mesmo WhatsApp) com o card ainda
--    aberto NÃO ganha card novo: vira uma nota no card que já existe.
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── O funil f16 ─────────────────────────────────────────────────────────────
set local lock_timeout = '5s';
alter table public.crm_sales_leads drop constraint if exists crm_sales_leads_funnel_type_check;
alter table public.crm_sales_leads
  add constraint crm_sales_leads_funnel_type_check
  check (funnel_type in ('f1','f2','f3','f4','f5','f6','f7','f8','f9','f10','f11','f12','f13','f14','f15','f16'));

-- A origem também tem lista fechada (20260802): sem isto o card do chat seria recusado.
alter table public.crm_sales_leads drop constraint if exists crm_sales_leads_source_ck;
alter table public.crm_sales_leads
  add constraint crm_sales_leads_source_ck check (source is null or source in (
    'prospeccao_ativa','indicacao','evento','followup_base',
    'meta_ads','google_ads','tiktok_ads','ml_ads','shopee_ads','linkedin_ads',
    'landing_page','whatsapp','formulario','google_merchant','organico','bling',
    'assistente_ze','outro'));

-- Os prazos por etapa nascem iguais aos do Inbound; o gestor os edita à parte.
insert into public.crm_stage_sla (funnel_type, stage, prazo_dias)
select 'f16', stage, prazo_dias from public.crm_stage_sla where funnel_type = 'f11'
on conflict (funnel_type, stage) do nothing;

-- A busca por WhatsApp do card aberto (a mesma pessoa voltando).
create index if not exists crm_sales_leads_f16_fone_idx
  on public.crm_sales_leads (public.carbo_fone_chave(contact_whatsapp))
  where funnel_type = 'f16' and deleted_at is null;


-- ── O que o chat enviou ─────────────────────────────────────────────────────
create table if not exists public.carbo_assistente_envios (
  -- O id nasce no navegador, um por conversa: reenviar não duplica.
  conversa    uuid not null,
  -- O caminho do chat. Caminho novo entra aqui e na função dele.
  caminho     text not null check (caminho in ('parceiro','litragem')),
  lead_id     uuid references public.crm_sales_leads(id) on delete set null,
  dados       jsonb not null default '{}'::jsonb,
  pagina      text,
  -- Resumo irreversível de quem chamou (para o freio). Nunca o IP.
  origem      text,
  recebido_em timestamptz not null default now(),
  primary key (conversa, caminho)
);
create index if not exists carbo_assistente_envios_origem_idx
  on public.carbo_assistente_envios (origem, recebido_em desc) where origem is not null;
create index if not exists carbo_assistente_envios_lead_idx
  on public.carbo_assistente_envios (lead_id) where lead_id is not null;

-- Nome e telefone de cliente: sem policy nenhuma. Só o servidor alcança.
alter table public.carbo_assistente_envios enable row level security;
revoke all on public.carbo_assistente_envios from anon, authenticated;
grant all on public.carbo_assistente_envios to service_role;
comment on table public.carbo_assistente_envios is
  'Assistente do CarboZé: um registro por conversa enviada, com o card que ela virou. Gravada só pela edge function ze-chat-lead.';


-- ── Gravar (só a edge function chama) ───────────────────────────────────────
-- Devolve {ok: true} ou {ok: false, motivo} quando o freio recusa. A recusa do
-- freio NÃO é erro: a função responde 429 e o chat diz que não conseguiu enviar.
create or replace function public.carbo_assistente_lead(
  p_caminho  text,
  p_conversa uuid,
  p_nome     text,
  p_cidade   text,
  p_uf       text,
  p_telefone text,
  -- O que a pessoa quer ("Quer ser parceiro", "Quer comprar o CarboZé de 1 L").
  p_interesse text,
  p_perfil   text,
  p_segmento text,
  p_dados    jsonb,
  p_pagina   text,
  p_origem   text
)
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare
  v_chave text := public.carbo_fone_chave(p_telefone);
  v_lead  uuid;
  v_novo  boolean := false;
  v_n     integer;
  v_nota  text;
begin
  if p_conversa is null or p_caminho not in ('parceiro', 'litragem') or p_caminho is null
     or coalesce(btrim(p_nome), '') = '' or coalesce(btrim(p_interesse), '') = '' or v_chave is null then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;

  -- Uma por vez para o mesmo telefone: dois cliques não criam dois cards.
  perform pg_advisory_xact_lock(hashtextextended('carbo_assistente_lead:' || v_chave, 0));

  -- O mesmo envio de novo (o chat tentou outra vez porque a rede caiu): já está guardado.
  if exists (select 1 from public.carbo_assistente_envios
              where conversa = p_conversa and caminho = p_caminho) then
    return jsonb_build_object('ok', true, 'repetido', true);
  end if;

  if p_origem is not null then
    select count(*) into v_n from public.carbo_assistente_envios e
     where e.origem = p_origem and e.recebido_em > now() - interval '1 hour';
    if v_n >= 100 then
      return jsonb_build_object('ok', false, 'motivo', 'limite_da_origem');
    end if;
  end if;

  v_nota := concat_ws(E'\n',
    p_interesse || '.',
    'Perfil: ' || nullif(btrim(p_perfil), ''),
    'Cidade: ' || nullif(btrim(concat_ws('/', nullif(btrim(p_cidade), ''), nullif(btrim(p_uf), ''))), ''),
    'WhatsApp: ' || p_telefone);

  select l.id into v_lead
    from public.crm_sales_leads l
   where l.funnel_type = 'f16'
     and l.deleted_at is null
     and l.stage not in ('ganho', 'perdido')
     and public.carbo_fone_chave(l.contact_whatsapp) = v_chave
   order by l.created_at desc
   limit 1;

  if v_lead is null then
    insert into public.crm_sales_leads
      (funnel_type, stage, lead_segment, contact_name, contact_phone, contact_whatsapp,
       city, state, source, temperature, notes, custom_fields, created_by, assigned_to)
    values
      ('f16', 'novo', coalesce(nullif(p_segmento, ''), 'a_definir'), btrim(p_nome), p_telefone, p_telefone,
       nullif(btrim(p_cidade), ''), nullif(btrim(p_uf), ''), 'assistente_ze', 'morno', v_nota,
       jsonb_build_object('assistente', jsonb_build_object('caminho', p_caminho, 'interesse', p_interesse, 'perfil', p_perfil, 'conversa', p_conversa)),
       null, null)
    returning id into v_lead;
    v_novo := true;
  end if;

  insert into public.carbo_assistente_envios (conversa, caminho, lead_id, dados, pagina, origem)
  values (p_conversa, p_caminho, v_lead, coalesce(p_dados, '{}'::jsonb), p_pagina, p_origem);

  -- A linha do tempo é um extra: se ela falhar, o contato continua gravado.
  begin
    insert into public.crm_sales_lead_activities
      (lead_id, activity_type, body, status, done_at, created_by, created_by_name)
    values
      -- Tudo no corpo: a linha do tempo mostra o assunto OU o corpo.
      (v_lead, 'note',
       concat_ws(E'\n', case when v_novo then null else 'Preencheu de novo no assistente.' end,
                 'Nome: ' || btrim(p_nome), v_nota),
       'done', now(), null, 'Assistente Zé');
  exception when others then
    raise warning '[carbo_assistente_lead] linha do tempo não gravada: %', sqlerrm;
  end;

  return jsonb_build_object('ok', true, 'novo', v_novo);
end $$;

-- Função nova nasce aberta a anon — fecha aqui. Só o servidor grava.
revoke all on function public.carbo_assistente_lead(text, uuid, text, text, text, text, text, text, text, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function public.carbo_assistente_lead(text, uuid, text, text, text, text, text, text, text, jsonb, text, text)
  to service_role;


-- ── A fila: card do assistente sem dono, visível a quem tem o Sales ─────────
-- PERMISSIVAS: somam (OR) às policies que já existem.
drop policy if exists crm_sales_leads_assistente_fila_le on public.crm_sales_leads;
create policy crm_sales_leads_assistente_fila_le on public.crm_sales_leads
  for select to authenticated using (
    funnel_type = 'f16' and assigned_to is null and deleted_at is null
    and (select public.carbo_tem_app(array['carbo_crm'])));

drop policy if exists crm_sales_leads_assistente_fila_altera on public.crm_sales_leads;
create policy crm_sales_leads_assistente_fila_altera on public.crm_sales_leads
  for update to authenticated using (
    funnel_type = 'f16' and assigned_to is null and deleted_at is null
    and (select public.carbo_tem_app(array['carbo_crm'])));

drop policy if exists crm_sales_lead_act_assistente_fila_le on public.crm_sales_lead_activities;
create policy crm_sales_lead_act_assistente_fila_le on public.crm_sales_lead_activities
  for select to authenticated using (
    (select public.carbo_tem_app(array['carbo_crm']))
    and exists (select 1 from public.crm_sales_leads l
                 where l.id = lead_id and l.funnel_type = 'f16'
                   and l.assigned_to is null and l.deleted_at is null));

-- A mesma regra para quem lê por função (o link do card). Nunca devolve NULL:
-- NULL num `if not (...)` libera (ver 20261093).
create or replace function public.carbo_assistente_na_fila(p_lead uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(public.carbo_tem_app(array['carbo_crm']), false)
     and exists (select 1 from public.crm_sales_leads l
                  where l.id = p_lead and l.funnel_type = 'f16'
                    and l.assigned_to is null and l.deleted_at is null);
$$;
revoke all on function public.carbo_assistente_na_fila(uuid) from public, anon;
grant execute on function public.carbo_assistente_na_fila(uuid) to authenticated, service_role;

-- `crm_lead_detalhe` (abre o card pelo link) passa a conhecer a fila. Troca no
-- texto VIVO, exigindo UMA ocorrência. A regra pode estar na função ou no núcleo
-- dela: a camada de acesso por app (20261209) renomeia a original para
-- `<nome>__nucleo` e põe uma casca no lugar. ⚠️ Não aborta: se não bater, avisa no
-- log e segue — o card da fila continua abrindo pelo quadro, só o link falha.
do $$
declare
  r record; d text; n int; v_feito text := null;
begin
  for r in
    select p.oid, p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('crm_lead_detalhe', 'crm_lead_detalhe__nucleo')
       and pg_get_function_identity_arguments(p.oid) = 'p_lead uuid'
  loop
    d := pg_get_functiondef(r.oid);
    if position('carbo_assistente_na_fila' in d) > 0 then
      v_feito := 'já conhecia (' || r.proname || ')';
      continue;
    end if;
    n := (select count(*) from regexp_matches(d, 'public\.crm_is_gestor\(\)', 'g'));
    if n = 1 then
      execute replace(d, 'public.crm_is_gestor()',
                         '(public.crm_is_gestor() or public.carbo_assistente_na_fila(p_lead))');
      v_feito := 'trocada (' || r.proname || ')';
    end if;
  end loop;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261327', 'crm_lead_detalhe conhece a fila do assistente', v_feito is not null,
          coalesce(v_feito, 'não achei a guarda com UMA chamada de crm_is_gestor()'));
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261327', 'crm_lead_detalhe conhece a fila do assistente', false, sqlerrm);
end $$;


-- ── Assumir ─────────────────────────────────────────────────────────────────
create or replace function public.carbo_assistente_lead_pegar(p_lead uuid)
returns void
language plpgsql volatile security definer
set search_path = public
as $$
declare v_eu uuid := auth.uid();
begin
  perform public.carbo_exige_app(array['carbo_crm']);
  if v_eu is null then
    raise exception 'Sem usuário.' using errcode = '42501';
  end if;

  -- Quem chegar em segundo não sobrescreve: a condição está no próprio UPDATE.
  update public.crm_sales_leads
     set assigned_to = v_eu
   where id = p_lead and funnel_type = 'f16' and assigned_to is null and deleted_at is null;
  if not found then
    raise exception 'Este card já tem responsável ou saiu da fila.';
  end if;

  insert into public.crm_sales_lead_activities
    (lead_id, activity_type, subject, status, done_at, created_by, created_by_name)
  values (p_lead, 'note', 'Card assumido', 'done', now(), v_eu,
          (select coalesce(p.full_name, p.username) from public.profiles p where p.id = v_eu));
end $$;
revoke all on function public.carbo_assistente_lead_pegar(uuid) from public, anon;
grant execute on function public.carbo_assistente_lead_pegar(uuid) to authenticated, service_role;

-- Mover o card da fila também assume. O gestor organiza sem virar dono.
create or replace function public.carbo_assistente_mover_assume()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not coalesce(public.crm_is_gestor(), false) then
    new.assigned_to := auth.uid();
  end if;
  return new;
end $$;
revoke all on function public.carbo_assistente_mover_assume() from public, anon, authenticated;

drop trigger if exists crm_sales_leads_assistente_mover_assume on public.crm_sales_leads;
create trigger crm_sales_leads_assistente_mover_assume
  before update of stage on public.crm_sales_leads
  for each row
  when (new.funnel_type = 'f16' and old.assigned_to is null and new.assigned_to is null
        and new.stage is distinct from old.stage)
  execute function public.carbo_assistente_mover_assume();


-- ── O mapa de uso (segurança) sabe que o Sales usa a função nova ────────────
do $$
begin
  insert into public.carbo_seg_uso(app, nome) values
    ('crm', 'carbo_assistente_lead_pegar'),
    ('crm', 'carbo_assistente_na_fila')
  on conflict do nothing;
  perform public.carbo_seg_calcular();
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261327', 'mapa de uso do assistente no Sales', true, 'registrado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261327', 'mapa de uso do assistente no Sales', false, sqlerrm);
end $$;

notify pgrst, 'reload schema';
