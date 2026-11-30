// ─────────────────────────────────────────────────────────────────────────────
// Gera e baixa um .xlsx com uma ou mais abas. Cada aba é uma lista de linhas
// (objeto = coluna → valor), na ordem das chaves da primeira linha.
//
// ⚠️ `xlsx` entra por import DINÂMICO: ~400 KB que só quem exporta baixa.
// ⚠️ Número vai como NÚMERO (para somar no Excel), data como texto dd/mm/aaaa.
// ─────────────────────────────────────────────────────────────────────────────
export type LinhaPlanilha = Record<string, string | number | null | undefined>;

export async function baixarPlanilha(nomeArquivo: string, abas: { nome: string; linhas: LinhaPlanilha[] }[]) {
  const XLSX = await import("xlsx");
  const livro = XLSX.utils.book_new();
  for (const aba of abas) {
    const folha = XLSX.utils.json_to_sheet(aba.linhas);
    // Largura de cada coluna pelo maior conteúdo (teto de 60 caracteres).
    const colunas = Object.keys(aba.linhas[0] ?? {});
    folha["!cols"] = colunas.map((c) => ({
      wch: Math.min(60, Math.max(c.length, ...aba.linhas.map((l) => String(l[c] ?? "").length)) + 2),
    }));
    // Nome de aba: até 31 caracteres, sem os proibidos do Excel.
    XLSX.utils.book_append_sheet(livro, folha, aba.nome.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  }
  XLSX.writeFile(livro, nomeArquivo);
}
