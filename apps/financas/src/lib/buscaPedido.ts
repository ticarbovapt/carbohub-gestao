import { supabase } from "@/integrations/supabase/client";

// ─────────────────────────────────────────────────────────────────────────────
// A busca do contas a receber acha o título pelo NÚMERO DO PEDIDO
// (pedido do dono do processo, 16/12/2026: o título do Bling do pedido
// 2000019749545722, do Mercado Livre, não aparecia ao buscar esse número).
//
// ⚠️ O título do Bling NÃO guarda o pedido de origem (`origem.id = 0` no medido),
// então o elo é o CLIENTE: o número leva ao pedido no Bling (nº do Bling, nº da
// loja — ML, Amazon, PayT…) ou ao pedido do sistema (`V…`, `BLING-…`, pelo
// `external_ref`), o pedido leva ao contato do Bling, e o contato leva aos
// títulos dele. Os títulos do cliente aparecem todos; o do pedido está entre eles.
// ⚠️ Cada conta Bling numera do zero: o contato da matriz só procura título da
// matriz, o da filial só da filial.
// ⚠️ Leitura AUXILIAR: falhou, a busca segue pelos campos de texto — nunca
// esvazia a lista por causa disso.
// ─────────────────────────────────────────────────────────────────────────────

const db = supabase as unknown as { from: (t: string) => any };

const TETO = 200;

/** Parece número de pedido? (≥ 4 dígitos, com ou sem prefixo) */
export function pareceNumeroDePedido(busca: string): boolean {
  return /\d{4,}/.test(busca) && !/\s/.test(busca.trim());
}

const lista = (r: any): any[] => (r && !r.error && Array.isArray(r.data) ? r.data : []);

/** Contatos do Bling (da conta pedida) dos pedidos que casam com o número. */
async function contatosDoPedido(busca: string, conta: 1 | 2): Promise<number[]> {
  const b = busca.trim();
  const prefixo = conta === 1 ? "bling-" : "bling2-";
  const tabela = conta === 1 ? "bling_orders" : "bling2_orders";
  // "BLING-1795" / "BLING2-168" → o nº do pedido no Bling daquela conta.
  const m = b.match(/^bling(2)?-(\d+)$/i);
  const numeroBling = m ? ((m[1] ? 2 : 1) === conta ? m[2] : null) : /^\d+$/.test(b) ? b : null;

  // O pedido do sistema (V…, BLING-…) aponta o pedido no Bling pelo external_ref.
  const sistema = lista(await db.from("carboze_orders").select("external_ref").ilike("order_number", b).limit(20));
  const idsBling = sistema
    .map((o) => String(o.external_ref ?? ""))
    .filter((r) => r.startsWith(prefixo))
    .map((r) => r.slice(prefixo.length))
    .filter((r) => /^\d+$/.test(r));

  const termos: string[] = [`numero_loja.eq.${b}`];
  if (numeroBling) termos.push(`numero.eq.${numeroBling}`);
  if (b.length >= 6) termos.push(`numero_loja.ilike.%${b}%`);   // PAYT_<loja>_<transação>
  if (idsBling.length) termos.push(`bling_id.in.(${idsBling.join(",")})`);
  const pedidos = lista(await db.from(tabela).select("contato_id").or(termos.join(",")).limit(TETO));
  return [...new Set(pedidos.map((p) => Number(p.contato_id)).filter((n) => Number.isFinite(n) && n > 0))];
}

/**
 * Os `bling_id` dos títulos a RECEBER do cliente daquele pedido, na conta
 * pedida. Vazio quando a busca não parece número, nada casa ou a leitura falha.
 */
export async function titulosReceberDoPedido(busca: string, conta: 1 | 2): Promise<number[]> {
  if (!pareceNumeroDePedido(busca)) return [];
  try {
    const contatos = await contatosDoPedido(busca, conta);
    if (!contatos.length) return [];
    const tabela = conta === 1 ? "bling_contas_receber" : "bling2_contas_receber";
    const coluna = conta === 1 ? "contato_id" : "cliente_id";
    const titulos = lista(await db.from(tabela).select("bling_id").in(coluna, contatos.slice(0, 50)).limit(TETO));
    return [...new Set(titulos.map((t) => Number(t.bling_id)).filter((n) => Number.isFinite(n) && n > 0))];
  } catch {
    return [];
  }
}
