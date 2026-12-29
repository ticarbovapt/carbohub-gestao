-- ═══════════════════════════════════════════════════════════════════════════
-- WhatsApp: "recebemos o seu pagamento", na hora em que o cliente PAGA
-- (29/12/2026)
--
-- Pedido do dono do processo: quem está na coluna "Pago" da Esteira não recebe
-- nada. O primeiro aviso (`confirmado`, "recebemos seu pedido CZ… em separação")
-- só sai quando o pedido chega ATENDIDO ao Bling — na PayT isso leva até 8
-- horas — e ainda espera o número CZ. O cliente paga e fica horas no escuro,
-- com medo de ter caído em golpe.
--
-- O desenho reaproveita o disparo que o `whatsapp-meta` JÁ sabe mandar
-- (`carbo_msg_disparo` → `carbo_msg_disparo_fila`, 20261194): aqui só nasce
--   · a etapa `pagamento` (um modelo PRÓPRIO, sem o número CZ);
--   · o robô que põe na lista cada compra paga da LOJA PRÓPRIA (PayT e
--     Nuvemshop), uma linha por COMPRA (na PayT, o carrinho: venda + upsell =
--     uma mensagem).
-- Nenhuma edge function muda. Nada da `carbo_msg_fila` nem da Esteira muda.
--
-- ⚠️ NASCE DESLIGADO, e ligar não manda nada para trás:
--   · o robô só trabalha com o modelo LIGADO e APROVADO na Meta;
--   · ao LIGAR (pela tela ou por SQL), o marco zero vira AGORA (gatilho): só
--     recebe quem pagar dali em diante;
--   · e só compra das últimas 12 horas (a régua do aviso de venda).
-- ⚠️ A chave em `carbo_msg_envios` é (bling_id, etapa). O `bling_id` daqui é
-- SINTÉTICO (hash negativo da compra, 52 bits, como o carrinho da PayT): a
-- etapa `pagamento` é exclusiva, então não colide com card nenhum.
-- ⚠️ Mercado Livre, Amazon e Shopee ficam de fora: a plataforma fala com o
-- comprador e não entrega o telefone.
-- ⚠️ É aviso de SERVIÇO (sai pelo número dos avisos, não respeita "não
-- contatar", sem janela de horário): o cliente acabou de pagar.
--
-- Volta: update carbo_msg_templates set ativo = false where etapa = 'pagamento';
--        select cron.unschedule('carbo-pagamento-aviso-1min');
-- ═══════════════════════════════════════════════════════════════════════════

-- ── A etapa nova no CHECK (refeito a partir do BANCO, molde da 20261194) ────
do $$
declare
  v_lista text;
  r record;
begin
  select string_agg(quote_literal(e), ', ' order by e) into v_lista from (
    select etapa as e from public.carbo_msg_templates
    union
    select unnest(array['confirmado','nf_emitida','etiqueta','em_transito','saiu_entrega','entregue',
                        'recompra','carrinho_1','carrinho_2','carrinho_3','aviso_atraso','pagamento'])
    union
    select 'recompra_' || f || '_d' || d from unnest(array['sache','frasco']) f, generate_series(1, 7) d
  ) s;

  for r in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.carbo_msg_templates'::regclass and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ~ 'etapa'
       and pg_get_constraintdef(con.oid) ~ 'carrinho_1'
  loop
    execute format('alter table public.carbo_msg_templates drop constraint %I', r.conname);
  end loop;
  execute 'alter table public.carbo_msg_templates add constraint carbo_msg_templates_etapa_check check (etapa in ('
          || v_lista || '))';
end $$;


-- ── O modelo (DESLIGADO; `texto` é o espelho do que será aprovado na Meta) ──
-- Variáveis POSICIONAIS ({{1}}, {{2}}): é o formato da tela de modelos.
-- {{1}} sem nome vira "tudo bem" ("Olá, tudo bem!"); {{2}} sempre vem (o robô
-- grava "CarboZé" quando a loja não mandou o nome do produto).
insert into public.carbo_msg_templates
  (etapa, ativo, titulo, texto, atraso_min, canal_envio, meta_template_nome, meta_idioma,
   meta_variaveis, meta_status, meta_botao_url_de, numero_id)
values (
  'pagamento', false, 'Pagamento confirmado',
  $t$Olá, {{1}}! Aqui é do CarboZé. ✅

Recebemos o seu pagamento e o seu pedido está confirmado: {{2}}.

Agora ele segue para faturamento e separação. Assim que a nota fiscal for emitida, avisamos por aqui, e depois enviamos o código de rastreio.

Qualquer dúvida, é só responder esta mensagem.$t$,
  0, 'meta', 'pagamento_confirmado', 'pt_BR',
  '[{"nome": "1", "de": "primeiro_nome", "fallback": "tudo bem"},
    {"nome": "2", "de": "produto", "fallback": "CarboZé"}]'::jsonb,
  'PENDING', null, '1255756280958635'
)
on conflict (etapa) do nothing;


