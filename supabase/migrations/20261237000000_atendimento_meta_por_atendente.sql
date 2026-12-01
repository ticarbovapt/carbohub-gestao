-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — Etapa 8.3: META POR ATENDENTE (01/12/2026).
-- Plano vivo: docs/atendimento-celula/PLANO.md
--
-- O gestor define, por SEMANA (domingo a sábado), o que espera de cada pessoa:
--   respondidas          mínimo de rodadas respondidas
--   dentro_meta_pct      mínimo de % respondidas dentro da meta de resposta
--   tmr_util_max         máximo da mediana do tempo de resposta (min, horário útil)
--   fcr_pct              mínimo de % resolvidas no 1º contato
--   sem_resposta_max     máximo de conversas fechadas sem resposta
--   casos_encerrados     mínimo de casos de pós-venda encerrados
--   monit_nota           nota mínima da monitoria
--
-- ⚠️ CADASTRO, com VIGÊNCIA: cada linha vale a partir de um domingo
--    (`vigente_desde`) até a próxima linha da mesma pessoa. A semana passada é
--    julgada pela meta que valia NELA — mudar a meta hoje não reescreve o mês.
-- ⚠️ `user_id` nulo = a meta da EQUIPE. A da pessoa vence CAMPO A CAMPO: campo
--    nulo na pessoa ⇒ vale o da equipe. "Usar a da equipe" grava a pessoa toda
--    nula a partir daquela semana (nunca apaga o passado).
-- ⚠️ Metas de VOLUME (respondidas, casos) são PROPORCIONAIS aos dias em que a
--    pessoa estava disponível: dias de atendimento (`carbo_atendimento_config.dias`,
--    isodow) dentro da equipe (entrou/saiu) e fora das AUSÊNCIAS. Férias na
--    semana inteira ⇒ fator 0 ⇒ sem meta de volume naquela semana.
--    Pausa não desconta (é do dia, não do período).
-- ⚠️ As MEDIDAS continuam as do Painel da célula (20261218): esta migração só
--    devolve a META; a tela compara. Nada do painel foi tocado.
-- ⚠️ Guarda: gestão (Admin). Tabela com RLS e sem policy.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_atend_metas (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid references auth.users(id) on delete cascade,
  vigente_desde      date not null check (extract(dow from vigente_desde) = 0),
  respondidas        int     check (respondidas is null or respondidas between 0 and 100000),
  dentro_meta_pct    numeric check (dentro_meta_pct is null or dentro_meta_pct between 0 and 100),
  tmr_util_max       int     check (tmr_util_max is null or tmr_util_max between 1 and 10000),
  fcr_pct            numeric check (fcr_pct is null or fcr_pct between 0 and 100),
  sem_resposta_max   int     check (sem_resposta_max is null or sem_resposta_max between 0 and 100000),
  casos_encerrados   int     check (casos_encerrados is null or casos_encerrados between 0 and 100000),
  monit_nota         numeric check (monit_nota is null or monit_nota between 0 and 100),
  atualizado_em      timestamptz not null default now(),
  atualizado_por     uuid
);
create unique index if not exists carbo_atend_metas_uq
  on public.carbo_atend_metas (coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), vigente_desde);
alter table public.carbo_atend_metas enable row level security;
revoke all on public.carbo_atend_metas from anon, authenticated;

-- Os campos de meta, num lugar só (a leitura e a gravação percorrem esta lista).
create or replace function public.carbo_atend_meta_campos()
returns text[] language sql immutable as $$
  select array['respondidas','dentro_meta_pct','tmr_util_max','fcr_pct',
               'sem_resposta_max','casos_encerrados','monit_nota'];
$$;
revoke execute on function public.carbo_atend_meta_campos() from anon, public;
grant execute on function public.carbo_atend_meta_campos() to authenticated, service_role;

-- A linha vigente numa semana (da pessoa ou, com p_user nulo, da equipe), em jsonb.
create or replace function public.carbo_atend_meta_linha(p_user uuid, p_semana date)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(m) - 'id' - 'user_id' - 'atualizado_em' - 'atualizado_por'
    from public.carbo_atend_metas m
   where m.user_id is not distinct from p_user and m.vigente_desde <= p_semana
   order by m.vigente_desde desc
   limit 1;
$$;
revoke execute on function public.carbo_atend_meta_linha(uuid, date) from anon, public, authenticated;

