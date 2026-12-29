-- ═══════════════════════════════════════════════════════════════════════════
-- Esteira do On-line: saúde num resultado só (29/12/2026). SÓ LEITURA.
-- Pedido do dono do processo: "parece que está sempre falhando em algo".
-- Uma tabela, sete partes:
--   1  coluna "Pago": por canal e há quanto tempo
--   2  "Pago" há mais de 3 dias: está no Bling sem atender, o cliente tem outro
--      pedido depois (provável resolvido por fora), ou não está no Bling
--   3  avisos do WhatsApp nos últimos 7 dias, por etapa: lido, entregue, enviado,
--      falhou, esperando, não enviado de propósito
--   4  os que falharam: motivo
--   5  os que estão esperando: motivo
--   6  cards em andamento por etapa e idade (peso morto: etiqueta vencida/cancelada)
--   7  problema que a transportadora JÁ registrou (avaria, extravio, devolução) e
--      em que etapa a Esteira mostra o card
-- ═══════════════════════════════════════════════════════════════════════════
with pago as materialized (
  select * from public.ecommerce_aguardando_bling
), fones as materialized (
  select public.carbo_fone_chave(c.cliente_fone) as k, c.data_pedido
    from public.bling2_esteira c
   where c.cliente_fone is not null
), velho as materialized (
  select p.platform, p.canal, p.pedido_loja, p.total,
         (select string_agg(distinct coalesce(bo.situacao_valor, bo.situacao_id::text), ', ')
            from public.bling2_orders bo
           where bo.numero_loja = p.pedido_loja
              or (p.platform = 'payt' and bo.numero_loja like 'PAYT!_%' escape '!'
                  and split_part(bo.numero_loja, '_', 3) in (
                        select split_part(e.order_id, '-', 1) from public.ecommerce_orders e
                         where e.platform = 'payt' and e.platform_order_number = p.pedido_loja))) as no_bling,
         exists (select 1 from fones f
                  where f.k is not null and f.k = public.carbo_fone_chave(p.cliente_fone)
                    and f.data_pedido >= p.data_pedido) as outro_pedido
    from pago p
   where p.minutos_parado > 72 * 60
), envios as materialized (
  select e.etapa, e.status, e.motivo
    from public.carbo_msg_envios e
   where e.detectado_em > now() - interval '7 days'
), linhas as (
  select '1 Pago: canal e tempo parado' as bloco,
         p.canal || ' · ' || case when p.minutos_parado <= 24 * 60 then 'a) até 1 dia'
                                  when p.minutos_parado <= 72 * 60 then 'b) 1 a 3 dias'
                                  when p.minutos_parado <= 168 * 60 then 'c) 3 a 7 dias'
                                  else 'd) mais de 7 dias' end as recorte,
         count(*) as quantidade, 'R$ ' || round(sum(p.total))::text as detalhe
    from pago p group by 2
  union all
  select '2 Pago há mais de 3 dias: por quê',
         v.canal || ' · ' || case when v.no_bling is not null then 'está no Bling como: ' || v.no_bling
                                  when v.outro_pedido then 'não está no Bling, mas o cliente tem outro pedido depois'
                                  else 'não está no Bling' end,
         count(*), 'R$ ' || round(sum(v.total))::text
    from velho v group by 2
  union all
  select '3 Avisos do WhatsApp em 7 dias: por etapa', e.etapa, count(*),
         concat_ws(' · ',
           'lido ' || count(*) filter (where e.status = 'lido'),
           'entregue ' || count(*) filter (where e.status = 'entregue'),
           'enviado ' || count(*) filter (where e.status = 'enviado'),
           'falhou ' || count(*) filter (where e.status in ('falhou', 'erro')),
           'esperando ' || count(*) filter (where e.status = 'pendente'),
           'não enviado de propósito ' || count(*) filter (where e.status = 'ignorado'))
    from envios e group by 2
  union all
  select * from (
    select '4 Avisos que falharam em 7 dias: motivo', left(coalesce(e.motivo, '(sem motivo)'), 90), count(*), ''
      from envios e where e.status in ('falhou', 'erro') group by 2 order by 3 desc limit 8) t
  union all
  select * from (
    select '5 Avisos esperando agora: motivo', e.etapa || ' · ' || left(coalesce(e.motivo, '(sem motivo)'), 70), count(*), ''
      from envios e where e.status = 'pendente' group by 2 order by 3 desc limit 8) t
  union all
  select '6 Cards em andamento: etapa e idade',
         c.etapa || ' · ' || case when c.data_pedido >= current_date - 7 then 'a) até 7 dias'
                                  when c.data_pedido >= current_date - 30 then 'b) 8 a 30 dias'
                                  when c.data_pedido >= current_date - 90 then 'c) 31 a 90 dias'
                                  else 'd) mais de 90 dias' end,
         count(*),
         concat_ws(' · ',
           'etiqueta vencida ' || count(*) filter (where c.me_situacao = 'vencido'),
           'etiqueta cancelada ' || count(*) filter (where c.me_situacao = 'cancelado'),
           'sem telefone ' || count(*) filter (where coalesce(c.cliente_fone, '') = ''))
    from public.bling2_esteira c
   where c.etapa not in ('entregue', 'cancelado') group by 2
  union all
  select '7 Problema que a transportadora já registrou',
         t.problema || ' · card em ' || coalesce(c.etapa, '(sem card)'), count(*),
         'mais antigo ' || min(t.problema_em)::date || ' · mais recente ' || max(t.problema_em)::date
    from public.carbo_rastreio_transp t
    left join public.bling2_esteira c on c.bling_id = t.bling_id
   where t.problema is not null and t.bling_id is not null group by 2
)
select bloco, recorte, quantidade, detalhe
  from linhas
 order by split_part(bloco, ' ', 1)::int, recorte;

-- ───────────────────────────────────────────────────────────────────────────
-- CONFERÊNCIA da 20261338 (o problema da transportadora no card da Esteira).
-- A função recusa no SQL Editor (sem usuário), então aqui a conta é pela tabela.
-- Esperado: funcao_existe = true; os três números somam os pedidos com problema.
select ((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = 'carbo_esteira_problemas_transp') = 1) as funcao_existe,
       count(*) filter (where estado = 'pendente') as pendentes,
       count(*) filter (where estado = 'em_tratamento') as em_tratamento,
       count(*) filter (where estado = 'resolvido') as resolvidos
  from (
    select case
             when coalesce(tr.situacao in ('reembolsado', 'resolvido', 'sem_solucao'), false) then 'resolvido'
             when exists (select 1 from public.carbo_posvenda_casos c where c.bling_id = u.bling_id and c.status = 'aberto')
               or exists (select 1 from public.carbo_reenvios r where r.bling_id = u.bling_id and r.nao_enviar_em is null)
               or coalesce(tr.situacao in ('em_contato', 'reenviado', 'aguardando_transportadora'), false)
               then 'em_tratamento'
             else 'pendente' end as estado
      from (select distinct t.bling_id from public.carbo_rastreio_transp t
             where t.problema is not null and t.bling_id is not null) u
      left join public.carbo_entrega_trato tr on tr.bling_id = u.bling_id
  ) x;
