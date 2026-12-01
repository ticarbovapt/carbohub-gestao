-- ═══════════════════════════════════════════════════════════════════════════
-- CSAT — a pesquisa de satisfação do atendimento, começando pelo CarboZé SAC
-- (docs/atendimento-celula/PLANO.md, Etapa 7b, 01/12/2026)
--
-- Pedido do dono do processo: "vamos ter CSAT para os atendimentos do número
-- do SAC CarboZé (por enquanto só esse) … o atendente ter um painel seu para
-- ver como estão os números dele, e no Admin, uma tela para ver isso também".
--
--   carbo_atend_csat_config    o interruptor (NASCE DESLIGADO), os números, a pergunta
--   carbo_atend_csat           uma pesquisa por atendimento resolvido (a nota e de quem)
--   carbo_atend_csat_reservar  o robô `whatsapp-csat` pega quem pesquisar (cron 2 min)
--   carbo_atend_csat_concluir  grava o desfecho do envio
--   carbo_atend_csat_responder o webhook grava a nota que o cliente tocou
--   carbo_atend_csat_resumo    o painel (Atendimento, por atendente) e o Admin
--   carbo_atend_csat_config_definir   liga/desliga pelo Admin (gestão)
--
-- 1. ⚠️ Quando: a conversa do número da pesquisa foi marcada RESOLVIDA por
--    alguém do time (`carbo_wa_atendimento_hist`, origem tela), houve
--    resposta de GENTE nas 24 h antes, o cliente não escreveu depois, e a
--    janela de 24 h do WhatsApp ainda está aberta — é ela que deixa mandar a
--    pergunta como mensagem de LISTA, sem modelo aprovado. Janela fechada:
--    não pesquisa (não é erro).
-- 2. ⚠️ Uma por resolução, e no máximo uma por cliente a cada
--    `intervalo_dias`: pesquisa a cada conversa vira spam.
-- 3. ⚠️ A NOTA é de quem RESOLVEU (o atendente do atendimento). Escalado em
--    aberto não pesquisa.
-- 4. ⚠️ A resposta do cliente NÃO vira mensagem da conversa (o webhook a
--    entrega à função e não grava): senão o toque na nota reabriria a conversa
--    resolvida e contaria como "pede resposta". O agradecimento sai como
--    mensagem automática, e é ele que aparece na conversa com a nota.
-- ⚠️ Tolerante: o que não der certo vai a `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create table if not exists public.carbo_atend_csat_config (
  id              boolean primary key default true check (id),
  ativo           boolean not null default false,
  numeros         text[]  not null default '{}',
  atraso_min      int     not null default 2  check (atraso_min between 0 and 120),
  intervalo_dias  int     not null default 7  check (intervalo_dias between 0 and 90),
  validade_h      int     not null default 48 check (validade_h between 1 and 168),
  pergunta        text    not null default 'Como você avalia o atendimento que recebeu? Toque em “Avaliar” e escolha uma nota de 1 a 5.',
  agradecimento   text             default 'Recebemos sua nota {nota}. Obrigado pela avaliação! 💚',
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid
);
insert into public.carbo_atend_csat_config (id, numeros)
select true, coalesce(array(select n.phone_number_id from public.carbo_wa_numeros n where n.funcao = 'sac'), '{}')
on conflict (id) do nothing;

create table if not exists public.carbo_atend_csat (
  id              uuid primary key default gen_random_uuid(),
  numero_id       text not null,
  wa_id           text not null,
  resolvido_em    timestamptz not null,
  atendente       uuid,
  atendente_nome  text,
  criado_em       timestamptz not null default now(),
  status          text not null default 'enviando'
                  check (status in ('enviando', 'enviado', 'falhou', 'respondido')),
  enviado_em      timestamptz,
  wamid           text,
  erro            text,
  nota            int check (nota between 1 and 5),
  respondido_em   timestamptz,
  resposta_wamid  text,
  unique (numero_id, wa_id, resolvido_em)
);
create index if not exists carbo_atend_csat_par on public.carbo_atend_csat (numero_id, wa_id, criado_em desc);
create index if not exists carbo_atend_csat_atendente on public.carbo_atend_csat (atendente, criado_em);
create index if not exists carbo_atend_csat_criado on public.carbo_atend_csat (criado_em);

do $rls$
declare t text;
begin
  foreach t in array array['carbo_atend_csat_config', 'carbo_atend_csat'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $rls$;

-- ── O robô pega quem pesquisar ───────────────────────────────────────────
create or replace function public.carbo_atend_csat_reservar(p_limite int default 20)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  cfg public.carbo_atend_csat_config;
  v   jsonb;
begin
  select * into cfg from public.carbo_atend_csat_config where id;
  if not found or not cfg.ativo or cardinality(cfg.numeros) = 0 then
    return jsonb_build_object('itens', '[]'::jsonb);
  end if;

  -- Envio sem confirmação há 10 min: o robô caiu no meio. NÃO se manda de
  -- novo (pode ter saído): vira falha.
  update public.carbo_atend_csat
     set status = 'falhou', erro = coalesce(erro, 'sem confirmação do envio')
   where status = 'enviando' and criado_em < now() - interval '10 minutes';

  with cand as (
    select a.numero_id, a.wa_id, h.em as resolvido_em, h.por,
           coalesce(h.por_nome, pr.full_name) as nome
      from public.carbo_wa_atendimento a
      join lateral (
        select h.* from public.carbo_wa_atendimento_hist h
         where h.numero_id = a.numero_id and h.wa_id = a.wa_id
           and h.marca and h.status = 'resolvido'
         order by h.em desc limit 1) h on true
      left join public.profiles pr on pr.id = h.por
     where a.numero_id = any (cfg.numeros)
       and a.status = 'resolvido'
       and h.origem = 'tela' and h.por is not null
       and h.em <= now() - make_interval(mins => cfg.atraso_min)
       and h.em >= now() - interval '2 hours'
       -- houve atendimento de GENTE nas 24 h antes do "resolvido"
       and exists (select 1 from public.carbo_wa_mensagens m
                    where m.numero_id = a.numero_id and m.wa_id = a.wa_id
                      and m.direcao = 'saida' and m.enviado_por is not null
                      and coalesce(m.status, '') <> 'falhou'
                      and m.ocorrido_em between h.em - interval '24 hours' and h.em)
       -- a janela de 24 h ainda aberta (com folga de 1 h)
       and exists (select 1 from public.carbo_wa_contatos ct
                    where ct.numero_id = a.numero_id and ct.wa_id = a.wa_id
                      and ct.last_inbound_at > now() - interval '23 hours')
       -- o cliente não escreveu depois do "resolvido"
       and not exists (select 1 from public.carbo_wa_mensagens m
                        where m.numero_id = a.numero_id and m.wa_id = a.wa_id
                          and m.direcao = 'entrada' and m.ocorrido_em > h.em)
       and not exists (select 1 from public.carbo_atend_csat c
                        where c.numero_id = a.numero_id and c.wa_id = a.wa_id
                          and (c.resolvido_em = h.em
                               or c.criado_em > now() - make_interval(days => cfg.intervalo_dias)))
       and not public.carbo_atend_escalado_aberto('whatsapp', a.numero_id || ':' || a.wa_id)
     order by h.em
     limit greatest(1, least(coalesce(p_limite, 20), 100))
  ), ins as (
    insert into public.carbo_atend_csat (numero_id, wa_id, resolvido_em, atendente, atendente_nome)
    select c.numero_id, c.wa_id, c.resolvido_em, c.por, c.nome from cand c
    on conflict (numero_id, wa_id, resolvido_em) do nothing
    returning id, numero_id, wa_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'numero_id', i.numero_id, 'wa_id', i.wa_id)), '[]'::jsonb)
    into v from ins i;
  return jsonb_build_object('pergunta', cfg.pergunta, 'itens', v);
end $$;

create or replace function public.carbo_atend_csat_concluir(p_id uuid, p_wamid text, p_erro text)
returns void
language sql volatile security definer set search_path = public as $$
  update public.carbo_atend_csat
     set status = case when p_wamid is not null then 'enviado' else 'falhou' end,
         enviado_em = case when p_wamid is not null then now() end,
         wamid = p_wamid, erro = left(p_erro, 500)
   where id = p_id and status = 'enviando';
$$;

-- O webhook: o cliente tocou numa nota. Devolve o agradecimento a mandar.
create or replace function public.carbo_atend_csat_responder(
  p_id uuid, p_nota int, p_numero_id text, p_wa_id text, p_wamid text, p_quando timestamptz)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare cfg public.carbo_atend_csat_config; v_ok boolean;
begin
  select * into cfg from public.carbo_atend_csat_config where id;
  update public.carbo_atend_csat c
     set status = 'respondido', nota = p_nota, respondido_em = coalesce(p_quando, now()),
         resposta_wamid = p_wamid
   where c.id = p_id and c.numero_id = p_numero_id and c.wa_id = p_wa_id
     and c.status in ('enviado', 'respondido')
     and p_nota between 1 and 5
     and c.enviado_em > coalesce(p_quando, now()) - make_interval(hours => coalesce(cfg.validade_h, 48))
  returning true into v_ok;
  if not coalesce(v_ok, false) then
    return jsonb_build_object('ok', false);
  end if;
  return jsonb_build_object('ok', true,
    'agradecimento', replace(nullif(btrim(coalesce(cfg.agradecimento, '')), ''), '{nota}', p_nota::text));
end $$;

do $grants$
begin
  revoke execute on function public.carbo_atend_csat_reservar(int) from anon, public, authenticated;
  revoke execute on function public.carbo_atend_csat_concluir(uuid, text, text) from anon, public, authenticated;
  revoke execute on function public.carbo_atend_csat_responder(uuid, int, text, text, text, timestamptz) from anon, public, authenticated;
  grant execute on function public.carbo_atend_csat_reservar(int) to service_role;
  grant execute on function public.carbo_atend_csat_concluir(uuid, text, text) to service_role;
  grant execute on function public.carbo_atend_csat_responder(uuid, int, text, text, text, timestamptz) to service_role;
end $grants$;

-- ── O painel: Atendimento (cada um o seu; gestor escolhe) e Admin ─────────
create or replace function public.carbo_atend_csat_resumo(
  p_de date, p_ate date, p_pessoa text default null, p_numero text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz     constant text := 'America/Sao_Paulo';
  v_gestor boolean;
  v_pessoa text;
  v_de     timestamptz;
  v_fim    timestamptz;
  v_ini    timestamptz;
  cfg      public.carbo_atend_csat_config;
begin
  if not (public.carbo_atendimento_painel_pode() or public.carbo_atend_gestao_pode()) then
    raise exception 'Só quem tem o Carbo Atendimento vê o painel.' using errcode = '42501';
  end if;
  if p_de is null or p_ate is null or p_ate < p_de or (p_ate - p_de) > 400 then
    raise exception 'Período inválido.';
  end if;
  v_gestor := public.carbo_atendimento_gestor() or public.carbo_atend_gestao_pode();
  -- Quem não é gestor vê SÓ o próprio, sempre.
  v_pessoa := case when v_gestor then nullif(p_pessoa, '') else auth.uid()::text end;
  v_de  := p_de::timestamp at time zone v_tz;
  v_fim := (p_ate + 1)::timestamp at time zone v_tz;
  v_ini := (p_de - (p_ate - p_de + 1))::timestamp at time zone v_tz;
  select * into cfg from public.carbo_atend_csat_config where id;

  return (
    with base as (
      select c.*, case when c.criado_em >= v_de then 'atual' else 'anterior' end as periodo,
             (c.criado_em at time zone v_tz)::date as dia
        from public.carbo_atend_csat c
       where c.criado_em >= v_ini and c.criado_em < v_fim
         and (v_pessoa is null or c.atendente::text = v_pessoa)
         and (p_numero is null or c.numero_id = p_numero)
    ), k as (
      select b.periodo,
             count(*) filter (where b.status in ('enviado', 'respondido')) as enviados,
             count(*) filter (where b.status = 'falhou') as falharam,
             count(*) filter (where b.status = 'respondido') as respondidos,
             count(*) filter (where b.nota >= 4) as satisfeitos,
             count(*) filter (where b.nota <= 2) as insatisfeitos,
             round(avg(b.nota)::numeric, 2) as media
        from base b group by b.periodo
    )
    select jsonb_build_object(
      'gerado_em', now(), 'gestor', v_gestor, 'pessoa', v_pessoa,
      'config', jsonb_build_object('ativo', coalesce(cfg.ativo, false),
                  'numeros', coalesce((select jsonb_agg(jsonb_build_object('id', n.phone_number_id, 'rotulo', n.rotulo))
                                         from public.carbo_wa_numeros n where n.phone_number_id = any (coalesce(cfg.numeros, '{}'))), '[]'::jsonb),
                  'intervalo_dias', cfg.intervalo_dias, 'atraso_min', cfg.atraso_min),
      'kpis', coalesce((select jsonb_object_agg(k.periodo, to_jsonb(k) - 'periodo') from k), '{}'::jsonb),
      'distribuicao', (select jsonb_agg(jsonb_build_object('nota', g, 'n',
                         (select count(*) from base b where b.periodo = 'atual' and b.nota = g)) order by g desc)
                         from generate_series(1, 5) g),
      'diario', coalesce((select jsonb_agg(d order by d.dia) from (
                  select g::date as dia,
                         count(b.*) filter (where b.status = 'respondido') as respondidos,
                         count(b.*) filter (where b.nota >= 4) as satisfeitos
                    from generate_series(p_de, p_ate, interval '1 day') g
                    left join base b on b.periodo = 'atual' and b.dia = g::date
                   group by g) d), '[]'::jsonb),
      'por_atendente', case when v_gestor and v_pessoa is null then coalesce((select jsonb_agg(x order by x.respondidos desc, x.nome) from (
                  select b.atendente as id, max(coalesce(pr.full_name, b.atendente_nome)) as nome,
                         count(*) filter (where b.status in ('enviado', 'respondido')) as enviados,
                         count(*) filter (where b.status = 'respondido') as respondidos,
                         count(*) filter (where b.nota >= 4) as satisfeitos,
                         count(*) filter (where b.nota <= 2) as insatisfeitos,
                         round(avg(b.nota)::numeric, 2) as media
                    from base b left join public.profiles pr on pr.id = b.atendente
                   where b.periodo = 'atual' and b.atendente is not null
                   group by b.atendente) x), '[]'::jsonb) else '[]'::jsonb end,
      'equipe', case when v_gestor then coalesce((select jsonb_agg(jsonb_build_object('id', m.user_id, 'nome', pr.full_name) order by pr.full_name)
                   from public.carbo_atend_membros m join public.profiles pr on pr.id = m.user_id
                  where m.ativo and m.papel = 'atendente'), '[]'::jsonb) else '[]'::jsonb end,
      'ultimas', coalesce((select jsonb_agg(x order by x.respondido_em desc) from (
                  select b.id, b.numero_id, b.wa_id, ct.nome as cliente, b.nota, b.respondido_em, b.resolvido_em,
                         coalesce(pr.full_name, b.atendente_nome) as atendente_nome, b.atendente,
                         n.rotulo as numero
                    from base b
                    left join public.carbo_wa_contatos ct on ct.numero_id = b.numero_id and ct.wa_id = b.wa_id
                    left join public.profiles pr on pr.id = b.atendente
                    left join public.carbo_wa_numeros n on n.phone_number_id = b.numero_id
                   where b.periodo = 'atual' and b.status = 'respondido'
                   order by b.respondido_em desc
                   limit 200) x), '[]'::jsonb)
    ));
end $$;
revoke execute on function public.carbo_atend_csat_resumo(date, date, text, text) from anon, public;
grant execute on function public.carbo_atend_csat_resumo(date, date, text, text) to authenticated;

-- Ligar/desligar pelo Admin (gestão da célula).
create or replace function public.carbo_atend_csat_config_definir(p_ativo boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.carbo_atend_gestao_pode() then
    raise exception 'Só a gestão da célula liga a pesquisa.' using errcode = '42501';
  end if;
  update public.carbo_atend_csat_config
     set ativo = coalesce(p_ativo, false), atualizado_em = now(), atualizado_por = auth.uid()
   where id;
  return (select jsonb_build_object('ativo', ativo) from public.carbo_atend_csat_config where id);
end $$;
revoke execute on function public.carbo_atend_csat_config_definir(boolean) from anon, public;
grant execute on function public.carbo_atend_csat_config_definir(boolean) to authenticated;

-- ── O agendamento do robô `whatsapp-csat` (minutos ímpares) ──────────────
-- ⚠️ O segredo é COPIADO de um job que funciona, nunca escrito aqui.
do $cron$
declare v_secret text; v_cmd text; j bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where jobname = 'bling2-sync-incremental' limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261228000000', 'cron whatsapp-csat-2min', false,
            'Não consegui ler o X-Cron-Secret do bling2-sync-incremental — agende pelo bloco do chat.');
    return;
  end if;
  for j in select jobid from cron.job where jobname = 'whatsapp-csat-2min' loop
    perform cron.unschedule(j);
  end loop;
  v_cmd := format(
    'select net.http_post(url := %L, headers := jsonb_build_object(%L, %L, %L, %L), body := %L::jsonb, timeout_milliseconds := 60000) as request_id;',
    'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/whatsapp-csat',
    'Content-Type', 'application/json',
    'X-Cron-Secret', v_secret,
    '{"source":"cron"}'
  );
  perform cron.schedule('whatsapp-csat-2min', '1-59/2 * * * *', v_cmd);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261228000000', 'cron whatsapp-csat-2min', true, 'agendado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261228000000', 'cron whatsapp-csat-2min', false, sqlerrm);
end $cron$;

insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
select '20261228000000', 'csat: config', true,
       format('ativo = %s · números: %s', c.ativo,
              coalesce((select string_agg(n.rotulo, ', ') from public.carbo_wa_numeros n where n.phone_number_id = any (c.numeros)), '(nenhum)'))
  from public.carbo_atend_csat_config c where c.id;

notify pgrst, 'reload schema';
