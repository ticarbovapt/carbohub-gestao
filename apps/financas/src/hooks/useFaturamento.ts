import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { lerSemTeto } from "@carbo/shell";
import type { OrderItem } from "@/hooks/useCarbozeOrders";
import { STATUS_COM_NF_POSSIVEL } from "@/lib/statusPedido";

// Item do pedido com os campos usados no detalhe (desconto por linha,
// bonificação, código). Vêm no jsonb `items` de carboze_orders; só faltavam
// tipados. Espelha o VendaItem do CRM (useCarbozeVendas).
export interface FaturamentoItem extends OrderItem {
  product_code?: string | null;
  bonus_quantity?: number;
  discount_type?: string;   // 'percent' | 'value' | 'none'
  discount_value?: number;  // número digitado (% ou R$)
  discount_amount?: number; // R$ abatido na linha
  /** Linha de bonificação (produto entregue de graça). */
  is_bonificacao?: boolean;
  /** 'service' = descarbonização (CarboVAPT). */
  kind?: string | null;
}

/**
 * Pedido só de serviço (CarboVAPT): a nota dele é NFS-e pelo Portal Nacional,
 * não NF-e pelo Bling. Mesma regra do `so_servico` do `useVendas` e da RPC
 * `carbo_nfse_emissao_reservar` — todo item `kind = 'service'`.
 */
export function soServico(items: FaturamentoItem[] | null | undefined): boolean {
  const l = items ?? [];
  return l.length > 0 && l.every((i) => i?.kind === "service");
}

/**
 * O pedido tem item bonificado?
 *
 * ⚠️ Enquanto o fluxo de DUAS notas não existir, isto BLOQUEIA o envio ao
 * Bling. Hoje o `bling-sync` cria um pedido só, e a bonificação sairia dentro
 * da nota paga — mas a natureza dela é "Remessa em bonificação, doação ou
 * brinde", que é outro pedido no Bling (natureza é do pedido, não da nota).
 * Emitir junto produz um documento fiscal errado, e nota emitida errada se
 * corrige com cancelamento e retrabalho no contador — bem mais caro que um
 * botão travado.
 *
 * Lê os DOIS modelos: `is_bonificacao` (linha própria, atual) e
 * `bonus_quantity` (quantidade extra na linha paga, histórico).
 */
/**
 * O pedido ainda tem nota faltando?
 *
 * Com bonificação são DUAS: a do pedido pago e a remessa de brinde. Enquanto
 * qualquer uma faltar, o pedido continua na fila — foi assim que a nota de
 * bonificação deixaria de existir sem deixar rastro.
 */
export function faltaAlgumaNF(o: {
  bling_conta?: number | null;
  bling_nf_id: number | null;
  bling_nf_bonificacao_id: number | null;
  bling2_nf_id?: number | null;
  bling2_nf_bonificacao_id?: number | null;
  items: FaturamentoItem[];
}): boolean {
  // ⚠️ A nota mora em colunas diferentes conforme a conta. Olhar só as da
  // matriz manteria todo pedido faturado em SP na fila para sempre.
  const naFilial = o.bling_conta === 2;
  const nf    = naFilial ? o.bling2_nf_id : o.bling_nf_id;
  const nfBon = naFilial ? o.bling2_nf_bonificacao_id : o.bling_nf_bonificacao_id;
  if (!nf) return true;
  return temBonificacao(o.items) && !nfBon;
}

