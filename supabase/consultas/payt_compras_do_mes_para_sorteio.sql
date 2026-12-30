-- ═══════════════════════════════════════════════════════════════════════════
-- PayT: quem comprou no mês, com telefone e endereço (para o sorteio)
--
-- Uma linha por COMPRA (o carrinho: venda + order bump + upsell contam uma vez),
-- só compra paga (cancelada, estornada e pendente ficam de fora), do dia 01/12
-- até a hora em que a consulta roda. Só leitura.
--
-- No SQL Editor: troque "Limit 100" por "No limit" antes de rodar e use
-- Export > CSV. O arquivo tem dado de cliente: não entra no repositório.
--
-- `compras_no_mes` = quantas compras a mesma pessoa (mesmo telefone) fez no
-- período: serve para decidir se cada compra vale um número ou cada pessoa um.
-- ═══════════════════════════════════════════════════════════════════════════
with linhas as (
  select o.*,
         coalesce(nullif(o.platform_order_number, ''), split_part(o.order_id, '-', 1)) as compra
    from public.ecommerce_orders o
   where o.platform = 'payt'
     and public.ecommerce_status_e_venda(o.status)
     and o.ordered_at >= timestamptz '2026-12-01 00:00:00-03'
     and o.ordered_at <= now()
), compras as (
  select l.compra,
         min(l.ordered_at)                                  as comprou_em,
         sum(l.total)                                       as valor,
         string_agg(distinct l.product_name, ' + ')         as produtos,
         (array_agg(l.raw order by l.ordered_at))[1]        as raw,
         max(l.cliente_nome)                                as nome,
         max(l.cliente_fone)                                as fone,
         max(l.cliente_email)                               as email
    from linhas l
   group by l.compra
), com_endereco as (
  select c.*,
         case when coalesce(c.raw -> 'shipping' -> 'address' ->> 'street', '') <> ''
              then c.raw -> 'shipping' -> 'address'
              else c.raw -> 'customer' -> 'billing_address' end as e
    from compras c
)
select to_char(c.comprou_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as data_da_compra,
       c.compra                                                   as pedido_payt,
       coalesce(c.nome, c.raw -> 'customer' ->> 'name')           as nome_completo,
       coalesce(c.fone, c.raw -> 'customer' ->> 'phone')          as telefone,
       c.email                                                    as email,
       c.e ->> 'street'                                           as rua,
       c.e ->> 'street_number'                                    as numero,
       c.e ->> 'complement'                                       as complemento,
       c.e ->> 'district'                                         as bairro,
       c.e ->> 'city'                                             as cidade,
       c.e ->> 'estate'                                           as uf,
       c.e ->> 'zipcode'                                          as cep,
       c.produtos,
       c.valor,
       count(*) over (partition by coalesce(
         public.carbo_fone_chave(coalesce(c.fone, c.raw -> 'customer' ->> 'phone')), c.compra)) as compras_no_mes
  from com_endereco c
 order by c.comprou_em;
