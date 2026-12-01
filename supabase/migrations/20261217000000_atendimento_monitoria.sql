-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — Etapa 3: MONITORIA de qualidade (01/12/2026).
-- Plano vivo: docs/atendimento-celula/PLANO.md
--
-- O que faz:
--   · Toda segunda, 06:23 de Brasília, sorteia N (padrão 5, CADASTRO) atendimentos
--     ENCERRADOS na semana anterior (domingo a sábado) por ATENDENTE da célula:
--       conversa  = a pessoa marcou a conversa como RESOLVIDA (histórico de status,
--                   origem 'tela', marca) num número de fila do WhatsApp;
--       caso      = a pessoa ENCERROU o caso de pós-venda (hist 'encerrou'),
--                   menos o "aberto por engano" (desfecho cancelado).
--     O gestor também sorteia na mão, para qualquer semana. Sortear de novo só
--     COMPLETA o que falta (descartada não conta) — nunca duplica.
--   · O gestor avalia no Admin pelo CHECKLIST (cadastro: título, peso, crítico):
--     cada critério Sim / Não / Não se aplica. Nota = peso dos "Sim" ÷ peso dos
--     "Sim" e "Não" × 100. Um "Não" em critério CRÍTICO zera a nota.
--   · O atendente vê SÓ as dele, já avaliadas, no Atendimento, e dá CIÊNCIA
--     (com resposta opcional). Reavaliar depois da ciência pede ciência de novo.
--
-- ⚠️ O Líder não é sorteado (quem monitora é a gestão).
-- ⚠️ Os critérios ficam CONGELADOS na avaliação (`respostas`): mudar o checklist
--    depois não muda nota antiga.
-- ⚠️ A conta da nota mora AQUI (carbo_atend_monit_nota); a tela do Admin mostra
--    uma prévia com a MESMA regra (apps/admin/src/lib/monitoriaNota.ts).
-- ⚠️ Tolerante: só cria coisa nova; o agendamento que falhar vai ao log.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── Configuração (linha única) ──────────────────────────────────────────────
create table if not exists public.carbo_atend_monit_config (
  id                 boolean primary key default true check (id),
  por_semana         int not null default 5 check (por_semana between 1 and 50),
  sorteio_automatico boolean not null default true,
  atualizado_em      timestamptz not null default now(),
  atualizado_por     uuid
);
insert into public.carbo_atend_monit_config (id) values (true) on conflict do nothing;
alter table public.carbo_atend_monit_config enable row level security;
revoke all on public.carbo_atend_monit_config from anon, authenticated;

-- ── O CHECKLIST (cadastro do gestor) ────────────────────────────────────────
create table if not exists public.carbo_atend_monit_criterios (
  id             uuid primary key default gen_random_uuid(),
  titulo         text not null check (length(btrim(titulo)) between 2 and 120),
  descricao      text check (descricao is null or length(descricao) <= 1000),
  peso           int not null default 1 check (peso between 1 and 10),
  critico        boolean not null default false,
  ordem          int not null default 0,
  ativo          boolean not null default true,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid
);
alter table public.carbo_atend_monit_criterios enable row level security;
revoke all on public.carbo_atend_monit_criterios from anon, authenticated;

-- Ponto de partida (o gestor edita, desativa e cria os dele na tela).
insert into public.carbo_atend_monit_criterios (titulo, descricao, peso, critico, ordem)
select v.titulo, v.descricao, v.peso, v.critico, v.ordem
  from (values
    ('Cumprimentou e se apresentou', 'Saudação cordial, com o nome do cliente quando possível.', 1, false, 10),
    ('Entendeu o que o cliente precisava', 'Fez as perguntas certas antes de responder; não respondeu outra coisa.', 2, false, 20),
    ('Informação correta', 'Prazo, política, produto e procedimento certos. Informação errada zera a nota.', 3, true, 30),
    ('Seguiu o roteiro do caso', 'No pós-venda, o passo a passo do tipo de caso (fotos, prazos, Financeiro).', 2, false, 40),
    ('Português e tom adequados', 'Educado, claro, sem gíria nem erro que atrapalhe a leitura.', 1, false, 50),
    ('Respondeu no tempo certo', 'Sem deixar o cliente esperando sem necessidade.', 1, false, 60),
    ('Resolveu ou deu o próximo passo', 'O cliente saiu sabendo o que acontece e quando.', 2, false, 70),
    ('Encerrou confirmando com o cliente', 'Perguntou se ficou alguma dúvida antes de resolver.', 1, false, 80)
  ) as v(titulo, descricao, peso, critico, ordem)
 where not exists (select 1 from public.carbo_atend_monit_criterios);

