-- ═══════════════════════════════════════════════════════════════════════════
-- Quarto número da Cloud API: "Grupo Carbo" (+55 11 4000-2112), descarbonização
-- (29/11/2026). E a primeira vez que um número mora em OUTRA conta (WABA).
--
--   973490422516674  Grupo Carbo  WABA 865968932866347 (conta "Carboflix")
--   os outros três   CarboZé      WABA 1777955220017913
--
-- Mesmo app, mesmo token e mesmo webhook: a WABA nova foi compartilhada com o
-- portfólio Carbozé e o app já está inscrito nela. Muda o phone_number_id e a
-- CONTA — e a conta é o que importa para os modelos (templates):
--
-- ⚠️ MODELO PERTENCE À CONTA. Os 11 da Carboflix (confirm, pos, promo1…) só
-- saem pelo 973490422516674; os da CarboZé (pedido_*, carboze_recompra_*,
-- carrinho_lembrete_*, retomada_atendimento) só pelos outros três. Mandar pela
-- conta errada a Meta recusa com "template não encontrado" — e, na fila, isso
-- viraria `falhou` para sempre. Por isso a relação mora no BANCO:
--
--   carbo_wa_numeros.waba_id     a conta de cada número
--   carbo_wa_modelos_meta        o catálogo: que modelo existe em que conta
--   carbo_wa_modelo_cabe(n, m)   nulo = pode; texto = por que não
--
-- O envio (fila, teste e "retomar atendimento") pergunta a ela ANTES de chamar
-- a Meta. O catálogo nasce com os 11 da Carboflix e com o que o sistema já usa
-- da CarboZé, e é relido da Meta por `whatsapp-meta?modelos=1`.
--
-- ⚠️ Conta cujo catálogo está VAZIO não é julgada (não há como saber o que ela
-- tem); conta com catálogo é ESTRITA: modelo fora dele não sai por ela.
-- ⚠️ O webhook não muda: ele já separa por `metadata.phone_number_id`, e o
-- número novo ganha caixa própria em Conversas por estar ativo no cadastro.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. A conta (WABA) de cada número ──────────────────────────────────────────
alter table public.carbo_wa_numeros
  add column if not exists waba_id text;

update public.carbo_wa_numeros
   set waba_id = '1777955220017913'
 where waba_id is null;

comment on column public.carbo_wa_numeros.waba_id is
  'A conta do WhatsApp Business (WABA) do numero. Modelo (template) pertence a conta: so sai por numero da MESMA conta (carbo_wa_modelo_cabe). Desde 29/11/2026 sao duas: 1777955220017913 (CarboZé) e 865968932866347 (Carboflix, o Grupo Carbo).';

-- A função nova no CHECK (refeito a partir do BANCO; nada deixa de caber).
do $$
declare r record;
begin
  for r in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.carbo_wa_numeros'::regclass and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ~ 'funcao'
       and pg_get_constraintdef(con.oid) ~ 'carrinho'
  loop
    execute format('alter table public.carbo_wa_numeros drop constraint %I', r.conname);
  end loop;
  alter table public.carbo_wa_numeros
    add constraint carbo_wa_numeros_funcao_check
    check (funcao in ('servico', 'recompra', 'carrinho', 'sac', 'carbovapt', 'descarbonizacao'));
end $$;

comment on column public.carbo_wa_numeros.funcao is
  'servico = o CarboZé: avisos do pedido, recompra e carrinho (desde 26/11/2026 tudo que é automático sai por ele). sac = dúvidas, ajuda e pós-venda. carbovapt = a caixa do CarboVAPT. descarbonizacao = o Grupo Carbo (agendamento, confirmação e pós-atendimento da descarbonização, conta Carboflix). recompra/carrinho = funções antigas, sem número ativo. Quem decide de onde a mensagem automática sai é carbo_msg_templates.numero_id; o rótulo é só para a tela.';

-- ── 2. O número novo ─────────────────────────────────────────────────────────
-- Ativo: ganha caixa em Conversas e a nota dele passa a ser lida. Nenhuma etapa
-- automática aponta para ele — nada sai sozinho por este número.
insert into public.carbo_wa_numeros
  (phone_number_id, rotulo, numero_exibicao, funcao, ativo, registrado, cor, ordem, waba_id)
values
  ('973490422516674', 'Grupo Carbo', '(11) 4000-2112', 'descarbonizacao', true, true, '#0EA5E9', 40, '865968932866347')
on conflict (phone_number_id) do update set
  waba_id = excluded.waba_id,
  numero_exibicao = coalesce(public.carbo_wa_numeros.numero_exibicao, excluded.numero_exibicao);

