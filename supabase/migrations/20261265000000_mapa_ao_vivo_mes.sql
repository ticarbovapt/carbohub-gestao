-- ─────────────────────────────────────────────────────────────────────────────
-- Mapa ao vivo: o MÊS até aqui, por canal (08/12/2026, pedido do time):
-- faturamento do mês no cartão de vendas, faturamento de cada plataforma (hoje
-- e no mês) e "última venda há X" mesmo antes da primeira venda do dia.
--
--   carbo_mapa_ao_vivo_mes(p_dia date)   jsonb: do dia 1 do mês até o fim de p_dia
--
-- ⚠️ A MESMA régua da `carbo_mapa_ao_vivo` (20261262), que NÃO foi tocada:
--   on-line  `ecommerce_status_e_venda`, um por PEDIDO (`ecommerce_pedido_raiz`;
--            na PayT o CARRINHO), pelo dia de Brasília do `ordered_at`;
--   B2B      `carboze_orders` criado no período, fora orçamento/cancelado/
--            agendado, sem `excluir_metricas` e sem `segmento = 'online'`;
--            só serviço ⇒ `carbovapt`.
-- Mudou a régua lá, mude aqui.
-- ⚠️ Função à parte (e não uma chave a mais na do dia) para a tela reler o mês
-- devagar (1 min) enquanto o dia relê a cada 15 s.
-- ESPERADO: "Success. No rows returned".
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.carbo_mapa_ao_vivo_mes(p_dia date default null)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_dia date := coalesce(p_dia, (now() at time zone 'America/Sao_Paulo')::date);
  v_ini date := date_trunc('month', v_dia)::date;
  v_de  timestamptz := v_ini::timestamp at time zone 'America/Sao_Paulo';
  v_ate timestamptz := (v_dia + 1)::timestamp at time zone 'America/Sao_Paulo';
  v_out jsonb;
begin
  if not coalesce((select public.carbo_tem_app(array['carbo_admin'])), false) then
    raise exception 'sem acesso ao mapa ao vivo' using errcode = '42501';
  end if;

  with linhas as (
    select o.platform,
           case when o.platform = 'payt' and nullif(btrim(o.platform_order_number), '') is not null
                  then 'payt:' || o.platform_order_number
                else o.platform || ':' || public.ecommerce_pedido_raiz(o.platform, o.order_id) end as chave,
           o.ordered_at,
           coalesce(o.total, 0) as total
      from public.ecommerce_orders o
     where o.ordered_at >= v_de and o.ordered_at < v_ate
       and public.ecommerce_status_e_venda(o.status)
  ),
  online as (
    select min(l.platform) as canal, true as e_online,
           min(l.ordered_at) as hora, sum(l.total) as valor
      from linhas l
     group by l.chave
  ),
  b2b as (
    select case when coalesce(c.items, '[]'::jsonb) <> '[]'::jsonb
                 and not exists (select 1 from jsonb_array_elements(c.items) it
                                  where coalesce(it ->> 'kind', 'product') <> 'service')
                then 'carbovapt' else 'b2b' end as canal,
           false as e_online,
           c.created_at as hora,
           coalesce(c.total, 0) as valor
      from public.carboze_orders c
     where c.created_at >= v_de and c.created_at < v_ate
       and c.status::text not in ('quote', 'cancelled', 'agendado')
       and coalesce(c.excluir_metricas, false) = false
       and coalesce(c.segmento, '') <> 'online'
  ),
  todas as (
    select * from online
    union all
    select * from b2b
  ),
  por_canal as (
    select canal, bool_or(e_online) as e_online, count(*) as pedidos,
           round(sum(valor), 2) as valor, max(hora) as ultima
      from todas
     group by canal
  )
  select jsonb_build_object(
           'de', v_ini,
           'ate', v_dia,
           'canais', coalesce(jsonb_agg(jsonb_build_object(
               'canal', p.canal,
               'online', p.e_online,
               'pedidos', p.pedidos,
               'valor', p.valor,
               'ultima', p.ultima)
             order by p.valor desc, p.canal), '[]'::jsonb))
    into v_out
    from por_canal p;

  return v_out;
end;
$$;

comment on function public.carbo_mapa_ao_vivo_mes(date) is
  'Mapa ao vivo do Admin: pedidos e faturamento por canal do dia 1 do mês até o fim de p_dia (mesma régua da carbo_mapa_ao_vivo). jsonb; guarda = flag carbo_admin.';

revoke execute on function public.carbo_mapa_ao_vivo_mes(date) from public, anon;
grant execute on function public.carbo_mapa_ao_vivo_mes(date) to authenticated, service_role;

insert into public.carbo_seg_uso(app, nome)
values ('admin', 'carbo_mapa_ao_vivo_mes')
on conflict do nothing;

do $$
begin
  perform public.carbo_seg_calcular();
exception when others then
  raise warning 'segurança: recalcular o plano falhou: % (%)', sqlerrm, sqlstate;
end $$;

notify pgrst, 'reload schema';