-- ── As MONITORIAS (um item sorteado = uma linha) ────────────────────────────
create table if not exists public.carbo_atend_monitorias (
  id                 uuid primary key default gen_random_uuid(),
  semana             date not null,                 -- o DOMINGO da semana (Brasília)
  user_id            uuid not null,                 -- quem é avaliado
  item_tipo          text not null check (item_tipo in ('conversa', 'caso')),
  item_ref           text not null,                 -- 'conv:<hist_id>' | 'caso:<id>' — um encerramento, uma monitoria
  numero_id          text,
  wa_id              text,
  hist_id            bigint,
  caso_id            uuid,
  encerrado_em       timestamptz not null,
  janela_de          timestamptz,                   -- conversa: a partir de quando ler
  cliente            text,
  sorteada_em        timestamptz not null default now(),
  sorteada_por       uuid,                          -- nulo = sorteio automático
  status             text not null default 'pendente' check (status in ('pendente', 'avaliada', 'descartada')),
  respostas          jsonb,                         -- [{criterio_id,titulo,peso,critico,resposta,obs}]
  nota               numeric(5,1),
  falha_critica      boolean not null default false,
  comentario         text check (comentario is null or length(comentario) <= 4000),
  avaliador          uuid,
  avaliador_nome     text,
  avaliada_em        timestamptz,
  editada_em         timestamptz,
  descarte_motivo    text check (descarte_motivo is null or length(descarte_motivo) <= 500),
  ciente_em          timestamptz,
  resposta_atendente text check (resposta_atendente is null or length(resposta_atendente) <= 2000),
  constraint carbo_atend_monitorias_ref_uq unique (item_ref)
);
alter table public.carbo_atend_monitorias enable row level security;
revoke all on public.carbo_atend_monitorias from anon, authenticated;
create index if not exists carbo_atend_monitorias_semana on public.carbo_atend_monitorias (semana, user_id);
create index if not exists carbo_atend_monitorias_pessoa on public.carbo_atend_monitorias (user_id, avaliada_em desc) where status = 'avaliada';

-- ═══════════════════════════════════════════════════════════════════════════
-- Regras internas
-- ═══════════════════════════════════════════════════════════════════════════

-- O domingo da semana de uma data (semana de domingo a sábado, como o Pós-venda).
create or replace function public.carbo_atend_semana(p_dia date)
returns date language sql immutable as $$
  select p_dia - extract(dow from p_dia)::int;
$$;
revoke execute on function public.carbo_atend_semana(date) from anon, public;
grant execute on function public.carbo_atend_semana(date) to authenticated, service_role;

-- O que pode ser sorteado de uma pessoa numa semana.
create or replace function public.carbo_atend_monit_candidatos(p_semana date, p_user uuid)
returns table (item_tipo text, item_ref text, numero_id text, wa_id text, hist_id bigint,
               caso_id uuid, encerrado_em timestamptz, janela_de timestamptz, cliente text)
language sql stable security definer set search_path = public as $$
  with lim as (
    select (p_semana::timestamp at time zone 'America/Sao_Paulo') as ini,
           ((p_semana + 7)::timestamp at time zone 'America/Sao_Paulo') as fim
  ), conv as (
    -- uma por conversa na semana: a última resolução dela
    select distinct on (h.numero_id, h.wa_id)
           'conversa'::text as item_tipo, 'conv:' || h.id as item_ref, h.numero_id, h.wa_id,
           h.id as hist_id, null::uuid as caso_id, h.em as encerrado_em,
           greatest(h.em - interval '14 days',
                    coalesce((select max(p.em) from public.carbo_wa_atendimento_hist p
                               where p.numero_id = h.numero_id and p.wa_id = h.wa_id
                                 and p.status = 'resolvido' and p.marca and p.em < h.em),
                             '-infinity'::timestamptz)) as janela_de,
           coalesce(nullif(btrim(ct.nome), ''), '+' || h.wa_id) as cliente
      from public.carbo_wa_atendimento_hist h
      cross join lim
      join public.carbo_atend_filas f on f.numero_id = h.numero_id and f.tipo = 'whatsapp'
      left join public.carbo_wa_contatos ct on ct.numero_id = h.numero_id and ct.wa_id = h.wa_id
     where h.por = p_user and h.status = 'resolvido' and h.marca and h.origem = 'tela'
       and h.em >= lim.ini and h.em < lim.fim
     order by h.numero_id, h.wa_id, h.em desc
  ), caso as (
    select distinct on (c.id)
           'caso'::text, 'caso:' || c.id, null::text, null::text, null::bigint, c.id,
           h.em, c.aberto_em, coalesce(nullif(btrim(e.cliente), ''), 'Pedido ' || c.bling_id)
      from public.carbo_posvenda_caso_hist h
      cross join lim
      join public.carbo_posvenda_casos c on c.id = h.caso_id
      left join public.carbo_esteira_cards e on e.bling_id = c.bling_id
     where h.acao = 'encerrou' and h.por = p_user
       and h.em >= lim.ini and h.em < lim.fim
       and c.status = 'encerrado' and coalesce(c.desfecho, '') <> 'cancelado'
     order by c.id, h.em desc
  )
  select * from conv
  union all
  select * from caso;
