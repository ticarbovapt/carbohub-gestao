-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — Etapa 9.3: MOTIVO e DESFECHO ao resolver
-- (tabulação). 01/12/2026. Plano vivo: docs/atendimento-celula/PLANO.md
--
-- Ao marcar a conversa como resolvida, quem atende diz do que o cliente tratou
-- (motivo) e como terminou (desfecho). O gestor vê no Admin → Atendimento →
-- Motivos: os motivos do período, os desfechos de cada um, por atendente, e
-- quantas resoluções ficaram SEM classificar.
--
--   carbo_atend_tab_itens       a LISTA (CADASTRO): motivo | desfecho, rótulo,
--                               ordem, ativo — item novo é INSERT, nunca CHECK
--   carbo_atend_tab_config      ativo (NASCE DESLIGADO) e obrigatoria
--   carbo_atend_tabulacoes      uma linha por RESOLUÇÃO (número, cliente,
--                               resolvido_em = o `desde` gravado pelo servidor)
--   carbo_atend_tab_opcoes()                   a tela de Conversas lê
--   carbo_wa_resolver_tabulado(...)            resolve + classifica, UMA transação
--   carbo_wa_tabular(...)                      classifica a resolução atual (depois)
--   carbo_atend_tab_resumo(de, ate, pessoa)    o relatório (gestão)
--   carbo_atend_tab_item_salvar / _config_definir   a gestão edita
--
-- ⚠️ Resolver CONTINUA pela `carbo_wa_definir_status` (as travas de mensagem
--    nova e de dono moram lá): `carbo_wa_resolver_tabulado` só a chama e,
--    se ela aceitou, grava a classificação na MESMA transação.
-- ⚠️ A chave da resolução é o `desde` do servidor — o mesmo que vai ao
--    `carbo_wa_atendimento_hist.desde`. É por ele que o relatório acha as
--    resolvidas SEM classificar.
-- ⚠️ Item que sai da lista é DESATIVADO, nunca apagado: a resolução antiga
--    aponta para ele (FK sem cascata).
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_atend_tab_itens (
  id         int generated always as identity primary key,
  tipo       text not null check (tipo in ('motivo', 'desfecho')),
  rotulo     text not null check (char_length(btrim(rotulo)) between 1 and 80),
  ordem      int  not null default 100,
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);
create unique index if not exists carbo_atend_tab_itens_rotulo
  on public.carbo_atend_tab_itens (tipo, lower(btrim(rotulo)));

create table if not exists public.carbo_atend_tab_config (
  id              boolean primary key default true check (id),
  ativo           boolean not null default false,
  obrigatoria     boolean not null default false,
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid
);
insert into public.carbo_atend_tab_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.carbo_atend_tabulacoes (
  id            uuid primary key default gen_random_uuid(),
  numero_id     text not null,
  wa_id         text not null,
  resolvido_em  timestamptz not null,
  motivo_id     int not null references public.carbo_atend_tab_itens(id),
  desfecho_id   int not null references public.carbo_atend_tab_itens(id),
  obs           text check (char_length(obs) <= 1000),
  por           uuid,
  por_nome      text,
  em            timestamptz not null default now(),
  unique (numero_id, wa_id, resolvido_em)
);
create index if not exists carbo_atend_tabulacoes_em on public.carbo_atend_tabulacoes (resolvido_em);
create index if not exists carbo_atend_tabulacoes_motivo on public.carbo_atend_tabulacoes (motivo_id);
create index if not exists carbo_atend_tabulacoes_desfecho on public.carbo_atend_tabulacoes (desfecho_id);

do $rls$
declare t text;
begin
  foreach t in array array['carbo_atend_tab_itens', 'carbo_atend_tab_config', 'carbo_atend_tabulacoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $rls$;

-- A lista de partida (editável depois no Admin). Só entra se a tabela está vazia.
do $seed$
begin
  if not exists (select 1 from public.carbo_atend_tab_itens) then
    insert into public.carbo_atend_tab_itens (tipo, rotulo, ordem) values
      ('motivo', 'Onde está meu pedido', 10),
      ('motivo', 'Problema com o produto', 20),
      ('motivo', 'Dúvida sobre o produto ou o uso', 30),
      ('motivo', 'Quer comprar / orçamento', 40),
      ('motivo', 'Troca, devolução ou reembolso', 50),
      ('motivo', 'Cancelamento', 60),
      ('motivo', 'Pagamento ou nota fiscal', 70),
      ('motivo', 'Elogio', 80),
      ('motivo', 'Outro', 900),
      ('desfecho', 'Resolvido no atendimento', 10),
      ('desfecho', 'Virou caso no pós-venda', 20),
      ('desfecho', 'Encaminhado a outra área', 30),
      ('desfecho', 'Venda encaminhada', 40),
      ('desfecho', 'Cliente não respondeu', 50),
      ('desfecho', 'Sem solução', 60);
  end if;
end $seed$;

-- ── O que a tela de Conversas lê ────────────────────────────────────────────
create or replace function public.carbo_atend_tab_opcoes()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.carbo_atend_tab_config;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'sem acesso ao atendimento' using errcode = '42501';
  end if;
  select * into c from public.carbo_atend_tab_config where id;
  return jsonb_build_object(
    'ativo', coalesce(c.ativo, false),
    'obrigatoria', coalesce(c.obrigatoria, false),
    'motivos', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'rotulo', i.rotulo) order by i.ordem, i.rotulo)
                           from public.carbo_atend_tab_itens i where i.tipo = 'motivo' and i.ativo), '[]'::jsonb),
    'desfechos', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'rotulo', i.rotulo) order by i.ordem, i.rotulo)
                             from public.carbo_atend_tab_itens i where i.tipo = 'desfecho' and i.ativo), '[]'::jsonb));
