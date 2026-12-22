-- ═══════════════════════════════════════════════════════════════════════════
-- Recuperação e recompra: a taxa HISTÓRICA, o tempo até recomprar e por kit
-- (22/12/2026) — pedido do dono do processo: bater o olho e ver a taxa do
-- período, a de antes e a de toda a história.
--   · `carbo_recuperacao_historico()`: os totais desde o primeiro dado;
--   · as linhas diárias da recompra ganham `soma_dias` (dias entre a oferta e
--     a recompra) e `responderam_recompraram`; e vem `recompra_fluxo` (por kit);
--   · o período pode ir até 1.500 dias ("todo o período").
-- As duas funções são as da 20261301 com esses acréscimos.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_recuperacao_dias(p_de date, p_ate date)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  with lim as (
    select (p_de::timestamp at time zone 'America/Sao_Paulo') as ini,
           ((p_ate + 1)::timestamp at time zone 'America/Sao_Paulo') as fim
  ),
  compras as materialized (
    select public.carbo_fone_chave(o.cliente_fone) as k,
           nullif(lower(btrim(o.cliente_email)), '') as email, o.ordered_at as em
      from public.ecommerce_orders o, lim
     where o.platform in ('nuvemshop', 'payt')
       and public.ecommerce_status_e_venda(o.status)
       and o.ordered_at >= lim.ini
  ),
  c as materialized (
    select x.checkout_id, x.abandonado_em, x.completado_em, coalesce(x.total, 0) as total,
           case when public.carbo_fone_chave(x.telefone) ~ '^[1-9][0-9]{9}$'
                then public.carbo_fone_chave(x.telefone) end as k,
           nullif(lower(btrim(x.email)), '') as email
      from public.nuvemshop_carrinhos x, lim
     where x.abandonado_em >= lim.ini and x.abandonado_em < lim.fim
  ),
  pk as (
    select c.checkout_id, min(p.em) as em
      from c join compras p on p.k = c.k and p.em > c.abandonado_em
     group by c.checkout_id
  ),
  pe as (
    select c.checkout_id, min(p.em) as em
      from c join compras p on p.email = c.email and p.em > c.abandonado_em
     group by c.checkout_id
  ),
  env as (
    select v.bling_id as checkout_id, min(v.enviado_em) as primeira, count(*) as msgs
      from public.carbo_msg_envios v
     where v.etapa like 'carrinho\_%'
       and v.status in ('enviado', 'entregue', 'lido')
       and v.bling_id in (select checkout_id from c)
     group by v.bling_id
  ),
  cc as (
    select c.*, coalesce(c.k, c.email, 'c' || c.checkout_id) as pessoa,
           least(c.completado_em, pk.em, pe.em) as recuperado_em,
           env.primeira, coalesce(env.msgs, 0) as msgs,
           (r.checkout_id is not null) as respondeu
      from c
      left join pk on pk.checkout_id = c.checkout_id
      left join pe on pe.checkout_id = c.checkout_id
      left join env on env.checkout_id = c.checkout_id
      left join public.carbo_carrinho_respostas r on r.checkout_id = c.checkout_id
  ),
  pessoas as (
    select cc.pessoa,
           count(*) as carrinhos,
           (array_agg(cc.abandonado_em order by cc.abandonado_em desc))[1] as abandonado_em,
           (array_agg(cc.total order by cc.abandonado_em desc))[1] as total,
           (array_agg(cc.recuperado_em order by cc.abandonado_em desc))[1] as recuperado_em,
           bool_or(cc.k is not null) as tem_telefone,
           min(cc.primeira) as primeira, sum(cc.msgs) as msgs, bool_or(cc.respondeu) as respondeu
      from cc
     group by cc.pessoa
  ),
  carr as (
    select (p.abandonado_em at time zone 'America/Sao_Paulo')::date as dia,
           count(*) as pessoas, sum(p.carrinhos) as carrinhos, sum(p.total) as valor,
           count(*) filter (where p.tem_telefone) as com_telefone,
           count(*) filter (where p.primeira is not null) as abordados,
           sum(p.msgs) as mensagens,
           count(*) filter (where p.respondeu) as responderam,
           count(*) filter (where p.recuperado_em is not null) as recuperados,
           count(*) filter (where p.recuperado_em is not null and p.primeira < p.recuperado_em) as recuperados_com_msg,
           coalesce(sum(p.total) filter (where p.recuperado_em is not null), 0) as valor_recuperado,
           coalesce(sum(p.total) filter (where p.recuperado_em is not null and p.primeira < p.recuperado_em), 0) as valor_recuperado_com_msg
      from pessoas p
     group by 1
  ),
  -- ── recompra ──
  of as (
    select v.bling_id, min(v.enviado_em) as d1, count(*) as msgs
      from public.carbo_msg_envios v
     where (v.etapa = 'recompra' or v.etapa like 'recompra\_%')
       and v.status in ('enviado', 'entregue', 'lido')
     group by v.bling_id
  ),
  ofp as (
    select o.bling_id, o.d1, o.msgs, nullif(btrim(rb.cpf_cnpj), '') as cpf, coalesce(rb.fluxo, 'frasco') as fluxo,
           (rr.bling_id is not null) as respondeu
      from of o
      cross join lim
      left join public.carbo_recompra_base rb on rb.bling_id = o.bling_id
      left join public.carbo_recompra_respostas rr on rr.bling_id = o.bling_id
     where o.d1 >= lim.ini and o.d1 < lim.fim
  ),
  cli as (
    -- Um cliente ofertado por dois pedidos conta uma vez, no dia da 1ª oferta.
    select distinct on (coalesce(x.cpf, 'p' || x.bling_id))
           x.bling_id, x.d1, x.cpf, x.fluxo, (x.d1 at time zone 'America/Sao_Paulo')::date as dia,
           sum(x.msgs) over w as msgs, bool_or(x.respondeu) over w as respondeu
      from ofp x
    window w as (partition by coalesce(x.cpf, 'p' || x.bling_id))
     order by coalesce(x.cpf, 'p' || x.bling_id), x.d1
  ),
  ped as materialized (
    select nullif(btrim(ct.cpf_cnpj), '') as cpf, b.bling_id, b.data::date as dia, coalesce(b.total, 0) as total
      from public.bling2_orders b
      join public.bling2_contacts ct on ct.bling_id = b.contato_id
     where b.situacao_id = 9 and b.data ~ '^\d{4}-\d{2}-\d{2}'
       and b.data::date >= p_de
  ),
  rc as (
    select distinct on (cl.bling_id) cl.bling_id, p.dia as dia_recompra, p.total, (p.dia - cl.dia) as dias
      from cli cl
      join ped p on p.cpf = cl.cpf and p.bling_id <> cl.bling_id and p.dia >= cl.dia
     order by cl.bling_id, p.dia, p.bling_id
  ),
  rec as (
    select cl.dia, count(*) as ofertados, sum(cl.msgs) as mensagens,
           count(*) filter (where cl.respondeu) as responderam,
           count(rc.bling_id) as recompraram,
           coalesce(sum(rc.total), 0) as valor,
           -- Para a média de dias até recomprar e para "respondeu e recomprou".
           coalesce(sum(rc.dias), 0) as soma_dias,
           count(rc.bling_id) filter (where cl.respondeu) as responderam_recompraram
      from cli cl
      left join rc on rc.bling_id = cl.bling_id
     group by cl.dia
  ),
  recf as (
    select cl.fluxo, count(*) as ofertados, count(rc.bling_id) as recompraram, coalesce(sum(rc.total), 0) as valor
      from cli cl
      left join rc on rc.bling_id = cl.bling_id
     group by cl.fluxo
  )
  select jsonb_build_object(
    'carrinho', coalesce((select jsonb_agg(to_jsonb(carr) order by carr.dia) from carr), '[]'::jsonb),
    'recompra', coalesce((select jsonb_agg(to_jsonb(rec) order by rec.dia) from rec), '[]'::jsonb),
    'recompra_fluxo', coalesce((select jsonb_agg(to_jsonb(recf) order by recf.ofertados desc) from recf), '[]'::jsonb));
