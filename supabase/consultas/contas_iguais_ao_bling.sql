-- ─────────────────────────────────────────────────────────────────────────────
-- Contas a pagar e a receber IGUAIS ao Bling — medir, ensaiar e ligar
-- (migração 20261295; robôs `bling-contas-espelho` e `bling2-contas`)
--
-- Rode UM BLOCO por vez no SQL Editor (ele mostra só o resultado do último
-- comando). Os blocos 1 a 4 só LEEM. O 5 muda o comportamento do aplicador.
-- ─────────────────────────────────────────────────────────────────────────────


-- ════════════════════════════════════════════════════════════════════════════
-- BLOCO 1 — os robôs estão relendo? (só leitura)
-- Espera: linhas das últimas rodadas, `ok = true`. No resumo da matriz aparecem
-- `listagem_completa`, `fila`, `detalhados`, `excluidos_no_bling`; no da filial,
-- `historico` com `relidos`. Sem essas chaves = a função nova ainda não subiu.
-- `listagem_suspeita` ou `erros` > 0 = cole o resumo no chat.
-- ════════════════════════════════════════════════════════════════════════════
select * from (
  (select 'matriz' as empresa, rodou_em at time zone 'America/Sao_Paulo' as quando, ok, ms, resumo
     from public.bling_contas_espelho_log order by rodou_em desc limit 3)
  union all
  (select 'filial', rodou_em at time zone 'America/Sao_Paulo', ok, ms, resumo
     from public.bling2_contas_espelho_log order by rodou_em desc limit 3)
) x order by 1, 2 desc;


-- ════════════════════════════════════════════════════════════════════════════
-- BLOCO 2 — a CONFERÊNCIA Hub × Bling, em números (só leitura)
-- Espera: 4 linhas. Na matriz, `em_aberto` e `quitado` trazem os dois lados
-- (hub × bling) e `divergencias.contagem` diz quantos títulos e quanto em R$ há
-- em cada motivo. Na filial a tela lê o próprio espelho: o que aparece é o que
-- o espelho ainda não sabe (quitado sem data de baixa, nunca detalhado).
-- ⚠️ `baixa_do_bling_ainda_sem_data_lida`, `quitado_sem_data_da_baixa` e
-- `nunca_detalhado` CAEM sozinhos a cada rodada (o robô lê o histórico aos
-- poucos); rode de novo em algumas horas para ver o que sobra de verdade.
-- ════════════════════════════════════════════════════════════════════════════
select 'matriz · pagar'   as o_que, jsonb_pretty(public.fin_contas_conferencia('matriz', 'pagar',   0) - 'gerado_em') as resultado
union all
select 'matriz · receber', jsonb_pretty(public.fin_contas_conferencia('matriz', 'receber', 0) - 'gerado_em')
union all
select 'filial · pagar',   jsonb_pretty(public.fin_contas_conferencia('filial', 'pagar',   0) - 'gerado_em')
union all
select 'filial · receber', jsonb_pretty(public.fin_contas_conferencia('filial', 'receber', 0) - 'gerado_em');


