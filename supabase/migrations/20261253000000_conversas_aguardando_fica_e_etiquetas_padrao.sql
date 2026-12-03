-- ═══════════════════════════════════════════════════════════════════════════
-- Conversas: "Aguardando" não some quando o time responde + etiquetas padrão
-- do pós-venda (03/12/2026, pedido do dono do processo e da atendente).
--
-- 1) A queixa ("quando eu respondo, o sistema muda para Em atendimento e tira
--    do Aguardando"): a atendente marca Aguardando, o cliente responde ("1"),
--    a conversa REABRE (certo: o cliente está esperando), e depois da resposta
--    dela ficava "Em atendimento" — ela tinha de marcar Aguardando de novo a
--    cada resposta. Hoje a resposta de GENTE pelo sistema (texto, mídia,
--    retomada) devolve a conversa ao Aguardando que estava marcado: o `desde`
--    anda para agora, e o status continua o que a pessoa escolheu.
--    • Só quando a conversa está marcada `aguardando` E o cliente escreveu
--      depois da marca (sem isso não há o que devolver).
--    • `resolvido` NÃO volta: resolvida que o cliente reabriu segue em
--      atendimento até alguém resolver de novo.
--    • No histórico vai `origem = 'automatico'` e `marca = false` (o molde
--      da 20261214): o Painel não conta isso como decisão de ninguém.
--    • Reação não passa por aqui (não é resposta).
--    • Troca SÓ a função `carbo_wa_assumir_ao_responder` (a que as duas
--      funções de envio já chamam depois de enviar) — nenhuma régua de
--      contagem muda: elas leem `status`/`desde`, e é isso que anda.
--    O "Assumir" da tela passou a mudar só o DONO (era status
--    `em_atendimento`, que também apagava o Aguardando).
--
-- 2) Etiquetas PADRÃO do sistema (`carbo_wa_tags.padrao`), pensadas para o
--    pós-venda. Ficam para todo o time; quem atende continua criando as
--    dela (e as criadas também valem para todos, como sempre valeram).
--    Já existe uma com o mesmo nome (sem caixa/espaço)? Ela vira padrão e
--    mantém a cor que tem.
-- ⚠️ Tolerante: o que não der certo vai a `carbo_migracao_log`.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── 1. Responder devolve ao Aguardando ────────────────────────────────────
-- O corpo é o da 20261222 (só atendente vira dono) + o passo do Aguardando.
-- Se a segurança embrulhou a função (`__nucleo`), a troca é no núcleo.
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

  -- Marcada Aguardando e o cliente escreveu depois da marca: a resposta
  -- devolve ao Aguardando (o `desde` anda). Nunca derruba o envio.
  begin
    perform set_config('carbo.origem_atendimento', 'automatico', true);
    update public.carbo_wa_atendimento a
       set desde = now(), atualizado_em = now()
     where a.numero_id = p_numero_id and a.wa_id = p_wa_id
       and a.status = 'aguardando'
       and exists (select 1 from public.carbo_wa_mensagens m
                    where m.numero_id = p_numero_id and m.wa_id = p_wa_id
                      and m.direcao = 'entrada' and m.ocorrido_em > a.desde);
    perform set_config('carbo.origem_atendimento', '', true);
  exception when others then
    perform set_config('carbo.origem_atendimento', '', true);
    raise warning 'carbo_wa_assumir_ao_responder (aguardando): %% (%%)', sqlerrm, sqlstate;
  end;
end $fn$;
$f$, v_alvo);

  execute format('revoke execute on function public.%I(text, text, uuid, text) from anon, public, authenticated', v_alvo);
  execute format('grant execute on function public.%I(text, text, uuid, text) to service_role', v_alvo);

  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261253000000', v_alvo, true, 'responder devolve ao Aguardando');
exception when others then
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261253000000', 'carbo_wa_assumir_ao_responder', false, 'não trocou: ' || sqlerrm);
end $do$;

-- ── 2. Etiquetas padrão ───────────────────────────────────────────────────
alter table public.carbo_wa_tags
  add column if not exists padrao boolean not null default false;

comment on column public.carbo_wa_tags.padrao is
  'Etiqueta do sistema (pós-venda): vem pronta para todo o time. As criadas na tela têm padrao = false e também valem para todos.';

insert into public.carbo_wa_tags (nome, cor, padrao)
values
  ('Extravio',                'vermelho', true),
  ('Avaria',                  'vermelho', true),
  ('Defeito',                 'vermelho', true),
  ('Produto faltando',        'vermelho', true),
  ('Produto errado',          'vermelho', true),
  ('Atraso na entrega',       'ambar',    true),
  ('Devolvido ao remetente',  'ambar',    true),
  ('Aguardando transportadora','ambar',   true),
  ('Novo envio',              'verde',    true),
  ('Troca',                   'verde',    true),
  ('Estorno',                 'roxo',     true),
  ('Reembolso',               'roxo',     true),
  ('Aguardando financeiro',   'roxo',     true),
  ('Arrependimento',          'azul',     true),
  ('Reclamação',              'azul',     true)
on conflict ((lower(btrim(nome)))) do update
  set padrao = true, ativo = true;

-- Conferência (SQL Editor):
--   select * from public.carbo_migracao_log where migracao = '20261253000000';
--     esperado: UMA linha ok = true.
--   select nome, cor, ativo from public.carbo_wa_tags where padrao order by nome;
--     esperado: as 15 acima, ativo = true.
