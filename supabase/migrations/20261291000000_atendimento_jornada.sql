-- ════════════════════════════════════════════════════════════════════════════
-- Célula de atendimento: a JORNADA de cada dia                 21/12/2026
--
-- Pedido do dono do processo: saber quantas horas o atendente ficou no app
-- DENTRO da jornada cadastrada (Admin → Atendimento → Equipe → escala), dia a
-- dia, e se ele atende fora do horário, estritamente no horário ou não atende.
-- ⚠️ SEM pausa na conta, por decisão dele: ninguém sinaliza pausa, banheiro ou
--    almoço. A medida usa só o que o sistema já enxerga sozinho: o app aberto
--    (presença) e as mensagens que a pessoa enviou.
--
--   carbo_atend_jornada(p_de, p_ate)   jsonb, gestão, no máximo 31 dias
--
-- Uma linha por PESSOA e DIA (dias de Brasília, nunca o futuro):
--   escala_inicio/fim   a jornada daquele dia (a vigência que valia no dia)
--   prevista_min        o tamanho da jornada
--   decorrida_min       quanto dela já passou (hoje: até agora) E tem medida
--   online_min          com o app aberto, dentro da jornada
--   sem_app_min         dentro da jornada, sem o app (decorrida − online)
--   online_fora_min     com o app aberto FORA da jornada
--   entrou / saiu       a primeira e a última vez com o app aberto no dia
--   enviadas_dentro/fora  mensagens que a pessoa enviou dentro e fora da
--                       jornada (WhatsApp, todos os números, + respostas no
--                       Mercado Livre e na Shopee dadas pelo sistema)
--   primeira_msg / ultima_msg   a primeira e a última mensagem do dia
--
-- ⚠️ Só LÊ: presença (20261290), escala (20261238), ausência (20261215) e as
--    mensagens. Não muda distribuição, disponibilidade nem alerta.
-- ⚠️ O registro da presença tem um COMEÇO (`desde`). O dia anterior a ele não
--    tem medida de app (`medida = false`), e no dia em que começou a jornada só
--    conta dali em diante (`parcial = true`) — senão a manhã sem registro
--    viraria horas "sem o app". As MENSAGENS têm histórico anterior e valem
--    para qualquer dia.
-- ⚠️ Dia de ausência registrada ou fora da escala: sem jornada (prevista
--    nula); app aberto e mensagens desse dia contam como FORA.
-- ⚠️ Escala só com os DIAS, sem horário: não há jornada para medir.
-- ⚠️ A jornada cadastrada não tem intervalo de almoço: o almoço aparece em
--    "sem o app". É esperado, não é falta.
-- ⚠️ "Enviadas" é a MESMA base da coluna Enviadas da Produção (saída com
--    autor). Mudou lá, confira aqui.
-- ════════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_atend_jornada(p_de date default null, p_ate date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_hoje  date := public.carbo_atend_hoje();
  v_de    date := coalesce(p_de, v_hoje);
  v_ate   date := least(coalesce(p_ate, coalesce(p_de, v_hoje)), v_hoje);
  v_ini   timestamptz;
  v_fim   timestamptz;
  v_desde timestamptz;
  v_res   jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  if v_ate < v_de or v_ate - v_de > 31 then
    raise exception 'Período inválido: no máximo 31 dias.' using errcode = '22023';
  end if;
  v_ini := (v_de::timestamp) at time zone 'America/Sao_Paulo';
  v_fim := ((v_ate + 1)::timestamp) at time zone 'America/Sao_Paulo';
  select min(p.inicio) into v_desde from public.carbo_atend_presenca p;

  with quem as (
    select m.user_id from public.carbo_atend_membros m where m.ativo
    union
    select p.user_id from public.carbo_atend_presenca p
     where p.fim > v_ini and p.inicio < v_fim
  ),
  dias as (
    select g::date as dia from generate_series(v_de::timestamp, v_ate::timestamp, interval '1 day') g
  ),
  -- A jornada de cada pessoa em cada dia (nula = não trabalha ou sem horário).
  grade as (
    select q.user_id, d.dia,
           (d.dia::timestamp) at time zone 'America/Sao_Paulo'       as dia_ini,
           ((d.dia + 1)::timestamp) at time zone 'America/Sao_Paulo' as dia_fim,
           (select a.motivo from public.carbo_atend_ausencias a
             where a.user_id = q.user_id and a.cancelada_em is null
               and d.dia between a.de and a.ate
             order by a.criada_em desc limit 1) as ausencia,
           e.hora_inicio, e.hora_fim,
           coalesce(e.id is not null and e.dias is not null
             and extract(isodow from d.dia)::int = any (e.dias)
             and e.hora_inicio is not null, false) as na_escala
      from quem q
      cross join dias d
      left join lateral public.carbo_atend_escala_do_dia(q.user_id, d.dia) e on true
  ),
  janela as (
    select g.*,
           (g.na_escala and g.ausencia is null) as tem_jornada,
           case when g.na_escala and g.ausencia is null
                then ((g.dia + g.hora_inicio)::timestamp) at time zone 'America/Sao_Paulo' end as j_ini,
           case when g.na_escala and g.ausencia is null
                then ((g.dia + g.hora_fim)::timestamp) at time zone 'America/Sao_Paulo' end as j_fim
      from grade g
  ),
  -- O trecho da jornada que já passou e tem medida de presença.
  medido as (
    select j.*,
           greatest(j.j_ini, v_desde) as m_ini,
           least(j.j_fim, now())      as m_fim
      from janela j
  ),
  pres as materialized (
    select p.user_id, p.inicio, p.fim
      from public.carbo_atend_presenca p
     where p.fim > v_ini and p.inicio < v_fim
  ),
  -- O que a pessoa ENVIOU (a base da coluna Enviadas da Produção) + as
  -- respostas dadas pelo sistema no Mercado Livre e na Shopee.
  msgs as materialized (
    select m.enviado_por as user_id, m.ocorrido_em as em
      from public.carbo_wa_mensagens m
     where m.direcao = 'saida' and m.enviado_por is not null
       and m.ocorrido_em >= v_ini and m.ocorrido_em < v_fim
       and m.enviado_por in (select q.user_id from quem q)
    union all
    select x.por, x.em
      from public.carbo_atend_mkt_respostas(v_ini, v_fim) x
     where x.por in (select q.user_id from quem q)
  ),
  linhas as (
    select m.user_id, m.dia, m.ausencia, m.tem_jornada, m.hora_inicio, m.hora_fim, m.na_escala,
           m.j_ini, m.j_fim, m.m_ini, m.m_fim,
           -- app aberto no dia inteiro
           (select coalesce(sum(extract(epoch from (least(p.fim, m.dia_fim) - greatest(p.inicio, m.dia_ini)))), 0) / 60.0
              from pres p where p.user_id = m.user_id and p.fim > m.dia_ini and p.inicio < m.dia_fim) as online_dia,
           (select min(greatest(p.inicio, m.dia_ini))
              from pres p where p.user_id = m.user_id and p.fim > m.dia_ini and p.inicio < m.dia_fim) as entrou,
           (select max(least(p.fim, m.dia_fim))
              from pres p where p.user_id = m.user_id and p.fim > m.dia_ini and p.inicio < m.dia_fim) as saiu,
           -- app aberto dentro do trecho medido da jornada
           case when m.tem_jornada and m.m_fim > m.m_ini then
             (select coalesce(sum(extract(epoch from (least(p.fim, m.m_fim) - greatest(p.inicio, m.m_ini)))), 0) / 60.0
                from pres p where p.user_id = m.user_id and p.fim > m.m_ini and p.inicio < m.m_fim) end as online_j,
           -- mensagens: no dia e dentro da jornada (a jornada INTEIRA: as
           -- mensagens não dependem do começo do registro de presença)
           (select count(*) from msgs x
             where x.user_id = m.user_id and x.em >= m.dia_ini and x.em < m.dia_fim) as enviadas_dia,
           case when m.tem_jornada then
             (select count(*) from msgs x
               where x.user_id = m.user_id and x.em >= m.j_ini and x.em < m.j_fim) end as enviadas_j,
           (select min(x.em) from msgs x
             where x.user_id = m.user_id and x.em >= m.dia_ini and x.em < m.dia_fim) as primeira_msg,
           (select max(x.em) from msgs x
             where x.user_id = m.user_id and x.em >= m.dia_ini and x.em < m.dia_fim) as ultima_msg
      from medido m
  )
  select jsonb_build_object(
    'agora', now(),
    'hoje', v_hoje,
    'de', v_de,
    'ate', v_ate,
    'desde', v_desde,
    'linhas', coalesce(jsonb_agg(jsonb_build_object(
        'user_id',  l.user_id,
        'nome',     pr.full_name,
        'dia',      l.dia,
        'ausencia', l.ausencia,
        'escala_inicio', case when l.na_escala then to_char(l.hora_inicio, 'HH24:MI') end,
        'escala_fim',    case when l.na_escala then to_char(l.hora_fim, 'HH24:MI') end,
        -- o dia tem medida de presença? (o registro já tinha começado)
        'medida',   coalesce(v_desde < ((l.dia + 1)::timestamp) at time zone 'America/Sao_Paulo', false),
        -- a jornada começou antes do registro: só conta dali em diante
        'parcial',  coalesce(l.tem_jornada and v_desde > l.j_ini and v_desde < l.j_fim, false),
        'prevista_min',  case when l.tem_jornada
                              then round((extract(epoch from (l.j_fim - l.j_ini)) / 60.0)::numeric) end,
        'decorrida_min', case when l.tem_jornada
                              then round(coalesce(greatest(extract(epoch from (l.m_fim - l.m_ini)), 0) / 60.0, 0)::numeric, 1) end,
        'online_min',    case when l.tem_jornada then round(coalesce(l.online_j, 0)::numeric, 1) end,
        'sem_app_min',   case when l.tem_jornada then round(greatest(
              coalesce(greatest(extract(epoch from (l.m_fim - l.m_ini)), 0) / 60.0, 0) - coalesce(l.online_j, 0), 0)::numeric, 1) end,
        'online_fora_min', round(greatest(l.online_dia - coalesce(l.online_j, 0), 0)::numeric, 1),
        'entrou',   l.entrou,
        'saiu',     l.saiu,
        'online_agora', coalesce(l.saiu >= now() - interval '3 minutes', false),
        'enviadas_dentro', case when l.tem_jornada then coalesce(l.enviadas_j, 0) end,
        'enviadas_fora',   l.enviadas_dia - coalesce(l.enviadas_j, 0),
        'primeira_msg', l.primeira_msg,
        'ultima_msg',   l.ultima_msg
      ) order by l.dia desc, pr.full_name nulls last, l.user_id), '[]'::jsonb))
    into v_res
    from linhas l
    left join public.profiles pr on pr.id = l.user_id;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_jornada(date, date) from anon, public;
grant execute on function public.carbo_atend_jornada(date, date) to authenticated;

comment on function public.carbo_atend_jornada(date, date) is
  'Jornada por pessoa e dia (gestão): tempo com o app aberto dentro e fora da escala cadastrada e mensagens enviadas dentro e fora dela. Só leitura; não muda distribuição.';