export function temBonificacao(items: FaturamentoItem[] | null | undefined): boolean {
  return (items ?? []).some(
    (i) => i.is_bonificacao === true || (Number(i.bonus_quantity) || 0) > 0,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Fila de Faturamento — pedidos registrados no Sales/Controle (carboze_orders)
// que ainda NÃO têm Nota Fiscal vinculada. O financeiro emite a NF no Bling a
// partir daqui. Mesma tabela e fluxo do Controle (apps compartilham o Supabase).
// ─────────────────────────────────────────────────────────────────────────────

export interface FaturamentoOrder {
  id: string;
  order_number: string;
  created_at: string;
  sale_date: string | null;
  customer_name: string;
  /** Notas internas da venda (`/vender`). Nunca vão ao cliente nem à NF. */
  internal_notes?: string | null;
  // Dados do cliente para o detalhe (nomes reais das colunas em carboze_orders).
  cnpj: string | null;
  customer_ie: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  delivery_address: string | null;
  delivery_city: string | null;
  delivery_state: string | null;
  delivery_zip: string | null;
  items: FaturamentoItem[];
  subtotal: number;
  shipping_cost: number;
  discount: number;
  discount_percent: number | null;
  total: number;
  status: string;
  vendedor_id: string | null;
  vendedor_name: string | null;
  external_ref: string | null;
  /** 'online' = marketplace (Nuvemshop, Meli, Amazon…). Vem da ponte do Bling 2
   *  e é o que separa a fila de faturamento do time da do e-commerce. */
  segmento: string | null;
  source_file: string | null;
  // Observação importada do pedido do Bling. Quando um pedido BLING-… traz aqui
  // o nº de uma venda do sistema (V…), ele é o MESMO pedido — a tela o esconde
  // pra não duplicar (a NF casa com a venda do sistema).
  notes: string | null;
  // Fiscal / PO
  ie: string | null;
  po_number: string | null;
  po_date: string | null;
  // Endereço de faturamento (jsonb: logradouro/numero/bairro/cidade/uf/cep).
  billing_address: Record<string, unknown> | null;
  billing_city: string | null;
  billing_state: string | null;
  billing_zip: string | null;
  billing_contact_name: string | null;
  billing_contact_email: string | null;
  payment_terms: string | null;
  freight_type: "CIF" | "FOB" | null;
  // Prazos de entrega combinados (usados no detalhe).
  agreed_delivery_date: string | null;
  ppf_date: string | null;
  ppe_date: string | null;
  // Expedição — preenchida no Rastreio de venda (Carbo Ops), ao separar e ao
  // gerar a NF. O Financeiro precisa destes números para conferir contra a
  // nota: volumes e peso vão no corpo da NF-e e a transportadora no transporte.
  shipment_volumes: number | null;
  shipment_weight_kg: number | null;
  shipment_carrier: string | null;
  shipment_quote_value: number | null;
  buyer_notes: string | null;
  general_notes: string | null;
  // NF linkage
  bling_nf_id: number | null;
  bling_nf_bonificacao_id: number | null;
  invoice_bonificacao_number: string | null;
  /** Filial SP: colunas próprias porque os dois Blings numeram do zero e
   *  reaproveitar bling_nf_id faria id de uma casar com nota real da outra. */
  bling_conta: number | null;
  bling2_nf_id: number | null;
  bling2_nf_bonificacao_id: number | null;
  invoice2_number: string | null;
  nf_access_key: string | null;
  invoice_number: string | null;
  // Situação da nota NO BLING. Sem isto a tela pintava toda NF de verde e
  // uma nota cancelada aparecia como faturamento normal.
  nf_situacao: string | null;
  nf_valida: boolean;
  // Etapa no funil de Pós-venda (Carbo Ops). O botão "Criar no Bling" só libera
  // quando o card chega em "gerar_nf"; antes disso mostramos onde ele está.
  fulfillment_stage: string | null;
}

export interface FaturamentoParams {
  month: Date;
  search?: string;
  showAll?: boolean;
}

export function useFaturamento({ month, search = "", showAll = false }: FaturamentoParams) {
  const monthKey = `${month.getFullYear()}-${month.getMonth() + 1}`;
  // Sanitiza o termo para não quebrar a sintaxe do filtro .or do PostgREST
  const term = search.trim().replace(/[,()]/g, " ").trim();

  return useQuery({
    queryKey: ["faturamento", monthKey, term, showAll],
    queryFn: async () => {
      // Busca: a RPC procura por cliente, CNPJ/CPF (só números serve), nº do
      // pedido, NF, pedido de compra, cidade, telefone, CEP, e-mail, IE e
      // vendedor, em TODO o histórico (20261095). O `!showAll` é a MESMA régua
      // grosseira do filtro do banco logo abaixo, aplicada no resultado.
      if (term) {
        const { data, error } = await (supabase as any).rpc("carbo_faturamento_busca", {
          p_termo: term, p_status: STATUS_COM_NF_POSSIVEL, p_limit: 500,
        });
        // ⚠️ A RPC falhou (ainda não criada, ou quebrada) ⇒ cai na busca
        // antiga em vez de deixar a busca morta — e o erro vai para o console,
        // nunca some calado. Aconteceu no 1º dia: `status` é enum em produção.
        if (error) console.error("[faturamento] busca nova falhou, usando a antiga:", error);
        else {
          return ((data ?? []) as any[])
            .filter((row) => showAll || row.bling_nf_id == null || row.bling_nf_bonificacao_id == null
              || row.bling2_nf_id == null || row.bling2_nf_bonificacao_id == null)
            .map((row) => ({
              ...row,
              items: Array.isArray(row.items) ? (row.items as unknown as FaturamentoItem[]) : [],
            })) as FaturamentoOrder[];
        }
      }

      const montar = () => {
        let query = supabase
          // carbo_vendas_metrica em vez de carboze_orders: ela já traz a
          // situação da NF resolvida (nf_situacao / nf_valida). Ler a tabela
          // crua obrigaria a repetir aqui a regra de "nota que vale", que é a
          // mesma que o resto do sistema usa — e regra repetida diverge.
          .from("carbo_vendas_metrica")
          .select("*")
          .in("status", STATUS_COM_NF_POSSIVEL)   // ⚠️ uma lista só — ver lib/statusPedido.ts
          .order("created_at", { ascending: false })
          .order("id");

        if (!showAll) {
          // ⚠️ Pedido com bonificação precisa de DUAS notas. Filtrar só por
          // `bling_nf_id is null` tirava o pedido da fila assim que a PRIMEIRA
          // chegasse — a de bonificação ficaria sem ser emitida e ninguém veria.
          // Por isso o filtro do banco só derruba o caso simples; o caso com
          // bonificação é resolvido no cliente, por `faltaAlgumaNF`.
          // O filtro do banco é grosseiro de propósito (derruba só o caso
          // simples e barato); quem decide de verdade é `faltaAlgumaNF` no
          // cliente, que sabe de qual conta é o pedido.
          query = query.or(
            "bling_nf_id.is.null,bling_nf_bonificacao_id.is.null," +
            "bling2_nf_id.is.null,bling2_nf_bonificacao_id.is.null",
          );
        }

        if (term) {
          // Busca global: ignora o mês e vasculha o banco inteiro (limitado por segurança)
          query = query
            .or(`customer_name.ilike.%${term}%,order_number.ilike.%${term}%`)
            .limit(300);
        } else {
          // Sem busca: limita ao mês selecionado (filtro no servidor)
          const yr = month.getFullYear();
          const mo = month.getMonth();
          const start = new Date(yr, mo, 1).toISOString();
          const end = new Date(yr, mo + 1, 0, 23, 59, 59).toISOString();
          query = query.gte("created_at", start).lte("created_at", end);
        }
        return query;
      };

      // ⚠️ O mês passa de 1.000 pedidos (500 vendas/semana) e o PostgREST corta
      // calado: sem busca, lê todas as páginas. A busca já tem teto explícito.
      let data: any[];
      if (term) {
        const { data: d, error } = await montar();
        if (error) throw error;
        data = d ?? [];
      } else {
        data = await lerSemTeto<any>(montar);
      }

      return (data || []).map((row: any) => ({
        ...row,
        items: Array.isArray(row.items) ? (row.items as unknown as FaturamentoItem[]) : [],
      })) as FaturamentoOrder[];
    },
    refetchInterval: 60_000,
  });
}

// O supabase-js, quando a Edge Function responde 4xx/5xx, empacota tudo num
// FunctionsHttpError genérico ("non-2xx status code") e NÃO expõe o corpo — que
// é onde a função devolve o motivo real ({ success:false, error:"..." }).
// Aqui abrimos o Response guardado em error.context e extraímos essa mensagem.
async function extractFnError(error: any, fallback: string): Promise<string> {
  const ctx = error?.context;
  if (ctx && typeof ctx.json === "function") {
    try {
      const body = await ctx.clone().json();
      if (body?.error) return String(body.error);
    } catch { /* corpo não-JSON — ignora */ }
  }
  return error?.message || fallback;
}

export interface BlingEndereco {
  endereco?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cep?: string;
  municipio?: string;
  uf?: string;
}

export interface BlingContactToCreate {
  nome: string;
  fantasia?: string;
  tipo: "F" | "J" | "E";
  numeroDocumento: string;
  ie?: string;
  indicadorIe?: 1 | 2 | 9;
  email?: string;
  telefone?: string;
  endereco?: { geral?: BlingEndereco };
}

export interface BlingPreview {
  dry_run: true;
  order_number: string;
  customer_name: string;
  contact_found: boolean;
  contact_id: number | null;
  contact_source: string;
  // Quando o cliente não existe no Bling, o pré-cadastro que será criado ao confirmar.
  will_create_contact?: boolean;
  contact_to_create?: BlingContactToCreate | null;
  items_summary: Array<{ name: string; matched: boolean; codigo: string }>;
  // Pagamento resolvido: o que foi escolhido na venda + a forma casada no Bling.
  payment_summary?: { escolhido: string | null; forma_bling: string | null; parcelas: number };
  warnings: string[];
  payload: Record<string, any>;
}

/** Cria o pedido de venda no Bling (com o nº do pedido na observação, p/ vínculo automático da NF). */
export function useCreateBlingPedido() {
  const queryClient = useQueryClient();

  return useMutation({
    // `contact` = cadastro conferido/editado na tela de confirmação (só usado
    // quando o cliente não existe no Bling). Se ausente, o servidor monta do pedido.
    mutationFn: async ({ orderId, contact, conta }: {
      orderId: string; contact?: BlingContactToCreate | null; conta?: 1 | 2;
    }) => {
      const { data, error } = await supabase.functions.invoke("bling-sync", {
        // ⚠️ `conta` explícita. O servidor tem default 1, mas mandar sempre
        // evita que uma mudança de default do outro lado troque a empresa
        // emitente sem ninguém perceber.
        body: {
          entity: "create_order", order_id: orderId, conta: conta ?? 1,
          ...(contact ? { contact } : {}),
        },
      });
      if (error) throw new Error(await extractFnError(error, "Erro ao criar pedido no Bling"));
      if (data && data.success === false) throw new Error(data.error || "Erro ao criar pedido no Bling");
      return data;
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["faturamento"] });
      queryClient.invalidateQueries({ queryKey: ["carboze-orders"] });
      const num = data?.data?.numero || data?.data?.id || "";
      toast.success(
        `Pedido criado no Bling${num ? ` (nº ${num})` : ""}! Abrindo o Bling — confira e emita a NF-e (o pedido está no topo da lista).`,
        {
          duration: 9000,
          // Aba já abre sozinha no clique de confirmar; este botão é só um reforço
          // caso o navegador tenha bloqueado a aba.
          action: { label: "Abrir Bling →", onClick: () => window.open("https://www.bling.com.br/vendas.php", "_blank", "noopener") },
        }
      );
    },
    onError: (err: Error) => toast.error(err.message, { duration: 12000 }),
  });
}

/** Pré-visualiza o payload (dry-run) antes de enviar ao Bling. */
export function usePreviewBlingPedido() {
  return useMutation({
    mutationFn: async (
      { orderId, conta }: { orderId: string; conta?: 1 | 2 },
    ): Promise<BlingPreview> => {
      const { data, error } = await supabase.functions.invoke("bling-sync", {
        body: { entity: "create_order", order_id: orderId, dry_run: true, conta: conta ?? 1 },
      });
      if (error) throw new Error(await extractFnError(error, "Erro ao gerar pré-visualização"));
      if (data && data.success === false) throw new Error(data.error || "Erro ao gerar pré-visualização");
      return data as BlingPreview;
    },
    onError: (err: Error) => toast.error(err.message),
  });
}
