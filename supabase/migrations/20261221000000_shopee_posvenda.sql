-- ═══════════════════════════════════════════════════════════════════════════
-- Etapa 6b da célula de atendimento — o pós-venda da SHOPEE
-- (docs/atendimento-celula/PLANO.md). A sonda (6a, 01/12) provou que a
-- autorização da loja LÊ devoluções/reembolsos e o chat do vendedor.
--
--   shopee_posvenda_devolucoes   cada devolução/reembolso (`/returns/get_return_list`)
--   shopee_posvenda_conversas    cada conversa do chat (`/sellerchat/get_conversation_list`)
--   shopee_posvenda_msgs         as mensagens de cada conversa (`/sellerchat/get_message`)
--   shopee_posvenda_estado       até onde o robô já leu (linha única)
--   shopee_posvenda_sync_log     o desfecho de cada rodada (o robô apaga > 14 dias)
--   carbo_atend_mkt_itens        a visão ÚNICA dos itens de marketplace (ML + Shopee)
--                                que carga, distribuição, redistribuir e Minha fila leem
--   carbo_atend_filas 'shopee'   fila tipo marketplace (nasce com a distribuição DESLIGADA)
--
-- ⚠️ Só LÊ da Shopee (cron `shopee-posvenda-15min`). Responder e agir na
--    devolução (aceitar, contestar) é a 6c — escreve na Shopee.
-- ⚠️ O robô NUNCA renova o token (refresh rotativo; quem renova é o
--    `ecommerce-sync`). Perto de vencer, a rodada pula e diz no log.
-- ⚠️ "Esperando a gente" tem UMA definição por item, e ela mora na visão
--    `carbo_atend_mkt_itens` (coluna `esperando`):
--      devolução: `shopee_devolucao_esperando()` — pedida (REQUESTED), em
--                 negociação esperando o vendedor (PENDING_RESPOND) ou com
--                 prova do vendedor pendente numa contestação;
--      conversa:  a ÚLTIMA mensagem é do comprador, nos últimos 30 dias.
-- ⚠️ A gravação passa por FUNÇÕES (o robô manda o corpo cru da Shopee): upsert
--    em lote pelo PostgREST faria coluna ausente numa linha virar NULL — e
--    apagaria o dono e a última fala do comprador.
-- ⚠️ Tolerante: o que não der certo vai a `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── Tabelas ────────────────────────────────────────────────────────────────
create table if not exists public.shopee_posvenda_devolucoes (
  return_sn          text primary key,
  order_sn           text,
  status             text,
  negociacao         text,
  prova              text,
  motivo             text,
  texto_motivo       text,
  valor              numeric,
  moeda              text,
  criada_em          timestamptz,
  atualizada_em      timestamptz,
  prazo              timestamptz,
  comprador          text,
  raw                jsonb not null default '{}'::jsonb,
  visto_em           timestamptz not null default now(),
  responsavel        uuid,
  responsavel_desde  timestamptz
);
create index if not exists shopee_posvenda_devolucoes_pedido_idx on public.shopee_posvenda_devolucoes (order_sn);
create index if not exists shopee_posvenda_devolucoes_atual_idx on public.shopee_posvenda_devolucoes (atualizada_em desc);
create index if not exists shopee_posvenda_devolucoes_dono_idx on public.shopee_posvenda_devolucoes (responsavel) where responsavel is not null;

create table if not exists public.shopee_posvenda_conversas (
  conversation_id      text primary key,
  comprador_id         bigint,
  comprador            text,
  nao_lidas            int not null default 0,
  ultima_em            timestamptz,
  ultima_de_vendedor   boolean,
  ultimo_comprador_em  timestamptz,
  ultima_texto         text,
  ultima_tipo          text,
  pedido               text,
  mensagens            int not null default 0,
  msgs_ate             timestamptz,
  raw                  jsonb not null default '{}'::jsonb,
  visto_em             timestamptz not null default now(),
  responsavel          uuid,
  responsavel_desde    timestamptz
);
create index if not exists shopee_posvenda_conversas_ultima_idx on public.shopee_posvenda_conversas (ultima_em desc);
create index if not exists shopee_posvenda_conversas_pedido_idx on public.shopee_posvenda_conversas (pedido) where pedido is not null;
create index if not exists shopee_posvenda_conversas_dono_idx on public.shopee_posvenda_conversas (responsavel) where responsavel is not null;

create table if not exists public.shopee_posvenda_msgs (
  message_id       text primary key,
  conversation_id  text not null,
  de_vendedor      boolean,
  tipo             text,
  texto            text,
  conteudo         jsonb,
  enviada_em       timestamptz,
  raw              jsonb,
  gravada_em       timestamptz not null default now()
);
create index if not exists shopee_posvenda_msgs_conv_idx on public.shopee_posvenda_msgs (conversation_id, enviada_em desc);

create table if not exists public.shopee_posvenda_estado (
  id               boolean primary key default true check (id),
  devolucoes_ate   timestamptz,
  conversas_ate    timestamptz,
  atualizado_em    timestamptz not null default now()
);
insert into public.shopee_posvenda_estado (id) values (true) on conflict (id) do nothing;

create table if not exists public.shopee_posvenda_sync_log (
  id      bigserial primary key,
  em      timestamptz not null default now(),
  ok      boolean not null,
  resumo  jsonb,
  erro    text
);
create index if not exists shopee_posvenda_sync_log_em_idx on public.shopee_posvenda_sync_log (em desc);

do $rls$
declare t text;
begin
  foreach t in array array['shopee_posvenda_devolucoes','shopee_posvenda_conversas','shopee_posvenda_msgs',
                           'shopee_posvenda_estado','shopee_posvenda_sync_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $rls$;

-- ── Regras puras ───────────────────────────────────────────────────────────
-- A Shopee mistura segundos (devoluções, mensagens) e nanossegundos (lista de
-- conversas). Zero = "não há".
create or replace function public.shopee_ts(p text)
returns timestamptz
language sql immutable set search_path = public as $$
  select case
    when p is null or p !~ '^[0-9]+(\.[0-9]+)?$' or p::numeric <= 0 then null
    when p::numeric > 1e17 then to_timestamp(p::numeric / 1e9)
    when p::numeric > 1e14 then to_timestamp(p::numeric / 1e6)
    when p::numeric > 1e11 then to_timestamp(p::numeric / 1e3)
    else to_timestamp(p::numeric)
  end;
$$;

create or replace function public.shopee_devolucao_aberta(p_status text)
returns boolean
language sql immutable set search_path = public as $$
  select coalesce(p_status, '') in ('REQUESTED', 'PROCESSING', 'JUDGING', 'SELLER_DISPUTE');
$$;

create or replace function public.shopee_devolucao_esperando(p_status text, p_negociacao text, p_prova text)
returns boolean
language sql immutable set search_path = public as $$
  select coalesce(p_status, '') = 'REQUESTED'
      or (public.shopee_devolucao_aberta(p_status) and coalesce(p_negociacao, '') = 'PENDING_RESPOND')
      or (coalesce(p_status, '') in ('PROCESSING', 'SELLER_DISPUTE', 'JUDGING') and coalesce(p_prova, '') = 'PENDING');
$$;

create or replace function public.shopee_msg_texto(p_tipo text, p_conteudo jsonb)
returns text
language sql immutable set search_path = public as $$
  select case coalesce(p_tipo, '')
    when 'text'    then p_conteudo ->> 'text'
    when 'image'   then '[imagem]'
    when 'video'   then '[vídeo]'
    when 'sticker' then '[figurinha]'
    when 'item'    then '[produto]'
    when 'order'   then '[pedido' || coalesce(' ' || nullif(p_conteudo ->> 'order_sn', ''), '') || ']'
    else coalesce(nullif(p_conteudo ->> 'text', ''), case when p_tipo is null then null else '[' || p_tipo || ']' end)
  end;
$$;

-- ── Gravação (só o robô, service role) ─────────────────────────────────────
create or replace function public.shopee_posvenda_devolucoes_gravar(p jsonb)
returns int
language plpgsql volatile security definer set search_path = public as $$
declare v int;
begin
  insert into public.shopee_posvenda_devolucoes as d
    (return_sn, order_sn, status, negociacao, prova, motivo, texto_motivo, valor, moeda,
     criada_em, atualizada_em, prazo, comprador, raw, visto_em)
  select x ->> 'return_sn', nullif(x ->> 'order_sn', ''), nullif(x ->> 'status', ''),
         nullif(x ->> 'negotiation_status', ''), nullif(x ->> 'seller_proof_status', ''),
         nullif(x ->> 'reason', ''), nullif(btrim(x ->> 'text_reason'), ''),
         case when (x ->> 'refund_amount') ~ '^-?[0-9]+(\.[0-9]+)?$' then (x ->> 'refund_amount')::numeric end,
         nullif(x ->> 'currency', ''),
         public.shopee_ts(x ->> 'create_time'), public.shopee_ts(x ->> 'update_time'),
         coalesce(public.shopee_ts(x ->> 'return_seller_due_date'), public.shopee_ts(x ->> 'due_date')),
         nullif(x -> 'user' ->> 'username', ''), x, now()
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x
   where nullif(x ->> 'return_sn', '') is not null
  on conflict (return_sn) do update set
    order_sn = excluded.order_sn, status = excluded.status, negociacao = excluded.negociacao,
    prova = excluded.prova, motivo = excluded.motivo, texto_motivo = excluded.texto_motivo,
    valor = excluded.valor, moeda = excluded.moeda, criada_em = excluded.criada_em,
    atualizada_em = excluded.atualizada_em, prazo = excluded.prazo,
    comprador = coalesce(excluded.comprador, d.comprador), raw = excluded.raw, visto_em = now();
  get diagnostics v = row_count;
  return v;
end $$;

create or replace function public.shopee_posvenda_conversas_gravar(p jsonb)
returns int
language plpgsql volatile security definer set search_path = public as $$
declare v int;
begin
  insert into public.shopee_posvenda_conversas as c
    (conversation_id, comprador_id, comprador, nao_lidas, ultima_em, ultima_de_vendedor,
     ultimo_comprador_em, ultima_texto, ultima_tipo, raw, visto_em)
  select x ->> 'conversation_id',
         case when (x ->> 'to_id') ~ '^[0-9]+$' then (x ->> 'to_id')::bigint end,
         nullif(x ->> 'to_name', ''),
         coalesce(case when (x ->> 'unread_count') ~ '^[0-9]+$' then (x ->> 'unread_count')::int end, 0),
         public.shopee_ts(x ->> 'last_message_timestamp'),
         case when coalesce(nullif(x ->> 'latest_message_from_id', ''), '0') = '0' then null
              else (x ->> 'latest_message_from_id') is distinct from (x ->> 'to_id') end,
         case when nullif(x ->> 'latest_message_from_id', '') = (x ->> 'to_id')
              then public.shopee_ts(x ->> 'last_message_timestamp') end,
         left(public.shopee_msg_texto(x ->> 'latest_message_type', x -> 'latest_message_content'), 500),
         nullif(x ->> 'latest_message_type', ''), x, now()
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x
   where nullif(x ->> 'conversation_id', '') is not null
  on conflict (conversation_id) do update set
    comprador_id = coalesce(excluded.comprador_id, c.comprador_id),
    comprador = coalesce(excluded.comprador, c.comprador),
    nao_lidas = excluded.nao_lidas,
    ultima_em = excluded.ultima_em,
    ultima_de_vendedor = coalesce(excluded.ultima_de_vendedor, c.ultima_de_vendedor),
    ultimo_comprador_em = greatest(c.ultimo_comprador_em, excluded.ultimo_comprador_em),
    ultima_texto = excluded.ultima_texto, ultima_tipo = excluded.ultima_tipo,
    raw = excluded.raw, visto_em = now();
  get diagnostics v = row_count;
  return v;
end $$;

-- Conversas cujas mensagens faltam ou mudaram (esperando a gente primeiro).
create or replace function public.shopee_posvenda_conversas_a_ler(p_limite int default 40)
returns table (conversation_id text, ultima_em timestamptz)
language sql stable security definer set search_path = public as $$
  select c.conversation_id, c.ultima_em
    from public.shopee_posvenda_conversas c
   where c.msgs_ate is null or c.ultima_em > c.msgs_ate
   order by (c.ultima_de_vendedor is false) desc, c.ultima_em desc nulls last
   limit greatest(1, least(coalesce(p_limite, 40), 200));
$$;

create or replace function public.shopee_posvenda_msgs_gravar(p_conversa text, p jsonb, p_ate timestamptz)
returns int
language plpgsql volatile security definer set search_path = public as $$
declare v int;
begin
  insert into public.shopee_posvenda_msgs as m
    (message_id, conversation_id, de_vendedor, tipo, texto, conteudo, enviada_em, raw)
  select x ->> 'message_id', p_conversa,
         case when (x ->> 'from_shop_id') ~ '^[0-9]+$' then (x ->> 'from_shop_id')::bigint > 0 end,
         nullif(x ->> 'message_type', ''),
         public.shopee_msg_texto(x ->> 'message_type', x -> 'content'),
         x -> 'content', public.shopee_ts(x ->> 'created_timestamp'), x
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x
   where nullif(x ->> 'message_id', '') is not null
  on conflict (message_id) do update set
    de_vendedor = excluded.de_vendedor, tipo = excluded.tipo, texto = excluded.texto,
    conteudo = excluded.conteudo, enviada_em = excluded.enviada_em, raw = excluded.raw;
  get diagnostics v = row_count;

  update public.shopee_posvenda_conversas c
     set mensagens = s.n,
         ultimo_comprador_em = greatest(c.ultimo_comprador_em, s.comprador_em),
         pedido = coalesce(s.pedido, c.pedido),
         msgs_ate = greatest(coalesce(p_ate, c.ultima_em), c.msgs_ate)
    from (select count(*)::int as n,
                 max(enviada_em) filter (where de_vendedor is false) as comprador_em,
                 (array_agg(conteudo ->> 'order_sn' order by enviada_em desc nulls last)
                    filter (where nullif(conteudo ->> 'order_sn', '') is not null))[1] as pedido
            from public.shopee_posvenda_msgs where conversation_id = p_conversa) s
   where c.conversation_id = p_conversa;
  return v;
end $$;

do $grants$
begin
  revoke execute on function public.shopee_posvenda_devolucoes_gravar(jsonb) from anon, public, authenticated;
  revoke execute on function public.shopee_posvenda_conversas_gravar(jsonb) from anon, public, authenticated;
  revoke execute on function public.shopee_posvenda_conversas_a_ler(int) from anon, public, authenticated;
  revoke execute on function public.shopee_posvenda_msgs_gravar(text, jsonb, timestamptz) from anon, public, authenticated;
  grant execute on function public.shopee_posvenda_devolucoes_gravar(jsonb) to service_role;
  grant execute on function public.shopee_posvenda_conversas_gravar(jsonb) to service_role;
  grant execute on function public.shopee_posvenda_conversas_a_ler(int) to service_role;
  grant execute on function public.shopee_posvenda_msgs_gravar(text, jsonb, timestamptz) to service_role;
end $grants$;

-- O pedido (produto, comprador, total) vem de `ecommerce_orders` NA LEITURA.
create or replace function public.shopee_posvenda_pedidos(p_ids text[])
returns table (chave text, produtos text, unidades numeric, total numeric, status text,
               comprado_em timestamptz, comprador text)
language sql stable security definer set search_path = public as $$
  select o.platform_order_number,
         string_agg(distinct coalesce(o.product_name, '—'), ' · '),
         sum(coalesce(o.quantity, 0)), sum(coalesce(o.total, 0)), max(o.status),
         min(o.ordered_at), max(nullif(btrim(o.cliente_nome), ''))
    from public.ecommerce_orders o
   where o.platform = 'shopee' and o.platform_order_number = any (p_ids)
   group by o.platform_order_number;
$$;
revoke execute on function public.shopee_posvenda_pedidos(text[]) from anon, public, authenticated;

-- ── A célula: a visão ÚNICA dos itens de marketplace ──────────────────────
-- Marketplace novo entra AQUI (mais um `union all`) e em `carbo_atend_dar_mkt`.
create or replace view public.carbo_atend_mkt_itens as
  select c.platform_key as plataforma, 'reclamacao'::text as tipo, c.claim_id::text as ref,
         c.seller_id, c.responsavel,
         (c.status = 'opened' and c.acao_responsavel = 'seller') as esperando,
         (c.status = 'opened') as aberto,
         coalesce(c.last_updated, c.date_created) as quando, c.prazo,
         coalesce(c.titulo, 'Reclamação ' || c.claim_id) as titulo, c.problema as texto,
         c.resource_id as pedido, null::text as comprador
    from public.ml_posvenda_claims c
   where c.platform_key = any (public.ml_posvenda_contas())
  union all
  select pk.platform_key, 'conversa', pk.pack_id, pk.seller_id, pk.responsavel,
         (pk.ultima_de_vendedor is false and pk.ultimo_comprador_em >= now() - interval '30 days'),
         (pk.ultima_de_vendedor is false and pk.ultimo_comprador_em >= now() - interval '30 days'),
         pk.ultimo_comprador_em, null::timestamptz, null::text, null::text, pk.pack_id, null::text
    from public.ml_posvenda_packs pk
   where pk.platform_key = any (public.ml_posvenda_contas())
  union all
  select 'shopee', 'devolucao', d.return_sn, null::bigint, d.responsavel,
         public.shopee_devolucao_esperando(d.status, d.negociacao, d.prova),
         public.shopee_devolucao_aberta(d.status),
         d.atualizada_em, d.prazo, d.motivo, d.texto_motivo, d.order_sn, d.comprador
    from public.shopee_posvenda_devolucoes d
  union all
  select 'shopee', 'conversa', sc.conversation_id, null::bigint, sc.responsavel,
         (sc.ultima_de_vendedor is false and sc.ultimo_comprador_em >= now() - interval '30 days'),
         (sc.ultima_de_vendedor is false and sc.ultimo_comprador_em >= now() - interval '30 days'),
         sc.ultimo_comprador_em, null::timestamptz, null::text, sc.ultima_texto, sc.pedido, sc.comprador
    from public.shopee_posvenda_conversas sc;
revoke all on public.carbo_atend_mkt_itens from anon, authenticated;

-- ── Fila, checks e quem ganha o item ──────────────────────────────────────
insert into public.carbo_atend_filas (codigo, rotulo, tipo, numero_id, ordem, plataforma)
values ('shopee', 'Shopee', 'marketplace', null, 40, 'shopee')
on conflict (codigo) do nothing;

do $$
declare r record;
begin
  for r in select conname from pg_constraint
            where conrelid = 'public.carbo_atend_atribuicoes'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%item_tipo%' loop
    execute format('alter table public.carbo_atend_atribuicoes drop constraint %I', r.conname);
  end loop;
  alter table public.carbo_atend_atribuicoes add constraint carbo_atend_atribuicoes_item_tipo_check
    check (item_tipo in ('conversa', 'caso', 'ml_reclamacao', 'ml_conversa', 'shopee_devolucao', 'shopee_conversa'));
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261221000000', 'check item_tipo de carbo_atend_atribuicoes', false, sqlerrm);
end $$;

-- Dar o item de marketplace a alguém (ou tirar o dono). O ML continua no
-- `carbo_atend_dar_ml`; a Shopee grava aqui. `ml_ref` guarda a referência de
-- QUALQUER marketplace (nome histórico da coluna).
create or replace function public.carbo_atend_dar_mkt(
  p_plataforma text, p_tipo text, p_ref text, p_seller bigint,
  p_de uuid, p_para uuid, p_motivo text, p_por uuid)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_achou boolean := false; v_fila text;
begin
  if p_plataforma like 'mercadolivre%' then
    perform public.carbo_atend_dar_ml(p_tipo, p_ref, p_seller, p_de, p_para, p_motivo, p_por);
    return;
  end if;
  if p_plataforma <> 'shopee' then
    raise exception 'Marketplace desconhecido: %', p_plataforma using errcode = '22023';
  end if;

  if p_tipo = 'devolucao' then
    update public.shopee_posvenda_devolucoes
       set responsavel = p_para, responsavel_desde = case when p_para is null then null else now() end
     where return_sn = p_ref returning true into v_achou;
  elsif p_tipo = 'conversa' then
    update public.shopee_posvenda_conversas
       set responsavel = p_para, responsavel_desde = case when p_para is null then null else now() end
     where conversation_id = p_ref returning true into v_achou;
  else
    raise exception 'Tipo desconhecido: %', p_tipo using errcode = '22023';
  end if;
  if not coalesce(v_achou, false) then return; end if;

  select codigo into v_fila from public.carbo_atend_filas
   where tipo = 'marketplace' and plataforma = 'shopee' order by ordem limit 1;
  if v_fila is null then return; end if;

  insert into public.carbo_atend_atribuicoes (fila, item_tipo, ml_ref, de, para, motivo, por)
  values (v_fila, 'shopee_' || p_tipo, p_ref, p_de, p_para, p_motivo, p_por);
  if p_para is not null then
    update public.carbo_atend_membro_filas set ultima_atribuicao_em = now()
     where user_id = p_para and fila = v_fila;
  end if;
end $$;
revoke execute on function public.carbo_atend_dar_mkt(text, text, text, bigint, uuid, uuid, text, uuid) from anon, public, authenticated;

-- ── Carga: o que a pessoa tem aberto ──────────────────────────────────────
create or replace function public.carbo_atend_carga(p_user uuid)
returns int
language sql stable security definer set search_path = public as $$
  select (
    select count(*)
      from public.carbo_wa_atendimento a
      join public.carbo_atend_filas f on f.numero_id = a.numero_id and f.tipo = 'whatsapp'
      left join public.carbo_wa_resumo r on r.numero_id = a.numero_id and r.wa_id = a.wa_id
     where a.responsavel = p_user
       and coalesce(r.ultima_em, a.atualizado_em) >= now() - interval '30 days'
       and (a.status not in ('aguardando','resolvido')
            or coalesce(r.ultima_entrada_em > a.desde, false))
  )::int + (
    select count(*)
      from public.carbo_posvenda_casos c
     where c.responsavel = p_user and c.status = 'aberto'
       and coalesce(c.estado, 'em_atendimento') = 'em_atendimento'
  )::int + (
    select count(*) from public.carbo_atend_mkt_itens i
     where i.responsavel = p_user and i.esperando
  )::int;
$$;
revoke execute on function public.carbo_atend_carga(uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_carga(uuid) to service_role;

-- ── O robô da distribuição: marketplace lê da visão única ─────────────────
create or replace function public.carbo_atend_distribuir(p_ensaio boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  f        record;
  r        record;
  v_para   uuid;
  v_res    jsonb := '[]'::jsonb;
  v_dados  int; v_sem int; v_vistos int;
  v_teto   constant int := 300;
begin
  if not pg_try_advisory_xact_lock(hashtext('carbo_atend_distribuir')) then
    return jsonb_build_object('pulou', 'outra rodada em andamento');
  end if;

  for f in select * from public.carbo_atend_filas
            where ativa and distribuicao_ativa order by ordem, codigo loop
    v_dados := 0; v_sem := 0; v_vistos := 0;

    if f.tipo = 'whatsapp' and f.numero_id is not null then
      -- A MESMA régua de "esperando resposta" da aba "Não respondidas"
      -- (carbo_wa_pendentes_por_numero, 20261204). Mudou lá, mude aqui.
      for r in
        select rr.numero_id, rr.wa_id, a.responsavel as dono,
               case when a.responsavel is null then 'nova'
                    else public.carbo_atend_motivo_troca(a.responsavel) end as motivo,
               (select min(t) from unnest(rr.pendentes_em) t) as espera_desde
          from public.carbo_wa_resumo rr
          left join public.carbo_wa_atendimento a on a.numero_id = rr.numero_id and a.wa_id = rr.wa_id
         where rr.numero_id = f.numero_id
           and rr.ultima_em >= now() - interval '30 days'
           and cardinality(rr.pendentes_em) > 0
           and exists (select 1 from unnest(rr.pendentes_em) t
                        where t > coalesce(greatest(rr.ultima_resposta_em,
                                                    case when a.status = 'resolvido' then a.desde end),
                                           '-infinity'::timestamptz))
           and (coalesce(a.status, '') not in ('aguardando', 'resolvido')
                or coalesce(rr.ultima_entrada_em > a.desde, false))
           and (
             (a.responsavel is null
              and (coalesce(rr.ultima_entrada_em, '-infinity') >= coalesce(f.distribuir_desde, 'infinity')
                   or coalesce(a.atualizado_em, '-infinity') >= coalesce(f.distribuir_desde, 'infinity')))
             or (a.responsavel is not null and public.carbo_atend_motivo_troca(a.responsavel) is not null)
           )
         order by espera_desde asc nulls last, rr.wa_id
         limit v_teto
      loop
        v_vistos := v_vistos + 1;
        v_para := public.carbo_atend_escolher(f.codigo, r.dono);
        if v_para is null then
          v_sem := v_sem + 1;
          if r.dono is not null and not p_ensaio then
            perform public.carbo_atend_dar_conversa(f.codigo, r.numero_id, r.wa_id, r.dono, null, r.motivo, null);
          end if;
          continue;
        end if;
        v_dados := v_dados + 1;
        if not p_ensaio then
          perform public.carbo_atend_dar_conversa(f.codigo, r.numero_id, r.wa_id, r.dono, v_para, r.motivo, null);
        end if;
      end loop;

    elsif f.tipo = 'posvenda' then
      for r in
        select c.id, c.responsavel as dono,
               case when c.responsavel is null then 'nova'
                    else public.carbo_atend_motivo_troca(c.responsavel) end as motivo
          from public.carbo_posvenda_casos c
         where c.status = 'aberto'
           and (
             (c.responsavel is null
              and greatest(c.aberto_em, c.atualizado_em) >= coalesce(f.distribuir_desde, 'infinity'))
             or (c.responsavel is not null and public.carbo_atend_motivo_troca(c.responsavel) is not null)
           )
         order by c.aberto_em, c.id
         limit v_teto
      loop
        v_vistos := v_vistos + 1;
        v_para := public.carbo_atend_escolher(f.codigo, r.dono);
        if v_para is null then
          v_sem := v_sem + 1;
          if r.dono is not null and not p_ensaio then
            perform public.carbo_atend_dar_caso(f.codigo, r.id, r.dono, null, r.motivo, null);
          end if;
          continue;
        end if;
        v_dados := v_dados + 1;
        if not p_ensaio then
          perform public.carbo_atend_dar_caso(f.codigo, r.id, r.dono, v_para, r.motivo, null);
        end if;
      end loop;

    elsif f.tipo = 'marketplace' and f.plataforma is not null then
      -- O que ESPERA a gente, pela régua da visão `carbo_atend_mkt_itens`.
      for r in
        select i.plataforma, i.tipo, i.ref, i.seller_id, i.responsavel as dono, i.quando
          from public.carbo_atend_mkt_itens i
         where i.plataforma = f.plataforma and i.esperando
           and ((i.responsavel is null
                 and coalesce(i.quando, '-infinity') >= coalesce(f.distribuir_desde, 'infinity'))
                or (i.responsavel is not null and public.carbo_atend_motivo_troca(i.responsavel) is not null))
         order by i.quando nulls last, i.ref
         limit v_teto
      loop
        v_vistos := v_vistos + 1;
        v_para := public.carbo_atend_escolher(f.codigo, r.dono);
        if v_para is null then
          v_sem := v_sem + 1;
          if r.dono is not null and not p_ensaio then
            perform public.carbo_atend_dar_mkt(r.plataforma, r.tipo, r.ref, r.seller_id, r.dono, null,
                                               public.carbo_atend_motivo_troca(r.dono), null);
          end if;
          continue;
        end if;
        v_dados := v_dados + 1;
        if not p_ensaio then
          perform public.carbo_atend_dar_mkt(r.plataforma, r.tipo, r.ref, r.seller_id, r.dono, v_para,
                                             case when r.dono is null then 'nova'
                                                  else public.carbo_atend_motivo_troca(r.dono) end, null);
        end if;
      end loop;
    end if;

    v_res := v_res || jsonb_build_object('fila', f.codigo, 'vistos', v_vistos,
                                         'atribuidos', v_dados, 'sem_ninguem', v_sem);
  end loop;

  return jsonb_build_object('ensaio', p_ensaio, 'filas', v_res);
end $$;
revoke execute on function public.carbo_atend_distribuir(boolean) from anon, public, authenticated;
grant execute on function public.carbo_atend_distribuir(boolean) to service_role;

-- ── Redistribuir (Admin): leva o que é de marketplace ─────────────────────
create or replace function public.carbo_atend_redistribuir(p_user uuid, p_ensaio boolean default true)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r        record;
  v_para   uuid;
  v_conv   int := 0; v_casos int := 0; v_ml int := 0; v_shopee int := 0; v_sem int := 0;
begin
  perform public.carbo_atend_exige_gestao();
  if not p_ensaio then
    perform pg_advisory_xact_lock(hashtext('carbo_atend_distribuir'));
  end if;

  for r in
    select f.codigo as fila, a.numero_id, a.wa_id
      from public.carbo_wa_atendimento a
      join public.carbo_atend_filas f on f.numero_id = a.numero_id and f.tipo = 'whatsapp'
      left join public.carbo_wa_resumo rr on rr.numero_id = a.numero_id and rr.wa_id = a.wa_id
     where a.responsavel = p_user
       and coalesce(rr.ultima_em, a.atualizado_em) >= now() - interval '30 days'
       and (a.status not in ('aguardando','resolvido') or coalesce(rr.ultima_entrada_em > a.desde, false))
  loop
    v_conv := v_conv + 1;
    v_para := public.carbo_atend_escolher(r.fila, p_user);
    if v_para is null then v_sem := v_sem + 1; end if;
    if not p_ensaio then
      perform public.carbo_atend_dar_conversa(r.fila, r.numero_id, r.wa_id, p_user, v_para, 'redistribuida', auth.uid());
    end if;
  end loop;

  for r in
    select c.id, coalesce((select f.codigo from public.carbo_atend_filas f
                            where f.tipo = 'posvenda' order by f.ordem limit 1), 'posvenda') as fila
      from public.carbo_posvenda_casos c
     where c.responsavel = p_user and c.status = 'aberto'
  loop
    v_casos := v_casos + 1;
    v_para := public.carbo_atend_escolher(r.fila, p_user);
    if v_para is null then v_sem := v_sem + 1; end if;
    if not p_ensaio then
      perform public.carbo_atend_dar_caso(r.fila, r.id, p_user, v_para, 'redistribuida', auth.uid());
    end if;
  end loop;

  for r in
    select i.plataforma, i.tipo, i.ref, i.seller_id,
           (select f.codigo from public.carbo_atend_filas f
             where f.tipo = 'marketplace' and f.plataforma = i.plataforma order by f.ordem limit 1) as fila
      from public.carbo_atend_mkt_itens i
     where i.responsavel = p_user and i.aberto
  loop
    if r.plataforma like 'mercadolivre%' then v_ml := v_ml + 1; else v_shopee := v_shopee + 1; end if;
    v_para := case when r.fila is null then null else public.carbo_atend_escolher(r.fila, p_user) end;
    if v_para is null then v_sem := v_sem + 1; end if;
    if not p_ensaio then
      perform public.carbo_atend_dar_mkt(r.plataforma, r.tipo, r.ref, r.seller_id, p_user, v_para,
                                         'redistribuida', auth.uid());
    end if;
  end loop;

  if not p_ensaio and v_conv + v_casos + v_ml + v_shopee > 0 then
    insert into public.carbo_atend_equipe_hist (por, alvo, acao, detalhe)
    values (auth.uid(), p_user, 'redistribuido',
            jsonb_build_object('conversas', v_conv, 'casos', v_casos, 'mercado_livre', v_ml,
                               'shopee', v_shopee, 'sem_ninguem', v_sem));
  end if;
  return jsonb_build_object('ensaio', p_ensaio, 'conversas', v_conv, 'casos', v_casos,
                            'mercado_livre', v_ml, 'shopee', v_shopee, 'sem_ninguem', v_sem);
end $$;
revoke execute on function public.carbo_atend_redistribuir(uuid, boolean) from anon, public;
grant execute on function public.carbo_atend_redistribuir(uuid, boolean) to authenticated, service_role;

-- ── Minha fila: + `marketplace` (ML e Shopee). `ml`/`ml_total` ficam para a
--    tela de antes do deploy.
create or replace function public.carbo_atend_minha_fila(p_limite int default 50)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_eu  uuid := auth.uid();
  v_lim int := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_hoje date := public.carbo_atend_hoje();
  v_res jsonb;
begin
  perform public.carbo_atend_exige_app();

  with conv as (
    select a.numero_id, a.wa_id, a.status, a.desde,
           coalesce(nullif(btrim(rr.cliente_pedido), ''), nullif(btrim(ct.nome), '')) as nome,
           rr.ultima_em, rr.ultima_texto, rr.ultima_direcao,
           (select min(t) from unnest(rr.pendentes_em) t
             where t > coalesce(greatest(rr.ultima_resposta_em,
                                         case when a.status = 'resolvido' then a.desde end),
                                '-infinity'::timestamptz)) as espera_desde,
           nu.rotulo as numero_rotulo
      from public.carbo_wa_atendimento a
      join public.carbo_atend_filas f on f.numero_id = a.numero_id and f.tipo = 'whatsapp'
      left join public.carbo_wa_resumo rr on rr.numero_id = a.numero_id and rr.wa_id = a.wa_id
      left join public.carbo_wa_contatos ct on ct.numero_id = a.numero_id and ct.wa_id = a.wa_id
      left join public.carbo_wa_numeros nu on nu.phone_number_id = a.numero_id
     where a.responsavel = v_eu
       and coalesce(rr.ultima_em, a.atualizado_em) >= now() - interval '30 days'
       and (a.status not in ('aguardando','resolvido') or coalesce(rr.ultima_entrada_em > a.desde, false))
  ), casos as (
    select c.id, c.bling_id, c.tipo, c.passo, c.estado, c.aberto_em, c.atualizado_em,
           e.cliente, e.pedido_loja
      from public.carbo_posvenda_casos c
      left join public.carbo_esteira_cards e on e.bling_id = c.bling_id
     where c.responsavel = v_eu and c.status = 'aberto'
  ), mkt as (
    select i.plataforma, i.tipo, i.ref, i.seller_id,
           i.titulo,
           case when i.plataforma like 'mercadolivre%' and i.tipo = 'conversa'
                then (select left(m.texto, 140) from public.ml_posvenda_pack_msgs m
                       where m.pack_id = i.ref and m.seller_id = i.seller_id
                       order by m.enviada_em desc nulls last limit 1)
                else left(i.texto, 140) end as texto,
           i.prazo, i.quando, i.pedido, i.comprador
      from public.carbo_atend_mkt_itens i
     where i.responsavel = v_eu and i.esperando
  ), mkt_pag as (
    select * from mkt order by prazo asc nulls last, quando asc nulls last limit v_lim
  ), mkt_j as (
    select z.*, coalesce(z.comprador,
             case when z.plataforma like 'mercadolivre%'
                  then (select p.comprador from public.ml_posvenda_pedidos(array[z.pedido]) p limit 1) end) as comprador2
      from mkt_pag z
  )
  select jsonb_build_object(
    'membro', (select jsonb_build_object(
                  'papel', m.papel, 'ativo', m.ativo, 'pausado', m.pausado,
                  'pausado_desde', m.pausado_desde, 'capacidade', m.capacidade,
                  'disponivel', public.carbo_atend_disponivel(m.user_id),
                  'ausencia', (select jsonb_build_object('motivo', a.motivo, 'de', a.de, 'ate', a.ate)
                                 from public.carbo_atend_ausencias a
                                where a.user_id = m.user_id and a.cancelada_em is null
                                  and v_hoje between a.de and a.ate
                                order by a.ate desc limit 1),
                  'filas', (select coalesce(jsonb_agg(q.rotulo order by q.ordem), '[]'::jsonb)
                              from public.carbo_atend_membro_filas mf
                              join public.carbo_atend_filas q on q.codigo = mf.fila
                             where mf.user_id = m.user_id))
                 from public.carbo_atend_membros m where m.user_id = v_eu),
    'conversas_total', (select count(*) from conv),
    'esperando', (select count(*) from conv where espera_desde is not null),
    'conversas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.espera_desde asc nulls last, x.ultima_em desc), '[]'::jsonb)
                    from (select * from conv order by espera_desde asc nulls last, ultima_em desc limit v_lim) x),
    'casos_total', (select count(*) from casos),
    'casos', (select coalesce(jsonb_agg(to_jsonb(y) order by y.atualizado_em asc), '[]'::jsonb)
                from (select * from casos order by atualizado_em asc limit v_lim) y),
    'marketplace_total', (select count(*) from mkt),
    'marketplace', (select coalesce(jsonb_agg(jsonb_build_object(
                       'plataforma', z.plataforma, 'tipo', z.tipo, 'ref', z.ref, 'seller_id', z.seller_id,
                       'titulo', z.titulo, 'texto', z.texto, 'prazo', z.prazo, 'quando', z.quando,
                       'pedido', z.pedido, 'comprador', z.comprador2)
                     order by z.prazo asc nulls last, z.quando asc nulls last), '[]'::jsonb)
                      from mkt_j z),
    'ml_total', (select count(*) from mkt where plataforma like 'mercadolivre%'),
    'ml', (select coalesce(jsonb_agg(jsonb_build_object(
              'tipo', z.tipo, 'ref', z.ref, 'seller_id', z.seller_id, 'titulo', z.titulo, 'texto', z.texto,
              'prazo', z.prazo, 'quando', z.quando, 'pedido', z.pedido, 'comprador', z.comprador2)
            order by z.prazo asc nulls last, z.quando asc nulls last), '[]'::jsonb)
             from mkt_j z where z.plataforma like 'mercadolivre%')
  ) into v_res;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_minha_fila(int) from anon, public;
grant execute on function public.carbo_atend_minha_fila(int) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
-- A tela /shopee (Atendimento)
-- p_aba: 'abertas' (devoluções abertas) · 'devolucoes' (todas) · 'mensagens'
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.carbo_shopee_posvenda_lista(
  p_aba text default 'abertas',
  p_busca text default null,
  p_pagina int default 1,
  p_por_pagina int default 50,
  p_dono text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_aba    text := coalesce(nullif(p_aba, ''), 'abertas');
  v_por    int  := greatest(1, least(coalesce(p_por_pagina, 50), 100));
  v_off    int  := (greatest(1, coalesce(p_pagina, 1)) - 1) * v_por;
  v_busca  text := nullif(btrim(lower(coalesce(p_busca, ''))), '');
  v_dono   text := nullif(p_dono, '');
  v_eu     uuid := auth.uid();
  v_total  int;
  v_itens  jsonb;
  v_cont   jsonb;
  v_sync   jsonb;
begin
  perform public.carbo_atend_exige_app();
  if v_aba not in ('abertas', 'devolucoes', 'mensagens') then
    raise exception 'Aba desconhecida: %', v_aba using errcode = '22023';
  end if;
  if v_dono is not null and v_dono not in ('meus', 'sem_dono') then
    raise exception 'Filtro de dono desconhecido: %', v_dono using errcode = '22023';
  end if;

  if v_aba in ('abertas', 'devolucoes') then
    with achados as materialized (
      select distinct o.platform_order_number as pedido
        from public.ecommerce_orders o
       where v_busca is not null and o.platform = 'shopee'
         and (lower(coalesce(o.product_name, '')) like '%' || v_busca || '%'
              or lower(coalesce(o.cliente_nome, '')) like '%' || v_busca || '%')
    ), base as (
      select d.*, public.shopee_devolucao_esperando(d.status, d.negociacao, d.prova) as esperando
        from public.shopee_posvenda_devolucoes d
       where (v_aba = 'devolucoes' or public.shopee_devolucao_aberta(d.status))
         and (v_dono is null
              or (v_dono = 'meus' and d.responsavel = v_eu)
              or (v_dono = 'sem_dono' and d.responsavel is null))
         and (v_busca is null
              or lower(d.return_sn) = v_busca or lower(coalesce(d.order_sn, '')) = v_busca
              or lower(coalesce(d.comprador, '')) like '%' || v_busca || '%'
              or lower(coalesce(d.texto_motivo, '')) like '%' || v_busca || '%'
              or d.order_sn in (select a.pedido from achados a))
    ), pagina as (
      select b.* from base b
       order by case when v_aba = 'abertas' and b.esperando then 0 else 1 end,
                case when v_aba = 'abertas' then b.prazo end asc nulls last,
                b.atualizada_em desc nulls last, b.return_sn desc
       limit v_por offset v_off
    ), ped as (
      select * from public.shopee_posvenda_pedidos(array(select order_sn from pagina where order_sn is not null))
    )
    select (select count(*) from base),
           coalesce(jsonb_agg(jsonb_build_object(
             'return_sn', p.return_sn, 'order_sn', p.order_sn, 'status', p.status,
             'negociacao', p.negociacao, 'prova', p.prova, 'motivo', p.motivo, 'texto_motivo', p.texto_motivo,
             'valor', p.valor, 'moeda', p.moeda, 'criada_em', p.criada_em, 'atualizada_em', p.atualizada_em,
             'prazo', p.prazo, 'esperando', p.esperando, 'comprador', p.comprador,
             'itens', (select string_agg(coalesce(it ->> 'name', it ->> 'item_name', '—'), ' · ')
                         from jsonb_array_elements(case when jsonb_typeof(p.raw -> 'item') = 'array'
                                                        then p.raw -> 'item' else '[]'::jsonb end) it),
             'responsavel', p.responsavel,
             'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = p.responsavel),
             'pedido', (select to_jsonb(x) - 'chave' from ped x where x.chave = p.order_sn)
           ) order by case when v_aba = 'abertas' and p.esperando then 0 else 1 end,
                      case when v_aba = 'abertas' then p.prazo end asc nulls last,
                      p.atualizada_em desc nulls last, p.return_sn desc), '[]'::jsonb)
      into v_total, v_itens
      from pagina p;
  else
    with base as (
      select c.*, (c.ultima_de_vendedor is false and c.ultimo_comprador_em >= now() - interval '30 days') as esperando
        from public.shopee_posvenda_conversas c
       where (v_dono is null
              or (v_dono = 'meus' and c.responsavel = v_eu)
              or (v_dono = 'sem_dono' and c.responsavel is null))
         and (v_busca is null
              or c.conversation_id = v_busca or lower(coalesce(c.pedido, '')) = v_busca
              or lower(coalesce(c.comprador, '')) like '%' || v_busca || '%'
              or exists (select 1 from public.shopee_posvenda_msgs m
                          where m.conversation_id = c.conversation_id
                            and lower(coalesce(m.texto, '')) like '%' || v_busca || '%'))
    ), pagina as (
      select b.* from base b
       order by b.esperando desc, b.ultima_em desc nulls last, b.conversation_id
       limit v_por offset v_off
    ), ped as (
      select * from public.shopee_posvenda_pedidos(array(select pedido from pagina where pedido is not null))
    )
    select (select count(*) from base),
           coalesce(jsonb_agg(jsonb_build_object(
             'conversation_id', p.conversation_id, 'comprador', p.comprador, 'nao_lidas', p.nao_lidas,
             'mensagens', p.mensagens, 'ultima_em', p.ultima_em, 'ultima_texto', left(p.ultima_texto, 200),
             'ultima_de_vendedor', p.ultima_de_vendedor, 'esperando', p.esperando,
             'ultimo_comprador_em', p.ultimo_comprador_em, 'pedido_sn', p.pedido,
             'responsavel', p.responsavel,
             'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = p.responsavel),
             'pedido', (select to_jsonb(x) - 'chave' from ped x where x.chave = p.pedido)
           ) order by p.esperando desc, p.ultima_em desc nulls last, p.conversation_id), '[]'::jsonb)
      into v_total, v_itens
      from pagina p;
  end if;

  select jsonb_build_object(
           'abertas',    count(*) filter (where public.shopee_devolucao_aberta(d.status)),
           'esperando',  count(*) filter (where public.shopee_devolucao_esperando(d.status, d.negociacao, d.prova)),
           'devolucoes', count(*),
           'mensagens',  (select count(*) from public.shopee_posvenda_conversas),
           'esperando_conversas', (select count(*) from public.shopee_posvenda_conversas c
                                    where c.ultima_de_vendedor is false
                                      and c.ultimo_comprador_em >= now() - interval '30 days'),
           'nao_lidas',  (select count(*) from public.shopee_posvenda_conversas c where c.nao_lidas > 0))
    into v_cont
    from public.shopee_posvenda_devolucoes d;

  select jsonb_build_object('em', l.em, 'ok', l.ok, 'erro', l.erro) into v_sync
    from public.shopee_posvenda_sync_log l order by l.em desc limit 1;

  return jsonb_build_object('aba', v_aba, 'total', v_total, 'pagina', greatest(1, coalesce(p_pagina, 1)),
                            'por_pagina', v_por, 'itens', v_itens, 'contagens', v_cont,
                            'sincronizacao', v_sync, 'eu', v_eu);
end $$;

create or replace function public.carbo_shopee_posvenda_devolucao(p_return_sn text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d public.shopee_posvenda_devolucoes; v_p jsonb;
begin
  perform public.carbo_atend_exige_app();
  select * into d from public.shopee_posvenda_devolucoes where return_sn = p_return_sn;
  if not found then
    raise exception 'Devolução % não está no espelho.', p_return_sn using errcode = 'P0002';
  end if;
  select to_jsonb(x) - 'chave' into v_p from public.shopee_posvenda_pedidos(array[d.order_sn]) x limit 1;
  return jsonb_build_object(
    'return_sn', d.return_sn, 'order_sn', d.order_sn, 'status', d.status, 'negociacao', d.negociacao,
    'prova', d.prova, 'motivo', d.motivo, 'texto_motivo', d.texto_motivo, 'valor', d.valor, 'moeda', d.moeda,
    'criada_em', d.criada_em, 'atualizada_em', d.atualizada_em, 'prazo', d.prazo, 'comprador', d.comprador,
    'esperando', public.shopee_devolucao_esperando(d.status, d.negociacao, d.prova),
    'solucao', d.raw ->> 'return_solution', 'precisa_envio', d.raw -> 'needs_logistics',
    'rastreio', nullif(d.raw ->> 'tracking_number', ''),
    'fotos', coalesce(jsonb_array_length(case when jsonb_typeof(d.raw -> 'image') = 'array' then d.raw -> 'image' end), 0),
    'videos', coalesce(jsonb_array_length(case when jsonb_typeof(d.raw -> 'buyer_videos') = 'array' then d.raw -> 'buyer_videos' end), 0),
    'itens', coalesce((select jsonb_agg(jsonb_build_object(
                'nome', coalesce(it ->> 'name', it ->> 'item_name'),
                'quantidade', it -> 'amount', 'preco', it -> 'item_price', 'sku', it ->> 'item_sku'))
              from jsonb_array_elements(case when jsonb_typeof(d.raw -> 'item') = 'array'
                                             then d.raw -> 'item' else '[]'::jsonb end) it), '[]'::jsonb),
    'pedido', v_p,
    'responsavel', d.responsavel,
    'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = d.responsavel),
    'eu', auth.uid(),
    'conversa', (select jsonb_build_object('conversation_id', c.conversation_id, 'mensagens', c.mensagens)
                   from public.shopee_posvenda_conversas c
                  where c.pedido = d.order_sn order by c.ultima_em desc nulls last limit 1));
end $$;

create or replace function public.carbo_shopee_posvenda_conversa(p_conversa text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.shopee_posvenda_conversas; v_p jsonb;
begin
  perform public.carbo_atend_exige_app();
  select * into c from public.shopee_posvenda_conversas where conversation_id = p_conversa;
  if not found then
    raise exception 'Conversa % não está no espelho.', p_conversa using errcode = 'P0002';
  end if;
  if c.pedido is not null then
    select to_jsonb(x) - 'chave' into v_p from public.shopee_posvenda_pedidos(array[c.pedido]) x limit 1;
  end if;
  return jsonb_build_object(
    'conversation_id', c.conversation_id, 'comprador', c.comprador, 'nao_lidas', c.nao_lidas,
    'verificado_em', c.visto_em, 'pedido_sn', c.pedido, 'pedido', v_p,
    'esperando', (c.ultima_de_vendedor is false and c.ultimo_comprador_em >= now() - interval '30 days'),
    'responsavel', c.responsavel,
    'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = c.responsavel),
    'eu', auth.uid(),
    'devolucoes', coalesce((select jsonb_agg(jsonb_build_object('return_sn', d.return_sn, 'status', d.status,
                                                                'motivo', d.motivo) order by d.criada_em desc)
                              from public.shopee_posvenda_devolucoes d
                             where c.pedido is not null and d.order_sn = c.pedido), '[]'::jsonb),
    'mensagens', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', m.message_id, 'de_vendedor', m.de_vendedor, 'tipo', m.tipo, 'texto', m.texto,
                    'em', m.enviada_em) order by m.enviada_em, m.message_id)
                  from public.shopee_posvenda_msgs m where m.conversation_id = c.conversation_id), '[]'::jsonb));
end $$;

create or replace function public.carbo_shopee_posvenda_assumir(p_tipo text, p_ref text, p_dono_visto uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_dono uuid; v_achou boolean := false; v_nome text;
begin
  perform public.carbo_atend_exige_app();
  if p_tipo = 'devolucao' then
    select responsavel, true into v_dono, v_achou from public.shopee_posvenda_devolucoes
     where return_sn = p_ref for update;
  elsif p_tipo = 'conversa' then
    select responsavel, true into v_dono, v_achou from public.shopee_posvenda_conversas
     where conversation_id = p_ref for update;
  else
    raise exception 'Tipo desconhecido: %', p_tipo using errcode = '22023';
  end if;
  if not coalesce(v_achou, false) then
    raise exception 'Não está no espelho.' using errcode = 'P0002';
  end if;
  if v_dono = auth.uid() then
    return jsonb_build_object('ok', true, 'mudou', false);
  end if;
  if v_dono is distinct from p_dono_visto then
    select full_name into v_nome from public.profiles where id = v_dono;
    raise exception 'mudou_de_dono: %', coalesce(v_nome, 'outra pessoa') using errcode = 'P0001';
  end if;
  perform public.carbo_atend_dar_mkt('shopee', p_tipo, p_ref, null, v_dono, auth.uid(), 'assumiu', auth.uid());
  return jsonb_build_object('ok', true, 'mudou', true);
end $$;

do $grants$
begin
  revoke execute on function public.carbo_shopee_posvenda_lista(text, text, int, int, text) from anon, public;
  revoke execute on function public.carbo_shopee_posvenda_devolucao(text) from anon, public;
  revoke execute on function public.carbo_shopee_posvenda_conversa(text) from anon, public;
  revoke execute on function public.carbo_shopee_posvenda_assumir(text, text, uuid) from anon, public;
  grant execute on function public.carbo_shopee_posvenda_lista(text, text, int, int, text) to authenticated;
  grant execute on function public.carbo_shopee_posvenda_devolucao(text) to authenticated;
  grant execute on function public.carbo_shopee_posvenda_conversa(text) to authenticated;
  grant execute on function public.carbo_shopee_posvenda_assumir(text, text, uuid) to authenticated;
end $grants$;

-- ── O cron ─────────────────────────────────────────────────────────────────
-- Minuto 16/31/46/01, fora dos */5 do ecommerce-sync (que renova o token da
-- Shopee). Timeout de 150 s, MAIOR que o orçamento de 100 s da função.
-- ⚠️ O segredo é COPIADO de um job que funciona, nunca escrito aqui.
do $cron$
declare v_secret text; v_cmd text; j bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where jobname = 'bling2-sync-incremental' limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261221000000', 'cron shopee-posvenda-15min', false,
            'Não consegui ler o X-Cron-Secret do bling2-sync-incremental — agende pelo bloco do chat.');
    return;
  end if;
  for j in select jobid from cron.job where jobname = 'shopee-posvenda-15min' loop
    perform cron.unschedule(j);
  end loop;
  v_cmd := format(
    'select net.http_post(url := %L, headers := jsonb_build_object(%L, %L, %L, %L), body := %L::jsonb, timeout_milliseconds := 150000) as request_id;',
    'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/shopee-posvenda',
    'Content-Type', 'application/json',
    'X-Cron-Secret', v_secret,
    '{"sincronizar":true,"source":"cron"}'
  );
  perform cron.schedule('shopee-posvenda-15min', '1-59/15 * * * *', v_cmd);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261221000000', 'cron shopee-posvenda-15min', true, 'agendado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261221000000', 'cron shopee-posvenda-15min', false, sqlerrm);
end $cron$;
