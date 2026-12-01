-- ═══════════════════════════════════════════════════════════════════════════
-- Painel da célula — a função NASCE mesmo quando o texto vivo do painel atual
-- não bate com o repositório (01/12/2026)
--
-- A 20261227 gerava `carbo_atendimento_painel_celula` por trocas no texto VIVO
-- de `carbo_atendimento_painel`. Em produção alguma troca não bateu (o painel
-- de lá foi aplicado à mão em 06/11 e difere do arquivo), a função não nasceu e
-- a tela dizia "ainda não foi instalada no banco". O motivo está em
-- `carbo_migracao_log` (migracao = '20261227000000').
--
-- Aqui ela é criada pelo TEXTO FIXO: a mesma geração rodada sobre o painel do
-- repositório (20261148 + a guarda da 20261162) e testada num Postgres local.
-- ⚠️ A regra das rodadas continua num lugar só (`carbo_atendimento_rodadas`);
--    o que fica copiado é a agregação do painel. Mudou o painel atual? Mude
--    este também.
-- ⚠️ Só cria se ela NÃO existe (não passa por cima de uma gerada depois).
-- ⚠️ Tolerante: erro vai a `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

do $fixa$
begin
  if to_regprocedure('public.carbo_atendimento_painel_celula(date,date,text,text)') is not null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261230000000', 'carbo_atendimento_painel_celula', true, 'já existia — mantida');
    return;
  end if;

  execute $celula$
CREATE OR REPLACE FUNCTION public.carbo_atendimento_painel_celula(p_de date, p_ate date, p_numero text DEFAULT NULL::text, p_pessoa text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_numeros  text[];
  v_pessoa   text;
  v_gestor   boolean;
  v_tz      constant text := 'America/Sao_Paulo';
  v_dias    int;
  v_ant_de  date;
  v_de      timestamptz;
  v_fim     timestamptz;
  v_ini     timestamptz;
  c         public.carbo_atendimento_config%rowtype;
  v_out     jsonb;
begin
  if not public.carbo_atendimento_painel_pode() then
    raise exception 'Só quem tem o Carbo Atendimento vê o painel.' using errcode = '42501';
  end if;
  if p_de is null or p_ate is null or p_ate < p_de then
    raise exception 'Período inválido.';
  end if;
  v_dias   := (p_ate - p_de) + 1;
  if v_dias > 400 then raise exception 'Período longo demais (máximo 400 dias).'; end if;
  v_ant_de := p_de - v_dias;
  v_de     := p_de::timestamp at time zone v_tz;
  v_fim    := (p_ate + 1)::timestamp at time zone v_tz;
  v_ini    := v_ant_de::timestamp at time zone v_tz;

  select * into c from public.carbo_atendimento_config where id;
  v_gestor := public.carbo_atendimento_gestor();
  -- Quem não é gestor vê SÓ o próprio, sempre.
  v_pessoa := case when v_gestor then nullif(p_pessoa, '') else auth.uid()::text end;
  v_numeros := array(select n.phone_number_id from public.carbo_wa_numeros n
                      where n.atendimento and (p_numero is null or n.phone_number_id = p_numero));
  if not found then
    c.hora_inicio := '08:00'; c.hora_fim := '18:00'; c.dias := '{1,2,3,4,5}';
    c.meta_resposta_min := 15; c.meta_sla_pct := 90; c.meta_taxa_resposta_pct := 95;
  end if;

  with
  r0 as (
    -- 7 dias antes do período anterior: rodada e atendimento precisam do
    -- contexto (a resposta de ontem decide se a mensagem de hoje abre rodada).
    select x.* from (
      select rr.*,
             coalesce(dh.responsavel::text,
                      case rr.desfecho when 'respondida' then rr.resp_pessoa
                                       when 'fechada_sem_resposta' then rr.mark_por end) as dono
        from public.carbo_atendimento_rodadas(v_ini - interval '7 days', p_numero) rr
        left join lateral (
          select h.responsavel from public.carbo_wa_atendimento_hist h
           where h.numero_id = rr.numero_id and h.wa_id = rr.wa_id
             and h.em <= case rr.desfecho when 'respondida' then rr.respondido_em
                                          when 'fechada_sem_resposta' then rr.mark_em
                                          when 'aguardando' then now()
                                          else least(now(), rr.ultimo_cliente_em + interval '24 hours') end
           order by h.em desc limit 1) dh on true
       where rr.numero_id = any (v_numeros)) x
     where v_pessoa is null or x.dono = v_pessoa
  ),
  r as (
    select r0.*,
           case when r0.inicio >= v_de  and r0.inicio < v_fim then 'atual'
                when r0.inicio >= v_ini and r0.inicio < v_de  then 'anterior' end as periodo,
           (r0.inicio at time zone v_tz)::date as dia,
           extract(isodow from r0.inicio at time zone v_tz)::int as dow,
           extract(hour   from r0.inicio at time zone v_tz)::int as hora,
           case when r0.respondido_em is not null then
             extract(epoch from r0.respondido_em - coalesce(r0.inicio_pede, r0.inicio)) / 60.0 end as min_resp,
           case when r0.respondido_em is not null and r0.pede and r0.inicio >= v_ini then
             public.carbo_minutos_uteis(coalesce(r0.inicio_pede, r0.inicio), r0.respondido_em,
                                        c.hora_inicio, c.hora_fim, c.dias) end as min_util,
           -- A que ainda espera: quanto de horário de atendimento já correu.
           -- ⚠️ É o que decide se ela já está FORA da meta (entra no SLA) ou
           -- ainda não (fica fora da conta até se decidir).
           case when r0.desfecho = 'aguardando' then
             public.carbo_minutos_uteis(coalesce(r0.inicio_pede, r0.inicio), now(),
                                        c.hora_inicio, c.hora_fim, c.dias) end as espera_util,
           public.carbo_wa_tema(r0.textos) as tema,
           public.carbo_wa_risco(r0.textos) as risco,
           -- A próxima rodada que PEDE do mesmo par (para o FCR, sem laço).
           lead(case when r0.pede then r0.inicio end) over (
             partition by r0.numero_id, r0.wa_id, r0.pede order by r0.inicio) as proxima_pede_em
      from r0
  ),
  rp as (select * from r where r.pede and r.periodo is not null),
  -- O atendimento (episódio): as rodadas do mesmo par sem silêncio de 24 h.
  ep as (
    select r.numero_id, r.wa_id, r.ep,
           min(r.inicio) as inicio,
           max(greatest(r.ultimo_cliente_em, coalesce(r.ultimo_humano_em, r.ultimo_cliente_em))) as fim,
           max(r.ultimo_humano_em) as ultimo_humano_em,
           max(r.proxima_pede_em) filter (where r.pede) as proxima_pede_em,
           sum(r.n_humanos) as msgs_humano,
           count(*) filter (where r.pede) as rodadas_pede,
           count(*) filter (where r.pede and r.respondido_em is not null) as rodadas_resp,
           bool_or(r.pede) as pede
      from r
     group by 1, 2, 3
  ),
  ep2 as (
    select e.*,
           case when e.inicio >= v_de  and e.inicio < v_fim then 'atual'
                when e.inicio >= v_ini and e.inicio < v_de  then 'anterior' end as periodo,
           extract(epoch from e.ultimo_humano_em - e.inicio) / 60.0 as min_tma,
           -- FCR: uma rodada que pede, respondida, e o cliente não voltou
           -- pedindo nada nos 7 dias seguintes.
           -- ⚠️ Só se julga atendimento MADURO (7 dias já passaram): o de
           -- ontem, sem "próxima rodada" ainda, sairia sempre perfeito.
           (e.rodadas_resp > 0 and e.fim + interval '7 days' <= now()) as fcr_maduro,
           (e.rodadas_resp > 0 and e.fim + interval '7 days' <= now()
            and e.rodadas_pede = 1 and e.rodadas_resp = 1
            and (e.proxima_pede_em is null or e.proxima_pede_em > e.fim + interval '7 days')) as fcr
      from ep e
     where e.pede
  ),
  -- Mensagens de gente no período (volume do atendente, e as que falharam).
  hm as (
    select m.numero_id, m.wa_id, m.ocorrido_em, m.status,
           coalesce(m.enviado_por::text, 'nome:' || m.enviado_por_nome) as pessoa,
           coalesce(pr.full_name, m.enviado_por_nome) as pessoa_nome,
           (m.ocorrido_em at time zone v_tz)::date as dia,
           extract(isodow from m.ocorrido_em at time zone v_tz)::int as dow,
           extract(hour   from m.ocorrido_em at time zone v_tz)::int as hora
      from public.carbo_wa_mensagens m
      left join public.profiles pr on pr.id = m.enviado_por
     where m.direcao = 'saida' and (m.enviado_por is not null or m.enviado_por_nome is not null)
       and (v_pessoa is null or m.enviado_por::text = v_pessoa)
       and m.ocorrido_em >= v_de and m.ocorrido_em < v_fim
       and (m.numero_id = any (v_numeros))
  ),
  -- Marcas de status no período (quem resolve), e se a conversa REABRIU:
  -- o cliente voltou pedindo algo em até 7 dias depois do "resolvido".
  -- ⚠️ Só DECISÃO de status (`marca`): trocar o responsável não é resolver.
  -- ⚠️ `em` (relógio do servidor), nunca `desde` (relógio do navegador).
  -- `madura` = já passaram os 7 dias em que uma reabertura pode acontecer.
  mk as (
    select h.*, coalesce(h.por_nome, pr.full_name) as nome,
           h.em + interval '7 days' <= now() as madura,
           h.status = 'resolvido' and exists (
             select 1 from public.carbo_wa_mensagens x
              where x.wa_id = h.wa_id and x.numero_id = h.numero_id
                and x.direcao = 'entrada'
                and x.ocorrido_em > h.em
                and x.ocorrido_em <= h.em + interval '7 days'
                and public.carbo_wa_pede_resposta(x.tipo, x.texto)) as reabriu
      from public.carbo_wa_atendimento_hist h
      left join public.profiles pr on pr.id = h.por
     where h.origem = 'tela' and h.marca and h.em >= v_de and h.em < v_fim
       and (v_pessoa is null or h.por::text = v_pessoa)
       and (h.numero_id = any (v_numeros))
  ),
  kpi as (
    select p.periodo,
           count(*)                                                    as pedem,
           -- ⚠️ As bases das taxas. A que ainda espera NÃO entra na taxa de
           -- resposta (não se decidiu), e só entra no SLA quando já passou da
           -- meta — senão a mensagem de 3 minutos atrás derrubava o "hoje".
           count(*) filter (where p.desfecho <> 'aguardando')          as pedem_encerradas,
           count(*) filter (where p.desfecho <> 'aguardando'
                               or p.espera_util > c.meta_resposta_min) as sla_base,
           count(*) filter (where p.desfecho = 'respondida')           as respondidas,
           count(*) filter (where p.desfecho = 'fechada_sem_resposta') as fechadas_sem_resposta,
           count(*) filter (where p.desfecho = 'perdida')              as perdidas,
           count(*) filter (where p.desfecho = 'aguardando')           as aguardando,
           count(*) filter (where p.risco)                             as com_risco,
           count(distinct (p.numero_id, p.wa_id))                      as clientes,
           count(*) filter (where p.min_util <= c.meta_resposta_min)   as dentro_meta,
           round((percentile_cont(0.5) within group (order by p.min_resp))::numeric, 1) as tmr_mediana,
           round((percentile_cont(0.9) within group (order by p.min_resp))::numeric, 1) as tmr_p90,
           round(avg(p.min_resp)::numeric, 1)                                            as tmr_media,
           round((percentile_cont(0.5) within group (order by p.min_util))::numeric, 1) as tmr_util_mediana,
           round((percentile_cont(0.9) within group (order by p.min_util))::numeric, 1) as tmr_util_p90,
           round((percentile_cont(0.5) within group (order by p.min_resp) filter (where p.primeira_do_ep))::numeric, 1) as tmpr_mediana,
           round((percentile_cont(0.9) within group (order by p.min_resp) filter (where p.primeira_do_ep))::numeric, 1) as tmpr_p90,
           round((avg(p.min_resp) filter (where p.primeira_do_ep))::numeric, 1)                                         as tmpr_media,
           round((percentile_cont(0.5) within group (order by p.min_util) filter (where p.primeira_do_ep))::numeric, 1) as tmpr_util_mediana,
           round((percentile_cont(0.9) within group (order by p.min_util) filter (where p.primeira_do_ep))::numeric, 1) as tmpr_util_p90
      from rp p
     group by p.periodo
  ),
  kpi_nao as (
    select r.periodo, count(*) as nao_pedem
      from r where not r.pede and r.periodo is not null group by r.periodo
  ),
  kpi_ep as (
    select e.periodo,
           count(*)                                         as atendimentos,
           count(*) filter (where e.rodadas_resp > 0)       as atendimentos_respondidos,
           count(*) filter (where e.fcr)                    as fcr,
           count(*) filter (where e.fcr_maduro)             as fcr_base,
           round((percentile_cont(0.5) within group (order by e.min_tma))::numeric, 1) as tma_mediana,
           round((percentile_cont(0.9) within group (order by e.min_tma))::numeric, 1) as tma_p90,
           round(avg(e.min_tma)::numeric, 1)                as tma_media,
           round((avg(e.msgs_humano) filter (where e.rodadas_resp > 0))::numeric, 1)   as msgs_por_atendimento
      from ep2 e where e.periodo is not null group by e.periodo
  ),
  kpi_mk as (
    select count(*) filter (where status = 'resolvido') as resolvidas,
           count(*) filter (where status = 'resolvido' and reabriu) as reabertas,
           count(*) filter (where status = 'resolvido' and madura) as resolvidas_maduras,
           count(*) filter (where status = 'resolvido' and madura and reabriu) as reabertas_maduras
      from mk
  ),
  kpi_hm as (
    select count(*) as mensagens, count(*) filter (where status = 'falhou') as falharam,
           count(distinct pessoa) as atendentes_ativos
      from hm
  ),
  -- A pessoa: tudo o que ela fez no período, e o que ela tem AGORA.
  pessoas as (
    select pessoa as chave, max(pessoa_nome) as nome from hm group by pessoa
    union
    select resp_pessoa, max(resp_nome) from rp where periodo = 'atual' and resp_pessoa is not null group by resp_pessoa
    union
    select por::text, max(nome) from mk where por is not null group by por
    union
    -- ⚠️ Quem tem o app e não fez NADA também aparece: é exatamente quem o
    -- gestor precisa ver. Gestor/TI com a flag aparecem igual, e a tela
    -- separa "sem atividade" numa seção própria.
    select pr.id::text, pr.full_name
      from public.profiles pr
     where public.carbo_atend_e_atendente(pr.id)
       and coalesce(pr.status, '') not in ('deleted', 'rejected', 'blocked', 'inactive')
  ),
  pes as (
    select p.chave, max(p.nome) as nome from pessoas p where p.chave is not null and (v_pessoa is null or p.chave = v_pessoa) and case when p.chave ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then public.carbo_atend_e_atendente(p.chave::uuid) else false end group by p.chave
  ),
  -- ⚠️ Agregado UMA vez por pessoa e juntado — não 20 subconsultas por
  -- pessoa varrendo as mesmas tabelas.
  a_rp as (
    select x.resp_pessoa as chave,
           count(*) as respondidas,
           count(*) filter (where x.primeira_do_ep) as primeiras,
           round((percentile_cont(0.5) within group (order by x.min_resp))::numeric, 1) as tmr_mediana,
           round((percentile_cont(0.9) within group (order by x.min_resp))::numeric, 1) as tmr_p90,
           round((percentile_cont(0.5) within group (order by x.min_util))::numeric, 1) as tmr_util_mediana,
           count(*) filter (where x.min_util <= c.meta_resposta_min) as dentro_meta
      from rp x where x.periodo = 'atual' and x.resp_pessoa is not null group by 1
  ),
  a_fs as (
    select x.mark_por as chave, count(*) as fechadas_sem_resposta
      from rp x where x.periodo = 'atual' and x.desfecho = 'fechada_sem_resposta' and x.mark_por is not null group by 1
  ),
  a_hm as (
    select hm.pessoa as chave, count(*) as mensagens,
           count(*) filter (where hm.status = 'falhou') as falharam,
           count(distinct (hm.numero_id, hm.wa_id)) as conversas,
           count(distinct hm.dia) as dias_ativos,
           to_char(min((hm.ocorrido_em at time zone v_tz)::time), 'HH24:MI') as primeira_hora,
           to_char(max((hm.ocorrido_em at time zone v_tz)::time), 'HH24:MI') as ultima_hora
      from hm group by 1
  ),
  a_mk as (
    select mk.por::text as chave,
           count(*) filter (where mk.status = 'resolvido') as resolvidas,
           count(*) filter (where mk.status = 'resolvido' and mk.reabriu) as reabertas,
           count(*) filter (where mk.status = 'resolvido' and mk.madura) as resolvidas_maduras,
           count(*) filter (where mk.status = 'resolvido' and mk.madura and mk.reabriu) as reabertas_maduras
      from mk where mk.por is not null group by 1
  ),
  a_nt as (
    select n.autor::text as chave, count(*) as notas
      from public.carbo_wa_notas n
     where n.apagada_em is null and n.criado_em >= v_de and n.criado_em < v_fim
       and (v_pessoa is null or n.autor::text = v_pessoa)
       and (n.numero_id = any (v_numeros))
     group by 1
  ),
  a_ea as (
    select a.responsavel::text as chave, count(*) as em_atendimento_agora
      from public.carbo_wa_atendimento a
     where a.status = 'em_atendimento' and a.responsavel is not null
       and (a.numero_id = any (v_numeros))
     group by 1
  ),
  atendentes as (
    select pe.chave, pe.nome,
           coalesce(ar.respondidas, 0) as respondidas, coalesce(ar.primeiras, 0) as primeiras,
           ar.tmr_mediana, ar.tmr_p90, ar.tmr_util_mediana, coalesce(ar.dentro_meta, 0) as dentro_meta,
           coalesce(ah.mensagens, 0) as mensagens, coalesce(ah.falharam, 0) as falharam,
           coalesce(ah.conversas, 0) as conversas, coalesce(ah.dias_ativos, 0) as dias_ativos,
           coalesce(am.resolvidas, 0) as resolvidas, coalesce(am.reabertas, 0) as reabertas,
           coalesce(am.resolvidas_maduras, 0) as resolvidas_maduras, coalesce(am.reabertas_maduras, 0) as reabertas_maduras,
           coalesce(af.fechadas_sem_resposta, 0) as fechadas_sem_resposta,
           coalesce(an.notas, 0) as notas,
           coalesce(ae.em_atendimento_agora, 0) as em_atendimento_agora,
           -- ⚠️ Comparação por uuid (usa o índice por autor); chave "nome:" é
           -- mensagem antiga sem id, e para ela não há como saber.
           case when pe.chave !~ '^nome:' then
             (select max(m.ocorrido_em) from public.carbo_wa_mensagens m
               where m.enviado_por = pe.chave::uuid and m.direcao = 'saida') end as ultima_resposta_em,
           ah.primeira_hora, ah.ultima_hora
      from pes pe
      left join a_rp ar on ar.chave = pe.chave
      left join a_fs af on af.chave = pe.chave
      left join a_hm ah on ah.chave = pe.chave
      left join a_mk am on am.chave = pe.chave
      left join a_nt an on an.chave = pe.chave
      left join a_ea ae on ae.chave = pe.chave
  ),
  fila as (
    select r.*,
           extract(epoch from now() - coalesce(r.inicio_pede, r.inicio)) / 60.0 as espera_min,
           r.ultimo_cliente_em + interval '24 hours' as janela_ate
      from r
     where r.desfecho = 'aguardando'
  ),
  perdidas_rec as (
    select r.* from r
     where r.desfecho = 'perdida' and r.ultimo_cliente_em >= now() - interval '7 days'
       -- ⚠️ Quem voltou a escrever e FOI respondido depois já não é trabalho.
       and not r.respondida_depois
  ),
  ctt as (
    select distinct on (ct.numero_id, ct.wa_id) ct.numero_id, ct.wa_id, ct.nome
      from public.carbo_wa_contatos ct
     order by ct.numero_id, ct.wa_id
  )
  select jsonb_build_object(
    'gerado_em', now(), 'modo', 'celula', 'pessoa', v_pessoa, 'gestor', v_gestor, 'equipe', case when v_gestor then coalesce((select jsonb_agg(jsonb_build_object('id', m.user_id, 'nome', pr.full_name) order by pr.full_name) from public.carbo_atend_membros m join public.profiles pr on pr.id = m.user_id where m.ativo and m.papel = 'atendente'), '[]'::jsonb) else '[]'::jsonb end,
    'periodo', jsonb_build_object('de', p_de, 'ate', p_ate, 'ant_de', v_ant_de, 'ant_ate', p_de - 1, 'dias', v_dias),
    'config', jsonb_build_object(
       'hora_inicio', to_char(c.hora_inicio, 'HH24:MI'), 'hora_fim', to_char(c.hora_fim, 'HH24:MI'),
       'dias', to_jsonb(c.dias), 'meta_resposta_min', c.meta_resposta_min,
       'meta_sla_pct', c.meta_sla_pct, 'meta_taxa_resposta_pct', c.meta_taxa_resposta_pct),
    'numeros', coalesce((select jsonb_agg(jsonb_build_object(
         'id', n.phone_number_id, 'rotulo', n.rotulo, 'funcao', n.funcao, 'cor', n.cor,
         'ativo', n.ativo, 'exibicao', n.numero_exibicao) order by n.ordem)
       from public.carbo_wa_numeros n where n.atendimento), '[]'::jsonb),
    'kpis', coalesce((select jsonb_object_agg(k.periodo, to_jsonb(k) - 'periodo'
                                || coalesce((select to_jsonb(x) - 'periodo' from kpi_nao x where x.periodo = k.periodo), '{}'::jsonb)
                                || coalesce((select to_jsonb(x) - 'periodo' from kpi_ep  x where x.periodo = k.periodo), '{}'::jsonb))
                       from kpi k), '{}'::jsonb),
    'atividade', (select to_jsonb(a) from kpi_hm a) || (select to_jsonb(b) from kpi_mk b),
    'diario', coalesce((select jsonb_agg(d order by d.dia) from (
         select g.dia::date as dia,
                count(p.*) as pedem,
                count(p.*) filter (where p.desfecho <> 'aguardando') as pedem_encerradas,
                count(p.*) filter (where p.desfecho <> 'aguardando' or p.espera_util > c.meta_resposta_min) as sla_base,
                count(p.*) filter (where p.desfecho = 'respondida') as respondidas,
                count(p.*) filter (where p.desfecho = 'perdida') as perdidas,
                count(p.*) filter (where p.desfecho = 'fechada_sem_resposta') as fechadas_sem_resposta,
                count(p.*) filter (where p.desfecho = 'aguardando') as aguardando,
                count(p.*) filter (where p.min_util <= c.meta_resposta_min) as dentro_meta,
                round((percentile_cont(0.5) within group (order by p.min_resp))::numeric, 1) as tmr_mediana,
                round((percentile_cont(0.5) within group (order by p.min_util))::numeric, 1) as tmr_util_mediana,
                (select count(*) from r x where x.periodo = 'atual' and not x.pede and x.dia = g.dia::date) as nao_pedem,
                (select count(*) from hm where hm.dia = g.dia::date) as mensagens
           from generate_series(p_de, p_ate, interval '1 day') g(dia)
           left join rp p on p.periodo = 'atual' and p.dia = g.dia::date
          group by g.dia) d), '[]'::jsonb),
    'faixas', coalesce((select jsonb_agg(f order by f.ordem) from (
         select x.ordem, x.faixa, count(p.*) as n
           from (values (1, 'ate_5'), (2, 'ate_15'), (3, 'ate_60'), (4, 'ate_4h'), (5, 'ate_24h'), (6, 'mais_24h'),
                        (7, 'fechada_sem_resposta'), (8, 'perdida'), (9, 'aguardando')) x(ordem, faixa)
           left join rp p on p.periodo = 'atual' and x.faixa = case
               when p.desfecho <> 'respondida' then p.desfecho
               when p.min_util <= 5    then 'ate_5'
               when p.min_util <= 15   then 'ate_15'
               when p.min_util <= 60   then 'ate_60'
               when p.min_util <= 240  then 'ate_4h'
               when p.min_util <= 1440 then 'ate_24h'
               else 'mais_24h' end
          group by x.ordem, x.faixa) f), '[]'::jsonb),
    'faixas_corrido', coalesce((select jsonb_agg(f order by f.ordem) from (
         select x.ordem, x.faixa, count(p.*) as n
           from (values (1, 'ate_5'), (2, 'ate_15'), (3, 'ate_60'), (4, 'ate_4h'), (5, 'ate_24h'), (6, 'mais_24h'),
                        (7, 'fechada_sem_resposta'), (8, 'perdida'), (9, 'aguardando')) x(ordem, faixa)
           left join rp p on p.periodo = 'atual' and x.faixa = case
               when p.desfecho <> 'respondida' then p.desfecho
               when p.min_resp <= 5    then 'ate_5'
               when p.min_resp <= 15   then 'ate_15'
               when p.min_resp <= 60   then 'ate_60'
               when p.min_resp <= 240  then 'ate_4h'
               when p.min_resp <= 1440 then 'ate_24h'
               else 'mais_24h' end
          group by x.ordem, x.faixa) f), '[]'::jsonb),
    'heatmap', coalesce((select jsonb_agg(h) from (
         select coalesce(a.dow, b.dow) as dow, coalesce(a.hora, b.hora) as hora,
                coalesce(a.pedem, 0) as pedem, coalesce(a.respondidas, 0) as respondidas,
                coalesce(a.sem_resposta, 0) as sem_resposta, a.tmr_mediana,
                coalesce(b.mensagens, 0) as mensagens
           from (select p.dow, p.hora, count(*) as pedem,
                        count(*) filter (where p.desfecho = 'respondida') as respondidas,
                        count(*) filter (where p.desfecho in ('perdida', 'fechada_sem_resposta')) as sem_resposta,
                        round((percentile_cont(0.5) within group (order by p.min_resp))::numeric, 1) as tmr_mediana
                   from rp p where p.periodo = 'atual' group by 1, 2) a
           full join (select hm.dow, hm.hora, count(*) as mensagens from hm group by 1, 2) b
             on a.dow = b.dow and a.hora = b.hora) h), '[]'::jsonb),
    'por_numero', coalesce((select jsonb_agg(x order by x.pedem desc) from (
         select p.numero_id, n.rotulo, n.cor,
                count(*) as pedem,
                count(*) filter (where p.desfecho <> 'aguardando') as pedem_encerradas,
                count(*) filter (where p.desfecho <> 'aguardando' or p.espera_util > c.meta_resposta_min) as sla_base,
                count(*) filter (where p.desfecho = 'respondida') as respondidas,
                count(*) filter (where p.desfecho = 'perdida') as perdidas,
                count(*) filter (where p.desfecho = 'fechada_sem_resposta') as fechadas_sem_resposta,
                count(*) filter (where p.desfecho = 'aguardando') as aguardando,
                count(*) filter (where p.min_util <= c.meta_resposta_min) as dentro_meta,
                round((percentile_cont(0.5) within group (order by p.min_resp))::numeric, 1) as tmr_mediana,
                round((percentile_cont(0.5) within group (order by p.min_util))::numeric, 1) as tmr_util_mediana,
                (select max(m.ocorrido_em) from public.carbo_wa_mensagens m
                  where m.numero_id = p.numero_id and m.direcao = 'saida' and m.enviado_por is not null) as ultima_resposta_em
           from rp p left join public.carbo_wa_numeros n on n.phone_number_id = p.numero_id
          where p.periodo = 'atual'
          group by p.numero_id, n.rotulo, n.cor) x), '[]'::jsonb),
    'temas', coalesce((select jsonb_agg(x order by x.pedem desc) from (
         select p.tema, count(*) as pedem,
                count(*) filter (where p.desfecho <> 'aguardando') as pedem_encerradas,
                count(*) filter (where p.desfecho = 'respondida') as respondidas,
                count(*) filter (where p.desfecho in ('perdida', 'fechada_sem_resposta')) as sem_resposta,
                round((percentile_cont(0.5) within group (order by p.min_resp))::numeric, 1) as tmr_mediana
           from rp p where p.periodo = 'atual' group by p.tema) x), '[]'::jsonb),
    'etiquetas', coalesce((select jsonb_agg(x order by x.n desc) from (
         select t.nome, t.cor, count(*) as n
           from public.carbo_wa_conversa_tag ct
           join public.carbo_wa_tags t on t.id = ct.tag_id
          where ct.criado_em >= v_de and ct.criado_em < v_fim
            and (ct.numero_id = any (v_numeros))
          group by t.nome, t.cor) x), '[]'::jsonb),
    'atendentes', coalesce((select jsonb_agg(to_jsonb(a) order by a.respondidas desc, a.mensagens desc, a.nome) from atendentes a), '[]'::jsonb),
    'atendentes_diario', coalesce((select jsonb_agg(x) from (
         select hm.pessoa as chave, hm.dia, count(*) as mensagens,
                count(distinct (hm.numero_id, hm.wa_id)) as conversas
           from hm group by hm.pessoa, hm.dia) x), '[]'::jsonb),
    'agora', jsonb_build_object(
       'esperando', (select count(*) from fila),
       'janela_ate_2h', (select count(*) from fila where janela_ate <= now() + interval '2 hours'),
       'janela_ate_6h', (select count(*) from fila where janela_ate <= now() + interval '6 hours'),
       'com_risco', (select count(*) from fila where risco),
       'mais_antiga_min', (select round(max(espera_min)::numeric, 0) from fila),
       'perdidas_7d', (select count(*) from perdidas_rec),
       'aguardando_cliente', (select count(*) from public.carbo_wa_atendimento a
                               where a.status = 'aguardando' and (v_pessoa is null or a.responsavel::text = v_pessoa) and (a.numero_id = any (v_numeros))),
       'em_atendimento', (select count(*) from public.carbo_wa_atendimento a
                           where a.status = 'em_atendimento' and (v_pessoa is null or a.responsavel::text = v_pessoa) and (a.numero_id = any (v_numeros)))),
    'fila', coalesce((select jsonb_agg(jsonb_build_object(
         'numero_id', f.numero_id, 'wa_id', f.wa_id, 'nome', ctt.nome,
         'desde', coalesce(f.inicio_pede, f.inicio), 'ultima_em', f.ultimo_cliente_em,
         'espera_min', round(f.espera_min::numeric, 0), 'janela_ate', f.janela_ate,
         'texto', left(coalesce(f.ultimo_texto, ''), 300), 'tipo', f.ultimo_tipo, 'n_msgs', f.n_pede,
         'tema', f.tema, 'risco', f.risco,
         'status', a.status, 'responsavel_nome', a.responsavel_nome)
         order by f.risco desc, f.janela_ate)
       from fila f
       left join ctt on ctt.numero_id = f.numero_id and ctt.wa_id = f.wa_id
       left join public.carbo_wa_atendimento a on a.numero_id = f.numero_id and a.wa_id = f.wa_id), '[]'::jsonb),
    'perdidas_recentes', coalesce((select jsonb_agg(x order by x.risco desc, x.ultima_em desc) from (
         select q.numero_id, q.wa_id, ctt.nome, coalesce(q.inicio_pede, q.inicio) as desde,
                q.ultimo_cliente_em as ultima_em, left(coalesce(q.ultimo_texto, ''), 300) as texto,
                q.ultimo_tipo as tipo, q.tema, q.risco, q.n_pede as n_msgs
           from perdidas_rec q
           left join ctt on ctt.numero_id = q.numero_id and ctt.wa_id = q.wa_id
          order by q.risco desc, q.ultimo_cliente_em desc
          limit 300) x), '[]'::jsonb),
    'fechadas_sem_resposta', coalesce((select jsonb_agg(x order by x.risco desc, x.fechada_em desc) from (
         select q.numero_id, q.wa_id, ctt.nome, coalesce(q.inicio_pede, q.inicio) as desde,
                left(coalesce(q.textos, q.ultimo_texto, ''), 300) as texto, q.ultimo_tipo as tipo,
                q.tema, q.risco, q.mark_em as fechada_em, q.mark_status as como,
                q.mark_por as por, q.mark_por_nome as por_nome
           from rp q
           left join ctt on ctt.numero_id = q.numero_id and ctt.wa_id = q.wa_id
          where q.periodo = 'atual' and q.desfecho = 'fechada_sem_resposta'
          order by q.risco desc, q.mark_em desc
          limit 300) x), '[]'::jsonb),
    'historico_desde', (select min(h.em) from public.carbo_wa_atendimento_hist h where h.origem = 'tela')
  ) into v_out;

  return v_out;
end $function$

$celula$;

  execute 'revoke execute on function public.carbo_atendimento_painel_celula(date, date, text, text) from anon, public';
  execute 'grant execute on function public.carbo_atendimento_painel_celula(date, date, text, text) to authenticated';
  execute $c$comment on function public.carbo_atendimento_painel_celula(date, date, text, text) is
    'Painel da célula (20261230, texto fixo): o painel do atendimento só com os números de atendimento e por atendente (o dono da rodada). A regra das rodadas mora em carbo_atendimento_rodadas.'$c$;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261230000000', 'carbo_atendimento_painel_celula', true, 'criada pelo texto fixo');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261230000000', 'carbo_atendimento_painel_celula', false, sqlerrm);
end $fixa$;

notify pgrst, 'reload schema';
