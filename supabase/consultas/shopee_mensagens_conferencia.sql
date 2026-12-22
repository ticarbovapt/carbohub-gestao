-- Shopee → Mensagens: conferência da regra de quem espera resposta (20261307).
-- Só leitura. Rode UM bloco por vez (o SQL Editor mostra só o último resultado).

-- ── BLOCO 1 ── a migração entrou? (3 linhas; a do cron e a da visão com ok = true)
select alvo, ok, detalhe, to_char(feito_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as quando
  from public.carbo_migracao_log
 where migracao = '20261307'
 order by feito_em;

-- ── BLOCO 2 ── quantas conversas em cada situação
--   responder  = o comprador perguntou e ninguém (gente) respondeu, até 30 dias
--   so_cartao  = só abriu o chat pelo anúncio      antiga = pergunta com mais de 30 dias
select public.shopee_conversa_situacao(c) as situacao, count(*) as conversas,
       count(*) filter (where c.nao_lidas > 0) as nao_lidas_na_shopee,
       to_char(min(c.ultimo_comprador_em) at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as mais_antiga
  from public.shopee_posvenda_conversas c
 group by 1 order by 2 desc;

-- ── BLOCO 3 ── as que esperam resposta, a mais antiga primeiro
select c.comprador, to_char(coalesce(c.espera_desde, c.ultimo_comprador_em) at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as espera_desde,
       c.ultima_tipo, left(c.ultima_texto, 60) as ultima, c.nao_lidas, c.pedido,
       (c.msgs_ate is not null and c.msgs_ate >= c.ultima_em) as mensagens_em_dia
  from public.shopee_posvenda_conversas c
 where public.shopee_conversa_espera(c)
 order by coalesce(c.espera_desde, c.ultimo_comprador_em);

-- ── BLOCO 4 ── como a Shopee marca cada mensagem da LOJA (para conferir o que é automático)
--   `automatica = true` não encerra a espera do comprador.
select m.raw ->> 'status' as status, m.raw ->> 'source' as origem, m.tipo,
       public.shopee_msg_automatica(m.raw) as automatica, count(*) as mensagens
  from public.shopee_posvenda_msgs m
 where m.de_vendedor is true
 group by 1, 2, 3, 4 order by 5 desc;

-- ── BLOCO 5 ── os tipos de mensagem do COMPRADOR e se pedem resposta
select m.tipo, public.shopee_msg_pede(m.tipo) as pede_resposta, count(*) as mensagens
  from public.shopee_posvenda_msgs m
 where m.de_vendedor is false
 group by 1, 2 order by 3 desc;

-- ── BLOCO 6 ── as respostas enviadas pela tela e o que a Shopee disse (7 dias)
select to_char(r.em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as quando, r.ok, r.http,
       r.resposta ->> 'error' as codigo, left(r.resposta ->> 'message', 80) as mensagem,
       (select c.comprador from public.shopee_posvenda_conversas c where c.conversation_id = r.conversation_id) as comprador
  from public.shopee_posvenda_respostas r
 where r.em >= now() - interval '7 days'
 order by r.em desc
 limit 50;

-- ── BLOCO 7 ── a tela e a célula contam igual? (as duas colunas têm de bater)
select (select count(*) from public.shopee_posvenda_conversas c where public.shopee_conversa_espera(c)) as pela_regra,
       (select count(*) from public.carbo_atend_mkt_itens i
         where i.plataforma = 'shopee' and i.tipo = 'conversa' and i.esperando) as pela_celula;

-- ── BLOCO 8 ── o robô está lendo de 5 em 5 minutos?
select to_char(l.em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as quando, l.ok, left(l.erro, 120) as erro,
       l.resumo -> 'conversas' as conversas
  from public.shopee_posvenda_sync_log l
 order by l.em desc
 limit 8;

-- ── BLOCO 9 ── quem tratou o quê (histórico)
select to_char(h.em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as quando, h.acao, h.motivo,
       (select p.full_name from public.profiles p where p.id = h.por) as quem,
       (select c.comprador from public.shopee_posvenda_conversas c where c.conversation_id = h.conversation_id) as comprador
  from public.shopee_posvenda_conversa_hist h
 order by h.em desc
 limit 50;
