-- ═══════════════════════════════════════════════════════════════════════════
-- CSAT do CarboZé SAC (20261228, Etapa 7b). Rode bloco a bloco no SQL Editor.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — instalado? (só leitura)
select alvo, ok, detalhe from public.carbo_migracao_log
 where migracao = '20261228000000' order by feito_em;
select jobname, schedule, active from cron.job where jobname = 'whatsapp-csat-2min';

-- BLOCO 2 — LIGAR (também dá pelo Admin → Atendimento → CSAT).
update public.carbo_atend_csat_config set ativo = true, atualizado_em = now() where id;

-- BLOCO 3 — acompanhar (só leitura).
select status, count(*), round(avg(nota), 2) as media,
       min(criado_em) as primeira, max(criado_em) as ultima
  from public.carbo_atend_csat
 group by status order by 2 desc;

select c.criado_em, c.status, c.nota, c.atendente_nome, ct.nome as cliente, c.erro
  from public.carbo_atend_csat c
  left join public.carbo_wa_contatos ct on ct.numero_id = c.numero_id and ct.wa_id = c.wa_id
 order by c.criado_em desc
 limit 30;

-- O robô respondeu? (o desfecho real mora no pg_net, nunca no cron.job_run_details)
select r.created, r.status_code, left(r.content::text, 300) as corpo
  from net._http_response r
 where r.content::text like '%reservados%'
 order by r.created desc
 limit 5;

-- BLOCO 4 — DESLIGAR.
update public.carbo_atend_csat_config set ativo = false, atualizado_em = now() where id;
