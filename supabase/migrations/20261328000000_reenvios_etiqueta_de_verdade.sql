-- 20261328 · Reenvios: "Etiqueta gerada" só com etiqueta de verdade, e o card
--            diz o que o Melhor Envio diz
--
-- Queixa do dono do processo (29/12/2026), no primeiro uso do quadro: 80
-- reenvios em "Etiqueta gerada" quando tudo o que teve etiqueta foi enviado.
-- Três defeitos achados no código, corrigidos aqui e no `melhor-envio-envios`:
--
--   1. o casamento aceitava RASCUNHO de carrinho do Melhor Envio (etiqueta
--      nem paga, nem gerada) como etiqueta do reenvio;
--   2. a coluna "Etiqueta gerada" valia para qualquer etiqueta ligada, paga ou
--      não;
--   3. (no robô) a reconferência do espelho não trazia o CÓDIGO de rastreio
--      nem a geração da etiqueta que saiu da listagem recente — sem código o
--      robô da transportadora não tem o que ler, e o envio nunca andava.
--
-- E o card passa a dizer o que o Melhor Envio diz da etiqueta (situação,
-- protocolo, gerada/postada em, conferido em): quando a tela e o painel do
-- Melhor Envio discordarem, dá para ver QUAL dos dois está atrás.
--
-- ⚠️ Só leitura e vínculo: nada aqui compra etiqueta, move card ou avisa cliente.
-- Medir: supabase/consultas/reenvios_etiqueta_gerada.sql

