-- ============================================================================
-- Pós-venda: reclamação respondida e SEM RETORNO do cliente sai do contador
-- ============================================================================
-- Medido em 29/12/2026 (supabase/consultas/posvenda_para_tratar.sql, bloco 10):
-- dos 72 pedidos em "Precisamos agir" só por reclamação, 49 tinham a
-- reclamação já respondida por uma pessoa e o cliente calado há mais de 7
-- dias (36 há mais de 14), quase todos com o pedido entregue.
--
-- Regra nova: reclamação respondida, com a ÚLTIMA palavra da conversa nossa e
-- sem retorno do cliente há `sem_retorno_dias` (padrão 7), deixa de pedir ação
-- e vai para "Aguardando" (`aguardando = 'cliente'`). Volta sozinha se o
-- cliente escrever. Pedido com problema de entrega em aberto continua em
-- "Precisamos agir" pelo problema. Reclamação de mais de 30 dias segue em
-- "Antigas", como antes.
--
-- A função inteira mora AQUI daqui em diante (corpo da 20261319 + esta regra).
-- Guarda: impressão do texto vivo da 20261319. Não bateu ⇒ nada muda e o
-- motivo vai para carbo_migracao_log.
-- ============================================================================

alter table public.carbo_posvenda_config
  add column if not exists sem_retorno_dias int not null default 7;

do $c$
begin
  alter table public.carbo_posvenda_config
    add constraint carbo_posvenda_config_sem_retorno_ok check (sem_retorno_dias between 1 and 60);
exception when duplicate_object then null;
end $c$;

comment on column public.carbo_posvenda_config.sem_retorno_dias is
  'Pós-venda: dias sem retorno do cliente, depois da nossa última resposta, para a reclamação respondida sair de "Precisamos agir" e ir para "Aguardando".';

do $m$
declare
  v_oid  oid;
  v_src  text;
  v_md5  text;
  v_novo text := $corpo$
