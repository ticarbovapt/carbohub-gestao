-- ─────────────────────────────────────────────────────────────────────────────
-- Transcrição dos áudios do WhatsApp (29/12/2026, bug 11 do documento do pós-venda)
--
-- O cliente manda áudio e quem atende precisava ouvir um a um; quem lê a tela
-- (inclusive o assistente que ajuda no atendimento) não tinha o que ler.
-- Daqui em diante o áudio que CHEGA ganha o texto do que foi falado, mostrado
-- embaixo do player.
--
--   carbo_wa_transcricao_config     o interruptor (NASCE DESLIGADO) e o marco zero
--   carbo_wa_transcricoes           uma linha por áudio (wamid), com o texto
--   carbo_wa_transcricao_candidatas quem falta transcrever (interna)
--   carbo_wa_transcricao_pendente   o cron pergunta antes de chamar o robô
--   carbo_wa_transcricao_pegar      o robô reserva a leva (só service role)
--   carbo_wa_transcricao_reservar   a tela pede UM áudio (só service role)
--   carbo_wa_transcricao_gravar     o desfecho (só service role)
--   cron `whatsapp-transcrever-1min`
--
-- ⚠️ O áudio vai para um serviço de FORA (o de transcrição). Por isso nasce
--    desligado, e só transcreve o que chegou depois de `inicio_em` — ligar não
--    manda o histórico inteiro de uma vez. Áudio antigo é pelo botão, um a um.
-- ⚠️ Quem escreve nas tabelas é só a função do servidor. A tela só lê.
-- ⚠️ Não muda dono, status, fila nem métrica: é só o texto ao lado do áudio.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.carbo_wa_transcricao_config (
  id          boolean primary key default true check (id),
  ativo       boolean not null default false,
  -- Só transcreve sozinho o áudio que chegou depois disto.
  inicio_em   timestamptz not null default now(),
  -- Teto de áudios por dia (Brasília), contando os pedidos pela tela.
  limite_dia  integer not null default 400 check (limite_dia between 1 and 5000),
  atualizado_em timestamptz not null default now()
);
insert into public.carbo_wa_transcricao_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.carbo_wa_transcricoes (
  wamid       text primary key,
  numero_id   text,
  wa_id       text not null,
  midia_id    text not null,
  status      text not null default 'pendente'
              check (status in ('pendente', 'feito', 'sem_fala', 'falhou')),
  texto       text,
  idioma      text,
  modelo      text,
  erro        text,
  tentativas  integer not null default 0,
  tentado_em  timestamptz,
  pedido_por  uuid,
  criado_em   timestamptz not null default now(),
  feito_em    timestamptz
);
create index if not exists carbo_wa_transcricoes_dia
  on public.carbo_wa_transcricoes (tentado_em);

-- A fila do robô olha só áudio que CHEGOU: sem este índice seria a tabela de
-- mensagens inteira a cada minuto.
create index if not exists carbo_wa_mensagens_audio_entrada
  on public.carbo_wa_mensagens (ocorrido_em)
  where direcao = 'entrada' and tipo in ('audio', 'voice', 'ptt') and midia_id is not null;

alter table public.carbo_wa_transcricao_config enable row level security;
alter table public.carbo_wa_transcricoes enable row level security;

drop policy if exists carbo_wa_transcricao_config_ler on public.carbo_wa_transcricao_config;
create policy carbo_wa_transcricao_config_ler on public.carbo_wa_transcricao_config
  for select to authenticated using ((select public.carbo_e_time_interno()));

drop policy if exists carbo_wa_transcricoes_ler on public.carbo_wa_transcricoes;
create policy carbo_wa_transcricoes_ler on public.carbo_wa_transcricoes
  for select to authenticated using ((select public.carbo_e_time_interno()));

revoke all on public.carbo_wa_transcricao_config from anon, public;
revoke all on public.carbo_wa_transcricoes from anon, public;
grant select on public.carbo_wa_transcricao_config to authenticated;
grant select on public.carbo_wa_transcricoes to authenticated;
grant all on public.carbo_wa_transcricao_config to service_role;
grant all on public.carbo_wa_transcricoes to service_role;

-- ── Quantos já foram hoje (dia de Brasília) ─────────────────────────────────
create or replace function public.carbo_wa_transcricao_hoje()
returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int
    from public.carbo_wa_transcricoes t
   where t.tentado_em >= (date_trunc('day', now() at time zone 'America/Sao_Paulo')
                          at time zone 'America/Sao_Paulo');
