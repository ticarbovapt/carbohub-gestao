-- ═══════════════════════════════════════════════════════════════════════════
-- Admin → Atendimento → Ao vivo: a PRODUÇÃO DO DIA por pessoa (21/12/2026)
--
-- Pedido do dono do processo: ver no Admin quantas mensagens cada atendente
-- envia no dia (hoje só existia no Resumo das Conversas, número a número, e no
-- Admin o menor grão era a semana).
--
-- `carbo_atend_producao(p_de, p_ate)` (jsonb, guarda de gestão). Decisões:
--
-- 1. AS CONTAS SÃO AS DO RESUMO DAS CONVERSAS (`carbo_atendimento_painel`,
--    20261148): mesma base (`carbo_atendimento_rodadas`, com a MESMA janela de
--    contexto), mesmas regras —
--      respondidas  rodada que pede, respondida, creditada a quem respondeu;
--                   entra no dia em que a rodada COMEÇOU
--      enviadas     toda mensagem de saída com autor (texto, mídia, modelo
--                   com autor), no dia do envio; as que falharam vêm à parte
--      conversas    clientes distintos a quem a pessoa escreveu
--      resolvidas   marcas "resolvido" feitas pela pessoa (eventos)
--      tempo        mediana em horário de atendimento das respondidas
--    ⚠️ Mudou a regra lá, mude aqui: as duas telas são comparadas lado a lado.
--
-- 2. É POR PESSOA, EM TODOS OS NÚMEROS, com o recorte por número ao lado. O
--    Painel da célula conta só os números da célula; aqui a pergunta é "o que
--    a pessoa fez hoje", e o trabalho feito no número dos disparos existe
--    (medido em 21/12: a maior parte do dia). `numeros[].celula` diz o que é
--    da célula; a tela mostra quanto foi fora.
--
-- 3. Aparece QUEM FEZ ALGO, da equipe ou não (o gestor que respondeu aparece
--    pelo nome), mais os membros ativos sem atividade (zero é informação).
--
-- 4. Marketplace: respostas que SAÍRAM pelo sistema (`carbo_atend_mkt_respostas`,
--    a régua do placar da célula), à parte — não se somam a "enviadas".
--
-- Só LÊ. Não toca em função nem tabela existente.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_atend_producao(p_de date, p_ate date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz    constant text := 'America/Sao_Paulo';
  v_dias  int;
  v_de    timestamptz;
  v_fim   timestamptz;
  v_ini   timestamptz;
  c       public.carbo_atendimento_config%rowtype;
  v_out   jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  if p_de is null or p_ate is null or p_ate < p_de then
    raise exception 'Período inválido.' using errcode = '22023';
  end if;
  v_dias := (p_ate - p_de) + 1;
  if v_dias > 31 then
    raise exception 'Período longo demais (máximo 31 dias).' using errcode = '22023';
  end if;
  v_de  := p_de::timestamp at time zone v_tz;
  v_fim := (p_ate + 1)::timestamp at time zone v_tz;
  -- ⚠️ A MESMA janela de contexto do `carbo_atendimento_painel` (período
  -- anterior + 7 dias): com outra janela as rodadas do começo mudam e o número
  -- deixa de bater com o Resumo das Conversas.
  v_ini := (p_de - v_dias)::timestamp at time zone v_tz;

  select * into c from public.carbo_atendimento_config where id;
  if not found then
    c.hora_inicio := '08:00'; c.hora_fim := '18:00'; c.dias := '{1,2,3,4,5}';
    c.meta_resposta_min := 15;
  end if;

  with
  r0 as (
    select * from public.carbo_atendimento_rodadas(v_ini - interval '7 days', null)
  ),
  rp as (
    select r0.numero_id, r0.wa_id, r0.resp_pessoa, r0.resp_nome, r0.desfecho,
           case when r0.respondido_em is not null then
             extract(epoch from r0.respondido_em - coalesce(r0.inicio_pede, r0.inicio)) / 60.0 end as min_resp,
           case when r0.respondido_em is not null then
             public.carbo_minutos_uteis(coalesce(r0.inicio_pede, r0.inicio), r0.respondido_em,
                                        c.hora_inicio, c.hora_fim, c.dias) end as min_util
      from r0
     where r0.pede and r0.inicio >= v_de and r0.inicio < v_fim
  ),
  hm as (
    select m.numero_id, m.wa_id, m.status,
           coalesce(m.enviado_por::text, 'nome:' || m.enviado_por_nome) as pessoa,
           coalesce(pr.full_name, m.enviado_por_nome) as pessoa_nome,
           (m.ocorrido_em at time zone v_tz)::time as hora_do_dia,
           extract(hour from m.ocorrido_em at time zone v_tz)::int as hora
      from public.carbo_wa_mensagens m
      left join public.profiles pr on pr.id = m.enviado_por
     where m.direcao = 'saida' and (m.enviado_por is not null or m.enviado_por_nome is not null)
       and m.ocorrido_em >= v_de and m.ocorrido_em < v_fim
  ),
  mk as (
    select h.numero_id, h.por::text as pessoa, coalesce(h.por_nome, pr.full_name) as pessoa_nome
      from public.carbo_wa_atendimento_hist h
      left join public.profiles pr on pr.id = h.por
     where h.origem = 'tela' and h.marca and h.status = 'resolvido' and h.por is not null
       and h.em >= v_de and h.em < v_fim
  ),
  mkt as (
    select x.por::text as pessoa,
           count(*) filter (where x.canal like 'ml\_%') as mkt_ml,
           count(*) filter (where x.canal like 'shopee\_%') as mkt_shopee
      from public.carbo_atend_mkt_respostas(v_de, v_fim) x
     where x.por is not null
     group by 1
  ),
  -- por pessoa
  a_rp as (
    select x.resp_pessoa as chave, max(x.resp_nome) as nome,
           count(*) as respondidas,
           count(*) filter (where x.min_util <= c.meta_resposta_min) as dentro_meta,
           round((percentile_cont(0.5) within group (order by x.min_resp))::numeric, 1) as tmr_mediana,
           round((percentile_cont(0.5) within group (order by x.min_util))::numeric, 1) as tmr_util_mediana
      from rp x
     -- ⚠️ como no painel: toda rodada do período COM quem respondeu (sem olhar o desfecho)
     where x.resp_pessoa is not null
     group by 1
  ),
  a_hm as (
    select hm.pessoa as chave, max(hm.pessoa_nome) as nome,
           count(*) as mensagens,
           count(*) filter (where coalesce(hm.status, '') = 'falhou') as falharam,
           count(distinct (hm.numero_id, hm.wa_id)) as conversas,
           to_char(min(hm.hora_do_dia), 'HH24:MI') as primeira_hora,
           to_char(max(hm.hora_do_dia), 'HH24:MI') as ultima_hora
      from hm group by 1
  ),
  a_hora as (
    select h.pessoa as chave, jsonb_object_agg(h.hora::text, h.n) as por_hora
      from (select pessoa, hora, count(*) as n from hm group by 1, 2) h
     group by 1
  ),
  a_mk as (
    select mk.pessoa as chave, max(mk.pessoa_nome) as nome, count(*) as resolvidas
      from mk group by 1
  ),
  -- por pessoa × número (o recorte "na célula / fora")
  pn as (
    select chave, numero_id, sum(mensagens) as mensagens, sum(conversas) as conversas,
           sum(respondidas) as respondidas, sum(resolvidas) as resolvidas
      from (
        select hm.pessoa as chave, hm.numero_id, count(*) as mensagens,
               count(distinct hm.wa_id) as conversas, 0::bigint as respondidas, 0::bigint as resolvidas
          from hm group by 1, 2
        union all
        select x.resp_pessoa, x.numero_id, 0, 0, count(*), 0
          from rp x where x.resp_pessoa is not null group by 1, 2
        union all
        select mk.pessoa, mk.numero_id, 0, 0, 0, count(*) from mk group by 1, 2
      ) u
     group by 1, 2
  ),
  a_pn as (
    select pn.chave,
           jsonb_agg(jsonb_build_object(
             'numero_id', pn.numero_id, 'mensagens', pn.mensagens, 'conversas', pn.conversas,
             'respondidas', pn.respondidas, 'resolvidas', pn.resolvidas)
             order by pn.mensagens desc, pn.numero_id) as por_numero
      from pn group by 1
  ),
  chaves as (
    select chave from a_rp
    union select chave from a_hm
    union select chave from a_mk
    union select pessoa from mkt
    -- membro ativo sem atividade também aparece: zero é informação
    union select m.user_id::text from public.carbo_atend_membros m where m.ativo
  ),
  pessoas as (
    select k.chave,
           coalesce(pr.full_name, ah.nome, ar.nome, am.nome,
                    case when k.chave ~ '^nome:' then substr(k.chave, 6) end) as nome,
           pr.avatar_url,
           mb.papel,
           coalesce(mb.ativo, false) as na_equipe,
           coalesce(ar.respondidas, 0) as respondidas,
           coalesce(ar.dentro_meta, 0) as dentro_meta,
           ar.tmr_mediana, ar.tmr_util_mediana,
           coalesce(ah.mensagens, 0) as mensagens,
           coalesce(ah.falharam, 0) as falharam,
           coalesce(ah.conversas, 0) as conversas,
           ah.primeira_hora, ah.ultima_hora,
           coalesce(am.resolvidas, 0) as resolvidas,
           coalesce(mt.mkt_ml, 0) as mkt_ml,
           coalesce(mt.mkt_shopee, 0) as mkt_shopee,
           coalesce(ho.por_hora, '{}'::jsonb) as por_hora,
           coalesce(ap.por_numero, '[]'::jsonb) as por_numero
      from chaves k
      left join public.profiles pr on k.chave !~ '^nome:' and pr.id::text = k.chave
      left join public.carbo_atend_membros mb on mb.user_id::text = k.chave
      left join a_rp ar on ar.chave = k.chave
      left join a_hm ah on ah.chave = k.chave
      left join a_mk am on am.chave = k.chave
      left join mkt  mt on mt.pessoa = k.chave
      left join a_hora ho on ho.chave = k.chave
      left join a_pn ap on ap.chave = k.chave
     where k.chave is not null
  ),
  -- o dia por número: quanto pediu resposta, quanto foi respondido, quanto espera
  nums as (
    select n.phone_number_id as id, n.rotulo, coalesce(n.atendimento, false) as celula, n.ordem,
           coalesce(q.pedem, 0) as pedem, coalesce(q.respondidas, 0) as respondidas,
           coalesce(q.aguardando, 0) as aguardando,
           coalesce(e.mensagens, 0) as mensagens
      from public.carbo_wa_numeros n
      left join (select x.numero_id, count(*) as pedem,
                        count(*) filter (where x.desfecho = 'respondida') as respondidas,
                        count(*) filter (where x.desfecho = 'aguardando') as aguardando
                   from rp x group by 1) q on q.numero_id = n.phone_number_id
      left join (select hm.numero_id, count(*) as mensagens from hm group by 1) e
             on e.numero_id = n.phone_number_id
     where n.ativo or q.pedem > 0 or e.mensagens > 0
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'de', p_de, 'ate', p_ate,
    'config', jsonb_build_object('meta_resposta_min', c.meta_resposta_min,
                                 'hora_inicio', to_char(c.hora_inicio, 'HH24:MI'),
                                 'hora_fim', to_char(c.hora_fim, 'HH24:MI')),
    'numeros', coalesce((select jsonb_agg(jsonb_build_object(
                   'id', n.id, 'rotulo', n.rotulo, 'celula', n.celula,
                   'pedem', n.pedem, 'respondidas', n.respondidas, 'aguardando', n.aguardando,
                   'mensagens', n.mensagens) order by n.ordem, n.rotulo) from nums n), '[]'::jsonb),
    'pessoas', coalesce((select jsonb_agg(jsonb_build_object(
                   'chave', p.chave, 'nome', p.nome, 'avatar_url', p.avatar_url,
                   'papel', p.papel, 'na_equipe', p.na_equipe,
                   'respondidas', p.respondidas, 'dentro_meta', p.dentro_meta,
                   'tmr_mediana', p.tmr_mediana, 'tmr_util_mediana', p.tmr_util_mediana,
                   'mensagens', p.mensagens, 'falharam', p.falharam, 'conversas', p.conversas,
                   'primeira_hora', p.primeira_hora, 'ultima_hora', p.ultima_hora,
                   'resolvidas', p.resolvidas, 'mkt_ml', p.mkt_ml, 'mkt_shopee', p.mkt_shopee,
                   'por_hora', p.por_hora, 'por_numero', p.por_numero)
                   order by p.na_equipe desc, p.mensagens desc, p.respondidas desc, p.nome)
                  from pessoas p), '[]'::jsonb)
  ) into v_out;

  return v_out;
end $$;

revoke execute on function public.carbo_atend_producao(date, date) from anon, public;
grant execute on function public.carbo_atend_producao(date, date) to authenticated, service_role;

comment on function public.carbo_atend_producao(date, date) is
  'Admin → Atendimento → Ao vivo: produção do dia por pessoa (respondidas, enviadas, conversas, resolvidas, tempo), em todos os números, com o recorte por número. As contas são as do carbo_atendimento_painel (Resumo das Conversas): mudou lá, mude aqui.';
