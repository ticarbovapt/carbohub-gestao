-- ═════════════════════════════════════════════════════════════════════════════
-- Assistente do site — o PAGAMENTO pelo Asaas, dentro da conversa
-- (23/12/2026)
--
-- Pedido do dono do processo: o cliente escolhe Pix ou cartão no chat de
-- carbovapt.com, paga no checkout do Asaas sem sair da conversa, o assistente
-- fica sabendo se foi aprovado ou não e segue. Até aqui as duas formas caíam
-- em "o consultor te envia o pagamento".
--
--   carbo_vapt_chat_cobrancas       uma linha por checkout aberto no Asaas
--   carbo_vapt_chat_asaas_eventos   o que o Asaas avisou (log, com faxina)
--
-- Quem escreve: `vapt-chat-cobranca` (cria o checkout e responde ao chat se já
-- pagou) e `asaas-webhook` (o aviso do Asaas). As duas só falam com as funções
-- daqui, todas fechadas a `anon` e `authenticated`.
--
-- ⚠️ O VALOR É DAQUI, nunca do chat: Leve R$ 700, Pesado R$ 1.400, pela
--    categoria do orçamento que a conversa recebeu. O navegador só diz a
--    conversa e a forma (Pix ou cartão).
-- ⚠️ `pago` da conversa só é marcado por `carbo_vapt_chat_pagamento_marcar`,
--    que só as duas edge functions chamam, com o que o ASAAS disse. O evento
--    `pagamento_aprovado` do navegador continua valendo só como
--    `pagamento_informado` (20261311).
-- ⚠️ Pago é final: aviso atrasado de recusa, cancelamento ou expiração não
--    desfaz um pagamento. Estorno é assunto do financeiro, não daqui.
-- ⚠️ Conversa de teste (`teste = true`) não abre checkout: a função devolve
--    `teste` e a edge function não chama o Asaas.
-- ⚠️ Sem `ASAAS_API_KEY` no servidor a edge function responde 503 e o chat cai
--    no caminho de sempre (o consultor envia o pagamento). Publicar isto não
--    liga nada.
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── A etapa "pago" entra no CHECK (tira o antigo pelo conteúdo) ─────────────
do $$
declare r record; v_tirados int := 0;
begin
  for r in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.carbo_vapt_chat_conversas'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%pagamento_informado%'
  loop
    execute format('alter table public.carbo_vapt_chat_conversas drop constraint %I', r.conname);
    v_tirados := v_tirados + 1;
  end loop;

  alter table public.carbo_vapt_chat_conversas
    add constraint carbo_vapt_chat_conversas_etapa_check
    check (etapa in ('inicio', 'contato', 'sem_centro', 'orcamento', 'duvida',
                     'quer_agendar', 'pagamento_escolhido', 'pagamento_aberto',
                     'pagamento_falhou', 'pagamento_informado', 'pago', 'nota_fiscal',
                     'resumo_pronto', 'ficha_iniciada', 'confirmacao', 'ficha'));

  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261315', 'etapa pago no CHECK das conversas do assistente', true,
          format('%s CHECK antigo(s) trocado(s)', v_tirados));
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261315', 'etapa pago no CHECK das conversas do assistente', false, sqlerrm);
end $$;


-- ── As cobranças ────────────────────────────────────────────────────────────
create table if not exists public.carbo_vapt_chat_cobrancas (
  id            uuid primary key default gen_random_uuid(),
  conversa_id   uuid not null references public.carbo_vapt_chat_conversas(id) on delete cascade,
  forma         text not null check (forma in ('Pix', 'Cartão')),
  categoria     text not null,
  valor         numeric(10, 2) not null check (valor > 0),
  status        text not null default 'criando'
                check (status in ('criando', 'aguardando', 'pago', 'recusado', 'cancelado', 'expirado', 'falha')),
  -- O id do checkout no Asaas e o link da página de pagamento.
  checkout_id   text,
  link          text,
  embutir       boolean not null default false,
  expira_em     timestamptz,
  pagamento_id  text,
  erro          text,
  origem        text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  -- A última vez que perguntamos ao Asaas (o chat pergunta de 3 em 3 s; o Asaas, não).
  conferido_em  timestamptz,
  pago_em       timestamptz
);

