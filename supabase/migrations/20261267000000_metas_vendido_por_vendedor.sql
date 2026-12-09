-- ═══════════════════════════════════════════════════════════════════════════
-- Metas (sales…/metas): o VENDIDO também POR VENDEDOR (09/12/2026)
--
-- Pedido do dono do processo, logo depois da linha azul (20261266): a lista
-- de vendedores (ranking, pódio e linhas) troca entre FATURADO e VENDIDO.
-- `crm_metas_vendido` ganha `vendedores`: por vendedor, o vendido do mês, o do
-- mês anterior e o nº de pedidos (R$ só para gestor ou para a própria linha,
-- a regra da 20261235) e o % (sempre). Mesma assinatura e mesmo retorno
-- (jsonb): o que a 20261266 devolvia continua igual.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.crm_metas_vendido(p_ano int, p_mes int)
returns jsonb
language plpgsql stable security definer set search_path = public as $f$
declare
  v_de   date := make_date(p_ano, p_mes, 1);
  v_ate  date := (make_date(p_ano, p_mes, 1) + interval '1 month')::date;
  v_eu   uuid := auth.uid();
  v_gest boolean;
  v_ant  date := (make_date(p_ano, p_mes, 1) - interval '1 month')::date;
  r      record;
begin
  if not coalesce(public.carbo_e_time_interno(), false) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
  v_gest := coalesce(public.carbo_is_gestor(v_eu), false);

  with vend as (
    select p.id from public.profiles p where coalesce(p.is_vendedor, false)
  ),
  meta as (
    select m.vendedor_id, coalesce(m.target_amount, 0)::numeric as alvo
      from public.crm_metas_resolvidas(p_ano, p_mes) m
     where m.vendedor_id in (select id from vend)
  ),
  vendido as (
    select o.vendedor_id,
           public.carbo_dia_da_venda(o.sale_date, o.created_at) as dia,
           greatest(o.total - public.carboze_valor_servico(o.items), 0)::numeric as valor
      from public.carboze_orders o
     where o.vendedor_id in (select id from vend)
       and o.status::text not in ('quote', 'cancelled', 'agendado')
       and not coalesce(o.excluir_metricas, false)
       and public.carbo_dia_da_venda(o.sale_date, o.created_at) >= v_ant
       and public.carbo_dia_da_venda(o.sale_date, o.created_at) <  v_ate
       and not exists (select 1 from public.bling_nfe nfx
                        where nfx.bling_id = o.bling_nf_id
                          and public.carbo_natureza_e_bonificacao(nfx.raw_data -> 'naturezaOperacao' ->> 'id'))
  ),
  por as (
    select v.id,
           coalesce((select alvo from meta where meta.vendedor_id = v.id), 0) as alvo,
           coalesce((select sum(valor) from vendido where vendido.vendedor_id = v.id and valor > 0 and dia >= v_de), 0) as vendido,
           coalesce((select sum(valor) from vendido where vendido.vendedor_id = v.id and valor > 0 and dia < v_de), 0) as anterior,
           (select count(*) from vendido where vendido.vendedor_id = v.id and valor > 0 and dia >= v_de) as qtd
      from vend v
  )
  select coalesce(sum(alvo), 0)                              as time_meta,
         coalesce(sum(vendido), 0)                           as time_vendido,
         coalesce(max(alvo)    filter (where id = v_eu), 0)  as meu_meta,
         coalesce(max(vendido) filter (where id = v_eu), 0)  as meu_vendido,
         bool_or(id = v_eu)                                  as sou_vendedor,
         coalesce(jsonb_agg(jsonb_build_object(
           'vendedor_id', id,
           'vendido',  case when v_gest or id = v_eu then vendido end,
           'anterior', case when v_gest or id = v_eu then anterior end,
           'qtd',      case when v_gest or id = v_eu then qtd end,
           'pct',      case when alvo > 0 then round(vendido / alvo * 100, 1) else 0 end)), '[]'::jsonb) as lista
    into r
    from por;

  return jsonb_build_object(
    'time_meta',    case when v_gest then r.time_meta end,
    'time_vendido', case when v_gest then r.time_vendido end,
    'time_pct',     case when r.time_meta > 0 then round(r.time_vendido / r.time_meta * 100, 1) else 0 end,
    'meu_meta',     case when r.sou_vendedor then r.meu_meta end,
    'meu_vendido',  case when r.sou_vendedor then r.meu_vendido end,
    'meu_pct',      case when r.sou_vendedor and r.meu_meta > 0
                         then round(r.meu_vendido / r.meu_meta * 100, 1) end,
    'vendedores',   r.lista
  );
end $f$;


notify pgrst, 'reload schema';
