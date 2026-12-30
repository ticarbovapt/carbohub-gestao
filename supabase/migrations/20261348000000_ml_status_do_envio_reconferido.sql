-- ═══════════════════════════════════════════════════════════════════════════
-- 20261348 — Mercado Livre: o status do ENVIO é reconferido
--
-- Medido em 30/12/2026 (supabase/consultas/esteira_confirmado_parado.sql): 52 pedidos
-- do ML Full de 25/11 a 26/12 parados em "Confirmado", todos com a loja "ainda
-- dizendo PAGO". O `ecommerce-sync` só relê pedido cujo `date_last_updated` mudou, e
-- o envio andar (despachado, entregue) não mexe nessa data: o status congela em
-- `paid` no nosso espelho e o card nunca sai da coluna.
--
-- O que muda: a cada rodada o `ecommerce-sync` pede aqui até N pedidos do ML ainda
-- em `paid`/`shipped` (os conferidos há mais tempo primeiro), pergunta o envio de
-- cada um ao ML e grava o status que voltou. A fila gira: quem foi conferido só
-- volta depois de `p_horas`.
--
-- ⚠️ Pedido antigo que passa a "entregue" de uma vez NÃO avisa o cliente: os avisos
--    de em trânsito / saiu para entrega / entregue desses cards são freados antes.
-- ⚠️ O status só AVANÇA (paid → shipped → delivered) ou vira cancelado.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.ecommerce_envio_conferencia (
  platform     text not null,
  pedido_id    text not null,               -- o id do pedido no ML (antes do "-item")
  conferido_em timestamptz not null default now(),
  status_lido  text,
  primary key (platform, pedido_id)
);
alter table public.ecommerce_envio_conferencia enable row level security;
revoke all on public.ecommerce_envio_conferencia from anon, public, authenticated;
grant all on public.ecommerce_envio_conferencia to service_role;

comment on table public.ecommerce_envio_conferencia is
  'Quando o status do envio de cada pedido do Mercado Livre foi reconferido pelo ecommerce-sync (a fila gira por esta data). Ver 20261348.';

-- ── A fila: quem conferir agora (e já marca como conferido) ─────────────────
create or replace function public.ecommerce_envios_a_conferir(
  p_platform text, p_limite int default 25, p_horas int default 6, p_dias int default 90)
returns table (pedido_id text, shipping_id text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  return query
  with abertos as (
    select split_part(e.order_id, '-', 1) as pedido_id,
           max(e.raw -> 'shipping' ->> 'id') as shipping_id,
           min(e.ordered_at) as ordered_at
      from public.ecommerce_orders e
     where e.platform = p_platform
       and lower(e.status) in ('paid', 'shipped')
       and e.ordered_at >= now() - make_interval(days => greatest(coalesce(p_dias, 90), 1))
       -- pedido novo é do sincronismo normal
       and e.ordered_at < now() - interval '12 hours'
     group by 1
  ), escolhidos as (
    select a.pedido_id, a.shipping_id
      from abertos a
      left join public.ecommerce_envio_conferencia c
        on c.platform = p_platform and c.pedido_id = a.pedido_id
     where a.shipping_id is not null
       and (c.conferido_em is null or c.conferido_em < now() - make_interval(hours => greatest(coalesce(p_horas, 6), 1)))
     order by c.conferido_em asc nulls first, a.ordered_at asc
     limit least(greatest(coalesce(p_limite, 25), 1), 200)
  ), marca as (
    insert into public.ecommerce_envio_conferencia (platform, pedido_id, conferido_em)
    select p_platform, s.pedido_id, now() from escolhidos s
    on conflict (platform, pedido_id) do update set conferido_em = excluded.conferido_em
    returning 1
  )
  select s.pedido_id, s.shipping_id from escolhidos s, (select count(*) from marca) m;
end $$;

revoke execute on function public.ecommerce_envios_a_conferir(text, int, int, int) from anon, public, authenticated;
grant execute on function public.ecommerce_envios_a_conferir(text, int, int, int) to service_role;

-- ── Gravar o status que o ML devolveu ───────────────────────────────────────
create or replace function public.ecommerce_envio_aplicar(p_platform text, p_itens jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_freio int := 0;
  v_mud   int := 0;
begin
  create temp table if not exists _envio_novo (pedido_id text primary key, status text) on commit drop;
  truncate _envio_novo;
  insert into _envio_novo (pedido_id, status)
  select distinct on (x ->> 'pedido_id') x ->> 'pedido_id', lower(x ->> 'status')
    from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) x
   where coalesce(x ->> 'pedido_id', '') <> ''
     and lower(coalesce(x ->> 'status', '')) in ('shipped', 'delivered', 'cancelled')
   order by x ->> 'pedido_id';

  update public.ecommerce_envio_conferencia c
     set status_lido = n.status
    from _envio_novo n
   where c.platform = p_platform and c.pedido_id = n.pedido_id;

  -- O freio vem ANTES: pedido de mais de 3 dias que anda agora não avisa o cliente.
  with alvo as (
    select distinct e.platform_order_number as pedido_loja
      from public.ecommerce_orders e
      join _envio_novo n on e.order_id like n.pedido_id || '-%' or e.order_id = n.pedido_id
     where e.platform = p_platform
       and n.status in ('shipped', 'delivered')
       and lower(e.status) is distinct from n.status
       and e.ordered_at < now() - interval '3 days'
       and e.platform_order_number is not null
  ), ins as (
    insert into public.carbo_msg_envios (bling_id, etapa, status, motivo, telefone, enviado_em)
    select distinct c.bling_id, x.etapa, 'ignorado',
           'freio 20261348: o envio no Mercado Livre foi conferido dias depois', c.cliente_fone, now()
      from alvo a
      join public.carbo_esteira_cards c on c.pedido_loja = a.pedido_loja
     cross join (values ('em_transito'), ('saiu_entrega'), ('entregue')) as x(etapa)
    on conflict do nothing
    returning 1)
  select count(*) into v_freio from ins;

  with mud as (
    update public.ecommerce_orders e
       set status = n.status, synced_at = now()
      from _envio_novo n
     where e.platform = p_platform
       and (e.order_id like n.pedido_id || '-%' or e.order_id = n.pedido_id)
       and case n.status
             when 'shipped'   then lower(e.status) = 'paid'
             when 'delivered' then lower(e.status) in ('paid', 'shipped')
             when 'cancelled' then lower(e.status) in ('paid', 'shipped')
             else false end
    returning 1)
  select count(*) into v_mud from mud;

  return jsonb_build_object('linhas_mudadas', v_mud, 'avisos_freados', v_freio);
end $$;

revoke execute on function public.ecommerce_envio_aplicar(text, jsonb) from anon, public, authenticated;
grant execute on function public.ecommerce_envio_aplicar(text, jsonb) to service_role;

comment on function public.ecommerce_envio_aplicar(text, jsonb) is
  'Grava em ecommerce_orders o status do envio que o ecommerce-sync reconferiu no Mercado Livre (só avança ou cancela) e freia antes os avisos de entrega dos pedidos antigos. Ver 20261348.';
