-- ═══════════════════════════════════════════════════════════════════════════
-- Coluna "Pago" da Esteira × Bling (20261343, 29/12/2026). Rode um bloco por vez.
-- Só o BLOCO 3 grava.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — cada pedido parado há mais de 8 horas no Pago e o que o Bling tem dele.
--   prova            transacao / numero_compra = é o pedido · documento_valor = mesmo CPF e valor
--                    documento = só o mesmo CPF · (vazio) = não achei nada no Bling
--   situacao         9 Atendido · 12 Cancelado · outro = ainda não atendido no Bling
--   na_esteira       o pedido do Bling aparece nas outras colunas
--   de_outra_compra  o pedido do Bling é de outra compra do mesmo cliente
select a.pedido_loja as carrinho, a.cliente, a.total, (a.minutos_parado / 60) as horas,
       c.prova, c.conta as bling, c.numero as pedido_bling, c.numero_loja,
       c.situacao_id || ' ' || coalesce(c.situacao, '') as situacao,
       c.total_bling, c.data_bling, c.nf_numero, c.nf_situacao, c.na_esteira, c.etapa, c.de_outra_compra,
       r.como as ja_saiu
  from public.ecommerce_aguardando_bling a
  left join public.carbo_pago_candidatos(480) c
    on c.platform = a.platform and c.pedido_loja = a.pedido_loja
  left join public.carbo_pago_resolvido r
    on r.platform = a.platform and r.pedido_loja = a.pedido_loja
 where a.minutos_parado >= 480
 order by a.minutos_parado desc, c.prova;

-- BLOCO 2 — ENSAIO: quem sairia do Pago agora (não grava).
select jsonb_pretty(public.carbo_pago_destravar(true)) as ensaio;

-- BLOCO 3 — tirar agora (o agendamento faz isto de 5 em 5 minutos).
select jsonb_pretty(public.carbo_pago_destravar(false)) as feito;

-- BLOCO 4 — quem já saiu, e por quê.
select r.em, r.platform, r.pedido_loja, r.como, r.bling_numero, r.nf_numero, r.motivo,
       (select p.full_name from public.profiles p where p.id = r.por) as por
  from public.carbo_pago_resolvido r
 order by r.em desc
 limit 200;

-- BLOCO 5 — o agendamento está rodando?
select j.jobname, j.schedule, j.active,
       (select max(d.start_time) from cron.job_run_details d where d.jobid = j.jobid) as ultima,
       (select d.status from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) as status
  from cron.job j
 where j.jobname = 'carbo-pago-destravar-5min';
