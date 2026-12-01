-- ═══════════════════════════════════════════════════════════════════════════
-- Painel do atendimento: O QUE o cliente escreveu nas rodadas que contam como
-- "Esperando resposta" (01/12/2026). Só LEITURA.
-- Suspeita: agradecimento/confirmação ("blz", "obg", "👍👍", "show") que a
-- régua `carbo_wa_pede_resposta` não reconhece e que volta a conta para cima
-- depois que o atendente resolve.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO A — os textos que MAIS se repetem entre os que esperam agora.
with r as (
  select * from public.carbo_atendimento_rodadas(now() - interval '8 days', null)
   where desfecho = 'aguardando'
)
select lower(btrim(coalesce(r.ultimo_texto, '[' || r.ultimo_tipo || ']'))) as ultimo_texto,
       count(*) as rodadas,
       count(*) filter (where r.n_pede = 1) as so_uma_mensagem
  from r
 group by 1
 order by 2 desc
 limit 40;

-- BLOCO B — a régua ATUAL diante de respostas comuns de cliente
-- (true = "pede resposta" = conta como esperando).
select t, public.carbo_wa_pede_resposta('text', t) as pede
  from unnest(array['obrigado', 'Obrigada!!', 'obg', 'vlw', 'valeu', 'blz', 'beleza', 'ok',
                    'Ok, obrigado', 'show', 'top', 'perfeito', 'certo', 'combinado', 'tá bom', 'ta bom',
                    'entendi', 'Entendi, obrigado', 'aguardo', 'fico no aguardo', 'de nada', 'tmj',
                    'boa noite', 'bom dia', '👍👍', '🙏', '❤️', 'kkkk', 'sim', 'não', 'show de bola',
                    'muito obrigado pela atenção', 'Obrigado, aguardo o rastreio']) t;
