-- ─────────────────────────────────────────────────────────────────────────────
-- Feedback 1:1 por atendente (Etapa 9.5 de docs/atendimento-celula/PLANO.md)
--
-- O gestor registra a conversa individual com cada atendente: o que foi bem, o
-- que melhorar, os COMBINADOS (com prazo) e a data do próximo 1:1. O atendente
-- recebe o aviso, lê em Atendimento → Meus 1:1 e dá ciência (com comentário).
--
--   carbo_atend_feedbacks         um registro por encontro
--   carbo_atend_feedback_acoes    os combinados de cada encontro (feito/aberto)
--   carbo_atend_fb_numeros(user)  a FOTO dos números da pessoa (interna)
--   carbo_atend_fb_lista()        Admin: a equipe com último/próximo 1:1
--   carbo_atend_fb_pessoa(user, item)   Admin: o histórico de uma pessoa
--   carbo_atend_fb_salvar(...)    Admin: cria ou edita (antes da ciência)
--   carbo_atend_fb_excluir(id)    Admin: apaga (antes da ciência)
--   carbo_atend_fb_acao(id, feita)      gestão ou o próprio atendente
--   carbo_atend_fb_meus()         Atendimento: os 1:1 da própria pessoa
--   carbo_atend_fb_ciente(id, comentario)
--
-- ⚠️ A NOTA PRIVADA nunca sai pela leitura do atendente (`_meus` não a lê).
-- ⚠️ Os NÚMEROS são uma FOTO tirada ao registrar: as 4 últimas semanas
--    FECHADAS do Painel da célula (a mesma `carbo_atend_celula_painel`) e o
--    CSAT de 28 dias. O 1:1 de outubro continua mostrando o outubro dele.
-- ⚠️ Depois da ciência o registro CONGELA (só os combinados ainda se marcam
--    como feitos). Corrigir = registrar um 1:1 novo.
-- ⚠️ Tolerante: o que falhar vai para `carbo_migracao_log`, nunca aborta.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.carbo_migracao_log (
  id        bigserial primary key,
  em        timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create table if not exists public.carbo_atend_feedbacks (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null,
  data                 date not null,
  pontos_fortes        text check (char_length(pontos_fortes) <= 4000),
  a_melhorar           text check (char_length(a_melhorar) <= 4000),
  nota_privada         text check (char_length(nota_privada) <= 4000),
  proximo_em           date,
  numeros              jsonb,
  criado_por           uuid,
  criado_por_nome      text,
  criado_em            timestamptz not null default now(),
  editado_em           timestamptz,
  ciente_em            timestamptz,
  comentario_atendente text check (char_length(comentario_atendente) <= 2000)
);
create index if not exists carbo_atend_feedbacks_pessoa on public.carbo_atend_feedbacks (user_id, data desc, criado_em desc);
alter table public.carbo_atend_feedbacks enable row level security;
revoke all on public.carbo_atend_feedbacks from anon, authenticated;

create table if not exists public.carbo_atend_feedback_acoes (
  id             uuid primary key default gen_random_uuid(),
  feedback_id    uuid not null references public.carbo_atend_feedbacks(id) on delete cascade,
  ordem          int not null default 0,
  texto          text not null check (char_length(btrim(texto)) between 1 and 500),
  prazo          date,
  feita_em       timestamptz,
  feita_por      uuid,
  feita_por_nome text
);
create index if not exists carbo_atend_feedback_acoes_fb on public.carbo_atend_feedback_acoes (feedback_id, ordem);
alter table public.carbo_atend_feedback_acoes enable row level security;
revoke all on public.carbo_atend_feedback_acoes from anon, authenticated;

-- ── A foto dos números (interna; quem chama já passou pela guarda) ─────────
create or replace function public.carbo_atend_fb_numeros(p_user uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_ult date := public.carbo_atend_semana(public.carbo_atend_hoje()) - 7;
  v_p   jsonb;
  v_sem jsonb;
  v_cs  record;
begin
  begin
    v_p := public.carbo_atend_celula_painel(v_ult, 4, null);
  exception when others then
    v_p := null;
  end;
  if v_p is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'semana', s.semana,
             'respondidas', coalesce((l ->> 'respondidas')::int, 0) + coalesce((l ->> 'mkt_respondidas')::int, 0),
             'dentro_meta', coalesce((l ->> 'dentro_meta')::int, 0),
             'tmr_util_mediana', (l ->> 'tmr_util_mediana')::numeric,
             'fechadas_sem_resposta', coalesce((l ->> 'fechadas_sem_resposta')::int, 0),
             'casos_encerrados', coalesce((l ->> 'casos_encerrados')::int, 0),
             'monit_media', (l ->> 'monit_media')::numeric) order by s.semana), '[]')
      into v_sem
      from (select (x #>> '{}')::date as semana from jsonb_array_elements(v_p -> 'semanas') x) s
      left join lateral (
        select l from jsonb_array_elements(v_p -> 'linhas') l
         where l ->> 'chave' = p_user::text and (l ->> 'semana')::date = s.semana
         limit 1) w on true;
  end if;
  select count(*) as n, round(avg(c.nota)::numeric, 1) as media
    into v_cs
    from public.carbo_atend_csat c
   where c.atendente = p_user and c.status = 'respondido'
     and c.respondido_em >= now() - interval '28 days';
  return jsonb_build_object(
    'ate', v_ult + 6,
    'semanas', coalesce(v_sem, '[]'::jsonb),
    'csat_notas', coalesce(v_cs.n, 0),
    'csat_media', v_cs.media);
end $$;
revoke execute on function public.carbo_atend_fb_numeros(uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_fb_numeros(uuid) to service_role;

-- O registro em jsonb (com ou sem a nota privada).
create or replace function public.carbo_atend_fb_json(f public.carbo_atend_feedbacks, p_privada boolean)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', f.id, 'user_id', f.user_id, 'data', f.data,
    'pontos_fortes', f.pontos_fortes, 'a_melhorar', f.a_melhorar,
    'nota_privada', case when p_privada then f.nota_privada end,
    'proximo_em', f.proximo_em, 'numeros', f.numeros,
    'criado_por', f.criado_por, 'criado_por_nome', f.criado_por_nome,
    'criado_em', f.criado_em, 'editado_em', f.editado_em,
    'ciente_em', f.ciente_em, 'comentario_atendente', f.comentario_atendente,
    'acoes', coalesce((select jsonb_agg(jsonb_build_object(
                'id', a.id, 'texto', a.texto, 'prazo', a.prazo, 'feita_em', a.feita_em,
                'feita_por_nome', a.feita_por_nome) order by a.ordem, a.id)
              from public.carbo_atend_feedback_acoes a where a.feedback_id = f.id), '[]'::jsonb));
$$;
revoke execute on function public.carbo_atend_fb_json(public.carbo_atend_feedbacks, boolean) from anon, public, authenticated;
grant execute on function public.carbo_atend_fb_json(public.carbo_atend_feedbacks, boolean) to service_role;

-- ── Admin: a equipe ─────────────────────────────────────────────────────────
create or replace function public.carbo_atend_fb_lista()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.carbo_atend_exige_gestao();
  return coalesce((
    with gente as (
      select m.user_id, m.papel, m.ativo from public.carbo_atend_membros m
      union
      select distinct f.user_id, null::text, null::boolean from public.carbo_atend_feedbacks f
       where not exists (select 1 from public.carbo_atend_membros m where m.user_id = f.user_id)
    ), ult as (
      select distinct on (f.user_id) f.user_id, f.data, f.proximo_em
        from public.carbo_atend_feedbacks f
       order by f.user_id, f.data desc, f.criado_em desc
    )
    select jsonb_agg(jsonb_build_object(
             'user_id', g.user_id, 'nome', coalesce(p.full_name, 'Sem nome'), 'avatar_url', p.avatar_url,
             'papel', g.papel, 'ativo', g.ativo,
             'ultimo_em', u.data, 'proximo_em', u.proximo_em,
             'total', (select count(*) from public.carbo_atend_feedbacks f where f.user_id = g.user_id),
             'sem_ciencia', (select count(*) from public.carbo_atend_feedbacks f
                              where f.user_id = g.user_id and f.ciente_em is null),
             'acoes_abertas', (select count(*) from public.carbo_atend_feedback_acoes a
                                join public.carbo_atend_feedbacks f on f.id = a.feedback_id
                               where f.user_id = g.user_id and a.feita_em is null))
           order by coalesce(g.ativo, false) desc, coalesce(p.full_name, ''))
      from gente g
      left join public.profiles p on p.id = g.user_id
      left join ult u on u.user_id = g.user_id), '[]'::jsonb);
end $$;
revoke execute on function public.carbo_atend_fb_lista() from anon, public;
grant execute on function public.carbo_atend_fb_lista() to authenticated;

-- ── Admin: uma pessoa (pelo id dela ou pelo id de um 1:1) ───────────────────
create or replace function public.carbo_atend_fb_pessoa(p_user uuid, p_item uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_user uuid := p_user;
  v_out  jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  if v_user is null and p_item is not null then
    select user_id into v_user from public.carbo_atend_feedbacks where id = p_item;
  end if;
  if v_user is null then
    raise exception '1:1 não encontrado.' using errcode = '22023';
  end if;
  select jsonb_build_object(
    'pessoa', jsonb_build_object(
      'user_id', v_user, 'nome', coalesce(p.full_name, 'Sem nome'), 'avatar_url', p.avatar_url,
      'papel', m.papel, 'ativo', m.ativo),
    'contexto', public.carbo_atend_fb_numeros(v_user),
    'feedbacks', coalesce((select jsonb_agg(public.carbo_atend_fb_json(f, true) order by f.data desc, f.criado_em desc)
                             from (select * from public.carbo_atend_feedbacks
                                    where user_id = v_user order by data desc, criado_em desc limit 200) f), '[]'::jsonb))
    into v_out
    from (select 1) x
    left join public.profiles p on p.id = v_user
    left join public.carbo_atend_membros m on m.user_id = v_user;
  return v_out;
end $$;
revoke execute on function public.carbo_atend_fb_pessoa(uuid, uuid) from anon, public;
grant execute on function public.carbo_atend_fb_pessoa(uuid, uuid) to authenticated;

-- ── Admin: registrar ou editar ──────────────────────────────────────────────
-- p_acoes = [{"id": uuid|null, "texto": "...", "prazo": "AAAA-MM-DD"|null}, ...]
create or replace function public.carbo_atend_fb_salvar(
  p_id uuid, p_user uuid, p_data date, p_pontos_fortes text, p_a_melhorar text,
  p_nota_privada text, p_proximo_em date, p_acoes jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_eu    uuid := auth.uid();
  v_nome  text := (select full_name from public.profiles where id = auth.uid());
  v_id    uuid := p_id;
  v_f     public.carbo_atend_feedbacks;
  v_acoes jsonb := coalesce(p_acoes, '[]'::jsonb);
  v_ids   uuid[];
  a       jsonb;
  v_ord   int := 0;
  v_pf    text := nullif(btrim(coalesce(p_pontos_fortes, '')), '');
  v_am    text := nullif(btrim(coalesce(p_a_melhorar, '')), '');
begin
  perform public.carbo_atend_exige_gestao();
  if jsonb_typeof(v_acoes) <> 'array' then
    raise exception 'Combinados em formato inválido.' using errcode = '22023';
  end if;
  if p_data is null or p_data > public.carbo_atend_hoje() then
    raise exception 'A data do 1:1 é obrigatória e não pode ser futura.' using errcode = '22023';
  end if;
  if p_proximo_em is not null and p_proximo_em < p_data then
    raise exception 'O próximo 1:1 não pode ser antes deste.' using errcode = '22023';
  end if;
  if v_pf is null and v_am is null
     and not exists (select 1 from jsonb_array_elements(v_acoes) x
                      where nullif(btrim(coalesce(x ->> 'texto', '')), '') is not null) then
    raise exception 'Preencha o que foi bem, o que melhorar ou um combinado.' using errcode = '22023';
  end if;

  if v_id is null then
    if p_user is null or not exists (select 1 from public.profiles where id = p_user) then
      raise exception 'Atendente não encontrado.' using errcode = '22023';
    end if;
    insert into public.carbo_atend_feedbacks
      (user_id, data, pontos_fortes, a_melhorar, nota_privada, proximo_em, numeros, criado_por, criado_por_nome)
    values (p_user, p_data, v_pf, v_am, nullif(btrim(coalesce(p_nota_privada, '')), ''), p_proximo_em,
            public.carbo_atend_fb_numeros(p_user), v_eu, v_nome)
    returning * into v_f;
    v_id := v_f.id;
  else
    select * into v_f from public.carbo_atend_feedbacks where id = v_id for update;
    if not found then
      raise exception '1:1 não encontrado.' using errcode = '22023';
    end if;
    if v_f.ciente_em is not null then
      raise exception 'O atendente já deu ciência deste 1:1; registre um novo.' using errcode = '22023';
    end if;
    update public.carbo_atend_feedbacks
       set data = p_data, pontos_fortes = v_pf, a_melhorar = v_am,
           nota_privada = nullif(btrim(coalesce(p_nota_privada, '')), ''),
           proximo_em = p_proximo_em, editado_em = now()
     where id = v_id
    returning * into v_f;
  end if;

  -- Combinados: o que veio na lista fica (com a ordem dela); o resto sai.
  v_ids := array(select (x ->> 'id')::uuid from jsonb_array_elements(v_acoes) x
                  where nullif(x ->> 'id', '') is not null);
  delete from public.carbo_atend_feedback_acoes
   where feedback_id = v_id and not (id = any (coalesce(v_ids, '{}')));
  for a in select * from jsonb_array_elements(v_acoes) loop
    continue when nullif(btrim(coalesce(a ->> 'texto', '')), '') is null;
    v_ord := v_ord + 1;
    if nullif(a ->> 'id', '') is not null
       and exists (select 1 from public.carbo_atend_feedback_acoes
                    where id = (a ->> 'id')::uuid and feedback_id = v_id) then
      update public.carbo_atend_feedback_acoes
         set texto = left(btrim(a ->> 'texto'), 500),
             prazo = nullif(a ->> 'prazo', '')::date, ordem = v_ord
       where id = (a ->> 'id')::uuid;
    else
      insert into public.carbo_atend_feedback_acoes (feedback_id, ordem, texto, prazo)
      values (v_id, v_ord, left(btrim(a ->> 'texto'), 500), nullif(a ->> 'prazo', '')::date);
    end if;
  end loop;

  -- Aviso ao atendente, só no registro novo.
  if p_id is null and v_f.user_id is distinct from v_eu then
    begin
      insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
      values (v_f.user_id, 'atend_feedback', 'Feedback 1:1 registrado',
              coalesce(v_nome, 'A gestão') || ' registrou o 1:1 de ' || to_char(v_f.data, 'DD/MM') || '.',
              'atend_feedback', v_id::text, false);
    exception when others then
      raise warning 'aviso do 1:1 não saiu: %', sqlerrm;
    end;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke execute on function public.carbo_atend_fb_salvar(uuid, uuid, date, text, text, text, date, jsonb) from anon, public;
grant execute on function public.carbo_atend_fb_salvar(uuid, uuid, date, text, text, text, date, jsonb) to authenticated;

create or replace function public.carbo_atend_fb_excluir(p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_n int;
begin
  perform public.carbo_atend_exige_gestao();
  delete from public.carbo_atend_feedbacks where id = p_id and ciente_em is null;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception '1:1 não encontrado ou já com ciência do atendente.' using errcode = '22023';
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_atend_fb_excluir(uuid) from anon, public;
grant execute on function public.carbo_atend_fb_excluir(uuid) to authenticated;

-- ── Combinado feito / reaberto (gestão, ou o próprio atendente) ─────────────
create or replace function public.carbo_atend_fb_acao(p_id uuid, p_feita boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_dono uuid;
  v_n    int;
begin
  perform public.carbo_atend_exige_app();
  select f.user_id into v_dono
    from public.carbo_atend_feedback_acoes a
    join public.carbo_atend_feedbacks f on f.id = a.feedback_id
   where a.id = p_id;
  if not found then
    raise exception 'Combinado não encontrado.' using errcode = '22023';
  end if;
  if v_dono is distinct from auth.uid() and not coalesce(public.carbo_atend_gestao_pode(), false) then
    raise exception 'Sem permissão: o combinado é de outra pessoa.' using errcode = '42501';
  end if;
  update public.carbo_atend_feedback_acoes
     set feita_em = case when p_feita then coalesce(feita_em, now()) end,
         feita_por = case when p_feita then coalesce(feita_por, auth.uid()) end,
         feita_por_nome = case when p_feita then coalesce(feita_por_nome,
                            (select full_name from public.profiles where id = auth.uid())) end
   where id = p_id;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', v_n = 1);
end $$;
revoke execute on function public.carbo_atend_fb_acao(uuid, boolean) from anon, public;
grant execute on function public.carbo_atend_fb_acao(uuid, boolean) to authenticated;

-- ── Atendimento: os meus 1:1 (sem a nota privada) ───────────────────────────
create or replace function public.carbo_atend_fb_meus()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := auth.uid();
begin
  perform public.carbo_atend_exige_app();
  return jsonb_build_object(
    'a_dar_ciencia', (select count(*) from public.carbo_atend_feedbacks where user_id = v_eu and ciente_em is null),
    'acoes_abertas', (select count(*) from public.carbo_atend_feedback_acoes a
                       join public.carbo_atend_feedbacks f on f.id = a.feedback_id
                      where f.user_id = v_eu and a.feita_em is null),
    'proximo_em', (select f.proximo_em from public.carbo_atend_feedbacks f
                    where f.user_id = v_eu order by f.data desc, f.criado_em desc limit 1),
    'feedbacks', coalesce((select jsonb_agg(public.carbo_atend_fb_json(f, false) order by f.data desc, f.criado_em desc)
                             from (select * from public.carbo_atend_feedbacks
                                    where user_id = v_eu order by data desc, criado_em desc limit 200) f), '[]'::jsonb));
end $$;
revoke execute on function public.carbo_atend_fb_meus() from anon, public;
grant execute on function public.carbo_atend_fb_meus() to authenticated;

create or replace function public.carbo_atend_fb_ciente(p_id uuid, p_comentario text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_f    public.carbo_atend_feedbacks;
  v_nome text := (select full_name from public.profiles where id = auth.uid());
begin
  perform public.carbo_atend_exige_app();
  update public.carbo_atend_feedbacks
     set ciente_em = now(),
         comentario_atendente = nullif(btrim(left(coalesce(p_comentario, ''), 2000)), '')
   where id = p_id and user_id = auth.uid() and ciente_em is null
  returning * into v_f;
  if not found then
    raise exception '1:1 não encontrado, de outra pessoa ou já com ciência.' using errcode = '22023';
  end if;
  if v_f.criado_por is not null and v_f.criado_por is distinct from auth.uid() then
    begin
      insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
      values (v_f.criado_por, 'atend_feedback_ciente',
              coalesce(v_nome, 'O atendente') || ' deu ciência do 1:1 de ' || to_char(v_f.data, 'DD/MM'),
              coalesce(left(v_f.comentario_atendente, 200), ''),
              'atend_feedback', v_f.id::text, false);
    exception when others then
      raise warning 'aviso de ciência não saiu: %', sqlerrm;
    end;
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_atend_fb_ciente(uuid, text) from anon, public;
grant execute on function public.carbo_atend_fb_ciente(uuid, text) to authenticated;

-- ── Os tipos de notificação ────────────────────────────────────────────────
do $n$
begin
  insert into public.carbo_notif_tipos (tipo, referencia, aba, rotulo, descricao) values
    ('atend_feedback', '', 'pessoal', 'Atendimento: feedback 1:1',
     'A gestão registrou um 1:1 com você.'),
    ('atend_feedback_ciente', '', 'pessoal', 'Atendimento: ciência do 1:1',
     'O atendente deu ciência do 1:1 que você registrou.')
  on conflict (tipo, referencia) do nothing;
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261246000000', 'carbo_notif_tipos', false, sqlerrm);
end $n$;

insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
values ('20261246000000', 'feedback 1:1', true, 'tabelas e funções criadas');

notify pgrst, 'reload schema';
