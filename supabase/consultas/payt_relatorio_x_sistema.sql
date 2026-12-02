-- ═══════════════════════════════════════════════════════════════════════════
-- Relatório de vendas da PayT × o que o sistema gravou (02/12/2026)
--
-- O relatório da PayT tem UMA linha por TRANSAÇÃO; o sistema conta COMPRA
-- (o carrinho: venda + upsell + bump = uma compra). Unidades no sistema são
-- FRASCOS/SACHÊS (kit de 5 = 5); no relatório, "Quantidade" é o KIT (1).
-- E o dia do sistema é o `started_at` do checkout (Brasília), não o da
-- aprovação. Este arquivo separa essas diferenças de "venda que não entrou".
--
-- Só leitura. Cole cada bloco no SQL Editor.
-- Lista: as 41 transações aprovadas do relatório de 02/12/2026 (até 16:56).
-- Para outro relatório, troque a lista do `rel`.
-- ═══════════════════════════════════════════════════════════════════════════

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 1 — transação a transação: chegou? gravou? em que dia?        ║
-- ╚═══════════════════════════════════════════════════════════════════╝
-- `situacao`:
--   ok                  gravada, paga, no dia 02/12
--   outro_dia           gravada, mas o dia do checkout (started_at) é outro
--   status_<x>          gravada com status que não conta como venda
--   so_no_log           o postback chegou e a linha NÃO foi gravada
--                       (o cron payt-reprocessar-10min devia pegar)
--   nao_chegou          nenhum postback desta transação — venda perdida
with rel(transacao, tipo, valor, vendido_em) as (values
    ('JXJKANP', 'venda', 149.50, '2026-12-02 16:56:05'),
    ('A39JZ29', 'venda', 142.00, '2026-12-02 16:32:35'),
    ('9G9WKXN', 'venda', 142.00, '2026-12-02 16:03:22'),
    ('QPXMPVD', 'upsell', 119.60, '2026-12-02 15:40:46'),
    ('X9KV9XD', 'venda', 142.00, '2026-12-02 15:39:47'),
    ('MOGYO5A', 'venda', 119.60, '2026-12-02 15:31:59'),
    ('G89ZEAN', 'venda', 142.00, '2026-12-02 15:12:45'),
    ('6D9N8DW', 'venda', 142.00, '2026-12-02 14:34:46'),
    ('789NNGA', 'venda', 149.50, '2026-12-02 13:00:00'),
    ('V8YA2WO', 'venda', 142.00, '2026-12-02 12:47:11'),
    ('X9K75EW', 'venda', 149.50, '2026-12-02 12:40:09'),
    ('O9VXJWZ', 'venda', 142.00, '2026-12-02 11:44:51'),
    ('ZYM6QZ7', 'venda', 142.00, '2026-12-02 11:34:10'),
    ('28AYOAO', 'venda', 142.00, '2026-12-02 11:19:08'),
    ('PKZQJWM', 'venda', 149.50, '2026-12-02 11:14:29'),
    ('BE9NKOO', 'upsell', 119.60, '2026-12-02 11:10:41'),
    ('QPXE68D', 'venda', 149.50, '2026-12-02 11:09:48'),
    ('G897QPW', 'venda', 142.00, '2026-12-02 10:52:46'),
    ('W9B8JJX', 'venda', 149.50, '2026-12-02 10:41:13'),
    ('A39NPZD', 'venda', 47.90, '2026-12-02 10:23:54'),
    ('5PO8VG5', 'upsell', 119.60, '2026-12-02 10:23:46'),
    ('A39NPYQ', 'venda', 142.00, '2026-12-02 10:22:54'),
    ('789NDOP', 'venda', 142.00, '2026-12-02 10:20:25'),
    ('JXJ2957', 'venda', 142.00, '2026-12-02 10:13:54'),
    ('6D9NEWY', 'upsell', 119.60, '2026-12-02 10:10:48'),
    ('6D9NE5Y', 'venda', 149.50, '2026-12-02 10:09:48'),
    ('NP5Z3DX', 'venda', 149.50, '2026-12-02 10:08:54'),
    ('BE9N39E', 'venda', 149.50, '2026-12-02 09:51:36'),
    ('V8YA6EE', 'venda', 142.00, '2026-12-02 09:43:29'),
    ('W9B8MYM', 'venda', 149.50, '2026-12-02 09:26:21'),
    ('ZYM692P', 'venda', 47.90, '2026-12-02 09:21:31'),
    ('QPXEZ98', 'venda', 142.00, '2026-12-02 09:13:33'),
    ('YN8JADJ', 'venda', 149.50, '2026-12-02 08:49:59'),
    ('ZYM6V93', 'venda', 149.50, '2026-12-02 08:46:57'),
    ('789GOJA', 'venda', 142.00, '2026-12-02 08:31:02'),
    ('KY6X7J8', 'venda', 142.00, '2026-12-02 07:54:07'),
    ('ZYMZEX9', 'venda', 142.00, '2026-12-02 07:47:06'),
    ('DAKJKV8', 'venda', 142.00, '2026-12-02 07:25:22'),
    ('6D92NYD', 'venda', 149.50, '2026-12-02 06:55:22'),
    ('V8Y2NWN', 'venda', 149.50, '2026-12-02 05:09:27'),
    ('28AN5DA', 'venda', 142.00, '2026-12-02 03:42:42')),
