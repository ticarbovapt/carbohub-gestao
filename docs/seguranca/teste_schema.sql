-- Esqueleto mínimo do Supabase + casos de teste (banco DESCARTÁVEL)
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$; do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$; do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;

create type public.app_role as enum ('admin','user');
create table public.user_roles (user_id uuid, role public.app_role);
create table public.profiles (id uuid primary key, full_name text, allowed_interfaces text[], status text, department text, funcao text);
create function public.has_role(_u uuid, _r public.app_role) returns boolean language sql stable security definer as $$
  select exists(select 1 from public.user_roles where user_id = _u and role = _r) $$;
create function public.carbo_interface_e_interna(p text[]) returns boolean language sql immutable as $$
  select coalesce(p,'{}') && array['carbo_ops','carbo_ops_app','carbo_crm','carbo_financas','carbo_mkt','carbo_ti','carbo_atendimento','carbo_prevendas','carbo_admin'] $$;
create function public.carbo_e_time_interno() returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = auth.uid() and public.carbo_interface_e_interna(allowed_interfaces)) $$;
create function public.carbo_tem_app(p_flags text[]) returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
           exists (select 1 from public.profiles pr where pr.id = auth.uid()
                    and coalesce(pr.status,'') not in ('deleted','rejected')
                    and coalesce(pr.allowed_interfaces,'{}') && p_flags)
        or public.has_role(auth.uid(), 'admin'::app_role)) $$;

-- usuários
insert into public.profiles values
 ('00000000-0000-0000-0000-00000000000f','fin',  array['carbo_financas'],'active','financeiro','analista'),
 ('00000000-0000-0000-0000-00000000000c','crm',  array['carbo_crm'],'active','comercial','vendedor'),
 ('00000000-0000-0000-0000-00000000000a','aten', array['carbo_atendimento'],'active','atendimento','x'),
 ('00000000-0000-0000-0000-00000000000b','ops',  array['carbo_ops_app'],'active','ops','x'),
 ('00000000-0000-0000-0000-0000000000ad','adm',  array['carbo_ti'],'active','ti','x');
insert into public.user_roles values ('00000000-0000-0000-0000-0000000000ad','admin');

-- tabelas
create table public.t_fin (id int, user_id uuid);            -- só financas usa
create table public.t_todos (id int);                         -- todos os apps usam
create table public.t_ninguem (id int);                       -- nenhuma tela usa
create table public.t_portal (id int);                        -- lojas usa
create table public.t_base (id int);                          -- lida via visão invoker pelo ops
create table public.t_lida_por_fn (id int);                   -- lida por função invoker chamada pelo mkt
create table public.t_trig (id int);                          -- gravada pelo atendimento
create table public.t_log (id int);                           -- gravada pelo gatilho de t_trig
create table public.t_fora (id int);                          -- fora do mapa (não está em conhecidos)
insert into public.t_fin values (1,'00000000-0000-0000-0000-00000000000c'),(2,null);
insert into public.t_todos values (1); insert into public.t_ninguem values (1); insert into public.t_portal values (1);
insert into public.t_base values (1); insert into public.t_lida_por_fn values (1); insert into public.t_fora values (1);
do $$ declare t text; begin
  foreach t in array array['t_fin','t_todos','t_ninguem','t_portal','t_base','t_lida_por_fn','t_trig','t_log','t_fora'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy p_%s on public.%I for all to authenticated using ((select public.carbo_e_time_interno())) with check ((select public.carbo_e_time_interno()))', t, t);
  end loop; end $$;
-- regra composta: dono da linha OU time
drop policy p_t_fin on public.t_fin;
create policy p_t_fin on public.t_fin for select to authenticated using (user_id = auth.uid() or public.carbo_e_time_interno());
create policy p_t_fin_w on public.t_fin for insert to authenticated with check (public.carbo_e_time_interno());

create view public.v_base with (security_invoker = true) as select * from public.t_base;
create function public.f_inv_le() returns bigint language sql stable as $$ select count(*) from public.t_lida_por_fn $$;
create function public.trg_loga() returns trigger language plpgsql as $$ begin insert into public.t_log values (new.id); return new; end $$;
create trigger t_trig_loga after insert on public.t_trig for each row execute function public.trg_loga();

-- funções SECURITY DEFINER
create function public.fin_resumo(p_de date, p_ate date default null) returns table (total numeric, qtd bigint)
 language sql stable security definer set search_path = public as $$ select 10::numeric, count(*) from public.t_fin $$;
create function public.crm_json(p int) returns jsonb language plpgsql security definer as $$ begin return jsonb_build_object('p', p); end $$;
create function public.crm_void(p int) returns void language plpgsql security definer as $$ begin perform 1; end $$;
create function public.fin_out(p int, out a int, out b text) language sql security definer as $$ select p, 'x' $$;
create function public.fin_sobrecarga(p int) returns int language sql security definer as $$ select p $$;
create function public.fin_sobrecarga(p text) returns text language sql security definer as $$ select p $$;
create function public.so_servidor() returns int language sql security definer as $$ select 1 $$;
create function public.na_regra() returns boolean language sql stable security definer as $$ select true $$;
create policy p_extra on public.t_todos for select to authenticated using (public.na_regra());
create function public.do_portal() returns int language sql security definer as $$ select 2 $$;
create function public.ja_confere() returns int language plpgsql security definer as $$ begin perform public.carbo_tem_app(array['carbo_crm']); return 3; end $$;
create function public.chama_outra() returns int language plpgsql security definer as $$ begin return public.fin_sobrecarga(5); end $$;
grant execute on all functions in schema public to anon, authenticated, service_role;
