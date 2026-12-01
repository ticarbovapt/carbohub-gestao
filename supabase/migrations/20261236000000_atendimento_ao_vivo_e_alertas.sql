-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento: AO VIVO e ALERTAS do gestor (01/12/2026)
--
-- Pedido do dono do processo (gestor da célula): o sistema media tudo, mas o
-- gestor só descobria um cliente esquecido ABRINDO o painel. Agora:
--   carbo_atend_esperando()            o que espera resposta AGORA (WhatsApp dos
--                                      números da célula + Mercado Livre/Shopee)
--   carbo_atend_ao_vivo()              a tela Admin → Atendimento → Ao vivo (jsonb)
--   carbo_atend_ao_vivo_transferir()   passar um item a outra pessoa da equipe
--   carbo_atend_alerta_config          o interruptor e os prazos (NASCE DESLIGADO)
--   carbo_atend_alertar()              o robô (cron `carbo-atend-alertas-5min`)
--   carbo_atend_alerta_log             o que já foi avisado (dedupe)
--
-- Os avisos vão ao sininho e ao celular de quem é GESTOR com o app Atendimento
-- (a mesma régua do "Escalado para você") e não é atendente ativo da equipe:
--   atend_alerta_risco   UM por mensagem de risco (Procon, Reclame Aqui, golpe…)
--                        de cliente que ainda espera resposta
--   atend_alerta_espera  um RESUMO ("N clientes esperando há mais de X"), no
--                        máximo a cada `repetir_min`, só no horário da célula
-- ⚠️ "Esperando" ESPELHA a régua da Minha fila / `carbo_wa_pendentes_por_numero`
--    (mensagem do cliente depois da última resposta de gente e da última marca de
--    resolvida; aguardando/resolvido só valem se o cliente não escreveu depois;
--    janela de 30 dias). Mudou lá, mude aqui.
-- ⚠️ Marco zero: o risco só considera mensagem posterior a `ativo_desde` (o
--    instante em que o gestor liga) — ligar não dispara o histórico inteiro.
-- ⚠️ Nunca aborta: cada parte cai em `carbo_migracao_log` se falhar.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── Configuração (linha única) ──────────────────────────────────────────────
create table if not exists public.carbo_atend_alerta_config (
  id             boolean primary key default true check (id),
  ativo          boolean not null default false,
  ativo_desde    timestamptz,
  -- cliente esperando resposta há mais que isto entra no resumo (minutos corridos)
  espera_min     int not null default 60 check (espera_min between 5 and 1440),
  -- intervalo mínimo entre dois resumos
  repetir_min    int not null default 120 check (repetir_min between 15 and 1440),
  risco          boolean not null default true,
  -- só avisa dentro do horário de atendimento (`carbo_atendimento_config`)
  so_no_horario  boolean not null default true,
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid
);
insert into public.carbo_atend_alerta_config (id) values (true) on conflict (id) do nothing;
alter table public.carbo_atend_alerta_config enable row level security;
revoke all on public.carbo_atend_alerta_config from anon, authenticated;

create table if not exists public.carbo_atend_alerta_log (
  id            bigserial primary key,
  em            timestamptz not null default now(),
  tipo          text not null check (tipo in ('espera', 'risco')),
  chave         text not null,
  destinatarios int not null default 0,
  detalhe       jsonb
);
create unique index if not exists carbo_atend_alerta_log_risco
  on public.carbo_atend_alerta_log (chave) where tipo = 'risco';
create index if not exists carbo_atend_alerta_log_tipo_em
  on public.carbo_atend_alerta_log (tipo, em desc);
alter table public.carbo_atend_alerta_log enable row level security;
revoke all on public.carbo_atend_alerta_log from anon, authenticated;

