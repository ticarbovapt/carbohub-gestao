-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — Etapa 1: a EQUIPE (30/11/2026)
-- Plano vivo: docs/atendimento-celula/PLANO.md
--
-- Admin → Atendimento → Equipe: quem é da célula, em quais FILAS atende,
-- papel, limite de conversas abertas, pausa manual e AUSÊNCIAS com período.
-- É a base da distribuição automática (Etapa 2), da monitoria (Etapa 3) e do
-- painel da célula (Etapa 4).
--
-- ⚠️ ADITIVA: nenhuma tabela, função ou tela existente muda.
-- ⚠️ Gestão é do ADMIN (`carbo_admin`): toda função da tela se guarda e
--    RECUSA falando (42501) — nunca devolve vazio.
-- ⚠️ Tabelas com RLS ligada e SEM policy: só as funções leem/escrevem.
-- ⚠️ Pronta para escalar: a lista é paginada no banco e devolve `jsonb`
--    (o teto de 1.000 do PostgREST vale para `setof`); filas são CADASTRO.
-- ⚠️ `distribuicao_ativa` nasce FALSE e nada a lê ainda (é da Etapa 2).
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Quem pode gerir a célula ────────────────────────────────────────────────
create or replace function public.carbo_atend_gestao_pode()
returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.carbo_tem_app(array['carbo_admin']);
$$;
grant execute on function public.carbo_atend_gestao_pode() to authenticated, service_role;
revoke execute on function public.carbo_atend_gestao_pode() from anon, public;

create or replace function public.carbo_atend_exige_gestao()
returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.carbo_atend_gestao_pode(), false) then
    raise exception 'Sem permissão: a gestão da célula de atendimento é do Admin.'
      using errcode = '42501';
  end if;
end $$;
revoke execute on function public.carbo_atend_exige_gestao() from anon, public, authenticated;

-- ── As FILAS (cadastro) ─────────────────────────────────────────────────────
-- Fila = de onde vem o trabalho. Fila nova (ml_full, shopee) é um INSERT.
create table if not exists public.carbo_atend_filas (
  codigo             text primary key check (codigo ~ '^[a-z0-9_]{2,40}$'),
  rotulo             text not null,
  tipo               text not null check (tipo in ('whatsapp','posvenda','marketplace')),
  numero_id          text references public.carbo_wa_numeros(phone_number_id) on delete set null,
  ativa              boolean not null default true,
  -- ⚠️ Nasce FALSE. Só a Etapa 2 (distribuição) lê isto.
  distribuicao_ativa boolean not null default false,
  ordem              int not null default 100,
  criada_em          timestamptz not null default now()
);
alter table public.carbo_atend_filas enable row level security;
revoke all on public.carbo_atend_filas from anon, authenticated;

insert into public.carbo_atend_filas (codigo, rotulo, tipo, numero_id, ordem)
values ('sac', 'WhatsApp · CarboZé SAC', 'whatsapp',
        (select phone_number_id from public.carbo_wa_numeros where phone_number_id = '1347087218483622'),
        10),
       ('posvenda', 'Casos de pós-venda', 'posvenda', null, 20)
on conflict (codigo) do nothing;

-- ── Os MEMBROS ──────────────────────────────────────────────────────────────
-- ⚠️ Sair da equipe é `ativo = false`, nunca DELETE: métricas e monitoria
-- antigas apontam para a pessoa.
create table if not exists public.carbo_atend_membros (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  papel          text not null default 'atendente' check (papel in ('atendente','lider')),
  ativo          boolean not null default true,
  -- Pausa manual ("saiu mais cedo"). Ausência com período é outra tabela.
  pausado        boolean not null default false,
  pausado_desde  timestamptz,
  -- Máximo de conversas/casos abertos ao mesmo tempo (nulo = sem limite).
  capacidade     int check (capacidade is null or capacidade between 1 and 1000),
  entrou_em      timestamptz not null default now(),
  saiu_em        timestamptz,
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid
);
alter table public.carbo_atend_membros enable row level security;
revoke all on public.carbo_atend_membros from anon, authenticated;
create index if not exists carbo_atend_membros_ativo on public.carbo_atend_membros (ativo, papel);

