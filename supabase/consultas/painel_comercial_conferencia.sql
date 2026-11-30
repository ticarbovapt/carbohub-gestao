-- ═══════════════════════════════════════════════════════════════════════════
-- CONFERÊNCIA DO PAINEL COMERCIAL (admin.carbohub.com.br/painel-comercial)
-- × as outras telas que mostram "o mesmo" número.  SÓ LEITURA — só SELECT.
--
-- Como usar: cole UM bloco por vez no SQL Editor (ele só mostra o resultado
-- da ÚLTIMA consulta do bloco). Cada bloco calcula o MÊS CORRENTE (parcial,
-- até hoje) e o MÊS ANTERIOR (fechado), em dia de Brasília.
--
-- ⚠️ O SQL Editor roda como `postgres` (dono) e passa por cima da RLS —
-- os números aqui são os de um GESTOR que vê tudo. As views/funções
-- guardadas por `auth.uid()` (carbo_nfse_visao, crm_metas_board,
-- crm_comissao_*, carbo_mapa_vendas) voltam VAZIAS aqui, por isso cada
-- regra foi REPLICADA a partir das tabelas/matviews, com a fonte citada.
-- ═══════════════════════════════════════════════════════════════════════════


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 0 — o fuso que decide `data_efetiva`                             ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- `data_efetiva = coalesce(sale_date, created_at::date)`: o `::date` de um
-- timestamptz usa o fuso da SESSÃO. Esperado: 'UTC' nas duas colunas (é o
-- padrão do Supabase). Se vier UTC, todo pedido SEM sale_date criado entre
-- 21:00 e 23:59 de Brasília cai no DIA SEGUINTE (e, no último dia do mês,
-- no MÊS seguinte). O Bloco 5 mede quantos.
select current_setting('TimeZone')                          as fuso_desta_sessao,
       (select string_agg(array_to_string(s.setconfig, ','), ' | ')
          from pg_db_role_setting s
         where s.setdatabase = (select oid from pg_database where datname = current_database())
            or s.setrole in (select oid from pg_roles where rolname in ('authenticated','authenticator','anon')))
                                                            as fuso_configurado_db_ou_roles,
       now()                                                as agora,
       (now() at time zone 'America/Sao_Paulo')::date       as hoje_brasilia;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 1 — Painel Comercial, lado PRODUTO (NF-e do Bling)               ║
