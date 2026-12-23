-- ═════════════════════════════════════════════════════════════════════════════
-- Assistente do site — a CONFIRMAÇÃO automática no WhatsApp (23/12/2026)
--
-- Pedido do dono do processo: quando a conversa do site termina, a CarboVapt
-- é quem fala primeiro no WhatsApp, pelo número do CarboVapt
-- ((84) 98174-7452, `1274076859132981`), com um modelo aprovado pela Meta que
-- PERGUNTA se está tudo certo. A resposta abre a conversa na caixa do
-- Atendimento. Vale para quem agendou e para quem pediu o consultor.
--
--   carbo_vapt_chat_confirmacao_config   o interruptor, o número e os modelos
--   carbo_vapt_chat_confirmacoes         uma linha por conversa: enviada ou não
--
-- Quem envia é a edge function `vapt-chat-confirmacao`, chamada pelo cron
-- `vapt-chat-confirmacao-1min`. Tudo o que decide QUEM recebe está em
-- `carbo_vapt_chat_confirmacao_reservar`.
--
-- ⚠️ SÓ SAI COM O MODELO APROVADO. Enquanto `vapt_confirmacao_agendamento` /
--    `vapt_contato_consultor` não estiverem APPROVED no catálogo
--    (`carbo_wa_modelos_meta`, na conta do número), a reserva não devolve
--    ninguém daquele tipo. Criar e aprovar o modelo é o que liga.
-- ⚠️ SEM FILA ANTIGA: só conversa que terminou nos últimos 30 minutos (e
--    quieta há 90 segundos). Modelo aprovado três dias depois não dispara
--    para quem falou conosco na semana passada.
-- ⚠️ UMA por conversa (chave primária) e uma por telefone a cada 12 horas.
--    Conversa de teste, telefone na lista "não contatar" e conversa já
--    marcada como atendida ficam de fora.
-- ⚠️ ENVIA UMA VEZ: o que ficou sem resposta da Meta vira falha, nunca é
--    reenviado (pode ter saído).
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create table if not exists public.carbo_vapt_chat_confirmacao_config (
  id               boolean primary key default true check (id),
  -- O interruptor de emergência. Ligado: o que segura o envio é o modelo aprovado.
  ativo            boolean not null default true,
  numero_id        text not null default '1274076859132981',
  modelo_agenda    text not null default 'vapt_confirmacao_agendamento',
  modelo_consultor text not null default 'vapt_contato_consultor',
  idioma           text not null default 'pt_BR',
  teto_por_dia     integer not null default 300,
  atualizado_em    timestamptz not null default now()
);
insert into public.carbo_vapt_chat_confirmacao_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.carbo_vapt_chat_confirmacoes (
  conversa_id uuid primary key references public.carbo_vapt_chat_conversas(id) on delete cascade,
  tipo        text not null check (tipo in ('agenda', 'consultor')),
  chave       text,
  status      text not null default 'reservada' check (status in ('reservada', 'enviada', 'falha')),
  modelo      text not null,
  numero_id   text not null,
  wa_id       text,
  wamid       text,
  erro        text,
  criado_em   timestamptz not null default now(),
  enviado_em  timestamptz
);
create index if not exists carbo_vapt_chat_conf_chave_idx on public.carbo_vapt_chat_confirmacoes (chave, criado_em desc);
create index if not exists carbo_vapt_chat_conf_criado_idx on public.carbo_vapt_chat_confirmacoes (criado_em);

alter table public.carbo_vapt_chat_confirmacao_config enable row level security;
alter table public.carbo_vapt_chat_confirmacoes enable row level security;
revoke all on public.carbo_vapt_chat_confirmacao_config from anon, authenticated;
revoke all on public.carbo_vapt_chat_confirmacoes from anon, authenticated;
grant all on public.carbo_vapt_chat_confirmacao_config to service_role;
grant all on public.carbo_vapt_chat_confirmacoes to service_role;

comment on table public.carbo_vapt_chat_confirmacoes is
  'Assistente do site do CarboVapt: a mensagem de confirmação que a CarboVapt manda no WhatsApp quando a conversa do site termina. Uma por conversa.';


-- ── O modelo está aprovado na conta do número? ──────────────────────────────
create or replace function public.carbo_vapt_chat_modelo_aprovado(p_numero_id text, p_nome text, p_idioma text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.carbo_wa_numeros n
    join public.carbo_wa_modelos_meta m on m.waba_id = n.waba_id
    where n.phone_number_id = p_numero_id and m.nome = p_nome and m.idioma = p_idioma
      and upper(coalesce(m.status, '')) = 'APPROVED');
