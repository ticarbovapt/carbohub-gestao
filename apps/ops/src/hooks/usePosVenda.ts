import { useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { lerSemTeto, lerPorIdsSemTeto, intervaloDoAtalho, type Periodo } from "@carbo/shell";

// ─────────────────────────────────────────────────────────────────────────────
// Pós-venda: jornada das VENDAS MANUAIS (carboze_orders sem external_ref — as
// criadas no Carbo Sales/Ops). Pedidos de Bling/e-commerce têm fluxo próprio e
// não entram aqui. O Ops controla a etapa; o Sales só visualiza.
// ─────────────────────────────────────────────────────────────────────────────

const db = supabase as unknown as {
  from: (t: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: any; error: any }>;
};

// Etapas: fonte única em @carbo/posvenda, compartilhada com o Sales. Este app
// CONTROLA as etapas; o Sales só acompanha. Etapa nova entra lá, e o CHECK de
// fulfillment_stage em carboze_orders tem que aceitar antes.
export { POSVENDA_STAGES, stageIndex, stageLabel, colunaDaEtapa } from "@carbo/posvenda";
export type { FulfillmentStage, PosVendaStage } from "@carbo/posvenda";
import { POSVENDA_STAGES } from "@carbo/posvenda";
import type { FulfillmentStage } from "@carbo/posvenda";

// Arquivos/metadados da NF vinculada (Bling). A chave de acesso vira o código
// de barras da etiqueta quando disponível.
export interface NfFiles { pdf_url: string | null; xml_url: string | null; chave_acesso: string | null; numero: string | null; }

/**
 * ⚠️ O CACHE NÃO BASTA, e esta função lia só o cache até 23/09/2026.
 *
 * A **listagem** do Bling não traz o link do DANFE — só o detalhe `GET /nfe/{id}`
 * traz. Como o `bling-sync` guarda a listagem, `bling_nfe.pdf_url` vem nulo na
 * maioria das notas. Lendo só o cache, o resultado era um `null` educado: sem
 * erro, sem arquivo, e quem chamasse concluiria "esta nota não tem PDF".
 *
 * É a ausência disfarçada de resposta — e aqui ela tinha consequência física:
 * a logística precisa do papel para despachar a carga.
 *
 * Quando falta link, busca AO VIVO na edge function `bling-sync`
 * (`entity: 'nfe_links'`), que consulta o Bling e cacheia para a próxima vez.
 * Mesmo caminho que o Sales (`useCarbozeVendas.fetchNfFiles`) e o Finanças
 * (`useNfeLinks`) já usavam — este era o único que não usava.
 *
 * ⚠️ Falha da chamada ao vivo DEVOLVE O CACHE em vez de `null`: `chave_acesso`
 * e `numero` podem estar lá, e é a chave que vira o código de barras da
 * etiqueta. Perder a etiqueta porque o link do PDF não veio seria trocar um
 * problema por outro maior.
 */
export async function fetchNfFiles(blingNfId: number, conta: 1 | 2 = 1): Promise<NfFiles | null> {
  // ⚠️ A TABELA depende da CONTA. As duas contas Bling numeram do zero:
  // procurar um id da filial em `bling_nfe` ou não acha nada, ou — pior — acha
  // a nota de OUTRA empresa com o mesmo número e entrega o PDF errado para o
  // cliente. É a mesma razão pela qual a esteira entra com o `bling_id` do
  // Bling 1 NEGATIVO.
  const tabela = conta === 2 ? "bling2_nfe" : "bling_nfe";
  const { data, error } = await db
    .from(tabela).select("pdf_url, xml_url, chave_acesso, numero")
    .eq("bling_id", blingNfId).maybeSingle();
  if (error) return null;

  const cache: NfFiles | null = data
    ? {
        pdf_url: data.pdf_url ?? null,
        xml_url: data.xml_url ?? null,
        chave_acesso: data.chave_acesso ?? null,
        numero: data.numero ?? null,
      }
    : null;

  if (cache?.pdf_url || cache?.xml_url) return cache;

  // ⚠️ A FILIAL não tem busca ao vivo: o `bling2-sync` não expõe uma entidade
  // `nfe_links`. Chamar o `bling-sync` aqui bateria na conta ERRADA e
  // devolveria "nota não encontrada" para uma nota que existe — mandando quem
  // opera procurar defeito no lugar errado. Sem link no espelho, a resposta
  // honesta é o cache (que ainda pode ter a CHAVE, e é ela que vira o código
  // de barras da etiqueta).
  if (conta === 2) return cache;

  try {
    const res = await supabase.functions.invoke("bling-sync", {
      body: { entity: "nfe_links", bling_nf_id: blingNfId },
    });
    if (!res.data?.success) return cache;
    return {
      pdf_url: res.data.pdf ?? cache?.pdf_url ?? null,
      xml_url: res.data.xml ?? cache?.xml_url ?? null,
      chave_acesso: cache?.chave_acesso ?? null,
      numero: cache?.numero ?? null,
    };
  } catch {
    return cache;
  }
}

export interface PosVendaItem { name?: string; quantity?: number; unit_price?: number; total?: number; product_id?: string | null; product_code?: string | null; }

// ─────────────────────────────────────────────────────────────────────────────
// Itens do pedido → o produto FÍSICO e quanto sai dele.
//
// ⚠️ Pela MESMA função que a dedução usa no banco (`carbo_itens_para_estoque`),
// nunca por `item.product_id` cru. A linha de faixa de preço (`CarboZé 100ml -
// PDV`, `preco_de`) e o gêmeo de bonificação (`bonificacao_de`) NÃO são produto
// de prateleira: são o MESMO CarboZé 100ml com outro preço. Olhar o id deles
// dava "estoque 0" com o pai cheio no galpão — e o portão mandava PRODUZIR o que
// já existe, com a OP nascendo para um SKU que não tem BOM.
//
// A função também soma `bonificacao` (modelo antigo) e pula serviço, e agrupa:
// CZ100 + CZ100-PDV no mesmo pedido viram UMA linha, com a soma — que é o que
// sai da mesma prateleira.
// ─────────────────────────────────────────────────────────────────────────────
export async function itensParaEstoque(items: unknown[]): Promise<{ product_id: string; qty: number }[]> {
  const rr = await db.rpc("carbo_itens_para_estoque", { p_items: items ?? [] });
  if (rr.error) throw rr.error;
  return ((rr.data ?? []) as any[]).map((r) => ({ product_id: String(r.product_id), qty: Number(r.qty) || 0 }));
}

export interface LinhaEstoquePedido { product_id: string; name: string; needed: number; available: number }

// Estoque do HUB-RN (Natal) do que o pedido consome — fonte de verdade warehouse_stock.
// Usado no portão do pós-venda: compara o que sai com o disponível, por produto FÍSICO.
export function useEstoqueDoPedido(items: unknown[], enabled: boolean) {
  const chave = JSON.stringify(items);
  return useQuery({
    queryKey: ["ops", "hubrn-stock", chave],
    enabled: enabled && items.length > 0,
    queryFn: async (): Promise<LinhaEstoquePedido[]> => {
      const linhas = await itensParaEstoque(items);
      if (!linhas.length) return [];
      const ids = linhas.map((l) => l.product_id);
      const [wh, prods] = await Promise.all([
        db.from("warehouses").select("id").eq("code", "HUB-RN").maybeSingle(),
        db.from("mrp_products").select("id, name").in("id", ids),
      ]);
      if (wh.error) throw wh.error;
      if (prods.error) throw prods.error;
      const map: Record<string, number> = {};
      if (wh.data?.id) {
        const st = await db
          .from("warehouse_stock").select("product_id, quantity")
          .eq("warehouse_id", wh.data.id).in("product_id", ids);
        if (st.error) throw st.error;
        for (const r of (st.data ?? [])) map[r.product_id] = Number(r.quantity) || 0;
      }
      const nome = new Map<string, string>(((prods.data ?? []) as any[]).map((p) => [p.id, p.name]));
      return linhas.map((l) => ({
        product_id: l.product_id,
        name: nome.get(l.product_id) ?? "Produto",
        needed: l.qty,
        available: map[l.product_id] ?? 0,
      }));
    },
  });
}

export interface PosVendaOrder {
  id: string;
  order_number: string;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  cnpj: string | null;              // CNPJ/CPF do cliente (documento na venda)
  customer_ie: string | null;       // Inscrição Estadual (ou "Isento"/null)
  payment_terms: string | null;     // forma/condição de pagamento
  freight_type: string | null;      // CIF/FOB
  agreed_delivery_date: string | null; // entrega combinada na venda
  ppf_date: string | null;             // fabricar até (prazo de produção)
  ppe_date: string | null;             // expedir até
  delivery_address: string | null;
  delivery_city: string | null;
  delivery_state: string | null;
  delivery_zip: string | null;
  vendedor_name: string | null;
  vendedor_id: string | null;
  vendedor_avatar: string | null;
  subtotal: number;
  shipping_cost: number;
  discount: number;
  total: number;
  notes: string | null;
  /** Notas internas da venda (`/vender` → "Notas internas"). Mostradas à
   *  PRODUÇÃO no Rastreio (pedido do dono do processo, 29/11/2026). */
  internal_notes: string | null;
  items: PosVendaItem[];
  created_at: string;
  updated_at: string | null;
  stage_changed_at: string | null; // troca de etapa → "parado há X dias" (não poluído)
  fulfillment_stage: FulfillmentStage;
  production_done: boolean;   // OP concluída → aguardando alguém mover p/ Em Separação
  linha: string | null;
  bling_nf_id: number | null;      // NF vinculada (Faturamento/Bling) → NF finalizada
  invoice_number: string | null;   // nº da NF-e, quando emitida
  /** 1 = matriz, 2 = filial SP. É ela que diz em QUAL espelho procurar o PDF. */
  bling_conta: number | null;
  /**
   * As notas da FILIAL.
   *
   * ⚠️ Colunas próprias, e nunca `bling_nf_id`: as duas contas Bling numeram do
   * zero, e um id da conta 2 naquela coluna casaria com uma nota REAL da conta
   * 1 — nota cancelada de uma empresa derrubando venda da outra. Já foi tentado
   * e revertido.
   */
  bling2_nf_id: number | null;
  invoice2_number: string | null;
  nf2_access_key: string | null;
  bling2_nf_bonificacao_id: number | null;
  invoice2_bonificacao_number: string | null;
  nf2_bonificacao_access_key: string | null;
  // ── A SEGUNDA nota: a remessa de bonificação ──────────────────────────────
  //
  // ⚠️ Venda com brinde gera DUAS notas, e a logística precisa das duas para
  // despachar — a de venda e a de remessa em bonificação, que acompanha a caixa
  // separada. Sem estas colunas a tela avisava "caixa separada de bonificação"
  // e não tinha como entregar o documento dela.
  //
  // Elas só passaram a ter valor em 22/09/2026: até ali o `bling-sync`
  // procurava o sufixo `-BON` na observação da NF, que o Bling nunca devolve —
  // `bling_nf_bonificacao_id` era nulo em 100% dos pedidos. Hoje quem decide é
  // a natureza da operação.
  bling_nf_bonificacao_id: number | null;
  invoice_bonificacao_number: string | null;
  nf_bonificacao_access_key: string | null;
  shipment_volumes: number | null;    // volumes informados na expedição (etiqueta)
  shipment_weight_kg: number | null;  // peso bruto (kg) informado na expedição (etiqueta)
  shipment_carrier: string | null;    // transportadora do envio (etiqueta)
  shipment_quote_value: number | null; // valor cotado com a transportadora (opcional)
  status: string | null;              // 'agendado' = parcela de recorrência ainda não devida
  nf_access_key: string | null;       // chave da NF-e — junto com invoice_number, trava a edição
  scheduled_month: string | null;     // mês devido da parcela de recorrência
  recurrence_index: number | null;    // 2 de 6
  recurrence_total: number | null;
}

const SELECT_BASE =
  "id, order_number, customer_name, customer_email, customer_phone, cnpj, customer_ie, payment_terms, " +
  "freight_type, agreed_delivery_date, ppf_date, ppe_date, delivery_address, delivery_city, " +
  "delivery_state, delivery_zip, vendedor_name, vendedor_id, subtotal, shipping_cost, discount, total, " +
  "notes, internal_notes, items, created_at, updated_at, stage_changed_at, fulfillment_stage, linha, bling_nf_id, invoice_number, " +
  "shipment_volumes, shipment_weight_kg, shipment_carrier, shipment_quote_value, status, " +
  "nf_access_key, scheduled_month, recurrence_index, recurrence_total, " +
  // ⚠️ A lista é escrita À MÃO: coluna que não estiver aqui simplesmente não
  // chega, e o campo aparece vazio na tela sem erro nenhum. Foi assim que a
  // segunda nota ficou invisível para a logística.
  "bling_nf_bonificacao_id, invoice_bonificacao_number, nf_bonificacao_access_key, " +
  // ⚠️ A FILIAL (conta 2) mora em colunas PRÓPRIAS, e sem estas o Rastreio é
  // cego para ela: o pedido faturado em SP aparecia sem nota nenhuma e ficava
  // parado em "Gerar Nota Fiscal". É literalmente o que o comentário acima
  // previa, uma conta depois.
  "bling_conta, bling2_nf_id, invoice2_number, nf2_access_key, " +
  "bling2_nf_bonificacao_id, invoice2_bonificacao_number, nf2_bonificacao_access_key";
const SELECT_COLS = SELECT_BASE + ", production_done";

// Etapas terminais do rastreio (colunas que só acumulam).
const TERMINAL_STAGES = ["entregue", "cancelado"];

export interface PosVendaData {
  orders: PosVendaOrder[];
  terminalShown: number;   // finalizados carregados (dentro do período)
}

/**
 * Vendas manuais para o rastreio. NUNCA recorta os ATIVOS (carrega todos); só
 * os FINALIZADOS (entregue/cancelado) vêm pelo PERÍODO escolhido na tela (o
 * seletor de período dos apps), pela data em que foram movidos (`updated_at`).
 * Período vazio = todos os finalizados.
 *
 * ⚠️ Era `terminalDays` (30/90/"tudo") com `.limit(500)`: "Tudo" trazia os 500
 * mais recentes e dizia que era tudo. Agora pagina sem teto (`lerSemTeto`).
 */
export function usePosVendaOrders(finalizados: Periodo = intervaloDoAtalho("30d")) {
  return useQuery({
    queryKey: ["ops", "pos-venda", finalizados.from, finalizados.to],
    queryFn: async (): Promise<PosVendaData> => {
      // Dia LOCAL inteiro nas duas pontas (00:00 do início, 23:59:59 do fim).
      const desde = finalizados.from ? new Date(`${finalizados.from}T00:00:00`).toISOString() : null;
      const ate = finalizados.to ? new Date(`${finalizados.to}T23:59:59.999`).toISOString() : null;
      // Rastreio = vendas MANUAIS (Carbo Sales). Regra do external_ref:
      //  • sem external_ref → venda ainda no fluxo manual (aparece).
      //  • com external_ref (foi pro Bling p/ NF) → só aparece se for venda
      //    manual (order_number 'V…') E já tiver AVANÇADO além das etapas iniciais
      //    (nova_venda/separacao_pendente) — ou seja, está de fato no pipeline
      //    operacional (separação/NF/transporte). Assim a venda faturada segue
      //    até a entrega, mas as antigas travadas no início (faturadas por fora)
      //    não voltam. Pedidos nascidos no Bling (BLING-…) ficam de fora.
      const base = (cols: string) => db.from("carboze_orders").select(cols)
        .or("external_ref.is.null,and(order_number.like.V*,fulfillment_stage.not.in.(nova_venda,separacao_pendente))")
        .or("status.is.null,status.neq.quote");

      // Ativos: tudo que NÃO está finalizado — sem teto. (`.limit(2000)` virava
      // 1.000 no PostgREST, calado; agora pagina, com `id` de desempate.)
      const runActive = (cols: string): Promise<{ data: any[] | null; error: any }> =>
        lerSemTeto<any>(() => base(cols)
          .not("fulfillment_stage", "in", "(entregue,cancelado)")
          .order("created_at", { ascending: false }).order("id"))
          .then((data) => ({ data, error: null }), (error) => ({ data: null, error }));
      // Finalizados: só dentro do período, mais recentes primeiro — sem teto.
      const runTerminal = (cols: string): Promise<{ data: any[] | null; error: any }> =>
        lerSemTeto<any>(() => {
          let q = base(cols).in("fulfillment_stage", TERMINAL_STAGES);
          if (desde) q = q.gte("updated_at", desde);
          if (ate) q = q.lte("updated_at", ate);
          return q.order("updated_at", { ascending: false }).order("id");
        }).then((data) => ({ data, error: null }), (error) => ({ data: null, error }));

      let act = await runActive(SELECT_COLS);
      let term = await runTerminal(SELECT_COLS);
      // Resiliência: se production_done ainda não existir, tenta sem ela.
      if (act.error || term.error) {
        act = await runActive(SELECT_BASE);
        term = await runTerminal(SELECT_BASE);
        if (act.error) throw act.error;
        if (term.error) throw term.error;
        act.data = (act.data || []).map((r: any) => ({ ...r, production_done: false }));
        term.data = (term.data || []).map((r: any) => ({ ...r, production_done: false }));
      }

      // Vendas SÓ de serviço (descarbonização) NÃO entram no rastreio/logística —
      // elas seguem pelo caminho de OS/agendamento. Mistas (com produto) ficam.
      const notServiceOnly = (r: any) => {
        const its = Array.isArray(r.items) ? r.items : [];
        return !(its.length > 0 && its.every((it: any) => it?.kind === "service"));
      };
      act.data = (act.data || []).filter(notServiceOnly);
      term.data = (term.data || []).filter(notServiceOnly);

      const list = [...(act.data || []), ...(term.data || [])] as PosVendaOrder[];

      // Enriquece com a foto do vendedor (profiles.avatar_url).
      const ids = [...new Set(list.map((o) => o.vendedor_id).filter(Boolean))] as string[];
      if (ids.length) {
        const { data: profs } = await db.from("profiles").select("id, avatar_url").in("id", ids);
        const map = new Map((profs || []).map((p: any) => [p.id, p.avatar_url]));
        for (const o of list) o.vendedor_avatar = (o.vendedor_id && map.get(o.vendedor_id)) || null;
      }
      return { orders: list, terminalShown: (term.data || []).length };
    },
    refetchInterval: 60_000,
  });
}

// Tempo real do Rastreio de venda: mover um card reflete na tela de todos os
// logados ao vivo (sistema compartilhado). Assina carboze_orders + ops_shipments.
export function usePosVendaRealtime() {
  const qc = useQueryClient();
  useEffect(() => {
    const inval = () => {
      qc.invalidateQueries({ queryKey: ["ops", "pos-venda"] });
      qc.invalidateQueries({ queryKey: ["ops", "op-by-order"] });
      qc.invalidateQueries({ queryKey: ["ops", "shipments"] });
    };
    const ch = supabase
      .channel("ops-posvenda-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "carboze_orders" }, inval)
      .on("postgres_changes", { event: "*", schema: "public", table: "ops_shipments" }, inval)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [qc]);
}

// Setor atual da OP no kanban de produção (para acompanhar no pós-venda).
const OP_SECTOR: Record<string, string> = {
  rascunho: "Pedidos", planejada: "Planejada",
  aguardando_separacao: "Separação", separada: "Separação",
  aguardando_liberacao: "Envase", liberada_producao: "Envase",
  em_producao: "Envase", envase: "Envase", rotulagem: "Rotulagem",
  aguardando_confirmacao: "Qualidade", confirmada: "Qualidade",
  aguardando_qualidade: "Qualidade", qualidade_aprovada: "Qualidade",
  liberada: "Qualidade", concluida: "Concluída",
  bloqueada: "Bloqueada", cancelada: "Cancelada",
};
export const opSector = (status?: string | null) => (status && OP_SECTOR[status]) || "Pedidos";

// Progresso das OPs de um pedido (multi-item): quantas concluíram e o setor da
// OP mais atrasada (a que ainda falta mais) — é o gargalo a acompanhar.
export interface OpBrief { total: number; done: number; sector: string; }

// Ordem do pipeline de produção (menor = mais no começo = mais atrasada).
const OP_RANK: Record<string, number> = {
  rascunho: 0, planejada: 1, aguardando_separacao: 2, separada: 3,
  aguardando_liberacao: 4, liberada_producao: 5, em_producao: 6, envase: 6,
  rotulagem: 7, aguardando_confirmacao: 8, confirmada: 8, aguardando_qualidade: 8,
  qualidade_aprovada: 9, liberada: 9,
};

/** OPs vinculadas a cada pedido (source_order_id) — progresso e setor gargalo. */
export function useOpsBySource(orderIds: string[], enabled: boolean) {
  const ids = [...new Set(orderIds.filter(Boolean))] as string[];
  return useQuery({
    queryKey: ["ops", "op-by-order", [...ids].sort()],
    enabled: enabled && ids.length > 0,
    queryFn: async (): Promise<Record<string, OpBrief>> => {
      const opRows = await lerPorIdsSemTeto<any>(ids, (lote) => db
        .from("production_orders").select("source_order_id, op_status")
        .in("source_order_id", lote).order("id"));
      const agg: Record<string, { total: number; done: number; minRank: number; minStatus: string | null; blocked: boolean }> = {};
      for (const r of opRows) {
        const oid = r.source_order_id as string | null;
        if (!oid) continue;
        if (r.op_status === "cancelada") continue; // cancelada não conta
        const a = (agg[oid] ??= { total: 0, done: 0, minRank: Infinity, minStatus: null, blocked: false });
        a.total++;
        if (r.op_status === "concluida") { a.done++; continue; }
        if (r.op_status === "bloqueada") a.blocked = true;
        const rk = OP_RANK[r.op_status] ?? 5;
        if (rk < a.minRank) { a.minRank = rk; a.minStatus = r.op_status; }
      }
      const map: Record<string, OpBrief> = {};
      for (const [oid, a] of Object.entries(agg)) {
        if (a.total === 0) continue; // só OPs canceladas → sem badge de produção
        map[oid] = {
          total: a.total, done: a.done,
          sector: a.blocked ? "Bloqueada" : a.minStatus ? opSector(a.minStatus) : "Concluída",
        };
      }
      return map;
    },
    refetchInterval: 30_000,
  });
}

// Garante uma OP (production_orders) para o pedido que entrou em "Criar Ordem de
// Produção". Não duplica: se já existe OP vinculada ao pedido, não cria de novo.
// A OP nasce em "rascunho" (coluna Backlog do kanban de produção), vinculada ao
// pedido via source_order_id. sku_id fica nulo (o item da venda é texto livre; o
// PCP escolhe o SKU/BOM depois). Os campos legados (product_code/quantity/status)
// são exigidos pelo schema antigo.
async function ensureProductionOrderForOrder(orderId: string): Promise<boolean> {
  const existing = await db
    .from("production_orders").select("id").eq("source_order_id", orderId).limit(1);
  if (existing.data && existing.data.length) return false; // já tem OP → não duplica

  const ord = await db
    .from("carboze_orders")
    .select("order_number, customer_name, items, ppf_date, next_delivery_date")
    .eq("id", orderId).single();
  if (ord.error || !ord.data) throw ord.error ?? new Error("Pedido não encontrado");

  const items: any[] = Array.isArray(ord.data.items) ? ord.data.items : [];
  // need_date = PPF (fabricar até) quando houver prazo definido na venda.
  const need = ord.data.ppf_date || ord.data.next_delivery_date || null;
  const baseNote = `Gerada do pós-venda · pedido ${ord.data.order_number ?? ""} · ${ord.data.customer_name ?? ""}`.trim();

  // UMA OP por item do pedido — cada uma com seu produto (BOM/checagem de material
  // funcionam) e sua quantidade. Pedido sem itens → uma OP genérica (sem vínculo).
  // O pedido só fica "produzido" quando TODAS as OPs concluírem (trigger op_conclude).
  // Itens de serviço (descarbonização) NÃO geram OP — pulam a produção.
  const producible = items.filter((it) => it?.kind !== "service");
  // Pedido só de serviço (sem item produzível) não cria OP nenhuma.
  if (items.length > 0 && producible.length === 0) return false;

  // ⚠️ A OP é do produto FÍSICO (ver `itensParaEstoque`): "CarboZé 100ml - PDV"
  // e o gêmeo de bonificação se produzem como CarboZé 100ml. Item sem produto
  // vinculado continua virando OP própria pelo nome, como antes.
  const fisicos = await itensParaEstoque(producible);
  const nomes = fisicos.length
    ? await db.from("mrp_products").select("id, name").in("id", fisicos.map((f) => f.product_id))
    : { data: [], error: null };
  if (nomes.error) throw nomes.error;
  const nomeDe = new Map<string, string>(((nomes.data ?? []) as any[]).map((p) => [p.id, p.name]));
  const semVinculo = producible.filter((it) => !it?.product_id);
  const source: { product_id: string | null; qty: number; label: string }[] = [
    ...fisicos.map((f) => ({ product_id: f.product_id, qty: Math.ceil(f.qty) || 1, label: nomeDe.get(f.product_id) ?? "Produto" })),
    ...semVinculo.map((it) => ({ product_id: null, qty: Number(it.quantity) || 1, label: String(it.name ?? "Produto") })),
  ];
  if (!source.length) source.push({ product_id: null, qty: 1, label: `Pedido ${ord.data.order_number ?? ""}`.trim() });
  const rows = source.map((it) => {
    const qty = it.qty;
    const label = it.label;
    return {
      sku_id: null,
      product_id: it.product_id,
      planned_quantity: qty,
      need_date: need,                 // prazo herdado do pedido (KPI "Atrasadas")
      op_status: "rascunho",           // → coluna Backlog
      demand_source: "venda",
      priority: 3,
      quality_result: "pendente",
      source_order_id: orderId,
      deviation_notes: baseNote,
      product_code: label,
      quantity: qty,
      status: "pending",
    };
  });

  const ins = await db.from("production_orders").insert(rows);
  if (ins.error) throw ins.error;
  return true;
}

// Garante uma remessa (ops_shipments) para o pedido SEPARADO, ligada por order_id.
// Não duplica (índice único em order_id). Cliente, destino e nº de itens vêm do
// próprio pedido — acaba a redigitação manual do "Nova Remessa".
async function ensureShipmentForOrder(orderId: string): Promise<boolean> {
  const existing = await db
    .from("ops_shipments").select("id").eq("order_id", orderId).limit(1);
  if (existing.data && existing.data.length) return false; // já tem remessa → não duplica

  const ord = await db
    .from("carboze_orders")
    .select("order_number, customer_name, delivery_address, delivery_city, delivery_state, delivery_zip, items")
    .eq("id", orderId).single();
  if (ord.error || !ord.data) throw ord.error ?? new Error("Pedido não encontrado");

  const items: any[] = Array.isArray(ord.data.items) ? ord.data.items : [];
  const itemCount = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  // Destino completo (logradouro · cidade/UF · CEP) — pra gerar etiqueta/coleta
  // sem reabrir o pedido.
  const cidadeUf = [ord.data.delivery_city, ord.data.delivery_state].filter(Boolean).join("/");
  const destino = [ord.data.delivery_address, cidadeUf, ord.data.delivery_zip ? `CEP ${ord.data.delivery_zip}` : null]
    .filter(Boolean).join(" · ") || null;
  const { data: auth } = await db.auth.getUser();

  const ins = await db.from("ops_shipments").insert({
    order_id: orderId,
    order_number: ord.data.order_number ?? null,
    customer: ord.data.customer_name ?? null,
    destination: destino,
    items: itemCount,
    status: "separado",             // acabou de ser separado; pronto pra despachar
    created_by: auth?.user?.id ?? null,
  });
  if (ins.error) throw ins.error;
  return true;
}

// Etapas ANTERIORES à separação (estoque ainda não deveria estar deduzido).
// Voltar o card para uma delas — ou cancelar — precisa ESTORNAR a dedução.
const PRE_SEPARADO_STAGES = new Set<FulfillmentStage>([
  "nova_venda", "separacao_pendente", "criar_op", "separando", "cancelado",
]);

export function useUpdateFulfillmentStage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, stage, volumes, weightKg }: { id: string; stage: FulfillmentStage; volumes?: number | null; weightKg?: number | null }) => {
      const patch: Record<string, unknown> = { fulfillment_stage: stage, updated_at: new Date().toISOString() };
      // Volumes/peso da etiqueta: gravados ao SEPARAR (só sobrescreve quando veio valor).
      if (stage === "separado") {
        if (volumes !== undefined) patch.shipment_volumes = volumes;
        if (weightKg !== undefined) patch.shipment_weight_kg = weightKg;
      }
      // ⚠️ CANCELAR AQUI PRECISA CANCELAR O PEDIDO, não só mover o card.
      //
      // `fulfillment_stage` é a etapa logística; `status` é o que TODA a
      // métrica lê — carbo_vendas_metrica filtra `status not in
      // ('quote','cancelled')`. Mexer só na etapa deixava a venda cancelada
      // na tela e VIVA no faturamento: uma de R$ 19.468 aparecia como
      // "Cancelado" no Rastreio e continuava somando no Dashboard Comercial.
      if (stage === "cancelado") {
        patch.status = "cancelled";
      } else {
        // Reabrir devolve o pedido para a fila — mas SÓ se ele estava
        // cancelado. Sem essa leitura, arrastar um pedido já faturado o
        // rebaixaria para 'pending' e apagaria o faturamento dele.
        const atual = await db.from("carboze_orders").select("status").eq("id", id).maybeSingle();
        if (atual.data?.status === "cancelled") patch.status = "pending";
      }
      const { error } = await db
        .from("carboze_orders")
        .update(patch)
        .eq("id", id);
      if (error) throw error;
      // Ao entrar em "Criar Ordem de Produção", nasce a OP no Backlog (sem duplicar).
      let opCreated = false;
      let opError: string | null = null;
      if (stage === "criar_op") {
        try { opCreated = await ensureProductionOrderForOrder(id); }
        catch (e) { opError = e instanceof Error ? e.message : String(e); console.error("[pos-venda] falha ao criar OP:", e); }
      }
      // Ao SEPARAR, deduz o estoque real do HUB-RN (idempotente no banco).
      // B8: o erro NÃO é mais engolido — propaga e mostra toast de falha; e a RPC
      // retorna quantas linhas deduziu, para avisar quando deduz ZERO (pedido sem
      // produto vinculado) em vez de mentir "estoque deduzido".
      let deductedLines: number | null = null;
      let shipmentCreated = false;
      let shipmentFailed = false;
      if (stage === "separado") {
        const rr = await db.rpc("pos_venda_deduct_stock", { p_order_id: id });
        if (rr.error) throw rr.error;
        deductedLines = typeof rr.data === "number" ? rr.data : null;
        // Cria a remessa já ligada ao pedido (não trava a separação se falhar,
        // mas AVISA — senão o pedido fica separado sem remessa e ninguém vê).
        try { shipmentCreated = await ensureShipmentForOrder(id); }
        catch (e) { shipmentFailed = true; console.error("[pos-venda] falha ao criar remessa:", e); }
      }
      // B9: voltar de "Separado" (ou cancelar) ESTORNA a dedução (idempotente).
      let restoredLines: number | null = null;
      if (PRE_SEPARADO_STAGES.has(stage)) {
        const rr = await db.rpc("pos_venda_restore_stock", { p_order_id: id });
        if (rr.error) throw rr.error;
        restoredLines = typeof rr.data === "number" ? rr.data : null;
      }
      // Espelha o status de expedição na remessa ligada (se houver). Não bloqueia.
      if (stage === "em_transporte" || stage === "entregue" || stage === "cancelado") {
        const su = await db.from("ops_shipments")
          .update({ status: stage, updated_at: new Date().toISOString() })
          .eq("order_id", id);
        if (su.error) console.error("[pos-venda] falha ao sincronizar remessa:", su.error);
      }
      return { stage, opCreated, opError, deductedLines, restoredLines, shipmentCreated, shipmentFailed };
    },
    // O card muda de coluna NO CLIQUE/soltar. Antes ele voltava para a coluna
    // de origem e só pulava depois da gravação + dedução/estorno + releitura
    // do quadro inteiro — o arraste parecia "travado". ⚠️ Os portões (estoque,
    // NF, volumes) continuam ANTES daqui, no `requestStage`: só chega a esta
    // mutação o que já foi confirmado. Errou no banco ⇒ volta e avisa.
    onMutate: async ({ id, stage }) => {
      await qc.cancelQueries({ queryKey: ["ops", "pos-venda"] });
      const antes = qc.getQueriesData<PosVendaData>({ queryKey: ["ops", "pos-venda"] });
      qc.setQueriesData<PosVendaData>({ queryKey: ["ops", "pos-venda"] }, (d) =>
        d ? { ...d, orders: d.orders.map((o) => (o.id === id ? { ...o, fulfillment_stage: stage } : o)) } : d);
      return { antes };
    },
    onSettled: (_res, err, _vars, ctx) => {
      if (err && ctx?.antes) for (const [chave, dado] of ctx.antes) qc.setQueryData(chave, dado);
      if (err) qc.invalidateQueries({ queryKey: ["ops", "pos-venda"] });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["ops", "pos-venda"] });
      qc.invalidateQueries({ queryKey: ["ops", "production-orders"] });
      qc.invalidateQueries({ queryKey: ["ops", "hubrn-stock"] });
      qc.invalidateQueries({ queryKey: ["ops", "shipments"] });
      if (res?.opError) toast.error("Etapa mudou, mas falhou ao criar a OP: " + res.opError, { duration: 10000 });
      else if (res?.opCreated) toast.success("Etapa atualizada · OP(s) criada(s) no Backlog (uma por item).");
      else if (res?.stage === "separado") {
        if (res.shipmentFailed) {
          toast.error("Separado, mas FALHOU ao criar a remessa na Logística — crie manualmente ou volte e separe de novo.", { duration: 12000 });
          return;
        }
        const remessa = res.shipmentCreated ? " · remessa criada na Logística" : "";
        if (res.deductedLines === 0) toast.warning("Separado, mas nada foi deduzido agora (já deduzido antes, ou o pedido não tem produto vinculado)." + remessa, { duration: 8000 });
        else toast.success("Separado · estoque deduzido do HUB-RN" + remessa + ".");
      }
      else if (res?.restoredLines && res.restoredLines > 0) toast.success("Etapa atualizada · estoque estornado para o HUB-RN.");
      else toast.success("Etapa atualizada.");
    },
    onError: (e: Error) => toast.error("Erro ao atualizar etapa: " + e.message),
  });
}

// Grava volumes/peso bruto (etiqueta) no card SEM mexer na etapa — usado ao
// emitir a etiqueta, quando o operador ajusta os valores fora do fluxo "Separado".
// Caminho simples e direto (não interfere na dedução de estoque do separado).
export function useUpdateShipmentInfo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, volumes, weightKg, carrier, quoteValue }: { id: string; volumes?: number | null; weightKg?: number | null; carrier?: string | null; quoteValue?: number | null }) => {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      // `undefined` = campo não veio nesta chamada (não mexe). `null` = veio
      // vazio de propósito (limpa). A distinção importa porque os dados de
      // expedição agora são preenchidos em DOIS momentos: volumes/peso ao
      // separar, transportadora/cotação ao gerar a NF.
      if (volumes !== undefined) patch.shipment_volumes = volumes;
      if (weightKg !== undefined) patch.shipment_weight_kg = weightKg;
      if (carrier !== undefined) patch.shipment_carrier = carrier;
      if (quoteValue !== undefined) patch.shipment_quote_value = quoteValue;
      const { error } = await db.from("carboze_orders").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ops", "pos-venda"] }),
    onError: (e: Error) => toast.error("Erro ao salvar dados de expedição: " + e.message),
  });
}
