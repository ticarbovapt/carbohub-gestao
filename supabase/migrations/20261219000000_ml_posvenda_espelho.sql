-- ═══════════════════════════════════════════════════════════════════════════
-- Etapa 5b da célula de atendimento — ESPELHO do pós-venda do Mercado Livre
-- (docs/atendimento-celula/PLANO.md)
--
-- A sonda (5a, 01/12) provou que o token das DUAS contas (LogHouse e Full) lê
-- reclamações, o detalhe delas, as mensagens de dentro delas e as mensagens
-- pós-venda. Aqui elas passam a morar no nosso banco, para o Atendimento LER.
-- Responder pelo sistema é a 5c (escreve no ML) — nada aqui escreve lá.
--
--   ml_posvenda_claims       uma linha por reclamação (o item da busca + o /detail)
--   ml_posvenda_claim_msgs   as mensagens de dentro da reclamação
--   ml_posvenda_packs        uma linha por conversa pós-venda (pack ou pedido)
--   ml_posvenda_pack_msgs    as mensagens da conversa
--   ml_posvenda_sync_log     o desfecho de cada rodada (faxina de 14 dias)
--
-- Quem ESCREVE é só a edge function `ml-posvenda` (service role), pelo cron
-- `ml-posvenda-15min`. Quem LÊ é a tela /mercado-livre do Atendimento, pelas
-- funções `carbo_ml_posvenda_*` (jsonb, paginadas, guardadas pelo app).
--
-- ⚠️ RLS ligada e SEM policy: as mensagens trazem o que o comprador escreveu.
--    O portal de lojas e o de licenciados usam a MESMA `profiles`.
-- ⚠️ O pedido de cada reclamação/conversa vem de `ecommerce_orders` NA LEITURA
--    (o `resource_id` é o id do pedido; a conversa é o `pack_id`, que é o
--    `platform_order_number`). Nada é copiado: o pedido continua num lugar só.
-- ⚠️ Tolerante: o cron que não agendar fica em `carbo_migracao_log`, nunca
--    aborta a migração.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── Reclamações ────────────────────────────────────────────────────────────
create table if not exists public.ml_posvenda_claims (
  claim_id          bigint primary key,
  platform_key      text not null,
  seller_id         bigint not null,
  resource          text,
  resource_id       text,
  parent_id         text,
  status            text,
  type              text,
  stage             text,
  reason_id         text,
  fulfilled         boolean,
  quantity_type     text,
  date_created      timestamptz,
  last_updated      timestamptz,
  -- do /detail (o que o ML escreve em português para o vendedor)
  acao_responsavel  text,
  prazo             timestamptz,
  titulo            text,
  descricao         text,
  problema          text,
  raw               jsonb,
  detalhe           jsonb,
  detalhe_em        timestamptz,
  detalhe_erro      text,
  sincronizado_em   timestamptz not null default now()
);
create index if not exists ml_posvenda_claims_conta_idx
  on public.ml_posvenda_claims (seller_id, last_updated desc);
create index if not exists ml_posvenda_claims_abertas_idx
  on public.ml_posvenda_claims (status, last_updated desc);
create index if not exists ml_posvenda_claims_recurso_idx
  on public.ml_posvenda_claims (resource_id);

create table if not exists public.ml_posvenda_claim_msgs (
  claim_id       bigint not null references public.ml_posvenda_claims(claim_id) on delete cascade,
  chave          text not null,
  sender_role    text,
  receiver_role  text,
  mensagem       text,
  enviada_em     timestamptz,
  anexos         jsonb,
  raw            jsonb,
  gravada_em     timestamptz not null default now(),
  primary key (claim_id, chave)
);

-- ── Conversas pós-venda (mensagens do pedido) ──────────────────────────────
create table if not exists public.ml_posvenda_packs (
  pack_id         text not null,
  seller_id       bigint not null,
  platform_key    text not null,
  nao_lidas       int not null default 0,
  mensagens       int not null default 0,
  ultima_msg_em   timestamptz,
  status_conversa text,
  verificado_em   timestamptz,
  erro            text,
  primary key (pack_id, seller_id)
);
create index if not exists ml_posvenda_packs_ultima_idx
  on public.ml_posvenda_packs (ultima_msg_em desc nulls last);