create table if not exists public.carbo_atend_membro_filas (
  user_id uuid not null references public.carbo_atend_membros(user_id) on delete cascade,
  fila    text not null references public.carbo_atend_filas(codigo) on update cascade,
  primary key (user_id, fila)
);
alter table public.carbo_atend_membro_filas enable row level security;
revoke all on public.carbo_atend_membro_filas from anon, authenticated;
create index if not exists carbo_atend_membro_filas_fila on public.carbo_atend_membro_filas (fila, user_id);

-- ── As AUSÊNCIAS ────────────────────────────────────────────────────────────
-- Dia de Brasília, de/até inclusivos. Cancelar MARCA, nunca apaga.
create table if not exists public.carbo_atend_ausencias (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.carbo_atend_membros(user_id) on delete cascade,
  motivo        text not null check (motivo in ('folga','ferias','atestado','outro')),
  de            date not null,
  ate           date not null,
  observacao    text check (observacao is null or length(observacao) <= 500),
  criada_em     timestamptz not null default now(),
  criada_por    uuid,
  cancelada_em  timestamptz,
  cancelada_por uuid,
  check (ate >= de and ate - de <= 366)
);
alter table public.carbo_atend_ausencias enable row level security;
revoke all on public.carbo_atend_ausencias from anon, authenticated;
create index if not exists carbo_atend_ausencias_vigentes
  on public.carbo_atend_ausencias (user_id, ate) where cancelada_em is null;

-- ── O HISTÓRICO (append-only) ───────────────────────────────────────────────
create table if not exists public.carbo_atend_equipe_hist (
  id      bigserial primary key,
  em      timestamptz not null default now(),
  por     uuid,
  alvo    uuid not null,
  acao    text not null,
  detalhe jsonb
);
alter table public.carbo_atend_equipe_hist enable row level security;
revoke all on public.carbo_atend_equipe_hist from anon, authenticated;
create index if not exists carbo_atend_equipe_hist_alvo on public.carbo_atend_equipe_hist (alvo, em desc, id desc);

-- ── A regra ÚNICA de "pode receber trabalho agora" ──────────────────────────
-- Usada pela distribuição (Etapa 2) e pela tela. Mudou a regra, muda aqui.
create or replace function public.carbo_atend_hoje()
returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;
revoke execute on function public.carbo_atend_hoje() from anon, public;
grant execute on function public.carbo_atend_hoje() to authenticated, service_role;

create or replace function public.carbo_atend_disponivel(p_user uuid, p_quando timestamptz default now())
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.carbo_atend_membros m
     where m.user_id = p_user and m.ativo and not m.pausado
       and not exists (
         select 1 from public.carbo_atend_ausencias a
          where a.user_id = m.user_id and a.cancelada_em is null
            and (p_quando at time zone 'America/Sao_Paulo')::date between a.de and a.ate));
$$;
revoke execute on function public.carbo_atend_disponivel(uuid, timestamptz) from anon, public, authenticated;
grant execute on function public.carbo_atend_disponivel(uuid, timestamptz) to service_role;

-- Tem o app Atendimento? (sem ele a pessoa não consegue trabalhar a fila)
create or replace function public.carbo_atend_tem_app(p_user uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles pr
                  where pr.id = p_user
                    and coalesce(pr.status,'') not in ('deleted','rejected')
                    and coalesce(pr.allowed_interfaces,'{}') && array['carbo_atendimento'])
      or public.has_role(p_user, 'admin'::app_role);
