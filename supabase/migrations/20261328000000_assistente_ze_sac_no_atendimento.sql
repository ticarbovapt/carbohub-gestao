-- ═════════════════════════════════════════════════════════════════════════════
-- Assistente do CarboZé (o Zé) — o SAC chama a pessoa no WhatsApp
-- (29/12/2026)
--
-- Pedido do dono do processo: os caminhos do SAC terminavam com um botão para a
-- pessoa abrir o WhatsApp e escrever, e muita gente não percebia que tinha de
-- fazer isso. Agora o Zé pede o WhatsApp, agradece, e o NOSSO número do SAC
-- manda a primeira mensagem (modelo aprovado na Meta, com botão). O atendimento
-- segue nas Conversas, e um quadro no Atendimento mostra quem foi chamado, quem
-- respondeu e quem não respondeu.
--
--   carbo_assistente_envios            ganha o caminho `sac`, os dados da pessoa,
--                                      a mensagem (`msg_*`) e o desfecho
--   carbo_assistente_mensagem_config   o interruptor, o número e os três modelos
--   carbo_assistente_sac(...)          grava o pedido
--   carbo_assistente_mensagem_reservar/_concluir   manda uma vez, nunca duas
--   carbo_assistente_modelos_ler()     quando reler na Meta se foram aprovados
--   carbo_assistente_engano(...)       "Não fui eu": encerra sem ir para a fila
--   carbo_assistente_sac_quadro/_detalhe/_marcar   a tela do Atendimento
--
-- ⚠️ SÓ SAI COM O MODELO APROVADO (`carbo_wa_modelos_meta`, na conta do número).
--    Sem ele o pedido é gravado do mesmo jeito e o Zé mostra o botão do WhatsApp
--    de antes. Aprovar o modelo é o que liga.
-- ⚠️ ENVIA UMA VEZ: o que ficou sem resposta da Meta vira falha, nunca é
--    reenviado (pode ter saído).
-- ⚠️ Quem digita o telefone é um desconhecido, e pode ser o telefone de outra
--    pessoa. Por isso NADA do que ele escreveu vai na mensagem: só o primeiro
--    nome (limpo) e um assunto da NOSSA lista. O resto é recado interno.
-- ⚠️ A situação do cartão é CALCULADA da conversa do WhatsApp; ninguém arrasta.
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── O que o chat enviou ─────────────────────────────────────────────────────
set local lock_timeout = '5s';
alter table public.carbo_assistente_envios drop constraint if exists carbo_assistente_envios_caminho_check;
alter table public.carbo_assistente_envios
  add constraint carbo_assistente_envios_caminho_check check (caminho in ('parceiro', 'litragem', 'sac'));

alter table public.carbo_assistente_envios
  -- O caminho `sac`: assunto da lista de `zeChat.ts`, e quem é a pessoa.
  add column if not exists assunto        text,
  add column if not exists nome           text,
  add column if not exists telefone       text,
  add column if not exists chave          text,
  -- A mensagem que o nosso número mandou.
  add column if not exists msg_status     text,
  add column if not exists msg_motivo     text,
  add column if not exists msg_modelo     text,
  add column if not exists msg_numero_id  text,
  add column if not exists msg_wa_id      text,
  add column if not exists msg_wamid      text,
  add column if not exists msg_erro       text,
  add column if not exists msg_em         timestamptz,
  -- O desfecho dado no quadro.
  add column if not exists engano         boolean not null default false,
  add column if not exists resolvido_em   timestamptz,
  add column if not exists resolvido_por  uuid,
  add column if not exists resolvido_nota text;

alter table public.carbo_assistente_envios drop constraint if exists carbo_assistente_envios_msg_ck;
alter table public.carbo_assistente_envios
  add constraint carbo_assistente_envios_msg_ck check (
    msg_status is null or msg_status in ('nao_enviada', 'reservada', 'enviada', 'ja_enviada', 'falha'));
