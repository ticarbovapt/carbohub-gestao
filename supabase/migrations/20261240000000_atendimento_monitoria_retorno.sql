-- ═══════════════════════════════════════════════════════════════════════════
-- Monitoria: o RETORNO ao atendente (01/12/2026). Plano: docs/atendimento-celula/PLANO.md
-- (Etapa 8, item 5).
--
--   1. AVISO: a avaliação pronta (ou revista) chega no sininho de quem foi
--      avaliado (`atend_monitoria`) e abre Atendimento → Minhas monitorias.
--   2. CONTESTAR: o atendente discorda com um motivo
--      (`carbo_atend_monit_contestar`). Conta como ciência. Os gestores
--      (os mesmos dos alertas) e quem avaliou recebem `atend_monit_contestada`,
--      que abre a monitoria no Admin.
--   3. RESPONDER: o gestor MANTÉM a nota (com resposta) ou REVISA — revisar é
--      salvar uma nova avaliação e então fechar a contestação
--      (`carbo_atend_monit_contestacao_responder`). Quem contestou recebe
--      `atend_monit_contestacao_respondida`.
--
-- ⚠️ Uma contestação aberta por monitoria (índice único parcial), e uma por
--    VERSÃO da avaliação: depois de respondida, só volta a contestar se a nota
--    foi revista depois disso.
-- ⚠️ O histórico fica em tabela própria (nunca sobrescrito): a monitoria
--    revista guarda a contestação que a revisou.
-- ⚠️ Aditiva: as funções antigas só ganham campos novos (troca no texto vivo,
--    que NÃO aborta — o que não bater vai a carbo_migracao_log).
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create table if not exists public.carbo_atend_monit_contestacoes (
  id                  uuid primary key default gen_random_uuid(),
  monitoria_id        uuid not null references public.carbo_atend_monitorias(id) on delete cascade,
  user_id             uuid not null,                       -- quem contestou (o avaliado)
  motivo              text not null check (length(btrim(motivo)) between 5 and 2000),
  nota_antes          numeric(5,1),
  aberta_em           timestamptz not null default now(),
  desfecho            text check (desfecho in ('mantida', 'revisada')),
  resposta            text check (resposta is null or length(resposta) <= 2000),
  nota_depois         numeric(5,1),
  respondida_em       timestamptz,
  respondida_por      uuid,
  respondida_por_nome text,
  constraint carbo_atend_monit_contest_fecha check ((desfecho is null) = (respondida_em is null))
);
alter table public.carbo_atend_monit_contestacoes enable row level security;
revoke all on public.carbo_atend_monit_contestacoes from anon, authenticated;
create unique index if not exists carbo_atend_monit_contest_aberta
  on public.carbo_atend_monit_contestacoes (monitoria_id) where respondida_em is null;
create index if not exists carbo_atend_monit_contest_monit
  on public.carbo_atend_monit_contestacoes (monitoria_id, aberta_em desc);
create index if not exists carbo_atend_monit_contest_abertas
  on public.carbo_atend_monit_contestacoes (aberta_em) where respondida_em is null;

-- ── Leitura interna (as funções das telas chamam) ───────────────────────────
-- A nota em texto: 85 · 72,5 (o aviso do sininho).
create or replace function public.carbo_atend_monit_nota_txt(p numeric)
returns text
language sql immutable set search_path = public as $$
  select coalesce(replace(regexp_replace(to_char(p, 'FM990.0'), '\.0$', ''), '.', ','), '—');
$$;

-- A situação da ÚLTIMA contestação: aberta | mantida | revisada | nulo.
create or replace function public.carbo_atend_monit_contestacao_estado(p_monitoria uuid)
returns text
language sql stable security definer set search_path = public as $$
  select case when c.respondida_em is null then 'aberta' else c.desfecho end
    from public.carbo_atend_monit_contestacoes c
   where c.monitoria_id = p_monitoria
   order by c.aberta_em desc, c.id
   limit 1;
$$;
revoke execute on function public.carbo_atend_monit_contestacao_estado(uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_monit_contestacao_estado(uuid) to service_role;

create or replace function public.carbo_atend_monit_contestacoes_de(p_monitoria uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'motivo', c.motivo, 'nota_antes', c.nota_antes, 'aberta_em', c.aberta_em,
           'desfecho', c.desfecho, 'resposta', c.resposta, 'nota_depois', c.nota_depois,
           'respondida_em', c.respondida_em, 'respondida_por_nome', c.respondida_por_nome)
           order by c.aberta_em, c.id), '[]'::jsonb)
    from public.carbo_atend_monit_contestacoes c
   where c.monitoria_id = p_monitoria;
