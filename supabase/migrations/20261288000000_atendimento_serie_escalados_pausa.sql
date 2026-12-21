-- ═══════════════════════════════════════════════════════════════════════════
-- Ferramentas do gestor, o que os sistemas consolidados têm e faltava
-- (21/12/2026, revisão das telas, item 7 — "faz o recomendado"):
--
-- 1. A EVOLUÇÃO do "esperando". O Ao vivo é uma foto; não havia série.
--      carbo_atend_esperando_hist           uma foto por hora (cron `carbo-atend-esperando-foto-1h`, :43)
--      carbo_atend_esperando_fotografar()   tira a foto, com a régua do Ao vivo (`carbo_atend_esperando`)
--      carbo_atend_esperando_serie(dias)    por dia: como fechou o horário de atendimento e o pico
--    ⚠️ A série começa quando a migração entra: não há passado para reconstruir.
--
-- 2. Os NÚMEROS DOS ESCALADOS: `carbo_atend_escalados_numeros(de, ate)` —
--    quantos, resolvidos, tempo até o gestor resolver, quem escalou, de onde.
--
-- 3. O TEMPO EM PAUSA na Produção (`pausa_min` por pessoa), do histórico da
--    Equipe (pausado/retomado), contado só no horário de atendimento.
--    ⚠️ Tempo ONLINE não existe: o sistema não registra presença. O que há é a
--    primeira e a última mensagem do dia e a faixa por hora.
--
-- Só acrescenta. Não muda função nem tabela que outra tela lê.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. A série do "esperando" ───────────────────────────────────────────────
create table if not exists public.carbo_atend_esperando_hist (
  em               timestamptz primary key default date_trunc('minute', now()),
  esperando        int not null,
  acima            int not null,
  sem_dono         int not null,
  risco            int not null,
  mais_antiga_min  int,
  whatsapp         int not null,
  marketplace      int not null,
  espera_min       int not null
);
alter table public.carbo_atend_esperando_hist enable row level security;
revoke all on public.carbo_atend_esperando_hist from anon, authenticated;

create or replace function public.carbo_atend_esperando_fotografar()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_meta int;
  v_em   timestamptz := date_trunc('minute', now());
  r      record;
begin
  select coalesce(espera_min, 60) into v_meta from public.carbo_atend_alerta_config where id;
  v_meta := coalesce(v_meta, 60);
  -- ⚠️ A MESMA régua do Ao vivo: escalado fica fora (está com o gestor).
  select count(*) as esperando,
         count(*) filter (where e.espera_desde < now() - make_interval(mins => v_meta)) as acima,
         count(*) filter (where e.responsavel is null) as sem_dono,
         count(*) filter (where e.risco) as risco,
         (extract(epoch from now() - min(e.espera_desde)) / 60)::int as mais_antiga_min,
         count(*) filter (where e.origem = 'whatsapp') as whatsapp,
         count(*) filter (where e.origem <> 'whatsapp') as marketplace
    into r
    from public.carbo_atend_esperando() e
   where not e.escalado;
  insert into public.carbo_atend_esperando_hist
    (em, esperando, acima, sem_dono, risco, mais_antiga_min, whatsapp, marketplace, espera_min)
  values (v_em, r.esperando, r.acima, r.sem_dono, r.risco, r.mais_antiga_min, r.whatsapp, r.marketplace, v_meta)
  on conflict (em) do nothing;
  -- faxina: a série guarda 400 dias
  delete from public.carbo_atend_esperando_hist where em < now() - interval '400 days';
  return jsonb_build_object('em', v_em, 'esperando', r.esperando, 'acima', r.acima);
end $$;
revoke execute on function public.carbo_atend_esperando_fotografar() from anon, public, authenticated;
grant execute on function public.carbo_atend_esperando_fotografar() to service_role;

