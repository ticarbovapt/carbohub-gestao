-- ═══════════════════════════════════════════════════════════════════════════
-- Faturamento, Placar e comissão com as MESMAS regras (30/11/2026)
--
-- Pedido do dono do processo, depois da auditoria do Painel Comercial
-- (docs/painel-comercial/auditoria-2026-11-30.md, B3, B10 e B11):
--
-- 1. DIA DE BRASÍLIA na data da venda. `data_efetiva` era
--    `coalesce(sale_date, created_at::date)`, e `::date` de timestamptz usa o
--    fuso da sessão (UTC): pedido sem `sale_date` feito entre 21h e 23h59 caía
--    no dia seguinte — e, no último dia do mês, no mês seguinte. Vale para a
--    view `carbo_vendas_metrica` (Painel, Sales, Dados Comerciais, Mapa…) E
--    para o Placar e a comissão, que calculam a mesma data por conta própria:
--    trocar só a view faria os três discordarem no pedido das 22h.
--    ⚠️ MEDIDO ANTES (30/11): converter TUDO para Brasília mudava o dia de
--    1.419 pedidos (31 de mês, R$ 8.420,66) — quase todos importados do Bling
--    1, que grava a DATA do Bling às 00:00:00 UTC exatas. Ali o dia UTC é o
--    dia certo, e convertê-lo jogaria o pedido do dia 1º no mês anterior. A
--    regra mora em `carbo_dia_da_venda`: 00:00:00 UTC exato = data pura (fica
--    como está); qualquer outro horário = instante, vira o dia de Brasília.
--
-- 2. `conta_metrica` deixa de contar pedido com NF CANCELADA. O ramo
--    "status faturado/enviado/entregue" (que existe para o ML Full, que fatura
--    na plataforma sem NF no Bling) aceitava o pedido mesmo com a nota
--    cancelada. Hoje ele exige que a nota NÃO seja sabidamente inválida
--    (`carbo_nf_invalida`: Cancelada/Denegada/Rejeitada/Bloqueada), nas duas
--    contas. ⚠️ Nota EM VOO (Pendente) continua contando — não é cancelada.
--    ⚠️ Pedido sem nota nenhuma (o ML Full) continua contando: `carbo_nf_invalida(null)` é false.
--
-- 3. O PLACAR (`crm_metas_board`) ganha as regras que a comissão já tem: não
--    conta nota de bonificação (20260982) nem NF inválida (20261208). Medido em
--    30/11: zero em out e nov — a regra hoje não muda número, ela impede o
--    Placar e a comissão de divergirem no próximo caso.
--
-- ⚠️ Tudo é troca no TEXTO VIVO (`pg_get_viewdef` / `pg_get_functiondef`):
-- produção já mostrou que difere do repositório (a 20261208 abortou por isso).
-- Cada troca exige achar o trecho; quando não acha, AVISA em
-- `carbo_migracao_log` e segue — migração aplicada pela integração, sem
-- ninguém ler, não pode travar as seguintes. O antes vai para
-- `carbo_backup_viewdef` / `carbo_backup_funcoes`.
--
-- ⚠️ `create or replace view` sem mudar nome, tipo nem ordem de coluna NÃO
-- derruba as dependentes (`carbo_vendas_nf_cancelada`, `carbo_vendas_busca`,
-- `carbo_pdv_pedidos`). E as reloptions são REAPLICADAS: replace sem `with`
-- apagaria o `security_invoker` — o vazamento da `bling2_esteira`.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_backup_funcoes (
  feito_em  timestamptz not null default now(),
  funcao    text not null,
  definicao text not null
);
alter table public.carbo_backup_funcoes enable row level security;

create table if not exists public.carbo_backup_viewdef (
  feito_em  timestamptz not null default now(),
  visao     text not null,
  definicao text not null
);
alter table public.carbo_backup_viewdef enable row level security;
revoke all on public.carbo_backup_viewdef from anon, authenticated;

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);
alter table public.carbo_migracao_log enable row level security;
revoke all on public.carbo_migracao_log from anon, authenticated;


