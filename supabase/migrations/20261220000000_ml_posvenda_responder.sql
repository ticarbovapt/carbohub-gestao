-- ═══════════════════════════════════════════════════════════════════════════
-- Etapa 5c da célula de atendimento — RESPONDER o Mercado Livre pelo sistema,
-- DONO de cada reclamação/conversa e a DISTRIBUIÇÃO (docs/atendimento-celula/PLANO.md)
--
-- Decisões do dono do processo (01/12/2026):
--   · a conta LogHouse SAI (não vende mais lá e a conta será apagada): o
--     espelho só lê e só mostra o que está em `ml_posvenda_config.contas`;
--   · "segue com o 5c": responder pelo sistema + entrar na distribuição.
--
--   ml_posvenda_config          contas que o espelho lê + o interruptor de responder
--   ml_posvenda_respostas       cada tentativa de resposta (quem, o quê, o que o ML disse)
--   claims/packs.responsavel    o DONO (nasce de quem responde, de "Assumir" ou da distribuição)
--   carbo_atend_filas 'ml_full' fila tipo marketplace (nasce com a distribuição DESLIGADA)
--
-- ⚠️ "Esperando a gente" tem UMA definição, usada na lista, na carga, na
--    distribuição e na Minha fila:
--      reclamação: status 'opened' e o ML diz que a vez é do vendedor
--                  (acao_responsavel = 'seller');
--      conversa:   a ÚLTIMA mensagem é do comprador, nos últimos 30 dias.
--    ⚠️ Não é o "não lida" do ML: aquele só zera quando alguém abre o painel de
--    lá, e responder por aqui não o abre.
-- ⚠️ Responder nasce DESLIGADO (`responder_ativo`): escreve para o cliente no
--    ML, então liga-se pelo SQL, de propósito (supabase/consultas/ml_posvenda_responder.sql).
-- ⚠️ A reclamação do ML NÃO vira caso do roteiro do pós-venda: o ML conduz a
--    reclamação (prazo, mediação, devolução) e um caso paralelo seria a
--    segunda verdade. Ela entra na célula como item próprio (dono, fila,
--    distribuição, Minha fila).
-- ⚠️ Tolerante: o que não der certo vai a `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── Configuração (linha única) ─────────────────────────────────────────────
create table if not exists public.ml_posvenda_config (
  id               boolean primary key default true check (id),
  contas           text[] not null default '{mercadolivre_full}',
  responder_ativo  boolean not null default false,
  atualizado_em    timestamptz not null default now()
);
insert into public.ml_posvenda_config (id) values (true) on conflict (id) do nothing;
alter table public.ml_posvenda_config enable row level security;
revoke all on public.ml_posvenda_config from anon, authenticated;

create or replace function public.ml_posvenda_contas()
returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((select contas from public.ml_posvenda_config where id), '{mercadolivre_full}'::text[]);
$$;
revoke execute on function public.ml_posvenda_contas() from anon, public, authenticated;
grant execute on function public.ml_posvenda_contas() to service_role;

-- ── A LogHouse sai do espelho (a cópia; nada no ML é tocado) ──────────────
do $$
declare v_c int; v_p int;
begin
  delete from public.ml_posvenda_pack_msgs m
   using public.ml_posvenda_packs p
   where p.pack_id = m.pack_id and p.seller_id = m.seller_id
     and p.platform_key <> all (public.ml_posvenda_contas());
  delete from public.ml_posvenda_packs where platform_key <> all (public.ml_posvenda_contas());
  get diagnostics v_p = row_count;
  delete from public.ml_posvenda_claims where platform_key <> all (public.ml_posvenda_contas());
  get diagnostics v_c = row_count;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261220000000', 'LogHouse fora do espelho', true,
          format('%s reclamações e %s conversas apagadas da cópia', v_c, v_p));
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261220000000', 'LogHouse fora do espelho', false, sqlerrm);
end $$;

-- ── Colunas novas ──────────────────────────────────────────────────────────
alter table public.ml_posvenda_claims
  add column if not exists responsavel        uuid,
  add column if not exists responsavel_desde  timestamptz;
alter table public.ml_posvenda_packs
  add column if not exists responsavel         uuid,
  add column if not exists responsavel_desde   timestamptz,
  add column if not exists ultima_de_vendedor  boolean,
  add column if not exists ultimo_comprador_em timestamptz,
  add column if not exists comprador_id        bigint,
  add column if not exists conversa_status     jsonb,
  add column if not exists max_caracteres      int;
create index if not exists ml_posvenda_claims_dono_idx on public.ml_posvenda_claims (responsavel) where responsavel is not null;
create index if not exists ml_posvenda_packs_dono_idx  on public.ml_posvenda_packs (responsavel) where responsavel is not null;

create table if not exists public.ml_posvenda_respostas (
  id          bigserial primary key,
  em          timestamptz not null default now(),
  tipo        text not null check (tipo in ('reclamacao', 'conversa')),
  ref         text not null,
  seller_id   bigint not null,
  por         uuid,
  destino     text,
  texto       text not null,
  ok          boolean not null,
  http        int,
  resposta    jsonb
);
alter table public.ml_posvenda_respostas enable row level security;
revoke all on public.ml_posvenda_respostas from anon, authenticated;
create index if not exists ml_posvenda_respostas_ref_idx on public.ml_posvenda_respostas (tipo, ref, em desc);

-- O resumo da conversa sabe QUEM falou por último e quando o comprador falou.
create or replace function public.ml_posvenda_pack_resumir(p_pack text, p_seller bigint)
returns void
language sql security definer set search_path = public as $$
  update public.ml_posvenda_packs p
     set mensagens           = s.n,
         ultima_msg_em       = s.ultima,
         ultima_de_vendedor  = s.ultima_de_vendedor,
         ultimo_comprador_em = s.comprador_em
    from (select count(*)::int as n,
                 max(enviada_em) as ultima,
                 (array_agg(de_vendedor order by enviada_em desc nulls last, gravada_em desc))[1] as ultima_de_vendedor,
                 max(enviada_em) filter (where de_vendedor is false) as comprador_em
            from public.ml_posvenda_pack_msgs
           where pack_id = p_pack and seller_id = p_seller) s
   where p.pack_id = p_pack and p.seller_id = p_seller;
$$;
revoke execute on function public.ml_posvenda_pack_resumir(text, bigint) from anon, public, authenticated;
grant execute on function public.ml_posvenda_pack_resumir(text, bigint) to service_role;

do $$
declare r record;
begin
  for r in select pack_id, seller_id from public.ml_posvenda_packs where mensagens > 0 loop
    perform public.ml_posvenda_pack_resumir(r.pack_id, r.seller_id);
  end loop;
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261220000000', 'resumo das conversas', false, sqlerrm);
end $$;

-- ── A fila e o registro das atribuições aprendem o ML ─────────────────────
alter table public.carbo_atend_filas add column if not exists plataforma text;
insert into public.carbo_atend_filas (codigo, rotulo, tipo, numero_id, ordem, plataforma)
values ('ml_full', 'Mercado Livre · Full', 'marketplace', null, 30, 'mercadolivre_full')
on conflict (codigo) do nothing;
update public.carbo_atend_filas set plataforma = 'mercadolivre_full'
 where codigo = 'ml_full' and plataforma is null;

alter table public.carbo_atend_atribuicoes
  add column if not exists ml_ref    text,
  add column if not exists ml_seller bigint;
do $$
declare r record;
begin
  for r in select conname from pg_constraint
            where conrelid = 'public.carbo_atend_atribuicoes'::regclass and contype = 'c'
              and (pg_get_constraintdef(oid) like '%item_tipo%' or pg_get_constraintdef(oid) like '%motivo%') loop
    execute format('alter table public.carbo_atend_atribuicoes drop constraint %I', r.conname);
  end loop;
  alter table public.carbo_atend_atribuicoes add constraint carbo_atend_atribuicoes_item_tipo_check
    check (item_tipo in ('conversa', 'caso', 'ml_reclamacao', 'ml_conversa'));
  alter table public.carbo_atend_atribuicoes add constraint carbo_atend_atribuicoes_motivo_check
    check (motivo in ('nova', 'ausente', 'fora_da_equipe', 'redistribuida', 'assumiu'));
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261220000000', 'checks de carbo_atend_atribuicoes', false, sqlerrm);
end $$;

-- ── Dar o item do ML a alguém (ou tirar o dono) ───────────────────────────
create or replace function public.carbo_atend_dar_ml(
  p_tipo text, p_ref text, p_seller bigint, p_de uuid, p_para uuid, p_motivo text, p_por uuid)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_plat text; v_fila text;
begin
  if p_tipo = 'reclamacao' then
    update public.ml_posvenda_claims
       set responsavel = p_para, responsavel_desde = case when p_para is null then null else now() end
     where claim_id = p_ref::bigint and seller_id = p_seller
     returning platform_key into v_plat;
  elsif p_tipo = 'conversa' then
    update public.ml_posvenda_packs
       set responsavel = p_para, responsavel_desde = case when p_para is null then null else now() end
     where pack_id = p_ref and seller_id = p_seller
     returning platform_key into v_plat;
  else
    raise exception 'Tipo desconhecido: %', p_tipo using errcode = '22023';
  end if;
  if v_plat is null then return; end if;

  select codigo into v_fila from public.carbo_atend_filas
   where tipo = 'marketplace' and plataforma = v_plat order by ordem limit 1;
  if v_fila is null then return; end if;

  insert into public.carbo_atend_atribuicoes (fila, item_tipo, ml_ref, ml_seller, de, para, motivo, por)
  values (v_fila, 'ml_' || p_tipo, p_ref, p_seller, p_de, p_para, p_motivo, p_por);
  if p_para is not null then
    update public.carbo_atend_membro_filas set ultima_atribuicao_em = now()
     where user_id = p_para and fila = v_fila;
  end if;
end $$;
revoke execute on function public.carbo_atend_dar_ml(text, text, bigint, uuid, uuid, text, uuid) from anon, public, authenticated;

-- ── Carga: o que a pessoa tem aberto (agora com o ML) ─────────────────────
create or replace function public.carbo_atend_carga(p_user uuid)
returns int
language sql stable security definer set search_path = public as $$
  select (
    select count(*)
      from public.carbo_wa_atendimento a
      join public.carbo_atend_filas f on f.numero_id = a.numero_id and f.tipo = 'whatsapp'
      left join public.carbo_wa_resumo r on r.numero_id = a.numero_id and r.wa_id = a.wa_id
     where a.responsavel = p_user
       and coalesce(r.ultima_em, a.atualizado_em) >= now() - interval '30 days'
       and (a.status not in ('aguardando','resolvido')
            or coalesce(r.ultima_entrada_em > a.desde, false))
  )::int + (
    select count(*)
      from public.carbo_posvenda_casos c
     where c.responsavel = p_user and c.status = 'aberto'
       and coalesce(c.estado, 'em_atendimento') = 'em_atendimento'
  )::int + (
    select count(*)
      from public.ml_posvenda_claims c
     where c.responsavel = p_user and c.status = 'opened' and c.acao_responsavel = 'seller'
  )::int + (
    select count(*)
      from public.ml_posvenda_packs pk
     where pk.responsavel = p_user and pk.ultima_de_vendedor is false
       and pk.ultimo_comprador_em >= now() - interval '30 days'
  )::int;
$$;
revoke execute on function public.carbo_atend_carga(uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_carga(uuid) to service_role;

-- ── O robô da distribuição: casos só na fila 'posvenda', ML na 'marketplace' ──
create or replace function public.carbo_atend_distribuir(p_ensaio boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  f        record;
  r        record;
  v_para   uuid;
  v_res    jsonb := '[]'::jsonb;
  v_dados  int; v_sem int; v_vistos int;
  v_teto   constant int := 300;
begin
  if not pg_try_advisory_xact_lock(hashtext('carbo_atend_distribuir')) then
    return jsonb_build_object('pulou', 'outra rodada em andamento');
  end if;

  for f in select * from public.carbo_atend_filas
            where ativa and distribuicao_ativa order by ordem, codigo loop
    v_dados := 0; v_sem := 0; v_vistos := 0;

    if f.tipo = 'whatsapp' and f.numero_id is not null then
      -- A MESMA régua de "esperando resposta" da aba "Não respondidas"
      -- (carbo_wa_pendentes_por_numero, 20261204). Mudou lá, mude aqui.
      for r in
        select rr.numero_id, rr.wa_id, a.responsavel as dono,
               case when a.responsavel is null then 'nova'
                    else public.carbo_atend_motivo_troca(a.responsavel) end as motivo,
               (select min(t) from unnest(rr.pendentes_em) t) as espera_desde
          from public.carbo_wa_resumo rr
          left join public.carbo_wa_atendimento a on a.numero_id = rr.numero_id and a.wa_id = rr.wa_id
         where rr.numero_id = f.numero_id
           and rr.ultima_em >= now() - interval '30 days'
           and cardinality(rr.pendentes_em) > 0
           and exists (select 1 from unnest(rr.pendentes_em) t
                        where t > coalesce(greatest(rr.ultima_resposta_em,
                                                    case when a.status = 'resolvido' then a.desde end),
                                           '-infinity'::timestamptz))
           and (coalesce(a.status, '') not in ('aguardando', 'resolvido')
                or coalesce(rr.ultima_entrada_em > a.desde, false))
           and (
             (a.responsavel is null
              and (coalesce(rr.ultima_entrada_em, '-infinity') >= coalesce(f.distribuir_desde, 'infinity')
                   or coalesce(a.atualizado_em, '-infinity') >= coalesce(f.distribuir_desde, 'infinity')))
             or (a.responsavel is not null and public.carbo_atend_motivo_troca(a.responsavel) is not null)
           )
         order by espera_desde asc nulls last, rr.wa_id
         limit v_teto
      loop
        v_vistos := v_vistos + 1;
        v_para := public.carbo_atend_escolher(f.codigo, r.dono);
        if v_para is null then
          v_sem := v_sem + 1;
          if r.dono is not null and not p_ensaio then
            perform public.carbo_atend_dar_conversa(f.codigo, r.numero_id, r.wa_id, r.dono, null, r.motivo, null);
          end if;
          continue;
        end if;
        v_dados := v_dados + 1;
        if not p_ensaio then
          perform public.carbo_atend_dar_conversa(f.codigo, r.numero_id, r.wa_id, r.dono, v_para, r.motivo, null);
        end if;
      end loop;

    elsif f.tipo = 'posvenda' then
      for r in
        select c.id, c.responsavel as dono,
               case when c.responsavel is null then 'nova'
                    else public.carbo_atend_motivo_troca(c.responsavel) end as motivo
          from public.carbo_posvenda_casos c
         where c.status = 'aberto'
           and (
             (c.responsavel is null
              and greatest(c.aberto_em, c.atualizado_em) >= coalesce(f.distribuir_desde, 'infinity'))
             or (c.responsavel is not null and public.carbo_atend_motivo_troca(c.responsavel) is not null)
           )
         order by c.aberto_em, c.id
         limit v_teto
      loop
        v_vistos := v_vistos + 1;
        v_para := public.carbo_atend_escolher(f.codigo, r.dono);
        if v_para is null then
          v_sem := v_sem + 1;
          if r.dono is not null and not p_ensaio then
            perform public.carbo_atend_dar_caso(f.codigo, r.id, r.dono, null, r.motivo, null);
          end if;
          continue;
        end if;
        v_dados := v_dados + 1;
        if not p_ensaio then
          perform public.carbo_atend_dar_caso(f.codigo, r.id, r.dono, v_para, r.motivo, null);
        end if;
      end loop;

    elsif f.tipo = 'marketplace' and f.plataforma is not null then
      -- Mercado Livre: o que ESPERA a gente (a régua do cabeçalho desta migração).
      for r in
        select x.* from (
          select 'reclamacao'::text as tipo, c.claim_id::text as ref, c.seller_id, c.responsavel as dono,
                 coalesce(c.last_updated, c.date_created) as quando
            from public.ml_posvenda_claims c
           where c.platform_key = f.plataforma
             and c.status = 'opened' and c.acao_responsavel = 'seller'
             and ((c.responsavel is null
                   and coalesce(c.last_updated, c.date_created, '-infinity') >= coalesce(f.distribuir_desde, 'infinity'))
                  or (c.responsavel is not null and public.carbo_atend_motivo_troca(c.responsavel) is not null))
          union all
          select 'conversa', pk.pack_id, pk.seller_id, pk.responsavel, pk.ultimo_comprador_em
            from public.ml_posvenda_packs pk
           where pk.platform_key = f.plataforma
             and pk.ultima_de_vendedor is false
             and pk.ultimo_comprador_em >= now() - interval '30 days'
             and ((pk.responsavel is null
                   and pk.ultimo_comprador_em >= coalesce(f.distribuir_desde, 'infinity'))
                  or (pk.responsavel is not null and public.carbo_atend_motivo_troca(pk.responsavel) is not null))
        ) x
        order by x.quando nulls last, x.ref
        limit v_teto
      loop
        v_vistos := v_vistos + 1;
        v_para := public.carbo_atend_escolher(f.codigo, r.dono);
        if v_para is null then
          v_sem := v_sem + 1;
          if r.dono is not null and not p_ensaio then
            perform public.carbo_atend_dar_ml(r.tipo, r.ref, r.seller_id, r.dono, null,
                                              public.carbo_atend_motivo_troca(r.dono), null);
          end if;
          continue;
        end if;
        v_dados := v_dados + 1;
        if not p_ensaio then
          perform public.carbo_atend_dar_ml(r.tipo, r.ref, r.seller_id, r.dono, v_para,
                                            case when r.dono is null then 'nova'
                                                 else public.carbo_atend_motivo_troca(r.dono) end, null);
        end if;
      end loop;
    end if;

    v_res := v_res || jsonb_build_object('fila', f.codigo, 'vistos', v_vistos,
                                         'atribuidos', v_dados, 'sem_ninguem', v_sem);
  end loop;

  return jsonb_build_object('ensaio', p_ensaio, 'filas', v_res);
end $$;
revoke execute on function public.carbo_atend_distribuir(boolean) from anon, public, authenticated;
grant execute on function public.carbo_atend_distribuir(boolean) to service_role;

-- ── Redistribuir (Admin): agora leva também o que é do ML ─────────────────
create or replace function public.carbo_atend_redistribuir(p_user uuid, p_ensaio boolean default true)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r        record;
  v_para   uuid;
  v_conv   int := 0; v_casos int := 0; v_ml int := 0; v_sem int := 0;
begin
  perform public.carbo_atend_exige_gestao();
  if not p_ensaio then
    perform pg_advisory_xact_lock(hashtext('carbo_atend_distribuir'));
  end if;

  for r in
    select f.codigo as fila, a.numero_id, a.wa_id
      from public.carbo_wa_atendimento a
      join public.carbo_atend_filas f on f.numero_id = a.numero_id and f.tipo = 'whatsapp'
      left join public.carbo_wa_resumo rr on rr.numero_id = a.numero_id and rr.wa_id = a.wa_id
     where a.responsavel = p_user
       and coalesce(rr.ultima_em, a.atualizado_em) >= now() - interval '30 days'
       and (a.status not in ('aguardando','resolvido') or coalesce(rr.ultima_entrada_em > a.desde, false))
  loop
    v_conv := v_conv + 1;
    v_para := public.carbo_atend_escolher(r.fila, p_user);
    if v_para is null then v_sem := v_sem + 1; end if;
    if not p_ensaio then
      perform public.carbo_atend_dar_conversa(r.fila, r.numero_id, r.wa_id, p_user, v_para, 'redistribuida', auth.uid());
    end if;
  end loop;

  for r in
    select c.id, coalesce((select f.codigo from public.carbo_atend_filas f
                            where f.tipo = 'posvenda' order by f.ordem limit 1), 'posvenda') as fila
      from public.carbo_posvenda_casos c
     where c.responsavel = p_user and c.status = 'aberto'
  loop
    v_casos := v_casos + 1;
    v_para := public.carbo_atend_escolher(r.fila, p_user);
    if v_para is null then v_sem := v_sem + 1; end if;
    if not p_ensaio then
      perform public.carbo_atend_dar_caso(r.fila, r.id, p_user, v_para, 'redistribuida', auth.uid());
    end if;
  end loop;

  for r in
    select x.*, (select f.codigo from public.carbo_atend_filas f
                  where f.tipo = 'marketplace' and f.plataforma = x.plat order by f.ordem limit 1) as fila
      from (
        select 'reclamacao'::text as tipo, c.claim_id::text as ref, c.seller_id, c.platform_key as plat
          from public.ml_posvenda_claims c
         where c.responsavel = p_user and c.status = 'opened'
        union all
        select 'conversa', pk.pack_id, pk.seller_id, pk.platform_key
          from public.ml_posvenda_packs pk
         where pk.responsavel = p_user and pk.ultima_de_vendedor is false
           and pk.ultimo_comprador_em >= now() - interval '30 days'
      ) x
  loop
    v_ml := v_ml + 1;
    v_para := case when r.fila is null then null else public.carbo_atend_escolher(r.fila, p_user) end;
    if v_para is null then v_sem := v_sem + 1; end if;
    if not p_ensaio then
      perform public.carbo_atend_dar_ml(r.tipo, r.ref, r.seller_id, p_user, v_para, 'redistribuida', auth.uid());
    end if;
  end loop;

  if not p_ensaio and v_conv + v_casos + v_ml > 0 then
    insert into public.carbo_atend_equipe_hist (por, alvo, acao, detalhe)
    values (auth.uid(), p_user, 'redistribuido',
            jsonb_build_object('conversas', v_conv, 'casos', v_casos, 'mercado_livre', v_ml, 'sem_ninguem', v_sem));
  end if;
  return jsonb_build_object('ensaio', p_ensaio, 'conversas', v_conv, 'casos', v_casos,
                            'mercado_livre', v_ml, 'sem_ninguem', v_sem);
end $$;
revoke execute on function public.carbo_atend_redistribuir(uuid, boolean) from anon, public;
grant execute on function public.carbo_atend_redistribuir(uuid, boolean) to authenticated, service_role;

-- ── Minha fila: + o Mercado Livre que está comigo e espera a gente ────────
create or replace function public.carbo_atend_minha_fila(p_limite int default 50)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_eu  uuid := auth.uid();
  v_lim int := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_hoje date := public.carbo_atend_hoje();
  v_res jsonb;
begin
  perform public.carbo_atend_exige_app();

  with conv as (
    select a.numero_id, a.wa_id, a.status, a.desde,
           coalesce(nullif(btrim(rr.cliente_pedido), ''), nullif(btrim(ct.nome), '')) as nome,
           rr.ultima_em, rr.ultima_texto, rr.ultima_direcao,
           (select min(t) from unnest(rr.pendentes_em) t
             where t > coalesce(greatest(rr.ultima_resposta_em,
                                         case when a.status = 'resolvido' then a.desde end),
                                '-infinity'::timestamptz)) as espera_desde,
           nu.rotulo as numero_rotulo
      from public.carbo_wa_atendimento a
      join public.carbo_atend_filas f on f.numero_id = a.numero_id and f.tipo = 'whatsapp'
      left join public.carbo_wa_resumo rr on rr.numero_id = a.numero_id and rr.wa_id = a.wa_id
      left join public.carbo_wa_contatos ct on ct.numero_id = a.numero_id and ct.wa_id = a.wa_id
      left join public.carbo_wa_numeros nu on nu.phone_number_id = a.numero_id
     where a.responsavel = v_eu
       and coalesce(rr.ultima_em, a.atualizado_em) >= now() - interval '30 days'
       and (a.status not in ('aguardando','resolvido') or coalesce(rr.ultima_entrada_em > a.desde, false))
  ), casos as (
    select c.id, c.bling_id, c.tipo, c.passo, c.estado, c.aberto_em, c.atualizado_em,
           e.cliente, e.pedido_loja
      from public.carbo_posvenda_casos c
      left join public.carbo_esteira_cards e on e.bling_id = c.bling_id
     where c.responsavel = v_eu and c.status = 'aberto'
  ), ml as (
    select 'reclamacao'::text as tipo, c.claim_id::text as ref, c.seller_id,
           coalesce(c.titulo, 'Reclamação ' || c.claim_id) as titulo, c.problema as texto,
           c.prazo, coalesce(c.last_updated, c.date_created) as quando, c.resource_id as pedido
      from public.ml_posvenda_claims c
     where c.responsavel = v_eu and c.status = 'opened' and c.acao_responsavel = 'seller'
    union all
    select 'conversa', pk.pack_id, pk.seller_id, null,
           (select left(m.texto, 140) from public.ml_posvenda_pack_msgs m
             where m.pack_id = pk.pack_id and m.seller_id = pk.seller_id
             order by m.enviada_em desc nulls last limit 1),
           null, pk.ultimo_comprador_em, pk.pack_id
      from public.ml_posvenda_packs pk
     where pk.responsavel = v_eu and pk.ultima_de_vendedor is false
       and pk.ultimo_comprador_em >= now() - interval '30 days'
  )
  select jsonb_build_object(
    'membro', (select jsonb_build_object(
                  'papel', m.papel, 'ativo', m.ativo, 'pausado', m.pausado,
                  'pausado_desde', m.pausado_desde, 'capacidade', m.capacidade,
                  'disponivel', public.carbo_atend_disponivel(m.user_id),
                  'ausencia', (select jsonb_build_object('motivo', a.motivo, 'de', a.de, 'ate', a.ate)
                                 from public.carbo_atend_ausencias a
                                where a.user_id = m.user_id and a.cancelada_em is null
                                  and v_hoje between a.de and a.ate
                                order by a.ate desc limit 1),
                  'filas', (select coalesce(jsonb_agg(q.rotulo order by q.ordem), '[]'::jsonb)
                              from public.carbo_atend_membro_filas mf
                              join public.carbo_atend_filas q on q.codigo = mf.fila
                             where mf.user_id = m.user_id))
                 from public.carbo_atend_membros m where m.user_id = v_eu),
    'conversas_total', (select count(*) from conv),
    'esperando', (select count(*) from conv where espera_desde is not null),
    'conversas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.espera_desde asc nulls last, x.ultima_em desc), '[]'::jsonb)
                    from (select * from conv order by espera_desde asc nulls last, ultima_em desc limit v_lim) x),
    'casos_total', (select count(*) from casos),
    'casos', (select coalesce(jsonb_agg(to_jsonb(y) order by y.atualizado_em asc), '[]'::jsonb)
                from (select * from casos order by atualizado_em asc limit v_lim) y),
    'ml_total', (select count(*) from ml),
    'ml', (select coalesce(jsonb_agg(to_jsonb(z) || jsonb_build_object(
                     'comprador', (select p.comprador from public.ml_posvenda_pedidos(array[z.pedido]) p limit 1))
                   order by z.prazo asc nulls last, z.quando asc nulls last), '[]'::jsonb)
             from (select * from ml order by prazo asc nulls last, quando asc nulls last limit v_lim) z)
  ) into v_res;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_minha_fila(int) from anon, public;
grant execute on function public.carbo_atend_minha_fila(int) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
-- A tela /mercado-livre
-- ═══════════════════════════════════════════════════════════════════════════

-- Para quem a reclamação pode receber mensagem (o que o ML diz que o vendedor
-- pode fazer). Sem a informação, oferece o comprador; o ML recusa se não puder.
create or replace function public.ml_posvenda_destinos(p_raw jsonb, p_status text)
returns jsonb
language sql immutable set search_path = public as $$
  select case
    when coalesce(p_status, '') <> 'opened' then '[]'::jsonb
    else coalesce(nullif((
      select jsonb_agg(distinct d)
        from (select case coalesce(a ->> 'action', a #>> '{}')
                       when 'send_message_to_complainant' then 'complainant'
                       when 'send_message_to_mediator'    then 'mediator' end as d
                from jsonb_array_elements(case when jsonb_typeof(p_raw -> 'players') = 'array'
                                               then p_raw -> 'players' else '[]'::jsonb end) p,
                     jsonb_array_elements(case when jsonb_typeof(p -> 'available_actions') = 'array'
                                               then p -> 'available_actions' else '[]'::jsonb end) a
               where p ->> 'role' = 'respondent') x
       where d is not null), 'null'::jsonb), '["complainant"]'::jsonb)
  end;
$$;

drop function if exists public.carbo_ml_posvenda_lista(text, text, text, int, int);
create or replace function public.carbo_ml_posvenda_lista(
  p_aba text default 'abertas',
  p_conta text default null,
  p_busca text default null,
  p_pagina int default 1,
  p_por_pagina int default 50,
  p_dono text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_aba    text := coalesce(nullif(p_aba, ''), 'abertas');
  v_por    int  := greatest(1, least(coalesce(p_por_pagina, 50), 100));
  v_off    int  := (greatest(1, coalesce(p_pagina, 1)) - 1) * v_por;
  v_busca  text := nullif(btrim(lower(coalesce(p_busca, ''))), '');
  v_dono   text := nullif(p_dono, '');
  v_eu     uuid := auth.uid();
  v_contas text[] := public.ml_posvenda_contas();
  v_total  int;
  v_itens  jsonb;
  v_cont   jsonb;
  v_sync   jsonb;
begin
  perform public.carbo_atend_exige_app();

  if v_aba not in ('abertas', 'reclamacoes', 'mensagens') then
    raise exception 'Aba desconhecida: %', v_aba using errcode = '22023';
  end if;
  if v_dono is not null and v_dono not in ('meus', 'sem_dono') then
    raise exception 'Filtro de dono desconhecido: %', v_dono using errcode = '22023';
  end if;

  if v_aba in ('abertas', 'reclamacoes') then
    with achados as materialized (
      select o.platform, public.ecommerce_pedido_raiz(o.platform, o.order_id) as raiz, o.platform_order_number as pack
        from public.ecommerce_orders o
       where v_busca is not null
         and o.platform = any (v_contas)
         and (lower(coalesce(o.product_name, '')) like '%' || v_busca || '%'
              or lower(coalesce(o.raw -> 'buyer' ->> 'nickname', '')) like '%' || v_busca || '%')
    ), base as (
      select c.*, (c.status = 'opened' and c.acao_responsavel = 'seller') as esperando
        from public.ml_posvenda_claims c
       where c.platform_key = any (v_contas)
         and (p_conta is null or c.platform_key = p_conta)
         and (v_aba = 'reclamacoes' or c.status = 'opened')
         and (v_dono is null
              or (v_dono = 'meus' and c.responsavel = v_eu)
              or (v_dono = 'sem_dono' and c.responsavel is null))
         and (v_busca is null
              or c.claim_id::text = v_busca
              or c.resource_id = v_busca
              or lower(coalesce(c.titulo, '')) like '%' || v_busca || '%'
              or lower(coalesce(c.problema, '')) like '%' || v_busca || '%'
              or c.resource_id in (select a.raiz from achados a))
    ), pagina as (
      select b.*
        from base b
       order by case when v_aba = 'abertas' and b.esperando then 0 else 1 end,
                case when v_aba = 'abertas' then b.prazo end asc nulls last,
                b.last_updated desc nulls last, b.claim_id desc
       limit v_por offset v_off
    ), ped as (
      select * from public.ml_posvenda_pedidos(array(select resource_id from pagina where resource_id is not null))
    )
    select (select count(*) from base),
           coalesce(jsonb_agg(jsonb_build_object(
             'claim_id', p.claim_id, 'seller_id', p.seller_id, 'conta', p.platform_key, 'status', p.status,
             'tipo', p.type, 'etapa', p.stage, 'motivo', p.reason_id,
             'acao_responsavel', p.acao_responsavel, 'prazo', p.prazo, 'esperando', p.esperando,
             'titulo', p.titulo, 'problema', p.problema,
             'criada_em', p.date_created, 'atualizada_em', p.last_updated,
             'recurso', p.resource, 'pedido_id', p.resource_id,
             'responsavel', p.responsavel,
             'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = p.responsavel),
             'mensagens', (select count(*) from public.ml_posvenda_claim_msgs m where m.claim_id = p.claim_id),
             'pedido', (select to_jsonb(x) - 'chave' from ped x where x.chave = p.resource_id)
           ) order by case when v_aba = 'abertas' and p.esperando then 0 else 1 end,
                      case when v_aba = 'abertas' then p.prazo end asc nulls last,
                      p.last_updated desc nulls last, p.claim_id desc), '[]'::jsonb)
      into v_total, v_itens
      from pagina p;
  else
    with achados as materialized (
      select o.platform, public.ecommerce_pedido_raiz(o.platform, o.order_id) as raiz, o.platform_order_number as pack
        from public.ecommerce_orders o
       where v_busca is not null
         and o.platform = any (v_contas)
         and (lower(coalesce(o.product_name, '')) like '%' || v_busca || '%'
              or lower(coalesce(o.raw -> 'buyer' ->> 'nickname', '')) like '%' || v_busca || '%')
    ), base as (
      select pk.*,
             (pk.ultima_de_vendedor is false and pk.ultimo_comprador_em >= now() - interval '30 days') as esperando
        from public.ml_posvenda_packs pk
       where pk.mensagens > 0
         and pk.platform_key = any (v_contas)
         and (p_conta is null or pk.platform_key = p_conta)
         and (v_dono is null
              or (v_dono = 'meus' and pk.responsavel = v_eu)
              or (v_dono = 'sem_dono' and pk.responsavel is null))
         and (v_busca is null
              or pk.pack_id = v_busca
              or exists (select 1 from public.ml_posvenda_pack_msgs m
                          where m.pack_id = pk.pack_id and m.seller_id = pk.seller_id
                            and lower(coalesce(m.texto, '')) like '%' || v_busca || '%')
              or pk.pack_id in (select a.pack from achados a)
              or pk.pack_id in (select a.raiz from achados a))
    ), pagina as (
      select b.*
        from base b
       order by b.esperando desc, b.ultima_msg_em desc nulls last, b.pack_id
       limit v_por offset v_off
    ), ped as (
      select * from public.ml_posvenda_pedidos(array(select pack_id from pagina))
    )
    select (select count(*) from base),
           coalesce(jsonb_agg(jsonb_build_object(
             'pack_id', p.pack_id, 'seller_id', p.seller_id, 'conta', p.platform_key,
             'nao_lidas', p.nao_lidas, 'mensagens', p.mensagens, 'ultima_msg_em', p.ultima_msg_em,
             'esperando', p.esperando, 'ultimo_comprador_em', p.ultimo_comprador_em,
             'responsavel', p.responsavel,
             'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = p.responsavel),
             'ultima', (select jsonb_build_object('texto', left(m.texto, 200), 'de_vendedor', m.de_vendedor)
                          from public.ml_posvenda_pack_msgs m
                         where m.pack_id = p.pack_id and m.seller_id = p.seller_id
                         order by m.enviada_em desc nulls last limit 1),
             'pedido', (select to_jsonb(x) - 'chave' from ped x where x.chave = p.pack_id)
           ) order by p.esperando desc, p.ultima_msg_em desc nulls last, p.pack_id), '[]'::jsonb)
      into v_total, v_itens
      from pagina p;
  end if;

  select jsonb_build_object(
           'abertas',      count(*) filter (where c.status = 'opened'),
           'vendedor_age', count(*) filter (where c.status = 'opened' and c.acao_responsavel = 'seller'),
           'vencendo',     count(*) filter (where c.status = 'opened' and c.acao_responsavel = 'seller'
                                              and c.prazo < now() + interval '24 hours'),
           'reclamacoes',  count(*),
           'mensagens',    (select count(*) from public.ml_posvenda_packs pk
                             where pk.mensagens > 0 and pk.platform_key = any (v_contas)
                               and (p_conta is null or pk.platform_key = p_conta)),
           'esperando_conversas', (select count(*) from public.ml_posvenda_packs pk
                                    where pk.platform_key = any (v_contas)
                                      and (p_conta is null or pk.platform_key = p_conta)
                                      and pk.ultima_de_vendedor is false
                                      and pk.ultimo_comprador_em >= now() - interval '30 days'),
           'nao_lidas',    (select count(*) from public.ml_posvenda_packs pk
                             where pk.nao_lidas > 0 and pk.platform_key = any (v_contas)
                               and (p_conta is null or pk.platform_key = p_conta)))
    into v_cont
    from public.ml_posvenda_claims c
   where c.platform_key = any (v_contas)
     and (p_conta is null or c.platform_key = p_conta);

  select coalesce(jsonb_object_agg(s.conta, jsonb_build_object('em', s.em, 'ok', s.ok, 'erro', s.erro)), '{}'::jsonb)
    into v_sync
    from (select distinct on (conta) conta, em, ok, erro
            from public.ml_posvenda_sync_log
           where conta = any (v_contas)
           order by conta, em desc) s;

  return jsonb_build_object('aba', v_aba, 'total', v_total, 'pagina', greatest(1, coalesce(p_pagina, 1)),
                            'por_pagina', v_por, 'itens', v_itens, 'contagens', v_cont,
                            'sincronizacao', v_sync, 'contas', to_jsonb(v_contas), 'eu', v_eu,
                            'responder_ativo', coalesce((select responder_ativo from public.ml_posvenda_config where id), false));
end $$;
revoke execute on function public.carbo_ml_posvenda_lista(text, text, text, int, int, text) from anon, public;
grant execute on function public.carbo_ml_posvenda_lista(text, text, text, int, int, text) to authenticated;

create or replace function public.carbo_ml_posvenda_reclamacao(p_claim bigint)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c   public.ml_posvenda_claims;
  v_p jsonb;
begin
  perform public.carbo_atend_exige_app();
  select * into c from public.ml_posvenda_claims
   where claim_id = p_claim and platform_key = any (public.ml_posvenda_contas());
  if not found then
    raise exception 'Reclamação % não está no espelho.', p_claim using errcode = 'P0002';
  end if;
  select to_jsonb(x) - 'chave' into v_p
    from public.ml_posvenda_pedidos(array[c.resource_id]) x limit 1;

  return jsonb_build_object(
    'claim_id', c.claim_id, 'seller_id', c.seller_id, 'conta', c.platform_key, 'status', c.status,
    'tipo', c.type, 'etapa', c.stage, 'motivo', c.reason_id, 'acao_responsavel', c.acao_responsavel,
    'esperando', (c.status = 'opened' and c.acao_responsavel = 'seller'),
    'prazo', c.prazo, 'titulo', c.titulo, 'descricao', c.descricao, 'problema', c.problema,
    'criada_em', c.date_created, 'atualizada_em', c.last_updated, 'recurso', c.resource,
    'pedido_id', c.resource_id, 'resolucao', c.raw -> 'resolution', 'detalhe_em', c.detalhe_em,
    'detalhe_erro', c.detalhe_erro, 'pedido', v_p,
    'responsavel', c.responsavel,
    'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = c.responsavel),
    'eu', auth.uid(),
    'responder_ativo', coalesce((select responder_ativo from public.ml_posvenda_config where id), false),
    'destinos', public.ml_posvenda_destinos(c.raw, c.status),
    'mensagens', coalesce((select jsonb_agg(jsonb_build_object(
                    'de', m.sender_role, 'para', m.receiver_role, 'texto', m.mensagem,
                    'em', m.enviada_em,
                    'anexos', coalesce(jsonb_array_length(case when jsonb_typeof(m.anexos) = 'array' then m.anexos end), 0))
                    order by m.enviada_em, m.chave)
                  from public.ml_posvenda_claim_msgs m where m.claim_id = c.claim_id), '[]'::jsonb),
    'conversa', (select jsonb_build_object('pack_id', pk.pack_id, 'seller_id', pk.seller_id, 'mensagens', pk.mensagens)
                   from public.ml_posvenda_packs pk
                  where pk.seller_id = c.seller_id and pk.mensagens > 0
                    and (pk.pack_id = c.resource_id or pk.pack_id = v_p ->> 'pack')
                  order by pk.mensagens desc
                  limit 1));
end $$;

create or replace function public.carbo_ml_posvenda_conversa(p_pack text, p_seller bigint)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  pk  public.ml_posvenda_packs;
  v_p jsonb;
begin
  perform public.carbo_atend_exige_app();
  select * into pk from public.ml_posvenda_packs
   where pack_id = p_pack and seller_id = p_seller and platform_key = any (public.ml_posvenda_contas());
  if not found then
    raise exception 'Conversa % não está no espelho.', p_pack using errcode = 'P0002';
  end if;
  select to_jsonb(x) - 'chave' into v_p from public.ml_posvenda_pedidos(array[p_pack]) x limit 1;

  return jsonb_build_object(
    'pack_id', pk.pack_id, 'seller_id', pk.seller_id, 'conta', pk.platform_key,
    'nao_lidas', pk.nao_lidas, 'verificado_em', pk.verificado_em, 'pedido', v_p,
    'esperando', (pk.ultima_de_vendedor is false and pk.ultimo_comprador_em >= now() - interval '30 days'),
    'responsavel', pk.responsavel,
    'responsavel_nome', (select pr.full_name from public.profiles pr where pr.id = pk.responsavel),
    'eu', auth.uid(),
    'responder_ativo', coalesce((select responder_ativo from public.ml_posvenda_config where id), false),
    'max_caracteres', coalesce(pk.max_caracteres, 350),
    'conversa_status', pk.conversa_status,
    'reclamacoes', coalesce((select jsonb_agg(jsonb_build_object('claim_id', c.claim_id, 'status', c.status,
                                                                 'titulo', c.titulo) order by c.date_created desc)
                               from public.ml_posvenda_claims c
                              where c.seller_id = pk.seller_id
                                and (c.resource_id = pk.pack_id
                                     or c.resource_id in (select jsonb_array_elements_text(coalesce(v_p -> 'pedidos', '[]'::jsonb))))), '[]'::jsonb),
    'mensagens', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', m.msg_id, 'de_vendedor', m.de_vendedor, 'texto', m.texto, 'em', m.enviada_em,
                    'lida_em', m.lida_em,
                    'anexos', coalesce(jsonb_array_length(case when jsonb_typeof(m.anexos) = 'array' then m.anexos end), 0))
                    order by m.enviada_em, m.msg_id)
                  from public.ml_posvenda_pack_msgs m
                 where m.pack_id = pk.pack_id and m.seller_id = pk.seller_id), '[]'::jsonb));
end $$;

-- Assumir: a pessoa vira dona. Trava pelo dono que a tela mostrava.
create or replace function public.carbo_ml_posvenda_assumir(
  p_tipo text, p_ref text, p_seller bigint, p_dono_visto uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_dono uuid; v_achou boolean := false; v_nome text;
begin
  perform public.carbo_atend_exige_app();
  if p_tipo = 'reclamacao' then
    select responsavel, true into v_dono, v_achou from public.ml_posvenda_claims
     where claim_id = p_ref::bigint and seller_id = p_seller for update;
  elsif p_tipo = 'conversa' then
    select responsavel, true into v_dono, v_achou from public.ml_posvenda_packs
     where pack_id = p_ref and seller_id = p_seller for update;
  else
    raise exception 'Tipo desconhecido: %', p_tipo using errcode = '22023';
  end if;
  if not coalesce(v_achou, false) then
    raise exception 'Não está no espelho.' using errcode = 'P0002';
  end if;
  if v_dono = auth.uid() then
    return jsonb_build_object('ok', true, 'mudou', false);
  end if;
  if v_dono is distinct from p_dono_visto then
    select full_name into v_nome from public.profiles where id = v_dono;
    raise exception 'mudou_de_dono: %', coalesce(v_nome, 'outra pessoa') using errcode = 'P0001';
  end if;
  perform public.carbo_atend_dar_ml(p_tipo, p_ref, p_seller, v_dono, auth.uid(), 'assumiu', auth.uid());
  return jsonb_build_object('ok', true, 'mudou', true);
end $$;
revoke execute on function public.carbo_ml_posvenda_assumir(text, text, bigint, uuid) from anon, public;
grant execute on function public.carbo_ml_posvenda_assumir(text, text, bigint, uuid) to authenticated;

-- O que a edge function precisa para mandar a resposta. Chamada COM o JWT de
-- quem clicou: a guarda do app vale aqui.
create or replace function public.carbo_ml_posvenda_preparar_resposta(p_tipo text, p_ref text, p_seller bigint)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c  public.ml_posvenda_claims;
  pk public.ml_posvenda_packs;
  v_comprador bigint;
begin
  perform public.carbo_atend_exige_app();
  if not coalesce((select responder_ativo from public.ml_posvenda_config where id), false) then
    raise exception 'Responder pelo sistema está desligado.' using errcode = 'P0001';
  end if;

  if p_tipo = 'reclamacao' then
    select * into c from public.ml_posvenda_claims
     where claim_id = p_ref::bigint and seller_id = p_seller
       and platform_key = any (public.ml_posvenda_contas());
    if not found then raise exception 'Reclamação não está no espelho.' using errcode = 'P0002'; end if;
    if c.status <> 'opened' then raise exception 'A reclamação está encerrada.' using errcode = 'P0001'; end if;
    return jsonb_build_object('tipo', 'reclamacao', 'claim_id', c.claim_id, 'seller_id', c.seller_id,
                              'platform_key', c.platform_key, 'destinos', public.ml_posvenda_destinos(c.raw, c.status),
                              'por', auth.uid());
  elsif p_tipo = 'conversa' then
    select * into pk from public.ml_posvenda_packs
     where pack_id = p_ref and seller_id = p_seller
       and platform_key = any (public.ml_posvenda_contas());
    if not found then raise exception 'Conversa não está no espelho.' using errcode = 'P0002'; end if;
    v_comprador := pk.comprador_id;
    if v_comprador is null then
      select nullif(o.raw -> 'buyer' ->> 'id', '')::bigint into v_comprador
        from public.ecommerce_orders o
       where o.platform = pk.platform_key
         and (o.platform_order_number = pk.pack_id or public.ecommerce_pedido_raiz(o.platform, o.order_id) = pk.pack_id)
         and o.raw -> 'buyer' ->> 'id' ~ '^[0-9]+$'
       limit 1;
    end if;
    if v_comprador is null then
      raise exception 'Não achei o comprador desta conversa.' using errcode = 'P0001';
    end if;
    return jsonb_build_object('tipo', 'conversa', 'pack_id', pk.pack_id, 'seller_id', pk.seller_id,
                              'platform_key', pk.platform_key, 'comprador_id', v_comprador,
                              'max_caracteres', coalesce(pk.max_caracteres, 350),
                              'conversa_status', pk.conversa_status, 'por', auth.uid());
  end if;
  raise exception 'Tipo desconhecido: %', p_tipo using errcode = '22023';
end $$;
revoke execute on function public.carbo_ml_posvenda_preparar_resposta(text, text, bigint) from anon, public;
grant execute on function public.carbo_ml_posvenda_preparar_resposta(text, text, bigint) to authenticated, service_role;

-- O desfecho de cada tentativa. Respondeu e não tinha dono ⇒ vira o dono.
create or replace function public.ml_posvenda_resposta_registrar(
  p_tipo text, p_ref text, p_seller bigint, p_por uuid, p_destino text, p_texto text,
  p_ok boolean, p_http int, p_resposta jsonb)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_dono uuid;
begin
  insert into public.ml_posvenda_respostas (tipo, ref, seller_id, por, destino, texto, ok, http, resposta)
  values (p_tipo, p_ref, p_seller, p_por, p_destino, p_texto, p_ok, p_http, p_resposta);
  if not p_ok or p_por is null then return; end if;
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

grant execute on function public.ml_posvenda_contas() to service_role;
