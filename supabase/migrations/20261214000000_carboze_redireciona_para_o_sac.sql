-- ═══════════════════════════════════════════════════════════════════════════
-- Número dos DISPAROS manda o cliente para o SAC (30/11/2026)
--
-- Decisão do dono do processo (gestor do pós-venda): a célula de atendimento
-- atende SÓ o CarboZé SAC. O CarboZé (1255756280958635) é o número dos avisos
-- do pedido, da recompra e do carrinho — rodízio e atendimento ali não
-- funcionam. Quem escrever nele recebe UMA mensagem padrão com o link do SAC.
--
-- Regras (as do dono do processo):
--   1. Responde a qualquer mensagem do cliente, MENOS a quem está respondendo
--      a uma OFERTA (recompra ou carrinho enviados nos últimos 7 dias): aquilo
--      é venda, não atendimento.
--   2. No máximo 1 vez a cada 24 h por pessoa.
--   3. Se uma PESSOA do time falou nessa conversa nas últimas 24 h, não
--      interrompe: o atendimento pontual no número dos disparos continua.
--   4. Só mensagem recente (30 min): reentrega atrasada da Meta não dispara.
--   5. Reação não dispara.
--
-- Depois de enviar, a conversa vai para RESOLVIDA com `origem = 'automatico'` e
-- `marca = false` (molde da limpeza, 20261204): não conta no Painel do
-- atendimento como "fechada sem resposta" de ninguém, e não tira reclamação do
-- Pós-venda. Se o cliente escrever de novo no mesmo dia, ela reabre como
-- trabalho — a segunda mensagem é de quem precisa mesmo.
--
-- ⚠️ NASCE DESLIGADO (`ativo = false`). Ligar é o BLOCO de
-- `supabase/consultas/carboze_redireciona_sac.sql`, depois de aprovar o texto.
-- ⚠️ Quem envia é o `whatsapp-meta-webhook` (na hora em que a mensagem chega);
-- quem DECIDE é o banco (`carbo_wa_redirecionar_decidir`), com trava por
-- pessoa (advisory lock) e o registro que impede o segundo envio.
-- ⚠️ Tolerante onde mexe em coisa viva: o que não achar AVISA em
-- `carbo_migracao_log` e segue.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── 1. O cadastro ─────────────────────────────────────────────────────────
create table if not exists public.carbo_wa_redirecionamento (
  numero_id      text primary key references public.carbo_wa_numeros(phone_number_id),
  para_numero_id text not null references public.carbo_wa_numeros(phone_number_id),
  -- `{link}` vira https://wa.me/<número do destino>; `{nome}`, o primeiro nome.
  texto          text not null,
  ativo          boolean not null default false,
  intervalo      interval not null default interval '24 hours',
  oferta_dias    int not null default 7,
  atualizado_em  timestamptz not null default now()
);
alter table public.carbo_wa_redirecionamento enable row level security;
drop policy if exists carbo_wa_redirecionamento_le on public.carbo_wa_redirecionamento;
create policy carbo_wa_redirecionamento_le on public.carbo_wa_redirecionamento
  for select to authenticated using ((select public.carbo_e_time_interno()));
grant select on public.carbo_wa_redirecionamento to authenticated;

insert into public.carbo_wa_redirecionamento (numero_id, para_numero_id, texto)
select '1255756280958635', '1347087218483622',
       'Oi{nome}! Este número é só para os avisos automáticos dos seus pedidos 📦' || E'\n\n'
       || 'Para dúvidas, reclamações ou qualquer ajuda, fale com o nosso SAC — lá uma pessoa do nosso time te atende:' || E'\n'
       || '{link}'
 where exists (select 1 from public.carbo_wa_numeros where phone_number_id = '1255756280958635')
   and exists (select 1 from public.carbo_wa_numeros where phone_number_id = '1347087218483622')
on conflict (numero_id) do nothing;