$$;
revoke execute on function public.carbo_atend_tem_app(uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_tem_app(uuid) to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
-- As funções da TELA (Admin)
-- ═══════════════════════════════════════════════════════════════════════════

-- A lista, paginada no banco, com as contagens de cada situação.
-- situação: 'ativos' (padrão) | 'disponivel' | 'pausado' | 'ausente' | 'fora'
create or replace function public.carbo_atend_equipe(
  p_busca      text default null,
  p_fila       text default null,
  p_situacao   text default 'ativos',
  p_pagina     int  default 1,
  p_por_pagina int  default 50)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_hoje  date := public.carbo_atend_hoje();
  v_busca text := nullif(public.carbo_nome_chave(p_busca), '');
  v_por   int  := least(greatest(coalesce(p_por_pagina, 50), 1), 200);
  v_pag   int  := greatest(coalesce(p_pagina, 1), 1);
  v_res   jsonb;
begin
  perform public.carbo_atend_exige_gestao();

  -- ⚠️ A situação ESPELHA `carbo_atend_disponivel` (ativo, pausa, ausência
  -- de hoje). Mudou uma, mude a outra.
  with base as (
    select m.*, pr.full_name, pr.avatar_url,
           (select jsonb_build_object('id', a.id, 'motivo', a.motivo, 'de', a.de, 'ate', a.ate,
                                      'observacao', a.observacao)
              from public.carbo_atend_ausencias a
             where a.user_id = m.user_id and a.cancelada_em is null and v_hoje between a.de and a.ate
             order by a.ate desc limit 1) as ausencia_atual,
           array(select mf.fila from public.carbo_atend_membro_filas mf
                  where mf.user_id = m.user_id order by mf.fila) as filas
      from public.carbo_atend_membros m
      left join public.profiles pr on pr.id = m.user_id
  ), com_sit as (
    select b.*,
           case when not b.ativo then 'fora'
                when b.ausencia_atual is not null then 'ausente'
                when b.pausado then 'pausado'
                else 'disponivel' end as situacao
      from base b
  ), filtrado_sem_sit as (
    select * from com_sit c
     where (v_busca is null or public.carbo_nome_chave(c.full_name) like '%' || v_busca || '%')
       and (p_fila is null or p_fila = any(c.filas))
  ), filtrado as (
    select * from filtrado_sem_sit f
     where case coalesce(p_situacao, 'ativos')
             when 'ativos' then f.situacao <> 'fora'
             else f.situacao = p_situacao end
  ), pagina as (
    select * from filtrado
     order by (situacao = 'fora'), (papel <> 'lider'), public.carbo_nome_chave(full_name), user_id
     limit v_por offset (v_pag - 1) * v_por
  )
  select jsonb_build_object(
    'hoje', v_hoje,
    'pagina', v_pag,
    'por_pagina', v_por,
    'total', (select count(*) from filtrado),
    'contagens', (select jsonb_build_object(
        'ativos',     count(*) filter (where situacao <> 'fora'),
        'disponivel', count(*) filter (where situacao = 'disponivel'),
        'pausado',    count(*) filter (where situacao = 'pausado'),
        'ausente',    count(*) filter (where situacao = 'ausente'),
        'fora',       count(*) filter (where situacao = 'fora'))
       from filtrado_sem_sit),
    'filas', (select coalesce(jsonb_agg(jsonb_build_object(
        'codigo', f.codigo, 'rotulo', f.rotulo, 'tipo', f.tipo, 'numero_id', f.numero_id,
        'ativa', f.ativa, 'distribuicao_ativa', f.distribuicao_ativa,
        -- ⚠️ A mesma situação da lista (com_sit), nunca recalculada por linha.
        'membros', (select count(*) from public.carbo_atend_membro_filas mf
                      join com_sit c on c.user_id = mf.user_id and c.situacao <> 'fora'
                     where mf.fila = f.codigo),
        'disponiveis', (select count(*) from public.carbo_atend_membro_filas mf
                          join com_sit c on c.user_id = mf.user_id and c.situacao = 'disponivel'
                         where mf.fila = f.codigo))
        order by f.ordem, f.codigo), '[]'::jsonb)
       from public.carbo_atend_filas f),
    'linhas', (select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', p.user_id,
        'nome', coalesce(nullif(btrim(p.full_name), ''), 'Sem nome'),
        'avatar_url', p.avatar_url,
        'papel', p.papel,
        'ativo', p.ativo,
        'pausado', p.pausado,
        'pausado_desde', p.pausado_desde,
        'capacidade', p.capacidade,
        'filas', to_jsonb(p.filas),
        'situacao', p.situacao,
        'ausencia_atual', p.ausencia_atual,
        'proximas_ausencias', (select coalesce(jsonb_agg(jsonb_build_object(
              'id', a.id, 'motivo', a.motivo, 'de', a.de, 'ate', a.ate, 'observacao', a.observacao)
              order by a.de), '[]'::jsonb)
            from (select * from public.carbo_atend_ausencias a
                   where a.user_id = p.user_id and a.cancelada_em is null and a.de > v_hoje
                   order by a.de limit 5) a),
        'tem_app', public.carbo_atend_tem_app(p.user_id),
        'entrou_em', p.entrou_em,
        'saiu_em', p.saiu_em)
        order by (p.situacao = 'fora'), (p.papel <> 'lider'), public.carbo_nome_chave(p.full_name), p.user_id),
        '[]'::jsonb)
       from pagina p)
  ) into v_res;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_equipe(text, text, text, int, int) from anon, public;
