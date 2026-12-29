-- ============================================================================
-- Etapa 3 do pós-venda (documento de 28/12/2026): o pedido inteiro na conversa
-- ============================================================================
-- "Atendente vê pedido, prazo e rastreio sem sair da conversa."
--
-- 1. `carbo_posvenda_do_cliente(wa_id)` (o cartão Pós-venda do painel da
--    conversa) passa a devolver, além do que já devolvia: valor, NF, rastreio,
--    transportadora, previsão, o que a TRANSPORTADORA diz, os dias úteis desde
--    a compra com o prazo do CD, e o aviso de canal que o pós-venda não atende
--    (com o texto pronto). São as MESMAS fontes e as mesmas contas da tela do
--    Pós-venda (`carbo_posvenda`, 20261321): mudou lá, mude aqui.
--    Só ACRESCENTA campos: a tela de antes continua lendo.
-- 2. `carbo_posvenda_compras_do_cliente(wa_id)`: as compras do mesmo telefone
--    nas plataformas (PayT, Nuvemshop…) dos últimos 45 dias que AINDA não têm
--    pedido na Esteira — o pedido pago hoje que "não aparecia" (bug 15). Uma
--    linha por compra (carrinho na PayT), com os produtos e o valor.
--
-- Só leitura. Guarda: time interno. Nada aqui move card nem manda mensagem.
-- ============================================================================

