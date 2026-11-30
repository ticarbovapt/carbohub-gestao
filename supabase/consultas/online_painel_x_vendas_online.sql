-- =====================================================================
-- On-line: Painel Comercial × Vendas Online (só leitura) — 30/11/2026
--
-- O Painel mostrou nov/26 on-line = R$ 382.737,66 (2.998 pedidos); as telas
-- do e-commerce não passam de R$ 350 mil. As duas leem fontes diferentes:
--   Painel        carbo_vendas_metrica · segmento 'online' · conta_metrica
--                 · total da NOTA (produto + frete) · dia do faturamento
--   Vendas Online ecommerce_orders · status de venda na plataforma
--                 · soma dos ITENS (sem frete) · dia da compra
-- Estes blocos separam "fonte diferente" de "número errado", pedido a pedido.
-- Troque o período nos `params` de cada bloco se quiser outro mês.
-- =====================================================================

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 1 — o on-line do Painel, aberto: conta Bling, loja, frete    ║
-- ╚═══════════════════════════════════════════════════════════════════╝
with params as (select date '2026-11-01' as de, date '2026-11-30' as ate),
v as (
  select v.*,
         case when v.external_ref like 'bling2-%' then 'bling2'
              when v.external_ref like 'bling-%'  then 'bling1'
              else 'sistema' end as conta
    from public.carbo_vendas_metrica v, params p
   where v.segmento = 'online' and v.conta_metrica and not coalesce(v.excluir_metricas, false)
     and v.data_efetiva between p.de and p.ate
)
select v.conta,
       coalesce(l2.nome, l1.nome, '(loja ?)')                        as loja,
       coalesce(bo2.numero_loja, bo1.numero_loja) like 'PAYT\_%'      as payt,
       count(*)                                                       as pedidos,
       round(sum(v.total), 2)                                         as total_nota,
       round(sum(v.valor_venda), 2)                                   as venda_sem_frete,
       round(sum(v.valor_frete), 2)                                   as frete
  from v
  left join public.bling2_orders bo2 on v.conta = 'bling2' and bo2.bling_id::text = substr(v.external_ref, 8)
  left join public.bling_orders  bo1 on v.conta = 'bling1' and bo1.bling_id::text = substr(v.external_ref, 7)
  left join public.bling2_lojas  l2  on l2.bling_id = bo2.loja_id
  left join public.bling_lojas   l1  on (bo1.raw_data -> 'loja' ->> 'id') ~ '^[0-9]+$'
                                    and l1.bling_id = (bo1.raw_data -> 'loja' ->> 'id')::bigint
 group by rollup (1, 2, 3)
 order by 1 nulls last, total_nota desc;

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 2 — a Vendas Online no mesmo mês (a conta da tela)           ║
-- ╚═══════════════════════════════════════════════════════════════════╝
with params as (select timestamptz '2026-11-01 00:00:00-03' as de,
                       timestamptz '2026-11-30 23:59:59.999-03' as ate),