linhas as (
  select split_part(o.order_id, '-', 1) as transacao,
         min(o.platform_order_number)   as carrinho,
         string_agg(distinct o.status, ',') as status,
         sum(o.total)                   as total,
         sum(o.quantity)                as kits,
         min((o.ordered_at at time zone 'America/Sao_Paulo')) as ordered_at_brt
    from public.ecommerce_orders o
   where o.platform = 'payt'
     and split_part(o.order_id, '-', 1) in (select transacao from rel)
   group by 1
),
log as (
  select e.transaction_id as transacao,
         count(*)                         as eventos,
         max(e.gravado_em)                as gravado_em,
         string_agg(distinct e.status, ',') as status_postback
    from public.payt_eventos e
   where e.transaction_id in (select transacao from rel)
   group by 1
)
select r.transacao, r.tipo, r.valor, r.vendido_em,
       l.carrinho, l.status, l.total, l.kits,
       to_char(l.ordered_at_brt, 'DD/MM HH24:MI') as dia_no_sistema,
       g.eventos, g.status_postback,
       case
         when l.transacao is null and g.transacao is not null then 'so_no_log'
         when l.transacao is null                              then 'nao_chegou'
         when not public.ecommerce_status_e_venda(l.status)    then 'status_' || l.status
         when l.ordered_at_brt::date <> date '2026-12-02'      then 'outro_dia'
         else 'ok'
       end as situacao
  from rel r
  left join linhas l on l.transacao = r.transacao
  left join log    g on g.transacao = r.transacao
 order by situacao desc, r.vendido_em;

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 2 — o resumo, nas DUAS réguas                                  ║
-- ╚═══════════════════════════════════════════════════════════════════╝
-- ESPERADO quando tudo entrou: transacoes 41 · compras (carrinhos) 37 ·
-- valor 5626.80 · kits 41. A tela de Vendas Online mostra "compras" e soma
-- o mesmo valor. Diferença aqui = linha de `situacao` <> ok no BLOCO 1.
with rel(transacao, tipo, valor, vendido_em) as (values
    ('JXJKANP', 'venda', 149.50, '2026-12-02 16:56:05'),
    ('A39JZ29', 'venda', 142.00, '2026-12-02 16:32:35'),
    ('9G9WKXN', 'venda', 142.00, '2026-12-02 16:03:22'),
    ('QPXMPVD', 'upsell', 119.60, '2026-12-02 15:40:46'),
    ('X9KV9XD', 'venda', 142.00, '2026-12-02 15:39:47'),
    ('MOGYO5A', 'venda', 119.60, '2026-12-02 15:31:59'),
    ('G89ZEAN', 'venda', 142.00, '2026-12-02 15:12:45'),
    ('6D9N8DW', 'venda', 142.00, '2026-12-02 14:34:46'),
    ('789NNGA', 'venda', 149.50, '2026-12-02 13:00:00'),
    ('V8YA2WO', 'venda', 142.00, '2026-12-02 12:47:11'),
    ('X9K75EW', 'venda', 149.50, '2026-12-02 12:40:09'),
    ('O9VXJWZ', 'venda', 142.00, '2026-12-02 11:44:51'),
    ('ZYM6QZ7', 'venda', 142.00, '2026-12-02 11:34:10'),
    ('28AYOAO', 'venda', 142.00, '2026-12-02 11:19:08'),
    ('PKZQJWM', 'venda', 149.50, '2026-12-02 11:14:29'),
    ('BE9NKOO', 'upsell', 119.60, '2026-12-02 11:10:41'),
    ('QPXE68D', 'venda', 149.50, '2026-12-02 11:09:48'),
    ('G897QPW', 'venda', 142.00, '2026-12-02 10:52:46'),
    ('W9B8JJX', 'venda', 149.50, '2026-12-02 10:41:13'),
    ('A39NPZD', 'venda', 47.90, '2026-12-02 10:23:54'),
    ('5PO8VG5', 'upsell', 119.60, '2026-12-02 10:23:46'),
    ('A39NPYQ', 'venda', 142.00, '2026-12-02 10:22:54'),
    ('789NDOP', 'venda', 142.00, '2026-12-02 10:20:25'),
    ('JXJ2957', 'venda', 142.00, '2026-12-02 10:13:54'),
    ('6D9NEWY', 'upsell', 119.60, '2026-12-02 10:10:48'),
    ('6D9NE5Y', 'venda', 149.50, '2026-12-02 10:09:48'),
    ('NP5Z3DX', 'venda', 149.50, '2026-12-02 10:08:54'),
    ('BE9N39E', 'venda', 149.50, '2026-12-02 09:51:36'),
    ('V8YA6EE', 'venda', 142.00, '2026-12-02 09:43:29'),
    ('W9B8MYM', 'venda', 149.50, '2026-12-02 09:26:21'),
    ('ZYM692P', 'venda', 47.90, '2026-12-02 09:21:31'),
    ('QPXEZ98', 'venda', 142.00, '2026-12-02 09:13:33'),
    ('YN8JADJ', 'venda', 149.50, '2026-12-02 08:49:59'),
    ('ZYM6V93', 'venda', 149.50, '2026-12-02 08:46:57'),
    ('789GOJA', 'venda', 142.00, '2026-12-02 08:31:02'),
    ('KY6X7J8', 'venda', 142.00, '2026-12-02 07:54:07'),
    ('ZYMZEX9', 'venda', 142.00, '2026-12-02 07:47:06'),
    ('DAKJKV8', 'venda', 142.00, '2026-12-02 07:25:22'),
    ('6D92NYD', 'venda', 149.50, '2026-12-02 06:55:22'),
    ('V8Y2NWN', 'venda', 149.50, '2026-12-02 05:09:27'),
    ('28AN5DA', 'venda', 142.00, '2026-12-02 03:42:42'))