$$;
revoke execute on function public.carbo_atend_monit_candidatos(date, uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_monit_candidatos(date, uuid) to service_role;

-- A nota (a regra ÚNICA; a tela do Admin espelha em lib/monitoriaNota.ts).
create or replace function public.carbo_atend_monit_nota(p_respostas jsonb, out nota numeric, out falha_critica boolean)
language sql immutable as $$
  with r as (
    select (x->>'peso')::numeric as peso, coalesce((x->>'critico')::boolean, false) as critico, x->>'resposta' as resp
      from jsonb_array_elements(coalesce(p_respostas, '[]'::jsonb)) x
  )
  select case
           when bool_or(critico and resp = 'nao') then 0::numeric
           when coalesce(sum(peso) filter (where resp in ('sim','nao')), 0) = 0 then null
           else round(100 * sum(peso) filter (where resp = 'sim')::numeric
                      / sum(peso) filter (where resp in ('sim','nao')), 1)
         end,
         coalesce(bool_or(critico and resp = 'nao'), false)
    from r;
$$;
revoke execute on function public.carbo_atend_monit_nota(jsonb) from anon, public;
grant execute on function public.carbo_atend_monit_nota(jsonb) to authenticated, service_role;

-- Completa até N por atendente na semana. Devolve quantas foram sorteadas.
create or replace function public.carbo_atend_monit_sortear_interno(p_semana date, p_por uuid default null, p_user uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_n     int := (select por_semana from public.carbo_atend_monit_config where id);
  v_sem   date := public.carbo_atend_semana(p_semana);
  v_total int := 0;
  v_pes   jsonb := '[]'::jsonb;
  v_falta int;
  v_ins   int;
  r       record;
begin
  perform pg_advisory_xact_lock(hashtext('carbo_atend_monit_sortear'));
  for r in select m.user_id from public.carbo_atend_membros m
            where m.papel = 'atendente' and (p_user is null or m.user_id = p_user)
  loop
    v_falta := v_n - (select count(*) from public.carbo_atend_monitorias x
                       where x.semana = v_sem and x.user_id = r.user_id and x.status <> 'descartada');
    continue when v_falta <= 0;
    insert into public.carbo_atend_monitorias
      (semana, user_id, item_tipo, item_ref, numero_id, wa_id, hist_id, caso_id, encerrado_em, janela_de, cliente, sorteada_por)
    select v_sem, r.user_id, c.item_tipo, c.item_ref, c.numero_id, c.wa_id, c.hist_id, c.caso_id,
           c.encerrado_em, c.janela_de, c.cliente, p_por
      from public.carbo_atend_monit_candidatos(v_sem, r.user_id) c
     where not exists (select 1 from public.carbo_atend_monitorias x where x.item_ref = c.item_ref)
       -- a mesma conversa não volta na mesma semana por outra resolução
       and not exists (select 1 from public.carbo_atend_monitorias x
                        where c.item_tipo = 'conversa' and x.semana = v_sem
                          and x.numero_id = c.numero_id and x.wa_id = c.wa_id)
     order by random()
     limit v_falta
    on conflict (item_ref) do nothing;
    get diagnostics v_ins = row_count;
    if v_ins > 0 then
      v_total := v_total + v_ins;
      v_pes := v_pes || jsonb_build_object('user_id', r.user_id, 'sorteadas', v_ins);
    end if;
  end loop;
  return jsonb_build_object('semana', v_sem, 'sorteadas', v_total, 'por_pessoa', v_pes);
end $$;
revoke execute on function public.carbo_atend_monit_sortear_interno(date, uuid, uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_monit_sortear_interno(date, uuid, uuid) to service_role;

-- O que o cron chama: a semana anterior, se o sorteio automático estiver ligado.
create or replace function public.carbo_atend_monit_sorteio_semanal()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not (select sorteio_automatico from public.carbo_atend_monit_config where id) then
    return jsonb_build_object('ok', true, 'desligado', true);
  end if;
  return public.carbo_atend_monit_sortear_interno(public.carbo_atend_semana(public.carbo_atend_hoje()) - 7, null, null);
end $$;
revoke execute on function public.carbo_atend_monit_sorteio_semanal() from anon, public, authenticated;
grant execute on function public.carbo_atend_monit_sorteio_semanal() to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
-- ADMIN (gestão): painel da semana, sortear, avaliar, descartar, checklist
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_atend_monit_painel(
  p_semana     date default null,
  p_pessoa     uuid default null,
  p_status     text default null,
  p_pagina     int default 1,
  p_por_pagina int default 50
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_sem date := public.carbo_atend_semana(coalesce(p_semana, public.carbo_atend_hoje()));
  v_pp  int  := least(greatest(coalesce(p_por_pagina, 50), 1), 200);
  v_pag int  := greatest(coalesce(p_pagina, 1), 1);
  v_res jsonb;
begin
  perform public.carbo_atend_exige_gestao();

  with base as (
    select x.*, coalesce(pr.full_name, 'Sem nome') as nome
      from public.carbo_atend_monitorias x
      left join public.profiles pr on pr.id = x.user_id
     where x.semana = v_sem
  ), pessoas as (
    select m.user_id, coalesce(pr.full_name, 'Sem nome') as nome, pr.avatar_url, m.ativo
      from public.carbo_atend_membros m
      left join public.profiles pr on pr.id = m.user_id
     where m.papel = 'atendente'
       and (m.ativo or exists (select 1 from base b where b.user_id = m.user_id))
  ), filtrada as (
    select * from base
     where (p_pessoa is null or user_id = p_pessoa)
       and (p_status is null or p_status = '' or p_status = 'todas' or status = p_status)
  )
  select jsonb_build_object(
    'semana', v_sem,
    'semana_fim', v_sem + 6,
    'hoje', public.carbo_atend_hoje(),
    'config', (select jsonb_build_object('por_semana', c.por_semana, 'sorteio_automatico', c.sorteio_automatico)
                 from public.carbo_atend_monit_config c where c.id),
    'pessoas', (select coalesce(jsonb_agg(jsonb_build_object(
                   'user_id', p.user_id, 'nome', p.nome, 'avatar_url', p.avatar_url, 'ativo', p.ativo,
                   'sorteadas',   (select count(*) from base b where b.user_id = p.user_id and b.status <> 'descartada'),
                   'avaliadas',   (select count(*) from base b where b.user_id = p.user_id and b.status = 'avaliada'),
                   'descartadas', (select count(*) from base b where b.user_id = p.user_id and b.status = 'descartada'),
                   'cientes',     (select count(*) from base b where b.user_id = p.user_id and b.status = 'avaliada' and b.ciente_em is not null),
                   'media',       (select round(avg(b.nota), 1) from base b where b.user_id = p.user_id and b.status = 'avaliada'),
                   'disponiveis', (select count(*) from public.carbo_atend_monit_candidatos(v_sem, p.user_id) c
                                    where not exists (select 1 from base b where b.item_ref = c.item_ref))
                 ) order by p.nome), '[]'::jsonb) from pessoas p),
    'contagens', jsonb_build_object(
       'pendente',   (select count(*) from base where (p_pessoa is null or user_id = p_pessoa) and status = 'pendente'),
       'avaliada',   (select count(*) from base where (p_pessoa is null or user_id = p_pessoa) and status = 'avaliada'),
       'descartada', (select count(*) from base where (p_pessoa is null or user_id = p_pessoa) and status = 'descartada'),
       'todas',      (select count(*) from base where (p_pessoa is null or user_id = p_pessoa))),
    'total', (select count(*) from filtrada),
    'pagina', v_pag, 'por_pagina', v_pp,
    'linhas', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', f.id, 'user_id', f.user_id, 'nome', f.nome, 'item_tipo', f.item_tipo,
                  'cliente', f.cliente, 'encerrado_em', f.encerrado_em, 'status', f.status,
                  'nota', f.nota, 'falha_critica', f.falha_critica, 'ciente_em', f.ciente_em,
                  'tem_resposta', f.resposta_atendente is not null, 'sorteada_por', f.sorteada_por)
                 order by f.status = 'pendente' desc, f.encerrado_em desc, f.id), '[]'::jsonb)
                 from (select * from filtrada
                        order by status = 'pendente' desc, encerrado_em desc, id
                        offset (v_pag - 1) * v_pp limit v_pp) f)
  ) into v_res;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_monit_painel(date, uuid, text, int, int) from anon, public;
