// ─────────────────────────────────────────────────────────────────────────────
// Esteira · coluna "Pago": o que o Bling já tem de cada pedido parado, e quem
// saiu da coluna (`carbo_pago_situacao`, 20261343). Regras PURAS
// (teste em `src/test/esteira/pagoNoBling.test.ts`).
// IDÊNTICO em admin · mkt · atendimento.
//
// A coluna Pago só solta o pedido quando o Bling o tem com o código exato da
// transação. Quando o pedido entrou no Bling por outro caminho, ele ficava no
// Pago para sempre. O banco procura por mais provas, tira sozinho o que tem
// prova e está na Esteira, e devolve aqui o resto para o card dizer.
// ─────────────────────────────────────────────────────────────────────────────

export type ProvaDoPago = "transacao" | "numero_compra" | "documento_valor" | "documento";

export interface CandidatoDoPago {
  prova: ProvaDoPago;
  conta: number;
  bling_id: number;
  numero: string | null;
  situacao_id: number | null;
  situacao: string | null;
  nf_numero: string | null;
  na_esteira: boolean;
  de_outra_compra: boolean;
  valor_igual: boolean;
}

export interface PagoResolvido {
  como: "transacao" | "numero_compra" | "documento_valor" | "manual";
  bling_numero: string | null;
  nf_numero: string | null;
  motivo: string | null;
  por: string | null;
  em: string | null;
}

export interface PagoNoBling {
  resolvidos: Map<string, PagoResolvido>;
  candidatos: Map<string, CandidatoDoPago[]>;
  /** A busca no Bling falhou (os que saíram continuam valendo). */
  erro: string | null;
}

export const chaveDoPago = (platform: string, pedido: string) => `${platform}:${pedido}`;

const PESO: Record<ProvaDoPago, number> = { transacao: 0, numero_compra: 1, documento_valor: 2, documento: 3 };
const PROVAS = Object.keys(PESO) as ProvaDoPago[];

export function lerPagoNoBling(x: unknown): PagoNoBling {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const resolvidos = new Map<string, PagoResolvido>();
  for (const r of (Array.isArray(o.resolvidos) ? o.resolvidos : []) as any[]) {
    if (!r?.platform || !r?.pedido_loja) continue;
    resolvidos.set(chaveDoPago(String(r.platform), String(r.pedido_loja)), {
      como: r.como === "manual" ? "manual" : PROVAS.includes(r.como) && r.como !== "documento" ? r.como : "manual",
      bling_numero: r.bling_numero ?? null, nf_numero: r.nf_numero ?? null,
      motivo: r.motivo ?? null, por: r.por ?? null, em: r.em ?? null,
    });
  }
  const candidatos = new Map<string, CandidatoDoPago[]>();
  for (const c of (Array.isArray(o.candidatos) ? o.candidatos : []) as any[]) {
    if (!c?.platform || !c?.pedido_loja || c?.bling_id == null || !PROVAS.includes(c.prova)) continue;
    const id = Number(c.bling_id);
    if (!Number.isFinite(id)) continue;
    const k = chaveDoPago(String(c.platform), String(c.pedido_loja));
    const lista = candidatos.get(k) ?? [];
    lista.push({
      prova: c.prova, conta: Number(c.conta) === 1 ? 1 : 2, bling_id: id,
      numero: c.numero ?? null,
      situacao_id: c.situacao_id == null ? null : Number(c.situacao_id),
      situacao: c.situacao ?? null, nf_numero: c.nf_numero ?? null,
      na_esteira: c.na_esteira === true, de_outra_compra: c.de_outra_compra === true,
      valor_igual: c.valor_igual === true,
    });
    candidatos.set(k, lista);
  }
  for (const lista of candidatos.values()) lista.sort(ordem);
  return { resolvidos, candidatos, erro: typeof o.erro === "string" && o.erro ? o.erro : null };
}

/** O melhor primeiro: prova mais forte, que não é de outra compra, atendido, com nota. */
function ordem(a: CandidatoDoPago, b: CandidatoDoPago) {
  return Number(a.de_outra_compra) - Number(b.de_outra_compra)
    || PESO[a.prova] - PESO[b.prova]
    || Number(!atendido(a)) - Number(!atendido(b))
    || Number(!a.nf_numero) - Number(!b.nf_numero)
    || b.bling_id - a.bling_id;
}

// O Bling manda a situação como NÚMERO (`situacao.valor`: 0, 1…), não como nome:
// o nome sai do id. Os ids são os padrão do Bling; id desconhecido aparece como veio.
const SITUACAO_DO_BLING: Record<number, string> = {
  6: "Em aberto", 9: "Atendido", 12: "Cancelado", 15: "Em andamento",
  18: "Venda agenciada", 21: "Em digitação", 24: "Verificado",
};
export function nomeDaSituacao(id: number | null, texto: string | null): string {
  const t = (texto ?? "").trim();
  if (t && !/^\d+$/.test(t)) return t;
  if (id != null && SITUACAO_DO_BLING[id]) return SITUACAO_DO_BLING[id];
  return id != null ? `situação ${id}` : "não atendido";
}

const atendido = (c: CandidatoDoPago) => c.situacao_id === 9;
const cancelado = (c: CandidatoDoPago) => c.situacao_id === 12;

/** A prova liga o pedido do Bling a ESTA compra (não é só "mesmo CPF"). */
export const provaLiga = (c: CandidatoDoPago) =>
  !c.de_outra_compra && (c.prova === "transacao" || c.prova === "numero_compra" || c.prova === "documento_valor");

/** O melhor candidato do pedido, ou nulo. */
export const melhorCandidato = (cs: CandidatoDoPago[] | undefined): CandidatoDoPago | null => cs?.[0] ?? null;

export type TomDoPago = "ok" | "atencao" | "neutro";

/** A linha do card: o que o Bling tem deste pedido. */
export function linhaDoCandidato(c: CandidatoDoPago): { texto: string; tom: TomDoPago } {
  const pedido = `pedido ${c.numero ?? "?"}`;
  const nf = c.nf_numero ? ` · NF ${c.nf_numero}` : "";
  if (!provaLiga(c)) {
    return { texto: `Mesmo CPF no Bling: ${pedido}${nf}${c.de_outra_compra ? " · de outra compra" : ""}`, tom: "neutro" };
  }
  if (cancelado(c)) return { texto: `No Bling: ${pedido} · cancelado`, tom: "atencao" };
  if (!atendido(c)) {
    const falta = c.nf_numero ? "" : " · sem nota";
    return { texto: `No Bling: ${pedido}${nf} · ${nomeDaSituacao(c.situacao_id, c.situacao)}${falta}`, tom: "atencao" };
  }
  if (!c.na_esteira) return { texto: `No Bling: ${pedido}${nf} · fora da Esteira`, tom: "atencao" };
  return { texto: `No Bling: ${pedido}${nf}`, tom: "ok" };
}

/** Por que saiu do Pago, para o card (quando os tratados estão à vista). */
export function linhaDoResolvido(r: PagoResolvido): string {
  if (r.como === "manual") {
    const quem = r.por ? ` · ${r.por.split(" ")[0]}` : "";
    return `Fora do Pago: ${r.motivo || (r.bling_numero ? `pedido ${r.bling_numero} do Bling` : "tirado à mão")}${quem}`;
  }
  return `Fora do Pago: ${r.motivo || `pedido ${r.bling_numero ?? "?"} do Bling`}`;
}
