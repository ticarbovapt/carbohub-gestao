-- ─────────────────────────────────────────────────────────────────────────────
-- PayT: nome, e-mail e telefone de quem comprou em `ecommerce_orders` (09/12/2026)
--
-- Queixa do dono do processo: a coluna "Pago" da Esteira do On-line mostrava
-- só "Pedido BYYWMA2" — sem o cliente. O parser da PayT (`_shared/paytPedido.ts`)
-- nunca gravou `cliente_nome`/`cliente_email`/`cliente_fone`, embora o postback
-- traga `customer` inteiro. O mesmo buraco fazia a busca da Esteira
-- (`carbo_esteira_busca`, 20261268) não achar cliente da PayT pelo e-mail.
--
-- Daqui para frente o parser grava os três. Esta migração preenche o PASSADO a
-- partir do `raw` que cada linha já guarda (o corpo do postback).
--
-- ⚠️ A MESMA leitura do `clienteDaPayt`: `fake_email = true` é e-mail inventado
--    pela PayT ⇒ fica nulo. Mudou lá, mude aqui.
-- ⚠️ Só PREENCHE o que está nulo/vazio — nunca sobrescreve.
-- ⚠️ `status` não muda: o aviso de venda (`trg_ecommerce_sale_notify`) só age
--    na TRANSIÇÃO para venda, então este update não toca som nem sininho.
-- ─────────────────────────────────────────────────────────────────────────────

update public.ecommerce_orders o
   set cliente_nome  = coalesce(nullif(btrim(o.cliente_nome), ''),
                                nullif(btrim(o.raw -> 'customer' ->> 'name'), '')),
       cliente_email = coalesce(nullif(btrim(o.cliente_email), ''),
                                case when (o.raw -> 'customer' ->> 'fake_email') = 'true' then null
                                     else nullif(btrim(o.raw -> 'customer' ->> 'email'), '') end),
       cliente_fone  = coalesce(nullif(btrim(o.cliente_fone), ''),
                                nullif(btrim(o.raw -> 'customer' ->> 'phone'), ''))
 where o.platform = 'payt'
   and jsonb_typeof(o.raw -> 'customer') = 'object'
   and (   (nullif(btrim(o.cliente_nome), '') is null
            and nullif(btrim(o.raw -> 'customer' ->> 'name'), '') is not null)
        or (nullif(btrim(o.cliente_email), '') is null
            and (o.raw -> 'customer' ->> 'fake_email') is distinct from 'true'
            and nullif(btrim(o.raw -> 'customer' ->> 'email'), '') is not null)
        or (nullif(btrim(o.cliente_fone), '') is null
            and nullif(btrim(o.raw -> 'customer' ->> 'phone'), '') is not null));
