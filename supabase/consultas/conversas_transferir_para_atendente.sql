-- ════════════════════════════════════════════════════════════════════════════
-- Conversas: passar para o ATENDENTE o que está sem dono ou com o gestor
-- (migração 20261292). Rode UM BLOCO POR VEZ no SQL Editor, na ordem.
--
-- Os nomes abaixo são os do pedido de 21/12/2026. Para outra dupla, troque os
-- dois nomes nos quatro blocos.
-- ════════════════════════════════════════════════════════════════════════════

-- ── BLOCO 1 — quem é quem (só lê) ───────────────────────────────────────────
-- ESPERADO: duas linhas, uma de cada pessoa; a de quem RECEBE com
-- `na_equipe = true`. Mais de uma linha para o mesmo nome, ou nenhuma: pare e
-- avise (os blocos seguintes recusam ou pegam a pessoa errada).
select p.id, p.full_name,
       exists (select 1 from public.carbo_atend_membros m
                where m.user_id = p.id and m.ativo) as na_equipe
  from public.profiles p
 where p.full_name ilike 'Lucas Padilha%'
    or p.full_name ilike 'Lorran Barba%'
 order by p.full_name;

-- ── BLOCO 2 — ENSAIO: quantas, por número e situação (só lê) ────────────────
-- ESPERADO: `"ensaio": true`, `"transferidas": 0`, `"de"` e `"para"` com os
-- nomes certos e `por_numero` com a contagem de cada número.
-- "com a pessoa" = tudo o que está no nome de quem entrega (inclusive o
-- resolvido, que reabre com o mesmo dono). "sem dono" = só o que é trabalho
-- agora (aberta, em atendimento, aguardando) nos números ativos.
select jsonb_pretty(public.carbo_wa_transferir_conversas(
  (select id from public.profiles where full_name ilike 'Lucas Padilha%'),
  (select id from public.profiles where full_name ilike 'Lorran Barba%'),
  true,     -- incluir as sem dono
  true));   -- ENSAIO: não grava nada

-- ── BLOCO 3 — a LISTA, conversa a conversa (só lê) ──────────────────────────
-- ESPERADO: uma linha por conversa do BLOCO 2 (a soma tem de bater com
-- `"conversas"`), com número, cliente, telefone, de onde vem, situação, a
-- última mensagem e desde quando espera resposta.
select *
  from public.carbo_wa_transferir_lista(
    (select id from public.profiles where full_name ilike 'Lucas Padilha%'),
    true);

-- ── BLOCO 4 — TRANSFERIR (grava) ────────────────────────────────────────────
-- Só depois de ler os blocos 2 e 3. Troca SÓ o responsável; situação e datas
-- ficam como estão. O que alguém assumiu depois do ensaio não é tomado.
-- ESPERADO: `"ensaio": false` e `"transferidas"` igual (ou um pouco menor) a
-- `"conversas"`.
select jsonb_pretty(public.carbo_wa_transferir_conversas(
  (select id from public.profiles where full_name ilike 'Lucas Padilha%'),
  (select id from public.profiles where full_name ilike 'Lorran Barba%'),
  true,
  false));  -- DE VERDADE

-- ── BLOCO 5 — conferir (só lê) ──────────────────────────────────────────────
-- ESPERADO: nenhuma linha com o nome de quem entregou. As linhas de quem
-- recebeu mostram quantas conversas ficaram com ele em cada número.
select coalesce(n.rotulo, a.numero_id) as numero, a.responsavel_nome, count(*) as conversas
  from public.carbo_wa_atendimento a
  left join public.carbo_wa_numeros n on n.phone_number_id = a.numero_id
 where a.responsavel in (
         (select id from public.profiles where full_name ilike 'Lucas Padilha%'),
         (select id from public.profiles where full_name ilike 'Lorran Barba%'))
 group by 1, 2
 order by 1, 2;

-- ── DESFAZER (só se precisar) ───────────────────────────────────────────────
-- O histórico guarda cada conversa transferida (`origem = 'transferencia'`).
-- Para ver o que foi transferido e quando:
--   select numero_id, wa_id, responsavel_nome, em
--     from public.carbo_wa_atendimento_hist
--    where origem = 'transferencia' order by em desc;
