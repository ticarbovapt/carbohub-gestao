-- ═══════════════════════════════════════════════════════════════════════════
-- Venda ON-LINE cancelada por engano pela ponte do Bling 2 volta (30/11/2026)
--
-- Medido em 30/11 (supabase/consultas/online_painel_x_vendas_online.sql,
-- BLOCO 8): 6 vendas do ML e da Shopee, ENTREGUES ao cliente e com a nota
-- "Emitida DANFE", estavam canceladas no sistema desde 02–16/11 — R$ 927,20
-- fora do faturamento de novembro. É o defeito corrigido na 20261202: a ponte
-- cancelava a venda ao ver a nota ainda em autorização. A conferência de NF
-- (20261203) só reabre venda do TIME (`V…`); a on-line (`BLING2-*`) ficou.
--
-- Reabre, UMA vez, o pedido on-line da filial que:
--   1. foi cancelado por ROTINA (último cancelamento em `order_audit_logs` com
--      `user_id` nulo) nos últimos 60 dias — cancelamento de GENTE nunca volta;
--   2. tem hoje a nota VÁLIDA (`bling2_nf_e_valida`) e o pedido no Bling 2 NÃO
--      está cancelado (situação 12);
--   3. NÃO foi cancelado pela PLATAFORMA (`carbo_online_cancelado_na_loja`,
--      20261211) — aquele cancelamento é de propósito.
-- Volta ao status e à etapa de ANTES do cancelamento (o antes do log).
--
-- ⚠️ Se o cancelamento DEVOLVEU estoque (`stock_deducted` mudou), não reabre:
--    reabrir não deduz de novo. Anota para alguém reabrir à mão.
-- ⚠️ Mais de 30 candidatos não aplica nada (o medido é 6): anota e espera.
-- ⚠️ A trava `carbo_cancelamento_nao_ressuscita` só deixa passar com a marca
--    local `carbo.reabre_por_nf` (20261203), ligada só aqui dentro.
-- ⚠️ Tolerante: o que falhar AVISA em `carbo_migracao_log` e segue.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

do $$
declare
  r          record;
  v_n        int;
  v_reab     text[] := '{}';
  v_mao      text[] := '{}';
  v_erro     text[] := '{}';
begin
  begin
    create temp table _reabrir on commit drop as
    with ult as (
      select distinct on (a.record_id)
             a.record_id, a.created_at, a.before_data, a.after_data, a.user_id
        from public.order_audit_logs a
       where a.table_name = 'carboze_orders'
         and a.action = 'UPDATE'
         and a.after_data ->> 'status' = 'cancelled'
         and a.before_data ->> 'status' is distinct from 'cancelled'
         and a.created_at > now() - interval '60 days'
       order by a.record_id, a.created_at desc
    )
    select o.id, o.order_number,
           u.before_data ->> 'status'            as status_antes,
           u.before_data ->> 'fulfillment_stage' as etapa_antes,
           (u.before_data ->> 'stock_deducted') is distinct from (u.after_data ->> 'stock_deducted') as mexeu_estoque,
           u.created_at as cancelado_em
      from public.carboze_orders o
      join ult u on u.record_id = o.id
      join public.bling2_orders bo on o.external_ref = 'bling2-' || bo.bling_id
      left join public.bling2_nfe nf on nf.bling_id = coalesce(o.bling2_nf_id, bo.nf_bling_id)
     where o.status::text = 'cancelled'
       and o.order_number like 'BLING2-%'
       and o.segmento = 'online'
       and u.user_id is null
       and bo.situacao_id is distinct from 12
       and public.bling2_nf_e_valida(nf.situacao)
       and coalesce(u.before_data ->> 'status', '') not in ('', 'cancelled', 'quote')
       and not exists (select 1 from public.carbo_online_cancelado_na_loja c where c.pedido_id = o.id);

    select count(*) into v_n from _reabrir;

    if v_n > 30 then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261212000000', 'reabrir on-line', false,
              v_n || ' candidatos (esperado ~6): nada reaberto, conferir com o BLOCO 10');
      return;
    end if;

    for r in select * from _reabrir order by order_number loop
      if r.mexeu_estoque then
        v_mao := v_mao || r.order_number;
        continue;
      end if;
      begin
        perform set_config('carbo.reabre_por_nf', 'on', true);
        update public.carboze_orders
           set status = r.status_antes::public.order_status,
               fulfillment_stage = coalesce(nullif(r.etapa_antes, 'cancelado'), fulfillment_stage),
               updated_at = now()
         where id = r.id and status::text = 'cancelled';
        perform set_config('carbo.reabre_por_nf', 'off', true);
        v_reab := v_reab || (r.order_number || ' → ' || r.status_antes);
      exception when others then
        perform set_config('carbo.reabre_por_nf', 'off', true);
        v_erro := v_erro || (r.order_number || ': ' || sqlerrm);
      end;
    end loop;

    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261212000000', 'reabrir on-line', cardinality(v_erro) = 0,
            'reabertos: ' || coalesce(nullif(array_to_string(v_reab, ', '), ''), 'nenhum')
            || ' · reabrir à mão (mexeu no estoque): ' || coalesce(nullif(array_to_string(v_mao, ', '), ''), 'nenhum')
            || ' · erros: ' || coalesce(nullif(array_to_string(v_erro, ' | '), ''), 'nenhum'));
  exception when others then
    raise warning 'reabrir on-line falhou: %', sqlerrm;
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261212000000', 'reabrir on-line', false, sqlstate || ' · ' || sqlerrm);
  end;
end $$;