-- ── Marco zero: só quem pagar DEPOIS de ligar ───────────────────────────────
create table if not exists public.carbo_pagamento_aviso_config (
  id           boolean primary key default true check (id),
  inicio_em    timestamptz not null default now(),
  janela_horas int not null default 12 check (janela_horas between 1 and 72)
);
insert into public.carbo_pagamento_aviso_config (id) values (true) on conflict do nothing;
alter table public.carbo_pagamento_aviso_config enable row level security;
revoke all on public.carbo_pagamento_aviso_config from anon, public, authenticated;
grant all on public.carbo_pagamento_aviso_config to service_role;

comment on table public.carbo_pagamento_aviso_config is
  'Aviso de pagamento confirmado: `inicio_em` é o marco zero (anda sozinho para AGORA quando o modelo `pagamento` é ligado) e `janela_horas` é até quantas horas depois da compra o aviso ainda sai. Ver 20261341.';

-- Ligou o modelo (tela Mensagens ao cliente ou SQL) ⇒ o marco zero vira AGORA.
create or replace function public.carbo_pagamento_aviso_marco()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.etapa = 'pagamento' and new.ativo and not coalesce(old.ativo, false) then
    update public.carbo_pagamento_aviso_config set inicio_em = now() where id;
  end if;
  return new;
end $$;
revoke execute on function public.carbo_pagamento_aviso_marco() from anon, public, authenticated;

drop trigger if exists trg_pagamento_aviso_marco on public.carbo_msg_templates;
create trigger trg_pagamento_aviso_marco
  after update of ativo on public.carbo_msg_templates
  for each row execute function public.carbo_pagamento_aviso_marco();


-- ── Índice por data do pedido, se ainda não houver um ───────────────────────
do $$
begin
  if not exists (
    select 1 from pg_index i
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
     where i.indrelid = 'public.ecommerce_orders'::regclass and a.attname = 'ordered_at') then
    create index ecommerce_orders_ordered_at_idx on public.ecommerce_orders (ordered_at);
  end if;
end $$;


-- ── As compras pagas da loja própria desde um instante, uma linha por COMPRA ──
-- PayT: a compra é o CARRINHO (venda + upsell + bump). Nuvemshop: o pedido.
create or replace function public.carbo_pagamento_aviso_compras(p_desde timestamptz)
returns table (chave text, bling_id bigint, fone text, nome text, produto text)
language sql stable security definer set search_path = public as $$
  select c.platform || ':' || c.compra,
         -(hashtextextended('pagamento:' || c.platform || ':' || c.compra, 0) & 4503599627370495) - 1,
         c.fone, c.nome, coalesce(nullif(c.produto, ''), 'CarboZé')
    from (
      select l.platform, l.compra,
             (array_agg(l.cliente_nome order by l.ordered_at)
                filter (where nullif(btrim(l.cliente_nome), '') is not null))[1] as nome,
             (array_agg(l.cliente_fone order by l.ordered_at)
                filter (where nullif(btrim(l.cliente_fone), '') is not null))[1] as fone,
             string_agg(distinct public.carbo_nome_curto(l.product_name), ' + ') as produto
        from (
          select e.platform,
                 case when e.platform = 'payt' then nullif(btrim(e.platform_order_number), '')
                      else public.ecommerce_pedido_raiz(e.platform, e.order_id) end as compra,
                 e.cliente_nome, e.cliente_fone, e.product_name, e.ordered_at
            from public.ecommerce_orders e
           where e.platform in ('payt', 'nuvemshop')
             and e.ordered_at >= p_desde
             and public.ecommerce_status_e_venda(e.status)
        ) l
       where l.compra is not null
       group by l.platform, l.compra
    ) c;
