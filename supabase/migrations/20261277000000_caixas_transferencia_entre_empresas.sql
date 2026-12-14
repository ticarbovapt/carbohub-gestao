-- ═══════════════════════════════════════════════════════════════════════════
-- 20261277 — Caixas e Bancos: transferência MATRIZ ↔ FILIAL num botão só
-- ═══════════════════════════════════════════════════════════════════════════
-- Pedido do dono do processo (14/12/2026): "junta matriz → filial num botão só
-- (mas deixa especificado que tá junto, e se a pessoa quiser lançar separado
-- também)".
--
-- A transferência entre empresas são os MESMOS dois lançamentos da 20261276,
-- só que em Blings diferentes: a saída no Bling da origem (`conta`) e a entrada
-- no Bling do destino (`conta_entrada`). Nula = a mesma empresa, como antes.
-- ⚠️ Os ids das duas contas Bling numeram do zero: a unicidade da entrada é
-- por (empresa da entrada, id), nunca por (empresa da saída, id).
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.fin_caixas_transferencias
  add column if not exists conta_entrada smallint check (conta_entrada in (1, 2));

do $$
declare r record;
begin
  -- A unicidade antiga (conta, entrada_id) mediria a entrada pelo Bling da SAÍDA.
  for r in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.fin_caixas_transferencias'::regclass
       and con.contype = 'u'
       and pg_get_constraintdef(con.oid) ilike '%entrada_id%'
  loop
    execute format('alter table public.fin_caixas_transferencias drop constraint %I', r.conname);
  end loop;
end $$;

create unique index if not exists fin_caixas_transf_entrada_uq
  on public.fin_caixas_transferencias ((coalesce(conta_entrada, conta)), entrada_id);

-- A lista marca os DOIS lados, cada um na empresa dele.
do $$
declare
  v_def  text;
  v_novo text;
  v_velho text := 'exists (select 1 from public.fin_caixas_transferencias t'
    || ' where t.conta = x.conta and t.excluido_em is null and x.bling_id in (t.saida_id, t.entrada_id))';
  v_certo text := 'exists (select 1 from public.fin_caixas_transferencias t'
    || ' where t.excluido_em is null and ((t.conta = x.conta and x.bling_id = t.saida_id)'
    || ' or (coalesce(t.conta_entrada, t.conta) = x.conta and x.bling_id = t.entrada_id)))';
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'fin_caixas_lista' limit 1;
  if v_def is null then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261277000000', 'fin_caixas_lista', false, 'função não encontrada');
    return;
  end if;
  if position(v_certo in v_def) > 0 then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261277000000', 'fin_caixas_lista', true, 'já marcava o par entre empresas');
    return;
  end if;
  v_novo := replace(v_def, v_velho, v_certo);
  if v_novo = v_def then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261277000000', 'fin_caixas_lista', false, 'trecho da 20261276 não encontrado: par entre empresas não marcado na lista');
    return;
  end if;
  execute v_novo;
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261277000000', 'fin_caixas_lista', true, 'par entre empresas marcado na lista');
exception when others then
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261277000000', 'fin_caixas_lista', false, 'erro: ' || sqlerrm);
end $$;
