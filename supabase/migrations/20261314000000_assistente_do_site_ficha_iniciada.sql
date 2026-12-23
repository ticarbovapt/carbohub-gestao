-- ═════════════════════════════════════════════════════════════════════════════
-- Assistente do site — a ficha de licenciamento LARGADA NO MEIO também aparece
-- (23/12/2026)
--
-- Pedido do dono do processo. A ficha de quem quer ser licenciado tem 13
-- perguntas e só era registrada no fim: quem respondia nome, empresa, cidade e
-- WhatsApp e desistia na quinta pergunta sumia. Agora o chat manda
-- `ficha_iniciada` assim que o WhatsApp é confirmado, e a conversa entra na
-- coluna Licenciamento com a marca "Ficha incompleta".
--
-- Esta migração só põe a etapa nova no CHECK. A regra (etapa do evento, ordem
-- 85, antes de `ficha` = 90) mora em `_shared/vaptChat.ts`.
--
-- ⚠️ Tira o CHECK antigo pelo CONTEÚDO, não pelo nome: o nome é o que o
--    Postgres gerou na 20261311, e trocar por nome errado deixaria os dois.
-- ⚠️ Não aborta: o que não der certo vai a `carbo_migracao_log`, e o efeito de
--    falhar é só o evento novo voltar 500 (os outros seguem gravando).
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

do $$
declare r record; v_tirados int := 0;
begin
  for r in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.carbo_vapt_chat_conversas'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%pagamento_informado%'
  loop
    execute format('alter table public.carbo_vapt_chat_conversas drop constraint %I', r.conname);
    v_tirados := v_tirados + 1;
  end loop;

  alter table public.carbo_vapt_chat_conversas
    add constraint carbo_vapt_chat_conversas_etapa_check
    check (etapa in ('inicio', 'contato', 'sem_centro', 'orcamento', 'duvida',
                     'quer_agendar', 'pagamento_escolhido', 'pagamento_aberto',
                     'pagamento_falhou', 'pagamento_informado', 'nota_fiscal',
                     'resumo_pronto', 'ficha_iniciada', 'confirmacao', 'ficha'));

  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261314', 'etapa ficha_iniciada no CHECK das conversas do assistente', true,
          format('%s CHECK antigo(s) trocado(s)', v_tirados));
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261314', 'etapa ficha_iniciada no CHECK das conversas do assistente', false, sqlerrm);
end $$;

notify pgrst, 'reload schema';
