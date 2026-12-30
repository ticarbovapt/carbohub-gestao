-- Pedido antigo (até entregue) parado em "Confirmado" (30/12/2026). Só leitura.
-- A etapa do card vem de três fontes: o status do pedido na loja (ecommerce_orders),
-- o rastreio e a etiqueta do Melhor Envio. Aqui cada card em "Confirmado" há mais de
-- 3 dias é classificado pelo que cada fonte diz dele. Cole um bloco por vez.

-- BLOCO 1 — o resumo por causa.
--   na_loja   A sem linha · B achado pelo número do carrinho (pack) · C a loja diz ENTREGUE
--             D a loja diz ENVIADO · E a loja diz CANCELADO · F a loja ainda diz PAGO
--   rastreio  o que o rastreio que a tela mostra diz do código do card
with parados as (
  select c.bling_id, c.canal, c.pedido_loja, c.data_pedido, c.me_situacao, c.nf_numero,
         coalesce(nullif(btrim(c.rastreio_transportadora), ''), nullif(btrim(c.rastreio), '')) as codigo,
         case when c.pedido_loja like 'PAYT\_%' then split_part(c.pedido_loja, '_', 3) end as transacao
    from public.carbo_esteira_cards c
   where c.etapa = 'confirmado' and c.data_pedido < current_date - 3
), julgado as (
  select p.*,
         case when p.bling_id < 0 then 'matriz' else 'filial' end as conta,
         l.linhas, l.entregue, l.enviado, l.cancelado, k.packs,
         r.status as rastreio_status, r.entregue_em as rastreio_entregue,
         t.situacao as transp_situacao
    from parados p
    left join lateral (
      select count(*) as linhas,
             bool_or(lower(e.status) in ('delivered', 'entregue')) as entregue,
             bool_or(lower(e.status) in ('shipped', 'enviado')) as enviado,
             bool_and(lower(e.status) in ('cancelled', 'canceled', 'refunded', 'voided', 'estornado')) as cancelado
        from public.ecommerce_orders e
       where e.platform_order_number = p.pedido_loja
          or (p.transacao is not null and e.order_id like p.transacao || '-%')
    ) l on true
    left join lateral (
      select count(*) as packs from public.ecommerce_orders e
       where p.transacao is null and e.raw ->> 'pack_id' = p.pedido_loja
    ) k on true
    left join public.rastreio_card r on r.codigo = p.codigo
    left join public.carbo_rastreio_transp t on t.codigo = p.codigo
)
select conta, canal,
       case when coalesce(linhas, 0) = 0 and coalesce(packs, 0) > 0 then 'B achado pelo número do carrinho (pack)'
            when coalesce(linhas, 0) = 0 then 'A sem linha da loja para este número'
            when entregue then 'C a loja diz ENTREGUE e o card não andou'
            when enviado then 'D a loja diz ENVIADO e o card não andou'
            when cancelado then 'E a loja diz CANCELADO'
            else 'F a loja ainda diz PAGO' end as na_loja,
       case when codigo is null then 'sem código de rastreio'
            when rastreio_entregue is not null or transp_situacao = 'entregue' then 'rastreio diz ENTREGUE'
            when rastreio_status is not null or transp_situacao is not null
              then 'rastreio: ' || coalesce(transp_situacao, rastreio_status)
            else 'código sem leitura' end as rastreio,
       coalesce(me_situacao, 'sem etiqueta no Melhor Envio') as etiqueta,
       (nf_numero is not null) as tem_nf,
       count(*) as pedidos, min(data_pedido) as mais_antigo, max(data_pedido) as mais_novo
  from julgado
 group by 1, 2, 3, 4, 5, 6
 order by pedidos desc;

-- BLOCO 2 — dez exemplos de cada conta, para conferir um a um (pedido da loja e código).
with parados as (
  select c.bling_id, c.canal, c.cliente, c.pedido_loja, c.data_pedido, c.me_situacao, c.nf_numero,
         coalesce(nullif(btrim(c.rastreio_transportadora), ''), nullif(btrim(c.rastreio), '')) as codigo,
         row_number() over (partition by (c.bling_id < 0) order by c.data_pedido) as n
    from public.carbo_esteira_cards c
   where c.etapa = 'confirmado' and c.data_pedido < current_date - 3
)
select case when p.bling_id < 0 then 'matriz' else 'filial' end as conta, p.canal, p.data_pedido, p.cliente,
       p.pedido_loja, p.codigo, p.me_situacao, p.nf_numero,
       (select string_agg(distinct e.status, ', ') from public.ecommerce_orders e
         where e.platform_order_number = p.pedido_loja) as status_na_loja,
       r.status as rastreio_status, (r.entregue_em at time zone 'America/Sao_Paulo')::date as rastreio_entregue,
       p.bling_id
  from parados p
  left join public.rastreio_card r on r.codigo = p.codigo
 where p.n <= 10
 order by 1, p.data_pedido;

-- BLOCO 3 — a Esteira anda pelo que a transportadora diz? (20261320, nasceu desligado)
select c.esteira_pela_transportadora as ligado from public.carbo_posvenda_config c where c.id;