select count(distinct split_part(o.order_id, '-', 1))           as transacoes_gravadas,
       count(distinct coalesce(o.platform_order_number,
                               split_part(o.order_id, '-', 1))) as compras_carrinhos,
       sum(o.total)                                             as valor,
       sum(o.quantity)                                          as kits,
       (select count(*) from rel)                               as transacoes_no_relatorio,
       (select sum(valor) from rel)                             as valor_no_relatorio
  from public.ecommerce_orders o
 where o.platform = 'payt'
   and split_part(o.order_id, '-', 1) in (select transacao from rel)
   and public.ecommerce_status_e_venda(o.status);

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 3 — o que a TELA mostra para "hoje" (02/12, dia de Brasília)   ║
-- ╚═══════════════════════════════════════════════════════════════════╝
-- A mesma régua do Vendas Online: dia do `ordered_at` em Brasília, só
-- status de venda, compra = carrinho. Inclui o que entrou DEPOIS do
-- relatório (ele foi tirado às ~17h) e o que é de outro dia na PayT.
select count(distinct split_part(o.order_id, '-', 1))           as transacoes,
       count(distinct coalesce(o.platform_order_number,
                               split_part(o.order_id, '-', 1))) as compras,
       sum(o.total)                                             as valor,
       max(o.ordered_at at time zone 'America/Sao_Paulo')       as ultima
  from public.ecommerce_orders o
 where o.platform = 'payt'
   and (o.ordered_at at time zone 'America/Sao_Paulo')::date = date '2026-12-02'
   and public.ecommerce_status_e_venda(o.status);

-- ╔═══════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 4 — o HISTÓRICO: quanto mudaria se a data fosse a da venda    ║
-- ╚═══════════════════════════════════════════════════════════════════╝
-- Desde o PR de 02/12 a venda NOVA da PayT é datada pela transação
-- (`transaction.created_at`, a "Data da venda" do relatório), não pelo
-- `started_at` do checkout. O que já está gravado continua com a data antiga.
-- Este bloco só MEDE: por mês de antes → mês de depois, quantas transações
-- e quanto (só venda) mudariam de dia. Corrigir o histórico é decisão: muda
-- número de dia e, onde atravessa o mês, de mês já fechado.
with tx as (
  select distinct on (e.transaction_id)
         e.transaction_id,
         (e.corpo -> 'transaction' ->> 'created_at') as criada_txt
    from public.payt_eventos e
   where e.transaction_id is not null
     and (e.corpo -> 'transaction' ->> 'created_at') ~ '^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}'
   order by e.transaction_id, e.recebido_em desc
), x as (
  select o.order_id, o.total, o.status,
         (o.ordered_at at time zone 'America/Sao_Paulo')::date as dia_hoje,
         (replace(substr(t.criada_txt, 1, 19), 'T', ' ')::timestamp)::date as dia_venda
    from public.ecommerce_orders o
    join tx t on t.transaction_id = split_part(o.order_id, '-', 1)
   where o.platform = 'payt'
)
select to_char(dia_hoje, 'YYYY-MM')  as mes_gravado,
       to_char(dia_venda, 'YYYY-MM') as mes_da_venda,
       count(*) filter (where dia_hoje <> dia_venda)                       as linhas_mudam_de_dia,
       sum(total) filter (where dia_hoje <> dia_venda
                            and public.ecommerce_status_e_venda(status))   as valor_que_muda_de_dia,
       count(*)                                                            as linhas
  from x
 group by 1, 2
 order by 1, 2;
