-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — Etapa 2: DISTRIBUIÇÃO automática + "Minha fila"
-- (30/11/2026). Plano vivo: docs/atendimento-celula/PLANO.md
--
-- O que faz:
--   · conversa do SAC esperando resposta e caso de pós-venda SEM DONO ganham
--     dono pelo rodízio entre quem está DISPONÍVEL (carbo_atend_disponivel),
--     respeitando o limite de abertos. O LÍDER é a reserva: só recebe quando
--     nenhum atendente pode.
--   · REGRA C (decisão do dono do processo): AUSENTE (ausência hoje) ou FORA
--     da equipe ⇒ o que é dele volta ao rodízio. PAUSADO ⇒ fica com ele.
--     Conversa: volta quando está ESPERANDO resposta (a que está com a bola
--     no cliente volta quando ele escrever). Caso: todo caso aberto volta.
--   · "Redistribuir" (gestor, Admin): joga tudo o que está aberto com alguém
--     de volta ao rodízio; sem ninguém disponível, fica SEM DONO.
--   · "Minha fila" (Atendimento): o que está com a pessoa, e a pausa dela.
--
-- ⚠️ NASCE DESLIGADA por fila (`distribuicao_ativa = false`). Ligar grava
--    `distribuir_desde = now()`: conversa cujo cliente só escreveu ANTES disso
--    não é distribuída sozinha — sem isso, ligar jogaria o passivo inteiro
--    (centenas de conversas paradas) em cima de uma pessoa de uma vez.
-- ⚠️ Atribuição automática vai ao histórico de status com
--    `origem = 'automatico'` e `marca = false` (trocar dono não é decidir).
-- ⚠️ Pessoa que NÃO é da equipe e é dona de conversa/caso continua dona.
-- ⚠️ Tolerante: nada aqui mexe em tabela ou função que já existia, fora
--    ACRESCENTAR colunas nas tabelas da Etapa 1.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── Colunas novas (Etapa 1 → 2) ─────────────────────────────────────────────
alter table public.carbo_atend_filas
  add column if not exists modo text not null default 'rodizio',
  add column if not exists distribuir_desde timestamptz,
  add column if not exists atualizado_em timestamptz,
  add column if not exists atualizado_por uuid;
do $$ begin
  alter table public.carbo_atend_filas
    add constraint carbo_atend_filas_modo_check check (modo in ('rodizio','menor_carga'));
exception when duplicate_object then null; end $$;

alter table public.carbo_atend_membro_filas
  add column if not exists ultima_atribuicao_em timestamptz;

-- ── O registro de cada atribuição (append-only) ─────────────────────────────
-- É a base do painel da célula (Etapa 4): quem recebeu o quê, quando e por quê.
create table if not exists public.carbo_atend_atribuicoes (
  id         bigserial primary key,
  em         timestamptz not null default now(),
  fila       text not null,
  item_tipo  text not null check (item_tipo in ('conversa','caso')),
  numero_id  text,
  wa_id      text,
  caso_id    uuid,
  de         uuid,
  para       uuid,                 -- nulo = devolvida sem dono (ninguém disponível)
  motivo     text not null check (motivo in ('nova','ausente','fora_da_equipe','redistribuida')),
  por        uuid                  -- nulo = automático
);
alter table public.carbo_atend_atribuicoes enable row level security;
revoke all on public.carbo_atend_atribuicoes from anon, authenticated;
create index if not exists carbo_atend_atribuicoes_para on public.carbo_atend_atribuicoes (para, em desc);
create index if not exists carbo_atend_atribuicoes_em on public.carbo_atend_atribuicoes (em desc);

create table if not exists public.carbo_atend_filas_hist (
  id      bigserial primary key,
  em      timestamptz not null default now(),
  por     uuid,
  fila    text not null,
  antes   jsonb,
  depois  jsonb
);
alter table public.carbo_atend_filas_hist enable row level security;
revoke all on public.carbo_atend_filas_hist from anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- As REGRAS (internas: só o banco chama)
-- ═══════════════════════════════════════════════════════════════════════════