declare
  v_lim      jsonb;
  v_itens    jsonb;
  v_semanas  jsonb;
  v_antes    int;
  v_novos    int;
  v_casos    jsonb;
  v_primeiro date;
  v_desde    date;
  v_resumo   jsonb;
  v_cfg      record;
  v_hoje     date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if not p_so_casos and not p_so_atencao and p_pedido is null then
    if p_de is null or p_ate is null or p_ate < p_de then
      raise exception 'Período inválido' using errcode = '22023';
    end if;
    if p_ate - p_de > 400 then
      raise exception 'Período longo demais (máximo 400 dias)' using errcode = '22023';
    end if;
  end if;

  select coalesce(jsonb_object_agg(etapa, dias), '{}'::jsonb) into v_lim
    from public.carbo_esteira_limite where ativo;

  select coalesce(max(c.prazo_cd_dias_uteis), 5) as prazo_cd,
         coalesce(max(c.parado_dias), 7)         as parado,
         coalesce(max(c.previsao_folga_dias), 2) as folga,
         coalesce(max(c.sem_retorno_dias), 7)    as sem_retorno
    into v_cfg from public.carbo_posvenda_config c;

  -- Desde quando ler as reclamações: o pedido mais antigo do que vai na lista.
  v_desde := case
    when p_pedido is not null then (select e.data_pedido from public.bling2_esteira e where e.bling_id = p_pedido)
    when p_so_atencao then current_date - 90
    when p_so_casos then (select min(e.data_pedido) from public.bling2_esteira e
                           join public.carbo_posvenda_casos k on k.bling_id = e.bling_id and k.status = 'aberto')
    else p_de
  end;

  with lim as (
    select coalesce((v_lim ->> 'confirmado')::int, 2)   as confirmado,
           coalesce((v_lim ->> 'nf_emitida')::int, 3)   as nf_emitida,
           coalesce((v_lim ->> 'etiqueta')::int, 3)     as etiqueta,
           coalesce((v_lim ->> 'em_transito')::int, 15) as em_transito
  ),
  abertos_caso as materialized (
    select k.bling_id from public.carbo_posvenda_casos k where k.status = 'aberto'
  ),
  alvo as (
    select bling_id from public.bling2_esteira
     where not p_so_casos and p_pedido is null and data_pedido between p_de and p_ate
    union
    select p_pedido where p_pedido is not null
    union
    select bling_id from public.bling2_esteira
     where etapa in ('confirmado', 'nf_emitida', 'etiqueta', 'em_transito')
    union
    select bling_id from abertos_caso
    union
    select t.bling_id from public.carbo_rastreio_transp t
     where t.problema is not null and t.bling_id is not null
    union
    select x.bling_id
      from public.carbo_posvenda_reclamacoes(
             coalesce(v_desde, current_date)::timestamp at time zone 'America/Sao_Paulo', null) x
     where p_so_atencao and x.bling_id is not null
  ),
  base as materialized (
    select e.*, r.status as r_status, r.status_descricao as r_descricao,
           r.previsao_entrega, r.postado_em as r_postado_em, r.entregue_em as r_entregue_em,
           r.ultimo_evento_em, r.url_rastreio,
           tr.situacao as tr_situacao, tr.problema as tr_problema, tr.problema_titulo as tr_problema_titulo,
           tr.problema_em as tr_problema_em, tr.coletado_em as tr_coletado_em, tr.entregue_em as tr_entregue_em,
           tr.ultimo_em as tr_ultimo_em, tr.ultimo_titulo as tr_ultimo_titulo, tr.ultimo_local as tr_ultimo_local,
           tr.previsao as tr_previsao, tr.consultado_em as tr_consultado_em, tr.eventos as tr_eventos,
           cf.motivo as cf_motivo, cf.rotulo as cf_rotulo, cf.orientacao as cf_orientacao
      from alvo a
      join public.bling2_esteira e on e.bling_id = a.bling_id
      left join lateral (
        select x.* from public.rastreio_envios x
         where x.codigo in (e.rastreio, e.rastreio_transportadora)
         order by (x.codigo = e.rastreio) desc nulls last
         limit 1
      ) r on true
      -- O que a TRANSPORTADORA diz (eventos reais, robô `rastreio-transportadora`).
      left join lateral (
        select t.* from public.carbo_rastreio_transp t
         where t.codigo in (btrim(e.rastreio_transportadora), btrim(e.rastreio))
           and t.n_eventos > 0
         order by (t.codigo = btrim(e.rastreio_transportadora)) desc nulls last
         limit 1
      ) tr on true
      -- Canal que o pós-venda não atende (cadastro).
      left join lateral (
        select f.motivo, f.rotulo, f.orientacao from public.carbo_posvenda_canais_fora f
         where f.ativo and coalesce(e.canal, '') ~* f.padrao
         order by f.id limit 1
      ) cf on true
     where not exists (
       select 1 from public.bling_lojas l
        where e.bling_id < 0 and l.bling_id = e.loja_id and l.plataforma_fatura is not null)
  ),
  fatos as materialized (
    select b.*,
           (b.etapa = 'entregue' or coalesce(b.r_status = 'entregue', false)
            or coalesce(b.tr_situacao = 'entregue', false)) as f_entregue,
           (b.etapa in ('em_transito', 'entregue') or b.r_postado_em is not null
            or b.tr_coletado_em is not null) as f_postado,
           case when b.etapa in ('confirmado', 'nf_emitida', 'etiqueta')
                then public.carbo_dias_uteis(b.data_pedido, v_hoje) end as dias_uteis
      from base b
  ),
  julgado as materialized (
    select b.*,
      case
        when b.etapa = 'cancelado' then null
        -- A transportadora registrou avaria, extravio, devolução… vale mesmo
        -- com o aviso de "entregue".
        when b.tr_problema is not null then 'transportadora'
        when b.r_status in ('problema', 'devolvido') and not b.f_entregue then 'transportadora'
        when b.f_entregue then null
        when not b.f_postado and b.me_situacao = 'vencido' and b.me_tem_ativo is not true then 'vencida'
        when not b.f_postado and b.me_situacao = 'cancelado' and b.me_tem_ativo is not true then 'cancelada'
        -- Ainda com a gente: só é problema depois do prazo do CD, em dias
        -- ÚTEIS desde a COMPRA.
        when not b.f_postado then
          case when coalesce(b.dias_uteis, 0) <= v_cfg.prazo_cd then null
               when b.etapa = 'etiqueta'   then 'nao_postado'
               when b.etapa = 'nf_emitida' then 'sem_etiqueta'
               else 'sem_nf' end
        -- Com a transportadora: parado (só quando ela informa eventos) ou
        -- além da previsão.
        when b.tr_ultimo_em is not null
             and b.tr_ultimo_em < now() - make_interval(days => v_cfg.parado) then 'parado'
        when coalesce(coalesce(b.tr_previsao, b.previsao_entrega) + v_cfg.folga,
                      coalesce(b.tr_coletado_em::date, b.r_postado_em::date, b.data_pedido) + l.em_transito)
             < v_hoje then 'atrasado'
      end as problema,
      case
        when b.tr_problema is not null then coalesce(b.tr_problema_em, b.tr_ultimo_em)
        when b.r_status in ('problema', 'devolvido') then b.ultimo_evento_em
        when not b.f_postado and b.me_situacao = 'vencido' then b.me_expirado_em
        when not b.f_postado then b.data_pedido::timestamptz
        when b.tr_ultimo_em is not null
             and b.tr_ultimo_em < now() - make_interval(days => v_cfg.parado) then b.tr_ultimo_em
        when b.etapa = 'em_transito' or b.f_postado
          then coalesce(coalesce(b.tr_previsao, b.previsao_entrega)::timestamptz, b.tr_coletado_em, b.r_postado_em, b.data_pedido::timestamptz)
        else b.data_pedido::timestamptz
      end as desde,
      (b.data_pedido - extract(dow from b.data_pedido)::int) as semana
      from fatos b cross join lim l
  ),
  com_trato as materialized (
    select j.*, t.situacao as t_situacao, t.observacao as t_observacao,
           t.atualizado_em as t_em, nullif(btrim(pr.full_name), '') as t_por,
           t.bling_id is not null as tem_trato,
           coalesce(t.situacao in ('reembolsado', 'resolvido', 'sem_solucao'), false) as trato_final,
           k.caso, k.casos_n
      from julgado j
      left join public.carbo_entrega_trato t on t.bling_id = j.bling_id
      left join public.profiles pr on pr.id = t.atualizado_por
      -- O caso que a lista mostra: o aberto; sem aberto, o mais recente.
      left join lateral (
        select (select jsonb_build_object(
                  'id', c.id, 'tipo', c.tipo, 'passo', c.passo, 'status', c.status,
                  'desfecho', c.desfecho, 'valor', c.valor,
                  'aberto_em', c.aberto_em, 'atualizado_em', c.atualizado_em,
                  'encerrado_em', c.encerrado_em,
                  'responsavel', c.responsavel,
                  'responsavel_nome', (select nullif(btrim(pr2.full_name), '')
                                         from public.profiles pr2 where pr2.id = c.responsavel),
                  'estado', c.estado, 'estado_em', c.estado_em)
                  from public.carbo_posvenda_casos c
                 where c.bling_id = j.bling_id
                 order by (c.status = 'aberto') desc, c.aberto_em desc
                 limit 1) as caso,
               (select count(*) from public.carbo_posvenda_casos c where c.bling_id = j.bling_id) as casos_n
      ) k on true
  ),
  -- O que o cliente RECLAMOU no WhatsApp (assuntos do painel do atendimento),
  -- ligado ao pedido pelo telefone (`carbo_posvenda_reclamacoes`).
  rec_msg as materialized (
    select x.* from public.carbo_posvenda_reclamacoes(
             coalesce(v_desde, current_date)::timestamp at time zone 'America/Sao_Paulo', null) x
     where x.bling_id in (select bling_id from base)
  ),
  rec0 as materialized (
    select m.bling_id, count(*) as n, min(m.ocorrido_em) as primeira_em, max(m.ocorrido_em) as ultima_em,
           (array_agg(m.texto     order by m.ocorrido_em desc))[1] as trecho,
           (array_agg(m.wa_id     order by m.ocorrido_em desc))[1] as wa_id,
           (array_agg(m.numero_id order by m.ocorrido_em desc))[1] as numero_id,
           (select coalesce(jsonb_agg(jsonb_build_object('codigo', a.codigo, 'rotulo', a.rotulo) order by a.ordem), '[]'::jsonb)
              from public.carbo_wa_assuntos a
             where a.codigo in (select u from rec_msg m2 cross join lateral unnest(m2.assuntos) u
                                 where m2.bling_id = m.bling_id)) as assuntos
      from rec_msg m group by m.bling_id
  ),
  rec as materialized (
    select r0.*,
           -- A conversa foi marcada RESOLVIDA depois da última reclamação
           -- (o instante é o do SERVIDOR, no histórico — nunca o `desde`, que
           -- vem do navegador).
           coalesce(exists (
             select 1 from public.carbo_wa_atendimento a
              where a.numero_id = r0.numero_id and a.wa_id = r0.wa_id
                and a.status = 'resolvido'
                and (select max(h.em) from public.carbo_wa_atendimento_hist h
                      where h.numero_id = r0.numero_id and h.wa_id = r0.wa_id
                        and h.status = 'resolvido' and h.marca) > r0.ultima_em
           ), false) as resolvida_na_conversa,
           g.respondida_em, g.ultima_entrada_em, g.ultima_resposta_em,
           (select min(m3.ocorrido_em) from rec_msg m3
             where m3.bling_id = r0.bling_id
               and m3.ocorrido_em > coalesce(g.resp_antes, '-infinity'::timestamptz)) as aguarda_desde,
           r0.ultima_em < now() - interval '30 days' as antiga
      from rec0 r0
      left join lateral (
        select min(mm.ocorrido_em) filter (where mm.direcao = 'saida' and mm.ocorrido_em > r0.ultima_em
                                             and (mm.enviado_por is not null or mm.enviado_por_nome is not null))
                 as respondida_em,
               max(mm.ocorrido_em) filter (where mm.direcao = 'saida' and mm.ocorrido_em <= r0.ultima_em
                                             and (mm.enviado_por is not null or mm.enviado_por_nome is not null))
                 as resp_antes,
               max(mm.ocorrido_em) filter (where mm.direcao = 'entrada') as ultima_entrada_em,
               max(mm.ocorrido_em) filter (where mm.direcao = 'saida'
                                             and (mm.enviado_por is not null or mm.enviado_por_nome is not null))
                 as ultima_resposta_em
          from public.carbo_wa_mensagens mm
         where mm.wa_id = r0.wa_id and mm.numero_id = r0.numero_id
           and mm.ocorrido_em >= r0.primeira_em
      ) g on true
  ),
  -- A FILA: uma regra só, calculada aqui e devolvida em cada pedido
  -- (`atencao`, `aguardando`); a tela não repete a conta.
  lista as materialized (
    select c.*, r.bling_id as r_bling, r.n as r_n, r.primeira_em as r_primeira_em, r.ultima_em as r_ultima_em,
           r.assuntos as r_assuntos, r.trecho as r_trecho, r.wa_id as r_wa_id, r.numero_id as r_numero_id,
           r.resolvida_na_conversa as r_resolvida, r.respondida_em as r_respondida_em,
           r.aguarda_desde as r_aguarda_desde, r.ultima_entrada_em as r_ultima_entrada_em, r.antiga as r_antiga,
           -- Pendente: ninguém está tratando a reclamação — sem caso aberto, o
           -- último caso (se houve) fechou ANTES dela ou foi aberto por engano,
           -- a conversa não foi resolvida depois e a tratativa do pedido não
           -- foi encerrada depois dela.
           (r.bling_id is not null and not r.resolvida_na_conversa
            and coalesce(c.caso ->> 'status', '') <> 'aberto'
            and (c.caso is null or c.caso ->> 'desfecho' = 'cancelado'
                 or (c.caso ->> 'encerrado_em')::timestamptz < r.ultima_em)
            and not (c.trato_final and c.t_em > r.ultima_em)) as rec_pendente,
           r.ultima_resposta_em as r_ultima_resposta_em,
           -- Sem retorno do cliente: alguém respondeu a reclamação, a última
           -- palavra da conversa é NOSSA e o cliente não voltou no prazo. Sai do
           -- contador e fica em "Aguardando"; volta sozinha se ele escrever.
           -- Reclamação de mais de 30 dias segue em "Antigas", como antes.
           coalesce(r.respondida_em is not null and not r.antiga
             and r.ultima_resposta_em >= coalesce(r.ultima_entrada_em, r.ultima_em)
             and r.ultima_resposta_em < now() - make_interval(days => v_cfg.sem_retorno), false)
             as rec_sem_retorno,
           (c.problema is not null and not c.trato_final
            and coalesce(c.caso ->> 'status', '') <> 'aberto') as prob_pendente
      from com_trato c
      left join rec r on r.bling_id = c.bling_id
  ),
  fila as materialized (
    select l.*,
           case
             when l.cf_motivo is not null then null
             when l.rec_pendente and l.r_respondida_em is null then 'responder'
             when l.rec_pendente and not l.rec_sem_retorno then 'agir'
             when l.prob_pendente and coalesce(l.t_situacao, '') not in ('aguardando_transportadora', 'reenviado') then 'agir'
           end as atencao,
           case
             when l.cf_motivo is not null then null
             when l.rec_pendente and not l.rec_sem_retorno then null
             when l.prob_pendente and l.t_situacao = 'aguardando_transportadora' then 'transportadora'
             when l.prob_pendente and l.t_situacao = 'reenviado' then 'reenvio'
             when l.prob_pendente then null
             when l.rec_pendente then 'cliente'
           end as aguardando
      from lista l
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object(
              'bling_id',        c.bling_id,
              'pedido_numero',   c.pedido_numero,
              'pedido_loja',     c.pedido_loja,
              'pedido_codigo',   c.pedido_codigo,
              'canal',           c.canal,
              'data_pedido',     c.data_pedido,
              'total',           c.total,
              'cliente',         c.cliente,
              'cliente_fone',    c.cliente_fone,
              'cidade',          c.entrega_cidade,
              'uf',              c.entrega_uf,
              'etapa',           c.etapa,
              'problema',        c.problema,
              'desde',           c.desde,
              'previsao',        coalesce(c.tr_previsao, c.previsao_entrega),
              'entregue_em',     coalesce(c.r_entregue_em, c.tr_entregue_em),
              'rastreio_status', c.r_descricao,
              'transportadora',  c.transportadora,
              'rastreio',        coalesce(c.rastreio_transportadora, c.rastreio),
              'url_rastreio',    c.url_rastreio,
              'nf_numero',       c.nf_numero,
              'antes_do_corte',  c.data_pedido < p_corte,
              'atencao',         c.atencao,
              'aguardando',      c.aguardando,
              'prazo_cd', case when c.dias_uteis is null or c.f_postado or c.f_entregue then null
                               else jsonb_build_object('dias', c.dias_uteis, 'limite', v_cfg.prazo_cd,
                                                       'dentro', c.dias_uteis <= v_cfg.prazo_cd) end,
              'canal_fora', case when c.cf_motivo is null then null else jsonb_build_object(
                         'motivo', c.cf_motivo, 'rotulo', c.cf_rotulo, 'orientacao', c.cf_orientacao) end,
              'transp', case when c.tr_situacao is null then null else jsonb_build_object(
                         'situacao', c.tr_situacao, 'titulo', c.tr_ultimo_titulo, 'em', c.tr_ultimo_em,
                         'local', c.tr_ultimo_local, 'coletado_em', c.tr_coletado_em,
                         'entregue_em', c.tr_entregue_em, 'problema', c.tr_problema,
                         'problema_titulo', c.tr_problema_titulo, 'consultado_em', c.tr_consultado_em,
                         'eventos', case when p_pedido is not null then c.tr_eventos end) end,
              'trato', case when not c.tem_trato then null else jsonb_build_object(
                         'situacao', c.t_situacao, 'observacao', c.t_observacao,
                         'em', c.t_em, 'por', c.t_por) end,
              'caso',            c.caso,
              'casos_n',         c.casos_n,
              'reclamacao', case when c.r_bling is null then null else jsonb_build_object(
                         'n', c.r_n, 'primeira_em', c.r_primeira_em, 'ultima_em', c.r_ultima_em,
                         'assuntos', c.r_assuntos, 'trecho', left(c.r_trecho, 280),
                         'wa_id', c.r_wa_id, 'numero_id', c.r_numero_id,
                         'resolvida_na_conversa', c.r_resolvida,
                         'respondida_em', c.r_respondida_em,
                         'aguarda_desde', c.r_aguarda_desde,
                         'ultima_entrada_em', c.r_ultima_entrada_em,
                         'antiga', c.r_antiga,
                         'ultima_resposta_em', c.r_ultima_resposta_em,
                         'sem_retorno', c.rec_sem_retorno,
                         'pendente', c.rec_pendente) end
            ) order by c.data_pedido, c.bling_id), '[]'::jsonb)
       from fila c
      where case when p_pedido is not null then c.bling_id = p_pedido
                 when p_so_atencao then c.atencao is not null or c.aguardando is not null
                 when p_so_casos then c.bling_id in (select bling_id from abertos_caso)
                 else c.data_pedido between p_de and p_ate end),
    (select coalesce(jsonb_agg(jsonb_build_object('semana', s.semana, 'antes', s.antes, 'n', s.n)
                               order by s.semana, s.antes), '[]'::jsonb)
       from (select c.semana, c.data_pedido < p_corte as antes, count(*) as n
               from com_trato c
              where c.problema is not null and not c.trato_final and c.cf_motivo is null
              group by 1, 2) s),
    (select count(*) from com_trato c
      where c.problema is not null and not c.trato_final and c.cf_motivo is null and c.data_pedido < p_corte),
    (select count(*) from com_trato c
      where c.problema is not null and not c.trato_final and c.cf_motivo is null and c.data_pedido >= p_corte),
    (select jsonb_build_object(
              'antes', count(*) filter (where c.data_pedido < p_corte),
              'novos', count(*) filter (where c.data_pedido >= p_corte))
       from com_trato c where c.bling_id in (select bling_id from abertos_caso)),
    -- O retrato da fila (todo pedido em andamento + reclamações da janela lida).
    (select jsonb_build_object(
              'responder',      count(*) filter (where c.atencao = 'responder'),
              'agir',           count(*) filter (where c.atencao = 'agir'),
              'aguardando_transportadora', count(*) filter (where c.aguardando = 'transportadora'),
              'reenvio',        count(*) filter (where c.aguardando = 'reenvio'),
              'sem_retorno',    count(*) filter (where c.aguardando = 'cliente'),
              'sem_retorno_dias', v_cfg.sem_retorno,
              'outros_canais',  count(*) filter (where c.cf_motivo is not null and (c.rec_pendente or c.prob_pendente
                                   or c.etapa in ('confirmado', 'nf_emitida', 'etiqueta', 'em_transito'))),
              'no_prazo_cd',    count(*) filter (where c.cf_motivo is null and c.problema is null
                                   and not c.f_postado and not c.f_entregue
                                   and c.etapa in ('confirmado', 'nf_emitida', 'etiqueta')),
              'prazo_cd',       v_cfg.prazo_cd,
              'parado_dias',    v_cfg.parado)
       from fila c)
    into v_itens, v_semanas, v_antes, v_novos, v_casos, v_resumo;

  select min(e.data_pedido) into v_primeiro
    from public.bling2_esteira e
   where not exists (
     select 1 from public.bling_lojas l
      where e.bling_id < 0 and l.bling_id = e.loja_id and l.plataforma_fatura is not null);

  return jsonb_build_object(
    'gerado_em',     now(),
    'corte',         p_corte,
    'de',            p_de,
    'ate',           p_ate,
    'primeiro',      v_primeiro,
    'abertos',       jsonb_build_object('antes', v_antes, 'novos', v_novos),
    'casos_abertos', v_casos,
    'semanas',       v_semanas,
    'resumo',        v_resumo,
    'itens',         v_itens);