$$;
revoke execute on function public.carbo_pagamento_aviso_compras(timestamptz) from anon, public, authenticated;
grant execute on function public.carbo_pagamento_aviso_compras(timestamptz) to service_role;


-- ── O robô: cada compra paga entra na lista UMA vez ─────────────────────────
-- `p_ensaio` (padrão TRUE): só conta quem entraria. FALSE: grava.
create or replace function public.carbo_pagamento_aviso_enfileirar(p_ensaio boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ini    timestamptz;
  v_horas  int;
  v_pronto boolean;
  v_desde  timestamptz;
  v_cand   int := 0;
  v_sem    int := 0;
  v_novos  int := 0;
begin
  select exists (select 1 from public.carbo_msg_templates t
                  where t.etapa = 'pagamento' and t.ativo and t.canal_envio = 'meta'
                    and t.meta_status = 'APPROVED' and t.meta_template_nome is not null)
    into v_pronto;
  -- Desligado ou sem aprovação: de verdade não faz nada (nem lê os pedidos).
  if not v_pronto and not p_ensaio then
    return jsonb_build_object('ensaio', false, 'pronto', false, 'novos', 0);
  end if;

  select c.inicio_em, c.janela_horas into v_ini, v_horas
    from public.carbo_pagamento_aviso_config c where c.id;
  if v_ini is null then
    return jsonb_build_object('ensaio', p_ensaio, 'pronto', v_pronto, 'novos', 0, 'motivo', 'sem marco zero');
  end if;
  -- Ligado: do marco zero em diante, no máximo a janela. No ensaio com o
  -- modelo desligado, a janela inteira ("quantas compras por N horas").
  v_desde := case when v_pronto then greatest(v_ini, now() - make_interval(hours => v_horas))
                  else now() - make_interval(hours => v_horas) end;

  if p_ensaio then
    select count(*), count(*) filter (where p.fone is null),
           count(*) filter (where p.fone is not null and not exists (
             select 1 from public.carbo_msg_disparo d where d.etapa = 'pagamento' and d.bling_id = p.bling_id))
      into v_cand, v_sem, v_novos
      from public.carbo_pagamento_aviso_compras(v_desde) p;
    return jsonb_build_object('ensaio', true, 'pronto', v_pronto, 'marco_zero', v_ini, 'janela_horas', v_horas,
                              'desde', v_desde, 'compras', v_cand, 'sem_telefone', v_sem, 'entrariam', v_novos);
  end if;

  insert into public.carbo_msg_disparo (etapa, bling_id, telefone, nome, dados, observacao)
  select 'pagamento', p.bling_id, p.fone, p.nome, jsonb_build_object('produto', left(p.produto, 200)), p.chave
    from public.carbo_pagamento_aviso_compras(v_desde) p
   where p.fone is not null
  on conflict (etapa, bling_id) do nothing;
  get diagnostics v_novos = row_count;

  return jsonb_build_object('ensaio', false, 'pronto', true, 'novos', v_novos);
end $$;

revoke execute on function public.carbo_pagamento_aviso_enfileirar(boolean) from anon, public, authenticated;
grant execute on function public.carbo_pagamento_aviso_enfileirar(boolean) to service_role;

comment on function public.carbo_pagamento_aviso_enfileirar(boolean) is
  'Cron 1 min. Põe em carbo_msg_disparo (etapa pagamento) cada compra paga de PayT/Nuvemshop, uma por compra, só com o modelo ligado e aprovado e só depois do marco zero. p_ensaio (padrão true) só conta. Ver 20261341.';

-- ── O agendamento (SQL puro, a cada minuto; não faz nada com o modelo desligado) ──
do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'carbo-pagamento-aviso-1min';
    perform cron.schedule('carbo-pagamento-aviso-1min', '* * * * *',
                          $j$select public.carbo_pagamento_aviso_enfileirar(false)$j$);
  end if;
end $c$;
