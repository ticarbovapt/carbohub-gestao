-- ═══════════════════════════════════════════════════════════════════════════
-- Projeção · Atendimento: a fila hora a hora, o dia na mesma base e o prazo em
-- HORÁRIO DE ATENDIMENTO (23/12/2026, pedido do dono do processo)
--
-- A tela de Atendimento da TV (admin…/projecao?tela=atendimento) foi refeita.
-- Quase tudo o que ela mostra já existia (Ao vivo, pós-venda, reclamações por
-- assunto, satisfação). Faltavam TRÊS contas, e são as desta migração:
--
--   1. carbo_atend_alem_do_prazo(desde, minutos)
--      "Esperando há mais de X" contado em minutos de HORÁRIO DE ATENDIMENTO
--      (`carbo_atendimento_config`, a mesma régua do tempo de resposta). Pelo
--      relógio corrido, quem escreveu às 18h30 de sexta amanhecia "atrasado"
--      na segunda às 8h: a tela abria amarela toda manhã e a cor deixava de
--      dizer alguma coisa.
--
--   2. carbo_projecao_atendimento()
--      O dia de hoje e o dia útil anterior ATÉ A MESMA HORA (comparar o dia
--      inteiro de ontem com hoje pela metade fazia hoje parecer sempre atrás),
--      e as conversas que CHEGARAM × as RESPONDIDAS em cada hora — é o que diz
--      se a fila está enchendo ou esvaziando.
--      ⚠️ A base é a de sempre: `carbo_atendimento_rodadas` (rodada que PEDE
--      resposta), só os números da célula (`carbo_wa_numeros.atendimento`),
--      resposta de gente. Nenhuma definição nova de "respondida".
--      ⚠️ "No prazo" = respondidas dentro da meta ÷ as que PEDIRAM (a que ainda
--      espera só entra na base depois de passar da meta) — o `sla_base` do
--      Painel do atendimento. Dividir pelas respondidas faria quem não responde
--      melhorar o número.
--
--   3. O Ao vivo passa a usar a (1): troca no TEXTO VIVO de
--      `carbo_atend_ao_vivo`, só no trecho "espera_desde < now() - prazo".
--      ⚠️ Tolerante: se o texto de produção não tiver exatamente as duas
--      ocorrências, NADA é trocado e o motivo vai a `carbo_migracao_log`
--      (migracao = '20261310'). A tela segue funcionando com o relógio corrido.
--      ⚠️ Os ALERTAS do gestor e a série "esperando ao fim do dia" NÃO mudam
--      aqui: continuam pelo relógio.
--
-- Conferir: supabase/consultas/projecao_atendimento.sql
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Passou do prazo, em horário de atendimento ───────────────────────────
create or replace function public.carbo_atend_alem_do_prazo(p_desde timestamptz, p_min int)
returns boolean
language sql stable security definer set search_path = public as $$
  select p_desde is not null and p_min is not null
         -- nem pelo relógio passou: não precisa contar o horário
         and p_desde < now() - make_interval(mins => p_min)
         and public.carbo_minutos_uteis(
               p_desde, now(),
               coalesce(c.hora_inicio, time '08:00'), coalesce(c.hora_fim, time '18:00'),
               coalesce(c.dias, '{1,2,3,4,5}'::int[])) > p_min
    from (select true as um) x
    left join public.carbo_atendimento_config c on c.id;
$$;
revoke execute on function public.carbo_atend_alem_do_prazo(timestamptz, int) from anon, public;
grant execute on function public.carbo_atend_alem_do_prazo(timestamptz, int) to authenticated, service_role;

comment on function public.carbo_atend_alem_do_prazo(timestamptz, int) is
  'Atendimento: a espera passou de N minutos de HORÁRIO DE ATENDIMENTO (carbo_atendimento_config)? Usada pelo Ao vivo e pela Projeção.';


