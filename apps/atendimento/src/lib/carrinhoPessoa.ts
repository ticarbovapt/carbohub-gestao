// Quadro de carrinho da Esteira: UMA pessoa, UM cartão. Quem erra o cartão
// tenta de novo, e cada tentativa é um carrinho: no quadro, as tentativas
// antigas se juntam ao carrinho mais novo da pessoa (que diz "N tentativas").
// Arquivo PURO e IDÊNTICO nos três apps da Esteira (admin, mkt, atendimento);
// teste em `src/test/esteira/carrinhoPessoa.test.ts`.

export interface LinhaDoQuadro<T> { row: T; coluna: string }
export interface CartaoDaPessoa<T> extends LinhaDoQuadro<T> { tentativas: number }

interface Carrinho { checkout_id: number; abandonado_em: string; email: string | null }

/**
 * `chaveDoFone` vem de quem chama (é a chave de telefone do app). Sem telefone
 * vale o e-mail; sem os dois, o carrinho não se junta a nenhum outro.
 *
 * ⚠️ Só se junta o que NÃO é desfecho próprio: a tentativa antiga que está em
 * "Perdido" (ou na mesma coluna do carrinho mais novo). Um carrinho antigo
 * RECUPERADO, respondido ou com erro continua aparecendo: é um fato à parte.
 */
export function juntarPorPessoa<T extends Carrinho>(
  linhas: LinhaDoQuadro<T>[], chaveDoFone: (r: T) => string | null,
): CartaoDaPessoa<T>[] {
  const grupos = new Map<string, LinhaDoQuadro<T>[]>();
  for (const l of linhas) {
    const email = (l.row.email ?? "").trim().toLowerCase();
    const pessoa = chaveDoFone(l.row) ?? (email || `c${l.row.checkout_id}`);
    const g = grupos.get(pessoa);
    if (g) g.push(l); else grupos.set(pessoa, [l]);
  }
  const saida: CartaoDaPessoa<T>[] = [];
  for (const g of grupos.values()) {
    g.sort((a, b) => (a.row.abandonado_em < b.row.abandonado_em ? 1 : a.row.abandonado_em > b.row.abandonado_em ? -1 : b.row.checkout_id - a.row.checkout_id));
    const [novo, ...antigos] = g;
    const juntos = antigos.filter((a) => a.coluna === "perdido" || a.coluna === novo.coluna);
    saida.push({ ...novo, tentativas: 1 + juntos.length });
    for (const a of antigos) if (!juntos.includes(a)) saida.push({ ...a, tentativas: 1 });
  }
  return saida;
}
