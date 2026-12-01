-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — SÓ ATENDENTE vira dono por responder, e o painel
-- mostra só a equipe (docs/atendimento-celula/PLANO.md).
--
-- Pedido do dono do processo (01/12/2026): "vc ta me colocando como se eu
-- fosse atendente por eu estar respondendo… eu sou o gestor… se sempre que
-- alguém responder acontecer isso, vai complicar demais" e "garanta que os
-- dropdowns não recomendem passar casos para pessoas que nem têm acesso".
--
--   carbo_atend_e_atendente(uuid)   UMA pergunta: está na equipe, ativo, com papel ATENDENTE
--   carbo_wa_assumir_ao_responder   conversa do WhatsApp: só atendente vira dono ao responder
--   ml_posvenda_resposta_registrar  Mercado Livre: idem
--   trg_posvenda_caso_dono          caso aberto por quem NÃO é atendente nasce SEM dono
--                                   (a distribuição, o "Pegar" ou o "Atribuir" decidem)
--   carbo_wa_atendentes             os dropdowns de "responsável": só quem tem o app Atendimento
--   carbo_atend_celula_painel       "Por atendente" = só a equipe; o "Time" continua sendo
--                                   tudo o que a célula respondeu ao cliente
--
-- ⚠️ "Assumir", "Pegar" e "Atribuir" continuam valendo para QUALQUER pessoa
--    com o app: são escolhas explícitas. O que muda é o AUTOMÁTICO.
-- ⚠️ O que já está no nome de quem não é atendente NÃO é mexido aqui:
--    supabase/consultas/celula_donos_fora_da_equipe.sql mostra e libera.
-- ⚠️ Tolerante: o que não der certo vai a `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create or replace function public.carbo_atend_e_atendente(p_user uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select p_user is not null and exists (
    select 1 from public.carbo_atend_membros m
     where m.user_id = p_user and m.ativo and m.papel = 'atendente');
$$;
revoke execute on function public.carbo_atend_e_atendente(uuid) from anon, public;
-- authenticated: o gatilho do caso chama esta função no papel de quem grava.
grant execute on function public.carbo_atend_e_atendente(uuid) to authenticated, service_role;

-- ── WhatsApp: responder sem dono só dá o dono a ATENDENTE ─────────────────
create or replace function public.carbo_wa_assumir_ao_responder(
  p_numero_id text, p_wa_id text, p_pessoa uuid, p_nome text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.carbo_atend_e_atendente(p_pessoa) then
    insert into public.carbo_wa_atendimento
      (numero_id, wa_id, status, desde, responsavel, responsavel_nome, atualizado_em, atualizado_por)
    values (p_numero_id, p_wa_id, 'em_atendimento', now(), p_pessoa, p_nome, now(), p_pessoa)
    on conflict (numero_id, wa_id) do update set
      responsavel = p_pessoa, responsavel_nome = p_nome,
      atualizado_em = now(), atualizado_por = p_pessoa
    where carbo_wa_atendimento.responsavel is null;
  else
    -- Gestor (ou quem não está na equipe): a conversa fica em atendimento,
    -- SEM dono — quem cuida continua sendo decisão da distribuição.
    insert into public.carbo_wa_atendimento
      (numero_id, wa_id, status, desde, atualizado_em, atualizado_por)
    values (p_numero_id, p_wa_id, 'em_atendimento', now(), now(), p_pessoa)
    on conflict (numero_id, wa_id) do nothing;
  end if;
end $$;
revoke execute on function public.carbo_wa_assumir_ao_responder(text, text, uuid, text) from anon, public, authenticated;
grant execute on function public.carbo_wa_assumir_ao_responder(text, text, uuid, text) to service_role;

-- ── Mercado Livre: idem ───────────────────────────────────────────────────
create or replace function public.ml_posvenda_resposta_registrar(
  p_tipo text, p_ref text, p_seller bigint, p_por uuid, p_destino text, p_texto text,
  p_ok boolean, p_http int, p_resposta jsonb)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_dono uuid;
begin
  insert into public.ml_posvenda_respostas (tipo, ref, seller_id, por, destino, texto, ok, http, resposta)
  values (p_tipo, p_ref, p_seller, p_por, p_destino, p_texto, p_ok, p_http, p_resposta);
  if not p_ok or p_por is null or not public.carbo_atend_e_atendente(p_por) then return; end if;
  if p_tipo = 'reclamacao' then
    select responsavel into v_dono from public.ml_posvenda_claims
     where claim_id = p_ref::bigint and seller_id = p_seller for update;
  else
    select responsavel into v_dono from public.ml_posvenda_packs
     where pack_id = p_ref and seller_id = p_seller for update;
  end if;
  if v_dono is null then
    perform public.carbo_atend_dar_ml(p_tipo, p_ref, p_seller, null, p_por, 'assumiu', p_por);
  end if;
end $$;
revoke execute on function public.ml_posvenda_resposta_registrar(text, text, bigint, uuid, text, text, boolean, int, jsonb) from anon, public, authenticated;
grant execute on function public.ml_posvenda_resposta_registrar(text, text, bigint, uuid, text, text, boolean, int, jsonb) to service_role;

-- ── Caso de pós-venda: quem abre só vira dono se for atendente ────────────
create or replace function public.carbo_posvenda_caso_dono()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.responsavel is null and public.carbo_atend_e_atendente(new.aberto_por) then
      new.responsavel := new.aberto_por;
    end if;
  elsif (new.passo, new.tipo, new.status) is distinct from (old.passo, old.tipo, old.status)
        and new.estado is not distinct from old.estado
        and new.estado <> 'em_atendimento' then
    new.estado    := 'em_atendimento';
    new.estado_em := now();
  end if;
  return new;
end $$;
revoke execute on function public.carbo_posvenda_caso_dono() from public, anon, authenticated;

-- ── Os dropdowns de "responsável": só quem tem o app Atendimento ──────────
do $v$
begin
  create or replace view public.carbo_wa_atendentes
  with (security_invoker = true) as
  select p.id as user_id, p.full_name, p.allowed_interfaces
    from public.profiles p
   where public.carbo_interface_e_interna(p.allowed_interfaces)
     and coalesce(p.allowed_interfaces, '{}') && array['carbo_atendimento']
     and coalesce(p.status::text, '') not in ('deleted', 'rejected')
   order by p.full_name nulls last;
  grant select on public.carbo_wa_atendentes to authenticated;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261222000000', 'carbo_wa_atendentes', true, 'só quem tem o app Atendimento');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261222000000', 'carbo_wa_atendentes', false, sqlerrm);
end $v$;

-- ── Painel da célula: "Por atendente" = só a equipe ───────────────────────
-- Troca no TEXTO VIVO: tira o ramo que acrescentava quem trabalhou na célula
-- sem estar na equipe. Não achou o trecho ⇒ AVISA no log e segue.
do $p$
declare
  v_def  text;
  v_novo text;
  v_trecho constant text := '
    union all
    select x.chave::uuid, null, null, false
      from (select distinct chave from linhas
             where chave <> ''*'' and chave ~ ''^[0-9a-f-]{36}$'') x
     where not exists (select 1 from public.carbo_atend_membros m where m.user_id::text = x.chave)';
begin
  select pg_get_functiondef('public.carbo_atend_celula_painel(date, int, text)'::regprocedure) into v_def;
  if position(v_trecho in v_def) = 0 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261222000000', 'carbo_atend_celula_painel', false, 'trecho de quem está fora da equipe não encontrado — nada mudou');
    return;
  end if;
  v_novo := replace(v_def, v_trecho, '');
  execute v_novo;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261222000000', 'carbo_atend_celula_painel', true, 'só a equipe em "Por atendente"');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261222000000', 'carbo_atend_celula_painel', false, sqlerrm);
end $p$;

notify pgrst, 'reload schema';
