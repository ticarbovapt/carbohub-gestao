-- ─────────────────────────────────────────────────────────────────────────────
-- NFs do mês: "canceling statement due to statement timeout" (17/12/2026)
--
-- Queixa do Finanças: nov/2026 não abria para algumas pessoas e demorava para
-- todos. Duas causas, as duas conhecidas do repo:
-- 1. ⚠️ A função era `security invoker`: para quem não é admin, as regras de
--    acesso de carboze_orders, bling_nfe, bling2_nfe, bling2_orders e
--    bling_orders entravam LINHA A LINHA em cada busca — e o tempo dependia de
--    quem abria (o "só para algumas pessoas"). Hoje roda como DONO e se guarda
--    no próprio corpo: `carbo_exige_app(['carbo_financas'])` (admin passa; SQL
--    Editor e service role passam, para a consulta nfs_do_mes_x_metas).
-- 2. ⚠️ O pedido de cada nota era achado por `lateral … where (conta = 1 and
--    bling_nf_id = x) or (conta = 2 and bling2_nf_id = x)` — com OR o Postgres
--    faz uma busca por NOTA. Hoje são CTEs em lote, por igualdade (hash join):
--    mesma precedência (venda › bonificação › bling_nfe.order_id › pedido do
--    Bling 2 pelo external_ref) e o MESMO jsonb.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.carbo_nfs_do_mes(p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v jsonb;
begin
  perform public.carbo_exige_app(array['carbo_financas']);

  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 400 then
    raise exception 'Período inválido (de % a %, até 400 dias).', p_de, p_ate using errcode = '22023';
  end if;

  with notas as materialized (
    select 1::int as conta, n.bling_id, n.numero, n.serie, n.chave_acesso, n.data_emissao, n.valor_total,
           n.situacao, n.pdf_url, n.xml_url, n.contato_nome, n.contato_cnpj,
           (n.raw_data -> 'naturezaOperacao') ->> 'id' as natureza,
           n.order_id as pedido_casado
      from public.bling_nfe n
     where n.data_emissao between p_de and p_ate
       and public.carbo_nf_valida(n.situacao)
    union all
    select 2, n2.bling_id, n2.numero, n2.serie, n2.chave_acesso, n2.data_emissao, n2.valor_total,
           n2.situacao, n2.pdf_url, n2.xml_url, n2.contato_nome, n2.contato_cnpj,
           coalesce(n2.natureza_operacao, (n2.raw_data -> 'naturezaOperacao') ->> 'id'),
           null::uuid
      from public.bling2_nfe n2
     where n2.data_emissao between p_de and p_ate
       and public.bling2_nf_e_valida(n2.situacao)
  ),
  ids1 as materialized (select bling_id from notas where conta = 1),
  ids2 as materialized (select bling_id from notas where conta = 2),
  -- O pedido nosso que cita a nota numa coluna dele: a de VENDA primeiro,
  -- depois a de BONIFICAÇÃO (o `ov` e o `ob` de antes).
  por_coluna as materialized (
    select distinct on (conta, nf) conta, nf, id, bonif
      from (
        select 1 as conta, o.bling_nf_id as nf, o.id, false as bonif
          from public.carboze_orders o where o.bling_nf_id in (select bling_id from ids1)
        union all
        select 2, o.bling2_nf_id, o.id, false
          from public.carboze_orders o where o.bling2_nf_id in (select bling_id from ids2)
        union all
        select 1, o.bling_nf_bonificacao_id, o.id, true
          from public.carboze_orders o where o.bling_nf_bonificacao_id in (select bling_id from ids1)
        union all
        select 2, o.bling2_nf_bonificacao_id, o.id, true
          from public.carboze_orders o where o.bling2_nf_bonificacao_id in (select bling_id from ids2)
      ) x
     order by conta, nf, bonif, id
  ),
  -- Filial importada: pedido do Bling 2 que cita a nota → o pedido nosso pelo external_ref.
  pelo_bling2 as materialized (
    select distinct on (bo.nf_bling_id) bo.nf_bling_id as nf, o.id
      from public.bling2_orders bo
      join public.carboze_orders o on o.external_ref = 'bling2-' || bo.bling_id
     where bo.nf_bling_id in (select bling_id from ids2)
     order by bo.nf_bling_id, o.id
  ),
  ligadas as (
    select nt.*,
           coalesce(pc.id, nt.pedido_casado, pb.id) as pedido_id,
           coalesce(pc.bonif, false) as e_remessa_bonif
      from notas nt
      left join por_coluna pc on pc.conta = nt.conta and pc.nf = nt.bling_id
      left join pelo_bling2 pb on nt.conta = 2 and pc.id is null and pb.nf = nt.bling_id
  ),
  classificadas as (
    select l.*, o.order_number, o.created_at as pedido_em, o.status::text as status,
           coalesce(o.excluir_metricas, false) as excluir_metricas, o.segmento,
           o.customer_name, o.customer_trade_name, o.vendedor_id, o.vendedor_name, o.total as pedido_total,
           o.external_ref,
           case
             when l.e_remessa_bonif or public.carbo_natureza_e_bonificacao(l.natureza) then 'bonificacao'
             when public.carbo_natureza_sem_faturamento(l.natureza)                    then 'remessa'
             else 'venda'
           end as papel
      from ligadas l
      left join public.carboze_orders o on o.id = l.pedido_id
  ),
  -- a nota sem pedido nosso, da filial: o pedido do Bling 2 que a cita
  sem_pedido_b2 as materialized (
    select distinct on (bo.nf_bling_id) bo.nf_bling_id as nf, bo.numero_loja, bo.loja_id
      from public.bling2_orders bo
     where bo.nf_bling_id in (select bling_id from ids2)
     order by bo.nf_bling_id, bo.bling_id
  ),
  com_canal as (
    select c.*,
           case
             when coalesce(b2.numero_loja, b1.numero_loja, bn.numero_loja) like 'PAYT\_%' then 'PayT'
             else coalesce(nullif(l2.nome, ''), nullif(l1.nome, ''), nullif(ln.nome, ''),
                           case when coalesce(b2.loja_id, b1.loja, bn.loja_id) is not null
                                then 'Loja ' || coalesce(b2.loja_id, b1.loja, bn.loja_id) end)
           end as canal
      from classificadas c
      -- pedido importado da filial: external_ref 'bling2-<id>'
      left join public.bling2_orders b2
             on b2.bling_id = (substring(c.external_ref from '^bling2-([0-9]{1,18})$'))::bigint
      left join public.bling2_lojas l2 on l2.bling_id = b2.loja_id
      -- pedido importado da matriz: external_ref 'bling-<id>'
      left join lateral (
        select bo.numero_loja, public.carbo_bling_id_do_json(bo.raw_data -> 'loja' ->> 'id') as loja
          from public.bling_orders bo
         where bo.bling_id = (substring(c.external_ref from '^bling-([0-9]{1,18})$'))::bigint
      ) b1 on true
      left join public.bling_lojas l1 on l1.bling_id = b1.loja
      left join sem_pedido_b2 bn on c.pedido_id is null and c.conta = 2 and bn.nf = c.bling_id
      left join public.bling2_lojas ln on ln.bling_id = bn.loja_id
  )
  select jsonb_build_object('notas', coalesce(jsonb_agg(jsonb_build_object(
           'conta', c.conta,
           'bling_id', c.bling_id,
           'numero', c.numero,
           'serie', c.serie,
           'chave_acesso', c.chave_acesso,
           'data_emissao', c.data_emissao,
           'valor', c.valor_total,
           'situacao', c.situacao,
           'pdf_url', c.pdf_url,
           'xml_url', c.xml_url,
           'contato_nome', c.contato_nome,
           'contato_cnpj', c.contato_cnpj,
           'papel', c.papel,
           'motivo', case
             when c.papel <> 'venda'                then c.papel
             when c.pedido_id is null               then 'sem_pedido'
             when c.status = 'cancelled'            then 'cancelado'
             when c.status = 'quote'                then 'orcamento'
             when c.excluir_metricas                then 'excluido'
           end,
           'pedido_id', c.pedido_id,
           'order_number', c.order_number,
           'pedido_em', c.pedido_em,
           'segmento', c.segmento,
           'customer_name', c.customer_name,
           'customer_trade_name', c.customer_trade_name,
           'vendedor_id', c.vendedor_id,
           'vendedor_name', c.vendedor_name,
           'pedido_total', c.pedido_total,
           'canal', c.canal
         ) order by c.data_emissao desc, c.conta, c.bling_id), '[]'::jsonb))
    into v
    from com_canal c;

  return v;
end $$;

revoke execute on function public.carbo_nfs_do_mes(date, date) from public, anon;
grant  execute on function public.carbo_nfs_do_mes(date, date) to authenticated, service_role;

notify pgrst, 'reload schema';
