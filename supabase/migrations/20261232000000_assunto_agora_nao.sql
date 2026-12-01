-- ═══════════════════════════════════════════════════════════════════════════
-- "Agora não" (o botão do modelo de retomada) deixa de contar como pergunta
-- (01/12/2026)
--
-- Revisão do "Esperando resposta" com os textos reais: o cliente que toca
-- "Agora não" no `retomada_atendimento` RECUSOU continuar — não espera nada,
-- e a rodada ficava na fila (3 casos na medição). Entra no assunto
-- "Sem interesse ou desistiu" (pede = false), que é CADASTRO: o gatilho do
-- cadastro sobe a versão e o cache se refaz no cron.
-- ⚠️ "Podemos sim" (o outro botão) CONTINUA pedindo: é o cliente aceitando
--    a retomada, e quem mandou o modelo precisa seguir a conversa.
-- ⚠️ Tolerante: erro vai a `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

do $an$
begin
  update public.carbo_wa_assuntos
     set padrao = padrao || '|^agora nao$'
   where codigo = 'sem_interesse'
     and position('^agora nao$' in padrao) = 0;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261232000000', 'carbo_wa_assuntos.sem_interesse', true,
          case when found then 'acrescentado ^agora nao$' else 'já tinha ou não existe' end);
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261232000000', 'carbo_wa_assuntos.sem_interesse', false, sqlerrm);
end $an$;