-- Dias de atendimento da semana e quantos a pessoa estava disponível.
create or replace function public.carbo_atend_meta_dias(p_user uuid, p_semana date)
returns table (dias_semana int, dias_pessoa int)
language sql stable security definer set search_path = public as $$
  with c as (
    select coalesce((select dias from public.carbo_atendimento_config where id), '{1,2,3,4,5}'::int[]) as dias
  ),
  d as (
    select g::date as dia from generate_series(p_semana, p_semana + 6, interval '1 day') g, c
     where extract(isodow from g)::int = any (c.dias)
  ),
  m as (
    select (m.entrou_em at time zone 'America/Sao_Paulo')::date as de,
           case when m.ativo then null else (m.saiu_em at time zone 'America/Sao_Paulo')::date end as ate
      from public.carbo_atend_membros m where m.user_id = p_user
  )
  select (select count(*) from d)::int,
         case when p_user is null then (select count(*) from d)::int
         else (select count(*) from d, m
                where d.dia >= m.de and (m.ate is null or d.dia < m.ate)
                  and not exists (select 1 from public.carbo_atend_ausencias a
                                   where a.user_id = p_user and a.cancelada_em is null
                                     and d.dia between a.de and a.ate))::int end;
$$;
revoke execute on function public.carbo_atend_meta_dias(uuid, date) from anon, public, authenticated;