-- ── O que espera resposta AGORA ─────────────────────────────────────────────
-- origem/ref são os MESMOS dos Escalados (`linkDoItem` da tela abre o item).
create or replace function public.carbo_atend_esperando()
returns table (
  origem text, ref text, numero_id text, wa_id text,
  plataforma text, tipo text, item_ref text, seller_id bigint,
  nome text, onde text, texto text, espera_desde timestamptz,
  responsavel uuid, risco boolean, escalado boolean, prazo timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  return query
  with conv as (
    select r.numero_id, r.wa_id, a.responsavel, a.status, a.desde,
           r.ultima_entrada_em, r.ultima_resposta_em, r.pendentes_em, r.ultima_pendente_texto,
           coalesce(nullif(btrim(r.cliente_pedido), ''), nullif(btrim(ct.nome), '')) as nome,
           nu.rotulo
      from public.carbo_wa_resumo r
      join public.carbo_wa_numeros nu
        on nu.phone_number_id = r.numero_id and nu.ativo
       and coalesce((to_jsonb(nu) ->> 'atendimento')::boolean, false)
      left join public.carbo_wa_atendimento a on a.numero_id = r.numero_id and a.wa_id = r.wa_id
      left join public.carbo_wa_contatos ct on ct.numero_id = r.numero_id and ct.wa_id = r.wa_id
     where r.ultima_em >= now() - interval '30 days'
       and cardinality(r.pendentes_em) > 0
       and (coalesce(a.status, '') not in ('aguardando', 'resolvido')
            or coalesce(r.ultima_entrada_em > a.desde, false))
  ), conv2 as (
    select c.*,
           (select min(t) from unnest(c.pendentes_em) t
             where t > coalesce(greatest(c.ultima_resposta_em,
                                         case when c.status = 'resolvido' then c.desde end),
                                '-infinity'::timestamptz)) as desde_espera
      from conv c
  )
  select 'whatsapp'::text, c.numero_id || ':' || c.wa_id, c.numero_id, c.wa_id,
         null::text, 'conversa'::text, null::text, null::bigint,
         c.nome::text, c.rotulo::text, left(c.ultima_pendente_texto::text, 200), c.desde_espera, c.responsavel,
         exists (select 1 from public.carbo_wa_mensagens m
                  where m.numero_id = c.numero_id and m.wa_id = c.wa_id
                    and m.direcao = 'entrada' and m.ocorrido_em >= c.desde_espera
                    and public.carbo_wa_risco(m.texto)),
         public.carbo_atend_escalado_aberto('whatsapp', c.numero_id || ':' || c.wa_id),
         null::timestamptz
    from conv2 c
   where c.desde_espera is not null
  union all
  select public.carbo_atend_mkt_origem(i.plataforma, i.tipo),
         public.carbo_atend_mkt_chave(i.plataforma, i.tipo, i.ref, i.seller_id),
         null::text, null::text, i.plataforma::text, i.tipo::text, i.ref::text, i.seller_id::bigint,
         coalesce(nullif(btrim(i.comprador::text), ''), i.titulo::text),
         case when i.plataforma like 'mercadolivre%' then 'Mercado Livre' else 'Shopee' end,
         left(i.texto::text, 200), i.quando::timestamptz, i.responsavel, false,
         public.carbo_atend_escalado_aberto(public.carbo_atend_mkt_origem(i.plataforma, i.tipo),
                                            public.carbo_atend_mkt_chave(i.plataforma, i.tipo, i.ref, i.seller_id)),
         i.prazo::timestamptz
    from public.carbo_atend_mkt_itens i
   where i.esperando;
end $$;
revoke execute on function public.carbo_atend_esperando() from anon, public, authenticated;
grant execute on function public.carbo_atend_esperando() to service_role;

-- ── Quem recebe os alertas ──────────────────────────────────────────────────
create or replace function public.carbo_atend_alerta_destinatarios()
returns table (user_id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name::text
    from public.profiles p
   where 'carbo_atendimento' = any (coalesce(p.allowed_interfaces, '{}'))
     and coalesce(p.status, '') not in ('deleted', 'rejected')
     and public.carbo_is_gestor(p.id)
     and not exists (select 1 from public.carbo_atend_membros m
                      where m.user_id = p.id and m.ativo and m.papel = 'atendente')
   order by p.full_name;
$$;
revoke execute on function public.carbo_atend_alerta_destinatarios() from anon, public, authenticated;
grant execute on function public.carbo_atend_alerta_destinatarios() to service_role;

-- ── A tela "Ao vivo" ────────────────────────────────────────────────────────
create or replace function public.carbo_atend_ao_vivo(p_limite int default 300)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  cfg   public.carbo_atend_alerta_config;
  v_lim int := least(greatest(coalesce(p_limite, 300), 1), 1000);
  v_hoje date := public.carbo_atend_hoje();
  v_res jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  select * into cfg from public.carbo_atend_alerta_config where id;

  with e as materialized (
    select * from public.carbo_atend_esperando()
  ), ativos as (
    select * from e where not e.escalado
  ), equipe as (
    select m.user_id, m.papel, m.pausado, m.pausado_desde, m.capacidade,
           pr.full_name, pr.avatar_url,
           (select a.motivo from public.carbo_atend_ausencias a
             where a.user_id = m.user_id and a.cancelada_em is null and v_hoje between a.de and a.ate
             order by a.ate desc limit 1) as ausencia
      from public.carbo_atend_membros m
      left join public.profiles pr on pr.id = m.user_id
     where m.ativo
  ), por_pessoa as (
    select a.responsavel, count(*) as esperando, min(a.espera_desde) as mais_antiga,
           count(*) filter (where a.espera_desde < now() - make_interval(mins => cfg.espera_min)) as acima,
           count(*) filter (where a.risco) as risco
      from ativos a where a.responsavel is not null group by a.responsavel
  ), em_atend as (
    select s.responsavel, count(*) as n
      from public.carbo_wa_status_agora() s
      join public.carbo_wa_resumo r on r.numero_id = s.numero_id and r.wa_id = s.wa_id
      join public.carbo_wa_numeros nu on nu.phone_number_id = s.numero_id and nu.ativo
       and coalesce((to_jsonb(nu) ->> 'atendimento')::boolean, false)
     where s.status = 'em_atendimento' and s.responsavel is not null
       and r.ultima_em >= now() - interval '30 days'
     group by s.responsavel
  ), casos as (
    select c.responsavel, count(*) as n from public.carbo_posvenda_casos c
     where c.status = 'aberto' and c.responsavel is not null group by c.responsavel
  ), lista as (
    select a.* from ativos a
     order by a.risco desc, a.espera_desde asc nulls last, a.ref
     limit v_lim
  )
  select jsonb_build_object(
    'agora', now(),
    'config', jsonb_build_object('ativo', cfg.ativo, 'ativo_desde', cfg.ativo_desde,
                                 'espera_min', cfg.espera_min, 'repetir_min', cfg.repetir_min,
                                 'risco', cfg.risco, 'so_no_horario', cfg.so_no_horario),
    'destinatarios', coalesce((select jsonb_agg(jsonb_build_object('user_id', d.user_id, 'nome', d.nome))
                                 from public.carbo_atend_alerta_destinatarios() d), '[]'::jsonb),
    'resumo', jsonb_build_object(
      'esperando',  (select count(*) from ativos),
      'acima',      (select count(*) from ativos where espera_desde < now() - make_interval(mins => cfg.espera_min)),
      'sem_dono',   (select count(*) from ativos where responsavel is null),
      'risco',      (select count(*) from ativos where risco),
      'mais_antiga',(select min(espera_desde) from ativos),
      'escalados',  (select count(*) from e where e.escalado)),
    'atendentes', coalesce((select jsonb_agg(jsonb_build_object(
          'user_id', q.user_id, 'nome', q.full_name, 'avatar_url', q.avatar_url, 'papel', q.papel,
          'situacao', case when q.ausencia is not null then 'ausente'
                           when q.pausado then 'pausado' else 'disponivel' end,
          'ausencia', q.ausencia, 'pausado_desde', q.pausado_desde, 'capacidade', q.capacidade,
          'esperando', coalesce(pp.esperando, 0), 'acima', coalesce(pp.acima, 0),
          'risco', coalesce(pp.risco, 0), 'mais_antiga', pp.mais_antiga,
          'em_atendimento', coalesce(ea.n, 0), 'casos', coalesce(cs.n, 0),
          'ultima_resposta', (select max(m.ocorrido_em) from public.carbo_wa_mensagens m
                               where m.enviado_por = q.user_id and m.direcao = 'saida'))
        order by (q.ausencia is not null), q.pausado, coalesce(pp.acima, 0) desc,
                 coalesce(pp.esperando, 0) desc, public.carbo_nome_chave(q.full_name))
        from equipe q
        left join por_pessoa pp on pp.responsavel = q.user_id
        left join em_atend ea on ea.responsavel = q.user_id
        left join casos cs on cs.responsavel = q.user_id), '[]'::jsonb),
    'fora_da_equipe', coalesce((select jsonb_agg(jsonb_build_object(
          'user_id', pp.responsavel, 'nome', pr.full_name, 'esperando', pp.esperando,
          'mais_antiga', pp.mais_antiga))
        from por_pessoa pp left join public.profiles pr on pr.id = pp.responsavel
       where not exists (select 1 from equipe q where q.user_id = pp.responsavel)), '[]'::jsonb),
    'fila', coalesce((select jsonb_agg(jsonb_build_object(
          'origem', l.origem, 'ref', l.ref, 'nome', l.nome, 'onde', l.onde, 'texto', l.texto,
          'espera_desde', l.espera_desde, 'responsavel', l.responsavel,
          'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = l.responsavel),
          'risco', l.risco, 'prazo', l.prazo)
        order by l.risco desc, l.espera_desde asc nulls last, l.ref)
        from lista l), '[]'::jsonb),
    'fila_total', (select count(*) from ativos)
  ) into v_res;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_ao_vivo(int) from anon, public;
grant execute on function public.carbo_atend_ao_vivo(int) to authenticated;

-- ── Passar um item a outra pessoa (gestor) ──────────────────────────────────
-- `p_esperado` = o dono que a tela mostrava; mudou desde então ⇒ recusa e diz
-- quem é o dono agora (a trava do `carbo_wa_definir_responsavel`).
create or replace function public.carbo_atend_ao_vivo_transferir(
  p_origem text, p_ref text, p_para uuid, p_esperado uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_eu   uuid := auth.uid();
  v_num  text; v_wa text;
  v_resp uuid;
  v_nome text;
  v_fila text;
  i      record;
begin
  perform public.carbo_atend_exige_gestao();
  if p_para is not null and not exists (select 1 from public.carbo_atend_membros m
                                         where m.user_id = p_para and m.ativo) then
    raise exception 'Essa pessoa não está na equipe da célula.' using errcode = '22023';
  end if;
  if p_para is not null then select full_name into v_nome from public.profiles where id = p_para; end if;

  if p_origem = 'whatsapp' then
    v_num := split_part(p_ref, ':', 1); v_wa := split_part(p_ref, ':', 2);
    if v_num = '' or v_wa = '' then raise exception 'Conversa inválida.' using errcode = '22023'; end if;
    select responsavel into v_resp from public.carbo_wa_atendimento
     where numero_id = v_num and wa_id = v_wa for update;
    if v_resp is distinct from p_esperado then
      return jsonb_build_object('ok', false, 'motivo', 'mudou',
        'responsavel_nome', (select full_name from public.profiles where id = v_resp));
    end if;
    -- ⚠️ Não mexe em status nem em `desde` (trocar o dono não decide a conversa).
    insert into public.carbo_wa_atendimento
      (numero_id, wa_id, status, desde, responsavel, responsavel_nome, atualizado_em, atualizado_por)
    values (v_num, v_wa, 'em_atendimento', now(), p_para, v_nome, now(), v_eu)
    on conflict (numero_id, wa_id) do update set
      responsavel = excluded.responsavel, responsavel_nome = excluded.responsavel_nome,
      atualizado_em = now(), atualizado_por = v_eu;
    select codigo into v_fila from public.carbo_atend_filas
     where tipo = 'whatsapp' and numero_id = v_num order by ordem limit 1;
    if v_fila is not null then
      insert into public.carbo_atend_atribuicoes (fila, item_tipo, numero_id, wa_id, de, para, motivo, por)
      values (v_fila, 'conversa', v_num, v_wa, v_resp, p_para, 'redistribuida', v_eu);
    end if;
    return jsonb_build_object('ok', true, 'responsavel_nome', v_nome);
  end if;

  select x.plataforma, x.tipo, x.ref, x.seller_id, x.responsavel into i
    from public.carbo_atend_mkt_itens x
   where public.carbo_atend_mkt_origem(x.plataforma, x.tipo) = p_origem
     and public.carbo_atend_mkt_chave(x.plataforma, x.tipo, x.ref, x.seller_id) = p_ref
   limit 1;
  if not found then raise exception 'Item não encontrado.' using errcode = 'P0002'; end if;
  if i.responsavel is distinct from p_esperado then
    return jsonb_build_object('ok', false, 'motivo', 'mudou',
      'responsavel_nome', (select full_name from public.profiles where id = i.responsavel));
  end if;
  perform public.carbo_atend_dar_mkt(i.plataforma, i.tipo, i.ref, i.seller_id,
                                     i.responsavel, p_para, 'redistribuida', v_eu);
  return jsonb_build_object('ok', true, 'responsavel_nome', v_nome);
end $$;
revoke execute on function public.carbo_atend_ao_vivo_transferir(text, text, uuid, uuid) from anon, public;
grant execute on function public.carbo_atend_ao_vivo_transferir(text, text, uuid, uuid) to authenticated;

-- ── Ligar/ajustar os alertas (gestor) ───────────────────────────────────────
create or replace function public.carbo_atend_alerta_config_definir(
  p_ativo boolean, p_espera_min int, p_repetir_min int, p_risco boolean, p_so_no_horario boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.carbo_atend_exige_gestao();
  update public.carbo_atend_alerta_config c set
    ativo_desde    = case when coalesce(p_ativo, false) and not c.ativo then now() else c.ativo_desde end,
    ativo          = coalesce(p_ativo, false),
    espera_min     = least(greatest(coalesce(p_espera_min, c.espera_min), 5), 1440),
    repetir_min    = least(greatest(coalesce(p_repetir_min, c.repetir_min), 15), 1440),
    risco          = coalesce(p_risco, c.risco),
    so_no_horario  = coalesce(p_so_no_horario, c.so_no_horario),
    atualizado_em  = now(),
    atualizado_por = auth.uid()
   where c.id;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_atend_alerta_config_definir(boolean, int, int, boolean, boolean) from anon, public;
grant execute on function public.carbo_atend_alerta_config_definir(boolean, int, int, boolean, boolean) to authenticated;

-- ── O robô dos alertas ──────────────────────────────────────────────────────
create or replace function public.carbo_atend_alertar(p_ensaio boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  cfg        public.carbo_atend_alerta_config;
  hc         record;
  v_dest     uuid[];
  v_local    timestamp := now() at time zone 'America/Sao_Paulo';
  v_horario  boolean := true;
  v_riscos   int := 0;
  v_n        int; v_sem int; v_antiga timestamptz; v_antigo_nome text; v_antigo_onde text;
  v_por      text;
  v_titulo   text; v_corpo text;
  r          record;
  v_ultimo   timestamptz;
begin
  if not pg_try_advisory_xact_lock(hashtext('carbo_atend_alertar')) then
    return jsonb_build_object('pulou', 'outra rodada em andamento');
  end if;
  select * into cfg from public.carbo_atend_alerta_config where id;
  if not found or not cfg.ativo then
    return jsonb_build_object('ativo', false);
  end if;

  select array_agg(d.user_id) into v_dest from public.carbo_atend_alerta_destinatarios() d;
  if v_dest is null then
    return jsonb_build_object('ativo', true, 'sem_destinatario', true);
  end if;

  if cfg.so_no_horario then
    select hora_inicio, hora_fim, dias into hc from public.carbo_atendimento_config where id;
    if found then
      v_horario := extract(isodow from v_local)::int = any (hc.dias)
               and v_local::time >= hc.hora_inicio and v_local::time < hc.hora_fim;
    end if;
  end if;
  if not v_horario then
    return jsonb_build_object('ativo', true, 'fora_do_horario', true);
  end if;

  -- 1. RISCO: um aviso por mensagem; a mesma conversa no máximo 1× a cada 6 h.
  if cfg.risco then
    for r in
      select m.wamid, m.texto, m.ocorrido_em, e.ref, e.nome, e.onde, e.responsavel
        from public.carbo_atend_esperando() e
        join public.carbo_wa_mensagens m
          on m.numero_id = e.numero_id and m.wa_id = e.wa_id
         and m.direcao = 'entrada' and m.ocorrido_em >= e.espera_desde
       where e.origem = 'whatsapp' and not e.escalado
         and m.ocorrido_em >= greatest(coalesce(cfg.ativo_desde, now()), now() - interval '72 hours')
         and public.carbo_wa_risco(m.texto)
         and not exists (select 1 from public.carbo_atend_alerta_log l
                          where l.tipo = 'risco' and l.chave = m.wamid)
       order by m.ocorrido_em
       limit 20
    loop
      if not p_ensaio then
        if not exists (select 1 from public.carbo_atend_alerta_log l
                        where l.tipo = 'risco' and l.detalhe ->> 'ref' = r.ref
                          and l.destinatarios > 0 and l.em > now() - interval '6 hours') then
          insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
          select u, 'atend_alerta_risco',
                 '⚠️ Risco · ' || coalesce(r.nome, 'cliente') || coalesce(' · ' || r.onde, ''),
                 left(coalesce(r.texto, ''), 200)
                   || case when r.responsavel is null then ' · sem dono'
                           else ' · com ' || coalesce((select full_name from public.profiles where id = r.responsavel), '—') end,
                 'atend_ao_vivo', 'whatsapp:' || r.ref, false
            from unnest(v_dest) u;
          insert into public.carbo_atend_alerta_log (tipo, chave, destinatarios, detalhe)
          values ('risco', r.wamid, cardinality(v_dest), jsonb_build_object('ref', r.ref));
        else
          insert into public.carbo_atend_alerta_log (tipo, chave, destinatarios, detalhe)
          values ('risco', r.wamid, 0, jsonb_build_object('ref', r.ref, 'agrupado', true));
        end if;
      end if;
      v_riscos := v_riscos + 1;
    end loop;
  end if;

  -- 2. ESPERA: um resumo, no máximo a cada `repetir_min`.
  select count(*), count(*) filter (where responsavel is null), min(espera_desde)
    into v_n, v_sem, v_antiga
    from public.carbo_atend_esperando()
   where not escalado and espera_desde < now() - make_interval(mins => cfg.espera_min);

  select max(em) into v_ultimo from public.carbo_atend_alerta_log where tipo = 'espera';

  if v_n > 0 and (v_ultimo is null or v_ultimo < now() - make_interval(mins => cfg.repetir_min)) then
    select e.nome, e.onde into v_antigo_nome, v_antigo_onde
      from public.carbo_atend_esperando() e
     where not e.escalado and e.espera_desde = v_antiga limit 1;
    select string_agg(x.nome || ' ' || x.n, ' · ' order by x.n desc, x.nome) into v_por
      from (select coalesce(split_part(pr.full_name, ' ', 1), '—') as nome, count(*) as n
              from public.carbo_atend_esperando() e
              join public.profiles pr on pr.id = e.responsavel
             where not e.escalado and e.espera_desde < now() - make_interval(mins => cfg.espera_min)
             group by pr.full_name
             order by count(*) desc limit 5) x;
    v_titulo := '⏱️ ' || v_n || case when v_n = 1 then ' cliente esperando' else ' clientes esperando' end
                || ' há mais de '
                || case when cfg.espera_min >= 60 and cfg.espera_min % 60 = 0
                        then (cfg.espera_min / 60)::text || ' h' else cfg.espera_min::text || ' min' end;
    v_corpo := 'Mais antigo: ' || coalesce(v_antigo_nome, 'cliente') || coalesce(' (' || v_antigo_onde || ')', '')
               || ', há ' || case when now() - v_antiga >= interval '1 day'
                                  then floor(extract(epoch from now() - v_antiga) / 86400)::int::text || ' d'
                                  when now() - v_antiga >= interval '1 hour'
                                  then floor(extract(epoch from now() - v_antiga) / 3600)::int::text || ' h'
                                  else floor(extract(epoch from now() - v_antiga) / 60)::int::text || ' min' end
               || case when v_sem > 0 then ' · sem dono: ' || v_sem else '' end
               || coalesce(' · ' || v_por, '');
    if not p_ensaio then
      insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
      select u, 'atend_alerta_espera', v_titulo, v_corpo, 'atend_ao_vivo', 'espera', false
        from unnest(v_dest) u;
      insert into public.carbo_atend_alerta_log (tipo, chave, destinatarios, detalhe)
      values ('espera', to_char(now(), 'YYYY-MM-DD"T"HH24:MI'), cardinality(v_dest),
              jsonb_build_object('n', v_n, 'sem_dono', v_sem, 'mais_antiga', v_antiga));
    end if;
  end if;

  -- faxina: o log de resumo não precisa de mais de 60 dias
  if not p_ensaio then
    delete from public.carbo_atend_alerta_log where tipo = 'espera' and em < now() - interval '60 days';
  end if;

  return jsonb_build_object('ativo', true, 'ensaio', p_ensaio, 'destinatarios', cardinality(v_dest),
                            'riscos', v_riscos, 'esperando_acima', v_n, 'sem_dono', v_sem,
                            'resumo_enviado', v_n > 0 and (v_ultimo is null or v_ultimo < now() - make_interval(mins => cfg.repetir_min)),
                            'titulo', v_titulo, 'corpo', v_corpo);
end $$;
revoke execute on function public.carbo_atend_alertar(boolean) from anon, public, authenticated;
grant execute on function public.carbo_atend_alertar(boolean) to service_role;

-- ── Os tipos novos no porteiro das notificações ("Avisos para você") ────────
do $n$
begin
  insert into public.carbo_notif_tipos (tipo, referencia, aba, rotulo, descricao) values
    ('atend_alerta_risco', '', 'pessoal', 'Atendimento: mensagem de risco',
     'Cliente esperando resposta falou em Procon, Reclame Aqui, golpe, estorno…'),
    ('atend_alerta_espera', '', 'pessoal', 'Atendimento: clientes esperando',
     'Resumo dos clientes esperando resposta além do prazo.')
  on conflict (tipo, referencia) do nothing;
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261236000000', 'carbo_notif_tipos', false, sqlerrm);
end $n$;

-- ── O agendamento (SQL puro, não é HTTP) ────────────────────────────────────
do $c$
begin
  if exists (select 1 from cron.job where jobname = 'carbo-atend-alertas-5min') then
    perform cron.unschedule('carbo-atend-alertas-5min');
  end if;
  perform cron.schedule('carbo-atend-alertas-5min', '1-59/5 * * * *', 'select public.carbo_atend_alertar()');
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261236000000', 'cron carbo-atend-alertas-5min', true, 'agendado (alertas nascem desligados)');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261236000000', 'cron carbo-atend-alertas-5min', false, sqlerrm);
end $c$;

insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
values ('20261236000000', 'ao vivo e alertas', true, 'funções criadas');

notify pgrst, 'reload schema';
