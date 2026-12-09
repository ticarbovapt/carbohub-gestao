-- ═══════════════════════════════════════════════════════════════════════════
-- Metas (sales…/metas): o VENDIDO do mês ao lado do FATURADO (09/12/2026)
--
-- Pedido do dono do processo: o cartão do topo continua com o FATURADO (o
-- que a `crm_metas_board` conta: NF de venda da matriz válida), e ganha uma
-- linha azul com o VENDIDO = faturado + o que aguarda faturamento, os dois
-- contra a mesma meta.
--
-- `crm_metas_vendido(p_ano, p_mes)` devolve jsonb:
--   { time_meta, time_vendido, time_pct,        -- R$ só para GESTOR
--     meu_meta, meu_vendido, meu_pct }          -- a linha de quem pergunta
-- Os % vêm sempre (como no Placar); os R$ do time, só gestor; os R$ da
-- própria linha, para a própria pessoa (a regra da 20261235).
--
-- VENDIDO = pedido do mês (dia da venda de Brasília, `carbo_dia_da_venda`)
-- de quem é vendedor, fora orçamento, cancelado, parcela AGENDADA e
-- `excluir_metricas`, com o valor sem o serviço (`carboze_valor_servico`,
-- a base do Placar e da comissão). ⚠️ Pedido cuja nota principal é de
-- BONIFICAÇÃO fica de fora, como no Placar — assim todo pedido que o Placar
-- conta como faturado também está aqui, e o vendido nunca fica abaixo do
-- faturado. Pedido com NF cancelada volta a ser "aguardando".
-- ⚠️ A `crm_metas_board` NÃO foi tocada (texto vivo difere do repositório):
--    a tela soma faturado dela + esta conta.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.crm_metas_vendido(p_ano int, p_mes int)
returns jsonb
language plpgsql stable security definer set search_path = public as $f$
declare
  v_de   date := make_date(p_ano, p_mes, 1);
  v_ate  date := (make_date(p_ano, p_mes, 1) + interval '1 month')::date;
  v_eu   uuid := auth.uid();
  v_gest boolean;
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
           greatest(o.total - public.carboze_valor_servico(o.items), 0)::numeric as valor
      from public.carboze_orders o
     where o.vendedor_id in (select id from vend)
       and o.status::text not in ('quote', 'cancelled', 'agendado')
       and not coalesce(o.excluir_metricas, false)
       and public.carbo_dia_da_venda(o.sale_date, o.created_at) >= v_de
       and public.carbo_dia_da_venda(o.sale_date, o.created_at) <  v_ate
       and not exists (select 1 from public.bling_nfe nfx
                        where nfx.bling_id = o.bling_nf_id
                          and public.carbo_natureza_e_bonificacao(nfx.raw_data -> 'naturezaOperacao' ->> 'id'))
  ),
  por as (
    select v.id,
           coalesce((select alvo from meta where meta.vendedor_id = v.id), 0) as alvo,
           coalesce((select sum(valor) from vendido where vendido.vendedor_id = v.id and valor > 0), 0) as vendido
      from vend v
  )
  select coalesce(sum(alvo), 0)                              as time_meta,
         coalesce(sum(vendido), 0)                           as time_vendido,
         coalesce(max(alvo)    filter (where id = v_eu), 0)  as meu_meta,
         coalesce(max(vendido) filter (where id = v_eu), 0)  as meu_vendido,
         bool_or(id = v_eu)                                  as sou_vendedor
    into r
    from por;

  return jsonb_build_object(
    'time_meta',    case when v_gest then r.time_meta end,
    'time_vendido', case when v_gest then r.time_vendido end,
    'time_pct',     case when r.time_meta > 0 then round(r.time_vendido / r.time_meta * 100, 1) else 0 end,
    'meu_meta',     case when r.sou_vendedor then r.meu_meta end,
    'meu_vendido',  case when r.sou_vendedor then r.meu_vendido end,
    'meu_pct',      case when r.sou_vendedor and r.meu_meta > 0
                         then round(r.meu_vendido / r.meu_meta * 100, 1) end
  );
end $f$;

revoke all on function public.crm_metas_vendido(int, int) from public, anon;
grant execute on function public.crm_metas_vendido(int, int) to authenticated, service_role;

-- o mapa de segurança sabe que o Sales a usa
insert into public.carbo_seg_uso(app, nome)
values ('crm', 'crm_metas_vendido')
on conflict do nothing;

do $$
begin
  perform public.carbo_seg_calcular();
exception when others then
  raise warning 'segurança: recalcular o plano falhou: % (%)', sqlerrm, sqlstate;
end $$;

notify pgrst, 'reload schema';
