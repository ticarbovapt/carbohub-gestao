-- ═══════════════════════════════════════════════════════════════════════════
-- Esteira · coluna "Pago": o pedido que o Bling JÁ tem sai dela (29/12/2026)
--
-- Queixa do dono do processo: pedidos da PayT há 170 a 246 horas no "Pago", já
-- com nota fiscal no Bling. A coluna (`ecommerce_aguardando_bling`) só solta o
-- pedido quando acha no Bling 2 o `numero_loja = PAYT_<seller>_<transação>` com
-- uma transação que chegou a `ecommerce_orders`. Quando o pedido entra no Bling
-- por outro caminho (transação que não chegou aqui, pedido criado à mão, código
-- só no "número do pedido de compra"), a coluna nunca o solta.
--
-- O que muda — SEM tocar a view (ela continua sendo a régua da coluna):
--   carbo_pago_candidatos(min)   para cada pedido parado no Pago, o que o Bling tem dele
--   carbo_pago_resolvido         quem saiu do Pago, por quê, e qual pedido do Bling
--   carbo_pago_destravar(ensaio) cron de 5 min: tira do Pago o que tem PROVA
--   carbo_pago_situacao()        a tela: quem saiu + o que o Bling tem de cada parado
--   carbo_pago_resolver / _reabrir   o botão do card
--
-- PROVA, da mais forte para a mais fraca:
--   transacao       o código de uma transação da compra está no `numero_loja` do Bling
--                   (transações de `ecommerce_orders`, do `upsell_from` E de `payt_eventos`
--                   do mesmo carrinho — a que não virou linha nossa também vale)
--   numero_compra   o código está no "número do pedido de compra" do Bling
--   documento_valor mesmo CPF/CNPJ, mesmo valor, pedido do Bling na data da compra ou depois
--   documento       mesmo CPF/CNPJ, valor diferente (só aparece no card; nunca solta sozinho)
--
-- ⚠️ Só sai sozinho quando o pedido do Bling está ATENDIDO ou CANCELADO (9/12) e
--    aparece na Esteira (ou está cancelado): sair do Pago sem estar em outra
--    coluna esconderia a venda. O resto aparece no card, com o botão.
-- ⚠️ `documento_valor` só solta com par ÚNICO dos dois lados e quando o pedido do
--    Bling não pertence a OUTRA compra conhecida do mesmo cliente (a transação do
--    `numero_loja` dele é de outro carrinho nosso). Liga/desliga:
--    `carbo_pago_config.por_documento`.
-- ⚠️ Nada aqui manda mensagem nem move card: só a coluna "Pago" muda.
--
-- Volta: select cron.unschedule('carbo-pago-destravar-5min');
--        delete from public.carbo_pago_resolvido where como <> 'manual';
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_pago_resolvido (
  platform     text not null,
  pedido_loja  text not null,
  como         text not null check (como in ('transacao', 'numero_compra', 'documento_valor', 'manual')),
  conta        smallint,
  bling_id     bigint,
  bling_numero text,
  nf_numero    text,
  motivo       text,
  por          uuid,
  em           timestamptz not null default now(),
  primary key (platform, pedido_loja)
);
alter table public.carbo_pago_resolvido enable row level security;
revoke all on public.carbo_pago_resolvido from anon, public, authenticated;
grant all on public.carbo_pago_resolvido to service_role;

create table if not exists public.carbo_pago_config (
  id            boolean primary key default true check (id),
  por_documento boolean not null default true,
  espera_min    int not null default 30 check (espera_min between 0 and 1440)
);
insert into public.carbo_pago_config (id) values (true) on conflict do nothing;
alter table public.carbo_pago_config enable row level security;
revoke all on public.carbo_pago_config from anon, public, authenticated;
grant all on public.carbo_pago_config to service_role;

comment on table public.carbo_pago_resolvido is
  'Pedido que saiu da coluna Pago da Esteira porque o Bling já o tem (prova em `como`) ou porque alguém o tirou à mão. A tela esconde o card; a view ecommerce_aguardando_bling não muda. Ver 20261343.';


