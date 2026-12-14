-- ═══════════════════════════════════════════════════════════════════════════
-- 20261276 — Caixas e Bancos: TRANSFERÊNCIA ENTRE CONTAS pelo sistema
-- ═══════════════════════════════════════════════════════════════════════════
-- Pedido do dono do processo (14/12/2026): "faltou o transferência entre
-- contas também" (o painel do Bling: conta origem → destino, valor, data,
-- float bancário).
--
-- ⚠️ A API v3 do Bling NÃO tem transferência (SDK `bling-erp-api` 6.0.0: o
-- POST /caixas não aceita `transferencia`, o campo é só de leitura). A
-- transferência daqui são DOIS lançamentos de caixa no Bling — saída na origem
-- e entrada no destino —, e o PAR mora aqui (`fin_caixas_transferencias`):
--   · a função cria os dois ou nenhum (falhou o segundo, apaga o primeiro);
--   · excluir um lado exclui os dois; editar um lado é recusado;
--   · a lista marca os dois (`par_transferencia`).
-- ⚠️ No Bling eles aparecem como lançamentos comuns (sem o selo de
-- transferência e sem a categoria automática dele) — é o que a API permite.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.fin_caixas_transferencias (
  id             bigint generated always as identity primary key,
  conta          smallint not null check (conta in (1, 2)),
  saida_id       bigint not null,
  entrada_id     bigint not null,
  cf_origem      bigint not null,
  cf_destino     bigint not null,
  valor          numeric(14,2) not null check (valor > 0),
  data           date not null,
  data_entrada   date not null,
  criado_em      timestamptz not null default now(),
  criado_por     uuid,
  criado_por_nome text,
  excluido_em    timestamptz,
  unique (conta, saida_id),
  unique (conta, entrada_id)
);
alter table public.fin_caixas_transferencias enable row level security;
drop policy if exists fin_caixas_transf_ler on public.fin_caixas_transferencias;
create policy fin_caixas_transf_ler on public.fin_caixas_transferencias
  for select to authenticated using ((select public.carbo_tem_app(array['carbo_financas'])));
grant select on public.fin_caixas_transferencias to authenticated;

comment on table public.fin_caixas_transferencias is
  'O par (saída, entrada) de uma transferência entre contas feita pelo Finanças: no Bling são dois lançamentos de caixa (a API não tem transferência). Escrita só pela função fin-caixas. Ver 20261276.';

-- A lista passa a dizer quem é metade de uma transferência daqui.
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
    values ('20261276000000', 'fin_caixas_lista', false, 'função não encontrada');
    return;
  end if;
  if v_def like '%par_transferencia%' then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261276000000', 'fin_caixas_lista', true, 'já devolvia par_transferencia');
    return;
  end if;
  v_novo := replace(v_def, '''origem_tipo'', x.origem_tipo,',
    '''origem_tipo'', x.origem_tipo, ''par_transferencia'', exists (select 1 from public.fin_caixas_transferencias t'
    || ' where t.conta = x.conta and t.excluido_em is null and x.bling_id in (t.saida_id, t.entrada_id)),');
  if v_novo = v_def then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261276000000', 'fin_caixas_lista', false, 'trecho de origem_tipo não encontrado: par_transferencia não acrescentado');
    return;
  end if;
  execute v_novo;
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261276000000', 'fin_caixas_lista', true, 'par_transferencia acrescentado');
exception when others then
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261276000000', 'fin_caixas_lista', false, 'erro: ' || sqlerrm);
end $$;
