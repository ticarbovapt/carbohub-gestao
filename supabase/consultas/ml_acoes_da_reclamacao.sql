-- ═══════════════════════════════════════════════════════════════════════════
-- Item 7 da Etapa 8 (ações do ML nos Escalados) — a MEDIÇÃO antes de construir
-- (01/12/2026). SÓ LEITURA, sobre o espelho `ml_posvenda_claims` (o `raw` é o
-- corpo da reclamação como o ML mandou, com `players[].available_actions`).
--
-- A pergunta: o que o ML deixa o VENDEDOR fazer nas reclamações, e com que
-- frequência? Sem isso, botão de "reembolsar" ou "aceitar devolução" seria
-- palpite — e esses botões mexem em dinheiro e não se desfazem.
-- Cole os blocos UM POR VEZ (o SQL Editor mostra só o resultado do último).
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — ações que o ML oferece ao vendedor nas reclamações ABERTAS,
-- por etapa (claim = antes da mediação; dispute = o ML está mediando).
-- `reclamacoes` = em quantas aparece; `obrigatoria` = o ML exige a ação;
-- `exemplo` = uma reclamação para eu olhar o corpo.
select c.stage, c.type,
       coalesce(a ->> 'action', a #>> '{}')            as acao,
       count(distinct c.claim_id)                      as reclamacoes,
       count(*) filter (where a ->> 'mandatory' = 'true') as obrigatoria,
       min(c.claim_id)                                 as exemplo
  from public.ml_posvenda_claims c
  cross join lateral jsonb_array_elements(
         case when jsonb_typeof(c.raw -> 'players') = 'array' then c.raw -> 'players' else '[]'::jsonb end) p
  cross join lateral jsonb_array_elements(
         case when jsonb_typeof(p -> 'available_actions') = 'array' then p -> 'available_actions' else '[]'::jsonb end) a
 where c.status = 'opened'
   and p ->> 'role' = 'respondent'
 group by 1, 2, 3
 order by 1, 2, 4 desc;

-- BLOCO 2 — o volume: reclamações abertas por etapa, e quantas o vendedor
-- não pode fazer NADA (lista vazia = o ML decide).
select c.stage, c.type,
       count(*)                                                     as abertas,
       count(*) filter (where not exists (
         select 1
           from jsonb_array_elements(case when jsonb_typeof(c.raw -> 'players') = 'array'
                                          then c.raw -> 'players' else '[]'::jsonb end) p,
                jsonb_array_elements(case when jsonb_typeof(p -> 'available_actions') = 'array'
                                          then p -> 'available_actions' else '[]'::jsonb end) a
          where p ->> 'role' = 'respondent'))                       as sem_acao_do_vendedor
  from public.ml_posvenda_claims c
 where c.status = 'opened'
 group by 1, 2
 order by 3 desc;

-- BLOCO 3 — quantas reclamações do ML chegaram aos Escalados (é o tamanho
-- real do item 7: o gestor só usa os botões no que foi escalado a ele).
select e.status, count(*) as escalados,
       count(*) filter (where c.stage = 'claim')   as em_reclamacao,
       count(*) filter (where c.stage = 'dispute') as em_mediacao
  from public.carbo_atend_escalados e
  left join public.ml_posvenda_claims c on c.claim_id::text = e.ref
 where e.origem = 'ml_reclamacao'
 group by 1;
