-- ═══════════════════════════════════════════════════════════════════════════
-- Shopee: quem espera resposta, de verdade (22/12/2026)
--
-- Queixa do dono do processo: a aba Mensagens de atendimento…/shopee marcava
-- "Você responde" em conversa que não tinha o que responder ou que não dava
-- para responder, e não havia como tirá-la da fila pelo sistema.
--
--   1. Quem só abriu o chat pelo anúncio (a Shopee manda o cartão do produto,
--      sem texto) NÃO espera resposta: `shopee_msg_pede`.
--   2. Resposta AUTOMÁTICA da loja não encerra a espera (a regra das
--      Conversas do WhatsApp: só resposta de gente): `shopee_msg_automatica`.
--   3. Comprador que BLOQUEOU a loja (a Shopee recusa o envio) sai da fila
--      (`bloqueada_em`) e volta se escrever de novo.
--   4. "Marcar como tratada" (`carbo_shopee_posvenda_conversa_tratar`): sai da
--      fila com quem, quando e por quê; volta se o comprador escrever depois.
--   5. UMA regra para a tela, a carga, a Minha fila, a distribuição, o Ao vivo
--      e a bolinha do menu: `shopee_conversa_situacao(c)`. A visão
--      `carbo_atend_mkt_itens` passa a chamá-la (troca do ÚLTIMO ramo no texto
--      vivo; não bateu ⇒ `carbo_migracao_log` com ok = false e a visão fica).
--
-- ⚠️ As mensagens mandam quando estão em dia (`msgs_ate >= ultima_em`); quando
--    a lista da Shopee é mais nova que as mensagens lidas, vale a lista.
-- ⚠️ Mudou a regra? É só `shopee_conversa_situacao`. O espelho na tela é
--    `apps/atendimento/src/lib/shopeeChat.ts` (só rótulos).
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.shopee_posvenda_conversas
  add column if not exists tratada_em        timestamptz,
  add column if not exists tratada_por       uuid,
  add column if not exists tratada_motivo    text,
  add column if not exists bloqueada_em      timestamptz,
  add column if not exists comprador_pede_em timestamptz,
  add column if not exists espera_desde      timestamptz,
  add column if not exists ultima_loja_em    timestamptz,
  add column if not exists lida_aqui_em      timestamptz,
  add column if not exists relida_em         timestamptz;

alter table public.shopee_posvenda_estado
  add column if not exists tela_lista_em timestamptz;

-- A Shopee aceita até 600 caracteres por mensagem de texto.
alter table public.shopee_posvenda_config alter column max_caracteres set default 600;
update public.shopee_posvenda_config set max_caracteres = 600 where max_caracteres > 600;

create table if not exists public.shopee_posvenda_conversa_hist (
  id               bigserial primary key,
  em               timestamptz not null default now(),
  conversation_id  text not null,
  acao             text not null check (acao in ('tratada', 'reaberta', 'bloqueada', 'lida')),
  por              uuid,
  motivo           text
);
create index if not exists shopee_posvenda_conversa_hist_idx
  on public.shopee_posvenda_conversa_hist (conversation_id, em desc);
alter table public.shopee_posvenda_conversa_hist enable row level security;
revoke all on public.shopee_posvenda_conversa_hist from anon, authenticated;

-- Mensagem do comprador que pede resposta. Cartão de produto (o que a Shopee
-- manda quando ele abre o chat pelo anúncio) e figurinha, sozinhos, não pedem.
-- ⚠️ Tipos da documentação da Shopee (FAQ 65): `item`/`product`/`product_new`
--    são o cartão; `faq*`, `crm_*`, `official_chat_*`, `logistics_*`, `rr_*` e os
--    cartões de avaliação/devolução são gerados pela Shopee.
create or replace function public.shopee_msg_pede(p_tipo text)
returns boolean
language sql immutable set search_path = public as $$
  select not public.shopee_msg_sistema(p_tipo)
     and coalesce(p_tipo, '') not in ('item', 'product', 'product_new', 'sticker', 'rating_card', 'return_refund_card')
     and coalesce(p_tipo, '') !~ '^(faq|crm_|official_chat|logistics_|rr_)';
