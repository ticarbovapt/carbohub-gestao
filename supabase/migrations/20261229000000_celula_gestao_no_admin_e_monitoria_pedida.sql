-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — polimentos de 01/12/2026 (docs/atendimento-celula/PLANO.md)
--
-- Pedidos do dono do processo:
--   1. "a configuração de metas é para estar no Admin, para só eu ver" e
--      "escalados também no Admin" — as funções passam a aceitar a GESTÃO da
--      célula (`carbo_atend_gestao_pode`, a flag do Admin) além do gestor do
--      app Atendimento; a tela sai do Atendimento.
--   2. "o Meli e a Shopee são canais de atendimento também … ter a bolinha" —
--      `carbo_atend_canais_pendentes()`, o que espera resposta em cada um.
--   3. MONITORIA PEDIDA: "pedir 10 monitorias marcadas como resolvidas, agora
--      10 que ainda estão em atendimento … escolher de quais atendentes … por
--      nota do CSAT, 2 casos nota 1, 2 casos nota 3" —
--      `carbo_atend_monit_pedir(semana, regras, atendentes)`. O sorteio semanal
--      automático continua igual.
--
-- ⚠️ Monitoria de atendimento EM ANDAMENTO é uma FOTO: a conversa até o
--    instante do pedido (`encerrado_em` = agora). Uma por conversa por semana.
-- ⚠️ CSAT: a resolução que o cliente avaliou (a MESMA `conv:<hist>` do sorteio
--    normal — não vira duas monitorias).
-- ⚠️ Trocas no TEXTO VIVO, tolerantes: o que não bater vai a
--    `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── 1. Gestão no Admin: horário e metas, escalados ───────────────────────
do $trocas$
declare
  t record; v_fn regprocedure; v_def text; v_n int;
begin
  for t in
    select * from (values
      ('public.carbo_atendimento_config_definir(time,time,integer[],integer,integer,integer)',
       'if not public.carbo_atendimento_gestor() then',
       'if not (public.carbo_atendimento_gestor() or public.carbo_atend_gestao_pode()) then'),
      ('public.carbo_atend_escalado_resolver(uuid,text)',
       'if not public.carbo_atendimento_gestor() then',
       'if not (public.carbo_atendimento_gestor() or public.carbo_atend_gestao_pode()) then'),
      ('public.carbo_atend_escalados_lista(text,integer,integer)',
       'v_gestor boolean := public.carbo_atendimento_gestor();',
       'v_gestor boolean := public.carbo_atendimento_gestor() or public.carbo_atend_gestao_pode();'),
      ('public.carbo_atend_escalados_lista(text,integer,integer)',
       'perform public.carbo_atend_exige_app();',
       'if not public.carbo_atend_gestao_pode() then perform public.carbo_atend_exige_app(); end if;'),
      ('public.carbo_atend_escalado_cancelar(uuid)',
       'and not public.carbo_atendimento_gestor() then',
       'and not (public.carbo_atendimento_gestor() or public.carbo_atend_gestao_pode()) then'),
      ('public.carbo_atend_escalado_cancelar(uuid)',
       'perform public.carbo_atend_exige_app();',
       'if not public.carbo_atend_gestao_pode() then perform public.carbo_atend_exige_app(); end if;')
    ) as x(fn, de, para)
  loop
    begin
      -- Se a segurança embrulhou a função (casca + núcleo), a regra mora no núcleo.
      v_fn := coalesce(to_regprocedure(replace(t.fn, '(', '__nucleo(')), to_regprocedure(t.fn));
      if v_fn is null then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261229000000', t.fn, false, 'função não encontrada');
        continue;
      end if;
      v_def := pg_get_functiondef(v_fn);
      if position(t.para in v_def) > 0 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261229000000', t.fn || ' · ' || left(t.de, 50), true, 'já trocado');
        continue;
      end if;
      v_n := (length(v_def) - length(replace(v_def, t.de, ''))) / length(t.de);
      if v_n <> 1 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261229000000', t.fn || ' · ' || left(t.de, 50), false, format('esperava 1, achei %s', v_n));
        continue;
      end if;
      execute replace(v_def, t.de, t.para);
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261229000000', t.fn || ' · ' || left(t.de, 50), true, 'trocado');
    exception when others then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261229000000', t.fn, false, sqlerrm);
    end;
  end loop;
end $trocas$;

-- O Admin lê o horário e as metas (a tela de lá não chama o painel).
create or replace function public.carbo_atendimento_config_ler()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.carbo_atendimento_config;
begin
  if not (public.carbo_atend_gestao_pode() or public.carbo_atendimento_painel_pode()) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  select * into c from public.carbo_atendimento_config where id;
  return jsonb_build_object(
    'hora_inicio', to_char(coalesce(c.hora_inicio, '08:00'), 'HH24:MI'),
    'hora_fim', to_char(coalesce(c.hora_fim, '18:00'), 'HH24:MI'),
    'dias', to_jsonb(coalesce(c.dias, '{1,2,3,4,5}')),
    'meta_resposta_min', coalesce(c.meta_resposta_min, 15),
    'meta_sla_pct', coalesce(c.meta_sla_pct, 90),
    'meta_taxa_resposta_pct', coalesce(c.meta_taxa_resposta_pct, 95));
end $$;
revoke execute on function public.carbo_atendimento_config_ler() from anon, public;
grant execute on function public.carbo_atendimento_config_ler() to authenticated;

-- O aviso "escalado resolvido" (para quem escalou) abre o PRÓPRIO atendimento:
-- a aba Escalados saiu do Atendimento. Só quem escalou ou a gestão.
create or replace function public.carbo_atend_escalado_item(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e public.carbo_atend_escalados;
begin
  select * into e from public.carbo_atend_escalados where id = p_id;
  if not found then return null; end if;
  if not (e.escalado_por = auth.uid() or public.carbo_atend_gestao_pode() or public.carbo_atendimento_gestor()) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  return jsonb_build_object('origem', e.origem, 'ref', e.ref, 'status', e.status, 'nota', e.nota);
end $$;
revoke execute on function public.carbo_atend_escalado_item(uuid) from anon, public;
grant execute on function public.carbo_atend_escalado_item(uuid) to authenticated;

-- ── 2. A bolinha do Mercado Livre e da Shopee ────────────────────────────
-- ⚠️ A MESMA régua de "esperando a gente" da Minha fila e da distribuição
--    (`carbo_atend_mkt_itens.esperando`): marketplace novo entra lá e aparece aqui.
create or replace function public.carbo_atend_canais_pendentes()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.carbo_atendimento_painel_pode() or public.carbo_atend_gestao_pode()) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object(
    'mercado_livre', (select count(*) from public.carbo_atend_mkt_itens i
                       where i.plataforma like 'mercadolivre%' and i.esperando),
    'shopee', (select count(*) from public.carbo_atend_mkt_itens i
                where i.plataforma = 'shopee' and i.esperando));
end $$;
revoke execute on function public.carbo_atend_canais_pendentes() from anon, public;
grant execute on function public.carbo_atend_canais_pendentes() to authenticated;

-- ── 3. Monitoria PEDIDA ──────────────────────────────────────────────────
alter table public.carbo_atend_monitorias add column if not exists pedido text;
comment on column public.carbo_atend_monitorias.pedido is
  'Como a monitoria entrou: nulo = sorteio semanal; resolvida | em_atendimento | csat:<nota> = pedida pelo gestor (carbo_atend_monit_pedir).';

-- Os candidatos de um pedido. Mesmas colunas do sorteio, mais o rótulo.
create or replace function public.carbo_atend_monit_candidatos_pedido(
  p_semana date, p_user uuid, p_tipo text, p_nota int)
returns table (item_tipo text, item_ref text, numero_id text, wa_id text, hist_id bigint,
               caso_id uuid, encerrado_em timestamptz, janela_de timestamptz, cliente text, pedido text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_ini timestamptz := p_semana::timestamp at time zone 'America/Sao_Paulo';
  v_fim timestamptz := (p_semana + 7)::timestamp at time zone 'America/Sao_Paulo';
begin
  if p_tipo = 'resolvidas' then
    return query
      select c.item_tipo, c.item_ref, c.numero_id, c.wa_id, c.hist_id, c.caso_id, c.encerrado_em,
             c.janela_de, c.cliente, 'resolvida'::text
        from public.carbo_atend_monit_candidatos(p_semana, p_user) c;

  elsif p_tipo = 'em_atendimento' then
    -- A FOTO de agora: conversas e casos que ainda estão com a pessoa.
    return query
      select 'conversa'::text, 'aberta:' || a.numero_id || ':' || a.wa_id || ':' || p_semana::text,
             a.numero_id, a.wa_id, null::bigint, null::uuid, now(),
             greatest(now() - interval '14 days',
                      coalesce((select max(p.em) from public.carbo_wa_atendimento_hist p
                                 where p.numero_id = a.numero_id and p.wa_id = a.wa_id
                                   and p.status = 'resolvido' and p.marca), '-infinity'::timestamptz)),
             coalesce(nullif(btrim(ct.nome), ''), '+' || a.wa_id), 'em_atendimento'::text
        from public.carbo_wa_atendimento a
        join public.carbo_atend_filas f on f.numero_id = a.numero_id and f.tipo = 'whatsapp'
        left join public.carbo_wa_contatos ct on ct.numero_id = a.numero_id and ct.wa_id = a.wa_id
       where a.responsavel = p_user and a.status = 'em_atendimento'
         -- teve conversa de verdade nos últimos 14 dias
         and exists (select 1 from public.carbo_wa_mensagens m
                      where m.numero_id = a.numero_id and m.wa_id = a.wa_id
                        and m.ocorrido_em > now() - interval '14 days')
      union all
      select 'caso'::text, 'casoaberto:' || c.id || ':' || p_semana::text,
             null::text, null::text, null::bigint, c.id, now(), c.aberto_em,
             coalesce(nullif(btrim(e.cliente), ''), 'Pedido ' || c.bling_id), 'em_atendimento'::text
        from public.carbo_posvenda_casos c
        left join public.carbo_esteira_cards e on e.bling_id = c.bling_id
       where c.responsavel = p_user and c.status = 'aberto';

  elsif p_tipo = 'csat' then
    return query
      select 'conversa'::text,
             coalesce('conv:' || h.id, 'csat:' || s.id),
             s.numero_id, s.wa_id, h.id, null::uuid, s.resolvido_em,
             greatest(s.resolvido_em - interval '14 days',
                      coalesce((select max(p.em) from public.carbo_wa_atendimento_hist p
                                 where p.numero_id = s.numero_id and p.wa_id = s.wa_id
                                   and p.status = 'resolvido' and p.marca and p.em < s.resolvido_em),
                               '-infinity'::timestamptz)),
             coalesce(nullif(btrim(ct.nome), ''), '+' || s.wa_id), 'csat:' || s.nota
        from public.carbo_atend_csat s
        left join lateral (
          select h.id from public.carbo_wa_atendimento_hist h
           where h.numero_id = s.numero_id and h.wa_id = s.wa_id
             and h.em = s.resolvido_em and h.status = 'resolvido'
           order by h.id limit 1) h on true
        left join public.carbo_wa_contatos ct on ct.numero_id = s.numero_id and ct.wa_id = s.wa_id
       where s.atendente = p_user and s.status = 'respondido' and s.nota = p_nota
         and s.respondido_em >= v_ini and s.respondido_em < v_fim;
  end if;
end $$;
revoke execute on function public.carbo_atend_monit_candidatos_pedido(date, uuid, text, int) from anon, public, authenticated;
grant execute on function public.carbo_atend_monit_candidatos_pedido(date, uuid, text, int) to service_role;

-- O PEDIDO: p_regras = [{"tipo": "resolvidas"|"em_atendimento"|"csat", "nota": 1-5, "quantidade": n}]
-- (quantidade POR ATENDENTE); p_atendentes vazio/nulo = toda a equipe.
create or replace function public.carbo_atend_monit_pedir(
  p_semana date, p_regras jsonb, p_atendentes uuid[] default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_sem   date;
  r       jsonb;
  u       record;
  v_tipo  text;
  v_nota  int;
  v_qtd   int;
  v_ins   int;
  v_total int := 0;
  v_det   jsonb := '[]'::jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  v_sem := public.carbo_atend_semana(coalesce(p_semana, public.carbo_atend_hoje()));
  if v_sem > public.carbo_atend_hoje() then
    raise exception 'Escolha uma semana que já começou.' using errcode = '22023';
  end if;
  if p_regras is null or jsonb_typeof(p_regras) <> 'array'
     or jsonb_array_length(p_regras) = 0 or jsonb_array_length(p_regras) > 12 then
    raise exception 'Monte de 1 a 12 linhas no pedido.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('carbo_atend_monit_sortear'));

  for r in select * from jsonb_array_elements(p_regras) loop
    v_tipo := r ->> 'tipo';
    v_nota := case when (r ->> 'nota') ~ '^[1-5]$' then (r ->> 'nota')::int end;
    v_qtd  := case when (r ->> 'quantidade') ~ '^\d{1,3}$' then (r ->> 'quantidade')::int end;
    if v_tipo not in ('resolvidas', 'em_atendimento', 'csat') then
      raise exception 'Tipo de pedido desconhecido: %', v_tipo using errcode = '22023';
    end if;
    if v_tipo = 'csat' and v_nota is null then
      raise exception 'Escolha a nota do CSAT (1 a 5).' using errcode = '22023';
    end if;
    if v_qtd is null or v_qtd < 1 or v_qtd > 50 then
      raise exception 'A quantidade vai de 1 a 50 por atendente.' using errcode = '22023';
    end if;

    for u in select m.user_id from public.carbo_atend_membros m
              where m.papel = 'atendente' and m.ativo
                and (p_atendentes is null or cardinality(p_atendentes) = 0 or m.user_id = any (p_atendentes))
    loop
      insert into public.carbo_atend_monitorias
        (semana, user_id, item_tipo, item_ref, numero_id, wa_id, hist_id, caso_id,
         encerrado_em, janela_de, cliente, sorteada_por, pedido)
      select v_sem, u.user_id, c.item_tipo, c.item_ref, c.numero_id, c.wa_id, c.hist_id, c.caso_id,
             c.encerrado_em, c.janela_de, c.cliente, auth.uid(), c.pedido
        from public.carbo_atend_monit_candidatos_pedido(v_sem, u.user_id, v_tipo, v_nota) c
       where not exists (select 1 from public.carbo_atend_monitorias x where x.item_ref = c.item_ref)
         and not exists (select 1 from public.carbo_atend_monitorias x
                          where c.item_tipo = 'conversa' and x.semana = v_sem
                            and x.numero_id = c.numero_id and x.wa_id = c.wa_id)
       order by random()
       limit v_qtd
      on conflict (item_ref) do nothing;
      get diagnostics v_ins = row_count;
      v_total := v_total + v_ins;
      v_det := v_det || jsonb_build_object('user_id', u.user_id,
                 'nome', (select full_name from public.profiles where id = u.user_id),
                 'tipo', v_tipo, 'nota', v_nota, 'pedidas', v_qtd, 'sorteadas', v_ins);
    end loop;
  end loop;
  return jsonb_build_object('semana', v_sem, 'sorteadas', v_total, 'detalhe', v_det);
end $$;
revoke execute on function public.carbo_atend_monit_pedir(date, jsonb, uuid[]) from anon, public;
grant execute on function public.carbo_atend_monit_pedir(date, jsonb, uuid[]) to authenticated;

-- A tela mostra COMO a monitoria entrou (painel e item), no texto vivo.
do $tela$
declare t record; v_fn regprocedure; v_def text; v_n int;
begin
  for t in
    select * from (values
      ('public.carbo_atend_monit_painel(date,uuid,text,integer,integer)',
       '''sorteada_por'', f.sorteada_por)',
       '''sorteada_por'', f.sorteada_por, ''pedido'', f.pedido)'),
      ('public.carbo_atend_monit_item(uuid)',
       '''cliente'', x.cliente, ''encerrado_em'', x.encerrado_em,',
       '''cliente'', x.cliente, ''encerrado_em'', x.encerrado_em, ''pedido'', x.pedido,')
    ) as x(fn, de, para)
  loop
    begin
      v_fn := coalesce(to_regprocedure(replace(t.fn, '(', '__nucleo(')), to_regprocedure(t.fn));
      v_def := pg_get_functiondef(v_fn);
      if position(t.para in v_def) > 0 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe) values ('20261229000000', t.fn, true, 'já trocado');
        continue;
      end if;
      v_n := (length(v_def) - length(replace(v_def, t.de, ''))) / length(t.de);
      if v_n <> 1 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261229000000', t.fn, false, format('esperava 1, achei %s', v_n));
        continue;
      end if;
      execute replace(v_def, t.de, t.para);
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe) values ('20261229000000', t.fn, true, 'trocado');
    exception when others then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe) values ('20261229000000', t.fn, false, sqlerrm);
    end;
  end loop;
end $tela$;

notify pgrst, 'reload schema';