$$;


-- ── Quem recebe agora ───────────────────────────────────────────────────────
-- Devolve `{numero_id, idioma, itens: [{conversa, tipo, modelo, telefone, nome,
-- veiculo, centro, preferencia, pagamento}]}`. Cada item já está RESERVADO.
create or replace function public.carbo_vapt_chat_confirmacao_reservar(p_limite integer default 20)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  cfg       public.carbo_vapt_chat_confirmacao_config;
  v_agenda  boolean;
  v_cons    boolean;
  v_hoje    integer;
  v_itens   jsonb;
begin
  select * into cfg from public.carbo_vapt_chat_confirmacao_config where id;
  if not found or not cfg.ativo then
    return jsonb_build_object('itens', '[]'::jsonb, 'motivo', 'desligado');
  end if;
  v_agenda := public.carbo_vapt_chat_modelo_aprovado(cfg.numero_id, cfg.modelo_agenda, cfg.idioma);
  v_cons   := public.carbo_vapt_chat_modelo_aprovado(cfg.numero_id, cfg.modelo_consultor, cfg.idioma);
  if not v_agenda and not v_cons then
    return jsonb_build_object('itens', '[]'::jsonb, 'motivo', 'modelo_nao_aprovado');
  end if;

  select count(*) into v_hoje from public.carbo_vapt_chat_confirmacoes
   where criado_em > now() - interval '24 hours';
  if v_hoje >= cfg.teto_por_dia then
    return jsonb_build_object('itens', '[]'::jsonb, 'motivo', 'teto_do_dia');
  end if;

  with cand as (
    select c.id, c.chave, c.telefone, c.nome, c.centro, c.cidade, c.pago, c.forma_pagamento, c.dados,
           -- Terminou o agendamento (com ou sem pagamento confirmado), ou saiu pela dúvida ao consultor.
           case when c.etapa_ordem >= 80 then 'agenda' else 'consultor' end as tipo
    from public.carbo_vapt_chat_conversas c
    where c.tipo = 'cliente' and not c.teste
      and c.telefone is not null and c.chave is not null
      and c.atendida_em is null
      and (c.etapa_ordem >= 80 or (c.duvida is not null and c.etapa <> 'sem_centro'))
      and c.atualizado_em < now() - interval '90 seconds'
      and c.atualizado_em > now() - interval '30 minutes'
      and not exists (select 1 from public.carbo_vapt_chat_confirmacoes x where x.conversa_id = c.id)
      and not exists (select 1 from public.carbo_vapt_chat_confirmacoes x
                       where x.chave = c.chave and x.criado_em > now() - interval '12 hours')
      and not exists (select 1 from public.carbo_wa_nao_contatar nc
                       where nc.chave = c.chave and nc.removido_em is null)
    order by c.atualizado_em
    limit 200
  ), unica as (
    -- A mesma pessoa em duas conversas na mesma rodada: só a mais antiga.
    select distinct on (k.chave) k.* from cand k
    where (k.tipo = 'agenda' and v_agenda) or (k.tipo = 'consultor' and v_cons)
    order by k.chave, k.id
  ), escolhidas as (
    select u.* from unica u
    limit greatest(0, least(coalesce(p_limite, 20), 50, cfg.teto_por_dia - v_hoje))
  ), novas as (
    insert into public.carbo_vapt_chat_confirmacoes (conversa_id, tipo, chave, modelo, numero_id)
    select e.id, e.tipo, e.chave,
           case when e.tipo = 'agenda' then cfg.modelo_agenda else cfg.modelo_consultor end, cfg.numero_id
    from escolhidas e
    on conflict (conversa_id) do nothing
    returning conversa_id, tipo, modelo
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'conversa', n.conversa_id, 'tipo', n.tipo, 'modelo', n.modelo,
           'telefone', e.telefone,
           'nome', nullif(split_part(btrim(coalesce(e.nome, '')), ' ', 1), ''),
           'veiculo', nullif(btrim(concat_ws(' ',
               nullif(e.dados -> 'cliente' ->> 'modelo', ''),
               case when position(coalesce(e.dados -> 'cliente' ->> 'ano', '') in coalesce(e.dados -> 'cliente' ->> 'modelo', '')) > 0
                    then null else nullif(e.dados -> 'cliente' ->> 'ano', '') end)), ''),
           'centro', nullif(concat_ws(', ', nullif(e.centro, ''), nullif(e.cidade, '')), ''),
           'preferencia', nullif(concat_ws(', ', nullif(e.dados -> 'cliente' ->> 'semana', ''), nullif(e.dados -> 'cliente' ->> 'periodo', '')), ''),
           'pagamento', case
               when e.pago then concat_ws(' ', nullif(e.forma_pagamento, ''), '(confirmado)')
               when nullif(e.forma_pagamento, '') is not null then e.forma_pagamento || ' (a combinar com o consultor)'
               else null end
         )), '[]'::jsonb)
    into v_itens
  from novas n join escolhidas e on e.id = n.conversa_id;

  return jsonb_build_object('itens', v_itens, 'numero_id', cfg.numero_id, 'idioma', cfg.idioma);