-- Por dia (Brasília): como o dia FECHOU (a última foto até o fim do horário de
-- atendimento; sem foto no horário, a última do dia) e o PICO.
create or replace function public.carbo_atend_esperando_serie(p_dias int default 14)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz   constant text := 'America/Sao_Paulo';
  v_dias int := least(greatest(coalesce(p_dias, 14), 2), 120);
  v_fim  time;
  v_out  jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  select hora_fim into v_fim from public.carbo_atendimento_config where id;
  v_fim := coalesce(v_fim, '18:00'::time);
  with f as (
    select h.*, (h.em at time zone v_tz)::date as dia, (h.em at time zone v_tz)::time as hora
      from public.carbo_atend_esperando_hist h
     where h.em >= ((now() at time zone v_tz)::date - (v_dias - 1))::timestamp at time zone v_tz
  ),
  d as (
    select f.dia, count(*) as fotos, max(f.esperando) as pico, max(f.acima) as pico_acima,
           (array_agg(f.esperando order by (f.hora <= v_fim) desc, f.em desc))[1] as fechou,
           (array_agg(f.acima     order by (f.hora <= v_fim) desc, f.em desc))[1] as fechou_acima,
           (array_agg(f.sem_dono  order by (f.hora <= v_fim) desc, f.em desc))[1] as fechou_sem_dono
      from f group by f.dia
  )
  select jsonb_build_object(
    'hoje', (now() at time zone v_tz)::date,
    'hora_fim', to_char(v_fim, 'HH24:MI'),
    'dias', coalesce((select jsonb_agg(jsonb_build_object(
              'dia', d.dia, 'fotos', d.fotos, 'pico', d.pico, 'pico_acima', d.pico_acima,
              'fechou', d.fechou, 'fechou_acima', d.fechou_acima, 'fechou_sem_dono', d.fechou_sem_dono)
              order by d.dia) from d), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;
revoke execute on function public.carbo_atend_esperando_serie(int) from anon, public;
grant execute on function public.carbo_atend_esperando_serie(int) to authenticated, service_role;

-- O agendamento: de hora em hora, no minuto 43 (ímpar, fora da grade cheia). SQL puro.
do $cron$
begin
  begin
    perform cron.schedule('carbo-atend-esperando-foto-1h', '43 * * * *',
                          'select public.carbo_atend_esperando_fotografar()');
  exception when others then
    raise warning 'carbo-atend-esperando-foto-1h não agendado: %', sqlerrm;
  end;
  -- a primeira foto sai já, para a série não nascer vazia. Em bloco PRÓPRIO:
  -- se ela falhar, o agendamento acima fica.
  begin
    perform public.carbo_atend_esperando_fotografar();
  exception when others then
    raise warning 'primeira foto do esperando falhou: %', sqlerrm;
  end;
end $cron$;

-- ── 2. Os números dos escalados ─────────────────────────────────────────────
create or replace function public.carbo_atend_escalados_numeros(p_de date, p_ate date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz  constant text := 'America/Sao_Paulo';
  v_de  timestamptz;
  v_fim timestamptz;
  v_out jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  if p_de is null or p_ate is null or p_ate < p_de or (p_ate - p_de) > 400 then
    raise exception 'Período inválido.' using errcode = '22023';
  end if;
  v_de  := p_de::timestamp at time zone v_tz;
  v_fim := (p_ate + 1)::timestamp at time zone v_tz;
  with e as (
    select x.*, extract(epoch from x.fechado_em - x.escalado_em) / 3600.0 as horas
      from public.carbo_atend_escalados x
     where x.escalado_em >= v_de and x.escalado_em < v_fim
  ),
  ab as (
    select count(*) as abertos, min(x.escalado_em) as mais_antigo
      from public.carbo_atend_escalados x where x.status = 'aberto'
  )
  select jsonb_build_object(
    'de', p_de, 'ate', p_ate,
    'escalados', (select count(*) from e),
    'resolvidos', (select count(*) from e where status = 'resolvido'),
    'desfeitos', (select count(*) from e where status = 'cancelado'),
    'ainda_abertos', (select count(*) from e where status = 'aberto'),
    'horas_mediana', (select round((percentile_cont(0.5) within group (order by horas))::numeric, 1)
                        from e where status = 'resolvido' and horas is not null),
    'horas_p90', (select round((percentile_cont(0.9) within group (order by horas))::numeric, 1)
                    from e where status = 'resolvido' and horas is not null),
    'abertos_agora', (select abertos from ab),
    'mais_antigo_aberto', (select mais_antigo from ab),
    'por_pessoa', coalesce((select jsonb_agg(jsonb_build_object(
                    'user_id', q.escalado_por, 'nome', q.nome, 'escalados', q.n, 'resolvidos', q.resolvidos)
                    order by q.n desc, q.nome)
                   from (select e.escalado_por, max(pr.full_name) as nome, count(*) as n,
                                count(*) filter (where e.status = 'resolvido') as resolvidos
                           from e left join public.profiles pr on pr.id = e.escalado_por
                          group by e.escalado_por) q), '[]'::jsonb),
    'por_origem', coalesce((select jsonb_agg(jsonb_build_object('origem', q.origem, 'escalados', q.n) order by q.n desc)
                   from (select e.origem, count(*) as n from e group by e.origem) q), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;
revoke execute on function public.carbo_atend_escalados_numeros(date, date) from anon, public;
grant execute on function public.carbo_atend_escalados_numeros(date, date) to authenticated, service_role;

-- ── 3. A Produção ganha o tempo em pausa ────────────────────────────────────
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
  -- Tempo em PAUSA no período (20261288): do "pausado" até o próximo evento da
  -- pessoa (ou agora), cortado no período e contado só dentro do horário de
  -- atendimento — pausa esquecida de um dia para o outro não vira 15 horas.
  pausas as (
    select e.alvo::text as chave, e.acao, e.em,
           lead(e.em) over (partition by e.alvo order by e.em, e.id) as ate
      from public.carbo_atend_equipe_hist e
     where e.acao in ('pausado', 'retomado') and e.em < v_fim
  ),
  a_pausa as (
    select p.chave,
           round(sum(public.carbo_minutos_uteis(
             greatest(p.em, v_de), least(coalesce(p.ate, now()), v_fim, now()),
             c.hora_inicio, c.hora_fim, c.dias))::numeric) as pausa_min
      from pausas p
     where p.acao = 'pausado'
       and coalesce(p.ate, now()) > v_de
       and greatest(p.em, v_de) < least(coalesce(p.ate, now()), v_fim, now())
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
           coalesce(ap.por_numero, '[]'::jsonb) as por_numero,
           coalesce(pz.pausa_min, 0) as pausa_min
      from chaves k
      left join public.profiles pr on k.chave !~ '^nome:' and pr.id::text = k.chave
      left join public.carbo_atend_membros mb on mb.user_id::text = k.chave
      left join a_rp ar on ar.chave = k.chave
      left join a_hm ah on ah.chave = k.chave
      left join a_mk am on am.chave = k.chave
      left join mkt  mt on mt.pessoa = k.chave
      left join a_hora ho on ho.chave = k.chave
      left join a_pn ap on ap.chave = k.chave
      left join a_pausa pz on pz.chave = k.chave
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
                   'por_hora', p.por_hora, 'por_numero', p.por_numero, 'pausa_min', p.pausa_min)
                   order by p.na_equipe desc, p.mensagens desc, p.respondidas desc, p.nome)
                  from pessoas p), '[]'::jsonb)
  ) into v_out;

  return v_out;
end $$;


revoke execute on function public.carbo_atend_producao_base(date, date, text) from anon, public, authenticated;
grant execute on function public.carbo_atend_producao_base(date, date, text) to service_role;
