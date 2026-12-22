-- ─────────────────────────────────────────────────────────────────────────────
-- Contas a pagar e a receber IGUAIS ao Bling (22/12/2026)
--
-- Pedido do dono do processo: "quero que fique exatamente igual ao Bling… hoje o
-- nosso sistema está tendo divergência de valores, datas das baixas… o Bling é
-- nossa fonte… sempre vai ser feita a comparação Bling × Hub".
--
-- Quatro furos achados lendo o código (nenhum dava erro):
--   1. MATRIZ: título EXCLUÍDO no Bling nunca saía daqui — a listagem do espelho
--      só acrescenta, e o aplicador só cancelava quem "não está no espelho".
--   2. MATRIZ e FILIAL: o detalhe (saldo, nº do documento, histórico, conta,
--      borderôs) era lido UMA vez. Segunda baixa parcial, título editado e baixa
--      refeita com outra data no Bling ficavam com o dado velho.
--   3. MATRIZ: a data da baixa daqui vencia a do Bling (`coalesce(paid_at, …)`).
--   4. FILIAL: quitado antes de 22/10 nunca teve o borderô lido (sem data de
--      baixa), e a varredura do `bling2-sync` regravava o nº do documento com o
--      id do título e o histórico com vazio a cada 30 min.
--
-- O que esta migração faz:
--   A. colunas `bordero` / `bordero_em` nos quatro espelhos (o cru da baixa);
--   B. o gatilho da filial deixa de aceitar vazio por cima de dado bom;
--   C. o aplicador da matriz ganha as duas regras de "o Bling é a fonte" —
--      ⚠️ DESLIGADAS (`fin_bling_baixa_config.bling_e_a_fonte = false`): ligado,
--      excluído no Bling vira cancelado aqui e o DIA da baixa passa a ser o do
--      borderô. Desligado, a função faz exatamente o que fazia;
--   D. `fin_contas_conferencia(empresa, tipo)`: a comparação Hub × Bling, título
--      a título, com o motivo de cada diferença (só leitura).
--
-- Os robôs (`bling-contas-espelho`, `bling2-contas`) sobem pelo push e passam a
-- reler o detalhe em rodízio; funcionam antes e depois desta migração.
-- Medir, ensaiar e ligar: `supabase/consultas/contas_iguais_ao_bling.sql`.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── A. o cru do borderô (a data e os valores da baixa) ──────────────────────
alter table public.bling_contas_pagar     add column if not exists bordero jsonb, add column if not exists bordero_em timestamptz;
alter table public.bling_contas_receber   add column if not exists bordero jsonb, add column if not exists bordero_em timestamptz;
alter table public.bling2_contas_pagar    add column if not exists bordero jsonb, add column if not exists bordero_em timestamptz;
alter table public.bling2_contas_receber  add column if not exists bordero jsonb, add column if not exists bordero_em timestamptz;

-- A fila de releitura da filial ordena por `detalhe_em`.
create index if not exists bling2_contas_pagar_detalhe_em_idx   on public.bling2_contas_pagar   (detalhe_em nulls first);
create index if not exists bling2_contas_receber_detalhe_em_idx on public.bling2_contas_receber (detalhe_em nulls first);

-- ── B. filial: vazio não apaga dado bom ─────────────────────────────────────
-- A varredura do `bling2-sync` lê a LISTAGEM, que não traz nº do documento,
-- histórico, emissão nem data de pagamento: ela grava `numero = <id do título>`
-- e `historico = null` por cima do que o detalhe trouxe. (O `bling2-sync` não é
-- tocado: é ele quem renova o token do Bling 2.)
create or replace function public.bling2_contas_nao_apaga_pagamento()
returns trigger language plpgsql as $$
begin
  if new.data_pagamento is null and old.data_pagamento is not null
     and coalesce(new.situacao, '') in ('2','3') then
    new.data_pagamento := old.data_pagamento;
  end if;
  if new.saldo is null and old.saldo is not null then
    new.saldo := old.saldo;
  end if;
  if coalesce(old.numero, '') <> '' and old.numero <> old.bling_id::text
     and (coalesce(new.numero, '') = '' or new.numero = new.bling_id::text) then
    new.numero := old.numero;
  end if;
  if coalesce(new.historico, '') = '' and coalesce(old.historico, '') <> '' then
    new.historico := old.historico;
  end if;
  if new.data_emissao is null and old.data_emissao is not null then
    new.data_emissao := old.data_emissao;
  end if;
  return new;
