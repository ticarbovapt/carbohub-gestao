-- ═════════════════════════════════════════════════════════════════════════════
-- Assistente do site — a RETOMADA no WhatsApp (24/12/2026)
--
-- Pedido do dono do processo: quem deixou o telefone no chat do site e parou
-- no meio recebe, 1 hora depois, uma mensagem nossa perguntando se precisa de
-- ajuda para continuar. É um terceiro modelo, `vapt_retomada_atendimento`,
-- pelo mesmo robô e pelo mesmo número da confirmação (20261316).
--
-- O que muda:
--   · a regra de QUEM recebe passa a morar numa função só
--     (`carbo_vapt_chat_confirmacao_candidatas`), usada pela reserva e pelo
--     cron — antes o cron repetia um pedaço da regra;
--   · uma conversa pode ter a retomada E, se a pessoa voltar e terminar, a
--     confirmação: a chave passa a ser (conversa, tipo).
--
-- ⚠️ A retomada só sai entre 8h e 21h (horário de Natal/Fortaleza). Quem
--    parou à noite recebe de manhã; depois de 18 horas parado, não recebe mais.
-- ⚠️ Não sai para quem: terminou a conversa, pediu o consultor, caiu em "sem
--    Centro", já foi marcado como atendido, está em "não contatar", é teste,
--    recebeu QUALQUER mensagem nossa nas últimas 24 h, ou voltou ao site em
--    outra conversa mais recente.
-- ⚠️ Como as outras: só com o modelo APPROVED na conta do número.
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

alter table public.carbo_vapt_chat_confirmacao_config
  add column if not exists modelo_retomada  text not null default 'vapt_retomada_atendimento',
  add column if not exists retomada_minutos integer not null default 60,
  add column if not exists retomada_ativa   boolean not null default true,
  -- A janela em que a retomada pode sair, em horas de Natal/Fortaleza: das 8h até antes das 21h.
  add column if not exists retomada_das     integer not null default 8,
  add column if not exists retomada_ate     integer not null default 21;

-- ── A chave passa a ser (conversa, tipo), e o tipo ganha 'retomada' ─────────
do $$
declare r record;
begin
  for r in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.carbo_vapt_chat_confirmacoes'::regclass
      and (c.contype = 'p' or (c.contype = 'c' and pg_get_constraintdef(c.oid) like '%consultor%'))
  loop
    execute format('alter table public.carbo_vapt_chat_confirmacoes drop constraint %I', r.conname);
  end loop;
  alter table public.carbo_vapt_chat_confirmacoes
    add constraint carbo_vapt_chat_confirmacoes_pkey primary key (conversa_id, tipo),
    add constraint carbo_vapt_chat_confirmacoes_tipo_check check (tipo in ('agenda', 'consultor', 'retomada'));
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261317', 'chave (conversa, tipo) e tipo retomada nas confirmações', true, 'trocado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261317', 'chave (conversa, tipo) e tipo retomada nas confirmações', false, sqlerrm);
end $$;


-- ── QUEM recebe agora: a regra inteira, num lugar só ────────────────────────
create or replace function public.carbo_vapt_chat_confirmacao_candidatas()
returns table (id uuid, tipo text, modelo text, chave text, telefone text, nome text, centro text, cidade text,
               pago boolean, forma_pagamento text, dados jsonb, atualizado_em timestamptz)
language plpgsql stable security definer
set search_path = public
as $$
declare
  cfg      public.carbo_vapt_chat_confirmacao_config;
  v_agenda boolean; v_cons boolean; v_ret boolean;
  v_hora   integer := extract(hour from now() at time zone 'America/Fortaleza');