create table if not exists public.ml_posvenda_pack_msgs (
  msg_id        text primary key,
  pack_id       text not null,
  seller_id     bigint not null,
  de_vendedor   boolean,
  texto         text,
  enviada_em    timestamptz,
  lida_em       timestamptz,
  anexos        jsonb,
  raw           jsonb,
  gravada_em    timestamptz not null default now()
);
create index if not exists ml_posvenda_pack_msgs_pack_idx
  on public.ml_posvenda_pack_msgs (pack_id, seller_id, enviada_em);

create table if not exists public.ml_posvenda_sync_log (
  id          bigserial primary key,
  em          timestamptz not null default now(),
  conta       text,
  ok          boolean not null,
  resumo      jsonb,
  erro        text
);
create index if not exists ml_posvenda_sync_log_em_idx on public.ml_posvenda_sync_log (em desc);

do $rls$
declare t text;
begin
  foreach t in array array['ml_posvenda_claims','ml_posvenda_claim_msgs','ml_posvenda_packs',
                           'ml_posvenda_pack_msgs','ml_posvenda_sync_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $rls$;

-- ── O que a sincronização precisa (só service role) ────────────────────────

-- Reclamações cujo detalhe falta ou envelheceu: nova, mudou depois da última
-- leitura, ou aberta e lida há mais de 6 h (prazo e "quem age" mudam sozinhos).
create or replace function public.ml_posvenda_claims_a_detalhar(p_seller bigint, p_limite int default 25)
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(c.claim_id order by c.ordem, c.last_updated desc), '[]'::jsonb)
    from (
      select claim_id, last_updated,
             case when detalhe_em is null then 0 when status = 'opened' then 1 else 2 end as ordem
        from public.ml_posvenda_claims
       where seller_id = p_seller
         and (detalhe_em is null
              or detalhe_em < last_updated
              or (status = 'opened' and detalhe_em < now() - interval '6 hours'))
       order by 3, last_updated desc nulls last
       limit greatest(1, least(coalesce(p_limite, 25), 200))
    ) c;
$$;

-- Conversas a conferir: as de pedidos dos últimos 30 dias e as que tiveram
-- mensagem nos últimos 14, nunca vistas primeiro, depois as vistas há mais
-- de 3 h. As NÃO LIDAS a função busca à parte, sempre.
create or replace function public.ml_posvenda_packs_a_verificar(
  p_seller bigint, p_platform text, p_limite int default 40)
returns jsonb
language sql stable security definer set search_path = public as $$
  with cand as (
    select o.platform_order_number as pack_id, max(o.ordered_at) as ref
      from public.ecommerce_orders o
     where o.platform = p_platform
       and o.ordered_at > now() - interval '30 days'
       and coalesce(o.platform_order_number, '') <> ''
     group by o.platform_order_number
    union all
    select p.pack_id, p.ultima_msg_em
      from public.ml_posvenda_packs p
     where p.seller_id = p_seller
       and p.ultima_msg_em > now() - interval '14 days'
  ), uma as (
    select pack_id, max(ref) as ref from cand group by pack_id
  )
  select coalesce(jsonb_agg(x.pack_id order by x.ordem, x.ref desc), '[]'::jsonb)
    from (
      select u.pack_id, u.ref, case when p.verificado_em is null then 0 else 1 end as ordem
        from uma u
        left join public.ml_posvenda_packs p on p.pack_id = u.pack_id and p.seller_id = p_seller
       where p.verificado_em is null or p.verificado_em < now() - interval '3 hours'
       order by 3, u.ref desc nulls last
       limit greatest(1, least(coalesce(p_limite, 40), 300))
    ) x;
$$;

-- Recalcula o resumo da conversa a partir das mensagens gravadas.
create or replace function public.ml_posvenda_pack_resumir(p_pack text, p_seller bigint)
returns void
language sql security definer set search_path = public as $$
  update public.ml_posvenda_packs p
     set mensagens     = s.n,
         ultima_msg_em = s.ultima
    from (select count(*)::int as n, max(enviada_em) as ultima
            from public.ml_posvenda_pack_msgs
           where pack_id = p_pack and seller_id = p_seller) s
   where p.pack_id = p_pack and p.seller_id = p_seller;
