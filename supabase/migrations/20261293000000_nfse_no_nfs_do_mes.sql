-- ═══════════════════════════════════════════════════════════════════════════
-- NFs do mês: as NFS-e do Portal Nacional (CarboVAPT) na mesma tela
--
-- Pedido do dono do processo (21/12/2026): "aqui eu preciso ter também as NFs
-- do portal nacional que já ficam pelo sistema… acessíveis para baixar e ver a
-- série e o número, como as de CarboZé".
--
-- `carbo_nfse_do_mes(de, ate)` devolve uma linha por NFS-e EMITIDA pela empresa
-- e VÁLIDA (sem evento de cancelamento), em produção, no período:
--   · do espelho do Portal Nacional (`carbo_nfse_notas_mat`) — tudo o que a
--     empresa emitiu, pelo sistema ou direto no emissor do portal;
--   · mais a emissão feita pelo sistema que AINDA não chegou ao espelho (a
--     leitura do portal roda de hora em hora): `no_espelho = false`.
-- O pedido vem da emissão do sistema (`carbo_nfse_emissoes`, pela chave) ou,
-- na falta, do número do pedido escrito no rodapé da nota ("PEDIDO: V…").
--
-- ⚠️ FUNÇÃO NOVA: `carbo_nfs_do_mes` (NF-e) não foi tocada. A tela mostra as
--    NFS-e numa aba própria, sem somar com B2B nem com On-line.
-- ⚠️ Roda como DONO (as matviews de NFS-e não têm grant, de propósito) e se
--    guarda com `carbo_exige_app(['carbo_financas'])`, como a `carbo_nfs_do_mes`.
-- ⚠️ O mês é o da EMISSÃO (dhEmi, dia de Brasília). O valor é o do SERVIÇO
--    (`vServ`); o líquido (`vLiq`, depois das retenções) vai ao lado.
-- ⚠️ Nota sem pedido no sistema NÃO ganha `motivo`: é serviço faturado, só
--    que emitido fora do sistema. A tela a marca e a soma.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_nfse_do_mes(p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v      jsonb;
  v_cnpj text := coalesce(public.carbo_nfse_cnpj(), '');
begin
  perform public.carbo_exige_app(array['carbo_financas']);

  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 400 then
    raise exception 'Período inválido (de % a %, até 400 dias).', p_de, p_ate using errcode = '22023';
  end if;

  with canceladas as materialized (
    select distinct regexp_replace(e.chave_acesso, '\D', '', 'g') as chave
      from public.carbo_nfse_eventos_mat e
     where e.ambiente = 'producao'
       and public.carbo_nfse_evento_cancela(e.tipo_evento)
       and coalesce(e.chave_acesso, '') <> ''
  ),
  -- Tudo o que a empresa emitiu e está no espelho (para saber o que já chegou).
  nossas as materialized (
    select distinct on (chave) *
      from (
        select n.nsu, n.chave_acesso,
               regexp_replace(coalesce(n.chave_acesso, ''), '\D', '', 'g') as chave,
               n.numero, n.dps_serie, n.dps_numero,
               (coalesce(n.emitida_em, n.processada_em, n.data_hora_geracao)
                  at time zone 'America/Sao_Paulo')::date as dia,
               coalesce(n.valor_servico, n.valor_liquido) as valor, n.valor_liquido,
               n.toma_nome, n.toma_doc, n.descricao, n.info_complementar
          from public.carbo_nfse_notas_mat n
         where n.ambiente = 'producao'
           and v_cnpj <> ''
           and regexp_replace(coalesce(n.emit_cnpj, ''), '\D', '', 'g') = v_cnpj
           and coalesce(n.chave_acesso, '') <> ''
      ) x
     order by chave, nsu desc
  ),
  emissoes as materialized (
    select distinct on (chave) *
      from (
        select e.id, e.order_id, e.chave_acesso,
               coalesce(nullif(regexp_replace(coalesce(e.chave_acesso, ''), '\D', '', 'g'), ''),
                        'id:' || e.id::text) as chave,
               e.n_nfse, e.serie, e.n_dps, e.valor, e.descricao,
               (coalesce(e.concluido_em, e.enviado_em) at time zone 'America/Sao_Paulo')::date as dia,
               coalesce(e.concluido_em, e.enviado_em) as quando,
               (e.nfse_xml is not null and e.nfse_xml <> '') as tem_xml
          from public.carbo_nfse_emissoes e
         where e.ambiente = 1 and e.status = 'autorizada'
      ) x
     order by chave, quando desc nulls last
  ),
  juntas as (
    -- (a) o que está no espelho, no período
    select 'espelho'::text as origem, s.nsu, e.id as emissao_id, s.chave, s.chave_acesso,
           s.numero, s.dps_serie as serie, s.dps_numero, s.dia, s.valor, s.valor_liquido,
           s.toma_nome, s.toma_doc, s.descricao, coalesce(e.tem_xml, false) as tem_xml_emissao,
           e.order_id,
           substring(coalesce(s.info_complementar, '') from 'V[0-9]{10}') as pedido_no_rodape
      from nossas s
      left join emissoes e on e.chave = s.chave
     where s.dia between p_de and p_ate
    union all
    -- (b) emitida pelo sistema e ainda não lida do portal
    select 'emissao', null::bigint, e.id, e.chave, e.chave_acesso,
           e.n_nfse, e.serie, e.n_dps::text, e.dia, e.valor, null::numeric,
           null::text, null::text, e.descricao, e.tem_xml,
           e.order_id, null::text
      from emissoes e
     where e.dia between p_de and p_ate
       and not exists (select 1 from nossas s where s.chave = e.chave)
  ),
  validas as (
    select j.* from juntas j
     where not exists (select 1 from canceladas c where c.chave = j.chave)
  ),
  com_pedido as (
    select vl.*, o.id as pedido_id, o.order_number, o.created_at as pedido_em, o.status::text as status,
           coalesce(o.excluir_metricas, false) as excluir_metricas,
           o.customer_name, o.customer_trade_name, o.cnpj as pedido_doc,
           o.vendedor_id, o.vendedor_name, o.total as pedido_total
      from validas vl
      -- Reserva: o pedido citado no rodapé da nota. Igualdade simples, uma por vez.
      left join lateral (
        select oo.id
          from public.carboze_orders oo
         where oo.order_number = vl.pedido_no_rodape
         order by oo.created_at
         limit 1
      ) r on vl.order_id is null and vl.pedido_no_rodape is not null
      left join public.carboze_orders o on o.id = coalesce(vl.order_id, r.id)
  )
  select jsonb_build_object(
           'cnpj_configurado', v_cnpj <> '',
           'notas', coalesce(jsonb_agg(jsonb_build_object(
             'origem', c.origem,
             'no_espelho', c.origem = 'espelho',
             'nsu', c.nsu,
             'emissao_id', c.emissao_id,
             'tem_xml_emissao', c.tem_xml_emissao,
             'chave_acesso', c.chave_acesso,
             'numero', c.numero,
             'serie', c.serie,
             'dps_numero', c.dps_numero,
             'data_emissao', c.dia,
             'valor', c.valor,
             'valor_liquido', c.valor_liquido,
             'tomador_nome', coalesce(nullif(btrim(c.toma_nome), ''), c.customer_name),
             'tomador_doc', coalesce(nullif(btrim(c.toma_doc), ''), c.pedido_doc),
             'descricao', c.descricao,
             'motivo', case
               when c.pedido_id is null     then null
               when c.status = 'cancelled'  then 'cancelado'
               when c.status = 'quote'      then 'orcamento'
               when c.excluir_metricas      then 'excluido'
             end,
             'pedido_id', c.pedido_id,
             'order_number', c.order_number,
             'pedido_em', c.pedido_em,
             'customer_name', c.customer_name,
             'customer_trade_name', c.customer_trade_name,
             'vendedor_id', c.vendedor_id,
             'vendedor_name', c.vendedor_name,
             'pedido_total', c.pedido_total
           ) order by c.dia desc, c.numero desc nulls last, c.chave), '[]'::jsonb))
    into v
    from com_pedido c;

  return v;
end $$;

comment on function public.carbo_nfse_do_mes(date, date) is
  'NFS-e emitidas pela empresa e válidas no período (Portal Nacional, produção), com o pedido do sistema quando há. A aba CarboVAPT de NFs do mês (Finanças). jsonb {cnpj_configurado, notas}.';

revoke execute on function public.carbo_nfse_do_mes(date, date) from public, anon;
grant  execute on function public.carbo_nfse_do_mes(date, date) to authenticated, service_role;

notify pgrst, 'reload schema';
