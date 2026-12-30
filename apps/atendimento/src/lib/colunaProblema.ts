/**
 * A coluna "Com problema" do quadro Da venda à entrega.
 *
 * Fica nela o pedido que tem um problema REGISTRADO e que ninguém pegou ainda:
 * o que a transportadora anotou (avaria, extravio, devolução…) ou a etiqueta
 * vencida/cancelada sem outra no lugar. O card sai da coluna da etapa dele e
 * volta sozinho quando alguém trata (caso, reenvio, tratativa) ou o problema some.
 *
 * Só tela: a etapa do pedido não muda e nenhum aviso depende disto.
 */
import { problemaPedeAlguem, type JulgamentoDoPedido } from "./atencaoEsteira";
import { pesoDoProblema, type ProblemaTransp } from "./problemaTransp";

export type MotivoNaColuna = "transportadora" | "etiqueta";

const ETIQUETA_MORTA = new Set(["vencida", "cancelada"]);

/** O julgamento do Pós-venda diz que a etiqueta morreu e ninguém refez. */
export function etiquetaMorta(j: JulgamentoDoPedido | null | undefined): boolean {
  return !!j && ETIQUETA_MORTA.has(j.problema ?? "") && problemaPedeAlguem(j);
}

/** Por que o pedido fica na coluna; `null` = fica na coluna da etapa dele. */
export function motivoNaColuna(
  etapa: string | null | undefined,
  problema: ProblemaTransp | null | undefined,
  julgado: JulgamentoDoPedido | null | undefined,
): MotivoNaColuna | null {
  if (etapa === "cancelado") return null;
  if (problema?.estado === "pendente") return "transportadora";
  if (etiquetaMorta(julgado)) return "etiqueta";
  return null;
}

/** Todo pedido que deveria estar na coluna, esteja ou não no período da tela. */
export function idsComProblema(
  problemas: Map<number, ProblemaTransp>,
  julgamentos: Map<number, JulgamentoDoPedido> | null | undefined,
): number[] {
  const ids = new Set<number>();
  for (const p of problemas.values()) if (p.estado === "pendente") ids.add(p.bling_id);
  if (julgamentos) for (const j of julgamentos.values()) if (etiquetaMorta(j)) ids.add(j.bling_id);
  return [...ids].sort((a, b) => a - b);
}

const tempo = (iso: string | null | undefined) => {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
};

/**
 * A ordem da coluna: primeiro o que a transportadora registrou, do mais grave
 * para o menos e, no mesmo tipo, o mais antigo; depois as etiquetas, a mais
 * antiga em cima.
 */
export function ordenarColuna<T extends { bling_id: number; data_pedido?: string | null }>(
  linhas: T[],
  problemas: Map<number, ProblemaTransp>,
  julgamentos: Map<number, JulgamentoDoPedido> | null | undefined,
): T[] {
  const chave = (r: T): [number, number, number] => {
    const p = problemas.get(r.bling_id);
    if (p?.estado === "pendente") return [0, pesoDoProblema(p.problema), tempo(p.em)];
    return [1, 0, tempo(julgamentos?.get(r.bling_id)?.desde ?? r.data_pedido)];
  };
  return [...linhas].sort((a, b) => {
    const x = chave(a), y = chave(b);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.bling_id - b.bling_id;
  });
}

/** Quantos de cada tipo, para o cabeçalho da coluna. */
export function contarNaColuna(
  linhas: { bling_id: number; etapa?: string | null }[],
  problemas: Map<number, ProblemaTransp>,
  julgamentos: Map<number, JulgamentoDoPedido> | null | undefined,
): { transportadora: number; etiqueta: number } {
  let transportadora = 0, etiqueta = 0;
  for (const r of linhas) {
    const m = motivoNaColuna(r.etapa, problemas.get(r.bling_id), julgamentos?.get(r.bling_id));
    if (m === "transportadora") transportadora++;
    else if (m === "etiqueta") etiqueta++;
  }
  return { transportadora, etiqueta };
}