-- ─── A regra do dia, num lugar só ──────────────────────────────────────────
create or replace function public.carbo_dia_da_venda(p_sale_date date, p_created_at timestamptz)
returns date language sql immutable parallel safe as $f$
  select coalesce(
    p_sale_date,
    case
      -- data pura gravada como meia-noite UTC (o Bling 1): o dia UTC é o dia certo
      when (p_created_at at time zone 'UTC')::time = '00:00:00'::time
        then (p_created_at at time zone 'UTC')::date
      -- instante de verdade: o dia de Brasília
      else (p_created_at at time zone 'America/Sao_Paulo')::date
    end)
$f$;
comment on function public.carbo_dia_da_venda(date, timestamptz) is
  'Dia da venda: sale_date; senão created_at no dia de Brasília — exceto 00:00:00 UTC exato, que é data pura (Bling 1) e fica no dia UTC. Usada pela carbo_vendas_metrica, pelo Placar e pela comissão (20261209).';
grant execute on function public.carbo_dia_da_venda(date, timestamptz) to anon, authenticated, service_role;


-- ─── 1 e 2. A view ─────────────────────────────────────────────────────────
do $$
declare
  v_def   text;
  v_novo  text;
  v_n     int;
  v_opts  text;
  v_tipo  text;
  -- o dia da venda, na forma que o `pg_get_viewdef` escreve (com ou sem parênteses)
  v_dia   constant text := 'COALESCE\(o\.sale_date,\s*\(?o\.created_at\)?::date\)';
  -- o ÚLTIMO termo de `conta_metrica`: o ramo do status, colado no alias
  v_ramo  constant text := '(\(?o\.status\s*=\s*ANY\s*\(ARRAY\[''invoiced''::order_status,\s*''shipped''::order_status,\s*''delivered''::order_status\]\)\)?)(\)*\s+AS\s+conta_metrica)';
begin
  begin
    select data_type into v_tipo from information_schema.columns
     where table_schema = 'public' and table_name = 'carboze_orders' and column_name = 'created_at';
    v_def := pg_get_viewdef('public.carbo_vendas_metrica'::regclass, true);
    v_novo := v_def;

    -- (1) data_efetiva em Brasília
    if v_def ~ 'carbo_dia_da_venda' then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261209000000', 'carbo_vendas_metrica.data_efetiva', true, 'já usava carbo_dia_da_venda');
    elsif v_tipo <> 'timestamp with time zone' then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261209000000', 'carbo_vendas_metrica.data_efetiva', false, 'created_at não é timestamptz: ' || coalesce(v_tipo, 'nulo'));
    else
      select count(*) into v_n from regexp_matches(v_def, v_dia, 'g');
      if v_n <> 1 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261209000000', 'carbo_vendas_metrica.data_efetiva', false, v_n || ' ocorrências do coalesce(sale_date, created_at::date) (esperado 1)');
      else
        v_novo := regexp_replace(v_novo, v_dia,
          'public.carbo_dia_da_venda(o.sale_date, o.created_at)');
      end if;
    end if;

    -- (2) o ramo do status não aceita NF sabidamente inválida
    if v_def ~ 'AS\s+conta_metrica' and v_def ~* '\(o\.status\s*=\s*ANY[^)]*\)\)?\s+AND\s+NOT\s+\(?carbo_nf_invalida' then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261209000000', 'carbo_vendas_metrica.conta_metrica', true, 'já excluía NF inválida');
    else
      select count(*) into v_n from regexp_matches(v_novo, v_ramo, 'g');
      if v_n <> 1 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261209000000', 'carbo_vendas_metrica.conta_metrica', false, v_n || ' ocorrências do ramo invoiced/shipped/delivered antes de AS conta_metrica (esperado 1)');
      else
        v_novo := regexp_replace(v_novo, v_ramo,
          '(\1 AND NOT (carbo_nf_invalida(n.situacao) OR carbo_nf_invalida(n2.situacao)))\2');
      end if;
    end if;

    if v_novo is distinct from v_def then
      insert into public.carbo_backup_viewdef(visao, definicao) values ('carbo_vendas_metrica', v_def);
      select array_to_string(c.reloptions, ', ') into v_opts
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = 'carbo_vendas_metrica';
      execute 'create or replace view public.carbo_vendas_metrica'
           || case when v_opts is not null and v_opts <> '' then ' with (' || v_opts || ')' else '' end
           || ' as ' || rtrim(v_novo, E'; \n');
      -- ⚠️ reafirmado: sem ele a view rodaria com os privilégios do dono
      alter view public.carbo_vendas_metrica set (security_invoker = true);
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261209000000', 'carbo_vendas_metrica', true, 'republicada');
    end if;
  exception when others then
    raise warning 'carbo_vendas_metrica não foi trocada: %', sqlerrm;
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261209000000', 'carbo_vendas_metrica', false, sqlstate || ' · ' || sqlerrm);
  end;
