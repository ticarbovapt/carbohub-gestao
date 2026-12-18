-- O UPSELL da PayT sai do "Pago" quando a COMPRA PRINCIPAL dele já está no Bling 2.
--
-- Medido em 18/12/2026 (supabase/consultas/pago_parado_payt.sql): o carrinho E3MEAJZ (Luis
-- Fernandes, upsell X9XVXED, R$ 119,60) estava 193 h no "Pago". O Bling 2 tem o pedido 5142,
-- Atendido, R$ 269,10, `numero_loja = PAYT_LYK2ZA_6DBXBPQ` — a compra principal. A transação
-- 6DBXBPQ NUNCA chegou aqui (nem em `payt_eventos`), então nada do carrinho casava com o Bling.
--
-- O elo é de IDENTIDADE, e vem da própria PayT: o upsell traz `transaction.upsell_from` = a
-- transação principal (o mesmo campo que o aviso de upsell já lê, 20261086). Hoje
-- `pedido_ja_no_bling2_pela_payt` só casa a transação da PRÓPRIA linha; passa a casar também a
-- transação de onde o upsell veio. Nada de valor, data ou nome.
--
-- ⚠️ Sem OR no join (a lição da 20261169): as duas chaves de cada linha viram duas linhas
-- (`lateral values`), e o join com `b2_payt_tr` continua por igualdade (hash).
-- ⚠️ Só ENCOLHE o "Pago": a migração confere que todo pedido que sai tinha um upsell apontando
-- uma transação do Bling 2, e que nenhum entra. Divergiu ⇒ desfaz a troca e anota em
-- `carbo_migracao_log` (troca no texto vivo nunca aborta o deploy).

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create table if not exists public.carbo_backup_viewdef (
  id          bigserial primary key,
  nome        text not null,
  def         text not null,
  opcoes      text,
  motivo      text,
  guardado_em timestamptz not null default now()
);
alter table public.carbo_backup_viewdef enable row level security;

do $troca$
declare
  v_def    text;
  v_opts   text;
  v_n      int;
  v_novo   text;
  v_corpo  constant text := $c$pedido_ja_no_bling2_pela_payt AS MATERIALIZED (
         SELECT DISTINCT e.platform,
            e.platform_order_number
           FROM public.ecommerce_orders e
             CROSS JOIN LATERAL ( VALUES (split_part(e.order_id, '-'::text, 1)),
                                         (NULLIF(btrim((e.raw -> 'transaction'::text) ->> 'upsell_from'::text), ''::text))) k(tr)
             JOIN b2_payt_tr s ON s.tr = k.tr
          WHERE e.platform_order_number IS NOT NULL
            AND e.ordered_at > (now() - '30 days'::interval)
        ), pedido AS ($c$;
  v_saiu   int;
  v_entrou int;
  v_ruim   int;
begin
  select pg_get_viewdef(c.oid), array_to_string(c.reloptions, ', ')
    into v_def, v_opts
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'ecommerce_aguardando_bling';

  if v_def is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261284', 'ecommerce_aguardando_bling', false, 'view não encontrada');
    return;
  end if;
  if v_def ~ 'upsell_from' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261284', 'ecommerce_aguardando_bling', true, 'já aplicada');
    return;
  end if;

  select count(*) into v_n
    from regexp_matches(v_def, 'pedido_ja_no_bling2_pela_payt\s+AS\s+MATERIALIZED\s*\(.*?\),\s*pedido\s+AS\s*\(', 'g');
  if v_n <> 1 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261284', 'ecommerce_aguardando_bling', false,
            format('esperava 1 bloco pedido_ja_no_bling2_pela_payt, achei %s — nada mudou', v_n));
    return;
  end if;

  v_novo := regexp_replace(v_def,
    'pedido_ja_no_bling2_pela_payt\s+AS\s+MATERIALIZED\s*\(.*?\),\s*pedido\s+AS\s*\(', v_corpo);

  create temp table _pago_antes on commit drop as
    select platform, pedido_loja from public.ecommerce_aguardando_bling;

  begin
    insert into public.carbo_backup_viewdef (nome, def, opcoes, motivo)
    values ('ecommerce_aguardando_bling', v_def, v_opts, '20261284 — antes de soltar o upsell da compra no Bling');

    -- ⚠️ As reloptions vão JUNTO: `create or replace view` sem `with` as APAGA.
    execute format('create or replace view public.ecommerce_aguardando_bling %s as %s',
                   case when v_opts is null then '' else 'with (' || v_opts || ')' end,
                   rtrim(v_novo, '; '));

    select count(*) into v_entrou
      from public.ecommerce_aguardando_bling d
     where not exists (select 1 from _pago_antes a
                        where a.platform = d.platform and a.pedido_loja = d.pedido_loja);

    -- quem saiu e NÃO tem upsell apontando transação do Bling 2 (situação 9/12)
    select count(*) into v_saiu
      from _pago_antes a
     where not exists (select 1 from public.ecommerce_aguardando_bling d
                        where d.platform = a.platform and d.pedido_loja = a.pedido_loja);
    select count(*) into v_ruim
      from _pago_antes a
     where not exists (select 1 from public.ecommerce_aguardando_bling d
                        where d.platform = a.platform and d.pedido_loja = a.pedido_loja)
       and not exists (
             select 1
               from public.ecommerce_orders e
               join public.bling2_orders bo
                 on bo.situacao_id = any (array[9::bigint, 12::bigint])
                and bo.numero_loja like 'PAYT!_%' escape '!'
                and split_part(bo.numero_loja, '_', 3) = e.raw -> 'transaction' ->> 'upsell_from'
              where e.platform = a.platform and e.platform_order_number = a.pedido_loja);

    if v_entrou > 0 or v_ruim > 0 then
      raise exception 'conferência: % entraram, % saíram sem upsell no Bling', v_entrou, v_ruim;
    end if;

    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261284', 'ecommerce_aguardando_bling', true,
            format('ok: %s pedido(s) saíram do Pago pelo upsell_from', v_saiu));
  exception when others then
    -- o bloco é um savepoint: a view e o backup voltam ao que eram
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261284', 'ecommerce_aguardando_bling', false, 'desfeito: ' || sqlerrm);
  end;
end
$troca$;
