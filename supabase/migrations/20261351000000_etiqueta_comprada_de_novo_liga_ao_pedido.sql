-- ═══════════════════════════════════════════════════════════════════════════
-- Etiqueta comprada de novo: liga ao pedido cuja etiqueta venceu ou foi cancelada
--
-- Medido em 30/12/2026 (supabase/consultas/etiquetas_vencidas_sao_problema.sql):
-- dos 56 pedidos com etiqueta vencida ou cancelada na coluna "Com problema",
-- 26 tinham OUTRA etiqueta do mesmo destinatário no Melhor Envio (9 já
-- entregues, 3 postadas, 14 criadas). A etiqueta nova é comprada no painel do
-- Melhor Envio, sem a marca do pedido, e nenhuma das portas da
-- `carbo_melhorenvio_conciliar` a alcança: o pedido continua mostrando a
-- etiqueta morta e aparece como problema sem ser.
--
-- O que entra aqui (a `carbo_melhorenvio_conciliar` NÃO é tocada):
--
--   carbo_melhorenvio_refeitas_pares()        quem casa com quem (interna)
--   carbo_melhorenvio_casar_refeitas(ensaio)  liga; cron de 5 em 5 min
--   carbo_melhorenvio_refeita_desfazer(me_id) desfaz um vínculo (SQL Editor)
--   carbo_melhorenvio_refeitas                o registro de cada vínculo
--   carbo_posvenda_config.etiqueta_refeita_casar   NASCE DESLIGADO
--
-- A régua:
--   · PEDIDO: cartão da Esteira cuja etiqueta eleita está morta
--     (`me_tem_ativo = false`), fora de cancelado e entregue, e sem nenhuma
--     etiqueta dele postada ou entregue.
--   · ETIQUETA: sem pedido (`bling_id` nulo, `sem_match` ou `ambiguo`), paga,
--     gerada ou postada (rascunho de carrinho não entra), viva, criada no dia
--     do pedido ou depois, e que não é de um reenvio.
--   · MESMO DESTINATÁRIO = dois dos três iguais: documento, nome, CEP.
--   · Só PAR ÚNICO dos dois lados: a etiqueta só tem esse pedido precisando de
--     etiqueta (contam também os pedidos do mesmo destinatário que ainda não
--     têm etiqueta nenhuma e os reenvios esperando etiqueta), e o pedido só tem
--     essa etiqueta livre. Disputa não liga: aparece no ensaio.
--
-- Avisos: o cartão anda quando a etiqueta liga. Carimbo de mais de 48 h não
-- avisa o cliente (`ignorado` em `carbo_msg_envios` antes de ligar), como na
-- 20261320. Carimbo recente avisa normalmente.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── O valor novo de `vinculo_via` entra no CHECK vivo ───────────────────────
do $$
declare
  r       record;
  v_lista text;
begin
  for r in
    select con.conname, pg_get_constraintdef(con.oid) as def
      from pg_constraint con
     where con.conrelid = 'public.melhorenvio_envios'::regclass and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ~ 'vinculo_via'
  loop
    if r.def ~ 'etiqueta_refeita' then
      continue;
    end if;
    select string_agg(distinct quote_literal(m[1]), ', ') into v_lista
      from regexp_matches(r.def, '''([a-z0-9_]+)''', 'g') as m;
    if v_lista is null then
      continue;
    end if;
    execute format('alter table public.melhorenvio_envios drop constraint %I', r.conname);
    execute 'alter table public.melhorenvio_envios add constraint melhorenvio_envios_vinculo_via_check '
         || 'check (vinculo_via is null or vinculo_via in (' || v_lista || ', ''etiqueta_refeita''))';
  end loop;
end $$;

alter table public.carbo_posvenda_config
  add column if not exists etiqueta_refeita_casar boolean not null default false;

-- ── O registro: uma linha por etiqueta ligada por esta regra ────────────────
create table if not exists public.carbo_melhorenvio_refeitas (
  me_id         text primary key,
  bling_id      bigint not null,
  via           text not null,
  ligado_em     timestamptz not null default now(),
  desfeito_em   timestamptz,
  observacao    text
);
create index if not exists carbo_melhorenvio_refeitas_pedido_idx
  on public.carbo_melhorenvio_refeitas (bling_id);
alter table public.carbo_melhorenvio_refeitas enable row level security;
revoke all on public.carbo_melhorenvio_refeitas from anon, public, authenticated;

create index if not exists melhorenvio_envios_sem_pedido_idx
  on public.melhorenvio_envios (criado_em_me) where bling_id is null;

