-- Conversas: "Em atendimento por X", aviso antes de enviar e recado em destaque
-- (etapa 7 do documento do pós-venda, 29/12/2026).
--
-- O que muda:
--   1. carbo_wa_em_atendimento      quem está ESCREVENDO ou respondeu há pouco em cada
--                                   conversa. Vale `minutos` (10) depois da última
--                                   batida e some sozinha. É aviso entre colegas, não
--                                   permissão: quem confirma na tela envia mesmo assim.
--   2. carbo_wa_antes_de_enviar     chamada pela tela ANTES de cada envio: diz se outra
--                                   pessoa está na conversa e se outra pessoa já
--                                   respondeu depois da última mensagem do cliente. Sem
--                                   ninguém na frente, a conversa fica com quem chamou.
--   3. carbo_wa_notas.destaque      o recado que fica no topo da conversa ("não conduzir").
--   4. carbo_wa_caixa_avisos        uma leitura para a lista: quem atende o quê agora e
--                                   quais conversas têm recado em destaque.
--
-- Nada aqui envia mensagem nem muda status, dono ou fila da conversa.

-- ── 1. a trava ───────────────────────────────────────────────────────────────

create table if not exists public.carbo_wa_em_atendimento (
  numero_id text        not null,
  wa_id     text        not null,
  user_id   uuid        not null,
  nome      text,
  desde     timestamptz not null default now(),
  ate       timestamptz not null,
  primary key (numero_id, wa_id)
);

create index if not exists carbo_wa_em_atendimento_ate
  on public.carbo_wa_em_atendimento (numero_id, ate);

comment on table public.carbo_wa_em_atendimento is
  'Quem está escrevendo ou respondeu há pouco em cada conversa do WhatsApp. Uma linha por conversa; vale até `ate`. Só as funções carbo_wa_em_atendimento_* e carbo_wa_antes_de_enviar escrevem.';

create table if not exists public.carbo_wa_em_atendimento_config (
  id      boolean primary key default true check (id),
  minutos integer not null default 10 check (minutos between 1 and 120)
);
insert into public.carbo_wa_em_atendimento_config (id) values (true)
on conflict (id) do nothing;

alter table public.carbo_wa_em_atendimento        enable row level security;
alter table public.carbo_wa_em_atendimento_config enable row level security;

drop policy if exists carbo_wa_em_atendimento_le on public.carbo_wa_em_atendimento;
create policy carbo_wa_em_atendimento_le on public.carbo_wa_em_atendimento
  for select to authenticated using ((select public.carbo_e_time_interno()));

drop policy if exists carbo_wa_em_atendimento_config_le on public.carbo_wa_em_atendimento_config;
create policy carbo_wa_em_atendimento_config_le on public.carbo_wa_em_atendimento_config
  for select to authenticated using ((select public.carbo_e_time_interno()));

revoke all on public.carbo_wa_em_atendimento, public.carbo_wa_em_atendimento_config from anon, public;
grant select on public.carbo_wa_em_atendimento, public.carbo_wa_em_atendimento_config to authenticated;
grant all on public.carbo_wa_em_atendimento, public.carbo_wa_em_atendimento_config to service_role;

-- Ao vivo: a outra pessoa precisa ver "X está escrevendo" antes de responder.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public'
         and tablename = 'carbo_wa_em_atendimento') then
    alter publication supabase_realtime add table public.carbo_wa_em_atendimento;
  end if;
end $$;

alter table public.carbo_wa_em_atendimento replica identity full;

create or replace function public.carbo_wa_em_atendimento_minutos()
returns integer
language sql stable security definer set search_path = public
as $$
  select coalesce((select minutos from public.carbo_wa_em_atendimento_config where id), 10);
$$;

-- Fica com a conversa quem chama, se ela está livre, vencida ou já é dele.
-- `p_forcar` passa por cima de outra pessoa (quem confirmou "enviar mesmo assim").
create or replace function public.carbo_wa_em_atendimento_bater(
  p_numero text, p_wa_id text, p_forcar boolean default false)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  v_nome text;
  v_ate  timestamptz := now() + make_interval(mins => public.carbo_wa_em_atendimento_minutos());
  v_l    public.carbo_wa_em_atendimento;
