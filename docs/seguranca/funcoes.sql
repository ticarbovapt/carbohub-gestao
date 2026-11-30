

-- ═══════════════════════════════════════════════════════════════════════════
-- carbo_seg_calcular() — o grafo, o alcance de cada app e o PLANO
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.carbo_seg_calcular()
returns jsonb
language plpgsql set search_path = public as $$
declare
  v_todas text[];
  v_res jsonb;
begin
  -- 0. Os objetos (relações e funções) dos schemas de NEGÓCIO.
  create temp table if not exists _seg_obj (tipo char(1), oid oid, nome text, schema text) on commit drop;
  truncate _seg_obj;
  insert into _seg_obj
  select 'r', c.oid, c.relname::text, n.nspname::text
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r','p','v','m','f')
     and n.nspname not in ('pg_catalog','information_schema','pg_toast','extensions','graphql','graphql_public',
                           'pgsodium','pgsodium_masks','vault','realtime','supabase_functions','net','cron',
                           'pgbouncer','supabase_migrations','_realtime','_analytics','auth','storage')
     and n.nspname not like 'pg\_%'
  union all
  select 'f', p.oid, p.proname::text, n.nspname::text
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where p.prokind = 'f'
     and n.nspname not in ('pg_catalog','information_schema','pg_toast','extensions','graphql','graphql_public',
                           'pgsodium','pgsodium_masks','vault','realtime','supabase_functions','net','cron',
                           'pgbouncer','supabase_migrations','_realtime','_analytics','auth','storage')
     and n.nspname not like 'pg\_%'
     -- função que pertence a extensão não é nossa
     and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e');
  create index if not exists _seg_obj_nome on _seg_obj (nome);

  -- 1. As arestas.
  truncate public.carbo_seg_arestas;

  -- (a) visão → o que ela lê. Visão do dono (sem security_invoker) lê as
  --     tabelas COMO DONO; materializada guarda o dado (ninguém lê a base).
  insert into public.carbo_seg_arestas
  select distinct 'r', v.oid,
         case when d.refclassid = 'pg_class'::regclass then 'r' else 'f' end,
         d.refobjid,
         case when d.refclassid = 'pg_class'::regclass
              then (v.relkind = 'm' or coalesce(array_to_string(v.reloptions, ','), '') !~* 'security_invoker=(true|on|1|yes)')
              else false end,
         'visao'
    from pg_class v
    join pg_rewrite rw on rw.ev_class = v.oid
    join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = rw.oid
   where v.relkind in ('v','m')
     and d.refobjid <> v.oid
     and d.refclassid in ('pg_class'::regclass, 'pg_proc'::regclass)
     and exists (select 1 from _seg_obj o where o.oid = v.oid and o.tipo = 'r');

  -- (b) função → o que o CORPO cita pelo nome. SECURITY DEFINER corta o
  --     caminho para tabela (lê como dono), não para função.
  insert into public.carbo_seg_arestas
  select distinct 'f', f.oid, o.tipo, o.oid, p.prosecdef, 'corpo'
    from _seg_obj f
    join pg_proc p on p.oid = f.oid
    cross join lateral (
      select distinct t from regexp_split_to_table(lower(p.prosrc), '[^a-z0-9_]+') t where length(t) > 2
    ) tk
    join _seg_obj o on o.nome = tk.t
   where f.tipo = 'f'
     and p.prolang in (select oid from pg_language where lanname in ('sql','plpgsql'))
     and o.oid <> f.oid;

  -- (c) tabela → função de GATILHO (roda para quem grava).
  insert into public.carbo_seg_arestas
  select distinct 'r', t.tgrelid, 'f', t.tgfoid, false, 'gatilho'
    from pg_trigger t
   where not t.tgisinternal
     and exists (select 1 from _seg_obj o where o.oid = t.tgrelid and o.tipo = 'r');

  -- (d) tabela → o que a REGRA (RLS) cita: ela roda como quem lê.
  insert into public.carbo_seg_arestas
  select distinct 'r', pol.polrelid, o.tipo, o.oid, false, 'regra'
    from pg_policy pol
    cross join lateral (
      select distinct t from regexp_split_to_table(lower(
        coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ' ' ||
        coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '')), '[^a-z0-9_]+') t
    ) tk
    join _seg_obj o on o.nome = tk.t
   where o.oid <> pol.polrelid;

  -- (e) tabela → função de valor PADRÃO / CHECK (roda para quem grava).
  insert into public.carbo_seg_arestas
  select distinct 'r', x.rel, o.tipo, o.oid, false, 'padrao'
    from (
      select ad.adrelid as rel, pg_get_expr(ad.adbin, ad.adrelid) as expr from pg_attrdef ad
      union all
      select co.conrelid, pg_get_expr(co.conbin, co.conrelid) from pg_constraint co where co.contype = 'c' and co.conrelid <> 0
    ) x
    cross join lateral (select distinct t from regexp_split_to_table(lower(x.expr), '[^a-z0-9_]+') t) tk
    join _seg_obj o on o.nome = tk.t and o.tipo = 'f';

  -- 2. O alcance de cada app, até parar de crescer.
  truncate public.carbo_seg_alcance;
  insert into public.carbo_seg_alcance(app, tipo, oid, sob_dono)
  with recursive alc(app, tipo, oid, sob_dono) as (
    select distinct u.app, o.tipo, o.oid, false
      from public.carbo_seg_uso u
      join _seg_obj o on o.nome = u.nome
    union
    select a.app, e.para_tipo, e.para_oid, a.sob_dono or e.cruza_dono
      from alc a
      join public.carbo_seg_arestas e on e.de_tipo = a.tipo and e.de_oid = a.oid
  )
  select app, tipo, oid, sob_dono from alc;

  select array_agg(distinct f) into v_todas
    from public.carbo_seg_apps a, unnest(a.flags) f where not a.externo;

  -- 3. PLANO das tabelas: só as do `public` que têm regra `carbo_e_time_interno()`.
  truncate public.carbo_seg_plano_tabelas;
  insert into public.carbo_seg_plano_tabelas(tabela, apps, flags, acao, motivo)
  with alvo as (
    select c.oid, c.relname::text as tabela
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r','p') and c.relrowsecurity
       and exists (select 1 from pg_policies p
                    where p.schemaname = 'public' and p.tablename = c.relname
                      and (coalesce(p.qual,'') || coalesce(p.with_check,'')) ~ 'carbo_e_time_interno\(\)')
  ), quem as (
    select t.tabela,
           array_agg(distinct a.app order by a.app) filter (where a.app is not null) as apps,
           bool_or(ap.externo and ap.app <> 'edge') as externo
      from alvo t
      left join public.carbo_seg_alcance a on a.tipo = 'r' and a.oid = t.oid and not a.sob_dono and a.app <> 'edge'
      left join public.carbo_seg_apps ap on ap.app = a.app
     group by t.tabela
  ), fl as (
    select q.*, (select array_agg(distinct f order by f)
                   from public.carbo_seg_apps ap, unnest(ap.flags) f
                  where ap.app = any(coalesce(q.apps, '{}')) and not ap.externo) as flags
      from quem q
  )
  select tabela, apps, flags,
         case
           when not exists (select 1 from public.carbo_seg_conhecidos k where k.nome = fl.tabela) then 'manter'
           when coalesce(externo, false)       then 'manter'
           when flags @> v_todas               then 'manter'
           else 'restringir' end,
         case
           when not exists (select 1 from public.carbo_seg_conhecidos k where k.nome = fl.tabela) then 'fora do mapa (não nasceu de migração)'
           when coalesce(externo, false)       then 'um portal usa'
           when flags @> v_todas               then 'todos os apps usam'
           when flags is null                  then 'nenhuma tela usa: só admin e TI'
           else 'só os apps que usam' end
    from fl;
  update public.carbo_seg_plano_tabelas
     set flags = array['carbo_admin','carbo_ti']
   where acao = 'restringir' and flags is null;

  -- 4. PLANO das funções SECURITY DEFINER do `public`.
  truncate public.carbo_seg_plano_funcoes;
  insert into public.carbo_seg_plano_funcoes(fn_oid, assinatura, apps, flags, acao, motivo)
  with interna as (
    -- o que roda para TODO mundo que toca uma tabela: regra, padrão, gatilho,
    -- visão — e tudo o que essas funções chamam.
    with recursive ri(oid) as (
      select para_oid from public.carbo_seg_arestas
       where para_tipo = 'f' and origem in ('regra','padrao','gatilho','visao')
      union
      select e.para_oid from ri join public.carbo_seg_arestas e
        on e.de_tipo = 'f' and e.de_oid = ri.oid and e.para_tipo = 'f'
    ) select oid from ri
  ), fn as (
    select p.oid, p.proname::text as nome,
           p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as assinatura,
           p.prorettype, p.provariadic, p.prosrc, p.proretset,
           pg_get_function_result(p.oid) as resultado
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef
       and p.proname !~ '__nucleo'
       and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
       and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  ), quem as (
    select fn.*,
           (select array_agg(distinct a.app order by a.app) from public.carbo_seg_alcance a
             where a.tipo = 'f' and a.oid = fn.oid) as apps
      from fn
  ), fl as (
    select q.*,
           (select array_agg(distinct f order by f) from public.carbo_seg_apps ap, unnest(ap.flags) f
             where ap.app = any(coalesce(q.apps,'{}')) and not ap.externo) as flags,
           (select bool_or(ap.externo) from public.carbo_seg_apps ap where ap.app = any(coalesce(q.apps,'{}'))) as externo
      from quem q
  )
  select oid, assinatura, apps, flags,
    case
      when not exists (select 1 from public.carbo_seg_conhecidos k where k.nome = fl.nome) then 'manter'
      when not has_function_privilege('authenticated', fl.oid, 'execute') then 'manter'
      when fl.oid in (select oid from interna) then 'manter'
      when coalesce(externo, false) then 'manter'
      when fl.prosrc ~* 'carbo_tem_app|carbo_exige_app' then 'manter'
      when fl.provariadic <> 0 or fl.resultado ~* '\yany' or pg_get_function_identity_arguments(fl.oid) ~* '\yany'
        or (fl.proretset and fl.resultado = 'SETOF record') then 'manter'
      when flags is null then 'revogar'
      else 'proteger' end,
    case
      when not exists (select 1 from public.carbo_seg_conhecidos k where k.nome = fl.nome) then 'fora do mapa (não nasceu de migração)'
      when not has_function_privilege('authenticated', fl.oid, 'execute') then 'o login já não executa'
      when fl.oid in (select oid from interna) then 'usada por regra, gatilho, padrão ou visão'
      when coalesce(externo, false) then 'um portal ou edge function usa'
      when fl.prosrc ~* 'carbo_tem_app|carbo_exige_app' then 'já confere o app'
      when fl.provariadic <> 0 or fl.resultado ~* '\yany' or pg_get_function_identity_arguments(fl.oid) ~* '\yany'
        or (fl.proretset and fl.resultado = 'SETOF record') then 'assinatura que a troca automática não cobre: revisar à mão'
      when flags is null then 'nenhuma tela usa: só o servidor executa'
      else 'só os apps que usam' end
  from fl;

  select jsonb_build_object(
    'tabelas_restringir', (select count(*) from public.carbo_seg_plano_tabelas where acao = 'restringir'),
    'tabelas_manter',     (select count(*) from public.carbo_seg_plano_tabelas where acao = 'manter'),
    'funcoes_proteger',   (select count(*) from public.carbo_seg_plano_funcoes where acao = 'proteger'),
    'funcoes_revogar',    (select count(*) from public.carbo_seg_plano_funcoes where acao = 'revogar'),
    'funcoes_manter',     (select count(*) from public.carbo_seg_plano_funcoes where acao = 'manter'))
  into v_res;
  return v_res;