create unique index if not exists carbo_vapt_chat_cob_checkout_uq
  on public.carbo_vapt_chat_cobrancas (checkout_id) where checkout_id is not null;
create index if not exists carbo_vapt_chat_cob_conversa_idx
  on public.carbo_vapt_chat_cobrancas (conversa_id, criado_em desc);
create index if not exists carbo_vapt_chat_cob_origem_idx
  on public.carbo_vapt_chat_cobrancas (origem, criado_em desc) where origem is not null;

create table if not exists public.carbo_vapt_chat_asaas_eventos (
  -- O id do evento no Asaas: ele entrega "pelo menos uma vez", e é por aqui que a repetição morre.
  id          text primary key,
  evento      text not null,
  payload     jsonb not null default '{}'::jsonb,
  recebido_em timestamptz not null default now()
);
create index if not exists carbo_vapt_chat_asaas_ev_recebido_idx
  on public.carbo_vapt_chat_asaas_eventos (recebido_em);

alter table public.carbo_vapt_chat_cobrancas enable row level security;
alter table public.carbo_vapt_chat_asaas_eventos enable row level security;
revoke all on public.carbo_vapt_chat_cobrancas from anon, authenticated;
revoke all on public.carbo_vapt_chat_asaas_eventos from anon, authenticated;
grant all on public.carbo_vapt_chat_cobrancas to service_role;
grant all on public.carbo_vapt_chat_asaas_eventos to service_role;

comment on table public.carbo_vapt_chat_cobrancas is
  'Assistente do site do CarboVapt: um checkout do Asaas por linha. O valor é calculado aqui; pago só com a confirmação do Asaas.';
comment on table public.carbo_vapt_chat_asaas_eventos is
  'Assistente do site do CarboVapt: avisos recebidos do Asaas, por id de evento. Log, com faxina de 90 dias.';


-- ── Reservar a cobrança (antes de chamar o Asaas) ───────────────────────────
-- Devolve `{ok:false, motivo}` quando não dá, `{ok:true, teste:true}` para o
-- cliente de teste, `{ok:true, reuso:true, …}` quando já há um checkout aberto
-- da mesma forma, ou `{ok:true, id, valor, …}` para criar um novo.
create or replace function public.carbo_vapt_chat_cobranca_reservar(p_conversa uuid, p_forma text, p_origem text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  c       public.carbo_vapt_chat_conversas;
  v_cat   text;
  v_valor numeric(10, 2);
  v_n     integer;
  r       public.carbo_vapt_chat_cobrancas;
  v_id    uuid;
begin
  if p_conversa is null or p_forma is null or p_forma not in ('Pix', 'Cartão') then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;

  select * into c from public.carbo_vapt_chat_conversas where id = p_conversa for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_desconhecida');
  end if;
  if c.teste then
    return jsonb_build_object('ok', true, 'teste', true);
  end if;
  if c.pago then
    return jsonb_build_object('ok', false, 'motivo', 'ja_pago');
  end if;
  if c.telefone is null or c.etapa_ordem < 30 then
    return jsonb_build_object('ok', false, 'motivo', 'sem_orcamento');
  end if;

  -- O preço é da categoria do orçamento. Não há terceiro valor.
  v_cat := c.dados -> 'cliente' ->> 'categoria';
  v_valor := case v_cat when 'Leve' then 700 when 'Pesado' then 1400 end;
  if v_valor is null then
    return jsonb_build_object('ok', false, 'motivo', 'sem_orcamento');
  end if;

  -- Checkout da mesma forma ainda aberto: devolve o mesmo, não abre outro.
  select * into r from public.carbo_vapt_chat_cobrancas x
  where x.conversa_id = p_conversa and x.forma = p_forma and x.status = 'aguardando'
    and x.link is not null and x.expira_em > now() + interval '5 minutes'
  order by x.criado_em desc limit 1;
  if found then
    return jsonb_build_object('ok', true, 'reuso', true, 'id', r.id, 'link', r.link, 'embutir', r.embutir,
                              'valor', r.valor, 'expira_em', r.expira_em);
  end if;

  select count(*) into v_n from public.carbo_vapt_chat_cobrancas x where x.conversa_id = p_conversa;
  if v_n >= 8 then
    return jsonb_build_object('ok', false, 'motivo', 'limite_da_conversa');
  end if;
  if p_origem is not null then
    select count(*) into v_n from public.carbo_vapt_chat_cobrancas x
    where x.origem = p_origem and x.criado_em > now() - interval '1 hour';
    if v_n >= 300 then
      return jsonb_build_object('ok', false, 'motivo', 'limite_da_origem');
    end if;
  end if;

  insert into public.carbo_vapt_chat_cobrancas (conversa_id, forma, categoria, valor, origem)
  values (p_conversa, p_forma, v_cat, v_valor, p_origem)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id, 'valor', v_valor, 'categoria', v_cat,
                            'nome', c.nome, 'telefone', c.telefone);
