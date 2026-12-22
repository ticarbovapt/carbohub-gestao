-- ═══════════════════════════════════════════════════════════════════════════
-- Disparos: custo × resultado de cada disparo (22/12/2026)
--
-- Pedido do dono do processo, depois do primeiro disparo (1.564 pessoas, 88%
-- de entrega): ver dentro do disparo quantas pessoas compraram depois de
-- receber, quanto isso faturou e quanto custou (a Meta cobra a mensagem de
-- marketing ENTREGUE; hoje R$ 0,40).
--
-- `carbo_campanha_resultado(p_id, p_dias)` (jsonb, DONO com a guarda
-- `carbo_admin`):
--   base      quem RECEBEU (entregue ou lido) — a mesma base do custo;
--   compra    pedido PAGO na loja própria (Nuvemshop ou PayT) da mesma pessoa
--             (`carbo_fone_chave`), DEPOIS da mensagem dela e dentro da janela
--             (`p_dias`, padrão 7, 1 a 90). Pedido = a régua da Vendas Online
--             (raiz do pedido; carrinho na PayT); valor = soma das linhas que
--             são venda (produto, sem frete);
--   aguardando pagamento   pedido `pending` nas mesmas condições (não soma);
--   carrinho  quem abriu carrinho depois da mensagem e ainda não comprou.
--
-- ⚠️ É OBSERVAÇÃO, não atribuição: a pessoa recebeu e comprou depois. Parte
--    compraria de qualquer jeito (a ressalva do "recomprou").
-- ⚠️ Custo e retorno são conta da TELA (`lib/disparoResultado.ts`): entregues ×
--    `custo_msg`. O preço é do disparo (`carbo_campanhas.custo_msg`, padrão
--    0,40) e muda por `carbo_campanha_custo_definir`.
-- ⚠️ Cruzamento só por IGUALDADE (telefone). Sem telefone no pedido, não casa.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.carbo_campanhas
  add column if not exists custo_msg numeric(8, 4) not null default 0.40;

create or replace function public.carbo_campanha_custo_definir(p_id uuid, p_custo numeric)
returns numeric
language plpgsql security definer
set search_path = public
as $$
declare v numeric;
begin
  perform public.carbo_exige_app(array['carbo_admin']);
  if p_custo is null or p_custo < 0 or p_custo > 100 then
    raise exception 'Informe o custo por mensagem entre R$ 0 e R$ 100.';
  end if;
  update public.carbo_campanhas set custo_msg = round(p_custo, 4) where id = p_id returning custo_msg into v;
  if not found then raise exception 'Disparo não encontrado.'; end if;
  return v;
end $$;

create or replace function public.carbo_campanha_resultado(p_id uuid, p_dias integer default 7)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  c public.carbo_campanhas%rowtype;
  v_dias integer := least(greatest(coalesce(p_dias, 7), 1), 90);
  v jsonb;
