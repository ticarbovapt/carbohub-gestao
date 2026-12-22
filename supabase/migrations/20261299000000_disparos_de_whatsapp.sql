-- ═══════════════════════════════════════════════════════════════════════════
-- Disparos de WhatsApp — campanha para um PÚBLICO, com modelo aprovado na Meta
-- (22/12/2026)
--
-- Pedido do dono do processo: uma tela no Admin onde ele escolhe o modelo já
-- aprovado, o público (carrinho abandonado não recuperado, quem já comprou,
-- recompra), testa no próprio celular e dispara. O que sai aparece nas
-- Conversas do Atendimento, para quem atende saber o que o cliente recebeu.
--
-- ── Por que tabelas PRÓPRIAS, e não `carbo_msg_envios` ──────────────────────
-- `carbo_msg_envios` é (pedido, etapa): a campanha é por PESSOA, não por
-- pedido, e cada campanha exigiria etapa nova no CHECK, linha em
-- `carbo_msg_templates` e um `bling_id` inventado — que a fila, a Esteira e
-- as Conversas leriam como pedido. Aqui a lista é FOTO do público no instante
-- em que o disparo é criado (`carbo_campanha_destinatarios`, uma linha por
-- pessoa = uma mensagem por pessoa por disparo), e nada da fila é tocado.
--
-- ── Como aparece na conversa ────────────────────────────────────────────────
-- Cada envio grava o balão em `carbo_wa_mensagens` (saída, tipo `template`,
-- sem autor) — a MESMA marca do aviso automático: não conta como resposta de
-- gente, e a conversa fica entre as quietas até o cliente escrever. Entregue,
-- lido e falhou chegam pelo webhook de sempre (`carbo_msg_status_meta`, que já
-- atualiza `carbo_wa_mensagens` pelo wamid).
--
-- ── Travas ──────────────────────────────────────────────────────────────────
--   · só quem tem o Admin cria, testa e dispara (`carbo_exige_app`);
--   · "não contatar" sai da lista na criação E de novo antes de cada rodada;
--   · número com a nota caindo na Meta (ou com o comercial pausado) ESPERA;
--   · só entre `hora_inicio` e `hora_fim` de Brasília;
--   · a Meta recusando a maior parte do que sai PAUSA o disparo sozinho;
--   · envio interrompido no meio vira `falhou` (indeterminado), nunca reenvia.
-- Nada dispara sozinho: o disparo nasce `rascunho` e só anda com o Iniciar.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_campanhas (
  id              uuid primary key default gen_random_uuid(),
  nome            text not null,
  numero_id       text not null,
  modelo_nome     text not null,
  modelo_idioma   text not null default 'pt_BR',
  -- Espelho do corpo aprovado: é o que o balão da conversa mostra.
  modelo_texto    text not null,
  -- [{"nome": "1", "de": "primeiro_nome", "fallback": "tudo bem"}] — o formato
  -- do `montarPayload`. `de` = primeiro_nome | nome | fixo (fixo usa o fallback).
  variaveis       jsonb not null default '[]'::jsonb,
  publico         text not null,
  publico_params  jsonb not null default '{}'::jsonb,
  status          text not null default 'rascunho'
                  check (status in ('rascunho', 'enviando', 'pausado', 'concluido', 'cancelado')),
  -- Por que parou (pausa) e por que não está saindo agora (espera).
  pausa_motivo    text,
  espera_motivo   text,
  por_minuto      integer not null default 40 check (por_minuto between 1 and 120),
  hora_inicio     smallint not null default 8  check (hora_inicio between 0 and 23),
  hora_fim        smallint not null default 21 check (hora_fim between 1 and 24),
  total           integer not null default 0,
  criado_por      uuid,
  criado_por_nome text,
  criado_em       timestamptz not null default now(),
  iniciado_em     timestamptz,
  iniciado_por    uuid,
  concluido_em    timestamptz,
  atualizado_em   timestamptz not null default now()
);

create table if not exists public.carbo_campanha_destinatarios (
  disparo_id  uuid not null references public.carbo_campanhas(id) on delete cascade,
  -- `carbo_fone_chave`: DDD + 8 dígitos. É a PESSOA.
  chave       text not null,
  telefone    text not null,
  nome        text,
  origem      text,
  ordem       integer not null default 0,
  status      text not null default 'pendente'
              check (status in ('pendente', 'enviando', 'enviado', 'falhou', 'pulado')),
  motivo      text,
  erro_codigo integer,
  tentativas  smallint not null default 0,
  pegou_em    timestamptz,
  enviado_em  timestamptz,
  wamid       text,
  wa_id       text,
  primary key (disparo_id, chave)
);

create index if not exists carbo_campanha_dest_fila_idx
  on public.carbo_campanha_destinatarios (disparo_id, status, ordem);
create unique index if not exists carbo_campanha_dest_wamid_uq
  on public.carbo_campanha_destinatarios (wamid) where wamid is not null;
create index if not exists carbo_campanha_dest_wa_idx
  on public.carbo_campanha_destinatarios (wa_id, enviado_em desc) where wa_id is not null;
create index if not exists carbo_campanha_dest_chave_idx
  on public.carbo_campanha_destinatarios (chave, enviado_em desc) where status = 'enviado';

-- Telefone de cliente: sem policy nenhuma. A tela só fala com as funções.
alter table public.carbo_campanhas enable row level security;
alter table public.carbo_campanha_destinatarios enable row level security;
revoke all on public.carbo_campanhas from anon, authenticated;
revoke all on public.carbo_campanha_destinatarios from anon, authenticated;
grant all on public.carbo_campanhas to service_role;
grant all on public.carbo_campanha_destinatarios to service_role;