end $$;
revoke execute on function public.carbo_atend_tab_opcoes() from anon, public;
grant execute on function public.carbo_atend_tab_opcoes() to authenticated;

-- A classificação de UMA resolução (interna: as duas de baixo a chamam).
create or replace function public.carbo_atend_tab_gravar(
  p_numero_id text, p_wa_id text, p_resolvido_em timestamptz,
  p_motivo int, p_desfecho int, p_obs text)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  v_eu   uuid := auth.uid();
  v_obs  text := nullif(btrim(coalesce(p_obs, '')), '');
begin
  if not exists (select 1 from public.carbo_atend_tab_itens where id = p_motivo and tipo = 'motivo' and ativo) then
    raise exception 'Escolha o motivo.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.carbo_atend_tab_itens where id = p_desfecho and tipo = 'desfecho' and ativo) then
    raise exception 'Escolha como terminou.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_obs, '')) > 1000 then
    raise exception 'A observação passa de 1.000 caracteres.' using errcode = '22023';
  end if;
  insert into public.carbo_atend_tabulacoes (numero_id, wa_id, resolvido_em, motivo_id, desfecho_id, obs, por, por_nome)
  values (p_numero_id, p_wa_id, p_resolvido_em, p_motivo, p_desfecho, v_obs, v_eu,
          (select full_name from public.profiles where id = v_eu))
  on conflict (numero_id, wa_id, resolvido_em) do update
    set motivo_id = excluded.motivo_id, desfecho_id = excluded.desfecho_id, obs = excluded.obs,
        por = excluded.por, por_nome = excluded.por_nome, em = now();
end $$;
revoke execute on function public.carbo_atend_tab_gravar(text, text, timestamptz, int, int, text) from anon, public, authenticated;