begin
  perform public.carbo_exige_app(array['carbo_admin']);
  select * into c from public.carbo_campanhas where id = p_id;
  if not found then return null; end if;

  with d as materialized (
    select x.chave, x.nome, x.telefone, x.enviado_em,
           public.carbo_campanha_situacao(x.status, m.status) as situacao,
           exists (select 1 from public.carbo_wa_mensagens e
                    where e.wa_id = x.wa_id and e.numero_id = c.numero_id
                      and e.direcao = 'entrada' and e.ocorrido_em > x.enviado_em) as respondeu
      from public.carbo_campanha_destinatarios x
      left join public.carbo_wa_mensagens m on m.wamid = x.wamid
     where x.disparo_id = p_id and x.status = 'enviado' and x.enviado_em is not null
  ),
  r as materialized (select * from d where d.situacao in ('entregue', 'lido')),
  lim as (
    select min(r.enviado_em) as ini, max(r.enviado_em) + make_interval(days => v_dias) as fim from r
  ),
  linhas as materialized (
    select public.carbo_fone_chave(o.cliente_fone) as k, o.platform,
           case when o.platform = 'payt' and nullif(o.platform_order_number, '') is not null
                then 'carrinho:' || o.platform_order_number
                else o.platform || ':' || public.ecommerce_pedido_raiz(o.platform, o.order_id) end as pedido,
           o.ordered_at, coalesce(o.total, 0) as total, coalesce(o.quantity, 0) as qtd,
           coalesce(nullif(btrim(split_part(coalesce(o.product_name, ''), ' - ', 1)), ''), 'Produto sem nome') as produto,
           public.ecommerce_status_e_venda(o.status) as venda,
           lower(coalesce(o.status, '')) = 'pending' as pendente
      from public.ecommerce_orders o, lim
     where o.platform in ('nuvemshop', 'payt')
       and o.ordered_at >= lim.ini and o.ordered_at < lim.fim
  ),
  casadas as materialized (
    select l.*, r.nome, r.telefone, r.enviado_em, r.situacao, r.respondeu
      from linhas l join r on r.chave = l.k
     where l.ordered_at > r.enviado_em
       and l.ordered_at < r.enviado_em + make_interval(days => v_dias)
  ),
  vendas as materialized (select * from casadas where venda),
  -- Um pedido: as linhas dele que são venda.
  pedidos as materialized (
    select v.pedido, min(v.k) as k, min(v.platform) as platform, min(v.ordered_at) as quando,
           sum(v.total) as valor, min(v.nome) as nome, min(v.telefone) as telefone, min(v.enviado_em) as enviado_em,
           string_agg(distinct v.produto, ' + ' order by v.produto) as produtos
      from vendas v group by v.pedido
  ),
  compradores as materialized (
    select v.k, bool_or(v.situacao = 'lido') as leu, bool_or(v.respondeu) as respondeu from vendas v group by v.k
  ),
  -- Aguardando pagamento: pedido em que NENHUMA linha virou venda e há linha pendente.
  pend as (
    select x.pedido, sum(x.total) filter (where x.pendente) as valor
      from casadas x
     group by x.pedido
    having not bool_or(x.venda) and bool_or(x.pendente)
  ),
  carr as (
    select count(distinct r.chave) as pessoas
      from public.nuvemshop_carrinhos n
      join r on r.chave = public.carbo_fone_chave(n.telefone)
     where n.abandonado_em >= (select ini from lim) and n.abandonado_em < (select fim from lim)
       and n.abandonado_em > r.enviado_em
       and n.abandonado_em < r.enviado_em + make_interval(days => v_dias)
       and n.completado_em is null
       and not exists (select 1 from compradores cp where cp.k = r.chave)
  )
  select jsonb_build_object(
    'janela_dias', v_dias,
    'custo_msg', c.custo_msg,
    'desde', (select ini from lim),
    'ate', (select fim from lim),
    'encerrada', coalesce(now() >= (select fim from lim), false),
    'aceitos', (select count(*) from d),
    'entregues', (select count(*) from r),
    'lidos', (select count(*) from r where r.situacao = 'lido'),
    'compradores', (select count(*) from compradores),
    'compradores_leram', (select count(*) from compradores where leu),
    'compradores_responderam', (select count(*) from compradores where respondeu),
    'pedidos', (select count(*) from pedidos),
    'valor', (select coalesce(sum(p.valor), 0) from pedidos p),
    'pendentes', (select jsonb_build_object('pedidos', count(*), 'valor', coalesce(sum(pend.valor), 0)) from pend),
    'carrinhos', (select pessoas from carr),
    'produtos', (select coalesce(jsonb_agg(jsonb_build_object('nome', t.produto, 'qtd', t.qtd, 'valor', t.valor, 'pedidos', t.pedidos)
                                           order by t.valor desc, t.produto), '[]'::jsonb)
                   from (select v.produto, sum(v.qtd) as qtd, sum(v.total) as valor, count(distinct v.pedido) as pedidos
                           from vendas v group by v.produto) t),
    'dias', (select coalesce(jsonb_agg(jsonb_build_object('dia', t.dia, 'pedidos', t.pedidos, 'valor', t.valor) order by t.dia), '[]'::jsonb)
               from (select (p.quando at time zone 'America/Sao_Paulo')::date as dia, count(*) as pedidos, sum(p.valor) as valor
                       from pedidos p group by 1) t),
    'compras', (select coalesce(jsonb_agg(jsonb_build_object(
                         'nome', t.nome, 'telefone', t.telefone, 'quando', t.quando, 'valor', t.valor,
                         'produtos', t.produtos, 'plataforma', t.platform,
                         'horas', round((extract(epoch from (t.quando - t.enviado_em)) / 3600.0)::numeric, 1))
                       order by t.quando desc, t.pedido), '[]'::jsonb)
                  from (select * from pedidos p order by p.quando desc, p.pedido limit 200) t)
  ) into v;
  return v;
end $$;

revoke all on function public.carbo_campanha_resultado(uuid, integer) from public, anon;
revoke all on function public.carbo_campanha_custo_definir(uuid, numeric) from public, anon;
grant execute on function public.carbo_campanha_resultado(uuid, integer) to authenticated, service_role;
grant execute on function public.carbo_campanha_custo_definir(uuid, numeric) to authenticated, service_role;
