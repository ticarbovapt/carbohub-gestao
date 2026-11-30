\set ON_ERROR_STOP 0
select public.carbo_seg_aplicar(false);
-- como o FINANÇAS
begin; set local role authenticated; set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000f"}';
select 'fin le t_fin' as caso, count(*) from public.t_fin;
select 'fin fin_resumo' as caso, * from public.fin_resumo('2026-01-01');
select 'fin fin_out' as caso, * from public.fin_out(7);
select 'fin sobrecarga int' as caso, public.fin_sobrecarga(3), public.fin_sobrecarga('x'::text);
commit;
-- como o CRM: t_fin só a linha DELE (regra do dono), e a função de finanças RECUSA
begin; set local role authenticated; set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000c"}';
select 'crm le t_fin (só a dele = 1)' as caso, count(*) from public.t_fin;
select 'crm crm_json' as caso, public.crm_json(4);
select 'crm crm_void' as caso, public.crm_void(4);
select 'crm chama_outra (passa: crm está na lista da sobrecarga)' as caso, public.chama_outra();
select 'crm le t_todos' as caso, count(*) from public.t_todos;
commit;
begin; set local role authenticated; set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000c"}';
select 'crm fin_resumo (TEM DE RECUSAR)' as caso, * from public.fin_resumo('2026-01-01');
rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000c"}';
select 'crm so_servidor (TEM DE RECUSAR: sem execute)' as caso, public.so_servidor();
rollback;
begin; set local role authenticated; set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000c"}';
insert into public.t_fin values (9, null);
rollback;
-- ATENDIMENTO grava t_trig e o gatilho grava t_log
begin; set local role authenticated; set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000a"}';
insert into public.t_trig values (5);
select 'aten t_log via gatilho' as caso, count(*) from public.t_log;
select 'aten le t_fin (0)' as caso, count(*) from public.t_fin;
rollback;
-- OPS lê pela visão
begin; set local role authenticated; set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000b"}';
select 'ops le v_base (1)' as caso, count(*) from public.v_base;
select 'ops le t_ninguem (0)' as caso, count(*) from public.t_ninguem;
rollback;
-- ADMIN (has_role) passa em tudo
begin; set local role authenticated; set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000ad"}';
select 'admin le t_fin (2)' as caso, count(*) from public.t_fin;
select 'admin t_ninguem (1)' as caso, count(*) from public.t_ninguem;
select 'admin fin_resumo' as caso, * from public.fin_resumo('2026-01-01');
rollback;
-- SERVICE ROLE e sem requisição passam na guarda
begin; set local role service_role; set local request.jwt.claims = '{"role":"service_role"}';
select 'service fin_resumo' as caso, * from public.fin_resumo('2026-01-01');
rollback;
select 'sem requisição (cron)' as caso, * from public.fin_resumo('2026-01-01');
select 'desfazer' as caso, public.carbo_seg_desfazer();
select 'depois de desfazer: regra de t_fin' as caso, qual from pg_policies where tablename='t_fin' and policyname='p_t_fin';
select 'depois de desfazer: fin_resumo é a original?' as caso, prosrc from pg_proc where proname='fin_resumo';
select 'nucleos que sobraram' as caso, count(*) from pg_proc where proname like '%__nucleo%';
select 'authenticated executa so_servidor de novo' as caso, has_function_privilege('authenticated','public.so_servidor()','execute');
select 'reaplica depois de desfazer' as caso, public.carbo_seg_calcular(), public.carbo_seg_aplicar(false);
