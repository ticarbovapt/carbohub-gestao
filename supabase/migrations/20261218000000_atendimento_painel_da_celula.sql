-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — Etapa 4: PAINEL DA CÉLULA no Admin (01/12/2026).
-- Plano vivo: docs/atendimento-celula/PLANO.md
--
-- Uma chamada (`carbo_atend_celula_painel`, jsonb, tudo agregado no banco)
-- devolve, POR PESSOA e POR SEMANA (domingo a sábado), e o total do TIME:
--   conversas  respondidas, 1ª resposta, tempo de resposta (útil e corrido),
--              dentro da meta, resolvidas no 1º contato (FCR), fechadas sem
--              resposta, resolvidas, reabertas, mensagens enviadas
--   casos      abertos, encerrados, horas até encerrar, reembolsos pedidos
--   monitoria  avaliadas, nota média, falhas críticas
--
-- ⚠️ As DEFINIÇÕES são as do Painel do atendimento (20261148): a base é a MESMA
--    `carbo_atendimento_rodadas`, o MESMO horário/meta (`carbo_atendimento_config`)
--    e as mesmas regras de FCR (atendimento maduro, 7 dias) e reabertura. Nada
--    aqui recalcula "respondida" de outro jeito. O Painel do atendimento NÃO muda.
-- ⚠️ Conversa conta só nos números das filas de WhatsApp da célula
--    (`carbo_atend_filas`), ou no número escolhido.
-- ⚠️ FCR por pessoa: o atendimento vai para quem deu a PRIMEIRA resposta.
-- ⚠️ "Dentro da meta" da PESSOA ÷ as respondidas dela; a do TIME ÷ a base do
--    SLA do Painel do atendimento (inclui a que esperou além da meta sem resposta).
-- ⚠️ Só cria função nova. Guarda: gestão (Admin).
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_atend_celula_painel(
  p_ate     date default null,
  p_semanas int  default 8,
  p_numero  text default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz   constant text := 'America/Sao_Paulo';
  v_n    int  := least(greatest(coalesce(p_semanas, 8), 1), 26);
  v_ult  date := public.carbo_atend_semana(least(coalesce(p_ate, public.carbo_atend_hoje()), public.carbo_atend_hoje()));
  v_pri  date;
  v_de   timestamptz;
  v_fim  timestamptz;
  v_nums text[];
  c      public.carbo_atendimento_config%rowtype;
  v_out  jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  v_pri := v_ult - 7 * (v_n - 1);
  v_de  := v_pri::timestamp at time zone v_tz;
  v_fim := (v_ult + 7)::timestamp at time zone v_tz;

  if p_numero is not null then
    v_nums := array[p_numero];
  else
    v_nums := array(select f.numero_id from public.carbo_atend_filas f
                     where f.tipo = 'whatsapp' and f.numero_id is not null);
  end if;

  select * into c from public.carbo_atendimento_config where id;
  if not found then
    c.hora_inicio := '08:00'; c.hora_fim := '18:00'; c.dias := '{1,2,3,4,5}';
    c.meta_resposta_min := 15; c.meta_sla_pct := 90; c.meta_taxa_resposta_pct := 95;
  end if;

  with
  -- 7 dias antes: a rodada precisa do contexto (como no Painel do atendimento).
  r0 as (
    select * from public.carbo_atendimento_rodadas(v_de - interval '7 days', p_numero)
     where numero_id = any (v_nums)
  ),
  r as (
    select r0.*,
           public.carbo_atend_semana((r0.inicio at time zone v_tz)::date) as semana,
           case when r0.respondido_em is not null then
             extract(epoch from r0.respondido_em - coalesce(r0.inicio_pede, r0.inicio)) / 60.0 end as min_resp,
           case when r0.respondido_em is not null and r0.pede and r0.inicio >= v_de then
             public.carbo_minutos_uteis(coalesce(r0.inicio_pede, r0.inicio), r0.respondido_em,
                                        c.hora_inicio, c.hora_fim, c.dias) end as min_util,
           case when r0.desfecho = 'aguardando' then
             public.carbo_minutos_uteis(coalesce(r0.inicio_pede, r0.inicio), now(),
                                        c.hora_inicio, c.hora_fim, c.dias) end as espera_util,
           lead(case when r0.pede then r0.inicio end) over (
             partition by r0.numero_id, r0.wa_id, r0.pede order by r0.inicio) as proxima_pede_em
      from r0
  ),
  rp as (select * from r where r.pede and r.inicio >= v_de and r.inicio < v_fim),

  -- Conversas por quem RESPONDEU (e o total do time)
  a_resp as (
    select semana, case when grouping(resp_pessoa) = 1 then '*' else resp_pessoa end as chave,
           count(*) filter (where desfecho = 'respondida')           as respondidas,
           count(*) filter (where desfecho = 'respondida' and primeira_do_ep) as primeiras,
           count(*) filter (where min_util <= c.meta_resposta_min)   as dentro_meta,
           round((percentile_cont(0.5) within group (order by min_util))::numeric, 1) as tmr_util_mediana,
           round((percentile_cont(0.9) within group (order by min_util))::numeric, 1) as tmr_util_p90,
           round((percentile_cont(0.5) within group (order by min_resp))::numeric, 1) as tmr_mediana,
           -- só fazem sentido no TIME (rodada sem resposta não tem dono)
           count(*)                                                  as pedem,
           count(*) filter (where desfecho <> 'aguardando')          as pedem_encerradas,
           count(*) filter (where desfecho <> 'aguardando' or espera_util > c.meta_resposta_min) as sla_base,
           count(*) filter (where desfecho = 'perdida')              as perdidas,
           count(*) filter (where desfecho = 'fechada_sem_resposta') as fechadas_sem_resposta_time
      from rp
     group by grouping sets ((semana, resp_pessoa), (semana))
    having grouping(resp_pessoa) = 1 or resp_pessoa is not null
  ),
  a_fsr as (
    select semana, mark_por as chave, count(*) as fechadas_sem_resposta
      from rp where desfecho = 'fechada_sem_resposta' and mark_por is not null
     group by 1, 2
  ),
  -- O atendimento (episódio) e o FCR — para quem deu a 1ª resposta.
  ep as (
    select r.numero_id, r.wa_id, r.ep,
           min(r.inicio) as inicio,
           max(greatest(r.ultimo_cliente_em, coalesce(r.ultimo_humano_em, r.ultimo_cliente_em))) as fim,
           max(r.proxima_pede_em) filter (where r.pede) as proxima_pede_em,
           count(*) filter (where r.pede) as rodadas_pede,
           count(*) filter (where r.pede and r.respondido_em is not null) as rodadas_resp,
           (array_agg(r.resp_pessoa order by r.inicio)
              filter (where r.pede and r.respondido_em is not null))[1] as pessoa
      from r group by 1, 2, 3
  ),
  ep2 as (
    select public.carbo_atend_semana((e.inicio at time zone v_tz)::date) as semana, e.pessoa,
           (e.fim + interval '7 days' <= now()) as maduro,
           (e.fim + interval '7 days' <= now() and e.rodadas_pede = 1 and e.rodadas_resp = 1
            and (e.proxima_pede_em is null or e.proxima_pede_em > e.fim + interval '7 days')) as fcr
      from ep e
     where e.rodadas_resp > 0 and e.inicio >= v_de and e.inicio < v_fim
  ),
  a_fcr as (
    select semana, case when grouping(pessoa) = 1 then '*' else pessoa end as chave,
           count(*) filter (where maduro) as fcr_base, count(*) filter (where fcr) as fcr
      from ep2
     group by grouping sets ((semana, pessoa), (semana))
    having grouping(pessoa) = 1 or pessoa is not null
  ),
  -- Mensagens de gente
  a_msg as (
    select semana, case when grouping(pessoa) = 1 then '*' else pessoa end as chave,
           count(*) as mensagens, count(*) filter (where falhou) as falharam
      from (select public.carbo_atend_semana((m.ocorrido_em at time zone v_tz)::date) as semana,
                   m.enviado_por::text as pessoa, coalesce(m.status, '') = 'falhou' as falhou
              from public.carbo_wa_mensagens m
             where m.direcao = 'saida' and m.enviado_por is not null
               and m.numero_id = any (v_nums)
               and m.ocorrido_em >= v_de and m.ocorrido_em < v_fim) x
     group by grouping sets ((semana, pessoa), (semana))
  ),
  -- Resolvidas e reabertas (decisão de status pela tela)
  a_res as (
    select semana, case when grouping(pessoa) = 1 then '*' else pessoa end as chave,
           count(*) as resolvidas,
           count(*) filter (where madura) as resolvidas_maduras,
           count(*) filter (where madura and reabriu) as reabertas_maduras
      from (select public.carbo_atend_semana((h.em at time zone v_tz)::date) as semana, h.por::text as pessoa,
                   h.em + interval '7 days' <= now() as madura,
                   exists (select 1 from public.carbo_wa_mensagens x
                            where x.wa_id = h.wa_id and x.numero_id = h.numero_id and x.direcao = 'entrada'
                              and x.ocorrido_em > h.em and x.ocorrido_em <= h.em + interval '7 days'
                              and public.carbo_wa_pede_resposta(x.tipo, x.texto)) as reabriu
              from public.carbo_wa_atendimento_hist h
             where h.origem = 'tela' and h.marca and h.status = 'resolvido' and h.por is not null
               and h.numero_id = any (v_nums)
               and h.em >= v_de and h.em < v_fim) x
     group by grouping sets ((semana, pessoa), (semana))
  ),
  -- Casos de pós-venda
  a_cab as (
    select semana, case when grouping(pessoa) = 1 then '*' else pessoa end as chave, count(*) as casos_abertos
      from (select public.carbo_atend_semana((k.aberto_em at time zone v_tz)::date) as semana, k.aberto_por::text as pessoa
              from public.carbo_posvenda_casos k
             where k.aberto_em >= v_de and k.aberto_em < v_fim and coalesce(k.desfecho, '') <> 'cancelado') x
     group by grouping sets ((semana, pessoa), (semana))
    having grouping(pessoa) = 1 or pessoa is not null
  ),
  a_cen as (
    select semana, case when grouping(pessoa) = 1 then '*' else pessoa end as chave,
           count(*) as casos_encerrados,
           round((percentile_cont(0.5) within group (order by horas))::numeric, 1) as caso_horas_mediana
      from (select distinct on (h.caso_id)
                   public.carbo_atend_semana((h.em at time zone v_tz)::date) as semana, h.por::text as pessoa,
                   extract(epoch from h.em - k.aberto_em) / 3600.0 as horas
              from public.carbo_posvenda_caso_hist h
              join public.carbo_posvenda_casos k on k.id = h.caso_id
             where h.acao = 'encerrou' and h.em >= v_de and h.em < v_fim
               and coalesce(k.desfecho, '') <> 'cancelado'
             order by h.caso_id, h.em desc) x
     group by grouping sets ((semana, pessoa), (semana))
    having grouping(pessoa) = 1 or pessoa is not null
  ),
  a_reb as (
    select semana, case when grouping(pessoa) = 1 then '*' else pessoa end as chave,
           count(*) as reembolsos, coalesce(sum(valor), 0) as reembolsos_valor
      from (select public.carbo_atend_semana((b.solicitado_em at time zone v_tz)::date) as semana,
                   b.solicitado_por::text as pessoa, b.valor
              from public.carbo_posvenda_reembolsos b
             where b.solicitado_em >= v_de and b.solicitado_em < v_fim and b.status <> 'cancelado') x
     group by grouping sets ((semana, pessoa), (semana))
    having grouping(pessoa) = 1 or pessoa is not null
  ),
  -- Monitoria (pela semana do atendimento avaliado)
  a_mon as (
    select semana, case when grouping(pessoa) = 1 then '*' else pessoa end as chave,
           count(*) as monit_avaliadas, round(avg(nota), 1) as monit_media,
           count(*) filter (where falha_critica) as monit_falhas
      from (select m.semana, m.user_id::text as pessoa, m.nota, m.falha_critica
              from public.carbo_atend_monitorias m
             where m.status = 'avaliada' and m.semana between v_pri and v_ult) x
     group by grouping sets ((semana, pessoa), (semana))
  ),
  chaves as (
    select semana, chave from a_resp union select semana, chave from a_fsr
    union select semana, chave from a_fcr union select semana, chave from a_msg
    union select semana, chave from a_res union select semana, chave from a_cab
    union select semana, chave from a_cen union select semana, chave from a_reb
    union select semana, chave from a_mon
  ),
  linhas as (
    select k.semana, k.chave,
           coalesce(ar.respondidas, 0) as respondidas, coalesce(ar.primeiras, 0) as primeiras,
           coalesce(ar.dentro_meta, 0) as dentro_meta, ar.tmr_util_mediana, ar.tmr_util_p90, ar.tmr_mediana,
           coalesce(ar.pedem, 0) as pedem, coalesce(ar.pedem_encerradas, 0) as pedem_encerradas,
           coalesce(ar.sla_base, 0) as sla_base, coalesce(ar.perdidas, 0) as perdidas,
           case when k.chave = '*' then coalesce(ar.fechadas_sem_resposta_time, 0)
                else coalesce(af.fechadas_sem_resposta, 0) end as fechadas_sem_resposta,
           coalesce(fc.fcr, 0) as fcr, coalesce(fc.fcr_base, 0) as fcr_base,
           coalesce(am.mensagens, 0) as mensagens, coalesce(am.falharam, 0) as falharam,
           coalesce(rs.resolvidas, 0) as resolvidas, coalesce(rs.resolvidas_maduras, 0) as resolvidas_maduras,
           coalesce(rs.reabertas_maduras, 0) as reabertas_maduras,
           coalesce(ca.casos_abertos, 0) as casos_abertos, coalesce(ce.casos_encerrados, 0) as casos_encerrados,
           ce.caso_horas_mediana,
           coalesce(rb.reembolsos, 0) as reembolsos, coalesce(rb.reembolsos_valor, 0) as reembolsos_valor,
           coalesce(mo.monit_avaliadas, 0) as monit_avaliadas, mo.monit_media, coalesce(mo.monit_falhas, 0) as monit_falhas
      from chaves k
      left join a_resp ar on ar.semana = k.semana and ar.chave = k.chave
      left join a_fsr  af on af.semana = k.semana and af.chave = k.chave
      left join a_fcr  fc on fc.semana = k.semana and fc.chave = k.chave
      left join a_msg  am on am.semana = k.semana and am.chave = k.chave
      left join a_res  rs on rs.semana = k.semana and rs.chave = k.chave
      left join a_cab  ca on ca.semana = k.semana and ca.chave = k.chave
      left join a_cen  ce on ce.semana = k.semana and ce.chave = k.chave
      left join a_reb  rb on rb.semana = k.semana and rb.chave = k.chave
      left join a_mon  mo on mo.semana = k.semana and mo.chave = k.chave
     where k.semana between v_pri and v_ult
  ),
  -- Quem aparece: a equipe inteira (mesmo sem atividade) e quem trabalhou na
  -- célula sem estar na equipe (para o gestor ver e acrescentar).
  pessoas as (
    select m.user_id, m.papel, m.ativo, true as na_equipe from public.carbo_atend_membros m
    union all
    select x.chave::uuid, null, null, false
      from (select distinct chave from linhas
             where chave <> '*' and chave ~ '^[0-9a-f-]{36}$') x
     where not exists (select 1 from public.carbo_atend_membros m where m.user_id::text = x.chave)
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'hoje', public.carbo_atend_hoje(),
    'semanas', (select jsonb_agg(to_char(g::date, 'YYYY-MM-DD') order by g)
                  from generate_series(v_pri, v_ult, interval '7 days') g),
    'config', jsonb_build_object('meta_resposta_min', c.meta_resposta_min, 'meta_sla_pct', c.meta_sla_pct,
                                 'hora_inicio', to_char(c.hora_inicio, 'HH24:MI'), 'hora_fim', to_char(c.hora_fim, 'HH24:MI')),
    'numeros', coalesce((select jsonb_agg(jsonb_build_object('id', n.phone_number_id, 'rotulo', n.rotulo) order by n.ordem)
                           from public.carbo_wa_numeros n
                          where n.phone_number_id in (select f.numero_id from public.carbo_atend_filas f where f.tipo = 'whatsapp')),
                        '[]'::jsonb),
    'numero', p_numero,
    'pessoas', coalesce((select jsonb_agg(jsonb_build_object(
                  'user_id', p.user_id, 'nome', coalesce(pr.full_name, 'Sem nome'), 'avatar_url', pr.avatar_url,
                  'papel', p.papel, 'ativo', p.ativo, 'na_equipe', p.na_equipe)
                  order by p.na_equipe desc, coalesce(pr.full_name, '')) from pessoas p
                  left join public.profiles pr on pr.id = p.user_id), '[]'::jsonb),
    'linhas', coalesce((select jsonb_agg(to_jsonb(l) order by l.semana, l.chave) from linhas l), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;
revoke execute on function public.carbo_atend_celula_painel(date, int, text) from anon, public;
grant execute on function public.carbo_atend_celula_painel(date, int, text) to authenticated, service_role;

notify pgrst, 'reload schema';
