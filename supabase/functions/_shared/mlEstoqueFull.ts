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
 * Um anúncio lido (em lote ou sozinho): 200 traz o anúncio; 404 é anúncio que não existe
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

/**
 * O endereço respondeu que NÃO EXISTE (ou que não aceita o pedido)? Então não
 * é falha passageira: é para trocar de caminho, não para tentar de novo.
 * 410 foi o que o `/items?ids=` passou a devolver quando o ML o desligou.
 */
export function enderecoNaoExiste(status: number): boolean {
  return status === 404 || status === 410 || status === 400 || status === 405;
}

/**
 * Um elemento da resposta em lote. No `/items/bulk` o código vem em
 * `status_code`; no endereço antigo vinha em `code`. O anúncio vem em `body`;
 * se o ML mandar o anúncio solto (sem `body`), vale o próprio elemento.
 */
export function entradaDoLote(
  e: Record<string, unknown> | null | undefined,
): { code: number | undefined; corpo: Record<string, unknown> | null } {
  if (!e || typeof e !== "object") return { code: undefined, corpo: null };
  const bruto = e.status_code ?? e.code;
  const code = typeof bruto === "number" ? bruto
    : (typeof bruto === "string" && /^\d+$/.test(bruto) ? Number(bruto) : undefined);
  const body = e.body && typeof e.body === "object" ? e.body as Record<string, unknown> : null;
  if (body) return { code, corpo: body };
  // Sem `body`: só é anúncio se tiver cara de anúncio (id + título ou saldo).
  const solto = typeof e.id === "string" && ("title" in e || "available_quantity" in e);
  if (solto) return { code: code ?? 200, corpo: e };
  return { code, corpo: null };
}