$$;

-- Mensagem da loja que NÃO foi escrita por gente: a Shopee marca a resposta
-- automática no `status` (`auto_reply`, `offwork_autoreply`); `source` diz de
-- onde saiu (`chatbot`, `crm` e `server` não são gente; `openapi` é a NOSSA
-- resposta pela tela, `new_webchat`/`ios`/`android` é o painel da Shopee).
-- ⚠️ Origem desconhecida conta como gente.
create or replace function public.shopee_msg_automatica(p_raw jsonb)
returns boolean
language sql immutable set search_path = public as $$
  select lower(coalesce(p_raw ->> 'status', '')) in ('auto_reply', 'offwork_autoreply')
      or lower(coalesce(p_raw ->> 'source', '')) in ('chatbot', 'crm', 'server')
      or lower(coalesce(p_raw ->> 'message_type', '')) ~ '^(faq|crm_)';
$$;

-- O nome do produto de um cartão de anúncio, pelos pedidos que já temos.
create or replace function public.shopee_item_nome(p_item text)
returns text
language sql stable security definer set search_path = public as $$
  select o.product_name
    from public.ecommerce_orders o
   where p_item is not null and p_item <> ''
     and o.platform = 'shopee' and o.raw -> '_item' ->> 'item_id' = p_item
     and nullif(o.product_name, '') is not null
   order by o.ordered_at desc nulls last
   limit 1;
$$;
revoke execute on function public.shopee_item_nome(text) from anon, public, authenticated;

-- ── A REGRA ────────────────────────────────────────────────────────────────
-- responder  o comprador pediu algo e ninguém (gente) respondeu depois
-- tratada    alguém marcou como tratada depois da última pergunta
-- bloqueada  a Shopee recusou o envio: o comprador bloqueou a loja
-- antiga     a pergunta tem mais de 30 dias
-- so_cartao  o comprador falou por último, mas só cartão/figurinha
-- respondida a loja falou por último
-- sem_fala   só avisos da Shopee
create or replace function public.shopee_conversa_situacao(c public.shopee_posvenda_conversas)
returns text
language sql stable set search_path = public as $$
  with x as (
    select coalesce(c.comprador_pede_em > coalesce(c.ultima_loja_em, '-infinity'::timestamptz), false) as pede_msgs,
           (c.msgs_ate is not null and c.msgs_ate >= coalesce(c.ultima_em, c.msgs_ate)) as em_dia,
           (c.ultima_de_vendedor is false and public.shopee_msg_pede(c.ultima_tipo)) as pede_lista
  ), y as (
    select case when x.em_dia then x.pede_msgs
                when c.ultima_de_vendedor is true then false
                when c.ultima_de_vendedor is false then x.pede_msgs or x.pede_lista
                else x.pede_msgs end as pede,
           greatest(c.comprador_pede_em, case when x.pede_lista then c.ultimo_comprador_em end) as ref
      from x
  )
  select case
           when y.pede and c.bloqueada_em is not null and c.bloqueada_em >= coalesce(y.ref, c.bloqueada_em) then 'bloqueada'
           when y.pede and c.tratada_em is not null and c.tratada_em >= coalesce(y.ref, c.tratada_em) then 'tratada'
           when y.pede and coalesce(y.ref, c.ultimo_comprador_em) < now() - interval '30 days' then 'antiga'
           when y.pede and coalesce(y.ref, c.ultimo_comprador_em) is null then 'antiga'
           when y.pede then 'responder'
           when c.ultima_de_vendedor is false then 'so_cartao'
           when c.ultima_de_vendedor is true then 'respondida'
           else 'sem_fala'
         end
    from y;
$$;

create or replace function public.shopee_conversa_espera(c public.shopee_posvenda_conversas)
returns boolean
language sql stable set search_path = public as $$
  select public.shopee_conversa_situacao(c) = 'responder';
$$;

