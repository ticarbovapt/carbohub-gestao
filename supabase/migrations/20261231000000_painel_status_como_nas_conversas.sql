-- ═══════════════════════════════════════════════════════════════════════════
-- Painel do atendimento: "Aguardando o cliente", "Em atendimento" e o status
-- da fila passam a ser os MESMOS das Conversas (01/12/2026)
--
-- Revisão card a card pedida pelo dono do processo ("para que os atendentes
-- não venham a se chatear"). Os dois cartões e a coluna "Agora" dos
-- atendentes contavam o status GRAVADO em `carbo_wa_atendimento`:
--   · "aguardando"/"resolvido" continuavam valendo depois que o cliente
--     escreveu de novo (as Conversas já REABREM a conversa nesse caso);
--   · "em_atendimento" gravado ficava para sempre, mesmo com o cliente
--     esperando resposta (nas Conversas ele é CALCULADO: gente nossa falou
--     por último).
-- E a fila mostrava "Resolvido" ao lado de quem escreveu depois — a cara de
-- "eu finalizei e não saiu da conta".
--
--   carbo_wa_status_agora()   o status de cada conversa como as Conversas o
--                             mostram (espelho de statusEfetivo/conversaDoResumo,
--                             apps/atendimento/src/lib/conversas.ts)
--
-- ⚠️ Mudou o `statusEfetivo`? Mude esta função também.
-- ⚠️ Troca no TEXTO VIVO das duas funções do painel (tela atual e célula),
--    tolerante a espaço; o que não casar vai a `carbo_migracao_log` e a
--    função fica como estava. Nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_wa_status_agora()
returns table (numero_id text, wa_id text, status text, responsavel uuid, responsavel_nome text)
language sql stable set search_path = public as $$
  select r.numero_id, r.wa_id,
         case
           -- a decisão humana vale até o cliente escrever depois dela
           when a.status in ('aguardando', 'resolvido')
                and not coalesce(r.ultima_entrada_em > a.desde, false) then a.status
           -- mensagem do cliente depois da última resposta de gente e da
           -- última marca de resolvida
           when exists (select 1 from unnest(r.pendentes_em) t
                         where t > coalesce(greatest(r.ultima_resposta_em,
                                                     case when a.status = 'resolvido' then a.desde end),
                                            '-infinity'::timestamptz)) then 'aberto'
           when r.ultima_resposta_em is not null then 'em_atendimento'
         end as status,
         a.responsavel, a.responsavel_nome
    from public.carbo_wa_resumo r
    left join public.carbo_wa_atendimento a on a.numero_id = r.numero_id and a.wa_id = r.wa_id;
$$;
comment on function public.carbo_wa_status_agora() is
  'Status de cada conversa como as Conversas o mostram (espelho de statusEfetivo em apps/atendimento/src/lib/conversas.ts). Interna: só as funções do painel a leem.';
revoke execute on function public.carbo_wa_status_agora() from public, anon, authenticated;
grant execute on function public.carbo_wa_status_agora() to service_role;

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

do $troca$
declare
  v_alvo   regprocedure;
  v_def    text;
  v_novo   text;
  v_n1     int;
  v_n2     int;
  -- os cartões "agora" e a coluna "Agora" dos atendentes
  c_status constant text := 'from\s+public\.carbo_wa_atendimento\s+a\s+where\s+a\.status\s*=\s*''(aguardando|em_atendimento)''';
  -- o status que a fila mostra ao lado de cada cliente
  c_fila   constant text := 'left\s+join\s+public\.carbo_wa_atendimento\s+a\s+on\s+a\.numero_id\s*=\s*f\.numero_id\s+and\s+a\.wa_id\s*=\s*f\.wa_id';
begin
  foreach v_alvo in array array[
    coalesce(to_regprocedure('public.carbo_atendimento_painel__nucleo(date,date,text)'),
             to_regprocedure('public.carbo_atendimento_painel(date,date,text)')),
    to_regprocedure('public.carbo_atendimento_painel_celula(date,date,text,text)')
  ] loop
    begin
      if v_alvo is null then continue; end if;
      v_def := pg_get_functiondef(v_alvo);
      if position('carbo_wa_status_agora()' in v_def) > 0 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261231000000', v_alvo::text, true, 'já trocada');
        continue;
      end if;
      select count(*) into v_n1 from regexp_matches(v_def, c_status, 'g');
      select count(*) into v_n2 from regexp_matches(v_def, c_fila, 'g');
      if v_n1 = 0 then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261231000000', v_alvo::text, false, 'status: nenhuma ocorrência — função mantida');
        continue;
      end if;
      v_novo := regexp_replace(v_def, c_status, 'from public.carbo_wa_status_agora() a where a.status = ''\1''', 'g');
      v_novo := regexp_replace(v_novo, c_fila,
                  'left join public.carbo_wa_status_agora() a on a.numero_id = f.numero_id and a.wa_id = f.wa_id', 'g');
      execute v_novo;   -- create or replace, mesma assinatura: grants ficam
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261231000000', v_alvo::text, true,
              format('status: %s troca(s) · fila: %s troca(s)', v_n1, v_n2));
    exception when others then
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261231000000', coalesce(v_alvo::text, '?'), false, sqlerrm);
    end;
  end loop;
end $troca$;

notify pgrst, 'reload schema';
