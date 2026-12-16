-- ─────────────────────────────────────────────────────────────────────────────
-- NFs do mês — o faturamento pela NOTA (Finanças → Vendas → NFs do mês,
-- 16/12/2026, pedido do dono do processo).
--
-- "Faturamento do mês e as NFs que o compõem." O mês é o da EMISSÃO da nota,
-- não o do pedido: pedido de 10/10 faturado em dezembro é dezembro. O pedido
-- guarda a própria data só como registro.
--
-- ⚠️ Por que não a `data_efetiva` da `carbo_vendas_metrica`: ela sai do
--    `sale_date`, que o gatilho da nota (`20260850`) só move para a data da NF
--    na MATRIZ e com a nota em até 45 dias do pedido. A filial e o pedido
--    faturado depois disso ficam no mês do pedido. Aqui quem diz o mês é a
--    própria nota, nas duas contas.
--
-- Uma linha por NOTA VÁLIDA emitida no período, nas duas contas Bling, já
-- ligada ao pedido e com o PAPEL dela:
--   venda        entra no faturamento (o valor é o da NOTA)
--   bonificacao  aparece e NÃO soma — não é faturamento, é brinde
--   remessa      natureza sem faturamento (entrega futura): aparece, não soma
-- `conta` diz se ela soma; `motivo` diz por que não (bonificacao · remessa ·
-- sem_pedido · cancelado · orcamento · excluido).
--
-- O elo nota → pedido, na ordem (a mesma do `useNotasDosPedidos` da tela):
--   matriz  carboze_orders.bling_nf_id / bling_nf_bonificacao_id, senão
--           bling_nfe.order_id (o casamento gravado)
--   filial  carboze_orders.bling2_nf_id / bling2_nf_bonificacao_id, senão
--           bling2_orders.nf_bling_id → carboze_orders.external_ref 'bling2-<id>'
-- ⚠️ As duas contas numeram do zero: id de nota da matriz nunca é procurado
--    nas colunas da filial, e vice-versa.
-- ⚠️ A natureza é a MESMA leitura da `carbo_vendas_metrica` (matriz no raw do
--    Bling; filial na coluna do XML, raw de reserva) e as MESMAS funções de
--    cadastro (`carbo_natureza_e_bonificacao`, `carbo_natureza_sem_faturamento`).
-- ⚠️ SECURITY INVOKER: quem lê é a RLS de quem chama, como na tela de Faturamento.
--    `jsonb`, nunca `setof` (o teto de 1.000 do PostgREST vale para RPC).
-- ─────────────────────────────────────────────────────────────────────────────

create index if not exists carboze_orders_bling_nf_idx    on public.carboze_orders (bling_nf_id)              where bling_nf_id is not null;
create index if not exists carboze_orders_bling_nfb_idx   on public.carboze_orders (bling_nf_bonificacao_id)  where bling_nf_bonificacao_id is not null;
create index if not exists carboze_orders_bling2_nf_idx   on public.carboze_orders (bling2_nf_id)             where bling2_nf_id is not null;
create index if not exists carboze_orders_bling2_nfb_idx  on public.carboze_orders (bling2_nf_bonificacao_id) where bling2_nf_bonificacao_id is not null;
create index if not exists bling2_nfe_data_emissao_idx    on public.bling2_nfe (data_emissao);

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
           'pedido_total', c.pedido_total
         ) order by c.data_emissao desc, c.conta, c.bling_id), '[]'::jsonb))
    into v
    from classificadas c;

  return v;
end $$;

comment on function public.carbo_nfs_do_mes(date, date) is
  'NFs válidas emitidas no período (matriz e filial), ligadas ao pedido, com o papel (venda · bonificacao · remessa) e o motivo de não somar. Tela Finanças → NFs do mês (20261279).';

revoke execute on function public.carbo_nfs_do_mes(date, date) from public, anon;
grant  execute on function public.carbo_nfs_do_mes(date, date) to authenticated, service_role;
