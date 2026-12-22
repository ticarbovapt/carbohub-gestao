-- ═══════════════════════════════════════════════════════════════════════════
-- Disparos de WhatsApp (Admin → E-commerce → Disparos) — conferir e acompanhar
-- Migração 20261299 · função `whatsapp-disparo`. Só LEITURA, menos o BLOCO 5.
-- ⚠️ O SQL Editor mostra só o resultado da ÚLTIMA consulta: rode um bloco por vez.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── BLOCO 1 — a migração entrou inteira? ────────────────────────────────────
-- Esperado: 2 linhas com ok = true (o aviso do SAC e o agendamento) e
-- `agendado` = 1. `ok = false` no agendamento: rode o BLOCO 5.
select l.alvo, l.ok, l.detalhe,
       (select count(*) from cron.job j where j.jobname = 'whatsapp-disparo-1min') as agendado
  from public.carbo_migracao_log l
 where l.migracao = '20261299'
 order by l.feito_em;

-- ── BLOCO 2 — o tamanho de cada público, sem criar nada ─────────────────────
select 'carrinho' as publico, public.carbo_campanha_previa('carrinho') - 'amostra' as resultado
union all select 'clientes', public.carbo_campanha_previa('clientes') - 'amostra'
union all select 'recompra (30 dias)', public.carbo_campanha_previa('recompra', '{"sem_comprar_dias": 30}') - 'amostra'
union all select 'todos', public.carbo_campanha_previa('todos') - 'amostra';

-- ── BLOCO 3 — os disparos e em que pé estão ─────────────────────────────────
select c.nome, c.status, c.pausa_motivo, c.espera_motivo, c.total, c.por_minuto,
       count(*) filter (where d.status = 'pendente') as na_fila,
       count(*) filter (where d.status = 'enviando') as enviando,
       count(*) filter (where d.status = 'enviado')  as enviados,
       count(*) filter (where d.status = 'falhou')   as falharam,
       count(*) filter (where d.status = 'pulado')   as pulados,
       to_char(c.iniciado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as iniciado
  from public.carbo_campanhas c
  left join public.carbo_campanha_destinatarios d on d.disparo_id = c.id
 group by c.id
 order by c.criado_em desc;

-- ── BLOCO 4 — o que o robô respondeu nas últimas rodadas ────────────────────
-- ⚠️ `cron.job_run_details` só diz que a chamada SAIU. O desfecho está aqui.
select to_char(r.created at time zone 'America/Sao_Paulo', 'HH24:MI:SS') as quando,
       r.status_code, r.timed_out, left(coalesce(r.content, r.error_msg), 400) as resposta
  from net._http_response r
 where r.created > now() - interval '30 minutes'
   and r.content like '%"pegos"%'
 order by r.created desc
 limit 15;

-- ── BLOCO 5 — agendar o robô (só se o BLOCO 1 disse que não agendou) ────────
-- Copia o segredo de um job que funciona; não imprime o segredo.
do $$
declare v_secret text; j bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where command ~ 'X-Cron-Secret' and jobname in ('whatsapp-meta-1min', 'bling2-sync-incremental')
   order by (jobname = 'whatsapp-meta-1min') desc limit 1;
  if coalesce(btrim(v_secret), '') = '' then raise exception 'Não achei o segredo em nenhum job existente.'; end if;
  for j in select jobid from cron.job where jobname = 'whatsapp-disparo-1min' loop perform cron.unschedule(j); end loop;
  perform cron.schedule('whatsapp-disparo-1min', '* * * * *', format(
    'select net.http_post(url := %L, headers := jsonb_build_object(%L, %L, %L, %L), body := %L::jsonb, timeout_milliseconds := 58000) as request_id where exists (select 1 from public.carbo_campanhas where status = %L);',
    'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/whatsapp-disparo',
    'Content-Type', 'application/json', 'X-Cron-Secret', v_secret, '{"acao":"drenar","source":"cron"}', 'enviando'));
end $$;
select jobname, schedule, active from cron.job where jobname = 'whatsapp-disparo-1min';

-- ── BLOCO 6 — freio de mão ──────────────────────────────────────────────────
-- Pausa TODO disparo que está enviando (a tela retoma um a um).
-- update public.carbo_campanhas set status = 'pausado', pausa_motivo = 'pausado pelo SQL Editor', atualizado_em = now() where status = 'enviando';
