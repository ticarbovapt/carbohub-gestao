-- ============================================================================
-- Esteira · coluna "Pago": o card diz se o aviso de pagamento saiu
-- ============================================================================
-- O aviso "recebemos o seu pagamento" (20261341) sai sozinho, mas a coluna
-- "Pago" não mostrava para quem foi, para quem falhou e para quem nunca saiu.
--
--   carbo_pagamento_aviso_situacao(p_pedidos jsonb)   jsonb, SÓ LEITURA
--
-- A tela manda os pedidos que está mostrando ([{platform, pedido}], o
-- `pedido_loja` da coluna) e recebe a situação do aviso de cada um.
--
-- ⚠️ Nada aqui envia, enfileira ou muda aviso: `carbo_pagamento_aviso_compras`,
--    `carbo_pagamento_aviso_enfileirar`, `carbo_msg_disparo` e `carbo_msg_envios`
--    são só LIDOS.
-- ⚠️ A chave do aviso é a COMPRA (PayT: o carrinho; Nuvemshop: a raiz do
--    `order_id`), e a coluna "Pago" mostra o NÚMERO do pedido na loja. Quem liga
--    um ao outro é esta função, com a MESMA conta da 20261341 (mudou lá, mude
--    aqui): o id sintético é o hash de 'pagamento:<plataforma>:<compra>'.
-- ⚠️ Só PayT e Nuvemshop (as lojas próprias). Os outros canais não recebem este
--    aviso e não voltam na resposta.
-- ============================================================================

-- A leitura por número do pedido na loja (uma busca por card da coluna).
create index if not exists ecommerce_orders_plat_numero_idx
  on public.ecommerce_orders (platform, platform_order_number);

create or replace function public.carbo_pagamento_aviso_situacao(p_pedidos jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_pronto boolean;
  v_ini    timestamptz;
  v_horas  int;
  v_itens  jsonb;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'sem acesso à Esteira' using errcode = '42501';
  end if;

  select exists (select 1 from public.carbo_msg_templates t
                  where t.etapa = 'pagamento' and t.ativo and t.canal_envio = 'meta'
                    and t.meta_status = 'APPROVED' and t.meta_template_nome is not null)
    into v_pronto;
  select c.inicio_em, c.janela_horas into v_ini, v_horas
    from public.carbo_pagamento_aviso_config c where c.id;

  with ped as (
    select distinct x ->> 'platform' as platform, x ->> 'pedido' as pedido
      from jsonb_array_elements(case when jsonb_typeof(p_pedidos) = 'array' then p_pedidos else '[]'::jsonb end) x
     where x ->> 'platform' in ('payt', 'nuvemshop')
       and nullif(btrim(x ->> 'pedido'), '') is not null
     limit 2000
  ), comp as (
    select p.platform, p.pedido, l.tem_fone, l.comprado_em,
           case when p.platform = 'payt' then p.pedido else l.raiz end as compra
      from ped p
      left join lateral (
        select min(public.ecommerce_pedido_raiz(e.platform, e.order_id)) as raiz,
               bool_or(nullif(btrim(e.cliente_fone), '') is not null) as tem_fone,
               max(e.ordered_at) as comprado_em
          from public.ecommerce_orders e
         where e.platform = p.platform
           and e.platform_order_number = p.pedido
           and public.ecommerce_status_e_venda(e.status)
      ) l on true
  ), ids as (
    select c.*,
           case when c.compra is null then null
                else -(hashtextextended('pagamento:' || c.platform || ':' || c.compra, 0) & 4503599627370495) - 1
           end as id
      from comp c
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'platform', i.platform,
           'pedido',   i.pedido,
           'situacao', case
             when v.status in ('lido', 'entregue', 'enviado', 'falhou', 'ignorado') then v.status
             when v.status = 'erro' then 'falhou'
             when v.status = 'pendente' or d.bling_id is not null then 'na_fila'
             when i.compra is null or i.comprado_em is null then 'sem_registro'
             when not coalesce(i.tem_fone, false) then 'sem_telefone'
             when not v_pronto then 'desligado'
             when v_ini is null or i.comprado_em < v_ini then 'antes_de_ligar'
             when i.comprado_em >= now() - make_interval(hours => coalesce(v_horas, 12)) then 'na_fila'
             else 'nao_enviado'
           end,
           'em',     coalesce(v.lido_em, v.entregue_em, v.enviado_em, v.detectado_em, d.incluido_em),
           'motivo', nullif(left(coalesce(v.motivo, ''), 160), ''),
           'codigo', v.erro_codigo
         )), '[]'::jsonb)
    into v_itens
    from ids i
    left join public.carbo_msg_envios  v on v.etapa = 'pagamento' and v.bling_id = i.id
    left join public.carbo_msg_disparo d on d.etapa = 'pagamento' and d.bling_id = i.id;

  return jsonb_build_object('ligado', v_pronto, 'marco_zero', v_ini, 'itens', v_itens);
end $$;

revoke execute on function public.carbo_pagamento_aviso_situacao(jsonb) from anon, public;
grant execute on function public.carbo_pagamento_aviso_situacao(jsonb) to authenticated, service_role;

comment on function public.carbo_pagamento_aviso_situacao(jsonb) is
  'Esteira, coluna Pago: a situação do aviso de pagamento (etapa pagamento) de cada pedido que a tela mostra ([{platform, pedido}]). Só leitura; só PayT e Nuvemshop. A conta da compra e do id é a da 20261341. Ver 20261353.';