end $$;


-- ─── 3. Placar e comissão: dia de Brasília; Placar sem brinde nem NF inválida ──
do $$
declare
  v_fn   text;
  v_def  text;
  v_novo text;
  v_n    int;
  v_dia  constant text := 'coalesce\(\s*(\w+)\.sale_date\s*,\s*\1\.created_at\s*::\s*date\s*\)';
  v_nf   constant text := 'and\s+(\w+)\.bling_nf_id\s+is\s+not\s+null';
begin
  foreach v_fn in array array['crm_metas_board', 'crm_comissao_agregado', 'crm_comissao_detalhe'] loop
    begin
      if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = v_fn) <> 1 then
        raise exception 'não existe ou tem mais de uma assinatura';
      end if;
      select pg_get_functiondef(p.oid) into v_def
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = v_fn;
      v_novo := v_def;

      -- o dia da venda em Brasília (todas as ocorrências)
      select count(*) into v_n from regexp_matches(v_novo, v_dia, 'gi');
      if v_n = 0 and v_novo !~ 'carbo_dia_da_venda' then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261209000000', v_fn || '.dia', false, 'sem coalesce(sale_date, created_at::date)');
      elsif v_n > 0 then
        v_novo := regexp_replace(v_novo, v_dia,
          'public.carbo_dia_da_venda(\1.sale_date, \1.created_at)', 'gi');
      end if;

      -- só o Placar: as regras da comissão (bonificação e NF inválida)
      if v_fn = 'crm_metas_board'
         and not (v_novo ~* 'carbo_nf_invalida' and v_novo ~* 'carbo_natureza_e_bonificacao') then
        select count(*) into v_n from regexp_matches(v_novo, v_nf, 'gi');
        if v_n <> 1 then
          insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
          values ('20261209000000', v_fn || '.nota', false, v_n || ' ocorrências de "and <x>.bling_nf_id is not null" (esperado 1)');
        else
          v_novo := regexp_replace(v_novo, v_nf,
            E'and \\1.bling_nf_id is not null\n      -- nota de bonificação ou NF inválida não conta no Placar (20261209, = comissão)\n      and not exists (select 1 from public.bling_nfe nfx\n                       where nfx.bling_id = \\1.bling_nf_id\n                         and (public.carbo_nf_invalida(nfx.situacao)\n                              or public.carbo_natureza_e_bonificacao(nfx.raw_data -> ''naturezaOperacao'' ->> ''id'')))', 'i');
        end if;
      end if;

      if v_novo is distinct from v_def then
        insert into public.carbo_backup_funcoes(funcao, definicao) values (v_fn, v_def);
        execute v_novo;
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261209000000', v_fn, true, 'trocada');
      end if;
    exception when others then
      raise warning '% não foi trocada: %', v_fn, sqlerrm;
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261209000000', v_fn, false, sqlstate || ' · ' || sqlerrm);
    end;
  end loop;
end $$;

notify pgrst, 'reload schema';