-- Resolve E classifica, na mesma transação. Devolve o que a `carbo_wa_definir_status`
-- devolveu (ok / mensagem_nova …); recusada, nada é classificado.
create or replace function public.carbo_wa_resolver_tabulado(
  p_numero_id text, p_wa_id text, p_visto_ate timestamptz,
  p_motivo int, p_desfecho int, p_obs text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r       jsonb;
  v_desde timestamptz;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'sem acesso ao atendimento' using errcode = '42501';
  end if;
  -- Valida ANTES de resolver: escolha inválida não deixa a conversa resolvida sem classificação.
  if not exists (select 1 from public.carbo_atend_tab_itens where id = p_motivo and tipo = 'motivo' and ativo)
     or not exists (select 1 from public.carbo_atend_tab_itens where id = p_desfecho and tipo = 'desfecho' and ativo) then
    raise exception 'Escolha o motivo e como terminou.' using errcode = '22023';
  end if;

  r := public.carbo_wa_definir_status(p_numero_id, p_wa_id, 'resolvido', false, p_visto_ate);
  if coalesce((r ->> 'ok')::boolean, true) is false then
    return r;
  end if;

  select a.desde into v_desde from public.carbo_wa_atendimento a
   where a.numero_id = p_numero_id and a.wa_id = p_wa_id and a.status = 'resolvido';
  if v_desde is null then
    raise exception 'A conversa não ficou resolvida.';
  end if;
  perform public.carbo_atend_tab_gravar(p_numero_id, p_wa_id, v_desde, p_motivo, p_desfecho, p_obs);
  return coalesce(r, '{}'::jsonb) || jsonb_build_object('ok', true, 'classificada', true);
end $$;
revoke execute on function public.carbo_wa_resolver_tabulado(text, text, timestamptz, int, int, text) from anon, public;
grant execute on function public.carbo_wa_resolver_tabulado(text, text, timestamptz, int, int, text) to authenticated;

-- Classifica (ou corrige) a resolução ATUAL de uma conversa já resolvida.
create or replace function public.carbo_wa_tabular(
  p_numero_id text, p_wa_id text, p_motivo int, p_desfecho int, p_obs text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_desde timestamptz;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'sem acesso ao atendimento' using errcode = '42501';
  end if;
  select a.desde into v_desde from public.carbo_wa_atendimento a
   where a.numero_id = p_numero_id and a.wa_id = p_wa_id and a.status = 'resolvido';
  if v_desde is null then
    raise exception 'Só conversa resolvida se classifica.' using errcode = 'P0001';
  end if;
  perform public.carbo_atend_tab_gravar(p_numero_id, p_wa_id, v_desde, p_motivo, p_desfecho, p_obs);
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_wa_tabular(text, text, int, int, text) from anon, public;
grant execute on function public.carbo_wa_tabular(text, text, int, int, text) to authenticated;

-- A classificação das conversas resolvidas de UMA caixa (a lista de Conversas
-- mostra "classificada" / "sem classificar"). Só as que estão resolvidas AGORA.
create or replace function public.carbo_wa_tabulacoes_da_caixa(p_numero_id text, p_wa_ids text[])
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'sem acesso ao atendimento' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_object_agg(a.wa_id, jsonb_build_object(
             'motivo_id', t.motivo_id, 'motivo', m.rotulo,
             'desfecho_id', t.desfecho_id, 'desfecho', d.rotulo,
             'obs', t.obs, 'por_nome', t.por_nome, 'em', t.em))
      from public.carbo_wa_atendimento a
      join public.carbo_atend_tabulacoes t
        on t.numero_id = a.numero_id and t.wa_id = a.wa_id and t.resolvido_em = a.desde
      join public.carbo_atend_tab_itens m on m.id = t.motivo_id
      join public.carbo_atend_tab_itens d on d.id = t.desfecho_id
     where a.numero_id = p_numero_id and a.wa_id = any(coalesce(p_wa_ids, '{}')) and a.status = 'resolvido'
  ), '{}'::jsonb);
end $$;
revoke execute on function public.carbo_wa_tabulacoes_da_caixa(text, text[]) from anon, public;
grant execute on function public.carbo_wa_tabulacoes_da_caixa(text, text[]) to authenticated;

-- ── A gestão: o relatório e a lista ────────────────────────────────────────
-- Resoluções feitas por GENTE (histórico `origem = 'tela'`, `marca`) nos números
-- de atendimento, no período; a classificação casa pelo `desde`.
create or replace function public.carbo_atend_tab_resumo(p_de date, p_ate date, p_pessoa uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz  constant text := 'America/Sao_Paulo';
  v_ini timestamptz := (p_de::timestamp) at time zone v_tz;
  v_fim timestamptz := ((p_ate + 1)::timestamp) at time zone v_tz;
  c     public.carbo_atend_tab_config;
begin
  perform public.carbo_atend_exige_gestao();
  select * into c from public.carbo_atend_tab_config where id;
  return (
    with res as (
      select h.numero_id, h.wa_id, h.desde, h.por, coalesce(p.full_name, h.por_nome) as por_nome
        from public.carbo_wa_atendimento_hist h
        join public.carbo_wa_numeros n on n.phone_number_id = h.numero_id and n.atendimento
        left join public.profiles p on p.id = h.por
       where h.status = 'resolvido' and coalesce(h.marca, true) and h.origem = 'tela'
         and h.por is not null and h.desde >= v_ini and h.desde < v_fim
         and (p_pessoa is null or h.por = p_pessoa)
    ), tab as (
      select t.*, m.rotulo as motivo, d.rotulo as desfecho
        from public.carbo_atend_tabulacoes t
        join public.carbo_atend_tab_itens m on m.id = t.motivo_id
        join public.carbo_atend_tab_itens d on d.id = t.desfecho_id
       where t.resolvido_em >= v_ini and t.resolvido_em < v_fim
         and (p_pessoa is null or t.por = p_pessoa)
    ), base as (
      select r.por, r.por_nome, t.motivo_id, t.motivo, t.desfecho_id, t.desfecho
        from res r
        left join tab t on t.numero_id = r.numero_id and t.wa_id = r.wa_id and t.resolvido_em = r.desde
    )
    select jsonb_build_object(
      'config', jsonb_build_object('ativo', coalesce(c.ativo, false), 'obrigatoria', coalesce(c.obrigatoria, false)),
      'resolvidas', (select count(*) from base),
      'classificadas', (select count(*) from base where motivo_id is not null),
      -- classificação de resolução que o histórico não vê (ex.: número fora da célula) também conta aqui
      'tabuladas_total', (select count(*) from tab),
      'motivos', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.motivo_id, 'rotulo', x.motivo, 'total', x.total,
                                            'desfechos', x.desfechos) order by x.total desc, x.motivo)
          from (select t.motivo_id, t.motivo, count(*) as total,
                       (select jsonb_agg(jsonb_build_object('id', y.desfecho_id, 'rotulo', y.desfecho, 'total', y.n) order by y.n desc)
                          from (select t2.desfecho_id, t2.desfecho, count(*) as n from tab t2
                                 where t2.motivo_id = t.motivo_id group by 1, 2) y) as desfechos
                  from tab t group by 1, 2) x), '[]'::jsonb),
      'desfechos', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.desfecho_id, 'rotulo', x.desfecho, 'total', x.total) order by x.total desc)
          from (select desfecho_id, desfecho, count(*) as total from tab group by 1, 2) x), '[]'::jsonb),
      'por_atendente', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.por, 'nome', x.por_nome, 'resolvidas', x.resolvidas,
                                            'classificadas', x.classificadas) order by x.resolvidas desc)
          from (select por, max(por_nome) as por_nome, count(*) as resolvidas,
                       count(*) filter (where motivo_id is not null) as classificadas
                  from base group by 1) x), '[]'::jsonb),
      'itens', coalesce((
        select jsonb_agg(jsonb_build_object('id', i.id, 'tipo', i.tipo, 'rotulo', i.rotulo, 'ordem', i.ordem,
                                            'ativo', i.ativo, 'usado', exists (
                                              select 1 from public.carbo_atend_tabulacoes t
                                               where t.motivo_id = i.id or t.desfecho_id = i.id))
                         order by i.tipo desc, i.ordem, i.rotulo)
          from public.carbo_atend_tab_itens i), '[]'::jsonb)
    ));
