-- ═══════════════════════════════════════════════════════════════════════════
-- Esteira: "precisa de atenção" passa a ser o julgamento do PÓS-VENDA (29/12/2026)
--
-- Queixa do dono do processo: a Esteira dizia 727 pedidos com problema e o
-- Pós-venda, 470. Eram duas réguas: a da Esteira morava na TELA (atrasado pela
-- previsão do Melhor Envio, "não anda sozinho", parado há 7 dias na etapa) e a
-- do Pós-venda no banco (`carbo_posvenda`: dias úteis do CD, eventos da
-- transportadora, canais fora, tratativa, caso, reclamação do cliente).
--
-- Aqui: UMA função que chama a `carbo_posvenda(p_so_atencao => true)` e devolve
-- só o que a Esteira precisa de cada pedido. A regra continua num lugar só: mudou
-- a `carbo_posvenda`, a Esteira muda junto, sem tocar nesta função.
--
-- ⚠️ Só LEITURA. Não muda etapa, não manda mensagem, não toca `bling2_esteira`.
-- ⚠️ A guarda é a da própria `carbo_posvenda` (`carbo_e_time_interno()`).
--
-- Volta: drop function public.carbo_esteira_atencao();
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_esteira_atencao()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão para ler a Esteira.' using errcode = '42501';
  end if;

  v := public.carbo_posvenda(p_so_atencao => true);

  return jsonb_build_object(
    'gerado_em', now(),
    'resumo', v -> 'resumo',
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
               'bling_id',        i -> 'bling_id',
               'problema',        i -> 'problema',
               'atencao',         i -> 'atencao',
               'aguardando',      i -> 'aguardando',
               'desde',           i -> 'desde',
               'previsao',        i -> 'previsao',
               'dias_uteis',      i -> 'prazo_cd' -> 'dias',
               'transp_em',       i -> 'transp' -> 'em',
               'transp_titulo',   i -> 'transp' -> 'titulo',
               'transp_problema', i -> 'transp' -> 'problema',
               'trato',           i -> 'trato' -> 'situacao',
               'caso',            i -> 'caso' -> 'status',
               'reclamou',        coalesce((i -> 'reclamacao' ->> 'pendente')::boolean, false),
               'antiga',          coalesce((i -> 'reclamacao' ->> 'antiga')::boolean, false),
               'respondida',      (i -> 'reclamacao' ->> 'respondida_em') is not null,
               'cliente',         i -> 'cliente',
               'pedido',          i -> 'pedido_codigo',
               'canal',           i -> 'canal',
               'etapa',           i -> 'etapa'))
        from jsonb_array_elements(coalesce(v -> 'itens', '[]'::jsonb)) i), '[]'::jsonb));
end $$;

revoke execute on function public.carbo_esteira_atencao() from anon, public;
grant execute on function public.carbo_esteira_atencao() to authenticated, service_role;

comment on function public.carbo_esteira_atencao() is
  'Esteira: o que o Pós-venda julga de cada pedido que pede atenção ou está aguardando (problema, de quem é a vez, o que espera). Chama carbo_posvenda(p_so_atencao => true). Só leitura. Ver 20261340.';
