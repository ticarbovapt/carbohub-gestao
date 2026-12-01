-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — Etapa 9.1: Mercado Livre e Shopee no PLACAR do
-- atendente (01/12/2026). Plano vivo: docs/atendimento-celula/PLANO.md
--
-- O Painel da célula (20261218), as metas (20261237) e a planilha só olhavam o
-- WhatsApp: a resposta dada no Mercado Livre ou na Shopee pelo sistema não
-- contava para ninguém, e quem passava o dia no marketplace parecia ter
-- trabalhado pouco — a meta de "respondidas" errava CONTRA a pessoa.
--
--   carbo_atend_mkt_respostas(de, fim)   uma linha por resposta que SAIU (ok)
--       canal  ml_reclamacao | ml_conversa | shopee
--       por    quem respondeu (o JWT de quem clicou, gravado pelas funções)
--       espera_desde  a 1ª mensagem do comprador desde a última fala do
--                     vendedor (nula = falamos sem ele ter perguntado)
--   carbo_atend_celula_painel   ganha, por pessoa × semana e no Time:
--       mkt_respondidas · mkt_ml · mkt_shopee · mkt_tmr_util_mediana
--
-- ⚠️ "Respondida" no marketplace = uma resposta ENVIADA pelo sistema
--    (`ml_posvenda_respostas` / `shopee_posvenda_respostas`, `ok`). Resposta
--    dada direto no painel do ML/Shopee não tem dono aqui e não conta.
-- ⚠️ O tempo é em minutos ÚTEIS (o mesmo horário do Painel do atendimento) e
--    só para resposta que tinha comprador esperando. A fala do vendedor que
--    encerra a espera exclui a própria resposta (1 min antes do envio: o
--    espelho grava a nossa mensagem com o horário do ML).
-- ⚠️ A meta de "Respondidas" passa a somar WhatsApp + marketplace (a tela,
--    `metaAtendente.ts`). As outras metas continuam do WhatsApp.
-- ⚠️ Troca no TEXTO VIVO do painel (no `__nucleo` se a segurança o embrulhou):
--    não bateu ⇒ anota em `carbo_migracao_log` e segue (regra de 30/11).
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_atend_mkt_respostas(p_de timestamptz, p_fim timestamptz)
returns table (por uuid, canal text, em timestamptz, espera_desde timestamptz)
language sql stable security definer set search_path = public as $$
  -- Mercado Livre — reclamação: comprador = complainant, vendedor = respondent
  select r.por, 'ml_reclamacao'::text, r.em,
         (select min(m.enviada_em) from public.ml_posvenda_claim_msgs m
           where m.claim_id = r.ref::bigint and m.sender_role = 'complainant'
             and m.enviada_em < r.em
             and m.enviada_em > coalesce((
                   select max(s.enviada_em) from public.ml_posvenda_claim_msgs s
                    where s.claim_id = r.ref::bigint and s.sender_role = 'respondent'
                      and s.enviada_em < r.em - interval '1 minute'), '-infinity'::timestamptz))
    from public.ml_posvenda_respostas r
   where r.ok and r.por is not null and r.tipo = 'reclamacao' and r.ref ~ '^[0-9]+$'
     and r.em >= p_de and r.em < p_fim
  union all
  -- Mercado Livre — conversa do pedido (pack)
  select r.por, 'ml_conversa', r.em,
         (select min(m.enviada_em) from public.ml_posvenda_pack_msgs m
           where m.pack_id = r.ref and m.seller_id = r.seller_id and m.de_vendedor is false
             and m.enviada_em < r.em
             and m.enviada_em > coalesce((
                   select max(s.enviada_em) from public.ml_posvenda_pack_msgs s
                    where s.pack_id = r.ref and s.seller_id = r.seller_id and s.de_vendedor is true
                      and s.enviada_em < r.em - interval '1 minute'), '-infinity'::timestamptz))
    from public.ml_posvenda_respostas r
   where r.ok and r.por is not null and r.tipo = 'conversa'
     and r.em >= p_de and r.em < p_fim
  union all
  -- Shopee — chat (aviso do sistema tem `de_vendedor` nulo: não é fala de ninguém)
  select r.por, 'shopee', r.em,
         (select min(m.enviada_em) from public.shopee_posvenda_msgs m
           where m.conversation_id = r.conversation_id and m.de_vendedor is false
             and m.enviada_em < r.em
             and m.enviada_em > coalesce((
                   select max(s.enviada_em) from public.shopee_posvenda_msgs s
                    where s.conversation_id = r.conversation_id and s.de_vendedor is true
                      and s.enviada_em < r.em - interval '1 minute'), '-infinity'::timestamptz))
    from public.shopee_posvenda_respostas r
   where r.ok and r.por is not null
     and r.em >= p_de and r.em < p_fim;
