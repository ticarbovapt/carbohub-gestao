/**
 * Regras PURAS do espelho do estoque do Fulfillment do Mercado Livre.
 * Sem rede e sem banco: o `ml-estoque-full` chama, o vitest confere
 * (`src/test/ml/estoqueFull.test.ts`).
 */

/** O que uma rodada conseguiu ler do ML. */
export interface LeituraDaRodada {
  /** Ids que a busca devolveu. */
  anuncios: number;
  /** A busca parou no teto de anúncios (a lista pode não ser a inteira). */
  cortado: boolean;
  /** Lotes de detalhe que não responderam, mesmo depois de tentar de novo. */
  lotesFalhos: number;
  /** Anúncios que o ML recusou dentro de um lote que respondeu (403, 429, 5xx). */
  recusados: number;
  /** Linhas montadas para gravar. */
  linhas: number;
}

/**
 * A rodada leu TUDO? Só então "não veio nesta rodada" significa "saiu do ML".
 *
 * ⚠️ É a trava do apagamento. Em 28/12/2026 a tela do Full amanheceu vazia: os
 * detalhes dos anúncios não responderam, nada foi gravado e o passo que tira
 * anúncio encerrado apagou a cópia inteira. Leitura pela metade não prova que
 * anúncio nenhum sumiu.
 */
export function rodadaCompleta(r: LeituraDaRodada): boolean {
  return r.anuncios > 0 && !r.cortado && r.lotesFalhos === 0 && r.recusados === 0 && r.linhas > 0;
}

/**
 * Entrada do `/items?ids=`: 200 traz o anúncio; 404 é anúncio que não existe
 * mais (sumir da cópia é o certo); o resto é recusa, e recusa não prova nada.
 */
export function desfechoDoItem(code: number | undefined, temCorpo: boolean): "ok" | "sumiu" | "recusado" {
  if (code === 200 && temCorpo) return "ok";
  if (code === 404) return "sumiu";
  return "recusado";
}

/** Frase curta do que faltou, para o log e para `ml_accounts.last_error`. */
export function resumoDoQueFaltou(r: LeituraDaRodada, amostra: string | null): string {
  const partes: string[] = [];
  if (r.lotesFalhos > 0) partes.push(`${r.lotesFalhos} lote(s) de detalhe sem resposta`);
  if (r.recusados > 0) partes.push(`${r.recusados} anúncio(s) recusado(s)`);
  if (r.cortado) partes.push("lista cortada no teto");
  if (r.linhas === 0) partes.push("nenhum anúncio lido");
  const base = `estoque do Full lido pela metade: ${partes.join(", ") || "motivo não identificado"}`;
  return amostra ? `${base} · ${amostra}`.slice(0, 480) : base;
}
