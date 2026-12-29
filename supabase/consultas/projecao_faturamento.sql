-- ─────────────────────────────────────────────────────────────────────────────
-- Projeção do Admin · Faturamento do mês — conferência (só LEITURA).
-- Rodar no SQL Editor, um bloco por vez.
--
-- ⚠️ `carbo_projecao_faturamento` recusa no SQL Editor (lá não há usuário, e a
--    guarda é a flag do Admin). Por isso o BLOCO 2 faz a MESMA conta lendo as
--    funções `_base`, que o editor executa como dono.
-- ─────────────────────────────────────────────────────────────────────────────

-- BLOCO 1 · a migração 20261294 separou as duas funções?
-- Esperado: duas linhas com ok = true ("separada em base + guarda").
-- ok = false ⇒ o texto de produção era outro: a tela da Projeção mostra erro e
-- nada mudou no Finanças; me mande o `detalhe`.
select feito_em, alvo, ok, detalhe
  from public.carbo_migracao_log
 where migracao = '20261294'
 order by feito_em, alvo;


-- BLOCO 2 · o faturamento do mês até hoje, por canal (o que a tela mostra).
-- Esperado: até três linhas (b2b, online, carbovapt) e a linha TOTAL.
-- O carbovapt tem de bater com Finanças → NFs do mês → aba CarboVAPT (Faturamento);
-- b2b e online, com as abas B2B e On-line do mesmo mês.
with p as (
  select date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date as de,
         (now() at time zone 'America/Sao_Paulo')::date as ate
),
soma as (
  select case when (x ->> 'segmento') = 'online' then 'online' else 'b2b' end as canal,
         (x ->> 'valor')::numeric as valor
    from p, jsonb_array_elements(public.carbo_nfs_do_mes_base(p.de, p.ate) -> 'notas') x
   where (x ->> 'papel') = 'venda' and (x ->> 'motivo') is null
  union all
  select 'carbovapt', (x ->> 'valor')::numeric
    from p, jsonb_array_elements(public.carbo_nfse_do_mes_base(p.de, p.ate) -> 'notas') x
   where (x ->> 'motivo') is null
)
select coalesce(canal, 'TOTAL') as canal, count(*) as notas, round(sum(valor), 2) as valor
  from soma
 group by rollup (canal)
 order by (canal is null), canal;


-- BLOCO 5 · On-line da Projeção × Meta Ecommerce (29/12/2026). Só LEITURA.
-- As duas telas não mostram o mesmo número, e não é para mostrarem:
--   Projeção · On-line   NOTAS emitidas no Bling no mês (valor da nota), pelo dia da emissão
--   Meta Ecommerce       VENDAS pagas na plataforma no mês (produto), pelo dia da compra
-- Aqui: as notas on-line do mês por CANAL. Esperado: PayT e Shopee com valor próximo ao
-- da Meta Ecommerce; ML Full sem linha (a nota dele é emitida pelo Mercado Livre, não
-- pelo Bling), que é a maior parte da diferença.
select coalesce(x ->> 'canal', '(sem canal)') as canal,
       count(*) as notas,
       round(sum((x ->> 'valor')::numeric), 2) as valor
  from jsonb_array_elements(
         public.carbo_nfs_do_mes_base(
           date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date,
           (now() at time zone 'America/Sao_Paulo')::date) -> 'notas') x
 where (x ->> 'papel') = 'venda' and (x ->> 'motivo') is null and (x ->> 'segmento') = 'online'
 group by 1
 order by 3 desc;

-- BLOCO 6 — depois da 20261342: o que a TELA mostra no On-line, aberto em três partes.
--   notas_bling   notas on-line do Bling no mês (PayT, Shopee…)
--   ml_full       venda paga do ML Full no mês (não tem nota no Bling)
--   vendido       tudo o que foi vendido e pago on-line no mês (o número da Meta Ecommerce)
-- A tela mostra notas_bling + ml_full no cartão On-line e `vendido` na linha de baixo.
with p as (
  select date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date as de,
         (now() at time zone 'America/Sao_Paulo')::date as ate
), lim as (
  select de::timestamp at time zone 'America/Sao_Paulo' as ini,
         (ate + 1)::timestamp at time zone 'America/Sao_Paulo' as fim from p
)
select
  (select round(sum((x ->> 'valor')::numeric), 2)
     from p, jsonb_array_elements(public.carbo_nfs_do_mes_base(p.de, p.ate) -> 'notas') x
    where (x ->> 'papel') = 'venda' and (x ->> 'motivo') is null and (x ->> 'segmento') = 'online') as notas_bling,
  (select round(sum(e.total), 2) from public.ecommerce_orders e, lim
    where e.platform in (select l.plataforma_fatura from public.bling_lojas l where l.plataforma_fatura is not null)
      and e.ordered_at >= lim.ini and e.ordered_at < lim.fim
      and public.ecommerce_status_e_venda(e.status)) as ml_full,
  (select round(sum(e.total), 2) from public.ecommerce_orders e, lim
    where e.platform in ('mercadolivre','mercadolivre_full','amazon','nuvemshop','shopee','payt')
      and e.ordered_at >= lim.ini and e.ordered_at < lim.fim
      and public.ecommerce_status_e_venda(e.status)) as vendido;