end $$;


-- ── Concluir a reserva (com o que o Asaas respondeu) ────────────────────────
create or replace function public.carbo_vapt_chat_cobranca_concluir(
  p_id uuid, p_checkout_id text, p_link text, p_expira_em timestamptz, p_embutir boolean, p_erro text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare v_conversa uuid; v_forma text; v_ok boolean := coalesce(p_erro, '') = '' and coalesce(p_link, '') <> '';
begin
  update public.carbo_vapt_chat_cobrancas
     set status = case when v_ok then 'aguardando' else 'falha' end,
         checkout_id = p_checkout_id, link = p_link, expira_em = p_expira_em,
         embutir = coalesce(p_embutir, false), erro = left(p_erro, 500), atualizado_em = now()
   where id = p_id and status = 'criando'
  returning conversa_id, forma into v_conversa, v_forma;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'reserva_desconhecida');
  end if;

  -- A conversa anda para "abriu o pagamento" (ou "link falhou"), sem voltar atrás.
  update public.carbo_vapt_chat_conversas
     set etapa = case when v_ok then 'pagamento_aberto' else 'pagamento_falhou' end,
         etapa_ordem = case when v_ok then 50 else 55 end,
         forma_pagamento = v_forma, atualizado_em = now()
   where id = v_conversa and etapa_ordem < (case when v_ok then 50 else 55 end);

  return jsonb_build_object('ok', v_ok);
end $$;


