-- ═════════════════════════════════════════════════════════════════════════════
-- Assistente do site do CarboVapt — as conversas ficam guardadas
-- (23/12/2026)
--
-- Pedido do dono do processo: o Roberto (o chat da landing page, carbovapt.com)
-- atende o cliente até o agendamento e a ficha de licenciamento, mas nada do
-- que ele ouvia chegava ao sistema. Quem informava o WhatsApp e ia embora no
-- meio sumia, e ninguém tinha como chamar. Agora cada etapa da conversa vira um
-- evento gravado aqui, para o quadro mostrar quem parou em que ponto: informou
-- o contato, viu o preço, quis agendar, abandonou no pagamento, terminou.
--
-- ── Duas tabelas ────────────────────────────────────────────────────────────
--   carbo_vapt_chat_conversas   UMA linha por conversa: o retrato de agora
--                               (etapa, nome, telefone, Centro, valor…). É a
--                               que o quadro lê.
--   carbo_vapt_chat_eventos     o histórico: um evento por etapa, na ordem em
--                               que chegaram, com o que o chat mandou.
--
-- ── Quem grava ──────────────────────────────────────────────────────────────
-- Só a edge function `vapt-chat-eventos`, pela `carbo_vapt_chat_registrar`. Quem
-- chama a função é o navegador de um visitante, sem login: ela limpa tudo
-- (`_shared/vaptChat.ts`) antes de chegar aqui.
--
-- ⚠️ `pago` NÃO é preenchido por esta migração nem pelo chat. O evento
--    `pagamento_aprovado` do navegador vira a etapa `pagamento_informado`
--    ("o chat disse que pagou"). `pago`/`pago_em` são do aviso do provedor de
--    pagamento, quando ele for ligado. Até lá ficam `false`/nulo.
-- ⚠️ `valor` é o que o chat MOSTROU ao cliente, não uma cobrança.
-- ⚠️ `teste = true` é o cliente de teste da equipe: não é lead, não é venda.
--
-- ── Travas ──────────────────────────────────────────────────────────────────
--   · telefone e CPF de cliente: RLS ligada e SEM policy. Tela nenhuma lê a
--     tabela; o quadro vai falar com função própria, com `carbo_exige_app`;
--   · a conversa só anda para a frente (`etapa_ordem`): evento atrasado ou
--     repetido não devolve o cartão a uma coluna anterior;
--   · freio de volume: 80 eventos por conversa, 150 eventos em 10 minutos e
--     30 conversas novas por hora vindos da mesma origem;
--   · o histórico é log e nasce com faxina: eventos com mais de 180 dias e
--     conversas de teste com mais de 30 dias saem toda madrugada. A conversa
--     de verdade (o retrato) fica.
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);


-- ── As conversas ────────────────────────────────────────────────────────────
create table if not exists public.carbo_vapt_chat_conversas (
  -- O id nasce no navegador (um por conversa) e vem em todo evento.
  id              uuid primary key,
  tipo            text not null default 'outro'
                  check (tipo in ('cliente', 'licenciamento', 'outro')),
  -- A lista é a de `ETAPAS` em `_shared/vaptChat.ts`. Etapa nova entra lá E aqui.
  etapa           text not null default 'inicio'
                  check (etapa in ('inicio', 'contato', 'sem_centro', 'orcamento', 'duvida',
                                   'quer_agendar', 'pagamento_escolhido', 'pagamento_aberto',
                                   'pagamento_falhou', 'pagamento_informado', 'nota_fiscal',
                                   'resumo_pronto', 'confirmacao', 'ficha')),
  etapa_ordem     smallint not null default 0,
  nome            text,
  telefone        text,
  -- `carbo_fone_chave`: DDD + 8 dígitos. É a mesma pessoa nas Conversas do WhatsApp.
  chave           text,
  email           text,
  centro          text,
  cidade          text,
  valor           numeric(10, 2),
  forma_pagamento text,
  duvida          text,
  abriu_whatsapp  boolean not null default false,
  pago            boolean not null default false,
  pago_em         timestamptz,
  teste           boolean not null default false,
  -- O retrato inteiro: cliente (veículo, Centro, nota fiscal), linhas do resumo, ficha.
  dados           jsonb not null default '{}'::jsonb,
  pagina          text,
  -- Resumo irreversível de quem chamou (para o freio). Nunca o IP.
  origem          text,
  eventos         integer not null default 0,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);