-- ── Quem casa com quem ──────────────────────────────────────────────────────
-- Cada par vem com o tamanho da disputa dos dois lados; só vale 1 e 1.
create or replace function public.carbo_melhorenvio_refeitas_pares()
returns table (me_id text, bling_id bigint, via text, pedidos_da_etiqueta int, etiquetas_do_pedido int)
language sql stable security definer set search_path = public as $$
  with alvo as materialized (
    select c.bling_id, c.data_pedido
      from public.carbo_esteira_cards c
     where c.me_tem_ativo is false
       and c.etapa not in ('cancelado', 'entregue')
       and c.bling_id > 0
       and not exists (select 1 from public.melhorenvio_envios v
                        where v.bling_id = c.bling_id
                          and (v.ativo or v.postado_em is not null or v.entregue_em is not null))
  ),
  -- Quem mais poderia ser o dono de uma etiqueta livre do mesmo destinatário.
  espera as materialized (
    select c.bling_id, c.data_pedido
      from public.carbo_esteira_cards c
     where c.me_tem_ativo is null
       and c.etapa in ('confirmado', 'nf_emitida')
       and c.bling_id > 0
       and c.data_pedido > current_date - 150
    union
    select r.bling_id, k.data_pedido
      from public.carbo_reenvios r
      join public.carbo_esteira_cards k on k.bling_id = r.bling_id
     where r.me_id is null and r.nao_enviar_em is null
  ),
  precisam as materialized (
    select a.bling_id, a.data_pedido, true as e_alvo from alvo a
    union all
    select e.bling_id, e.data_pedido, false from espera e
     where not exists (select 1 from alvo a where a.bling_id = e.bling_id)
  ),
  -- Os dados do destinatário de cada pedido: o cartão e as etiquetas dele.
  dados as materialized (
    select p.bling_id,
           nullif(public.carbo_nome_chave(c.cliente), '') as nome,
           nullif(regexp_replace(coalesce(c.entrega_cep, ''), '\D', '', 'g'), '') as cep,
           nullif(regexp_replace(coalesce(c.cliente_doc, ''), '\D', '', 'g'), '') as doc
      from precisam p
      join public.carbo_esteira_cards c on c.bling_id = p.bling_id
    union
    select p.bling_id,
           nullif(public.carbo_nome_chave(v.destinatario_nome), ''),
           nullif(regexp_replace(coalesce(v.destinatario_cep, ''), '\D', '', 'g'), ''),
           nullif(regexp_replace(coalesce(v.destinatario_doc, ''), '\D', '', 'g'), '')
      from precisam p
      join public.melhorenvio_envios v on v.bling_id = p.bling_id
  ),
  chave_pedido as materialized (
    select bling_id, 'nome_cep'::text as via, nome || '|' || cep as k from dados where nome is not null and cep is not null
    union
    select bling_id, 'doc_nome', doc || '|' || nome from dados where doc is not null and nome is not null
    union
    select bling_id, 'doc_cep', doc || '|' || cep from dados where doc is not null and cep is not null
  ),
  livres as materialized (
    select s.me_id, s.criado_em_me,
           nullif(public.carbo_nome_chave(s.destinatario_nome), '') as nome,
           nullif(regexp_replace(coalesce(s.destinatario_cep, ''), '\D', '', 'g'), '') as cep,
           nullif(regexp_replace(coalesce(s.destinatario_doc, ''), '\D', '', 'g'), '') as doc
      from public.melhorenvio_envios s
     where s.bling_id is null
       and s.vinculo_status in ('sem_match', 'ambiguo')
       and s.cancelado_em is null
       and (s.expirado_em is null or s.postado_em is not null)
       and (s.pago_em is not null or s.gerado_em is not null
            or s.postado_em is not null or s.entregue_em is not null)
       and s.criado_em_me > now() - interval '150 days'
       and not exists (select 1 from public.carbo_reenvios r where r.me_id = s.me_id)
       and not exists (select 1 from public.carbo_melhorenvio_refeitas d
                        where d.me_id = s.me_id and d.desfeito_em is not null)
  ),
  chave_etiqueta as materialized (
    select me_id, 'nome_cep'::text as via, nome || '|' || cep as k from livres where nome is not null and cep is not null
    union
    select me_id, 'doc_nome', doc || '|' || nome from livres where doc is not null and nome is not null
    union
    select me_id, 'doc_cep', doc || '|' || cep from livres where doc is not null and cep is not null
  ),
  cand as materialized (
    select l.me_id, p.bling_id, p.e_alvo, min(ce.via) as via
      from chave_etiqueta ce
      join chave_pedido cp on cp.via = ce.via and cp.k = ce.k
      join livres l on l.me_id = ce.me_id
      join precisam p on p.bling_id = cp.bling_id
     where l.criado_em_me::date >= p.data_pedido
     group by l.me_id, p.bling_id, p.e_alvo
  ),
  por_etiqueta as (select c.me_id, count(distinct c.bling_id)::int as n from cand c group by c.me_id),
  por_pedido   as (select c.bling_id, count(distinct c.me_id)::int as n from cand c group by c.bling_id)
  select c.me_id, c.bling_id, c.via, e.n, p.n
    from cand c
    join por_etiqueta e on e.me_id = c.me_id
    join por_pedido p on p.bling_id = c.bling_id
   where c.e_alvo;