begin
  if v_uid is null or not coalesce(public.carbo_e_time_interno(), false) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if coalesce(trim(p_numero), '') = '' or coalesce(trim(p_wa_id), '') = '' then
    raise exception 'Conversa não informada.';
  end if;

  select coalesce(nullif(trim(full_name), ''), 'Alguém') into v_nome
    from public.profiles where id = v_uid;

  insert into public.carbo_wa_em_atendimento as t (numero_id, wa_id, user_id, nome, desde, ate)
  values (p_numero, p_wa_id, v_uid, coalesce(v_nome, 'Alguém'), now(), v_ate)
  on conflict (numero_id, wa_id) do update
     set user_id = excluded.user_id,
         nome    = excluded.nome,
         desde   = case when t.user_id = excluded.user_id and t.ate > now() then t.desde else now() end,
         ate     = excluded.ate
   where t.user_id = excluded.user_id or t.ate <= now() or coalesce(p_forcar, false);

  select * into v_l from public.carbo_wa_em_atendimento
   where numero_id = p_numero and wa_id = p_wa_id;

  return jsonb_build_object(
    'minha', v_l.user_id = v_uid,
    'user_id', v_l.user_id, 'nome', v_l.nome, 'desde', v_l.desde, 'ate', v_l.ate);
end;
$$;

create or replace function public.carbo_wa_em_atendimento_soltar(p_numero text, p_wa_id text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_n integer;
begin
  if auth.uid() is null then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  delete from public.carbo_wa_em_atendimento
   where numero_id = p_numero and wa_id = p_wa_id and user_id = auth.uid();
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;

-- ── 2. antes de enviar ───────────────────────────────────────────────────────
--
-- `outra_pessoa`  alguém que não sou eu está com a conversa agora.
-- `respondeu`     a ÚLTIMA resposta de gente depois da última mensagem do cliente é de
--                 outra pessoa. Aviso automático (sem autor) não conta; reação do cliente
--                 não conta como mensagem dele.
-- Sem outra pessoa na frente, a conversa fica com quem chamou.

create or replace function public.carbo_wa_antes_de_enviar(p_numero text, p_wa_id text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_l       public.carbo_wa_em_atendimento;
  v_cliente timestamptz;
  v_r       record;
  v_outra   jsonb;
  v_resp    jsonb;
begin
  if v_uid is null or not coalesce(public.carbo_e_time_interno(), false) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;

  select * into v_l from public.carbo_wa_em_atendimento
   where numero_id = p_numero and wa_id = p_wa_id and ate > now() and user_id <> v_uid;
  if found then
    v_outra := jsonb_build_object('user_id', v_l.user_id, 'nome', v_l.nome,
                                  'desde', v_l.desde, 'ate', v_l.ate);
  end if;

  select max(m.ocorrido_em) into v_cliente
    from public.carbo_wa_mensagens m
   where m.wa_id = p_wa_id and m.numero_id = p_numero
     and m.direcao = 'entrada' and m.tipo <> 'reaction';

  select m.wamid, m.enviado_por, m.enviado_por_nome, m.ocorrido_em, m.tipo, m.texto into v_r
    from public.carbo_wa_mensagens m
   where m.wa_id = p_wa_id and m.numero_id = p_numero
     and m.direcao = 'saida' and m.enviado_por is not null
     and (v_cliente is null or m.ocorrido_em > v_cliente)
   order by m.ocorrido_em desc, m.wamid desc
   limit 1;
  if found and v_r.enviado_por <> v_uid then
    v_resp := jsonb_build_object(
      'wamid', v_r.wamid, 'nome', coalesce(nullif(trim(v_r.enviado_por_nome), ''), 'Outra pessoa'),
      'em', v_r.ocorrido_em, 'tipo', v_r.tipo, 'texto', left(coalesce(v_r.texto, ''), 400));
  end if;

  if v_outra is null then
    perform public.carbo_wa_em_atendimento_bater(p_numero, p_wa_id, false);
  end if;

  return jsonb_build_object('outra_pessoa', v_outra, 'respondeu', v_resp);
end;
$$;

-- ── 3. recado em destaque ────────────────────────────────────────────────────

alter table public.carbo_wa_notas
  add column if not exists destaque     boolean not null default false,
  add column if not exists destaque_por uuid,
  add column if not exists destaque_em  timestamptz;

create index if not exists carbo_wa_notas_destaque
  on public.carbo_wa_notas (numero_id, wa_id)
  where destaque and apagada_em is null;

create or replace function public.carbo_wa_nota_destacar(p_id uuid, p_destaque boolean default true)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_n integer;
begin
  if auth.uid() is null or not coalesce(public.carbo_e_time_interno(), false) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  update public.carbo_wa_notas
     set destaque     = coalesce(p_destaque, true),
         destaque_por = case when coalesce(p_destaque, true) then auth.uid() else destaque_por end,
         destaque_em  = case when coalesce(p_destaque, true) then now() else destaque_em end
   where id = p_id and apagada_em is null
     and destaque is distinct from coalesce(p_destaque, true);
  get diagnostics v_n = row_count;
  if v_n = 0 and not exists (select 1 from public.carbo_wa_notas where id = p_id and apagada_em is null) then
    raise exception 'Recado não encontrado.';
  end if;
  return v_n > 0;
end;
$$;

-- ── 4. a leitura da lista ────────────────────────────────────────────────────

create or replace function public.carbo_wa_caixa_avisos(p_numero text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not coalesce(public.carbo_e_time_interno(), false) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'agora', now(),
    'minutos', public.carbo_wa_em_atendimento_minutos(),
    'atendendo', coalesce((
      select jsonb_agg(jsonb_build_object(
               'wa_id', t.wa_id, 'user_id', t.user_id, 'nome', t.nome,
               'desde', t.desde, 'ate', t.ate) order by t.desde)
        from public.carbo_wa_em_atendimento t
       where t.numero_id = p_numero and t.ate > now()), '[]'::jsonb),
    'destaques', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', n.id, 'wa_id', n.wa_id, 'texto', left(coalesce(n.texto, ''), 300),
               'autor_nome', n.autor_nome, 'criado_em', n.criado_em) order by n.criado_em)
        from public.carbo_wa_notas n
       where n.destaque and n.apagada_em is null
         and (n.numero_id = p_numero or n.numero_id is null)), '[]'::jsonb));
