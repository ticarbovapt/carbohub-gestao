-- ─────────────────────────────────────────────────────────────────────────────
-- Projeção do Admin: o FATURAMENTO do mês pelas notas (22/12/2026).
--
-- Pedido do dono do processo: a tela da TV mostrar quanto já foi faturado no
-- mês até aqui, pelas NOTAS emitidas no mês, separado em B2B, On-line e
-- CarboVAPT (NFS-e do Portal Nacional), e a soma.
--
-- A regra é a do Finanças → NFs do mês, e mora num lugar só:
--   carbo_nfs_do_mes   NF-e do Bling, matriz e filial (B2B e On-line)
--   carbo_nfse_do_mes  NFS-e do Portal Nacional       (CarboVAPT)
-- As duas são guardadas por `carbo_exige_app(['carbo_financas'])`, e quem tem só
-- o Admin seria recusado. Por isso cada uma vira DUAS:
--   <nome>_base   o corpo de sempre, SEM a guarda; só o servidor executa
--   <nome>        a guarda do Finanças + a chamada da base (o que a tela chama)
-- ⚠️ A regra passa a morar na `_base`. Mexer na regra = mexer na `_base`; um
--    `create or replace` com o corpo inteiro na função de fora criaria a segunda
--    cópia, e a Projeção ficaria com a regra velha, calada.
--
-- ⚠️ A troca é no TEXTO VIVO (`pg_get_functiondef`) e NÃO aborta: se o texto de
--    produção não for o esperado, nada muda, o motivo vai para
--    `carbo_migracao_log`, e a tela da Projeção mostra o erro (a função nova
--    recusa dizendo que a base não existe).
--
-- carbo_projecao_faturamento(de, ate)  jsonb · roda como DONO · guarda = flag
--   carbo_admin (a mesma do Mapa ao vivo). Devolve o faturamento por DIA e por
--   CANAL: só nota de venda que SOMA (sem motivo), pelo dia da emissão.
--     b2b        NF-e de venda com pedido que não é on-line
--     online     NF-e de venda de pedido com segmento 'online'
--     carbovapt  NFS-e válida (com ou sem pedido no sistema)
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

do $troca$
declare
  v_nome  text;
  v_def   text;
  v_base  text;
  v_guard constant text := '\s*perform\s+public\.carbo_exige_app\(\s*array\[\s*''carbo_financas''\s*\]\s*\)\s*;';
  v_n     int;
begin
  foreach v_nome in array array['carbo_nfs_do_mes', 'carbo_nfse_do_mes'] loop
    begin
      if to_regprocedure(format('public.%I(date, date)', v_nome)) is null then
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261294', v_nome, false, 'a função não existe: nada foi feito');
        continue;
      end if;

      v_def := pg_get_functiondef(format('public.%I(date, date)', v_nome)::regprocedure);

      -- já é a casca (migração rodada de novo): nada a fazer
      if to_regprocedure(format('public.%I(date, date)', v_nome || '_base')) is not null
         and position(v_nome || '_base(' in v_def) > 0 then
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261294', v_nome, true, 'já estava separada em base + guarda');
        continue;
      end if;

      select count(*) into v_n from regexp_matches(v_def, v_guard, 'g');
      if v_n <> 1 or v_def !~ ('FUNCTION\s+public\.' || v_nome || '\(') then
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261294', v_nome, false,
                format('texto vivo fora do esperado (guardas do Finanças achadas: %s): nada foi feito', v_n));
        continue;
      end if;

      -- a base: o mesmo corpo, com outro nome e sem a guarda
      v_base := regexp_replace(v_def, '(FUNCTION\s+public\.)' || v_nome || '\(', '\1' || v_nome || '_base(');
      v_base := regexp_replace(v_base, v_guard, '');
      execute v_base;
      execute format('revoke execute on function public.%I(date, date) from public, anon, authenticated', v_nome || '_base');
      execute format('grant  execute on function public.%I(date, date) to service_role', v_nome || '_base');

      -- a função de fora: a guarda de sempre e a chamada da base
      execute format($f$
        create or replace function public.%1$I(p_de date, p_ate date)
        returns jsonb
        language plpgsql
        stable
        security definer
        set search_path = public
        as $casca$
        begin
          perform public.carbo_exige_app(array['carbo_financas']);
          return public.%2$I(p_de, p_ate);
        end $casca$
      $f$, v_nome, v_nome || '_base');
      execute format('revoke execute on function public.%I(date, date) from public, anon', v_nome);
      execute format('grant  execute on function public.%I(date, date) to authenticated, service_role', v_nome);

      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261294', v_nome, true, 'separada em base + guarda');
    exception when others then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261294', v_nome, false, 'erro: ' || sqlerrm);
    end;
  end loop;
end $troca$;


create or replace function public.carbo_projecao_faturamento(p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_nfe  jsonb;
  v_nfse jsonb;
  v_out  jsonb;
begin
  if not coalesce((select public.carbo_tem_app(array['carbo_admin'])), false) then
    raise exception 'sem acesso ao faturamento da projeção' using errcode = '42501';
  end if;
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 62 then
    raise exception 'Período inválido (de % a %, até 62 dias).', p_de, p_ate using errcode = '22023';
  end if;
  if to_regprocedure('public.carbo_nfs_do_mes_base(date, date)') is null
     or to_regprocedure('public.carbo_nfse_do_mes_base(date, date)') is null then
    raise exception 'A base das NFs do mês não foi criada (ver carbo_migracao_log, migração 20261294).'
      using errcode = '55000';
  end if;

  v_nfe  := public.carbo_nfs_do_mes_base(p_de, p_ate)  -> 'notas';
  v_nfse := public.carbo_nfse_do_mes_base(p_de, p_ate) -> 'notas';

  with soma as (
    select (x ->> 'data_emissao')::date as dia,
           case when (x ->> 'segmento') = 'online' then 'online' else 'b2b' end as canal,
           (x ->> 'valor')::numeric as valor
      from jsonb_array_elements(coalesce(v_nfe, '[]'::jsonb)) x
     where (x ->> 'papel') = 'venda'
       and (x ->> 'motivo') is null
    union all
    select (x ->> 'data_emissao')::date, 'carbovapt', (x ->> 'valor')::numeric
      from jsonb_array_elements(coalesce(v_nfse, '[]'::jsonb)) x
     where (x ->> 'motivo') is null
  ),
  por_dia as (
    select dia, canal, round(sum(coalesce(valor, 0)), 2) as valor, count(*)::int as notas
      from soma
     where dia between p_de and p_ate
     group by dia, canal
  )
  select jsonb_build_object(
           'de', p_de,
           'ate', p_ate,
           'hoje', (now() at time zone 'America/Sao_Paulo')::date,
           'linhas', coalesce(jsonb_agg(jsonb_build_object(
             'dia', d.dia, 'canal', d.canal, 'valor', d.valor, 'notas', d.notas
           ) order by d.dia, d.canal), '[]'::jsonb))
    into v_out
    from por_dia d;

  return v_out;
end $$;

comment on function public.carbo_projecao_faturamento(date, date) is
  'Projeção do Admin: faturamento por dia e canal (b2b, online, carbovapt) pelas notas emitidas no período. Mesma regra do Finanças → NFs do mês (lê as funções _base). jsonb; guarda = flag carbo_admin.';

revoke execute on function public.carbo_projecao_faturamento(date, date) from public, anon;
grant  execute on function public.carbo_projecao_faturamento(date, date) to authenticated, service_role;

notify pgrst, 'reload schema';
