-- ═══════════════════════════════════════════════════════════════════════════
-- Vigia das fontes: o "sync do carrinho" passa a ser julgado pela RESPOSTA do
-- robô, não pela data da tabela (01/12/2026)
--
-- Aviso falso medido no dia: "o sync da Nuvemshop não grava carrinho há 12385
-- min". O robô `nuvemshop-carrinhos` rodava de 5 em 5 min com HTTP 200 e
-- `"encontrados": 0` — a loja Nuvemshop não teve pedido nem carrinho desde
-- 15/11, e o robô só regrava os carrinhos dos últimos 7 dias, então a tabela
-- parou de mudar em 22/11. "Tabela sem novidade" não é "robô parado".
--
-- Agora alarma quando: o robô não responde há > 45 min, ou a última rodada
-- falhou (HTTP ≠ 200 — token, permissão do app, erro ao gravar). Loja sem
-- movimento não alarma.
-- ⚠️ Troca SÓ o bloco "2. sync do carrinho" no texto VIVO da função (ou do
--    núcleo, se a segurança a embrulhou). Não casou ⇒ fica como estava e vai
--    a `carbo_migracao_log`. Nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

do $vig$
declare
  v_alvo regprocedure;
  v_def  text;
  v_novo text;
  v_n    int;
  c_bloco constant text := '-- 2\. sync do carrinho.*?(?=\n  -- 3\. WhatsApp)';
  c_novo  constant text := $novo$-- 2. sync do carrinho (pela RESPOSTA do robô, 20261233) ───────────────────
  -- ⚠️ Não pela data da tabela: loja sem carrinho novo deixa a tabela parada com o
  -- robô saudável (HTTP 200, "encontrados": 0).
  begin
    if v_viva then
      select created, status_code, content into r
        from net._http_response
       where content like '%"com_link"%' or content like '%checkouts HTTP%'
          or content like '%Nuvemshop não conectada%'
       order by created desc limit 1;
      if not found then
        v_prob := v_prob || jsonb_build_object('carrinho', 'o sync de carrinho da Nuvemshop não responde');
      elsif r.created < now() - interval '45 minutes' then
        v_prob := v_prob || jsonb_build_object('carrinho', 'o sync de carrinho da Nuvemshop não responde há mais de 45 min');
      elsif r.status_code <> 200 then
        v_prob := v_prob || jsonb_build_object('carrinho', 'a última rodada do sync de carrinho falhou (HTTP '
          || r.status_code || '): ' || left(coalesce(r.content, ''), 160));
      end if;
    end if;
  exception when others then null;
  end;
$novo$;
begin
  v_alvo := coalesce(to_regprocedure('public.carbo_esteira_vigiar_fontes__nucleo()'),
                     to_regprocedure('public.carbo_esteira_vigiar_fontes()'));
  if v_alvo is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261233000000', 'carbo_esteira_vigiar_fontes', false, 'função não encontrada');
    return;
  end if;
  v_def := pg_get_functiondef(v_alvo);
  if position('20261233' in v_def) > 0 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261233000000', v_alvo::text, true, 'já trocada');
    return;
  end if;
  select count(*) into v_n from regexp_matches(v_def, c_bloco, 'g');
  if v_n <> 1 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261233000000', v_alvo::text, false, format('bloco do carrinho: esperava 1, achei %s — função mantida', v_n));
    return;
  end if;
  v_novo := regexp_replace(v_def, c_bloco, c_novo);
  execute v_novo;   -- create or replace, mesma assinatura: grants e cron ficam
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261233000000', v_alvo::text, true, 'bloco do carrinho trocado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261233000000', coalesce(v_alvo::text, '?'), false, sqlerrm);
end $vig$;
