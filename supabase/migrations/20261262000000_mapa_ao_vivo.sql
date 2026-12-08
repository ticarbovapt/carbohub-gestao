-- ─────────────────────────────────────────────────────────────────────────────
-- Mapa ao vivo (08/12/2026) — as vendas do DIA, cada uma com a cidade, para a
-- tela `admin…/mapa-da-conquista/ao-vivo` (a gota que cai na cidade e a cidade
-- que pisca até o fim do dia). Pedido do dono do processo.
--
--   carbo_uf_sigla(text)                 "Rio Grande do Norte" · "BR-RN" · "rn" → RN
--   carbo_mapa_ao_vivo(p_dia date)       jsonb: as vendas do dia, uma por PEDIDO
--
-- O que é VENDA aqui (as duas réguas que já existem):
--   on-line  `ecommerce_orders` com `ecommerce_status_e_venda`, um por PEDIDO
--            (`ecommerce_pedido_raiz`; na PayT o CARRINHO), no dia de Brasília
--            do `ordered_at` — a régua da Vendas Online e da 20261260.
--   B2B      `carboze_orders` CRIADO no dia, fora orçamento/cancelado/agendado,
--            sem `excluir_metricas`, e SEM `segmento = 'online'` (o on-line que
--            atravessa do Bling já entrou acima — contaria duas vezes).
--
-- A cidade do on-line mora no `raw` de cada plataforma, em caminhos diferentes:
--   raw._entrega                       ML e Nuvemshop (o sync passou a guardar)
--   raw.shipping_address               Nuvemshop (pedido de item único)
--   raw.ShippingAddress                Amazon
--   raw.shipping.address · customer.billing_address   PayT (`estate` = UF)
--   raw.recipient_address              Shopee
-- e, sem nada disso, a Esteira (`carbo_esteira_cards.pedido_loja`). Cidade que
-- não vem de lugar nenhum volta NULA e a tela a mostra assim ("sem cidade"),
-- nunca a joga numa capital.
--
-- ⚠️ SECURITY DEFINER com guarda no corpo (a flag do Admin, a MESMA porta da
-- `carbo_mapa_vendas`): a tela relê a cada 15 s, e sob RLS cada leitura passaria
-- pelas regras das três tabelas. Sem acesso ⇒ RECUSA (42501), nunca vazio.
-- ⚠️ `jsonb`, nunca `setof`: o teto de 1.000 do PostgREST vale para RPC.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.carbo_uf_sigla(p text)
returns text language sql immutable set search_path = public as $$
  with t as (
    select upper(translate(trim(coalesce(p, '')),
             'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
             'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')) as s
  )
  select case
    when s ~ '^BR-[A-Z]{2}$' then substr(s, 4, 2)
    when s in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
               'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO') then s
    else case regexp_replace(s, '\s+', ' ', 'g')
      when 'ACRE' then 'AC'                 when 'ALAGOAS' then 'AL'
      when 'AMAPA' then 'AP'                when 'AMAZONAS' then 'AM'
      when 'BAHIA' then 'BA'                when 'CEARA' then 'CE'
      when 'DISTRITO FEDERAL' then 'DF'     when 'ESPIRITO SANTO' then 'ES'
      when 'GOIAS' then 'GO'                when 'MARANHAO' then 'MA'
      when 'MATO GROSSO' then 'MT'          when 'MATO GROSSO DO SUL' then 'MS'
      when 'MINAS GERAIS' then 'MG'         when 'PARA' then 'PA'
      when 'PARAIBA' then 'PB'              when 'PARANA' then 'PR'
      when 'PERNAMBUCO' then 'PE'           when 'PIAUI' then 'PI'
      when 'RIO DE JANEIRO' then 'RJ'       when 'RIO GRANDE DO NORTE' then 'RN'
      when 'RIO GRANDE DO SUL' then 'RS'    when 'RONDONIA' then 'RO'
      when 'RORAIMA' then 'RR'              when 'SANTA CATARINA' then 'SC'
      when 'SAO PAULO' then 'SP'            when 'SERGIPE' then 'SE'
      when 'TOCANTINS' then 'TO'
      else null end
  end
  from t
$$;

comment on function public.carbo_uf_sigla(text) is
  'UF de duas letras a partir do que cada plataforma manda (sigla, nome por extenso, "BR-RN"). Desconhecido = NULO.';


