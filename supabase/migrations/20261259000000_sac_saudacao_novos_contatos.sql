-- ═══════════════════════════════════════════════════════════════════════════
-- SAC: saudação automática para quem chega (05/12/2026)
--
-- Pedido do Marketing (demanda "Mensagem de saudação novos contatos"): quem
-- escreve no CarboZé SAC não pode ficar no limbo, sem resposta nenhuma, até
-- uma pessoa pegar a conversa. Uma mensagem padrão diz que ele está na fila e
-- qual é o horário. SÓ no SAC (1347087218483622).
--
-- Regras (molde do redirecionamento do número dos disparos, 20261214):
--   1. Só mensagem do CLIENTE que pede resposta (`carbo_wa_pede_resposta`):
--      reação, figurinha, "ok", "obrigado" e 👍 não disparam.
--   2. No máximo 1 vez a cada 24 h por pessoa.
--   3. Se uma PESSOA do time falou com ele nas últimas 24 h, não manda: a
--      conversa já está andando.
--   4. Só mensagem recente (30 min): reentrega atrasada da Meta não dispara.
--
-- ⚠️ A saudação NÃO é resposta. Ela é gravada como AVISO AUTOMÁTICO
--    (`tipo = 'template'`, sem autor) — a mesma marca que as Conversas, o
--    resumo da lista, a distribuição e o Painel já leem como "não é gente".
--    Gravada como texto comum, ela tiraria o cliente de "Não respondidas" e
--    zeraria o tempo de resposta, que é o contrário do que se quer.
-- ⚠️ NÃO muda status nem dono da conversa.
-- ⚠️ NASCE DESLIGADA (`ativo = false`). Ligar: `supabase/consultas/sac_saudacao.sql`.
-- ⚠️ Quem envia é o `whatsapp-meta-webhook`; quem DECIDE é o banco
--    (`carbo_wa_saudacao_decidir`), com trava por pessoa e o registro que
--    impede o segundo envio.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. O cadastro ─────────────────────────────────────────────────────────
create table if not exists public.carbo_wa_saudacao (
  numero_id      text primary key references public.carbo_wa_numeros(phone_number_id),
  texto          text not null,
  ativo          boolean not null default false,
  intervalo      interval not null default interval '24 hours',
  atualizado_em  timestamptz not null default now()
);
alter table public.carbo_wa_saudacao enable row level security;
drop policy if exists carbo_wa_saudacao_le on public.carbo_wa_saudacao;
create policy carbo_wa_saudacao_le on public.carbo_wa_saudacao
  for select to authenticated using ((select public.carbo_e_time_interno()));
grant select on public.carbo_wa_saudacao to authenticated;

insert into public.carbo_wa_saudacao (numero_id, texto)
select '1347087218483622',
       'Oi! Que bom ter você por aqui 💚' || E'\n\n'
       || 'Recebemos sua mensagem e já está na nossa fila de atendimento. Em breve um dos nossos consultores vai falar com você por aqui mesmo.' || E'\n\n'
       || 'Nosso atendimento funciona de segunda a sexta, das 8h às 17h. Se você escreveu fora desse horário, respondemos no próximo dia útil.'
 where exists (select 1 from public.carbo_wa_numeros where phone_number_id = '1347087218483622')
on conflict (numero_id) do nothing;

-- ── 2. O registro dos envios (e a trava contra o segundo) ─────────────────
create table if not exists public.carbo_wa_saudacao_envios (
  id              bigint generated always as identity primary key,
  numero_id       text not null,
  wa_id           text not null,
  wamid_gatilho   text not null unique,
  decidido_em     timestamptz not null default now(),
  wamid_resposta  text,
  erro            text
);
create index if not exists carbo_wa_saudacao_envios_par_idx
  on public.carbo_wa_saudacao_envios (numero_id, wa_id, decidido_em desc);
alter table public.carbo_wa_saudacao_envios enable row level security;
drop policy if exists carbo_wa_saudacao_envios_le on public.carbo_wa_saudacao_envios;
create policy carbo_wa_saudacao_envios_le on public.carbo_wa_saudacao_envios
  for select to authenticated using ((select public.carbo_e_time_interno()));
grant select on public.carbo_wa_saudacao_envios to authenticated;

-- ── 3. A decisão: {"texto": …} quando é para enviar (e já registra), ou null
create or replace function public.carbo_wa_saudacao_decidir(p_numero_id text, p_wa_id text, p_wamid text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c  public.carbo_wa_saudacao%rowtype;
  m  record;
begin
  select * into c from public.carbo_wa_saudacao where numero_id = p_numero_id and ativo;
  if not found then return null; end if;

  select tipo, texto, ocorrido_em into m from public.carbo_wa_mensagens
   where wamid = p_wamid and direcao = 'entrada' and numero_id = p_numero_id;
  if not found or m.ocorrido_em < now() - interval '30 minutes' then
    return null;
  end if;
  if not public.carbo_wa_pede_resposta(m.tipo, m.texto) then
    return null;
  end if;

  -- Uma decisão por pessoa por vez: três mensagens no mesmo segundo não
  -- passam as três pela regra das 24 h.
  perform pg_advisory_xact_lock(hashtext('carbo_wa_saudacao:' || p_numero_id || ':' || p_wa_id));

  if exists (select 1 from public.carbo_wa_saudacao_envios e
              where e.numero_id = p_numero_id and e.wa_id = p_wa_id
                and e.decidido_em > now() - c.intervalo) then
    return null;
  end if;

  -- Alguém do time já está falando com ele.
  if exists (select 1 from public.carbo_wa_mensagens s
              where s.numero_id = p_numero_id and s.wa_id = p_wa_id
                and s.direcao = 'saida' and s.enviado_por is not null
                and s.ocorrido_em > now() - interval '24 hours') then
    return null;
  end if;

  insert into public.carbo_wa_saudacao_envios (numero_id, wa_id, wamid_gatilho)
  values (p_numero_id, p_wa_id, p_wamid)
  on conflict (wamid_gatilho) do nothing;
  if not found then return null; end if;

  return jsonb_build_object('texto', c.texto);
end $$;

-- ── 4. O desfecho (não mexe em status nem dono da conversa) ───────────────
create or replace function public.carbo_wa_saudacao_concluir(
  p_wamid_gatilho text, p_wamid_resposta text, p_erro text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.carbo_wa_saudacao_envios
     set wamid_resposta = p_wamid_resposta, erro = p_erro
   where wamid_gatilho = p_wamid_gatilho;
$$;

revoke execute on function public.carbo_wa_saudacao_decidir(text, text, text) from public, anon, authenticated;
revoke execute on function public.carbo_wa_saudacao_concluir(text, text, text) from public, anon, authenticated;
grant execute on function public.carbo_wa_saudacao_decidir(text, text, text) to service_role;
grant execute on function public.carbo_wa_saudacao_concluir(text, text, text) to service_role;

comment on table public.carbo_wa_saudacao is
  'Saudação automática de quem escreve no número (o SAC): 1x a cada `intervalo` por pessoa, só mensagem que pede resposta, nunca a quem falou com alguém do time nas últimas 24 h. Gravada como aviso automático (tipo template, sem autor): não conta como resposta. Nasce DESLIGADA. Envia o whatsapp-meta-webhook; decide carbo_wa_saudacao_decidir (20261259).';
