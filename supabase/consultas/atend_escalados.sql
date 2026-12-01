-- ═══════════════════════════════════════════════════════════════════════════
-- Escalar para o gestor (migração 20261225000000, docs/atendimento-celula/PLANO.md)
-- Rodar no SQL Editor, UM BLOCO POR VEZ.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — a migração entrou? (espera: tudo true)
select
  (select count(*) = 1 from pg_proc where proname = 'carbo_atend_escalar')               as funcao_escalar,
  (select count(*) = 1 from pg_proc where proname = 'carbo_atend_escalados_lista')       as funcao_lista,
  (select count(*) = 1 from pg_proc where proname = 'carbo_atendimento_rodadas_todas')   as metricas_com_filtro,
  (select count(*) = 1 from pg_proc where proname = 'carbo_shopee_posvenda_preparar_acao') as decisao_gestor,
  (select count(*) = 2 from public.carbo_notif_tipos where tipo like 'atend_escalado%')  as avisos_cadastrados;

-- BLOCO 2 — o que a migração anotou (espera: ok = true)
select alvo, ok, detalhe from public.carbo_migracao_log where migracao = '20261225000000';

-- BLOCO 3 — quem recebe o aviso de escalado (gestores com o app Atendimento)
select p.full_name
  from public.profiles p
 where 'carbo_atendimento' = any (coalesce(p.allowed_interfaces, '{}'))
   and public.carbo_is_gestor(p.id)
 order by 1;

-- BLOCO 4 — os escalados e as decisões de devolução enviadas à Shopee
select e.escalado_em, e.origem, e.titulo, e.status, left(e.motivo, 80) as motivo
  from public.carbo_atend_escalados e order by e.escalado_em desc limit 20;
select a.em, a.return_sn, a.acao, a.ok, a.http,
       case when not a.ok then left(a.resposta::text, 300) end as o_que_a_shopee_disse
  from public.shopee_posvenda_acoes a order by a.em desc limit 20;