-- O resumo da conversa a partir das mensagens (a 20261224 + o que a regra lê).
create or replace function public.shopee_posvenda_conversa_resumir(p_conversa text)
returns void
language sql volatile security definer set search_path = public as $$
  with m as (
    select m.*, (m.de_vendedor is true and not public.shopee_msg_automatica(m.raw)) as de_gente
      from public.shopee_posvenda_msgs m where m.conversation_id = p_conversa
  ), s as (
    select count(*)::int as n,
           max(enviada_em) filter (where de_vendedor is false) as comprador_em,
           (array_agg(de_vendedor order by enviada_em desc nulls last)
              filter (where de_vendedor is not null))[1] as ultima_de_vendedor,
           (array_agg(conteudo ->> 'order_sn' order by enviada_em desc nulls last)
              filter (where nullif(conteudo ->> 'order_sn', '') is not null))[1] as pedido,
           max(enviada_em) filter (where de_gente) as loja_em,
           max(enviada_em) filter (where de_vendedor is false and public.shopee_msg_pede(tipo)) as pede_em
      from m
  ), e as (
    select min(m.enviada_em) as desde
      from m, s
     where m.de_vendedor is false and public.shopee_msg_pede(m.tipo)
       and m.enviada_em > coalesce(s.loja_em, '-infinity'::timestamptz)
  )
  update public.shopee_posvenda_conversas c
     set mensagens = s.n,
         ultimo_comprador_em = greatest(c.ultimo_comprador_em, s.comprador_em),
         pedido = coalesce(s.pedido, c.pedido),
         ultima_de_vendedor = case when public.shopee_msg_sistema(c.ultima_tipo)
                                   then coalesce(s.ultima_de_vendedor, c.ultima_de_vendedor)
                                   else c.ultima_de_vendedor end,
         -- a resposta que acabou de sair pelo sistema pode ainda não estar nas mensagens
         ultima_loja_em = greatest(s.loja_em, c.ultima_loja_em),
         comprador_pede_em = s.pede_em,
         espera_desde = e.desde
    from s, e
   where c.conversation_id = p_conversa;
$$;
revoke execute on function public.shopee_posvenda_conversa_resumir(text) from anon, public, authenticated;

create or replace function public.shopee_posvenda_resposta_registrar(
  p_conversa text, p_por uuid, p_texto text, p_ok boolean, p_http int, p_resposta jsonb)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_dono uuid;
begin
  insert into public.shopee_posvenda_respostas (conversation_id, por, texto, ok, http, resposta)
  values (p_conversa, p_por, p_texto, p_ok, p_http, p_resposta);
  if not p_ok then return; end if;

  -- A tela já mostra que a última palavra é da loja, sem esperar o robô.
  update public.shopee_posvenda_conversas
     set ultima_de_vendedor = true, ultima_em = now(), ultima_texto = left(p_texto, 500), ultima_tipo = 'text',
         ultima_loja_em = now(), bloqueada_em = null
   where conversation_id = p_conversa
   returning responsavel into v_dono;

  if v_dono is null and p_por is not null and public.carbo_atend_e_atendente(p_por) then
    perform public.carbo_atend_dar_mkt('shopee', 'conversa', p_conversa, null, null, p_por, 'assumiu', p_por);
  end if;
end $$;
revoke execute on function public.shopee_posvenda_resposta_registrar(text, uuid, text, boolean, int, jsonb) from anon, public, authenticated;
grant execute on function public.shopee_posvenda_resposta_registrar(text, uuid, text, boolean, int, jsonb) to service_role;

-- O que a função `shopee-posvenda` anota depois de falar com a Shopee.
create or replace function public.shopee_posvenda_conversa_marcar(
  p_conversa text, p_bloqueada boolean default null, p_lida boolean default null, p_por uuid default null)
returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if p_bloqueada is true then
    update public.shopee_posvenda_conversas set bloqueada_em = now() where conversation_id = p_conversa;
    insert into public.shopee_posvenda_conversa_hist (conversation_id, acao, por, motivo)
    values (p_conversa, 'bloqueada', p_por, 'a Shopee recusou o envio: o comprador bloqueou a loja');
  end if;
  if p_lida is true then
    update public.shopee_posvenda_conversas set nao_lidas = 0, lida_aqui_em = now() where conversation_id = p_conversa;
  end if;
