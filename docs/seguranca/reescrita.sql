
create or replace function public.fin_resumo(p_de date, p_ate date default null) returns table (total numeric, qtd bigint)
 language sql stable security definer set search_path = public as $$ select 99::numeric, 1::bigint $$;
select public.carbo_seg_calcular();
select 'plano depois da reescrita' as caso, acao, motivo from carbo_seg_plano_funcoes where assinatura like 'fin_resumo%';
select 'reaplica' as caso, public.carbo_seg_aplicar(false);
begin; set local role authenticated; set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000f"}';
select 'fin vê a versão NOVA (99)' as caso, * from public.fin_resumo('2026-01-01'); commit;
begin; set local role authenticated; set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000c"}';
select 'crm RECUSA' as caso, * from public.fin_resumo('2026-01-01'); rollback;
select 'núcleos de fin_resumo (1)' as caso, count(*) from pg_proc where proname like 'fin_resumo__nucleo%';
select 'aplicar de novo não muda nada' as caso, public.carbo_seg_aplicar(false);