alter table public.carbo_assistente_envios drop constraint if exists carbo_assistente_envios_sac_ck;
alter table public.carbo_assistente_envios
  add constraint carbo_assistente_envios_sac_ck check (
    caminho <> 'sac' or (assunto in ('duvida', 'fds', 'pedido', 'produto', 'troca', 'outro',
                                     'carga_onde', 'carga_quando', 'parceiro_produto')
                         and nome is not null and telefone is not null and chave is not null));

create index if not exists carbo_assistente_envios_sac_idx
  on public.carbo_assistente_envios (recebido_em desc) where caminho = 'sac';
create index if not exists carbo_assistente_envios_chave_idx
  on public.carbo_assistente_envios (chave, msg_em desc) where chave is not null;
create index if not exists carbo_assistente_envios_wamid_idx
  on public.carbo_assistente_envios (msg_wamid) where msg_wamid is not null;
create index if not exists carbo_assistente_envios_msg_em_idx
  on public.carbo_assistente_envios (msg_em) where msg_em is not null;
-- Quem abriu o WhatsApp pelo botão é achado pela chave do telefone.
create index if not exists carbo_wa_contatos_chave_idx
  on public.carbo_wa_contatos (public.carbo_fone_chave(wa_id));


-- ── O interruptor, o número e os modelos ────────────────────────────────────
create table if not exists public.carbo_assistente_mensagem_config (
  id               boolean primary key default true check (id),
  -- O interruptor de emergência. Ligado: o que segura o envio é o modelo aprovado.
  ativo            boolean not null default true,
  numero_id        text not null default '1347087218483622',   -- CarboZé SAC, (84) 98175-8713
  modelo_sac       text not null default 'ze_sac_atendimento',
  modelo_fotos     text not null default 'ze_sac_fotos',
  modelo_comercial text not null default 'ze_comercial_recebido',
  idioma           text not null default 'pt_BR',
  teto_por_dia     integer not null default 300,
  teto_por_origem  integer not null default 10,                -- mensagens por hora, do mesmo lugar
  modelos_lidos_em timestamptz,
  atualizado_em    timestamptz not null default now()
);
insert into public.carbo_assistente_mensagem_config (id) values (true) on conflict (id) do nothing;
alter table public.carbo_assistente_mensagem_config enable row level security;
revoke all on public.carbo_assistente_mensagem_config from anon, authenticated;
grant all on public.carbo_assistente_mensagem_config to service_role;
comment on table public.carbo_assistente_mensagem_config is
  'Assistente do CarboZé: por qual número e com quais modelos o SAC chama quem pediu contato no chat. ativo = false desliga na hora.';


-- ── Gravar o pedido (só a edge function chama) ──────────────────────────────
create or replace function public.carbo_assistente_sac(
  p_conversa uuid,
  p_assunto  text,
  p_nome     text,
  p_telefone text,
  p_dados    jsonb,
  p_pagina   text,
  p_origem   text
)
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare
  v_chave text := public.carbo_fone_chave(p_telefone);
  v_n     integer;
begin
  if p_conversa is null or coalesce(btrim(p_nome), '') = '' or v_chave is null
     or p_assunto is null
     or p_assunto not in ('duvida', 'fds', 'pedido', 'produto', 'troca', 'outro',
                          'carga_onde', 'carga_quando', 'parceiro_produto') then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;

  if exists (select 1 from public.carbo_assistente_envios
              where conversa = p_conversa and caminho = 'sac') then
    return jsonb_build_object('ok', true, 'repetido', true);
  end if;

  if p_origem is not null then
    select count(*) into v_n from public.carbo_assistente_envios e
     where e.origem = p_origem and e.recebido_em > now() - interval '1 hour';
    if v_n >= 100 then
      return jsonb_build_object('ok', false, 'motivo', 'limite_da_origem');
    end if;
  end if;

  insert into public.carbo_assistente_envios
    (conversa, caminho, assunto, nome, telefone, chave, dados, pagina, origem)
  values (p_conversa, 'sac', p_assunto, btrim(p_nome), p_telefone, v_chave,
          coalesce(p_dados, '{}'::jsonb), p_pagina, p_origem)
  on conflict (conversa, caminho) do nothing;
  return jsonb_build_object('ok', true);
