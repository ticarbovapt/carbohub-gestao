-- Disparos: por que o público "Recompra" tem menos gente do que as vendas do mês.
-- Só leitura. Rode UM bloco por vez (o SQL Editor mostra só o resultado do último comando).
--
-- A regra do público (carbo_campanha_publico_base): PESSOAS, não vendas —
--   · só a loja própria (Nuvemshop e PayT): marketplace não entrega o telefone;
--   · uma linha por pessoa, pelo telefone (quem comprou três vezes conta uma);
--   · só venda paga, com telefone válido;
--   · "sem comprar há N dias": sai quem comprou de novo dentro dos últimos N dias;
--   · sai quem está em "não contatar".

-- ── BLOCO 1 ── novembro, canal a canal: linhas × pedidos × pessoas
--   `linhas` é o que a tabela guarda (uma por ITEM; na PayT, uma por transação).
--   `pedidos` é a compra. `pessoas` é quem pode receber mensagem.
--   Troque as duas datas para outro mês.
with v as (
  select o.platform,
         case when o.platform = 'payt' then coalesce(nullif(o.platform_order_number, ''), o.order_id)
              else public.ecommerce_pedido_raiz(o.platform, o.order_id) end as pedido,
         public.carbo_fone_chave(o.cliente_fone) as k
    from public.ecommerce_orders o
   where public.ecommerce_status_e_venda(o.status)
     and (o.ordered_at at time zone 'America/Sao_Paulo')::date between date '2026-11-01' and date '2026-11-30'
)
select coalesce(platform, 'TOTAL') as canal,
       count(*) as linhas,
       count(distinct platform || ':' || pedido) as pedidos,
       count(distinct platform || ':' || pedido) filter (where k ~ '^[1-9][0-9]{9}$') as pedidos_com_telefone,
       count(distinct k) filter (where k ~ '^[1-9][0-9]{9}$') as pessoas,
       platform in ('nuvemshop', 'payt') as entra_no_disparo
  from v
 group by rollup (platform)
 order by (platform is null), 3 desc;

-- ── BLOCO 2 ── o funil do público "Recompra", na loja própria, em todo o histórico
--   pessoas_com_telefone = quem já comprou na loja própria e tem telefone.
--   recompra_24 tem de bater com o número grande da tela ("Sem comprar há 24").
with c as (
  select public.carbo_fone_chave(o.cliente_fone) as k, max(o.ordered_at) as ultima,
         min(o.ordered_at) as primeira
    from public.ecommerce_orders o
   where o.platform in ('nuvemshop', 'payt') and public.ecommerce_status_e_venda(o.status)
   group by 1
), p as (select * from c where k ~ '^[1-9][0-9]{9}$')
select (select count(*) from c where k is null or k !~ '^[1-9][0-9]{9}$') as grupos_sem_telefone_valido,
       count(*) as pessoas_com_telefone,
       count(*) filter (where ultima >= now() - interval '24 days') as compraram_nos_ultimos_24_dias,
       count(*) filter (where ultima <  now() - interval '24 days') as recompra_24,
       count(*) filter (where ultima <  now() - interval '30 days') as recompra_30,
       count(*) filter (where ultima <  now() - interval '24 days'
                          and exists (select 1 from public.carbo_wa_nao_contatar n
                                       where n.removido_em is null and n.chave = p.k)) as desses_em_nao_contatar,
       to_char(min(primeira) at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') as primeira_venda_com_telefone
  from p;

-- ── BLOCO 3 ── os disparos já criados: público, filtros e quantos entraram na lista
select c.nome, c.status, c.publico, c.publico_params as filtros, c.total,
       (select count(*) from public.carbo_campanha_destinatarios d where d.disparo_id = c.id) as na_lista,
       to_char(c.criado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as criado
  from public.carbo_campanhas c
 order by c.criado_em desc
 limit 10;

-- ── BLOCO 4 ── pedidos de novembro da loja própria SEM telefone (os que ficam de fora)
--   Se este número for alto, o problema é o telefone não estar chegando do checkout.
select o.platform,
       count(distinct coalesce(nullif(o.platform_order_number, ''), o.order_id)) as pedidos_sem_telefone,
       count(distinct coalesce(nullif(o.platform_order_number, ''), o.order_id))
         filter (where nullif(btrim(o.cliente_fone), '') is not null) as tem_telefone_mas_invalido
  from public.ecommerce_orders o
 where o.platform in ('nuvemshop', 'payt') and public.ecommerce_status_e_venda(o.status)
   and (o.ordered_at at time zone 'America/Sao_Paulo')::date between date '2026-11-01' and date '2026-11-30'
   and coalesce(public.carbo_fone_chave(o.cliente_fone), '') !~ '^[1-9][0-9]{9}$'
 group by 1;

-- ── BLOCO 5 ── o que aconteceu com cada pessoa da lista, por disparo
--   `na_lista` é para quantas pessoas o disparo FOI. `entregue` é quantas receberam
--   (a Meta recusa uma parte: limite de marketing por pessoa, número sem WhatsApp).
--   A soma das linhas de um disparo é a lista inteira dele.
select c.nome,
       public.carbo_campanha_situacao(d.status, m.status) as situacao,
       coalesce(d.erro_codigo, m.erro_codigo) as codigo_da_meta,
       count(*) as pessoas
  from public.carbo_campanhas c
  join public.carbo_campanha_destinatarios d on d.disparo_id = c.id
  left join public.carbo_wa_mensagens m on m.wamid = d.wamid
 group by c.nome, c.criado_em, 2, 3
 order by c.criado_em desc, 4 desc;

-- ── BLOCO 6 ── loja própria, mês a mês: pedidos, pessoas e pessoas NOVAS
--   `pessoas_novas` = quem comprou pela primeira vez naquele mês (com telefone).
--   A última linha de `acumulado` tem de ser igual a `pessoas_com_telefone` do BLOCO 2.
with v as (
  select o.platform,
         case when o.platform = 'payt' then coalesce(nullif(o.platform_order_number, ''), o.order_id)
              else public.ecommerce_pedido_raiz(o.platform, o.order_id) end as pedido,
         public.carbo_fone_chave(o.cliente_fone) as k,
         date_trunc('month', o.ordered_at at time zone 'America/Sao_Paulo')::date as mes
    from public.ecommerce_orders o
   where o.platform in ('nuvemshop', 'payt') and public.ecommerce_status_e_venda(o.status)
), m as (
  select mes,
         count(distinct pedido) filter (where platform = 'payt') as payt,
         count(distinct pedido) filter (where platform = 'nuvemshop') as nuvemshop,
         count(distinct k) filter (where k ~ '^[1-9][0-9]{9}$') as pessoas
    from v group by mes
), n as (
  select mes1 as mes, count(*) as pessoas_novas
    from (select k, min(mes) as mes1 from v where k ~ '^[1-9][0-9]{9}$' group by k) p
   group by mes1
)
select to_char(m.mes, 'MM/YYYY') as mes, m.payt, m.nuvemshop, m.pessoas,
       coalesce(n.pessoas_novas, 0) as pessoas_novas,
       sum(coalesce(n.pessoas_novas, 0)) over (order by m.mes) as acumulado
  from m left join n using (mes)
 order by m.mes;
