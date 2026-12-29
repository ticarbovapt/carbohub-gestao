-- ============================================================================
-- Quadro de REENVIOS (etapa 4 do pós-venda, 29/12/2026)
-- ============================================================================
-- Pedido do dono do processo: um quadro próprio na Esteira para acompanhar os
-- reenvios (postado, atrasado, entregue, nova avaria), casando a etiqueta
-- comprada no Melhor Envio com o cliente. A etiqueta continua sendo comprada
-- no painel do Melhor Envio; o sistema CASA e ACOMPANHA.
--
--   carbo_reenvios             uma linha por reenvio (o pedido ORIGINAL, o caso, a etiqueta)
--   carbo_reenvios_recusas     etiqueta que alguém desfez: o robô não casa de novo
--   carbo_reenvios_casar(ensaio)   o casamento (cron de 5 min, SQL puro)
--   carbo_reenvios_quadro()    a leitura da tela (jsonb)
--   carbo_reenvio_vincular / _desvincular / _nao_enviar / _reativar / _criar / _candidatas
--
-- COMO UM REENVIO ENTRA
--   1. O caso de pós-venda chega ao passo de envio (`reenvio` ou `troca`): nasce
--      "Aguardando etiqueta". O gatilho nunca derruba o caso.
--   2. Tratativa "Reenviado" marcada à mão no Pós-venda.
--   3. O Melhor Envio mostra uma SEGUNDA etiqueta do mesmo pedido, criada
--      depois de a primeira ter sido postada.
--   4. À mão, pelo número do pedido.
--
-- COMO A ETIQUETA CASA (só casamento ÚNICO dos dois lados; o resto fica para
-- uma pessoa escolher na tela)
--   código      o rastreio digitado no caso é o da etiqueta          (identidade)
--   mesmo_pedido  outra etiqueta do MESMO pedido, mais nova que a primeira
--   documento   etiqueta sem pedido cujo CPF/CNPJ é o do cliente, criada
--               perto do pedido de reenvio
--
-- ⚠️ Nada aqui move card da Esteira, manda mensagem ou compra etiqueta.
-- ⚠️ A situação (coluna do quadro) é DERIVADA na leitura dos carimbos do
--    Melhor Envio e do que a transportadora diz: não há status gravado.
-- ============================================================================

create table if not exists public.carbo_reenvios (
  id                uuid primary key default gen_random_uuid(),
  bling_id          bigint not null,          -- o pedido ORIGINAL (o card da Esteira)
  caso_id           uuid references public.carbo_posvenda_casos (id) on delete set null,
  motivo            text check (motivo is null or length(motivo) <= 200),
  origem            text not null check (origem in ('caso', 'tratativa', 'melhor_envio', 'manual')),
  me_id             text,                     -- a etiqueta no Melhor Envio
  rastreio          text check (rastreio is null or length(rastreio) <= 200),
  vinculo           text check (vinculo is null or vinculo in ('codigo', 'mesmo_pedido', 'documento', 'manual')),
  vinculado_em      timestamptz,
  vinculado_por     uuid,
  nao_enviar_em     timestamptz,
  nao_enviar_motivo text check (nao_enviar_motivo is null or length(nao_enviar_motivo) <= 500),
  observacao        text check (observacao is null or length(observacao) <= 2000),
  criado_em         timestamptz not null default now(),
  criado_por        uuid,
  atualizado_em     timestamptz not null default now()
);
-- Uma etiqueta é de UM reenvio; um caso tem UM reenvio.
create unique index if not exists carbo_reenvios_me_uq on public.carbo_reenvios (me_id) where me_id is not null;
create unique index if not exists carbo_reenvios_caso_uq on public.carbo_reenvios (caso_id) where caso_id is not null;
create index if not exists carbo_reenvios_pedido_idx on public.carbo_reenvios (bling_id);

create table if not exists public.carbo_reenvios_recusas (
  reenvio_id uuid not null references public.carbo_reenvios (id) on delete cascade,
  me_id      text not null,
  em         timestamptz not null default now(),
  por        uuid,
  primary key (reenvio_id, me_id)
);