create or replace function public.carbo_posvenda_do_cliente(p_wa_id text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_chave text := public.carbo_fone_chave(p_wa_id);
  v_hoje  date := (now() at time zone 'America/Sao_Paulo')::date;
  v_prazo int;
  v jsonb;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if v_chave is null then
    return '[]'::jsonb;
  end if;
  select coalesce(max(c.prazo_cd_dias_uteis), 5) into v_prazo from public.carbo_posvenda_config c;

  -- Janela DECLARADA: os 10 pedidos mais recentes do telefone.
  select coalesce(jsonb_agg(x.j order by x.data_pedido desc, x.bling_id desc), '[]'::jsonb) into v
    from (
      select e.bling_id, e.data_pedido, jsonb_build_object(
               'bling_id', e.bling_id, 'pedido_codigo', e.pedido_codigo, 'pedido_numero', e.pedido_numero,
               'pedido_loja', e.pedido_loja,
               'canal', e.canal, 'data_pedido', e.data_pedido, 'total', e.total, 'etapa', e.etapa,
               'nf_numero', e.nf_numero,
               'transportadora', e.transportadora,
               'rastreio', coalesce(nullif(btrim(e.rastreio_transportadora), ''), nullif(btrim(e.rastreio), '')),
               'url_rastreio', r.url_rastreio,
               'previsao', coalesce(tr.previsao, r.previsao_entrega),
               'entregue_em', coalesce(r.entregue_em, tr.entregue_em),
               'rastreio_status', r.status_descricao,
               'cidade', e.entrega_cidade, 'uf', e.entrega_uf,
               -- Dias úteis desde a compra (feriados do cadastro), sempre.
               'dias_uteis', public.carbo_dias_uteis(e.data_pedido::date, v_hoje),
               -- "Dentro do prazo do CD" só enquanto o pedido está com a gente.
               'prazo_cd', case
                   when e.etapa in ('confirmado', 'nf_emitida', 'etiqueta')
                        and r.postado_em is null and tr.coletado_em is null
                   then jsonb_build_object(
                          'dias', public.carbo_dias_uteis(e.data_pedido::date, v_hoje), 'limite', v_prazo,
                          'dentro', public.carbo_dias_uteis(e.data_pedido::date, v_hoje) <= v_prazo) end,
               'canal_fora', case when cf.motivo is null then null else jsonb_build_object(
                          'motivo', cf.motivo, 'rotulo', cf.rotulo, 'orientacao', cf.orientacao) end,
               'transp', case when tr.situacao is null then null else jsonb_build_object(
                          'situacao', tr.situacao, 'titulo', tr.ultimo_titulo, 'em', tr.ultimo_em,
                          'local', tr.ultimo_local, 'problema', tr.problema,
                          'problema_titulo', tr.problema_titulo) end,
               'caso', (select jsonb_build_object('id', k.id, 'tipo', k.tipo, 'passo', k.passo,
                                                  'status', k.status, 'desfecho', k.desfecho, 'aberto_em', k.aberto_em)
                          from public.carbo_posvenda_casos k where k.bling_id = e.bling_id
                         order by (k.status = 'aberto') desc, k.aberto_em desc limit 1)) as j
        from public.bling2_esteira e
        left join lateral (
          select x.* from public.rastreio_envios x
           where x.codigo in (e.rastreio, e.rastreio_transportadora)
           order by (x.codigo = e.rastreio) desc nulls last
           limit 1
        ) r on true
        left join lateral (
          select t.* from public.carbo_rastreio_transp t
           where t.codigo in (btrim(e.rastreio_transportadora), btrim(e.rastreio))
             and t.n_eventos > 0
           order by (t.codigo = btrim(e.rastreio_transportadora)) desc nulls last
           limit 1
        ) tr on true
        left join lateral (
          select f.motivo, f.rotulo, f.orientacao from public.carbo_posvenda_canais_fora f
           where f.ativo and coalesce(e.canal, '') ~* f.padrao
           order by f.id limit 1
        ) cf on true
       where e.cliente_fone is not null
         and public.carbo_fone_chave(e.cliente_fone) = v_chave
         and not exists (
           select 1 from public.bling_lojas l
            where e.bling_id < 0 and l.bling_id = e.loja_id and l.plataforma_fatura is not null)
       order by e.data_pedido desc, e.bling_id desc
       limit 10
    ) x;
  return v;
end $$;
revoke execute on function public.carbo_posvenda_do_cliente(text) from public, anon;
grant execute on function public.carbo_posvenda_do_cliente(text) to authenticated, service_role;


-- ── Compras do telefone que ainda não viraram pedido na Esteira ──────────────
create or replace function public.carbo_posvenda_compras_do_cliente(p_wa_id text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_chave text := public.carbo_fone_chave(p_wa_id);
  v jsonb;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if v_chave is null then
    return '[]'::jsonb;
  end if;

  with linhas as materialized (
    select o.platform, o.order_id, o.platform_order_number, o.status, o.ordered_at,
           o.product_name, o.quantity, o.total,
           -- A compra: o carrinho na PayT, o pedido nas outras (a régua da Vendas Online).
           coalesce(nullif(btrim(o.platform_order_number), ''),
                    public.ecommerce_pedido_raiz(o.platform, o.order_id)) as compra
      from public.ecommerce_orders o
     where o.ordered_at > now() - interval '45 days'
       and o.cliente_fone is not null
       and public.carbo_fone_chave(o.cliente_fone) = v_chave
  ),
  compras as (
    select l.platform, l.compra,
           min(l.ordered_at) as em,
           bool_or(public.ecommerce_status_e_venda(l.status)) as paga,
           bool_and(lower(coalesce(l.status, '')) in ('cancelled', 'canceled', 'refunded', 'voided', 'estornado', 'chargeback')) as cancelada,
           sum(l.total) filter (where public.ecommerce_status_e_venda(l.status)) as valor_pago,
           sum(l.total) as valor,
           jsonb_agg(jsonb_build_object('nome', l.product_name, 'qtd', l.quantity) order by l.order_id) as itens,
           array_agg(distinct split_part(l.order_id, '-', 1)) as transacoes
      from linhas l
     group by l.platform, l.compra
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'plataforma', c.platform, 'compra', c.compra, 'em', c.em,
           'situacao', case when c.cancelada then 'cancelada' when c.paga then 'paga' else 'aguardando_pagamento' end,
           'valor', coalesce(c.valor_pago, c.valor), 'itens', c.itens) order by c.em desc), '[]'::jsonb)
    into v
    from compras c
   where not c.cancelada
     -- Ainda sem pedido na Esteira: pelo número da loja, e na PayT pela transação.
     and not exists (
       select 1 from public.bling2_esteira e
        where e.pedido_loja = c.compra
           or (c.platform = 'payt' and e.pedido_loja like 'PAYT\_%'
               and split_part(e.pedido_loja, '_', 3) = any (c.transacoes)));
  return v;
end $$;
revoke execute on function public.carbo_posvenda_compras_do_cliente(text) from public, anon;
grant execute on function public.carbo_posvenda_compras_do_cliente(text) to authenticated, service_role;

notify pgrst, 'reload schema';
