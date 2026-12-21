-- ════════════════════════════════════════════════════════════════════════════
-- Conversas: transferir em LOTE o responsável                    21/12/2026
--
-- Pedido do dono do processo: as conversas que estão SEM DONO ou com ele
-- (gestor) passam para o atendente, nos quatro números. O gestor continua
-- entrando e respondendo, sem ficar como responsável.
--
--   carbo_wa_transferir_alvo(de, sem_dono)       QUAIS conversas (interna)
--   carbo_wa_transferir_lista(de, sem_dono)      a lista, para LER (SQL Editor)
--   carbo_wa_transferir_conversas(de, para, sem_dono, ensaio)
--                                                ensaio (padrão) ou de verdade
--
-- QUAIS entram:
--   · "com a pessoa"  TODA conversa cujo responsável é `p_de`, em qualquer
--                     situação e de qualquer data — inclusive a resolvida,
--                     porque ela REABRE com o mesmo dono quando o cliente
--                     escreve de novo;
--   · "sem dono"      só o que é trabalho AGORA nos números ativos: situação
--                     aberta, em atendimento ou aguardando, como as Conversas
--                     mostram (`carbo_wa_status_agora`). Conversa que só
--                     recebeu aviso, ou resolvida sem dono, fica como está.
--
-- ⚠️ Só troca o RESPONSÁVEL. Não mexe em `status` nem em `desde` de quem já
--    tem linha (a mesma regra do `carbo_wa_definir_responsavel`); conversa sem
--    linha nasce "em atendimento", como o "Atribuir" da tela faz.
-- ⚠️ Só leva quem AINDA está sem dono ou com `p_de` no instante da gravação:
--    o que alguém assumiu entre o ensaio e a transferência não é tomado.
-- ⚠️ No histórico (`carbo_wa_atendimento_hist`) a troca entra com
--    `origem = 'transferencia'`: não é decisão de status de ninguém (as contas
--    de resolvidas/reabertas leem só `origem = 'tela'`), mas é por ela que o
--    Painel da célula sabe de quem é a conversa dali em diante.
-- ⚠️ O que espera resposta AGORA passa a contar para quem recebe (Minha fila,
--    carga, "esperando" do Ao vivo e o tempo de resposta quando for
--    respondida). O que já foi respondido antes não muda de dono.
-- ⚠️ Só pelo SQL Editor (sem usuário): blocos em
--    `supabase/consultas/conversas_transferir_para_atendente.sql`.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. O histórico aceita a origem "transferencia" ──────────────────────────
-- `not valid`: não revalida o que já existe (nunca falha por linha antiga);
-- toda linha NOVA é conferida.
do $do$
declare r record;
begin
  for r in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.carbo_wa_atendimento_hist'::regclass
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ilike '%origem%'
  loop
    execute format('alter table public.carbo_wa_atendimento_hist drop constraint %I', r.conname);
  end loop;
end $do$;

alter table public.carbo_wa_atendimento_hist
  add constraint carbo_wa_atendimento_hist_origem_check
  check (origem in ('tela', 'retrato', 'resolvidas', 'limpeza', 'automatico', 'transferencia'))
  not valid;

-- ── 2. Quais conversas ──────────────────────────────────────────────────────
create or replace function public.carbo_wa_transferir_alvo(p_de uuid, p_sem_dono boolean)
returns table (numero_id text, wa_id text, origem text, situacao text,
               ultima_em timestamptz, espera_desde timestamptz)
language sql stable security definer set search_path = public as $$
  with s as (
    select x.numero_id, x.wa_id, x.status, x.responsavel
      from public.carbo_wa_status_agora() x
  ),
  com_a_pessoa as (
    select a.numero_id::text as numero_id, a.wa_id::text as wa_id, 'com a pessoa'::text as origem,
           coalesce(s.status, a.status)::text as situacao
      from public.carbo_wa_atendimento a
      left join s on s.numero_id = a.numero_id and s.wa_id = a.wa_id
     where p_de is not null and a.responsavel = p_de
  ),
  sem_dono as (
    select s.numero_id::text, s.wa_id::text, 'sem dono'::text, s.status::text
      from s
      join public.carbo_wa_numeros n on n.phone_number_id = s.numero_id and n.ativo
     where coalesce(p_sem_dono, false)
       and s.responsavel is null
       and s.status in ('aberto', 'em_atendimento', 'aguardando')
  ),
  todos as (
    select * from com_a_pessoa
    union all
    select * from sem_dono
  )
  select t.numero_id, t.wa_id, t.origem, t.situacao, r.ultima_em,
         case when t.situacao = 'aberto'
              then (select min(p) from unnest(r.pendentes_em) p
                     where p > coalesce(r.ultima_resposta_em, '-infinity'::timestamptz)) end
    from todos t
    left join public.carbo_wa_resumo r on r.numero_id = t.numero_id and r.wa_id = t.wa_id;
$$;
revoke execute on function public.carbo_wa_transferir_alvo(uuid, boolean) from anon, public, authenticated;

