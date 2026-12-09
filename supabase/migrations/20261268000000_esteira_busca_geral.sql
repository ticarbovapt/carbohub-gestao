-- ═══════════════════════════════════════════════════════════════════════════
-- Esteira do On-line: a BUSCA olha TODOS os pedidos, sem o período (09/12/2026)
--
-- Queixa do dono do processo: o campo de busca da Esteira só filtrava o que já
-- estava na tela — os últimos 30 dias por padrão —, e não procurava por e-mail
-- nem pelo código da PayT. Cliente já vendido e já tratado "não aparecia", e
-- era preciso trocar o período para 12 meses para achá-lo.
--
-- `carbo_esteira_busca(p_busca, p_limite)` devolve jsonb (lista de cartões da
-- `bling2_esteira`, a MESMA linha que a tela já lê), de QUALQUER data, que
-- casam com o texto em:
--   · o cartão: cliente (sem acento), documento, telefone (chave), pedido da
--     loja, pedido do Bling, código CZ, pedido do sistema, rastreio, NF
--     (número e chave), cidade;
--   · a PLATAFORMA (`ecommerce_orders`): e-mail, nome, telefone, nº do pedido
--     na loja / carrinho da PayT e a transação da PayT — ligados ao cartão pela
--     MESMA régua da esteira (`pedido_loja = platform_order_number`, e na PayT
--     a transação dentro de `PAYT_<seller>_<transação>`).
-- ⚠️ Só venda ON-LINE (`e_online`), como a tela. Mais recentes primeiro, teto
--    declarado (padrão 300): é busca, não lista.
-- ⚠️ SECURITY DEFINER com a guarda do time interno (levanta 42501, nunca
--    devolve vazio), revogada de anon/public.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_esteira_busca(p_busca text, p_limite int default 300)
returns jsonb
language plpgsql stable security definer set search_path = public as $f$
declare
  v_t    text := public.carbo_nome_chave(p_busca);
  v_dig  text := regexp_replace(coalesce(p_busca, ''), '\D', '', 'g');
  v_fone text := case when length(regexp_replace(coalesce(p_busca, ''), '\D', '', 'g')) >= 10
                      then public.carbo_fone_chave(p_busca) end;
  v_out  jsonb;
begin
  if not coalesce(public.carbo_e_time_interno(), false) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
  if length(coalesce(v_t, '')) < 3 then
    return '[]'::jsonb;
  end if;

  with plat as (
    -- pedidos na plataforma que casam (e-mail, nome, telefone, nº, transação)
    select e.platform, e.platform_order_number, split_part(e.order_id, '-', 1) as transacao
      from ecommerce_orders e
     where position(v_t in public.carbo_nome_chave(e.cliente_email)) > 0
        or position(v_t in public.carbo_nome_chave(e.cliente_nome)) > 0
        or position(v_t in lower(coalesce(e.platform_order_number, ''))) > 0
        or position(v_t in lower(coalesce(e.order_id, ''))) > 0
        or (v_fone is not null and public.carbo_fone_chave(e.cliente_fone) = v_fone)
  ),
  cand as (
    select k.*
      from bling2_esteira k
     where (to_jsonb(k) ->> 'e_online') is distinct from 'false'
       and (
            position(v_t in public.carbo_nome_chave(k.cliente)) > 0
         or position(v_t in lower(coalesce(k.pedido_loja, ''))) > 0
         or position(v_t in lower(coalesce(k.pedido_numero, ''))) > 0
         or position(v_t in lower(coalesce(k.pedido_codigo, ''))) > 0
         or position(v_t in lower(coalesce(k.carboze_order_number, ''))) > 0
         or position(v_t in lower(coalesce(k.rastreio, ''))) > 0
         or position(v_t in lower(coalesce(k.nf_numero, ''))) > 0
         or position(v_t in lower(coalesce(k.nf_chave, ''))) > 0
         or position(v_t in public.carbo_nome_chave(k.entrega_cidade)) > 0
         or (length(v_dig) >= 6
             and position(v_dig in regexp_replace(coalesce(k.cliente_doc, ''), '\D', '', 'g')) > 0)
         or (v_fone is not null and public.carbo_fone_chave(k.cliente_fone) = v_fone)
         or exists (select 1 from plat p
                     where p.platform_order_number = k.pedido_loja
                        or (p.platform = 'payt' and left(k.pedido_loja, 5) = 'PAYT_'
                            and split_part(k.pedido_loja, '_', 3) = p.transacao))
       )
     order by k.data_pedido desc nulls last, k.bling_id desc
     limit greatest(1, least(coalesce(p_limite, 300), 1000))
  )
  select coalesce(jsonb_agg(to_jsonb(c) order by c.data_pedido desc nulls last, c.bling_id desc), '[]'::jsonb)
    into v_out
    from cand c;

  return v_out;
end $f$;

revoke all on function public.carbo_esteira_busca(text, int) from public, anon;
grant execute on function public.carbo_esteira_busca(text, int) to authenticated, service_role;

-- o mapa de segurança sabe quem usa (a Esteira mora nos três)
insert into public.carbo_seg_uso(app, nome)
values ('admin', 'carbo_esteira_busca'), ('mkt', 'carbo_esteira_busca'), ('atendimento', 'carbo_esteira_busca')
on conflict do nothing;

do $$
begin
  perform public.carbo_seg_calcular();
exception when others then
  raise warning 'segurança: recalcular o plano falhou: % (%)', sqlerrm, sqlstate;
end $$;

notify pgrst, 'reload schema';
