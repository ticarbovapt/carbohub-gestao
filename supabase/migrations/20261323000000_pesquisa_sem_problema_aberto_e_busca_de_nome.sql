-- ============================================================================
-- Etapa 2 do pós-venda (documento de 28/12/2026): pesquisa de satisfação e busca
-- ============================================================================
-- Bug 6 — a pesquisa de satisfação saía no meio de um problema em aberto (o
--   cliente respondeu com nota 1). Hoje ela NÃO sai quando:
--     · a conversa tem etiqueta do grupo "em andamento" (reembolso, reenvio,
--       troca ou estorno pendente, aguardando transportadora/financeiro…); ou
--     · há caso de pós-venda ABERTO num pedido do mesmo telefone.
--   A conversa pode estar marcada como resolvida: o que segura é o problema.
-- Bug 8 — nome escrito com letras "enfeitadas" (𝖏𝖔𝖓𝖆𝖙𝖍𝖆𝖓) não era achado pela
--   busca: a chave de busca passa a desfazer a fonte (NFKC) antes de comparar.
--
-- A troca na `carbo_atend_csat_reservar` é no TEXTO VIVO e não aborta: não
-- bateu, fica como estava e o motivo vai para `carbo_migracao_log`.
-- ============================================================================

-- ── A chave de busca desfaz a fonte enfeitada ────────────────────────────────
-- Nenhum índice usa esta função (conferido em 29/12/2026): trocar o corpo não
-- deixa índice velho.
create or replace function public.carbo_wa_texto_chave_busca(p text)
returns text language sql immutable as $$
  select translate(lower(normalize(coalesce(p, ''), NFKC)),
                   'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn');
$$;

-- ── O problema ainda está aberto? ────────────────────────────────────────────
create or replace function public.carbo_atend_csat_problema_aberto(p_numero_id text, p_wa_id text)
returns boolean
language sql stable security definer set search_path = public as $$
  select
    exists (select 1
              from public.carbo_wa_conversa_tag ct
              join public.carbo_wa_tags t on t.id = ct.tag_id
             where ct.numero_id = p_numero_id and ct.wa_id = p_wa_id
               and t.grupo = 'andamento' and t.ativo)
    or
    exists (select 1
              from public.carbo_posvenda_casos k
              join public.bling2_esteira e on e.bling_id = k.bling_id
             where k.status = 'aberto'
               and e.cliente_fone is not null
               and public.carbo_fone_chave(e.cliente_fone) = public.carbo_fone_chave(p_wa_id));
$$;
revoke execute on function public.carbo_atend_csat_problema_aberto(text, text) from anon, public, authenticated;
grant execute on function public.carbo_atend_csat_problema_aberto(text, text) to service_role;

comment on function public.carbo_atend_csat_problema_aberto(text, text) is
  'Pesquisa de satisfação: a conversa tem etiqueta "em andamento" ou o telefone tem caso de pós-venda aberto. Com isso a pesquisa não sai (20261323).';

-- ── A pesquisa passa a perguntar ─────────────────────────────────────────────
do $p$
declare
  v_oid oid;
  v_def text;
  v_n   int;
begin
  select p.oid into v_oid
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'carbo_atend_csat_reservar'
     and pg_get_function_identity_arguments(p.oid) = 'p_limite integer';
  if v_oid is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261323000000', 'carbo_atend_csat_reservar', false, 'função não encontrada');
    return;
  end if;
  v_def := pg_get_functiondef(v_oid);
  if v_def ~ 'carbo_atend_csat_problema_aberto' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261323000000', 'carbo_atend_csat_reservar', true, 'já perguntava pelo problema aberto');
    return;
  end if;
  select count(*) into v_n
    from regexp_matches(v_def, 'and\s+not\s+public\.carbo_atend_escalado_aberto\(\s*''whatsapp''\s*,\s*a\.numero_id', 'g');
  if v_n <> 1 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261323000000', 'carbo_atend_csat_reservar', false,
            format('ponto de troca apareceu %s vez(es) no texto vivo: função mantida', v_n));
    return;
  end if;

  insert into public.carbo_backup_funcoes (funcao, definicao)
  values ('carbo_atend_csat_reservar (antes de 20261323)', v_def);

  execute regexp_replace(v_def,
    '(and\s+not\s+public\.carbo_atend_escalado_aberto\(\s*''whatsapp''\s*,\s*a\.numero_id)',
    E'and not public.carbo_atend_csat_problema_aberto(a.numero_id, a.wa_id)\n       \\1');

  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261323000000', 'carbo_atend_csat_reservar', true, 'a pesquisa não sai com problema em aberto');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261323000000', 'carbo_atend_csat_reservar', false, sqlerrm);
end $p$;

notify pgrst, 'reload schema';
