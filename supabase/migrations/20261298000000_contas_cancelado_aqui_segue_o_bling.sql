-- ════════════════════════════════════════════════════════════════════════════
-- Contas da matriz: com "o Bling é a fonte" ligado, título CANCELADO aqui e
-- EM ABERTO no Bling volta a ficar em aberto.
--
-- Medido em 22/12/2026: 9 títulos a receber cancelados no Hub em 17 e 21/12,
-- sem nota, e em aberto no Bling. O aplicador (`fin_bling1_contas_aplicar`)
-- tratava todo cancelado daqui como definitivo ("cancelado AQUI"), então o Hub
-- nunca mais acompanhava o Bling naquele título. Decisão do dono do processo no
-- mesmo dia: o Bling é a fonte de verdade.
--
-- O que muda, e só com `bling_e_a_fonte` ligado (`v_manda`):
--   · cancelado aqui + em aberto no Bling  ⇒ reabre, com a nota "reaberto: em
--     aberto no Bling 1 (dd/mm/aaaa)";
--   · cancelado aqui + quitado no Bling    ⇒ já virava quitado (não muda);
--   · cancelado/excluído no Bling          ⇒ continua cancelado (não muda).
-- O "Cancelar" da tela da matriz passa a EXCLUIR o título no Bling (função
-- `fin-contas-pagar`), que apaga a linha do espelho: título cancelado por ali
-- não entra nesta regra.
--
-- Troca no texto VIVO, com trava de contagem. Não bateu ⇒ nada muda e a linha
-- vai a `carbo_migracao_log` (nunca aborta).
-- ════════════════════════════════════════════════════════════════════════════
do $mig$
declare
  v_def text;
  v_n1 int; v_n2 int; v_n3 int;
  c_p1 constant text := $p$when x\.status = 'cancelado' then 'cancelado'$p$;
  c_p2 constant text := $p$else pp\.notes end,$p$;
  c_p3 constant text := $p$else r\.notes end,$p$;
  c_nota constant text := $t$|| 'reaberto: em aberto no Bling 1 (' ||
                             to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || ')'$t$;
begin
  begin
    select pg_get_functiondef(p.oid) into v_def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'fin_bling1_contas_aplicar';
    if v_def is null then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261298', 'fin_bling1_contas_aplicar', false, 'função não encontrada');
      return;
    end if;
    if position('reaberto: em aberto no Bling 1' in v_def) > 0 then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261298', 'fin_bling1_contas_aplicar', true, 'já estava aplicada');
      return;
    end if;
    select count(*) into v_n1 from regexp_matches(v_def, c_p1, 'g');
    select count(*) into v_n2 from regexp_matches(v_def, c_p2, 'g');
    select count(*) into v_n3 from regexp_matches(v_def, c_p3, 'g');
    if v_n1 <> 2 or v_n2 <> 1 or v_n3 <> 1 or position('v_manda' in v_def) = 0 then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261298', 'fin_bling1_contas_aplicar', false,
              format('trechos não bateram (cancelado aqui: %s de 2, nota pagar: %s de 1, nota receber: %s de 1); nada mudou',
                     v_n1, v_n2, v_n3));
      return;
    end if;

    v_def := regexp_replace(v_def, c_p1, $r$when x.status::text = 'cancelado' and not v_manda then 'cancelado'$r$, 'g');
    v_def := regexp_replace(v_def, c_p2,
      $r$when v_manda and pp.status::text = 'cancelado' and n.status::text = 'programado'
                        then coalesce(pp.notes || ' · ', '') $r$ || c_nota || $r$
                        else pp.notes end,$r$);
    v_def := regexp_replace(v_def, c_p3,
      $r$when v_manda and r.status::text = 'cancelado' and n.status::text = 'programado'
                        then coalesce(r.notes || ' · ', '') $r$ || c_nota || $r$
                        else r.notes end,$r$);
    execute v_def;
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261298', 'fin_bling1_contas_aplicar', true,
            'com bling_e_a_fonte, cancelado aqui e em aberto no Bling reabre');
  exception when others then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261298', 'fin_bling1_contas_aplicar', false, sqlerrm);
  end;
end
$mig$;