-- ── 2. O registro dos envios (e a trava contra o segundo) ─────────────────
create table if not exists public.carbo_wa_redirecionamento_envios (
  id              bigint generated always as identity primary key,
  numero_id       text not null,
  wa_id           text not null,
  wamid_gatilho   text not null unique,
  decidido_em     timestamptz not null default now(),
  wamid_resposta  text,
  erro            text
);
create index if not exists carbo_wa_redirecionamento_envios_par_idx
  on public.carbo_wa_redirecionamento_envios (numero_id, wa_id, decidido_em desc);
alter table public.carbo_wa_redirecionamento_envios enable row level security;
drop policy if exists carbo_wa_redirecionamento_envios_le on public.carbo_wa_redirecionamento_envios;
create policy carbo_wa_redirecionamento_envios_le on public.carbo_wa_redirecionamento_envios
  for select to authenticated using ((select public.carbo_e_time_interno()));
grant select on public.carbo_wa_redirecionamento_envios to authenticated;

-- ── 3. A decisão ──────────────────────────────────────────────────────────
-- Devolve {"texto": …} quando é para enviar (e já registra), ou null.
create or replace function public.carbo_wa_redirecionar_decidir(p_numero_id text, p_wa_id text, p_wamid text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c        public.carbo_wa_redirecionamento%rowtype;
  m        record;
  v_digs   text;
  v_nome   text;
  v_texto  text;
begin
  select * into c from public.carbo_wa_redirecionamento where numero_id = p_numero_id and ativo;
  if not found then return null; end if;

  select tipo, ocorrido_em into m from public.carbo_wa_mensagens
   where wamid = p_wamid and direcao = 'entrada';
  if not found or m.tipo = 'reaction' or m.ocorrido_em < now() - interval '30 minutes' then
    return null;
  end if;

  -- Uma decisão por pessoa por vez: duas mensagens no mesmo segundo não
  -- passam as duas pela regra das 24 h.
  perform pg_advisory_xact_lock(hashtext('carbo_wa_redireciona:' || p_numero_id || ':' || p_wa_id));

  if exists (select 1 from public.carbo_wa_redirecionamento_envios e
              where e.numero_id = p_numero_id and e.wa_id = p_wa_id
                and e.decidido_em > now() - c.intervalo) then
    return null;
  end if;

  -- Respondendo a uma OFERTA (recompra ou carrinho) — é venda.
  if exists (select 1 from public.carbo_msg_envios v
              where v.wa_id = p_wa_id and v.numero_id = p_numero_id
                and (v.etapa like 'recompra%' or v.etapa like 'carrinho%')
                and coalesce(v.enviado_em, v.detectado_em) > now() - make_interval(days => c.oferta_dias)) then
    return null;
  end if;

  -- Alguém do time está falando com ele por aqui.
  if exists (select 1 from public.carbo_wa_mensagens s
              where s.numero_id = p_numero_id and s.wa_id = p_wa_id
                and s.direcao = 'saida' and s.enviado_por is not null
                and s.ocorrido_em > now() - interval '24 hours') then
    return null;
  end if;

  select regexp_replace(coalesce(numero_exibicao, ''), '\D', '', 'g') into v_digs
    from public.carbo_wa_numeros where phone_number_id = c.para_numero_id;
  if coalesce(v_digs, '') = '' then return null; end if;
  if v_digs !~ '^55' then v_digs := '55' || v_digs; end if;

  select split_part(btrim(nome), ' ', 1) into v_nome
    from public.carbo_wa_contatos where numero_id = p_numero_id and wa_id = p_wa_id;

  v_texto := replace(replace(c.texto, '{link}', 'https://wa.me/' || v_digs),
                     '{nome}', case when coalesce(v_nome, '') = '' then '' else ', ' || initcap(v_nome) end);

  insert into public.carbo_wa_redirecionamento_envios (numero_id, wa_id, wamid_gatilho)
  values (p_numero_id, p_wa_id, p_wamid)
  on conflict (wamid_gatilho) do nothing;
  if not found then return null; end if;

  return jsonb_build_object('texto', v_texto);
end $$;

-- ── 4. O desfecho: grava e, se saiu, marca a conversa como resolvida ──────
create or replace function public.carbo_wa_redirecionar_concluir(
  p_wamid_gatilho text, p_wamid_resposta text, p_erro text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e record;
begin
  update public.carbo_wa_redirecionamento_envios
     set wamid_resposta = p_wamid_resposta, erro = p_erro
   where wamid_gatilho = p_wamid_gatilho
  returning numero_id, wa_id into e;
  if not found or p_wamid_resposta is null then return; end if;

  perform set_config('carbo.origem_atendimento', 'automatico', true);
  insert into public.carbo_wa_atendimento (numero_id, wa_id, status, desde, atualizado_em, atualizado_por)
  values (e.numero_id, e.wa_id, 'resolvido', now(), now(), null)
  on conflict (numero_id, wa_id) do update set
    status = 'resolvido', desde = now(), atualizado_em = now(), atualizado_por = null;
  perform set_config('carbo.origem_atendimento', '', true);
end $$;

revoke execute on function public.carbo_wa_redirecionar_decidir(text, text, text) from public, anon, authenticated;
revoke execute on function public.carbo_wa_redirecionar_concluir(text, text, text) from public, anon, authenticated;
grant execute on function public.carbo_wa_redirecionar_decidir(text, text, text) to service_role;
grant execute on function public.carbo_wa_redirecionar_concluir(text, text, text) to service_role;

-- ── 5. O histórico aceita a origem "automatico", com marca = false ────────
do $do$
declare
  r     record;
  v_def text;
  v_n   int;
begin
  begin
    for r in
      select con.conname from pg_constraint con
       where con.conrelid = 'public.carbo_wa_atendimento_hist'::regclass
         and con.contype = 'c' and pg_get_constraintdef(con.oid) ilike '%origem%'
    loop
      execute format('alter table public.carbo_wa_atendimento_hist drop constraint %I', r.conname);
    end loop;
    alter table public.carbo_wa_atendimento_hist
      add constraint carbo_wa_atendimento_hist_origem_check
      check (origem in ('tela', 'retrato', 'resolvidas', 'limpeza', 'automatico'));

    v_def := pg_get_functiondef('public.carbo_wa_atendimento_registra()'::regprocedure);
    if v_def ~ $p$not in \('limpeza', 'automatico'\)$p$ then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261214000000', 'carbo_wa_atendimento_registra', true, 'já tratava automatico');
    else
      select count(*) into v_n from regexp_matches(v_def,
        $p$coalesce\(current_setting\('carbo\.origem_atendimento', true\), ''\)\s*<>\s*'limpeza'$p$, 'g');
      if v_n <> 1 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261214000000', 'carbo_wa_atendimento_registra', false,
                v_n || ' ocorrências do teste da limpeza (esperado 1): automatico contaria como marca');
      else
        insert into public.carbo_backup_funcoes(funcao, definicao)
        values ('carbo_wa_atendimento_registra', v_def);
        v_def := regexp_replace(v_def,
          $p$coalesce\(current_setting\('carbo\.origem_atendimento', true\), ''\)\s*<>\s*'limpeza'$p$,
          $r$coalesce(current_setting('carbo.origem_atendimento', true), '') not in ('limpeza', 'automatico')$r$);
        execute v_def;
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261214000000', 'carbo_wa_atendimento_registra', true, 'automatico com marca = false');
      end if;
    end if;
  exception when others then
    raise warning 'histórico de status não aprendeu "automatico": %', sqlerrm;
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261214000000', 'carbo_wa_atendimento_registra', false, sqlstate || ' · ' || sqlerrm);
  end;
end $do$;

comment on table public.carbo_wa_redirecionamento is
  'Número que manda o cliente para outro (o CarboZé dos disparos → o SAC). Uma mensagem padrão, 1x a cada `intervalo` por pessoa, nunca a quem responde a uma oferta (recompra/carrinho) em `oferta_dias` nem a quem está falando com alguém do time. Nasce DESLIGADO. Quem envia é o whatsapp-meta-webhook; quem decide, carbo_wa_redirecionar_decidir (20261214).';
