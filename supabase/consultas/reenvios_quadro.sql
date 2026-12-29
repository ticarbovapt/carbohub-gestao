-- ============================================================================
-- Quadro de Reenvios (20261327): conferir, ensaiar e medir — só leitura
-- ============================================================================
-- Rode UM bloco de cada vez (o SQL Editor só mostra o resultado da última
-- consulta) e cole o resultado no chat. Nenhum bloco grava nada.
-- ============================================================================


-- ── BLOCO 1 — o que entrou no quadro ao nascer ──────────────────────────────
-- Os reenvios que a migração trouxe (casos no passo de envio ou encerrados com
-- reenvio/troca e tratativas "Reenviado", dos últimos 120 dias), por origem,
-- e quantos já têm etiqueta casada.
select r.origem,
       count(*)                                         as reenvios,
       count(*) filter (where r.me_id is not null)      as com_etiqueta,
       count(*) filter (where r.me_id is null and r.rastreio is not null) as so_com_texto_digitado,
       min(r.criado_em)::date                           as mais_antigo,
       max(r.criado_em)::date                           as mais_novo
  from public.carbo_reenvios r
 group by 1
 order by 2 desc;


-- ── BLOCO 2 — o ENSAIO do casamento (não grava) ──────────────────────────────
-- "casam" = pares únicos que o robô liga; "em_duvida" = reenvios com mais de
-- uma etiqueta possível (ficam para escolher na tela);
-- "criados_pela_segunda_etiqueta" = etiquetas que sozinhas dizem que são
-- reenvio (segunda etiqueta do mesmo pedido, depois de a primeira ser postada).
-- O robô roda de 5 em 5 minutos; aqui é só para ver o que ele faria AGORA.
select jsonb_pretty(public.carbo_reenvios_casar(true) - 'pares') as ensaio;


-- ── BLOCO 3 — como os reenvios aparecem no Melhor Envio (para calibrar) ─────
-- Pedidos com MAIS de uma etiqueta nos últimos 90 dias: quantos têm a segunda
-- criada depois de a primeira ser postada (reenvio) e quantos são etiqueta
-- refeita (a primeira nunca foi postada).
with por_pedido as (
  select s.bling_id,
         count(*) as etiquetas,
         bool_or(exists (select 1 from public.melhorenvio_envios a
                          where a.bling_id = s.bling_id and a.me_id <> s.me_id
                            and a.postado_em is not null and a.postado_em < s.criado_em_me)) as tem_reenvio
    from public.melhorenvio_envios s
   where s.bling_id is not null and s.cancelado_em is null
     and s.criado_em_me > now() - interval '90 days'
   group by s.bling_id
  having count(*) > 1
)
select case when tem_reenvio then 'segunda etiqueta depois da postagem (reenvio)'
            else 'etiqueta refeita antes de postar' end as caso,
       count(*) as pedidos, sum(etiquetas) as etiquetas
  from por_pedido
 group by 1
 order by 2 desc;


-- ── BLOCO 4 — etiquetas SEM pedido dos últimos 60 dias ───────────────────────
-- São as candidatas a reenvio comprado direto no painel do Melhor Envio.
-- "cliente_conhecido" = o CPF/CNPJ da etiqueta é de um cliente da Esteira.
select s.vinculo_status,
       count(*)                                                    as etiquetas,
       count(*) filter (where s.destinatario_doc is not null)      as com_documento,
       count(*) filter (where exists (
         select 1 from public.bling2_esteira e
          where regexp_replace(coalesce(e.cliente_doc, ''), '\D', '', 'g') = s.destinatario_doc)) as cliente_conhecido,
       count(*) filter (where s.nf_chave is not null)              as com_nf,
       count(*) filter (where s.postado_em is not null)            as postadas
  from public.melhorenvio_envios s
 where s.criado_em_me > now() - interval '60 days'
   and s.cancelado_em is null
   and (s.bling_id is null or s.vinculo_status in ('sem_match', 'ambiguo', 'ignorado'))
 group by 1
 order by 2 desc;


-- ── BLOCO 5 — o robô está rodando? ───────────────────────────────────────────
-- Espera: uma linha, ativa. As últimas execuções aparecem em cron.job_run_details.
select j.jobname, j.schedule, j.active,
       (select max(d.start_time) from cron.job_run_details d where d.jobid = j.jobid) as ultima_rodada,
       (select d.status from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) as ultimo_status
  from cron.job j
 where j.jobname = 'carbo-reenvios-casar-5min';
