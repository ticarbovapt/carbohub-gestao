-- Reenvios: por que há reenvio em "Etiqueta gerada" (29/12/2026)
--
-- O dono do processo viu 80 reenvios em "Etiqueta gerada" quando tudo o que
-- teve etiqueta foi enviado. Estes blocos mostram, para cada um, o que a NOSSA
-- cópia do Melhor Envio diz e o que a transportadora diz. Só leitura.
-- Um bloco por vez (o SQL Editor mostra só o último resultado).


-- ── BLOCO 1 · os reenvios com etiqueta e sem postagem, pelo que cada fonte diz ──
-- situacao_me        o que a cópia do Melhor Envio diz (rascunho = só no carrinho)
-- codigo             se a etiqueta tem código da transportadora, só o do Melhor Envio, ou nenhum
-- etiqueta_x_caso    se a etiqueta foi criada antes ou depois do caso (casamento errado aparece aqui)
-- copia_conferida    quando o robô conferiu essa etiqueta no Melhor Envio pela última vez
-- transportadora_diz o que o robô da transportadora leu para o código
select r.vinculo,
       public.melhorenvio_situacao(s.cancelado_em, s.expirado_em, s.entregue_em, s.postado_em, s.gerado_em, s.pago_em) as situacao_me,
       s.status_me,
       case when nullif(btrim(s.tracking), '') is not null then 'da transportadora'
            when coalesce(nullif(btrim(s.self_tracking), ''), nullif(btrim(s.melhorenvio_tracking), '')) is not null then 'so do Melhor Envio'
            else 'nenhum' end as codigo,
       s.transportadora,
       case when s.criado_em_me < r.criado_em - interval '1 day' then 'etiqueta ANTES do caso'
            when s.criado_em_me > r.criado_em + interval '1 day' then 'etiqueta depois do caso'
            else 'no mesmo dia' end as etiqueta_x_caso,
       case when s.atualizado_em > now() - interval '3 hours' then 'ha menos de 3 h'
            when s.atualizado_em > now() - interval '2 days' then 'ha menos de 2 dias'
            else 'ha mais de 2 dias' end as copia_conferida,
       coalesce(t.situacao, case when coalesce(nullif(btrim(s.tracking), ''), nullif(btrim(s.self_tracking), ''),
                                               nullif(btrim(s.melhorenvio_tracking), '')) is null
                                 then '(sem codigo para ler)' else '(robo ainda nao leu)' end) as transportadora_diz,
       count(*) as reenvios,
       min(s.criado_em_me)::date as etiqueta_mais_antiga,
       max(s.criado_em_me)::date as etiqueta_mais_nova
  from public.carbo_reenvios r
  join public.melhorenvio_envios s on s.me_id = r.me_id
  left join public.carbo_rastreio_transp t
    on t.codigo = coalesce(nullif(btrim(s.tracking), ''), nullif(btrim(s.self_tracking), ''), nullif(btrim(s.melhorenvio_tracking), ''))
 where r.nao_enviar_em is null
   and s.postado_em is null and s.entregue_em is null
   and s.cancelado_em is null and s.expirado_em is null
   and t.coletado_em is null and t.entregue_em is null
 group by 1, 2, 3, 4, 5, 6, 7, 8
 order by reenvios desc;