$$;

revoke execute on function public.ml_posvenda_claims_a_detalhar(bigint, int) from anon, public, authenticated;
revoke execute on function public.ml_posvenda_packs_a_verificar(bigint, text, int) from anon, public, authenticated;
revoke execute on function public.ml_posvenda_pack_resumir(text, bigint) from anon, public, authenticated;
grant execute on function public.ml_posvenda_claims_a_detalhar(bigint, int) to service_role;
grant execute on function public.ml_posvenda_packs_a_verificar(bigint, text, int) to service_role;
grant execute on function public.ml_posvenda_pack_resumir(text, bigint) to service_role;

-- ── Leitura do pedido (interna) ────────────────────────────────────────────
-- O pedido do ML pelo id do pedido OU pelo pack (`pedidos` = todos os do pack). Uma leitura para a página
-- inteira: os ids entram num array, nunca uma consulta por linha.
create or replace function public.ml_posvenda_pedidos(p_ids text[])
returns table (chave text, platform text, pedido text, pack text, produtos text,
               unidades numeric, total numeric, status text, comprado_em timestamptz,
               comprador text, pedidos text[])
language sql stable security definer set search_path = public as $$
  with ids as (select distinct unnest(p_ids) as id),
  linhas as (
    select o.*, public.ecommerce_pedido_raiz(o.platform, o.order_id) as raiz
      from public.ecommerce_orders o
     where o.platform in ('mercadolivre', 'mercadolivre_full')
       and (public.ecommerce_pedido_raiz(o.platform, o.order_id) = any(p_ids)
            or o.platform_order_number = any(p_ids))
  )
  select i.id,
         min(l.platform),
         min(l.raiz),
         min(l.platform_order_number),
         string_agg(distinct coalesce(l.product_name, '—'), ' · '),
         sum(coalesce(l.quantity, 0)),
         sum(coalesce(l.total, 0)),
         max(l.status),
         min(l.ordered_at),
         max(nullif(coalesce(l.raw -> 'buyer' ->> 'nickname',
                             btrim(concat_ws(' ', l.raw -> 'buyer' ->> 'first_name',
                                                  l.raw -> 'buyer' ->> 'last_name'))), '')),
         array_agg(distinct l.raiz)
    from ids i
    join linhas l on l.raiz = i.id or l.platform_order_number = i.id
   group by i.id;
$$;
revoke execute on function public.ml_posvenda_pedidos(text[]) from anon, public, authenticated;

-- ── A tela (Atendimento) ───────────────────────────────────────────────────
-- p_aba: 'abertas' (reclamações abertas) · 'reclamacoes' (todas) · 'mensagens'
-- p_conta: 'mercadolivre' | 'mercadolivre_full' | null (as duas)
create or replace function public.carbo_ml_posvenda_lista(
  p_aba text default 'abertas',
  p_conta text default null,
  p_busca text default null,
  p_pagina int default 1,
  p_por_pagina int default 50)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_aba   text := coalesce(nullif(p_aba, ''), 'abertas');
  v_por   int  := greatest(1, least(coalesce(p_por_pagina, 50), 100));
  v_off   int  := (greatest(1, coalesce(p_pagina, 1)) - 1) * v_por;
  v_busca text := nullif(btrim(lower(coalesce(p_busca, ''))), '');
  v_total int;
  v_itens jsonb;
  v_cont  jsonb;
  v_sync  jsonb;
