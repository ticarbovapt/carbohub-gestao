// Fixtures da área "pdvs" (ver areas.ts): a tela de Pontos de Venda, CÓPIA da
// do Sales (08/12/2026) — os dados são os mesmos do harness de lá.
// Tudo FICTÍCIO — nenhum ponto, CNPJ ou pessoa real.
import { U } from "./pessoas";

const agora = Date.now();
const min = (m: number) => new Date(agora - m * 60000).toISOString();
const dia = (d: number) => new Date(agora - d * 864e5).toISOString().slice(0, 10);

// ── Pontos de Venda (carbo_pdvs_painel) ─────────────────────────────────────
const mix = (a: string, b: string, c: string, pa: number | null = null, pb: number | null = null, pc: number | null = null) => ({
  "10ml": { oferece: a, preco: pa }, "100ml": { oferece: b, preco: pb }, "1l": { oferece: c, preco: pc },
});
const pdv = (o: Record<string, unknown>) => ({
  legal_name: null, address_zip: null, contact_name: null, contact_phone: null, email: null, notes: null,
  created_at: min(90 * 1440), updated_at: min(1440), opened_at: null, is_micro: false, micro_desde: null,
  owner_seller_id: null, owner_seller_name: null, pedidos: 0, total_comprado: 0, ultima_compra: null,
  primeira_compra: null, sem_documento: false, mix: {}, ...o,
  cnpj_digits: String(o.cnpj ?? "").replace(/\D/g, ""),
});
const PDVS = [
  pdv({ id: "p1", pdv_code: "PDV-0012", name: "Posto Ponta Negra", legal_name: "Ponta Negra Comércio de Combustíveis Ltda", cnpj: "11222333000181", address_street: "Av. Engenheiro Roberto Freire, 1200 – Ponta Negra", address_city: "Natal", address_state: "RN", address_zip: "59090000", contact_name: "Sr. Carlos", contact_phone: "(84) 99876-1122", status: "active", opened_at: dia(320), owner_seller_id: U.colab.id, owner_seller_name: U.colab.full_name, pedidos: 9, total_comprado: 14820, ultima_compra: dia(6), primeira_compra: dia(300), mix: mix("sim", "sim", "nao", 12.9, 34.9) }),
  pdv({ id: "p2", pdv_code: "PDV-0027", name: "Auto Posto Planalto", legal_name: "Planalto Derivados de Petróleo Ltda", cnpj: "22333444000172", address_street: "Rua das Acácias, 455 – Planalto", address_city: "Natal", address_state: "RN", address_zip: "59073100", status: "active", opened_at: dia(200), owner_seller_id: U.vend2.id, owner_seller_name: U.vend2.full_name, pedidos: 5, total_comprado: 7640, ultima_compra: dia(19), primeira_compra: dia(180), mix: mix("sim", "a_confirmar", "a_confirmar", 13.5) }),
  pdv({ id: "p3", pdv_code: "PDV-0031", name: "Posto Caminho do Sol", cnpj: "33444555000163", address_street: "BR-101, km 34", address_city: "Ipojuca", address_state: "PE", status: "active", owner_seller_id: U.colab.id, owner_seller_name: U.colab.full_name, pedidos: 3, total_comprado: 4980, ultima_compra: dia(41), primeira_compra: dia(120), mix: mix("sim", "sim", "sim", 12.9, 36.9, 189.9), is_micro: true, micro_desde: dia(60) }),
  pdv({ id: "p4", pdv_code: "PDV-0044", name: "Posto Alto do Moura", cnpj: "44555666000154", address_city: "Caruaru", address_state: "PE", status: "registered", owner_seller_id: U.colab.id, owner_seller_name: U.colab.full_name, mix: mix("a_confirmar", "a_confirmar", "a_confirmar") }),
  pdv({ id: "p5", pdv_code: "PDV-0045", name: "Conveniência Serra Verde", address_street: "Rua Projetada, s/n", address_city: "Parnamirim", address_state: "RN", status: "registered", sem_documento: true, cnpj: null, mix: mix("sim", "nao", "nao", 14.0) }),
  pdv({ id: "p6", pdv_code: "PDV-0008", name: "Posto Boa Viagem", legal_name: "Boa Viagem Combustíveis Eireli", cnpj: "55666777000145", address_street: "Av. Conselheiro Aguiar, 3100 – Boa Viagem", address_city: "Recife", address_state: "PE", status: "suspended", owner_seller_id: U.vend2.id, owner_seller_name: U.vend2.full_name, pedidos: 4, total_comprado: 3120, ultima_compra: dia(95), primeira_compra: dia(260), mix: mix("sim", "sim", "nao", 12.5, 33.9) }),
  pdv({ id: "p7", pdv_code: "PDV-0003", name: "Posto Avenida Norte", cnpj: "66777888000136", address_city: "Natal", address_state: "RN", status: "inactive", pedidos: 1, total_comprado: 780, ultima_compra: dia(240), primeira_compra: dia(240), mix: mix("nao", "nao", "nao") }),
];
const pedidosPdv = [
  { id: "o1", order_number: "V2026100031", created_at: min(6 * 1440), sale_date: dia(6), total: 2340, status: "invoiced", segmento: "revenda", nf_numero: "000412", nf_situacao: "Autorizada", vendedor_name: U.colab.full_name, conta_metrica: true },
  { id: "o2", order_number: "V2026090077", created_at: min(37 * 1440), sale_date: dia(37), total: 1980, status: "delivered", segmento: "revenda", nf_numero: "000388", nf_situacao: "Autorizada", vendedor_name: U.colab.full_name, conta_metrica: true },
  { id: "o3", order_number: "V2026080142", created_at: min(70 * 1440), sale_date: dia(70), total: 1560, status: "delivered", segmento: "revenda", nf_numero: "000301", nf_situacao: "Autorizada", vendedor_name: U.colab.full_name, conta_metrica: true },
  { id: "o4", order_number: "V2026080019", created_at: min(85 * 1440), sale_date: null, total: 620, status: "quote", segmento: "revenda", nf_numero: null, nf_situacao: null, vendedor_name: U.colab.full_name, conta_metrica: false },
];

export const FX: Record<string, unknown> = { carbo_pdvs_painel: PDVS };
export const RPC_FX: Record<string, unknown> = { carbo_pdv_pedidos: () => pedidosPdv };
