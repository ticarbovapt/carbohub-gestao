// Lê TODAS as páginas de uma consulta paginada da tela (a mesma função que a
// lista usa), para somar o que os filtros selecionam — os cartões do topo.
// Para quando a página vem menor que o pedido ou quando já leu o total que o
// banco informou. ⚠️ Teto de sanidade: filtro esquecido falha alto, não trava a aba.
const PAGINA = 1000;
const TETO = 50_000;

export async function lerPaginas<T>(
  buscar: (page: number, pageSize: number) => Promise<{ rows: T[]; count: number }>,
): Promise<T[]> {
  const tudo: T[] = [];
  for (let page = 0; ; page++) {
    const { rows, count } = await buscar(page, PAGINA);
    if (count > TETO) throw new Error(`São ${count} títulos nos filtros: escolha um recorte menor.`);
    tudo.push(...rows);
    if (rows.length < PAGINA || tudo.length >= count) break;
  }
  return tudo;
}
