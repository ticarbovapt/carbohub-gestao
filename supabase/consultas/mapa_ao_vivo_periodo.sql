-- Mapa ao vivo com período (migração 20261223122419 + permissões 20261309).
-- Só leitura. Rode UM bloco por vez.

-- ── BLOCO 1 ── UMA assinatura só (duas fariam a tela receber "function is not unique")
--   e quem pode executar: `anon` tem de vir false.
select p.oid::regprocedure::text as assinatura,
       has_function_privilege('anon', p.oid, 'execute')          as anon_executa,
       has_function_privilege('authenticated', p.oid, 'execute') as logado_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'carbo_mapa_ao_vivo';

-- ── BLOCO 2 ── as permissões entraram? (ok = true)
select alvo, ok, detalhe, to_char(feito_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as quando
  from public.carbo_migracao_log
 where migracao = '20261309'
 order by feito_em;

-- ⚠️ No SQL Editor a função RECUSA ("sem acesso ao mapa ao vivo"): não há
--    usuário logado. O intervalo se confere na tela (Admin → Mapa ao vivo).