end $$;
revoke execute on function public.shopee_posvenda_conversa_marcar(text, boolean, boolean, uuid) from anon, public, authenticated;
grant execute on function public.shopee_posvenda_conversa_marcar(text, boolean, boolean, uuid) to service_role;

-- A tela pede leitura ao vivo; isto segura o excesso (várias abas, vários
-- atendentes): devolve true só se a última leitura tem mais de `p_min` segundos,
-- e já anota a de agora. `p_conversa` nulo = a lista.
create or replace function public.shopee_posvenda_tela_marca(p_conversa text, p_min int)
returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare v boolean := false;
begin
  if p_conversa is null then
    update public.shopee_posvenda_estado
       set tela_lista_em = now()
     where id and (tela_lista_em is null or tela_lista_em < now() - make_interval(secs => greatest(p_min, 0)))
    returning true into v;
  else
    update public.shopee_posvenda_conversas
       set relida_em = now()
     where conversation_id = p_conversa
       and (relida_em is null or relida_em < now() - make_interval(secs => greatest(p_min, 0)))
    returning true into v;
  end if;
  return coalesce(v, false);
end $$;
revoke execute on function public.shopee_posvenda_tela_marca(text, int) from anon, public, authenticated;
grant execute on function public.shopee_posvenda_tela_marca(text, int) to service_role;

-- Ler a conversa AGORA (a tela abre e a função relê na Shopee): quem pode e o
-- que a função precisa. `p_conversa` nulo = a lista (só confere quem pode).
create or replace function public.carbo_shopee_posvenda_preparar_leitura(p_conversa text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.shopee_posvenda_conversas;
begin
  perform public.carbo_atend_exige_app();
  if p_conversa is null then
    return jsonb_build_object('lista', true);
  end if;
  select * into c from public.shopee_posvenda_conversas where conversation_id = p_conversa;
  if not found then
    raise exception 'Conversa % não está no espelho.', p_conversa using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'conversation_id', c.conversation_id, 'comprador_id', c.comprador_id, 'nao_lidas', c.nao_lidas,
    'ultima_msg_id', coalesce(
       (select m.message_id from public.shopee_posvenda_msgs m
         where m.conversation_id = c.conversation_id order by m.enviada_em desc nulls last limit 1),
       nullif(c.raw ->> 'latest_message_id', '')));
end $$;
revoke execute on function public.carbo_shopee_posvenda_preparar_leitura(text) from anon, public;
grant execute on function public.carbo_shopee_posvenda_preparar_leitura(text) to authenticated;

