-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — Etapa 9.2: nota BAIXA no CSAT vira TAREFA do gestor
-- (01/12/2026). Plano vivo: docs/atendimento-celula/PLANO.md
--
-- Até aqui a nota 1 ou 2 só entrava na média. Agora:
--   aviso   o gestor (os destinatários dos alertas, `carbo_atend_alerta_destinatarios`)
--           recebe `atend_csat_nota_baixa` quando o cliente dá nota baixa
--   lista   Admin → Atendimento → CSAT, "Notas baixas" (`carbo_atend_csat_detratores`)
--   trato   a tratar → em contato → encerrado com DESFECHO
--           (`carbo_atend_csat_tratar`), com histórico append-only
--
--   carbo_atend_csat_config.detrator_ate   nota até a qual é "baixa" (padrão 2,
--                                          a mesma régua de "insatisfeitos")
--   carbo_atend_csat_trato / _trato_hist    o estado e a história (só funções escrevem)
--
-- ⚠️ "A tratar" é a AUSÊNCIA de linha em `carbo_atend_csat_trato` — a nota não
--    precisa de nada para entrar na fila.
-- ⚠️ O aviso sai na TRANSIÇÃO para nota baixa (o cliente pode tocar outra
--    nota): 4 → 2 avisa; 2 → 1 não avisa de novo; 2 → 5 não desfaz o trato.
-- ⚠️ Gatilho nunca derruba a gravação da nota (erro = WARNING).
-- ⚠️ Mudar a situação exige a que a tela MOSTRAVA (`p_esperado`): duas pessoas
--    tratando a mesma nota não se atropelam.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.carbo_atend_csat_config
  add column if not exists detrator_ate int not null default 2;
do $c$ begin
  alter table public.carbo_atend_csat_config
    add constraint carbo_atend_csat_config_detrator_ate_chk check (detrator_ate between 1 and 4);
exception when duplicate_object then null; end $c$;

create table if not exists public.carbo_atend_csat_trato (
  csat_id          uuid primary key references public.carbo_atend_csat(id) on delete cascade,
  status           text not null check (status in ('em_contato', 'encerrado')),
  desfecho         text check (desfecho in ('recuperado', 'sem_retorno', 'nao_procede', 'virou_caso')),
  obs              text check (char_length(obs) <= 2000),
  responsavel      uuid,
  responsavel_nome text,
  atualizado_em    timestamptz not null default now(),
  atualizado_por   uuid,
  check ((status = 'encerrado') = (desfecho is not null))
);
create table if not exists public.carbo_atend_csat_trato_hist (
  id        bigserial primary key,
  csat_id   uuid not null references public.carbo_atend_csat(id) on delete cascade,
  em        timestamptz not null default now(),
  por       uuid,
  por_nome  text,
  acao      text not null check (acao in ('em_contato', 'encerrou', 'reabriu', 'anotou')),
  desfecho  text,
  obs       text
);
create index if not exists carbo_atend_csat_trato_hist_csat on public.carbo_atend_csat_trato_hist (csat_id, em);
create index if not exists carbo_atend_csat_nota_baixa on public.carbo_atend_csat (respondido_em desc) where nota <= 4;

do $rls$
declare t text;
begin
  foreach t in array array['carbo_atend_csat_trato', 'carbo_atend_csat_trato_hist'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $rls$;

-- Quem trata: a gestão da célula (Admin) ou o gestor do Atendimento.
create or replace function public.carbo_atend_csat_trato_pode()
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.carbo_atend_gestao_pode(), false) or coalesce(public.carbo_atendimento_gestor(), false);
$$;
revoke execute on function public.carbo_atend_csat_trato_pode() from anon, public;
grant execute on function public.carbo_atend_csat_trato_pode() to authenticated, service_role;

-- ── O aviso ─────────────────────────────────────────────────────────────────
create or replace function public.carbo_atend_csat_nota_baixa_avisar()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_lim     int;
  v_cliente text;
  v_numero  text;
begin
  begin
    select coalesce(detrator_ate, 2) into v_lim from public.carbo_atend_csat_config where id;
    v_lim := coalesce(v_lim, 2);
    if new.nota is null or new.nota > v_lim then return new; end if;
    if old.nota is not null and old.nota <= v_lim then return new; end if;

    select ct.nome into v_cliente from public.carbo_wa_contatos ct
     where ct.numero_id = new.numero_id and ct.wa_id = new.wa_id;
    select n.rotulo into v_numero from public.carbo_wa_numeros n where n.phone_number_id = new.numero_id;

    insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
    select d.user_id, 'atend_csat_nota_baixa',
           '⭐ Nota ' || new.nota || ' no CSAT · ' || coalesce(v_cliente, '+' || new.wa_id),
           concat_ws(' · ', coalesce((select full_name from public.profiles where id = new.atendente), new.atendente_nome), v_numero),
           'atend_csat', new.id::text, false
      from public.carbo_atend_alerta_destinatarios() d;
  exception when others then
    raise warning 'aviso de nota baixa do CSAT % não gravado: %', new.id, sqlerrm;
  end;
  return new;