grant execute on function public.carbo_atend_equipe(text, text, text, int, int) to authenticated, service_role;

-- Quem pode entrar na equipe: tem o app Atendimento. Busca por nome (até 20).
create or replace function public.carbo_atend_candidatos(p_busca text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_busca text := nullif(public.carbo_nome_chave(p_busca), '');
  v_res   jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', x.id, 'nome', x.nome, 'avatar_url', x.avatar_url,
           'saiu_da_equipe', x.saiu) order by x.chave, x.id), '[]'::jsonb)
    into v_res
    from (select pr.id, coalesce(nullif(btrim(pr.full_name), ''), 'Sem nome') as nome,
                 pr.avatar_url, public.carbo_nome_chave(pr.full_name) as chave,
                 (m.user_id is not null) as saiu
            from public.profiles pr
            left join public.carbo_atend_membros m on m.user_id = pr.id
           where coalesce(pr.status,'') not in ('deleted','rejected')
             and coalesce(pr.allowed_interfaces,'{}') && array['carbo_atendimento']
             and (m.user_id is null or not m.ativo)
             and (v_busca is null or public.carbo_nome_chave(pr.full_name) like '%' || v_busca || '%')
           order by public.carbo_nome_chave(pr.full_name), pr.id
           limit 20) x;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_candidatos(text) from anon, public;
grant execute on function public.carbo_atend_candidatos(text) to authenticated, service_role;

-- Entra na equipe (ou volta) / edita papel, filas e capacidade.
create or replace function public.carbo_atend_membro_salvar(
  p_user       uuid,
  p_papel      text,
  p_filas      text[],
  p_capacidade int default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_antes jsonb;
  v_novo  boolean;
  v_filas text[] := coalesce(p_filas, '{}');
begin
  perform public.carbo_atend_exige_gestao();
  if p_user is null then raise exception 'Escolha a pessoa.' using errcode = '22023'; end if;
  if p_papel not in ('atendente','lider') then raise exception 'Papel inválido.' using errcode = '22023'; end if;
  if p_capacidade is not null and (p_capacidade < 1 or p_capacidade > 1000) then
    raise exception 'O limite de abertos vai de 1 a 1000 (vazio = sem limite).' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_filas) f where not exists (select 1 from public.carbo_atend_filas q where q.codigo = f)) then
    raise exception 'Fila desconhecida.' using errcode = '22023';
  end if;

  select to_jsonb(m) || jsonb_build_object('filas',
           (select coalesce(jsonb_agg(mf.fila order by mf.fila), '[]'::jsonb)
              from public.carbo_atend_membro_filas mf where mf.user_id = m.user_id))
    into v_antes from public.carbo_atend_membros m where m.user_id = p_user;
  v_novo := v_antes is null or not (v_antes ->> 'ativo')::boolean;

  if v_novo and not public.carbo_atend_tem_app(p_user) then
    raise exception 'Esta pessoa não tem o app Atendimento. Libere em TI → Usuários antes.'
      using errcode = '22023';
  end if;

  insert into public.carbo_atend_membros as m
    (user_id, papel, capacidade, ativo, entrou_em, saiu_em, atualizado_em, atualizado_por)
  values (p_user, p_papel, p_capacidade, true, now(), null, now(), auth.uid())
  on conflict (user_id) do update set
    papel = excluded.papel,
    capacidade = excluded.capacidade,
    ativo = true,
    entrou_em = case when m.ativo then m.entrou_em else now() end,
    saiu_em = null,
    atualizado_em = now(),
    atualizado_por = auth.uid();

  delete from public.carbo_atend_membro_filas where user_id = p_user and fila <> all(v_filas);
  insert into public.carbo_atend_membro_filas (user_id, fila)
  select p_user, f from unnest(v_filas) f
  on conflict do nothing;

  insert into public.carbo_atend_equipe_hist (por, alvo, acao, detalhe)
  values (auth.uid(), p_user, case when v_antes is null then 'entrou'
                                    when v_novo then 'voltou' else 'editado' end,
          jsonb_build_object('antes', v_antes,
                             'depois', jsonb_build_object('papel', p_papel, 'capacidade', p_capacidade,
                                                          'filas', to_jsonb(v_filas))));
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_atend_membro_salvar(uuid, text, text[], int) from anon, public;
grant execute on function public.carbo_atend_membro_salvar(uuid, text, text[], int) to authenticated, service_role;