grant execute on function public.carbo_atend_monit_painel(date, uuid, text, int, int) to authenticated, service_role;

create or replace function public.carbo_atend_monit_sortear(p_semana date)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.carbo_atend_exige_gestao();
  if p_semana is null or public.carbo_atend_semana(p_semana) > public.carbo_atend_hoje() then
    raise exception 'Escolha uma semana que já começou.' using errcode = '22023';
  end if;
  return public.carbo_atend_monit_sortear_interno(p_semana, auth.uid(), null);
end $$;
revoke execute on function public.carbo_atend_monit_sortear(date) from anon, public;
grant execute on function public.carbo_atend_monit_sortear(date) to authenticated, service_role;

-- Um item, com o que ler: a conversa da janela, ou a linha do tempo do caso.
-- Gestor vê qualquer um; o atendente vê o DELE, e só depois de avaliado.
create or replace function public.carbo_atend_monit_item(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  x        public.carbo_atend_monitorias%rowtype;
  v_gestor boolean := coalesce(public.carbo_atend_gestao_pode(), false);
  v_cont   jsonb;
  v_crit   jsonb;
begin
  select * into x from public.carbo_atend_monitorias where id = p_id;
  if not found then
    raise exception 'Monitoria não encontrada.' using errcode = 'P0002';
  end if;
  if not v_gestor and not (x.user_id = auth.uid() and x.status = 'avaliada'
                           and coalesce(public.carbo_tem_app(array['carbo_atendimento']), false)) then
    raise exception 'Sem permissão para ver esta monitoria.' using errcode = '42501';
  end if;

  if x.item_tipo = 'conversa' then
    select jsonb_build_object('mensagens', coalesce(jsonb_agg(jsonb_build_object(
             'wamid', m.wamid, 'direcao', m.direcao, 'tipo', m.tipo, 'texto', m.texto,
             'ocorrido_em', m.ocorrido_em, 'enviado_por_nome', m.enviado_por_nome,
             'etapa', m.sobre_a_etapa) order by m.ocorrido_em, m.wamid), '[]'::jsonb))
      into v_cont
      from (select c.* from public.carbo_wa_conversas c
             where c.numero_id = x.numero_id and c.wa_id = x.wa_id
               and c.ocorrido_em >= coalesce(x.janela_de, x.encerrado_em - interval '14 days')
               and c.ocorrido_em <= x.encerrado_em + interval '1 minute'
             order by c.ocorrido_em desc limit 400) m;
  else
    select jsonb_build_object(
             'caso', (select jsonb_build_object('id', c.id, 'bling_id', c.bling_id, 'tipo', c.tipo, 'passo', c.passo,
                                                'desfecho', c.desfecho, 'valor', c.valor, 'aberto_em', c.aberto_em,
                                                'encerrado_em', c.encerrado_em, 'pedido_loja', e.pedido_loja)
                        from public.carbo_posvenda_casos c
                        left join public.carbo_esteira_cards e on e.bling_id = c.bling_id
                       where c.id = x.caso_id),
             'historico', (select coalesce(jsonb_agg(jsonb_build_object(
                              'acao', h.acao, 'tipo', h.tipo, 'passo', h.passo, 'opcao', h.opcao,
                              'proximo', h.proximo, 'desfecho', h.desfecho, 'nota', h.nota, 'campos', h.campos,
                              'em', h.em, 'por_nome', pr.full_name) order by h.em, h.id), '[]'::jsonb)
                             from public.carbo_posvenda_caso_hist h
                             left join public.profiles pr on pr.id = h.por
                            where h.caso_id = x.caso_id))
      into v_cont;
  end if;

  if x.status = 'avaliada' then
    v_crit := x.respostas;
  else
    select coalesce(jsonb_agg(jsonb_build_object('criterio_id', k.id, 'titulo', k.titulo, 'descricao', k.descricao,
                                                 'peso', k.peso, 'critico', k.critico) order by k.ordem, k.titulo), '[]'::jsonb)
      into v_crit
      from public.carbo_atend_monit_criterios k where k.ativo;
  end if;

  return jsonb_build_object(
    'id', x.id, 'semana', x.semana, 'user_id', x.user_id,
    'nome', (select full_name from public.profiles where id = x.user_id),
    'item_tipo', x.item_tipo, 'numero_id', x.numero_id, 'wa_id', x.wa_id, 'caso_id', x.caso_id,
    'numero_rotulo', (select n.rotulo from public.carbo_wa_numeros n where n.phone_number_id = x.numero_id),
    'cliente', x.cliente, 'encerrado_em', x.encerrado_em, 'janela_de', x.janela_de,
    'status', x.status, 'nota', x.nota, 'falha_critica', x.falha_critica, 'comentario', x.comentario,
    'avaliador_nome', x.avaliador_nome, 'avaliada_em', x.avaliada_em, 'editada_em', x.editada_em,
    'descarte_motivo', x.descarte_motivo, 'ciente_em', x.ciente_em, 'resposta_atendente', x.resposta_atendente,
    'criterios', v_crit,
    'conteudo', v_cont);
end $$;
revoke execute on function public.carbo_atend_monit_item(uuid) from anon, public;
grant execute on function public.carbo_atend_monit_item(uuid) to authenticated, service_role;

-- Avaliar (ou reavaliar). p_respostas: [{criterio_id, resposta: sim|nao|na, obs}]
create or replace function public.carbo_atend_monit_avaliar(p_id uuid, p_respostas jsonb, p_comentario text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  x       public.carbo_atend_monitorias%rowtype;
  v_resp  jsonb;
  v_nota  numeric;
  v_falha boolean;
  v_falta int;
begin
  perform public.carbo_atend_exige_gestao();
  select * into x from public.carbo_atend_monitorias where id = p_id for update;
  if not found then raise exception 'Monitoria não encontrada.' using errcode = 'P0002'; end if;
  if x.status = 'descartada' then raise exception 'Esta monitoria foi descartada.' using errcode = '22023'; end if;
  if x.user_id = auth.uid() then raise exception 'Você não avalia o próprio atendimento.' using errcode = '42501'; end if;

  -- Na 1ª avaliação os critérios são os ATIVOS; ao reavaliar, os CONGELADOS.
  with crit as (
    select (e->>'criterio_id')::uuid as id, e->>'titulo' as titulo, (e->>'peso')::int as peso,
           (e->>'critico')::boolean as critico, ord
      from jsonb_array_elements(x.respostas) with ordinality as t(e, ord)
     where x.status = 'avaliada'
    union all
    select k.id, k.titulo, k.peso, k.critico, row_number() over (order by k.ordem, k.titulo)
      from public.carbo_atend_monit_criterios k
     where k.ativo and x.status = 'pendente'
  ), ent as (
    select (e->>'criterio_id')::uuid as id, e->>'resposta' as resposta, nullif(btrim(e->>'obs'), '') as obs
      from jsonb_array_elements(coalesce(p_respostas, '[]'::jsonb)) e
  )
  select jsonb_agg(jsonb_build_object('criterio_id', c.id, 'titulo', c.titulo, 'peso', c.peso, 'critico', c.critico,
                                      'resposta', e.resposta, 'obs', left(e.obs, 500)) order by c.ord),
         count(*) filter (where e.resposta is null or e.resposta not in ('sim','nao','na'))
    into v_resp, v_falta
    from crit c left join ent e on e.id = c.id;

  if v_resp is null then raise exception 'O checklist está vazio: cadastre ao menos um critério ativo.' using errcode = '22023'; end if;
  if v_falta > 0 then raise exception 'Responda todos os critérios (faltam %).', v_falta using errcode = '22023'; end if;

  select n.nota, n.falha_critica into v_nota, v_falha from public.carbo_atend_monit_nota(v_resp) n;
  if v_nota is null then raise exception 'Marque Sim ou Não em ao menos um critério.' using errcode = '22023'; end if;

  update public.carbo_atend_monitorias
     set status = 'avaliada', respostas = v_resp, nota = v_nota, falha_critica = v_falha,
         comentario = nullif(btrim(coalesce(p_comentario, '')), ''),
         avaliador = auth.uid(),
         avaliador_nome = (select full_name from public.profiles where id = auth.uid()),
         avaliada_em = coalesce(avaliada_em, now()),
         editada_em = case when x.status = 'avaliada' then now() end,
         -- reavaliou depois da ciência: a pessoa precisa ver de novo
         ciente_em = case when x.status = 'avaliada' then null else ciente_em end
   where id = p_id;
  return jsonb_build_object('ok', true, 'nota', v_nota, 'falha_critica', v_falha);
end $$;
revoke execute on function public.carbo_atend_monit_avaliar(uuid, jsonb, text) from anon, public;
grant execute on function public.carbo_atend_monit_avaliar(uuid, jsonb, text) to authenticated, service_role;

-- Descartar (não serve para avaliar) e sortear outro no lugar.
create or replace function public.carbo_atend_monit_descartar(p_id uuid, p_motivo text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare x public.carbo_atend_monitorias%rowtype; v_sort jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  select * into x from public.carbo_atend_monitorias where id = p_id for update;
  if not found then raise exception 'Monitoria não encontrada.' using errcode = 'P0002'; end if;
  if x.status <> 'pendente' then raise exception 'Só se descarta monitoria ainda não avaliada.' using errcode = '22023'; end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'Diga o motivo.' using errcode = '22023'; end if;
  update public.carbo_atend_monitorias
     set status = 'descartada', descarte_motivo = left(btrim(p_motivo), 500),
         avaliador = auth.uid(), avaliador_nome = (select full_name from public.profiles where id = auth.uid())
   where id = p_id;
  v_sort := public.carbo_atend_monit_sortear_interno(x.semana, auth.uid(), x.user_id);
  return jsonb_build_object('ok', true, 'nova', (v_sort->>'sorteadas')::int);
end $$;
revoke execute on function public.carbo_atend_monit_descartar(uuid, text) from anon, public;
grant execute on function public.carbo_atend_monit_descartar(uuid, text) to authenticated, service_role;

-- Checklist e configuração
create or replace function public.carbo_atend_monit_criterios_lista()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.carbo_atend_exige_gestao();
  return jsonb_build_object(
    'config', (select jsonb_build_object('por_semana', c.por_semana, 'sorteio_automatico', c.sorteio_automatico)
                 from public.carbo_atend_monit_config c where c.id),
    'criterios', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', k.id, 'titulo', k.titulo, 'descricao', k.descricao, 'peso', k.peso,
                     'critico', k.critico, 'ordem', k.ordem, 'ativo', k.ativo)
                   order by k.ativo desc, k.ordem, k.titulo), '[]'::jsonb)
                    from public.carbo_atend_monit_criterios k));
