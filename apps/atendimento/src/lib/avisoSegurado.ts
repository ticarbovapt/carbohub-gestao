/**
 * Aviso ao cliente SEGURADO porque a transportadora registrou um problema
 * (avaria, extravio, devolução…) — migração 20261344.
 *
 * O envio grava `ignorado` com o motivo começando por "transportadora:". O
 * prefixo é CONTRATO com `carbo_aviso_entrega_conferir` e com
 * `carbo_aviso_segurado_liberar`: mudou lá, mude aqui.
 */
const PREFIXO = "transportadora:";
const ESPERA = "esperando: transportadora";

type Envio = { status?: string | null; motivo?: string | null } | null | undefined;

/** Segurado de vez: só uma pessoa libera. */
export function seguradoPelaTransp(e: Envio): boolean {
  return e?.status === "ignorado" && (e.motivo ?? "").startsWith(PREFIXO);
}

/** Na fila, esperando a transportadora ser lida depois da entrega (minutos). */
export function esperandoATransp(e: Envio): boolean {
  return e?.status === "pendente" && (e.motivo ?? "").startsWith(ESPERA);
}

/** "transportadora: avaria registrada em 28/12" → "avaria registrada em 28/12". */
export function motivoDoSegurado(e: Envio): string {
  const m = (e?.motivo ?? "").slice(PREFIXO.length).trim();
  return m || "problema registrado pela transportadora";
}

/** As etapas que a trava alcança (as mesmas da função do banco). */
export const ETAPAS_QUE_SEGURAM = ["saiu_entrega", "entregue"] as const;
