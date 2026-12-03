-- ═══════════════════════════════════════════════════════════════════════════
-- Conversas: "Aguardando" só muda À MÃO (03/12/2026, decisão do dono do processo:
-- "se marcar aguardando só deve mudar manualmente para resolvido ou para aberto").
--
-- Até aqui o cliente que escrevia depois da marca REABRIA a conversa (virava
-- "Aberto" e, depois da resposta, "Em atendimento"). A 20261253 devolvia ao
-- Aguardando depois da resposta, mas no meio a marca sumia. Agora:
--   • AGUARDANDO não reabre sozinho. Sai só pelos botões (Retomar → aberto,
--     Resolver). A mensagem nova do cliente continua aparecendo na conversa.
--   • RESOLVIDO continua reabrindo quando o cliente escreve depois (é o que
--     impede uma pergunta nova de ficar escondida numa conversa encerrada).
--
-- A regra estava COPIADA em várias funções (contagem do menu, carga e Minha
-- fila da distribuição, Ao vivo, status do Painel). A troca é no TEXTO VIVO de
-- cada uma, por dois padrões:
--   A  (<status> not in ('aguardando','resolvido') or coalesce(<r>.ultima_entrada_em > a.desde, false))
--   →  (<status> <> 'aguardando' and (<status> <> 'resolvido' or coalesce(...)))
--   B  a.status in ('aguardando','resolvido') and not coalesce(<r>.ultima_entrada_em > a.desde, false)
--   →  (a.status = 'aguardando' or (a.status = 'resolvido' and not coalesce(...)))
-- O espelho na tela é `statusEfetivo`/`foiReaberta` (apps/atendimento/src/lib/conversas.ts).
-- ⚠️ Tolerante: cada função trocada (ou que falhou) vai para `carbo_migracao_log`;
--    o antes fica em `carbo_backup_funcoes`.
--
-- E a `carbo_wa_assumir_ao_responder` volta ao corpo da 20261222: andar o
-- `desde` do Aguardando ao responder (20261253) deixou de ter função.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);
create table if not exists public.carbo_backup_funcoes (
  feito_em  timestamptz not null default now(),
  funcao    text not null,
  definicao text not null
);

-- ── 1. A regra copiada, função a função ───────────────────────────────────
do $do$
declare
  f      record;
  v_def  text;
  v_novo text;
  c_a constant text :=
    $p$\(\s*((?:coalesce\(\s*)?(\w+)\.status(?:\s*,\s*''\s*\))?)\s+not\s+in\s+\(\s*'aguardando'\s*,\s*'resolvido'\s*\)\s+or\s+coalesce\(\s*(\w+)\.ultima_entrada_em\s*>\s*\2\.desde\s*,\s*false\s*\)\s*\)$p$;
  c_a_para constant text :=
    $r$(\1 <> 'aguardando' and (\1 <> 'resolvido' or coalesce(\3.ultima_entrada_em > \2.desde, false)))$r$;
  c_b constant text :=
    $p$(\w+)\.status\s+in\s+\(\s*'aguardando'\s*,\s*'resolvido'\s*\)\s+and\s+not\s+coalesce\(\s*(\w+)\.ultima_entrada_em\s*>\s*\1\.desde\s*,\s*false\s*\)$p$;
  c_b_para constant text :=
    $r$(\1.status = 'aguardando' or (\1.status = 'resolvido' and not coalesce(\2.ultima_entrada_em > \1.desde, false)))$r$;
  v_n int := 0;
begin
  for f in
    select p.oid, p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and (p.prosrc ~* c_a or p.prosrc ~* c_b)
  loop
    begin
      v_def := pg_get_functiondef(f.oid);
      v_novo := regexp_replace(v_def, c_a, c_a_para, 'gi');
      v_novo := regexp_replace(v_novo, c_b, c_b_para, 'gi');
      if v_novo = v_def then
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261254000000', f.proname, false, 'não trocou: o padrão casou no corpo e não no texto da definição');
        continue;
      end if;
      insert into public.carbo_backup_funcoes (funcao, definicao) values (f.proname, v_def);
      execute v_novo;
      v_n := v_n + 1;
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261254000000', f.proname, true, 'aguardando só muda à mão');
    exception when others then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261254000000', f.proname, false, 'não trocou: ' || sqlerrm);
    end;
  end loop;
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261254000000', '(total)', true, format('funções trocadas: %s', v_n));
end $do$;

-- ── 2. Responder não mexe mais no Aguardando (corpo da 20261222) ──────────
do $do$
declare
  v_alvo text := case
    when to_regprocedure('public.carbo_wa_assumir_ao_responder__nucleo(text,text,uuid,text)') is not null
      then 'carbo_wa_assumir_ao_responder__nucleo'
    else 'carbo_wa_assumir_ao_responder' end;
begin
  execute format($f$
create or replace function public.%I(
  p_numero_id text, p_wa_id text, p_pessoa uuid, p_nome text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if public.carbo_atend_e_atendente(p_pessoa) then
    insert into public.carbo_wa_atendimento
      (numero_id, wa_id, status, desde, responsavel, responsavel_nome, atualizado_em, atualizado_por)
    values (p_numero_id, p_wa_id, 'em_atendimento', now(), p_pessoa, p_nome, now(), p_pessoa)
    on conflict (numero_id, wa_id) do update set
      responsavel = p_pessoa, responsavel_nome = p_nome,
      atualizado_em = now(), atualizado_por = p_pessoa
    where carbo_wa_atendimento.responsavel is null;
  else
    -- Gestor (ou quem não está na equipe): a conversa fica em atendimento,
    -- SEM dono — quem cuida continua sendo decisão da distribuição.
    insert into public.carbo_wa_atendimento
      (numero_id, wa_id, status, desde, atualizado_em, atualizado_por)
    values (p_numero_id, p_wa_id, 'em_atendimento', now(), now(), p_pessoa)
    on conflict (numero_id, wa_id) do nothing;
  end if;
end $fn$;
$f$, v_alvo);

  execute format('revoke execute on function public.%I(text, text, uuid, text) from anon, public, authenticated', v_alvo);
  execute format('grant execute on function public.%I(text, text, uuid, text) to service_role', v_alvo);

  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261254000000', v_alvo, true, 'responder não mexe no Aguardando');
exception when others then
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261254000000', 'carbo_wa_assumir_ao_responder', false, 'não trocou: ' || sqlerrm);
end $do$;

-- Conferência (SQL Editor):
--   select alvo, ok, detalhe from public.carbo_migracao_log
--    where migracao = '20261254000000' order by feito_em;
--   esperado: ok = true em todas; a linha "(total)" diz quantas funções.