-- ║ regra da tela = useDashComercial.ts: conta_metrica, data_efetiva,      ║
-- ║ SEM olhar excluir_metricas                                            ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- Cartões: "CarboZé on-line", "Comercial Expansão" (= tudo que NÃO é
-- segmento 'online', inclusive nulo), quebra venda × frete, "Maior Venda",
-- "Ticket Médio" (só produto) e "Total de Vendas" (só produto).
-- As colunas *_excluir mostram o que a tela soma e NÃO devia
-- (excluir_metricas = true; a view não olha essa coluna — 20261138).
-- Esperado: *_excluir = 0. Se vier > 0, é o tamanho do bug B1.
with p as (
  select m::date as ini, (m + interval '1 month' - interval '1 day')::date as fim, to_char(m, 'YYYY-MM') as mes
    from (values (date_trunc('month', now() at time zone 'America/Sao_Paulo')),
                 (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')) v(m)
)
select p.mes,
       count(*) filter (where v.segmento = 'online')                              as qtd_online,
       round(sum(v.total)       filter (where v.segmento = 'online'), 2)          as total_online,
       round(sum(v.valor_venda) filter (where v.segmento = 'online'), 2)          as venda_online,
       round(sum(v.valor_frete) filter (where v.segmento = 'online'), 2)          as frete_online,
       count(*) filter (where v.segmento is distinct from 'online')               as qtd_comercial_expansao,
       round(sum(v.total) filter (where v.segmento is distinct from 'online'), 2) as total_comercial_expansao,
       round(sum(v.valor_frete) filter (where v.segmento is distinct from 'online'), 2) as frete_comercial_expansao,
       count(*)                                                                   as qtd_produto,
       round(sum(v.total), 2)                                                     as total_produto,
       round(sum(v.total) / nullif(count(*), 0), 2)                               as ticket_produto,
       round(max(v.total), 2)                                                     as maior_venda,
       count(*) filter (where v.excluir_metricas)                                 as qtd_excluir,
       round(coalesce(sum(v.total) filter (where v.excluir_metricas), 0), 2)      as total_excluir
  from p
  join public.carbo_vendas_metrica v
    on v.conta_metrica and v.data_efetiva between p.ini and p.fim
 group by p.mes
 order by p.mes desc;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 1b — "Vendas por Canal" (useComercialCanais) por segmento        ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- Mesma base do Bloco 1 (conta_metrica, sem excluir_metricas). Consumo +
-- Revenda + Não classificado tem de fechar com "Comercial Expansão".
-- ⚠️ Na tela este bloco IGNORA o filtro de Canal do topo (bug B6).
with p as (
  select m::date as ini, (m + interval '1 month' - interval '1 day')::date as fim, to_char(m, 'YYYY-MM') as mes
    from (values (date_trunc('month', now() at time zone 'America/Sao_Paulo')),
                 (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')) v(m)
)
select p.mes, coalesce(v.segmento, '(nao classificado)') as segmento,
       count(*) as pedidos, round(sum(v.total), 2) as valor
  from p
  join public.carbo_vendas_metrica v
    on v.conta_metrica and v.data_efetiva between p.ini and p.fim
 group by 1, 2
 order by 1 desc, 4 desc;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 2 — Painel, lado SERVIÇO: CarboVAPT pela NFS-e Nacional          ║
-- ║ regra da tela = useServicosNfse.ts sobre carbo_nfse_visao              ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- A tela recorta o DIA pelo `emitida_em.slice(0,10)` da string que o
-- PostgREST devolve em UTC (bug B4). Aqui: as duas versões lado a lado.
--   *_tela    = dia UTC (o que a tela mostra)
--   *_brasil  = dia de Brasília (o que deveria mostrar)
-- "descarb" = cTribNac 140101 (card CarboVAPT); "outros" (ex.: 170101 comissão)
-- entram no "Faturamento total" e na linha CarboVAPT de "Vendas por Canal".
-- Esperado: tela = brasil, salvo notas emitidas depois das 21h no último
-- dia do mês.  Coluna `ambientes` deve ser só '1' (produção).
with p as (
  select m::date as ini, (m + interval '1 month' - interval '1 day')::date as fim, to_char(m, 'YYYY-MM') as mes
    from (values (date_trunc('month', now() at time zone 'America/Sao_Paulo')),
                 (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')) v(m)
), n as (
  select nm.ambiente, nm.nsu, nm.emitida_em, nm.valor_liquido, nm.valor_servico,
         regexp_replace(coalesce(nm.serv_cod_nacional, ''), '\D', '', 'g') = '140101' as descarb,
         (nm.emitida_em at time zone 'UTC')::date               as dia_utc,
         (nm.emitida_em at time zone 'America/Sao_Paulo')::date as dia_brasil
    from public.carbo_nfse_notas_mat nm
   where regexp_replace(coalesce(nm.emit_cnpj, ''), '\D', '', 'g') = public.carbo_nfse_cnpj()
     and nm.emitida_em is not null
     and not exists (select 1 from public.carbo_nfse_eventos_mat e
                      where e.ambiente = nm.ambiente and e.chave_acesso = nm.chave_acesso
                        and public.carbo_nfse_evento_cancela(e.tipo_evento))
)
select p.mes,
       count(*)              filter (where n.dia_utc between p.ini and p.fim)                 as notas_tela,
       round(sum(n.valor_liquido) filter (where n.dia_utc between p.ini and p.fim), 2)       as total_servico_tela,
       count(*)              filter (where n.descarb and n.dia_utc between p.ini and p.fim)   as notas_descarb_tela,
       round(sum(n.valor_liquido) filter (where n.descarb and n.dia_utc between p.ini and p.fim), 2) as descarb_tela,
       round(sum(n.valor_liquido) filter (where not n.descarb and n.dia_utc between p.ini and p.fim), 2) as outros_tela,
       count(*)              filter (where n.dia_brasil between p.ini and p.fim)              as notas_brasil,
       round(sum(n.valor_liquido) filter (where n.dia_brasil between p.ini and p.fim), 2)    as total_servico_brasil,
       round(sum(n.valor_servico) filter (where n.dia_brasil between p.ini and p.fim), 2)    as total_vserv_brasil_sem_retencao,
       string_agg(distinct n.ambiente::text, ',')                                            as ambientes
  from p left join n on true
 group by p.mes
 order by p.mes desc;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 3 — os cartões COMBINADOS do Painel (produto + serviço)          ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- "Faturamento total", "Total de Vendas" (pedidos + NOTAS), "Ticket Médio"
-- do cartão (total ÷ total) e o "média geral" do gráfico de ticket (só
-- produto) — os DOIS aparecem na mesma tela com o mesmo nome (bug B8).
with p as (
  select m::date as ini, (m + interval '1 month' - interval '1 day')::date as fim, to_char(m, 'YYYY-MM') as mes
    from (values (date_trunc('month', now() at time zone 'America/Sao_Paulo')),
                 (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')) v(m)
), prod as (
  select p.mes, count(v.id) as qtd, coalesce(sum(v.total), 0) as valor
    from p left join public.carbo_vendas_metrica v
      on v.conta_metrica and v.data_efetiva between p.ini and p.fim
   group by p.mes
), serv as (
  select p.mes, count(nm.nsu) as qtd, coalesce(sum(nm.valor_liquido), 0) as valor
    from p left join public.carbo_nfse_notas_mat nm
      on (nm.emitida_em at time zone 'UTC')::date between p.ini and p.fim
     and regexp_replace(coalesce(nm.emit_cnpj, ''), '\D', '', 'g') = public.carbo_nfse_cnpj()
     and not exists (select 1 from public.carbo_nfse_eventos_mat e
                      where e.ambiente = nm.ambiente and e.chave_acesso = nm.chave_acesso
                        and public.carbo_nfse_evento_cancela(e.tipo_evento))
   group by p.mes
)
select prod.mes,
       round(prod.valor + serv.valor, 2)                                   as faturamento_total_cartao,
       prod.qtd + serv.qtd                                                 as total_de_vendas_cartao,
       round((prod.valor + serv.valor) / nullif(prod.qtd + serv.qtd, 0), 2) as ticket_medio_cartao,
       round(prod.valor / nullif(prod.qtd, 0), 2)                          as ticket_media_geral_do_grafico,
       round(prod.valor, 2)                                                as evolucao_mensal_header_acumulado
  from prod join serv using (mes)
 order by mes desc;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 4 — "Ver pedidos →" (Dados Comerciais) recorta por OUTRA data    ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- useComercialOrders.ts filtra o período por `created_at` (instante, no
-- fuso do navegador), o Painel por `data_efetiva`. Mesmos ?de=&ate=, outro
-- conjunto (bug B2). Esperado se estivesse certo: as duas colunas iguais.
with p as (
  select m::date as ini, (m + interval '1 month' - interval '1 day')::date as fim, to_char(m, 'YYYY-MM') as mes
    from (values (date_trunc('month', now() at time zone 'America/Sao_Paulo')),
                 (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')) v(m)
)
select p.mes,
       count(*)  filter (where v.data_efetiva between p.ini and p.fim)                  as qtd_painel,
       round(sum(v.total) filter (where v.data_efetiva between p.ini and p.fim), 2)     as total_painel,
       count(*)  filter (where v.created_at >= (p.ini::timestamp at time zone 'America/Sao_Paulo')
                           and v.created_at <  ((p.fim + 1)::timestamp at time zone 'America/Sao_Paulo')) as qtd_dados_comerciais,
       round(sum(v.total) filter (where v.created_at >= (p.ini::timestamp at time zone 'America/Sao_Paulo')
                           and v.created_at <  ((p.fim + 1)::timestamp at time zone 'America/Sao_Paulo')), 2) as total_dados_comerciais,
       count(*)  filter (where v.data_efetiva between p.ini and p.fim
                           and not (v.created_at >= (p.ini::timestamp at time zone 'America/Sao_Paulo')
                                and v.created_at <  ((p.fim + 1)::timestamp at time zone 'America/Sao_Paulo'))) as no_painel_fora_dos_dados
  from p left join public.carbo_vendas_metrica v on v.conta_metrica
 group by p.mes
 order by p.mes desc;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 5 — data_efetiva em UTC × dia de Brasília (bug B3)               ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- Pedidos SEM sale_date cujo dia muda conforme o fuso. `mudou_de_mes` é o
-- que troca de mês no Painel. Esperado: 0. Linhas com origem bling_sync
-- costumam vir com created_at = 00:00 UTC (21:00 de Brasília do dia
-- anterior) — é a diferença que separa Painel e Dados Comerciais no dia 1.
select coalesce(v.source_file, '(sistema)')                                          as origem,
       count(*)                                                                      as sem_sale_date,
       count(*) filter (where v.data_efetiva <> (v.created_at at time zone 'America/Sao_Paulo')::date) as dia_diferente,
       count(*) filter (where date_trunc('month', v.data_efetiva)
                          <> date_trunc('month', (v.created_at at time zone 'America/Sao_Paulo')::date)) as mudou_de_mes,
       round(coalesce(sum(v.total) filter (where date_trunc('month', v.data_efetiva)
                          <> date_trunc('month', (v.created_at at time zone 'America/Sao_Paulo')::date)), 0), 2) as valor_que_mudou_de_mes
  from public.carbo_vendas_metrica v
 where v.conta_metrica and v.sale_date is null
 group by 1
 order by 2 desc;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 6 — Sales /vendas "Total faturado" (gestor, Todos) × Painel      ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- apps/crm Vendas.tsx + useCarbozeVendas (crm): conta_metrica, data_efetiva,
-- .neq(excluir_metricas, true) E tira "on-line sem vendedor" (vendaDoTime).
-- Diferença ESPERADA vs "Comercial Expansão": + on-line COM vendedor,
-- − excluir_metricas. As três colunas de reconciliação explicam tudo.
with p as (
  select m::date as ini, (m + interval '1 month' - interval '1 day')::date as fim, to_char(m, 'YYYY-MM') as mes
    from (values (date_trunc('month', now() at time zone 'America/Sao_Paulo')),
                 (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')) v(m)
)
select p.mes,
       round(sum(v.total) filter (where v.conta_metrica and not v.excluir_metricas
                                    and not (v.segmento = 'online' and v.vendedor_id is null)), 2) as sales_total_faturado,
       round(sum(v.total) filter (where v.conta_metrica and v.segmento is distinct from 'online'), 2) as painel_comercial_expansao,
       round(coalesce(sum(v.total) filter (where v.conta_metrica and v.segmento = 'online' and v.vendedor_id is not null and not v.excluir_metricas), 0), 2) as online_com_vendedor_so_no_sales,
       round(coalesce(sum(v.total) filter (where v.conta_metrica and v.excluir_metricas and v.segmento is distinct from 'online'), 0), 2) as excluir_metricas_so_no_painel,
       -- pedidos "aguardando faturamento" do Sales que são 100% serviço (CarboVAPT):
       round(coalesce(sum(o.total) filter (where o.items is not null and jsonb_typeof(o.items) = 'array' and jsonb_array_length(o.items) > 0
              and not exists (select 1 from jsonb_array_elements(o.items) i where coalesce(i->>'kind','') <> 'service')), 0), 2) as carbovapt_na_fila_do_sales
  from p
  join public.carbo_vendas_metrica v on v.data_efetiva between p.ini and p.fim
  left join public.carboze_orders o on o.id = v.id and not v.conta_metrica
       and o.status::text not in ('quote','cancelled') and not o.excluir_metricas
 where v.conta_metrica or o.id is not null
 group by p.mes
 order by p.mes desc;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 7 — Placar de Metas / Metas do Sales × Comissionamento           ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- crm_metas_board (20260728, CTE `faturado`) e crm_comissao_agregado
-- (20260982 + 20261208) REPLICADOS. Os dois: bling_nf_id (só MATRIZ),
-- vendedor_id, total − serviço, sale_date/created_at::date.
-- A comissão tira bonificação (20260982) e NF inválida (20261208); o
-- Placar NÃO (bug B10). Nenhum dos dois tira remessa de entrega futura.
-- `vendedor_so_filial` = venda de vendedor faturada só no Bling 2: conta
-- no Painel, fora do Placar e da comissão.
with p as (
  select m::date as ini, (m + interval '1 month' - interval '1 day')::date as fim, to_char(m, 'YYYY-MM') as mes
    from (values (date_trunc('month', now() at time zone 'America/Sao_Paulo')),
                 (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')) v(m)
), b as (
  select o.id, o.vendedor_id, coalesce(o.sale_date, o.created_at::date) as dt,
         greatest(o.total - public.carboze_valor_servico(o.items), 0)   as valor_prod,
         nf.situacao                                                    as nf_sit,
         nf.raw_data -> 'naturezaOperacao' ->> 'id'                     as nat,
         exists (select 1 from public.profiles pr where pr.id = o.vendedor_id and coalesce(pr.is_vendedor, false)) as e_vendedor
    from public.carboze_orders o
    left join public.bling_nfe nf on nf.bling_id = o.bling_nf_id
   where o.vendedor_id is not null and o.bling_nf_id is not null
     and o.status::text not in ('quote', 'cancelled')
     and not coalesce(o.excluir_metricas, false)
)
select p.mes,
       round(coalesce(sum(b.valor_prod) filter (where b.valor_prod > 0 and b.e_vendedor), 0), 2)                         as placar_realizado_time,
       round(coalesce(sum(b.valor_prod) filter (where b.valor_prod > 0
                 and not public.carbo_natureza_e_bonificacao(b.nat) and not public.carbo_nf_invalida(b.nf_sit)), 0), 2)  as comissao_base_produto,
       round(coalesce(sum(b.valor_prod) filter (where b.valor_prod > 0 and b.e_vendedor and public.carbo_nf_invalida(b.nf_sit)), 0), 2) as placar_conta_nf_cancelada,
       round(coalesce(sum(b.valor_prod) filter (where b.valor_prod > 0 and b.e_vendedor and public.carbo_natureza_e_bonificacao(b.nat)), 0), 2) as placar_conta_bonificacao,
       round(coalesce(sum(b.valor_prod) filter (where b.valor_prod > 0 and public.carbo_natureza_sem_faturamento(b.nat)), 0), 2) as ambos_contam_remessa_futura,
       (select round(coalesce(sum(v.total), 0), 2) from public.carbo_vendas_metrica v
         where v.conta_metrica and v.vendedor_id is not null and v.data_efetiva between p.ini and p.fim)                 as painel_com_vendedor_bruto,
       (select round(coalesce(sum(v.total), 0), 2) from public.carbo_vendas_metrica v
         where v.conta_metrica and v.vendedor_id is not null and v.bling_nf_id is null and v.bling2_nf_id is not null
           and v.data_efetiva between p.ini and p.fim)                                                                   as vendedor_so_filial
  from p left join b on b.dt between p.ini and p.fim
 group by p.mes, p.ini, p.fim
 order by p.mes desc;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 8 — Mapa da Conquista "Vendas por estado" × Painel               ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- carbo_mapa_vendas (20261199) e mapa_conquista (20260867): status não
-- quote/cancelled + não excluir_metricas — NÃO exige conta_metrica (conta
-- pedido sem NF, NF cancelada, bonificação, remessa futura, CarboVAPT) e só
-- pedido com cidade/UF válidas. Diferença ESPERADA, por desenho.
with p as (
  select m::date as ini, (m + interval '1 month' - interval '1 day')::date as fim, to_char(m, 'YYYY-MM') as mes
    from (values (date_trunc('month', now() at time zone 'America/Sao_Paulo')),
                 (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')) v(m)
)
select p.mes,
       round(sum(v.total) filter (where coalesce(v.segmento,'') <> 'online'), 2)                      as mapa_b2b_aprox,
       round(sum(v.total) filter (where coalesce(v.segmento,'') =  'online'), 2)                      as mapa_online_aprox,
       round(sum(v.total) filter (where coalesce(v.segmento,'') <> 'online' and v.conta_metrica), 2)  as painel_cexp_mesmo_recorte,
       round(coalesce(sum(v.total) filter (where not v.conta_metrica), 0), 2)                         as no_mapa_e_fora_do_painel,
       string_agg(distinct v.motivo_fora, ', ') filter (where not v.conta_metrica)                    as motivos
  from p
  join public.carbo_vendas_metrica v
    on v.data_efetiva between p.ini and p.fim
   and v.status::text not in ('quote','cancelled') and not v.excluir_metricas
 group by p.mes
 order by p.mes desc;
-- (aprox: a RPC ainda exige cidade canônica; sem cidade a linha sai do mapa.)


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 9 — Vendas Online (e-commerce) × "CarboZé on-line" do Painel     ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- useDashEcommerce: ecommerce_orders, status paid|shipped|delivered, dia
-- de Brasília pelo ordered_at, valor de PRODUTO (sem frete), PEDIDO =
-- ecommerce_pedido_raiz (PayT: carrinho). Painel: NF do Bling, data_efetiva,
-- total COM frete. Diferença ESPERADA — o Bloco 9b diz se há venda no lugar
-- errado (é a auditoria 20261089 A–D, em mês corrente/anterior).
with p as (
  select m::date as ini, (m + interval '1 month' - interval '1 day')::date as fim, to_char(m, 'YYYY-MM') as mes
    from (values (date_trunc('month', now() at time zone 'America/Sao_Paulo')),
                 (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')) v(m)
), e as (
  select p.mes, e.platform,
         case when e.platform = 'payt' and nullif(btrim(e.platform_order_number), '') is not null
              then e.platform_order_number else public.ecommerce_pedido_raiz(e.platform, e.order_id) end as pedido,
         e.status, e.total
    from p join public.ecommerce_orders e
      on e.ordered_at >= (p.ini::timestamp at time zone 'America/Sao_Paulo')
     and e.ordered_at <  ((p.fim + 1)::timestamp at time zone 'America/Sao_Paulo')
), ped as (
  select mes, platform, pedido,
         bool_or(public.ecommerce_status_e_venda(status)) as venda,
         sum(total) filter (where public.ecommerce_status_e_venda(status)) as valor,
         count(*) as linhas
    from e group by 1, 2, 3
)
select ped.mes, ped.platform,
       count(*) filter (where venda)   as vendas_tela_ecommerce,
       sum(linhas)                     as linhas_por_item,
       round(sum(valor), 2)            as faturamento_tela_ecommerce
  from ped
 group by rollup (ped.mes, ped.platform)
 order by ped.mes desc nulls last, faturamento_tela_ecommerce desc nulls last;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 9b — o que o Painel conta como ON-LINE: a plataforma confirma?   ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- Adaptação do BLOCO D da 20261089. Esperado: quase tudo em
-- paid/shipped/delivered. "cancelled" com valor = faturamento contado de
-- venda cancelada na loja (defeito); "(sem linha)" = ML Full/PayT/canal
-- sem integração (verificar).
with p as (
  select m::date as ini, (m + interval '1 month' - interval '1 day')::date as fim, to_char(m, 'YYYY-MM') as mes
    from (values (date_trunc('month', now() at time zone 'America/Sao_Paulo')),
                 (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')) v(m)
), v as (
  select p.mes, v.external_ref, v.total
    from p join public.carbo_vendas_metrica v
      on v.conta_metrica and v.segmento = 'online' and v.data_efetiva between p.ini and p.fim
), b as (
  select 'bling2-' || bling_id as ref, numero_loja from public.bling2_orders
  union all
  select 'bling-'  || bling_id,        numero_loja from public.bling_orders
), st as (
  select v.*, b.numero_loja,
         (select string_agg(distinct e.platform || ':' || e.status, ', ')
            from public.ecommerce_orders e
           where (b.numero_loja like 'PAYT\_%' and e.platform = 'payt'
                  and split_part(e.order_id, '-', 1) = split_part(b.numero_loja, '_', 3))
              or (b.numero_loja not like 'PAYT\_%' and e.platform_order_number = b.numero_loja)) as status_plataforma
    from v left join b on b.ref = v.external_ref
)
select mes, coalesce(status_plataforma, '(sem linha na plataforma)') as status_plataforma,
       count(*) as pedidos, round(sum(total), 2) as valor
  from st group by 1, 2
 order by 1 desc, 4 desc;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 10 — "Faturamento" de Finanças → Pedidos × Painel (todo histórico)║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- useCarbozeOrders.useOrderStats (financas): TODO o histórico, status
-- invoiced|shipped|delivered, sem NF, sem excluir_metricas, sem bonificação.
-- O Painel SEM filtro ("todo o histórico") soma conta_metrica + NFS-e.
select
  (select round(sum(total), 2) from public.carboze_orders
    where status::text in ('invoiced','shipped','delivered'))                         as financas_pedidos_faturamento,
  (select round(sum(total), 2) from public.carbo_vendas_metrica where conta_metrica)    as painel_produto_todo_historico,
  (select round(sum(total), 2) from public.carbo_vendas_metrica
    where conta_metrica and not excluir_metricas)                                      as painel_produto_corrigido,
  (select round(sum(nm.valor_liquido), 2) from public.carbo_nfse_notas_mat nm
    where regexp_replace(coalesce(nm.emit_cnpj, ''), '\D', '', 'g') = public.carbo_nfse_cnpj()
      and not exists (select 1 from public.carbo_nfse_eventos_mat e
                       where e.ambiente = nm.ambiente and e.chave_acesso = nm.chave_acesso
                         and public.carbo_nfse_evento_cancela(e.tipo_evento)))       as painel_servico_todo_historico;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 11 — "acumulado" do gráfico × soma das 12 barras (bug B7)        ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- Sem filtro, o número grande de "Faturado · TOTAL/on-line/Comercial
-- Expansão" é TODO o histórico, mas o gráfico só desenha os últimos 12
-- meses (useDashComercial.ts monta `monthly` a partir de hoje). Esperado
-- se estivesse coerente: as duas colunas iguais.
select round(sum(total), 2)                                                          as acumulado_mostrado,
       round(sum(total) filter (where data_efetiva >= (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '11 months')::date
                                   and data_efetiva <= (now() at time zone 'America/Sao_Paulo')::date), 2) as soma_das_12_barras,
       round(coalesce(sum(total) filter (where data_efetiva > (now() at time zone 'America/Sao_Paulo')::date), 0), 2) as conta_metrica_com_data_futura
  from public.carbo_vendas_metrica
 where conta_metrica;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 12 — anomalias que fazem número divergir (cada linha devia ser 0) ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
select 'conta_metrica E excluir_metricas (Painel/Unidades contam; Sales não)' as caso,
       count(*) as pedidos, round(coalesce(sum(total), 0), 2) as valor
  from public.carbo_vendas_metrica where conta_metrica and excluir_metricas
union all
select 'conta_metrica E nf_invalida (contando com NF cancelada: status invoiced/shipped/delivered)',
       count(*), round(coalesce(sum(total), 0), 2)
  from public.carbo_vendas_metrica where conta_metrica and nf_invalida
union all
select 'conta_metrica E 100% serviço (CarboVAPT contaria DUAS vezes: pedido + NFS-e)',
       count(*), round(coalesce(sum(total), 0), 2)
  from public.carbo_vendas_metrica
 where conta_metrica and jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0
   and not exists (select 1 from jsonb_array_elements(items) i where coalesce(i->>'kind','') <> 'service')
union all
select 'conta_metrica com data_efetiva no FUTURO (some das barras, fica no total)',
       count(*), round(coalesce(sum(total), 0), 2)
  from public.carbo_vendas_metrica where conta_metrica and data_efetiva > (now() at time zone 'America/Sao_Paulo')::date
union all
select 'customer_doc ≠ cnpj (Top Recorrência e Clientes por Canal usam colunas diferentes)',
       count(*), null
  from public.carboze_orders
 where nullif(regexp_replace(coalesce(customer_doc,''), '\D', '', 'g'), '') is not null
   and nullif(regexp_replace(coalesce(cnpj,''), '\D', '', 'g'), '') is not null
   and regexp_replace(customer_doc, '\D', '', 'g') <> regexp_replace(cnpj, '\D', '', 'g')
union all
select 'NFS-e com papel indefinido (fora do Painel)',
       count(*), round(coalesce(sum(valor_liquido), 0), 2)
  from public.carbo_nfse_notas_mat nm
 where regexp_replace(coalesce(nm.emit_cnpj,''), '\D', '', 'g') <> public.carbo_nfse_cnpj()
   and regexp_replace(coalesce(nm.toma_doc,''), '\D', '', 'g') <> public.carbo_nfse_cnpj()
union all
select 'NFS-e emitida fora do ambiente 1 (teste somando no Painel)',
       count(*), round(coalesce(sum(valor_liquido), 0), 2)
  from public.carbo_nfse_notas_mat nm
 where regexp_replace(coalesce(nm.emit_cnpj,''), '\D', '', 'g') = public.carbo_nfse_cnpj()
   and nm.ambiente::text <> '1';


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 13 — as DUAS metas do Painel, no ano corrente                    ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- "Crescimento Anual": meta = crm_metas_resolvidas_ano (metas de VENDEDOR)
-- comparada com o real TOTAL (on-line sem vendedor + CarboVAPT inclusos).
-- "Metas por Canal": meta = canal_metas (consumo|revenda|online); consumo
-- sem meta cadastrada vira 115% do mês anterior INVENTADO na tela (bug B12).
-- ⚠️ crm_metas_resolvidas_ano pode voltar vazia aqui (guarda de auth);
-- nesse caso compare só a coluna canal_metas.
select m.mes,
       (select round(sum(valor), 2) from public.canal_metas c
         where c.ano = extract(year from now() at time zone 'America/Sao_Paulo') and c.mes = m.mes)        as canal_metas_soma,
       (select round(sum(valor), 2) from public.canal_metas c
         where c.ano = extract(year from now() at time zone 'America/Sao_Paulo') and c.mes = m.mes and c.canal = 'consumo') as canal_meta_consumo,
       (select round(sum(r.target_amount), 2)
          from public.crm_metas_resolvidas_ano(extract(year from now() at time zone 'America/Sao_Paulo')::int) r
         where r.mes = m.mes)                                                                              as meta_vendedores_crescimento_anual,
       (select round(sum(v.total), 2) from public.carbo_vendas_metrica v
         where v.conta_metrica and extract(year from v.data_efetiva) = extract(year from now() at time zone 'America/Sao_Paulo')
           and extract(month from v.data_efetiva) = m.mes)                                                 as real_produto,
       (select round(sum(v.total), 2) from public.carbo_vendas_metrica v
         where v.conta_metrica and v.vendedor_id is not null
           and extract(year from v.data_efetiva) = extract(year from now() at time zone 'America/Sao_Paulo')
           and extract(month from v.data_efetiva) = m.mes)                                                 as real_com_vendedor
  from generate_series(1, 12) m(mes)
 order by m.mes;
