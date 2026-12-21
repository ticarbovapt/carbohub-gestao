// ─────────────────────────────────────────────────────────────────────────────
// Planilha do Contas a pagar e do Contas a receber (matriz e filial).
// Pedido do dono do processo (21/12/2026): o mesmo botão "Planilha" das NFs do
// mês, baixando o que os filtros da tela estiverem mostrando.
//
// ⚠️ A planilha NÃO tem filtro próprio: ela relê a MESMA consulta da lista
// (`buscarPaginaPagar` · `buscarPaginaReceber` · `buscarPaginaBling2`), página a
// página, até o fim. Assim o arquivo e a tela não têm como discordar — e, com
// texto na busca, vale a regra da tela (a busca procura em tudo).
// ⚠️ Lê TODAS as linhas do filtro, não só a página que está na tela.
// ⚠️ "Vencido" é em aberto com vencimento antes de hoje (`estaVencido`), nunca
// o status gravado — a mesma regra das listas.
// CSV com `;`, vírgula decimal e BOM (abre direto no Excel). Vazio = não há o
// dado, nunca zero.
//
// Regras puras; teste em `src/test/financas/planilhaContas.test.ts`.
// ─────────────────────────────────────────────────────────────────────────────
import type { Bling2Conta, Bling2Tipo } from "@/hooks/useBling2Contas";
import type { Receivable } from "@/hooks/useReceivables";
import type { PurchasePayable } from "@/types/purchasing";

export type Tabela = { cabecalho: string[]; linhas: (string | number | null | undefined)[][] };

/** Nome do banco pelo id do Bling daquela empresa. */
export type Bancos = Map<string, string>;

const PAGINA = 1000;
/** Acima disto o arquivo não é gerado: o filtro está largo demais para uma planilha. */
export const TETO_DA_PLANILHA = 20_000;

export class PlanilhaGrandeDemais extends Error {
  constructor(public total: number) {
    super(`São ${total.toLocaleString("pt-BR")} linhas. Escolha um período menor para baixar.`);
  }
}

/**
 * Lê todas as páginas de uma consulta paginada (a da própria tela). Para quando
 * a página vem menor que o pedido ou quando já leu o total que o banco informou.
 */
export async function lerTodasAsPaginas<T>(
  buscar: (page: number, pageSize: number) => Promise<{ rows: T[]; count: number }>,
): Promise<T[]> {
  const tudo: T[] = [];
  for (let page = 0; ; page++) {
    const { rows, count } = await buscar(page, PAGINA);
    if (count > TETO_DA_PLANILHA) throw new PlanilhaGrandeDemais(count);
    tudo.push(...rows);
    if (rows.length < PAGINA || tudo.length >= count) break;
    if (tudo.length > TETO_DA_PLANILHA) throw new PlanilhaGrandeDemais(tudo.length);
  }
  return tudo;
}

// ── formato ──────────────────────────────────────────────────────────────────
const dinheiro = (v: number | null | undefined) =>
  v == null || !Number.isFinite(Number(v)) ? "" : Number(v).toFixed(2).replace(".", ",");

