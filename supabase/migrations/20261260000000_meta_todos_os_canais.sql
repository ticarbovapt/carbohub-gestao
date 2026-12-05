-- ═══════════════════════════════════════════════════════════════════════════
-- Anúncios da Meta: o resultado de TODOS os canais (05/12/2026)
--
-- Pedido do dono do processo: ao lado de "O resultado real da loja própria"
-- (Nuvemshop + PayT, `carbo_meta_ads_painel`), uma seção recolhível com o que
-- todos os canais venderam no mesmo período — ML LogHouse, ML Full, Amazon,
-- Shopee, Nuvemshop e PayT — para ver o investimento em anúncio contra o
-- faturamento inteiro do on-line (o anúncio também gera venda por fora).
--
-- ⚠️ A REGRA é a da tela Vendas Online e a do CTE `loja` do painel, letra a
--    letra: só linha que é venda (`ecommerce_status_e_venda`), faturamento =
--    soma de `total` (produto, sem frete), pedido = raiz do `order_id`
--    (`ecommerce_pedido_raiz`) e, na PayT, o CARRINHO. Dia de Brasília.
--    Mudou a régua lá (`useDashEcommerce.ts`: isSale/chavePedido), mude aqui.
-- ⚠️ Devolve POR CANAL e a tela soma os canais que a Vendas Online mostra:
--    canal novo aparece aqui no dia em que aparecer lá, sem migração.
-- ⚠️ SECURITY INVOKER, como o painel: a RLS de `ecommerce_orders` vale.
-- ESPERADO: "Success. No rows returned".
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_meta_ads_todos_canais(p_de date, p_ate date)
returns jsonb
language sql stable set search_path = public as $$
  with
  janela as (
    select p_de as de, p_ate as ate,
           p_de - (p_ate - p_de + 1) as ant_de,
           p_de - 1                  as ant_ate
  ),
  venda as (
    select o.platform,
           (o.ordered_at at time zone 'America/Sao_Paulo')::date as dia,
           o.total,
           case when o.platform = 'payt' and nullif(btrim(o.platform_order_number), '') is not null
                then 'carrinho:' || o.platform_order_number
                else o.platform || ':' || public.ecommerce_pedido_raiz(o.platform, o.order_id) end as pedido
      from public.ecommerce_orders o, janela j
     where public.ecommerce_status_e_venda(o.status)
       and o.ordered_at >= (j.ant_de::timestamp at time zone 'America/Sao_Paulo')
       and o.ordered_at <  ((j.ate + 1)::timestamp at time zone 'America/Sao_Paulo')
  ),
  por_canal as (
    select v.platform,
           coalesce(sum(v.total) filter (where v.dia between j.de and j.ate), 0)         as faturamento,
           count(distinct v.pedido) filter (where v.dia between j.de and j.ate)          as pedidos,
           coalesce(sum(v.total) filter (where v.dia between j.ant_de and j.ant_ate), 0) as faturamento_anterior,
           count(distinct v.pedido) filter (where v.dia between j.ant_de and j.ant_ate)  as pedidos_anterior
      from venda v, janela j
     group by v.platform
  )
  select jsonb_build_object(
    'periodo', (select jsonb_build_object('de', de, 'ate', ate, 'ant_de', ant_de, 'ant_ate', ant_ate) from janela),
    'canais',  coalesce((select jsonb_agg(jsonb_build_object(
                  'platform', platform, 'faturamento', faturamento, 'pedidos', pedidos,
                  'faturamento_anterior', faturamento_anterior, 'pedidos_anterior', pedidos_anterior)
                  order by faturamento desc) from por_canal), '[]'::jsonb)
  )
$$;

revoke execute on function public.carbo_meta_ads_todos_canais(date, date) from public, anon;
grant  execute on function public.carbo_meta_ads_todos_canais(date, date) to authenticated, service_role;

comment on function public.carbo_meta_ads_todos_canais(date, date) is
  'Faturamento e pedidos de VENDA por canal do e-commerce no período e no anterior — a régua da tela Vendas Online (status de venda, raiz do pedido, carrinho na PayT, dia de Brasília). Lida pela seção "Todos os canais" de Anúncios da Meta (20261260).';