e as (
  select platform,
         case when platform = 'payt' and nullif(btrim(platform_order_number), '') is not null
              then platform_order_number
              else public.ecommerce_pedido_raiz(platform, order_id) end as pedido,
         status, total
    from public.ecommerce_orders, params p
   where ordered_at between p.de and p.ate
), pe as (
  select platform, pedido,
         bool_or(public.ecommerce_status_e_venda(status))                  as venda,
         sum(total) filter (where public.ecommerce_status_e_venda(status)) as valor
    from e group by 1, 2
)
select coalesce(platform, 'TOTAL')        as plataforma,
       count(*) filter (where venda)      as vendas,
       round(sum(valor), 2)               as faturamento_itens
  from pe
 group by rollup (platform)
 order by faturamento_itens desc nulls last;

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 3 — o que o Painel conta como on-line: a PLATAFORMA confirma? ║
-- ╚═══════════════════════════════════════════════════════════════════╝
-- Venda cancelada/devolvida na loja e contando aqui aparece nesta tabela.
with params as (select date '2026-11-01' as de, date '2026-11-30' as ate),
v as (
  select v.external_ref, v.total, v.valor_venda
    from public.carbo_vendas_metrica v, params p
   where v.segmento = 'online' and v.conta_metrica and not coalesce(v.excluir_metricas, false)
     and v.data_efetiva between p.de and p.ate
), b as (
  select 'bling2-' || bling_id as ref, numero_loja from public.bling2_orders
  union all
  select 'bling-'  || bling_id,        numero_loja from public.bling_orders
), vb as (
  select v.*, b.numero_loja from v left join b on b.ref = v.external_ref
), st as (
  select vb.*,
         (select string_agg(distinct e.platform || ':' || e.status, ', ' order by e.platform || ':' || e.status)
            from public.ecommerce_orders e
           where (vb.numero_loja like 'PAYT\_%' and e.platform = 'payt'
                  and split_part(e.order_id, '-', 1) = split_part(vb.numero_loja, '_', 3))
              or (vb.numero_loja not like 'PAYT\_%' and e.platform_order_number = vb.numero_loja)) as status_plataforma
    from vb
)
select coalesce(status_plataforma, '(sem linha na plataforma)') as status_plataforma,
       count(*)                     as pedidos,
       round(sum(total), 2)         as total_nota,
       round(sum(valor_venda), 2)   as venda_sem_frete
  from st
 group by 1
 order by total_nota desc;

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 4 — a MESMA compra contada mais de uma vez no Painel?         ║
-- ╚═══════════════════════════════════════════════════════════════════╝
-- Mesmo número de pedido da loja em dois pedidos que contam (as duas contas
-- Bling, ou o mesmo pedido importado duas vezes). ESPERADO: zero linhas.
with params as (select date '2026-11-01' as de, date '2026-11-30' as ate),
v as (
  select v.external_ref, v.order_number, v.total
    from public.carbo_vendas_metrica v, params p
   where v.segmento = 'online' and v.conta_metrica and not coalesce(v.excluir_metricas, false)
     and v.data_efetiva between p.de and p.ate
), b as (
  select 'bling2-' || bling_id as ref, numero_loja from public.bling2_orders
  union all
  select 'bling-'  || bling_id,        numero_loja from public.bling_orders
)
select b.numero_loja,
       count(*)                                   as vezes,
       string_agg(v.order_number, ', ')           as pedidos,
       round(sum(v.total), 2)                     as somado
  from v join b on b.ref = v.external_ref
 where nullif(btrim(b.numero_loja), '') is not null
 group by 1
having count(*) > 1
 order by somado desc
 limit 50;

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 5 — cada venda da plataforma: está no Painel? com que valor? ║
-- ╚═══════════════════════════════════════════════════════════════════╝
with params as (select timestamptz '2026-11-01 00:00:00-03' as de,
                       timestamptz '2026-11-30 23:59:59.999-03' as ate),
