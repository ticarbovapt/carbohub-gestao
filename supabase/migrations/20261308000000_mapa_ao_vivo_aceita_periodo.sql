-- ═══════════════════════════════════════════════════════════════════════════
-- Mapa ao vivo: a consulta passa a aceitar PERÍODO
--
-- A `carbo_mapa_ao_vivo` nasceu para UM dia — é o que a tela ao vivo precisa
-- e continua sendo o padrão. Mas a tela ganhou um seletor de período: a
-- "chuva de vendas" sobre um mês inteiro responde "quanto a operação derrama
-- no Brasil num mês", que um dia sozinho nunca mostra.
--
-- ── O que muda ───────────────────────────────────────────────────────────
--
--   p_ate (novo, opcional)   último dia do intervalo, INCLUSIVE.
--
-- Sem ele, nada muda: `p_ate` vira `p_dia` e a função responde o mesmo dia de
-- sempre. Sem argumento nenhum, hoje. O contrato antigo está inteiro.
--
-- ⚠️ DROP antes do CREATE, de novo. `create or replace` com um parâmetro a
-- mais não substitui: cria uma SEGUNDA função de mesmo nome, e o PostgREST
-- recusa a chamada por não saber escolher entre as duas. Foi a mesma pedra da
-- `fin_rc_decidir` (20261148) — e é por isso que ela está escrita aqui.
--
-- ⚠️ As datas INVERTIDAS são ordenadas, não recusadas. Quem digita 31/01 a
-- 01/01 quer janeiro; devolver vazio seria a tela dizendo "não vendemos
-- nada" por causa da ordem de dois campos.
--
-- ── O que NÃO muda ───────────────────────────────────────────────────────
--
-- A janela continua fechada no fuso de São Paulo e aberta à direita
-- (`>= de` e `< ate+1`): é a mesma régua que o resto do painel usa, e um dia
-- que terminasse às 21h de Brasília (meia-noite UTC) jogaria a venda da noite
-- para o dia seguinte.
--
-- A `carbo_mapa_ao_vivo_mes` fica como está: ela responde "o mês", e o mês
-- não vira período por causa de um seletor.
-- ═══════════════════════════════════════════════════════════════════════════

drop function if exists public.carbo_mapa_ao_vivo(date);

create or replace function public.carbo_mapa_ao_vivo(
  p_dia date default null,
  p_ate date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_ini date := coalesce(p_dia, (now() at time zone 'America/Sao_Paulo')::date);
  v_fim date := coalesce(p_ate, v_ini);
  v_dia date;
  v_de  timestamptz;
  v_ate timestamptz;
  v_out jsonb;
begin
  if not coalesce((select public.carbo_tem_app(array['carbo_admin'])), false) then
    raise exception 'sem acesso ao mapa ao vivo' using errcode = '42501';
  end if;

  -- Invertido pelo usuário: ordena em vez de não trazer nada.
  if v_fim < v_ini then
    v_dia := v_ini; v_ini := v_fim; v_fim := v_dia;
  end if;
  v_dia := v_ini;
  v_de  := v_ini::timestamp at time zone 'America/Sao_Paulo';
  v_ate := (v_fim + 1)::timestamp at time zone 'America/Sao_Paulo';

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
  -- A Esteira só entra quando o pedido não trouxe a cidade. ⚠️ A folga de 3
  -- dias agora conta do INÍCIO do intervalo, não de um dia solto: com um mês
  -- escolhido, olhar só os três dias antes do fim deixaria sem cidade quase
  -- todo pedido do começo do mês.
  esteira as (
    select c.pedido_loja, max(c.entrega_cidade) as cidade, max(c.entrega_uf) as uf
      from public.carbo_esteira_cards c
     where c.data_pedido >= v_ini - 3 and c.data_pedido <= v_fim + 3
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
           -- ⚠️ `dia` CONTINUA saindo: a tela o usa para saber que o dia virou
           -- (e aí entra tudo de uma vez, sem gota). Tirá-lo para pôr `de`/`ate`
           -- no lugar quebraria essa regra sem erro nenhum aparecer.
           'dia', v_dia,
           'de', v_ini,
           'ate', v_fim,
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
$function$;

comment on function public.carbo_mapa_ao_vivo(date, date) is
  'Vendas do mapa ao vivo. Sem argumento: hoje. So p_dia: aquele dia. '
  'Com p_ate: o intervalo inteiro, INCLUSIVE, no fuso de Sao Paulo.';


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ Conferência                                                           ║
-- ╚═══════════════════════════════════════════════════════════════════════╝

-- UMA assinatura só — duas fariam o PostgREST recusar a chamada.
select p.oid::regprocedure::text as assinatura
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'carbo_mapa_ao_vivo';

-- O contrato antigo continua de pé, e o intervalo soma os dias: `periodo`
-- tem de ser >= `ontem` (o intervalo contém aquele dia).
select jsonb_array_length(public.carbo_mapa_ao_vivo(current_date - 1) -> 'vendas')          as ontem,
       jsonb_array_length(public.carbo_mapa_ao_vivo(current_date - 7, current_date) -> 'vendas') as periodo;