end $$;


-- ── O recado interno, com o que a pessoa contou ao Zé ───────────────────────
create or replace function public.carbo_assistente_recado(e public.carbo_assistente_envios)
returns void
language plpgsql volatile security definer
set search_path = public
as $$
begin
  if e.caminho <> 'sac' or e.msg_wa_id is null then return; end if;
  insert into public.carbo_wa_notas (numero_id, wa_id, texto, autor, autor_nome)
  values (e.msg_numero_id, e.msg_wa_id, concat_ws(E'\n',
    'Pelo assistente do CarboZé',
    'Assunto: ' || nullif(e.dados ->> 'assunto', ''),
    'Nome: ' || e.nome,
    'Empresa: ' || nullif(e.dados ->> 'empresa', ''),
    'CPF: ' || nullif(e.dados ->> 'cpf', ''),
    'Pedido ou nota: ' || nullif(e.dados ->> 'pedido', ''),
    'Mensagem: ' || nullif(e.dados ->> 'mensagem', '')), null, 'Assistente Zé');
exception when others then
  -- O recado é um extra: sem ele o pedido continua no quadro, com tudo.
  raise warning '[carbo_assistente_recado] %', sqlerrm;
end $$;


-- ── Posso mandar? (reserva antes de chamar a Meta) ──────────────────────────
-- {enviar: true, numero_id, idioma, modelo, nome, assunto, telefone} ou
-- {enviar: false, motivo}. `ja_enviada` = esta pessoa já recebeu a nossa
-- mensagem há pouco: a conversa dela já está aberta.
create or replace function public.carbo_assistente_mensagem_reservar(p_conversa uuid, p_caminho text)
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare
  cfg      public.carbo_assistente_mensagem_config;
  e        public.carbo_assistente_envios;
  ant      public.carbo_assistente_envios;
  v_modelo text;
  v_motivo text;
  v_n      integer;