-- Dono que é da equipe e NÃO pode ficar com o que tem (regra C).
-- Pausado NÃO entra aqui. Quem não é da equipe também não.
create or replace function public.carbo_atend_motivo_troca(p_user uuid)
returns text
language sql stable security definer set search_path = public as $$
  select case
    when m.user_id is null then null
    when not m.ativo then 'fora_da_equipe'
    when exists (select 1 from public.carbo_atend_ausencias a
                  where a.user_id = m.user_id and a.cancelada_em is null
                    and public.carbo_atend_hoje() between a.de and a.ate) then 'ausente'
  end
  from (select p_user as u) x
  left join public.carbo_atend_membros m on m.user_id = x.u;
$$;
revoke execute on function public.carbo_atend_motivo_troca(uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_motivo_troca(uuid) to service_role;

-- Quantos itens ABERTOS a pessoa tem agora (é o que o limite olha).
--   conversa: de um número de fila, com movimento nos últimos 30 dias, e não
--             resolvida/aguardando (ou o cliente escreveu depois da marca)
--   caso:     aberto e com a bola conosco (estado em_atendimento)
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
  )::int;
$$;
revoke execute on function public.carbo_atend_carga(uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_carga(uuid) to service_role;

-- Quem recebe o próximo item desta fila. Nulo = ninguém pode agora.
-- Ordem: atendente antes do líder (o líder é a reserva) → no modo
-- "menor_carga", quem tem menos aberto → quem recebeu há MAIS tempo (rodízio).
create or replace function public.carbo_atend_escolher(p_fila text, p_excluir uuid default null)
returns uuid
language sql stable security definer set search_path = public as $$
  select x.user_id
    from (
      select m.user_id, m.papel, mf.ultima_atribuicao_em, m.capacidade,
             public.carbo_atend_carga(m.user_id) as carga
        from public.carbo_atend_membro_filas mf
        join public.carbo_atend_membros m on m.user_id = mf.user_id
       where mf.fila = p_fila
         and m.user_id is distinct from p_excluir
         and public.carbo_atend_disponivel(m.user_id)
    ) x
    cross join (select modo from public.carbo_atend_filas where codigo = p_fila) f
   where x.capacidade is null or x.carga < x.capacidade
   order by (x.papel = 'lider'),
            case when f.modo = 'menor_carga' then x.carga else 0 end,
            x.ultima_atribuicao_em asc nulls first,
            x.user_id
   limit 1;
$$;
revoke execute on function public.carbo_atend_escolher(text, uuid) from anon, public, authenticated;
grant execute on function public.carbo_atend_escolher(text, uuid) to service_role;

-- Dá a conversa a alguém (ou tira o dono, `p_para` nulo). Não mexe em status
-- nem em `desde`. Sem linha, ela nasce 'aberto'.
create or replace function public.carbo_atend_dar_conversa(
  p_fila text, p_numero_id text, p_wa_id text, p_de uuid, p_para uuid, p_motivo text, p_por uuid)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_nome text;
begin
  if p_para is not null then
    select full_name into v_nome from public.profiles where id = p_para;
  end if;
  if p_por is null then
    perform set_config('carbo.origem_atendimento', 'automatico', true);
  end if;
  insert into public.carbo_wa_atendimento
    (numero_id, wa_id, status, desde, responsavel, responsavel_nome, atualizado_em, atualizado_por)
  values (p_numero_id, p_wa_id, 'aberto', now(), p_para, v_nome, now(), p_por)
  on conflict (numero_id, wa_id) do update set
    responsavel = excluded.responsavel,
    responsavel_nome = excluded.responsavel_nome,
    atualizado_em = now(),
    atualizado_por = p_por;
  perform set_config('carbo.origem_atendimento', '', true);

  insert into public.carbo_atend_atribuicoes (fila, item_tipo, numero_id, wa_id, de, para, motivo, por)
  values (p_fila, 'conversa', p_numero_id, p_wa_id, p_de, p_para, p_motivo, p_por);
  if p_para is not null then
    update public.carbo_atend_membro_filas set ultima_atribuicao_em = now()
     where user_id = p_para and fila = p_fila;
  end if;
end $$;
revoke execute on function public.carbo_atend_dar_conversa(text, text, text, uuid, uuid, text, uuid) from anon, public, authenticated;

create or replace function public.carbo_atend_dar_caso(
  p_fila text, p_caso uuid, p_de uuid, p_para uuid, p_motivo text, p_por uuid)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare c public.carbo_posvenda_casos;
begin
  select * into c from public.carbo_posvenda_casos where id = p_caso for update;
  if not found or c.status <> 'aberto' then return; end if;
  insert into public.carbo_posvenda_caso_hist (caso_id, acao, tipo, passo, campos, por)
  values (c.id, 'atribuiu', c.tipo, c.passo,
          jsonb_build_object('de', c.responsavel, 'para', p_para, 'motivo', p_motivo,
                             'automatico', p_por is null), p_por);
  update public.carbo_posvenda_casos
     set responsavel = p_para, atualizado_por = p_por, atualizado_em = now()
   where id = c.id;
  insert into public.carbo_atend_atribuicoes (fila, item_tipo, caso_id, de, para, motivo, por)
  values (p_fila, 'caso', p_caso, p_de, p_para, p_motivo, p_por);
  if p_para is not null then
    update public.carbo_atend_membro_filas set ultima_atribuicao_em = now()
     where user_id = p_para and fila = p_fila;
  end if;
end $$;
revoke execute on function public.carbo_atend_dar_caso(text, uuid, uuid, uuid, text, uuid) from anon, public, authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- O ROBÔ (cron de 1 min). `p_ensaio` devolve o que faria, sem gravar.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.carbo_atend_distribuir(p_ensaio boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  f        record;
  r        record;
  v_para   uuid;
  v_res    jsonb := '[]'::jsonb;
  v_dados  int; v_sem int; v_vistos int;
  v_teto   constant int := 300;        -- por fila e por rodada; o resto vai na próxima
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
          -- dono ausente/fora e ninguém para receber: tira o dono (vai para
          -- "Sem responsável", onde alguém vê). Sem dono já: fica como está.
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

    elsif f.tipo in ('posvenda', 'marketplace') then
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
    end if;

    v_res := v_res || jsonb_build_object('fila', f.codigo, 'vistos', v_vistos,
                                         'atribuidos', v_dados, 'sem_ninguem', v_sem);
  end loop;

  return jsonb_build_object('ensaio', p_ensaio, 'filas', v_res);
end $$;
revoke execute on function public.carbo_atend_distribuir(boolean) from anon, public, authenticated;
grant execute on function public.carbo_atend_distribuir(boolean) to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
-- ADMIN: configurar a fila, cargas e redistribuir
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.carbo_atend_fila_configurar(
  p_fila text, p_distribuicao_ativa boolean, p_modo text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_antes jsonb; f public.carbo_atend_filas;
begin
  perform public.carbo_atend_exige_gestao();
  select * into f from public.carbo_atend_filas where codigo = p_fila for update;
  if not found then raise exception 'Fila desconhecida.' using errcode = '22023'; end if;
  if p_modo is not null and p_modo not in ('rodizio','menor_carga') then
    raise exception 'Modo inválido.' using errcode = '22023';
  end if;
  v_antes := jsonb_build_object('distribuicao_ativa', f.distribuicao_ativa, 'modo', f.modo,
                                'distribuir_desde', f.distribuir_desde);
  update public.carbo_atend_filas set
    distribuicao_ativa = p_distribuicao_ativa,
    modo = coalesce(p_modo, modo),
    -- ligar (de desligado) marca o ponto de partida: o passivo não é distribuído
    distribuir_desde = case when p_distribuicao_ativa and not f.distribuicao_ativa then now()
                            else distribuir_desde end,
    atualizado_em = now(), atualizado_por = auth.uid()
   where codigo = p_fila
  returning * into f;
  insert into public.carbo_atend_filas_hist (por, fila, antes, depois)
  values (auth.uid(), p_fila, v_antes,
          jsonb_build_object('distribuicao_ativa', f.distribuicao_ativa, 'modo', f.modo,
                             'distribuir_desde', f.distribuir_desde));
  return jsonb_build_object('ok', true, 'distribuir_desde', f.distribuir_desde);
end $$;
revoke execute on function public.carbo_atend_fila_configurar(text, boolean, text) from anon, public;
grant execute on function public.carbo_atend_fila_configurar(text, boolean, text) to authenticated, service_role;

-- A coluna "Abertos" ({user_id: n}) e a configuração de cada fila
-- ({codigo: {modo, distribuir_desde}}) — o que a lista da Etapa 1 não traz.
create or replace function public.carbo_atend_cargas()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.carbo_atend_exige_gestao();
  select jsonb_build_object(
    'cargas', (select coalesce(jsonb_object_agg(m.user_id, public.carbo_atend_carga(m.user_id)), '{}'::jsonb)
                 from public.carbo_atend_membros m where m.ativo),
    'filas',  (select coalesce(jsonb_object_agg(f.codigo, jsonb_build_object(
                  'modo', f.modo, 'distribuir_desde', f.distribuir_desde)), '{}'::jsonb)
                 from public.carbo_atend_filas f))
    into v;
  return v;
end $$;
revoke execute on function public.carbo_atend_cargas() from anon, public;
grant execute on function public.carbo_atend_cargas() to authenticated, service_role;

-- Joga de volta ao rodízio tudo o que está aberto com a pessoa. Sem ninguém
-- disponível na fila, o item fica SEM DONO. `p_ensaio` (padrão) só conta.
create or replace function public.carbo_atend_redistribuir(p_user uuid, p_ensaio boolean default true)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r        record;
  v_para   uuid;
  v_conv   int := 0; v_casos int := 0; v_sem int := 0;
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

  if not p_ensaio and v_conv + v_casos > 0 then
    insert into public.carbo_atend_equipe_hist (por, alvo, acao, detalhe)
    values (auth.uid(), p_user, 'redistribuido',
            jsonb_build_object('conversas', v_conv, 'casos', v_casos, 'sem_ninguem', v_sem));
  end if;
  return jsonb_build_object('ensaio', p_ensaio, 'conversas', v_conv, 'casos', v_casos, 'sem_ninguem', v_sem);
end $$;
revoke execute on function public.carbo_atend_redistribuir(uuid, boolean) from anon, public;
grant execute on function public.carbo_atend_redistribuir(uuid, boolean) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
-- ATENDIMENTO: a pessoa vê a SUA fila e pausa a SI mesma
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.carbo_atend_exige_app()
returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.carbo_tem_app(array['carbo_atendimento']), false) then
    raise exception 'Sem permissão: precisa do app Atendimento.' using errcode = '42501';
  end if;
end $$;
revoke execute on function public.carbo_atend_exige_app() from anon, public, authenticated;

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
                from (select * from casos order by atualizado_em asc limit v_lim) y)
  ) into v_res;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_minha_fila(int) from anon, public;
