-- ═══════════════════════════════════════════════════════════════════════════
-- Disparos: ritmo maior, primeira leva pequena e reenvio do que a Meta segurou
-- (22/12/2026, depois do primeiro teste do dono do processo)
--
-- 1. 40 por minuto era freio demais para uma lista de 1.500: o teto vai a 600
--    e o padrão a 300 (a Cloud API aguenta 80 por SEGUNDO; o que protege o
--    número não é a lentidão, é parar quando a Meta começa a recusar).
-- 2. Por isso a PRIMEIRA leva de cada disparo é de 100 e a pausa automática
--    passa a olhar o que saiu há mais de 45 s (era 3 min): com o ritmo maior,
--    3 minutos eram a lista inteira.
-- 3. `reenviar`: quem a Meta segurou pelo limite de marketing por pessoa
--    (131049) volta à fila — só de dia anterior, no máximo 2 vezes por pessoa.
-- As quatro funções são as da 20261299 com essas trocas.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.carbo_campanha_destinatarios
  add column if not exists reenvios smallint not null default 0;

do $$
declare r record;
begin
  for r in
    select con.conname from pg_constraint con
     where con.conrelid = 'public.carbo_campanhas'::regclass and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ~ 'por_minuto'
  loop
    execute format('alter table public.carbo_campanhas drop constraint %I', r.conname);
  end loop;
  alter table public.carbo_campanhas
    add constraint carbo_campanhas_por_minuto_check check (por_minuto between 1 and 600);
  alter table public.carbo_campanhas alter column por_minuto set default 300;
end $$;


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
     least(600, greatest(1, coalesce(nullif(p ->> 'por_minuto', '')::int, 300))), auth.uid(), v_quem)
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


create or replace function public.carbo_campanha_pegar(p_limite int default 600, p_pausados jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  c        record;
  v_out    jsonb := '[]'::jsonb;
  v_lote   jsonb;
  v_resto  int := greatest(1, coalesce(p_limite, 600));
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
               and d.enviado_em < now() - interval '45 seconds'
             order by d.enviado_em desc limit 200) u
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
       -- A PRIMEIRA leva é pequena (100): dá tempo de a Meta responder antes
       -- de a lista inteira sair. Dali em diante, o ritmo do disparo.
       limit least(v_resto, c.por_minuto,
                   case when exists (select 1 from public.carbo_campanha_destinatarios x
                                      where x.disparo_id = c.id and x.status in ('enviado', 'falhou'))
                        then c.por_minuto else 100 end)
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


create or replace function public.carbo_campanha_acao(p_id uuid, p_acao text, p_total int default null)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  c      public.carbo_campanhas%rowtype;
  v_quem text;
  v_n    int;
  v_hoje timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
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

  elsif p_acao = 'reenviar' then
    -- Só o que a Meta SEGUROU pelo limite de marketing por pessoa (131049), e
    -- só de dia anterior: o limite é dela e libera com o tempo. No máximo 2
    -- reenvios por pessoa, e nunca a quem entrou em "não contatar".
    if c.status not in ('enviando', 'pausado', 'concluido') then
      raise exception 'Este disparo está % e não aceita reenvio.', c.status;
    end if;
    with alvo as (
      select d.chave
        from public.carbo_campanha_destinatarios d
        left join public.carbo_wa_mensagens m on m.wamid = d.wamid
       where d.disparo_id = p_id and d.reenvios < 2
         and ((d.status = 'falhou' and d.erro_codigo = 131049)
           or (d.status = 'enviado' and m.status = 'falhou' and m.erro_codigo = 131049))
         and coalesce(d.enviado_em, d.pegou_em, now()) < v_hoje
         and not exists (select 1 from public.carbo_wa_nao_contatar n
                          where n.chave = d.chave and n.removido_em is null)
    )
    update public.carbo_campanha_destinatarios d
       set status = 'pendente', wamid = null, wa_id = null, enviado_em = null, pegou_em = null,
           tentativas = 0, motivo = null, erro_codigo = null, reenvios = d.reenvios + 1
      from alvo a
     where d.disparo_id = p_id and d.chave = a.chave;
    get diagnostics v_n = row_count;
    if v_n = 0 then
      raise exception 'Ninguém para reenviar agora: o que a Meta segurou hoje só libera amanhã.';
    end if;
    update public.carbo_campanhas
       set status = 'enviando', concluido_em = null, pausa_motivo = null, espera_motivo = null, atualizado_em = now()
     where id = p_id;
    return jsonb_build_object('ok', true, 'status', 'enviando', 'reenviados', v_n);

  else
    raise exception 'Ação desconhecida: %', coalesce(p_acao, '(vazia)');
  end if;

  return (select jsonb_build_object('ok', true, 'status', k.status) from public.carbo_campanhas k where k.id = p_id);
end $$;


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
  v_hoje timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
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
           d.reenvios, coalesce(d.enviado_em, d.pegou_em) as quando,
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
           'respondeu',  count(*) filter (where l.respondeu),
           -- O que a Meta segurou pelo limite de marketing por pessoa (131049):
           -- quantos são, e quantos já dá para reenviar (dia anterior, até 2 vezes).
           'seguradas',   count(*) filter (where l.situacao = 'falhou' and l.codigo = 131049),
           'reenviaveis', count(*) filter (where l.situacao = 'falhou' and l.codigo = 131049
                                             and l.reenvios < 2 and l.quando < v_hoje)),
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