end $$;
revoke all on function public.carbo_seg_calcular() from public, anon, authenticated;


-- ═══════════════════════════════════════════════════════════════════════════
-- carbo_seg_aplicar(p_ensaio) — aplica o plano. Ensaio (padrão) faz tudo e
-- DESFAZ no fim: prova que cada troca funciona sem mudar nada.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.carbo_seg_aplicar(p_ensaio boolean default true)
returns jsonb
language plpgsql set search_path = public as $$
declare
  r record;
  v_flags text;
  v_qual text; v_check text;
  v_n_regras int := 0; v_n_prot int := 0; v_n_rev int := 0;
  v_nucleo text; v_args text; v_argsdef text; v_res text; v_corpo text; v_vol text;
  v_chamada text; v_guarda text; v_acl jsonb; v_temout boolean;
begin
  -- O plano é SEMPRE recalculado aqui: plano velho aponta para oid de função
  -- que já mudou (casca, núcleo, reescrita) e protegeria a função errada.
  perform public.carbo_seg_calcular();
  begin
    -- ── tabelas: troca SÓ o pedaço `carbo_e_time_interno()` ──
    for r in
      select p.tablename, p.policyname, p.qual, p.with_check, pl.flags
        from pg_policies p
        join public.carbo_seg_plano_tabelas pl on pl.tabela = p.tablename and pl.acao = 'restringir'
       where p.schemaname = 'public'
         and (coalesce(p.qual,'') || coalesce(p.with_check,'')) ~ 'carbo_e_time_interno\(\)'
    loop
      v_flags := format('public.carbo_tem_app(%L::text[])', r.flags);
      v_qual  := regexp_replace(r.qual,       '(public\.)?carbo_e_time_interno\(\)', v_flags, 'g');
      v_check := regexp_replace(r.with_check, '(public\.)?carbo_e_time_interno\(\)', v_flags, 'g');
      insert into public.carbo_seg_aplicado(tipo, objeto, antes)
      values ('regra', r.tablename || '.' || r.policyname,
              jsonb_build_object('tabela', r.tablename, 'regra', r.policyname, 'qual', r.qual, 'with_check', r.with_check));
      if v_qual is not null and v_check is not null then
        execute format('alter policy %I on public.%I using (%s) with check (%s)', r.policyname, r.tablename, v_qual, v_check);
      elsif v_qual is not null then
        execute format('alter policy %I on public.%I using (%s)', r.policyname, r.tablename, v_qual);
      else
        execute format('alter policy %I on public.%I with check (%s)', r.policyname, r.tablename, v_check);
      end if;
      v_n_regras := v_n_regras + 1;
    end loop;

    -- ── funções que só o SERVIDOR usa: tira o EXECUTE do login ──
    for r in
      select pf.fn_oid, p.proname, pg_get_function_identity_arguments(p.oid) as args, p.proacl
        from public.carbo_seg_plano_funcoes pf join pg_proc p on p.oid = pf.fn_oid
       where pf.acao = 'revogar'
    loop
      insert into public.carbo_seg_aplicado(tipo, objeto, antes)
      values ('revogada', r.proname || '(' || r.args || ')',
              jsonb_build_object('nome', r.proname, 'args', r.args, 'acl', coalesce(r.proacl::text, '')));
      execute format('revoke execute on function public.%I(%s) from public, anon, authenticated', r.proname, r.args);
      execute format('grant execute on function public.%I(%s) to service_role', r.proname, r.args);
      v_n_rev := v_n_rev + 1;
    end loop;

    -- ── funções das telas: a original vira `<nome>__nucleo` (só o servidor
    --    executa) e no lugar dela nasce uma casca com a MESMA assinatura que
    --    confere o app e chama o núcleo. Funciona igual para sql e plpgsql, e
    --    quem chamava pelo nome (tela, outra função) passa a passar pela guarda.
    for r in
      select pf.fn_oid, pf.flags, p.*
        from public.carbo_seg_plano_funcoes pf join pg_proc p on p.oid = pf.fn_oid
       where pf.acao = 'proteger'
    loop
      v_args    := pg_get_function_identity_arguments(r.fn_oid);
      v_argsdef := pg_get_function_arguments(r.fn_oid);
      v_res     := pg_get_function_result(r.fn_oid);
      v_nucleo  := left(r.proname, 40) || '__nucleo'
                   || case when (select count(*) from pg_proc p2 where p2.pronamespace = r.pronamespace and p2.proname = r.proname) > 1
                           then '_' || r.fn_oid::text else '' end;
      v_temout  := coalesce(r.proargmodes::text[] && array['o','t','b'], false);
      v_vol     := case r.provolatile when 'v' then 'volatile' else 'stable' end;
      v_guarda  := format('public.carbo_exige_app(%L::text[])', r.flags);
      select coalesce(string_agg('$' || i, ', ' order by i), '') into v_chamada
        from generate_series(1, r.pronargs) i;

      select coalesce(jsonb_agg(jsonb_build_object('quem', case when a.grantee = 0 then 'public' else a.grantee::regrole::text end)), '[]'::jsonb)
        into v_acl
        from aclexplode(coalesce(r.proacl, acldefault('f', r.proowner))) a
       where a.privilege_type = 'EXECUTE';

      insert into public.carbo_seg_aplicado(tipo, objeto, antes)
      values ('funcao', r.proname || '(' || v_args || ')',
              jsonb_build_object('nome', r.proname, 'nucleo', v_nucleo, 'args', v_args, 'acl', v_acl));

      -- Função protegida antes e REESCRITA depois por `create or replace` (que
      -- passa por cima da casca): o núcleo velho é o código ANTIGO — sai, e a
      -- versão nova vira o núcleo.
      if exists (select 1 from pg_proc p2
                  where p2.pronamespace = r.pronamespace and p2.proname = v_nucleo
                    and pg_get_function_identity_arguments(p2.oid) = v_args) then
        execute format('drop function public.%I(%s)', v_nucleo, v_args);
      end if;
      execute format('alter function public.%I(%s) rename to %I', r.proname, v_args, v_nucleo);
      execute format('revoke all on function public.%I(%s) from public, anon, authenticated', v_nucleo, v_args);
      execute format('grant execute on function public.%I(%s) to service_role', v_nucleo, v_args);

      if r.proretset or v_temout then
        v_corpo := format('select * from public.%I(%s) where %s', v_nucleo, v_chamada, v_guarda);
      elsif r.prorettype = 'void'::regtype then
        v_corpo := format('select %s; select public.%I(%s);', v_guarda, v_nucleo, v_chamada);
      else
        v_corpo := format('select case when %s then public.%I(%s) end', v_guarda, v_nucleo, v_chamada);
      end if;

      execute format(
        'create function public.%I(%s) returns %s language sql %s security definer set search_path = public as %L',
        r.proname, v_argsdef, v_res, v_vol, v_corpo);
      execute format('revoke all on function public.%I(%s) from public, anon', r.proname, v_args);
      execute format('grant execute on function public.%I(%s) to authenticated, service_role', r.proname, v_args);
      execute format('comment on function public.%I(%s) is %L', r.proname, v_args,
        'Casca de segurança (20261208): confere o app (' || array_to_string(r.flags, ', ') || ') e chama ' || v_nucleo || '.');
      v_n_prot := v_n_prot + 1;
    end loop;

    if p_ensaio then
      raise exception '__ensaio__';
    end if;
    notify pgrst, 'reload schema';
  exception when raise_exception then
    if sqlerrm <> '__ensaio__' then raise; end if;
  end;
  return jsonb_build_object('ensaio', p_ensaio, 'regras', v_n_regras,
                            'funcoes_protegidas', v_n_prot, 'funcoes_revogadas', v_n_rev);