linhas as (
  select platform, order_id, platform_order_number as pon, status, total,
         split_part(order_id, '-', 1) as tx
    from public.ecommerce_orders, params p
   where ordered_at between p.de and p.ate
), compras as (
  select platform,
         case when platform = 'payt' then pon
              else public.ecommerce_pedido_raiz(platform, order_id) end  as pedido,
         max(pon)                                                         as pon,
         array_agg(distinct tx)                                           as txs,
         sum(total) filter (where public.ecommerce_status_e_venda(status)) as valor
    from linhas group by 1, 2
  having bool_or(public.ecommerce_status_e_venda(status))
), b as (
  select 'bling2-' || bling_id as ref, numero_loja from public.bling2_orders where numero_loja is not null
  union all
  select 'bling-'  || bling_id,        numero_loja from public.bling_orders  where numero_loja is not null
), casado as (
  select c.*,
         (select b.ref from b
           where (c.platform <> 'payt' and b.numero_loja = c.pon)
              or (c.platform = 'payt' and b.numero_loja like 'PAYT\_%'
                  and split_part(b.numero_loja, '_', 3) = any (c.txs))
           limit 1) as ref
    from compras c
)
select c.platform,
       case when c.ref is null            then '1. sem pedido no Bling'
            when v.external_ref is null   then '2. no Bling, não virou pedido no sistema'
            when v.conta_metrica and v.segmento = 'online' and not coalesce(v.excluir_metricas, false)
                                          then '3. conta como ON-LINE'
            when v.conta_metrica          then '4. CONTA, mas FORA do on-line (segmento ' || coalesce(v.segmento, 'nulo') || ')'
            else '5. não conta: ' || coalesce(v.motivo_fora, '?') end as situacao,
       count(*)                     as compras,
       round(sum(c.valor), 2)       as valor_plataforma,
       round(sum(v.total), 2)       as total_nota_no_painel,
       round(sum(v.valor_venda), 2) as venda_sem_frete_no_painel
  from casado c
  left join public.carbo_vendas_metrica v on v.external_ref = c.ref
 group by 1, 2
 order by 1, 2;

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 6 — venda cancelada na loja: as NOTAS a cancelar no Bling     ║
-- ╚═══════════════════════════════════════════════════════════════════╝
-- O sistema já tirou estes pedidos do faturamento (20261211). A nota de cada
-- um continua válida no Bling até alguém cancelá-la lá.
select c.cancelado_em::date as cancelado_em, c.order_number, c.numero_loja, c.status_plataforma,
       c.total, c.data_venda,
       case c.conta_bling when 2 then 'filial (Bling 2)' else 'matriz (Bling 1)' end as conta,
       coalesce(n2.numero, n1.numero)     as nf_numero,
       coalesce(n2.situacao, n1.situacao) as nf_situacao_hoje
  from public.carbo_online_cancelado_na_loja c
  left join public.bling2_nfe n2 on c.conta_bling = 2 and n2.bling_id = c.nf_bling_id
  left join public.bling_nfe  n1 on c.conta_bling = 1 and n1.bling_id = c.nf_bling_id
 where not public.carbo_nf_invalida(coalesce(n2.situacao, n1.situacao))
 order by c.data_venda desc;

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 7 — ENSAIO: o que a regra pegaria ANTES de 01/11 (não aplica) ║
-- ╚═══════════════════════════════════════════════════════════════════╝
-- Mês fechado não muda. Isto só mostra o tamanho, para decidir se o marco
-- (carbo_online_cancelado_config.a_partir_de) volta no tempo.
select to_char(data_venda, 'YYYY-MM') as mes, count(*) as pedidos, round(sum(total), 2) as valor
  from public.carbo_online_cancelar_pela_plataforma(false)
 where antes_do_marco
 group by 1 order by 1;

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 8 — venda PAGA na plataforma que NÃO está no Painel: por quê ║
-- ╚═══════════════════════════════════════════════════════════════════╝
-- Uma linha por compra. `situacao` diz onde ela parou:
--   1. sem pedido no Bling            o Bling ainda não trouxe — espera
--   2. no Bling, situação N, sem NF   falta faturar (emitir a nota)
--   3. NF <situação>                  a nota existe e não vale (cancelada…)
--   4. pedido CANCELADO no sistema    pago na loja e cancelado aqui — CONFERIR
--   5. conta em outro mês             faturado em outubro/dezembro
with params as (select timestamptz '2026-11-01 00:00:00-03' as de,
                       timestamptz '2026-11-30 23:59:59.999-03' as ate,
                       date '2026-11-01' as dia_de, date '2026-11-30' as dia_ate),
