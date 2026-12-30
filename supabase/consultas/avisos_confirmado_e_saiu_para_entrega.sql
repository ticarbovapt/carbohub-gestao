-- Dois avisos que não estão saindo (medição de 30/12/2026). Só leitura.
-- Cole um bloco por vez no SQL Editor: ele mostra só o resultado do último comando.

-- BLOCO 1 — "Pedido confirmado": o que aconteceu com cada pedido dos últimos 7 dias
--   que tem telefone. A linha "nunca entrou: o card já chegou em outra etapa" é o
--   pedido que entrou na Esteira já com nota (a fila só oferece a etapa ATUAL).
with cards as (
  select c.bling_id, c.etapa, c.canal
    from public.carbo_esteira_cards c
   where c.data_pedido >= current_date - 7
     and c.etapa <> 'cancelado'
     and coalesce(btrim(c.cliente_fone), '') <> ''
), x as (
  select k.bling_id, k.etapa, k.canal, v.status, v.motivo,
         exists (select 1 from public.carbo_msg_envios o
                  where o.bling_id = k.bling_id
                    and o.etapa in ('nf_emitida', 'etiqueta', 'em_transito', 'entregue')) as tem_outro_aviso
    from cards k
    left join public.carbo_msg_envios v on v.bling_id = k.bling_id and v.etapa = 'confirmado'
)
select canal,
       case when status in ('enviado', 'entregue', 'lido') then '1 saiu'
            when status in ('falhou', 'erro') then '2 a Meta recusou'
            when status = 'pendente' then '3 na fila: ' || coalesce(left(motivo, 60), 'sem motivo')
            when status = 'ignorado' then '4 segurado: ' || coalesce(left(motivo, 60), 'sem motivo')
            when status is null and etapa = 'confirmado' then '5 nunca entrou: o card está em Confirmado agora'
            when status is null and (tem_outro_aviso or etapa <> 'confirmado')
                 then '6 nunca entrou: o card já chegou em outra etapa'
            else '7 outro: ' || coalesce(status, 'sem registro') end as situacao,
       count(*) as pedidos
  from x
 group by 1, 2
 order by 1, 2;

-- BLOCO 2 — "Saiu para entrega": o aviso depende de o rastreio dizer "saiu para
--   entrega". Mostra se o modelo está ligado, quantos avisos saíram, e quem hoje diz
--   "saiu para entrega": o rastreio que a fila lê (rastreio_card) e o robô da
--   transportadora (que a fila ainda NÃO lê).
select
  (select t.ativo from public.carbo_msg_templates t where t.etapa = 'saiu_entrega')        as modelo_ligado,
  (select t.meta_status from public.carbo_msg_templates t where t.etapa = 'saiu_entrega')  as modelo_na_meta,
  (select count(*) from public.carbo_msg_envios v
    where v.etapa = 'saiu_entrega' and v.status in ('enviado', 'entregue', 'lido')
      and v.enviado_em >= now() - interval '7 days')                                       as avisos_em_7_dias,
  (select to_char(max(v.enviado_em) at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
     from public.carbo_msg_envios v
    where v.etapa = 'saiu_entrega' and v.status in ('enviado', 'entregue', 'lido'))        as ultimo_aviso,
  (select jsonb_object_agg(coalesce(s.status, 'vazio'), s.n)
     from (select r.status, count(*) as n from public.rastreio_card r
            where r.entregue_em is null group by 1) s)                                     as rastreio_da_fila_em_aberto,
  (select count(*) from public.carbo_rastreio_transp t where t.situacao = 'saiu_entrega')  as transportadora_diz_saiu_agora,
  (select count(*) from public.carbo_rastreio_transp t
    where t.entregue_em >= now() - interval '7 days')                                      as entregues_em_7_dias_pela_transportadora;