end;
$$;

-- Linha vencida não serve a ninguém: sai uma vez por dia.
create or replace function public.carbo_wa_em_atendimento_faxina()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_n integer;
begin
  delete from public.carbo_wa_em_atendimento where ate < now() - interval '1 day';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'carbo-wa-em-atendimento-faxina';
    perform cron.schedule('carbo-wa-em-atendimento-faxina', '41 6 * * *',
                          'select public.carbo_wa_em_atendimento_faxina();');
  end if;
end $$;

revoke all on function public.carbo_wa_em_atendimento_minutos()                   from anon, public;
revoke all on function public.carbo_wa_em_atendimento_bater(text, text, boolean)  from anon, public;
revoke all on function public.carbo_wa_em_atendimento_soltar(text, text)          from anon, public;
revoke all on function public.carbo_wa_antes_de_enviar(text, text)                from anon, public;
revoke all on function public.carbo_wa_nota_destacar(uuid, boolean)               from anon, public;
revoke all on function public.carbo_wa_caixa_avisos(text)                         from anon, public;
revoke all on function public.carbo_wa_em_atendimento_faxina()                    from anon, public, authenticated;

grant execute on function public.carbo_wa_em_atendimento_minutos()                  to authenticated, service_role;
grant execute on function public.carbo_wa_em_atendimento_bater(text, text, boolean) to authenticated, service_role;
grant execute on function public.carbo_wa_em_atendimento_soltar(text, text)         to authenticated, service_role;
grant execute on function public.carbo_wa_antes_de_enviar(text, text)               to authenticated, service_role;
grant execute on function public.carbo_wa_nota_destacar(uuid, boolean)              to authenticated, service_role;
grant execute on function public.carbo_wa_caixa_avisos(text)                        to authenticated, service_role;
grant execute on function public.carbo_wa_em_atendimento_faxina()                   to service_role;