alter table public.carbo_reenvios enable row level security;
alter table public.carbo_reenvios_recusas enable row level security;
revoke all on public.carbo_reenvios, public.carbo_reenvios_recusas from anon, public, authenticated;

comment on table public.carbo_reenvios is
  'Reenvios do pós-venda: o pedido original, o caso e a etiqueta do Melhor Envio que o leva. A situação é derivada na leitura (carbo_reenvios_quadro). Escrita só pelas funções carbo_reenvio_*.';


-- ── O passo do roteiro em que o caso espera o envio ──────────────────────────
-- ⚠️ CONTRATO com `apps/atendimento/src/lib/posvendaCasos.ts` (os passos criados
-- por `enviar(...)`): o teste compara as duas listas.
create or replace function public.carbo_reenvio_passo_de_envio(p_passo text)
returns boolean language sql immutable as $$
  select coalesce(p_passo, '') in ('reenvio', 'troca');
$$;

-- O texto digitado parece um código de rastreio (e não "reenviado dia 12").
create or replace function public.carbo_reenvio_codigo_de(p text)
returns text language sql immutable as $$
  select case when btrim(coalesce(p, '')) ~ '^[A-Za-z0-9]{8,30}$' then upper(btrim(p)) end;
$$;


-- ── O caso chegou ao passo de envio: nasce o reenvio ─────────────────────────
create or replace function public.carbo_reenvio_do_caso()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.status = 'aberto' and public.carbo_reenvio_passo_de_envio(new.passo)
       and (tg_op = 'INSERT' or new.passo is distinct from old.passo) then
      insert into public.carbo_reenvios (bling_id, caso_id, motivo, origem, criado_por)
      values (new.bling_id, new.id, new.tipo, 'caso', auth.uid())
      on conflict (caso_id) where caso_id is not null do update
        set nao_enviar_em = null, nao_enviar_motivo = null, atualizado_em = now();
    elsif tg_op = 'UPDATE' and public.carbo_reenvio_passo_de_envio(old.passo)
          and not public.carbo_reenvio_passo_de_envio(new.passo)
          and coalesce(new.desfecho, '') not in ('reenvio', 'troca') then
      -- O caso SAIU do passo de envio sem enviar (voltou, mudou de tipo, foi
      -- cancelado): o reenvio sem etiqueta deixa de existir; com etiqueta, fica.
      delete from public.carbo_reenvios r
       where r.caso_id = new.id and r.me_id is null and r.rastreio is null;
    end if;
  exception when others then
    raise warning 'carbo_reenvio_do_caso: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists trg_reenvio_do_caso on public.carbo_posvenda_casos;
create trigger trg_reenvio_do_caso
  after insert or update of passo, status, desfecho on public.carbo_posvenda_casos
  for each row execute function public.carbo_reenvio_do_caso();

-- O atendente escreveu "Pedido ou rastreio do envio" ao concluir o passo.
create or replace function public.carbo_reenvio_do_hist()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if nullif(btrim(new.campos ->> 'envio'), '') is not null then
      update public.carbo_reenvios r
         set rastreio = left(btrim(new.campos ->> 'envio'), 200), atualizado_em = now()
       where r.caso_id = new.caso_id and r.me_id is null;
    end if;
  exception when others then
    raise warning 'carbo_reenvio_do_hist: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists trg_reenvio_do_hist on public.carbo_posvenda_caso_hist;
create trigger trg_reenvio_do_hist
  after insert on public.carbo_posvenda_caso_hist
  for each row when (new.campos ? 'envio')
  execute function public.carbo_reenvio_do_hist();

-- A tratativa "Reenviado" marcada à mão no Pós-venda (sem caso de reenvio).
create or replace function public.carbo_reenvio_da_tratativa()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.situacao = 'reenviado' and (tg_op = 'INSERT' or old.situacao is distinct from 'reenviado')
       and not exists (select 1 from public.carbo_reenvios r
                        where r.bling_id = new.bling_id and r.nao_enviar_em is null
                          and r.criado_em > now() - interval '60 days') then
      insert into public.carbo_reenvios (bling_id, origem, criado_por, observacao)
      values (new.bling_id, 'tratativa', auth.uid(), left(new.observacao, 2000));
    end if;
  exception when others then
    raise warning 'carbo_reenvio_da_tratativa: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists trg_reenvio_da_tratativa on public.carbo_entrega_trato;