end $$;
revoke execute on function public.carbo_atend_monit_criterios_lista() from anon, public;
grant execute on function public.carbo_atend_monit_criterios_lista() to authenticated, service_role;

-- p_id nulo = critério novo (vai para o fim da lista).
create or replace function public.carbo_atend_monit_criterio_salvar(
  p_id uuid, p_titulo text, p_descricao text, p_peso int, p_critico boolean, p_ativo boolean default true
) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public.carbo_atend_exige_gestao();
  if p_id is null then
    insert into public.carbo_atend_monit_criterios (titulo, descricao, peso, critico, ativo, ordem, atualizado_por)
    values (btrim(p_titulo), nullif(btrim(coalesce(p_descricao, '')), ''), coalesce(p_peso, 1), coalesce(p_critico, false),
            coalesce(p_ativo, true),
            coalesce((select max(ordem) from public.carbo_atend_monit_criterios), 0) + 10, auth.uid())
    returning id into v_id;
  else
    update public.carbo_atend_monit_criterios
       set titulo = btrim(p_titulo), descricao = nullif(btrim(coalesce(p_descricao, '')), ''),
           peso = coalesce(p_peso, peso), critico = coalesce(p_critico, critico), ativo = coalesce(p_ativo, ativo),
           atualizado_em = now(), atualizado_por = auth.uid()
     where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'Critério não encontrado.' using errcode = 'P0002'; end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke execute on function public.carbo_atend_monit_criterio_salvar(uuid, text, text, int, boolean, boolean) from anon, public;
