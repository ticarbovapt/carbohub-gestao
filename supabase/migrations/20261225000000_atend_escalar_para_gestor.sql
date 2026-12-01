-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — ESCALAR PARA O GESTOR, e as ações de devolução da
-- Shopee só para gestor (docs/atendimento-celula/PLANO.md).
--
-- Pedido do dono do processo (01/12/2026): "quero os botões mas só quem pode
-- usar é gestor, o atendente escala o caso para o gestor verificar e tomar
-- alguma decisão… o botão escalar é uma notificação, uma aba de casos
-- escalados aguardando… marco como resolvido… as métricas não vão fuder ele
-- nesses casos".
--
--   carbo_atend_escalados             cada escalada (aberta · resolvida · cancelada)
--   carbo_atend_escalar(...)          o atendente escala (motivo obrigatório) → aviso aos gestores
--   carbo_atend_escalado_resolver     o GESTOR marca resolvido (nota opcional) → aviso a quem escalou
--   carbo_atend_escalado_cancelar     quem escalou (ou o gestor) desfaz
--   carbo_atend_escalados_lista       a aba Escalados (gestor vê tudo; os outros, o que escalaram)
--   carbo_atend_escalado_de           a etiqueta "escalado" nas telas do item
--   carbo_atendimento_rodadas         as MÉTRICAS ignoram a rodada que esperou com o
--                                     item escalado (wrapper sobre `_todas`)
--   carga e Minha fila                o escalado sai da carga e da fila de quem escalou
--   shopee_posvenda_acoes + carbo_shopee_posvenda_preparar_acao
--                                     aceitar/propor/aceitar proposta/contestar a
--                                     devolução: SÓ GESTOR (`carbo_atendimento_gestor()`)
--
-- ⚠️ Escalar NÃO muda dono nem status do item: a tela do SAC fica como está, só
--    ganha a etiqueta. Quem trata é o gestor, pela tela normal do item.
-- ⚠️ A chave do item (`ref`) por origem:
--      whatsapp          <numero_id>:<wa_id>
--      ml_reclamacao     <claim_id>          ml_conversa      <pack_id>:<seller_id>
--      shopee_devolucao  <return_sn>         shopee_conversa  <conversation_id>
-- ⚠️ Tolerante: o que não der certo vai a `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create table if not exists public.carbo_atend_escalados (
  id             uuid primary key default gen_random_uuid(),
  origem         text not null check (origem in ('whatsapp', 'ml_reclamacao', 'ml_conversa',
                                                 'shopee_devolucao', 'shopee_conversa')),
  ref            text not null,
  titulo         text,
  detalhe        text,
  motivo         text not null,
  status         text not null default 'aberto' check (status in ('aberto', 'resolvido', 'cancelado')),
  escalado_por   uuid,
  escalado_em    timestamptz not null default now(),
  fechado_por    uuid,
  fechado_em     timestamptz,
  nota           text
);
create unique index if not exists carbo_atend_escalados_aberto_uq
  on public.carbo_atend_escalados (origem, ref) where status = 'aberto';
create index if not exists carbo_atend_escalados_status_idx
  on public.carbo_atend_escalados (status, escalado_em desc);
create index if not exists carbo_atend_escalados_ref_idx
  on public.carbo_atend_escalados (origem, ref, escalado_em desc);
alter table public.carbo_atend_escalados enable row level security;
revoke all on public.carbo_atend_escalados from anon, authenticated;

create or replace function public.carbo_atend_escalado_aberto(p_origem text, p_ref text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.carbo_atend_escalados e
                  where e.origem = p_origem and e.ref = p_ref and e.status = 'aberto');
$$;
revoke execute on function public.carbo_atend_escalado_aberto(text, text) from anon, public;
grant execute on function public.carbo_atend_escalado_aberto(text, text) to authenticated, service_role;

-- A origem e a chave de um item da visão de marketplace.
create or replace function public.carbo_atend_mkt_origem(p_plataforma text, p_tipo text)
returns text
language sql immutable set search_path = public as $$
  select case when p_plataforma like 'mercadolivre%' then 'ml_' || p_tipo else 'shopee_' || p_tipo end;
$$;
create or replace function public.carbo_atend_mkt_chave(p_plataforma text, p_tipo text, p_ref text, p_seller bigint)
returns text
language sql immutable set search_path = public as $$
  select case when p_plataforma like 'mercadolivre%' and p_tipo = 'conversa'
              then p_ref || ':' || p_seller::text else p_ref end;
$$;

-- ── Escalar ────────────────────────────────────────────────────────────────
create or replace function public.carbo_atend_escalar(p_origem text, p_ref text, p_motivo text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_eu     uuid := auth.uid();
  v_tit    text;
  v_det    text;
  v_id     uuid;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_nome   text;
  v_a      text; v_b text;
begin
  perform public.carbo_atend_exige_app();
  if v_motivo is null then
    raise exception 'Diga em uma linha por que está escalando.' using errcode = '22023';
  end if;

  -- O título e o detalhe são o retrato do item agora (para a lista não ter de
  -- ler seis tabelas).
  if p_origem = 'whatsapp' then
    v_a := split_part(p_ref, ':', 1); v_b := split_part(p_ref, ':', 2);
    select coalesce(nullif(btrim(r.cliente_pedido), ''), nullif(btrim(ct.nome), ''), '+' || v_b),
           coalesce(n.rotulo, 'WhatsApp')
      into v_tit, v_det
      from (select 1) x
      left join public.carbo_wa_resumo r on r.numero_id = v_a and r.wa_id = v_b
      left join public.carbo_wa_contatos ct on ct.numero_id = v_a and ct.wa_id = v_b
      left join public.carbo_wa_numeros n on n.phone_number_id = v_a;
  elsif p_origem = 'ml_reclamacao' then
    select coalesce(c.titulo, 'Reclamação ' || c.claim_id), 'Mercado Livre · reclamação ' || c.claim_id
      into v_tit, v_det from public.ml_posvenda_claims c where c.claim_id::text = p_ref;
  elsif p_origem = 'ml_conversa' then
    select coalesce((select p.comprador from public.ml_posvenda_pedidos(array[pk.pack_id]) p limit 1),
                    'Pedido ' || pk.pack_id), 'Mercado Livre · conversa do pedido ' || pk.pack_id
      into v_tit, v_det from public.ml_posvenda_packs pk
     where pk.pack_id || ':' || pk.seller_id = p_ref;
  elsif p_origem = 'shopee_devolucao' then
    select coalesce(d.comprador, 'Devolução ' || d.return_sn), 'Shopee · devolução ' || d.return_sn
      into v_tit, v_det from public.shopee_posvenda_devolucoes d where d.return_sn = p_ref;
  elsif p_origem = 'shopee_conversa' then
    select coalesce(c.comprador, 'Conversa'), 'Shopee · chat' || coalesce(' · pedido ' || c.pedido, '')
      into v_tit, v_det from public.shopee_posvenda_conversas c where c.conversation_id = p_ref;
  else
    raise exception 'Origem desconhecida: %', p_origem using errcode = '22023';
  end if;
  if v_det is null then
    raise exception 'Não achei o item para escalar.' using errcode = 'P0002';
  end if;

  if public.carbo_atend_escalado_aberto(p_origem, p_ref) then
    raise exception 'Já está escalado.' using errcode = 'P0001';
  end if;

  insert into public.carbo_atend_escalados (origem, ref, titulo, detalhe, motivo, escalado_por)
  values (p_origem, p_ref, v_tit, v_det, left(v_motivo, 1000), v_eu)
  returning id into v_id;

  select full_name into v_nome from public.profiles where id = v_eu;
  insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
  select p.id, 'atend_escalado',
         '🆙 Escalado para você · ' || coalesce(v_tit, 'atendimento'),
         coalesce(v_nome, 'Alguém') || ': ' || left(v_motivo, 200),
         'atend_escalado', v_id::text, false
    from public.profiles p
   where 'carbo_atendimento' = any (coalesce(p.allowed_interfaces, '{}'))
     and public.carbo_is_gestor(p.id)
     and p.id is distinct from v_eu;

  return jsonb_build_object('id', v_id);
end $$;
revoke execute on function public.carbo_atend_escalar(text, text, text) from anon, public;
grant execute on function public.carbo_atend_escalar(text, text, text) to authenticated;

create or replace function public.carbo_atend_escalado_resolver(p_id uuid, p_nota text default null)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare e public.carbo_atend_escalados;
begin
  if not public.carbo_atendimento_gestor() then
    raise exception 'Só o gestor resolve um escalado.' using errcode = '42501';
  end if;
  update public.carbo_atend_escalados
     set status = 'resolvido', fechado_por = auth.uid(), fechado_em = now(),
         nota = nullif(btrim(coalesce(p_nota, '')), '')
   where id = p_id and status = 'aberto'
  returning * into e;
  if e.id is null then
    raise exception 'Este escalado não está mais aberto.' using errcode = 'P0001';
  end if;
  if e.escalado_por is not null and e.escalado_por is distinct from auth.uid() then
    insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
    values (e.escalado_por, 'atend_escalado_resolvido',
            '✅ Escalado resolvido · ' || coalesce(e.titulo, 'atendimento'),
            coalesce(left(e.nota, 200), 'O gestor resolveu.'),
            'atend_escalado', e.id::text, false);
  end if;
end $$;
revoke execute on function public.carbo_atend_escalado_resolver(uuid, text) from anon, public;
grant execute on function public.carbo_atend_escalado_resolver(uuid, text) to authenticated;

create or replace function public.carbo_atend_escalado_cancelar(p_id uuid)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_por uuid;
begin
  perform public.carbo_atend_exige_app();
  select escalado_por into v_por from public.carbo_atend_escalados where id = p_id and status = 'aberto' for update;
  if not found then
    raise exception 'Este escalado não está mais aberto.' using errcode = 'P0001';
  end if;
  if v_por is distinct from auth.uid() and not public.carbo_atendimento_gestor() then
    raise exception 'Só quem escalou (ou o gestor) desfaz.' using errcode = '42501';
  end if;
  update public.carbo_atend_escalados
     set status = 'cancelado', fechado_por = auth.uid(), fechado_em = now()
   where id = p_id;
end $$;
revoke execute on function public.carbo_atend_escalado_cancelar(uuid) from anon, public;
grant execute on function public.carbo_atend_escalado_cancelar(uuid) to authenticated;

-- A aba Escalados. Gestor vê todos; os outros, o que ELES escalaram.
create or replace function public.carbo_atend_escalados_lista(
  p_status text default 'aberto', p_pagina int default 1, p_por_pagina int default 50)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_eu     uuid := auth.uid();
  v_gestor boolean := public.carbo_atendimento_gestor();
  v_st     text := coalesce(nullif(p_status, ''), 'aberto');
  v_por    int := greatest(1, least(coalesce(p_por_pagina, 50), 100));
  v_off    int := (greatest(1, coalesce(p_pagina, 1)) - 1) * v_por;
  v_res    jsonb;
begin
  perform public.carbo_atend_exige_app();
  if v_st not in ('aberto', 'fechado') then
    raise exception 'Status desconhecido: %', v_st using errcode = '22023';
  end if;
  with base as (
    select e.* from public.carbo_atend_escalados e
     where (v_gestor or e.escalado_por = v_eu)
       and (case when v_st = 'aberto' then e.status = 'aberto' else e.status <> 'aberto' end)
  ), pag as (
    select * from base
     order by case when v_st = 'aberto' then escalado_em end asc,
              case when v_st <> 'aberto' then fechado_em end desc nulls last, id
     limit v_por offset v_off
  )
  select jsonb_build_object(
    'gestor', v_gestor, 'eu', v_eu, 'status', v_st,
    'total', (select count(*) from base),
    'abertos', (select count(*) from public.carbo_atend_escalados e
                 where e.status = 'aberto' and (v_gestor or e.escalado_por = v_eu)),
    'pagina', greatest(1, coalesce(p_pagina, 1)), 'por_pagina', v_por,
    'itens', coalesce((select jsonb_agg(jsonb_build_object(
                'id', p.id, 'origem', p.origem, 'ref', p.ref, 'titulo', p.titulo, 'detalhe', p.detalhe,
                'motivo', p.motivo, 'status', p.status, 'escalado_em', p.escalado_em,
                'escalado_por', p.escalado_por,
                'escalado_por_nome', (select pr.full_name from public.profiles pr where pr.id = p.escalado_por),
                'fechado_em', p.fechado_em,
                'fechado_por_nome', (select pr.full_name from public.profiles pr where pr.id = p.fechado_por),
                'nota', p.nota)
              order by case when v_st = 'aberto' then p.escalado_em end asc,
                       case when v_st <> 'aberto' then p.fechado_em end desc nulls last, p.id)
              from pag p), '[]'::jsonb)
  ) into v_res;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_escalados_lista(text, int, int) from anon, public;
grant execute on function public.carbo_atend_escalados_lista(text, int, int) to authenticated;

-- A etiqueta nas telas do item: o escalado aberto (ou nada) + se quem olha é gestor.
create or replace function public.carbo_atend_escalado_de(p_origem text, p_ref text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.carbo_atend_exige_app();
  select jsonb_build_object('id', e.id, 'motivo', e.motivo, 'escalado_em', e.escalado_em,
                            'escalado_por', e.escalado_por,
                            'escalado_por_nome', (select pr.full_name from public.profiles pr where pr.id = e.escalado_por))
    into v
    from public.carbo_atend_escalados e
   where e.origem = p_origem and e.ref = p_ref and e.status = 'aberto';
  return jsonb_build_object('escalado', v, 'gestor', public.carbo_atendimento_gestor(), 'eu', auth.uid());
end $$;
revoke execute on function public.carbo_atend_escalado_de(text, text) from anon, public;
grant execute on function public.carbo_atend_escalado_de(text, text) to authenticated;

-- Os avisos novos moram em "Avisos para você" (dirigidos à pessoa).
do $n$
begin
  insert into public.carbo_notif_tipos (tipo, referencia, aba, rotulo, descricao) values
    ('atend_escalado', '', 'pessoal', 'Atendimento escalado', 'Um atendente escalou um atendimento para o gestor.'),
    ('atend_escalado_resolvido', '', 'pessoal', 'Seu escalado foi resolvido', 'O gestor resolveu um atendimento que a pessoa escalou.')
  on conflict (tipo, referencia) do nothing;
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261225000000', 'carbo_notif_tipos', false, sqlerrm);
end $n$;

-- ── As MÉTRICAS ignoram a rodada que esperou com o item escalado ──────────
-- `carbo_atendimento_rodadas` vira `_todas` e no lugar nasce um wrapper com a
-- MESMA assinatura: os dois painéis e o detalhe por pessoa passam a ler sem as
-- rodadas cuja espera cruzou um escalado (aberto, ou entre escalar e fechar).
do $r$
begin
  if to_regprocedure('public.carbo_atendimento_rodadas_todas(timestamptz, text)') is null then
    alter function public.carbo_atendimento_rodadas(timestamptz, text) rename to carbo_atendimento_rodadas_todas;
  end if;
  execute $f$
    create or replace function public.carbo_atendimento_rodadas(p_desde timestamptz, p_numero text)
    returns table (
      numero_id text, wa_id text, idx bigint, ep bigint,
      inicio timestamptz, inicio_pede timestamptz, ultimo_cliente_em timestamptz, ultimo_pede_em timestamptz,
      proxima_em timestamptz, pede boolean, n_msgs bigint, n_pede bigint,
      textos text, ultimo_texto text, ultimo_tipo text,
      respondido_em timestamptz, resp_pessoa text, resp_nome text,
      n_humanos bigint, ultimo_humano_em timestamptz,
      mark_em timestamptz, mark_status text, mark_por text, mark_por_nome text,
      desfecho text, primeira_do_ep boolean, respondida_depois boolean
    )
    language sql stable set search_path = public as $b$
      select r.* from public.carbo_atendimento_rodadas_todas(p_desde, p_numero) r
       where not exists (
         select 1 from public.carbo_atend_escalados e
          where e.origem = 'whatsapp' and e.ref = r.numero_id || ':' || r.wa_id
            and e.status <> 'cancelado'
            and e.escalado_em <= coalesce(r.respondido_em, r.proxima_em, now())
            and coalesce(e.fechado_em, 'infinity'::timestamptz) >= r.inicio)
    $b$
  $f$;
  revoke execute on function public.carbo_atendimento_rodadas(timestamptz, text) from anon, public, authenticated;
  revoke execute on function public.carbo_atendimento_rodadas_todas(timestamptz, text) from anon, public, authenticated;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261225000000', 'métricas sem escalados', true, 'carbo_atendimento_rodadas agora filtra');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261225000000', 'métricas sem escalados', false, sqlerrm);
end $r$;

-- ── Carga e Minha fila: o escalado sai de quem escalou ────────────────────
create or replace function public.carbo_atend_carga(p_user uuid)
returns int
language sql stable security definer set search_path = public as $$
  select (
    select count(*)
      from public.carbo_wa_atendimento a
      join public.carbo_atend_filas f on f.numero_id = a.numero_id and f.tipo = 'whatsapp'
      left join public.carbo_wa_resumo r on r.numero_id = a.numero_id and r.wa_id = a.wa_id
     where a.responsavel = p_user
       and coalesce(r.ultima_em, a.atualizado_em) >= now() - interval '30 days'
       and (a.status not in ('aguardando','resolvido')
            or coalesce(r.ultima_entrada_em > a.desde, false))
       and not public.carbo_atend_escalado_aberto('whatsapp', a.numero_id || ':' || a.wa_id)
  )::int + (
    select count(*)
      from public.carbo_posvenda_casos c
     where c.responsavel = p_user and c.status = 'aberto'
       and coalesce(c.estado, 'em_atendimento') = 'em_atendimento'
  )::int + (
    select count(*) from public.carbo_atend_mkt_itens i
     where i.responsavel = p_user and i.esperando
       and not public.carbo_atend_escalado_aberto(public.carbo_atend_mkt_origem(i.plataforma, i.tipo),
                                                  public.carbo_atend_mkt_chave(i.plataforma, i.tipo, i.ref, i.seller_id))
  )::int;
$$;
revoke execute on function public.carbo_atend_carga(uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_carga(uuid) to service_role;

create or replace function public.carbo_atend_minha_fila(p_limite int default 50)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_eu  uuid := auth.uid();
  v_lim int := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_hoje date := public.carbo_atend_hoje();
  v_res jsonb;
begin
  perform public.carbo_atend_exige_app();

  with conv as (
    select a.numero_id, a.wa_id, a.status, a.desde,
           coalesce(nullif(btrim(rr.cliente_pedido), ''), nullif(btrim(ct.nome), '')) as nome,
           rr.ultima_em, rr.ultima_texto, rr.ultima_direcao,
           (select min(t) from unnest(rr.pendentes_em) t
             where t > coalesce(greatest(rr.ultima_resposta_em,
                                         case when a.status = 'resolvido' then a.desde end),
                                '-infinity'::timestamptz)) as espera_desde,
           nu.rotulo as numero_rotulo
      from public.carbo_wa_atendimento a
      join public.carbo_atend_filas f on f.numero_id = a.numero_id and f.tipo = 'whatsapp'
      left join public.carbo_wa_resumo rr on rr.numero_id = a.numero_id and rr.wa_id = a.wa_id
      left join public.carbo_wa_contatos ct on ct.numero_id = a.numero_id and ct.wa_id = a.wa_id
      left join public.carbo_wa_numeros nu on nu.phone_number_id = a.numero_id
     where a.responsavel = v_eu
       and coalesce(rr.ultima_em, a.atualizado_em) >= now() - interval '30 days'
       and (a.status not in ('aguardando','resolvido') or coalesce(rr.ultima_entrada_em > a.desde, false))
       and not public.carbo_atend_escalado_aberto('whatsapp', a.numero_id || ':' || a.wa_id)
  ), casos as (
    select c.id, c.bling_id, c.tipo, c.passo, c.estado, c.aberto_em, c.atualizado_em,
           e.cliente, e.pedido_loja
      from public.carbo_posvenda_casos c
      left join public.carbo_esteira_cards e on e.bling_id = c.bling_id
     where c.responsavel = v_eu and c.status = 'aberto'
  ), mkt as (
    select i.plataforma, i.tipo, i.ref, i.seller_id,
           i.titulo,
           case when i.plataforma like 'mercadolivre%' and i.tipo = 'conversa'
                then (select left(m.texto, 140) from public.ml_posvenda_pack_msgs m
                       where m.pack_id = i.ref and m.seller_id = i.seller_id
                       order by m.enviada_em desc nulls last limit 1)
                else left(i.texto, 140) end as texto,
           i.prazo, i.quando, i.pedido, i.comprador
      from public.carbo_atend_mkt_itens i
     where i.responsavel = v_eu and i.esperando
       and not public.carbo_atend_escalado_aberto(public.carbo_atend_mkt_origem(i.plataforma, i.tipo),
                                                  public.carbo_atend_mkt_chave(i.plataforma, i.tipo, i.ref, i.seller_id))
  ), mkt_pag as (
    select * from mkt order by prazo asc nulls last, quando asc nulls last limit v_lim
  ), mkt_j as (
    select z.*, coalesce(z.comprador,
             case when z.plataforma like 'mercadolivre%'
                  then (select p.comprador from public.ml_posvenda_pedidos(array[z.pedido]) p limit 1) end) as comprador2
      from mkt_pag z
  )
  select jsonb_build_object(
    'membro', (select jsonb_build_object(
                  'papel', m.papel, 'ativo', m.ativo, 'pausado', m.pausado,
                  'pausado_desde', m.pausado_desde, 'capacidade', m.capacidade,
                  'disponivel', public.carbo_atend_disponivel(m.user_id),
                  'ausencia', (select jsonb_build_object('motivo', a.motivo, 'de', a.de, 'ate', a.ate)
                                 from public.carbo_atend_ausencias a
                                where a.user_id = m.user_id and a.cancelada_em is null
                                  and v_hoje between a.de and a.ate
                                order by a.ate desc limit 1),
                  'filas', (select coalesce(jsonb_agg(q.rotulo order by q.ordem), '[]'::jsonb)
                              from public.carbo_atend_membro_filas mf
                              join public.carbo_atend_filas q on q.codigo = mf.fila
                             where mf.user_id = m.user_id))
                 from public.carbo_atend_membros m where m.user_id = v_eu),
    'conversas_total', (select count(*) from conv),
    'esperando', (select count(*) from conv where espera_desde is not null),
    'conversas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.espera_desde asc nulls last, x.ultima_em desc), '[]'::jsonb)
                    from (select * from conv order by espera_desde asc nulls last, ultima_em desc limit v_lim) x),
    'casos_total', (select count(*) from casos),
    'casos', (select coalesce(jsonb_agg(to_jsonb(y) order by y.atualizado_em asc), '[]'::jsonb)
                from (select * from casos order by atualizado_em asc limit v_lim) y),
    'marketplace_total', (select count(*) from mkt),
    'marketplace', (select coalesce(jsonb_agg(jsonb_build_object(
                       'plataforma', z.plataforma, 'tipo', z.tipo, 'ref', z.ref, 'seller_id', z.seller_id,
                       'titulo', z.titulo, 'texto', z.texto, 'prazo', z.prazo, 'quando', z.quando,
                       'pedido', z.pedido, 'comprador', z.comprador2)
                     order by z.prazo asc nulls last, z.quando asc nulls last), '[]'::jsonb)
                      from mkt_j z),
    'ml_total', (select count(*) from mkt where plataforma like 'mercadolivre%'),
    'ml', (select coalesce(jsonb_agg(jsonb_build_object(
              'tipo', z.tipo, 'ref', z.ref, 'seller_id', z.seller_id, 'titulo', z.titulo, 'texto', z.texto,
              'prazo', z.prazo, 'quando', z.quando, 'pedido', z.pedido, 'comprador', z.comprador2)
            order by z.prazo asc nulls last, z.quando asc nulls last), '[]'::jsonb)
             from mkt_j z where z.plataforma like 'mercadolivre%')
  ) into v_res;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_minha_fila(int) from anon, public;
grant execute on function public.carbo_atend_minha_fila(int) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
-- Shopee: agir na DEVOLUÇÃO — só gestor
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.shopee_posvenda_acoes (
  id         bigserial primary key,
  em         timestamptz not null default now(),
  return_sn  text not null,
  acao       text not null check (acao in ('aceitar', 'propor', 'aceitar_proposta', 'contestar')),
  por        uuid,
  corpo      jsonb,
  ok         boolean not null,
  http       int,
  resposta   jsonb
);
create index if not exists shopee_posvenda_acoes_sn_idx on public.shopee_posvenda_acoes (return_sn, em desc);
alter table public.shopee_posvenda_acoes enable row level security;
revoke all on public.shopee_posvenda_acoes from anon, authenticated;

-- A edge function pergunta COM o JWT de quem clicou: gestor + a devolução existe.
create or replace function public.carbo_shopee_posvenda_preparar_acao(p_return_sn text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d public.shopee_posvenda_devolucoes;
begin
  if not public.carbo_atendimento_gestor() then
    raise exception 'Só o gestor decide a devolução. Use "Escalar para o gestor".' using errcode = '42501';
  end if;
  select * into d from public.shopee_posvenda_devolucoes where return_sn = p_return_sn;
  if not found then
    raise exception 'Devolução % não está no espelho.', p_return_sn using errcode = 'P0002';
  end if;
  return jsonb_build_object('return_sn', d.return_sn, 'status', d.status, 'valor', d.valor);
end $$;
revoke execute on function public.carbo_shopee_posvenda_preparar_acao(text) from anon, public;
grant execute on function public.carbo_shopee_posvenda_preparar_acao(text) to authenticated;

create or replace function public.shopee_posvenda_acao_registrar(
  p_return_sn text, p_acao text, p_por uuid, p_corpo jsonb, p_ok boolean, p_http int, p_resposta jsonb)
returns void
language sql volatile security definer set search_path = public as $$
  insert into public.shopee_posvenda_acoes (return_sn, acao, por, corpo, ok, http, resposta)
  values (p_return_sn, p_acao, p_por, p_corpo, p_ok, p_http, p_resposta);
$$;
revoke execute on function public.shopee_posvenda_acao_registrar(text, text, uuid, jsonb, boolean, int, jsonb) from anon, public, authenticated;
grant execute on function public.shopee_posvenda_acao_registrar(text, text, uuid, jsonb, boolean, int, jsonb) to service_role;

notify pgrst, 'reload schema';
