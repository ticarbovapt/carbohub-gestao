-- ═══════════════════════════════════════════════════════════════════════════
-- Shopee: QUEM FALOU, e o aviso automático da Shopee não é o comprador
-- (Etapa 6 da célula, docs/atendimento-celula/PLANO.md)
--
-- Achado pelo dono do processo em 01/12/2026: a conversa mostrava as
-- mensagens do COMPRADOR como se fossem nossas ("Você: Minha compra não será
-- enviada?").
--
-- ⚠️ A causa: `from_shop_id > 0` NÃO significa "veio da loja". Na Shopee todo
--    usuário tem uma loja — o comprador também —, então o campo vem
--    preenchido nas mensagens dele. Quem separa é o REMETENTE: `from_id`
--    igual ao comprador da conversa (`to_id` da lista) = comprador; diferente
--    = loja.
-- ⚠️ Aviso automático da Shopee (`notification`, `system`) não é fala de
--    ninguém: não vira "o comprador escreveu" (nem "Você responde") e aparece
--    como "[aviso da Shopee]", não como "[notification]".
-- ⚠️ Refaz o que já foi gravado (mensagens, a última fala de cada conversa).
-- ⚠️ Tolerante: o que não der certo vai a `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create or replace function public.shopee_msg_sistema(p_tipo text)
returns boolean
language sql immutable set search_path = public as $$
  select coalesce(p_tipo, '') in ('notification', 'system', 'system_message');
$$;

create or replace function public.shopee_msg_texto(p_tipo text, p_conteudo jsonb)
returns text
language sql immutable set search_path = public as $$
  select case
    when public.shopee_msg_sistema(p_tipo) then '[aviso da Shopee]'
    else case coalesce(p_tipo, '')
      when 'text'      then p_conteudo ->> 'text'
      when 'image'     then '[imagem]'
      when 'video'     then '[vídeo]'
      when 'sticker'   then '[figurinha]'
      when 'item'      then '[produto]'
      when 'product'   then '[produto]'
      when 'item_list' then '[produtos]'
      when 'order'     then '[pedido' || coalesce(' ' || nullif(p_conteudo ->> 'order_sn', ''), '') || ']'
      when 'voucher'   then '[cupom]'
      else coalesce(nullif(p_conteudo ->> 'text', ''), case when p_tipo is null then null else '[' || p_tipo || ']' end)
    end
  end;
$$;

-- A lista: aviso da Shopee não muda quem falou por último.
create or replace function public.shopee_posvenda_conversas_gravar(p jsonb)
returns int
language plpgsql volatile security definer set search_path = public as $$
declare v int;
begin
  insert into public.shopee_posvenda_conversas as c
    (conversation_id, comprador_id, comprador, nao_lidas, ultima_em, ultima_de_vendedor,
     ultimo_comprador_em, ultima_texto, ultima_tipo, raw, visto_em)
  select x ->> 'conversation_id',
         case when (x ->> 'to_id') ~ '^[0-9]+$' then (x ->> 'to_id')::bigint end,
         nullif(x ->> 'to_name', ''),
         coalesce(case when (x ->> 'unread_count') ~ '^[0-9]+$' then (x ->> 'unread_count')::int end, 0),
         public.shopee_ts(x ->> 'last_message_timestamp'),
         case when public.shopee_msg_sistema(x ->> 'latest_message_type') then null
              when coalesce(nullif(x ->> 'latest_message_from_id', ''), '0') = '0' then null
              else (x ->> 'latest_message_from_id') is distinct from (x ->> 'to_id') end,
         case when not public.shopee_msg_sistema(x ->> 'latest_message_type')
               and nullif(x ->> 'latest_message_from_id', '') = (x ->> 'to_id')
              then public.shopee_ts(x ->> 'last_message_timestamp') end,
         left(public.shopee_msg_texto(x ->> 'latest_message_type', x -> 'latest_message_content'), 500),
         nullif(x ->> 'latest_message_type', ''), x, now()
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x
   where nullif(x ->> 'conversation_id', '') is not null
  on conflict (conversation_id) do update set
    comprador_id = coalesce(excluded.comprador_id, c.comprador_id),
    comprador = coalesce(excluded.comprador, c.comprador),
    nao_lidas = excluded.nao_lidas,
    ultima_em = excluded.ultima_em,
    ultima_de_vendedor = coalesce(excluded.ultima_de_vendedor, c.ultima_de_vendedor),
    ultimo_comprador_em = greatest(c.ultimo_comprador_em, excluded.ultimo_comprador_em),
    ultima_texto = excluded.ultima_texto, ultima_tipo = excluded.ultima_tipo,
    raw = excluded.raw, visto_em = now();
  get diagnostics v = row_count;
  return v;
end $$;

-- As mensagens: o remetente decide; aviso da Shopee fica sem lado (null).
create or replace function public.shopee_posvenda_msgs_gravar(p_conversa text, p jsonb, p_ate timestamptz)
returns int
language plpgsql volatile security definer set search_path = public as $$
declare v int; v_comprador text;
begin
  select comprador_id::text into v_comprador from public.shopee_posvenda_conversas where conversation_id = p_conversa;

  insert into public.shopee_posvenda_msgs as m
    (message_id, conversation_id, de_vendedor, tipo, texto, conteudo, enviada_em, raw)
  select x ->> 'message_id', p_conversa,
         case when public.shopee_msg_sistema(x ->> 'message_type') then null
              when v_comprador is not null and nullif(x ->> 'from_id', '') is not null
                then (x ->> 'from_id') <> v_comprador
              else null end,
         nullif(x ->> 'message_type', ''),
         public.shopee_msg_texto(x ->> 'message_type', x -> 'content'),
         x -> 'content', public.shopee_ts(x ->> 'created_timestamp'), x
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x
   where nullif(x ->> 'message_id', '') is not null
  on conflict (message_id) do update set
    de_vendedor = excluded.de_vendedor, tipo = excluded.tipo, texto = excluded.texto,
    conteudo = excluded.conteudo, enviada_em = excluded.enviada_em, raw = excluded.raw;
  get diagnostics v = row_count;

  perform public.shopee_posvenda_conversa_resumir(p_conversa);
  update public.shopee_posvenda_conversas c
     set msgs_ate = greatest(coalesce(p_ate, c.ultima_em, now()), c.msgs_ate)
   where c.conversation_id = p_conversa;
  return v;
end $$;

-- O resumo da conversa a partir das mensagens gravadas. Quando a última da
-- lista é aviso da Shopee, quem falou por último sai das MENSAGENS.
create or replace function public.shopee_posvenda_conversa_resumir(p_conversa text)
returns void
language sql volatile security definer set search_path = public as $$
  update public.shopee_posvenda_conversas c
     set mensagens = s.n,
         ultimo_comprador_em = greatest(c.ultimo_comprador_em, s.comprador_em),
         pedido = coalesce(s.pedido, c.pedido),
         ultima_de_vendedor = case when public.shopee_msg_sistema(c.ultima_tipo)
                                   then coalesce(s.ultima_de_vendedor, c.ultima_de_vendedor)
                                   else c.ultima_de_vendedor end
    from (select count(*)::int as n,
                 max(enviada_em) filter (where de_vendedor is false) as comprador_em,
                 (array_agg(de_vendedor order by enviada_em desc nulls last)
                    filter (where de_vendedor is not null))[1] as ultima_de_vendedor,
                 (array_agg(conteudo ->> 'order_sn' order by enviada_em desc nulls last)
                    filter (where nullif(conteudo ->> 'order_sn', '') is not null))[1] as pedido
            from public.shopee_posvenda_msgs where conversation_id = p_conversa) s
   where c.conversation_id = p_conversa;
$$;

do $grants$
begin
  revoke execute on function public.shopee_posvenda_conversas_gravar(jsonb) from anon, public, authenticated;
  revoke execute on function public.shopee_posvenda_msgs_gravar(text, jsonb, timestamptz) from anon, public, authenticated;
  revoke execute on function public.shopee_posvenda_conversa_resumir(text) from anon, public, authenticated;
  grant execute on function public.shopee_posvenda_conversas_gravar(jsonb) to service_role;
  grant execute on function public.shopee_posvenda_msgs_gravar(text, jsonb, timestamptz) to service_role;
  grant execute on function public.shopee_posvenda_conversa_resumir(text) to service_role;
end $grants$;

-- ── Refaz o que já foi gravado ────────────────────────────────────────────
do $refaz$
declare v_m int; v_c int; r record;
begin
  update public.shopee_posvenda_msgs m
     set de_vendedor = case when public.shopee_msg_sistema(m.tipo) then null
                            when c.comprador_id is not null and nullif(m.raw ->> 'from_id', '') is not null
                              then (m.raw ->> 'from_id') <> c.comprador_id::text
                            else null end,
         texto = public.shopee_msg_texto(m.tipo, m.conteudo)
    from public.shopee_posvenda_conversas c
   where c.conversation_id = m.conversation_id;
  get diagnostics v_m = row_count;

  update public.shopee_posvenda_conversas c
     set ultima_texto = left(public.shopee_msg_texto(c.ultima_tipo, c.raw -> 'latest_message_content'), 500),
         ultima_de_vendedor = case when public.shopee_msg_sistema(c.ultima_tipo) then null
                                   else c.ultima_de_vendedor end,
         ultimo_comprador_em = case when public.shopee_msg_sistema(c.ultima_tipo) then null
                                    else c.ultimo_comprador_em end;
  get diagnostics v_c = row_count;

  for r in select conversation_id from public.shopee_posvenda_conversas loop
    perform public.shopee_posvenda_conversa_resumir(r.conversation_id);
  end loop;

  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261224000000', 'shopee: quem falou', true,
          format('%s mensagens e %s conversas refeitas', v_m, v_c));
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261224000000', 'shopee: quem falou', false, sqlerrm);
end $refaz$;

notify pgrst, 'reload schema';
