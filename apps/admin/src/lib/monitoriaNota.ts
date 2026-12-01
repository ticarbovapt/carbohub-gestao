// A nota da monitoria — ESPELHO de `carbo_atend_monit_nota` (migração 20261217).
// Só serve para a prévia na tela; quem grava a nota é o banco. Mudou uma, mude a outra.
export type RespostaCriterio = "sim" | "nao" | "na";

export function notaDaMonitoria(itens: { peso: number; critico: boolean; resposta?: RespostaCriterio | null }[]) {
  const falha = itens.some((i) => i.critico && i.resposta === "nao");
  if (falha) return { nota: 0, falhaCritica: true };
  const base = itens.filter((i) => i.resposta === "sim" || i.resposta === "nao").reduce((s, i) => s + i.peso, 0);
  if (base === 0) return { nota: null, falhaCritica: false };
  const sim = itens.filter((i) => i.resposta === "sim").reduce((s, i) => s + i.peso, 0);
  return { nota: Math.round((1000 * sim) / base) / 10, falhaCritica: false };
}

export const corDaNota = (n: number | null | undefined) =>
  n == null ? "text-muted-foreground" : n >= 90 ? "text-success" : n >= 70 ? "text-amber-600 dark:text-amber-400" : "text-destructive";
