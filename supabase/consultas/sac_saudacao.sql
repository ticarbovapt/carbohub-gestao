-- Saudação automática do CarboZé SAC (20261259). Rodar no SQL Editor, um bloco por vez.

-- BLOCO 1 — conferir: 1 linha, numero_id 1347087218483622, ativo = false.
select numero_id, ativo, intervalo, texto from public.carbo_wa_saudacao;

-- BLOCO 2 — LIGAR (só o SAC).
update public.carbo_wa_saudacao set ativo = true, atualizado_em = now()
 where numero_id = '1347087218483622';

-- BLOCO 3 — acompanhar: o que saiu e o que falhou (erro preenchido).
select decidido_em at time zone 'America/Sao_Paulo' as quando, wa_id,
       wamid_resposta is not null as enviada, erro
  from public.carbo_wa_saudacao_envios
 order by decidido_em desc limit 30;

-- BLOCO 4 — DESLIGAR.
update public.carbo_wa_saudacao set ativo = false, atualizado_em = now()
 where numero_id = '1347087218483622';