$$;

-- ── Quem falta transcrever ──────────────────────────────────────────────────
-- Áudio que chegou depois do marco zero, nos últimos 3 dias, sem desfecho,
-- com menos de 3 tentativas e sem tentativa nos últimos 3 minutos.
create or replace function public.carbo_wa_transcricao_candidatas(p_limite integer default 5)
returns table (wamid text, numero_id text, wa_id text, midia_id text, midia_mime text)
language sql stable security definer set search_path = public as $$
  select m.wamid::text, m.numero_id::text, m.wa_id::text, m.midia_id::text, m.midia_mime::text
    from public.carbo_wa_mensagens m
    join public.carbo_wa_transcricao_config c on c.id and c.ativo
   where m.direcao = 'entrada'
     and m.tipo in ('audio', 'voice', 'ptt')
     and m.midia_id is not null
     and m.ocorrido_em >= c.inicio_em
     and m.ocorrido_em > now() - interval '3 days'
     and (select public.carbo_wa_transcricao_hoje()) < c.limite_dia
     and not exists (
           select 1 from public.carbo_wa_transcricoes t
            where t.wamid = m.wamid
              and (t.status <> 'pendente'
                   or t.tentativas >= 3
                   or t.tentado_em > now() - interval '3 minutes'))
   order by m.ocorrido_em
   limit greatest(1, least(coalesce(p_limite, 5), 20));
$$;

create or replace function public.carbo_wa_transcricao_pendente()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.carbo_wa_transcricao_candidatas(1));
$$;

-- ── O robô reserva a leva ───────────────────────────────────────────────────
create or replace function public.carbo_wa_transcricao_pegar(p_limite integer default 5)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
begin
  with c as (
    select * from public.carbo_wa_transcricao_candidatas(p_limite)
  ), g as (
    insert into public.carbo_wa_transcricoes as t
           (wamid, numero_id, wa_id, midia_id, status, tentativas, tentado_em)
    select c.wamid, c.numero_id, c.wa_id, c.midia_id, 'pendente', 1, now() from c
    on conflict (wamid) do update
       set tentativas = t.tentativas + 1, tentado_em = now()
     where t.status = 'pendente'
    returning t.wamid, t.midia_id, t.tentativas
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'wamid', g.wamid, 'midia_id', g.midia_id, 'tentativas', g.tentativas,
           'midia_mime', (select c.midia_mime from c where c.wamid = g.wamid))), '[]'::jsonb)
    into v from g;
  return v;
end $$;

