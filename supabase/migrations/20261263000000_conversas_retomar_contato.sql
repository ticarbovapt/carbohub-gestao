-- ═══════════════════════════════════════════════════════════════════════════
-- Conversas: DATA PARA RETOMAR CONTATO (08/12/2026, chamado do Atendimento).
--
-- No painel da conversa, quem atende marca o dia em que precisa voltar a falar
-- com o cliente. A partir desse dia a conversa fica FIXA no topo da lista até
-- alguém do time mandar mensagem para a pessoa — com a janela de 24 h da Meta,
-- o "depois eu chamo" esquecido vira cliente sem resposta.
--
--   carbo_wa_retomar              uma linha por conversa (número + cliente)
--   carbo_wa_retomar_definir()    marca, troca ou tira (dia nulo = tira)
--   carbo_wa_retomadas(numero)    jsonb: os lembretes do número + as conversas
--                                 que já venceram (para a lista fixá-las mesmo
--                                 fora dos 30 dias ou entre as quietas)
--
-- ⚠️ "Feito" NÃO é gravado: é a RESPOSTA DE GENTE (`carbo_wa_resumo.
-- ultima_resposta_em`, a mesma régua do `ehRespostaDeGente` da tela) a partir
-- do começo do dia marcado, em Brasília. Aviso automático não conta; o modelo
-- de retomada mandado pelo botão conta (tem autor). Mensagem de ANTES do dia
-- não tira o lembrete — ele existe para o contato daquele dia.
-- ⚠️ Lista branca nenhuma: o lembrete não manda nada sozinho.
--
-- E o mapa de uso por app (`carbo_seg_uso`) aprende que o Atendimento lê os
-- PDVs (a tela do Sales foi espelhada lá no mesmo dia). Só dados; não aplica.
-- ESPERADO: "Success. No rows returned".
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_wa_retomar (
  numero_id    text not null,
  wa_id        text not null,
  dia          date not null,
  obs          text,
  definido_por uuid references auth.users(id) on delete set null,
  definido_em  timestamptz not null default now(),
  primary key (numero_id, wa_id)
);

comment on table public.carbo_wa_retomar is
  'Dia para retomar contato com o cliente (Conversas). Escrita só por carbo_wa_retomar_definir; "feito" = resposta de gente a partir do dia (carbo_wa_resumo.ultima_resposta_em).';

alter table public.carbo_wa_retomar enable row level security;

drop policy if exists carbo_wa_retomar_ler on public.carbo_wa_retomar;
create policy carbo_wa_retomar_ler on public.carbo_wa_retomar
  for select to authenticated
  using ((select public.carbo_e_time_interno()));

revoke all on public.carbo_wa_retomar from anon, public;
grant select on public.carbo_wa_retomar to authenticated;

do $do$
begin
  alter publication supabase_realtime add table public.carbo_wa_retomar;
exception when others then null;  -- já publicada, ou sem publicação (local)
end $do$;