-- ── O que o Asaas disse ─────────────────────────────────────────────────────
-- `p_estado`: pago | recusado | cancelado | expirado. Acha a cobrança pelo
-- checkout; sem ele, pela conversa (a referência externa do checkout).
create or replace function public.carbo_vapt_chat_pagamento_marcar(
  p_checkout_id text, p_conversa uuid, p_estado text, p_pagamento_id text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare r public.carbo_vapt_chat_cobrancas;
begin
  if p_estado is null or p_estado not in ('pago', 'recusado', 'cancelado', 'expirado') then
    return jsonb_build_object('ok', false, 'motivo', 'estado_desconhecido');
  end if;

  if coalesce(p_checkout_id, '') <> '' then
    select * into r from public.carbo_vapt_chat_cobrancas where checkout_id = p_checkout_id for update;
  end if;
  if r.id is null and p_conversa is not null then
    select * into r from public.carbo_vapt_chat_cobrancas
    where conversa_id = p_conversa and status in ('aguardando', 'recusado')
    order by criado_em desc limit 1 for update;
  end if;
  if r.id is null then
    return jsonb_build_object('ok', false, 'motivo', 'cobranca_desconhecida');
  end if;

  -- Pago é final.
  if r.status = 'pago' then
    return jsonb_build_object('ok', true, 'status', 'pago', 'conversa', r.conversa_id, 'repetido', true);
  end if;

  update public.carbo_vapt_chat_cobrancas
     set status = p_estado, pagamento_id = coalesce(p_pagamento_id, pagamento_id),
         pago_em = case when p_estado = 'pago' then now() else pago_em end,
         atualizado_em = now(), conferido_em = now()
   where id = r.id;

  if p_estado = 'pago' then
    update public.carbo_vapt_chat_conversas
       set pago = true, pago_em = coalesce(pago_em, now()), forma_pagamento = r.forma,
           etapa = case when etapa_ordem < 65 then 'pago' else etapa end,
           etapa_ordem = greatest(etapa_ordem, 65), atualizado_em = now()
     where id = r.conversa_id;
  end if;

  return jsonb_build_object('ok', true, 'status', p_estado, 'conversa', r.conversa_id);
end $$;


-- ── O estado para o chat (e a marca de "já perguntei ao Asaas") ─────────────
-- Com `p_conferir = true`, devolve `conferir: true` no máximo uma vez a cada
-- 6 segundos por cobrança: é o sinal para a edge function perguntar ao Asaas.
create or replace function public.carbo_vapt_chat_cobranca_estado(p_conversa uuid, p_id uuid, p_conferir boolean default false)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare r public.carbo_vapt_chat_cobrancas; v_conferir boolean := false;
begin
  select * into r from public.carbo_vapt_chat_cobrancas where id = p_id and conversa_id = p_conversa for update;
  if not found then
    return jsonb_build_object('status', 'desconhecida');
  end if;
  if r.status = 'aguardando' and r.expira_em is not null and r.expira_em < now() then
    update public.carbo_vapt_chat_cobrancas set status = 'expirado', atualizado_em = now() where id = r.id;
    return jsonb_build_object('status', 'expirado');
  end if;
  if coalesce(p_conferir, false) and r.status in ('aguardando', 'recusado') and r.checkout_id is not null
     and (r.conferido_em is null or r.conferido_em < now() - interval '6 seconds') then
    update public.carbo_vapt_chat_cobrancas set conferido_em = now() where id = r.id;
    v_conferir := true;
  end if;
  return jsonb_build_object('status', r.status, 'checkout_id', r.checkout_id, 'conferir', v_conferir);
end $$;


-- ── O aviso do Asaas, uma vez só ────────────────────────────────────────────
-- Devolve `true` se o evento é novo; `false` se já tinha chegado.
create or replace function public.carbo_vapt_chat_asaas_evento(p_id text, p_evento text, p_payload jsonb)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare v_n integer;
begin
  insert into public.carbo_vapt_chat_asaas_eventos (id, evento, payload)
  values (p_id, coalesce(p_evento, '?'), coalesce(p_payload, '{}'::jsonb))
  on conflict (id) do nothing;
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;


-- ── A faxina ganha o log do Asaas ───────────────────────────────────────────
create or replace function public.carbo_vapt_chat_faxina()
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare v_ev integer; v_teste integer; v_asaas integer;
begin
  delete from public.carbo_vapt_chat_eventos
  where recebido_em < now() - interval '180 days';
  get diagnostics v_ev = row_count;

  delete from public.carbo_vapt_chat_conversas
  where teste and atualizado_em < now() - interval '30 days';
  get diagnostics v_teste = row_count;

  delete from public.carbo_vapt_chat_asaas_eventos
  where recebido_em < now() - interval '90 days';
  get diagnostics v_asaas = row_count;

  return jsonb_build_object('eventos', v_ev, 'conversas_de_teste', v_teste, 'avisos_do_asaas', v_asaas);
end $$;


-- ── Permissões: função nova nasce aberta a anon — fecha aqui. Só o servidor. ─
revoke all on function public.carbo_vapt_chat_cobranca_reservar(uuid, text, text) from public, anon, authenticated;
revoke all on function public.carbo_vapt_chat_cobranca_concluir(uuid, text, text, timestamptz, boolean, text) from public, anon, authenticated;
revoke all on function public.carbo_vapt_chat_pagamento_marcar(text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.carbo_vapt_chat_cobranca_estado(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.carbo_vapt_chat_asaas_evento(text, text, jsonb) from public, anon, authenticated;
revoke all on function public.carbo_vapt_chat_faxina() from public, anon, authenticated;
grant execute on function public.carbo_vapt_chat_cobranca_reservar(uuid, text, text) to service_role;
grant execute on function public.carbo_vapt_chat_cobranca_concluir(uuid, text, text, timestamptz, boolean, text) to service_role;
grant execute on function public.carbo_vapt_chat_pagamento_marcar(text, uuid, text, text) to service_role;
grant execute on function public.carbo_vapt_chat_cobranca_estado(uuid, uuid, boolean) to service_role;
grant execute on function public.carbo_vapt_chat_asaas_evento(text, text, jsonb) to service_role;
grant execute on function public.carbo_vapt_chat_faxina() to service_role;

notify pgrst, 'reload schema';
