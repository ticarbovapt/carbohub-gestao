-- ═══════════════════════════════════════════════════════════════════════════
-- Painel do atendimento: de onde vem o "Esperando resposta" (01/12/2026).
-- Feedback do time: "não diminui conforme eu vou finalizando os atendimentos".
-- Só LEITURA. Rode no SQL Editor.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — o que espera AGORA, por número e por responsável da conversa.
select n.rotulo as numero,
       coalesce(a.responsavel_nome, '(sem responsável)') as responsavel,
       count(*) as esperando
  from public.carbo_atendimento_rodadas(now() - interval '8 days', null) r
  left join public.carbo_wa_numeros n on n.phone_number_id = r.numero_id
  left join public.carbo_wa_atendimento a on a.numero_id = r.numero_id and a.wa_id = r.wa_id
 where r.desfecho = 'aguardando'
 group by 1, 2
 order by 3 desc;

-- BLOCO 2 — a tela da célula já instalada? (20261227)
select alvo, ok, detalhe from public.carbo_migracao_log
 where migracao = '20261227000000' order by feito_em;