end $$;

-- ── C. o aplicador da matriz ────────────────────────────────────────────────
alter table public.fin_bling_baixa_config
  add column if not exists bling_e_a_fonte boolean not null default false;   -- ⚠️ nasce DESLIGADO

-- O texto vivo fica guardado antes da troca (a produção pode não ser o repositório).
do $bk$
begin
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  select '20261295', 'fin_bling1_contas_aplicar (texto de antes)', true, pg_get_functiondef(p.oid)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'fin_bling1_contas_aplicar';
exception when others then
  raise warning 'backup do aplicador não gravado: %', sqlerrm;
end $bk$;

-- ⚠️ Parâmetro novo com default criaria SOBRECARGA, e o cron chama `(false)`:
-- as duas assinaturas conviveriam e a chamada ficaria ambígua. A antiga sai.
drop function if exists public.fin_bling1_contas_aplicar(boolean);

create or replace function public.fin_bling1_contas_aplicar(p_ensaio boolean default true, p_bling_manda boolean default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_res        jsonb := '{}'::jsonb;
  v_espelho_ok boolean;
  v_pagar_upd  int := 0; v_pagar_ins int := 0; v_pagar_sumiu int := 0; v_pagar_sem_venc int := 0;
  v_rec_upd    int := 0; v_rec_ins   int := 0; v_rec_sumiu   int := 0; v_rec_sem_venc   int := 0;
  v_pagar_estornados int := 0; v_rec_estornados int := 0;
  v_manda      boolean;
begin
  -- ⚠️ "O Bling é a fonte" nasce DESLIGADO (`fin_bling_baixa_config.bling_e_a_fonte`):
  -- sem ele a função faz exatamente o que fazia. O 2º argumento serve ao ENSAIO
  -- (`select fin_bling1_contas_aplicar(true, true)` mostra o que mudaria ligado).
  v_manda := coalesce(p_bling_manda,
                      (select c.bling_e_a_fonte from public.fin_bling_baixa_config c limit 1), false);
  v_espelho_ok :=
        exists (select 1 from public.bling_contas_espelho_log
                where ok and rodou_em > now() - interval '1 hour'
                  and resumo ? 'pagar' and resumo ? 'receber')
    and (select count(*) from public.bling_contas_pagar)   >= 100
    and (select count(*) from public.bling_contas_receber) >= 100;

  begin
    -- ── CONTAS A PAGAR ─────────────────────────────────────────────────────
    with b as (
      select bp.bling_id, bp.valor, bp.vencimento, bp.visto_em,
             -- data pura ⇒ meio-dia de Brasília (nunca vira o dia anterior)
             case when bp.data_pagamento is not null
                  then (bp.data_pagamento::text || ' 12:00')::timestamp at time zone 'America/Sao_Paulo' end as pago_em,
             nullif(bp.numero, '') as numero,
             coalesce(nullif(bp.contato_nome, ''), nullif(c.nome, ''), nullif(c.fantasia, ''),
                      'Fornecedor não identificado') as nome,
             case bp.situacao when '2' then 'pago' when '4' then 'cancelado' when '5' then 'cancelado'
                              when 'excluido' then (case when v_manda then 'excluido' else 'programado' end)
                              else 'programado' end as st
      from public.bling_contas_pagar bp
      left join public.bling_contacts c on c.bling_id = bp.contato_id
    ), base as (
      select pp.*, b.valor as b_valor, b.vencimento as b_venc, b.pago_em as b_pago_em,
             b.numero as b_numero, b.nome as b_nome, b.st as b_st,
             -- ⚠️ a baixa daqui chegou ao Bling e o Bling, lido DEPOIS, diz aberto
             coalesce(pp.bling_baixa_em is not null and b.st = 'programado'
                      and b.visto_em > pp.bling_baixa_em, false) as estornado_la
      from public.purchase_payables pp
      join b on b.bling_id = pp.bling_id
      where pp.source = 'bling'
    ), st as (
      select x.*,
             (case
                when x.b_st = 'excluido' then 'cancelado'                             -- excluído no Bling
                when x.b_st = 'pago' then 'pago'
                when x.estornado_la then 'programado'
                when x.paid_by is not null and x.status = 'pago' then 'pago'          -- baixa feita AQUI
                when x.b_st = 'cancelado' then 'cancelado'
                when x.status = 'cancelado' then 'cancelado'                          -- cancelado AQUI
                else 'programado'
              end)::public.payable_status as st_novo
      from base x
    ), novo as (
      select s.id,
             coalesce(s.b_valor, s.amount) as amount,
             coalesce(s.b_venc, s.due_date) as due_date,
             s.st_novo as status,
             case when s.supplier_name in ('', 'Fornecedor não identificado')
                  then s.b_nome else s.supplier_name end as supplier_name,
             coalesce(s.b_numero, s.bling_numero) as bling_numero,
             case when s.st_novo = 'pago' and not s.estornado_la then
               case when v_manda and s.b_st = 'pago' and s.b_pago_em is not null
                         and (s.paid_at is null
                              or (s.paid_at at time zone 'America/Sao_Paulo')::date
                                 <> (s.b_pago_em at time zone 'America/Sao_Paulo')::date)
                    then s.b_pago_em                          -- o DIA da baixa é o do borderô
                    else coalesce(s.paid_at, s.b_pago_em) end
             end as paid_at,
             case when s.estornado_la then null else s.paid_by end as paid_by,
             case when s.estornado_la then null else s.bling_baixa_em end as bling_baixa_em,
             case when s.estornado_la then null else s.bling_baixa_bordero end as bling_baixa_bordero,
             s.estornado_la, (s.b_st = 'excluido') as excluido_la
      from st s
    )
    , upd as (
    update public.purchase_payables pp
       set amount = n.amount, due_date = n.due_date, status = n.status,
           supplier_name = n.supplier_name, bling_numero = n.bling_numero,
           paid_at = n.paid_at, paid_by = n.paid_by,
           bling_baixa_em = n.bling_baixa_em, bling_baixa_bordero = n.bling_baixa_bordero,
           notes = case when n.estornado_la
                        then coalesce(pp.notes || ' · ', '') || 'baixa estornada no Bling (' ||
                             to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || ')'
                        when n.excluido_la and pp.status::text <> 'cancelado'
                        then coalesce(pp.notes || ' · ', '') || 'excluído no Bling 1 (' ||
                             to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || ')'
                        else pp.notes end,
           updated_at = now()
      from novo n
     where pp.id = n.id
       and (pp.amount, pp.due_date, pp.status, pp.supplier_name, pp.bling_numero,
            pp.paid_at, pp.paid_by, pp.bling_baixa_em, pp.bling_baixa_bordero)
           is distinct from
           (n.amount, n.due_date, n.status, n.supplier_name, n.bling_numero,
            n.paid_at, n.paid_by, n.bling_baixa_em, n.bling_baixa_bordero)
    returning n.estornado_la
    )
    select count(*), count(*) filter (where estornado_la) into v_pagar_upd, v_pagar_estornados from upd;

    insert into public.purchase_payables
      (source, bling_id, bling_numero, supplier_name, amount, due_date, status, paid_at, currency, notes, bling_raw)
    select 'bling', bp.bling_id, nullif(bp.numero, ''),
           coalesce(nullif(bp.contato_nome, ''), nullif(c.nome, ''), nullif(c.fantasia, ''), 'Fornecedor não identificado'),
           coalesce(bp.valor, 0), bp.vencimento,
           (case bp.situacao when '2' then 'pago' when '4' then 'cancelado' when '5' then 'cancelado'
                             else 'programado' end)::public.payable_status,
           case when bp.situacao = '2' and bp.data_pagamento is not null
                then (bp.data_pagamento::text || ' 12:00')::timestamp at time zone 'America/Sao_Paulo' end,
           'BRL', bp.historico, bp.listagem
      from public.bling_contas_pagar bp
      left join public.bling_contacts c on c.bling_id = bp.contato_id
     where bp.vencimento is not null
       and bp.situacao is distinct from 'excluido'
       and not exists (select 1 from public.purchase_payables pp where pp.bling_id = bp.bling_id)
    on conflict (bling_id) do nothing;
    get diagnostics v_pagar_ins = row_count;

    select count(*) into v_pagar_sem_venc from public.bling_contas_pagar bp
     where bp.vencimento is null
       and not exists (select 1 from public.purchase_payables pp where pp.bling_id = bp.bling_id);

    if v_espelho_ok then
      update public.purchase_payables pp
         set status = 'cancelado',
             notes  = coalesce(pp.notes || ' · ', '') || 'não está mais no Bling 1 (' ||
                      to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || ')',
             updated_at = now()
       where pp.source = 'bling' and pp.bling_id is not null
         and pp.status in ('programado', 'atrasado')
         and pp.paid_by is null
         and not exists (select 1 from public.bling_contas_pagar b where b.bling_id = pp.bling_id);
      get diagnostics v_pagar_sumiu = row_count;
    end if;

    -- ── CONTAS A RECEBER ───────────────────────────────────────────────────
    with b as (
      select br.bling_id, br.valor, br.vencimento, br.visto_em,
             case when br.data_pagamento is not null
                  then (br.data_pagamento::text || ' 12:00')::timestamp at time zone 'America/Sao_Paulo' end as pago_em,
             nullif(br.numero, '') as numero,
             coalesce(nullif(br.contato_nome, ''), nullif(c.nome, ''), nullif(c.fantasia, ''),
                      'Cliente não identificado') as nome,
             br.contato_documento,
             case br.situacao when '2' then 'recebido' when '4' then 'cancelado' when '5' then 'cancelado'
                              when 'excluido' then (case when v_manda then 'excluido' else 'programado' end)
                              else 'programado' end as st
      from public.bling_contas_receber br
      left join public.bling_contacts c on c.bling_id = br.contato_id
    ), base as (
      select r.*, b.valor as b_valor, b.vencimento as b_venc, b.pago_em as b_pago_em,
             b.numero as b_numero, b.nome as b_nome, b.st as b_st, b.contato_documento as b_doc,
             coalesce(r.bling_baixa_em is not null and b.st = 'programado'
                      and b.visto_em > r.bling_baixa_em, false) as estornado_la
      from public.receivables r
      join b on b.bling_id = r.bling_id
      where r.source = 'bling'
    ), st as (
      select x.*,
             case
               when x.b_st = 'excluido' then 'cancelado'                                -- excluído no Bling
               when x.b_st = 'recebido' then 'recebido'
               when x.estornado_la then 'programado'
               when x.received_by is not null and x.status = 'recebido' then 'recebido'   -- baixa feita AQUI
               when x.b_st = 'cancelado' then 'cancelado'
               when x.status = 'cancelado' then 'cancelado'                               -- cancelado AQUI
               else 'programado'
             end as st_novo
      from base x
    ), novo as (
      select s.id,
             coalesce(s.b_valor, s.amount) as amount,
             coalesce(s.b_venc, s.due_date) as due_date,
             s.st_novo as status,
             case when s.customer_name is null or s.customer_name in ('', 'Cliente não identificado')
                  then s.b_nome else s.customer_name end as customer_name,
             coalesce(s.b_numero, s.bling_numero) as bling_numero,
             coalesce(s.documento, s.b_doc) as documento,
             case when s.st_novo = 'recebido' and not s.estornado_la then
               case when v_manda and s.b_st = 'recebido' and s.b_pago_em is not null
                         and (s.received_at is null
                              or (s.received_at at time zone 'America/Sao_Paulo')::date
                                 <> (s.b_pago_em at time zone 'America/Sao_Paulo')::date)
                    then s.b_pago_em                          -- o DIA da baixa é o do borderô
                    else coalesce(s.received_at, s.b_pago_em) end
             end as received_at,
             case when s.estornado_la then null else s.received_by end as received_by,
             case when s.st_novo = 'recebido' and not s.estornado_la
                  then coalesce(s.recebido_via, case when s.received_by is null then 'bling' end) end as recebido_via,
             case when s.estornado_la then null else s.bling_baixa_em end as bling_baixa_em,
             case when s.estornado_la then null else s.bling_baixa_bordero end as bling_baixa_bordero,
             s.estornado_la, (s.b_st = 'excluido') as excluido_la
      from st s
    )
    , upd as (
    update public.receivables r
       set amount = n.amount, due_date = n.due_date, status = n.status,
           customer_name = n.customer_name, bling_numero = n.bling_numero,
           documento = n.documento, empresa = 'matriz',
           received_at = n.received_at, received_by = n.received_by, recebido_via = n.recebido_via,
           bling_baixa_em = n.bling_baixa_em, bling_baixa_bordero = n.bling_baixa_bordero,
           notes = case when n.estornado_la
                        then coalesce(r.notes || ' · ', '') || 'baixa estornada no Bling (' ||
                             to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || ')'
                        when n.excluido_la and r.status::text <> 'cancelado'
                        then coalesce(r.notes || ' · ', '') || 'excluído no Bling 1 (' ||
                             to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || ')'
                        else r.notes end,
           updated_at = now()
      from novo n
     where r.id = n.id
       and (r.amount, r.due_date, r.status, r.customer_name, r.bling_numero, r.documento, r.empresa,
            r.received_at, r.received_by, r.recebido_via, r.bling_baixa_em, r.bling_baixa_bordero)
           is distinct from
           (n.amount, n.due_date, n.status, n.customer_name, n.bling_numero, n.documento, 'matriz',
            n.received_at, n.received_by, n.recebido_via, n.bling_baixa_em, n.bling_baixa_bordero)
    returning n.estornado_la
    )
    select count(*), count(*) filter (where estornado_la) into v_rec_upd, v_rec_estornados from upd;

    insert into public.receivables
      (source, bling_id, bling_numero, customer_name, amount, currency, due_date, status, received_at, recebido_via,
       notes, bling_raw, empresa, documento)
    select 'bling', br.bling_id, nullif(br.numero, ''),
           coalesce(nullif(br.contato_nome, ''), nullif(c.nome, ''), nullif(c.fantasia, ''), 'Cliente não identificado'),
           coalesce(br.valor, 0), 'BRL', br.vencimento,
           case br.situacao when '2' then 'recebido' when '4' then 'cancelado' when '5' then 'cancelado'
                            else 'programado' end,
           case when br.situacao = '2' and br.data_pagamento is not null
                then (br.data_pagamento::text || ' 12:00')::timestamp at time zone 'America/Sao_Paulo' end,
           case when br.situacao = '2' then 'bling' end,
           br.historico, br.listagem, 'matriz', br.contato_documento
      from public.bling_contas_receber br
      left join public.bling_contacts c on c.bling_id = br.contato_id
     where br.vencimento is not null
       and br.situacao is distinct from 'excluido'
       and not exists (select 1 from public.receivables r where r.bling_id = br.bling_id)
    on conflict (bling_id) where bling_id is not null do nothing;
    get diagnostics v_rec_ins = row_count;

    select count(*) into v_rec_sem_venc from public.bling_contas_receber br
     where br.vencimento is null
       and not exists (select 1 from public.receivables r where r.bling_id = br.bling_id);

    if v_espelho_ok then
      update public.receivables r
         set status = 'cancelado',
             notes  = coalesce(r.notes || ' · ', '') || 'não está mais no Bling 1 (' ||
                      to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || ')',
             updated_at = now()
       where r.source = 'bling' and r.bling_id is not null
         and r.status = 'programado' and r.received_by is null
         and not exists (select 1 from public.bling_contas_receber b where b.bling_id = r.bling_id);
      get diagnostics v_rec_sumiu = row_count;
    end if;

    v_res := jsonb_build_object(
      'ensaio', p_ensaio,
      'bling_e_a_fonte', v_manda,
      'espelho_em_dia', v_espelho_ok,
      'pagar',   jsonb_build_object('atualizados', v_pagar_upd, 'novos', v_pagar_ins,
                                    'sumiram_do_bling', v_pagar_sumiu, 'sem_vencimento', v_pagar_sem_venc,
                                    'estornados_no_bling', v_pagar_estornados),
      'receber', jsonb_build_object('atualizados', v_rec_upd, 'novos', v_rec_ins,
                                    'sumiram_do_bling', v_rec_sumiu, 'sem_vencimento', v_rec_sem_venc,
                                    'estornados_no_bling', v_rec_estornados));

    if p_ensaio then
      raise exception using errcode = 'P0001', message = '__ensaio__';
    end if;
  exception when sqlstate 'P0001' then
    if sqlerrm <> '__ensaio__' then raise; end if;
  end;

  return v_res;
end;
$$;

revoke execute on function public.fin_bling1_contas_aplicar(boolean, boolean) from public, anon, authenticated;
grant  execute on function public.fin_bling1_contas_aplicar(boolean, boolean) to service_role;

-- ── D. a conferência Hub × Bling ────────────────────────────────────────────
-- MATRIZ: as telas leem `purchase_payables` / `receivables`; o Bling é o espelho
-- `bling_contas_*` (a listagem INTEIRA relida a cada 10 min). A função junta os
-- dois pelo id do título e diz, por motivo, o que não bate.
-- FILIAL: as telas leem o próprio espelho (`bling2_contas_*`), então não há dois
-- lados para divergir — o que se mede é o que falta o espelho saber.
-- ⚠️ Só leitura. Roda como DONO, guardada pelo app do Finanças (no SQL Editor e
-- no cron a guarda deixa passar).
create or replace function public.fin_contas_conferencia(
  p_empresa    text default 'matriz',
  p_tipo       text default 'pagar',
  p_por_motivo integer default 25
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  v        jsonb;
  v_esp    text;
  v_hub    text;
  v_nome   text;
  v_pago   text;
  v_data   text;
  v_por    text;
  v_ult    timestamptz;
  v_cfg    jsonb;
begin
  perform public.carbo_exige_app(array['carbo_financas']);
  if p_empresa not in ('matriz', 'filial') or p_tipo not in ('pagar', 'receber') then
    raise exception 'Use fin_contas_conferencia(''matriz''|''filial'', ''pagar''|''receber'').';
  end if;
  p_por_motivo := least(greatest(coalesce(p_por_motivo, 25), 0), 200);

  if p_empresa = 'filial' then
    v_esp  := case p_tipo when 'pagar' then 'bling2_contas_pagar' else 'bling2_contas_receber' end;
    v_nome := case p_tipo when 'pagar' then 'fornecedor' else 'cliente' end;
    select max(rodou_em) into v_ult from public.bling2_contas_espelho_log where ok;
    execute format($q$
      with t as (
        select bling_id, numero, %2$I::text as nome, situacao, valor, saldo, vencimento, data_pagamento, detalhe_em, synced_at
          from public.%1$I
      ), d as (
        select 'quitado_sem_data_da_baixa'::text as motivo, t.* from t where situacao = '2' and data_pagamento is null
        union all
        select 'nunca_detalhado', t.* from t where detalhe_em is null and situacao is distinct from 'excluido'
        union all
        select 'sem_numero_do_documento', t.* from t
         where (coalesce(numero, '') = '' or numero = bling_id::text) and situacao is distinct from 'excluido'
        union all
        select 'em_aberto_com_detalhe_de_mais_de_2h', t.* from t
         where situacao in ('1', '3') and detalhe_em < now() - interval '2 hours'
      ), r as (
        select d.*, row_number() over (partition by motivo order by valor desc nulls last, bling_id) as ordem from d
      )
      select jsonb_build_object(
        'por_situacao', (select coalesce(jsonb_agg(jsonb_build_object(
                             'situacao', s.situacao, 'titulos', s.n, 'valor', s.v, 'em_aberto', s.ab) order by s.situacao), '[]'::jsonb)
                           from (select coalesce(situacao, 'nula') as situacao, count(*) as n, coalesce(sum(valor), 0) as v,
                                        coalesce(sum(case situacao when '1' then valor when '3' then coalesce(saldo, valor) end), 0) as ab
                                   from t group by 1) s),
        'divergencias', jsonb_build_object(
          'contagem', (select coalesce(jsonb_object_agg(c.motivo, jsonb_build_object('titulos', c.n, 'valor', c.v)), '{}'::jsonb)
                         from (select motivo, count(*) as n, coalesce(sum(valor), 0) as v from d group by 1) c),
          'exemplos', (select coalesce(jsonb_agg((to_jsonb(r) - 'ordem' - 'synced_at') order by r.motivo, r.ordem), '[]'::jsonb)
                         from r where r.ordem <= %3$s)))
    $q$, v_esp, v_nome, p_por_motivo) into v;
    return jsonb_build_object('empresa', 'filial', 'tipo', p_tipo, 'gerado_em', now(),
                              'ultima_rodada_boa_do_espelho', v_ult) || v;
  end if;

  -- ── matriz ──
  if p_tipo = 'pagar' then
    v_esp := 'bling_contas_pagar';   v_hub := 'purchase_payables'; v_nome := 'supplier_name';
    v_pago := 'pago';     v_data := 'paid_at';     v_por := 'paid_by';
  else
    v_esp := 'bling_contas_receber'; v_hub := 'receivables';       v_nome := 'customer_name';
    v_pago := 'recebido'; v_data := 'received_at'; v_por := 'received_by';
  end if;
  select max(rodou_em) into v_ult from public.bling_contas_espelho_log where ok;
  select to_jsonb(c) - 'id' - 'teste_ids' into v_cfg from public.fin_bling_baixa_config c limit 1;

  execute format($q$
    with e as (
      select bling_id, situacao, valor, saldo, vencimento, data_pagamento, numero, contato_nome, detalhe_em, visto_em
        from public.%1$I
    ), h as (
      select x.id, x.source::text as origem, x.bling_id::bigint as bling_id, x.bling_numero::text as numero, x.%3$I::text as nome,
             x.amount as valor, x.due_date as vencimento,
             case when x.status::text = 'atrasado' then 'programado' else x.status::text end as status,
             x.%4$I as baixa_em, x.%5$I as baixa_por, x.bling_baixa_em, x.bling_baixa_erro
        from public.%2$I x
    ), j as (
      select e.bling_id as e_id, h.id as h_id, coalesce(e.bling_id, h.bling_id) as bling_id,
             coalesce(nullif(e.numero, ''), h.numero) as numero, coalesce(h.nome, e.contato_nome) as nome,
             coalesce(h.origem, 'bling') as origem,
             e.situacao as bling_situacao, e.valor as bling_valor, e.saldo as bling_saldo,
             e.vencimento as bling_vencimento, e.data_pagamento as bling_baixa,
             case e.situacao when '2' then %6$L when '4' then 'cancelado' when '5' then 'cancelado'
                             when 'excluido' then 'excluido' else 'programado' end as e_status,
             h.status as hub_status, h.valor as hub_valor, h.vencimento as hub_vencimento,
             (h.baixa_em at time zone 'America/Sao_Paulo')::date as hub_baixa,
             (h.baixa_por is not null) as baixa_feita_aqui,
             (h.bling_baixa_em is not null) as baixa_enviada_ao_bling, h.bling_baixa_erro
        from e
        full join (select * from h where origem = 'bling' and bling_id is not null) h on h.bling_id = e.bling_id
      union all
      select null::bigint, h.id, h.bling_id, h.numero, h.nome, coalesce(h.origem, 'manual'),
             null::text, null::numeric, null::numeric, null::date, null::date, null::text,
             h.status, h.valor, h.vencimento, (h.baixa_em at time zone 'America/Sao_Paulo')::date,
             (h.baixa_por is not null), (h.bling_baixa_em is not null), h.bling_baixa_erro
        from h where origem is distinct from 'bling' or bling_id is null
    ), d as (
      select 'so_no_bling'::text as motivo, j.* from j
       where h_id is null and e_status <> 'excluido' and bling_vencimento is not null
      union all select 'so_no_bling_sem_vencimento', j.* from j
       where h_id is null and e_status <> 'excluido' and bling_vencimento is null
      union all select 'so_no_hub', j.* from j
       where e_id is null and origem = 'bling' and hub_status <> 'cancelado'
      union all select 'so_existe_no_hub_nao_veio_do_bling', j.* from j
       where e_id is null and origem <> 'bling' and hub_status <> 'cancelado'
      union all select 'excluido_no_bling', j.* from j
       where e_status = 'excluido' and h_id is not null and hub_status <> 'cancelado'
      union all select 'baixado_aqui_aberto_no_bling', j.* from j
       where hub_status = %6$L and e_status = 'programado'
      union all select 'aberto_aqui_quitado_no_bling', j.* from j
       where hub_status = 'programado' and e_status = %6$L
      union all select 'cancelado_aqui_aberto_no_bling', j.* from j
       where hub_status = 'cancelado' and e_status = 'programado'
      union all select 'situacao_diferente', j.* from j
       where h_id is not null and e_id is not null and e_status <> 'excluido' and hub_status <> e_status
         and not (hub_status = %6$L and e_status = 'programado')
         and not (hub_status = 'programado' and e_status = %6$L)
         and not (hub_status = 'cancelado' and e_status = 'programado')
      union all select 'valor_diferente', j.* from j
       where h_id is not null and e_id is not null and e_status <> 'excluido'
         and bling_valor is not null and abs(coalesce(hub_valor, 0) - bling_valor) >= 0.005
      union all select 'vencimento_diferente', j.* from j
       where h_id is not null and e_id is not null and e_status <> 'excluido'
         and bling_vencimento is not null and hub_vencimento is distinct from bling_vencimento
      union all select 'data_da_baixa_diferente', j.* from j
       where hub_status = %6$L and e_status = %6$L and bling_baixa is not null and hub_baixa is not null
         and hub_baixa <> bling_baixa
      union all select 'sem_data_da_baixa_no_hub', j.* from j
       where hub_status = %6$L and e_status = %6$L and hub_baixa is null and bling_baixa is not null
      union all select 'baixa_do_bling_ainda_sem_data_lida', j.* from j
       where e_status = %6$L and bling_baixa is null
    ), r as (
      select d.*, row_number() over (partition by motivo
                                     order by coalesce(bling_valor, hub_valor) desc nulls last, bling_id, h_id) as ordem
        from d
    )
    select jsonb_build_object(
      'espelho', (select jsonb_build_object(
                    'titulos', count(*),
                    'nunca_detalhados', count(*) filter (where detalhe_em is null and situacao is distinct from 'excluido'),
                    'fora_da_ultima_listagem', count(*) filter (where situacao is distinct from 'excluido'
                                                                  and visto_em < %7$L::timestamptz - interval '30 minutes'),
                    'excluidos_no_bling', count(*) filter (where situacao = 'excluido'),
                    'em_aberto_com_detalhe_de_mais_de_2h', count(*) filter (where situacao in ('1', '3')
                                                                              and detalhe_em < now() - interval '2 hours'))
                    from e),
      'bling_por_situacao', (select coalesce(jsonb_agg(jsonb_build_object(
                                 'situacao', s.situacao, 'titulos', s.n, 'valor', s.v, 'em_aberto', s.ab) order by s.situacao), '[]'::jsonb)
                               from (select coalesce(situacao, 'nula') as situacao, count(*) as n, coalesce(sum(valor), 0) as v,
                                            coalesce(sum(case situacao when '1' then valor when '3' then coalesce(saldo, valor) end), 0) as ab
                                       from e group by 1) s),
      'hub_por_status', (select coalesce(jsonb_agg(jsonb_build_object(
                             'origem', s.origem, 'status', s.status, 'titulos', s.n, 'valor', s.v) order by s.origem, s.status), '[]'::jsonb)
                           from (select coalesce(origem, 'manual') as origem, status, count(*) as n, coalesce(sum(valor), 0) as v
                                   from h group by 1, 2) s),
      'em_aberto', jsonb_build_object(
          'bling', (select jsonb_build_object('titulos', count(*),
                                              'valor', coalesce(sum(case situacao when '3' then coalesce(saldo, valor) else valor end), 0),
                                              'com_baixa_parcial', count(*) filter (where situacao = '3'))
                      from e where situacao in ('1', '3')),
          'hub',   (select jsonb_build_object('titulos', count(*), 'valor', coalesce(sum(valor), 0))
                      from h where status = 'programado')),
      'quitado', jsonb_build_object(
          'bling', (select jsonb_build_object('titulos', count(*), 'valor', coalesce(sum(valor), 0)) from e where situacao = '2'),
          'hub',   (select jsonb_build_object('titulos', count(*), 'valor', coalesce(sum(valor), 0)) from h where status = %6$L)),
      'divergencias', jsonb_build_object(
        'contagem', (select coalesce(jsonb_object_agg(c.motivo, jsonb_build_object('titulos', c.n, 'valor', c.v)), '{}'::jsonb)
                       from (select motivo, count(*) as n, coalesce(sum(coalesce(bling_valor, hub_valor)), 0) as v from d group by 1) c),
        'exemplos', (select coalesce(jsonb_agg((to_jsonb(r) - 'ordem' - 'e_id' - 'h_id' - 'e_status') order by r.motivo, r.ordem), '[]'::jsonb)
                       from r where r.ordem <= %8$s)))
  $q$, v_esp, v_hub, v_nome, v_data, v_por, v_pago, coalesce(v_ult, now()), p_por_motivo) into v;

  return jsonb_build_object('empresa', 'matriz', 'tipo', p_tipo, 'gerado_em', now(),
                            'ultima_rodada_boa_do_espelho', v_ult, 'config', v_cfg) || v;
end;
$fn$;

revoke execute on function public.fin_contas_conferencia(text, text, integer) from public, anon;
grant  execute on function public.fin_contas_conferencia(text, text, integer) to authenticated, service_role;

insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
values ('20261295', 'contas iguais ao Bling', true,
        'colunas do borderô, gatilho da filial, aplicador com bling_e_a_fonte (desligado) e fin_contas_conferencia');
