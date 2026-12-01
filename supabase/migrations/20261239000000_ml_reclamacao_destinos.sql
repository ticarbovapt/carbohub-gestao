-- ═══════════════════════════════════════════════════════════════════════════
-- Reclamação do ML: para quem dá para escrever (01/12/2026).
--
-- Chamado do atendimento: "Invalid action send_message_to_complainant for
-- player" ao responder a reclamação 5619667140 — o ML já tinha decidido
-- (devolução aplicada) e o comprador saiu da lista de quem recebe mensagem.
-- `ml_posvenda_destinos` (20261220) caía em ["complainant"] quando a lista do
-- vendedor não tinha ação de mensagem; agora isso só vale quando o corpo NÃO
-- traz a lista. Lista presente sem mensagem = ninguém, e a tela diz isso.
-- ⚠️ ESPELHO de `destinosDaReclamacao` (supabase/functions/_shared/mlReclamacao.ts).
-- ⚠️ A edge function também relê a reclamação no ML antes de enviar.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create or replace function public.ml_posvenda_destinos(p_raw jsonb, p_status text)
returns jsonb
language sql immutable set search_path = public as $$
  with r as (
    select p
      from jsonb_array_elements(case when jsonb_typeof(p_raw -> 'players') = 'array'
                                     then p_raw -> 'players' else '[]'::jsonb end) p
     where p ->> 'role' = 'respondent'
       and jsonb_typeof(p -> 'available_actions') = 'array'
  )
  select case
    when coalesce(p_status, '') <> 'opened' then '[]'::jsonb
    -- o corpo não diz o que o vendedor pode: palpite comprador (o ML responde no envio)
    when not exists (select 1 from r) then '["complainant"]'::jsonb
    else coalesce((
      select jsonb_agg(d order by d)
        from (select distinct case coalesce(a ->> 'action', a #>> '{}')
                       when 'send_message_to_complainant' then 'complainant'
                       when 'send_message_to_mediator'    then 'mediator' end as d
                from r, jsonb_array_elements(r.p -> 'available_actions') a) x
       where d is not null), '[]'::jsonb)
  end;
$$;

insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
select '20261239000000', 'ml_posvenda_destinos', true,
       format('reclamações abertas sem destino de mensagem agora: %s',
              (select count(*) from public.ml_posvenda_claims c
                where c.status = 'opened' and public.ml_posvenda_destinos(c.raw, c.status) = '[]'::jsonb));

notify pgrst, 'reload schema';