-- ── BLOCO 2 · dez desses, para abrir no painel do Melhor Envio e comparar ─────
-- Procure o protocolo (ORD-…) no Melhor Envio. Se lá estiver "Postado" e aqui
-- não, a cópia está atrás; se lá também não estiver, o pacote não foi lido pela
-- transportadora (ou a etiqueta ligada ao reenvio não é a que foi usada).
select e.pedido_codigo as pedido, s.protocol as protocolo, s.status_me,
       s.criado_em_me::date as criada, s.pago_em::date as paga, s.gerado_em::date as gerada,
       coalesce(nullif(btrim(s.tracking), ''), nullif(btrim(s.self_tracking), ''), nullif(btrim(s.melhorenvio_tracking), '')) as codigo,
       s.transportadora, r.vinculo, r.criado_em::date as caso_em,
       to_char(s.atualizado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as copia_conferida
  from public.carbo_reenvios r
  join public.melhorenvio_envios s on s.me_id = r.me_id
  left join public.bling2_esteira e on e.bling_id = r.bling_id
 where r.nao_enviar_em is null
   and s.postado_em is null and s.entregue_em is null
   and s.cancelado_em is null and s.expirado_em is null
 order by s.criado_em_me
 limit 10;


-- ── BLOCO 3 · os que esperam etiqueta: o cliente tem etiqueta no Melhor Envio? ─
-- Olha TODAS as etiquetas do mesmo CPF/CNPJ nos últimos 150 dias, sem a janela
-- de datas do casamento, e diz por que nenhuma serviu.
with abertos as (
  select r.id, r.bling_id, r.criado_em,
         nullif(regexp_replace(coalesce(e.cliente_doc, ''), '\D', '', 'g'), '') as doc
    from public.carbo_reenvios r
    left join public.bling2_esteira e on e.bling_id = r.bling_id
   where r.me_id is null and r.nao_enviar_em is null
), visto as (
  select a.id,
         a.doc is null as sem_documento,
         count(s.me_id) as etiquetas,
         count(s.me_id) filter (where s.bling_id = a.bling_id) as do_pedido_original,
         count(s.me_id) filter (where s.bling_id is distinct from a.bling_id
                                  and exists (select 1 from public.carbo_reenvios x where x.me_id = s.me_id)) as ja_ligadas_a_outro_reenvio,
         count(s.me_id) filter (where s.bling_id is distinct from a.bling_id
                                  and not exists (select 1 from public.carbo_reenvios x where x.me_id = s.me_id)
                                  and s.pago_em is null and s.gerado_em is null and s.postado_em is null) as so_no_carrinho,
         count(s.me_id) filter (where s.bling_id is distinct from a.bling_id
                                  and not exists (select 1 from public.carbo_reenvios x where x.me_id = s.me_id)
                                  and (s.pago_em is not null or s.gerado_em is not null or s.postado_em is not null)
                                  and s.criado_em_me < a.criado_em - interval '7 days') as livres_antes_do_caso,
         count(s.me_id) filter (where s.bling_id is distinct from a.bling_id
                                  and not exists (select 1 from public.carbo_reenvios x where x.me_id = s.me_id)
                                  and (s.pago_em is not null or s.gerado_em is not null or s.postado_em is not null)
                                  and s.criado_em_me >= a.criado_em - interval '7 days') as livres_na_janela
    from abertos a
    left join public.melhorenvio_envios s
      on s.destinatario_doc = a.doc and s.cancelado_em is null
     and s.criado_em_me > now() - interval '150 days'
   group by a.id, a.doc
)
select case when sem_documento then 'pedido sem CPF/CNPJ na Esteira'
            when etiquetas = 0 then 'nenhuma etiqueta deste CPF no Melhor Envio'
            when livres_na_janela > 1 then 'mais de uma etiqueta possivel (escolher na tela)'
            when livres_na_janela = 1 then 'uma etiqueta possivel (deveria casar)'
            when livres_antes_do_caso > 0 then 'etiqueta criada mais de 7 dias ANTES do caso'
            when so_no_carrinho > 0 then 'so etiqueta no carrinho (nao paga)'
            when ja_ligadas_a_outro_reenvio > 0 then 'etiqueta ja ligada a outro reenvio do cliente'
            else 'so a etiqueta do pedido original' end as situacao,
       count(*) as reenvios
  from visto
 group by 1
 order by 2 desc;


-- ── BLOCO 4 · os "não postado" e "parado" do Para tratar já têm reenvio? ──────
select i ->> 'problema' as motivo,
       case when r.id is null then 'sem reenvio'
            when r.nao_enviar_em is not null then 'reenvio: nao enviar'
            when s.entregue_em is not null then 'reenvio entregue'
            when s.postado_em is not null then 'reenvio postado'
            when r.me_id is not null then 'reenvio com etiqueta'
            else 'reenvio esperando etiqueta' end as reenvio,
       count(*) as pedidos
  from (select jsonb_array_elements(public.carbo_posvenda(p_so_atencao => true) -> 'itens') as i
          from (select set_config('request.jwt.claims', json_build_object(
                         'sub', (select p.id from public.profiles p
                                  where 'carbo_atendimento' = any (p.allowed_interfaces) limit 1),
                         'role', 'authenticated')::text, true) as c offset 0) s
         where s.c is not null) x
  left join lateral (select r.* from public.carbo_reenvios r
                      where r.bling_id = (x.i ->> 'bling_id')::bigint
                      order by r.criado_em desc limit 1) r on true
  left join public.melhorenvio_envios s on s.me_id = r.me_id
 where x.i ->> 'atencao' = 'agir' and x.i ->> 'problema' in ('nao_postado', 'parado')
 group by 1, 2
 order by 1, 3 desc;


-- ── BLOCO 5 · as etiquetas "no carrinho" dos clientes que esperam etiqueta ────
-- Blocos 1 e 2 voltaram vazios em 29/12: os ~80 de "Etiqueta gerada" estavam
-- ligados a etiquetas que a nossa cópia tinha como item de carrinho. Aqui se vê
-- se a cópia já sabe a verdade (status_me e quando foi conferida).
select public.melhorenvio_situacao(s.cancelado_em, s.expirado_em, s.entregue_em, s.postado_em, s.gerado_em, s.pago_em) as situacao_na_copia,
       s.status_me,
       case when s.atualizado_em > now() - interval '1 hour' then 'ha menos de 1 h'
            when s.atualizado_em > now() - interval '1 day' then 'ha menos de 1 dia'
            else 'ha mais de 1 dia' end as copia_conferida,
       count(*) as etiquetas,
       count(distinct r.id) as reenvios,
       min(s.criado_em_me)::date as mais_antiga, max(s.criado_em_me)::date as mais_nova
  from public.carbo_reenvios r
  join public.bling2_esteira e on e.bling_id = r.bling_id
  join public.melhorenvio_envios s
    on s.destinatario_doc = nullif(regexp_replace(coalesce(e.cliente_doc, ''), '\D', '', 'g'), '')
   and s.bling_id is distinct from r.bling_id
   and s.cancelado_em is null
   and s.criado_em_me >= r.criado_em - interval '7 days'
   and not exists (select 1 from public.carbo_reenvios x where x.me_id = s.me_id)
 where r.me_id is null and r.nao_enviar_em is null
 group by 1, 2, 3
 order by etiquetas desc;


-- ── BLOCO 6 · o quadro agora, sem depender da tela ───────────────────────────
select case when r.nao_enviar_em is not null then '6 nao enviar'
            when r.me_id is null and public.carbo_reenvio_codigo_de(r.rastreio) is null then '1 aguardando etiqueta'
            when r.me_id is null then '2 so codigo digitado'
            when s.entregue_em is not null then '5 entregue (Melhor Envio)'
            when s.postado_em is not null then '4 postado (Melhor Envio)'
            else '3 etiqueta ' || public.melhorenvio_situacao(s.cancelado_em, s.expirado_em, s.entregue_em, s.postado_em, s.gerado_em, s.pago_em)
       end as situacao,
       count(*) as reenvios
  from public.carbo_reenvios r
  left join public.melhorenvio_envios s on s.me_id = r.me_id
 group by 1
 order by 1;


-- ── BLOCO 7 · o que o robô do Melhor Envio fez nas últimas rodadas ───────────
-- `gerados`, `codigos`, `postados` = o que ele PREENCHEU na cópia em cada rodada.
select to_char(h.created at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as quando, h.status_code,
       (h.content::jsonb) -> 'reconferencia' as reconferencia
  from net._http_response h
 where h.content like '%"reconferencia"%'
 order by h.created desc
 limit 4;