$$;
revoke all on function public.carbo_melhorenvio_refeitas_pares() from anon, public, authenticated;

-- ── Ligar ───────────────────────────────────────────────────────────────────
create or replace function public.carbo_melhorenvio_casar_refeitas(p_ensaio boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ligado boolean := false;
  v_pares  jsonb;
  v_res    jsonb;
  v_freio  int := 0;
  v_n      int := 0;
begin
  select coalesce(c.etiqueta_refeita_casar, false) into v_ligado
    from public.carbo_posvenda_config c where c.id;
  v_ligado := coalesce(v_ligado, false);

  if not p_ensaio and not v_ligado then
    return jsonb_build_object('ensaio', false, 'ligado', false, 'ligadas', 0);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'me_id', x.me_id, 'bling_id', x.bling_id, 'via', x.via,
           'pedidos_da_etiqueta', x.pedidos_da_etiqueta,
           'etiquetas_do_pedido', x.etiquetas_do_pedido)), '[]'::jsonb)
    into v_pares
    from public.carbo_melhorenvio_refeitas_pares() x;

  with pares as (
    select * from jsonb_to_recordset(v_pares)
      as t(me_id text, bling_id bigint, via text, pedidos_da_etiqueta int, etiquetas_do_pedido int)
  ), bons as (
    select p.*, s.gerado_em, s.postado_em, s.entregue_em, s.protocol,
           coalesce(c.pedido_codigo, c.pedido_loja) as pedido
      from pares p
      join public.melhorenvio_envios s on s.me_id = p.me_id
      left join public.carbo_esteira_cards c on c.bling_id = p.bling_id
     where p.pedidos_da_etiqueta = 1 and p.etiquetas_do_pedido = 1
  ), disputa as (
    select p.*, s.protocol, coalesce(c.pedido_codigo, c.pedido_loja) as pedido
      from pares p
      join public.melhorenvio_envios s on s.me_id = p.me_id
      left join public.carbo_esteira_cards c on c.bling_id = p.bling_id
     where not (p.pedidos_da_etiqueta = 1 and p.etiquetas_do_pedido = 1)
  )
  select jsonb_build_object(
           'ensaio', p_ensaio,
           'ligado', v_ligado,
           'ligariam', (select count(*) from bons),
           'ja_entregues', (select count(*) from bons where entregue_em is not null),
           'ja_postadas', (select count(*) from bons where entregue_em is null and postado_em is not null),
           'ainda_nao_postadas', (select count(*) from bons where entregue_em is null and postado_em is null),
           'avisos_que_saem', (select count(*) from bons
                                where coalesce(entregue_em, postado_em, gerado_em) >= now() - interval '48 hours'),
           'em_disputa', (select count(distinct bling_id) from disputa),
           'lista', coalesce((select jsonb_agg(jsonb_build_object(
                       'pedido', b.pedido, 'etiqueta', b.protocol, 'por', b.via,
                       'situacao', case when b.entregue_em is not null then 'entregue'
                                        when b.postado_em is not null then 'postada'
                                        else 'gerada' end) order by b.pedido)
                     from (select * from bons order by pedido limit 80) b), '[]'::jsonb),
           'disputas', coalesce((select jsonb_agg(jsonb_build_object(
                       'pedido', d.pedido, 'etiqueta', d.protocol,
                       'pedidos_da_etiqueta', d.pedidos_da_etiqueta,
                       'etiquetas_do_pedido', d.etiquetas_do_pedido) order by d.pedido)
                     from (select * from disputa order by pedido limit 80) d), '[]'::jsonb))
    into v_res;

  if p_ensaio then
    return v_res;
  end if;

  -- O FREIO vem antes: carimbo de mais de 48 h não avisa o cliente.
  with pares as (
    select * from jsonb_to_recordset(v_pares)
      as t(me_id text, bling_id bigint, via text, pedidos_da_etiqueta int, etiquetas_do_pedido int)
  ), ins as (
    insert into public.carbo_msg_envios (bling_id, etapa, status, motivo, telefone, enviado_em)
    select distinct p.bling_id, x.etapa, 'ignorado',
           'freio 20261351: etiqueta comprada de novo, postada ou entregue há mais de 48 h',
           c.cliente_fone, now()
      from pares p
      join public.melhorenvio_envios s on s.me_id = p.me_id
      left join public.carbo_esteira_cards c on c.bling_id = p.bling_id
     cross join (values ('em_transito'), ('saiu_entrega'), ('entregue')) as x(etapa)
     where p.pedidos_da_etiqueta = 1 and p.etiquetas_do_pedido = 1
       and case x.etapa
             when 'entregue' then s.entregue_em < now() - interval '48 hours'
             else s.entregue_em is not null or s.postado_em < now() - interval '48 hours'
           end
    on conflict do nothing
    returning 1)
  select count(*) into v_freio from ins;

  with pares as (
    select * from jsonb_to_recordset(v_pares)
      as t(me_id text, bling_id bigint, via text, pedidos_da_etiqueta int, etiquetas_do_pedido int)
  ), upd as (
    update public.melhorenvio_envios s
       set bling_id = p.bling_id, vinculo_status = 'confirmado',
           vinculo_via = 'etiqueta_refeita', vinculo_em = now(), atualizado_em = now()
      from pares p
     where s.me_id = p.me_id
       and p.pedidos_da_etiqueta = 1 and p.etiquetas_do_pedido = 1
       and s.bling_id is null
       and s.vinculo_status in ('sem_match', 'ambiguo')
    returning s.me_id, s.bling_id, p.via
  ), reg as (
    insert into public.carbo_melhorenvio_refeitas (me_id, bling_id, via)
    select u.me_id, u.bling_id, u.via from upd u
    on conflict (me_id) do update
       set bling_id = excluded.bling_id, via = excluded.via, ligado_em = now()
    returning 1)
  select count(*) into v_n from reg;

  return v_res || jsonb_build_object('ligadas', v_n, 'avisos_freados', v_freio);