create trigger trg_reenvio_da_tratativa
  after insert or update of situacao on public.carbo_entrega_trato
  for each row execute function public.carbo_reenvio_da_tratativa();


-- ── O que já existe entra no quadro (uma vez) ────────────────────────────────
-- Casos no passo de envio ou encerrados com reenvio/troca nos últimos 120 dias,
-- com a data em que o caso CHEGOU ao passo de envio e o que foi digitado.
insert into public.carbo_reenvios (bling_id, caso_id, motivo, origem, criado_por, criado_em, rastreio)
select k.bling_id, k.id, k.tipo, 'caso', k.aberto_por,
       coalesce((select min(h.em) from public.carbo_posvenda_caso_hist h
                  where h.caso_id = k.id and public.carbo_reenvio_passo_de_envio(h.proximo)), k.aberto_em),
       (select left(btrim(h.campos ->> 'envio'), 200) from public.carbo_posvenda_caso_hist h
         where h.caso_id = k.id and nullif(btrim(h.campos ->> 'envio'), '') is not null
         order by h.em desc limit 1)
  from public.carbo_posvenda_casos k
 where k.aberto_em > now() - interval '120 days'
   and ((k.status = 'aberto' and public.carbo_reenvio_passo_de_envio(k.passo))
        or k.desfecho in ('reenvio', 'troca'))
on conflict do nothing;

-- Tratativas "Reenviado" dos últimos 120 dias sem reenvio registrado.
insert into public.carbo_reenvios (bling_id, origem, criado_por, criado_em, observacao)
select t.bling_id, 'tratativa', t.atualizado_por, t.atualizado_em, left(t.observacao, 2000)
  from public.carbo_entrega_trato t
 where t.situacao = 'reenviado'
   and t.atualizado_em > now() - interval '120 days'
   and not exists (select 1 from public.carbo_reenvios r where r.bling_id = t.bling_id);


-- ── Os códigos que o robô da transportadora passa a acompanhar ───────────────
create or replace view public.carbo_reenvios_codigos
with (security_invoker = true) as
select coalesce(nullif(btrim(s.tracking), ''), nullif(btrim(s.self_tracking), ''),
                nullif(btrim(s.melhorenvio_tracking), ''), public.carbo_reenvio_codigo_de(r.rastreio)) as codigo,
       s.transportadora,
       r.criado_em::date as dia
  from public.carbo_reenvios r
  left join public.melhorenvio_envios s on s.me_id = r.me_id
 where r.nao_enviar_em is null
   and r.criado_em > now() - interval '120 days'
   and coalesce(nullif(btrim(s.tracking), ''), nullif(btrim(s.self_tracking), ''),
                nullif(btrim(s.melhorenvio_tracking), ''), public.carbo_reenvio_codigo_de(r.rastreio)) is not null;
revoke all on public.carbo_reenvios_codigos from anon, public, authenticated;


-- ── O casamento com a etiqueta do Melhor Envio ───────────────────────────────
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
           s.cancelado_em, s.expirado_em,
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
             when j.me_id is not null or j.codigo is not null then 'etiqueta'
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


