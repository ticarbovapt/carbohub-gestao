// Pedido de canal em que a PLATAFORMA cuida da entrega e do atendimento
// (Mercado Livre, Amazon, ML Full): na Esteira ele não é problema nosso.
// A lista de canais vem do banco (`carbo_esteira_canais_da_plataforma`,
// 20261352: o cadastro `carbo_posvenda_canais_fora` + lojas que faturam na
// plataforma). Aqui só a regra do que sai do quadro.
// IDÊNTICO em admin · mkt · atendimento.
//
// Por que existe (30/12/2026): pedidos do Mercado Livre de três, quatro meses
// atrás ficavam nas colunas como "parado há 94d". Quem resolve é o Mercado
// Livre; no quadro eles só competiam com o que pede ação.

/** Depois de quantos dias sem entrega nem cancelamento o pedido sai das colunas. */
export const DIAS_SEM_DESFECHO = 30;

/** Sem acento, minúsculo e sem espaço sobrando: o nome da loja é digitado à mão. */
const chave = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");

/** Lista do banco → conjunto de nomes. Qualquer coisa que não seja lista vira vazio. */
export function canaisDaPlataforma(lista: unknown): Set<string> {
  const s = new Set<string>();
  if (!Array.isArray(lista)) return s;
  for (const x of lista) {
    const k = typeof x === "string" ? chave(x) : "";
    if (k) s.add(k);
  }
  return s;
}

export function ehDaPlataforma(canal: string | null | undefined, canais: Set<string> | null | undefined): boolean {
  if (!canais || canais.size === 0) return false;
  const k = chave(canal);
  return !!k && canais.has(k);
}

const FINAL = new Set(["entregue", "cancelado"]);

/**
 * O pedido é de um canal da plataforma, não chegou a "entregue" nem a
 * "cancelado", e a compra tem mais de `DIAS_SEM_DESFECHO` dias.
 * ⚠️ Sem data não se julga: fica no quadro (ausência não esconde pedido).
 */
export function semDesfecho(
  r: { canal: string | null; etapa: string | null; data_pedido: string | null },
  canais: Set<string> | null | undefined,
  agora = Date.now(),
): boolean {
  if (!ehDaPlataforma(r.canal, canais)) return false;
  if (!r.etapa || FINAL.has(r.etapa)) return false;
  if (!r.data_pedido) return false;
  // Data pura é lida ao meio-dia, para o fuso não voltar um dia.
  const t = new Date(/^\d{4}-\d{2}-\d{2}$/.test(r.data_pedido) ? `${r.data_pedido}T12:00:00` : r.data_pedido).getTime();
  if (!Number.isFinite(t)) return false;
  return (agora - t) / 86_400_000 > DIAS_SEM_DESFECHO;
}

/** "Mercado Livre, Amazon": os canais que aparecem na lista, na ordem de quem tem mais. */
export function canaisDaLista(rs: { canal: string | null }[]): string {
  const c = new Map<string, number>();
  for (const r of rs) if (r.canal) c.set(r.canal, (c.get(r.canal) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n).join(", ");
}