end $$;
revoke all on function public.carbo_melhorenvio_casar_refeitas(boolean) from anon, public, authenticated;

-- ── Desfazer um vínculo (SQL Editor) ────────────────────────────────────────
-- A etiqueta volta a ficar sem pedido e esta regra não a liga de novo.
create or replace function public.carbo_melhorenvio_refeita_desfazer(p_me_id text, p_observacao text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_pedido bigint;
begin
  select d.bling_id into v_pedido
    from public.carbo_melhorenvio_refeitas d
   where d.me_id = p_me_id and d.desfeito_em is null;
  if v_pedido is null then
    return jsonb_build_object('ok', false, 'motivo', 'etiqueta não foi ligada por esta regra');
  end if;

  update public.melhorenvio_envios s
     set bling_id = null, vinculo_status = 'sem_match', vinculo_via = null,
         vinculo_em = now(), atualizado_em = now()
   where s.me_id = p_me_id and s.vinculo_via = 'etiqueta_refeita';

  update public.carbo_melhorenvio_refeitas d
     set desfeito_em = now(), observacao = p_observacao
   where d.me_id = p_me_id;

  -- O cartão do pedido é recalculado na próxima rodada do robô da Esteira.
  if to_regclass('public.carbo_esteira_pendentes') is not null then
    insert into public.carbo_esteira_pendentes (bling_id) values (v_pedido) on conflict do nothing;
  end if;

  return jsonb_build_object('ok', true, 'pedido', v_pedido);
end $$;
revoke all on function public.carbo_melhorenvio_refeita_desfazer(text, text) from anon, public, authenticated;

-- ── O agendamento (SQL puro; só liga com o interruptor ligado) ──────────────
do $$
declare j bigint;
begin
  if to_regnamespace('cron') is null then
    return;
  end if;
  for j in select jobid from cron.job where jobname = 'melhorenvio-refeitas-5min' loop
    perform cron.unschedule(j);
  end loop;
  perform cron.schedule('melhorenvio-refeitas-5min', '1-59/5 * * * *',
    'select public.carbo_melhorenvio_casar_refeitas(false);');
end $$;