end $$;


-- ── O que aconteceu com o envio ─────────────────────────────────────────────
create or replace function public.carbo_vapt_chat_confirmacao_concluir(
  p_conversa uuid, p_wamid text, p_wa_id text, p_erro text)
returns boolean
language plpgsql security definer
set search_path = public
as $$
begin
  update public.carbo_vapt_chat_confirmacoes
     set status = case when coalesce(p_wamid, '') <> '' then 'enviada' else 'falha' end,
         wamid = nullif(p_wamid, ''), wa_id = nullif(p_wa_id, ''), erro = left(p_erro, 500),
         enviado_em = case when coalesce(p_wamid, '') <> '' then now() else null end
   where conversa_id = p_conversa and status = 'reservada';
  return found;
end $$;


-- ── A faxina leva as confirmações antigas junto com os eventos ──────────────
-- (as de conversa de teste somem com a conversa, pelo `on delete cascade`).


-- ── Permissões: função nova nasce aberta a anon — fecha aqui. Só o servidor. ─
revoke all on function public.carbo_vapt_chat_modelo_aprovado(text, text, text) from public, anon, authenticated;
revoke all on function public.carbo_vapt_chat_confirmacao_reservar(integer) from public, anon, authenticated;
revoke all on function public.carbo_vapt_chat_confirmacao_concluir(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.carbo_vapt_chat_modelo_aprovado(text, text, text) to service_role;
grant execute on function public.carbo_vapt_chat_confirmacao_reservar(integer) to service_role;
grant execute on function public.carbo_vapt_chat_confirmacao_concluir(uuid, text, text, text) to service_role;


-- ── O agendamento do robô (a cada minuto) ───────────────────────────────────
-- ⚠️ O segredo é COPIADO de um job que funciona, nunca escrito aqui.
do $cron$
declare v_secret text; v_cmd text; j bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where command ~ 'X-Cron-Secret' and command ~ 'wpkfirmapxevzpxjovjr'
   order by (jobname = 'bling2-sync-incremental') desc, jobid limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261316', 'cron vapt-chat-confirmacao-1min', false,
            'Não consegui ler o X-Cron-Secret de um job existente — agende à mão.');
    return;
  end if;
  for j in select jobid from cron.job where jobname = 'vapt-chat-confirmacao-1min' loop
    perform cron.unschedule(j);
  end loop;
  -- Só chama a função quando há conversa recém-terminada: sem isso seriam 1.440 chamadas por dia à toa.
  v_cmd := format(
    'select net.http_post(url := %L, headers := jsonb_build_object(%L, %L, %L, %L), body := %L::jsonb, timeout_milliseconds := 60000) as request_id '
    || 'where exists (select 1 from public.carbo_vapt_chat_conversas c where c.tipo = %L and not c.teste '
    || 'and c.atualizado_em > now() - interval %L and (c.etapa_ordem >= 80 or c.duvida is not null) '
    || 'and not exists (select 1 from public.carbo_vapt_chat_confirmacoes x where x.conversa_id = c.id));',
    'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/vapt-chat-confirmacao',
    'Content-Type', 'application/json',
    'X-Cron-Secret', v_secret,
    '{"source":"cron"}',
    'cliente', '30 minutes'
  );
  perform cron.schedule('vapt-chat-confirmacao-1min', '* * * * *', v_cmd);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261316', 'cron vapt-chat-confirmacao-1min', true, 'agendado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261316', 'cron vapt-chat-confirmacao-1min', false, sqlerrm);
end $cron$;

notify pgrst, 'reload schema';
