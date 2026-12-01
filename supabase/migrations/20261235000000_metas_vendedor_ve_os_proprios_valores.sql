-- ═══════════════════════════════════════════════════════════════════════════
-- Metas (sales…/metas): o vendedor vê os R$ da PRÓPRIA meta (01/12/2026)
--
-- Pedido do dono do processo: "cada vendedor possa ver a sua meta e quanto
-- precisa por dia, mas que não veja a dos outros". A `crm_metas_board` zerava
-- os R$ de TODA linha para quem não é gestor — inclusive a do próprio
-- vendedor, que via só o %.
--
-- Agora os cinco valores por vendedor (meta, realizado, mês anterior, semana e
-- pedidos) vêm para o gestor OU para a linha de quem pergunta
-- (`r.id = auth.uid()`). Os totais do TIME continuam só para o gestor, e o %
-- continua para todos, como antes.
-- ⚠️ Troca no TEXTO VIVO (o Placar já foi reescrito pela 20261209), tolerante
--    a espaço. Não casou ⇒ função mantida e o motivo vai a `carbo_migracao_log`.
--    Nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

do $metas$
declare
  v_alvo regprocedure;
  v_def  text;
  v_novo text;
  v_n    int;
  c_linha constant text :=
    'case\s+when\s+g\.is_gestor\s+then\s+r\.(target_amount|actual_amount|prev_amount|week_amount|actual_qty)\s+end';
begin
  v_alvo := coalesce(
    to_regprocedure('public.crm_metas_board__nucleo(integer,integer,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,integer)'),
    to_regprocedure('public.crm_metas_board(integer,integer,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,integer)'));
  if v_alvo is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261235000000', 'crm_metas_board', false, 'função não encontrada');
    return;
  end if;
  v_def := pg_get_functiondef(v_alvo);
  if v_def ~ 'g\.is_gestor\s+or\s+r\.id\s*=\s*auth\.uid\(\)' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261235000000', v_alvo::text, true, 'já trocada');
    return;
  end if;
  select count(*) into v_n from regexp_matches(v_def, c_linha, 'gi');
  if v_n <> 5 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261235000000', v_alvo::text, false,
            format('valores por vendedor: esperava 5, achei %s — função mantida', v_n));
    return;
  end if;
  v_novo := regexp_replace(v_def, c_linha,
              'case when g.is_gestor or r.id = auth.uid() then r.\1 end', 'gi');
  insert into public.carbo_backup_funcoes(funcao, definicao) values ('crm_metas_board', v_def);
  execute v_novo;   -- create or replace, mesma assinatura: grants ficam
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261235000000', v_alvo::text, true, '5 valores liberados para a própria linha');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261235000000', coalesce(v_alvo::text, 'crm_metas_board'), false, sqlstate || ' · ' || sqlerrm);
end $metas$;

notify pgrst, 'reload schema';