$$;
revoke execute on function public.carbo_atend_mkt_respostas(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.carbo_atend_mkt_respostas(timestamptz, timestamptz) to service_role;

-- ── O painel da célula ganha o marketplace ─────────────────────────────────
do $p$
declare
  v_assin constant text := '(date,integer,text)';
  v_nome text;
  v_def  text;
  v_novo text;
  v_trocas text[][] := array[
    -- 1) a agregação por pessoa × semana (antes do `chaves`)
    array['  chaves as (
    select semana, chave from a_resp',
          '  a_mkt as (
    select semana, case when grouping(pessoa) = 1 then ''*'' else pessoa end as chave,
           count(*) as mkt_respondidas,
           count(*) filter (where canal like ''ml_%'') as mkt_ml,
           count(*) filter (where canal = ''shopee'') as mkt_shopee,
           round((percentile_cont(0.5) within group (order by min_util))::numeric, 1) as mkt_tmr_util_mediana
      from (select public.carbo_atend_semana((x.em at time zone v_tz)::date) as semana, x.por::text as pessoa, x.canal,
                   case when x.espera_desde is not null then
                     public.carbo_minutos_uteis(x.espera_desde, x.em, c.hora_inicio, c.hora_fim, c.dias) end as min_util
              from public.carbo_atend_mkt_respostas(v_de, v_fim) x) y
     group by grouping sets ((semana, pessoa), (semana))
  ),
  chaves as (
    select semana, chave from a_resp'],
    -- 2) quem teve resposta no marketplace também é linha
    array['    union select semana, chave from a_mon
  ),',
          '    union select semana, chave from a_mon
    union select semana, chave from a_mkt
  ),'],
    -- 3) as colunas
    array['coalesce(mo.monit_falhas, 0) as monit_falhas
      from chaves k',
          'coalesce(mo.monit_falhas, 0) as monit_falhas,
           coalesce(mk.mkt_respondidas, 0) as mkt_respondidas, coalesce(mk.mkt_ml, 0) as mkt_ml,
           coalesce(mk.mkt_shopee, 0) as mkt_shopee, mk.mkt_tmr_util_mediana
      from chaves k'],
    -- 4) o join
    array['      left join a_mon  mo on mo.semana = k.semana and mo.chave = k.chave',
          '      left join a_mon  mo on mo.semana = k.semana and mo.chave = k.chave
      left join a_mkt  mk on mk.semana = k.semana and mk.chave = k.chave']
  ];
  i int;
begin
  v_nome := case
    when to_regprocedure('public.carbo_atend_celula_painel__nucleo' || v_assin) is not null
      then 'carbo_atend_celula_painel__nucleo'
    else 'carbo_atend_celula_painel' end;
  if to_regprocedure('public.' || v_nome || v_assin) is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261242000000', 'carbo_atend_celula_painel', false, 'função não existe — nada mudou');
    return;
  end if;

  v_def := pg_get_functiondef(to_regprocedure('public.' || v_nome || v_assin));
  if v_def like '%a_mkt%' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261242000000', v_nome, true, 'já aplicada');
    return;
  end if;

  v_novo := v_def;
  for i in 1 .. array_length(v_trocas, 1) loop
    if (length(v_novo) - length(replace(v_novo, v_trocas[i][1], ''))) / length(v_trocas[i][1]) <> 1 then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261242000000', v_nome, false,
              format('trecho %s não encontrado UMA vez no texto vivo — nada mudou', i));
      return;
    end if;
    v_novo := replace(v_novo, v_trocas[i][1], v_trocas[i][2]);
  end loop;

  execute v_novo;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261242000000', v_nome, true, 'marketplace (ML + Shopee) no painel da célula');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261242000000', 'carbo_atend_celula_painel', false, sqlerrm);
end $p$;

notify pgrst, 'reload schema';

-- ── Conferência (SQL Editor) ───────────────────────────────────────────────
-- select ok, alvo, detalhe from public.carbo_migracao_log
--  where migracao = '20261242000000' order by feito_em;
--   esperado: uma linha ok = true, "marketplace (ML + Shopee) no painel da célula".
-- select canal, count(*), count(espera_desde) as com_espera
--   from public.carbo_atend_mkt_respostas(now() - interval '30 days', now()) group by 1;
