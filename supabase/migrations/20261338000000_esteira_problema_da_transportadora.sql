-- ═══════════════════════════════════════════════════════════════════════════
-- Esteira: o problema que a TRANSPORTADORA já registrou aparece no card
-- (29/12/2026)
--
-- Pedido do dono do processo: "quando tem avaria no produto, nós só
-- identificamos quando o cliente vem falar com a gente… precisamos nos
-- antecipar". O robô `rastreio-transportadora` já lê avaria, extravio e
-- devolução desde 28/12 (`carbo_rastreio_transp`), mas só o Pós-venda mostrava.
-- Medido em 29/12: 215 pedidos com problema registrado, 49 deles com avaria e o
-- card em "Entregue".
--
-- Aqui: UMA função de leitura para a tela da Esteira. `carbo_rastreio_transp`
-- não tem leitura para quem está logado (só o servidor), então a tela pergunta
-- por função, guardada por `carbo_e_time_interno()`.
--
-- ⚠️ Só LEITURA. Não move card, não muda etapa, não manda mensagem, não toca
-- em `bling2_esteira` nem em `carbo_msg_fila`.
--
-- `estado` (a tela só pinta de vermelho o que ninguém pegou):
--   resolvido      tratativa final na Pós-venda (reembolsado, resolvido, sem solução)
--   em_tratamento  caso aberto · reenvio ativo no quadro · tratativa em andamento
--   pendente       nada disso
-- A régua de "tratativa final" é a MESMA do `carbo_posvenda` (`trato_final`).
--
-- Volta: drop function public.carbo_esteira_problemas_transp();
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_esteira_problemas_transp()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão para ler a Esteira.' using errcode = '42501';
  end if;

  with ult as materialized (
    -- Um pedido pode ter mais de um código: vale o problema mais recente.
    select distinct on (t.bling_id)
           t.bling_id, t.codigo, t.problema, t.problema_titulo, t.problema_em,
           t.situacao, t.ultimo_titulo, t.ultimo_em, t.consultado_em
      from public.carbo_rastreio_transp t
     where t.problema is not null and t.bling_id is not null
       and coalesce(t.problema_em, t.consultado_em, t.criado_em) >= now() - interval '400 days'
     order by t.bling_id, t.problema_em desc nulls last, t.consultado_em desc nulls last
  ), julgado as (
    select u.*,
           tr.situacao as trato,
           exists (select 1 from public.carbo_posvenda_casos c
                    where c.bling_id = u.bling_id and c.status = 'aberto') as caso_aberto,
           exists (select 1 from public.carbo_reenvios r
                    where r.bling_id = u.bling_id and r.nao_enviar_em is null) as reenvio
      from ult u
      left join public.carbo_entrega_trato tr on tr.bling_id = u.bling_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'bling_id', j.bling_id,
           'problema', j.problema,
           'titulo', j.problema_titulo,
           'em', j.problema_em,
           'situacao', j.situacao,
           'ultimo_titulo', j.ultimo_titulo,
           'ultimo_em', j.ultimo_em,
           'lido_em', j.consultado_em,
           'estado', case
                       when coalesce(j.trato in ('reembolsado', 'resolvido', 'sem_solucao'), false) then 'resolvido'
                       when j.caso_aberto or j.reenvio
                            or coalesce(j.trato in ('em_contato', 'reenviado', 'aguardando_transportadora'), false)
                         then 'em_tratamento'
                       else 'pendente' end,
           'porque', case
                       when coalesce(j.trato in ('reembolsado', 'resolvido', 'sem_solucao'), false) then j.trato
                       when j.caso_aberto then 'caso_aberto'
                       when j.reenvio then 'reenvio'
                       when j.trato in ('em_contato', 'reenviado', 'aguardando_transportadora') then j.trato
                     end
         ) order by j.problema_em desc nulls last, j.bling_id), '[]'::jsonb)
    into v
    from julgado j;

  return v;
end $$;

revoke execute on function public.carbo_esteira_problemas_transp() from anon, public;
grant execute on function public.carbo_esteira_problemas_transp() to authenticated, service_role;

comment on function public.carbo_esteira_problemas_transp() is
  'Esteira: pedidos com problema registrado pela transportadora (avaria, extravio, devolução…), com o estado do tratamento. Só leitura. Ver 20261338.';
