-- 20261332 · Pós-venda: "o cliente escolheu" num clique, a partir da conversa
--
-- Etapa 4 do documento de 28/12/2026 (seção 3): na conversa, o atendente diz o
-- que o cliente escolheu (novo envio ou reembolso) e o motivo, e o sistema abre
-- o caso JÁ no passo certo ou avança o caso aberto até ele. Novo envio cai no
-- quadro de Reenvios sozinho (gatilho `trg_reenvio_do_caso`, 20261327);
-- reembolso para no passo de pedir ao Financeiro, onde o atendente informa o
-- valor (20261175). Nada aqui paga, compra etiqueta ou avisa cliente.
--
-- ⚠️ O banco continua sem conhecer a árvore do roteiro: quem diz o tipo e o
-- passo de destino é o código (`apps/atendimento/src/lib/posvendaEscolha.ts`,
-- com teste). Aqui só se confere a FAMÍLIA do passo: novo envio tem de ser um
-- passo de envio (`carbo_reenvio_passo_de_envio`) e reembolso, o passo de pedir.
--
-- ⚠️ Usa as funções de sempre (`_caso_abrir`, `_caso_responder`, `_caso_anotar`):
-- as travas delas valem aqui (um caso aberto por pedido; caso com reembolso no
-- Financeiro não anda; passo respondido por outra pessoa recusa).

create or replace function public.carbo_posvenda_cliente_escolheu(
  p_bling_id bigint,
  p_tipo     text,
  p_passo    text,
  p_escolha  text,
  p_endereco text default null
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c       public.carbo_posvenda_casos;
  v_id    uuid;
  v_como  text;
  v_end   text := nullif(btrim(coalesce(p_endereco, '')), '');
  v_nota  text;
begin
  if auth.uid() is null or not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if p_escolha is null or p_escolha not in ('reenvio', 'reembolso') then
    raise exception 'Escolha inválida' using errcode = '22023';
  end if;
  if p_escolha = 'reenvio' and not public.carbo_reenvio_passo_de_envio(p_passo) then
    raise exception 'O passo "%" não é um passo de envio', p_passo using errcode = '22023';
  end if;
  if p_escolha = 'reembolso' and coalesce(p_passo, '') !~ '^reembolso_(integral|parcial)$' then
    raise exception 'O passo "%" não é o de pedir o reembolso', p_passo using errcode = '22023';
  end if;
  if length(coalesce(v_end, '')) > 500 then
    raise exception 'O endereço passa de 500 caracteres.' using errcode = '22023';
  end if;

  v_nota := case p_escolha when 'reenvio' then 'Cliente escolheu novo envio' else 'Cliente escolheu reembolso' end
            || coalesce('. Endereço novo: ' || v_end, '');

  select * into c from public.carbo_posvenda_casos
   where bling_id = p_bling_id and status = 'aberto' for update;

  if not found then
    v_id := public.carbo_posvenda_caso_abrir(p_bling_id, p_tipo, p_passo);
    perform public.carbo_posvenda_caso_anotar(v_id, v_nota);
    v_como := 'abriu';
  elsif c.tipo = p_tipo and c.passo = p_passo then
    v_id := c.id;
    if v_end is not null then perform public.carbo_posvenda_caso_anotar(v_id, v_nota); end if;
    v_como := 'ja_estava';
  else
    perform public.carbo_posvenda_caso_responder(
      p_caso    => c.id,
      p_passo   => c.passo,
      p_opcao   => 'cliente_escolheu',
      p_proximo => p_passo,
      p_tipo    => case when c.tipo <> p_tipo then p_tipo end,
      p_nota    => v_nota,
      p_campos  => jsonb_strip_nulls(jsonb_build_object('escolha', p_escolha, 'endereco_novo', v_end)));
    v_id := c.id;
    v_como := 'avancou';
  end if;

  -- O endereço novo vai para o card do reenvio: é ali que quem compra a
  -- etiqueta olha. Falha aqui nunca desfaz o caso.
  if p_escolha = 'reenvio' and v_end is not null then
    begin
      update public.carbo_reenvios r
         set observacao = left(concat_ws(E'\n', nullif(r.observacao, ''), 'Endereço novo: ' || v_end), 2000),
             atualizado_em = now()
       where r.caso_id = v_id and position(v_end in coalesce(r.observacao, '')) = 0;
    exception when others then
      raise warning 'carbo_posvenda_cliente_escolheu (endereço no reenvio): %', sqlerrm;
    end;
  end if;

  return jsonb_build_object('caso', v_id, 'como', v_como);
end $$;

revoke execute on function public.carbo_posvenda_cliente_escolheu(bigint, text, text, text, text) from anon, public;
grant execute on function public.carbo_posvenda_cliente_escolheu(bigint, text, text, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