-- ════════════════════════════════════════════════════════════════════════════
-- BLOCO 3 — os TÍTULOS que não batem na matriz, até 15 por motivo (só leitura)
-- Espera: uma linha por título, com o lado do Hub e o lado do Bling.
-- É a lista para abrir no Bling e conferir. Zero linhas = tudo bate.
-- ════════════════════════════════════════════════════════════════════════════
select t.tipo, e ->> 'motivo' as motivo, e ->> 'numero' as numero, e ->> 'nome' as nome,
       e ->> 'hub_status' as hub_status, e ->> 'bling_situacao' as bling_situacao,
       e ->> 'hub_valor' as hub_valor, e ->> 'bling_valor' as bling_valor, e ->> 'bling_saldo' as bling_saldo,
       e ->> 'hub_vencimento' as hub_venc, e ->> 'bling_vencimento' as bling_venc,
       e ->> 'hub_baixa' as hub_baixa, e ->> 'bling_baixa' as bling_baixa,
       e ->> 'baixa_feita_aqui' as baixa_feita_aqui, e ->> 'bling_baixa_erro' as recusa_do_bling,
       e ->> 'origem' as origem, e ->> 'bling_id' as bling_id
  from (values ('pagar'), ('receber')) t(tipo)
 cross join lateral jsonb_array_elements(public.fin_contas_conferencia('matriz', t.tipo, 15) #> '{divergencias,exemplos}') e
 order by 1, 2, 3;


-- ════════════════════════════════════════════════════════════════════════════
-- BLOCO 4 — ENSAIO de "o Bling é a fonte" (não grava nada)
-- Mostra quantos títulos MUDARIAM com a regra ligada: excluído no Bling vira
-- cancelado aqui, e o DIA da baixa passa a ser o do Bling quando difere.
-- Espera: um jsonb com `ensaio: true`, `bling_e_a_fonte: true` e `atualizados`
-- por tipo. Esse número deve ser perto de `excluido_no_bling` +
-- `data_da_baixa_diferente` do BLOCO 2. Muito maior que isso = cole no chat
-- antes de ligar.
-- ════════════════════════════════════════════════════════════════════════════
select jsonb_pretty(public.fin_bling1_contas_aplicar(true, true));


-- ════════════════════════════════════════════════════════════════════════════
-- BLOCO 5 — LIGA "o Bling é a fonte" na matriz e aplica agora
-- ⚠️ Só depois de olhar os blocos 2, 3 e 4. O que muda: título excluído no Bling
-- passa a cancelado aqui (com a nota "excluído no Bling 1"), e a data da baixa
-- daqui passa a ser a do Bling quando o dia é outro. Nada é apagado.
-- Espera: o jsonb da rodada com `ensaio: false` e `bling_e_a_fonte: true`.
-- Desligar: `update public.fin_bling_baixa_config set bling_e_a_fonte = false;`
-- (as datas já trocadas não voltam sozinhas). Desde a 20261298, ligado, o título
-- cancelado aqui e em aberto no Bling reabre sozinho.
-- ════════════════════════════════════════════════════════════════════════════
update public.fin_bling_baixa_config set bling_e_a_fonte = true, atualizado_em = now();
select jsonb_pretty(public.fin_bling1_contas_aplicar(false));


-- ════════════════════════════════════════════════════════════════════════════
-- BLOCO 6 — quanto do histórico já foi relido (só leitura)
-- Espera: 4 linhas. `sem_detalhe` e `quitado_sem_data` descem a cada rodada até
-- perto de zero (sobra só o título que o Bling quitou sem borderô).
-- `situacoes` mostra os códigos que o Bling usa: 1 aberto · 2 quitado ·
-- 3 parcial · 4 devolvido · 5 cancelado. Código 6 ou 7 com títulos = avise.
-- ════════════════════════════════════════════════════════════════════════════
select 'matriz · pagar' as espelho, count(*) as titulos,
       count(*) filter (where detalhe_em is null) as sem_detalhe,
       count(*) filter (where situacao in ('2','3') and data_pagamento is null) as quitado_sem_data,
       count(*) filter (where bordero is not null) as com_bordero_guardado,
       min(detalhe_em) at time zone 'America/Sao_Paulo' as detalhe_mais_antigo,
       (select jsonb_object_agg(coalesce(situacao, 'nula'), n) from (select situacao, count(*) n from public.bling_contas_pagar group by 1) s) as situacoes
  from public.bling_contas_pagar
union all
select 'matriz · receber', count(*), count(*) filter (where detalhe_em is null),
       count(*) filter (where situacao in ('2','3') and data_pagamento is null), count(*) filter (where bordero is not null),
       min(detalhe_em) at time zone 'America/Sao_Paulo',
       (select jsonb_object_agg(coalesce(situacao, 'nula'), n) from (select situacao, count(*) n from public.bling_contas_receber group by 1) s)
  from public.bling_contas_receber
union all
select 'filial · pagar', count(*), count(*) filter (where detalhe_em is null),
       count(*) filter (where situacao in ('2','3') and data_pagamento is null), count(*) filter (where bordero is not null),
       min(detalhe_em) at time zone 'America/Sao_Paulo',
       (select jsonb_object_agg(coalesce(situacao, 'nula'), n) from (select situacao, count(*) n from public.bling2_contas_pagar group by 1) s)
  from public.bling2_contas_pagar
union all
select 'filial · receber', count(*), count(*) filter (where detalhe_em is null),
       count(*) filter (where situacao in ('2','3') and data_pagamento is null), count(*) filter (where bordero is not null),
       min(detalhe_em) at time zone 'America/Sao_Paulo',
       (select jsonb_object_agg(coalesce(situacao, 'nula'), n) from (select situacao, count(*) n from public.bling2_contas_receber group by 1) s)
  from public.bling2_contas_receber;


-- ════════════════════════════════════════════════════════════════════════════
-- BLOCO 7 — o MUTIRÃO de releitura (20261296) está andando? (só leitura)
-- Dois agendamentos temporários relêem tudo a cada 2 min e se apagam sozinhos.
-- Espera: a 1ª linha diz se foi agendado; depois, as últimas chamadas de cada
-- conta com `faltam` DESCENDO (títulos ainda não relidos, por tipo). `faltam`
-- em zero nos dois tipos = acabou, e o agendamento some da última linha.
-- `erros` alto ou `faltam` parado = cole no chat.
-- ════════════════════════════════════════════════════════════════════════════
select * from (
  select 0 as ordem, 'agendamento' as o_que, feito_em at time zone 'America/Sao_Paulo' as quando, ok, detalhe::jsonb as resumo
    from (select feito_em, ok, to_jsonb(detalhe) as detalhe from public.carbo_migracao_log where migracao = '20261296') m
  union all
  (select 1, 'matriz', rodou_em at time zone 'America/Sao_Paulo', ok, resumo -> 'mutirao'
     from public.bling_contas_espelho_log where resumo ? 'mutirao' order by rodou_em desc limit 4)
  union all
  (select 2, 'filial', rodou_em at time zone 'America/Sao_Paulo', ok, resumo -> 'mutirao'
     from public.bling2_contas_espelho_log where resumo ? 'mutirao' order by rodou_em desc limit 4)
  union all
  select 3, 'ainda agendado: ' || jobname, null, active, to_jsonb(schedule) from cron.job where jobname like 'contas-mutirao-%'
) x order by ordem, quando desc;