linhas as (
  select platform, order_id, platform_order_number as pon, status, total, ordered_at,
         split_part(order_id, '-', 1) as tx
    from public.ecommerce_orders, params p
   where ordered_at between p.de and p.ate
), compras as (
  select platform,
         case when platform = 'payt' then pon
              else public.ecommerce_pedido_raiz(platform, order_id) end  as pedido,
         max(pon) as pon, array_agg(distinct tx) as txs, min(ordered_at) as pago_em,
         string_agg(distinct status, ', ') as status_loja,
         sum(total) filter (where public.ecommerce_status_e_venda(status)) as valor
    from linhas group by 1, 2
  having bool_or(public.ecommerce_status_e_venda(status))
), b as (
  select 'bling2-' || bling_id as ref, bling_id, 2 as conta, numero_loja, situacao_id::text as situacao_bling,
         nf_bling_id
    from public.bling2_orders where numero_loja is not null
  union all
  select 'bling-' || bling_id, bling_id, 1, numero_loja, raw_data -> 'situacao' ->> 'id', null::bigint
    from public.bling_orders where numero_loja is not null
), casado as (
  select c.*, x.ref, x.conta, x.situacao_bling, x.nf_bling_id
    from compras c
    left join lateral (
      select b.* from b
       where (c.platform <> 'payt' and b.numero_loja = c.pon)
          or (c.platform = 'payt' and b.numero_loja like 'PAYT\_%'
              and split_part(b.numero_loja, '_', 3) = any (c.txs))
       limit 1) x on true
)
select c.platform, coalesce(c.pon, c.pedido) as pedido_loja, c.pago_em::date as pago_em,
       round(c.valor, 2) as valor, c.status_loja,
       case
         when c.ref is null then '1. sem pedido no Bling'
         when v.external_ref is null then
              '2. no Bling (situação ' || coalesce(c.situacao_bling, '?') || '), ainda não faturado'
         when v.status::text = 'cancelled' then
              '4. pedido CANCELADO no sistema' ||
              coalesce(' · NF ' || coalesce(n2.situacao, n1.situacao), ' · sem NF')
         when coalesce(n2.situacao, n1.situacao) is not null
              and public.carbo_nf_invalida(coalesce(n2.situacao, n1.situacao)) then
              '3. NF ' || coalesce(n2.situacao, n1.situacao)
         when not v.conta_metrica then '5. não conta: ' || coalesce(v.motivo_fora, '?')
         when v.data_efetiva not between (select dia_de from params) and (select dia_ate from params) then
              '5. conta em ' || to_char(v.data_efetiva, 'MM/YYYY')
         else 'ok — está no Painel'
       end as situacao,
       v.order_number as pedido_sistema
  from casado c
  left join public.carbo_vendas_metrica v on v.external_ref = c.ref
  left join public.carboze_orders o on o.external_ref = c.ref
  left join public.bling2_nfe n2 on c.conta = 2 and n2.bling_id = coalesce(o.bling2_nf_id, c.nf_bling_id)
  left join public.bling_nfe  n1 on c.conta = 1 and n1.bling_id = o.bling_nf_id
 where not (v.external_ref is not null and v.conta_metrica and v.status::text <> 'cancelled'
            and v.segmento = 'online' and not coalesce(v.excluir_metricas, false)
            and v.data_efetiva between (select dia_de from params) and (select dia_ate from params))
 order by situacao, c.pago_em;

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 9 — "Atendido" no Bling 2 e NUNCA virou pedido: cadê a nota? ║
-- ╚═══════════════════════════════════════════════════════════════════╝
-- A ponte só traz o pedido Atendido (9) com NOTA VÁLIDA ligada a ele
-- (`nf_bling_id`). Esta consulta mostra, para cada um preso, a nota que o
-- pedido aponta e a nota que CITA a transação no rodapé.
select bo.numero, bo.numero_loja, bo.data, bo.total,
       bo.nf_bling_id,
       nf.numero as nf_ligada, nf.situacao as situacao_nf_ligada,
       (select string_agg(n.numero || ' (' || coalesce(n.situacao, '?') || ')', ', ')
          from public.bling2_nfe n
         where n.informacoes_adicionais ilike '%' || split_part(bo.numero_loja, '_', 3) || '%') as nf_que_cita_no_rodape,
       bo.raw_detalhe is null as sem_detalhe,
       bo.raw_detalhe -> 'notaFiscal' as nota_no_detalhe,
       bo.synced_at
  from public.bling2_orders bo
  left join public.bling2_nfe nf on nf.bling_id = bo.nf_bling_id
 where bo.numero_loja like 'PAYT\_%'
   and bo.situacao_id = 9
   and bo.data >= '2026-11-01'
   and not exists (select 1 from public.carboze_orders o where o.external_ref = 'bling2-' || bo.bling_id)
 order by bo.data;

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 10 — on-line com NOTA VÁLIDA cancelado por ROTINA: quem e quando ║
-- ╚═══════════════════════════════════════════════════════════════════╝
-- Mesmo critério da `ponte_bling2_cancelou_nota_em_voo.sql`, mas para o
-- pedido importado (BLING2-*). Fica de fora o que a PLATAFORMA cancelou
-- (esses a 20261211 cancelou de propósito).
select o.order_number, o.total,
       to_char(a.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as cancelado_em,
       a.before_data ->> 'status'            as status_antes,
       a.before_data ->> 'fulfillment_stage' as etapa_antes,
       nf.numero as nf, nf.situacao as situacao_nf, bo.situacao_id as situacao_pedido_bling2,
       (o.id in (select pedido_id from public.carbo_online_cancelado_na_loja)) as cancelado_pela_plataforma
  from public.order_audit_logs a
  join public.carboze_orders o on o.id = a.record_id
  join public.bling2_orders bo on o.external_ref = 'bling2-' || bo.bling_id
  left join public.bling2_nfe nf on nf.bling_id = coalesce(o.bling2_nf_id, bo.nf_bling_id)
 where a.table_name = 'carboze_orders'
   and a.action = 'UPDATE'
   and a.user_id is null
   and a.after_data ->> 'status' = 'cancelled'
   and a.before_data ->> 'status' is distinct from 'cancelled'
   and o.status = 'cancelled'
   and o.order_number like 'BLING2-%'
   and o.segmento = 'online'
   and bo.situacao_id is distinct from 12
   and public.bling2_nf_e_valida(nf.situacao)
   and a.created_at > now() - interval '60 days'
 order by a.created_at desc;