-- Marcar como tratada (sai da fila) ou desfazer. Volta sozinha se o comprador
-- escrever depois.
create or replace function public.carbo_shopee_posvenda_conversa_tratar(
  p_conversa text, p_motivo text default null, p_desfazer boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare c public.shopee_posvenda_conversas; v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  perform public.carbo_atend_exige_app();
  select * into c from public.shopee_posvenda_conversas where conversation_id = p_conversa for update;
  if not found then
    raise exception 'Conversa % não está no espelho.', p_conversa using errcode = 'P0002';
  end if;
  if coalesce(p_desfazer, false) then
    update public.shopee_posvenda_conversas
       set tratada_em = null, tratada_por = null, tratada_motivo = null, bloqueada_em = null
     where conversation_id = p_conversa;
    insert into public.shopee_posvenda_conversa_hist (conversation_id, acao, por) values (p_conversa, 'reaberta', auth.uid());
  else
    if v_motivo is null then
      raise exception 'Diga o motivo.' using errcode = 'P0001';
    end if;
    update public.shopee_posvenda_conversas
       set tratada_em = now(), tratada_por = auth.uid(), tratada_motivo = left(v_motivo, 300)
     where conversation_id = p_conversa;
    insert into public.shopee_posvenda_conversa_hist (conversation_id, acao, por, motivo)
    values (p_conversa, 'tratada', auth.uid(), left(v_motivo, 300));
  end if;
  select * into c from public.shopee_posvenda_conversas where conversation_id = p_conversa;
  return jsonb_build_object('ok', true, 'situacao', public.shopee_conversa_situacao(c));
end $$;
revoke execute on function public.carbo_shopee_posvenda_conversa_tratar(text, text, boolean) from anon, public;
grant execute on function public.carbo_shopee_posvenda_conversa_tratar(text, text, boolean) to authenticated;

-- ── A tela ─────────────────────────────────────────────────────────────────
-- A lista ganhou `p_situacao`: a assinatura antiga sai (sobrecarga = ambígua);
-- quem chama com os cinco nomes antigos continua servido pelo padrão.
drop function if exists public.carbo_shopee_posvenda_lista(text, text, int, int, text);
create or replace function public.carbo_shopee_posvenda_lista(
  p_aba text default 'abertas',
  p_busca text default null,
  p_pagina int default 1,
  p_por_pagina int default 50,
  p_dono text default null,
  p_situacao text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_aba    text := coalesce(nullif(p_aba, ''), 'abertas');
  v_por    int  := greatest(1, least(coalesce(p_por_pagina, 50), 100));
  v_off    int  := (greatest(1, coalesce(p_pagina, 1)) - 1) * v_por;
  v_busca  text := nullif(btrim(lower(coalesce(p_busca, ''))), '');
  v_dono   text := nullif(p_dono, '');
  v_sit    text := nullif(p_situacao, '');
  v_eu     uuid := auth.uid();
  v_total  int;
  v_itens  jsonb;
  v_cont   jsonb;
  v_sync   jsonb;
begin
  perform public.carbo_atend_exige_app();
  if v_aba not in ('abertas', 'devolucoes', 'mensagens') then
    raise exception 'Aba desconhecida: %', v_aba using errcode = '22023';
  end if;
  if v_dono is not null and v_dono not in ('meus', 'sem_dono') then
    raise exception 'Filtro de dono desconhecido: %', v_dono using errcode = '22023';
  end if;
  if v_sit is not null and v_sit not in ('responder', 'nao_lidas', 'tratadas') then
    raise exception 'Situação desconhecida: %', v_sit using errcode = '22023';
  end if;

  if v_aba in ('abertas', 'devolucoes') then
    with achados as materialized (
      select distinct o.platform_order_number as pedido
        from public.ecommerce_orders o
       where v_busca is not null and o.platform = 'shopee'
         and (lower(coalesce(o.product_name, '')) like '%' || v_busca || '%'
              or lower(coalesce(o.cliente_nome, '')) like '%' || v_busca || '%')
    ), base as (
      select d.*, public.shopee_devolucao_esperando(d.status, d.negociacao, d.prova) as esperando
        from public.shopee_posvenda_devolucoes d
       where (v_aba = 'devolucoes' or public.shopee_devolucao_aberta(d.status))
         and (v_dono is null
              or (v_dono = 'meus' and d.responsavel = v_eu)
              or (v_dono = 'sem_dono' and d.responsavel is null))
         and (v_busca is null
              or lower(d.return_sn) = v_busca or lower(coalesce(d.order_sn, '')) = v_busca
              or lower(coalesce(d.comprador, '')) like '%' || v_busca || '%'
              or lower(coalesce(d.texto_motivo, '')) like '%' || v_busca || '%'
              or d.order_sn in (select a.pedido from achados a))
    ), pagina as (
      select b.* from base b
       order by case when v_aba = 'abertas' and b.esperando then 0 else 1 end,
                case when v_aba = 'abertas' then b.prazo end asc nulls last,
                b.atualizada_em desc nulls last, b.return_sn desc
       limit v_por offset v_off
    ), ped as (
      select * from public.shopee_posvenda_pedidos(array(select order_sn from pagina where order_sn is not null))
    )
    select (select count(*) from base),
           coalesce(jsonb_agg(jsonb_build_object(
             'return_sn', p.return_sn, 'order_sn', p.order_sn, 'status', p.status,
             'negociacao', p.negociacao, 'prova', p.prova, 'motivo', p.motivo, 'texto_motivo', p.texto_motivo,
             'valor', p.valor, 'moeda', p.moeda, 'criada_em', p.criada_em, 'atualizada_em', p.atualizada_em,
             'prazo', p.prazo, 'esperando', p.esperando, 'comprador', p.comprador,
             'itens', (select string_agg(coalesce(it ->> 'name', it ->> 'item_name', '—'), ' · ')
                         from jsonb_array_elements(case when jsonb_typeof(p.raw -> 'item') = 'array'
                                                        then p.raw -> 'item' else '[]'::jsonb end) it),
             'responsavel', p.responsavel,
             'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = p.responsavel),
             'pedido', (select to_jsonb(x) - 'chave' from ped x where x.chave = p.order_sn)
           ) order by case when v_aba = 'abertas' and p.esperando then 0 else 1 end,
                      case when v_aba = 'abertas' then p.prazo end asc nulls last,
                      p.atualizada_em desc nulls last, p.return_sn desc), '[]'::jsonb)
      into v_total, v_itens
      from pagina p;
  else
    with base as (
      select c.*, public.shopee_conversa_situacao(c) as situacao,
             public.shopee_conversa_situacao(c) = 'responder' as esperando
        from public.shopee_posvenda_conversas c
       where (v_sit is null
              or (v_sit = 'responder' and public.shopee_conversa_situacao(c) = 'responder')
              or (v_sit = 'nao_lidas' and c.nao_lidas > 0)
              or (v_sit = 'tratadas' and public.shopee_conversa_situacao(c) in ('tratada', 'bloqueada')))
         and (v_dono is null
              or (v_dono = 'meus' and c.responsavel = v_eu)
              or (v_dono = 'sem_dono' and c.responsavel is null))
         and (v_busca is null
              or c.conversation_id = v_busca or lower(coalesce(c.pedido, '')) = v_busca
              or lower(coalesce(c.comprador, '')) like '%' || v_busca || '%'
              or exists (select 1 from public.shopee_posvenda_msgs m
                          where m.conversation_id = c.conversation_id
                            and lower(coalesce(m.texto, '')) like '%' || v_busca || '%'))
    ), pagina as (
      select b.*, row_number() over (
               order by case when v_sit = 'responder' then b.ultimo_comprador_em end asc nulls last,
                        b.esperando desc, b.ultima_em desc nulls last, b.conversation_id) as ordem
        from base b
       order by ordem
       limit v_por offset v_off
    ), ped as (
      select * from public.shopee_posvenda_pedidos(array(select pedido from pagina where pedido is not null))
    )
    select (select count(*) from base),
           coalesce(jsonb_agg(jsonb_build_object(
             'conversation_id', p.conversation_id, 'comprador', p.comprador, 'nao_lidas', p.nao_lidas,
             'mensagens', p.mensagens, 'ultima_em', p.ultima_em, 'ultima_texto', left(p.ultima_texto, 200),
             'ultima_de_vendedor', p.ultima_de_vendedor, 'esperando', p.esperando,
             'situacao', p.situacao, 'ultima_tipo', p.ultima_tipo,
             'produto', case when p.ultima_tipo in ('item', 'product', 'product_new')
                             then public.shopee_item_nome(p.raw -> 'latest_message_content' ->> 'item_id') end,
             'tratada_em', p.tratada_em, 'tratada_motivo', p.tratada_motivo,
             'ultimo_comprador_em', p.ultimo_comprador_em, 'pedido_sn', p.pedido,
             'responsavel', p.responsavel,
             'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = p.responsavel),
             'pedido', (select to_jsonb(x) - 'chave' from ped x where x.chave = p.pedido)
           ) order by p.ordem), '[]'::jsonb)
      into v_total, v_itens
      from pagina p;
  end if;

  select jsonb_build_object(
           'abertas',    count(*) filter (where public.shopee_devolucao_aberta(d.status)),
           'esperando',  count(*) filter (where public.shopee_devolucao_esperando(d.status, d.negociacao, d.prova)),
           'devolucoes', count(*),
           'mensagens',  (select count(*) from public.shopee_posvenda_conversas),
           'esperando_conversas', (select count(*) from public.shopee_posvenda_conversas c
                                    where public.shopee_conversa_situacao(c) = 'responder'),
           'tratadas',   (select count(*) from public.shopee_posvenda_conversas c
                           where public.shopee_conversa_situacao(c) in ('tratada', 'bloqueada')),
           'nao_lidas',  (select count(*) from public.shopee_posvenda_conversas c where c.nao_lidas > 0))
    into v_cont
    from public.shopee_posvenda_devolucoes d;

  select jsonb_build_object('em', l.em, 'ok', l.ok, 'erro', l.erro) into v_sync
    from public.shopee_posvenda_sync_log l order by l.em desc limit 1;

  return jsonb_build_object('aba', v_aba, 'total', v_total, 'pagina', greatest(1, coalesce(p_pagina, 1)),
                            'por_pagina', v_por, 'itens', v_itens, 'contagens', v_cont,
                            'sincronizacao', v_sync, 'eu', v_eu);
end $$;
revoke execute on function public.carbo_shopee_posvenda_lista(text, text, int, int, text, text) from anon, public;
grant execute on function public.carbo_shopee_posvenda_lista(text, text, int, int, text, text) to authenticated;

create or replace function public.carbo_shopee_posvenda_conversa(p_conversa text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.shopee_posvenda_conversas; v_p jsonb; v_cfg public.shopee_posvenda_config;
begin
  perform public.carbo_atend_exige_app();
  select * into c from public.shopee_posvenda_conversas where conversation_id = p_conversa;
  if not found then
    raise exception 'Conversa % não está no espelho.', p_conversa using errcode = 'P0002';
  end if;
  select * into v_cfg from public.shopee_posvenda_config where id;
  if c.pedido is not null then
    select to_jsonb(x) - 'chave' into v_p from public.shopee_posvenda_pedidos(array[c.pedido]) x limit 1;
  end if;
  return jsonb_build_object(
    'conversation_id', c.conversation_id, 'comprador', c.comprador, 'nao_lidas', c.nao_lidas,
    'verificado_em', c.visto_em, 'pedido_sn', c.pedido, 'pedido', v_p,
    'esperando', public.shopee_conversa_situacao(c) = 'responder',
    'situacao', public.shopee_conversa_situacao(c),
    'ultimo_comprador_em', c.ultimo_comprador_em,
    'tratada_em', c.tratada_em, 'tratada_motivo', c.tratada_motivo,
    'tratada_por_nome', (select pr.full_name from public.profiles pr where pr.id = c.tratada_por),
    'bloqueada_em', c.bloqueada_em,
    'responsavel', c.responsavel,
    'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = c.responsavel),
    'eu', auth.uid(),
    'responder_ativo', coalesce(v_cfg.responder_ativo, false) and c.comprador_id is not null,
    'max_caracteres', coalesce(v_cfg.max_caracteres, 1000),
    'devolucoes', coalesce((select jsonb_agg(jsonb_build_object('return_sn', d.return_sn, 'status', d.status,
                                                                'motivo', d.motivo) order by d.criada_em desc)
                              from public.shopee_posvenda_devolucoes d
                             where c.pedido is not null and d.order_sn = c.pedido), '[]'::jsonb),
    'mensagens', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', m.message_id, 'de_vendedor', m.de_vendedor, 'tipo', m.tipo, 'texto', m.texto,
                    'produto', case when m.tipo in ('item', 'product', 'product_new')
                                    then public.shopee_item_nome(m.conteudo ->> 'item_id') end,
                    'pedido_sn', case when m.tipo = 'order' then nullif(m.conteudo ->> 'order_sn', '') end,
                    'automatica', public.shopee_msg_automatica(m.raw),
                    'em', m.enviada_em) order by m.enviada_em, m.message_id)
                  from public.shopee_posvenda_msgs m where m.conversation_id = c.conversation_id), '[]'::jsonb));
