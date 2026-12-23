-- ═══════════════════════════════════════════════════════════════════════════
-- Mapa ao vivo: permissões da função com período (23/12/2026)
--
-- A `carbo_mapa_ao_vivo(date, date)` (20261223122419) é função NOVA: a de um
-- argumento foi apagada e as permissões dela foram junto. Função nova nasce
-- executável por `anon` (padrão do Supabase). A guarda de dentro recusa quem
-- não tem o Admin, mas a regra do repositório é tirar o `anon` sempre.
-- Tolerante: o que não der certo vai a `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_n int;
begin
  select count(*) into v_n
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'carbo_mapa_ao_vivo';

  if to_regprocedure('public.carbo_mapa_ao_vivo(date, date)') is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261309', 'permissões de carbo_mapa_ao_vivo', false,
            format('a função de dois argumentos não existe (%s assinatura(s) com esse nome)', v_n));
    return;
  end if;

  -- O grant ANTES do revoke: quem está logado nunca fica sem a função.
  grant execute on function public.carbo_mapa_ao_vivo(date, date) to authenticated, service_role;
  revoke execute on function public.carbo_mapa_ao_vivo(date, date) from anon, public;

  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261309', 'permissões de carbo_mapa_ao_vivo', v_n = 1,
          case when v_n = 1 then 'anon fora; logado e servidor executam'
               else format('permissões postas, mas há %s assinaturas com esse nome: a tela recebe "function is not unique"', v_n) end);
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261309', 'permissões de carbo_mapa_ao_vivo', false, sqlerrm);
end $$;

notify pgrst, 'reload schema';