-- ── O público ───────────────────────────────────────────────────────────────
-- Uma linha por PESSOA (chave do telefone), só da loja própria (Nuvemshop e
-- PayT): marketplace não entrega o contato do comprador para isto.
--   carrinho  abandonou e NÃO comprou depois (pelo telefone ou pelo e-mail)
--   clientes  já compraram
--   recompra  a última compra foi há mais de `sem_comprar_dias`
--   todos     clientes + carrinhos não recuperados
-- `dias` (opcional) = só quem comprou/abandonou nos últimos N dias.
-- ⚠️ Cada cruzamento é por IGUALDADE (telefone, e-mail), nunca `OR` num join:
-- com `OR` o Postgres compara tudo contra tudo.
create or replace function public.carbo_campanha_publico_base(p_publico text, p_params jsonb)
returns table (chave text, telefone text, nome text, origem text, quando timestamptz)
language sql stable security definer
set search_path = public
as $$
  with par as (
    select case when nullif(p_params ->> 'dias', '') is null then null
                else now() - make_interval(days => (p_params ->> 'dias')::int) end as desde,
           now() - make_interval(days => coalesce(nullif(p_params ->> 'sem_comprar_dias', '')::int, 30)) as corte
  ),
  compras as materialized (
    select public.carbo_fone_chave(o.cliente_fone) as k, o.cliente_fone as fone,
           o.cliente_nome as nm, o.ordered_at as em, lower(btrim(o.cliente_email)) as email
      from public.ecommerce_orders o
     where o.platform in ('nuvemshop', 'payt')
       and public.ecommerce_status_e_venda(o.status)
  ),
  clientes as (
    select c.k,
           (array_agg(c.fone order by c.em desc))[1] as fone,
           (array_agg(c.nm order by c.em desc) filter (where nullif(btrim(c.nm), '') is not null))[1] as nm,
           max(c.em) as ultima
      from compras c
     where c.k ~ '^[1-9][0-9]{9}$'
     group by c.k
  ),
  compra_k as (select c.k, max(c.em) as ultima from compras c where c.k is not null group by c.k),
  compra_e as (select c.email, max(c.em) as ultima from compras c where coalesce(c.email, '') <> '' group by c.email),
  carrinhos as (
    select public.carbo_fone_chave(c.telefone) as k, c.telefone as fone, c.cliente as nm,
           c.abandonado_em as em, lower(btrim(c.email)) as email
      from public.nuvemshop_carrinhos c
     where c.completado_em is null
       and nullif(btrim(c.telefone), '') is not null
  ),
  carr_l as (
    select c.k, c.fone, c.nm, c.em,
           coalesce(ck.ultima > c.em, false) or coalesce(ce.ultima > c.em, false) as recuperado
      from carrinhos c
      left join compra_k ck on ck.k = c.k
      left join compra_e ce on ce.email = c.email
     where c.k ~ '^[1-9][0-9]{9}$'
  ),
  carr as (
    select c.k,
           (array_agg(c.fone order by c.em desc))[1] as fone,
           (array_agg(c.nm order by c.em desc) filter (where nullif(btrim(c.nm), '') is not null))[1] as nm,
           max(c.em) as ultima,
           (array_agg(c.recuperado order by c.em desc))[1] as recuperado
      from carr_l c
     group by c.k
  ),
  juntos as (
    select cl.k, cl.fone, cl.nm, 'cliente'::text as origem, cl.ultima, 1 as prio
      from clientes cl, par
     where p_publico in ('clientes', 'recompra', 'todos')
       and (p_publico <> 'recompra' or cl.ultima < par.corte)
       and (par.desde is null or cl.ultima >= par.desde)
    union all
    select ca.k, ca.fone, ca.nm, 'carrinho'::text, ca.ultima, 2
      from carr ca, par
     where p_publico in ('carrinho', 'todos')
       and not ca.recuperado
       and (par.desde is null or ca.ultima >= par.desde)
  )
  select distinct on (j.k) j.k, j.fone, nullif(btrim(j.nm), ''), j.origem, j.ultima
    from juntos j
   order by j.k, j.prio;
$$;

-- O público com as duas exclusões MARCADAS (a prévia conta, a criação tira).
create or replace function public.carbo_campanha_publico_marcado(p_publico text, p_params jsonb)
returns table (chave text, telefone text, nome text, origem text, quando timestamptz,
               bloqueado boolean, recente boolean)
language sql stable security definer
set search_path = public
as $$
  with base as materialized (
    select * from public.carbo_campanha_publico_base(p_publico, coalesce(p_params, '{}'::jsonb))
  ),
  nao as materialized (
    select n.chave from public.carbo_wa_nao_contatar n where n.removido_em is null
  ),
  rec as materialized (
    select distinct d.chave
      from public.carbo_campanha_destinatarios d
     where coalesce(nullif(p_params ->> 'pular_dias', '')::int, 0) > 0
       and d.status = 'enviado'
       and d.enviado_em > now() - make_interval(days => coalesce(nullif(p_params ->> 'pular_dias', '')::int, 0))
  )
  select b.chave, b.telefone, b.nome, b.origem, b.quando,
         (n.chave is not null) as bloqueado,
         (r.chave is not null) as recente
    from base b
    left join nao n on n.chave = b.chave
    left join rec r on r.chave = b.chave;
$$;