begin
  select * into e from public.carbo_assistente_envios
   where conversa = p_conversa and caminho = p_caminho for update;
  if not found then return jsonb_build_object('enviar', false, 'motivo', 'sem_registro'); end if;
  if e.msg_status in ('enviada', 'ja_enviada') then
    return jsonb_build_object('enviar', false, 'motivo', 'ja_enviada');
  elsif e.msg_status in ('reservada', 'falha') then
    return jsonb_build_object('enviar', false, 'motivo', e.msg_status);
  end if;

  -- O comercial não guarda nome e telefone na coluna: vêm do que foi enviado.
  if e.chave is null then
    e.nome     := coalesce(e.nome, e.dados ->> 'nome');
    e.telefone := coalesce(e.telefone, e.dados ->> 'whatsapp');
    e.chave    := public.carbo_fone_chave(e.telefone);
    update public.carbo_assistente_envios set nome = e.nome, telefone = e.telefone, chave = e.chave
     where conversa = p_conversa and caminho = p_caminho;
  end if;
  if e.chave is null then return jsonb_build_object('enviar', false, 'motivo', 'sem_telefone'); end if;

  select * into cfg from public.carbo_assistente_mensagem_config where id;
  -- Uma por vez para o mesmo telefone: dois pedidos juntos não mandam duas.
  perform pg_advisory_xact_lock(hashtextextended('carbo_assistente_msg:' || e.chave, 0));

  -- Já chamamos esta pessoa há menos de 12 horas, pelo mesmo time, e ela ainda
  -- não respondeu: a mensagem que está lá serve. ⚠️ Se ela JÁ respondeu, vai uma
  -- nova: a conversa anterior pode estar encerrada, e o pedido sumiria nela.
  select a.* into ant from public.carbo_assistente_envios a
   where a.chave = e.chave and a.msg_status = 'enviada'
     and (a.caminho = 'sac') = (e.caminho = 'sac')
     and a.msg_em > now() - interval '12 hours'
     and not a.engano
     and not exists (select 1 from public.carbo_wa_mensagens m
                      where m.wamid = a.msg_wamid and m.status = 'falhou')
     and not exists (select 1 from public.carbo_wa_mensagens m
                      where m.wa_id = a.msg_wa_id and m.numero_id = a.msg_numero_id
                        and m.direcao = 'entrada' and m.ocorrido_em >= a.msg_em - interval '2 seconds')
   order by a.msg_em desc limit 1;
  if found then
    update public.carbo_assistente_envios
       set msg_status = 'ja_enviada', msg_motivo = null, msg_modelo = ant.msg_modelo,
           msg_numero_id = ant.msg_numero_id, msg_wa_id = ant.msg_wa_id, msg_wamid = ant.msg_wamid, msg_em = ant.msg_em
     where conversa = p_conversa and caminho = p_caminho
    returning * into e;
    perform public.carbo_assistente_recado(e);
    return jsonb_build_object('enviar', false, 'motivo', 'ja_enviada');
  end if;

  v_modelo := case
    when e.caminho <> 'sac' then cfg.modelo_comercial
    when e.assunto in ('produto', 'troca', 'parceiro_produto') then cfg.modelo_fotos
    else cfg.modelo_sac end;
  -- O das fotos ainda em análise não segura o atendimento: vai o comum.
  if v_modelo = cfg.modelo_fotos
     and not public.carbo_vapt_chat_modelo_aprovado(cfg.numero_id, cfg.modelo_fotos, cfg.idioma) then
    v_modelo := cfg.modelo_sac;
  end if;

  if not coalesce(cfg.ativo, false) then
    v_motivo := 'desligado';
  elsif not public.carbo_vapt_chat_modelo_aprovado(cfg.numero_id, v_modelo, cfg.idioma) then
    v_motivo := 'modelo_nao_aprovado';
  -- Quem tocou em "Não fui eu" não é chamado de novo por outro pedido com o número dele.
  elsif exists (select 1 from public.carbo_assistente_envios a
                 where a.chave = e.chave and a.engano and a.msg_em > now() - interval '30 days') then
    v_motivo := 'engano';
  -- "Não contatar" vale para o comercial. No SAC foi a pessoa que pediu atendimento.
  elsif e.caminho <> 'sac' and exists (select 1 from public.carbo_wa_nao_contatar nc
                                        where nc.chave = e.chave and nc.removido_em is null) then
    v_motivo := 'nao_contatar';
  else
    select count(*) into v_n from public.carbo_assistente_envios
     where msg_em > now() - interval '24 hours' and msg_status <> 'ja_enviada';
    if v_n >= cfg.teto_por_dia then v_motivo := 'teto_do_dia'; end if;
    if v_motivo is null and e.origem is not null then
      select count(*) into v_n from public.carbo_assistente_envios
       where origem = e.origem and msg_em > now() - interval '1 hour' and msg_status <> 'ja_enviada';
      if v_n >= cfg.teto_por_origem then v_motivo := 'teto_da_origem'; end if;
    end if;
  end if;

  if v_motivo is not null then
    update public.carbo_assistente_envios set msg_status = 'nao_enviada', msg_motivo = v_motivo
     where conversa = p_conversa and caminho = p_caminho;
    return jsonb_build_object('enviar', false, 'motivo', v_motivo);
  end if;

  update public.carbo_assistente_envios
     set msg_status = 'reservada', msg_motivo = null, msg_modelo = v_modelo,
         msg_numero_id = cfg.numero_id, msg_em = now()
   where conversa = p_conversa and caminho = p_caminho;
  return jsonb_build_object('enviar', true, 'numero_id', cfg.numero_id, 'idioma', cfg.idioma,
    'modelo', v_modelo, 'tipo', case v_modelo when cfg.modelo_sac then 'sac' when cfg.modelo_fotos then 'fotos' else 'comercial' end,
    'nome', e.nome, 'telefone', e.telefone, 'assunto', e.dados ->> 'assunto',
    'corpo', (select m.texto from public.carbo_wa_modelos_meta m
               join public.carbo_wa_numeros n on n.waba_id = m.waba_id and n.phone_number_id = cfg.numero_id
              where m.nome = v_modelo and m.idioma = cfg.idioma limit 1));
