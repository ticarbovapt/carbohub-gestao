-- ═══════════════════════════════════════════════════════════════════════════
-- Faturamento, Placar e comissão (20261208000000 · 20261208000001 ·
-- 20261208000002 · 20261209000000). SÓ LEITURA. Cole bloco a bloco.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — ANTES de mergear: o tamanho de cada correção.
select 'conta no faturamento COM NF cancelada (sai com a correção)' as caso,
       count(*) as pedidos, round(coalesce(sum(total), 0), 2) as valor
  from public.carbo_vendas_metrica
 where conta_metrica and (public.carbo_nf_invalida(nf_situacao) or nf_invalida)
union all
select 'pedido sem data de venda que MUDA DE DIA (regra nova: 00:00 UTC exato fica)',
       count(*), round(coalesce(sum(total), 0), 2)
  from public.carbo_vendas_metrica
 where conta_metrica and sale_date is null
   and (created_at at time zone 'UTC')::time <> '00:00:00'
   and data_efetiva <> (created_at at time zone 'America/Sao_Paulo')::date
union all
select 'desses, os que MUDAM DE MÊS',
       count(*), round(coalesce(sum(total), 0), 2)
  from public.carbo_vendas_metrica
 where conta_metrica and sale_date is null
   and (created_at at time zone 'UTC')::time <> '00:00:00'
   and date_trunc('month', data_efetiva) <> date_trunc('month', (created_at at time zone 'America/Sao_Paulo')::date)
union all
select 'gravados às 00:00 UTC exatas (data pura do Bling — NÃO mudam)',
       count(*), round(coalesce(sum(total), 0), 2)
  from public.carbo_vendas_metrica
 where conta_metrica and sale_date is null
   and (created_at at time zone 'UTC')::time = '00:00:00'
union all
select 'conta marcado "não contar nas métricas"',
       count(*), round(coalesce(sum(total), 0), 2)
  from public.carbo_vendas_metrica where conta_metrica and excluir_metricas;

-- BLOCO 2 — DEPOIS do merge: as migrações entraram?
-- ESPERADO: as quatro versões listadas.
select version from supabase_migrations.schema_migrations
 where version in ('20261208000000','20261208000001','20261208000002','20261209000000')
 order by 1;

-- BLOCO 3 — DEPOIS do merge: o que cada troca no texto vivo fez.
-- ESPERADO: ok = true em todas. ok = false diz qual objeto não foi trocado e
-- por quê (o texto de produção não bateu) — mande o resultado.
select feito_em, migracao, alvo, ok, detalhe from public.carbo_migracao_log order by feito_em;

-- BLOCO 4 — DEPOIS do merge: o ensaio do plano de segurança.
-- ESPERADO: ok = true. Com false, o detalhe diz o que falhou (nada foi aplicado).
select feito_em, ok, left(detalhe, 500) as detalhe from public.carbo_seg_ensaio order by feito_em desc limit 1;