end $$;
revoke execute on function public.carbo_atend_tab_resumo(date, date, uuid) from anon, public;
grant execute on function public.carbo_atend_tab_resumo(date, date, uuid) to authenticated;

create or replace function public.carbo_atend_tab_config_definir(p_ativo boolean, p_obrigatoria boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.carbo_atend_exige_gestao();
  update public.carbo_atend_tab_config
     set ativo = coalesce(p_ativo, ativo), obrigatoria = coalesce(p_obrigatoria, obrigatoria),
         atualizado_em = now(), atualizado_por = auth.uid()
   where id;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_atend_tab_config_definir(boolean, boolean) from anon, public;
grant execute on function public.carbo_atend_tab_config_definir(boolean, boolean) to authenticated;

-- p_id nulo = item novo. Desativar é `p_ativo = false` (nunca apaga).
create or replace function public.carbo_atend_tab_item_salvar(
  p_id int, p_tipo text, p_rotulo text, p_ordem int default null, p_ativo boolean default true)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_rot text := btrim(coalesce(p_rotulo, ''));
  v_id  int;
begin
  perform public.carbo_atend_exige_gestao();
  if v_rot = '' or char_length(v_rot) > 80 then
    raise exception 'O nome tem de ter de 1 a 80 caracteres.' using errcode = '22023';
  end if;
  if p_id is null then
    if p_tipo not in ('motivo', 'desfecho') then raise exception 'Tipo inválido.'; end if;
    if exists (select 1 from public.carbo_atend_tab_itens where tipo = p_tipo and lower(btrim(rotulo)) = lower(v_rot)) then
      raise exception 'Já existe "%" na lista.', v_rot using errcode = '23505';
    end if;
    insert into public.carbo_atend_tab_itens (tipo, rotulo, ordem, ativo)
    values (p_tipo, v_rot,
            coalesce(p_ordem, (select coalesce(max(ordem), 0) + 10 from public.carbo_atend_tab_itens
                                where tipo = p_tipo and ordem < 900)),
            coalesce(p_ativo, true))
    returning id into v_id;
  else
    if exists (select 1 from public.carbo_atend_tab_itens o, public.carbo_atend_tab_itens i
                where i.id = p_id and o.tipo = i.tipo and o.id <> i.id
                  and lower(btrim(o.rotulo)) = lower(v_rot)) then
      raise exception 'Já existe "%" na lista.', v_rot using errcode = '23505';
    end if;
    update public.carbo_atend_tab_itens
       set rotulo = v_rot, ordem = coalesce(p_ordem, ordem), ativo = coalesce(p_ativo, ativo)
     where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'Item não encontrado.'; end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke execute on function public.carbo_atend_tab_item_salvar(int, text, text, int, boolean) from anon, public;
grant execute on function public.carbo_atend_tab_item_salvar(int, text, text, int, boolean) to authenticated;

insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
values ('20261244000000', 'motivo e desfecho', true, 'cadastro, classificação e relatório criados (desligado)');

notify pgrst, 'reload schema';