end $$;


-- ── O que aconteceu com o envio ─────────────────────────────────────────────
-- Tudo junto: a marca, o balão nas Conversas e o recado interno.
create or replace function public.carbo_assistente_mensagem_concluir(
  p_conversa uuid, p_caminho text, p_wamid text, p_wa_id text, p_texto text, p_payload jsonb, p_erro text)
returns boolean
language plpgsql volatile security definer
set search_path = public
as $$
declare e public.carbo_assistente_envios;
begin
  if coalesce(p_wamid, '') = '' then
    update public.carbo_assistente_envios
       set msg_status = 'falha', msg_erro = left(coalesce(p_erro, 'sem resposta da Meta'), 500)
     where conversa = p_conversa and caminho = p_caminho and msg_status = 'reservada';
    return found;
  end if;

  update public.carbo_assistente_envios
     set msg_status = 'enviada', msg_wamid = p_wamid, msg_wa_id = nullif(p_wa_id, ''), msg_erro = null
   where conversa = p_conversa and caminho = p_caminho and msg_status = 'reservada'
  returning * into e;
  if not found then return false; end if;

  -- Aviso automático (sem autor): não conta como resposta de gente.
  insert into public.carbo_wa_mensagens (wamid, wa_id, numero_id, direcao, tipo, texto, status, ocorrido_em, payload)
  values (p_wamid, e.msg_wa_id, e.msg_numero_id, 'saida', 'template', p_texto, 'enviado', now(),
          coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('automatico', 'assistente_ze', 'conversa_do_ze', p_conversa))
  on conflict (wamid) do nothing;

  if e.caminho = 'sac' then
    perform public.carbo_assistente_recado(e);
  elsif e.lead_id is not null then
    begin
      insert into public.crm_sales_lead_activities
        (lead_id, activity_type, body, status, done_at, created_by, created_by_name)
      values (e.lead_id, 'note', 'O CarboZé avisou no WhatsApp que o time comercial vai chamar.', 'done', now(), null, 'Assistente Zé');
    exception when others then
      raise warning '[carbo_assistente_mensagem_concluir] linha do tempo: %', sqlerrm;
    end;
  end if;
  return true;
end $$;


-- ── Reler os modelos na Meta? ───────────────────────────────────────────────
-- Modelo criado direto no WhatsApp Manager não existe no nosso catálogo até
-- alguém ler. Quem dispara é o próprio pedido que chega: no máximo uma leitura a
-- cada 5 minutos, e só enquanto faltar algum aprovado. Nulo = não precisa.
create or replace function public.carbo_assistente_modelos_ler()
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare cfg public.carbo_assistente_mensagem_config; v_nomes text[]; v_waba text;
begin
  select * into cfg from public.carbo_assistente_mensagem_config where id;
  if not found or not cfg.ativo then return null; end if;
  select array_agg(n) into v_nomes
    from unnest(array[cfg.modelo_sac, cfg.modelo_fotos, cfg.modelo_comercial]) n
   where not public.carbo_vapt_chat_modelo_aprovado(cfg.numero_id, n, cfg.idioma);
  if v_nomes is null then return null; end if;
  select waba_id into v_waba from public.carbo_wa_numeros where phone_number_id = cfg.numero_id;
  if v_waba is null then return null; end if;
  update public.carbo_assistente_mensagem_config set modelos_lidos_em = now()
   where id and (modelos_lidos_em is null or modelos_lidos_em < now() - interval '5 minutes');
  if not found then return null; end if;
  return jsonb_build_object('waba', v_waba, 'nomes', to_jsonb(v_nomes));
end $$;