create index if not exists carbo_vapt_chat_conv_etapa_idx
  on public.carbo_vapt_chat_conversas (etapa, atualizado_em desc, id);
create index if not exists carbo_vapt_chat_conv_recentes_idx
  on public.carbo_vapt_chat_conversas (atualizado_em desc, id);
create index if not exists carbo_vapt_chat_conv_origem_idx
  on public.carbo_vapt_chat_conversas (origem, criado_em desc) where origem is not null;
create index if not exists carbo_vapt_chat_conv_chave_idx
  on public.carbo_vapt_chat_conversas (chave) where chave is not null;


-- ── O histórico ─────────────────────────────────────────────────────────────
create table if not exists public.carbo_vapt_chat_eventos (
  id           bigint generated always as identity primary key,
  conversa_id  uuid not null references public.carbo_vapt_chat_conversas(id) on delete cascade,
  tipo         text not null,
  dados        jsonb not null default '{}'::jsonb,
  teste        boolean not null default false,
  -- A hora do navegador (pode estar errada) e a hora em que chegou (a que vale).
  quando       timestamptz,
  recebido_em  timestamptz not null default now(),
  origem       text
);

create index if not exists carbo_vapt_chat_ev_conversa_idx
  on public.carbo_vapt_chat_eventos (conversa_id, id);
create index if not exists carbo_vapt_chat_ev_origem_idx
  on public.carbo_vapt_chat_eventos (origem, recebido_em desc) where origem is not null;
create index if not exists carbo_vapt_chat_ev_recebido_idx
  on public.carbo_vapt_chat_eventos (recebido_em);

-- Telefone e documento de cliente: sem policy nenhuma. Só o servidor alcança.
alter table public.carbo_vapt_chat_conversas enable row level security;
alter table public.carbo_vapt_chat_eventos enable row level security;
revoke all on public.carbo_vapt_chat_conversas from anon, authenticated;
revoke all on public.carbo_vapt_chat_eventos from anon, authenticated;
grant all on public.carbo_vapt_chat_conversas to service_role;
grant all on public.carbo_vapt_chat_eventos to service_role;

comment on table public.carbo_vapt_chat_conversas is
  'Assistente do site do CarboVapt: uma linha por conversa, com a etapa em que ela está. Gravada só pela edge function vapt-chat-eventos. `pago` é do provedor de pagamento, nunca do chat.';
comment on table public.carbo_vapt_chat_eventos is
  'Assistente do site do CarboVapt: o histórico de eventos de cada conversa. Log, com faxina de 180 dias.';


