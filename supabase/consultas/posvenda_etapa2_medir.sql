-- ============================================================================
-- Etapa 2 do pós-venda: medir os bugs 9, 10 e 11 (só leitura)
-- ============================================================================
-- A origem dos três não foi achada no código. Cada bloco responde a uma
-- pergunta; rode UM de cada vez (o SQL Editor só mostra o resultado da última
-- consulta do bloco) e cole o resultado no chat.
-- ============================================================================


-- ── BLOCO 1 — bug 9: mensagem nossa que aparece só como "[promo Noronha]" ────
-- Mostra as mensagens NOSSAS dos últimos 30 dias cujo texto guardado é só um
-- rótulo entre colchetes, agrupadas por quem as gravou.
-- Espera: poucas linhas. A coluna "origem" diz o caminho (disparo, teste de
-- modelo, retomada…); é nele que o texto de verdade tem de passar a ser gravado.
select coalesce(m.payload ->> 'automatico', case when m.enviado_por is not null then 'pessoa' else '(sem marca)' end) as origem,
       m.tipo,
       left(m.texto, 80)          as texto_guardado,
       count(*)                   as vezes,
       max(m.ocorrido_em)         as ultima
  from public.carbo_wa_mensagens m
 where m.direcao = 'saida'
   and m.ocorrido_em > now() - interval '30 days'
   and m.texto ~ '^\s*\[[^\]]{1,80}\]\s*$'
 group by 1, 2, 3
 order by vezes desc
 limit 30;


-- ── BLOCO 2 — bug 10: "Código de rastreio: #" no aviso automático ────────────
-- Mostra os modelos de aviso cujo texto espelhado tem "#", e as variáveis de
-- cada um. Espera: a linha da etapa em que o "#" aparece na conversa.
-- Se NÃO vier linha nenhuma, o "#" não está no nosso espelho: está no modelo
-- aprovado na Meta, e a correção é lá.
select t.etapa, t.canal_envio, t.meta_template_nome,
       substring(t.texto from '.{0,40}#.{0,40}') as trecho_com_cerquilha,
       t.meta_variaveis
  from public.carbo_msg_templates t
 where t.texto like '%#%'
 order by t.etapa;


-- ── BLOCO 3 — bug 11: áudio do cliente que não abre ──────────────────────────
-- Dos áudios recebidos nos últimos 14 dias, quantos estão guardados no nosso
-- cofre (bucket wa-midia). Áudio fora do cofre depende de a Meta ainda ter o
-- arquivo; depois de alguns dias ela não entrega mais.
-- Espera: "no_cofre" igual a "audios" (ou quase). Diferença grande = o áudio
-- não está sendo guardado quando chega, e é isso que não abre.
select (m.ocorrido_em at time zone 'America/Sao_Paulo')::date as dia,
       count(*)                                               as audios,
       count(*) filter (where m.midia_id is null)             as sem_id_da_midia,
       count(*) filter (where exists (
         select 1 from storage.objects o
          where o.bucket_id = 'wa-midia' and o.name = 'm/' || m.midia_id)) as no_cofre,
       string_agg(distinct m.midia_mime, ', ')                as formatos
  from public.carbo_wa_mensagens m
 where m.direcao = 'entrada'
   and m.tipo in ('audio', 'voice')
   and m.ocorrido_em > now() - interval '14 days'
 group by 1
 order by 1 desc;
