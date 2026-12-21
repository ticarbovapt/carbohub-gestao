-- ════════════════════════════════════════════════════════════════════════════
-- Célula de atendimento: PRESENÇA (tempo online)            21/12/2026
--
-- Decisão do dono do processo: registrar quando cada pessoa da equipe está com
-- o app Atendimento aberto e em uso, para o Admin mostrar quem está online
-- agora e quanto tempo ficou online no dia. Até aqui só se sabia a pausa.
--
-- O QUE É "ONLINE": o app Atendimento aberto numa aba que está à vista, ou em
-- que a pessoa mexeu nos últimos 5 minutos. Quem manda o sinal é o app
-- (`usePresenca`, uma batida por minuto); aqui o banco só JUNTA as batidas.
--
--   carbo_atend_presenca            um INTERVALO por período contínuo online
--   carbo_atend_presenca_bater()    a batida do app (só equipe ativa grava)
--   carbo_atend_presenca_resumo()   a leitura do Admin (gestão), jsonb
--
-- ⚠️ Intervalo, não uma linha por batida: a batida ESTENDE o intervalo aberto
--    (até 3 min de silêncio) ou abre outro. A tabela cresce com as sessões,
--    não com os minutos.
-- ⚠️ Só grava para quem é da EQUIPE ativa (atendente ou líder). Para os outros
--    a função responde `membro = false` e o app para de bater.
-- ⚠️ NÃO muda distribuição, disponibilidade nem alerta: é só medida. "Pode
--    receber agora" continua sendo `carbo_atend_disponivel`.
-- ⚠️ Fora do Realtime, de propósito: uma gravação por pessoa por minuto.
-- ⚠️ Começa a valer no dia em que o app novo vai ao ar: antes disso não há
--    dado, e a leitura devolve `desde` para a tela não mostrar zero.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_atend_presenca (
  id       bigint generated always as identity primary key,
  user_id  uuid not null references auth.users(id) on delete cascade,
  inicio   timestamptz not null default now(),
  fim      timestamptz not null default now(),
  check (fim >= inicio)
);
create index if not exists carbo_atend_presenca_user_fim
  on public.carbo_atend_presenca (user_id, fim desc);
create index if not exists carbo_atend_presenca_fim
  on public.carbo_atend_presenca (fim);
alter table public.carbo_atend_presenca enable row level security;
revoke all on public.carbo_atend_presenca from anon, authenticated;

comment on table public.carbo_atend_presenca is
  'Presença da equipe de atendimento: um intervalo por período contínuo com o app Atendimento aberto e em uso. Escrita só por carbo_atend_presenca_bater().';

-- ── A batida do app ─────────────────────────────────────────────────────────
-- Quem não é da equipe ativa não grava nada. O silêncio que separa dois
-- intervalos é de 3 minutos (a batida é de 1 em 1; aba em segundo plano
-- atrasa o relógio do navegador).
create or replace function public.carbo_atend_presenca_bater()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_id   bigint;
begin
  if v_user is null then
    return jsonb_build_object('membro', false);
  end if;
  if not exists (select 1 from public.carbo_atend_membros m
                  where m.user_id = v_user and m.ativo) then
    return jsonb_build_object('membro', false);
  end if;

  -- Duas abas batendo no mesmo instante não podem abrir dois intervalos.
  perform pg_advisory_xact_lock(hashtext('carbo_atend_presenca'), hashtext(v_user::text));

  select p.id into v_id
    from public.carbo_atend_presenca p
   where p.user_id = v_user and p.fim >= now() - interval '3 minutes'
   order by p.fim desc
   limit 1;

  if v_id is not null then
    update public.carbo_atend_presenca set fim = now() where id = v_id;
  else
    insert into public.carbo_atend_presenca (user_id, inicio, fim)
    values (v_user, now(), now());
  end if;

  return jsonb_build_object('membro', true);
end $$;
revoke execute on function public.carbo_atend_presenca_bater() from anon, public;
grant execute on function public.carbo_atend_presenca_bater() to authenticated;

-- ── A leitura do Admin ──────────────────────────────────────────────────────
-- Por pessoa: está online agora, quando foi vista pela última vez e, no
-- período pedido (dias de Brasília, no máximo 31): minutos online, a primeira
-- e a última vez. Entra quem é da equipe ativa e quem teve presença no período.
create or replace function public.carbo_atend_presenca_resumo(p_de date default null, p_ate date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_de  date := coalesce(p_de, public.carbo_atend_hoje());
  v_ate date := coalesce(p_ate, coalesce(p_de, public.carbo_atend_hoje()));
  v_ini timestamptz;
  v_fim timestamptz;
  v_res jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  if v_ate < v_de or v_ate - v_de > 31 then
    raise exception 'Período inválido: no máximo 31 dias.' using errcode = '22023';
  end if;
  v_ini := (v_de::timestamp) at time zone 'America/Sao_Paulo';
  v_fim := ((v_ate + 1)::timestamp) at time zone 'America/Sao_Paulo';

  with quem as (
    select m.user_id from public.carbo_atend_membros m where m.ativo
    union
    select p.user_id from public.carbo_atend_presenca p
     where p.fim > v_ini and p.inicio < v_fim
  ), no_periodo as (
    select p.user_id,
           sum(extract(epoch from (least(p.fim, v_fim) - greatest(p.inicio, v_ini)))) / 60.0 as online_min,
           min(greatest(p.inicio, v_ini)) as primeira,
           max(least(p.fim, v_fim))       as ultima,
           count(*)                       as periodos
      from public.carbo_atend_presenca p
     where p.fim > v_ini and p.inicio < v_fim
     group by p.user_id
  ), visto as (
    select p.user_id, max(p.fim) as visto_em
      from public.carbo_atend_presenca p
     where p.user_id in (select q.user_id from quem q)
     group by p.user_id
  )
  select jsonb_build_object(
    'agora', now(),
    'de', v_de,
    'ate', v_ate,
    'desde', (select min(p.inicio) from public.carbo_atend_presenca p),
    'pessoas', coalesce(jsonb_agg(jsonb_build_object(
        'user_id',    q.user_id,
        'online',     coalesce(v.visto_em >= now() - interval '3 minutes', false),
        'visto_em',   v.visto_em,
        'online_min', round(coalesce(n.online_min, 0)::numeric, 1),
        'primeira',   n.primeira,
        'ultima',     n.ultima,
        'periodos',   coalesce(n.periodos, 0))), '[]'::jsonb))
    into v_res
    from quem q
    left join no_periodo n on n.user_id = q.user_id
    left join visto v on v.user_id = q.user_id;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_presenca_resumo(date, date) from anon, public;
grant execute on function public.carbo_atend_presenca_resumo(date, date) to authenticated;

-- ── Faxina ──────────────────────────────────────────────────────────────────
-- 400 dias de histórico bastam (um ano e a comparação com o mês do ano
-- anterior). Sem o pg_cron (banco de teste) a migração segue.
do $faxina$
begin
  perform cron.unschedule('carbo-atend-presenca-faxina')
    where exists (select 1 from cron.job where jobname = 'carbo-atend-presenca-faxina');
  perform cron.schedule(
    'carbo-atend-presenca-faxina', '47 6 * * *',
    $cmd$delete from public.carbo_atend_presenca where fim < now() - interval '400 days'$cmd$);
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261290000000', 'faxina da presença', true, 'agendada: 47 6 * * *');
exception when others then
  begin
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261290000000', 'faxina da presença', false, sqlerrm);
  exception when others then null;
  end;
end $faxina$;