-- ── O que o Bling tem de cada pedido parado no Pago ─────────────────────────
create or replace function public.carbo_pago_candidatos(p_min int default 120)
returns table (
  platform text, pedido_loja text, cliente text, total numeric, ordered_at timestamptz, minutos bigint,
  prova text, conta smallint, bling_id bigint, numero text, numero_loja text,
  situacao_id bigint, situacao text, total_bling numeric, data_bling text, valor_igual boolean,
  nf_numero text, nf_situacao text, na_esteira boolean, etapa text, de_outra_compra boolean
)
language sql stable security definer set search_path = public as $$
  with pago as materialized (
    select a.platform, a.pedido_loja, a.cliente, a.total, a.ordered_at, a.minutos_parado
      from public.ecommerce_aguardando_bling a
     where a.minutos_parado >= greatest(coalesce(p_min, 0), 0)
  ), linhas as materialized (
    select p.platform, p.pedido_loja, e.order_id, e.raw
      from pago p
      join public.ecommerce_orders e
        on e.platform = p.platform and e.platform_order_number = p.pedido_loja
  ), chaves as materialized (
    select distinct s.platform, s.pedido_loja, s.k
      from (
        select p.platform, p.pedido_loja, p.pedido_loja as k from pago p
        union all
        select l.platform, l.pedido_loja, split_part(l.order_id, '-', 1) from linhas l where l.platform = 'payt'
        union all
        select l.platform, l.pedido_loja, nullif(btrim(l.raw -> 'transaction' ->> 'upsell_from'), '')
          from linhas l where l.platform = 'payt'
        union all
        select p.platform, p.pedido_loja, ev.transaction_id
          from pago p
          join public.payt_eventos ev on ev.cart_id = p.pedido_loja
         where p.platform = 'payt' and ev.transaction_id is not null
      ) s
     where s.k is not null and btrim(s.k) not in ('', '0')
  ), docs as materialized (
    select l.platform, l.pedido_loja,
           max(regexp_replace(coalesce(l.raw -> 'customer' ->> 'doc', ''), '\D', '', 'g')) as doc
      from linhas l
     group by 1, 2
  ), b2 as materialized (
    select bo.bling_id, bo.numero, bo.numero_loja, bo.situacao_id, bo.situacao_valor,
           bo.total, bo.total_produtos, bo.data,
           case when bo.numero_loja like 'PAYT!_%' escape '!' then split_part(bo.numero_loja, '_', 3) end as tr,
           nullif(btrim(bo.raw_detalhe ->> 'numeroPedidoCompra'), '') as compra,
           regexp_replace(coalesce(bo.raw_detalhe -> 'contato' ->> 'numeroDocumento', ''), '\D', '', 'g') as doc,
           bo.nf_bling_id
      from public.bling2_orders bo
     where bo.data >= to_char(now() - interval '75 days', 'YYYY-MM-DD')
  ), achados as (
    select c.platform, c.pedido_loja, 1 as peso, 'transacao'::text as prova, b.bling_id
      from chaves c join b2 b on b.tr = c.k
    union all
    select c.platform, c.pedido_loja, 1, 'transacao', b.bling_id
      from chaves c join b2 b on b.numero_loja = c.k
    union all
    select c.platform, c.pedido_loja, 2, 'numero_compra', b.bling_id
      from chaves c join b2 b on b.compra = c.k
     where length(c.k) >= 6
    union all
    select d.platform, d.pedido_loja,
           case when abs(b.total - p.total) <= 0.05 or abs(coalesce(b.total_produtos, -1) - p.total) <= 0.05 then 3 else 4 end,
           case when abs(b.total - p.total) <= 0.05 or abs(coalesce(b.total_produtos, -1) - p.total) <= 0.05
                then 'documento_valor' else 'documento' end,
           b.bling_id
      from docs d
      join pago p on p.platform = d.platform and p.pedido_loja = d.pedido_loja
      join b2 b on b.doc = d.doc
     where length(d.doc) >= 11
       and b.data >= to_char((p.ordered_at at time zone 'America/Sao_Paulo')::date - 1, 'YYYY-MM-DD')
  ), melhor as (
    select distinct on (a.platform, a.pedido_loja, a.bling_id) a.platform, a.pedido_loja, a.bling_id, a.prova, a.peso
      from achados a
     order by a.platform, a.pedido_loja, a.bling_id, a.peso
  )
  select p.platform, p.pedido_loja, p.cliente, p.total, p.ordered_at, p.minutos_parado,
         m.prova, 2::smallint, b.bling_id, b.numero, b.numero_loja,
         b.situacao_id, b.situacao_valor, b.total, b.data,
         (abs(b.total - p.total) <= 0.05 or abs(coalesce(b.total_produtos, -1) - p.total) <= 0.05),
         n.numero, n.situacao,
         (k.bling_id is not null), k.etapa,
         -- o pedido do Bling é de OUTRA compra que conhecemos (outro carrinho da PayT)
         (b.tr is not null and exists (
            select 1 from public.ecommerce_orders e2
             where e2.platform = 'payt'
               and split_part(e2.order_id, '-', 1) = b.tr
               and e2.platform_order_number is distinct from p.pedido_loja))
    from melhor m
    join pago p on p.platform = m.platform and p.pedido_loja = m.pedido_loja
    join b2 b on b.bling_id = m.bling_id
    left join public.bling2_nfe n on n.bling_id = b.nf_bling_id and coalesce(b.nf_bling_id, 0) <> 0
    left join public.carbo_esteira_cards k on k.bling_id = b.bling_id
  union all
  -- Bling 1 (matriz): só por código. Cada igualdade num ramo (nunca OR no join).
  select p.platform, p.pedido_loja, p.cliente, p.total, p.ordered_at, p.minutos_parado,
         'transacao', 1::smallint, b1.bling_id, b1.numero, b1.numero_loja,
         b1.situacao_id, b1.situacao_valor, b1.total, b1.data,
         abs(coalesce(b1.total, -1) - p.total) <= 0.05,
         null::text, null::text,
         (k.bling_id is not null), k.etapa, false
    from (
      select c.platform, c.pedido_loja, x.bling_id
        from chaves c join public.bling_orders x on x.numero_loja = c.k
      union
      select c.platform, c.pedido_loja, x.bling_id
        from chaves c
        join public.bling_orders x
          on split_part(x.numero_loja, '_', 3) = c.k
       where x.numero_loja like 'PAYT!_%' escape '!'
    ) a1
    join pago p on p.platform = a1.platform and p.pedido_loja = a1.pedido_loja
    join public.bling_orders b1 on b1.bling_id = a1.bling_id
    left join public.carbo_esteira_cards k on k.bling_id = -b1.bling_id;
