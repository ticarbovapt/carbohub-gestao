-- ═══════════════════════════════════════════════════════════════════════════
-- carbo_vendas_metrica: dia de Brasília e NF cancelada fora (30/11/2026)
--
-- É a parte da VIEW da 20261209, que não foi aplicada em produção. Lá, o
-- backup escrevia `carbo_backup_viewdef(visao, definicao)`, mas a tabela já
-- existia desde a 20261054 com as colunas `(nome, def, opcoes, motivo)` — o
-- `create table if not exists` não fez nada e o insert deu 42703. A migração
-- registrou a falha em `carbo_migracao_log` e seguiu, como devia; o Placar e
-- a comissão foram trocados, a view não.
--
-- As regras são as mesmas da 20261209 (ver o cabeçalho de lá):
--   1. `data_efetiva` = `carbo_dia_da_venda(sale_date, created_at)`;
--   2. o ramo "status faturado/enviado/entregue" de `conta_metrica` não aceita
--      nota sabidamente inválida (`carbo_nf_invalida`) em nenhuma das contas.
--
-- ⚠️ Troca no TEXTO VIVO, tolerante: o que não acha AVISA em
-- `carbo_migracao_log` e segue. Cada troca feita também é anotada, para a
-- conferência ler o que aconteceu (`supabase/consultas/regras_faturamento_conferencia.sql`).
-- ⚠️ `create or replace view` com as mesmas colunas não derruba as
-- dependentes, e as reloptions (o `security_invoker`) são reaplicadas.
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  v_def   text;
  v_novo  text;
  v_n     int;
  v_opts  text;
  v_tipo  text;
  v_feito text[] := '{}';
  v_dia   constant text := 'COALESCE\(o\.sale_date,\s*\(?o\.created_at\)?::date\)';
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
      values ('20261210000000', 'carbo_vendas_metrica.data_efetiva', true, 'já usava carbo_dia_da_venda');
    elsif v_tipo is distinct from 'timestamp with time zone' then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261210000000', 'carbo_vendas_metrica.data_efetiva', false, 'created_at não é timestamptz: ' || coalesce(v_tipo, 'nulo'));
    else
      select count(*) into v_n from regexp_matches(v_def, v_dia, 'g');
      if v_n <> 1 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261210000000', 'carbo_vendas_metrica.data_efetiva', false, v_n || ' ocorrências do coalesce(sale_date, created_at::date) (esperado 1)');
      else
        v_novo := regexp_replace(v_novo, v_dia, 'public.carbo_dia_da_venda(o.sale_date, o.created_at)');
        v_feito := v_feito || 'data_efetiva'::text;
      end if;
    end if;

    -- (2) o ramo do status não aceita NF sabidamente inválida
    if v_def ~* '\(o\.status\s*=\s*ANY[^)]*\)\)?\s+AND\s+NOT\s+\(?carbo_nf_invalida' then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261210000000', 'carbo_vendas_metrica.conta_metrica', true, 'já excluía NF inválida');
    else
      select count(*) into v_n from regexp_matches(v_novo, v_ramo, 'g');
      if v_n <> 1 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261210000000', 'carbo_vendas_metrica.conta_metrica', false, v_n || ' ocorrências do ramo invoiced/shipped/delivered antes de AS conta_metrica (esperado 1)');
      else
        v_novo := regexp_replace(v_novo, v_ramo,
          '(\1 AND NOT (carbo_nf_invalida(n.situacao) OR carbo_nf_invalida(n2.situacao)))\2');
        v_feito := v_feito || 'conta_metrica'::text;
      end if;
    end if;

    if v_novo is distinct from v_def then
      select array_to_string(c.reloptions, ', ') into v_opts
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = 'carbo_vendas_metrica';

      -- as colunas que a tabela TEM em produção (20261054)
      insert into public.carbo_backup_viewdef (nome, def, opcoes, motivo)
      values ('carbo_vendas_metrica', v_def, v_opts,
              '20261210: dia de Brasília e NF inválida fora do faturamento');

      execute 'create or replace view public.carbo_vendas_metrica'
           || case when v_opts is not null and v_opts <> '' then ' with (' || v_opts || ')' else '' end
           || ' as ' || rtrim(v_novo, E'; \n');
      -- ⚠️ reafirmado: sem ele a view rodaria com os privilégios do dono
      alter view public.carbo_vendas_metrica set (security_invoker = true);

      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261210000000', 'carbo_vendas_metrica', true,
              'republicada: ' || array_to_string(v_feito, ', '));
    end if;
  exception when others then
    raise warning 'carbo_vendas_metrica não foi trocada: %', sqlerrm;
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261210000000', 'carbo_vendas_metrica', false, sqlstate || ' · ' || sqlerrm);
  end;
end $$;
