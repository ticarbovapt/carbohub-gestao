-- ============================================================================
-- Disparos: "carrinhos dos últimos N dias" separado do lado cliente (29/12/2026)
-- ============================================================================
-- O parâmetro `dias` vale para os DOIS lados (última compra e carrinho). Com o
-- período da última compra (20261322/20261324), "clientes até 30/11 + carrinhos
-- dos últimos 30 dias" não tinha como ser pedido: `dias` zerava os clientes.
-- `carrinho_dias` vale só para o carrinho. `dias` continua valendo como antes
-- (rascunhos e disparos antigos). O resto da função é o texto da 20261324.
-- ============================================================================

create or replace function public.carbo_campanha_publico_base(p_publico text, p_params jsonb)
returns table (chave text, telefone text, nome text, origem text, quando timestamptz)
language sql stable security definer
set search_path = public
as $$
  with par as (
    select case when nullif(p_params ->> 'dias', '') is null then null
                else now() - make_interval(days => (p_params ->> 'dias')::int) end as desde,
           now() - make_interval(days => coalesce(nullif(p_params ->> 'sem_comprar_dias', '')::int, 30)) as corte,
           -- "Última compra até" (dia de Brasília, inclusive): quem comprou
           -- DEPOIS desse dia fica fora como cliente.
           case when nullif(p_params ->> 'comprou_ate', '') is null then null
                else ((p_params ->> 'comprou_ate')::date + 1)::timestamp at time zone 'America/Sao_Paulo' end as ate,
           -- "Última compra de" (dia de Brasília, inclusive).
           case when nullif(p_params ->> 'comprou_de', '') is null then null
                else ((p_params ->> 'comprou_de')::date)::timestamp at time zone 'America/Sao_Paulo' end as de,
           -- Só do lado CARRINHO: abandonados nos últimos N dias.
           case when nullif(p_params ->> 'carrinho_dias', '') is null then null
                else now() - make_interval(days => (p_params ->> 'carrinho_dias')::int) end as desde_carr
  ),
  compras as materialized (
    select public.carbo_fone_chave(o.cliente_fone) as k, o.cliente_fone as fone,
           o.cliente_nome as nm, o.ordered_at as em, lower(btrim(o.cliente_email)) as email
      from public.ecommerce_orders o
     where o.platform in ('nuvemshop', 'payt')
       and public.ecommerce_status_e_venda(o.status)
  ),
  clientes as (
    select c.k,
           (array_agg(c.fone order by c.em desc))[1] as fone,
           (array_agg(c.nm order by c.em desc) filter (where nullif(btrim(c.nm), '') is not null))[1] as nm,
           max(c.em) as ultima
      from compras c
     where c.k ~ '^[1-9][0-9]{9}$'
     group by c.k
  ),
  compra_k as (select c.k, max(c.em) as ultima from compras c where c.k is not null group by c.k),
  compra_e as (select c.email, max(c.em) as ultima from compras c where coalesce(c.email, '') <> '' group by c.email),
  carrinhos as (
    select public.carbo_fone_chave(c.telefone) as k, c.telefone as fone, c.cliente as nm,
           c.abandonado_em as em, lower(btrim(c.email)) as email
      from public.nuvemshop_carrinhos c
     where c.completado_em is null
       and nullif(btrim(c.telefone), '') is not null
  ),
  carr_l as (
    select c.k, c.fone, c.nm, c.em,
           coalesce(ck.ultima > c.em, false) or coalesce(ce.ultima > c.em, false) as recuperado
      from carrinhos c
      left join compra_k ck on ck.k = c.k
      left join compra_e ce on ce.email = c.email
     where c.k ~ '^[1-9][0-9]{9}$'
  ),
  carr as (
    select c.k,
           (array_agg(c.fone order by c.em desc))[1] as fone,
           (array_agg(c.nm order by c.em desc) filter (where nullif(btrim(c.nm), '') is not null))[1] as nm,
           max(c.em) as ultima,
           (array_agg(c.recuperado order by c.em desc))[1] as recuperado
      from carr_l c
     group by c.k
  ),
  juntos as (
    select cl.k, cl.fone, cl.nm, 'cliente'::text as origem, cl.ultima, 1 as prio
      from clientes cl, par
     where p_publico in ('clientes', 'recompra', 'todos')
       and (p_publico <> 'recompra' or cl.ultima < par.corte)
       and (par.ate is null or cl.ultima < par.ate)
       and (par.de is null or cl.ultima >= par.de)
       and (par.desde is null or cl.ultima >= par.desde)
    union all
    select ca.k, ca.fone, ca.nm, 'carrinho'::text, ca.ultima, 2
      from carr ca, par
     where p_publico in ('carrinho', 'todos')
       and not ca.recuperado
       and (par.desde is null or ca.ultima >= par.desde)
       and (par.desde_carr is null or ca.ultima >= par.desde_carr)
  )
  select distinct on (j.k) j.k, j.fone, nullif(btrim(j.nm), ''), j.origem, j.ultima
    from juntos j
   order by j.k, j.prio;
$$;

revoke all on function public.carbo_campanha_publico_base(text, jsonb) from public, anon, authenticated;
grant execute on function public.carbo_campanha_publico_base(text, jsonb) to service_role;
