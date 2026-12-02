-- ═══════════════════════════════════════════════════════════════════════════
-- SONDA 2 do Mercado Livre (02/12/2026, migração 20261248)
--
--  (a) FOTOS: em cada conta, o anexo mais recente de reclamação e de conversa,
--      e qual caminho do ML devolve o arquivo (só o código HTTP e o tamanho).
--  (b) CÓDIGO DIÁRIO das devoluções: passa por rotas do ML de devolução e
--      envio e aponta os campos cujo NOME parece um código (code, pin, verif…).
--      Valor longo sai mascarado.
-- Só LÊ do ML; não grava nada.
-- ⚠️ O segredo é COPIADO de um job que funciona, nunca impresso.
-- Rode um bloco de cada vez: o pedido só sai no COMMIT do bloco 1.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — dispara a sonda.
do $sonda$
declare v_secret text; v_req bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where jobname = 'bling2-sync-incremental' limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    raise exception 'Nao consegui ler o X-Cron-Secret do job bling2-sync-incremental. Nada foi enviado.';
  end if;
  select net.http_post(
    url := 'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/ml-posvenda',
    body := '{"sonda_anexos": true, "sonda_codigo": true}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Cron-Secret', v_secret),
    timeout_milliseconds := 120000
  ) into v_req;
  raise notice 'Sonda disparada (request_id %). Espere ~40 s e rode o BLOCO 2.', v_req;
end $sonda$;

-- BLOCO 2 — fotos: qual caminho baixou (baixou > 0 = funcionou).
with r as (
  select r.content::jsonb as j from net._http_response r
   where r.content like '%ml-posvenda-sonda-2%' order by r.created desc limit 1
)
select a->>'conta' as conta, 'reclamação' as onde,
       a->'reclamacao'->'campos_do_anexo' as campos, a->'reclamacao'->'tentativas' as tentativas,
       a->'reclamacao'->>'baixou' as bytes, case when jsonb_typeof(a->'reclamacao') = 'string' then a->>'reclamacao' end as obs
  from r, jsonb_array_elements(r.j->'anexos') a
union all
select a->>'conta', 'conversa',
       a->'conversa'->'campos_do_anexo', a->'conversa'->'tentativas',
       a->'conversa'->>'baixou', case when jsonb_typeof(a->'conversa') = 'string' then a->>'conversa' end
  from r, jsonb_array_elements(r.j->'anexos') a;

-- BLOCO 3 — código diário: o que cada rota respondeu e os campos com cara de código.
with r as (
  select r.content::jsonb as j from net._http_response r
   where r.content like '%ml-posvenda-sonda-2%' order by r.created desc limit 1
)
select c->>'conta' as conta, ch->>'rota' as rota, ch->>'status' as http, ch->>'erro' as erro,
       ch->'parece_codigo' as campos_com_cara_de_codigo
  from r, jsonb_array_elements(r.j->'codigo') c, jsonb_array_elements(c->'chamadas') ch;

-- Se os BLOCOS 2 e 3 vierem vazios: a resposta não chegou ou deu erro.
select r.created, r.status_code, r.error_msg, left(r.content, 300) as inicio
  from net._http_response r
 where r.created > now() - interval '10 minutes'
   and (r.content like '%ml-posvenda%' or r.error_msg is not null)
 order by r.created desc limit 5;
