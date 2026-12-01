-- ═══════════════════════════════════════════════════════════════════════════
-- ESPELHO do pós-venda do Mercado Livre (Etapa 5b da célula de atendimento)
-- Migração 20261219000000 · função ml-posvenda {"sincronizar": true}
-- · cron ml-posvenda-15min · tela atendimento…/mercado-livre
--
-- Rode um bloco de cada vez. Só o BLOCO 2 chama o ML (só LÊ lá, nunca escreve
-- e não marca conversa como lida); o resto só lê o nosso banco.
-- ⚠️ O segredo é COPIADO de um job que funciona, nunca impresso.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — a migração entrou? Espera: 5 linhas true e o cron agendado.
select 'tabelas'            as o_que, (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
                                        where n.nspname = 'public' and c.relname in ('ml_posvenda_claims','ml_posvenda_claim_msgs',
                                          'ml_posvenda_packs','ml_posvenda_pack_msgs','ml_posvenda_sync_log')) = 5 as ok
union all
select 'funções da tela',    (select count(*) from pg_proc where proname in ('carbo_ml_posvenda_lista',
                                'carbo_ml_posvenda_reclamacao','carbo_ml_posvenda_conversa')) = 3
union all
select 'funções do robô',    (select count(*) from pg_proc where proname in ('ml_posvenda_claims_a_detalhar',
                                'ml_posvenda_packs_a_verificar','ml_posvenda_pack_resumir','ml_posvenda_pedidos')) = 4
union all
select 'cron agendado',      exists (select 1 from cron.job where jobname = 'ml-posvenda-15min' and active)
union all
select 'cron com timeout',   exists (select 1 from cron.job where jobname = 'ml-posvenda-15min'
                                       and command like '%timeout_milliseconds := 150000%');

-- Se "cron agendado" vier false, o motivo está aqui:
select feito_em, alvo, ok, detalhe from public.carbo_migracao_log
 where migracao = '20261219000000' order by feito_em desc;

-- BLOCO 2 — dispara UMA sincronização agora (sem esperar o cron).
do $sinc$
declare v_secret text; v_req bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where jobname = 'bling2-sync-incremental' limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    raise exception 'Nao consegui ler o X-Cron-Secret do job bling2-sync-incremental. Nada foi enviado.';
  end if;
  select net.http_post(
    url := 'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/ml-posvenda',
    body := '{"sincronizar": true, "source": "manual"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Cron-Secret', v_secret),
    timeout_milliseconds := 150000
  ) into v_req;
  raise notice 'Sincronização disparada (request_id %). Espere ~2 min e rode o BLOCO 3.', v_req;
end $sinc$;

-- BLOCO 3 — o que a rodada fez, uma linha por conta (do log nosso).
-- Espera: ok = true; reclamacoes/conversas > 0 na primeira rodada.
select s.em at time zone 'America/Sao_Paulo' as quando, s.conta, s.ok, s.erro,
       s.resumo->>'reclamacoes' as reclamacoes_lidas, s.resumo->>'paginas' as paginas,
       s.resumo->>'detalhadas' as detalhadas, s.resumo->>'msgs_reclamacao' as msgs_reclamacao,
       s.resumo->>'conversas' as conversas, s.resumo->>'msgs_conversa' as msgs_conversa,
       s.resumo->>'nao_lidas' as nao_lidas, s.resumo->'erros' as erros
  from public.ml_posvenda_sync_log s
 order by s.em desc
 limit 6;

-- Se o BLOCO 3 vier vazio: a resposta HTTP da função (sem texto de mensagem).
select r.status_code, r.timed_out, r.error_msg, left(r.content, 400) as inicio,
       r.created at time zone 'America/Sao_Paulo' as quando
  from net._http_response r
 where r.created > now() - interval '15 minutes'
   and (r.content like '%ml-posvenda%' or r.error_msg is not null)
 order by r.created desc
 limit 5;

-- BLOCO 4 — o tamanho do espelho, por conta.
select c.platform_key as conta,
       count(*) as reclamacoes,
       count(*) filter (where c.status = 'opened') as abertas,
       count(*) filter (where c.status = 'opened' and c.acao_responsavel = 'seller') as esperando_voce,
       count(*) filter (where c.detalhe_em is null) as sem_detalhe_ainda,
       count(*) filter (where c.detalhe_erro is not null) as detalhe_com_erro,
       min(c.date_created)::date as mais_antiga
  from public.ml_posvenda_claims c
 group by 1
union all
select p.platform_key || ' (conversas)', count(*), count(*) filter (where p.mensagens > 0),
       count(*) filter (where p.nao_lidas > 0), count(*) filter (where p.verificado_em is null),
       count(*) filter (where p.erro is not null), null
  from public.ml_posvenda_packs p
 group by 1
 order by 1;

-- BLOCO 5 — reclamação SEM pedido na nossa base (o pedido não sincronizou, ou
-- é anterior à janela do ecommerce-sync). Espera: poucas, e antigas.
select c.platform_key, c.claim_id, c.resource, c.resource_id, c.status, c.date_created::date
  from public.ml_posvenda_claims c
 where not exists (select 1 from public.ecommerce_orders o
                    where o.platform = c.platform_key
                      and (public.ecommerce_pedido_raiz(o.platform, o.order_id) = c.resource_id
                           or o.platform_order_number = c.resource_id))
 order by c.date_created desc
 limit 20;
