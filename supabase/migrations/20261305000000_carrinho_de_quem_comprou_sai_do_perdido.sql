-- ═══════════════════════════════════════════════════════════════════════════
-- Carrinho de quem COMPROU depois sai do "Perdido" (22/12/2026)
--
-- Medido no mesmo dia: de 1.838 pessoas com carrinho em aberto, 271 já tinham
-- comprado depois. A view só reconhece a compra da NUVEMSHOP pelo e-mail, e o
-- passo 3 do sync da PayT só olha compra da PayT — quem abandonou e comprou na
-- Nuvemshop com outro e-mail (ou sem e-mail no carrinho) ficava em "Perdido",
-- e seguia elegível às mensagens de carrinho.
--
-- `carbo_carrinho_marcar_compras()` preenche `completado_em` do carrinho cujo
-- dono comprou na LOJA PRÓPRIA (Nuvemshop ou PayT) depois do abandono, pelo
-- telefone (`carbo_fone_chave`) ou pelo e-mail. É o MESMO campo e o MESMO
-- critério frouxo do passo 3 (qualquer status que não seja cancelado): a view
-- `carbo_carrinho_pipeline` não é tocada, e ela já põe `completado_em` em
-- "Recuperado" antes de qualquer coisa — a Esteira e a fila mudam juntas.
-- Errar aqui é PARAR de perseguir quem comprou: o lado barato.
--
-- ⚠️ Cada cruzamento por IGUALDADE (telefone, e-mail), nunca `OR` num join.
-- ⚠️ `trg_carrinho_nao_descompleta` (20261053) impede o sync de apagar a marca.
-- Cron `carbo-carrinho-marcar-compras-5min` (2-59/5), SQL puro.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_carrinho_marcar_compras()
returns integer
language plpgsql security definer
set search_path = public
as $$
declare v_n integer;
begin
  with abertos as materialized (
    select c.checkout_id, c.abandonado_em,
           case when public.carbo_fone_chave(c.telefone) ~ '^[1-9][0-9]{9}$'
                then public.carbo_fone_chave(c.telefone) end as k,
           nullif(lower(btrim(c.email)), '') as email
      from public.nuvemshop_carrinhos c
     where c.completado_em is null
  ),
  compras as materialized (
    select public.carbo_fone_chave(o.cliente_fone) as k,
           nullif(lower(btrim(o.cliente_email)), '') as email, o.ordered_at as em
      from public.ecommerce_orders o
     where o.platform in ('nuvemshop', 'payt')
       and o.status <> 'cancelled'
       and o.ordered_at >= (select min(a.abandonado_em) from abertos a)
  ),
  pk as (
    select a.checkout_id, min(p.em) as em
      from abertos a join compras p on p.k = a.k and p.em >= a.abandonado_em
     group by a.checkout_id
  ),
  pe as (
    select a.checkout_id, min(p.em) as em
      from abertos a join compras p on p.email = a.email and p.em >= a.abandonado_em
     group by a.checkout_id
  ),
  achados as (
    select a.checkout_id, least(pk.em, pe.em) as quando
      from abertos a
      left join pk on pk.checkout_id = a.checkout_id
      left join pe on pe.checkout_id = a.checkout_id
     where least(pk.em, pe.em) is not null
  )
  update public.nuvemshop_carrinhos c
     set completado_em = x.quando, atualizado_em = now()
    from achados x
   where c.checkout_id = x.checkout_id and c.completado_em is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.carbo_carrinho_marcar_compras() from public, anon, authenticated;
grant execute on function public.carbo_carrinho_marcar_compras() to service_role;

-- A primeira rodada (o histórico) e o agendamento. ⚠️ Não aborta a migração.
do $$
declare v_n integer; j bigint;
begin
  v_n := public.carbo_carrinho_marcar_compras();
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261305', 'carrinhos de quem comprou', true, format('%s carrinho(s) marcados como recuperados', v_n));
  for j in select jobid from cron.job where jobname = 'carbo-carrinho-marcar-compras-5min' loop
    perform cron.unschedule(j);
  end loop;
  perform cron.schedule('carbo-carrinho-marcar-compras-5min', '2-59/5 * * * *',
                        'select public.carbo_carrinho_marcar_compras();');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261305', 'carrinhos de quem comprou', false, sqlerrm);
end $$;
