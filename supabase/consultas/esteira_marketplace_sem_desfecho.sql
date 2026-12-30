-- ═══════════════════════════════════════════════════════════════════════════
-- Esteira: pedidos de marketplace sem desfecho (20261352) — só leitura
--
-- Rode um bloco por vez (o SQL Editor mostra só o resultado do último comando).
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — quais canais ficam com a plataforma (o que a tela recebe)
-- Esperado: Mercado Livre, Amazon e a loja do ML Full. Se faltar um canal que
-- deveria estar aqui, o nome da loja no cadastro não casa com o padrão.
select 'filial' as conta, l.nome
  from public.bling2_lojas l
 where exists (select 1 from public.carbo_posvenda_canais_fora f where f.ativo and coalesce(l.nome, '') ~* f.padrao)
union all
select 'matriz', l.nome
  from public.bling_lojas l
 where l.plataforma_fatura is not null
    or exists (select 1 from public.carbo_posvenda_canais_fora f where f.ativo and coalesce(l.nome, '') ~* f.padrao)
 order by 1, 2;

-- BLOCO 2 — quantos saem das colunas, e o que a nossa cópia da plataforma diz
-- `sem cópia` = o pedido não está em ecommerce_orders: a reconferência não o
-- alcança, e ele fica recolhido no rodapé até alguém cancelar na loja.
-- `paid`/`shipped` = a reconferência pergunta ao Mercado Livre nas próximas
-- rodadas (os de mais de 90 dias, a cada 3 dias) e o card anda sozinho.
with fora as (
  select c.bling_id, c.canal, c.etapa, c.pedido_loja, c.data_pedido
    from public.carbo_esteira_cards c
   where c.etapa not in ('entregue', 'cancelado')
     and c.data_pedido < current_date - 30
     and (exists (select 1 from public.carbo_posvenda_canais_fora f where f.ativo and coalesce(c.canal, '') ~* f.padrao)
          or (c.bling_id < 0 and exists (select 1 from public.bling_lojas l
                                          where l.bling_id = c.loja_id and l.plataforma_fatura is not null)))
)
select f.canal, f.etapa,
       coalesce((select lower(max(e.status)) from public.ecommerce_orders e
                  where e.platform_order_number = f.pedido_loja), 'sem cópia') as na_plataforma,
       count(*) as pedidos, min(f.data_pedido) as mais_antigo
  from fora f
 group by 1, 2, 3
 order by 1, 2, 3;

-- BLOCO 3 — a reconferência dos antigos está andando?
-- `status_lido` é o que o Mercado Livre respondeu por último.
select c.platform, coalesce(c.status_lido, '(sem resposta)') as status_lido,
       count(*) as pedidos, max(c.conferido_em) as ultima_conferencia
  from public.ecommerce_envio_conferencia c
 group by 1, 2
 order by 1, 2;

-- BLOCO 4 — quanto tempo a tela espera pelo julgamento do Pós-venda
-- Enquanto ele não chega, o card não mostra alerta (antes mostrava os antigos:
-- "parado há Nd", "não anda sozinho"). Acima de 8000 ms a tela recebe erro.
select round(extract(epoch from (clock_timestamp() - t0)) * 1000) as ms, itens
  from (select clock_timestamp() as t0) a,
       lateral (select jsonb_array_length(public.carbo_esteira_atencao() -> 'itens') as itens
                  from (select set_config('request.jwt.claims', json_build_object(
                                 'sub', (select p.id from public.profiles p
                                          where 'carbo_admin' = any (p.allowed_interfaces) limit 1),
                                 'role', 'authenticated')::text, true) as c offset 0) s
                 where s.c is not null) b;
