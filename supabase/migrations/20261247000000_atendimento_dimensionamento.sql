-- ─────────────────────────────────────────────────────────────────────────────
-- Dimensionamento da célula (Etapa 9.6 de docs/atendimento-celula/PLANO.md)
--
-- "Quantos atendentes precisamos, em que dia e em que hora?" — a partir do que
-- CHEGOU nas últimas semanas, comparado com a ESCALA cadastrada da equipe.
--
--   carbo_atend_dim_config            os parâmetros (linha única, CADASTRO)
--   carbo_atend_dimensionamento(sem)  a grade dia × hora (jsonb, gestão)
--   carbo_atend_dim_config_definir()  muda os parâmetros (gestão)
--
-- A conta, por célula (dia da semana × hora, Brasília):
--   chegadas   rodadas do WhatsApp que PEDEM resposta (a base do Painel da
--              célula, só os números com `carbo_wa_numeros.atendimento`) +
--              mensagens de comprador no ML/Shopee respondidas pelo sistema
--              (`carbo_atend_mkt_respostas.espera_desde`), média por semana
--   carga      chegadas × minutos de trabalho de cada uma (PARÂMETRO)
--   precisa    ⌈ carga ÷ 60 ÷ ocupação − 0,25 ⌉ — com 75% ninguém fica 60 min de
--              60 respondendo; o resto é registro, pausa curta, caso difícil. A
--              tolerância de 0,25 tira o ruído: hora com 2 mensagens por semana
--              não pede uma pessoa, e 1,1 pessoa não pede duas.
--   escalados  pessoas-hora da escala vigente HOJE (atendentes ativos), pela
--              fração da hora que a escala cobre
--
-- ⚠️ O TEMPO DE TRABALHO É ESTIMATIVA, e a tela diz. Em atendimento assíncrono
--    o TMA mede espera do cliente, não esforço (ver o Painel do atendimento):
--    não há como medi-lo pelos dados. Ajuste pela monitoria.
-- ⚠️ A demanda do marketplace entra pelo que FOI respondido no sistema:
--    resposta dada no painel do ML/Shopee não aparece (a mesma régua do placar).
-- ⚠️ Quem não tem escala cadastrada NÃO entra nos escalados e aparece na lista
--    `sem_escala` — contar como "o dia todo" inventaria cobertura.
-- ⚠️ Só leitura: não muda distribuição, escala nem meta.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.carbo_atend_dim_config (
  id                boolean primary key default true check (id),
  min_por_rodada    numeric(5,1) not null default 4   check (min_por_rodada between 0.5 and 120),
  min_por_item_mkt  numeric(5,1) not null default 5   check (min_por_item_mkt between 0.5 and 120),
  ocupacao_pct      int          not null default 75  check (ocupacao_pct between 30 and 100),
  semanas           int          not null default 4   check (semanas between 1 and 12),
  atualizado_em     timestamptz  not null default now(),
  atualizado_por    uuid
);
insert into public.carbo_atend_dim_config (id) values (true) on conflict (id) do nothing;
alter table public.carbo_atend_dim_config enable row level security;
revoke all on public.carbo_atend_dim_config from anon, authenticated;

