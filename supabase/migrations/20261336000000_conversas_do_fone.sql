-- ═══════════════════════════════════════════════════════════════════════════
-- As conversas de um TELEFONE em todos os números ativos (etapa 3 do pós-venda,
-- 29/12/2026).
--
-- Duas telas perguntam a mesma coisa:
--   • a conversa aberta: "este cliente também falou em outro número nosso?"
--   • o pedido aberto no Pós-venda: "este cliente já tem conversa? em qual número?"
--
-- O casamento é pela chave do telefone (`carbo_fone_chave`: DDD + 8 finais), a
-- mesma do "Não contatar": o pedido guarda o celular com o nono dígito e a Meta
-- devolve parte dos `wa_id` sem ele.
-- Só LEITURA. Nada aqui envia mensagem nem muda conversa.
-- ═══════════════════════════════════════════════════════════════════════════

create index if not exists carbo_wa_resumo_fone_chave
  on public.carbo_wa_resumo (public.carbo_fone_chave(wa_id));

create or replace function public.carbo_wa_conversas_do_fone(p_fone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_num   text := regexp_replace(coalesce(p_fone, ''), '\D', '', 'g');
  v_chave text;
  v_conv  jsonb;
  v_nc    boolean;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão para ler as conversas' using errcode = '42501';
  end if;

  v_chave := case when length(v_num) >= 10 then public.carbo_fone_chave(v_num) end;
  -- Só telefone brasileiro inteiro (DDD + 8 finais): chave de outro tamanho
  -- casaria com qualquer coisa parecida.
  if v_chave is null or length(v_chave) <> 10 then
    return jsonb_build_object('chave', null, 'nao_contatar', false, 'conversas', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'numero_id', r.numero_id, 'rotulo', n.rotulo, 'cor', n.cor, 'funcao', n.funcao,
           'wa_id', r.wa_id, 'nome', r.cliente_pedido,
           'ultima_em', r.ultima_em, 'ultima_entrada_em', r.ultima_entrada_em,
           'ultima_direcao', r.ultima_direcao)
           order by r.ultima_em desc, r.numero_id), '[]'::jsonb)
    into v_conv
    from public.carbo_wa_resumo r
    join public.carbo_wa_numeros n on n.phone_number_id = r.numero_id and n.ativo
   where public.carbo_fone_chave(r.wa_id) = v_chave;

  select exists (select 1 from public.carbo_wa_nao_contatar x
                  where x.chave = v_chave and x.removido_em is null)
    into v_nc;

  return jsonb_build_object('chave', v_chave, 'nao_contatar', coalesce(v_nc, false), 'conversas', v_conv);
end;
$$;

comment on function public.carbo_wa_conversas_do_fone(text) is
  'As conversas do mesmo telefone (DDD + 8 finais) em todos os números ativos, e se ele está em "Não contatar". Só leitura.';

revoke all on function public.carbo_wa_conversas_do_fone(text) from public, anon;
grant execute on function public.carbo_wa_conversas_do_fone(text) to authenticated, service_role;
