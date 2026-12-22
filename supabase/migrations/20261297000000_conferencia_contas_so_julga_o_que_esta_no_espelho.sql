-- ════════════════════════════════════════════════════════════════════════════
-- Conferência das contas (20261295): "baixado aqui / cancelado aqui e ABERTO no
-- Bling" só vale para título que ESTÁ no espelho.
--
-- Medido em 22/12/2026 na 1ª conferência de produção: título do Hub sem linha no
-- espelho (o Bling não o devolve mais) caía no `else 'programado'` do CASE e era
-- contado como "aberto no Bling": 60 cancelados a pagar (R$ 125.848,80) e os 2
-- "só no Hub" apareciam DUAS vezes. A contagem dos dois lados já fechava
-- (312 = 312 em aberto); o errado era o rótulo. Ausência lida como resposta.
--
-- Troca no texto VIVO, com trava: cada trecho tem de existir UMA vez. Não bateu
-- ⇒ não muda nada e anota em `carbo_migracao_log` (nunca aborta).
-- ════════════════════════════════════════════════════════════════════════════
do $mig$
declare
  v_def text;
  v_a constant text := $t$where hub_status = %6$L and e_status = 'programado'$t$;
  v_b constant text := $t$where hub_status = 'cancelado' and e_status = 'programado'$t$;
  v_na int; v_nb int;
begin
  begin
    select pg_get_functiondef(p.oid) into v_def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'fin_contas_conferencia';
    if v_def is null then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261297', 'fin_contas_conferencia', false, 'função não encontrada');
      return;
    end if;
    v_na := (length(v_def) - length(replace(v_def, v_a, ''))) / length(v_a);
    v_nb := (length(v_def) - length(replace(v_def, v_b, ''))) / length(v_b);
    if v_def like '%e_id is not null and hub_status = ''cancelado''%' then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261297', 'fin_contas_conferencia', true, 'já estava aplicada');
      return;
    end if;
    if v_na <> 1 or v_nb <> 1 then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261297', 'fin_contas_conferencia', false,
              format('trechos não bateram (baixado: %s, cancelado: %s); nada mudou', v_na, v_nb));
      return;
    end if;
    v_def := replace(v_def, v_a, $t$where e_id is not null and hub_status = %6$L and e_status = 'programado'$t$);
    v_def := replace(v_def, v_b, $t$where e_id is not null and hub_status = 'cancelado' and e_status = 'programado'$t$);
    execute v_def;
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261297', 'fin_contas_conferencia', true, 'baixado/cancelado aqui só contam com o título no espelho');
  exception when others then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261297', 'fin_contas_conferencia', false, sqlerrm);
  end;
end
$mig$;
