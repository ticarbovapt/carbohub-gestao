-- ═══════════════════════════════════════════════════════════════════════════
-- Venda ON-LINE cancelada na plataforma sai do faturamento (30/11/2026)
--
-- Medido em nov/26 (supabase/consultas/online_painel_x_vendas_online.sql,
-- BLOCO 3): 12 pedidos da PayT contando no Painel com a venda CANCELADA (9) ou
-- ESTORNADA no cartão (3, chargeback) na loja — R$ 2.165,06. A nota deles
-- continua válida no Bling, e por isso a `carbo_vendas_metrica` os conta.
--
-- Decisão do dono do processo: venda on-line cancelada, devolvida ou estornada
-- na plataforma NÃO conta — sai do faturamento, do Placar e da comissão, mesmo
-- com a nota ainda válida; alguém cancela a nota no Bling depois.
--
-- O desenho é o do ML Full (20261091): quem muda é o STATUS do pedido, não a
-- view. `status = 'cancelled'` já tira o pedido de todas as contas de dinheiro
-- (view, Placar, comissão), e a view não precisa ser republicada.
--
--   carbo_online_cancelado_config     o marco (a partir de qual data de venda)
--   carbo_online_cancelado_na_loja    o REGISTRO: o que foi cancelado, e a nota
--                                     que alguém precisa cancelar no Bling
--   carbo_online_cancelar_pela_plataforma(p_aplicar)   ensaio (false) ou aplica
--   cron `carbo-online-cancelado-30min`  14,44 * * * *
--
-- Regras:
--   1. Só pedido importado das contas Bling (`BLING-*`, `BLING2-*`), on-line
--      (`segmento = 'online'`) e vivo. Venda nossa (`V…`) nunca.
--   2. Só cancela quando TODAS as linhas da compra na plataforma estão numa
--      lista EXPLÍCITA (cancelled, refunded, voided, chargeback…). Nunca "não é
--      venda": pendente também não é venda, e cancelaria o que ainda vai ser
--      pago. Sem linha na plataforma: não mexe.
--   3. PayT: a compra é o CARRINHO (a transação do Bling + o order bump/upsell
--      no mesmo `cart_id`). Transação cancelada com o bump pago NÃO cancela.
--   4. Só CANCELA. Nunca avança nem reabre (o Bling continua mandando).
--   5. ⚠️ MARCO em 01/11/2026: mês fechado não muda (a comissão de outubro já
--      foi apurada). Voltar o marco é decisão, e o ensaio mostra o tamanho.
--   6. ⚠️ Teto de sanidade: mais de 200 pedidos numa rodada NÃO aplica — anota
--      em `carbo_migracao_log` e espera alguém olhar (o normal é ~12/mês).
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create table if not exists public.carbo_online_cancelado_config (
  id             boolean primary key default true check (id),
  a_partir_de    date    not null,
  ativo          boolean not null default true,
  teto_por_rodada int    not null default 200
);
insert into public.carbo_online_cancelado_config (id, a_partir_de)
values (true, date '2026-11-01')
on conflict (id) do nothing;

alter table public.carbo_online_cancelado_config enable row level security;
revoke all on public.carbo_online_cancelado_config from anon, authenticated;

create table if not exists public.carbo_online_cancelado_na_loja (
  pedido_id          uuid primary key,
  order_number       text not null,
  numero_loja        text,
  plataforma         text,
  status_plataforma  text,
  total              numeric,
  data_venda         date,
  status_antes       text,
  etapa_antes        text,
  conta_bling        int,
  nf_bling_id        bigint,
  cancelado_em       timestamptz not null default now()
);
comment on table public.carbo_online_cancelado_na_loja is
  'Pedidos on-line que o sistema CANCELOU porque a plataforma cancelou/estornou a venda (20261211). A nota de cada um continua válida no Bling até alguém cancelá-la: esta é a lista de trabalho.';

alter table public.carbo_online_cancelado_na_loja enable row level security;
revoke all on public.carbo_online_cancelado_na_loja from anon;
grant select on public.carbo_online_cancelado_na_loja to authenticated;
drop policy if exists carbo_online_cancelado_le on public.carbo_online_cancelado_na_loja;
create policy carbo_online_cancelado_le on public.carbo_online_cancelado_na_loja
  for select to authenticated using ((select public.carbo_e_time_interno()));


