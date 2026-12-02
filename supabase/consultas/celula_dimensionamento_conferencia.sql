-- ─────────────────────────────────────────────────────────────────────────────
-- Conferência do Dimensionamento da célula (20261247, Etapa 9.6). Só LEITURA.
-- Cole um bloco por vez no SQL Editor.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── BLOCO 1 — A migração entrou ─────────────────────────────────────────────
-- Esperado: uma linha, 4 · 5 · 75 · 4, e as duas funções = true.
select c.min_por_rodada, c.min_por_item_mkt, c.ocupacao_pct, c.semanas,
       (to_regprocedure('public.carbo_atend_dimensionamento(int)') is not null) as funcao_grade,
       (to_regprocedure('public.carbo_atend_dim_config_definir(numeric,numeric,int,int)') is not null) as funcao_parametros
  from public.carbo_atend_dim_config c;

-- ── BLOCO 2 — Os números (como a tela os vê) ────────────────────────────────
-- A função é da gestão e recusa o SQL Editor; a marca local abaixo é a mesma
-- que o resumo semanal usa, e vale só dentro desta transação.
-- Esperado: chegadas por semana parecidas com o Painel da célula (respondidas +
-- sem resposta, por semana), o pico num dia útil de manhã, e `sem_escala` com
-- quem ainda não tem escala cadastrada.
begin;
select set_config('carbo.atend_resumo', 'on', true);
select jsonb_pretty(r -> 'totais') as totais,
       (select string_agg(p ->> 'nome', ', ') from jsonb_array_elements(r -> 'pessoas') p
         where (p ->> 'sem_escala')::boolean) as sem_escala
  from (select public.carbo_atend_dimensionamento(4) as r) x;
commit;
