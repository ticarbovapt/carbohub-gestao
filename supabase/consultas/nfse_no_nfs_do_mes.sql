-- ═══════════════════════════════════════════════════════════════════════════
-- NFs do mês · aba CarboVAPT: conferir as NFS-e do Portal Nacional (20261293)
-- Só LEITURA. Rode no SQL Editor, um bloco por vez. Troque as datas se quiser.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — o resumo do mês, por série.
-- Esperado: uma linha por série (2 = emitida pelo sistema; 70000 = emissor do
-- portal), com quantas notas, o valor, quantas têm pedido no sistema e quantas
-- ainda não chegaram do portal. Se `cnpj_configurado` vier false, falta a chave
-- `nfse_cnpj_proprio` em carbo_config_fiscal e só aparecem as do sistema.
with r as (select public.carbo_nfse_do_mes(date '2026-12-01', date '2026-12-31') as j),
     n as (select r.j ->> 'cnpj_configurado' as cnpj_configurado, x from r, jsonb_array_elements(r.j -> 'notas') x)
select cnpj_configurado,
       x ->> 'serie'                                              as serie,
       count(*)                                                   as notas,
       sum((x ->> 'valor')::numeric)                              as valor,
       count(*) filter (where x ->> 'pedido_id' is not null)      as com_pedido,
       count(*) filter (where x ->> 'pedido_id' is null)          as sem_pedido,
       count(*) filter (where x ->> 'motivo' is not null)         as nao_somam,
       count(*) filter (where (x ->> 'no_espelho')::boolean is false) as ainda_nao_chegaram
  from n
 group by 1, 2
 order by 2;

-- BLOCO 2 — nota a nota (as 50 mais recentes do período).
with r as (select public.carbo_nfse_do_mes(date '2026-12-01', date '2026-12-31') as j)
select x ->> 'data_emissao' as emitida, x ->> 'numero' as numero, x ->> 'serie' as serie,
       (x ->> 'valor')::numeric as valor, (x ->> 'valor_liquido')::numeric as liquido,
       x ->> 'tomador_nome' as tomador, x ->> 'order_number' as pedido,
       x ->> 'vendedor_name' as vendedor, x ->> 'motivo' as nao_soma_porque, x ->> 'origem' as origem
  from r, jsonb_array_elements(r.j -> 'notas') x
 limit 50;