begin
  perform public.carbo_atend_exige_app();

  if v_aba not in ('abertas', 'reclamacoes', 'mensagens') then
    raise exception 'Aba desconhecida: %', v_aba using errcode = '22023';
  end if;

  if v_aba in ('abertas', 'reclamacoes') then
    with achados as materialized (
      -- a busca por produto/comprador, UMA varredura (nunca uma por linha)
      select o.platform, public.ecommerce_pedido_raiz(o.platform, o.order_id) as raiz, o.platform_order_number as pack
        from public.ecommerce_orders o
       where v_busca is not null
         and o.platform in ('mercadolivre', 'mercadolivre_full')
         and (lower(coalesce(o.product_name, '')) like '%' || v_busca || '%'
              or lower(coalesce(o.raw -> 'buyer' ->> 'nickname', '')) like '%' || v_busca || '%')
    ), base as (
      select c.*
        from public.ml_posvenda_claims c
       where (p_conta is null or c.platform_key = p_conta)
         and (v_aba = 'reclamacoes' or c.status = 'opened')
         and (v_busca is null
              or c.claim_id::text = v_busca
              or c.resource_id = v_busca
              or lower(coalesce(c.titulo, '')) like '%' || v_busca || '%'
              or lower(coalesce(c.problema, '')) like '%' || v_busca || '%'
              or c.resource_id in (select a.raiz from achados a))
    ), pagina as (
      select b.*
        from base b
       order by case when v_aba = 'abertas' and b.acao_responsavel = 'seller' then 0 else 1 end,
                case when v_aba = 'abertas' then b.prazo end asc nulls last,
                b.last_updated desc nulls last, b.claim_id desc
       limit v_por offset v_off
    ), ped as (
      select * from public.ml_posvenda_pedidos(array(select resource_id from pagina where resource_id is not null))
    )
    select (select count(*) from base),
           coalesce(jsonb_agg(jsonb_build_object(
             'claim_id', p.claim_id, 'conta', p.platform_key, 'status', p.status,
             'tipo', p.type, 'etapa', p.stage, 'motivo', p.reason_id,
             'acao_responsavel', p.acao_responsavel, 'prazo', p.prazo,
             'titulo', p.titulo, 'problema', p.problema,
             'criada_em', p.date_created, 'atualizada_em', p.last_updated,
             'recurso', p.resource, 'pedido_id', p.resource_id,
             'mensagens', (select count(*) from public.ml_posvenda_claim_msgs m where m.claim_id = p.claim_id),
             'pedido', (select to_jsonb(x) - 'chave' from ped x where x.chave = p.resource_id)
           ) order by case when v_aba = 'abertas' and p.acao_responsavel = 'seller' then 0 else 1 end,
                      case when v_aba = 'abertas' then p.prazo end asc nulls last,
                      p.last_updated desc nulls last, p.claim_id desc), '[]'::jsonb)
      into v_total, v_itens
      from pagina p;
  else
    with achados as materialized (
      -- a busca por produto/comprador, UMA varredura (nunca uma por linha)
      select o.platform, public.ecommerce_pedido_raiz(o.platform, o.order_id) as raiz, o.platform_order_number as pack
        from public.ecommerce_orders o
       where v_busca is not null
         and o.platform in ('mercadolivre', 'mercadolivre_full')
         and (lower(coalesce(o.product_name, '')) like '%' || v_busca || '%'
              or lower(coalesce(o.raw -> 'buyer' ->> 'nickname', '')) like '%' || v_busca || '%')
    ), base as (
      select pk.*
        from public.ml_posvenda_packs pk
       where pk.mensagens > 0
         and (p_conta is null or pk.platform_key = p_conta)
         and (v_busca is null
              or pk.pack_id = v_busca
              or exists (select 1 from public.ml_posvenda_pack_msgs m
                          where m.pack_id = pk.pack_id and m.seller_id = pk.seller_id
                            and lower(coalesce(m.texto, '')) like '%' || v_busca || '%')
              or pk.pack_id in (select a.pack from achados a)
              or pk.pack_id in (select a.raiz from achados a))
    ), pagina as (
      select b.*
        from base b
       order by (b.nao_lidas > 0) desc, b.ultima_msg_em desc nulls last, b.pack_id
       limit v_por offset v_off
    ), ped as (
      select * from public.ml_posvenda_pedidos(array(select pack_id from pagina))
    )
    select (select count(*) from base),
           coalesce(jsonb_agg(jsonb_build_object(
             'pack_id', p.pack_id, 'seller_id', p.seller_id, 'conta', p.platform_key,
             'nao_lidas', p.nao_lidas, 'mensagens', p.mensagens, 'ultima_msg_em', p.ultima_msg_em,
             'ultima', (select jsonb_build_object('texto', left(m.texto, 200), 'de_vendedor', m.de_vendedor)
                          from public.ml_posvenda_pack_msgs m
                         where m.pack_id = p.pack_id and m.seller_id = p.seller_id
                         order by m.enviada_em desc nulls last limit 1),
             'pedido', (select to_jsonb(x) - 'chave' from ped x where x.chave = p.pack_id)
           ) order by (p.nao_lidas > 0) desc, p.ultima_msg_em desc nulls last, p.pack_id), '[]'::jsonb)
      into v_total, v_itens
      from pagina p;
  end if;

  select jsonb_build_object(
           'abertas',          count(*) filter (where c.status = 'opened'),
           'vendedor_age',     count(*) filter (where c.status = 'opened' and c.acao_responsavel = 'seller'),
           'vencendo',         count(*) filter (where c.status = 'opened' and c.acao_responsavel = 'seller'
                                                  and c.prazo < now() + interval '24 hours'),
           'reclamacoes',      count(*),
           'mensagens',        (select count(*) from public.ml_posvenda_packs pk
                                 where pk.mensagens > 0 and (p_conta is null or pk.platform_key = p_conta)),
           'nao_lidas',        (select count(*) from public.ml_posvenda_packs pk
                                 where pk.nao_lidas > 0 and (p_conta is null or pk.platform_key = p_conta)))
    into v_cont
    from public.ml_posvenda_claims c
   where p_conta is null or c.platform_key = p_conta;

  select coalesce(jsonb_object_agg(s.conta, jsonb_build_object('em', s.em, 'ok', s.ok, 'erro', s.erro)), '{}'::jsonb)
    into v_sync
    from (select distinct on (conta) conta, em, ok, erro
            from public.ml_posvenda_sync_log
           where conta is not null
           order by conta, em desc) s;

  return jsonb_build_object('aba', v_aba, 'total', v_total, 'pagina', greatest(1, coalesce(p_pagina, 1)),
                            'por_pagina', v_por, 'itens', v_itens, 'contagens', v_cont,
                            'sincronizacao', v_sync);
