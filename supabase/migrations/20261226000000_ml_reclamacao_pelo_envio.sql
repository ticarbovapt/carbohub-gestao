-- ═══════════════════════════════════════════════════════════════════════════
-- Mercado Livre · pós-venda: a reclamação que aponta para o ENVIO
-- (Etapa 5 da célula, docs/atendimento-celula/PLANO.md)
--
-- Achado pelo dono do processo em 01/12/2026: várias reclamações abriam com
-- "Internal Server Error" e sem pedido, comprador nem total. Medido
-- (supabase/consultas/ml_posvenda_erros_detalhe.sql):
--
--   cancel_purchase · resource = shipment   16 reclamações · 13 com erro · 0 pedido achado
--   mediations      · resource = shipment    1 reclamação  ·  0 pedido achado
--   as de resource = order                   todas com pedido
--
-- 1. ⚠️ Nessas o `resource_id` é o ENVIO (11 dígitos), não o pedido — e as
--    13 casaram, cada uma, com EXATAMENTE um pedido por
--    `ecommerce_orders.raw -> 'shipping' ->> 'id'`. A reclamação ganha
--    `pedido_ref` (o pedido de verdade, resolvido por gatilho e indexado), e
--    as telas passam a ler `coalesce(pedido_ref, resource_id)`.
-- 2. O ML não tem `/detail` para reclamação de CANCELAMENTO (500 em todas):
--    o robô deixa de chamar isso de erro, e o que já foi gravado é limpo.
-- ⚠️ As trocas são no TEXTO VIVO das funções e da visão. Tolerante: troca
--    que não bate vai a `carbo_migracao_log` e segue, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

alter table public.ml_posvenda_claims add column if not exists pedido_ref text;

create index if not exists ecommerce_orders_ml_envio_idx
  on public.ecommerce_orders ((raw -> 'shipping' ->> 'id'))
  where platform in ('mercadolivre', 'mercadolivre_full');

create index if not exists ml_posvenda_claims_pedido_ref_idx
  on public.ml_posvenda_claims (pedido_ref);

-- O pedido de uma reclamação: o próprio recurso, ou o pedido do ENVIO.
create or replace function public.ml_posvenda_claim_pedido(p_resource text, p_id text)
returns text
language sql stable security definer set search_path = public as $$
  select case
    when p_id is null then null
    when p_resource = 'shipment' then
      (select public.ecommerce_pedido_raiz(o.platform, o.order_id)
         from public.ecommerce_orders o
        where o.platform in ('mercadolivre', 'mercadolivre_full')
          and o.raw -> 'shipping' ->> 'id' = p_id
        order by o.ordered_at desc nulls last
        limit 1)
    else p_id
  end;
$$;
revoke execute on function public.ml_posvenda_claim_pedido(text, text) from anon, public, authenticated;

-- ⚠️ Nunca derruba a gravação do espelho: erro aqui deixa `pedido_ref` como estava.
create or replace function public.ml_posvenda_claim_resolve_pedido()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op = 'INSERT'
       or new.resource is distinct from old.resource
       or new.resource_id is distinct from old.resource_id
       or (new.pedido_ref is null and new.resource = 'shipment') then
      new.pedido_ref := public.ml_posvenda_claim_pedido(new.resource, new.resource_id);
    end if;
  exception when others then
    null;
  end;
  return new;
end $$;

drop trigger if exists trg_ml_posvenda_claim_pedido on public.ml_posvenda_claims;
create trigger trg_ml_posvenda_claim_pedido
  before insert or update on public.ml_posvenda_claims
  for each row execute function public.ml_posvenda_claim_resolve_pedido();

-- O que já está gravado: pedido resolvido, e o 500 do cancelamento deixa de ser erro.
do $refaz$
declare v_p int; v_e int;
begin
  update public.ml_posvenda_claims c
     set pedido_ref = public.ml_posvenda_claim_pedido(c.resource, c.resource_id)
   where c.pedido_ref is distinct from public.ml_posvenda_claim_pedido(c.resource, c.resource_id);
  get diagnostics v_p = row_count;

  update public.ml_posvenda_claims
     set detalhe_erro = null
   where type in ('cancel_purchase', 'cancel_sale')
     and detalhe_erro = 'Internal Server Error';
  get diagnostics v_e = row_count;

  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261226000000', 'ml: pedido pelo envio', true,
          format('%s reclamações com pedido resolvido · %s erros de cancelamento limpos', v_p, v_e));
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261226000000', 'ml: pedido pelo envio', false, sqlerrm);
end $refaz$;

-- ── As trocas no texto VIVO ─────────────────────────────────────────────
do $trocas$
declare
  t record;
  v_def text;
  v_n int;
  v_alvo text;
