-- ─────────────────────────────────────────────────────────────────────────────
-- Conferência da Etapa 9 da célula (itens 3, 4 e 5), depois do merge.
-- docs/atendimento-celula/PLANO.md · só LEITURA: nada aqui muda dado.
-- Cole um bloco por vez no SQL Editor (ele mostra só o resultado da última consulta).
-- ─────────────────────────────────────────────────────────────────────────────

-- ── BLOCO 1 — As três migrações entraram ────────────────────────────────────
-- Esperado: uma linha "ok = true" por alvo. Linha com ok = false diz no detalhe o
-- que não entrou (o cron, um tipo de aviso…). Migração ausente = não rodou ainda.
select migracao, alvo, ok, detalhe
  from public.carbo_migracao_log
 where migracao in ('20261244000000', '20261245000000', '20261246000000')
 order by migracao, feito_em;

-- ── BLOCO 2 — Item 3: motivo e desfecho ao resolver ─────────────────────────
-- Esperado: ativo = false e obrigatoria = false (nasce desligado), 9 motivos e
-- 6 desfechos na lista.
select (select ativo from public.carbo_atend_tab_config where id)        as classificacao_ligada,
       (select obrigatoria from public.carbo_atend_tab_config where id)  as obrigatoria,
       (select count(*) from public.carbo_atend_tab_itens where tipo = 'motivo' and ativo)   as motivos,
       (select count(*) from public.carbo_atend_tab_itens where tipo = 'desfecho' and ativo) as desfechos;

-- ── BLOCO 3 — Item 4: o agendamento do resumo semanal ───────────────────────
-- Esperado: uma linha, 37 11 * * 1 (segunda 8h37 de Brasília), active = true.
-- O resumo só sai depois de ligado no botão "Resumo semanal" do Painel da célula.
select jobname, schedule, active
  from cron.job
 where jobname = 'carbo-atend-resumo-semanal';

-- ── BLOCO 4 — Item 4: ensaio do resumo (não envia nada) ─────────────────────
-- Esperado: "Resumo da semana · 22/11 a 28/11" (domingo a sábado; a semana muda toda segunda), o texto com os números e quantas
-- pessoas receberiam. recebem = 0 ⇒ ninguém está na lista dos alertas do Ao vivo.
select r ->> 'titulo' as titulo,
       r ->> 'texto' as texto,
       r ->> 'destinatarios' as recebem
  from (select public.carbo_atend_resumo_semanal(true) as r) x;

-- ── BLOCO 5 — Item 5: feedback 1:1 ──────────────────────────────────────────
-- Esperado: todas as colunas true. Uma false diz o que faltou (tabela, função ou
-- tipo de aviso). As tabelas nascem vazias.
select
  (to_regclass('public.carbo_atend_feedbacks') is not null)       as tabela_1a1,
  (to_regclass('public.carbo_atend_feedback_acoes') is not null)  as tabela_combinados,
  ((select count(distinct p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in (
       'carbo_atend_fb_numeros', 'carbo_atend_fb_lista', 'carbo_atend_fb_pessoa', 'carbo_atend_fb_salvar',
       'carbo_atend_fb_excluir', 'carbo_atend_fb_acao', 'carbo_atend_fb_meus', 'carbo_atend_fb_ciente')) = 8) as funcoes_8,
  ((select count(*) from public.carbo_notif_tipos where tipo in ('atend_feedback', 'atend_feedback_ciente')) = 2) as avisos_2;
