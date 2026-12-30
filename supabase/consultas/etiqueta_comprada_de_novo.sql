-- ═══════════════════════════════════════════════════════════════════════════
-- Etiqueta comprada de novo: ligar ao pedido cuja etiqueta venceu (20261351)
--
-- Rode um bloco por vez no SQL Editor. Só o BLOCO 2 muda alguma coisa.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── BLOCO 0: a migração entrou? (esperado: true) ────────────────────────────
select exists (
  select 1 from pg_constraint con
   where con.conrelid = 'public.melhorenvio_envios'::regclass and con.contype = 'c'
     and pg_get_constraintdef(con.oid) ~ 'etiqueta_refeita') as pronto;


-- ── BLOCO 1: ensaio (não grava) ─────────────────────────────────────────────
-- `ligariam` = pares únicos dos dois lados. `avisos_que_saem` = etiquetas com
-- carimbo das últimas 48 h (o cliente é avisado normalmente). `em_disputa` =
-- pedidos em que há mais de uma etiqueta ou mais de um pedido possível: ficam
-- como estão, e a lista `disputas` diz quais são.
select jsonb_pretty(public.carbo_melhorenvio_casar_refeitas(true)) as ensaio;


-- ── BLOCO 2: ligar ──────────────────────────────────────────────────────────
-- A partir daqui o robô liga de 5 em 5 minutos.
update public.carbo_posvenda_config set etiqueta_refeita_casar = true where id
returning etiqueta_refeita_casar;


-- ── BLOCO 3: o que foi ligado ───────────────────────────────────────────────
select d.ligado_em, coalesce(c.pedido_codigo, c.pedido_loja) as pedido, s.protocol as etiqueta,
       d.via, c.etapa, s.postado_em::date as postada, s.entregue_em::date as entregue, d.desfeito_em
  from public.carbo_melhorenvio_refeitas d
  join public.melhorenvio_envios s on s.me_id = d.me_id
  left join public.carbo_esteira_cards c on c.bling_id = d.bling_id
 order by d.ligado_em desc
 limit 100;


-- ── BLOCO 4: por que os outros não ligam ────────────────────────────────────
-- Para cada pedido com etiqueta morta, o que existe do mesmo destinatário
-- (nome e CEP) no Melhor Envio além da etiqueta dele.
with mortas as (
  select c.bling_id, c.cliente, c.entrega_cep, c.data_pedido
    from public.carbo_esteira_cards c
   where c.me_tem_ativo is false and c.etapa not in ('cancelado', 'entregue')
), outras as (
  select m.bling_id,
         count(*) filter (where e.bling_id is null and (e.pago_em is not null or e.gerado_em is not null or e.postado_em is not null)) as livres,
         count(*) filter (where e.bling_id is null and e.pago_em is null and e.gerado_em is null and e.postado_em is null) as rascunhos,
         count(*) filter (where e.bling_id is not null) as de_outro_pedido
    from mortas m
    join public.melhorenvio_envios e
      on public.carbo_nome_chave(e.destinatario_nome) = public.carbo_nome_chave(m.cliente)
     and regexp_replace(coalesce(e.destinatario_cep, ''), '\D', '', 'g')
       = regexp_replace(coalesce(m.entrega_cep, ''), '\D', '', 'g')
     and e.cancelado_em is null and e.expirado_em is null
     and e.criado_em_me >= m.data_pedido
     and e.bling_id is distinct from m.bling_id
   group by m.bling_id
)
select case when o.bling_id is null then '1 sem outra etiqueta: precisa despachar'
            when o.livres = 1 then '2 uma etiqueta livre: liga sozinha'
            when o.livres > 1 then '3 mais de uma etiqueta livre: escolher à mão (BLOCO 6)'
            when o.de_outro_pedido > 0 then '4 a outra etiqueta é de OUTRO pedido do mesmo cliente'
            else '5 só rascunho no carrinho do Melhor Envio' end as situacao,
       count(*) as pedidos
  from mortas m
  left join outras o on o.bling_id = m.bling_id
 group by 1
 order by 1;


-- ── BLOCO 5: desfazer um vínculo ────────────────────────────────────────────
-- Troque o valor pelo protocolo da etiqueta (coluna `etiqueta` do BLOCO 3).
-- A etiqueta volta a ficar sem pedido e o robô não a liga de novo.
select public.carbo_melhorenvio_refeita_desfazer(
         (select s.me_id from public.melhorenvio_envios s where s.protocol = null::text),
         'motivo') as desfeito;


-- ── BLOCO 6: ligar à mão um par em disputa ──────────────────────────────────
-- Troque os dois valores: o protocolo da etiqueta e o número do pedido na loja.
-- Com os valores de exemplo (nulos) nada é alterado.
update public.melhorenvio_envios s
   set bling_id = c.bling_id, vinculo_status = 'manual', vinculo_via = 'manual',
       vinculo_em = now(), atualizado_em = now()
  from public.carbo_esteira_cards c
 where s.protocol = null::text
   and c.pedido_loja = null::text
   and s.bling_id is null
returning s.protocol as etiqueta, c.pedido_loja as pedido, c.etapa;


-- ── BLOCO 7: desligar ───────────────────────────────────────────────────────
update public.carbo_posvenda_config set etiqueta_refeita_casar = false where id
returning etiqueta_refeita_casar;
