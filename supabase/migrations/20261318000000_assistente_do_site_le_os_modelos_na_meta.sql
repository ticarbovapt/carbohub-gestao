-- ═════════════════════════════════════════════════════════════════════════════
-- Assistente do site — o robô LÊ na Meta a situação dos seus modelos (24/12/2026)
--
-- Os três modelos do assistente (`vapt_confirmacao_agendamento`,
-- `vapt_contato_consultor`, `vapt_retomada_atendimento`) foram criados direto
-- no WhatsApp Manager. O catálogo (`carbo_wa_modelos_meta`) só conhece modelo
-- criado pelo Admin ou relido à mão, e o aviso de "aprovado" da Meta só
-- ATUALIZA linha que já existe (`carbo_wa_modelo_status`). Resultado: a
-- aprovação chegaria e o envio continuaria parado, sem ninguém saber por quê.
--
-- Então, enquanto faltar algum dos três como APPROVED no catálogo, um cron
-- chama `vapt-chat-confirmacao?modelos=1` a cada 5 minutos, e a função lê os
-- três na Meta e grava no catálogo. Com os três aprovados, o cron para de
-- chamar sozinho; mudança posterior (pausado, desativado) chega pelo aviso da
-- Meta, que aí já acha a linha.
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- Falta algum dos três modelos como APPROVED na conta do número?
create or replace function public.carbo_vapt_chat_modelos_faltando()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce((
    select c.ativo and not (
          public.carbo_vapt_chat_modelo_aprovado(c.numero_id, c.modelo_agenda, c.idioma)
      and public.carbo_vapt_chat_modelo_aprovado(c.numero_id, c.modelo_consultor, c.idioma)
      and public.carbo_vapt_chat_modelo_aprovado(c.numero_id, c.modelo_retomada, c.idioma))
    from public.carbo_vapt_chat_confirmacao_config c where c.id), false);
$$;

revoke all on function public.carbo_vapt_chat_modelos_faltando() from public, anon, authenticated;
grant execute on function public.carbo_vapt_chat_modelos_faltando() to service_role;

do $cron$
declare v_secret text; v_cmd text; j bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where command ~ 'X-Cron-Secret' and command ~ 'wpkfirmapxevzpxjovjr'
   order by (jobname = 'bling2-sync-incremental') desc, jobid limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261318', 'cron vapt-chat-modelos-5min', false,
            'Não consegui ler o X-Cron-Secret de um job existente — agende à mão.');
    return;
  end if;
  for j in select jobid from cron.job where jobname = 'vapt-chat-modelos-5min' loop
    perform cron.unschedule(j);
  end loop;
  v_cmd := format(
    'select net.http_post(url := %L, headers := jsonb_build_object(%L, %L, %L, %L), body := %L::jsonb, timeout_milliseconds := 60000) as request_id '
    || 'where public.carbo_vapt_chat_modelos_faltando();',
    'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/vapt-chat-confirmacao?modelos=1',
    'Content-Type', 'application/json',
    'X-Cron-Secret', v_secret,
    '{"source":"cron"}'
  );
  perform cron.schedule('vapt-chat-modelos-5min', '*/5 * * * *', v_cmd);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261318', 'cron vapt-chat-modelos-5min', true, 'agendado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261318', 'cron vapt-chat-modelos-5min', false, sqlerrm);
end $cron$;

notify pgrst, 'reload schema';
