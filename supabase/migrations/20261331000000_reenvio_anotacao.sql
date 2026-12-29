-- 20261331 · Reenvios: a anotação do reenvio se escreve pelo quadro
--
-- Pedido do dono do processo (29/12/2026): o quadro mostra o problema ("será
-- devolvido ao remetente") mas não o PORQUÊ ("fomos nós que pedimos, o cliente
-- preferiu o reembolso"). Sem o porquê, o problema fica na tela e ninguém sabe
-- se alguém já olhou. A coluna `observacao` já existia (vinha só da tratativa
-- "Reenviado"); aqui ela ganha a função que a tela chama.
--
-- Só grava texto: não move card, não muda coluna, não avisa cliente.
--
-- ⚠️ Nasceu como 20261329 e colidiu com outra migração de mesmo número, mergeada
-- minutos antes por outra sessão: o banco registrou a dela e recusou esta
-- ("schema_migrations_pkey"). Renumerada; a função foi criada à mão no mesmo dia
-- com este mesmo texto, e `create or replace` a deixa igual.

create or replace function public.carbo_reenvio_anotar(p_id uuid, p_texto text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.carbo_reenvio_exige_time();
  if length(coalesce(p_texto, '')) > 2000 then
    raise exception 'A anotação passa de 2.000 caracteres.';
  end if;
  update public.carbo_reenvios
     set observacao = nullif(btrim(coalesce(p_texto, '')), ''),
         atualizado_em = now()
   where id = p_id;
  if not found then raise exception 'Reenvio não encontrado.'; end if;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.carbo_reenvio_anotar(uuid, text) from anon, public;
grant execute on function public.carbo_reenvio_anotar(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