-- ── 3. A lista, para ler antes ──────────────────────────────────────────────
create or replace function public.carbo_wa_transferir_lista(p_de uuid, p_sem_dono boolean default true)
returns table (numero text, cliente text, telefone text, origem text, situacao text,
               ultima_mensagem text, esperando_desde text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    raise exception 'só pelo SQL Editor' using errcode = '42501';
  end if;
  return query
  select coalesce(n.rotulo, t.numero_id)::text,
         coalesce(nullif(btrim(r.cliente_pedido), ''), nullif(btrim(c.nome), ''), '(sem nome)')::text,
         t.wa_id::text,
         t.origem::text,
         (case t.situacao when 'aberto' then 'aberta (espera resposta)'
                          when 'em_atendimento' then 'em atendimento'
                          when 'aguardando' then 'aguardando'
                          when 'resolvido' then 'resolvida'
                          else coalesce(t.situacao, 'sem conversa ativa') end)::text,
         to_char(t.ultima_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')::text,
         to_char(t.espera_desde at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')::text
    from public.carbo_wa_transferir_alvo(p_de, p_sem_dono) t
    left join public.carbo_wa_numeros n on n.phone_number_id = t.numero_id
    left join public.carbo_wa_resumo r on r.numero_id = t.numero_id and r.wa_id = t.wa_id
    left join public.carbo_wa_contatos c on c.numero_id = t.numero_id and c.wa_id = t.wa_id
   order by 1, t.origem, (t.situacao = 'aberto') desc, t.ultima_em desc nulls last;
end $$;
revoke execute on function public.carbo_wa_transferir_lista(uuid, boolean) from anon, public, authenticated;

-- ── 4. O ensaio e a transferência ───────────────────────────────────────────
create or replace function public.carbo_wa_transferir_conversas(
  p_de uuid, p_para uuid, p_sem_dono boolean default true, p_ensaio boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_de_nome   text;
  v_para_nome text;
  v_resumo    jsonb;
  v_total     int;
  v_feitas    int := 0;
begin
  if auth.uid() is not null then
    raise exception 'só pelo SQL Editor' using errcode = '42501';
  end if;
  if p_para is null then
    raise exception 'falta quem recebe (confira o nome no BLOCO 1)';
  end if;
  if p_de is not distinct from p_para then
    raise exception 'quem entrega e quem recebe são a mesma pessoa';
  end if;
  if not exists (select 1 from public.carbo_atend_membros m where m.user_id = p_para and m.ativo) then
    raise exception 'quem recebe não está ativo na Equipe da célula';
  end if;
  if p_de is null and not coalesce(p_sem_dono, false) then
    raise exception 'nada a transferir: sem pessoa de origem e sem as conversas sem dono';
  end if;

  select full_name into v_de_nome   from public.profiles where id = p_de;
  select full_name into v_para_nome from public.profiles where id = p_para;

  -- Ensaio e "de verdade" no mesmo bloco do SQL Editor são UMA transação.
  drop table if exists _carbo_transferir;
  create temp table _carbo_transferir on commit drop as
  select distinct on (t.numero_id, t.wa_id) t.*
    from public.carbo_wa_transferir_alvo(p_de, p_sem_dono) t
   order by t.numero_id, t.wa_id, t.origem;

  select count(*) into v_total from _carbo_transferir;

  select coalesce(jsonb_agg(jsonb_build_object(
           'numero', x.rotulo, 'origem', x.origem, 'situacao', x.situacao, 'conversas', x.n,
           'mais_antiga', x.mais_antiga, 'mais_recente', x.mais_recente)
         order by x.rotulo, x.origem, x.situacao), '[]'::jsonb)
    into v_resumo
    from (
      select coalesce(n.rotulo, l.numero_id) as rotulo, l.origem,
             coalesce(l.situacao, 'sem conversa ativa') as situacao, count(*) as n,
             to_char(min(l.ultima_em) at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') as mais_antiga,
             to_char(max(l.ultima_em) at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as mais_recente
        from _carbo_transferir l
        left join public.carbo_wa_numeros n on n.phone_number_id = l.numero_id
       group by 1, 2, 3
    ) x;

  if not p_ensaio then
    perform set_config('carbo.origem_atendimento', 'transferencia', true);
    insert into public.carbo_wa_atendimento
      (numero_id, wa_id, status, desde, responsavel, responsavel_nome, atualizado_em, atualizado_por)
    select l.numero_id, l.wa_id, 'em_atendimento', now(), p_para, v_para_nome, now(), null
      from _carbo_transferir l
    on conflict (numero_id, wa_id) do update set
      responsavel = excluded.responsavel,
      responsavel_nome = excluded.responsavel_nome,
      atualizado_em = now()
    -- só quem AINDA está sem dono ou com a pessoa de origem
    where public.carbo_wa_atendimento.responsavel is null
       or public.carbo_wa_atendimento.responsavel = p_de;
    get diagnostics v_feitas = row_count;
    perform set_config('carbo.origem_atendimento', '', true);
  end if;

  return jsonb_build_object(
    'ensaio', p_ensaio,
    'de', coalesce(v_de_nome, case when p_de is null then '(ninguém: só as sem dono)' else '(pessoa não encontrada)' end),
    'para', v_para_nome,
    'inclui_sem_dono', coalesce(p_sem_dono, false),
    'conversas', v_total,
    'transferidas', v_feitas,
    'por_numero', v_resumo);
end $$;
revoke execute on function public.carbo_wa_transferir_conversas(uuid, uuid, boolean, boolean) from anon, public, authenticated;

comment on function public.carbo_wa_transferir_conversas(uuid, uuid, boolean, boolean) is
  'Transfere em lote o responsável das conversas (as de uma pessoa e, se pedido, as sem dono que são trabalho agora). Ensaio por padrão. Só pelo SQL Editor.';
