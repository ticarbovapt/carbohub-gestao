-- ═══════════════════════════════════════════════════════════════════════════
-- Mercado Livre · pós-venda: por que tantas reclamações dizem
-- "Internal Server Error" e não mostram pedido nem mensagens (01/12/2026).
-- Só LEITURA. Rode bloco a bloco no SQL Editor.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — onde o erro aparece: por tipo, recurso e situação.
select c.type, c.resource, c.status,
       count(*)                                           as reclamacoes,
       count(*) filter (where c.detalhe_erro is not null) as com_erro,
       count(*) filter (where (select count(*) from public.ml_posvenda_claim_msgs m
                                where m.claim_id = c.claim_id) > 0) as com_mensagens,
       count(*) filter (where exists (select 1 from public.ml_posvenda_pedidos(array[c.resource_id]))) as achou_pedido,
       min(c.detalhe_erro) as um_erro
  from public.ml_posvenda_claims c
 group by 1, 2, 3
 order by 4 desc;

-- BLOCO 2 — o corpo cru de UMA reclamação com erro (os campos que o ML manda).
select c.claim_id, c.type, c.resource, c.resource_id, c.parent_id, c.detalhe_erro,
       jsonb_pretty(c.raw - 'players') as corpo,
       jsonb_pretty(c.raw -> 'players') as participantes
  from public.ml_posvenda_claims c
 where c.detalhe_erro is not null
 order by c.last_updated desc nulls last
 limit 1;

-- BLOCO 3 — o recurso dessas reclamações casa com o ENVIO de algum pedido?
select c.claim_id, c.resource, c.resource_id,
       (select count(*) from public.ecommerce_orders o
         where o.platform in ('mercadolivre','mercadolivre_full')
           and o.raw -> 'shipping' ->> 'id' = c.resource_id) as pedidos_por_envio,
       (select count(*) from public.ecommerce_orders o
         where o.platform in ('mercadolivre','mercadolivre_full')
           and (o.raw ->> 'pack_id' = c.resource_id or o.raw ->> 'id' = c.resource_id)) as pedidos_por_id
  from public.ml_posvenda_claims c
 where c.detalhe_erro is not null
 order by c.last_updated desc nulls last
 limit 15;