-- A META de cada pessoa da equipe (e da equipe, chave '*') em cada semana do período.
create or replace function public.carbo_atend_metas_painel(p_ate date default null, p_semanas int default 8)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_n    int  := least(greatest(coalesce(p_semanas, 8), 1), 26);
  v_ult  date := public.carbo_atend_semana(least(coalesce(p_ate, public.carbo_atend_hoje()), public.carbo_atend_hoje()));
  v_pri  date;
  v_out  jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  v_pri := v_ult - 7 * (v_n - 1);

  with semanas as (
    select g::date as semana from generate_series(v_pri, v_ult, interval '7 days') g
  ),
  pessoas as (
    select null::uuid as user_id
    union all
    select m.user_id from public.carbo_atend_membros m where m.papel = 'atendente'
  ),
  base as (
    select s.semana, p.user_id,
           public.carbo_atend_meta_linha(null, s.semana) as equipe,
           case when p.user_id is null then null else public.carbo_atend_meta_linha(p.user_id, s.semana) end as propria,
           dd.dias_semana, dd.dias_pessoa
      from semanas s cross join pessoas p
      cross join lateral public.carbo_atend_meta_dias(p.user_id, s.semana) dd
  ),
  -- Campo a campo: o da pessoa, senão o da equipe.
  resolvida as (
    select b.semana, b.user_id, b.dias_semana, b.dias_pessoa,
           -- ⚠️ `-> k` de campo nulo devolve o jsonb 'null', que NÃO é nulo para o
           --    coalesce: sem o nullif a pessoa esconderia a meta da equipe.
           (select coalesce(jsonb_object_agg(k, coalesce(nullif(b.propria -> k, 'null'::jsonb),
                                                         nullif(b.equipe -> k, 'null'::jsonb)))
                              filter (where coalesce(nullif(b.propria -> k, 'null'::jsonb),
                                                     nullif(b.equipe -> k, 'null'::jsonb)) is not null),
                            '{}'::jsonb)
              from unnest(public.carbo_atend_meta_campos()) k) as meta,
           (select coalesce(array_agg(k), '{}')
              from unnest(public.carbo_atend_meta_campos()) k
             where b.propria -> k is not null and jsonb_typeof(b.propria -> k) <> 'null') as proprios
      from base b
  )
  select jsonb_build_object(
    'semanas', (select jsonb_agg(to_char(s.semana, 'YYYY-MM-DD') order by s.semana) from semanas s),
    'metas', coalesce((select jsonb_agg(jsonb_build_object(
                 'semana', to_char(r.semana, 'YYYY-MM-DD'),
                 'chave', coalesce(r.user_id::text, '*'),
                 'meta', r.meta,
                 'proprios', to_jsonb(r.proprios),
                 'dias_semana', r.dias_semana,
                 'dias_pessoa', r.dias_pessoa,
                 'fator', case when r.dias_semana > 0 then round(r.dias_pessoa::numeric / r.dias_semana, 3) else 1 end)
               order by r.semana, r.user_id nulls first) from resolvida r), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;
revoke execute on function public.carbo_atend_metas_painel(date, int) from anon, public;
grant execute on function public.carbo_atend_metas_painel(date, int) to authenticated, service_role;

-- O que a tela de edição mostra: a meta da equipe e a da pessoa hoje, a da
-- próxima semana (se já marcada) e o histórico de vigências.
create or replace function public.carbo_atend_meta_ler(p_user uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_hoje date := public.carbo_atend_semana(public.carbo_atend_hoje());
begin
  perform public.carbo_atend_exige_gestao();
  return jsonb_build_object(
    'semana_atual', to_char(v_hoje, 'YYYY-MM-DD'),
    'proxima_semana', to_char(v_hoje + 7, 'YYYY-MM-DD'),
    'equipe', public.carbo_atend_meta_linha(null, v_hoje),
    'equipe_proxima', public.carbo_atend_meta_linha(null, v_hoje + 7),
    'propria', case when p_user is null then null else public.carbo_atend_meta_linha(p_user, v_hoje) end,
    'propria_proxima', case when p_user is null then null else public.carbo_atend_meta_linha(p_user, v_hoje + 7) end,
    'historico', coalesce((select jsonb_agg(jsonb_build_object(
                    'vigente_desde', to_char(m.vigente_desde, 'YYYY-MM-DD'),
                    'valores', to_jsonb(m) - 'id' - 'user_id' - 'atualizado_em' - 'atualizado_por' - 'vigente_desde',
                    'atualizado_em', m.atualizado_em,
                    'por_nome', pr.full_name) order by m.vigente_desde desc)
                    from public.carbo_atend_metas m
                    left join public.profiles pr on pr.id = m.atualizado_por
                   where m.user_id is not distinct from p_user), '[]'::jsonb)
  );
end $$;
revoke execute on function public.carbo_atend_meta_ler(uuid) from anon, public;
grant execute on function public.carbo_atend_meta_ler(uuid) to authenticated, service_role;

-- Grava a meta (da pessoa ou da equipe) a partir de um domingo.
-- p_valores: {campo: número | null}; campo ausente = null.
-- ⚠️ Só a semana ATUAL ou uma FUTURA: o passado é julgado pela meta que valia.
create or replace function public.carbo_atend_meta_definir(
  p_user uuid, p_vigente_desde date, p_valores jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_hoje date := public.carbo_atend_semana(public.carbo_atend_hoje());
  v_sem  date := public.carbo_atend_semana(coalesce(p_vigente_desde, public.carbo_atend_hoje()));
  v      jsonb := coalesce(p_valores, '{}'::jsonb);
  k      text;
begin
  perform public.carbo_atend_exige_gestao();
  if v_sem < v_hoje then
    raise exception 'A meta só vale a partir desta semana.' using errcode = '22023';
  end if;
  if p_user is not null and not exists (select 1 from public.carbo_atend_membros where user_id = p_user) then
    raise exception 'Pessoa fora da equipe.' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(v) loop
    if not k = any (public.carbo_atend_meta_campos()) then
      raise exception 'Campo de meta desconhecido: %', k using errcode = '22023';
    end if;
    if jsonb_typeof(v -> k) not in ('number', 'null') then
      raise exception 'Valor inválido em %', k using errcode = '22023';
    end if;
  end loop;

  insert into public.carbo_atend_metas as m (user_id, vigente_desde, respondidas, dentro_meta_pct, tmr_util_max,
                                             fcr_pct, sem_resposta_max, casos_encerrados, monit_nota,
                                             atualizado_em, atualizado_por)
  values (p_user, v_sem,
          (v ->> 'respondidas')::int, (v ->> 'dentro_meta_pct')::numeric, (v ->> 'tmr_util_max')::int,
          (v ->> 'fcr_pct')::numeric, (v ->> 'sem_resposta_max')::int, (v ->> 'casos_encerrados')::int,
          (v ->> 'monit_nota')::numeric, now(), auth.uid())
  on conflict (coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), vigente_desde) do update
     set respondidas = excluded.respondidas, dentro_meta_pct = excluded.dentro_meta_pct,
         tmr_util_max = excluded.tmr_util_max, fcr_pct = excluded.fcr_pct,
         sem_resposta_max = excluded.sem_resposta_max, casos_encerrados = excluded.casos_encerrados,
         monit_nota = excluded.monit_nota, atualizado_em = now(), atualizado_por = auth.uid();

  return jsonb_build_object('ok', true, 'vigente_desde', to_char(v_sem, 'YYYY-MM-DD'));
end $$;
revoke execute on function public.carbo_atend_meta_definir(uuid, date, jsonb) from anon, public;
grant execute on function public.carbo_atend_meta_definir(uuid, date, jsonb) to authenticated, service_role;

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);
insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
values ('20261237000000', 'carbo_atend_metas', true, 'meta por atendente criada (sem meta nenhuma cadastrada)');

notify pgrst, 'reload schema';