revoke all on function public.carbo_campanha_publico_base(text, jsonb) from public, anon, authenticated;
revoke all on function public.carbo_campanha_publico_marcado(text, jsonb) from public, anon, authenticated;
grant execute on function public.carbo_campanha_publico_base(text, jsonb) to service_role;
grant execute on function public.carbo_campanha_publico_marcado(text, jsonb) to service_role;


-- ── Quem pode ───────────────────────────────────────────────────────────────
create or replace function public.carbo_campanha_pode()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.carbo_tem_app(array['carbo_admin']);
$$;
revoke all on function public.carbo_campanha_pode() from public, anon;
grant execute on function public.carbo_campanha_pode() to authenticated, service_role;


-- ── A prévia: quantos são, e quem fica de fora ──────────────────────────────
create or replace function public.carbo_campanha_previa(p_publico text, p_params jsonb default '{}'::jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare v jsonb;
begin
  perform public.carbo_exige_app(array['carbo_admin']);
  if p_publico is null or p_publico not in ('carrinho', 'clientes', 'recompra', 'todos') then
    raise exception 'Público desconhecido: %', coalesce(p_publico, '(vazio)');
  end if;

  select jsonb_build_object(
           'encontrados',     count(*),
           'nao_contatar',    count(*) filter (where m.bloqueado),
           'recebeu_recente', count(*) filter (where not m.bloqueado and m.recente),
           'total',           count(*) filter (where not m.bloqueado and not m.recente),
           'sem_nome',        count(*) filter (where not m.bloqueado and not m.recente and m.nome is null),
           'clientes',        count(*) filter (where not m.bloqueado and not m.recente and m.origem = 'cliente'),
           'carrinhos',       count(*) filter (where not m.bloqueado and not m.recente and m.origem = 'carrinho'),
           'amostra', coalesce(jsonb_agg(jsonb_build_object(
                         'nome', m.nome, 'telefone', m.telefone, 'origem', m.origem, 'quando', m.quando)
                         order by m.quando desc)
                       filter (where not m.bloqueado and not m.recente and m.rn <= 8), '[]'::jsonb))
    into v
    from (select x.*,
                 row_number() over (partition by (not x.bloqueado and not x.recente) order by x.quando desc) as rn
            from public.carbo_campanha_publico_marcado(p_publico, coalesce(p_params, '{}'::jsonb)) x) m;
  return v;
end $$;


-- ── Criar: grava o disparo (rascunho) e a FOTO do público ───────────────────
create or replace function public.carbo_campanha_criar(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_id      uuid;
  v_n       int;
  v_num     record;
  v_fora    text;
  v_texto   text;
  v_nome    text := btrim(coalesce(p ->> 'nome', ''));
  v_modelo  text := btrim(coalesce(p ->> 'modelo_nome', ''));
  v_idioma  text := coalesce(nullif(btrim(p ->> 'modelo_idioma'), ''), 'pt_BR');
  v_vars    jsonb := coalesce(p -> 'variaveis', '[]'::jsonb);
  v_publico text := p ->> 'publico';
  v_params  jsonb := coalesce(p -> 'params', '{}'::jsonb);
  v_no_texto text[];
  v_dadas    text[];
  v_quem     text;
begin
  perform public.carbo_exige_app(array['carbo_admin']);
  if v_nome = '' then raise exception 'Dê um nome ao disparo.'; end if;
  if v_modelo = '' then raise exception 'Escolha o modelo.'; end if;
  if v_publico is null or v_publico not in ('carrinho', 'clientes', 'recompra', 'todos') then
    raise exception 'Escolha o público.';
  end if;
  if jsonb_typeof(v_vars) <> 'array' then raise exception 'Variáveis inválidas.'; end if;

  select n.phone_number_id, n.rotulo, n.ativo, n.waba_id into v_num
    from public.carbo_wa_numeros n where n.phone_number_id = p ->> 'numero_id';
  if not found then raise exception 'Número de WhatsApp desconhecido.'; end if;
  if not v_num.ativo then raise exception 'O número % está desligado.', v_num.rotulo; end if;

  v_fora := public.carbo_wa_modelo_cabe(v_num.phone_number_id, v_modelo);
  if v_fora is not null then raise exception '%', v_fora; end if;

  select m.texto into v_texto
    from public.carbo_wa_modelos_meta m
   where m.nome = v_modelo and m.idioma = v_idioma
     and (v_num.waba_id is null or m.waba_id = v_num.waba_id)
     and m.status = 'APPROVED'
   limit 1;
  if coalesce(btrim(v_texto), '') = '' then
    raise exception 'O modelo % (%) não está aprovado no catálogo deste número. Atualize a lista de modelos.', v_modelo, v_idioma;
  end if;

  -- Toda variável do corpo precisa de origem, e nenhuma a mais: a Meta recusa
  -- a mensagem inteira quando a contagem não bate (132000).
  select coalesce(array_agg(distinct x.m[1] order by x.m[1]), '{}') into v_no_texto
    from regexp_matches(v_texto, '\{\{\s*([\w.]+)\s*\}\}', 'g') as x(m);
  select coalesce(array_agg(distinct e ->> 'nome' order by e ->> 'nome'), '{}') into v_dadas
    from jsonb_array_elements(v_vars) e;
  if v_no_texto <> v_dadas then
    raise exception 'As variáveis não batem com o modelo: o modelo tem {%} e vieram {%}.',
      array_to_string(v_no_texto, ', '), array_to_string(v_dadas, ', ');
  end if;
  if exists (select 1 from jsonb_array_elements(v_vars) e
              where coalesce(e ->> 'de', '') not in ('primeiro_nome', 'nome', 'fixo')
                 or (e ->> 'de' = 'fixo' and coalesce(btrim(e ->> 'fallback'), '') = '')) then
    raise exception 'Cada variável precisa de uma origem (nome do cliente ou um texto fixo).';
  end if;

  select coalesce(nullif(btrim(pr.full_name), ''), 'alguém') into v_quem
    from public.profiles pr where pr.id = auth.uid();

  insert into public.carbo_campanhas
    (nome, numero_id, modelo_nome, modelo_idioma, modelo_texto, variaveis, publico, publico_params,
     por_minuto, criado_por, criado_por_nome)
  values
    (v_nome, v_num.phone_number_id, v_modelo, v_idioma, v_texto, v_vars, v_publico, v_params,
     least(120, greatest(1, coalesce(nullif(p ->> 'por_minuto', '')::int, 40))), auth.uid(), v_quem)
  returning id into v_id;

  insert into public.carbo_campanha_destinatarios (disparo_id, chave, telefone, nome, origem, ordem)
  select v_id, m.chave, m.telefone, m.nome, m.origem,
         row_number() over (order by m.quando desc, m.chave)
    from public.carbo_campanha_publico_marcado(v_publico, v_params) m
   where not m.bloqueado and not m.recente;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'Este público está vazio.'; end if;

  update public.carbo_campanhas set total = v_n where id = v_id;
  return jsonb_build_object('id', v_id, 'total', v_n);
end $$;


-- ── Iniciar, pausar, cancelar, excluir ──────────────────────────────────────
create or replace function public.carbo_campanha_acao(p_id uuid, p_acao text, p_total int default null)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  c      public.carbo_campanhas%rowtype;
  v_quem text;
begin
  perform public.carbo_exige_app(array['carbo_admin']);
  select * into c from public.carbo_campanhas where id = p_id for update;
  if not found then raise exception 'Disparo não encontrado.'; end if;
  select coalesce(nullif(btrim(pr.full_name), ''), 'alguém') into v_quem
    from public.profiles pr where pr.id = auth.uid();

  if p_acao = 'iniciar' then
    if c.status not in ('rascunho', 'pausado') then
      raise exception 'Este disparo está % e não pode ser iniciado.', c.status;
    end if;
    -- A confirmação da tela mostra o tamanho da lista; se não for o desta
    -- linha, quem clicou confirmou outra coisa.
    if p_total is distinct from c.total then
      raise exception 'A lista deste disparo tem % pessoas, e a tela confirmou %. Abra o disparo de novo.', c.total, coalesce(p_total::text, 'nenhuma');
    end if;
    update public.carbo_campanhas
       set status = 'enviando', pausa_motivo = null, espera_motivo = null,
           iniciado_em = coalesce(iniciado_em, now()), iniciado_por = coalesce(iniciado_por, auth.uid()),
           atualizado_em = now()
     where id = p_id;

  elsif p_acao = 'pausar' then
    if c.status <> 'enviando' then raise exception 'Este disparo não está enviando.'; end if;
    update public.carbo_campanhas
       set status = 'pausado', pausa_motivo = 'pausado por ' || coalesce(v_quem, 'alguém'),
           espera_motivo = null, atualizado_em = now()
     where id = p_id;

  elsif p_acao = 'cancelar' then
    if c.status not in ('rascunho', 'enviando', 'pausado') then
      raise exception 'Este disparo já está %.', c.status;
    end if;
    update public.carbo_campanha_destinatarios
       set status = 'pulado', motivo = 'disparo cancelado'
     where disparo_id = p_id and status = 'pendente';
    update public.carbo_campanhas
       set status = 'cancelado', pausa_motivo = 'cancelado por ' || coalesce(v_quem, 'alguém'),
           espera_motivo = null, concluido_em = now(), atualizado_em = now()
     where id = p_id;

  elsif p_acao = 'excluir' then
    if c.status <> 'rascunho' then
      raise exception 'Só rascunho pode ser excluído; disparo que já saiu fica como registro.';
    end if;
    delete from public.carbo_campanhas where id = p_id;
    return jsonb_build_object('ok', true, 'excluido', true);

  else
    raise exception 'Ação desconhecida: %', coalesce(p_acao, '(vazia)');
  end if;

  return (select jsonb_build_object('ok', true, 'status', k.status) from public.carbo_campanhas k where k.id = p_id);
end $$;


-- ── A lista de disparos ─────────────────────────────────────────────────────
create or replace function public.carbo_campanha_lista()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
begin
  perform public.carbo_exige_app(array['carbo_admin']);
  return coalesce((
    select jsonb_agg(l.linha order by l.criado_em desc)
      from (
        select c.criado_em,
               jsonb_build_object(
                 'id', c.id, 'nome', c.nome, 'status', c.status,
                 'pausa_motivo', c.pausa_motivo, 'espera_motivo', c.espera_motivo,
                 'numero_id', c.numero_id, 'numero', n.rotulo,
                 'modelo_nome', c.modelo_nome, 'publico', c.publico, 'publico_params', c.publico_params,
                 'total', c.total, 'criado_em', c.criado_em, 'criado_por_nome', c.criado_por_nome,
                 'iniciado_em', c.iniciado_em, 'concluido_em', c.concluido_em,
                 'enviados',  coalesce(k.enviados, 0),
                 'falharam',  coalesce(k.falharam, 0),
                 'pulados',   coalesce(k.pulados, 0),
                 'na_fila',   coalesce(k.na_fila, 0)) as linha
          from public.carbo_campanhas c
          left join public.carbo_wa_numeros n on n.phone_number_id = c.numero_id
          left join lateral (
            select count(*) filter (where d.status = 'enviado') as enviados,
                   count(*) filter (where d.status = 'falhou')  as falharam,
                   count(*) filter (where d.status = 'pulado')  as pulados,
                   count(*) filter (where d.status in ('pendente', 'enviando')) as na_fila
              from public.carbo_campanha_destinatarios d where d.disparo_id = c.id
          ) k on true
         order by c.criado_em desc
         limit 200
      ) l), '[]'::jsonb);
end $$;


-- ── Um disparo aberto: os números de verdade ────────────────────────────────
-- Entregue, lido e falhou depois de aceito vêm de `carbo_wa_mensagens` (é lá
-- que o webhook da Meta grava), pelo wamid. "Respondeu" = mensagem do cliente
-- naquele número depois do envio.
create or replace function public.carbo_campanha_situacao(p_status text, p_msg_status text)
returns text language sql immutable as $$
  select case when p_status = 'enviado'
              then case p_msg_status when 'lido' then 'lido' when 'entregue' then 'entregue'
                                     when 'falhou' then 'falhou' else 'enviado' end
              when p_status = 'enviando' then 'pendente'
              else p_status end;
$$;

create or replace function public.carbo_campanha_detalhe(p_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  c public.carbo_campanhas%rowtype;
  v_num record;
  v_cont jsonb;
  v_falhas jsonb;
begin
  perform public.carbo_exige_app(array['carbo_admin']);
  select * into c from public.carbo_campanhas where id = p_id;
  if not found then return null; end if;
  select n.rotulo, n.numero_exibicao, n.qualidade, n.qualidade_limite into v_num
    from public.carbo_wa_numeros n where n.phone_number_id = c.numero_id;

  with l as materialized (
    select public.carbo_campanha_situacao(d.status, m.status) as situacao,
           d.status, coalesce(d.erro_codigo, m.erro_codigo) as codigo,
           coalesce(nullif(d.motivo, ''), nullif(m.erro_detalhe, '')) as motivo,
           (d.status = 'enviado' and exists (
              select 1 from public.carbo_wa_mensagens e
               where e.wa_id = d.wa_id and e.numero_id = c.numero_id
                 and e.direcao = 'entrada' and e.ocorrido_em > d.enviado_em)) as respondeu
      from public.carbo_campanha_destinatarios d
      left join public.carbo_wa_mensagens m on m.wamid = d.wamid
     where d.disparo_id = p_id
  )
  select jsonb_build_object(
           'na_fila',    count(*) filter (where l.situacao = 'pendente'),
           'aceitos',    count(*) filter (where l.status = 'enviado'),
           'enviado',    count(*) filter (where l.situacao = 'enviado'),
           'entregue',   count(*) filter (where l.situacao in ('entregue', 'lido')),
           'lido',       count(*) filter (where l.situacao = 'lido'),
           'falhou',     count(*) filter (where l.situacao = 'falhou'),
           'pulado',     count(*) filter (where l.situacao = 'pulado'),
           'respondeu',  count(*) filter (where l.respondeu)),
         (select coalesce(jsonb_agg(jsonb_build_object('motivo', f.motivo, 'codigo', f.codigo, 'qtd', f.qtd)
                                    order by f.qtd desc), '[]'::jsonb)
            from (select coalesce(l2.motivo, 'sem detalhe') as motivo, l2.codigo, count(*) as qtd
                    from l l2 where l2.situacao in ('falhou', 'pulado')
                   group by 1, 2 order by 3 desc limit 12) f)
    into v_cont, v_falhas
    from l;

  return jsonb_build_object(
    'id', c.id, 'nome', c.nome, 'status', c.status,
    'pausa_motivo', c.pausa_motivo, 'espera_motivo', c.espera_motivo,
    'numero_id', c.numero_id, 'numero', v_num.rotulo, 'numero_exibicao', v_num.numero_exibicao,
    'qualidade', v_num.qualidade, 'limite', v_num.qualidade_limite,
    'modelo_nome', c.modelo_nome, 'modelo_idioma', c.modelo_idioma, 'modelo_texto', c.modelo_texto,
    'variaveis', c.variaveis, 'publico', c.publico, 'publico_params', c.publico_params,
    'por_minuto', c.por_minuto, 'hora_inicio', c.hora_inicio, 'hora_fim', c.hora_fim,
    'total', c.total, 'criado_em', c.criado_em, 'criado_por_nome', c.criado_por_nome,
    'iniciado_em', c.iniciado_em, 'concluido_em', c.concluido_em,
    'contagem', v_cont, 'falhas', v_falhas);
end $$;


-- ── As pessoas de um disparo, em páginas ────────────────────────────────────
create or replace function public.carbo_campanha_pessoas(
  p_id uuid, p_filtro text default 'todos', p_pagina int default 1, p_por_pagina int default 50)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_num text;
  v_pp  int := least(200, greatest(1, coalesce(p_por_pagina, 50)));
  v_pg  int := greatest(1, coalesce(p_pagina, 1));
  v     jsonb;
begin
  perform public.carbo_exige_app(array['carbo_admin']);
  select numero_id into v_num from public.carbo_campanhas where id = p_id;
  if not found then return jsonb_build_object('total', 0, 'linhas', '[]'::jsonb); end if;

  with l as materialized (
    select d.chave, d.nome, d.telefone, d.origem, d.ordem, d.enviado_em, d.wa_id,
           public.carbo_campanha_situacao(d.status, m.status) as situacao,
           coalesce(d.erro_codigo, m.erro_codigo) as codigo,
           coalesce(nullif(d.motivo, ''), nullif(m.erro_detalhe, '')) as motivo,
           m.entregue_em, m.lido_em,
           (d.status = 'enviado' and exists (
              select 1 from public.carbo_wa_mensagens e
               where e.wa_id = d.wa_id and e.numero_id = v_num
                 and e.direcao = 'entrada' and e.ocorrido_em > d.enviado_em)) as respondeu
      from public.carbo_campanha_destinatarios d
      left join public.carbo_wa_mensagens m on m.wamid = d.wamid
     where d.disparo_id = p_id
  ),
  f as (
    select * from l
     where coalesce(p_filtro, 'todos') = 'todos'
        or (p_filtro = 'respondeu' and l.respondeu)
        or (p_filtro = 'entregue' and l.situacao in ('entregue', 'lido'))
        or (p_filtro not in ('respondeu', 'entregue') and l.situacao = p_filtro)
  )
  select jsonb_build_object(
           'total', (select count(*) from f),
           'linhas', coalesce((
             select jsonb_agg(to_jsonb(x) - 'ordem' order by x.ordem)
               from (select * from f order by f.ordem limit v_pp offset (v_pg - 1) * v_pp) x), '[]'::jsonb))
    into v;
  return v;
end $$;


-- ── O robô: pegar a próxima leva ────────────────────────────────────────────
-- `p_pausados` = {"<numero_id>": "motivo"} — quem decide a pausa por qualidade
-- é a função (a mesma regra do comercial da fila, `comercialPausado`).
create or replace function public.carbo_campanha_pegar(p_limite int default 120, p_pausados jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  c        record;
  v_out    jsonb := '[]'::jsonb;
  v_lote   jsonb;
  v_resto  int := greatest(1, coalesce(p_limite, 120));
  v_hora   int := extract(hour from now() at time zone 'America/Sao_Paulo');
  v_n      int;
  v_ativo  boolean;
  v_espera text;
  v_f      record;
begin
  -- Pego e não registrado há mais de 10 min: a função caiu no meio. A mensagem
  -- PODE ter saído — por isso não volta à fila (oferta em dobro é pior).
  update public.carbo_campanha_destinatarios
     set status = 'falhou', motivo = 'indeterminado: o envio foi interrompido antes de registrar'
   where status = 'enviando' and pegou_em < now() - interval '10 minutes';

  for c in select * from public.carbo_campanhas where status = 'enviando' order by iniciado_em loop
    exit when v_resto <= 0;

    select n.ativo into v_ativo from public.carbo_wa_numeros n where n.phone_number_id = c.numero_id;
    v_espera := case
      when not coalesce(v_ativo, false) then 'o número está desligado'
      when p_pausados ? c.numero_id then coalesce(p_pausados ->> c.numero_id, 'comercial pausado neste número')
      when v_hora < c.hora_inicio or v_hora >= c.hora_fim
        then format('fora do horário de envio (%sh às %sh)', c.hora_inicio, c.hora_fim)
      else null end;
    if v_espera is not null then
      update public.carbo_campanhas set espera_motivo = v_espera, atualizado_em = now()
       where id = c.id and espera_motivo is distinct from v_espera;
      continue;
    end if;

    -- A Meta aceita no envio e recusa DEPOIS (webhook). Se a maior parte do
    -- que saiu está voltando recusada, parar é o que preserva o número.
    select count(*) as n, count(*) filter (where m.status = 'falhou') as f,
           mode() within group (order by m.erro_codigo) filter (where m.status = 'falhou') as cod
      into v_f
      from (select d.wamid from public.carbo_campanha_destinatarios d
             where d.disparo_id = c.id and d.status = 'enviado'
               and d.enviado_em < now() - interval '3 minutes'
             order by d.enviado_em desc limit 100) u
      join public.carbo_wa_mensagens m on m.wamid = u.wamid;
    if v_f.n >= 50 and v_f.f >= v_f.n * 0.6 then
      update public.carbo_campanhas
         set status = 'pausado', espera_motivo = null, atualizado_em = now(),
             pausa_motivo = format('pausado sozinho: a Meta recusou %s das últimas %s mensagens%s',
                                   v_f.f, v_f.n, case when v_f.cod is null then '' else ' (código ' || v_f.cod || ')' end)
       where id = c.id;
      continue;
    end if;

    -- Quem entrou em "não contatar" depois de a lista ser montada.
    update public.carbo_campanha_destinatarios d
       set status = 'pulado', motivo = 'não contatar'
     where d.disparo_id = c.id and d.status = 'pendente'
       and exists (select 1 from public.carbo_wa_nao_contatar n
                    where n.chave = d.chave and n.removido_em is null);

    with alvo as (
      select d.chave from public.carbo_campanha_destinatarios d
       where d.disparo_id = c.id and d.status = 'pendente'
       order by d.ordem
       limit least(v_resto, c.por_minuto)
       for update skip locked
    ), pego as (
      update public.carbo_campanha_destinatarios d
         set status = 'enviando', pegou_em = now(), tentativas = d.tentativas + 1
        from alvo a
       where d.disparo_id = c.id and d.chave = a.chave
      returning d.chave, d.telefone, d.nome, d.ordem
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'disparo_id', c.id, 'disparo', c.nome, 'numero_id', c.numero_id,
             'modelo_nome', c.modelo_nome, 'modelo_idioma', c.modelo_idioma,
             'modelo_texto', c.modelo_texto, 'variaveis', c.variaveis,
             'chave', p.chave, 'telefone', p.telefone, 'nome', p.nome) order by p.ordem), '[]'::jsonb),
           count(*)
      into v_lote, v_n
      from pego p;

    if v_n = 0 then
      -- Nada pendente: se também não há envio em andamento, acabou.
      if not exists (select 1 from public.carbo_campanha_destinatarios d
                      where d.disparo_id = c.id and d.status in ('pendente', 'enviando')) then
        update public.carbo_campanhas
           set status = 'concluido', concluido_em = now(), espera_motivo = null, atualizado_em = now()
         where id = c.id;
      end if;
      continue;
    end if;

    update public.carbo_campanhas set espera_motivo = null, atualizado_em = now()
     where id = c.id and espera_motivo is not null;
    v_out := v_out || v_lote;
    v_resto := v_resto - v_n;
  end loop;

  return v_out;
end $$;


-- ── O robô: registrar o desfecho de UMA pessoa ──────────────────────────────
-- `p_resultado`: enviado · falhou · pulado · repetir (transitório: volta à
-- fila até 3 tentativas).
create or replace function public.carbo_campanha_registrar(
  p_id uuid, p_chave text, p_resultado text,
  p_wamid text default null, p_wa_id text default null,
  p_erro_codigo int default null, p_motivo text default null,
  p_texto text default null, p_payload jsonb default null)
returns void
language plpgsql security definer
set search_path = public
as $$
declare v_num text; v_nome text;
begin
  if p_resultado = 'repetir' then
    update public.carbo_campanha_destinatarios
       set status = case when tentativas >= 3 then 'falhou' else 'pendente' end,
           motivo = p_motivo, erro_codigo = p_erro_codigo
     where disparo_id = p_id and chave = p_chave and status = 'enviando';
    return;
  end if;

  if p_resultado = 'enviado' then
    update public.carbo_campanha_destinatarios
       set status = 'enviado', enviado_em = now(), wamid = p_wamid, wa_id = p_wa_id,
           motivo = null, erro_codigo = null
     where disparo_id = p_id and chave = p_chave;
    select numero_id, nome into v_num, v_nome from public.carbo_campanhas where id = p_id;
    -- O balão da conversa. ⚠️ Falha aqui não desfaz o envio (a mensagem já
    -- está com o cliente): fica anotada na linha.
    begin
      if p_wamid is not null and p_wa_id is not null then
        insert into public.carbo_wa_mensagens
          (wamid, wa_id, numero_id, direcao, tipo, texto, status, ocorrido_em, payload)
        values
          (p_wamid, p_wa_id, v_num, 'saida', 'template', p_texto, 'enviado', now(),
           coalesce(p_payload, '{}'::jsonb)
             || jsonb_build_object('automatico', 'campanha', 'campanha_id', p_id, 'campanha', v_nome))
        on conflict (wamid) do nothing;
      end if;
    exception when others then
      update public.carbo_campanha_destinatarios
         set motivo = 'enviado; não gravou na conversa: ' || sqlerrm
       where disparo_id = p_id and chave = p_chave;
    end;
    return;
  end if;

  if p_resultado not in ('falhou', 'pulado') then
    raise exception 'resultado desconhecido: %', p_resultado;
  end if;
  update public.carbo_campanha_destinatarios
     set status = p_resultado, motivo = p_motivo, erro_codigo = p_erro_codigo
   where disparo_id = p_id and chave = p_chave;
end $$;


-- ── O robô: devolver o que não deu tempo, e pausar quando o erro é do disparo ─
create or replace function public.carbo_campanha_devolver(
  p_id uuid, p_chaves text[], p_pausar_motivo text default null)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  update public.carbo_campanha_destinatarios
     set status = 'pendente', pegou_em = null, tentativas = greatest(tentativas - 1, 0)
   where disparo_id = p_id and chave = any (coalesce(p_chaves, '{}')) and status = 'enviando';
  if p_pausar_motivo is not null then
    update public.carbo_campanhas
       set status = 'pausado', pausa_motivo = 'pausado sozinho: ' || p_pausar_motivo,
           espera_motivo = null, atualizado_em = now()
     where id = p_id and status = 'enviando';
  end if;
end $$;


-- ── Quem respondeu a um disparo está falando de venda ───────────────────────
-- O número dos disparos manda quem escreve nele para o SAC, MENOS quem
-- responde a uma oferta. O disparo é oferta.
create or replace function public.carbo_campanha_ofertou(p_numero_id text, p_wa_id text, p_dias int)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.carbo_campanha_destinatarios d
      join public.carbo_campanhas c on c.id = d.disparo_id
     where d.wa_id = p_wa_id and c.numero_id = p_numero_id
       and d.status = 'enviado'
       and d.enviado_em > now() - make_interval(days => coalesce(p_dias, 7)));
$$;


-- ── Permissões: função nova nasce aberta a anon — fecha aqui ────────────────
revoke all on function public.carbo_campanha_previa(text, jsonb) from public, anon;
revoke all on function public.carbo_campanha_criar(jsonb) from public, anon;
revoke all on function public.carbo_campanha_acao(uuid, text, int) from public, anon;
revoke all on function public.carbo_campanha_lista() from public, anon;
revoke all on function public.carbo_campanha_detalhe(uuid) from public, anon;
revoke all on function public.carbo_campanha_pessoas(uuid, text, int, int) from public, anon;
grant execute on function public.carbo_campanha_previa(text, jsonb) to authenticated, service_role;
grant execute on function public.carbo_campanha_criar(jsonb) to authenticated, service_role;
grant execute on function public.carbo_campanha_acao(uuid, text, int) to authenticated, service_role;
grant execute on function public.carbo_campanha_lista() to authenticated, service_role;
grant execute on function public.carbo_campanha_detalhe(uuid) to authenticated, service_role;
grant execute on function public.carbo_campanha_pessoas(uuid, text, int, int) to authenticated, service_role;

revoke all on function public.carbo_campanha_situacao(text, text) from public, anon;
grant execute on function public.carbo_campanha_situacao(text, text) to authenticated, service_role;

revoke all on function public.carbo_campanha_pegar(int, jsonb) from public, anon, authenticated;
revoke all on function public.carbo_campanha_registrar(uuid, text, text, text, text, int, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.carbo_campanha_devolver(uuid, text[], text) from public, anon, authenticated;
revoke all on function public.carbo_campanha_ofertou(text, text, int) from public, anon, authenticated;
grant execute on function public.carbo_campanha_pegar(int, jsonb) to service_role;
grant execute on function public.carbo_campanha_registrar(uuid, text, text, text, text, int, text, text, jsonb) to service_role;
grant execute on function public.carbo_campanha_devolver(uuid, text[], text) to service_role;
grant execute on function public.carbo_campanha_ofertou(text, text, int) to service_role;


-- ── O aviso "fale com o SAC" não vai a quem responde um disparo ─────────────
-- Troca no TEXTO VIVO de `carbo_wa_redirecionar_decidir`. ⚠️ Não aborta: se o
-- texto vivo não for o esperado, fica anotado em `carbo_migracao_log`.
do $do$
declare
  v_def text;
  v_n   int;
begin
  if to_regprocedure('public.carbo_wa_redirecionar_decidir(text,text,text)') is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261299', 'carbo_wa_redirecionar_decidir', false, 'a função não existe');
    return;
  end if;
  v_def := pg_get_functiondef('public.carbo_wa_redirecionar_decidir(text,text,text)'::regprocedure);
  if position('carbo_campanha_ofertou' in v_def) > 0 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261299', 'carbo_wa_redirecionar_decidir', true, 'já considerava os disparos');
    return;
  end if;
  select count(*) into v_n
    from regexp_matches(v_def, 'if\s+exists\s*\(\s*select\s+1\s+from\s+public\.carbo_msg_envios\s+v', 'g');
  if v_n <> 1 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261299', 'carbo_wa_redirecionar_decidir', false,
            format('esperava 1 trecho da oferta e achei %s — quem responde a um disparo recebe o aviso do SAC', v_n));
    return;
  end if;
  v_def := regexp_replace(v_def,
    'if\s+exists\s*\(\s*select\s+1\s+from\s+public\.carbo_msg_envios\s+v',
    'if public.carbo_campanha_ofertou(p_numero_id, p_wa_id, c.oferta_dias) or exists (select 1 from public.carbo_msg_envios v');
  execute v_def;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261299', 'carbo_wa_redirecionar_decidir', true, 'quem responde a um disparo não recebe o aviso do SAC');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261299', 'carbo_wa_redirecionar_decidir', false, sqlerrm);