/** "AAAA-MM-DD" (ou instante) → "DD/MM/AAAA" no dia de Brasília. */
export function diaBR(v: string | null | undefined): string {
  if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { const [a, m, d] = v.split("-"); return `${d}/${m}/${a}`; }
  const t = new Date(v);
  if (Number.isNaN(t.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(t);
}

const banco = (id: unknown, bancos: Bancos) =>
  id == null || id === "" ? "" : bancos.get(String(id)) ?? `Conta ${id}`;

const ORIGEM: Record<string, string> = { bling: "Bling", interno: "Sistema", nf: "NF" };
const origem = (s: string | null | undefined) => (s ? ORIGEM[s] ?? s : "");

const emAberto = (status: string) => !["pago", "recebido", "cancelado"].includes(status);

function situacaoMatriz(status: string, vencimento: string | null, hoje: string, quitado: string): string {
  if (status === "cancelado") return "Cancelado";
  if (!emAberto(status)) return quitado;
  return vencimento && vencimento < hoje ? "Vencido" : "Em aberto";
}

// ── as três tabelas ──────────────────────────────────────────────────────────
export function tabelaPagarMatriz(rows: PurchasePayable[], bancos: Bancos, hoje: string): Tabela {
  return {
    cabecalho: ["Fornecedor", "Nº", "Origem", "Vencimento", "Valor", "Situação", "Pago em", "Banco", "Observação"],
    linhas: rows.map((p) => [
      p.supplier_name, p.bling_numero ?? "", origem(p.source), diaBR(p.due_date), dinheiro(p.amount),
      situacaoMatriz(p.status, p.due_date, hoje, "Pago"), diaBR(p.paid_at),
      banco((p as unknown as { portador_id?: unknown }).portador_id, bancos), p.notes ?? "",
    ]),
  };
}

export function tabelaReceberMatriz(rows: Receivable[], bancos: Bancos, hoje: string): Tabela {
  return {
    cabecalho: ["Cliente", "CNPJ/CPF", "Nº", "Pedido", "NF", "Parcela", "Origem", "Vencimento", "Valor",
      "Situação", "Recebido em", "Valor recebido", "Banco", "Observação"],
    linhas: rows.map((r) => [
      r.customer_name ?? "", r.documento ?? "", r.bling_numero ?? "", r.order_number ?? "", r.nf_numero ?? "",
      r.parcela && r.parcelas_total ? `${r.parcela}/${r.parcelas_total}` : "",
      origem(r.source), diaBR(r.due_date), dinheiro(r.amount),
      situacaoMatriz(r.status, r.due_date, hoje, "Recebido"), diaBR(r.received_at), dinheiro(r.valor_recebido),
      banco((r as unknown as { portador_id?: unknown }).portador_id, bancos), r.notes ?? "",
    ]),
  };
}

/** Situação do Bling 2, como a lista da filial a escreve. */
export function situacaoFilial(c: Pick<Bling2Conta, "situacao" | "vencimento">, tipo: Bling2Tipo, hoje: string): string {
  if (c.situacao === "1" || c.situacao === "3") {
    if (c.vencimento && c.vencimento < hoje) return "Vencido";
    return c.situacao === "3" ? "Parcial" : "Em aberto";
  }
  switch (c.situacao) {
    case "2": return tipo === "receber" ? "Recebido" : "Pago";
    case "4": return "Devolvido";
    case "5": return "Cancelado";
    case "excluido": return "Excluído no Bling";
    default: return c.situacao ?? "";
  }
}

export function tabelaFilial(rows: Bling2Conta[], tipo: Bling2Tipo, bancos: Bancos, hoje: string): Tabela {
  return {
    cabecalho: [tipo === "receber" ? "Cliente" : "Fornecedor", "Nº", "Emissão", "Vencimento", "Valor", "Saldo",
      "Situação", tipo === "receber" ? "Recebido em" : "Pago em", "Banco", "Histórico"],
    linhas: rows.map((c) => [
      c.nome ?? "", c.numero ?? "", diaBR(c.data_emissao), diaBR(c.vencimento), dinheiro(c.valor),
      // o saldo só diz algo em título parcial
      c.situacao === "3" ? dinheiro(c.saldo) : "",
      situacaoFilial(c, tipo, hoje), diaBR(c.data_pagamento), banco(c.portador_id, bancos), c.historico ?? "",
    ]),
  };
}

// ── o arquivo ────────────────────────────────────────────────────────────────
const celula = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV com `;` e BOM (o Excel em português abre com acento e colunas certas). */
export function csv(t: Tabela): string {
  return "\uFEFF" + [t.cabecalho, ...t.linhas].map((l) => l.map(celula).join(";")).join("\r\n");
}

/**
 * O nome do arquivo diz o recorte: o mês, o intervalo ou, sem período, a
 * situação escolhida e o dia em que foi baixado.
 */
export function nomeDoArquivo(a: {
  tipo: Bling2Tipo; empresa: "matriz" | "filial";
  mes?: string; de?: string; ate?: string; situacao?: string; busca?: string; hoje: string;
}): string {
  const limpo = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
  const base = `contas-a-${a.tipo}-${a.empresa}`;
  if (a.busca?.trim()) return `${base}-busca-${limpo(a.busca) || "texto"}.csv`;
  if (a.de || a.ate) return `${base}-${a.de || "inicio"}-a-${a.ate || "hoje"}.csv`;
  if (a.mes) return `${base}-${a.mes}.csv`;
  return `${base}-${limpo(a.situacao || "todos") || "todos"}-${a.hoje}.csv`;
}

export function baixarArquivo(nome: string, conteudo: string) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
