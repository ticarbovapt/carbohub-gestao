-- ============================================================================
-- Disparos: escolher melhor o público (29/12/2026)
-- ============================================================================
-- Pedido do dono do processo, depois do disparo de 29/12: "limitar para clientes
-- que responderam outro disparo recente do mesmo modelo, selecionar clientes que
-- a última compra foi no período do dia X até Y".
--
-- 1. `comprou_de` (dia de Brasília, inclusive) ao lado do `comprou_ate` da
--    20261322: a ÚLTIMA compra do cliente cai no período.
-- 2. Filtro por DISPARO ANTERIOR, em `carbo_campanha_publico_marcado` (é por
--    ela que a prévia e a criação passam, então as duas valem igual):
--      ref_quem     respondeu       só quem respondeu
--                   nao_respondeu   só quem recebeu e não respondeu
--                   recebeu         só quem recebeu
--                   fora_respondeu  tira quem respondeu
--                   fora_recebeu    tira quem recebeu
--      ref_disparo  um disparo (uuid)      } nenhum dos dois = qualquer disparo
--      ref_modelo   todo disparo do modelo }
--      ref_dias     só mensagens enviadas nos últimos N dias (vazio = sempre)
--    "Recebeu" = a mensagem saiu (status enviado). "Respondeu" = a régua do
--    disparo aberto: mensagem do cliente naquele número depois do envio.
-- 3. A prévia diz quantos o filtro tirou (`fora_do_filtro`).
--
-- ⚠️ Sem os parâmetros novos nada muda: rascunhos e disparos de antes dão o
-- mesmo público. ⚠️ Assinaturas iguais: `carbo_campanha_criar` não foi tocada.
-- ============================================================================

create or replace function public.carbo_campanha_publico_base(p_publico text, p_params jsonb)
returns table (chave text, telefone text, nome text, origem text, quando timestamptz)
language sql stable security definer
set search_path = public
as $$
  with par as (
    select case when nullif(p_params ->> 'dias', '') is null then null
                else now() - make_interval(days => (p_params ->> 'dias')::int) end as desde,
           now() - make_interval(days => coalesce(nullif(p_params ->> 'sem_comprar_dias', '')::int, 30)) as corte,
           -- "Última compra até" (dia de Brasília, inclusive): quem comprou
           -- DEPOIS desse dia fica fora como cliente.
           case when nullif(p_params ->> 'comprou_ate', '') is null then null
                else ((p_params ->> 'comprou_ate')::date + 1)::timestamp at time zone 'America/Sao_Paulo' end as ate,
           -- "Última compra de" (dia de Brasília, inclusive).
           case when nullif(p_params ->> 'comprou_de', '') is null then null
                else ((p_params ->> 'comprou_de')::date)::timestamp at time zone 'America/Sao_Paulo' end as de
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
       and (par.ate is null or cl.ultima < par.ate)
       and (par.de is null or cl.ultima >= par.de)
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
  ),
  -- Quem recebeu (e quem respondeu) o disparo de referência.
  ref as materialized (
    select d.chave,
           bool_or(exists (
             select 1 from public.carbo_wa_mensagens e
              where e.wa_id = d.wa_id and e.numero_id = c.numero_id
                and e.direcao = 'entrada' and e.ocorrido_em > d.enviado_em)) as respondeu
      from public.carbo_campanha_destinatarios d
      join public.carbo_campanhas c on c.id = d.disparo_id
     where nullif(p_params ->> 'ref_quem', '') is not null
       and d.status = 'enviado'
       and (nullif(p_params ->> 'ref_disparo', '') is null or c.id = (p_params ->> 'ref_disparo')::uuid)
       and (nullif(p_params ->> 'ref_modelo', '') is null or c.modelo_nome = p_params ->> 'ref_modelo')
       and (nullif(p_params ->> 'ref_dias', '') is null
            or d.enviado_em > now() - make_interval(days => (p_params ->> 'ref_dias')::int))
     group by d.chave
  )
  select b.chave, b.telefone, b.nome, b.origem, b.quando,
         (n.chave is not null) as bloqueado,
         (r.chave is not null) as recente
    from base b
    left join nao n on n.chave = b.chave
    left join rec r on r.chave = b.chave
    left join ref f on f.chave = b.chave
   where case coalesce(p_params ->> 'ref_quem', '')
           when 'respondeu'      then coalesce(f.respondeu, false)
           when 'nao_respondeu'  then f.chave is not null and not f.respondeu
           when 'recebeu'        then f.chave is not null
           when 'fora_respondeu' then not coalesce(f.respondeu, false)
           when 'fora_recebeu'   then f.chave is null
           else true
         end;
$$;


create or replace function public.carbo_campanha_previa(p_publico text, p_params jsonb default '{}'::jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v      jsonb;
  v_par  jsonb := coalesce(p_params, '{}'::jsonb);
  v_sem  bigint;
begin
  perform public.carbo_exige_app(array['carbo_admin']);
  if p_publico is null or p_publico not in ('carrinho', 'clientes', 'recompra', 'todos') then
    raise exception 'Público desconhecido: %', coalesce(p_publico, '(vazio)');
  end if;
  if coalesce(v_par ->> 'ref_quem', '') not in
       ('', 'respondeu', 'nao_respondeu', 'recebeu', 'fora_respondeu', 'fora_recebeu') then
    raise exception 'Filtro de disparo anterior desconhecido: %', v_par ->> 'ref_quem';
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
            from public.carbo_campanha_publico_marcado(p_publico, v_par) x) m;

  -- Quantos o filtro de disparo anterior tirou: o mesmo público sem ele.
  if nullif(v_par ->> 'ref_quem', '') is not null then
    select count(*) into v_sem
      from public.carbo_campanha_publico_marcado(p_publico, v_par - 'ref_quem') x
     where not x.bloqueado and not x.recente;
    v := v || jsonb_build_object('fora_do_filtro', greatest(0, v_sem - (v ->> 'total')::bigint));
  end if;
  return v;
end $$;


revoke all on function public.carbo_campanha_publico_base(text, jsonb) from public, anon, authenticated;
revoke all on function public.carbo_campanha_publico_marcado(text, jsonb) from public, anon, authenticated;
grant execute on function public.carbo_campanha_publico_base(text, jsonb) to service_role;
grant execute on function public.carbo_campanha_publico_marcado(text, jsonb) to service_role;
revoke all on function public.carbo_campanha_previa(text, jsonb) from public, anon;
grant execute on function public.carbo_campanha_previa(text, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
