-- ═══════════════════════════════════════════════════════════════════════════
-- "Recebemos o seu pagamento" na hora em que o cliente paga (20261341, 29/12/2026)
-- Rode um bloco por vez. Só os BLOCOS 4 e 6 gravam.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — a migração entrou? Esperado: uma linha, ativo = false, PENDING,
-- modelo `pagamento_confirmado`, e o agendamento ativo.
select t.etapa, t.ativo, t.meta_template_nome, t.meta_status, t.numero_id,
       (select c.inicio_em from public.carbo_pagamento_aviso_config c where c.id) as marco_zero,
       (select j.active from cron.job j where j.jobname = 'carbo-pagamento-aviso-1min') as agendado
  from public.carbo_msg_templates t
 where t.etapa = 'pagamento';

-- BLOCO 2 — os modelos da conta do CarboZé que falam de pagamento, pedido ou compra.
-- Serve para ver se já existe um aprovado com o texto certo e se o
-- `pagamento_confirmado` (criado em Admin › Disparos › Modelos) já foi aprovado.
select m.nome, m.categoria, m.status, m.lido_em, left(m.texto, 220) as texto
  from public.carbo_wa_modelos_meta m
 where m.waba_id = '1777955220017913'
   and (m.nome ~* 'pag|pedido|compra|confirm' or m.texto ~* 'pagamento')
 order by (m.nome = 'pagamento_confirmado') desc, m.status, m.nome;

-- BLOCO 3 — ENSAIO: quantas compras receberiam o aviso (não grava nada).
-- Com o modelo desligado, conta as compras das últimas 12 horas (o volume de um dia).
--   compras        compras pagas de PayT e Nuvemshop na janela
--   sem_telefone   não recebem (a loja não mandou o telefone)
--   entrariam      as que entrariam na lista
select jsonb_pretty(public.carbo_pagamento_aviso_enfileirar(true)) as ensaio;

-- BLOCO 4 — LIGAR. Só depois de o modelo estar APPROVED no BLOCO 2.
-- A partir daqui, quem PAGAR recebe o aviso em até 2 minutos. Quem já pagou não recebe.
-- (Também dá para ligar pela tela: Mensagens ao cliente › Da venda à entrega ›
--  Pagamento confirmado › enviar.)
update public.carbo_msg_templates
   set ativo = true,
       meta_status = coalesce((select m.status from public.carbo_wa_modelos_meta m
                                where m.waba_id = '1777955220017913' and m.nome = meta_template_nome
                                order by m.lido_em desc limit 1), meta_status)
 where etapa = 'pagamento'
returning etapa, ativo, meta_template_nome, meta_status,
          (select c.inicio_em from public.carbo_pagamento_aviso_config c where c.id) as marco_zero;

-- BLOCO 5 — acompanhar: o que entrou na lista e o que saiu, por situação.
select coalesce(v.status, 'na lista, ainda não enviado') as situacao, count(*) as compras,
       min(d.incluido_em) as primeira, max(d.incluido_em) as ultima,
       max(left(v.motivo, 120)) as ultimo_motivo
  from public.carbo_msg_disparo d
  left join public.carbo_msg_envios v on v.bling_id = d.bling_id and v.etapa = d.etapa
 where d.etapa = 'pagamento'
 group by 1
 order by 2 desc;

-- BLOCO 6 — DESLIGAR (o que já saiu fica; nada novo entra na lista).
-- update public.carbo_msg_templates set ativo = false where etapa = 'pagamento';
select ativo from public.carbo_msg_templates where etapa = 'pagamento';

-- BLOCO 7 — o que o card do Pago mostra: o aviso das compras dos últimos 3 dias,
-- por situação. "na fila" = entrou na lista e ainda não saiu.
-- Esperado: quase tudo em enviado, entregue ou lido; `falhou` perto de 10%.
select coalesce(v.status, 'na fila') as situacao, count(*) as compras,
       max(coalesce(v.lido_em, v.entregue_em, v.enviado_em, d.incluido_em)) as mais_recente
  from public.carbo_msg_disparo d
  left join public.carbo_msg_envios v on v.etapa = 'pagamento' and v.bling_id = d.bling_id
 where d.etapa = 'pagamento' and d.incluido_em >= now() - interval '3 days'
 group by 1 order by 2 desc;