-- ── 3. O catálogo de modelos por conta ───────────────────────────────────────
create table if not exists public.carbo_wa_modelos_meta (
  waba_id          text not null,
  nome             text not null,
  idioma           text not null default 'pt_BR',
  categoria        text,
  status           text,
  meta_template_id text,
  texto            text,           -- o corpo (BODY) aprovado, para o balão da conversa
  tem_variaveis    boolean,
  componentes      jsonb,
  origem           text not null default 'migracao',   -- migracao | meta
  lido_em          timestamptz not null default now(),
  primary key (waba_id, nome, idioma)
);

comment on table public.carbo_wa_modelos_meta is
  'Que modelo (template) existe em que conta (WABA). É a resposta de "este modelo pode sair por este número?" (carbo_wa_modelo_cabe). Relido da Meta por whatsapp-meta?modelos=1 (origem = meta); o webhook de status do modelo o atualiza pela conta do evento.';

alter table public.carbo_wa_modelos_meta enable row level security;
drop policy if exists carbo_wa_modelos_meta_leitura on public.carbo_wa_modelos_meta;
create policy carbo_wa_modelos_meta_leitura on public.carbo_wa_modelos_meta
  for select to authenticated using ((select public.carbo_e_time_interno()));
grant select on public.carbo_wa_modelos_meta to authenticated;

-- Os 11 da Carboflix (todos APPROVED; só hello_world tem cabeçalho e rodapé).
insert into public.carbo_wa_modelos_meta
  (waba_id, nome, idioma, categoria, status, meta_template_id, tem_variaveis)
values
  ('865968932866347', 'confirm',     'pt_BR', 'UTILITY',   'APPROVED', '1648196166519867',  false),
  ('865968932866347', 'confirma',    'pt_BR', 'UTILITY',   'APPROVED', '4292805484321658',  false),
  ('865968932866347', 'confirmar',   'pt_BR', 'UTILITY',   'APPROVED', '3853437288283417',  false),
  ('865968932866347', 'pos',         'pt_BR', 'UTILITY',   'APPROVED', '4465283120372856',  false),
  ('865968932866347', 'hello_world', 'pt_BR', 'UTILITY',   'APPROVED', '895593893380744',   false),
  ('865968932866347', 'pos2',        'pt_BR', 'MARKETING', 'APPROVED', '1462096975464809',  false),
  ('865968932866347', 'promo1',      'pt_BR', 'MARKETING', 'APPROVED', '1457852032379049',  false),
  ('865968932866347', 'promo2',      'pt_BR', 'MARKETING', 'APPROVED', '972543771778121',   false),
  ('865968932866347', 'desistiu',    'pt_BR', 'MARKETING', 'APPROVED', '941138118293180',   false),
  ('865968932866347', 'ola2',        'pt_BR', 'MARKETING', 'APPROVED', '1869523030368572',  false),
  ('865968932866347', 'ola_mkt',     'pt_BR', 'MARKETING', 'APPROVED', '26313105735043091', false)
on conflict (waba_id, nome, idioma) do nothing;

-- O que o sistema JÁ usa da CarboZé (até 29/11 só existia essa conta): as etapas,
-- o "retomar atendimento" e o hello_world do teste de fumaça. Sem isto a conta
-- CarboZé começaria vazia (não julgada) até a primeira leitura da Meta.
insert into public.carbo_wa_modelos_meta (waba_id, nome, idioma, status, texto)
select distinct on (t.meta_template_nome, coalesce(t.meta_idioma, 'pt_BR'))
       '1777955220017913', t.meta_template_nome, coalesce(t.meta_idioma, 'pt_BR'),
       t.meta_status, t.texto
  from public.carbo_msg_templates t
 where t.meta_template_nome is not null and btrim(t.meta_template_nome) <> ''
 order by t.meta_template_nome, coalesce(t.meta_idioma, 'pt_BR'), (t.meta_status = 'APPROVED') desc
on conflict (waba_id, nome, idioma) do nothing;

insert into public.carbo_wa_modelos_meta (waba_id, nome, idioma, status, texto)
select '1777955220017913', m.meta_template_nome, m.meta_idioma, 'APPROVED', m.texto
  from public.carbo_wa_modelos_atendimento m
on conflict (waba_id, nome, idioma) do nothing;

insert into public.carbo_wa_modelos_meta (waba_id, nome, idioma, status)
values ('1777955220017913', 'hello_world', 'en_US', 'APPROVED')
on conflict (waba_id, nome, idioma) do nothing;

-- ── 4. A regra: este modelo pode sair por este número? ───────────────────────
-- Nulo = pode. Texto = por que não (vai para o motivo/erro, como está).
create or replace function public.carbo_wa_modelo_cabe(p_numero_id text, p_nome text)
returns text
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_waba   text;
  v_rotulo text;
  v_status text;
  v_outras text;