-- ── O casamento ──────────────────────────────────────────────────────────────
create or replace function public.carbo_reenvios_casar(p_ensaio boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_criados  int := 0;
  v_casados  int := 0;
  v_pares    jsonb := '[]'::jsonb;
  v_duvida   int := 0;
  v_abertos  int := 0;
  v_gravados int := 0;
begin
  -- 1. Etiqueta que SOZINHA diz que é reenvio: a segunda (ou terceira…) do
  --    mesmo pedido, criada depois de uma anterior ter sido POSTADA. Etiqueta
  --    refeita porque a primeira venceu ou foi cancelada não entra (a primeira
  --    nunca foi postada).
  with novas as (
    select s.me_id, s.bling_id, s.criado_em_me
      from public.melhorenvio_envios s
     where s.bling_id is not null
       and s.cancelado_em is null
       and (s.pago_em is not null or s.gerado_em is not null or s.postado_em is not null)
       and s.criado_em_me > now() - interval '120 days'
       and exists (select 1 from public.melhorenvio_envios a
                    where a.bling_id = s.bling_id and a.me_id <> s.me_id
                      and a.postado_em is not null and a.postado_em < s.criado_em_me)
       and not exists (select 1 from public.carbo_reenvios r where r.me_id = s.me_id)
       and not exists (select 1 from public.carbo_reenvios_recusas x where x.me_id = s.me_id)
       -- Já há um reenvio deste pedido esperando etiqueta: é ele que casa (passo 2).
       and not exists (select 1 from public.carbo_reenvios r
                        where r.bling_id = s.bling_id and r.me_id is null and r.nao_enviar_em is null)
  ), ins as (
    insert into public.carbo_reenvios (bling_id, origem, me_id, vinculo, vinculado_em, criado_em)
    select n.bling_id, 'melhor_envio', n.me_id, 'mesmo_pedido', now(), coalesce(n.criado_em_me, now())
      from novas n
     where not p_ensaio
    on conflict do nothing
    returning 1
  )
  select case when p_ensaio then (select count(*) from novas) else (select count(*) from ins) end into v_criados;

  -- 2. Reenvio sem etiqueta × etiqueta livre. Um par só vale quando é ÚNICO dos
  --    dois lados, na porta mais forte em que o reenvio tem candidata.
  with abertos as materialized (
    select r.id, r.bling_id, r.criado_em, public.carbo_reenvio_codigo_de(r.rastreio) as codigo,
           nullif(regexp_replace(coalesce(e.cliente_doc, ''), '\D', '', 'g'), '') as doc
      from public.carbo_reenvios r
      left join public.bling2_esteira e on e.bling_id = r.bling_id
     where r.me_id is null and r.nao_enviar_em is null
       and r.criado_em > now() - interval '120 days'
  ),
  livres as materialized (
    select s.me_id, s.bling_id, s.criado_em_me, s.vinculo_status, s.destinatario_doc,
           upper(btrim(s.tracking)) as c1, upper(btrim(s.self_tracking)) as c2,
           upper(btrim(s.melhorenvio_tracking)) as c3, upper(btrim(s.protocol)) as c4
      from public.melhorenvio_envios s
     where s.criado_em_me > now() - interval '150 days'
       and s.cancelado_em is null
       -- Rascunho de carrinho (nem paga, nem gerada, nem postada) não é etiqueta:
       -- casar com ele punha em "Etiqueta gerada" um envio que não existe.
       and (s.pago_em is not null or s.gerado_em is not null or s.postado_em is not null)
       and not exists (select 1 from public.carbo_reenvios r where r.me_id = s.me_id)
  ),
  cand as materialized (
    -- código: o que foi digitado no caso é o código da etiqueta.
    select a.id, l.me_id, 'codigo'::text as via, 1 as prio
      from abertos a join livres l on a.codigo in (l.c1, l.c2, l.c3, l.c4)
     where a.codigo is not null
    union all
    -- mesmo pedido: outra etiqueta do pedido, que não é a primeira dele.
    select a.id, l.me_id, 'mesmo_pedido', 2
      from abertos a join livres l on l.bling_id = a.bling_id
     where l.criado_em_me >= a.criado_em - interval '7 days'
       and exists (select 1 from public.melhorenvio_envios p
                    where p.bling_id = l.bling_id and p.me_id <> l.me_id
                      and p.criado_em_me < l.criado_em_me)
    union all
    -- documento: etiqueta SEM pedido, do mesmo CPF/CNPJ, criada perto do reenvio.
    select a.id, l.me_id, 'documento', 3
      from abertos a join livres l on l.destinatario_doc = a.doc
     where a.doc is not null and length(a.doc) >= 11
       and (l.bling_id is null or l.vinculo_status in ('sem_match', 'ambiguo', 'ignorado'))
       and l.criado_em_me >= a.criado_em - interval '7 days'
  ),
  validos as (
    select c.* from cand c
     where not exists (select 1 from public.carbo_reenvios_recusas x
                        where x.reenvio_id = c.id and x.me_id = c.me_id)
  ),
  melhor as (
    select v.*, min(v.prio) over (partition by v.id) as prio_min from validos v
  ),
  na_porta as (
    select distinct m.id, m.me_id, m.via, m.prio from melhor m where m.prio = m.prio_min
  ),
  unicos as (
    select n.*,
           count(*) over (partition by n.id)    as por_reenvio,
           count(*) over (partition by n.me_id) as por_etiqueta
      from na_porta n
  ),
  pares as (
    select u.id, u.me_id, u.via from unicos u where u.por_reenvio = 1 and u.por_etiqueta = 1
  ),
  upd as (
    update public.carbo_reenvios r
       set me_id = p.me_id, vinculo = p.via, vinculado_em = now(), atualizado_em = now()
      from pares p
     where r.id = p.id and r.me_id is null and not p_ensaio
    returning 1
  )
  select (select count(*) from pares),
         coalesce((select jsonb_agg(jsonb_build_object('reenvio', p.id, 'etiqueta', p.me_id, 'via', p.via)) from pares p), '[]'::jsonb),
         (select count(distinct u.id) from unicos u where u.por_reenvio > 1 or u.por_etiqueta > 1),
         (select count(*) from abertos),
         (select count(*) from upd)
    into v_casados, v_pares, v_duvida, v_abertos, v_gravados;

  return jsonb_build_object(
    'ensaio', p_ensaio,
    'criados_pela_segunda_etiqueta', v_criados,
    'esperando_etiqueta', v_abertos,
    'casam', v_casados,
    'gravados', v_gravados,
    'em_duvida', v_duvida,
    'pares', v_pares);
end $$;
revoke execute on function public.carbo_reenvios_casar(boolean) from anon, public, authenticated;
grant execute on function public.carbo_reenvios_casar(boolean) to service_role;


-- ── A leitura do quadro ──────────────────────────────────────────────────────
create or replace function public.carbo_reenvios_quadro()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_hoje   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_parado int;
  v_folga  int;
  v jsonb;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  select coalesce(max(c.parado_dias), 7), coalesce(max(c.previsao_folga_dias), 2)
    into v_parado, v_folga from public.carbo_posvenda_config c;

  with base as materialized (
    select r.*, e.pedido_codigo, e.pedido_numero, e.canal, e.cliente, e.cliente_fone,
           e.entrega_cidade, e.entrega_uf, e.data_pedido, e.etapa as etapa_original,
           s.transportadora, s.servico, s.prazo_dias, s.url_rastreio, s.destinatario_nome,
           s.criado_em_me, s.gerado_em, s.postado_em, s.entregue_em as me_entregue_em,
           s.cancelado_em, s.expirado_em, s.pago_em, s.protocol, s.status_me,
           s.atualizado_em as me_conferido_em,
           coalesce(nullif(btrim(s.tracking), ''), nullif(btrim(s.self_tracking), ''),
                    nullif(btrim(s.melhorenvio_tracking), ''), public.carbo_reenvio_codigo_de(r.rastreio)) as codigo,
           k.tipo as caso_tipo, k.status as caso_status, k.passo as caso_passo, k.desfecho as caso_desfecho,
           -- Trava de duplicidade: o mesmo pedido com reembolso já decidido.
           (select x.desfecho from public.carbo_posvenda_casos x
             where x.bling_id = r.bling_id
               and x.desfecho in ('reembolso_integral', 'reembolso_parcial', 'reembolso_fora')
             order by x.encerrado_em desc nulls last limit 1) as reembolso
      from public.carbo_reenvios r
      left join public.bling2_esteira e on e.bling_id = r.bling_id
      left join public.melhorenvio_envios s on s.me_id = r.me_id
      left join public.carbo_posvenda_casos k on k.id = r.caso_id
     where r.criado_em > now() - interval '150 days'
  ),
  lido as materialized (
    select b.*, t.situacao as t_situacao, t.problema as t_problema, t.problema_titulo as t_problema_titulo,
           t.coletado_em as t_coletado_em, t.entregue_em as t_entregue_em, t.ultimo_em as t_ultimo_em,
           t.ultimo_titulo as t_ultimo_titulo, t.ultimo_local as t_ultimo_local, t.previsao as t_previsao,
           t.consultado_em as t_consultado_em,
           coalesce(b.postado_em, t.coletado_em) as postado,
           coalesce(b.me_entregue_em, t.entregue_em) as entregue
      from base b
      left join public.carbo_rastreio_transp t on t.codigo = b.codigo and t.n_eventos > 0
  ),
  julgado as materialized (
    select l.*,
           coalesce(l.t_previsao, (l.postado at time zone 'America/Sao_Paulo')::date + l.prazo_dias) as previsao,
           case
             when l.nao_enviar_em is not null then null
             when l.t_problema is not null then l.t_problema
             when l.t_situacao = 'devolucao' then 'devolucao'
             when l.entregue is not null or l.t_situacao = 'entregue' then null
             when l.me_id is not null and l.postado is null and l.cancelado_em is not null then 'etiqueta_cancelada'
             when l.me_id is not null and l.postado is null and l.expirado_em is not null then 'etiqueta_vencida'
             when l.postado is not null
                  and coalesce(l.t_previsao, (l.postado at time zone 'America/Sao_Paulo')::date + l.prazo_dias) + v_folga < v_hoje
                  then 'atrasado'
             when l.postado is not null
                  and coalesce(l.t_ultimo_em, l.postado) < now() - make_interval(days => v_parado)
                  then 'parado'
           end as alerta
      from lido l
  ),
  final as (
    select j.*,
           case
             when j.nao_enviar_em is not null then 'nao_enviar'
             when j.alerta is not null then 'problema'
             when j.entregue is not null or j.t_situacao = 'entregue' then 'entregue'
             when j.postado is not null then 'em_transito'
             -- "Etiqueta gerada" é etiqueta de verdade (paga ou gerada) ou código
             -- digitado; rascunho de carrinho continua esperando.
             when j.codigo is not null
                  or (j.me_id is not null and (j.gerado_em is not null or j.pago_em is not null)) then 'etiqueta'
             else 'aguardando'
           end as coluna
      from julgado j
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id, 'bling_id', f.bling_id, 'coluna', f.coluna, 'alerta', f.alerta,
           'alerta_titulo', case when f.alerta = f.t_problema or f.alerta = 'devolucao' then coalesce(f.t_problema_titulo, f.t_ultimo_titulo) end,
           'origem', f.origem, 'motivo', f.motivo, 'observacao', f.observacao,
           'criado_em', f.criado_em,
           'pedido', coalesce(f.pedido_codigo, f.pedido_numero), 'canal', f.canal,
           'cliente', coalesce(f.cliente, f.destinatario_nome), 'cliente_fone', f.cliente_fone,
           'cidade', f.entrega_cidade, 'uf', f.entrega_uf, 'data_pedido', f.data_pedido,
           'me_id', f.me_id, 'vinculo', f.vinculo, 'rastreio_digitado', f.rastreio,
           'codigo', f.codigo, 'transportadora', f.transportadora, 'url_rastreio', f.url_rastreio,
           'etiqueta_em', coalesce(f.gerado_em, f.criado_em_me),
           -- O que o MELHOR ENVIO diz da etiqueta, e quando foi conferido lá.
           'etiqueta_situacao', case when f.me_id is null then null else
             public.melhorenvio_situacao(f.cancelado_em, f.expirado_em, f.me_entregue_em, f.postado_em, f.gerado_em, f.pago_em) end,
           'etiqueta_status_me', f.status_me, 'protocolo', f.protocol,
           'pago_em', f.pago_em, 'gerado_em', f.gerado_em, 'postado_me_em', f.postado_em,
           'coletado_em', f.t_coletado_em, 'conferido_me_em', f.me_conferido_em,
           'postado_em', f.postado, 'entregue_em', f.entregue, 'previsao', f.previsao,
           'ultimo_titulo', f.t_ultimo_titulo, 'ultimo_em', f.t_ultimo_em, 'ultimo_local', f.t_ultimo_local,
           'consultado_em', f.t_consultado_em,
           'nao_enviar_em', f.nao_enviar_em, 'nao_enviar_motivo', f.nao_enviar_motivo,
           'caso', case when f.caso_id is null then null else jsonb_build_object(
                     'id', f.caso_id, 'tipo', f.caso_tipo, 'status', f.caso_status,
                     'passo', f.caso_passo, 'desfecho', f.caso_desfecho) end,
           'reembolso', f.reembolso)
           order by f.criado_em desc, f.id), '[]'::jsonb)
    into v
    from final f
   -- Entregue e "não enviar" saem do quadro depois de 30 dias.
   where not (f.coluna = 'entregue' and coalesce(f.entregue, f.t_ultimo_em, f.criado_em) < now() - interval '30 days')
     and not (f.coluna = 'nao_enviar' and f.nao_enviar_em < now() - interval '30 days');

  return jsonb_build_object('itens', v, 'parado_dias', v_parado, 'lido_em', now());
end $$;
revoke execute on function public.carbo_reenvios_quadro() from anon, public;
grant execute on function public.carbo_reenvios_quadro() to authenticated, service_role;


-- ── Os vínculos com rascunho de carrinho, feitos antes desta regra, saem ─────
-- (o reenvio volta a "Aguardando etiqueta" e casa com a etiqueta de verdade).
-- Vínculo escolhido à mão fica. O reenvio que NASCEU da etiqueta-rascunho sai.
delete from public.carbo_reenvios r
 using public.melhorenvio_envios s
 where s.me_id = r.me_id and r.origem = 'melhor_envio'
   and s.pago_em is null and s.gerado_em is null and s.postado_em is null and s.entregue_em is null;

update public.carbo_reenvios r
   set me_id = null, vinculo = null, vinculado_em = null, vinculado_por = null, atualizado_em = now()
  from public.melhorenvio_envios s
 where s.me_id = r.me_id and r.vinculo is distinct from 'manual'
   and s.pago_em is null and s.gerado_em is null and s.postado_em is null and s.entregue_em is null;

notify pgrst, 'reload schema';