end $do$;


-- ── O agendamento do robô ───────────────────────────────────────────────────
-- A cada minuto, e SÓ chama a função quando há disparo enviando: sem disparo
-- não sai chamada nenhuma. ⚠️ O segredo é COPIADO de um job que funciona.
do $cron$
declare v_secret text; v_cmd text; j bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job
   where jobname in ('whatsapp-meta-1min', 'bling2-sync-incremental')
     and command ~ 'X-Cron-Secret'
   order by (jobname = 'whatsapp-meta-1min') desc
   limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261299', 'cron whatsapp-disparo-1min', false,
            'Não consegui ler o X-Cron-Secret de um job existente — agende pelo bloco do chat.');
    return;
  end if;
  for j in select jobid from cron.job where jobname = 'whatsapp-disparo-1min' loop
    perform cron.unschedule(j);
  end loop;
  v_cmd := format(
    'select net.http_post(url := %L, headers := jsonb_build_object(%L, %L, %L, %L), body := %L::jsonb, timeout_milliseconds := 58000) as request_id where exists (select 1 from public.carbo_campanhas where status = %L);',
    'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/whatsapp-disparo',
    'Content-Type', 'application/json',
    'X-Cron-Secret', v_secret,
    '{"acao":"drenar","source":"cron"}',
    'enviando'
  );
  perform cron.schedule('whatsapp-disparo-1min', '* * * * *', v_cmd);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261299', 'cron whatsapp-disparo-1min', true, 'agendado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261299', 'cron whatsapp-disparo-1min', false, sqlerrm);
end $cron$;

comment on table public.carbo_campanhas is
  'Disparos de WhatsApp (Admin → Disparos): um modelo aprovado na Meta para um público. Nasce rascunho; só o Iniciar da tela põe para enviar. A tela só fala com as funções carbo_campanha_*.';
comment on table public.carbo_campanha_destinatarios is
  'A FOTO do público de um disparo: uma linha por pessoa (chave do telefone) = no máximo uma mensagem por pessoa por disparo. O robô whatsapp-disparo pega, envia e registra; o balão vai para carbo_wa_mensagens.';
