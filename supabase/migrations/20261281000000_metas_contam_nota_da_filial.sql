-- ═══════════════════════════════════════════════════════════════════════════
-- Metas (Faturado): a nota de venda da FILIAL também fatura (16/12/2026)
--
-- Pedido do dono do processo: "essas notas da filial tem que deixar claro que
-- é da filial mas entra para o faturamento do mês das vendas do b2b".
-- Medido em dez/2026 (`supabase/consultas/nfs_do_mes_x_metas.sql`): 2 vendas
-- do Anderson Aragão, R$ 9.840, faturadas pela filial (série 2), fora das
-- Metas — a `crm_metas_board` só aceitava `bling_nf_id` (a nota da MATRIZ).
--
-- 1. `carbo_pedido_nf_filial_de_venda(bling2_nf_id, external_ref)`: a nota da
--    filial do pedido é de VENDA e vale (`bling2_nf_e_valida`, sem natureza de
--    bonificação nem de remessa). A nota sai da coluna do pedido OU do pedido
--    no Bling 2 (`external_ref 'bling2-<id>'` → `bling2_orders.nf_bling_id`) —
--    o mesmo elo da `carbo_nfs_do_mes`.
-- 2. A `crm_metas_board` (ou o núcleo dela, se a segurança a embrulhou) troca
--    `and <x>.bling_nf_id is not null` por "matriz OU filial de venda", no
--    TEXTO VIVO. A guarda da matriz que vem logo depois (NF inválida ou de
--    bonificação) continua valendo: com `bling_nf_id` nulo ela é verdadeira.
--    ⚠️ Não casou exatamente UMA vez ⇒ função mantida e o motivo vai a
--    `carbo_migracao_log`. Nunca aborta.
-- 3. `crm_metas_filial(ano, mes)` (jsonb): quanto do faturado veio da filial,
--    para a tela DIZER. R$ do time só gestor; da própria linha, a pessoa.
--
-- ⚠️ A COMISSÃO (`crm_comissao_agregado/_detalhe`) NÃO foi tocada: mexer em
--    dinheiro a pagar é decisão à parte.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create table if not exists public.carbo_backup_funcoes (
  guardado_em timestamptz not null default now(),
  funcao      text not null,
  definicao   text not null
);

-- ─── 1. A regra da nota da filial, num lugar só ─────────────────────────────
create or replace function public.carbo_pedido_nf_filial_de_venda(p_bling2_nf_id bigint, p_external_ref text)
returns boolean
language sql stable security definer set search_path = public as $f$
  select exists (
    select 1
      from public.bling2_nfe n2
     where n2.bling_id = coalesce(
             nullif(p_bling2_nf_id, 0),
             (select nullif(bo.nf_bling_id, 0)
                from public.bling2_orders bo
               where p_external_ref like 'bling2-%'
                 and bo.bling_id = nullif(substring(p_external_ref from '^bling2-(\d+)$'), '')::bigint
               limit 1))
       and public.bling2_nf_e_valida(n2.situacao)
       and not coalesce(public.carbo_natureza_e_bonificacao(
             coalesce(n2.natureza_operacao, (n2.raw_data -> 'naturezaOperacao') ->> 'id')), false)
       and not coalesce(public.carbo_natureza_sem_faturamento(
             coalesce(n2.natureza_operacao, (n2.raw_data -> 'naturezaOperacao') ->> 'id')), false)
  )
$f$;

revoke all on function public.carbo_pedido_nf_filial_de_venda(bigint, text) from public, anon, authenticated;
grant execute on function public.carbo_pedido_nf_filial_de_venda(bigint, text) to service_role;

-- ─── 2. O Placar: matriz OU filial ──────────────────────────────────────────
do $metas$
declare
  v_alvo regprocedure;
  v_def  text;
  v_novo text;
  v_n    int;
  c_nf   constant text := 'and\s+(\w+)\.bling_nf_id\s+is\s+not\s+null';