-- ── "Não fui eu" ────────────────────────────────────────────────────────────
-- Alguém digitou o telefone de outra pessoa. O cartão sai do quadro, a conversa
-- vai para RESOLVIDA (molde da 20261214) e ela não recebe a saudação. Escreveu
-- de novo ⇒ reabre, como qualquer conversa.
create or replace function public.carbo_assistente_engano(p_numero_id text, p_wa_id text, p_wamid text)
returns boolean
language plpgsql volatile security definer
set search_path = public
as $$
declare v_ref text;
begin
  select m.responde_a into v_ref from public.carbo_wa_mensagens m
   where m.wamid = p_wamid and m.numero_id = p_numero_id and m.wa_id = p_wa_id
     and m.direcao = 'entrada' and m.tipo = 'button' and lower(btrim(m.texto)) = 'não fui eu';
  if v_ref is null then return false; end if;
  update public.carbo_assistente_envios
     set engano = true, resolvido_em = coalesce(resolvido_em, now())
   where msg_wamid = v_ref;
  if not found then return false; end if;

  perform set_config('carbo.origem_atendimento', 'automatico', true);
  insert into public.carbo_wa_atendimento (numero_id, wa_id, status, desde, atualizado_em, atualizado_por)
  values (p_numero_id, p_wa_id, 'resolvido', now(), now(), null)
  on conflict (numero_id, wa_id) do update set
    status = 'resolvido', desde = now(), atualizado_em = now(), atualizado_por = null;
  perform set_config('carbo.origem_atendimento', '', true);
  return true;
end $$;


-- ── A situação de cada pedido (o quadro e o detalhe leem daqui) ─────────────
--   chamar       a mensagem não saiu ou não chegou, e a pessoa não escreveu
--   enviada      mensagem entregue à Meta há menos de 24 h, sem resposta
--   sem_resposta passou de 24 h sem resposta
--   respondeu    a pessoa escreveu e ninguém do time respondeu ainda
--   atendimento  alguém do time já respondeu
--   resolvido    marcado aqui, ou a conversa está resolvida nas Conversas
-- ⚠️ Mensagem automática nossa (modelo, saudação) não tem autor: não é resposta.
create or replace function public.carbo_assistente_sac_situacoes(p_desde timestamptz, p_id uuid default null)
returns table (id uuid, situacao text, espera boolean, falhou boolean, wa_id text, ultima_em timestamptz, responsavel_nome text)
language sql stable security definer
set search_path = public
as $$
  select e.conversa,
    case
      when e.resolvido_em is not null then 'resolvido'
      when at.status = 'resolvido' and at.desde >= r.ref
           and (c.entrada is null or c.entrada <= at.desde) then 'resolvido'
      when c.gente is not null then 'atendimento'
      when c.entrada is not null then 'respondeu'
      when e.msg_status in ('enviada', 'ja_enviada') and not coalesce(f.falhou, false) then
        case when e.msg_em > now() - interval '24 hours' then 'enviada' else 'sem_resposta' end
      else 'chamar'
    end,
    c.gente is not null and c.entrada > c.gente,
    e.msg_status = 'falha' or coalesce(f.falhou, false),
    w.wa_id,
    greatest(e.recebido_em, c.entrada, c.gente),
    at.responsavel_nome
  from public.carbo_assistente_envios e
  cross join (select numero_id from public.carbo_assistente_mensagem_config where id) cfg
  cross join lateral (select case when e.msg_status in ('enviada', 'ja_enviada') then e.msg_em else e.recebido_em end as ref,
                             coalesce(e.msg_numero_id, cfg.numero_id) as numero_id) r
  left join lateral (
    -- Mandamos: o wa_id é o que a Meta devolveu. Não mandamos: quem abriu pelo botão, pelo telefone.
    select coalesce(e.msg_wa_id, (select ct.wa_id from public.carbo_wa_contatos ct
                                   where public.carbo_fone_chave(ct.wa_id) = e.chave and ct.numero_id = r.numero_id
                                   order by ct.last_inbound_at desc nulls last limit 1)) as wa_id) w on true
  left join lateral (
    select max(m.ocorrido_em) filter (where m.direcao = 'entrada' and m.tipo <> 'reaction') as entrada,
           max(m.ocorrido_em) filter (where m.direcao = 'saida' and m.enviado_por is not null) as gente
      from public.carbo_wa_mensagens m
     where m.wa_id = w.wa_id and m.numero_id = r.numero_id
       -- A Meta manda a hora em segundos inteiros: sem a folga, a resposta no mesmo segundo se perde.
       and m.ocorrido_em >= r.ref - interval '2 seconds') c on true
  left join lateral (select m.status = 'falhou' as falhou from public.carbo_wa_mensagens m where m.wamid = e.msg_wamid) f on true
  left join public.carbo_wa_atendimento at on at.numero_id = r.numero_id and at.wa_id = w.wa_id
  where e.caminho = 'sac'
    and (p_id is null or e.conversa = p_id)
    and e.recebido_em >= coalesce(p_desde, '-infinity'::timestamptz);
