-- ═══════════════════════════════════════════════════════════════════════════
-- PayT: o HISTÓRICO passa a ser datado pela transação, como a venda nova
-- (03/12/2026, decisão do dono do processo: "pode corrigir tudo").
--
-- Desde o PR #1024 o parser grava `ordered_at` = `transaction.created_at` (a
-- "Data da venda" do relatório da PayT), não o `started_at` do checkout. O
-- passado tinha a data antiga — e ia mudando SOZINHO, linha a linha, porque o
-- webhook regrava `ordered_at` a cada postback novo da mesma transação. Aqui
-- ele muda de uma vez, com o antes guardado.
--
-- Medido antes (BLOCO 4 de supabase/consultas/payt_relatorio_x_sistema.sql):
--   outubro  −R$ 1.860,00 · novembro +R$ 287,30 · dezembro +R$ 1.572,70
--   (o resto troca de DIA dentro do mesmo mês; agosto/setembro não mudam)
--
-- Travas:
--   • a data nova sai do log cru (`payt_eventos`, o evento mais recente da
--     transação com `transaction.created_at` legível) — a MESMA fonte do parser;
--   • não move linha que atravessaria o marco zero do estoque da PayT
--     (`carbo_canal_estoque.deduz_a_partir_de`) — medido: nenhuma atravessa;
--   • não move mais de 90 dias (dado estranho fica como está e é contado);
--   • o antes fica em `carbo_backup_payt_ordered_at` (desfazer = update de volta).
-- ⚠️ Não dispara aviso de venda: o gatilho do sininho é no INSERT e na troca
-- de STATUS, e aqui só `ordered_at` muda.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_backup_payt_ordered_at (
  order_id   text not null primary key,
  antes      timestamptz not null,
  depois     timestamptz not null,
  feito_em   timestamptz not null default now()
);
alter table public.carbo_backup_payt_ordered_at enable row level security;   -- sem policy: só o banco

do $do$
declare
  v_marco   timestamptz;
  v_movidas int := 0;
  v_marco_n int := 0;
  v_longe_n int := 0;
begin
  select deduz_a_partir_de into v_marco
    from public.carbo_canal_estoque where platform = 'payt';

  create temporary table _payt_nova on commit drop as
  with tx as (
    select distinct on (e.transaction_id)
           e.transaction_id,
           (replace(substr(e.corpo -> 'transaction' ->> 'created_at', 1, 19), 'T', ' ')::timestamp
              at time zone 'America/Sao_Paulo') as criada
      from public.payt_eventos e
     where e.transaction_id is not null
       and (e.corpo -> 'transaction' ->> 'created_at') ~ '^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}'
     order by e.transaction_id, e.recebido_em desc
  )
  select o.order_id, o.ordered_at as antes, t.criada as depois
    from public.ecommerce_orders o
    join tx t on t.transaction_id = split_part(o.order_id, '-', 1)
   where o.platform = 'payt'
     and o.ordered_at is distinct from t.criada;

  select count(*) into v_longe_n from _payt_nova
   where abs(extract(epoch from (depois - antes))) > 90 * 86400;

  if v_marco is not null then
    select count(*) into v_marco_n from _payt_nova
     where (antes <= v_marco) <> (depois <= v_marco);
  end if;

  delete from _payt_nova
   where abs(extract(epoch from (depois - antes))) > 90 * 86400
      or (v_marco is not null and (antes <= v_marco) <> (depois <= v_marco));

  insert into public.carbo_backup_payt_ordered_at (order_id, antes, depois)
  select order_id, antes, depois from _payt_nova
  on conflict (order_id) do nothing;     -- rodar de novo não apaga o "antes" original

  update public.ecommerce_orders o
     set ordered_at = n.depois
    from _payt_nova n
   where o.platform = 'payt' and o.order_id = n.order_id;
  get diagnostics v_movidas = row_count;

  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261252000000', 'ecommerce_orders (payt)', true,
          format('datas corrigidas: %s · fora por cruzar o marco do estoque: %s · fora por > 90 dias: %s',
                 v_movidas, v_marco_n, v_longe_n));
end $do$;

-- Conferência (SQL Editor):
--   select * from public.carbo_migracao_log where migracao = '20261252000000';
--   e o BLOCO 4 de supabase/consultas/payt_relatorio_x_sistema.sql deve voltar
--   com `linhas_mudam_de_dia` = 0 em toda linha.
