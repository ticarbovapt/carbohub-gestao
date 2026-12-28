-- ═══════════════════════════════════════════════════════════════════════════
-- O card da Esteira anda pelo que a transportadora diz (20261320, 28/12/2026)
-- Rode um bloco por vez. Os blocos 1, 2 e 4 só leem.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — a migração entrou? Esperado: duas linhas com ok = true
--   cron carbo-rastreio-transp-aplicar-5min · carbo_atend_distribuir
select alvo, ok, detalhe, feito_em
  from public.carbo_migracao_log
 where migracao = '20261320000000'
 order by feito_em;

-- BLOCO 2 — ENSAIO: o que aconteceria se ligasse agora. Não grava nada.
--   pedidos                       cards que andariam
--   passam_a_postado / _entregue  para onde
--   avisos_em_transito / _entregue  quantos clientes receberiam WhatsApp (coleta
--                                 ou entrega das últimas 48 h; o resto não avisa)
--   entregues_ha_mais_de_30_dias  entram na régua de recompra já vencidos do prazo
--                                 de 30/45 dias (podem receber a oferta de recompra)
select jsonb_pretty(public.carbo_rastreio_transp_aplicar(true)) as ensaio;

-- BLOCO 3 — LIGAR (decisão). A partir daqui, a cada 5 minutos, o que a
-- transportadora informar preenche o carimbo que o Melhor Envio não deu.
update public.carbo_posvenda_config set esteira_pela_transportadora = true where id;

-- BLOCO 4 — acompanhar: carimbos que vieram da transportadora e avisos freados
select 'etiquetas com postagem da transportadora' as o_que, count(*) as n
  from public.melhorenvio_envios where postado_fonte = 'transportadora'
union all
select 'etiquetas com entrega da transportadora', count(*)
  from public.melhorenvio_envios where entregue_fonte = 'transportadora'
union all
select 'rastreios com carimbo da transportadora', count(*)
  from public.rastreio_envios where 'transportadora' in (postado_fonte, entregue_fonte)
union all
select 'avisos freados (carimbo com mais de 48 h)', count(*)
  from public.carbo_msg_envios where motivo like 'freio 20261320%'
union all
select 'cards esperando recálculo da Esteira', count(*) from public.carbo_esteira_pendentes;

-- BLOCO 5 — DESLIGAR (o que já foi preenchido fica; nada novo é preenchido)
-- update public.carbo_posvenda_config set esteira_pela_transportadora = false where id;
select esteira_pela_transportadora as ligado from public.carbo_posvenda_config;
