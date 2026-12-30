-- "Saiu para entrega" pela transportadora e aviso de problema ao cliente (20261345, 30/12/2026)
-- Cole um bloco por vez no SQL Editor. Só os BLOCOS 2, 4 e 6 gravam.

-- BLOCO 1 — ENSAIO: quantos entrariam AGORA em cada aviso (não grava nada).
--   saiu_entrega.entrariam   pedidos que a transportadora marcou "saiu para entrega" hoje
--   problema.entrariam       problemas registrados nas últimas 24 h, ainda sem caso, reenvio ou tratativa
select jsonb_pretty(public.carbo_avisos_transportadora_enfileirar(true)) as ensaio;

-- BLOCO 2 — LIGAR o "saiu para entrega" pela transportadora.
--   A partir daqui, quem tiver o evento de HOJE (das últimas 6 horas) recebe o aviso em até 2 minutos.
update public.carbo_posvenda_config set saiu_entrega_pela_transportadora = true where id
returning saiu_entrega_pela_transportadora, saiu_entrega_max_horas;

-- BLOCO 3 — o modelo do aviso de problema: já foi aprovado na Meta?
--   Esperado depois de criar: uma linha com status APPROVED.
select m.nome, m.categoria, m.status, m.lido_em, left(m.texto, 200) as texto,
       (select t.ativo from public.carbo_msg_templates t where t.etapa = 'problema_transporte') as ligado,
       (select t.numero_id from public.carbo_msg_templates t where t.etapa = 'problema_transporte') as sai_pelo_numero
  from public.carbo_wa_modelos_meta m
 where m.nome = 'pedido_problema_transporte';

-- BLOCO 4 — LIGAR o aviso de problema. Só depois de o modelo estar APPROVED no BLOCO 3.
--   Só recebe quem tiver problema registrado DEPOIS deste instante.
--   (Também dá para ligar pela tela: Mensagens ao cliente › Da venda à entrega › Problema no transporte.)
update public.carbo_msg_templates
   set ativo = true,
       meta_status = coalesce((select m.status from public.carbo_wa_modelos_meta m
                                where m.nome = meta_template_nome
                                order by m.lido_em desc limit 1), meta_status)
 where etapa = 'problema_transporte'
returning etapa, ativo, meta_template_nome, meta_status,
          (select c.aviso_problema_desde from public.carbo_posvenda_config c where c.id) as marco_zero;

-- BLOCO 5 — acompanhar: o que entrou na lista e o que saiu, por aviso e situação.
select d.etapa, coalesce(v.status, 'na lista, ainda não enviado') as situacao, count(*) as pedidos,
       min(d.incluido_em) as primeiro, max(d.incluido_em) as ultimo,
       max(left(v.motivo, 120)) as ultimo_motivo
  from public.carbo_msg_disparo d
  left join public.carbo_msg_envios v on v.bling_id = d.bling_id and v.etapa = d.etapa
 where d.etapa in ('saiu_entrega', 'problema_transporte')
 group by 1, 2
 order by 1, 3 desc;

-- BLOCO 6 — DESLIGAR (o que já saiu fica; nada novo entra na lista).
-- update public.carbo_posvenda_config set saiu_entrega_pela_transportadora = false where id;
-- update public.carbo_msg_templates set ativo = false where etapa = 'problema_transporte';
select c.saiu_entrega_pela_transportadora,
       (select t.ativo from public.carbo_msg_templates t where t.etapa = 'problema_transporte') as problema_ligado
  from public.carbo_posvenda_config c where c.id;

-- BLOCO 7 — "Pedido confirmado": depois da correção de 30/12, os pedidos de HOJE em diante
--   não devem mais ficar em "esperando: pedido". Esperado: `esperando_pedido` perto de zero.
select (v.detectado_em at time zone 'America/Sao_Paulo')::date as dia,
       count(*) filter (where v.status in ('enviado', 'entregue', 'lido')) as sairam,
       count(*) filter (where v.status = 'pendente' and v.motivo like 'esperando: pedido%') as esperando_pedido,
       count(*) filter (where v.status in ('falhou', 'erro')) as recusados
  from public.carbo_msg_envios v
 where v.etapa = 'confirmado' and v.detectado_em >= now() - interval '5 days'
 group by 1 order by 1 desc;
