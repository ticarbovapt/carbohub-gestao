-- ═══════════════════════════════════════════════════════════════════════════
-- Conversas — "esperando há" conta da 1ª mensagem que PEDE resposta (02/12/2026)
--
-- Queixa do dono do processo: o aviso das conversas paradas dizia "há 43
-- dias", "há 39 dias", e o cliente não esperava nada disso. A espera contava
-- da 1ª mensagem do cliente depois da nossa última resposta de GENTE — e o
-- aviso automático da esteira não é resposta de gente. O cliente que, no dia
-- da compra, respondeu "obrigado" ou 👍 ao "pedido confirmado" ficava com
-- essa data como início da espera; a pergunta de verdade, semanas depois,
-- herdava o relógio.
--
-- Hoje a espera conta da PRIMEIRA mensagem do trecho sem resposta que PEDE
-- resposta (`carbo_wa_pede_resposta`, a mesma régua do Painel do
-- atendimento). Se ele mandar mais dez depois, o tempo continua sendo o da
-- primeira. "Ok", 👍, figurinha, reação e a resposta automática do WhatsApp
-- Business do cliente não começam espera.
--
-- Como: `carbo_wa_resumo.pendentes_pede_em` (o subconjunto de `pendentes_em`
-- que pede), preenchido por gatilho no PRÓPRIO resumo — a função que calcula
-- o resumo NÃO foi reescrita (o texto vivo dela pode diferir do repositório).
-- A caixa (`carbo_wa_caixa_v2`, ou o núcleo quando a segurança a embrulhou)
-- passa a devolver o campo: troca de UM trecho no texto vivo, tolerante —
-- não bateu, anota em `carbo_migracao_log` e segue (a tela cai no
-- comportamento de antes).
-- ⚠️ Nulo = não calculado (a tela usa `pendentes_em`, como antes); vazio =
-- nada do que está pendente pede resposta.
-- ⚠️ Erro no gatilho deixa o campo NULO e nunca derruba o resumo.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.carbo_wa_resumo
  add column if not exists pendentes_pede_em timestamptz[];

comment on column public.carbo_wa_resumo.pendentes_pede_em is
  'Os instantes de `pendentes_em` cuja mensagem PEDE resposta (carbo_wa_pede_resposta). A espera do cliente conta do primeiro deles depois do corte (resposta de gente ou resolvida). Nulo = não calculado.';

create or replace function public.carbo_wa_resumo_pede()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(cardinality(new.pendentes_em), 0) = 0 then
    new.pendentes_pede_em := '{}';
    return new;
  end if;
  begin
    select coalesce(array_agg(distinct m.ocorrido_em order by m.ocorrido_em), '{}')
      into new.pendentes_pede_em
      from public.carbo_wa_mensagens m
     where m.wa_id = new.wa_id
       and m.numero_id = new.numero_id
       and m.direcao = 'entrada'
       and m.ocorrido_em = any(new.pendentes_em)
       and public.carbo_wa_pede_resposta(m.tipo, m.texto);
  exception when others then
    new.pendentes_pede_em := null;
    raise warning 'carbo_wa_resumo_pede: % (%)', sqlerrm, sqlstate;
  end;
  return new;
end $$;
revoke execute on function public.carbo_wa_resumo_pede() from anon, public, authenticated;

drop trigger if exists trg_carbo_wa_resumo_pede on public.carbo_wa_resumo;
create trigger trg_carbo_wa_resumo_pede
  before insert or update of pendentes_em on public.carbo_wa_resumo
  for each row execute function public.carbo_wa_resumo_pede();

-- O que já está no resumo (só quem tem pendente; o resto é vazio).
update public.carbo_wa_resumo set pendentes_pede_em = '{}'
 where coalesce(cardinality(pendentes_em), 0) = 0;
update public.carbo_wa_resumo r
   set pendentes_em = r.pendentes_em            -- dispara o gatilho
 where coalesce(cardinality(r.pendentes_em), 0) > 0;

-- ── A caixa devolve o campo ───────────────────────────────────────────────
do $do$
declare
  v_nome text;
  v_def  text;
  v_novo text;
  c_de   constant text := $t$'pendentes_em', l.pendentes_em,$t$;
  c_para constant text := $t$'pendentes_em', l.pendentes_em, 'pendentes_pede_em', l.pendentes_pede_em,$t$;
begin
  v_nome := case
    when to_regprocedure('public.carbo_wa_caixa_v2__nucleo(text,integer,integer,text,uuid,uuid,text)') is not null
      then 'carbo_wa_caixa_v2__nucleo'
    else 'carbo_wa_caixa_v2' end;

  if to_regprocedure(format('public.%I(text,integer,integer,text,uuid,uuid,text)', v_nome)) is null then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261251000000', 'carbo_wa_caixa_v2', false, 'pulado: função não existe');
    return;
  end if;

  v_def := pg_get_functiondef(to_regprocedure(format('public.%I(text,integer,integer,text,uuid,uuid,text)', v_nome)));

  if position('pendentes_pede_em' in v_def) > 0 then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261251000000', v_nome, true, 'já aplicada');
    return;
  end if;

  -- O campo da linha só existe se a lista lê `l.*` do resumo; confere.
  if (length(v_def) - length(replace(v_def, c_de, ''))) / length(c_de) <> 1 then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261251000000', v_nome, false,
            'não trocou: o trecho de pendentes_em não aparece UMA vez no texto vivo');
    return;
  end if;

  v_novo := replace(v_def, c_de, c_para);
  begin
    execute v_novo;
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261251000000', v_nome, true, 'aplicada: a caixa devolve pendentes_pede_em');
  exception when others then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261251000000', v_nome, false, 'não trocou: ' || sqlerrm);
  end;
end $do$;

-- Conferência (SQL Editor):
--   select * from public.carbo_migracao_log where migracao = '20261251000000';
--     esperado: UMA linha ok = true, "aplicada…".
--   select count(*) filter (where pendentes_pede_em is null) as sem_calculo,
--          count(*) filter (where cardinality(pendentes_em) > 0
--                             and cardinality(pendentes_pede_em) = 0) as so_ok_obrigado
--     from public.carbo_wa_resumo;
--     esperado: sem_calculo = 0.
