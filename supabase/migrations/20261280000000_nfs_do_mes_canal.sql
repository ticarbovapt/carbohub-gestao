-- ─────────────────────────────────────────────────────────────────────────────
-- NFs do mês: o CANAL de cada nota on-line (16/12/2026, pedido do dono do
-- processo: na aba On-line, um filtro por canal — sem separar em abas).
--
-- Mesma assinatura e mesmo jsonb da `20261279`, com a chave `canal` a mais:
--   pedido importado da filial  external_ref 'bling2-<id>' → bling2_orders.loja_id → bling2_lojas.nome
--   pedido importado da matriz  external_ref 'bling-<id>'  → bling_orders.raw_data.loja.id → bling_lojas.nome
--   nota sem pedido (filial)    bling2_orders.nf_bling_id → loja
--   `numero_loja` 'PAYT_…'      → 'PayT' (chega com loja 0, como na Esteira)
-- Loja sem nome no cadastro sai como 'Loja <id>'; sem nada, nulo (a tela diz
-- "Sem canal"). ⚠️ As duas contas numeram as lojas do zero: cada pedido só
-- procura a loja na tabela da conta dele.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.carbo_nfs_do_mes(p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v jsonb;
begin
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 400 then
    raise exception 'Período inválido (de % a %, até 400 dias).', p_de, p_ate using errcode = '22023';
  end if;

  with notas as (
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
  ligadas as (
    select nt.*,
           coalesce(ov.id, ob.id, nt.pedido_casado, op.id) as pedido_id,
           (ob.id is not null) as e_remessa_bonif
      from notas nt
      -- A nota PRINCIPAL do pedido (venda), na coluna da conta dela.
      left join lateral (
        select o.id from public.carboze_orders o
         where (nt.conta = 1 and o.bling_nf_id = nt.bling_id)
            or (nt.conta = 2 and o.bling2_nf_id = nt.bling_id)
         limit 1
      ) ov on true
      -- A remessa de BONIFICAÇÃO, na coluna própria.
      left join lateral (
        select o.id from public.carboze_orders o
         where ov.id is null
           and ((nt.conta = 1 and o.bling_nf_bonificacao_id = nt.bling_id)
             or (nt.conta = 2 and o.bling2_nf_bonificacao_id = nt.bling_id))
         limit 1
      ) ob on true
      -- Filial importada: pedido do Bling 2 → o pedido nosso pelo external_ref.
      left join lateral (
        select o.id from public.bling2_orders bo
          join public.carboze_orders o on o.external_ref = 'bling2-' || bo.bling_id
         where nt.conta = 2 and ov.id is null and ob.id is null and bo.nf_bling_id = nt.bling_id
         limit 1
      ) op on true
  ),
  classificadas as (
    select l.*, o.order_number, o.created_at as pedido_em, o.status::text as status,
           coalesce(o.excluir_metricas, false) as excluir_metricas, o.segmento,
           o.customer_name, o.customer_trade_name, o.vendedor_id, o.vendedor_name, o.total as pedido_total,
           case
             when l.e_remessa_bonif or public.carbo_natureza_e_bonificacao(l.natureza) then 'bonificacao'
             when public.carbo_natureza_sem_faturamento(l.natureza)                    then 'remessa'
             else 'venda'
           end as papel
      from ligadas l
      left join public.carboze_orders o on o.id = l.pedido_id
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
      left join public.carboze_orders oc on oc.id = c.pedido_id
      left join lateral (
        select bo.numero_loja, bo.loja_id from public.bling2_orders bo
         where bo.bling_id = (substring(oc.external_ref from '^bling2-([0-9]{1,18})$'))::bigint
      ) b2 on true
      left join public.bling2_lojas l2 on l2.bling_id = b2.loja_id
      -- pedido importado da matriz: external_ref 'bling-<id>'
      left join lateral (
        select bo.numero_loja, public.carbo_bling_id_do_json(bo.raw_data -> 'loja' ->> 'id') as loja
          from public.bling_orders bo
         where bo.bling_id = (substring(oc.external_ref from '^bling-([0-9]{1,18})$'))::bigint
      ) b1 on true
      left join public.bling_lojas l1 on l1.bling_id = b1.loja
      -- nota sem pedido nosso, da filial: o pedido do Bling 2 que a cita
      left join lateral (
        select bo.numero_loja, bo.loja_id from public.bling2_orders bo
         where c.pedido_id is null and c.conta = 2 and bo.nf_bling_id = c.bling_id
         limit 1
      ) bn on true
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