-- ── As etiquetas que uma pessoa pode escolher para um reenvio ────────────────
create or replace function public.carbo_reenvio_candidatas(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  v jsonb;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  select x.id, x.bling_id, x.criado_em,
         nullif(regexp_replace(coalesce(e.cliente_doc, ''), '\D', '', 'g'), '') as doc,
         nullif(regexp_replace(coalesce(e.entrega_cep, ''), '\D', '', 'g'), '') as cep
    into r
    from public.carbo_reenvios x left join public.bling2_esteira e on e.bling_id = x.bling_id
   where x.id = p_id;
  if not found then raise exception 'Reenvio não encontrado.'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'me_id', s.me_id,
           'codigo', coalesce(nullif(btrim(s.tracking), ''), nullif(btrim(s.self_tracking), ''), nullif(btrim(s.melhorenvio_tracking), '')),
           'protocolo', s.protocol, 'transportadora', s.transportadora,
           'destinatario', s.destinatario_nome, 'cep', s.destinatario_cep,
           'criado_em', s.criado_em_me,
           'situacao', public.melhorenvio_situacao(s.cancelado_em, s.expirado_em, s.entregue_em, s.postado_em, s.gerado_em, s.pago_em),
           'porque', case when s.bling_id = r.bling_id then 'mesmo pedido'
                          when s.destinatario_doc = r.doc then 'mesmo documento'
                          else 'mesmo CEP' end)
           order by (s.bling_id = r.bling_id) desc nulls last, s.criado_em_me desc), '[]'::jsonb)
    into v
    from public.melhorenvio_envios s
   where s.criado_em_me >= r.criado_em - interval '30 days'
     and not exists (select 1 from public.carbo_reenvios o where o.me_id = s.me_id)
     -- A PRIMEIRA etiqueta de um pedido é o envio original dele, nunca um reenvio.
     and not (s.bling_id is not null and s.vinculo_status in ('confirmado', 'manual')
              and not exists (select 1 from public.melhorenvio_envios p
                               where p.bling_id = s.bling_id and p.me_id <> s.me_id
                                 and p.criado_em_me < s.criado_em_me))
     and (s.bling_id = r.bling_id
          or (r.doc is not null and s.destinatario_doc = r.doc)
          or (r.cep is not null and regexp_replace(coalesce(s.destinatario_cep, ''), '\D', '', 'g') = r.cep));
  return v;
end $$;


-- ── As ações da tela ─────────────────────────────────────────────────────────
create or replace function public.carbo_reenvio_exige_time()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
end $$;