-- ── A grade ─────────────────────────────────────────────────────────────────
create or replace function public.carbo_atend_dimensionamento(p_semanas int default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c        public.carbo_atend_dim_config;
  v_hi     time;
  v_hf     time;
  v_dias   int[];
  v_sem    int;
  v_hoje   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ini    timestamptz;
  v_fim    timestamptz;
  v_numeros text[];
  v_grade  jsonb;
  v_pessoas jsonb;
  v_tot    jsonb;
begin
  perform public.carbo_atend_exige_gestao();

  select * into c from public.carbo_atend_dim_config where id;
  if not found then
    c.min_por_rodada := 4; c.min_por_item_mkt := 5; c.ocupacao_pct := 75; c.semanas := 4;
  end if;
  v_sem := least(greatest(coalesce(p_semanas, c.semanas), 1), 12);
  -- Semanas INTEIRAS que já acabaram: de v_sem semanas atrás até hoje 00:00.
  v_fim := (v_hoje::timestamp) at time zone 'America/Sao_Paulo';
  v_ini := ((v_hoje - v_sem * 7)::timestamp) at time zone 'America/Sao_Paulo';

  select hora_inicio, hora_fim, dias into v_hi, v_hf, v_dias from public.carbo_atendimento_config where id;
  v_hi := coalesce(v_hi, '08:00'); v_hf := coalesce(v_hf, '18:00'); v_dias := coalesce(v_dias, '{1,2,3,4,5}');

  v_numeros := array(select n.phone_number_id from public.carbo_wa_numeros n where n.atendimento);

  with
  whats as (
    select (coalesce(r.inicio_pede, r.inicio) at time zone 'America/Sao_Paulo') as t
      from public.carbo_atendimento_rodadas(v_ini, null) r
     where r.pede and r.numero_id = any (v_numeros)
       and coalesce(r.inicio_pede, r.inicio) >= v_ini
       and coalesce(r.inicio_pede, r.inicio) <  v_fim
  ),
  mkt as (
    select (coalesce(m.espera_desde, m.em) at time zone 'America/Sao_Paulo') as t
      from public.carbo_atend_mkt_respostas(v_ini, v_fim) m
     where coalesce(m.espera_desde, m.em) >= v_ini
  ),
  cheg as (
    select extract(isodow from t)::int as dia, extract(hour from t)::int as hora,
           count(*) filter (where o = 'w') as w, count(*) filter (where o = 'm') as m
      from (select t, 'w' as o from whats union all select t, 'm' from mkt) x
     group by 1, 2
  ),
  -- A equipe que RECEBE trabalho: atendente ativo, ainda na equipe.
  equipe as (
    select a.user_id, coalesce(p.full_name, 'Sem nome') as nome, e.dias, e.hora_inicio, e.hora_fim
      from public.carbo_atend_membros a
      left join public.profiles p on p.id = a.user_id
      left join lateral public.carbo_atend_escala_do_dia(a.user_id, v_hoje) e on true
     where a.ativo and a.papel = 'atendente' and a.saiu_em is null
  ),
  -- Escala sem horário = o horário de atendimento da célula.
  turnos as (
    select user_id, unnest(dias) as dia,
           extract(epoch from coalesce(hora_inicio, v_hi)) / 60.0 as ini,
           extract(epoch from coalesce(hora_fim, v_hf)) / 60.0 as fim
      from equipe where dias is not null
  ),
  -- Fração de cada hora que a escala cobre (08:30–17:00 cobre meia hora das 8).
  cobre as (
    select t.dia, g.hora,
           sum(greatest(0, least(t.fim, (g.hora + 1) * 60.0) - greatest(t.ini, g.hora * 60.0)) / 60.0) as pessoas
      from turnos t cross join generate_series(0, 23) g(hora)
     group by 1, 2
  ),
  grade as (
    select d.dia, g.hora,
           round(coalesce(ch.w, 0)::numeric / v_sem, 1) as whats,
           round(coalesce(ch.m, 0)::numeric / v_sem, 1) as mkt,
           round((coalesce(ch.w, 0) * c.min_por_rodada + coalesce(ch.m, 0) * c.min_por_item_mkt)::numeric / v_sem, 1) as carga_min,
           -- Pessoas = carga ÷ 60 ÷ ocupação, para cima — com TOLERÂNCIA de 0,25: duas
           -- mensagens por semana às 21h não pedem uma pessoa, e 1,1 não pede duas.
           greatest(0, ceil((coalesce(ch.w, 0) * c.min_por_rodada + coalesce(ch.m, 0) * c.min_por_item_mkt)::numeric
                / v_sem / 60.0 / (c.ocupacao_pct / 100.0) - 0.25))::int as precisa,
           round(coalesce(cb.pessoas, 0)::numeric, 1) as escalados,
           (d.dia = any (v_dias)
            and g.hora >= extract(hour from v_hi)
            and g.hora * 60 < extract(epoch from v_hf) / 60.0) as no_horario
      from generate_series(1, 7) d(dia)
      cross join generate_series(0, 23) g(hora)
      left join cheg  ch on ch.dia = d.dia and ch.hora = g.hora
      left join cobre cb on cb.dia = d.dia and cb.hora = g.hora
  )
  select
    jsonb_agg(jsonb_build_object(
      'dia', dia, 'hora', hora, 'whats', whats, 'mkt', mkt, 'carga_min', carga_min,
      'precisa', precisa, 'escalados', escalados, 'no_horario', no_horario,
      'falta', greatest(0, precisa - floor(escalados + 0.0001)::int))
      order by dia, hora),
    jsonb_build_object(
      'chegadas_semana_whats', coalesce(sum(whats), 0),
      'chegadas_semana_mkt',   coalesce(sum(mkt), 0),
      'horas_pessoa_precisa',  coalesce(sum(precisa), 0),
      'horas_pessoa_escala',   round(coalesce(sum(escalados), 0), 1),
      'horas_descobertas',     count(*) filter (where precisa > floor(escalados + 0.0001)),
      'horas_descobertas_no_horario', count(*) filter (where no_horario and precisa > floor(escalados + 0.0001)),
      'horas_ociosas',         count(*) filter (where precisa = 0 and escalados >= 1),
      'pico', (select jsonb_build_object('dia', g2.dia, 'hora', g2.hora, 'precisa', g2.precisa, 'carga_min', g2.carga_min)
                 from grade g2 order by g2.precisa desc, g2.carga_min desc, g2.dia, g2.hora limit 1),
      'maximo_simultaneo', coalesce(max(precisa), 0))
    into v_grade, v_tot
    from grade;

  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', e.user_id, 'nome', e.nome,
           'dias', to_jsonb(e.dias),
           'hora_inicio', to_char(e.hora_inicio, 'HH24:MI'),
           'hora_fim', to_char(e.hora_fim, 'HH24:MI'),
           'sem_escala', e.dias is null)
           order by (e.dias is null) desc, public.carbo_nome_chave(e.nome)), '[]'::jsonb)
    into v_pessoas
    from (select a.user_id, coalesce(p.full_name, 'Sem nome') as nome, x.dias, x.hora_inicio, x.hora_fim
            from public.carbo_atend_membros a
            left join public.profiles p on p.id = a.user_id
            left join lateral public.carbo_atend_escala_do_dia(a.user_id, v_hoje) x on true
           where a.ativo and a.papel = 'atendente' and a.saiu_em is null) e;

  return jsonb_build_object(
    'de', (v_ini at time zone 'America/Sao_Paulo')::date,
    'ate', (v_fim at time zone 'America/Sao_Paulo')::date - 1,
    'semanas', v_sem,
    'parametros', jsonb_build_object(
      'min_por_rodada', c.min_por_rodada, 'min_por_item_mkt', c.min_por_item_mkt,
      'ocupacao_pct', c.ocupacao_pct, 'semanas', c.semanas),
    'horario', jsonb_build_object(
      'hora_inicio', to_char(v_hi, 'HH24:MI'), 'hora_fim', to_char(v_hf, 'HH24:MI'),
      'dias', to_jsonb(v_dias)),
    'grade', coalesce(v_grade, '[]'::jsonb),
    'totais', v_tot,
    'pessoas', v_pessoas);