$$;

create or replace function public.carbo_assistente_sac_cartao(
  e public.carbo_assistente_envios, p_situacao text, p_espera boolean, p_falhou boolean, p_ultima timestamptz, p_resp text)
returns jsonb
language sql stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', e.conversa, 'assunto', e.assunto, 'nome', e.nome, 'telefone', e.telefone,
    'empresa', e.dados ->> 'empresa', 'mensagem', e.dados ->> 'mensagem',
    'situacao', p_situacao, 'espera', coalesce(p_espera, false), 'falhou', coalesce(p_falhou, false),
    'engano', e.engano, 'responsavel_nome', p_resp,
    'recebido_em', e.recebido_em, 'ultima_em', p_ultima);
$$;


-- ── O quadro ────────────────────────────────────────────────────────────────
create or replace function public.carbo_assistente_sac_quadro(
  p_dias int default 30, p_busca text default null, p_limite int default 30)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_dias  int  := greatest(1, least(coalesce(p_dias, 30), 365));
  v_lim   int  := greatest(1, least(coalesce(p_limite, 30), 300));
  v_busca text := nullif(btrim(coalesce(p_busca, '')), '');
  v_nome  text;
  v_fone  text;
  v_cols  jsonb;
begin
  perform public.carbo_exige_app(array['carbo_atendimento']);
  if v_busca is not null then
    v_nome := '%' || replace(replace(replace(left(v_busca, 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_fone := nullif(regexp_replace(v_busca, '\D', '', 'g'), '');
    if length(v_fone) < 4 then v_fone := null; end if;
  end if;

  with base as (
    select e as linha, s.*, row_number() over (partition by s.situacao order by s.ultima_em desc, s.id) as pos
      from public.carbo_assistente_sac_situacoes(now() - make_interval(days => v_dias)) s
      join public.carbo_assistente_envios e on e.conversa = s.id and e.caminho = 'sac'
     where v_busca is null
        or e.nome ilike v_nome escape '\'
        or e.dados ->> 'empresa' ilike v_nome escape '\'
        or (v_fone is not null and regexp_replace(e.telefone, '\D', '', 'g') like '%' || v_fone || '%')
  ), col as (
    select b.situacao, count(*) as total,
           jsonb_agg(public.carbo_assistente_sac_cartao(b.linha, b.situacao, b.espera, b.falhou, b.ultima_em, b.responsavel_nome)
                     order by b.pos) filter (where b.pos <= v_lim) as itens
      from base b group by b.situacao
  )
  select coalesce(jsonb_object_agg(situacao, jsonb_build_object('total', total, 'itens', itens)), '{}'::jsonb)
    into v_cols from col;
  return jsonb_build_object('dias', v_dias, 'limite', v_lim, 'colunas', v_cols);
end $$;

create or replace function public.carbo_assistente_sac_detalhe(p_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare v jsonb;
begin
  perform public.carbo_exige_app(array['carbo_atendimento']);
  select public.carbo_assistente_sac_cartao(e, s.situacao, s.espera, s.falhou, s.ultima_em, s.responsavel_nome)
         || jsonb_build_object(
              'cpf', e.dados ->> 'cpf', 'pedido', e.dados ->> 'pedido',
              'wa_id', s.wa_id, 'numero_id', coalesce(e.msg_numero_id, (select numero_id from public.carbo_assistente_mensagem_config where id)),
              'msg_status', e.msg_status, 'msg_motivo', e.msg_motivo, 'msg_em', e.msg_em,
              'msg_erro', coalesce(e.msg_erro, m.erro_detalhe), 'msg_texto', m.texto,
              'entregue_em', m.entregue_em, 'lido_em', m.lido_em,
              'resolvido_em', e.resolvido_em, 'resolvido_nota', e.resolvido_nota,
              'resolvido_por_nome', (select pr.full_name from public.profiles pr where pr.id = e.resolvido_por))
    into v
    from public.carbo_assistente_sac_situacoes(null, p_id) s
    join public.carbo_assistente_envios e on e.conversa = s.id and e.caminho = 'sac'
    left join public.carbo_wa_mensagens m on m.wamid = e.msg_wamid;
  return v;   -- nulo = não existe
end $$;

create or replace function public.carbo_assistente_sac_marcar(p_id uuid, p_resolvido boolean, p_nota text default null)
returns void
language plpgsql volatile security definer
set search_path = public
as $$
declare v_eu uuid := auth.uid();
begin
  perform public.carbo_exige_app(array['carbo_atendimento']);
  if v_eu is null then raise exception 'Sem usuário.' using errcode = '42501'; end if;
  if p_resolvido is null then raise exception 'Diga se foi resolvido.' using errcode = '22023'; end if;
  -- ⚠️ Só o cartão. A situação da conversa continua sendo das Conversas.
  update public.carbo_assistente_envios
     set resolvido_em   = case when p_resolvido then now() end,
         resolvido_por  = case when p_resolvido then v_eu end,
         resolvido_nota = case when p_resolvido then nullif(left(btrim(coalesce(p_nota, '')), 1000), '') end,
         engano         = false
   where conversa = p_id and caminho = 'sac';
  if not found then raise exception 'Pedido não encontrado.' using errcode = 'P0002'; end if;
end $$;


-- ── Permissões: função nova nasce aberta a anon — fecha aqui ────────────────
do $$
declare f text;
begin
  -- Só o servidor.
  foreach f in array array[
    'carbo_assistente_sac(uuid, text, text, text, jsonb, text, text)',
    'carbo_assistente_recado(public.carbo_assistente_envios)',
    'carbo_assistente_mensagem_reservar(uuid, text)',
    'carbo_assistente_mensagem_concluir(uuid, text, text, text, text, jsonb, text)',
    'carbo_assistente_modelos_ler()',
    'carbo_assistente_engano(text, text, text)',
    'carbo_assistente_sac_situacoes(timestamptz, uuid)',
    'carbo_assistente_sac_cartao(public.carbo_assistente_envios, text, boolean, boolean, timestamptz, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- A tela do Atendimento.
  foreach f in array array[
    'carbo_assistente_sac_quadro(int, text, int)',
    'carbo_assistente_sac_detalhe(uuid)',
    'carbo_assistente_sac_marcar(uuid, boolean, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;


-- ── O mapa de uso (segurança) sabe que o Atendimento usa as funções novas ───
do $$
begin
  insert into public.carbo_seg_uso(app, nome) values
    ('atendimento', 'carbo_assistente_sac_quadro'),
    ('atendimento', 'carbo_assistente_sac_detalhe'),
    ('atendimento', 'carbo_assistente_sac_marcar')
  on conflict do nothing;
  perform public.carbo_seg_calcular();
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261328', 'mapa de uso do assistente no Atendimento', true, 'registrado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261328', 'mapa de uso do assistente no Atendimento', false, sqlerrm);
end $$;

notify pgrst, 'reload schema';
