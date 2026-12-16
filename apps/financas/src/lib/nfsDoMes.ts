// ─────────────────────────────────────────────────────────────────────────────
// NFs do mês — as regras PURAS da tela (testadas em src/test/nfsDoMes.test.ts).
//
// O banco (`carbo_nfs_do_mes`, 20261279) devolve uma linha por NOTA válida
// emitida no período, com o papel e o motivo de não somar. Aqui as notas viram
// LINHAS por pedido:
//   · faturado em = a emissão da nota de VENDA (a mais antiga, se houver mais
//     de uma); sem nota de venda no período, a da nota que estiver lá
//   · total       = a soma das notas de venda (o valor da NOTA, não o do pedido)
//   · soma        = o que entra no faturamento: só nota de venda com `motivo` nulo
// ⚠️ Bonificação e remessa APARECEM na linha e NUNCA somam.
// ⚠️ Nota sem pedido no sistema vira linha própria (chave = a nota): ela existe
//    no Bling e quem confere precisa vê-la, mas não entra na soma.
// ─────────────────────────────────────────────────────────────────────────────

export type PapelNota = "venda" | "bonificacao" | "remessa";
export type MotivoFora = "bonificacao" | "remessa" | "sem_pedido" | "cancelado" | "orcamento" | "excluido";

export interface NotaDoMes {
  conta: 1 | 2;
  bling_id: number;
  numero: string | null;
  serie: string | null;
  chave_acesso: string | null;
  data_emissao: string;
  valor: number;
  situacao: string | null;
  pdf_url: string | null;
  xml_url: string | null;
  contato_nome: string | null;
  contato_cnpj: string | null;
  papel: PapelNota;
  motivo: MotivoFora | null;
  pedido_id: string | null;
  order_number: string | null;
  pedido_em: string | null;
  segmento: string | null;
  customer_name: string | null;
  customer_trade_name: string | null;
  vendedor_id: string | null;
  vendedor_name: string | null;
  pedido_total: number | null;
  /** Canal on-line (loja do Bling; PayT), nulo quando não há. */
  canal: string | null;
}

export interface LinhaDoMes {
  chave: string;
  pedidoId: string | null;
  pedido: string | null;
  pedidoEm: string | null;
  faturadoEm: string;
  cliente: string;
  fantasia: string | null;
  vendedor: string | null;
  vendedorId: string | null;
  online: boolean;
  /** Canal on-line da linha (a 1ª nota que o tem). */
  canal: string | null;
  contas: (1 | 2)[];
  vendas: NotaDoMes[];
  bonificacoes: NotaDoMes[];
  remessas: NotaDoMes[];
  /** Soma das notas de venda — o valor da NOTA. */
  total: number;
  /** O que entra no faturamento. */
  soma: number;
  /** Por que a linha não soma (a primeira nota de venda que não soma). */
  motivo: MotivoFora | null;
  /** Total do pedido no sistema, quando difere do das notas. */
  pedidoTotalDiferente: number | null;
}

export const ROTULO_MOTIVO: Record<MotivoFora, string> = {
  bonificacao: "bonificação",
  remessa: "remessa (não é venda)",
  sem_pedido: "sem pedido no sistema",
  cancelado: "pedido cancelado",
  orcamento: "orçamento",
  excluido: "fora das métricas",
};

const n = (v: unknown) => (v == null ? 0 : Number(v) || 0);
const centavos = (v: number) => Math.round(v * 100) / 100;

export function normalizarNota(x: any): NotaDoMes {
  return {
    conta: Number(x.conta) === 2 ? 2 : 1,
    bling_id: Number(x.bling_id),
    numero: x.numero ?? null,
    serie: x.serie ?? null,
    chave_acesso: x.chave_acesso ?? null,
    data_emissao: String(x.data_emissao ?? "").slice(0, 10),
    valor: n(x.valor),
    situacao: x.situacao ?? null,
    pdf_url: x.pdf_url ?? null,
    xml_url: x.xml_url ?? null,
    contato_nome: x.contato_nome ?? null,
    contato_cnpj: x.contato_cnpj ?? null,
    papel: x.papel === "bonificacao" || x.papel === "remessa" ? x.papel : "venda",
    motivo: x.motivo ?? null,
    pedido_id: x.pedido_id ?? null,
    order_number: x.order_number ?? null,
    pedido_em: x.pedido_em ?? null,
    segmento: x.segmento ?? null,
    customer_name: x.customer_name ?? null,
    customer_trade_name: x.customer_trade_name ?? null,
    vendedor_id: x.vendedor_id ?? null,
    vendedor_name: x.vendedor_name ?? null,
    pedido_total: x.pedido_total == null ? null : n(x.pedido_total),
    canal: x.canal ?? null,
  };
}