-- Liga o reenvio a uma etiqueta: pelo id da etiqueta (escolhida na lista) ou
-- por um código (rastreio ou protocolo). Código que não é etiqueta do Melhor
-- Envio fica guardado como rastreio digitado.
create or replace function public.carbo_reenvio_vincular(p_id uuid, p_me_id text default null, p_codigo text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cod text := upper(btrim(coalesce(p_codigo, '')));
  v_me  text := nullif(btrim(coalesce(p_me_id, '')), '');
  v_n   int;
  v_de  uuid;
begin
  perform public.carbo_reenvio_exige_time();
  if not exists (select 1 from public.carbo_reenvios r where r.id = p_id) then
    raise exception 'Reenvio não encontrado.';
  end if;

  if v_me is null and v_cod <> '' then
    select count(*), min(s.me_id) into v_n, v_me
      from public.melhorenvio_envios s
     where v_cod in (upper(btrim(s.tracking)), upper(btrim(s.self_tracking)),
                     upper(btrim(s.melhorenvio_tracking)), upper(btrim(s.protocol)), upper(s.me_id));
    if v_n > 1 then
      raise exception 'Este código aparece em % etiquetas do Melhor Envio. Escolha a etiqueta na lista.', v_n;
    end if;
  end if;

  if v_me is null then
    if v_cod = '' then raise exception 'Informe o código de rastreio ou escolha a etiqueta.'; end if;
    update public.carbo_reenvios set rastreio = left(v_cod, 200), atualizado_em = now() where id = p_id;
    return jsonb_build_object('ok', true, 'etiqueta', false);
  end if;

  if not exists (select 1 from public.melhorenvio_envios s where s.me_id = v_me) then
    raise exception 'Etiqueta não encontrada no Melhor Envio.';
  end if;
  select r.id into v_de from public.carbo_reenvios r where r.me_id = v_me and r.id <> p_id;
  if v_de is not null then raise exception 'Esta etiqueta já está em outro reenvio.'; end if;

  update public.carbo_reenvios
     set me_id = v_me, vinculo = 'manual', vinculado_em = now(), vinculado_por = auth.uid(), atualizado_em = now()
   where id = p_id;
  delete from public.carbo_reenvios_recusas where reenvio_id = p_id and me_id = v_me;
  return jsonb_build_object('ok', true, 'etiqueta', true);
end $$;

-- Desfaz o vínculo e GUARDA a recusa: o robô não liga os dois de novo.
create or replace function public.carbo_reenvio_desvincular(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me text;
begin
  perform public.carbo_reenvio_exige_time();
  select r.me_id into v_me from public.carbo_reenvios r where r.id = p_id;
  if not found then raise exception 'Reenvio não encontrado.'; end if;
  if v_me is not null then
    insert into public.carbo_reenvios_recusas (reenvio_id, me_id, por) values (p_id, v_me, auth.uid())
    on conflict do nothing;
  end if;
  update public.carbo_reenvios
     set me_id = null, vinculo = null, vinculado_em = null, vinculado_por = null, rastreio = null, atualizado_em = now()
   where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.carbo_reenvio_nao_enviar(p_id uuid, p_motivo text default null, p_desfazer boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.carbo_reenvio_exige_time();
  if not p_desfazer and coalesce(btrim(p_motivo), '') = '' then
    raise exception 'Diga por que este reenvio não vai sair.';
  end if;
  update public.carbo_reenvios
     set nao_enviar_em = case when p_desfazer then null else now() end,
         nao_enviar_motivo = case when p_desfazer then null else left(btrim(p_motivo), 500) end,
         atualizado_em = now()
   where id = p_id;
  if not found then raise exception 'Reenvio não encontrado.'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Reenvio lançado à mão, pelo número do pedido (CZ…, número do Bling ou da loja).
create or replace function public.carbo_reenvio_criar(p_pedido text, p_motivo text default null, p_codigo text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ped text := btrim(coalesce(p_pedido, ''));
  v_n   int;
  v_bid bigint;
  v_id  uuid;
begin
  perform public.carbo_reenvio_exige_time();
  if v_ped = '' then raise exception 'Informe o pedido.'; end if;
  select count(*), min(e.bling_id) into v_n, v_bid
    from public.bling2_esteira e
   where upper(e.pedido_codigo) = upper(v_ped) or e.pedido_numero::text = v_ped or e.pedido_loja = v_ped;
  if v_n = 0 then raise exception 'Não achei o pedido % na Esteira.', v_ped; end if;
  if v_n > 1 then raise exception 'O número % aparece em % pedidos. Use o código CZ do pedido.', v_ped, v_n; end if;
  if exists (select 1 from public.carbo_reenvios r
              where r.bling_id = v_bid and r.me_id is null and r.nao_enviar_em is null) then
    raise exception 'Este pedido já tem um reenvio esperando etiqueta.';
  end if;
  insert into public.carbo_reenvios (bling_id, origem, motivo, criado_por)
  values (v_bid, 'manual', nullif(left(btrim(coalesce(p_motivo, '')), 200), ''), auth.uid())
  returning id into v_id;
  if coalesce(btrim(p_codigo), '') <> '' then
    perform public.carbo_reenvio_vincular(v_id, null, p_codigo);
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

revoke execute on function public.carbo_reenvios_quadro() from anon, public;
revoke execute on function public.carbo_reenvio_candidatas(uuid) from anon, public;
revoke execute on function public.carbo_reenvio_exige_time() from anon, public;
revoke execute on function public.carbo_reenvio_vincular(uuid, text, text) from anon, public;
revoke execute on function public.carbo_reenvio_desvincular(uuid) from anon, public;
revoke execute on function public.carbo_reenvio_nao_enviar(uuid, text, boolean) from anon, public;
revoke execute on function public.carbo_reenvio_criar(text, text, text) from anon, public;
revoke execute on function public.carbo_reenvio_do_caso() from anon, public, authenticated;
revoke execute on function public.carbo_reenvio_do_hist() from anon, public, authenticated;
revoke execute on function public.carbo_reenvio_da_tratativa() from anon, public, authenticated;
grant execute on function public.carbo_reenvios_quadro() to authenticated, service_role;
grant execute on function public.carbo_reenvio_candidatas(uuid) to authenticated, service_role;
grant execute on function public.carbo_reenvio_exige_time() to authenticated, service_role;
grant execute on function public.carbo_reenvio_vincular(uuid, text, text) to authenticated, service_role;
grant execute on function public.carbo_reenvio_desvincular(uuid) to authenticated, service_role;
grant execute on function public.carbo_reenvio_nao_enviar(uuid, text, boolean) to authenticated, service_role;
grant execute on function public.carbo_reenvio_criar(text, text, text) to authenticated, service_role;


-- ── O robô da transportadora passa a ler os códigos dos reenvios ─────────────
-- O texto é o da 20261319, com o ramo `reenv` a mais.
create or replace function public.carbo_rastreio_transp_fila(
  p_limite  int     default 25,
  p_excluir text[]  default '{}',
  p_stats   boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_fila  jsonb;
  v_stats jsonb := null;
begin
  p_limite  := least(greatest(coalesce(p_limite, 25), 1), 200);
  p_excluir := coalesce(p_excluir, '{}');

  with cards as materialized (
    select distinct on (c.cod) c.cod as codigo, e.bling_id, e.transportadora, e.etapa, e.data_pedido
      from public.bling2_esteira e
      cross join lateral (select coalesce(nullif(btrim(e.rastreio_transportadora), ''),
                                          nullif(btrim(e.rastreio), '')) as cod) c
     where c.cod is not null
       and e.etapa in ('nf_emitida', 'etiqueta', 'em_transito', 'entregue')
       and e.data_pedido >= current_date - 400
       and (e.etapa <> 'entregue' or e.data_pedido >= current_date - 45)
       and coalesce(e.canal, '') !~* 'mercado\s*livre|mercadolivre|meli|amazon|shopee'
       and coalesce(e.transportadora, '') !~* 'mandae|mandaê'
       and not exists (select 1 from public.bling_lojas l
                        where e.bling_id < 0 and l.bling_id = e.loja_id and l.plataforma_fatura is not null)
     order by c.cod, e.bling_id desc
  ),
  -- Os REENVIOS do pós-venda (20261327): a etiqueta casada, ou o código digitado.
  -- Sem `bling_id`: o que a transportadora diz do reenvio não pode ser lido
  -- como problema do envio ORIGINAL do pedido.
  reenv as materialized (
    select distinct on (x.codigo) x.codigo, null::bigint as bling_id, x.transportadora,
           'em_transito'::text as etapa, x.dia as data_pedido
      from public.carbo_reenvios_codigos x
     where not exists (select 1 from cards c where c.codigo = x.codigo)
     order by x.codigo, x.dia desc
  ),
  cand as materialized (
    select c.*, t.consultado_em, t.codigo is null as novo
      from (select * from cards union all select * from reenv) c
      left join public.carbo_rastreio_transp t on t.codigo = c.codigo
     where case
             when t.codigo is null then true
             when t.erro like 'tipo desconhecido%' then t.consultado_em < now() - interval '7 days'
             when t.situacao = 'entregue' then false
             when c.etapa = 'entregue' then
                  coalesce(t.situacao, '') not in ('devolucao', 'problema')
                  and t.consultas < 6 and t.consultado_em < now() - interval '8 hours'
             when t.situacao = 'devolucao' or c.data_pedido < current_date - 60
                  then t.consultado_em < now() - interval '24 hours'
             else t.consultado_em < now() - interval '3 hours'
           end
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'codigo', x.codigo, 'bling_id', x.bling_id, 'transportadora', x.transportadora)), '[]'::jsonb),
         case when p_stats then (select jsonb_build_object(
                'na_fila', count(*), 'nunca_consultados', count(*) filter (where novo),
                'mais_antigo', min(consultado_em)) from cand) end
    into v_fila, v_stats
    from (select * from cand
           where codigo <> all (p_excluir)
           order by novo desc, (etapa <> 'entregue') desc, consultado_em asc nulls first, codigo
           limit p_limite) x;

  return jsonb_build_object('fila', v_fila, 'stats', v_stats);
end $$;
revoke execute on function public.carbo_rastreio_transp_fila(int, text[], boolean) from anon, public, authenticated;
grant execute on function public.carbo_rastreio_transp_fila(int, text[], boolean) to service_role;


-- ── O casamento roda sozinho (SQL puro, minuto ímpar fora da grade cheia) ────
do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'carbo-reenvios-casar-5min';
    perform cron.schedule('carbo-reenvios-casar-5min', '3-59/5 * * * *',
                          $j$select public.carbo_reenvios_casar(false)$j$);
  end if;
end $c$;

notify pgrst, 'reload schema';
