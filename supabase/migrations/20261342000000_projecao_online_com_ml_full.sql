-- ═══════════════════════════════════════════════════════════════════════════
-- Projeção · Faturamento: o On-line passa a somar o ML Full, e a tela ganha o
-- VENDIDO do mês (29/12/2026)
--
-- Queixa do dono do processo: a Projeção dizia R$ 242.603 de on-line em
-- dezembro e a Meta Ecommerce, R$ 290.197. Medido no mesmo dia
-- (`supabase/consultas/projecao_faturamento.sql`, BLOCO 5): as notas on-line do
-- Bling são só PayT (1.992 · R$ 242.303,80) e Shopee (16 · R$ 1.567,58). O ML
-- Full (R$ 40,6 mil) não tem nota no Bling: quem emite é o Mercado Livre.
--
-- O que muda em `carbo_projecao_faturamento` (mesma assinatura, mesma guarda):
--   · o canal `online` de cada dia soma também a VENDA PAGA das plataformas que
--     faturam fora do Bling (`bling_lojas.plataforma_fatura`, hoje o ML Full),
--     pelo dia da compra (Brasília), valor do produto. As linhas dizem quanto
--     veio daí (`valor_plataforma`, `pedidos_plataforma`); `notas` continua
--     sendo só nota do Bling;
--   · `vendido_online`: o vendido do período nos canais on-line, pela régua da
--     Meta Ecommerce (venda paga, soma das linhas, dia de Brasília). É o número
--     que a pessoa compara; faturado e vendido não são o mesmo número (pago
--     que ainda não tem nota, nota de compra do mês anterior).
-- ⚠️ É a decisão de 16/10/2026 (20261091): o Full conta no faturamento pela
-- plataforma. O Painel Comercial já fazia isso; a Projeção não.
-- ⚠️ B2B e CarboVAPT não mudam. O Finanças › NFs do mês não muda (lá é nota).
-- ⚠️ Cada parte nova roda num bloco próprio: se falhar, vai em `erros` e as
-- notas continuam saindo (a tela mostra o erro, nunca um zero calado).
--
-- Volta: rodar de novo a função da 20261294.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_projecao_faturamento(p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_nfe     jsonb;
  v_nfse    jsonb;
  v_plat    jsonb := '[]'::jsonb;
  v_vendido jsonb := null;
  v_erros   jsonb := '{}'::jsonb;
  v_linhas  jsonb;
  v_ini     timestamptz;
  v_fim     timestamptz;
begin
  if not coalesce((select public.carbo_tem_app(array['carbo_admin'])), false) then
    raise exception 'sem acesso ao faturamento da projeção' using errcode = '42501';
  end if;
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 62 then
    raise exception 'Período inválido (de % a %, até 62 dias).', p_de, p_ate using errcode = '22023';
  end if;
  if to_regprocedure('public.carbo_nfs_do_mes_base(date, date)') is null
     or to_regprocedure('public.carbo_nfse_do_mes_base(date, date)') is null then
    raise exception 'A base das NFs do mês não foi criada (ver carbo_migracao_log, migração 20261294).'
      using errcode = '55000';
  end if;

  v_nfe  := public.carbo_nfs_do_mes_base(p_de, p_ate)  -> 'notas';
  v_nfse := public.carbo_nfse_do_mes_base(p_de, p_ate) -> 'notas';

  -- O período em instantes (dia de Brasília), para o índice de `ordered_at` valer.
  v_ini := p_de::timestamp at time zone 'America/Sao_Paulo';
  v_fim := (p_ate + 1)::timestamp at time zone 'America/Sao_Paulo';

  -- ── Plataformas que faturam fora do Bling (ML Full): a venda paga, por dia ──
  begin
    select coalesce(jsonb_agg(jsonb_build_object('dia', x.dia, 'valor', x.valor, 'pedidos', x.pedidos)), '[]'::jsonb)
      into v_plat
      from (
        select (e.ordered_at at time zone 'America/Sao_Paulo')::date as dia,
               round(sum(coalesce(e.total, 0)), 2) as valor,
               count(distinct e.platform || ':' || public.ecommerce_pedido_raiz(e.platform, e.order_id))::int as pedidos
          from public.ecommerce_orders e
         where e.platform in (select l.plataforma_fatura from public.bling_lojas l where l.plataforma_fatura is not null)
           and e.ordered_at >= v_ini and e.ordered_at < v_fim
           and public.ecommerce_status_e_venda(e.status)
         group by 1
      ) x;
  exception when others then
    v_plat := '[]'::jsonb;
    v_erros := v_erros || jsonb_build_object('plataforma', sqlerrm);
  end;

  -- ── O vendido on-line do período (a régua da Meta Ecommerce) ─────────────────
  begin
    select jsonb_build_object(
             'valor', round(coalesce(sum(coalesce(e.total, 0)), 0), 2),
             'pedidos', count(distinct e.platform || ':' ||
                          case when e.platform = 'payt' then coalesce(nullif(btrim(e.platform_order_number), ''), e.order_id)
                               else public.ecommerce_pedido_raiz(e.platform, e.order_id) end)::int)
      into v_vendido
      from public.ecommerce_orders e
     where e.platform in ('mercadolivre', 'mercadolivre_full', 'amazon', 'nuvemshop', 'shopee', 'payt')
       and e.ordered_at >= v_ini and e.ordered_at < v_fim
       and public.ecommerce_status_e_venda(e.status);
  exception when others then
    v_vendido := null;
    v_erros := v_erros || jsonb_build_object('vendido', sqlerrm);
  end;

  with soma as (
    select (x ->> 'data_emissao')::date as dia,
           case when (x ->> 'segmento') = 'online' then 'online' else 'b2b' end as canal,
           (x ->> 'valor')::numeric as valor
      from jsonb_array_elements(coalesce(v_nfe, '[]'::jsonb)) x
     where (x ->> 'papel') = 'venda'
       and (x ->> 'motivo') is null
    union all
    select (x ->> 'data_emissao')::date, 'carbovapt', (x ->> 'valor')::numeric
      from jsonb_array_elements(coalesce(v_nfse, '[]'::jsonb)) x
     where (x ->> 'motivo') is null
  ),
  tudo as (
    select dia, canal, round(sum(coalesce(valor, 0)), 2) as valor, count(*)::int as notas,
           0::numeric as valor_plataforma, 0 as pedidos_plataforma
      from soma
     where dia between p_de and p_ate
     group by dia, canal
    union all
    select (x ->> 'dia')::date, 'online', (x ->> 'valor')::numeric, 0,
           (x ->> 'valor')::numeric, (x ->> 'pedidos')::int
      from jsonb_array_elements(v_plat) x
  ),
  por_dia as (
    select dia, canal, sum(valor) as valor, sum(notas)::int as notas,
           sum(valor_plataforma) as valor_plataforma, sum(pedidos_plataforma)::int as pedidos_plataforma
      from tudo
     group by dia, canal
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'dia', d.dia, 'canal', d.canal, 'valor', d.valor, 'notas', d.notas,
           'valor_plataforma', d.valor_plataforma, 'pedidos_plataforma', d.pedidos_plataforma
         ) order by d.dia, d.canal), '[]'::jsonb)
    into v_linhas
    from por_dia d;

  return jsonb_build_object(
    'de', p_de,
    'ate', p_ate,
    'hoje', (now() at time zone 'America/Sao_Paulo')::date,
    'linhas', v_linhas,
    'vendido_online', v_vendido,
    'erros', v_erros);
end $$;

comment on function public.carbo_projecao_faturamento(date, date) is
  'Projeção do Admin: faturamento por dia e canal (b2b, online, carbovapt). Notas emitidas no período (as funções _base do Finanças › NFs do mês) MAIS, no on-line, a venda paga das plataformas que faturam fora do Bling (bling_lojas.plataforma_fatura: ML Full). Devolve também vendido_online (régua da Meta Ecommerce). jsonb; guarda carbo_admin. Ver 20261294 e 20261342.';

revoke execute on function public.carbo_projecao_faturamento(date, date) from public, anon;
grant  execute on function public.carbo_projecao_faturamento(date, date) to authenticated, service_role;

notify pgrst, 'reload schema';