$$;
revoke execute on function public.carbo_pago_candidatos(int) from anon, public, authenticated;
grant execute on function public.carbo_pago_candidatos(int) to service_role;


-- ── O robô: tira do Pago o que tem prova ────────────────────────────────────
create or replace function public.carbo_pago_destravar(p_ensaio boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_doc    boolean;
  v_espera int;
  v_n      int := 0;
  v_lista  jsonb;
begin
  select c.por_documento, c.espera_min into v_doc, v_espera from public.carbo_pago_config c where c.id;
  v_doc := coalesce(v_doc, true);
  v_espera := coalesce(v_espera, 30);

  create temporary table if not exists _pago_sai (
    platform text, pedido_loja text, cliente text, minutos bigint, prova text, conta smallint,
    bling_id bigint, numero text, nf_numero text, situacao text
  ) on commit drop;
  truncate _pago_sai;

  insert into _pago_sai
  with c as (
    select * from public.carbo_pago_candidatos(v_espera) x
     where x.situacao_id in (9, 12)
       and (x.na_esteira or x.situacao_id = 12)
  ), forte as (
    select distinct on (c.platform, c.pedido_loja) c.*
      from c
     where c.prova in ('transacao', 'numero_compra')
     order by c.platform, c.pedido_loja, (c.prova = 'transacao') desc, c.data_bling desc
  ), doc as (
    -- mesmo documento e mesmo valor: só com par ÚNICO dos dois lados, e o pedido
    -- do Bling não pode ser de outra compra conhecida nem já ter tirado outro do Pago
    select c.*
      from c
     where v_doc
       and c.prova = 'documento_valor'
       and not c.de_outra_compra
       and not exists (select 1 from forte f where f.platform = c.platform and f.pedido_loja = c.pedido_loja)
       and (select count(*) from c c2 where c2.platform = c.platform and c2.pedido_loja = c.pedido_loja
                                        and c2.prova = 'documento_valor' and not c2.de_outra_compra) = 1
       and (select count(*) from c c3 where c3.bling_id = c.bling_id and c3.conta = c.conta) = 1
       and not exists (select 1 from public.carbo_pago_resolvido r
                        where r.bling_id = c.bling_id and r.conta = c.conta)
  )
  select s.platform, s.pedido_loja, s.cliente, s.minutos, s.prova, s.conta, s.bling_id, s.numero, s.nf_numero, s.situacao
    from (select * from forte union all select * from doc) s
   where not exists (select 1 from public.carbo_pago_resolvido r
                      where r.platform = s.platform and r.pedido_loja = s.pedido_loja);

  select count(*),
         coalesce(jsonb_agg(jsonb_build_object(
           'pedido', s.pedido_loja, 'cliente', s.cliente, 'horas', s.minutos / 60, 'prova', s.prova,
           'bling', s.numero, 'nf', s.nf_numero, 'situacao', s.situacao) order by s.minutos desc), '[]'::jsonb)
    into v_n, v_lista
    from _pago_sai s;

  if not p_ensaio and v_n > 0 then
    insert into public.carbo_pago_resolvido (platform, pedido_loja, como, conta, bling_id, bling_numero, nf_numero, motivo)
    select s.platform, s.pedido_loja, s.prova, s.conta, s.bling_id, s.numero, s.nf_numero,
           'no Bling ' || s.conta || ': pedido ' || coalesce(s.numero, '?') || coalesce(' · NF ' || s.nf_numero, '')
      from _pago_sai s
    on conflict (platform, pedido_loja) do nothing;
  end if;

  return jsonb_build_object('ensaio', p_ensaio, 'por_documento', v_doc, 'saem', v_n, 'lista', v_lista);
end $$;
revoke execute on function public.carbo_pago_destravar(boolean) from anon, public, authenticated;
grant execute on function public.carbo_pago_destravar(boolean) to service_role;


-- ── A tela ──────────────────────────────────────────────────────────────────
create or replace function public.carbo_pago_situacao()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_res  jsonb;
  v_cand jsonb := '[]'::jsonb;
  v_erro text;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'sem acesso à Esteira' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'platform', r.platform, 'pedido_loja', r.pedido_loja, 'como', r.como, 'conta', r.conta,
           'bling_numero', r.bling_numero, 'nf_numero', r.nf_numero, 'motivo', r.motivo, 'em', r.em,
           'por', (select p.full_name from public.profiles p where p.id = r.por))), '[]'::jsonb)
    into v_res
    from public.carbo_pago_resolvido r
   where r.em > now() - interval '90 days';

  begin
    select coalesce(jsonb_agg(jsonb_build_object(
             'platform', c.platform, 'pedido_loja', c.pedido_loja, 'prova', c.prova, 'conta', c.conta,
             'bling_id', c.bling_id, 'numero', c.numero, 'numero_loja', c.numero_loja,
             'situacao_id', c.situacao_id, 'situacao', c.situacao, 'total', c.total_bling, 'data', c.data_bling,
             'valor_igual', c.valor_igual, 'nf_numero', c.nf_numero, 'nf_situacao', c.nf_situacao,
             'na_esteira', c.na_esteira, 'etapa', c.etapa, 'de_outra_compra', c.de_outra_compra)), '[]'::jsonb)
      into v_cand
      from public.carbo_pago_candidatos(120) c;
  exception when others then
    v_erro := sqlerrm;
  end;

  return jsonb_build_object('gerado_em', now(), 'resolvidos', v_res, 'candidatos', v_cand, 'erro', v_erro);
