-- ─────────────────────────────────────────────────────────────────────────────
-- Resumo semanal automático ao gestor (Etapa 9.4 de docs/atendimento-celula/PLANO.md)
--
-- Toda segunda de manhã quem recebe os alertas da célula
-- (`carbo_atend_alerta_destinatarios`) ganha UMA notificação com a semana que
-- acabou (domingo a sábado): respondidas, dentro da meta, tempo de resposta,
-- perdidas, CSAT e o que está esperando o gestor (notas baixas a tratar,
-- escalados abertos). O clique abre o Painel da célula naquela semana.
--
--   carbo_atend_resumo_config          o interruptor (NASCE DESLIGADO)
--   carbo_atend_resumos                o que foi enviado (uma linha por semana)
--   carbo_atend_resumo_montar(semana)  monta (interna)
--   carbo_atend_resumo_semanal(ensaio) o robô (cron `carbo-atend-resumo-semanal`)
--   carbo_atend_resumo_previa()        a tela (gestão)
--   carbo_atend_resumo_config_definir  ligar/desligar (gestão)
--
-- ⚠️ OS NÚMEROS SÃO OS DO PAINEL DA CÉLULA: o resumo chama a própria
--    `carbo_atend_celula_painel`, nunca uma conta paralela — senão o aviso e a
--    tela que ele abre diriam números diferentes. Ela é guardada pela gestão
--    (`carbo_atend_exige_gestao`), e o cron não tem usuário: a guarda passa a
--    aceitar a marca LOCAL `carbo.atend_resumo = on` SEM requisição do
--    PostgREST. A marca só é ligada por `carbo_atend_resumo_montar`, dentro da
--    própria transação; pela API não há como ligá-la.
-- ⚠️ Uma vez por semana: a linha em `carbo_atend_resumos` com `enviado_em`
--    é a trava; rodar de novo não manda outra vez.
-- ⚠️ Tolerante: o que não der certo vai para `carbo_migracao_log`, nunca aborta.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.carbo_migracao_log (
  id        bigserial primary key,
  em        timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── Configuração (linha única) ──────────────────────────────────────────────
create table if not exists public.carbo_atend_resumo_config (
  id             boolean primary key default true check (id),
  ativo          boolean not null default false,
  ativo_desde    timestamptz,
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid
);
insert into public.carbo_atend_resumo_config (id) values (true) on conflict (id) do nothing;
alter table public.carbo_atend_resumo_config enable row level security;
revoke all on public.carbo_atend_resumo_config from anon, authenticated;

-- ── O que foi enviado ───────────────────────────────────────────────────────
create table if not exists public.carbo_atend_resumos (
  semana        date primary key,           -- domingo
  titulo        text not null,
  texto         text not null,
  dados         jsonb not null,
  gerado_em     timestamptz not null default now(),
  enviado_em    timestamptz,
  destinatarios int not null default 0
);
alter table public.carbo_atend_resumos enable row level security;
revoke all on public.carbo_atend_resumos from anon, authenticated;

-- ── A guarda da gestão aceita o robô do resumo ──────────────────────────────
create or replace function public.carbo_atend_exige_gestao()
returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role');
begin
  -- O robô do resumo semanal: sem requisição do PostgREST e com a marca local.
  if v_role is null and coalesce(current_setting('carbo.atend_resumo', true), '') = 'on' then
    return;
  end if;
  if not coalesce(public.carbo_atend_gestao_pode(), false) then
    raise exception 'Sem permissão: a gestão da célula de atendimento é do Admin.'
      using errcode = '42501';
  end if;
end $$;
revoke execute on function public.carbo_atend_exige_gestao() from anon, public, authenticated;

-- ── Números no formato brasileiro (1.234 · 4,6) ────────────────────────────
create or replace function public.carbo_atend_resumo_fmt(p numeric, p_casas int default 0)
returns text
language sql immutable set search_path = public as $$
  select case when p is null then null else
    translate(to_char(round(p, p_casas),
      case when p_casas > 0 then 'FM999,999,990.' || repeat('0', p_casas) else 'FM999,999,990' end), ',.', '.,') end;
$$;

-- ── Monta o resumo de uma semana (interna) ──────────────────────────────────
create or replace function public.carbo_atend_resumo_montar(p_semana date)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_tz    constant text := 'America/Sao_Paulo';
  v_sem   date := public.carbo_atend_semana(p_semana);
  v_ini   timestamptz := v_sem::timestamp at time zone v_tz;
  v_fim   timestamptz := (v_sem + 7)::timestamp at time zone v_tz;
  v_p     jsonb;
  t       jsonb;   -- linha do time na semana
  a       jsonb;   -- linha do time na semana anterior
  v_resp  int; v_resp_ant int;
  v_sla   numeric; v_meta_sla numeric; v_meta_min numeric;
  v_tmr   numeric;
  v_csat  record;
  v_lim   int;
  v_tratar int; v_escal int;
  v_motivos jsonb;
  v_pessoas jsonb;
  v_partes text[] := '{}';
  v_titulo text;
  v_dados jsonb;
begin
  perform set_config('carbo.atend_resumo', 'on', true);
  v_p := public.carbo_atend_celula_painel(v_sem, 2, null);
  perform set_config('carbo.atend_resumo', '', true);

  select l into t from jsonb_array_elements(v_p -> 'linhas') l
   where l ->> 'chave' = '*' and (l ->> 'semana')::date = v_sem;
  select l into a from jsonb_array_elements(v_p -> 'linhas') l
   where l ->> 'chave' = '*' and (l ->> 'semana')::date = v_sem - 7;
  t := coalesce(t, '{}'::jsonb);

  v_resp     := coalesce((t ->> 'respondidas')::int, 0) + coalesce((t ->> 'mkt_respondidas')::int, 0);
  v_resp_ant := case when a is null then null
                     else coalesce((a ->> 'respondidas')::int, 0) + coalesce((a ->> 'mkt_respondidas')::int, 0) end;
  v_sla      := case when coalesce((t ->> 'sla_base')::int, 0) > 0
                     then 100.0 * (t ->> 'dentro_meta')::int / (t ->> 'sla_base')::int end;
  v_tmr      := (t ->> 'tmr_util_mediana')::numeric;
  v_meta_sla := (v_p -> 'config' ->> 'meta_sla_pct')::numeric;
  v_meta_min := (v_p -> 'config' ->> 'meta_resposta_min')::numeric;

  -- CSAT respondido na semana
  select coalesce(detrator_ate, 2) into v_lim from public.carbo_atend_csat_config where id;
  v_lim := coalesce(v_lim, 2);
  select count(*) as n, avg(c.nota)::numeric as media, count(*) filter (where c.nota <= v_lim) as baixas
    into v_csat
    from public.carbo_atend_csat c
   where c.status = 'respondido' and c.respondido_em >= v_ini and c.respondido_em < v_fim;

  -- O que espera o gestor AGORA
  select count(*) into v_tratar
    from public.carbo_atend_csat c
   where c.status = 'respondido' and c.nota <= v_lim
     and not exists (select 1 from public.carbo_atend_csat_trato x
                      where x.csat_id = c.id and x.status = 'encerrado');
  select count(*) into v_escal from public.carbo_atend_escalados e where e.status = 'aberto';

  -- Motivos da semana (só com a classificação ligada)
  if coalesce((select ativo from public.carbo_atend_tab_config where id), false) then
    select coalesce(jsonb_agg(jsonb_build_object('rotulo', x.rotulo, 'total', x.n) order by x.n desc, x.rotulo), '[]')
      into v_motivos
      from (select i.rotulo, count(*) as n
              from public.carbo_atend_tabulacoes tb
              join public.carbo_atend_tab_itens i on i.id = tb.motivo_id
             where tb.resolvido_em >= v_ini and tb.resolvido_em < v_fim
             group by i.rotulo order by count(*) desc, i.rotulo limit 3) x;
  end if;

  -- Por atendente (vai nos dados; o texto fica com o time)
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', p ->> 'user_id', 'nome', p ->> 'nome',
           'respondidas', coalesce((l ->> 'respondidas')::int, 0) + coalesce((l ->> 'mkt_respondidas')::int, 0),
           'dentro_meta', coalesce((l ->> 'dentro_meta')::int, 0),
           'tmr_util_mediana', (l ->> 'tmr_util_mediana')::numeric)
           order by coalesce((l ->> 'respondidas')::int, 0) + coalesce((l ->> 'mkt_respondidas')::int, 0) desc), '[]')
    into v_pessoas
    from jsonb_array_elements(v_p -> 'pessoas') p
    join jsonb_array_elements(v_p -> 'linhas') l
      on l ->> 'chave' = p ->> 'user_id' and (l ->> 'semana')::date = v_sem
   where coalesce((p ->> 'na_equipe')::boolean, false);

  -- O texto
  v_partes := v_partes || (public.carbo_atend_resumo_fmt(v_resp) || ' respondidas'
    || case when v_resp_ant is null or v_resp_ant = 0 then ''
            else ' (' || case when v_resp >= v_resp_ant then '+' else '−' end
                 || public.carbo_atend_resumo_fmt(abs(100.0 * (v_resp - v_resp_ant) / v_resp_ant)) || '%)' end);
  if v_sla is not null then
    v_partes := v_partes || ('dentro da meta ' || public.carbo_atend_resumo_fmt(v_sla) || '%'
      || coalesce(' (meta ' || public.carbo_atend_resumo_fmt(v_meta_sla) || '%)', ''));
  end if;
  if v_tmr is not null then
    v_partes := v_partes || ('resposta em ' || public.carbo_atend_resumo_fmt(v_tmr) || ' min');
  end if;
  if coalesce((t ->> 'perdidas')::int, 0) > 0 then
    v_partes := v_partes || (public.carbo_atend_resumo_fmt((t ->> 'perdidas')::int) || ' sem resposta');
  end if;
  if coalesce((t ->> 'fechadas_sem_resposta')::int, 0) > 0 then
    v_partes := v_partes || (public.carbo_atend_resumo_fmt((t ->> 'fechadas_sem_resposta')::int) || ' fechadas sem resposta');
  end if;
  if coalesce(v_csat.n, 0) > 0 then
    v_partes := v_partes || ('CSAT ' || public.carbo_atend_resumo_fmt(v_csat.media, 1)
      || ' (' || public.carbo_atend_resumo_fmt(v_csat.n) || case when v_csat.n = 1 then ' nota)' else ' notas)' end);
  end if;
  if v_tratar > 0 then
    v_partes := v_partes || (public.carbo_atend_resumo_fmt(v_tratar)
      || case when v_tratar = 1 then ' nota baixa a tratar' else ' notas baixas a tratar' end);
  end if;
  if v_escal > 0 then
    v_partes := v_partes || (public.carbo_atend_resumo_fmt(v_escal)
      || case when v_escal = 1 then ' escalado aberto' else ' escalados abertos' end);
  end if;
  if jsonb_array_length(coalesce(v_motivos, '[]')) > 0 then
    v_partes := v_partes || ('mais tratado: ' || (v_motivos -> 0 ->> 'rotulo'));
  end if;

  v_titulo := 'Resumo da semana · ' || to_char(v_sem, 'DD/MM') || ' a ' || to_char(v_sem + 6, 'DD/MM');

  v_dados := jsonb_build_object(
    'semana', v_sem, 'ate', v_sem + 6,
    'respondidas', v_resp, 'respondidas_whatsapp', coalesce((t ->> 'respondidas')::int, 0),
    'respondidas_marketplace', coalesce((t ->> 'mkt_respondidas')::int, 0),
    'respondidas_semana_anterior', v_resp_ant,
    'dentro_meta_pct', round(v_sla, 1), 'meta_sla_pct', v_meta_sla,
    'tmr_util_mediana', v_tmr, 'meta_resposta_min', v_meta_min,
    'perdidas', coalesce((t ->> 'perdidas')::int, 0),
    'fechadas_sem_resposta', coalesce((t ->> 'fechadas_sem_resposta')::int, 0),
    'casos_abertos', coalesce((t ->> 'casos_abertos')::int, 0),
    'casos_encerrados', coalesce((t ->> 'casos_encerrados')::int, 0),
    'csat_notas', coalesce(v_csat.n, 0), 'csat_media', round(v_csat.media, 2), 'csat_baixas', coalesce(v_csat.baixas, 0),
    'notas_a_tratar', v_tratar, 'escalados_abertos', v_escal,
    'motivos', coalesce(v_motivos, '[]'), 'por_atendente', v_pessoas);

  return jsonb_build_object('semana', v_sem, 'titulo', v_titulo,
                            'texto', array_to_string(v_partes, ' · '), 'dados', v_dados);
