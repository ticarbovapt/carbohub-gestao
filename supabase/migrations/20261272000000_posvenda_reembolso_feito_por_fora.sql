-- ═══════════════════════════════════════════════════════════════════════════
-- 20261272 — Pós-venda: o reembolso FEITO POR FORA ganha desfecho próprio
-- ═══════════════════════════════════════════════════════════════════════════
-- Pedido do dono do processo (12/12/2026): o cliente comprou pelo link sem o
-- desconto e pediu a diferença; o reembolso foi feito por fora do fluxo do
-- Financeiro e não havia como anotá-lo no caso.
--
-- O roteiro novo mora no código do Atendimento (tipo `compensacao`, em
-- `apps/atendimento/src/lib/posvendaCasos.ts`): ainda não feito ⇒ vai ao
-- Financeiro como qualquer reembolso; já feito ⇒ registra valor, forma e quem
-- fez, e encerra com o desfecho NOVO `reembolso_fora`.
--
-- ⚠️ Desfecho próprio, e não `reembolso_parcial`: esse só sai do passo do
-- comprovante, depois de o Financeiro pagar (o teste do roteiro garante). Um
-- reembolso que o Financeiro não pagou não pode se passar por um que pagou.
--
-- Aqui, as três coisas que um desfecho novo exige no banco:
--   1. o CHECK de `carbo_posvenda_casos.desfecho`;
--   2. o de-para da tratativa (`carbo_posvenda_caso_trato`): vira 'reembolsado',
--      como os outros reembolsos (é o que a Esteira lê em "Tratados");
--   3. o painel (`carbo_posvenda_painel`): entra na soma de "reembolsado".
-- 2 e 3 são troca no TEXTO VIVO das funções `carbo_posvenda%` que listam os
-- dois reembolsos; troca que não bate AVISA em `carbo_migracao_log` e segue.
-- O tipo de caso novo não precisa de nada aqui (o banco só confere o formato).
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. O CHECK ──────────────────────────────────────────────────────────────
do $do$
declare
  r record;
begin
  -- O CHECK nasceu inline (nome automático): acha-se pelo conteúdo.
  for r in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.carbo_posvenda_casos'::regclass
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) like '%reembolso_parcial%'
  loop
    execute format('alter table public.carbo_posvenda_casos drop constraint %I', r.conname);
  end loop;
end $do$;

alter table public.carbo_posvenda_casos
  add constraint carbo_posvenda_casos_desfecho_valido check (desfecho is null or desfecho in (
    'troca', 'reenvio', 'reembolso_integral', 'reembolso_parcial', 'reembolso_fora',
    'resolvido', 'recusado', 'sem_retorno', 'sem_solucao', 'cancelado'));

-- ── 2 e 3. A tratativa e o painel ───────────────────────────────────────────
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

do $do$
declare
  f      record;
  v_def  text;
  v_novo text;
  c_de   constant text := $p$'reembolso_integral'\s*,\s*'reembolso_parcial'\s*\)$p$;
  c_para constant text := $r$'reembolso_integral', 'reembolso_parcial', 'reembolso_fora')$r$;
  v_n    int := 0;
  v_ja   int;
begin
  for f in
    select p.oid, p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and p.proname like 'carbo\_posvenda%'
       and p.prosrc ~ c_de
       and p.prosrc !~ 'reembolso_fora'
  loop
    begin
      v_def  := pg_get_functiondef(f.oid);
      v_novo := regexp_replace(v_def, c_de, c_para, 'g');
      if v_novo = v_def then
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261272000000', f.proname, false, 'não trocou: o padrão casou no corpo e não na definição');
        continue;
      end if;
      insert into public.carbo_backup_funcoes (funcao, definicao) values (f.proname, v_def);
      execute v_novo;
      v_n := v_n + 1;
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261272000000', f.proname, true, 'reembolso_fora entra com os outros reembolsos');
    exception when others then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261272000000', f.proname, false, 'não trocou: ' || sqlerrm);
    end;
  end loop;
  -- Esperado: 2 (carbo_posvenda_caso_trato e carbo_posvenda_painel; 3 se o
  -- painel tiver casca de segurança, com o __nucleo).
  select count(*) into v_ja from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'carbo\_posvenda%' and p.prosrc ~ 'reembolso_fora';
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261272000000', '(total)', v_ja >= 2,
          format('funções trocadas agora: %s · com reembolso_fora: %s', v_n, v_ja));
end $do$;