end $$;
revoke execute on function public.carbo_pago_situacao() from anon, public;
grant execute on function public.carbo_pago_situacao() to authenticated, service_role;


create or replace function public.carbo_pago_resolver(
  p_platform text, p_pedido text, p_motivo text default null, p_conta int default null, p_bling_id bigint default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_num text;
  v_nf  text;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'sem acesso à Esteira' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_platform, '')), '') is null or nullif(btrim(coalesce(p_pedido, '')), '') is null then
    raise exception 'Informe o pedido.' using errcode = '22023';
  end if;
  if p_bling_id is null and length(btrim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Diga o motivo (ou escolha o pedido do Bling).' using errcode = '22023';
  end if;

  if p_bling_id is not null and coalesce(p_conta, 2) = 2 then
    select bo.numero, n.numero into v_num, v_nf
      from public.bling2_orders bo
      left join public.bling2_nfe n on n.bling_id = bo.nf_bling_id and coalesce(bo.nf_bling_id, 0) <> 0
     where bo.bling_id = p_bling_id;
    if not found then raise exception 'Pedido do Bling não encontrado.' using errcode = '22023'; end if;
  elsif p_bling_id is not null then
    select b1.numero::text into v_num from public.bling_orders b1 where b1.bling_id = p_bling_id;
    if not found then raise exception 'Pedido do Bling não encontrado.' using errcode = '22023'; end if;
  end if;

  insert into public.carbo_pago_resolvido (platform, pedido_loja, como, conta, bling_id, bling_numero, nf_numero, motivo, por)
  values (p_platform, p_pedido, 'manual', case when p_bling_id is not null then coalesce(p_conta, 2) end,
          p_bling_id, v_num, v_nf, nullif(btrim(coalesce(p_motivo, '')), ''), auth.uid())
  on conflict (platform, pedido_loja) do update
    set como = 'manual', conta = excluded.conta, bling_id = excluded.bling_id, bling_numero = excluded.bling_numero,
        nf_numero = excluded.nf_numero, motivo = excluded.motivo, por = excluded.por, em = now();
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_pago_resolver(text, text, text, int, bigint) from anon, public;
grant execute on function public.carbo_pago_resolver(text, text, text, int, bigint) to authenticated, service_role;

create or replace function public.carbo_pago_reabrir(p_platform text, p_pedido text)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'sem acesso à Esteira' using errcode = '42501';
  end if;
  delete from public.carbo_pago_resolvido r where r.platform = p_platform and r.pedido_loja = p_pedido;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_pago_reabrir(text, text) from anon, public;
grant execute on function public.carbo_pago_reabrir(text, text) to authenticated, service_role;


-- ── O agendamento (SQL puro, a cada 5 minutos) ──────────────────────────────
do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'carbo-pago-destravar-5min';
    perform cron.schedule('carbo-pago-destravar-5min', '3-59/5 * * * *',
                          $j$select public.carbo_pago_destravar(false)$j$);
  end if;
end $c$;

-- A primeira rodada sai JÁ, no merge (sem esperar o cron). Erro aqui não derruba a migração.
do $d$
begin
  perform public.carbo_pago_destravar(false);
exception when others then
  raise warning 'carbo_pago_destravar na migração: %', sqlerrm;
end $d$;

notify pgrst, 'reload schema';