end $$;
revoke execute on function public.carbo_shopee_posvenda_conversa(text) from anon, public;
grant execute on function public.carbo_shopee_posvenda_conversa(text) to authenticated;

-- As conversas a ler primeiro: as que a regra diz que esperam.
create or replace function public.shopee_posvenda_conversas_a_ler(p_limite int default 40)
returns table (conversation_id text, ultima_em timestamptz)
language sql stable security definer set search_path = public as $$
  select c.conversation_id, c.ultima_em
    from public.shopee_posvenda_conversas c
   where c.msgs_ate is null or c.ultima_em > c.msgs_ate
   order by (c.ultima_de_vendedor is false) desc, c.ultima_em desc nulls last
   limit greatest(1, least(coalesce(p_limite, 40), 200));
$$;
revoke execute on function public.shopee_posvenda_conversas_a_ler(int) from anon, public, authenticated;

-- ── O passado: recalcula o resumo de toda conversa com a regra nova ────────
do $$
declare r record; v_n int := 0;
begin
  for r in select conversation_id from public.shopee_posvenda_conversas loop
    perform public.shopee_posvenda_conversa_resumir(r.conversation_id);
    v_n := v_n + 1;
  end loop;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261307', 'resumo das conversas da Shopee', true,
          format('%s conversa(s); esperam resposta: %s', v_n,
                 (select count(*) from public.shopee_posvenda_conversas c where public.shopee_conversa_espera(c))));
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261307', 'resumo das conversas da Shopee', false, sqlerrm);
end $$;

