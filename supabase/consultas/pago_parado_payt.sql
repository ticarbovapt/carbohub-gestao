-- Por que um pedido da PayT não sai da coluna "Pago" da Esteira — SÓ LEITURA.
--
-- "Pago" (`ecommerce_aguardando_bling`) solta o pedido quando ele aparece no Bling:
--   · Bling 2: `numero_loja` = número do pedido, ou `PAYT_<seller>_<transação>` com uma
--     transação do carrinho — e só com situação 9 (Atendido) ou 12 (Cancelado);
--   · Bling 1: `numero_loja` = número do pedido, em loja marcada on-line.
-- Então há três respostas possíveis, e cada uma pede uma coisa diferente:
--   (a) o pedido NÃO está no Bling             → a PayT não mandou; criar no Bling
--   (b) está no Bling, mas não Atendido        → falta faturar lá (situação ≠ 9)
--   (c) está Atendido com OUTRA transação      → a transação principal não chegou aqui
--
-- Troque o carrinho e o nome abaixo. Uma tabela só (o SQL Editor mostra só o último resultado).

with alvo as (select 'E3MEAJZ'::text as carrinho, '%luis fernand%'::text as nome),
transacoes as (
  select distinct split_part(e.order_id, '-', 1) as tr
    from public.ecommerce_orders e, alvo a
   where e.platform = 'payt' and e.platform_order_number = a.carrinho
  union
  select distinct p.transaction_id
    from public.payt_eventos p, alvo a
   where p.cart_id = a.carrinho and p.transaction_id is not null
)
select '1 nossa linha' as fonte, e.order_id as id, e.status as situacao, e.total,
       e.ordered_at::text as quando, coalesce(e.raw->>'type', '') as detalhe
  from public.ecommerce_orders e, alvo a
 where e.platform = 'payt' and e.platform_order_number = a.carrinho
union all
select '2 evento PayT', p.transaction_id, p.status, null,
       p.recebido_em::text,
       concat_ws(' · ', p.tipo, p.resultado,
                 case when p.gravado_em is null then 'NÃO GRAVADO' end, p.erro)
  from public.payt_eventos p, alvo a
 where p.cart_id = a.carrinho
union all
select '3 Bling 2', bo.numero_loja, bo.situacao_id || ' ' || coalesce(bo.situacao_valor, ''),
       bo.total, bo.data, concat_ws(' · ', bo.numero, bo.contato_nome)
  from public.bling2_orders bo, alvo a
 where split_part(bo.numero_loja, '_', 3) in (select tr from transacoes)
    or bo.numero_loja = a.carrinho
    or bo.observacoes ilike '%' || a.carrinho || '%'
    or (bo.contato_nome ilike a.nome and bo.data >= to_char(now() - interval '20 days', 'YYYY-MM-DD'))
union all
select '4 Bling 1', b1.numero_loja, b1.situacao_id || ' ' || coalesce(b1.situacao_valor, ''),
       b1.total, b1.data, concat_ws(' · ', b1.numero, b1.contato_nome)
  from public.bling_orders b1, alvo a
 where split_part(b1.numero_loja, '_', 3) in (select tr from transacoes)
    or b1.numero_loja = a.carrinho
    or (b1.contato_nome ilike a.nome and b1.data >= to_char(now() - interval '20 days', 'YYYY-MM-DD'))
order by 1, 5;

-- ── BLOCO 2: o upsell aponta a compra principal? ─────────────────────────────
-- O upsell da PayT traz `transaction.upsell_from` = a transação PRINCIPAL. Quando a principal
-- está no Bling 2 (Atendido/Cancelado) e a linha dela nunca chegou aqui, o upsell fica preso no
-- "Pago". Lista TODO pedido em "Pago" nesse caso, com a principal que o Bling tem.
select a.pedido_loja, a.cliente, a.total, a.minutos_parado / 60 as horas,
       e.order_id, e.raw->>'type' as tipo,
       e.raw->'transaction'->>'upsell_from' as upsell_from,
       bo.numero_loja as no_bling2, bo.situacao_id, bo.total as total_bling,
       exists (select 1 from public.ecommerce_orders p
                where p.platform = 'payt'
                  and split_part(p.order_id, '-', 1) = e.raw->'transaction'->>'upsell_from') as principal_chegou_aqui
  from public.ecommerce_aguardando_bling a
  join public.ecommerce_orders e
    on e.platform = a.platform and e.platform_order_number = a.pedido_loja
  left join public.bling2_orders bo
    on bo.numero_loja like 'PAYT!_%' escape '!'
   and split_part(bo.numero_loja, '_', 3) = e.raw->'transaction'->>'upsell_from'
 where a.platform = 'payt'
 order by a.minutos_parado desc;