-- ── A tela pede UM áudio (qualquer data, enviado ou recebido) ───────────────
-- Devolve {ok, motivo?, midia_id?, midia_mime?, ja?}. `ja` = já tem texto.
create or replace function public.carbo_wa_transcricao_reservar(p_wamid text, p_user uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cfg public.carbo_wa_transcricao_config;
  v_m   record;
  v_t   public.carbo_wa_transcricoes;
begin
  select * into v_cfg from public.carbo_wa_transcricao_config where id;
  if not coalesce(v_cfg.ativo, false) then
    return jsonb_build_object('ok', false, 'motivo', 'desligada');
  end if;

  select m.wamid, m.numero_id, m.wa_id, m.midia_id, m.midia_mime, m.tipo
    into v_m from public.carbo_wa_mensagens m where m.wamid = p_wamid;
  if not found or v_m.midia_id is null or v_m.tipo not in ('audio', 'voice', 'ptt') then
    return jsonb_build_object('ok', false, 'motivo', 'nao_e_audio');
  end if;

  select * into v_t from public.carbo_wa_transcricoes where wamid = p_wamid;
  if found and v_t.status in ('feito', 'sem_fala') then
    return jsonb_build_object('ok', true, 'ja', true);
  end if;
  if found and v_t.status = 'pendente' and v_t.tentado_em > now() - interval '45 seconds' then
    return jsonb_build_object('ok', false, 'motivo', 'em_andamento');
  end if;
  if public.carbo_wa_transcricao_hoje() >= v_cfg.limite_dia then
    return jsonb_build_object('ok', false, 'motivo', 'limite_do_dia');
  end if;

  insert into public.carbo_wa_transcricoes as t
         (wamid, numero_id, wa_id, midia_id, status, tentativas, tentado_em, pedido_por)
  values (v_m.wamid, v_m.numero_id, v_m.wa_id, v_m.midia_id, 'pendente', 1, now(), p_user)
  on conflict (wamid) do update
     set status = 'pendente', tentativas = t.tentativas + 1, tentado_em = now(),
         erro = null, pedido_por = coalesce(excluded.pedido_por, t.pedido_por);

  return jsonb_build_object('ok', true, 'midia_id', v_m.midia_id, 'midia_mime', v_m.midia_mime);
end $$;

-- ── O desfecho ──────────────────────────────────────────────────────────────
-- p_status: feito · sem_fala · falhou (não adianta repetir) · tentar (repete
-- até 3 vezes; na terceira vira falhou) · devolver (o problema é a nossa conta
-- no serviço: o áudio volta à fila sem gastar tentativa).
create or replace function public.carbo_wa_transcricao_gravar(
  p_wamid text, p_status text, p_texto text default null, p_erro text default null,
  p_modelo text default null, p_idioma text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('feito', 'sem_fala', 'falhou', 'tentar', 'devolver') then
    raise exception 'status desconhecido: %', p_status;
  end if;
  update public.carbo_wa_transcricoes t
     set status = case
                    when p_status = 'tentar' and t.tentativas >= 3 then 'falhou'
                    when p_status in ('tentar', 'devolver') then 'pendente'
                    else p_status end,
         tentativas = case when p_status = 'devolver' then greatest(t.tentativas - 1, 0)
                           else t.tentativas end,
         texto  = case when p_status = 'feito' then left(p_texto, 8000) else t.texto end,
         erro   = case when p_status in ('falhou', 'tentar', 'devolver') then left(p_erro, 500) else null end,
         modelo = coalesce(p_modelo, t.modelo),
         idioma = coalesce(p_idioma, t.idioma),
         feito_em = case when p_status in ('feito', 'sem_fala') then now() else t.feito_em end
   where t.wamid = p_wamid;
end $$;

revoke execute on function public.carbo_wa_transcricao_hoje() from public, anon, authenticated;
revoke execute on function public.carbo_wa_transcricao_candidatas(integer) from public, anon, authenticated;
revoke execute on function public.carbo_wa_transcricao_pendente() from public, anon, authenticated;
revoke execute on function public.carbo_wa_transcricao_pegar(integer) from public, anon, authenticated;
revoke execute on function public.carbo_wa_transcricao_reservar(text, uuid) from public, anon, authenticated;
revoke execute on function public.carbo_wa_transcricao_gravar(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.carbo_wa_transcricao_hoje() to service_role;
grant execute on function public.carbo_wa_transcricao_candidatas(integer) to service_role;
grant execute on function public.carbo_wa_transcricao_pendente() to service_role;
grant execute on function public.carbo_wa_transcricao_pegar(integer) to service_role;
grant execute on function public.carbo_wa_transcricao_reservar(text, uuid) to service_role;
grant execute on function public.carbo_wa_transcricao_gravar(text, text, text, text, text, text) to service_role;

-- ── O agendamento ───────────────────────────────────────────────────────────
-- Só chama o robô quando há áudio esperando (e a transcrição está ligada).
-- O segredo é COPIADO de um job que já funciona; nunca digitado.
do $cron$
declare
  v_secret text;
  v_cmd text;
  j bigint;
begin
  select (regexp_match(command, '''X-Cron-Secret'',\s*''([^'']+)'''))[1] into v_secret
    from cron.job where command ~ 'X-Cron-Secret' and command ~ 'wpkfirmapxevzpxjovjr'
   order by (jobname = 'bling2-sync-incremental') desc, jobid limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261337', 'cron whatsapp-transcrever-1min', false,
            'Não consegui ler o X-Cron-Secret de um job existente — agende à mão.');
    return;
  end if;
  for j in select jobid from cron.job where jobname = 'whatsapp-transcrever-1min' loop
    perform cron.unschedule(j);
  end loop;
  v_cmd := format(
    'select net.http_post(url := %L, headers := jsonb_build_object(%L, %L, %L, %L), body := %L::jsonb, timeout_milliseconds := 90000) as request_id '
    || 'where public.carbo_wa_transcricao_pendente();',
    'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/whatsapp-transcrever',
    'Content-Type', 'application/json',
    'X-Cron-Secret', v_secret,
    '{"source":"cron"}'
  );
  perform cron.schedule('whatsapp-transcrever-1min', '* * * * *', v_cmd);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261337', 'cron whatsapp-transcrever-1min', true, 'agendado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261337', 'cron whatsapp-transcrever-1min', false, sqlerrm);
end $cron$;

notify pgrst, 'reload schema';
