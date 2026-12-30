-- Etiqueta vencida ou cancelada: é problema de verdade? (30/12/2026). Só leitura.
-- Às vezes a etiqueta venceu, outra foi comprada no Melhor Envio e o pedido saiu:
-- se a etiqueta nova não foi ligada ao pedido, o quadro continua acusando a antiga.
-- Aqui cada pedido com etiqueta morta é procurado nas OUTRAS etiquetas do Melhor Envio
-- pelo mesmo destinatário (nome e CEP), criadas depois do pedido e ainda válidas.
-- Cole um bloco por vez.

-- BLOCO 1 — o resumo: quantos pedidos em cada situação.
with mortas as (
  select c.bling_id, c.cliente, c.entrega_cep, c.data_pedido
    from public.carbo_esteira_cards c
   where c.me_tem_ativo is false and c.etapa not in ('cancelado', 'entregue')
), outras as (
  select m.bling_id,
         count(*) filter (where e.entregue_em is not null) as entregues,
         count(*) filter (where e.postado_em is not null) as postadas,
         count(*) as total
    from mortas m
    join public.melhorenvio_envios e
      on public.carbo_nome_chave(e.destinatario_nome) = public.carbo_nome_chave(m.cliente)
     and regexp_replace(coalesce(e.destinatario_cep, ''), '\D', '', 'g')
       = regexp_replace(coalesce(m.entrega_cep, ''), '\D', '', 'g')
     and e.cancelado_em is null and e.expirado_em is null
     and e.criado_em_me >= m.data_pedido
     and e.bling_id is distinct from m.bling_id
   group by m.bling_id
)
select case when o.bling_id is null then '1 sem outra etiqueta: precisa despachar'
            when o.entregues > 0 then '4 outra etiqueta já ENTREGUE: falso problema'
            when o.postadas > 0 then '3 outra etiqueta já POSTADA: falso problema'
            else '2 outra etiqueta criada, ainda não postada' end as situacao,
       count(*) as pedidos
  from mortas m
  left join outras o on o.bling_id = m.bling_id
 group by 1
 order by 1;

-- BLOCO 2 — pedido a pedido, com a etiqueta nova que foi achada (o código serve para conferir).
with mortas as (
  select c.bling_id, c.cliente, c.canal, c.etapa, c.data_pedido, c.entrega_cep, c.me_situacao,
         coalesce(nullif(btrim(c.rastreio_transportadora), ''), nullif(btrim(c.rastreio), '')) as codigo_antigo
    from public.carbo_esteira_cards c
   where c.me_tem_ativo is false and c.etapa not in ('cancelado', 'entregue')
)
select m.data_pedido, m.cliente, m.canal, m.etapa, m.me_situacao as etiqueta_antiga, m.codigo_antigo,
       t.situacao as transportadora_diz_da_antiga,
       n.outras_validas, n.codigo_novo, n.status_novo, n.criada_em, n.postada_em, n.entregue_em,
       n.ligada_a_outro_pedido,
       m.bling_id
  from mortas m
  left join public.carbo_rastreio_transp t on t.codigo = m.codigo_antigo
  left join lateral (
    select count(*) over () as outras_validas,
           coalesce(e.tracking, e.melhorenvio_tracking, e.protocol) as codigo_novo,
           e.status_me as status_novo,
           (e.criado_em_me at time zone 'America/Sao_Paulo')::date as criada_em,
           (e.postado_em at time zone 'America/Sao_Paulo')::date as postada_em,
           (e.entregue_em at time zone 'America/Sao_Paulo')::date as entregue_em,
           e.bling_id is not null as ligada_a_outro_pedido
      from public.melhorenvio_envios e
     where public.carbo_nome_chave(e.destinatario_nome) = public.carbo_nome_chave(m.cliente)
       and regexp_replace(coalesce(e.destinatario_cep, ''), '\D', '', 'g')
         = regexp_replace(coalesce(m.entrega_cep, ''), '\D', '', 'g')
       and e.cancelado_em is null and e.expirado_em is null
       and e.criado_em_me >= m.data_pedido
       and e.bling_id is distinct from m.bling_id
     order by e.criado_em_me desc
     limit 1
  ) n on true
 order by (n.codigo_novo is null) desc, m.data_pedido;
