-- ═══════════════════════════════════════════════════════════════════════════
-- Etapa 6c da célula de atendimento — RESPONDER o comprador da Shopee pelo
-- sistema (docs/atendimento-celula/PLANO.md). Decisão do dono do processo
-- (01/12/2026): "pode fazer a 6c".
--
--   shopee_posvenda_config          o interruptor de responder (linha única)
--   shopee_posvenda_respostas       cada tentativa (quem, o quê, o que a Shopee disse)
--   carbo_shopee_posvenda_preparar_resposta   a edge function pergunta COM o JWT de quem clicou
--   shopee_posvenda_resposta_registrar        grava a tentativa; atendente sem dono vira dono
--
-- ⚠️ Só o CHAT (`/sellerchat/send_message`). Aceitar, contestar ou propor
--    solução numa devolução mexe no REEMBOLSO e continua no painel da Shopee.
-- ⚠️ Responder nasce DESLIGADO (`responder_ativo`): escreve para o cliente,
--    liga-se pelo SQL (supabase/consultas/shopee_posvenda_responder.sql).
-- ⚠️ Quem responde sem dono só vira o dono se for ATENDENTE da equipe
--    (`carbo_atend_e_atendente`, 20261222) — gestor e líder não.
-- ⚠️ Tolerante: o que não der certo vai a `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.shopee_posvenda_config (
  id               boolean primary key default true check (id),
  responder_ativo  boolean not null default false,
  max_caracteres   int not null default 1000 check (max_caracteres between 1 and 4000),
  atualizado_em    timestamptz not null default now()
);
insert into public.shopee_posvenda_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.shopee_posvenda_respostas (
  id               bigserial primary key,
  em               timestamptz not null default now(),
  conversation_id  text not null,
  por              uuid,
  texto            text not null,
  ok               boolean not null,
  http             int,
  resposta         jsonb
);
create index if not exists shopee_posvenda_respostas_conv_idx on public.shopee_posvenda_respostas (conversation_id, em desc);

do $rls$
declare t text;
begin
  foreach t in array array['shopee_posvenda_config','shopee_posvenda_respostas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $rls$;

-- O que a edge function precisa para mandar. Chamada COM o JWT de quem clicou.
create or replace function public.carbo_shopee_posvenda_preparar_resposta(p_conversa text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.shopee_posvenda_conversas; v_cfg public.shopee_posvenda_config;
begin
  perform public.carbo_atend_exige_app();
  select * into v_cfg from public.shopee_posvenda_config where id;
  if not coalesce(v_cfg.responder_ativo, false) then
    raise exception 'Responder pelo sistema está desligado.' using errcode = 'P0001';
  end if;
  select * into c from public.shopee_posvenda_conversas where conversation_id = p_conversa;
  if not found then
    raise exception 'Conversa % não está no espelho.', p_conversa using errcode = 'P0002';
  end if;
  if c.comprador_id is null then
    raise exception 'A Shopee não disse quem é o comprador desta conversa.' using errcode = 'P0001';
  end if;
  return jsonb_build_object('conversation_id', c.conversation_id, 'comprador_id', c.comprador_id,
                            'max_caracteres', v_cfg.max_caracteres);
end $$;
revoke execute on function public.carbo_shopee_posvenda_preparar_resposta(text) from anon, public;
grant execute on function public.carbo_shopee_posvenda_preparar_resposta(text) to authenticated;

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
     set ultima_de_vendedor = true, ultima_em = now(), ultima_texto = left(p_texto, 500), ultima_tipo = 'text'
   where conversation_id = p_conversa
   returning responsavel into v_dono;

  if v_dono is null and p_por is not null and public.carbo_atend_e_atendente(p_por) then
    perform public.carbo_atend_dar_mkt('shopee', 'conversa', p_conversa, null, null, p_por, 'assumiu', p_por);
  end if;
end $$;
revoke execute on function public.shopee_posvenda_resposta_registrar(text, uuid, text, boolean, int, jsonb) from anon, public, authenticated;
grant execute on function public.shopee_posvenda_resposta_registrar(text, uuid, text, boolean, int, jsonb) to service_role;

-- A conversa aberta passa a dizer se dá para responder daqui.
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
    'esperando', (c.ultima_de_vendedor is false and c.ultimo_comprador_em >= now() - interval '30 days'),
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
                    'em', m.enviada_em) order by m.enviada_em, m.message_id)
                  from public.shopee_posvenda_msgs m where m.conversation_id = c.conversation_id), '[]'::jsonb));
end $$;
revoke execute on function public.carbo_shopee_posvenda_conversa(text) from anon, public;
grant execute on function public.carbo_shopee_posvenda_conversa(text) to authenticated;

notify pgrst, 'reload schema';
