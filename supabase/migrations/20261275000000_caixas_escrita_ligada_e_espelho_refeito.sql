-- ═══════════════════════════════════════════════════════════════════════════
-- 20261275 — Caixas e Bancos: lançar PELO SISTEMA, e o espelho refeito
-- ═══════════════════════════════════════════════════════════════════════════
-- Pedido do dono do processo (14/12/2026), com a tela no ar: "não estão os
-- botões para fazer os lançamentos por dentro do sistema, esses lançamentos
-- devem ser feitos pelo sistema e espelhar no bling, assim como se for feito no
-- bling, espelhar no sistema ao vivo".
--
-- 1. A escrita LIGADA nas duas empresas (`fin_caixas_config.escrita_ativa`):
--    Incluir, Editar e Excluir lançamento vão ao Bling primeiro (fin-caixas).
-- 2. ⚠️ O espelho tinha o LADO errado. A 1ª versão do parser "virava o lado"
--    de valor negativo, e o Bling manda a saída com valor negativo: o Bradesco
--    de dezembro saiu com 62 entradas e ZERO saídas (o frete pago à JAMEF como
--    entrada) e o saldo inflado. Sem o cru guardado não há como corrigir linha
--    a linha: o espelho é APAGADO e relido (é cópia do Bling, nada se perde —
--    a tela relê o período que mostra na hora, e o cron refaz o histórico).
-- 3. A lista devolve `contato_id` (o Editar precisa dele).
-- ⚠️ Troca no texto vivo que não bate AVISA em carbo_migracao_log e segue.
-- ═══════════════════════════════════════════════════════════════════════════

update public.fin_caixas_config set escrita_ativa = true where conta in (1, 2);
insert into public.fin_caixas_config (conta, escrita_ativa) values (1, true), (2, true)
  on conflict (conta) do update set escrita_ativa = true;

delete from public.fin_caixas_lancamentos;
update public.fin_caixas_estado
   set recuado_ate = null, vazios = 0, terminou = false, ultimo_erro = null;

insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
values ('20261275000000', 'fin_caixas', true, 'escrita ligada (1, 2); espelho apagado para releitura com o lado certo');

do $$
declare
  v_def text;
  v_novo text;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'fin_caixas_lista' limit 1;
  if v_def is null then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261275000000', 'fin_caixas_lista', false, 'função não encontrada');
    return;
  end if;
  if v_def like '%''contato_id'', x.contato_id%' then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261275000000', 'fin_caixas_lista', true, 'já devolvia contato_id');
    return;
  end if;
  v_novo := replace(v_def, '''contato_nome'', x.contato_nome,', '''contato_id'', x.contato_id, ''contato_nome'', x.contato_nome,');
  if v_novo = v_def then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261275000000', 'fin_caixas_lista', false, 'trecho de contato_nome não encontrado: contato_id não acrescentado');
    return;
  end if;
  execute v_novo;
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261275000000', 'fin_caixas_lista', true, 'contato_id acrescentado');
exception when others then
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261275000000', 'fin_caixas_lista', false, 'erro: ' || sqlerrm);
end $$;