begin
  v_alvo := coalesce(
    to_regprocedure('public.crm_metas_board__nucleo(integer,integer,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,integer)'),
    to_regprocedure('public.crm_metas_board(integer,integer,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,integer)'));
  if v_alvo is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261281000000', 'crm_metas_board', false, 'função não encontrada');
    return;
  end if;
  v_def := pg_get_functiondef(v_alvo);
  if v_def ~ 'carbo_pedido_nf_filial_de_venda' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261281000000', v_alvo::text, true, 'já trocada');
    return;
  end if;
  select count(*) into v_n from regexp_matches(v_def, c_nf, 'gi');
  if v_n <> 1 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261281000000', v_alvo::text, false,
            format('"and <x>.bling_nf_id is not null": esperava 1, achei %s — função mantida', v_n));
    return;
  end if;
  v_novo := regexp_replace(v_def, c_nf,
    E'and (\\1.bling_nf_id is not null\n           -- a nota de venda da FILIAL também fatura (20261281)\n           or public.carbo_pedido_nf_filial_de_venda(\\1.bling2_nf_id, \\1.external_ref))', 'i');
  insert into public.carbo_backup_funcoes(funcao, definicao) values ('crm_metas_board', v_def);
  execute v_novo;   -- create or replace, mesma assinatura: grants ficam
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261281000000', v_alvo::text, true, 'trocada');
exception when others then
  raise warning 'crm_metas_board não foi trocada: %', sqlerrm;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261281000000', 'crm_metas_board', false, sqlstate || ' · ' || sqlerrm);
end $metas$;

-- ─── 3. Quanto veio da filial (a tela diz) ─────────────────────────────────
-- Mesmas regras do Faturado do Placar para o pedido que fatura SÓ pela filial
-- (sem nota da matriz).
create or replace function public.crm_metas_filial(p_ano int, p_mes int)
returns jsonb
language plpgsql stable security definer set search_path = public as $f$
declare
  v_de   date := make_date(p_ano, p_mes, 1);
  v_ate  date := (make_date(p_ano, p_mes, 1) + interval '1 month')::date;
  v_eu   uuid := auth.uid();
  v_gest boolean;
  r      record;
begin
  if not coalesce(public.carbo_e_time_interno(), false) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
  v_gest := coalesce(public.carbo_is_gestor(v_eu), false);

  with filial as (
    select o.vendedor_id,
           greatest(o.total - public.carboze_valor_servico(o.items), 0)::numeric as valor
      from public.carboze_orders o
     where o.vendedor_id in (select p.id from public.profiles p where coalesce(p.is_vendedor, false))
       and o.bling_nf_id is null
       and public.carbo_pedido_nf_filial_de_venda(o.bling2_nf_id, o.external_ref)
       and o.status::text not in ('quote', 'cancelled')
       and not coalesce(o.excluir_metricas, false)
       and public.carbo_dia_da_venda(o.sale_date, o.created_at) >= v_de
       and public.carbo_dia_da_venda(o.sale_date, o.created_at) <  v_ate
  ),
  por as (
    select vendedor_id, sum(valor) as valor, count(*) as qtd
      from filial where valor > 0 group by vendedor_id
  )
  select coalesce(sum(valor), 0)                                  as time_valor,
         coalesce(max(valor) filter (where vendedor_id = v_eu), 0) as meu_valor,
         coalesce(jsonb_agg(jsonb_build_object(
           'vendedor_id', vendedor_id,
           'valor', case when v_gest or vendedor_id = v_eu then valor end,
           'qtd',   case when v_gest or vendedor_id = v_eu then qtd end)), '[]'::jsonb) as lista
    into r
    from por;

  return jsonb_build_object(
    'time',       case when v_gest then r.time_valor end,
    'meu',        r.meu_valor,
    'vendedores', r.lista
  );
end $f$;

revoke all on function public.crm_metas_filial(int, int) from public, anon;
grant execute on function public.crm_metas_filial(int, int) to authenticated, service_role;

do $$
begin
  insert into public.carbo_seg_uso(app, nome) values ('crm', 'crm_metas_filial'), ('admin', 'crm_metas_filial') on conflict do nothing;
  perform public.carbo_seg_calcular();
exception when others then
  raise warning 'segurança: recalcular o plano falhou: % (%)', sqlerrm, sqlstate;
end $$;

notify pgrst, 'reload schema';
