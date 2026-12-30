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

-- BLOCO 6 — os parados há mais de 8 horas, procurados no Bling pelo NOME do cliente.
--   Serve para separar "o pedido não existe no Bling" de "existe com um código que não
--   reconhecemos". Nome não é chave: é só para olhar. As duas últimas colunas dizem se a
--   nossa cópia do Bling está em dia (último pedido que ela tem e quando foi lida).
with pago as (
  select a.pedido_loja, a.cliente, a.total, a.ordered_at, a.minutos_parado
    from public.ecommerce_aguardando_bling a
   where a.minutos_parado >= 480
), b as (
  select bo.numero, bo.numero_loja, bo.situacao_id, bo.total, bo.data,
         (coalesce(bo.nf_bling_id, 0) <> 0) as tem_nf,
         public.carbo_nome_chave(bo.contato_nome) as nome
    from public.bling2_orders bo
   where bo.data >= to_char(now() - interval '12 days', 'YYYY-MM-DD')
), espelho as (
  select max(bo.synced_at) as lido_em,
         max(bo.numero::bigint) filter (where bo.numero ~ '^[0-9]+$') as ultimo
    from public.bling2_orders bo
)
select p.pedido_loja as carrinho, p.cliente, p.total, (p.minutos_parado / 60) as horas,
       b.numero as pedido_bling, b.numero_loja, b.situacao_id, b.total as total_bling,
       b.data as data_bling, b.tem_nf,
       e.ultimo as ultimo_pedido_na_copia,
       to_char(e.lido_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as copia_lida_em
  from pago p
  cross join espelho e
  left join b
    on b.nome = public.carbo_nome_chave(p.cliente)
   and b.data >= to_char((p.ordered_at at time zone 'America/Sao_Paulo')::date - 1, 'YYYY-MM-DD')
 order by (b.numero is null), p.minutos_parado desc;