create or replace function public.carbo_online_cancelar_pela_plataforma(p_aplicar boolean default false)
returns table (pedido text, numero_loja text, plataforma text, status_plataforma text,
               data_venda date, total numeric, antes_do_marco boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_cfg   public.carbo_online_cancelado_config%rowtype;
  v_rows  jsonb;
  v_n     int;
begin
  select * into v_cfg from public.carbo_online_cancelado_config where id;
  if not found then return; end if;

  with alvo as (
    select o.id, o.order_number, o.total, o.status::text as status_antes, o.fulfillment_stage as etapa_antes,
           public.carbo_dia_da_venda(o.sale_date, o.created_at) as data_venda,
           case when o.external_ref like 'bling2-%' then 2 else 1 end as conta,
           coalesce(b2.numero_loja, b1.numero_loja) as numero_loja,
           coalesce(b2.nf_bling_id, o.bling_nf_id) as nf_bling_id
      from public.carboze_orders o
      left join public.bling2_orders b2 on o.external_ref = 'bling2-' || b2.bling_id
      left join public.bling_orders  b1 on o.external_ref = 'bling-'  || b1.bling_id
     where o.segmento = 'online'
       and o.order_number like 'BLING%'
       and o.status::text not in ('cancelled', 'quote')
       and (o.external_ref like 'bling2-%' or o.external_ref like 'bling-%')
       -- o ensaio mostra também 90 dias antes do marco (o tamanho da decisão)
       and public.carbo_dia_da_venda(o.sale_date, o.created_at) >= least(v_cfg.a_partir_de, current_date - 90)
  ), comp as (
    select a.*,
           (a.numero_loja like 'PAYT\_%') as payt,
           split_part(a.numero_loja, '_', 3) as tx
      from alvo a
     where nullif(btrim(a.numero_loja), '') is not null
  ),
  -- ⚠️ Cada caminho é uma junção por IGUALDADE. Um `on (A) or (B)` compara
  -- tudo contra tudo (o produto cartesiano da coluna "Pago", 20261169).
  payt_tx as (
    select c.id, e.platform, e.status, e.platform_order_number as cart
      from comp c
      join public.ecommerce_orders e
        on e.platform = 'payt' and split_part(e.order_id, '-', 1) = c.tx
     where c.payt
  ), payt_cart as (
    -- o carrinho inteiro da transação: o bump/upsell pago segura o pedido
    select distinct t.id, e.order_id, e.platform, e.status
      from (select distinct id, cart from payt_tx where nullif(btrim(cart), '') is not null) t
      join public.ecommerce_orders e
        on e.platform = 'payt' and e.platform_order_number = t.cart
  ), outras as (
    select c.id, e.platform, e.status
      from comp c
      join public.ecommerce_orders e on e.platform_order_number = c.numero_loja
     where not c.payt
  ), linhas as (
    select id, platform, lower(coalesce(status, '')) as st from payt_tx
    union all
    select id, platform, lower(coalesce(status, '')) from payt_cart
    union all
    select id, platform, lower(coalesce(status, '')) from outras
  ), julgado as (
    select l.id,
           string_agg(distinct l.platform, ', ')                    as plataforma,
           string_agg(distinct l.platform || ':' || l.st, ', ')     as status_plataforma,
           -- ⚠️ Lista EXPLÍCITA: pendente também "não é venda" e não cancela.
           bool_and(l.st in ('cancelled', 'canceled', 'cancelado', 'refunded', 'reembolsado',
                             'voided', 'chargeback', 'chargedback', 'estornado', 'devolvido')) as cancelada
      from linhas l
     group by l.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'order_number', c.order_number, 'numero_loja', c.numero_loja,
           'plataforma', j.plataforma, 'status_plataforma', j.status_plataforma,
           'data_venda', c.data_venda, 'total', c.total, 'status_antes', c.status_antes,
           'etapa_antes', c.etapa_antes, 'conta_bling', c.conta, 'nf_bling_id', c.nf_bling_id,
           'antes_do_marco', (c.data_venda < v_cfg.a_partir_de))), '[]'::jsonb)
    into v_rows
    from comp c join julgado j on j.id = c.id
   where j.cancelada;

  if p_aplicar and v_cfg.ativo then
    select count(*) into v_n
      from jsonb_array_elements(v_rows) r where not (r->>'antes_do_marco')::boolean;
    if v_n > v_cfg.teto_por_rodada then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('carbo_online_cancelar_pela_plataforma', 'carboze_orders', false,
              v_n || ' pedidos para cancelar numa rodada (teto ' || v_cfg.teto_por_rodada || '): não aplicado');
    elsif v_n > 0 then
      insert into public.carbo_online_cancelado_na_loja
        (pedido_id, order_number, numero_loja, plataforma, status_plataforma, total, data_venda,
         status_antes, etapa_antes, conta_bling, nf_bling_id)
      select x.id, x.order_number, x.numero_loja, x.plataforma, x.status_plataforma, x.total, x.data_venda,
             x.status_antes, x.etapa_antes, x.conta_bling, x.nf_bling_id
        from jsonb_to_recordset(v_rows) as x(id uuid, order_number text, numero_loja text, plataforma text,
             status_plataforma text, total numeric, data_venda date, status_antes text, etapa_antes text,
             conta_bling int, nf_bling_id bigint, antes_do_marco boolean)
       where not x.antes_do_marco
      on conflict (pedido_id) do update
        set status_plataforma = excluded.status_plataforma, cancelado_em = now();

      update public.carboze_orders o
         set status = 'cancelled', fulfillment_stage = 'cancelado', updated_at = now()
        from jsonb_to_recordset(v_rows) as x(id uuid, antes_do_marco boolean)
       where o.id = x.id and not x.antes_do_marco
         and o.status::text not in ('cancelled', 'quote');
    end if;
  end if;

  return query
  select x.order_number, x.numero_loja, x.plataforma, x.status_plataforma,
         x.data_venda, x.total, x.antes_do_marco
    from jsonb_to_recordset(v_rows) as x(order_number text, numero_loja text, plataforma text,
         status_plataforma text, data_venda date, total numeric, antes_do_marco boolean)
   order by x.antes_do_marco, x.data_venda desc, x.order_number;