$$;
revoke execute on function public.carbo_atend_monit_contestacoes_de(uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_monit_contestacoes_de(uuid) to service_role;

-- Gestores que recebem o aviso de contestação: os dos alertas (gestor com o
-- app, fora da equipe de atendentes) + quem avaliou; nunca o próprio avaliado.
create or replace function public.carbo_atend_monit_quem_responde(p_monitoria uuid)
returns table (user_id uuid)
language sql stable security definer set search_path = public as $$
  select d.user_id from public.carbo_atend_alerta_destinatarios() d
  union
  select x.avaliador from public.carbo_atend_monitorias x
   where x.id = p_monitoria and x.avaliador is not null
  except
  select x.user_id from public.carbo_atend_monitorias x where x.id = p_monitoria;
$$;
revoke execute on function public.carbo_atend_monit_quem_responde(uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_monit_quem_responde(uuid) to service_role;

-- ── 1. O aviso da avaliação ─────────────────────────────────────────────────
-- Avaliada pela 1ª vez, ou revista. Com contestação aberta não avisa aqui:
-- quem avisa é a resposta da contestação. Erro aqui NUNCA desfaz a avaliação.
create or replace function public.carbo_atend_monit_avisa()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'avaliada'
     and (old.status is distinct from 'avaliada' or new.editada_em is distinct from old.editada_em)
     and not exists (select 1 from public.carbo_atend_monit_contestacoes c
                      where c.monitoria_id = new.id and c.respondida_em is null) then
    begin
      insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
      values (new.user_id, 'atend_monitoria',
              case when old.status = 'avaliada' then '📋 Monitoria revista · nota ' else '📋 Monitoria avaliada · nota ' end
                || public.carbo_atend_monit_nota_txt(new.nota)
                || case when new.falha_critica then ' · falha crítica' else '' end,
              coalesce(new.cliente, 'Cliente') || coalesce(' · ' || new.avaliador_nome, ''),
              'atend_monitoria', new.id::text, false);
    exception when others then
      raise warning 'aviso da monitoria % não gravado: %', new.id, sqlerrm;
    end;
  end if;
  return null;
end $$;
revoke execute on function public.carbo_atend_monit_avisa() from anon, public, authenticated;

drop trigger if exists trg_atend_monit_avisa on public.carbo_atend_monitorias;
create trigger trg_atend_monit_avisa
  after update of status, editada_em on public.carbo_atend_monitorias
  for each row execute function public.carbo_atend_monit_avisa();

-- ── 2. Contestar (o atendente) ──────────────────────────────────────────────
create or replace function public.carbo_atend_monit_contestar(p_id uuid, p_motivo text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  x        public.carbo_atend_monitorias%rowtype;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_ultima public.carbo_atend_monit_contestacoes%rowtype;
  v_id     uuid;
begin
  perform public.carbo_atend_exige_app();
  select * into x from public.carbo_atend_monitorias where id = p_id for update;
  if not found or x.user_id is distinct from auth.uid() then
    raise exception 'Monitoria não encontrada ou de outra pessoa.' using errcode = '42501';
  end if;
  if x.status <> 'avaliada' then
    raise exception 'Só dá para contestar uma monitoria avaliada.' using errcode = '22023';
  end if;
  if length(v_motivo) < 5 then
    raise exception 'Escreva o motivo da contestação.' using errcode = '22023';
  end if;

  select * into v_ultima from public.carbo_atend_monit_contestacoes
   where monitoria_id = p_id order by aberta_em desc, id limit 1;
  if found and v_ultima.respondida_em is null then
    raise exception 'Esta monitoria já está contestada, esperando a gestão.' using errcode = '22023';
  end if;
  if found and v_ultima.respondida_em >= coalesce(x.editada_em, x.avaliada_em) then
    raise exception 'A contestação desta avaliação já foi respondida.' using errcode = '22023';
  end if;

  insert into public.carbo_atend_monit_contestacoes (monitoria_id, user_id, motivo, nota_antes)
  values (p_id, x.user_id, left(v_motivo, 2000), x.nota)
  returning id into v_id;

  update public.carbo_atend_monitorias set ciente_em = coalesce(ciente_em, now()) where id = p_id;

  begin
    insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
    select q.user_id, 'atend_monit_contestada',
           '✋ Monitoria contestada · ' || coalesce((select full_name from public.profiles where id = x.user_id), 'Atendente'),
           left(v_motivo, 200), 'atend_monitoria', p_id::text, false
      from public.carbo_atend_monit_quem_responde(p_id) q;
  exception when others then
    raise warning 'aviso da contestação % não gravado: %', v_id, sqlerrm;
  end;

  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke execute on function public.carbo_atend_monit_contestar(uuid, text) from anon, public;
grant execute on function public.carbo_atend_monit_contestar(uuid, text) to authenticated, service_role;

-- ── 3. Responder a contestação (a gestão) ───────────────────────────────────
-- mantida: a nota fica, a resposta é obrigatória.
-- revisada: a nova avaliação já foi salva DEPOIS da contestação (carbo_atend_monit_avaliar).
create or replace function public.carbo_atend_monit_contestacao_responder(p_id uuid, p_desfecho text, p_resposta text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  x     public.carbo_atend_monitorias%rowtype;
  c     public.carbo_atend_monit_contestacoes%rowtype;
  v_resp text := nullif(btrim(coalesce(p_resposta, '')), '');
begin
  perform public.carbo_atend_exige_gestao();
  if p_desfecho not in ('mantida', 'revisada') then
    raise exception 'Desfecho inválido.' using errcode = '22023';
  end if;
  select * into x from public.carbo_atend_monitorias where id = p_id for update;
  if not found then raise exception 'Monitoria não encontrada.' using errcode = 'P0002'; end if;
  if x.user_id = auth.uid() then
    raise exception 'Você não responde a contestação do próprio atendimento.' using errcode = '42501';
  end if;
  select * into c from public.carbo_atend_monit_contestacoes
   where monitoria_id = p_id and respondida_em is null for update;
  if not found then
    raise exception 'Não há contestação aberta nesta monitoria.' using errcode = '22023';
  end if;
  if p_desfecho = 'mantida' and coalesce(length(v_resp), 0) < 2 then
    raise exception 'Escreva a resposta para o atendente.' using errcode = '22023';
  end if;
  if p_desfecho = 'revisada' and (x.editada_em is null or x.editada_em < c.aberta_em) then
    raise exception 'Salve a nova avaliação antes de fechar como revisada.' using errcode = '22023';
  end if;

  update public.carbo_atend_monit_contestacoes
     set desfecho = p_desfecho, resposta = left(v_resp, 2000), nota_depois = x.nota,
         respondida_em = now(), respondida_por = auth.uid(),
         respondida_por_nome = (select full_name from public.profiles where id = auth.uid())
   where id = c.id;

  begin
    insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
    values (x.user_id, 'atend_monit_contestacao_respondida',
            case when p_desfecho = 'revisada'
                 then '📋 Contestação aceita · nota revista para ' || public.carbo_atend_monit_nota_txt(x.nota)
                 else '📋 Contestação respondida · nota mantida' end,
            coalesce(left(v_resp, 200), coalesce(x.cliente, 'Cliente')),
            'atend_monitoria', p_id::text, false);
  exception when others then
    raise warning 'aviso da resposta % não gravado: %', c.id, sqlerrm;
  end;

  return jsonb_build_object('ok', true, 'desfecho', p_desfecho, 'nota', x.nota);
end $$;
revoke execute on function public.carbo_atend_monit_contestacao_responder(uuid, text, text) from anon, public;
grant execute on function public.carbo_atend_monit_contestacao_responder(uuid, text, text) to authenticated, service_role;

-- ── A lista de contestações da gestão (todas as semanas) ────────────────────
create or replace function public.carbo_atend_monit_contestacoes(
  p_status text default 'abertas', p_pagina int default 1, p_por_pagina int default 50
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_pp  int := least(greatest(coalesce(p_por_pagina, 50), 1), 200);
  v_pag int := greatest(coalesce(p_pagina, 1), 1);
  v_st  text := case when p_status in ('abertas', 'respondidas', 'todas') then p_status else 'abertas' end;
begin
  perform public.carbo_atend_exige_gestao();
  return (
    with base as (
      select c.*, x.semana, x.item_tipo, x.cliente, x.nota as nota_atual, x.falha_critica,
             coalesce(pr.full_name, 'Sem nome') as nome
        from public.carbo_atend_monit_contestacoes c
        join public.carbo_atend_monitorias x on x.id = c.monitoria_id
        left join public.profiles pr on pr.id = c.user_id
    ), filtrada as (
      select * from base
       where v_st = 'todas'
          or (v_st = 'abertas' and respondida_em is null)
          or (v_st = 'respondidas' and respondida_em is not null)
    )
    select jsonb_build_object(
      'contagens', jsonb_build_object(
         'abertas', (select count(*) from base where respondida_em is null),
         'respondidas', (select count(*) from base where respondida_em is not null),
         'todas', (select count(*) from base)),
      'total', (select count(*) from filtrada),
      'pagina', v_pag, 'por_pagina', v_pp,
      'linhas', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', f.id, 'monitoria_id', f.monitoria_id, 'user_id', f.user_id, 'nome', f.nome,
                    'semana', f.semana, 'item_tipo', f.item_tipo, 'cliente', f.cliente,
                    'motivo', f.motivo, 'nota_antes', f.nota_antes, 'nota_atual', f.nota_atual,
                    'falha_critica', f.falha_critica, 'aberta_em', f.aberta_em, 'desfecho', f.desfecho,
                    'respondida_em', f.respondida_em, 'respondida_por_nome', f.respondida_por_nome)
                   order by f.respondida_em is null desc, f.aberta_em desc, f.id), '[]'::jsonb)
                   from (select * from filtrada
                          order by respondida_em is null desc, aberta_em desc, id
                          offset (v_pag - 1) * v_pp limit v_pp) f)));
end $$;
revoke execute on function public.carbo_atend_monit_contestacoes(text, int, int) from anon, public;
grant execute on function public.carbo_atend_monit_contestacoes(text, int, int) to authenticated, service_role;

-- ── As funções que as telas já leem ganham a contestação (texto vivo) ───────
do $tela$
declare t record; v_fn regprocedure; v_def text; v_n int;
begin
  for t in
    select * from (values
      ('public.carbo_atend_monit_painel(date,uuid,text,integer,integer)',
       '''tem_resposta'', f.resposta_atendente is not null,',
       '''tem_resposta'', f.resposta_atendente is not null, ''contestacao'', public.carbo_atend_monit_contestacao_estado(f.id),'),
      ('public.carbo_atend_monit_item(uuid)',
       '''resposta_atendente'', x.resposta_atendente,',
       '''resposta_atendente'', x.resposta_atendente, ''contestacoes'', public.carbo_atend_monit_contestacoes_de(x.id),'),
      ('public.carbo_atend_minhas_monitorias(integer,integer)',
       '''ciente_em'', x.ciente_em, ''avaliador_nome'', x.avaliador_nome)',
       '''ciente_em'', x.ciente_em, ''avaliador_nome'', x.avaliador_nome, ''contestacao'', public.carbo_atend_monit_contestacao_estado(x.id))')
    ) as x(fn, de, para)
  loop
    begin
      v_fn := coalesce(to_regprocedure(replace(t.fn, '(', '__nucleo(')), to_regprocedure(t.fn));
      if v_fn is null then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe) values ('20261240000000', t.fn, false, 'função não existe');
        continue;
      end if;
      v_def := pg_get_functiondef(v_fn);
      if position(t.para in v_def) > 0 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe) values ('20261240000000', t.fn, true, 'já trocado');
        continue;
      end if;
      v_n := (length(v_def) - length(replace(v_def, t.de, ''))) / length(t.de);
      if v_n <> 1 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261240000000', t.fn, false, format('esperava 1, achei %s', v_n));
        continue;
      end if;
      execute replace(v_def, t.de, t.para);
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe) values ('20261240000000', t.fn, true, 'trocado');
    exception when others then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe) values ('20261240000000', t.fn, false, sqlerrm);
    end;
  end loop;
end $tela$;

-- ── Os tipos novos no porteiro das notificações ─────────────────────────────
do $n$
begin
  insert into public.carbo_notif_tipos (tipo, referencia, aba, rotulo, descricao) values
    ('atend_monitoria', '', 'pessoal', 'Atendimento: monitoria avaliada',
     'A avaliação de qualidade de um atendimento seu ficou pronta (ou foi revista).'),
    ('atend_monit_contestada', '', 'pessoal', 'Atendimento: monitoria contestada',
     'Um atendente contestou a nota de uma monitoria.'),
    ('atend_monit_contestacao_respondida', '', 'pessoal', 'Atendimento: contestação respondida',
     'A gestão respondeu à sua contestação de monitoria.')
  on conflict (tipo, referencia) do nothing;
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261240000000', 'carbo_notif_tipos', false, sqlerrm);
end $n$;

insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
values ('20261240000000', 'retorno da monitoria', true, 'tabela, gatilho e funções criados');

notify pgrst, 'reload schema';