-- ── 2. A conta da tela da TV ────────────────────────────────────────────────
create or replace function public.carbo_projecao_atendimento()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz     constant text := 'America/Sao_Paulo';
  c        public.carbo_atendimento_config%rowtype;
  v_agora  timestamptz := now();
  v_hoje   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_antes  date;
  v_de     timestamptz;   -- começo de hoje
  v_fim    timestamptz;   -- começo de amanhã
  v_ade    timestamptz;   -- começo do dia de comparação
  v_afim   timestamptz;   -- fim do dia de comparação
  v_acorte timestamptz;   -- o dia de comparação, na mesma hora de agora
  v_ini    timestamptz;   -- de onde as rodadas são lidas (contexto)
  v_dia    jsonb;
  v_reemb  jsonb;
  v_esc    jsonb;
  v_erros  jsonb := '{}'::jsonb;
  i        int;
begin
  perform public.carbo_atend_exige_gestao();

  select * into c from public.carbo_atendimento_config where id;
  if not found then
    c.hora_inicio := '08:00'; c.hora_fim := '18:00'; c.dias := '{1,2,3,4,5}';
    c.meta_resposta_min := 15; c.meta_sla_pct := 90; c.meta_taxa_resposta_pct := 95;
  end if;

  -- O dia de comparação: o último dia de atendimento antes de hoje.
  v_antes := v_hoje - 1;
  for i in 1 .. 6 loop
    exit when extract(isodow from v_antes)::int = any (c.dias);
    v_antes := v_antes - 1;
  end loop;

  v_de     := v_hoje::timestamp at time zone v_tz;
  v_fim    := (v_hoje + 1)::timestamp at time zone v_tz;
  v_ade    := v_antes::timestamp at time zone v_tz;
  v_afim   := (v_antes + 1)::timestamp at time zone v_tz;
  v_acorte := least(v_ade + (v_agora - v_de), v_afim);
  -- A mesma folga de contexto da Produção do dia (um dia antes + 7 dias).
  v_ini    := (v_antes - 1)::timestamp at time zone v_tz - interval '7 days';

  -- ── o dia, hoje e o de comparação ──
  begin
    with nums as (
      select nu.phone_number_id as id
        from public.carbo_wa_numeros nu
       where coalesce((to_jsonb(nu) ->> 'atendimento')::boolean, false)
    ),
    r0 as materialized (
      select r.numero_id, r.inicio, coalesce(r.inicio_pede, r.inicio) as pede_em,
             r.respondido_em, r.resp_pessoa, r.desfecho
        from public.carbo_atendimento_rodadas(v_ini, null) r
        join nums n on n.id = r.numero_id
       where r.pede
    ),
    -- A PROCURA: quem escreveu pedindo resposta no dia.
    d as materialized (
      select r0.*,
             case when r0.inicio >= v_de then 'hoje' else 'antes' end as dia,
             case when r0.desfecho = 'respondida'
                  then public.carbo_minutos_uteis(r0.pede_em, r0.respondido_em, c.hora_inicio, c.hora_fim, c.dias) end as min_util,
             case when r0.desfecho = 'aguardando'
                  then public.carbo_minutos_uteis(r0.pede_em, v_agora, c.hora_inicio, c.hora_fim, c.dias) end as espera_util
        from r0
       where (r0.inicio >= v_de and r0.inicio < v_fim) or (r0.inicio >= v_ade and r0.inicio < v_afim)
    ),
    -- A PRODUÇÃO: as respostas de gente DADAS no dia (a mensagem da noite
    -- respondida de manhã é trabalho da manhã).
    p as materialized (
      select r0.respondido_em as em,
             case when r0.respondido_em >= v_de then 'hoje' else 'antes' end as dia,
             public.carbo_minutos_uteis(r0.pede_em, r0.respondido_em, c.hora_inicio, c.hora_fim, c.dias) as min_util
        from r0
       where r0.resp_pessoa is not null
         and ((r0.respondido_em >= v_de and r0.respondido_em < v_fim)
           or (r0.respondido_em >= v_ade and r0.respondido_em < v_afim))
    ),
    res as (
      select h.em, case when h.em >= v_de then 'hoje' else 'antes' end as dia
        from public.carbo_wa_atendimento_hist h
        join nums n on n.id = h.numero_id
       where h.origem = 'tela' and h.marca and h.status = 'resolvido' and h.por is not null
         and ((h.em >= v_de and h.em < v_fim) or (h.em >= v_ade and h.em < v_acorte))
    ),
    mk as (
      select x.em, case when x.em >= v_de then 'hoje' else 'antes' end as dia
        from public.carbo_atend_mkt_respostas(v_ade, v_fim) x
       where x.por is not null
         and ((x.em >= v_de and x.em < v_fim) or (x.em >= v_ade and x.em < v_acorte))
    ),
    horas as (
      select g.h,
             (select count(*) from d where d.dia = 'hoje'  and extract(hour from d.inicio at time zone v_tz)::int = g.h) as chegaram,
             (select count(*) from p where p.dia = 'hoje'  and extract(hour from p.em     at time zone v_tz)::int = g.h) as respondidas,
             (select count(*) from d where d.dia = 'antes' and extract(hour from d.inicio at time zone v_tz)::int = g.h) as chegaram_antes,
             (select count(*) from p where p.dia = 'antes' and extract(hour from p.em     at time zone v_tz)::int = g.h) as respondidas_antes
        from generate_series(0, 23) g(h)
    )
    select jsonb_build_object(
      'hoje', jsonb_build_object(
        'pediram',      (select count(*) from d where dia = 'hoje'),
        'respondidas',  (select count(*) from d where dia = 'hoje' and desfecho = 'respondida'),
        'aguardando',   (select count(*) from d where dia = 'hoje' and desfecho = 'aguardando'),
        'sem_resposta', (select count(*) from d where dia = 'hoje' and desfecho in ('fechada_sem_resposta', 'perdida')),
        'dentro_meta',  (select count(*) from d where dia = 'hoje' and desfecho = 'respondida' and min_util <= c.meta_resposta_min),
        'sla_base',     (select count(*) from d where dia = 'hoje'
                                               and (desfecho <> 'aguardando' or espera_util > c.meta_resposta_min)),
        'respostas',    (select count(*) from p where dia = 'hoje'),
        'tempo_mediana',(select round((percentile_cont(0.5) within group (order by min_util))::numeric, 1) from p where dia = 'hoje'),
        'resolvidas',   (select count(*) from res where dia = 'hoje'),
        'marketplace',  (select count(*) from mk where dia = 'hoje')),
      -- O dia de comparação: os volumes ATÉ A MESMA HORA; o prazo, do dia inteiro
      -- (ele já fechou, é a referência de como aquele dia terminou).
      'antes', jsonb_build_object(
        'pediram',      (select count(*) from d where dia = 'antes' and inicio < v_acorte),
        'respostas',    (select count(*) from p where dia = 'antes' and em < v_acorte),
        'resolvidas',   (select count(*) from res where dia = 'antes'),
        'marketplace',  (select count(*) from mk where dia = 'antes'),
        'dentro_meta',  (select count(*) from d where dia = 'antes' and desfecho = 'respondida' and min_util <= c.meta_resposta_min),
        'sla_base',     (select count(*) from d where dia = 'antes'
                                               and (desfecho <> 'aguardando' or espera_util > c.meta_resposta_min))),
      'horas', (select jsonb_agg(jsonb_build_object(
                   'hora', h.h, 'chegaram', h.chegaram, 'respondidas', h.respondidas,
                   'chegaram_antes', h.chegaram_antes, 'respondidas_antes', h.respondidas_antes) order by h.h)
                  from horas h)
    ) into v_dia;
  exception when others then
    v_erros := v_erros || jsonb_build_object('dia', sqlerrm);
  end;

  -- ── reembolsos esperando o Financeiro ──
  begin
    select jsonb_build_object('esperando', count(*), 'mais_antigo', min(r.solicitado_em))
      into v_reemb
      from public.carbo_posvenda_reembolsos r
     where r.status = 'solicitado';
  exception when others then
    v_erros := v_erros || jsonb_build_object('reembolsos', sqlerrm);
  end;

  -- ── escalados ao gestor que ainda esperam ──
  begin
    select jsonb_build_object('abertos', x -> 'abertos_agora', 'mais_antigo', x -> 'mais_antigo_aberto')
      into v_esc
      from (select public.carbo_atend_escalados_numeros(v_hoje, v_hoje) as x) q;
  exception when others then
    v_erros := v_erros || jsonb_build_object('escalados', sqlerrm);
  end;

  return jsonb_build_object(
    'agora', v_agora,
    'dia', v_hoje,
    'antes_dia', v_antes,
    'config', jsonb_build_object(
      'hora_inicio', c.hora_inicio, 'hora_fim', c.hora_fim, 'dias', c.dias,
      'meta_resposta_min', c.meta_resposta_min, 'meta_sla_pct', c.meta_sla_pct,
      'meta_taxa_resposta_pct', c.meta_taxa_resposta_pct),
    'hoje', v_dia -> 'hoje',
    'antes', v_dia -> 'antes',
    'horas', coalesce(v_dia -> 'horas', '[]'::jsonb),
    'reembolsos', v_reemb,
    'escalados', v_esc,
    'erros', v_erros);