begin
  select * into cfg from public.carbo_vapt_chat_confirmacao_config c where c.id;
  if not found or not cfg.ativo then return; end if;
  v_agenda := public.carbo_vapt_chat_modelo_aprovado(cfg.numero_id, cfg.modelo_agenda, cfg.idioma);
  v_cons   := public.carbo_vapt_chat_modelo_aprovado(cfg.numero_id, cfg.modelo_consultor, cfg.idioma);
  v_ret    := cfg.retomada_ativa and v_hora >= cfg.retomada_das and v_hora < cfg.retomada_ate
              and public.carbo_vapt_chat_modelo_aprovado(cfg.numero_id, cfg.modelo_retomada, cfg.idioma);
  if not (v_agenda or v_cons or v_ret) then return; end if;

  return query
  with base as (
    select c.*,
           case when c.etapa_ordem >= 80 then 'agenda'
                when c.duvida is not null then 'consultor'
                else 'retomada' end as tp
    from public.carbo_vapt_chat_conversas c
    where c.tipo = 'cliente' and not c.teste
      and c.telefone is not null and c.chave is not null
      and c.atendida_em is null
      and c.etapa <> 'sem_centro'
      and c.atualizado_em > now() - interval '18 hours'
      and not exists (select 1 from public.carbo_wa_nao_contatar nc
                       where nc.chave = c.chave and nc.removido_em is null)
  ), apta as (
    select b.* from base b
    where case b.tp
      when 'retomada' then
            v_ret
        -- Quem já abriu o nosso WhatsApp pelo botão do site não precisa ser chamado.
        and not b.abriu_whatsapp
        and b.atualizado_em < now() - make_interval(mins => greatest(cfg.retomada_minutos, 10))
        -- Nada nosso para este telefone nas últimas 24 h, de nenhum tipo.
        and not exists (select 1 from public.carbo_vapt_chat_confirmacoes x
                         where x.chave = b.chave and x.criado_em > now() - interval '24 hours')
        -- A pessoa não voltou ao site em outra conversa depois desta.
        and not exists (select 1 from public.carbo_vapt_chat_conversas o
                         where o.chave = b.chave and o.id <> b.id and o.atualizado_em > b.atualizado_em)
      -- Terminou (agendamento ou consultor): quieta há 90 s, e só nos primeiros 30 minutos.
      else
            ((b.tp = 'agenda' and v_agenda) or (b.tp = 'consultor' and v_cons))
        and b.atualizado_em < now() - interval '90 seconds'
        and b.atualizado_em > now() - interval '30 minutes'
        -- Uma confirmação por telefone a cada 12 h (a retomada não conta: quem voltou e terminou recebe).
        and not exists (select 1 from public.carbo_vapt_chat_confirmacoes x
                         where x.chave = b.chave and x.tipo in ('agenda', 'consultor')
                           and x.criado_em > now() - interval '12 hours')
      end
      and not exists (select 1 from public.carbo_vapt_chat_confirmacoes x
                       where x.conversa_id = b.id and (x.tipo = b.tp or b.tp = 'retomada'))
  )
  -- A mesma pessoa em duas conversas na mesma rodada: só uma, a que terminou primeiro.
  select distinct on (a.chave)
         a.id, a.tp,
         case a.tp when 'agenda' then cfg.modelo_agenda when 'consultor' then cfg.modelo_consultor else cfg.modelo_retomada end,
         a.chave, a.telefone, a.nome, a.centro, a.cidade, a.pago, a.forma_pagamento, a.dados, a.atualizado_em
  from apta a
  order by a.chave, (a.tp = 'retomada'), a.atualizado_em, a.id;
end $$;

-- O cron pergunta isto antes de chamar a função de envio: sem ninguém, não chama.
create or replace function public.carbo_vapt_chat_confirmacao_pendente()
returns boolean
language sql stable security definer
set search_path = public
as $$ select exists (select 1 from public.carbo_vapt_chat_confirmacao_candidatas()); $$;


-- ── A reserva, agora em cima das candidatas ─────────────────────────────────
create or replace function public.carbo_vapt_chat_confirmacao_reservar(p_limite integer default 20)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  cfg     public.carbo_vapt_chat_confirmacao_config;
  v_hoje  integer;
  v_itens jsonb;