-- ── A célula: a visão lê a MESMA regra ─────────────────────────────────────
-- O ramo das conversas da Shopee é o ÚLTIMO da união: troca-se só ele, pelo
-- texto vivo. Não é o último, ou a criação falha ⇒ fica como está e avisa.
do $$
declare
  v_def text; v_ate int; v_cabeca text; v_cauda text; v_opts text; v_novo text;
begin
  select pg_get_viewdef('public.carbo_atend_mkt_itens'::regclass, true) into v_def;
  v_def := regexp_replace(v_def, ';\s*$', '');
  v_ate := length(v_def) - position(reverse('UNION ALL') in reverse(v_def)) - length('UNION ALL') + 1;
  if position('UNION ALL' in v_def) = 0 then
    raise exception 'a visão não tem UNION ALL';
  end if;
  v_cabeca := substr(v_def, 1, v_ate);
  v_cauda  := substr(v_def, v_ate + 1 + length('UNION ALL'));
  if position('shopee_posvenda_conversas' in v_cauda) = 0 or position('shopee_posvenda_conversas' in v_cabeca) > 0 then
    raise exception 'o último ramo não é o das conversas da Shopee';
  end if;
  if position('shopee_conversa_espera' in v_cauda) > 0 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261307', 'carbo_atend_mkt_itens', true, 'já lia a regra nova');
    return;
  end if;
  select coalesce(' with (' || array_to_string(c.reloptions, ', ') || ')', '') into v_opts
    from pg_class c where c.oid = 'public.carbo_atend_mkt_itens'::regclass;
  v_novo := v_cabeca || $ramo$ UNION ALL
 SELECT 'shopee'::text, 'conversa'::text, sc.conversation_id, NULL::bigint, sc.responsavel,
        public.shopee_conversa_espera(sc.*),
        public.shopee_conversa_espera(sc.*),
        COALESCE(sc.espera_desde, sc.ultimo_comprador_em), NULL::timestamp with time zone, NULL::text,
        sc.ultima_texto, sc.pedido, sc.comprador
   FROM public.shopee_posvenda_conversas sc$ramo$;
  execute 'create or replace view public.carbo_atend_mkt_itens' || v_opts || ' as ' || v_novo;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261307', 'carbo_atend_mkt_itens', true, 'o ramo das conversas da Shopee lê shopee_conversa_espera');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261307', 'carbo_atend_mkt_itens', false, sqlerrm);
end $$;

-- O robô passa a ler de 5 em 5 minutos (o nome do agendamento continua o mesmo).
do $$
declare j record; v_n int := 0;
begin
  for j in select jobid from cron.job where jobname = 'shopee-posvenda-15min' loop
    perform cron.alter_job(j.jobid, schedule := '4-59/5 * * * *');
    v_n := v_n + 1;
  end loop;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261307', 'cron shopee-posvenda-15min', v_n > 0,
          case when v_n > 0 then 'a cada 5 minutos' else 'agendamento não encontrado' end);
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261307', 'cron shopee-posvenda-15min', false, sqlerrm);
end $$;

notify pgrst, 'reload schema';