-- ── Gravar um evento (só a edge function chama) ─────────────────────────────
-- Devolve `{ok: true}` ou `{ok: false, motivo}` quando o freio recusa. Recusa
-- do freio NÃO é erro: é resposta, e a função devolve 429 a quem chamou.
create or replace function public.carbo_vapt_chat_registrar(
  p_conversa uuid,
  p_tipo     text,
  p_dados    jsonb,
  p_retrato  jsonb,
  p_teste    boolean,
  p_quando   timestamptz,
  p_pagina   text,
  p_origem   text
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  r         jsonb := coalesce(p_retrato, '{}'::jsonb);
  v_existe  boolean := false;
  v_n       integer;
  v_tipo    text := coalesce(nullif(r ->> 'tipo_conversa', ''), 'outro');
  v_etapa   text := coalesce(nullif(r ->> 'etapa', ''), 'inicio');
  v_ordem   smallint := coalesce((r ->> 'ordem')::smallint, 0);
  v_tel     text := nullif(r ->> 'telefone', '');
begin
  if p_conversa is null or coalesce(p_tipo, '') = '' then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;

  -- A linha fica presa até o fim: dois eventos da mesma conversa não se atropelam.
  select true, c.eventos into v_existe, v_n
  from public.carbo_vapt_chat_conversas c
  where c.id = p_conversa
  for update;
  v_existe := coalesce(v_existe, false);

  if v_existe and v_n >= 80 then
    return jsonb_build_object('ok', false, 'motivo', 'limite_da_conversa');
  end if;

  if p_origem is not null then
    select count(*) into v_n
    from public.carbo_vapt_chat_eventos e
    where e.origem = p_origem and e.recebido_em > now() - interval '10 minutes';
    if v_n >= 150 then
      return jsonb_build_object('ok', false, 'motivo', 'limite_da_origem');
    end if;

    if not v_existe then
      select count(*) into v_n
      from public.carbo_vapt_chat_conversas c
      where c.origem = p_origem and c.criado_em > now() - interval '1 hour';
      if v_n >= 30 then
        return jsonb_build_object('ok', false, 'motivo', 'limite_de_conversas');
      end if;
    end if;
  end if;

  insert into public.carbo_vapt_chat_conversas as c
    (id, tipo, etapa, etapa_ordem, nome, telefone, chave, email, centro, cidade, valor,
     forma_pagamento, duvida, abriu_whatsapp, teste, dados, pagina, origem, eventos)
  values
    (p_conversa, v_tipo, v_etapa, v_ordem,
     nullif(r ->> 'nome', ''), v_tel, public.carbo_fone_chave(v_tel),
     nullif(r ->> 'email', ''), nullif(r ->> 'centro', ''), nullif(r ->> 'cidade', ''),
     (r ->> 'valor')::numeric, nullif(r ->> 'forma_pagamento', ''), nullif(r ->> 'duvida', ''),
     coalesce((r ->> 'abriu_whatsapp')::boolean, false), coalesce(p_teste, false),
     coalesce(r -> 'dados', '{}'::jsonb), p_pagina, p_origem, 1)
  on conflict (id) do update set
    tipo            = case when excluded.tipo <> 'outro' then excluded.tipo else c.tipo end,
    etapa           = case when excluded.etapa_ordem > c.etapa_ordem then excluded.etapa else c.etapa end,
    etapa_ordem     = greatest(c.etapa_ordem, excluded.etapa_ordem),
    nome            = coalesce(excluded.nome, c.nome),
    telefone        = coalesce(excluded.telefone, c.telefone),
    chave           = coalesce(excluded.chave, c.chave),
    email           = coalesce(excluded.email, c.email),
    centro          = coalesce(excluded.centro, c.centro),
    cidade          = coalesce(excluded.cidade, c.cidade),
    valor           = coalesce(excluded.valor, c.valor),
    forma_pagamento = coalesce(excluded.forma_pagamento, c.forma_pagamento),
    duvida          = coalesce(excluded.duvida, c.duvida),
    abriu_whatsapp  = c.abriu_whatsapp or excluded.abriu_whatsapp,
    teste           = c.teste or excluded.teste,
    dados           = c.dados || excluded.dados,
    pagina          = coalesce(c.pagina, excluded.pagina),
    eventos         = c.eventos + 1,
    atualizado_em   = now();

  insert into public.carbo_vapt_chat_eventos (conversa_id, tipo, dados, teste, quando, origem)
  values (p_conversa, p_tipo, coalesce(p_dados, '{}'::jsonb), coalesce(p_teste, false), p_quando, p_origem);

  return jsonb_build_object('ok', true);
end $$;

-- Função nova nasce aberta a anon — fecha aqui. Só o servidor grava.
revoke all on function public.carbo_vapt_chat_registrar(uuid, text, jsonb, jsonb, boolean, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.carbo_vapt_chat_registrar(uuid, text, jsonb, jsonb, boolean, timestamptz, text, text)
  to service_role;


-- ── A faxina ────────────────────────────────────────────────────────────────
create or replace function public.carbo_vapt_chat_faxina()
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare v_ev integer; v_teste integer;
begin
  delete from public.carbo_vapt_chat_eventos
  where recebido_em < now() - interval '180 days';
  get diagnostics v_ev = row_count;

  delete from public.carbo_vapt_chat_conversas
  where teste and atualizado_em < now() - interval '30 days';
  get diagnostics v_teste = row_count;

  return jsonb_build_object('eventos', v_ev, 'conversas_de_teste', v_teste);
end $$;

revoke all on function public.carbo_vapt_chat_faxina() from public, anon, authenticated;
grant execute on function public.carbo_vapt_chat_faxina() to service_role;

-- O agendamento: 03:53 de Brasília. ⚠️ Não aborta a migração.
do $$
declare j bigint;
begin
  for j in select jobid from cron.job where jobname = 'carbo-vapt-chat-faxina-diaria' loop
    perform cron.unschedule(j);
  end loop;
  perform cron.schedule('carbo-vapt-chat-faxina-diaria', '53 6 * * *',
                        'select public.carbo_vapt_chat_faxina();');
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261311', 'faxina das conversas do assistente do site', true, 'agendada para 03:53 de Brasília');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261311', 'faxina das conversas do assistente do site', false, sqlerrm);
end $$;

notify pgrst, 'reload schema';
