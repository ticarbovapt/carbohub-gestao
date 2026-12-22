-- ═══════════════════════════════════════════════════════════════════════════
-- Modelos da Meta: o que é cada variável (22/12/2026)
--
-- A Meta só conhece `{{1}}`. Quem cria o modelo pela tela diz o que ela é
-- (primeiro nome, nome completo ou um texto), e isso fica guardado no catálogo
-- para o "Novo disparo" já chegar com a origem certa.
--   variaveis = [{"nome": "1", "de": "primeiro_nome", "rotulo": "nome do cliente"}]
-- ⚠️ `carbo_wa_modelos_meta_gravar` (a releitura da Meta) não toca esta coluna.
-- ═══════════════════════════════════════════════════════════════════════════
alter table public.carbo_wa_modelos_meta add column if not exists variaveis jsonb;