create or replace function public.carbo_atend_membro_pausar(p_user uuid, p_pausar boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_n int;
begin
  perform public.carbo_atend_exige_gestao();
  update public.carbo_atend_membros
     set pausado = p_pausar,
         pausado_desde = case when p_pausar then now() else null end,
         atualizado_em = now(), atualizado_por = auth.uid()
   where user_id = p_user and ativo and pausado is distinct from p_pausar;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into public.carbo_atend_equipe_hist (por, alvo, acao)
    values (auth.uid(), p_user, case when p_pausar then 'pausado' else 'retomado' end);
  end if;
  return jsonb_build_object('ok', true, 'mudou', v_n > 0);
end $$;
revoke execute on function public.carbo_atend_membro_pausar(uuid, boolean) from anon, public;
grant execute on function public.carbo_atend_membro_pausar(uuid, boolean) to authenticated, service_role;

-- Sai da equipe: `ativo = false`. Volta pelo salvar.
create or replace function public.carbo_atend_membro_remover(p_user uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_n int;
begin
  perform public.carbo_atend_exige_gestao();
  update public.carbo_atend_membros
     set ativo = false, pausado = false, pausado_desde = null, saiu_em = now(),
         atualizado_em = now(), atualizado_por = auth.uid()
   where user_id = p_user and ativo;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into public.carbo_atend_equipe_hist (por, alvo, acao) values (auth.uid(), p_user, 'saiu');
  end if;
  return jsonb_build_object('ok', true, 'mudou', v_n > 0);
end $$;
revoke execute on function public.carbo_atend_membro_remover(uuid) from anon, public;
grant execute on function public.carbo_atend_membro_remover(uuid) to authenticated, service_role;

create or replace function public.carbo_atend_ausencia_registrar(
  p_user uuid, p_motivo text, p_de date, p_ate date, p_observacao text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public.carbo_atend_exige_gestao();
  if not exists (select 1 from public.carbo_atend_membros where user_id = p_user and ativo) then
    raise exception 'Esta pessoa não está na equipe.' using errcode = '22023';
  end if;
  if p_motivo not in ('folga','ferias','atestado','outro') then
    raise exception 'Motivo inválido.' using errcode = '22023';
  end if;
  if p_de is null or p_ate is null or p_ate < p_de then
    raise exception 'O fim não pode ser antes do início.' using errcode = '22023';
  end if;
  if p_ate - p_de > 366 then
    raise exception 'Período maior que um ano.' using errcode = '22023';
  end if;
  if exists (select 1 from public.carbo_atend_ausencias a
              where a.user_id = p_user and a.cancelada_em is null
                and a.de <= p_ate and a.ate >= p_de) then
    raise exception 'Já existe ausência registrada nesse período.' using errcode = '23P01';
  end if;
  insert into public.carbo_atend_ausencias (user_id, motivo, de, ate, observacao, criada_por)
  values (p_user, p_motivo, p_de, p_ate, nullif(btrim(left(p_observacao, 500)), ''), auth.uid())
  returning id into v_id;
  insert into public.carbo_atend_equipe_hist (por, alvo, acao, detalhe)
  values (auth.uid(), p_user, 'ausencia',
          jsonb_build_object('id', v_id, 'motivo', p_motivo, 'de', p_de, 'ate', p_ate));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke execute on function public.carbo_atend_ausencia_registrar(uuid, text, date, date, text) from anon, public;
grant execute on function public.carbo_atend_ausencia_registrar(uuid, text, date, date, text) to authenticated, service_role;

create or replace function public.carbo_atend_ausencia_cancelar(p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_user uuid;
begin
  perform public.carbo_atend_exige_gestao();
  update public.carbo_atend_ausencias
     set cancelada_em = now(), cancelada_por = auth.uid()
   where id = p_id and cancelada_em is null
  returning user_id into v_user;
  if v_user is not null then
    insert into public.carbo_atend_equipe_hist (por, alvo, acao, detalhe)
    values (auth.uid(), v_user, 'ausencia_cancelada', jsonb_build_object('id', p_id));
  end if;
  return jsonb_build_object('ok', true, 'mudou', v_user is not null);
end $$;
revoke execute on function public.carbo_atend_ausencia_cancelar(uuid) from anon, public;
grant execute on function public.carbo_atend_ausencia_cancelar(uuid) to authenticated, service_role;

-- O histórico de UMA pessoa, em páginas (cursor pelo id).
create or replace function public.carbo_atend_membro_hist(p_user uuid, p_antes bigint default null, p_limite int default 30)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_res jsonb; v_lim int := least(greatest(coalesce(p_limite, 30), 1), 100);
begin
  perform public.carbo_atend_exige_gestao();
  select jsonb_build_object(
    'linhas', coalesce(jsonb_agg(jsonb_build_object(
        'id', h.id, 'em', h.em, 'acao', h.acao, 'detalhe', h.detalhe,
        'por_nome', (select nullif(btrim(pr.full_name), '') from public.profiles pr where pr.id = h.por))
        order by h.id desc), '[]'::jsonb),
    'proximo', case when count(*) = v_lim then min(h.id) end)
    into v_res
    from (select * from public.carbo_atend_equipe_hist
           where alvo = p_user and (p_antes is null or id < p_antes)
           order by id desc limit v_lim) h;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_membro_hist(uuid, bigint, int) from anon, public;
grant execute on function public.carbo_atend_membro_hist(uuid, bigint, int) to authenticated, service_role;

-- Ausências de uma pessoa (atuais, futuras e as 20 últimas passadas).
create or replace function public.carbo_atend_membro_ausencias(p_user uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_hoje date := public.carbo_atend_hoje(); v_res jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  select jsonb_build_object(
    'vigentes', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id, 'motivo', a.motivo, 'de', a.de, 'ate', a.ate, 'observacao', a.observacao)
        order by a.de), '[]'::jsonb)
       from public.carbo_atend_ausencias a
      where a.user_id = p_user and a.cancelada_em is null and a.ate >= v_hoje),
    'passadas', (select coalesce(jsonb_agg(x.j order by x.de desc), '[]'::jsonb)
       from (select a.de, jsonb_build_object('id', a.id, 'motivo', a.motivo, 'de', a.de, 'ate', a.ate,
                                             'observacao', a.observacao) as j
               from public.carbo_atend_ausencias a
              where a.user_id = p_user and a.cancelada_em is null and a.ate < v_hoje
              order by a.de desc limit 20) x))
    into v_res;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_membro_ausencias(uuid) from anon, public;
grant execute on function public.carbo_atend_membro_ausencias(uuid) to authenticated, service_role;

-- O líder (quem roda a migração não tem usuário): ninguém entra sozinho.
-- A equipe é montada pela tela.