begin
  select * into cfg from public.carbo_vapt_chat_confirmacao_config where id;
  if not found or not cfg.ativo then
    return jsonb_build_object('itens', '[]'::jsonb, 'motivo', 'desligado');
  end if;
  select count(*) into v_hoje from public.carbo_vapt_chat_confirmacoes
   where criado_em > now() - interval '24 hours';
  if v_hoje >= cfg.teto_por_dia then
    return jsonb_build_object('itens', '[]'::jsonb, 'motivo', 'teto_do_dia');
  end if;

  with escolhidas as (
    select k.* from public.carbo_vapt_chat_confirmacao_candidatas() k
    order by (k.tipo = 'retomada'), k.atualizado_em
    limit greatest(0, least(coalesce(p_limite, 20), 50, cfg.teto_por_dia - v_hoje))
  ), novas as (
    insert into public.carbo_vapt_chat_confirmacoes (conversa_id, tipo, chave, modelo, numero_id)
    select e.id, e.tipo, e.chave, e.modelo, cfg.numero_id from escolhidas e
    on conflict do nothing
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
  from novas n join escolhidas e on e.id = n.conversa_id and e.tipo = n.tipo;

  if jsonb_array_length(v_itens) = 0 then
    return jsonb_build_object('itens', v_itens, 'motivo', 'ninguem');
  end if;
  return jsonb_build_object('itens', v_itens, 'numero_id', cfg.numero_id, 'idioma', cfg.idioma);
end $$;


-- ── Concluir, agora dizendo o tipo ──────────────────────────────────────────
drop function if exists public.carbo_vapt_chat_confirmacao_concluir(uuid, text, text, text);
create or replace function public.carbo_vapt_chat_confirmacao_concluir(
  p_conversa uuid, p_tipo text, p_wamid text, p_wa_id text, p_erro text)
returns boolean
language plpgsql security definer
set search_path = public
as $$
begin
  update public.carbo_vapt_chat_confirmacoes
     set status = case when coalesce(p_wamid, '') <> '' then 'enviada' else 'falha' end,
         wamid = nullif(p_wamid, ''), wa_id = nullif(p_wa_id, ''), erro = left(p_erro, 500),
         enviado_em = case when coalesce(p_wamid, '') <> '' then now() else null end
   where conversa_id = p_conversa and tipo = p_tipo and status = 'reservada';
  return found;
end $$;

revoke all on function public.carbo_vapt_chat_confirmacao_candidatas() from public, anon, authenticated;
revoke all on function public.carbo_vapt_chat_confirmacao_pendente() from public, anon, authenticated;
revoke all on function public.carbo_vapt_chat_confirmacao_reservar(integer) from public, anon, authenticated;
revoke all on function public.carbo_vapt_chat_confirmacao_concluir(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.carbo_vapt_chat_confirmacao_candidatas() to service_role;
grant execute on function public.carbo_vapt_chat_confirmacao_pendente() to service_role;
grant execute on function public.carbo_vapt_chat_confirmacao_reservar(integer) to service_role;
grant execute on function public.carbo_vapt_chat_confirmacao_concluir(uuid, text, text, text, text) to service_role;


-- ── O cron passa a perguntar à função (a regra não fica mais copiada nele) ──
do $cron$
declare v_secret text; v_cmd text; j bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where command ~ 'X-Cron-Secret' and command ~ 'wpkfirmapxevzpxjovjr'
   order by (jobname = 'bling2-sync-incremental') desc, jobid limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261317', 'cron vapt-chat-confirmacao-1min', false,
            'Não consegui ler o X-Cron-Secret de um job existente — agende à mão.');
    return;
  end if;
  for j in select jobid from cron.job where jobname = 'vapt-chat-confirmacao-1min' loop
    perform cron.unschedule(j);
  end loop;
  v_cmd := format(
    'select net.http_post(url := %L, headers := jsonb_build_object(%L, %L, %L, %L), body := %L::jsonb, timeout_milliseconds := 60000) as request_id '
    || 'where public.carbo_vapt_chat_confirmacao_pendente();',
    'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/vapt-chat-confirmacao',
    'Content-Type', 'application/json',
    'X-Cron-Secret', v_secret,
    '{"source":"cron"}'
  );
  perform cron.schedule('vapt-chat-confirmacao-1min', '* * * * *', v_cmd);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261317', 'cron vapt-chat-confirmacao-1min', true, 'reagendado, perguntando à função');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261317', 'cron vapt-chat-confirmacao-1min', false, sqlerrm);
end $cron$;

notify pgrst, 'reload schema';