end $$;

create or replace function public.carbo_ml_posvenda_reclamacao(p_claim bigint)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c   public.ml_posvenda_claims;
  v_p jsonb;
begin
  perform public.carbo_atend_exige_app();
  select * into c from public.ml_posvenda_claims where claim_id = p_claim;
  if not found then
    raise exception 'Reclamação % não está no espelho.', p_claim using errcode = 'P0002';
  end if;
  select to_jsonb(x) - 'chave' into v_p
    from public.ml_posvenda_pedidos(array[c.resource_id]) x limit 1;

  return jsonb_build_object(
    'claim_id', c.claim_id, 'conta', c.platform_key, 'status', c.status, 'tipo', c.type,
    'etapa', c.stage, 'motivo', c.reason_id, 'acao_responsavel', c.acao_responsavel,
    'prazo', c.prazo, 'titulo', c.titulo, 'descricao', c.descricao, 'problema', c.problema,
    'criada_em', c.date_created, 'atualizada_em', c.last_updated, 'recurso', c.resource,
    'pedido_id', c.resource_id, 'resolucao', c.raw -> 'resolution', 'detalhe_em', c.detalhe_em,
    'detalhe_erro', c.detalhe_erro, 'pedido', v_p,
    'mensagens', coalesce((select jsonb_agg(jsonb_build_object(
                    'de', m.sender_role, 'para', m.receiver_role, 'texto', m.mensagem,
                    'em', m.enviada_em,
                    'anexos', coalesce(jsonb_array_length(case when jsonb_typeof(m.anexos) = 'array' then m.anexos end), 0))
                    order by m.enviada_em, m.chave)
                  from public.ml_posvenda_claim_msgs m where m.claim_id = c.claim_id), '[]'::jsonb),
    'conversa', (select jsonb_build_object('pack_id', pk.pack_id, 'seller_id', pk.seller_id, 'mensagens', pk.mensagens)
                   from public.ml_posvenda_packs pk
                  where pk.seller_id = c.seller_id and pk.mensagens > 0
                    and (pk.pack_id = c.resource_id or pk.pack_id = v_p ->> 'pack')
                  order by pk.mensagens desc
                  limit 1));