export function agruparPorPedido(notas: NotaDoMes[]): LinhaDoMes[] {
  const porChave = new Map<string, NotaDoMes[]>();
  for (const nt of notas) {
    const chave = nt.pedido_id ?? `nf:${nt.conta}:${nt.bling_id}`;
    porChave.set(chave, [...(porChave.get(chave) ?? []), nt]);
  }
  const linhas: LinhaDoMes[] = [];
  for (const [chave, ns] of porChave) {
    const vendas = ns.filter((x) => x.papel === "venda").sort((a, b) => a.data_emissao.localeCompare(b.data_emissao));
    const bonificacoes = ns.filter((x) => x.papel === "bonificacao");
    const remessas = ns.filter((x) => x.papel === "remessa");
    const p = ns[0];
    const datas = (vendas.length ? vendas : ns).map((x) => x.data_emissao).sort();
    const total = centavos(vendas.reduce((s, x) => s + x.valor, 0));
    const soma = centavos(vendas.filter((x) => !x.motivo).reduce((s, x) => s + x.valor, 0));
    const motivo = vendas.find((x) => x.motivo)?.motivo ?? (vendas.length ? null : (bonificacoes.length ? "bonificacao" : remessas.length ? "remessa" : null));
    const pedidoTotal = p.pedido_total;
    linhas.push({
      chave,
      pedidoId: p.pedido_id,
      pedido: p.order_number,
      pedidoEm: p.pedido_em,
      faturadoEm: datas[0],
      cliente: p.customer_name || p.contato_nome || "—",
      fantasia: p.customer_trade_name || null,
      vendedor: p.vendedor_name,
      vendedorId: p.vendedor_id,
      online: p.segmento === "online",
      canal: ns.find((x) => x.canal)?.canal ?? null,
      contas: [...new Set(ns.map((x) => x.conta))].sort() as (1 | 2)[],
      vendas, bonificacoes, remessas, total, soma, motivo,
      pedidoTotalDiferente: vendas.length && pedidoTotal != null && Math.abs(pedidoTotal - total) >= 0.01 ? pedidoTotal : null,
    });
  }
  return linhas.sort((a, b) => b.faturadoEm.localeCompare(a.faturadoEm) || (b.pedido ?? "").localeCompare(a.pedido ?? ""));
}

/**
 * B2B e on-line são faturamentos DIFERENTES (dono do processo, 16/12/2026) e
 * nunca se somam na tela. On-line = pedido com `segmento = 'online'` (o que
 * atravessou do Bling pelas lojas on-line). ⚠️ Nota SEM pedido no sistema fica
 * fora do B2B: venda B2B nasce sempre no sistema (V…); nota que não tem pedido
 * aqui saiu direto do Bling, e vai para a aba On-line (sem somar).
 */
export type AbaDoMes = "b2b" | "online";
export function daAba(l: LinhaDoMes, aba: AbaDoMes): boolean {
  const online = l.online || !l.pedidoId;
  return aba === "online" ? online : !online;
}

/** Busca sem acento e sem caixa: cliente, fantasia, pedido, nº da NF, vendedor, CNPJ. */
export function chaveBusca(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

export function casaBusca(l: LinhaDoMes, busca: string): boolean {
  const b = chaveBusca(busca);
  if (!b) return true;
  const digitos = b.replace(/\D/g, "");
  const notas = [...l.vendas, ...l.bonificacoes, ...l.remessas];
  const texto = chaveBusca([
    l.cliente, l.fantasia, l.pedido, l.vendedor,
    ...notas.map((x) => `${x.numero ?? ""} ${x.contato_nome ?? ""}`),
  ].filter(Boolean).join(" "));
  if (texto.includes(b)) return true;
  if (digitos.length >= 3) {
    // Nº da NF sem os zeros à esquerda ("500" acha "000500") e CNPJ sem pontuação.
    const nums = notas.flatMap((x) => [String(Number(x.numero ?? "") || ""), (x.contato_cnpj ?? "").replace(/\D/g, "")]);
    return nums.some((v) => v && v.includes(digitos));
  }
  return false;
}

export interface ResumoDoMes {
  faturamento: number;
  pedidos: number;
  notasVenda: number;
  bonificacao: number;
  notasBonificacao: number;
  foraDaSoma: number;
}

export function resumir(linhas: LinhaDoMes[]): ResumoDoMes {
  let faturamento = 0, pedidos = 0, notasVenda = 0, bonificacao = 0, notasBonificacao = 0, foraDaSoma = 0;
  for (const l of linhas) {
    faturamento += l.soma;
    if (l.soma > 0) pedidos += 1;
    notasVenda += l.vendas.filter((x) => !x.motivo).length;
    foraDaSoma += l.vendas.filter((x) => x.motivo).length;
    bonificacao += l.bonificacoes.reduce((s, x) => s + x.valor, 0);
    notasBonificacao += l.bonificacoes.length;
  }
  return { faturamento: centavos(faturamento), pedidos, notasVenda, bonificacao: centavos(bonificacao), notasBonificacao, foraDaSoma };
}
