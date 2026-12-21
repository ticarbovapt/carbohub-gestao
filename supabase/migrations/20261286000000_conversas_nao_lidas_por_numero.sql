-- ═══════════════════════════════════════════════════════════════════════════
-- Conversas: a bolinha da barra lateral conta as NÃO LIDAS (21/12/2026)
--
-- Pedido do dono do processo: a bolinha de cada número mostrava as "não
-- respondidas" (abertas); passa a mostrar as NÃO LIDAS — "a ideia é sempre ter
-- zero não lidas; não adianta ter 0 abertas e 100 não lidas".
--
-- `carbo_wa_nao_lidas_por_numero(p_dias)` (jsonb {numero: n}) é ESPELHO da aba
-- "Não lidas" da tela — `conversaDoResumo` + `conversaNaoLida`
-- (apps/atendimento/src/lib/conversas.ts), na janela de 30 dias da caixa:
--
--   • marcada "não lida" À MÃO depois da última leitura E da última resposta
--     de gente ⇒ não lida;
--   • sem mensagem do cliente pendente (depois da última resposta de gente e
--     da última marca de resolvida) ⇒ lida;
--   • senão, não lida se o cliente escreveu depois da última leitura (sem
--     leitura nenhuma: não lida).
--
-- ⚠️ Mudou a regra na tela, mude aqui (e o contrário): a aba e a bolinha são
--    comparadas lado a lado. Teste de equivalência: docs/atendimento-celula
--    (PLANO, Etapa 10) — 2.000 conversas sorteadas, a função × as duas funções
--    da tela, zero diferenças.
-- ⚠️ O status (aguardando, em atendimento) NÃO entra: lida é só leitura.
-- ⚠️ `carbo_wa_pendentes_por_numero` (as abertas) NÃO foi tocada: a carga, a
--    Minha fila e a distribuição leem a régua dela.
--
-- Só LÊ. No SQL Editor volta vazia (guarda de time interno).
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_wa_nao_lidas_por_numero(p_dias int default 30)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(x.numero_id, x.n), '{}'::jsonb)
    from (
      select r.numero_id, count(*) as n
        from public.carbo_wa_resumo r
        join public.carbo_wa_numeros nu on nu.phone_number_id = r.numero_id and nu.ativo
        left join public.carbo_wa_atendimento a on a.numero_id = r.numero_id and a.wa_id = r.wa_id
        left join public.carbo_wa_leitura l on l.numero_id = r.numero_id and l.wa_id = r.wa_id
       where (select public.carbo_e_time_interno())
         and r.ultima_em >= now() - make_interval(days => greatest(1, least(coalesce(p_dias, 30), 120)))
         and (
           -- marcada "não lida" à mão, depois da última leitura e da última resposta de gente
           (l.nao_lida_em is not null
            and l.nao_lida_em > coalesce(l.lido_ate, '-infinity'::timestamptz)
            and l.nao_lida_em > coalesce(r.ultima_resposta_em, '-infinity'::timestamptz))
           or
           -- há mensagem do cliente pendente, e ele escreveu depois da última leitura
           (exists (
              select 1 from unnest(r.pendentes_em) t
               where t > coalesce(greatest(r.ultima_resposta_em,
                                           case when a.status = 'resolvido' then coalesce(a.desde, r.ultima_em) end),
                                  '-infinity'::timestamptz))
            and coalesce(r.ultima_entrada_em > coalesce(l.lido_ate, '-infinity'::timestamptz), false))
         )
       group by r.numero_id
    ) x;
$$;

comment on function public.carbo_wa_nao_lidas_por_numero(int) is
  'Quantas conversas estão NÃO LIDAS em cada número ativo (a bolinha do menu do Atendimento). Espelho de conversaDoResumo + conversaNaoLida, janela de 30 dias da caixa. jsonb {numero: n}. No SQL Editor volta vazia (guarda de time interno).';
revoke execute on function public.carbo_wa_nao_lidas_por_numero(int) from anon, public;
grant execute on function public.carbo_wa_nao_lidas_por_numero(int) to authenticated, service_role;
