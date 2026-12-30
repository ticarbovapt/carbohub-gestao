-- ═══════════════════════════════════════════════════════════════════════════
-- 20261350 — O número dos avisos sai da tela do atendente
--
-- Decisão do dono do processo (30/12/2026): o CarboZé (1255756280958635) é só de
-- avisos automáticos; o atendimento é no SAC. Atendente não olha dois números.
--
--   carbo_wa_numeros.so_gestor   CADASTRO: o número aparece em Conversas só para gestor.
--                                Nasce false em todos; true no número dos avisos.
-- ⚠️ É recorte de TELA (barra lateral e caixa de Conversas), não permissão: os avisos
--    continuam saindo e quem escreve lá continua recebendo o "fale com o SAC".
-- E a conversa nesse número deixa de contar como "já tem atendimento" no card da
-- Esteira: lá o cliente só recebe aviso e a resposta automática.
-- Voltar: update public.carbo_wa_numeros set so_gestor = false;
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.carbo_wa_numeros
  add column if not exists so_gestor boolean not null default false;

comment on column public.carbo_wa_numeros.so_gestor is
  'O número aparece na barra lateral e na caixa de Conversas só para gestor (número de avisos automáticos, sem atendimento). Recorte de tela, não permissão. Ver 20261350.';

update public.carbo_wa_numeros set so_gestor = true
 where phone_number_id = '1255756280958635' and not so_gestor;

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
                                     and not n.so_gestor   -- número só de avisos não é atendimento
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
