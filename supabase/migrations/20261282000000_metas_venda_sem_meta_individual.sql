-- ═══════════════════════════════════════════════════════════════════════════
-- Metas: venda de quem NÃO tem meta entra no TOTAL DO TIME (16/12/2026)
--
-- Pedido do dono do processo: "tem que contar na meta de faturamento
-- normalmente, pq foi vendido e faturado, só não vai contar como meta de
-- alguém obviamente". Medido em dez/2026: V2026120035 (R$ 6.600), da Emmily
-- Moreira, que não está marcada como vendedora — estava nas NFs do mês e fora
-- das Metas.
--
-- `crm_metas_sem_meta(ano, mes)` (jsonb): o pedido B2B (não on-line) cujo
-- vendedor não é vendedor marcado, ou que não tem vendedor, com as MESMAS
-- regras do Placar (dia da venda em Brasília, valor sem o serviço, nota de
-- venda da matriz ou da filial válida, sem bonificação) e do Vendido.
--   faturado / vendido     R$ — só GESTOR
--   pct_faturado / pct_vendido   o quanto isso soma ao % do time — sempre
--   pedidos               a lista (só gestor), para a tela DIZER o que é
-- A tela soma ao total do time; nenhuma linha de vendedor muda.
-- ⚠️ A `crm_metas_board` NÃO foi tocada: o ranking e a meta de cada um são
--    os mesmos. ⚠️ Nota de REMESSA (entrega futura) não é faturamento.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.crm_metas_sem_meta(p_ano int, p_mes int)
returns jsonb
language plpgsql stable security definer set search_path = public as $f$
declare
  v_de    date := make_date(p_ano, p_mes, 1);
  v_ate   date := (make_date(p_ano, p_mes, 1) + interval '1 month')::date;
  v_gest  boolean;
  v_alvo  numeric;
  r       record;
begin
  if not coalesce(public.carbo_e_time_interno(), false) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
  v_gest := coalesce(public.carbo_is_gestor(auth.uid()), false);

  select coalesce(sum(coalesce(m.target_amount, 0)), 0) into v_alvo
    from public.crm_metas_resolvidas(p_ano, p_mes) m
   where m.vendedor_id in (select p.id from public.profiles p where coalesce(p.is_vendedor, false));

  with base as (
    select o.order_number, o.customer_name, o.vendedor_name, o.status::text as status,
           greatest(o.total - public.carboze_valor_servico(o.items), 0)::numeric as valor,
           -- faturado = a regra do Placar (matriz OU filial; matriz inválida/bonificação fora)
           ((o.bling_nf_id is not null
             and not exists (select 1 from public.bling_nfe nfx
                              where nfx.bling_id = o.bling_nf_id
                                and (public.carbo_nf_invalida(nfx.situacao)
                                     or public.carbo_natureza_e_bonificacao(nfx.raw_data -> 'naturezaOperacao' ->> 'id')
                                     or public.carbo_natureza_sem_faturamento(nfx.raw_data -> 'naturezaOperacao' ->> 'id'))))
            or (o.bling_nf_id is null
                and public.carbo_pedido_nf_filial_de_venda(o.bling2_nf_id, o.external_ref))) as faturado,
           -- a nota principal é de bonificação: não é venda (a regra do Vendido)
           exists (select 1 from public.bling_nfe nfx
                    where nfx.bling_id = o.bling_nf_id
                      and public.carbo_natureza_e_bonificacao(nfx.raw_data -> 'naturezaOperacao' ->> 'id')) as brinde
      from public.carboze_orders o
     where (o.vendedor_id is null
            or o.vendedor_id not in (select p.id from public.profiles p where coalesce(p.is_vendedor, false)))
       and coalesce(o.segmento, '') <> 'online'
       and o.status::text not in ('quote', 'cancelled')
       and not coalesce(o.excluir_metricas, false)
       and public.carbo_dia_da_venda(o.sale_date, o.created_at) >= v_de
       and public.carbo_dia_da_venda(o.sale_date, o.created_at) <  v_ate
  ),
  contam as (
    select b.*,
           b.faturado                                   as no_faturado,
           (b.status <> 'agendado' and not b.brinde)    as no_vendido
      from base b
     where b.valor > 0
  )
  select coalesce(sum(valor) filter (where no_faturado), 0) as faturado,
         coalesce(sum(valor) filter (where no_vendido or no_faturado), 0) as vendido,
         coalesce(jsonb_agg(jsonb_build_object(
           'pedido',   order_number,
           'cliente',  customer_name,
           'vendedor', vendedor_name,
           'valor',    valor,
           'faturado', no_faturado) order by valor desc)
           filter (where no_faturado or no_vendido), '[]'::jsonb) as lista
    into r
    from contam;

  return jsonb_build_object(
    'faturado',     case when v_gest then r.faturado end,
    'vendido',      case when v_gest then r.vendido end,
    'pct_faturado', case when v_alvo > 0 then round(r.faturado / v_alvo * 100, 1) else 0 end,
    'pct_vendido',  case when v_alvo > 0 then round(r.vendido  / v_alvo * 100, 1) else 0 end,
    'pedidos',      case when v_gest then r.lista else '[]'::jsonb end
  );
end $f$;

revoke all on function public.crm_metas_sem_meta(int, int) from public, anon;
grant execute on function public.crm_metas_sem_meta(int, int) to authenticated, service_role;

do $$
begin
  insert into public.carbo_seg_uso(app, nome)
  values ('crm', 'crm_metas_sem_meta'), ('admin', 'crm_metas_sem_meta')
  on conflict do nothing;
  perform public.carbo_seg_calcular();
exception when others then
  raise warning 'segurança: recalcular o plano falhou: % (%)', sqlerrm, sqlstate;
end $$;

notify pgrst, 'reload schema';
