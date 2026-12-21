-- ═══════════════════════════════════════════════════════════════════════════
-- Produção por pessoa: a resposta conta no dia em que foi DADA, e o Resumo das
-- Conversas lê a MESMA conta (21/12/2026)
--
-- Revisão das telas do gestor, item 5: na mesma linha "Respondidas" entrava
-- pelo dia em que o CLIENTE escreveu e "Enviadas" pelo dia do envio. A mensagem
-- das 20h respondida às 8h do dia seguinte somava "enviada" de hoje e
-- "respondida" de ontem. Para "o que a pessoa fez no dia" a data certa é a da
-- RESPOSTA.
--
--   carbo_atend_producao_base(de, ate, numero)   a conta (interna)
--   carbo_atend_producao(de, ate)                Admin → Ao vivo (gestão), todos os números
--   carbo_atendimento_producao(de, ate, numero)  Atendimento → Resumo das Conversas,
--                                                tabela "Por atendente" (quem tem o app)
--
-- ⚠️ O `carbo_atendimento_painel` NÃO muda: os cartões "No período" (pediram ·
--    respondidas · sem resposta) continuam sendo a PROCURA do período — o que
--    aconteceu com quem escreveu naqueles dias. São duas perguntas:
--      procura   quem escreveu no dia foi respondido?      (painel, por número)
--      produção  o que cada pessoa respondeu no dia?        (esta função)
--    Por isso a soma da tabela pode diferir do cartão "Respondidas".
-- ⚠️ `numeros[]` desta função continua sendo a PROCURA do dia por número.
--
-- E o 1:1: "Dentro da meta" dividia pelas respondidas COM o marketplace (que
-- não tem meta de tempo); `carbo_atend_fb_numeros` passa a devolver também
-- `respondidas_whatsapp` (troca no texto vivo; não bateu ⇒ avisa e segue).
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_atend_producao_base(p_de date, p_ate date, p_numero text)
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
    select * from public.carbo_atendimento_rodadas(v_ini - interval '7 days', p_numero)
  ),
  -- A PROCURA do período: quem escreveu pedindo resposta nesses dias (por número).
  rd as (
    select r0.numero_id, r0.desfecho
      from r0
     where r0.pede and r0.inicio >= v_de and r0.inicio < v_fim
  ),
  -- A PRODUÇÃO do período: as respostas DADAS nesses dias, qualquer que seja o
  -- dia em que o cliente escreveu (a mensagem da noite respondida de manhã é
  -- trabalho da manhã). ⚠️ É aqui que esta conta difere do painel, que credita
  -- a resposta ao dia do CLIENTE.
  rp as (
    select r0.numero_id, r0.wa_id, r0.resp_pessoa, r0.resp_nome,
           extract(epoch from r0.respondido_em - coalesce(r0.inicio_pede, r0.inicio)) / 60.0 as min_resp,
           public.carbo_minutos_uteis(coalesce(r0.inicio_pede, r0.inicio), r0.respondido_em,
                                      c.hora_inicio, c.hora_fim, c.dias) as min_util
      from r0
     where r0.pede and r0.resp_pessoa is not null
       and r0.respondido_em >= v_de and r0.respondido_em < v_fim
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
       and (p_numero is null or m.numero_id = p_numero)
  ),
  mk as (
    select h.numero_id, h.por::text as pessoa, coalesce(h.por_nome, pr.full_name) as pessoa_nome
      from public.carbo_wa_atendimento_hist h
      left join public.profiles pr on pr.id = h.por
     where h.origem = 'tela' and h.marca and h.status = 'resolvido' and h.por is not null
       and h.em >= v_de and h.em < v_fim
       and (p_numero is null or h.numero_id = p_numero)
  ),
  mkt as (
    select x.por::text as pessoa,
           count(*) filter (where x.canal like 'ml\_%') as mkt_ml,
           count(*) filter (where x.canal like 'shopee\_%') as mkt_shopee
      from public.carbo_atend_mkt_respostas(v_de, v_fim) x
     -- marketplace não é um número de WhatsApp: no recorte por número fica de fora
     where x.por is not null and p_numero is null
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
          from rp x group by 1, 2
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
                   from rd x group by 1) q on q.numero_id = n.phone_number_id
      left join (select hm.numero_id, count(*) as mensagens from hm group by 1) e
             on e.numero_id = n.phone_number_id
     where (p_numero is null or n.phone_number_id = p_numero)
       and (n.ativo or q.pedem > 0 or e.mensagens > 0)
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


revoke execute on function public.carbo_atend_producao_base(date, date, text) from anon, public, authenticated;
grant execute on function public.carbo_atend_producao_base(date, date, text) to service_role;

-- Admin → Atendimento → Ao vivo: todos os números, só a gestão da célula.
create or replace function public.carbo_atend_producao(p_de date, p_ate date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.carbo_atend_exige_gestao();
  return public.carbo_atend_producao_base(p_de, p_ate, null);
end $$;
revoke execute on function public.carbo_atend_producao(date, date) from anon, public;
grant execute on function public.carbo_atend_producao(date, date) to authenticated, service_role;

-- Atendimento → Resumo das Conversas: o número aberto, quem tem o app (a mesma
-- porta do Painel do atendimento desde 16/11/2026).
create or replace function public.carbo_atendimento_producao(p_de date, p_ate date, p_numero text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.carbo_atendimento_painel_pode(), false) then
    raise exception 'Somente quem tem o Carbo Atendimento vê a produção.' using errcode = '42501';
  end if;
  return public.carbo_atend_producao_base(p_de, p_ate, p_numero);
end $$;
revoke execute on function public.carbo_atendimento_producao(date, date, text) from anon, public;
grant execute on function public.carbo_atendimento_producao(date, date, text) to authenticated, service_role;

-- ── 1:1: as respondidas do WhatsApp à parte (o divisor do "Dentro da meta") ──
do $fb$
declare
  v_def text;
  v_novo text;
  v_n int;
begin
  begin
    v_def := pg_get_functiondef('public.carbo_atend_fb_numeros(uuid)'::regprocedure);
    if v_def ~ 'respondidas_whatsapp' then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261287000000', 'carbo_atend_fb_numeros', true, 'já devolvia respondidas_whatsapp');
    else
      select count(*) into v_n from regexp_matches(v_def, $p$'dentro_meta',\s*coalesce\(\(l ->> 'dentro_meta'\)::int, 0\),$p$, 'g');
      if v_n <> 1 then
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261287000000', 'carbo_atend_fb_numeros', false,
                v_n || ' ocorrências da linha dentro_meta (esperado 1): o 1:1 segue dividindo com o marketplace');
      else
        v_novo := regexp_replace(v_def,
          $p$('dentro_meta',\s*coalesce\(\(l ->> 'dentro_meta'\)::int, 0\),)$p$,
          $r$'respondidas_whatsapp', coalesce((l ->> 'respondidas')::int, 0),
             \1$r$);
        execute v_novo;
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261287000000', 'carbo_atend_fb_numeros', true, 'respondidas_whatsapp acrescentada');
      end if;
    end if;
  exception when others then
    begin
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261287000000', 'carbo_atend_fb_numeros', false, sqlerrm);
    exception when others then null;
    end;
  end;
end $fb$;