end $corpo$;
begin
  select p.oid, p.prosrc into v_oid, v_src
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'carbo_posvenda'
     and pg_get_function_identity_arguments(p.oid)
         = 'p_de date, p_ate date, p_corte date, p_so_casos boolean, p_pedido bigint, p_so_atencao boolean';
  if v_oid is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261321000000', 'carbo_posvenda', false, 'função de 6 argumentos não encontrada');
    return;
  end if;
  if v_src ~ 'rec_sem_retorno' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261321000000', 'carbo_posvenda', true, 'já estava com a regra do sem retorno');
    return;
  end if;
  v_md5 := md5(regexp_replace(v_src, '\s+', ' ', 'g'));
  if v_md5 <> '18ec1eaa9f2f5ea43fdfa68976cba307' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261321000000', 'carbo_posvenda', false,
            format('texto vivo diferente do esperado (impressão %s): regra anterior mantida', v_md5));
    return;
  end if;

  insert into public.carbo_backup_funcoes (funcao, definicao)
  values ('carbo_posvenda (antes de 20261321)', pg_get_functiondef(v_oid));

  execute format($f$
    create or replace function public.carbo_posvenda(
      p_de         date    default null,
      p_ate        date    default null,
      p_corte      date    default date '2026-11-06',
      p_so_casos   boolean default false,
      p_pedido     bigint  default null,
      p_so_atencao boolean default false
    )
    returns jsonb
    language plpgsql stable security definer set search_path = public as %L
  $f$, v_novo);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261321000000', 'carbo_posvenda', true, 'regra do sem retorno publicada');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261321000000', 'carbo_posvenda', false, sqlerrm);
end $m$;

comment on function public.carbo_posvenda(date, date, date, boolean, bigint, boolean) is
  'Pós-venda (Atendimento /pos-venda): todo pedido do período menos o ML Full, com o problema (régua de dias úteis, canais fora e eventos da transportadora), a tratativa, o caso e a reclamação. Cada pedido leva `atencao` (responder|agir) e `aguardando` (transportadora|reenvio|cliente). p_so_atencao = a fila Para tratar + Aguardando. O corpo inteiro mora na 20261321 (antes: 20261319).';