grant execute on function public.carbo_atend_monit_criterio_salvar(uuid, text, text, int, boolean, boolean) to authenticated, service_role;

-- A nova ordem: a lista de ids, de cima para baixo.
create or replace function public.carbo_atend_monit_criterio_ordem(p_ids uuid[])
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.carbo_atend_exige_gestao();
  update public.carbo_atend_monit_criterios k
     set ordem = t.pos * 10, atualizado_em = now(), atualizado_por = auth.uid()
    from unnest(p_ids) with ordinality as t(id, pos)
   where k.id = t.id and k.ordem is distinct from t.pos * 10;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_atend_monit_criterio_ordem(uuid[]) from anon, public;
grant execute on function public.carbo_atend_monit_criterio_ordem(uuid[]) to authenticated, service_role;

create or replace function public.carbo_atend_monit_config_salvar(p_por_semana int, p_sorteio_automatico boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.carbo_atend_exige_gestao();
  update public.carbo_atend_monit_config
     set por_semana = coalesce(p_por_semana, por_semana),
         sorteio_automatico = coalesce(p_sorteio_automatico, sorteio_automatico),
         atualizado_em = now(), atualizado_por = auth.uid()
   where id;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_atend_monit_config_salvar(int, boolean) from anon, public;
grant execute on function public.carbo_atend_monit_config_salvar(int, boolean) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
-- ATENDIMENTO: as MINHAS monitorias (só as avaliadas) e a ciência
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.carbo_atend_minhas_monitorias(p_pagina int default 1, p_por_pagina int default 30)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_eu  uuid := auth.uid();
  v_pp  int  := least(greatest(coalesce(p_por_pagina, 30), 1), 100);
  v_pag int  := greatest(coalesce(p_pagina, 1), 1);
begin
  perform public.carbo_atend_exige_app();
  return jsonb_build_object(
    'a_dar_ciencia', (select count(*) from public.carbo_atend_monitorias
                       where user_id = v_eu and status = 'avaliada' and ciente_em is null),
    'media_4_semanas', (select round(avg(nota), 1) from public.carbo_atend_monitorias
                         where user_id = v_eu and status = 'avaliada'
                           and semana >= public.carbo_atend_semana(public.carbo_atend_hoje()) - 28),
    'total', (select count(*) from public.carbo_atend_monitorias where user_id = v_eu and status = 'avaliada'),
    'pagina', v_pag, 'por_pagina', v_pp,
    'linhas', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', x.id, 'semana', x.semana, 'item_tipo', x.item_tipo, 'cliente', x.cliente,
                  'encerrado_em', x.encerrado_em, 'nota', x.nota, 'falha_critica', x.falha_critica,
                  'avaliada_em', x.avaliada_em, 'ciente_em', x.ciente_em, 'avaliador_nome', x.avaliador_nome)
                 order by x.ciente_em is null desc, x.avaliada_em desc, x.id), '[]'::jsonb)
                 from (select * from public.carbo_atend_monitorias
                        where user_id = v_eu and status = 'avaliada'
                        order by ciente_em is null desc, avaliada_em desc, id
                        offset (v_pag - 1) * v_pp limit v_pp) x));