-- ── Marcar / trocar / tirar ───────────────────────────────────────────────
create or replace function public.carbo_wa_retomar_definir(
  p_numero_id text, p_wa_id text, p_dia date, p_obs text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_eu   uuid := auth.uid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_obs  text := nullif(btrim(coalesce(p_obs, '')), '');
begin
  if v_eu is null or not public.carbo_e_time_interno() then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if coalesce(p_numero_id, '') = '' or coalesce(p_wa_id, '') = '' then
    raise exception 'Conversa não informada' using errcode = '22023';
  end if;

  if p_dia is null then
    delete from public.carbo_wa_retomar where numero_id = p_numero_id and wa_id = p_wa_id;
    return jsonb_build_object('removido', true);
  end if;

  if p_dia < v_hoje then
    raise exception 'A data para retomar já passou.' using errcode = '22023';
  end if;
  if length(coalesce(v_obs, '')) > 500 then
    v_obs := left(v_obs, 500);
  end if;

  insert into public.carbo_wa_retomar (numero_id, wa_id, dia, obs, definido_por, definido_em)
  values (p_numero_id, p_wa_id, p_dia, v_obs, v_eu, now())
  on conflict (numero_id, wa_id) do update
    set dia = excluded.dia, obs = excluded.obs,
        definido_por = excluded.definido_por, definido_em = excluded.definido_em;

  return jsonb_build_object('dia', p_dia, 'obs', v_obs);
end $fn$;

revoke execute on function public.carbo_wa_retomar_definir(text, text, date, text) from anon, public;
grant execute on function public.carbo_wa_retomar_definir(text, text, date, text) to authenticated, service_role;

-- ── Ler ───────────────────────────────────────────────────────────────────
-- `itens`: os lembretes do número AINDA não feitos, mais os feitos de até 7
-- dias (o painel mostra "retomado"). `conversas`: as vencidas e não feitas,
-- no MESMO formato de item da `carbo_wa_caixa_v2` — a lista as fixa no topo
-- mesmo quando estão fora da janela de 30 dias ou entre as quietas.
create or replace function public.carbo_wa_retomadas(p_numero_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $fn$
  with hoje as (
    select (now() at time zone 'America/Sao_Paulo')::date as d
  ), r as (
    select t.*, p.full_name as definido_por_nome, s.ultima_resposta_em,
           (s.ultima_resposta_em is not null
            and s.ultima_resposta_em >= (t.dia::timestamp at time zone 'America/Sao_Paulo')) as feito
      from public.carbo_wa_retomar t
      left join public.profiles p on p.id = t.definido_por
      left join public.carbo_wa_resumo s on s.numero_id = t.numero_id and s.wa_id = t.wa_id
     where (select public.carbo_e_time_interno())
       and t.numero_id = p_numero_id
  ), vivos as (
    select r.* from r, hoje h
     where not r.feito or r.dia >= h.d - 7
  ), vencidas as (
    select l.*, c.nome as nome_whatsapp, c.last_inbound_at,
           a.status as at_status, a.desde as at_desde, a.responsavel, a.responsavel_nome
      from public.carbo_wa_resumo l
      join r on r.numero_id = l.numero_id and r.wa_id = l.wa_id
      cross join hoje h
      left join public.carbo_wa_contatos c on c.numero_id = l.numero_id and c.wa_id = l.wa_id
      left join public.carbo_wa_atendimento a on a.numero_id = l.numero_id and a.wa_id = l.wa_id
     where not r.feito and r.dia <= h.d
  )
  select jsonb_build_object(
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
               'wa_id', v.wa_id, 'dia', v.dia, 'obs', v.obs,
               'definido_em', v.definido_em, 'definido_por_nome', v.definido_por_nome,
               'feito', v.feito, 'ultima_resposta_em', v.ultima_resposta_em)
             order by v.dia, v.wa_id)
        from vivos v), '[]'::jsonb),
    'conversas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'wa_id', l.wa_id, 'numero_id', l.numero_id,
               'ultima_em', l.ultima_em, 'ultima_wamid', l.ultima_wamid, 'ultima_texto', l.ultima_texto,
               'ultima_tipo', l.ultima_tipo, 'ultima_direcao', l.ultima_direcao,
               'ultima_entrada_em', l.ultima_entrada_em, 'ultima_resposta_em', l.ultima_resposta_em,
               'pendentes_em', l.pendentes_em, 'pendentes_pede_em', l.pendentes_pede_em,
               'ultima_pendente_texto', l.ultima_pendente_texto,
               'bling_id', l.bling_id, 'sobre_a_etapa', l.sobre_a_etapa, 'vinculo_exato', l.vinculo_exato,
               'cliente_pedido', l.cliente_pedido, 'nome_whatsapp', l.nome_whatsapp,
               'last_inbound_at', l.last_inbound_at,
               'at_status', l.at_status, 'at_desde', l.at_desde,
               'responsavel', l.responsavel, 'responsavel_nome', l.responsavel_nome,
               'ativa', true,
               'tags', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'nome', t.nome, 'cor', t.cor) order by t.nome)
                                   from public.carbo_wa_conversa_tag ct
                                   join public.carbo_wa_tags t on t.id = ct.tag_id and t.ativo is not false
                                  where ct.numero_id = l.numero_id and ct.wa_id = l.wa_id), '[]'::jsonb))
             order by l.ultima_em desc, l.wa_id)
        from vencidas l), '[]'::jsonb)
  );
$fn$;

revoke execute on function public.carbo_wa_retomadas(text) from anon, public;
grant execute on function public.carbo_wa_retomadas(text) to authenticated, service_role;

comment on function public.carbo_wa_retomadas(text) is
  'Lembretes de retomar contato do número (itens) e as conversas vencidas e não retomadas (conversas, formato da carbo_wa_caixa_v2) — a lista as fixa no topo (20261263).';

-- ── Mapa de uso por app: o Atendimento passou a ter a tela de PDVs ────────
-- (cópia idêntica da do Sales). Sem isto, o dia em que alguém rodar
-- `carbo_seg_aplicar(false)` a tela abriria vazia lá, calada.
insert into public.carbo_seg_uso(app, nome)
select 'atendimento', unnest(array[
  'pdvs', 'carbo_pdvs_painel', 'pdv_produto_mix', 'carbo_pdv_pedidos', 'profiles'
])
on conflict do nothing;

do $$
begin
  perform public.carbo_seg_calcular();
exception when others then
  raise warning 'segurança: recalcular o plano falhou: % (%)', sqlerrm, sqlstate;
end $$;

notify pgrst, 'reload schema';