end $$;
revoke execute on function public.carbo_atend_csat_nota_baixa_avisar() from anon, public, authenticated;

drop trigger if exists trg_atend_csat_nota_baixa on public.carbo_atend_csat;
create trigger trg_atend_csat_nota_baixa
  after update of nota on public.carbo_atend_csat
  for each row when (new.nota is distinct from old.nota)
  execute function public.carbo_atend_csat_nota_baixa_avisar();

-- ── A lista ─────────────────────────────────────────────────────────────────
-- p_status: abertos (a tratar + em contato) · a_tratar · em_contato · encerrados · todos
create or replace function public.carbo_atend_csat_detratores(
  p_status text default 'abertos', p_pagina int default 1, p_por_pagina int default 30, p_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_lim int;
  v_pp  int := least(greatest(coalesce(p_por_pagina, 30), 5), 100);
  v_pg  int := greatest(coalesce(p_pagina, 1), 1);
begin
  if not public.carbo_atend_csat_trato_pode() then
    raise exception 'Só a gestão do atendimento trata nota baixa.' using errcode = '42501';
  end if;
  select coalesce(detrator_ate, 2) into v_lim from public.carbo_atend_csat_config where id;
  v_lim := coalesce(v_lim, 2);

  return (
    with base as (
      select c.id, c.numero_id, c.wa_id, c.nota, c.respondido_em, c.resolvido_em, c.atendente,
             coalesce(pa.full_name, c.atendente_nome) as atendente_nome,
             ct.nome as cliente, n.rotulo as numero,
             coalesce(t.status, 'a_tratar') as situacao, t.desfecho, t.obs,
             t.responsavel, t.responsavel_nome, t.atualizado_em
        from public.carbo_atend_csat c
        left join public.carbo_atend_csat_trato t on t.csat_id = c.id
        left join public.profiles pa on pa.id = c.atendente
        left join public.carbo_wa_contatos ct on ct.numero_id = c.numero_id and ct.wa_id = c.wa_id
        left join public.carbo_wa_numeros n on n.phone_number_id = c.numero_id
       where c.status = 'respondido' and c.nota <= v_lim
    ), filtro as (
      select b.* from base b
       where case when p_id is not null then b.id = p_id
                  else case coalesce(p_status, 'abertos')
                         when 'abertos'    then b.situacao in ('a_tratar', 'em_contato')
                         when 'a_tratar'   then b.situacao = 'a_tratar'
                         when 'em_contato' then b.situacao = 'em_contato'
                         when 'encerrados' then b.situacao = 'encerrado'
                         else true end end
    )
    select jsonb_build_object(
      'limite', v_lim,
      'contagens', jsonb_build_object(
         'a_tratar',   (select count(*) from base where situacao = 'a_tratar'),
         'em_contato', (select count(*) from base where situacao = 'em_contato'),
         'encerrados', (select count(*) from base where situacao = 'encerrado')),
      'total', (select count(*) from filtro),
      'pagina', v_pg, 'por_pagina', v_pp,
      'itens', coalesce((select jsonb_agg(to_jsonb(x) order by x.ordem_situacao, x.respondido_em desc) from (
          select f.*, case f.situacao when 'a_tratar' then 0 when 'em_contato' then 1 else 2 end as ordem_situacao,
                 case when p_id is not null then coalesce((
                   select jsonb_agg(jsonb_build_object('em', h.em, 'por_nome', h.por_nome, 'acao', h.acao,
                                                       'desfecho', h.desfecho, 'obs', h.obs) order by h.em)
                     from public.carbo_atend_csat_trato_hist h where h.csat_id = f.id), '[]'::jsonb) end as historico
            from filtro f
           order by case f.situacao when 'a_tratar' then 0 when 'em_contato' then 1 else 2 end, f.respondido_em desc, f.id
           limit v_pp offset (v_pg - 1) * v_pp) x), '[]'::jsonb)
    ));
end $$;
revoke execute on function public.carbo_atend_csat_detratores(text, int, int, uuid) from anon, public;
grant execute on function public.carbo_atend_csat_detratores(text, int, int, uuid) to authenticated;

-- ── O trato ─────────────────────────────────────────────────────────────────
-- p_acao: em_contato · encerrar (com desfecho) · reabrir · anotar
-- p_esperado: a situação que a tela mostrava (a_tratar · em_contato · encerrado)
create or replace function public.carbo_atend_csat_tratar(
  p_id uuid, p_acao text, p_desfecho text default null, p_obs text default null, p_esperado text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lim   int;
  v_nota  int;
  v_atual text;
  v_eu    uuid := auth.uid();
  v_nome  text;
  v_obs   text := nullif(btrim(coalesce(p_obs, '')), '');
begin
  if not public.carbo_atend_csat_trato_pode() then
    raise exception 'Só a gestão do atendimento trata nota baixa.' using errcode = '42501';
  end if;
  if p_acao not in ('em_contato', 'encerrar', 'reabrir', 'anotar') then
    raise exception 'Ação inválida.';
  end if;
  if char_length(coalesce(v_obs, '')) > 2000 then
    raise exception 'A observação passa de 2.000 caracteres.';
  end if;

  select coalesce(detrator_ate, 2) into v_lim from public.carbo_atend_csat_config where id;
  select c.nota into v_nota from public.carbo_atend_csat c
   where c.id = p_id and c.status = 'respondido' for update;
  if v_nota is null or v_nota > coalesce(v_lim, 2) then
    raise exception 'Esta avaliação não é uma nota baixa.';
  end if;

  select coalesce((select t.status from public.carbo_atend_csat_trato t where t.csat_id = p_id), 'a_tratar') into v_atual;
  if p_esperado is not null and p_esperado <> v_atual then
    raise exception 'mudou: outra pessoa mexeu nesta nota agora há pouco. Atualize a tela.' using errcode = 'P0001';
  end if;
  select full_name into v_nome from public.profiles where id = v_eu;

  if p_acao = 'em_contato' then
    if v_atual <> 'a_tratar' then raise exception 'Esta nota já está %.', replace(v_atual, '_', ' '); end if;
    insert into public.carbo_atend_csat_trato (csat_id, status, obs, responsavel, responsavel_nome, atualizado_em, atualizado_por)
    values (p_id, 'em_contato', v_obs, v_eu, v_nome, now(), v_eu);
  elsif p_acao = 'encerrar' then
    if v_atual = 'encerrado' then raise exception 'Esta nota já está encerrada.'; end if;
    if p_desfecho not in ('recuperado', 'sem_retorno', 'nao_procede', 'virou_caso') then
      raise exception 'Escolha como terminou.';
    end if;
    if p_desfecho = 'nao_procede' and v_obs is null then
      raise exception 'Diga por que a nota não procede.';
    end if;
    insert into public.carbo_atend_csat_trato (csat_id, status, desfecho, obs, responsavel, responsavel_nome, atualizado_em, atualizado_por)
    values (p_id, 'encerrado', p_desfecho, v_obs, v_eu, v_nome, now(), v_eu)
    on conflict (csat_id) do update
      set status = 'encerrado', desfecho = excluded.desfecho,
          obs = coalesce(excluded.obs, carbo_atend_csat_trato.obs),
          responsavel = coalesce(carbo_atend_csat_trato.responsavel, excluded.responsavel),
          responsavel_nome = coalesce(carbo_atend_csat_trato.responsavel_nome, excluded.responsavel_nome),
          atualizado_em = now(), atualizado_por = v_eu;
  elsif p_acao = 'reabrir' then
    if v_atual <> 'encerrado' then raise exception 'Só nota encerrada se reabre.'; end if;
    update public.carbo_atend_csat_trato
       set status = 'em_contato', desfecho = null, atualizado_em = now(), atualizado_por = v_eu
     where csat_id = p_id;
  else -- anotar
    if v_obs is null then raise exception 'Escreva a anotação.'; end if;
    insert into public.carbo_atend_csat_trato (csat_id, status, obs, responsavel, responsavel_nome, atualizado_em, atualizado_por)
    values (p_id, 'em_contato', v_obs, v_eu, v_nome, now(), v_eu)
    on conflict (csat_id) do update
      set obs = excluded.obs, atualizado_em = now(), atualizado_por = v_eu;
  end if;

  insert into public.carbo_atend_csat_trato_hist (csat_id, por, por_nome, acao, desfecho, obs)
  values (p_id, v_eu, v_nome,
          case p_acao when 'encerrar' then 'encerrou' when 'reabrir' then 'reabriu' when 'anotar' then 'anotou' else 'em_contato' end,
          case when p_acao = 'encerrar' then p_desfecho end, v_obs);

  return jsonb_build_object('ok', true,
    'situacao', coalesce((select t.status from public.carbo_atend_csat_trato t where t.csat_id = p_id), 'a_tratar'));
end $$;
revoke execute on function public.carbo_atend_csat_tratar(uuid, text, text, text, text) from anon, public;
grant execute on function public.carbo_atend_csat_tratar(uuid, text, text, text, text) to authenticated;

-- ── O tipo do aviso (o porteiro das notificações) ──────────────────────────
do $n$
begin
  insert into public.carbo_notif_tipos (tipo, referencia, aba, rotulo, descricao) values
    ('atend_csat_nota_baixa', '', 'pessoal', 'Atendimento: nota baixa no CSAT',
     'Um cliente deu nota baixa na pesquisa de satisfação do atendimento.')
  on conflict (tipo, referencia) do nothing;
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261243000000', 'carbo_notif_tipos', false, sqlerrm);
end $n$;

insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
values ('20261243000000', 'nota baixa do CSAT', true, 'tabelas, gatilho e funções criados');

notify pgrst, 'reload schema';
