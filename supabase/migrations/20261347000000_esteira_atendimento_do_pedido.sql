-- ═══════════════════════════════════════════════════════════════════════════
-- 20261347 — Esteira: este pedido já tem (ou teve) atendimento?
--
-- Pedido do dono do processo (30/12/2026): na coluna "Com problema", ver no card
-- se a pessoa já está ou já esteve em atendimento. Só leitura.
--
--   conversa   a conversa do telefone do pedido (DDD + 8 finais) em qualquer número
--              ativo, só quando houve gente dos dois lados ou o cliente escreveu
--              (aviso automático sozinho não é atendimento). A situação é a das
--              Conversas (`carbo_wa_status_agora`).
--   caso       o último caso de pós-venda do pedido.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_esteira_atendimentos(p_ids bigint[])
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão para ler a Esteira.' using errcode = '42501';
  end if;

  with cards as materialized (
    select c.bling_id, public.carbo_fone_chave(c.cliente_fone) as chave
      from public.carbo_esteira_cards c
     where c.bling_id = any ((coalesce(p_ids, '{}'::bigint[]))[1:600])
  ), chaves as materialized (
    select distinct chave from cards where chave is not null
  ), conv as materialized (
    select public.carbo_fone_chave(r.wa_id) as chave, r.numero_id, r.wa_id,
           r.ultima_entrada_em, r.ultima_resposta_em, n.rotulo
      from public.carbo_wa_resumo r
      join public.carbo_wa_numeros n on n.phone_number_id = r.numero_id and n.ativo
     where (r.ultima_entrada_em is not null or r.ultima_resposta_em is not null)
       and public.carbo_fone_chave(r.wa_id) in (select chave from chaves)
  ), melhor as (
    -- A conversa mais recente de cada telefone (pela última fala de gente, dos dois lados).
    select distinct on (c.chave) c.*
      from conv c
     order by c.chave, greatest(coalesce(c.ultima_entrada_em, '-infinity'), coalesce(c.ultima_resposta_em, '-infinity')) desc
  ), situacao as (
    select m.*, s.status, s.responsavel_nome
      from melhor m
      left join public.carbo_wa_status_agora() s on s.numero_id = m.numero_id and s.wa_id = m.wa_id
  ), casos as (
    select distinct on (k.bling_id) k.bling_id, k.status, k.tipo, k.desfecho, k.aberto_em, k.encerrado_em
      from public.carbo_posvenda_casos k
     where k.bling_id in (select bling_id from cards)
     order by k.bling_id, k.aberto_em desc
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'bling_id', c.bling_id,
           'conversa', case when s.chave is null then null else jsonb_build_object(
             'numero_id', s.numero_id, 'numero', s.rotulo, 'wa_id', s.wa_id,
             'status', s.status, 'responsavel', s.responsavel_nome,
             'cliente_em', s.ultima_entrada_em, 'resposta_em', s.ultima_resposta_em) end,
           'caso', case when k.bling_id is null then null else jsonb_build_object(
             'status', k.status, 'tipo', k.tipo, 'desfecho', k.desfecho,
             'aberto_em', k.aberto_em, 'encerrado_em', k.encerrado_em) end
         )), '[]'::jsonb)
    into v
    from cards c
    left join situacao s on s.chave = c.chave
    left join casos k on k.bling_id = c.bling_id
   where s.chave is not null or k.bling_id is not null;

  return v;
end $$;

revoke execute on function public.carbo_esteira_atendimentos(bigint[]) from anon, public;
grant execute on function public.carbo_esteira_atendimentos(bigint[]) to authenticated, service_role;

comment on function public.carbo_esteira_atendimentos(bigint[]) is
  'Esteira: para os pedidos dados (até 600), a conversa de WhatsApp do telefone do pedido (com a situação das Conversas) e o último caso de pós-venda. Só leitura. Devolve só quem tem um dos dois. Ver 20261347.';