$$;

create or replace function public.carbo_recuperacao_painel(p_de date, p_ate date)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_dias int;
  v_atual jsonb;
  v_ant   jsonb;
begin
  perform public.carbo_exige_app(array['carbo_admin', 'carbo_mkt']);
  if p_de is null or p_ate is null or p_ate < p_de then
    raise exception 'Período inválido.';
  end if;
  v_dias := p_ate - p_de + 1;
  if v_dias > 1500 then raise exception 'Escolha um período de até 1.500 dias.'; end if;

  v_atual := public.carbo_recuperacao_dias(p_de, p_ate);
  v_ant   := public.carbo_recuperacao_dias(p_de - v_dias, p_de - 1);
  return jsonb_build_object(
    'de', p_de, 'ate', p_ate,
    'anterior_de', p_de - v_dias, 'anterior_ate', p_de - 1,
    'carrinho', v_atual -> 'carrinho', 'recompra', v_atual -> 'recompra',
    'recompra_fluxo', v_atual -> 'recompra_fluxo',
    'carrinho_anterior', v_ant -> 'carrinho', 'recompra_anterior', v_ant -> 'recompra',
    'gerado_em', now());
end $$;

-- ── Os totais de TODA a história (a régua de comparação da tela) ────────────
create or replace function public.carbo_recuperacao_historico()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_de   date;
  v      jsonb;
begin
  perform public.carbo_exige_app(array['carbo_admin', 'carbo_mkt']);
  select least(
           (select min(abandonado_em) from public.nuvemshop_carrinhos),
           (select min(enviado_em) from public.carbo_msg_envios
             where (etapa = 'recompra' or etapa like 'recompra\_%') and enviado_em is not null))
         at time zone 'America/Sao_Paulo' into v_de;
  v_de := greatest(coalesce(v_de, v_hoje), v_hoje - 1499);
  v := public.carbo_recuperacao_dias(v_de, v_hoje);
  return jsonb_build_object(
    'desde', v_de,
    'carrinho', (select jsonb_build_object(
                   'pessoas', coalesce(sum((x ->> 'pessoas')::numeric), 0),
                   'recuperados', coalesce(sum((x ->> 'recuperados')::numeric), 0),
                   'valor_recuperado', coalesce(sum((x ->> 'valor_recuperado')::numeric), 0))
                   from jsonb_array_elements(v -> 'carrinho') x),
    'recompra', (select jsonb_build_object(
                   'ofertados', coalesce(sum((x ->> 'ofertados')::numeric), 0),
                   'recompraram', coalesce(sum((x ->> 'recompraram')::numeric), 0),
                   'valor', coalesce(sum((x ->> 'valor')::numeric), 0),
                   'soma_dias', coalesce(sum((x ->> 'soma_dias')::numeric), 0))
                   from jsonb_array_elements(v -> 'recompra') x));
end $$;

revoke all on function public.carbo_recuperacao_historico() from public, anon;
grant execute on function public.carbo_recuperacao_historico() to authenticated, service_role;
