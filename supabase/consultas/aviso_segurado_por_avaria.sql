-- Aviso de entrega segurado quando a transportadora registra um problema (20261344).
-- Cole um bloco por vez no SQL Editor: ele mostra só o resultado do último comando.

-- BLOCO 1 — está ligado? quais problemas seguram? quanto o "entregue" espera?
select aviso_segura_ativo as ligado, aviso_segura_com as problemas_que_seguram, aviso_espera_min as espera_minutos
  from public.carbo_posvenda_config;

-- BLOCO 2 — avisos SEGURADOS (uma pessoa precisa olhar), do mais recente ao mais antigo.
select m.detectado_em at time zone 'America/Sao_Paulo' as quando, m.etapa, m.motivo,
       c.cliente, c.canal, c.pedido_loja, m.bling_id
  from public.carbo_msg_envios m
  left join public.carbo_esteira_cards c on c.bling_id = m.bling_id
 where m.status = 'ignorado' and m.motivo like 'transportadora:%'
 order by m.detectado_em desc
 limit 200;

-- BLOCO 3 — "entregue" esperando a leitura da transportadora AGORA. O normal é
--   vazio ou poucos minutos; linha com mais de `espera_minutos` é sinal.
select m.bling_id, c.cliente, round(extract(epoch from now() - m.detectado_em) / 60) as minutos_esperando
  from public.carbo_msg_envios m
  left join public.carbo_esteira_cards c on c.bling_id = m.bling_id
 where m.etapa = 'entregue' and m.status = 'pendente' and m.motivo like 'esperando: transportadora%'
 order by m.detectado_em;

-- BLOCO 4 — o PASSADO: pedidos que receberam "entregue" tendo avaria (ou outro
--   problema que hoje segura) registrada pela transportadora. É a lista de
--   clientes que podem ter levado o susto; nada é enviado por este bloco.
select t.problema, t.problema_em at time zone 'America/Sao_Paulo' as problema_em,
       m.enviado_em at time zone 'America/Sao_Paulo' as aviso_de_entregue_em,
       c.cliente, c.cliente_fone, c.canal, c.pedido_loja, t.bling_id
  from public.carbo_rastreio_transp t
  join public.carbo_msg_envios m on m.bling_id = t.bling_id and m.etapa = 'entregue'
                                and m.status in ('enviado', 'entregue', 'lido')
  left join public.carbo_esteira_cards c on c.bling_id = t.bling_id
 where t.problema = any ((select aviso_segura_com from public.carbo_posvenda_config)::text[])
 order by m.enviado_em desc
 limit 300;

-- BLOCO 5 — o que o envio respondeu nas últimas rodadas (quantos segurou).
select r.created, (r.content::jsonb)->>'enviados' as enviados,
       (r.content::jsonb)->>'segurados' as esperando,
       (r.content::jsonb)->>'segurados_transportadora' as segurados_pela_transportadora
  from net._http_response r
 where r.content like '%"segurados_transportadora"%'
 order by r.created desc
 limit 10;

-- DESLIGAR (volta ao comportamento de antes):
--   update public.carbo_posvenda_config set aviso_segura_ativo = false;