end $$;
revoke execute on function public.carbo_atend_minhas_monitorias(int, int) from anon, public;
grant execute on function public.carbo_atend_minhas_monitorias(int, int) to authenticated, service_role;

create or replace function public.carbo_atend_monit_ciente(p_id uuid, p_resposta text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_n int;
begin
  perform public.carbo_atend_exige_app();
  update public.carbo_atend_monitorias
     set ciente_em = now(),
         resposta_atendente = coalesce(nullif(btrim(coalesce(p_resposta, '')), ''), resposta_atendente)
   where id = p_id and user_id = auth.uid() and status = 'avaliada' and ciente_em is null;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'Monitoria não encontrada, de outra pessoa ou já com ciência.' using errcode = '22023';
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_atend_monit_ciente(uuid, text) from anon, public;
grant execute on function public.carbo_atend_monit_ciente(uuid, text) to authenticated, service_role;

-- ── O agendamento: segunda, 06:23 de Brasília (09:23 UTC) ───────────────────
do $$
begin
  begin
    perform cron.unschedule('carbo-atend-monitoria-semanal');
  exception when others then null;
  end;
  begin
    perform cron.schedule('carbo-atend-monitoria-semanal', '23 9 * * 1',
                          $c$select public.carbo_atend_monit_sorteio_semanal()$c$);
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261217000000', 'cron carbo-atend-monitoria-semanal', true, 'agendado');
  exception when others then
    raise warning 'cron da monitoria não agendado: %', sqlerrm;
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261217000000', 'cron carbo-atend-monitoria-semanal', false, sqlstate || ' · ' || sqlerrm);
  end;
end $$;

notify pgrst, 'reload schema';
