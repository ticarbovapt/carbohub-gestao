-- ═══════════════════════════════════════════════════════════════════════════
-- Etapa 5c da célula — responder o Mercado Livre pelo sistema, dono e
-- distribuição (migração 20261220000000, docs/atendimento-celula/PLANO.md).
-- Rodar no SQL Editor, UM BLOCO POR VEZ (o editor mostra só o último resultado).
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — a migração entrou? (espera: tudo true; loghouse_saiu = 0 linhas da LogHouse)
select
  (select count(*) = 1 from pg_proc where proname = 'carbo_ml_posvenda_preparar_resposta') as funcao_responder,
  (select count(*) = 1 from pg_proc where proname = 'carbo_ml_posvenda_assumir')            as funcao_assumir,
  (select count(*) = 1 from pg_proc where proname = 'carbo_ml_posvenda_lista')              as lista_sem_sobrecarga,
  (select count(*) = 1 from public.ml_posvenda_config)                                       as config_existe,
  (select count(*) = 1 from public.carbo_atend_filas where codigo = 'ml_full')               as fila_ml_full,
  (select count(*) = 0 from public.ml_posvenda_claims where platform_key = 'mercadolivre')
   and (select count(*) = 0 from public.ml_posvenda_packs where platform_key = 'mercadolivre') as loghouse_saiu;

-- BLOCO 2 — o que a migração anotou (espera: linhas ok = true; ok = false diz o que falhou)
select feito_em, alvo, ok, detalhe
  from public.carbo_migracao_log
 where migracao = '20261220000000'
 order by feito_em;

-- BLOCO 3 — LIGAR a resposta pelo sistema (escreve para o cliente no ML).
-- Depois disso a caixa de resposta aparece em atendimento…/mercado-livre.
update public.ml_posvenda_config set responder_ativo = true, atualizado_em = now() where id;

-- BLOCO 4 — as respostas enviadas (espera: ok = true; ok = false traz o que o ML disse)
select em, tipo, ref, destino, ok, http, left(texto, 80) as texto,
       case when not ok then left(resposta::text, 300) end as o_que_o_ml_disse
  from public.ml_posvenda_respostas
 order by em desc
 limit 20;

-- BLOCO 5 — o que espera o vendedor e com quem está (antes de ligar a distribuição)
select 'reclamação' as item, count(*) filter (where responsavel is null) as sem_dono, count(*) as total
  from public.ml_posvenda_claims
 where status = 'opened' and acao_responsavel = 'seller'
union all
select 'conversa', count(*) filter (where responsavel is null), count(*)
  from public.ml_posvenda_packs
 where ultima_de_vendedor is false and ultimo_comprador_em >= now() - interval '30 days';

-- A distribuição da fila "Mercado Livre · Full" liga-se em
-- admin.carbohub.com.br/atendimento/equipe (interruptor da fila), como as outras.
-- Ela só distribui o que ficar esperando DEPOIS de ligar (o marco é a hora do clique).

-- DESLIGAR a resposta (botão de pânico):
-- update public.ml_posvenda_config set responder_ativo = false, atualizado_em = now() where id;
