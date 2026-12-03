-- ═══════════════════════════════════════════════════════════════════════════
-- Conversas: LIDA e NÃO LIDA (03/12/2026, dono do processo).
--
-- Até aqui não existia "lido": o negrito da lista era "o cliente escreveu e
-- ninguém respondeu", e abrir a conversa não mudava nada. Agora:
--   • ATENDENTE abre a conversa ⇒ ela fica LIDA para o TIME todo.
--   • GESTOR (que não é atendente da equipe) é "fantasma": abrir não marca.
--     Se ele RESPONDER, ela fica lida igual (a resposta encerra as pendentes).
--   • "Marcar como não lida" (qualquer um) ⇒ volta não lida para todos, até
--     alguém abrir de novo ou responder. "Marcar como lida" faz o contrário.
--   • Ler NÃO tira da fila "Não respondidas" nem do tempo de resposta do Painel
--     (decisão do dono do processo): lida é só o destaque.
--
-- A regra de "está não lida?" mora na TELA (`conversaNaoLida`, em
-- apps/atendimento/src/lib/conversas.ts), porque ela depende das pendentes que
-- a lista já calcula. O banco guarda só os dois instantes:
--   lido_ate      até quando alguém do time leu
--   nao_lida_em   quando alguém marcou como não lida (vale se for depois do
--                 lido_ate E depois da última resposta de gente)
-- Sem linha = como antes: não lida enquanto houver mensagem sem resposta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_wa_leitura (
  numero_id    text not null,
  wa_id        text not null,
  lido_ate     timestamptz,
  lido_por     uuid references auth.users(id) on delete set null,
  nao_lida_em  timestamptz,
  nao_lida_por uuid references auth.users(id) on delete set null,
  primary key (numero_id, wa_id)
);

comment on table public.carbo_wa_leitura is
  'Lida/não lida de cada conversa, para o TIME (uma linha por número + cliente). Escrita só por carbo_wa_marcar_leitura.';

alter table public.carbo_wa_leitura enable row level security;

-- Leitura para o time (é o que deixa o Realtime avisar as outras abas);
-- escrita só pela função.
drop policy if exists carbo_wa_leitura_ler on public.carbo_wa_leitura;
create policy carbo_wa_leitura_ler on public.carbo_wa_leitura
  for select to authenticated
  using ((select public.carbo_e_time_interno()));

revoke all on public.carbo_wa_leitura from anon, public;
grant select on public.carbo_wa_leitura to authenticated;

do $do$
begin
  alter publication supabase_realtime add table public.carbo_wa_leitura;
exception when others then null;  -- já publicada, ou sem publicação (local)
end $do$;

-- ── Marcar ────────────────────────────────────────────────────────────────
-- p_lida = true: lida (lido_ate = agora). false: não lida (nao_lida_em = agora).
-- p_automatico = true: foi o ABRIR da conversa — gestor que não é atendente
-- não marca nada ("fantasma") e a função devolve 'fantasma'.
create or replace function public.carbo_wa_marcar_leitura(
  p_numero_id text, p_wa_id text, p_lida boolean, p_automatico boolean default false)
returns text
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_eu uuid := auth.uid();
begin
  if v_eu is null or not public.carbo_e_time_interno() then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if coalesce(p_numero_id, '') = '' or coalesce(p_wa_id, '') = '' then
    raise exception 'Conversa não informada' using errcode = '22023';
  end if;

  if p_automatico and p_lida
     and public.carbo_atendimento_gestor()
     and not public.carbo_atend_e_atendente(v_eu) then
    return 'fantasma';
  end if;

  if p_lida then
    insert into public.carbo_wa_leitura (numero_id, wa_id, lido_ate, lido_por)
    values (p_numero_id, p_wa_id, now(), v_eu)
    on conflict (numero_id, wa_id) do update
      set lido_ate = now(), lido_por = v_eu;
    return 'lida';
  end if;

  insert into public.carbo_wa_leitura (numero_id, wa_id, nao_lida_em, nao_lida_por)
  values (p_numero_id, p_wa_id, now(), v_eu)
  on conflict (numero_id, wa_id) do update
    set nao_lida_em = now(), nao_lida_por = v_eu;
  return 'nao_lida';
end $fn$;

revoke execute on function public.carbo_wa_marcar_leitura(text, text, boolean, boolean) from anon, public;
grant execute on function public.carbo_wa_marcar_leitura(text, text, boolean, boolean) to authenticated, service_role;

-- ── Ler (jsonb: o teto de 1.000 do PostgREST vale para setof) ────────────
create or replace function public.carbo_wa_leituras(p_numero_id text, p_wa_ids text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
begin
  if auth.uid() is null or not public.carbo_e_time_interno() then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_object_agg(l.wa_id, jsonb_build_object(
             'lido_ate', l.lido_ate, 'nao_lida_em', l.nao_lida_em))
      from public.carbo_wa_leitura l
     where l.numero_id = p_numero_id
       and l.wa_id = any (coalesce(p_wa_ids, '{}'))
  ), '{}'::jsonb);
end $fn$;

revoke execute on function public.carbo_wa_leituras(text, text[]) from anon, public;
grant execute on function public.carbo_wa_leituras(text, text[]) to authenticated, service_role;

-- Conferência (SQL Editor; as funções recusam sem usuário — está certo):
--   select count(*) from public.carbo_wa_leitura;   -- cresce conforme o time abre conversas