grant execute on function public.carbo_atend_minha_fila(int) to authenticated, service_role;

create or replace function public.carbo_atend_eu_pausar(p_pausar boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_n int;
begin
  perform public.carbo_atend_exige_app();
  update public.carbo_atend_membros
     set pausado = p_pausar,
         pausado_desde = case when p_pausar then now() else null end,
         atualizado_em = now(), atualizado_por = auth.uid()
   where user_id = auth.uid() and ativo and pausado is distinct from p_pausar;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into public.carbo_atend_equipe_hist (por, alvo, acao)
    values (auth.uid(), auth.uid(), case when p_pausar then 'pausado' else 'retomado' end);
  end if;
  return jsonb_build_object('ok', true, 'mudou', v_n > 0);
end $$;
revoke execute on function public.carbo_atend_eu_pausar(boolean) from anon, public;
grant execute on function public.carbo_atend_eu_pausar(boolean) to authenticated, service_role;

-- ── O agendamento (1 min, SQL puro) ─────────────────────────────────────────
do $$
begin
  begin
    perform cron.unschedule('carbo-atend-distribuir-1min');
  exception when others then null;
  end;
  begin
    perform cron.schedule('carbo-atend-distribuir-1min', '* * * * *',
                          $c$select public.carbo_atend_distribuir(false)$c$);
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261216000000', 'cron carbo-atend-distribuir-1min', true, 'agendado');
  exception when others then
    raise warning 'cron da distribuição não agendado: %', sqlerrm;
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261216000000', 'cron carbo-atend-distribuir-1min', false, sqlstate || ' · ' || sqlerrm);
  end;
end $$;
