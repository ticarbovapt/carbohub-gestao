-- ═══════════════════════════════════════════════════════════════════════════
-- Esteira: pedido de marketplace sem desfecho não é problema nosso (30/12/2026)
--
-- Queixa do dono do processo: pedidos do Mercado Livre apareciam "parados há
-- 94d", "há 115d" nas colunas da Esteira. Quem cuida da entrega e do
-- atendimento desses pedidos é o Mercado Livre; no quadro eles poluem e parecem
-- problema que não é.
--
-- Três coisas, nenhuma muda etapa por conta própria nem manda mensagem:
--
--   1. `carbo_esteira_canais_da_plataforma()`: os NOMES de canal em que a
--      plataforma cuida da entrega e do atendimento: o cadastro
--      `carbo_posvenda_canais_fora` (Mercado Livre, Amazon) e as lojas que
--      faturam na plataforma (`bling_lojas.plataforma_fatura`, o ML Full).
--      A tela usa a lista para tirar do quadro o pedido desses canais que ficou
--      sem desfecho. Sai do CADASTRO das lojas (dezenas de linhas), nunca de uma
--      varredura dos cartões.
--
--   2. O padrão do Mercado Livre em `carbo_posvenda_canais_fora` passa a aceitar
--      também a loja batizada só de "ML" (o cadastro da loja é digitado à mão).
--
--   3. A reconferência do envio no Mercado Livre (20261348) olhava só pedidos de
--      até 90 dias. Pedido mais velho que ficou em `paid`/`shipped` na nossa
--      cópia nunca mais era perguntado, e o card ficava na coluna para sempre.
--      Agora os de 90 a 400 dias também entram, conferidos a cada 3 dias (os
--      recentes continuam a cada 6 horas, e vêm primeiro). O que o ML disser
--      (entregue, cancelado) leva o card para a coluna certa; os avisos de
--      pedido antigo continuam freados pela `ecommerce_envio_aplicar`.
--
-- Volta: drop function public.carbo_esteira_canais_da_plataforma(); e recriar a
-- `ecommerce_envios_a_conferir` da 20261348.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 2. A loja chamada só de "ML" ────────────────────────────────────────────
update public.carbo_posvenda_canais_fora
   set padrao = 'mercado\s*livre|mercadolivre|\mmeli\M|^\s*ml\M'
 where padrao = 'mercado\s*livre|mercadolivre|\mmeli\M';

-- ── 1. Os canais em que a plataforma cuida da entrega e do atendimento ──────
create or replace function public.carbo_esteira_canais_da_plataforma()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão para ler a Esteira.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(distinct x.nome)
      from (
        -- filial (Bling 2): o nome da loja é o canal do cartão
        select nullif(l.nome, '') as nome
          from public.bling2_lojas l
         where exists (select 1 from public.carbo_posvenda_canais_fora f
                        where f.ativo and coalesce(l.nome, '') ~* f.padrao)
        union all
        -- matriz (Bling 1): idem, mais a loja que fatura na plataforma (ML Full)
        select nullif(l.nome, '')
          from public.bling_lojas l
         where l.plataforma_fatura is not null
            or exists (select 1 from public.carbo_posvenda_canais_fora f
                        where f.ativo and coalesce(l.nome, '') ~* f.padrao)
      ) x
     where x.nome is not null), '[]'::jsonb);
end $$;

revoke execute on function public.carbo_esteira_canais_da_plataforma() from anon, public;
grant execute on function public.carbo_esteira_canais_da_plataforma() to authenticated, service_role;

comment on function public.carbo_esteira_canais_da_plataforma() is
  'Esteira: nomes de canal em que a plataforma cuida da entrega e do atendimento (carbo_posvenda_canais_fora + lojas com plataforma_fatura). A tela tira do quadro o pedido desses canais sem desfecho há mais de 30 dias. Só leitura. Ver 20261352.';

-- ── 3. A reconferência do envio também olha o pedido antigo ─────────────────
-- Mesma assinatura da 20261348 (o `ecommerce-sync` chama com p_platform e
-- p_limite). Até `p_dias`: a cada `p_horas`. De `p_dias` a 400 dias: a cada 72 h.
create or replace function public.ecommerce_envios_a_conferir(
  p_platform text, p_limite int default 25, p_horas int default 6, p_dias int default 90)
returns table (pedido_id text, shipping_id text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_dias  int := greatest(coalesce(p_dias, 90), 1);
  v_horas int := greatest(coalesce(p_horas, 6), 1);
begin
  return query
  with abertos as (
    select split_part(e.order_id, '-', 1) as pedido_id,
           max(e.raw -> 'shipping' ->> 'id') as shipping_id,
           min(e.ordered_at) as ordered_at
      from public.ecommerce_orders e
     where e.platform = p_platform
       and lower(e.status) in ('paid', 'shipped')
       and e.ordered_at >= now() - make_interval(days => greatest(v_dias, 400))
       -- pedido novo é do sincronismo normal
       and e.ordered_at < now() - interval '12 hours'
     group by 1
  ), escolhidos as (
    select a.pedido_id, a.shipping_id
      from abertos a
      left join public.ecommerce_envio_conferencia c
        on c.platform = p_platform and c.pedido_id = a.pedido_id
     where a.shipping_id is not null
       and (c.conferido_em is null
            or c.conferido_em < now() - case
                 when a.ordered_at >= now() - make_interval(days => v_dias)
                 then make_interval(hours => v_horas)
                 else interval '72 hours' end)
        -- os recentes primeiro; dentro de cada faixa, o conferido há mais tempo
     order by (a.ordered_at >= now() - make_interval(days => v_dias)) desc,
              c.conferido_em asc nulls first, a.ordered_at asc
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

comment on function public.ecommerce_envios_a_conferir(text, int, int, int) is
  'Fila da reconferência do envio no Mercado Livre: pedidos em paid/shipped de 12 h a 400 dias (até p_dias a cada p_horas; mais velhos a cada 72 h), e já marca como conferido. Ver 20261348 e 20261352.';
