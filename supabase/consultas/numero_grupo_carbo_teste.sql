-- ═══════════════════════════════════════════════════════════════════════════
-- Número "Grupo Carbo" (+55 11 4000-2112, conta Carboflix) — conferir e testar
-- (29/11/2026, migração 20261207)
--
-- Roda no SQL Editor, UM bloco por vez. O segredo do cron é COPIADO de dentro
-- do banco (do job `bling2-sync-incremental`) e nunca aparece no resultado.
-- ═══════════════════════════════════════════════════════════════════════════


-- BLOCO 1 — o cadastro e o catálogo (depois do merge). ESPERADO: 4 números,
-- o Grupo Carbo com a conta 865968932866347; e o catálogo com as duas contas
-- (11 modelos na Carboflix).
select phone_number_id, rotulo, funcao, ativo, waba_id
  from public.carbo_wa_numeros order by ordem;

select waba_id, count(*) as modelos, string_agg(nome, ', ' order by nome) as quais
  from public.carbo_wa_modelos_meta group by 1;


-- BLOCO 2 — a regra, sem mandar nada. ESPERADO: as duas primeiras "PODE";
-- as duas últimas dizendo que o modelo é da OUTRA conta.
select n, m, coalesce(public.carbo_wa_modelo_cabe(n, m), 'PODE') as resposta
  from (values ('973490422516674', 'confirm'),
               ('1255756280958635', 'retomada_atendimento'),
               ('1255756280958635', 'confirm'),
               ('973490422516674', 'retomada_atendimento')) v(n, m);


-- BLOCO 3 — RELER da Meta os modelos das duas contas (prova que o token alcança
-- a conta nova). Não manda mensagem. Devolve o `request_id`.
select net.http_post(
         url := 'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/whatsapp-meta?modelos=1',
         body := '{}'::jsonb,
         headers := jsonb_build_object('Content-Type', 'application/json', 'X-Cron-Secret', s.segredo),
         timeout_milliseconds := 60000) as request_id
  from (select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] as segredo
          from cron.job where jobname = 'bling2-sync-incremental' limit 1) s
 where s.segredo is not null;

-- O resultado (espere uns 10 s). ⚠️ TROQUE 0 pelo `request_id` que o bloco
-- acima devolveu — procurar por texto ("contas") pega também a resposta de
-- outras funções (a renovação do token do ML tem a mesma palavra).
-- ESPERADO: "ok": true nas duas contas. Se a conta 865968932866347 vier com
-- `como_resolver`, é a permissão do usuário do sistema (ver a mensagem).
select status_code, jsonb_pretty(content::jsonb -> 'contas') as contas,
       to_char(created at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI:SS') as em
  from net._http_response
 where id = 0;


-- BLOCO 4 — TESTE de verdade: manda o modelo `confirm` pelo Grupo Carbo para
-- UM celular interno. ⚠️ EDITE `v_fone`. Do jeito que está, RECUSA rodar.
do $teste$
declare
  v_fone    text := null;                -- ex.: '84999998888'
  v_modelo  text := 'confirm';
  v_segredo text;
begin
  if v_fone is null then
    raise exception 'Preencha v_fone com o celular interno antes de rodar.';
  end if;
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_segredo
    from cron.job where jobname = 'bling2-sync-incremental' limit 1;
  if v_segredo is null then
    raise exception 'Não consegui ler o segredo do job bling2-sync-incremental.';
  end if;
  perform net.http_post(
    url := 'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/whatsapp-meta'
           || '?teste=' || v_fone || '&modelo=' || v_modelo || '&numero_id=973490422516674',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Cron-Secret', v_segredo),
    timeout_milliseconds := 30000);
end $teste$;

-- O resultado (espere uns 5 s). ESPERADO: "ok": true, o wamid preenchido e a
-- mensagem chegando no celular. Erro de permissão vem com `como_resolver`.
select status_code, content::jsonb ->> 'ok' as ok, content::jsonb ->> 'modelo' as modelo,
       content::jsonb ->> 'wamid' as wamid, content::jsonb ->> 'erro' as erro,
       content::jsonb ->> 'como_resolver' as como_resolver,
       to_char(created at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI:SS') as em
  from net._http_response
 where content like '%modelo por nome, para um número%'
    or content like '%não consegui ler o modelo na conta%'
 order by created desc limit 3;


-- BLOCO 5 — depois de RESPONDER do celular: a conversa no sistema.
-- ESPERADO: a saída (o `confirm`, com status enviado → entregue → lido) e a
-- entrada (a sua resposta), as duas com numero_id 973490422516674. A conversa
-- aparece em Atendimento → Conversas → Grupo Carbo.
select direcao, tipo, left(texto, 60) as texto, status,
       to_char(ocorrido_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI:SS') as em
  from public.carbo_wa_mensagens
 where numero_id = '973490422516674'
 order by ocorrido_em desc limit 10;
