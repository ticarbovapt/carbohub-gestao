-- ═══════════════════════════════════════════════════════════════════════════
-- SONDA do pós-venda da Shopee (Etapa 6 da célula de atendimento)
--
-- Pergunta: a autorização da loja Shopee LÊ devoluções/reembolsos, pedidos de
-- cancelamento do comprador e o chat do vendedor? E em que formato?
-- A função `shopee-posvenda` só LÊ da Shopee, não grava nada e NUNCA renova o
-- token. A resposta traz código HTTP, o erro da Shopee, totais, nomes de campos
-- e alguns ids — sem texto nem dado de comprador.
--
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
    url := 'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/shopee-posvenda',
    body := '{"sonda": true}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Cron-Secret', v_secret),
    timeout_milliseconds := 90000
  ) into v_req;
  raise notice 'Sonda disparada (request_id %). Espere ~30 s e rode o BLOCO 2.', v_req;
end $sonda$;

-- BLOCO 2 — a resposta, uma linha por chamada à Shopee.
-- Se vier UMA linha com `motivo` preenchido e nenhuma chamada: leia o motivo
-- (ex.: token perto de vencer — rode o BLOCO 1 de novo em 5 min).
with r as (
  select r.status_code, r.error_msg, r.content::jsonb as j
    from net._http_response r
   where r.content like '%shopee-posvenda-sonda%'
   order by r.created desc
   limit 1
)
select r.j->>'motivo'         as motivo,
       ch->>'caminho'         as chamada,
       ch->>'status'          as http,
       ch->>'erro_shopee'     as erro_shopee,
       ch->>'mensagem'        as mensagem,
       ch->>'total'           as total,
       ch->'chaves'           as campos,
       ch->'chaves_item'      as campos_do_item,
       ch->'chaves_sub'       as subcampos,
       ch->'ids'              as ids
  from r left join lateral jsonb_array_elements(coalesce(r.j->'chamadas', '[]'::jsonb)) ch on true;

-- Se o BLOCO 2 vier vazio: a resposta não chegou ou deu erro. Este mostra o que houve.
select r.status_code, r.timed_out, r.error_msg, left(r.content, 500) as inicio,
       r.created at time zone 'America/Sao_Paulo' as quando
  from net._http_response r
 where r.created > now() - interval '10 minutes'
   and (r.content like '%shopee-posvenda%' or r.error_msg is not null)
 order by r.created desc
 limit 5;
