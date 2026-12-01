-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — JORNADA / ESCALA por atendente (01/12/2026).
-- Plano vivo: docs/atendimento-celula/PLANO.md (item 4 dos pedidos do gestor).
--
-- O que faz:
--   · `carbo_atend_escala`: CADASTRO por pessoa, com vigência — dias da semana
--     (isodow, 1 = segunda) e horário (Brasília). `dias` nulo = SEM ESCALA
--     (sem restrição: o comportamento de antes).
--   · `carbo_atend_no_horario(p_user, p_quando)`: está dentro da escala agora?
--     Sem escala ⇒ true.
--   · "Pode receber agora" (`carbo_atend_disponivel`) passa a exigir também
--     estar no horário. FORA DO HORÁRIO = como a PAUSA: não recebe nada novo e
--     FICA com o que tem (`carbo_atend_motivo_troca` NÃO muda — fim de turno
--     não joga a carteira de ninguém no rodízio).
--   · A Equipe (`carbo_atend_equipe`), o Ao vivo e a Minha fila mostram
--     "Fora do horário" — a mesma regra, pela mesma função.
--   · A meta proporcional (`carbo_atend_meta_dias`) conta os dias da ESCALA da
--     pessoa (sem escala, os dias de atendimento da equipe).
--
-- ⚠️ NASCE NEUTRA: ninguém tem escala, então nada muda até o gestor cadastrar.
-- ⚠️ Tolerante: as trocas em funções que já existiam são no TEXTO VIVO e,
--    quando o trecho não bate, vão para `carbo_migracao_log` (ok = false) e a
--    migração segue — nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── O cadastro ──────────────────────────────────────────────────────────────
create table if not exists public.carbo_atend_escala (
  id              bigserial primary key,
  user_id         uuid not null,
  vigente_desde   date not null,
  dias            int[],                 -- nulo = sem escala (sem restrição)
  hora_inicio     time,
  hora_fim        time,
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid,
  constraint carbo_atend_escala_unica unique (user_id, vigente_desde),
  constraint carbo_atend_escala_dias check (
    dias is null or (cardinality(dias) between 1 and 7 and dias <@ array[1,2,3,4,5,6,7])),
  constraint carbo_atend_escala_horas check (
    (hora_inicio is null and hora_fim is null)
    or (hora_inicio is not null and hora_fim is not null and hora_inicio < hora_fim)),
  constraint carbo_atend_escala_sem_horas_sem_dias check (dias is not null or hora_inicio is null)
);
alter table public.carbo_atend_escala enable row level security;
revoke all on public.carbo_atend_escala from anon, authenticated;
create index if not exists carbo_atend_escala_user on public.carbo_atend_escala (user_id, vigente_desde desc);

-- A escala que vale num dia (linha inteira; nula = nunca teve escala).
create or replace function public.carbo_atend_escala_do_dia(p_user uuid, p_dia date)
returns public.carbo_atend_escala
language sql stable security definer set search_path = public as $$
  select e.* from public.carbo_atend_escala e
   where e.user_id = p_user and e.vigente_desde <= p_dia
   order by e.vigente_desde desc limit 1;
$$;
revoke execute on function public.carbo_atend_escala_do_dia(uuid, date) from anon, public, authenticated;
grant execute on function public.carbo_atend_escala_do_dia(uuid, date) to service_role;

-- Está dentro da escala neste instante? Sem escala ⇒ true.
create or replace function public.carbo_atend_no_horario(p_user uuid, p_quando timestamptz default now())
returns boolean
language sql stable security definer set search_path = public as $$
  with l as (select (p_quando at time zone 'America/Sao_Paulo') as t)
  select case
    when e.id is null or e.dias is null then true
    when not (extract(isodow from l.t)::int = any (e.dias)) then false
    when e.hora_inicio is null then true
    else l.t::time >= e.hora_inicio and l.t::time < e.hora_fim
  end
  from l
  left join lateral public.carbo_atend_escala_do_dia(p_user, l.t::date) e on true;
$$;
revoke execute on function public.carbo_atend_no_horario(uuid, timestamptz) from anon, public, authenticated;
grant execute on function public.carbo_atend_no_horario(uuid, timestamptz) to service_role;

-- A escala de hoje e a próxima vigência marcada, para as telas.
create or replace function public.carbo_atend_escala_json(p_user uuid, p_dia date)
returns jsonb
language sql stable security definer set search_path = public as $$
  with a as (select * from public.carbo_atend_escala_do_dia(p_user, p_dia)),
       p as (select * from public.carbo_atend_escala e
              where e.user_id = p_user and e.vigente_desde > p_dia
              order by e.vigente_desde limit 1)
  select nullif(jsonb_strip_nulls(jsonb_build_object(
    'atual', (select case when a.id is null or a.dias is null then null else jsonb_build_object(
                'vigente_desde', a.vigente_desde, 'dias', to_jsonb(a.dias),
                'hora_inicio', to_char(a.hora_inicio, 'HH24:MI'), 'hora_fim', to_char(a.hora_fim, 'HH24:MI')) end
                from (select 1) x left join a on true),
    'proxima', (select jsonb_build_object(
                'vigente_desde', p.vigente_desde, 'dias', to_jsonb(p.dias),
                'hora_inicio', to_char(p.hora_inicio, 'HH24:MI'), 'hora_fim', to_char(p.hora_fim, 'HH24:MI'))
                from p))), '{}'::jsonb);
