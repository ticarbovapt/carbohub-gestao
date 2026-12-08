-- ═══════════════════════════════════════════════════════════════════════════
-- Os dois avisos do Security Advisor do Supabase (e-mail de 06/12/2026)
-- ═══════════════════════════════════════════════════════════════════════════
-- Medido no banco em 08/12/2026, antes de escrever:
--
-- 1. rls_disabled_in_public → `teste_carboze_codigos` (40 linhas): SEM RLS e
--    com SELECT/INSERT/UPDATE/DELETE para `anon` — qualquer um com a chave
--    pública do JavaScript lia e apagava. Nenhum dos 5 repositórios a usa; não
--    nasceu de migração (fora do `carbo_ddl_log`, então é de antes de 16/11).
--    ⚠️ NÃO é apagada: a gente não sabe o que ela guarda. Liga a RLS (sem
--    policy = só o dono e a service role) e tira os grants de `anon` e
--    `authenticated`, guardando o antes em `carbo_backup_grants`.
--
-- 2. auth_users_exposed → `carbo_usuarios_bloqueados`: view do DONO sobre
--    `auth.users`, guardada no próprio WHERE (`carbo_e_time_interno()`), com
--    SELECT para `authenticated`. Não vazava (a guarda segura), mas o Supabase
--    não lê guarda e avisa toda semana. Agora a tela (TI: Usuários e Último
--    acesso) lê pela função `carbo_usuarios_bloqueados_lista()`, com a MESMA
--    guarda, e a view deixa de ser alcançável pelo PostgREST. Ela continua
--    existindo para o SQL Editor e as consultas.
--    ⚠️ Front no ar antes deste SQL cai na view (PGRST202). Este SQL antes do
--    front: a tela antiga do TI mostra erro até o deploy terminar (~1 min).
--
-- ESPERADO: "Success. No rows returned".
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_backup_grants (
  feito_em  timestamptz not null default now(),
  objeto    text not null,
  papel     text not null,
  privilegio text not null
);
alter table public.carbo_backup_grants enable row level security;

-- ── 1. A tabela de teste ────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.teste_carboze_codigos') is null then
    raise warning 'teste_carboze_codigos não existe — nada a fechar';
    return;
  end if;

  insert into public.carbo_backup_grants (objeto, papel, privilegio)
  select 'public.teste_carboze_codigos', grantee, privilege_type
    from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'teste_carboze_codigos'
     and grantee in ('anon', 'authenticated', 'PUBLIC');

  execute 'alter table public.teste_carboze_codigos enable row level security';
  execute 'revoke all on public.teste_carboze_codigos from public, anon, authenticated';
end $$;

-- ── 2. Quem está bloqueado: por função, não pela view ───────────────────────
create or replace function public.carbo_usuarios_bloqueados_lista()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not coalesce(public.carbo_e_time_interno(), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', u.id, 'bloqueado_ate', u.banned_until)
                     order by u.id)
      from auth.users u
     where u.banned_until is not null
       and u.banned_until > now()
  ), '[]'::jsonb);
end $$;

revoke all on function public.carbo_usuarios_bloqueados_lista() from public, anon;
grant execute on function public.carbo_usuarios_bloqueados_lista() to authenticated, service_role;

insert into public.carbo_backup_grants (objeto, papel, privilegio)
select 'public.carbo_usuarios_bloqueados', grantee, privilege_type
  from information_schema.role_table_grants
 where table_schema = 'public' and table_name = 'carbo_usuarios_bloqueados'
   and grantee in ('anon', 'authenticated', 'PUBLIC');

revoke all on public.carbo_usuarios_bloqueados from public, anon, authenticated;

-- O mapa de uso por app: o TI passa a chamar a função.
insert into public.carbo_seg_uso(app, nome)
values ('ti', 'carbo_usuarios_bloqueados_lista')
on conflict do nothing;

do $$
begin
  perform public.carbo_seg_calcular();
exception when others then
  raise warning 'segurança: recalcular o plano falhou: % (%)', sqlerrm, sqlstate;
end $$;

notify pgrst, 'reload schema';