end $$;
revoke all on function public.carbo_seg_aplicar(boolean) from public, anon, authenticated;


-- ═══════════════════════════════════════════════════════════════════════════
-- carbo_seg_desfazer() — devolve tudo ao que era, do último para o primeiro.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.carbo_seg_desfazer()
returns jsonb
language plpgsql set search_path = public as $$
declare
  r record; q text; v_n int := 0;
begin
  for r in select * from public.carbo_seg_aplicado where desfeito_em is null order by id desc loop
    if r.tipo = 'regra' then
      if r.antes->>'qual' is not null and r.antes->>'with_check' is not null then
        execute format('alter policy %I on public.%I using (%s) with check (%s)',
          r.antes->>'regra', r.antes->>'tabela', r.antes->>'qual', r.antes->>'with_check');
      elsif r.antes->>'qual' is not null then
        execute format('alter policy %I on public.%I using (%s)', r.antes->>'regra', r.antes->>'tabela', r.antes->>'qual');
      else
        execute format('alter policy %I on public.%I with check (%s)', r.antes->>'regra', r.antes->>'tabela', r.antes->>'with_check');
      end if;
    elsif r.tipo = 'funcao' then
      execute format('drop function if exists public.%I(%s)', r.antes->>'nome', r.antes->>'args');
      execute format('alter function public.%I(%s) rename to %I', r.antes->>'nucleo', r.antes->>'args', r.antes->>'nome');
      for q in select x->>'quem' from jsonb_array_elements(r.antes->'acl') x loop
        execute format('grant execute on function public.%I(%s) to %s', r.antes->>'nome', r.antes->>'args',
                       case when q = 'public' then 'public' else quote_ident(q) end);
      end loop;
    elsif r.tipo = 'revogada' then
      execute format('grant execute on function public.%I(%s) to authenticated', r.antes->>'nome', r.antes->>'args');
    end if;
    update public.carbo_seg_aplicado set desfeito_em = now() where id = r.id;
    v_n := v_n + 1;
  end loop;
  notify pgrst, 'reload schema';
  return jsonb_build_object('desfeitos', v_n);
end $$;
revoke all on function public.carbo_seg_desfazer() from public, anon, authenticated;