begin
  for t in
    select * from (values
      -- carbo_ml_posvenda_lista
      ('public.carbo_ml_posvenda_lista(text,text,text,integer,integer,text)', 1,
       'or c.resource_id = v_busca',
       'or v_busca in (c.resource_id, c.pedido_ref)'),
      ('public.carbo_ml_posvenda_lista(text,text,text,integer,integer,text)', 1,
       'or c.resource_id in (select a.raiz from achados a))',
       'or coalesce(c.pedido_ref, c.resource_id) in (select a.raiz from achados a))'),
      ('public.carbo_ml_posvenda_lista(text,text,text,integer,integer,text)', 1,
       'array(select resource_id from pagina where resource_id is not null)',
       'array(select coalesce(pedido_ref, resource_id) from pagina where coalesce(pedido_ref, resource_id) is not null)'),
      ('public.carbo_ml_posvenda_lista(text,text,text,integer,integer,text)', 1,
       '''pedido_id'', p.resource_id',
       '''pedido_id'', coalesce(p.pedido_ref, p.resource_id)'),
      ('public.carbo_ml_posvenda_lista(text,text,text,integer,integer,text)', 1,
       'x.chave = p.resource_id)',
       'x.chave = coalesce(p.pedido_ref, p.resource_id))'),
      -- carbo_ml_posvenda_reclamacao
      ('public.carbo_ml_posvenda_reclamacao(bigint)', 1,
       'ml_posvenda_pedidos(array[c.resource_id])',
       'ml_posvenda_pedidos(array[coalesce(c.pedido_ref, c.resource_id)])'),
      ('public.carbo_ml_posvenda_reclamacao(bigint)', 1,
       '''pedido_id'', c.resource_id',
       '''pedido_id'', coalesce(c.pedido_ref, c.resource_id)'),
      ('public.carbo_ml_posvenda_reclamacao(bigint)', 1,
       'pk.pack_id = c.resource_id or',
       'pk.pack_id = coalesce(c.pedido_ref, c.resource_id) or'),
      -- carbo_ml_posvenda_conversa
      ('public.carbo_ml_posvenda_conversa(text,bigint)', 1,
       '(c.resource_id = pk.pack_id',
       '(coalesce(c.pedido_ref, c.resource_id) = pk.pack_id'),
      ('public.carbo_ml_posvenda_conversa(text,bigint)', 1,
       'or c.resource_id in (select jsonb_array_elements_text',
       'or coalesce(c.pedido_ref, c.resource_id) in (select jsonb_array_elements_text')
    ) as x(fn, vezes, de, para)
  loop
    begin
      v_alvo := t.fn || ' · ' || left(t.de, 60);
      v_def := pg_get_functiondef(t.fn::regprocedure);
      v_n := (length(v_def) - length(replace(v_def, t.de, ''))) / length(t.de);
      if v_n = 0 and position(t.para in v_def) > 0 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261226000000', v_alvo, true, 'já trocado');
        continue;
      end if;
      if v_n <> t.vezes then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261226000000', v_alvo, false, format('esperava %s ocorrência(s), achei %s', t.vezes, v_n));
        continue;
      end if;
      execute replace(v_def, t.de, t.para);
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261226000000', v_alvo, true, 'trocado');
    exception when others then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261226000000', v_alvo, false, sqlerrm);
    end;
  end loop;
end $trocas$;

-- A visão única dos itens de marketplace (Minha fila, carga, escalados).
do $visao$
declare v_def text; v_novo text;
begin
  v_def := pg_get_viewdef('public.carbo_atend_mkt_itens'::regclass, true);
  v_novo := replace(v_def, 'c.resource_id AS pedido,', 'COALESCE(c.pedido_ref, c.resource_id) AS pedido,');
  v_novo := replace(v_novo, 'COALESCE(c.titulo, ''Reclamação ''::text || c.claim_id) AS titulo',
    'COALESCE(c.titulo, CASE WHEN c.type = ANY (ARRAY[''cancel_purchase''::text, ''cancel_sale''::text]) '
    || 'THEN ''Compra cancelada''::text ELSE ''Reclamação ''::text || c.claim_id END) AS titulo');
  if v_novo = v_def then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261226000000', 'carbo_atend_mkt_itens', position('pedido_ref' in v_def) > 0,
            case when position('pedido_ref' in v_def) > 0 then 'já trocado' else 'nenhuma troca bateu' end);
    return;
  end if;
  execute 'create or replace view public.carbo_atend_mkt_itens as ' || v_novo;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261226000000', 'carbo_atend_mkt_itens', true,
          case when position('pedido_ref' in v_novo) > 0 and position('Compra cancelada' in v_novo) > 0
               then 'pedido e título trocados' else 'troca PARCIAL' end);
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261226000000', 'carbo_atend_mkt_itens', false, sqlerrm);
end $visao$;

notify pgrst, 'reload schema';