end $$;
revoke execute on function public.carbo_atend_dimensionamento(int) from anon, public;
grant execute on function public.carbo_atend_dimensionamento(int) to authenticated, service_role;

-- ── Os parâmetros ───────────────────────────────────────────────────────────
create or replace function public.carbo_atend_dim_config_definir(
  p_min_por_rodada numeric, p_min_por_item_mkt numeric, p_ocupacao_pct int, p_semanas int
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.carbo_atend_exige_gestao();
  if p_min_por_rodada is null or p_min_por_rodada < 0.5 or p_min_por_rodada > 120
     or p_min_por_item_mkt is null or p_min_por_item_mkt < 0.5 or p_min_por_item_mkt > 120 then
    raise exception 'Minutos por atendimento: de 0,5 a 120.' using errcode = '22023';
  end if;
  if p_ocupacao_pct is null or p_ocupacao_pct not between 30 and 100 then
    raise exception 'Ocupação: de 30%% a 100%%.' using errcode = '22023';
  end if;
  if p_semanas is null or p_semanas not between 1 and 12 then
    raise exception 'Semanas: de 1 a 12.' using errcode = '22023';
  end if;
  insert into public.carbo_atend_dim_config (id, min_por_rodada, min_por_item_mkt, ocupacao_pct, semanas, atualizado_em, atualizado_por)
  values (true, p_min_por_rodada, p_min_por_item_mkt, p_ocupacao_pct, p_semanas, now(), auth.uid())
  on conflict (id) do update
     set min_por_rodada = excluded.min_por_rodada, min_por_item_mkt = excluded.min_por_item_mkt,
         ocupacao_pct = excluded.ocupacao_pct, semanas = excluded.semanas,
         atualizado_em = now(), atualizado_por = auth.uid();
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_atend_dim_config_definir(numeric, numeric, int, int) from anon, public;
grant execute on function public.carbo_atend_dim_config_definir(numeric, numeric, int, int) to authenticated, service_role;

notify pgrst, 'reload schema';
