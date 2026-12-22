-- ─────────────────────────────────────────────────────────────────────────────
-- Mutirão de releitura das contas do Bling (22/12/2026) — TEMPORÁRIO
--
-- A 20261295 pôs os robôs para reler o detalhe em rodízio (~100 títulos por
-- rodada de 10 min): o histórico inteiro levaria ~12 h na matriz e ~1 dia na
-- filial. Pedido do dono do processo no mesmo dia: o Financeiro precisa disso
-- pronto até o meio-dia. Aqui nascem DOIS agendamentos temporários, um por
-- conta do Bling, que chamam o modo `mutirao` das funções a cada 2 min.
--
--   • relê só o que ainda não foi relido desde o MARCO (a hora desta migração);
--   • começa 4 min depois (o deploy das funções leva alguns minutos; a função
--     antiga da matriz ignoraria o corpo e rodaria uma rodada inteira);
--   • ⚠️ SE APAGA SOZINHO: quando não sobra título anterior ao marco, ou 10 h
--     depois, o próprio comando chama `cron.unschedule`. Passado o prazo ele não
--     chama mais nada, mesmo que o apagar falhe.
--   • as funções só LEEM o token do Bling (quem renova é o bling-sync e o
--     bling2-sync) e só leem do Bling.
--
-- ⚠️ Nunca aborta: sem o segredo ou sem o pg_cron, registra em
-- `carbo_migracao_log` e segue. Acompanhar: BLOCO 7 de
-- `supabase/consultas/contas_iguais_ao_bling.sql`.
-- ─────────────────────────────────────────────────────────────────────────────
do $mut$
declare
  v_secret text;
  v_marco  text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  v_inicio text := to_char((now() + interval '4 minutes') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  v_fim    text := to_char((now() + interval '10 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  v_cmd    text;
  c        record;
  j        bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where jobname = 'bling2-sync-incremental' limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261296', 'mutirão das contas', false, 'não li o X-Cron-Secret do job bling2-sync-incremental: nada agendado');
    return;
  end if;

  for c in
    select * from (values
      ('contas-mutirao-matriz', '1-59/2 * * * *', 'bling-contas-espelho', 'bling_contas_pagar',  'bling_contas_receber'),
      ('contas-mutirao-filial', '*/2 * * * *',    'bling2-contas',        'bling2_contas_pagar', 'bling2_contas_receber')
    ) as t(nome, quando, funcao, tab_pagar, tab_receber)
  loop
    for j in select jobid from cron.job where jobname = c.nome loop
      perform cron.unschedule(j);
    end loop;
    v_cmd := format($cmd$
do $job$
begin
  if now() > %1$L::timestamptz
     or not exists (select 1 from public.%2$I where situacao <> 'excluido' and (detalhe_em is null or detalhe_em < %3$L::timestamptz)
                    union all
                    select 1 from public.%4$I where situacao <> 'excluido' and (detalhe_em is null or detalhe_em < %3$L::timestamptz)) then
    begin
      perform cron.unschedule(%5$L);
    exception when others then null;
    end;
  elsif now() > %6$L::timestamptz then
    perform net.http_post(
      url := %7$L,
      headers := jsonb_build_object('Content-Type', 'application/json', 'X-Cron-Secret', %8$L),
      body := jsonb_build_object('acao', 'mutirao', 'marco', %3$L),
      timeout_milliseconds := 150000);
  end if;
end $job$;
$cmd$, v_fim, c.tab_pagar, v_marco, c.tab_receber, c.nome, v_inicio,
       'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/' || c.funcao, v_secret);
    perform cron.schedule(c.nome, c.quando, v_cmd);
  end loop;

  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261296', 'mutirão das contas', true, 'agendados contas-mutirao-matriz e contas-mutirao-filial · marco ' || v_marco || ' · até ' || v_fim);
exception when others then
  begin
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261296', 'mutirão das contas', false, sqlerrm);
  exception when others then null;
  end;
end $mut$;