end $$;
revoke execute on function public.carbo_atend_resumo_montar(date) from anon, public, authenticated;
grant execute on function public.carbo_atend_resumo_montar(date) to service_role;

-- ── O robô (segunda de manhã) ───────────────────────────────────────────────
create or replace function public.carbo_atend_resumo_semanal(p_ensaio boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  cfg   public.carbo_atend_resumo_config;
  v_sem date := public.carbo_atend_semana(public.carbo_atend_hoje()) - 7;
  r     jsonb;
  v_n   int := 0;
begin
  select * into cfg from public.carbo_atend_resumo_config where id;
  if not coalesce(cfg.ativo, false) and not p_ensaio then
    return jsonb_build_object('ok', false, 'motivo', 'desligado');
  end if;
  if not p_ensaio and exists (select 1 from public.carbo_atend_resumos
                               where semana = v_sem and enviado_em is not null) then
    return jsonb_build_object('ok', false, 'motivo', 'ja_enviado', 'semana', v_sem);
  end if;
  r := public.carbo_atend_resumo_montar(v_sem);

  if p_ensaio then
    return r || jsonb_build_object('ok', true, 'ensaio', true,
      'destinatarios', (select count(*) from public.carbo_atend_alerta_destinatarios()));
  end if;

  insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
  select d.user_id, 'atend_resumo_semanal', r ->> 'titulo', r ->> 'texto',
         'atend_resumo', to_char(v_sem, 'YYYY-MM-DD'), false
    from public.carbo_atend_alerta_destinatarios() d;
  get diagnostics v_n = row_count;

  insert into public.carbo_atend_resumos (semana, titulo, texto, dados, enviado_em, destinatarios)
  values (v_sem, r ->> 'titulo', r ->> 'texto', r -> 'dados', now(), v_n)
  on conflict (semana) do update
     set titulo = excluded.titulo, texto = excluded.texto, dados = excluded.dados,
         gerado_em = now(), enviado_em = excluded.enviado_em, destinatarios = excluded.destinatarios;

  return r || jsonb_build_object('ok', true, 'destinatarios', v_n);
end $$;
revoke execute on function public.carbo_atend_resumo_semanal(boolean) from anon, public, authenticated;
grant execute on function public.carbo_atend_resumo_semanal(boolean) to service_role;

-- ── A tela (gestão) ─────────────────────────────────────────────────────────
create or replace function public.carbo_atend_resumo_previa()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  cfg   public.carbo_atend_resumo_config;
  v_sem date := public.carbo_atend_semana(public.carbo_atend_hoje()) - 7;
  r     jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  select * into cfg from public.carbo_atend_resumo_config where id;
  r := public.carbo_atend_resumo_montar(v_sem);
  return jsonb_build_object(
    'config', jsonb_build_object('ativo', coalesce(cfg.ativo, false)),
    'previa', r,
    'destinatarios', coalesce((select jsonb_agg(d.nome order by d.nome)
                                 from public.carbo_atend_alerta_destinatarios() d), '[]'),
    'enviados', coalesce((select jsonb_agg(jsonb_build_object(
                    'semana', x.semana, 'titulo', x.titulo, 'texto', x.texto,
                    'enviado_em', x.enviado_em, 'destinatarios', x.destinatarios) order by x.semana desc)
                  from (select * from public.carbo_atend_resumos
                         where enviado_em is not null order by semana desc limit 8) x), '[]'));
end $$;
revoke execute on function public.carbo_atend_resumo_previa() from anon, public;
grant execute on function public.carbo_atend_resumo_previa() to authenticated;

create or replace function public.carbo_atend_resumo_config_definir(p_ativo boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.carbo_atend_exige_gestao();
  update public.carbo_atend_resumo_config c set
    ativo_desde    = case when coalesce(p_ativo, false) and not c.ativo then now() else c.ativo_desde end,
    ativo          = coalesce(p_ativo, false),
    atualizado_em  = now(),
    atualizado_por = auth.uid()
   where c.id;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_atend_resumo_config_definir(boolean) from anon, public;
grant execute on function public.carbo_atend_resumo_config_definir(boolean) to authenticated;

-- ── O tipo de notificação ───────────────────────────────────────────────────
do $n$
begin
  insert into public.carbo_notif_tipos (tipo, referencia, aba, rotulo, descricao) values
    ('atend_resumo_semanal', '', 'pessoal', 'Atendimento: resumo da semana',
     'Os números da célula de atendimento na semana que acabou.')
  on conflict (tipo, referencia) do nothing;
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261245000000', 'carbo_notif_tipos', false, sqlerrm);
end $n$;

-- ── Cron: segunda 08:37 de Brasília (11:37 UTC) ─────────────────────────────
do $c$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'carbo-atend-resumo-semanal';
  perform cron.schedule('carbo-atend-resumo-semanal', '37 11 * * 1', 'select public.carbo_atend_resumo_semanal()');
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261245000000', 'cron carbo-atend-resumo-semanal', true, 'agendado (resumo nasce desligado)');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261245000000', 'cron carbo-atend-resumo-semanal', false, sqlerrm);
end $c$;

insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
values ('20261245000000', 'resumo semanal do atendimento', true, 'tabelas e funções criadas');

notify pgrst, 'reload schema';
