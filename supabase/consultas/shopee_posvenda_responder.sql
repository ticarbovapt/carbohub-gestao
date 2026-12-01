-- ═══════════════════════════════════════════════════════════════════════════
-- Etapa 6c da célula — responder o comprador da Shopee pelo chat
-- (migração 20261223000000, docs/atendimento-celula/PLANO.md).
-- Rodar no SQL Editor, UM BLOCO POR VEZ.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — a migração entrou? (espera: tudo true)
select
  (select count(*) = 1 from pg_proc where proname = 'carbo_shopee_posvenda_preparar_resposta') as funcao_preparar,
  (select count(*) = 1 from pg_proc where proname = 'shopee_posvenda_resposta_registrar')      as funcao_registrar,
  (select count(*) = 1 from public.shopee_posvenda_config)                                     as config_existe;

-- BLOCO 2 — LIGAR a resposta pelo chat da Shopee (escreve para o cliente).
update public.shopee_posvenda_config set responder_ativo = true, atualizado_em = now() where id;

-- BLOCO 3 — depois da 1ª resposta (espera ok = true; ok = false traz o que a Shopee disse)
select em, conversation_id, ok, http, left(texto, 80) as texto,
       case when not ok then left(resposta::text, 300) end as o_que_a_shopee_disse
  from public.shopee_posvenda_respostas
 order by em desc limit 20;

-- DESLIGAR (botão de pânico):
-- update public.shopee_posvenda_config set responder_ativo = false, atualizado_em = now() where id;