end $$;

create or replace function public.carbo_ml_posvenda_conversa(p_pack text, p_seller bigint)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  pk  public.ml_posvenda_packs;
  v_p jsonb;
begin
  perform public.carbo_atend_exige_app();
  select * into pk from public.ml_posvenda_packs where pack_id = p_pack and seller_id = p_seller;
  if not found then
    raise exception 'Conversa % não está no espelho.', p_pack using errcode = 'P0002';
  end if;
  select to_jsonb(x) - 'chave' into v_p from public.ml_posvenda_pedidos(array[p_pack]) x limit 1;

  return jsonb_build_object(
    'pack_id', pk.pack_id, 'seller_id', pk.seller_id, 'conta', pk.platform_key,
    'nao_lidas', pk.nao_lidas, 'verificado_em', pk.verificado_em, 'pedido', v_p,
    'reclamacoes', coalesce((select jsonb_agg(jsonb_build_object('claim_id', c.claim_id, 'status', c.status,
                                                                 'titulo', c.titulo) order by c.date_created desc)
                               from public.ml_posvenda_claims c
                              where c.seller_id = pk.seller_id
                                and (c.resource_id = pk.pack_id
                                     or c.resource_id in (select jsonb_array_elements_text(coalesce(v_p -> 'pedidos', '[]'::jsonb))))), '[]'::jsonb),
    'mensagens', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', m.msg_id, 'de_vendedor', m.de_vendedor, 'texto', m.texto, 'em', m.enviada_em,
                    'lida_em', m.lida_em,
                    'anexos', coalesce(jsonb_array_length(case when jsonb_typeof(m.anexos) = 'array' then m.anexos end), 0))
                    order by m.enviada_em, m.msg_id)
                  from public.ml_posvenda_pack_msgs m
                 where m.pack_id = pk.pack_id and m.seller_id = pk.seller_id), '[]'::jsonb));
end $$;

revoke execute on function public.carbo_ml_posvenda_lista(text, text, text, int, int) from anon, public;
revoke execute on function public.carbo_ml_posvenda_reclamacao(bigint) from anon, public;
revoke execute on function public.carbo_ml_posvenda_conversa(text, bigint) from anon, public;
grant execute on function public.carbo_ml_posvenda_lista(text, text, text, int, int) to authenticated;
grant execute on function public.carbo_ml_posvenda_reclamacao(bigint) to authenticated;
grant execute on function public.carbo_ml_posvenda_conversa(text, bigint) to authenticated;

-- ── O cron ─────────────────────────────────────────────────────────────────
-- Minuto 13/28/43/58: ímpar-ish, fora dos */5 do ecommerce-sync (que também
-- fala com o ML — o 429 é por aplicação). Timeout de 150 s, MAIOR que o
-- orçamento de 100 s da função (lição da 20261170).
-- ⚠️ O segredo é COPIADO de um job que funciona, nunca escrito aqui.
-- ⚠️ Não agendou ⇒ fica no carbo_migracao_log; a migração segue.
do $cron$
declare v_secret text; v_cmd text; j bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where jobname = 'bling2-sync-incremental' limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261219000000', 'cron ml-posvenda-15min', false,
            'Não consegui ler o X-Cron-Secret do bling2-sync-incremental — agende pelo bloco do chat.');
    return;
  end if;
  for j in select jobid from cron.job where jobname = 'ml-posvenda-15min' loop
    perform cron.unschedule(j);
  end loop;
  v_cmd := format(
    'select net.http_post(url := %L, headers := jsonb_build_object(%L, %L, %L, %L), body := %L::jsonb, timeout_milliseconds := 150000) as request_id;',
    'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/ml-posvenda',
    'Content-Type', 'application/json',
    'X-Cron-Secret', v_secret,
    '{"sincronizar":true,"source":"cron"}'
  );
  perform cron.schedule('ml-posvenda-15min', '13-59/15 * * * *', v_cmd);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261219000000', 'cron ml-posvenda-15min', true, 'agendado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261219000000', 'cron ml-posvenda-15min', false, sqlerrm);
end $cron$;