create or replace function public.carbo_mapa_ao_vivo(p_dia date default null)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_dia date := coalesce(p_dia, (now() at time zone 'America/Sao_Paulo')::date);
  v_de  timestamptz := v_dia::timestamp at time zone 'America/Sao_Paulo';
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
           o.platform_order_number,
           o.ordered_at,
           coalesce(o.total, 0) as total,
           nullif(btrim(coalesce(
             o.raw -> '_entrega' ->> 'cidade',
             o.raw -> 'shipping_address' ->> 'city',
             o.raw -> 'ShippingAddress' ->> 'City',
             o.raw -> 'shipping' -> 'address' ->> 'city',
             o.raw -> 'customer' -> 'billing_address' ->> 'city',
             o.raw -> 'recipient_address' ->> 'city',
             o.raw -> 'shipping' -> 'receiver_address' -> 'city' ->> 'name',
             o.raw ->> 'billing_city')), '') as cidade,
           public.carbo_uf_sigla(coalesce(
             o.raw -> '_entrega' ->> 'uf',
             o.raw -> 'shipping_address' ->> 'province',
             o.raw -> 'ShippingAddress' ->> 'StateOrRegion',
             o.raw -> 'shipping' -> 'address' ->> 'estate',
             o.raw -> 'customer' -> 'billing_address' ->> 'estate',
             o.raw -> 'recipient_address' ->> 'state',
             o.raw -> 'shipping' -> 'receiver_address' -> 'state' ->> 'id',
             o.raw ->> 'billing_province')) as uf
      from public.ecommerce_orders o
     where o.ordered_at >= v_de and o.ordered_at < v_ate
       and public.ecommerce_status_e_venda(o.status)
  ),
  online as (
    select l.chave,
           min(l.platform) as platform,
           max(l.platform_order_number) as numero,
           min(l.ordered_at) as hora,
           sum(l.total) as valor,
           max(l.cidade) as cidade,
           max(l.uf) as uf
      from linhas l
     group by l.chave
  ),
  -- A Esteira só entra quando o pedido não trouxe a cidade (e só os cartões
  -- recentes: o índice de data, nunca a tabela inteira a cada 15 s).
  esteira as (
    select c.pedido_loja, max(c.entrega_cidade) as cidade, max(c.entrega_uf) as uf
      from public.carbo_esteira_cards c
     where c.data_pedido >= v_dia - 3
       and nullif(btrim(c.pedido_loja), '') is not null
     group by c.pedido_loja
  ),
  online_local as (
    select o.chave, o.platform, o.hora, o.valor,
           coalesce(o.cidade, nullif(btrim(e.cidade), '')) as cidade,
           coalesce(o.uf, public.carbo_uf_sigla(e.uf)) as uf
      from online o
      left join esteira e on o.cidade is null and e.pedido_loja = o.numero
  ),
  b2b as (
    select 'b2b:' || c.id::text as chave,
           case when coalesce(c.items, '[]'::jsonb) <> '[]'::jsonb
                 and not exists (select 1 from jsonb_array_elements(c.items) it
                                  where coalesce(it ->> 'kind', 'product') <> 'service')
                then 'carbovapt' else 'b2b' end as platform,
           c.created_at as hora,
           coalesce(c.total, 0) as valor,
           coalesce(nullif(btrim(c.delivery_city), ''), nullif(btrim(c.billing_city), '')) as cidade,
           public.carbo_uf_sigla(coalesce(nullif(btrim(c.delivery_state), ''), nullif(btrim(c.billing_state), ''))) as uf
      from public.carboze_orders c
     where c.created_at >= v_de and c.created_at < v_ate
       and c.status::text not in ('quote', 'cancelled', 'agendado')
       and coalesce(c.excluir_metricas, false) = false
       and coalesce(c.segmento, '') <> 'online'
  ),
  todas as (
    select chave, platform, hora, valor, cidade, uf, true as e_online from online_local
    union all
    select chave, platform, hora, valor, cidade, uf, false from b2b
  )
  select jsonb_build_object(
           'dia', v_dia,
           'agora', now(),
           'vendas', coalesce(jsonb_agg(jsonb_build_object(
               'id', t.chave,
               'canal', t.platform,
               'online', t.e_online,
               'hora', t.hora,
               'valor', round(t.valor, 2),
               'cidade', t.cidade,
               'chave_cidade', case when t.cidade is not null
                                    then public.carbo_cidade_canonica(t.cidade, t.uf) end,
               'uf', t.uf)
             order by t.hora, t.chave), '[]'::jsonb))
    into v_out
    from todas t;

  return v_out;
end;
$$;

comment on function public.carbo_mapa_ao_vivo(date) is
  'Mapa ao vivo do Admin: as vendas do dia (on-line por pedido + B2B criado no dia), cada uma com cidade, UF e a chave de cidade do IBGE. jsonb; guarda = flag carbo_admin.';

revoke execute on function public.carbo_mapa_ao_vivo(date) from public, anon;
grant execute on function public.carbo_mapa_ao_vivo(date) to authenticated, service_role;