$$;
revoke execute on function public.carbo_atend_escala_json(uuid, date) from anon, public, authenticated;
grant execute on function public.carbo_atend_escala_json(uuid, date) to service_role;

-- ── As funções da TELA (Admin, gestão) ──────────────────────────────────────
create or replace function public.carbo_atend_escala_ler(p_user uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_hoje date := public.carbo_atend_hoje();
begin
  perform public.carbo_atend_exige_gestao();
  return jsonb_build_object(
    'hoje', v_hoje,
    'no_horario', public.carbo_atend_no_horario(p_user),
    'escala', public.carbo_atend_escala_json(p_user, v_hoje),
    'historico', (select coalesce(jsonb_agg(jsonb_build_object(
        'vigente_desde', e.vigente_desde, 'dias', to_jsonb(e.dias),
        'hora_inicio', to_char(e.hora_inicio, 'HH24:MI'), 'hora_fim', to_char(e.hora_fim, 'HH24:MI'),
        'atualizado_em', e.atualizado_em,
        'por_nome', (select pr.full_name from public.profiles pr where pr.id = e.atualizado_por))
        order by e.vigente_desde desc), '[]'::jsonb)
      from (select * from public.carbo_atend_escala where user_id = p_user
             order by vigente_desde desc limit 20) e));
end $$;
revoke execute on function public.carbo_atend_escala_ler(uuid) from anon, public;
grant execute on function public.carbo_atend_escala_ler(uuid) to authenticated, service_role;

-- Grava a escala a partir de um dia (hoje ou depois). `p_dias` nulo/vazio =
-- sem escala. Sem horário = o dia inteiro nos dias marcados.
create or replace function public.carbo_atend_escala_definir(
  p_user        uuid,
  p_desde       date,
  p_dias        int[],
  p_hora_inicio time default null,
  p_hora_fim    time default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_hoje date := public.carbo_atend_hoje();
  v_dias int[];
begin
  perform public.carbo_atend_exige_gestao();
  if p_user is null or not exists (select 1 from public.carbo_atend_membros where user_id = p_user) then
    raise exception 'Pessoa fora da equipe.' using errcode = '22023';
  end if;
  if p_desde is null or p_desde < v_hoje then
    raise exception 'A escala vale de hoje em diante.' using errcode = '22023';
  end if;
  select array_agg(distinct d order by d) into v_dias from unnest(coalesce(p_dias, '{}')) d;
  if v_dias is not null and not (v_dias <@ array[1,2,3,4,5,6,7]) then
    raise exception 'Dia da semana inválido.' using errcode = '22023';
  end if;
  if (p_hora_inicio is null) <> (p_hora_fim is null) then
    raise exception 'Informe o início e o fim do horário.' using errcode = '22023';
  end if;
  if p_hora_inicio is not null and p_hora_inicio >= p_hora_fim then
    raise exception 'O fim do horário tem de ser depois do início.' using errcode = '22023';
  end if;
  if v_dias is null and p_hora_inicio is not null then
    raise exception 'Escolha os dias da escala.' using errcode = '22023';
  end if;

  insert into public.carbo_atend_escala (user_id, vigente_desde, dias, hora_inicio, hora_fim, atualizado_em, atualizado_por)
  values (p_user, p_desde, v_dias, p_hora_inicio, p_hora_fim, now(), auth.uid())
  on conflict (user_id, vigente_desde) do update set
    dias = excluded.dias, hora_inicio = excluded.hora_inicio, hora_fim = excluded.hora_fim,
    atualizado_em = now(), atualizado_por = auth.uid();

  return jsonb_build_object('ok', true, 'vigente_desde', p_desde,
                            'no_horario', public.carbo_atend_no_horario(p_user));
end $$;
revoke execute on function public.carbo_atend_escala_definir(uuid, date, int[], time, time) from anon, public;
grant execute on function public.carbo_atend_escala_definir(uuid, date, int[], time, time) to authenticated, service_role;

-- Desfaz uma vigência FUTURA (o passado fica: é o que julgou a meta).
create or replace function public.carbo_atend_escala_apagar(p_user uuid, p_desde date)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_n int;
begin
  perform public.carbo_atend_exige_gestao();
  if p_desde <= public.carbo_atend_hoje() then
    raise exception 'Só dá para desfazer uma escala que ainda não começou.' using errcode = '22023';
  end if;
  delete from public.carbo_atend_escala where user_id = p_user and vigente_desde = p_desde;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', v_n > 0);
end $$;
revoke execute on function public.carbo_atend_escala_apagar(uuid, date) from anon, public;
grant execute on function public.carbo_atend_escala_apagar(uuid, date) to authenticated, service_role;

-- ── A meta proporcional conta os dias da escala ─────────────────────────────
-- Dia da pessoa = está na equipe, não está ausente e é dia de trabalho dela
-- (o da escala vigente naquele dia; sem escala, os dias de atendimento).
create or replace function public.carbo_atend_meta_dias(p_user uuid, p_semana date)
returns table (dias_semana int, dias_pessoa int)
language sql stable security definer set search_path = public as $$
  with c as (
    select coalesce((select dias from public.carbo_atendimento_config where id), '{1,2,3,4,5}'::int[]) as dias
  ),
  sem as (
    select g::date as dia, extract(isodow from g)::int as dow
      from generate_series(p_semana, p_semana + 6, interval '1 day') g
  ),
  d as (
    select s.dia from sem s, c where s.dow = any (c.dias)
  ),
  m as (
    select (m.entrou_em at time zone 'America/Sao_Paulo')::date as de,
           case when m.ativo then null else (m.saiu_em at time zone 'America/Sao_Paulo')::date end as ate
      from public.carbo_atend_membros m where m.user_id = p_user
  )
  select (select count(*) from d)::int,
         case when p_user is null then (select count(*) from d)::int
         else (select count(*) from sem s cross join c cross join m
                left join lateral public.carbo_atend_escala_do_dia(p_user, s.dia) e on true
                where s.dia >= m.de and (m.ate is null or s.dia < m.ate)
                  and s.dow = any (case when e.id is null or e.dias is null then c.dias else e.dias end)
                  and not exists (select 1 from public.carbo_atend_ausencias a
                                   where a.user_id = p_user and a.cancelada_em is null
                                     and s.dia between a.de and a.ate))::int end;
$$;
revoke execute on function public.carbo_atend_meta_dias(uuid, date) from anon, public, authenticated;

-- ── As trocas no TEXTO VIVO ─────────────────────────────────────────────────
do $trocas$
declare
  t     record;
  v_fn  regprocedure;
  v_def text;
  v_n   int;
begin
  for t in
    select * from (values
      -- 1. "Pode receber agora" exige estar no horário.
      ('public.carbo_atend_disponivel(uuid,timestamp with time zone)',
       'm.ativo and not m.pausado',
       'm.ativo and not m.pausado and public.carbo_atend_no_horario(m.user_id, p_quando)'),
      -- 2. Equipe: a situação e a contagem "Fora do horário", e a escala da linha.
      ('public.carbo_atend_equipe(text,text,text,integer,integer)',
       'when b.pausado then ''pausado''',
       'when b.pausado then ''pausado''
                when not public.carbo_atend_no_horario(b.user_id) then ''fora_horario'''),
      ('public.carbo_atend_equipe(text,text,text,integer,integer)',
       '''ausente'',    count(*) filter (where situacao = ''ausente''),',
       '''ausente'',    count(*) filter (where situacao = ''ausente''),
        ''fora_horario'', count(*) filter (where situacao = ''fora_horario''),'),
      ('public.carbo_atend_equipe(text,text,text,integer,integer)',
       '''tem_app'', public.carbo_atend_tem_app(p.user_id),',
       '''tem_app'', public.carbo_atend_tem_app(p.user_id),
        ''escala'', public.carbo_atend_escala_json(p.user_id, v_hoje),'),
      -- 3. Ao vivo.
      ('public.carbo_atend_ao_vivo(integer)',
       'when q.pausado then ''pausado'' else ''disponivel'' end',
       'when q.pausado then ''pausado''
                           when not public.carbo_atend_no_horario(q.user_id) then ''fora_horario''
                           else ''disponivel'' end'),
      -- 4. Minha fila (Atendimento).
      ('public.carbo_atend_minha_fila(integer)',
       '''disponivel'', public.carbo_atend_disponivel(m.user_id),',
       '''disponivel'', public.carbo_atend_disponivel(m.user_id),
                  ''no_horario'', public.carbo_atend_no_horario(m.user_id),
                  ''escala'', public.carbo_atend_escala_json(m.user_id, v_hoje),')
    ) as x(fn, de, para)
  loop
    begin
      v_fn := coalesce(to_regprocedure(replace(t.fn, '(', '__nucleo(')), to_regprocedure(t.fn));
      if v_fn is null then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261238000000', t.fn, false, 'função não encontrada');
        continue;
      end if;
      v_def := pg_get_functiondef(v_fn);
      if position(t.para in v_def) > 0 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261238000000', t.fn || ' · ' || left(t.de, 50), true, 'já trocado');
        continue;
      end if;
      v_n := (length(v_def) - length(replace(v_def, t.de, ''))) / length(t.de);
      if v_n <> 1 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261238000000', t.fn || ' · ' || left(t.de, 50), false, format('esperava 1, achei %s', v_n));
        continue;
      end if;
      execute replace(v_def, t.de, t.para);
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261238000000', t.fn || ' · ' || left(t.de, 50), true, 'trocado');
    exception when others then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261238000000', t.fn, false, sqlerrm);
    end;
  end loop;
end $trocas$;

insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
values ('20261238000000', 'carbo_atend_escala', true,
        format('escala criada (%s pessoa(s) com escala)', (select count(distinct user_id) from public.carbo_atend_escala)));

notify pgrst, 'reload schema';
