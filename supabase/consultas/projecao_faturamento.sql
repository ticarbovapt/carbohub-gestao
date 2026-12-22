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
