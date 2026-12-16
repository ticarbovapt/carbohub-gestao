-- ─────────────────────────────────────────────────────────────────────────────
-- NFs do mês (Finanças, aba B2B) × Metas do Sales (Faturado do time)
-- Só LEITURA. Rode no SQL Editor; troque as duas datas para outro mês.
--
-- As duas telas contam coisas diferentes, de propósito:
--                       NFs do mês (B2B)                 Metas · Faturado
--   mês                 EMISSÃO da nota                  data da VENDA (sale_date)
--   empresa             matriz E filial                  só a nota da MATRIZ (bling_nf_id)
--   quem entra          todo pedido B2B                  só vendedor marcado como vendedor
--   valor               o da NOTA (com frete)            total do pedido − serviço
-- Esta consulta põe cada pedido dos dois lados e diz POR QUE ele difere.
-- ─────────────────────────────────────────────────────────────────────────────

-- BLOCO 1 — a diferença, por motivo (a soma de "nfs" − "metas" fecha com a das telas)
with
per as (select date '2026-12-01' as de, date '2026-12-31' as ate),
nfs as (   -- o que a aba B2B soma
  select (x->>'pedido_id')::uuid as id,
         max((x->>'conta')::int) as conta,
         sum((x->>'valor')::numeric) as valor
    from per, jsonb_array_elements(public.carbo_nfs_do_mes(per.de, per.ate)->'notas') x
   where x->>'papel' = 'venda' and x->>'motivo' is null
     and x->>'pedido_id' is not null and coalesce(x->>'segmento','') <> 'online'
   group by 1
),
metas as ( -- o que o Faturado das Metas soma (a regra da crm_metas_board)
  select o.id, greatest(o.total - public.carboze_valor_servico(o.items), 0) as valor
    from per, public.carboze_orders o
   where o.vendedor_id in (select p.id from public.profiles p where coalesce(p.is_vendedor, false))
     and o.bling_nf_id is not null
     and o.status::text not in ('quote','cancelled')
     and not coalesce(o.excluir_metricas, false)
     and public.carbo_dia_da_venda(o.sale_date, o.created_at) between per.de and per.ate
     and not exists (select 1 from public.bling_nfe n where n.bling_id = o.bling_nf_id
                       and (public.carbo_nf_invalida(n.situacao)
                            or public.carbo_natureza_e_bonificacao(n.raw_data -> 'naturezaOperacao' ->> 'id')))
),
lado as (
  select coalesce(n.id, m.id) as id, n.conta, coalesce(n.valor, 0) as v_nfs, coalesce(m.valor, 0) as v_metas,
         n.id is not null as em_nfs, m.id is not null as em_metas
    from nfs n full join metas m on m.id = n.id
),
motivo as (
  select l.*, o.order_number, o.vendedor_name,
         case
           when l.em_nfs and not l.em_metas then
             case
               when l.conta = 2 then '1. faturado pela FILIAL (as Metas só olham a nota da matriz)'
               when o.vendedor_id is null then '2. pedido sem vendedor'
               when not exists (select 1 from public.profiles p where p.id = o.vendedor_id and coalesce(p.is_vendedor, false))
                    then '3. vendedor fora das Metas (não marcado como vendedor)'
               when public.carbo_dia_da_venda(o.sale_date, o.created_at) not between (select de from per) and (select ate from per)
                    then '4. nota deste mês, venda de outro mês (Metas contam pela data da venda)'
               else '9. outro (olhar o pedido)'
             end
           when l.em_metas and not l.em_nfs then '5. venda deste mês, nota de outro mês'
           when abs(l.v_nfs - l.v_metas) >= 0.01 then '6. nos dois, valor diferente (frete na nota / serviço / pedido ≠ nota)'
           else '0. igual nos dois'
         end as motivo
    from lado l left join public.carboze_orders o on o.id = l.id
)
select motivo, count(*) as pedidos,
       round(sum(v_nfs), 2) as nfs_do_mes, round(sum(v_metas), 2) as metas,
       round(sum(v_nfs) - sum(v_metas), 2) as diferenca
  from motivo
 group by rollup(motivo)
 order by motivo nulls last;
