-- ═══════════════════════════════════════════════════════════════════════════
-- Esteira: a SAÚDE aparece na tela (29/12/2026)
--
-- Pedido do dono do processo: "não quero nada em sininho, quero que fique claro
-- na tela para ver se está com problema, e preciso ver quando der avaria".
-- Até aqui a saúde só existia por consulta no SQL Editor
-- (`supabase/consultas/esteira_saude.sql`) e por aviso ao TI.
--
-- UMA função de leitura para a tela da Esteira (jsonb):
--   alarmes        o que os vigias (20261159, 20261168) têm ABERTO agora
--   leituras       quando cada robô leu pela última vez
--   avisos         WhatsApp dos últimos 7 dias, por etapa e situação
--   esperando      avisos pendentes, por etapa e motivo, com o mais antigo
--   transportadora problemas registrados: pendentes por tipo, novos (24 h e 7 dias)
--                  e os registrados nos últimos 14 dias, com o cliente
--   cards          peso morto (etiqueta vencida/cancelada) e em trânsito há mais de 30 dias
--
-- ⚠️ Só LEITURA. Cada parte roda num bloco próprio: a que falha vai em `erros`
-- com a mensagem do banco, e as outras continuam (a tela mostra o erro naquela
-- parte; falha nunca vira "tudo certo").
-- ⚠️ A coluna "Pago" NÃO entra aqui: a tela já a lê e conta dela mesma (ler a
-- view de novo custaria segundos a cada visita).
-- ⚠️ A régua de `estado` do problema é a da `carbo_esteira_problemas_transp`
-- (20261338): mudou lá, mude aqui.
--
-- Volta: drop function public.carbo_esteira_saude();
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_esteira_saude()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_alarmes   jsonb := '[]'::jsonb;
  v_leituras  jsonb := '{}'::jsonb;
  v_avisos    jsonb := '[]'::jsonb;
  v_esperando jsonb := '[]'::jsonb;
  v_transp    jsonb := null;
  v_cards     jsonb := null;
  v_erros     jsonb := '{}'::jsonb;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão para ler a Esteira.' using errcode = '42501';
  end if;

  -- ── alarmes abertos pelos vigias ──────────────────────────────────────────
  begin
    select coalesce(jsonb_agg(jsonb_build_object('chave', x.chave, 'desde', x.aberto_desde, 'motivo', x.motivo)
                              order by x.aberto_desde), '[]'::jsonb)
      into v_alarmes
      from (
        select f.chave, f.aberto_desde, f.motivo
          from public.carbo_esteira_alarme_fonte f where f.aberto_desde is not null
        union all
        select 'robo_esteira', a.aberto_desde, a.motivo
          from public.carbo_esteira_alarme a where a.aberto_desde is not null
      ) x;
  exception when others then
    v_erros := v_erros || jsonb_build_object('alarmes', sqlerrm);
  end;

  -- ── última leitura de cada robô ───────────────────────────────────────────
  begin
    v_leituras := jsonb_build_object(
      'esteira', (select e.ultima_leitura from public.carbo_esteira_estado e limit 1),
      'transportadora', (select max(t.consultado_em) from public.carbo_rastreio_transp t),
      'aviso_enviado', (select max(m.enviado_em) from public.carbo_msg_envios m
                         where m.detectado_em > now() - interval '2 days' and m.enviado_em is not null));
  exception when others then
    v_erros := v_erros || jsonb_build_object('leituras', sqlerrm);
  end;

  -- ── avisos do WhatsApp, 7 dias ────────────────────────────────────────────
  begin
    select coalesce(jsonb_agg(jsonb_build_object(
             'etapa', x.etapa, 'total', x.total, 'lido', x.lido, 'entregue', x.entregue,
             'enviado', x.enviado, 'falhou', x.falhou, 'esperando', x.esperando, 'ignorado', x.ignorado)
             order by x.etapa), '[]'::jsonb)
      into v_avisos
      from (
        select m.etapa, count(*) as total,
               count(*) filter (where m.status = 'lido') as lido,
               count(*) filter (where m.status = 'entregue') as entregue,
               count(*) filter (where m.status = 'enviado') as enviado,
               count(*) filter (where m.status in ('falhou', 'erro')) as falhou,
               count(*) filter (where m.status = 'pendente') as esperando,
               count(*) filter (where m.status = 'ignorado') as ignorado
          from public.carbo_msg_envios m
         where m.detectado_em > now() - interval '7 days'
         group by m.etapa
      ) x;

    select coalesce(jsonb_agg(jsonb_build_object(
             'etapa', x.etapa, 'motivo', x.motivo, 'n', x.n, 'desde', x.desde) order by x.n desc), '[]'::jsonb)
      into v_esperando
      from (
        select m.etapa, left(coalesce(m.motivo, ''), 120) as motivo, count(*) as n, min(m.detectado_em) as desde
          from public.carbo_msg_envios m
         where m.detectado_em > now() - interval '7 days' and m.status = 'pendente'
         group by 1, 2
         order by 3 desc
         limit 20
      ) x;
  exception when others then
    v_erros := v_erros || jsonb_build_object('avisos', sqlerrm);
  end;

  -- ── problemas registrados pela transportadora ─────────────────────────────
  begin
    with ult as materialized (
      select distinct on (t.bling_id) t.bling_id, t.problema, t.problema_titulo, t.problema_em
        from public.carbo_rastreio_transp t
       where t.problema is not null and t.bling_id is not null
         and coalesce(t.problema_em, t.consultado_em, t.criado_em) >= now() - interval '400 days'
       order by t.bling_id, t.problema_em desc nulls last, t.consultado_em desc nulls last
    ), julgado as materialized (
      select u.*,
             case
               when coalesce(tr.situacao in ('reembolsado', 'resolvido', 'sem_solucao'), false) then 'resolvido'
               when exists (select 1 from public.carbo_posvenda_casos c
                             where c.bling_id = u.bling_id and c.status = 'aberto')
                 or exists (select 1 from public.carbo_reenvios r
                             where r.bling_id = u.bling_id and r.nao_enviar_em is null)
                 or coalesce(tr.situacao in ('em_contato', 'reenviado', 'aguardando_transportadora'), false)
                 then 'em_tratamento'
               else 'pendente' end as estado
        from ult u
        left join public.carbo_entrega_trato tr on tr.bling_id = u.bling_id
    )
    select jsonb_build_object(
             'pendentes', count(*) filter (where j.estado = 'pendente'),
             'em_tratamento', count(*) filter (where j.estado = 'em_tratamento'),
             'resolvidos', count(*) filter (where j.estado = 'resolvido'),
             'novos_24h', count(*) filter (where j.estado = 'pendente' and j.problema_em >= now() - interval '24 hours'),
             'novos_7d', count(*) filter (where j.estado = 'pendente' and j.problema_em >= now() - interval '7 days'),
             'por_tipo', coalesce((select jsonb_agg(jsonb_build_object('problema', p.problema, 'n', p.n) order by p.n desc)
                                     from (select j2.problema, count(*) as n from julgado j2
                                            where j2.estado = 'pendente' group by 1) p), '[]'::jsonb),
             'recentes', coalesce((select jsonb_agg(jsonb_build_object(
                                            'bling_id', r.bling_id, 'problema', r.problema, 'titulo', r.problema_titulo,
                                            'em', r.problema_em, 'estado', r.estado, 'cliente', r.cliente,
                                            'pedido', r.pedido_codigo, 'canal', r.canal, 'etapa', r.etapa)
                                          order by r.problema_em desc)
                                     from (select j3.*, c.cliente, c.pedido_codigo, c.canal, c.etapa
                                             from julgado j3
                                             left join public.bling2_esteira c on c.bling_id = j3.bling_id
                                            where j3.estado <> 'resolvido'
                                              and j3.problema_em >= now() - interval '14 days'
                                            order by j3.problema_em desc
                                            limit 80) r), '[]'::jsonb))
      into v_transp
      from julgado j;
  exception when others then
    v_erros := v_erros || jsonb_build_object('transportadora', sqlerrm);
  end;

  -- ── cards em andamento ────────────────────────────────────────────────────
  begin
    select jsonb_build_object(
             'em_andamento', count(*),
             'etiqueta_morta', count(*) filter (where c.me_situacao in ('vencido', 'cancelado')),
             'em_transito_30d', count(*) filter (where c.etapa = 'em_transito' and c.data_pedido < current_date - 30))
      into v_cards
      from public.bling2_esteira c
     where c.etapa not in ('entregue', 'cancelado');
  exception when others then
    v_erros := v_erros || jsonb_build_object('cards', sqlerrm);
  end;

  return jsonb_build_object(
    'gerado_em', now(),
    'alarmes', v_alarmes,
    'leituras', v_leituras,
    'avisos', v_avisos,
    'esperando', v_esperando,
    'transportadora', v_transp,
    'cards', v_cards,
    'erros', v_erros);
end $$;

revoke execute on function public.carbo_esteira_saude() from anon, public;
grant execute on function public.carbo_esteira_saude() to authenticated, service_role;

comment on function public.carbo_esteira_saude() is
  'Esteira: a saúde para a tela (alarmes abertos, última leitura dos robôs, avisos do WhatsApp em 7 dias, problemas da transportadora, peso morto). Só leitura. Ver 20261339.';