begin
  select waba_id, rotulo into v_waba, v_rotulo
    from public.carbo_wa_numeros where phone_number_id = p_numero_id;
  if not found then
    return format('o número %s não está no cadastro de números (carbo_wa_numeros)', p_numero_id);
  end if;
  if v_waba is null then return null; end if;   -- sem conta cadastrada: não há o que julgar

  select m.status into v_status
    from public.carbo_wa_modelos_meta m
   where m.waba_id = v_waba and m.nome = p_nome
   order by (m.status = 'APPROVED') desc nulls last
   limit 1;
  if found then
    if coalesce(v_status, '') <> 'APPROVED' then
      return format('o modelo %s está %s na conta %s', p_nome, coalesce(v_status, 'sem status'), v_waba);
    end if;
    return null;
  end if;

  select string_agg(distinct m.waba_id, ', ') into v_outras
    from public.carbo_wa_modelos_meta m
   where m.nome = p_nome and m.waba_id <> v_waba;
  if v_outras is not null then
    return format('o modelo %s é da conta %s e o número %s (%s) é da conta %s — modelo só sai por número da conta dele',
                  p_nome, v_outras, v_rotulo, p_numero_id, v_waba);
  end if;

  if exists (select 1 from public.carbo_wa_modelos_meta m where m.waba_id = v_waba) then
    return format('o modelo %s não está no catálogo da conta %s do número %s (%s); se ele foi criado agora, releia os modelos (whatsapp-meta?modelos=1)',
                  p_nome, v_waba, v_rotulo, p_numero_id);
  end if;
  return null;   -- conta ainda não lida: não julga
end $$;

revoke all on function public.carbo_wa_modelo_cabe(text, text) from public, anon;
grant execute on function public.carbo_wa_modelo_cabe(text, text) to authenticated, service_role;

-- ── 5. Status de modelo vindo do webhook: pela CONTA do evento ──────────────
-- O `hello_world` existe nas duas contas; atualizar por nome só mudaria o da
-- conta errada. O evento traz a conta em `entry.id`.
create or replace function public.carbo_wa_modelo_status(
  p_waba text, p_nome text, p_status text, p_motivo text
) returns int
language plpgsql security definer
set search_path = public
as $$
declare v_n int := 0;
begin
  update public.carbo_wa_modelos_meta
     set status = p_status, lido_em = now()
   where waba_id = p_waba and nome = p_nome;

  -- As etapas: só as que saem por número DESTA conta (sem número = serviço,
  -- que é CarboZé).
  update public.carbo_msg_templates t
     set meta_status = p_status, meta_status_em = now(), meta_motivo_recusa = p_motivo
   where t.meta_template_nome = p_nome
     and coalesce((select n.waba_id from public.carbo_wa_numeros n
                    where n.phone_number_id = coalesce(t.numero_id, '1255756280958635')),
                  '1777955220017913') = p_waba;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.carbo_wa_modelo_status(text, text, text, text) from public, anon, authenticated;
grant execute on function public.carbo_wa_modelo_status(text, text, text, text) to service_role;

-- ── 6. Releitura do catálogo pela Meta (whatsapp-meta?modelos=1) ─────────────
-- Recebe TODOS os modelos de uma conta e substitui o que havia dela. Só quem
-- chama é a edge function (service role), e só depois de ler a conta inteira.
create or replace function public.carbo_wa_modelos_meta_gravar(p_waba text, p_modelos jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare v_ins int; v_del int;
begin
  if p_waba is null or jsonb_typeof(p_modelos) <> 'array' then
    raise exception 'conta e lista de modelos são obrigatórias';
  end if;
  insert into public.carbo_wa_modelos_meta
    (waba_id, nome, idioma, categoria, status, meta_template_id, texto, tem_variaveis, componentes, origem, lido_em)
  select p_waba, m->>'nome', coalesce(m->>'idioma', 'pt_BR'), m->>'categoria', m->>'status',
         m->>'id', m->>'texto', (m->>'tem_variaveis')::boolean, m->'componentes', 'meta', now()
    from jsonb_array_elements(p_modelos) m
   where coalesce(m->>'nome', '') <> ''
  on conflict (waba_id, nome, idioma) do update set
    categoria = excluded.categoria, status = excluded.status,
    meta_template_id = excluded.meta_template_id,
    texto = coalesce(excluded.texto, public.carbo_wa_modelos_meta.texto),
    tem_variaveis = excluded.tem_variaveis, componentes = excluded.componentes,
    origem = 'meta', lido_em = now();
  get diagnostics v_ins = row_count;

  delete from public.carbo_wa_modelos_meta c
   where c.waba_id = p_waba
     and not exists (select 1 from jsonb_array_elements(p_modelos) m
                      where m->>'nome' = c.nome and coalesce(m->>'idioma', 'pt_BR') = c.idioma);
  get diagnostics v_del = row_count;
  return jsonb_build_object('conta', p_waba, 'gravados', v_ins, 'sairam', v_del);
end $$;

revoke all on function public.carbo_wa_modelos_meta_gravar(text, jsonb) from public, anon, authenticated;
grant execute on function public.carbo_wa_modelos_meta_gravar(text, jsonb) to service_role;