end $$;

revoke execute on function public.carbo_projecao_atendimento() from anon, public;
grant execute on function public.carbo_projecao_atendimento() to authenticated, service_role;

comment on function public.carbo_projecao_atendimento() is
  'Projeção do Admin · Atendimento: o dia de hoje e o dia útil anterior até a mesma hora, conversas que chegaram × respondidas por hora (célula), reembolsos esperando o Financeiro e escalados. Guarda: gestão da célula.';


-- ── 3. O Ao vivo conta o prazo em horário de atendimento (texto vivo) ────────
do $m$
declare
  f       record;
  v_def   text;
  v_n     int;
  v_feito int := 0;
  v_pad   constant text := '(\m[a-z_]+\.)?espera_desde\s*<\s*now\(\)\s*-\s*make_interval\(\s*mins\s*=>\s*cfg\.espera_min\s*\)';
begin
  for f in
    select p.oid, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('carbo_atend_ao_vivo', 'carbo_atend_ao_vivo__nucleo')
       and p.prosrc ~ 'espera_min'
  loop
    begin
      v_def := pg_get_functiondef(f.oid);
      if v_def ~ 'carbo_atend_alem_do_prazo' then
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261310', f.proname, true, 'já usava o prazo em horário de atendimento');
        v_feito := v_feito + 1;
        continue;
      end if;
      select count(*) into v_n from regexp_matches(v_def, v_pad, 'g');
      if v_n <> 2 then
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261310', f.proname, false,
                format('trecho do prazo achado %s vez(es) no texto vivo (esperado 2): nada trocado, o Ao vivo segue pelo relógio corrido', v_n));
        continue;
      end if;
      begin
        insert into public.carbo_backup_funcoes (funcao, definicao)
        values (f.proname || ' (antes de 20261310)', v_def);
      exception when others then null;
      end;
      execute regexp_replace(v_def, v_pad, 'public.carbo_atend_alem_do_prazo(\1espera_desde, cfg.espera_min)', 'g');
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261310', f.proname, true, 'prazo em horário de atendimento (2 trechos)');
      v_feito := v_feito + 1;
    exception when others then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261310', f.proname, false, sqlerrm);
    end;
  end loop;

  if v_feito = 0 and not exists (select 1 from public.carbo_migracao_log where migracao = '20261310') then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261310', 'carbo_atend_ao_vivo', false, 'função não encontrada com o trecho do prazo');
  end if;
exception when others then
  raise warning '20261310: troca do prazo no Ao vivo não aplicada: %', sqlerrm;
end $m$;

notify pgrst, 'reload schema';