end $$;

revoke execute on function public.carbo_online_cancelar_pela_plataforma(boolean) from public, anon, authenticated;

comment on function public.carbo_online_cancelar_pela_plataforma(boolean) is
  'Pedido on-line importado do Bling cuja compra a PLATAFORMA cancelou/estornou (todas as linhas) vira cancelled — sai do faturamento, do Placar e da comissão — e entra em carbo_online_cancelado_na_loja (a nota segue válida no Bling até alguém cancelá-la). Só a partir do marco de carbo_online_cancelado_config; só cancela, nunca reabre. p_aplicar=false é o ENSAIO. Ver 20261211.';


-- ─── Aplica agora e agenda ────────────────────────────────────────────────
do $$
declare v_n int;
begin
  begin
    select count(*) into v_n from public.carbo_online_cancelar_pela_plataforma(true) where not antes_do_marco;
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261211000000', 'carbo_online_cancelar_pela_plataforma', true,
            v_n || ' pedidos on-line cancelados na plataforma a partir de 01/11/2026');
  exception when others then
    raise warning 'carbo_online_cancelar_pela_plataforma não rodou: %', sqlerrm;
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261211000000', 'carbo_online_cancelar_pela_plataforma', false, sqlstate || ' · ' || sqlerrm);
  end;

  begin
    perform cron.unschedule(jobid) from cron.job where jobname = 'carbo-online-cancelado-30min';
    -- SQL puro, logo depois da ponte do Bling 2 (*/2) trazer o pedido
    perform cron.schedule('carbo-online-cancelado-30min', '14,44 * * * *',
      'select count(*) from public.carbo_online_cancelar_pela_plataforma(true);');
  exception when others then
    raise warning 'cron carbo-online-cancelado-30min não agendado: %', sqlerrm;
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261211000000', 'cron carbo-online-cancelado-30min', false, sqlstate || ' · ' || sqlerrm);
  end;
end $$;
