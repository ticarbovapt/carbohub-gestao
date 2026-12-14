// ─────────────────────────────────────────────────────────────────────────────
// Caixas e Bancos do Bling (API v3, recurso `/caixas`) — regras PURAS.
//
// O que a API tem (SDK `bling-erp-api` 6.0.0, gerado da especificação):
//   GET    /caixas            lista: pagina, dataInicial, dataFinal, idContaFinanceira,
//                             pesquisa, situacao (R registrado | E excluído)
//   GET    /caixas/{id}       detalhe: + categoria, competencia, transferencia, saldo
//   POST   /caixas            { data, valor, debCred, competencia, observacoes,
//                               contaFinanceira:{id}, categoria:{id}, contato:{id} }
//   PUT    /caixas/{id}       o mesmo corpo do POST
//   DELETE /caixas/{id}
// ⚠️ NÃO tem: saldo da conta, transferência entre contas, ajuste de saldo e
// conciliação. O saldo daqui é a SOMA do espelho (fin_caixas_lancamentos), e o
// ensaio da função compara com o que o Bling mostra antes de alguém confiar nele.
// ─────────────────────────────────────────────────────────────────────────────

export type DebCred = "D" | "C";

export interface LancamentoCaixa {
  bling_id: number;
  conta_financeira_id: number | null;
  conta_financeira: string | null;
  data: string;                 // AAAA-MM-DD
  competencia: string | null;
  deb_cred: DebCred;
  valor: number;                // sempre positivo; o sinal é o deb_cred
  situacao: string | null;
  historico: string | null;
  categoria_id: number | null;
  categoria: string | null;
  contato_id: number | null;
  contato_nome: string | null;
  contato_doc: string | null;
  origem_tipo: string | null;
  origem_id: number | null;
  transferencia: boolean | null;
}

const num = (x: unknown): number | null => {
  const n = Number(x);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const txt = (x: unknown): string | null => {
  const s = x == null ? "" : String(x).trim();
  return s ? s : null;
};
/** "2026-11-03" ou "2026-11-03 10:00:00" → "2026-11-03"; o resto, nulo. */
export function diaDe(x: unknown): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(x ?? ""));
  return m && m[1] !== "0000-00-00" ? m[1] : null;
}

/**
 * Um lançamento da LISTA (ou do DETALHE) do Bling no formato do espelho.
 * Nulo quando falta o que faz dele um lançamento (id, data, valor, débito/crédito)
 * — linha que não se entende não entra, para não virar saldo inventado.
 * ⚠️ Valor negativo é SAÍDA, qualquer que seja o debCred (ver abaixo).
 */
export function lancamentoDoBling(item: any, detalhe?: any): LancamentoCaixa | null {
  const d = detalhe ?? {};
  const id = num(item?.id ?? d?.id);
  const data = diaDe(d?.data ?? item?.data);
  const bruto = Number(d?.valor ?? item?.valor);
  let dc = String(d?.debCred ?? item?.debCred ?? "").toUpperCase();
  if (!id || !data || !Number.isFinite(bruto) || (dc !== "D" && dc !== "C")) return null;
  // Valor NEGATIVO é sempre saída. Medido em produção (14/12/2026): a 1ª versão
  // "virava o lado" de valor negativo e o Bradesco do mês saiu só com entradas
  // (o frete pago à transportadora como entrada, saldo inflado). Negativo com "D"
  // e negativo com "C" dão saída; positivo segue o debCred.
  if (bruto < 0) dc = "D";
  const conta = d?.contaFinanceira ?? item?.contaFinanceira ?? {};
  const contato = d?.contato ?? item?.contato ?? {};
  const origem = d?.origem ?? item?.origem ?? {};
  const cat = d?.categoria ?? item?.categoria ?? {};
  const transf = d?.transferencia ?? item?.transferencia;
  return {
    bling_id: id,
    conta_financeira_id: num(conta?.id),
    conta_financeira: txt(conta?.descricao ?? conta?.nome),
    data,
    competencia: diaDe(d?.competencia ?? item?.competencia),
    deb_cred: dc as DebCred,
    valor: Math.round(Math.abs(bruto) * 100) / 100,
    situacao: txt(d?.situacao ?? item?.situacao),
    historico: txt(d?.observacoes ?? item?.observacoes ?? item?.historico),
    categoria_id: num(cat?.id),
    categoria: txt(cat?.descricao),
    contato_id: num(contato?.id),
    contato_nome: txt(contato?.nome),
    contato_doc: txt(contato?.cnpj ?? contato?.numeroDocumento),
    origem_tipo: txt(origem?.tipo),
    origem_id: num(origem?.id),
    transferencia: transf == null ? null : String(transf).toUpperCase() === "S",
  };
}

export interface LancamentoNovo {
  data: string;            // AAAA-MM-DD
  competencia: string;     // AAAA-MM-DD
  valor: number;
  tipo: "entrada" | "saida";
  historico: string;
  contaFinanceiraId: number;
  categoriaId: number | null;
  contatoId: number | null;
}

export const MAX_HISTORICO = 2000;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** O que falta/está errado no lançamento novo; vazio = pode mandar. */
export function errosDoLancamento(n: LancamentoNovo, hoje: string): string[] {
  const e: string[] = [];
  if (!DIA.test(n.data ?? "")) e.push("Informe a data.");
  if (!DIA.test(n.competencia ?? "")) e.push("Informe a competência.");
  if (!(Number(n.valor) > 0)) e.push("Informe o valor (maior que zero).");
  if (n.tipo !== "entrada" && n.tipo !== "saida") e.push("Diga se é entrada ou saída.");
  if (!(n.historico ?? "").trim()) e.push("Informe o histórico.");
  if ((n.historico ?? "").length > MAX_HISTORICO) e.push(`Histórico com mais de ${MAX_HISTORICO} caracteres.`);
  if (!(Number(n.contaFinanceiraId) > 0)) e.push("Escolha a conta financeira.");
  // Data futura é lançamento PROGRAMADO no Bling; aqui só o que já aconteceu.
  if (DIA.test(n.data ?? "") && n.data > hoje) e.push("A data não pode ser futura.");
  return e;
}

/** O corpo do POST /caixas — a forma do SDK, campo a campo. */
export function corpoLancamento(n: LancamentoNovo) {
  return {
    data: n.data,
    competencia: n.competencia,
    valor: Math.round(Number(n.valor) * 100) / 100,
    debCred: n.tipo === "entrada" ? "C" : "D",
    observacoes: n.historico.trim().slice(0, MAX_HISTORICO),
    contaFinanceira: { id: Number(n.contaFinanceiraId) },
    ...(n.categoriaId ? { categoria: { id: Number(n.categoriaId) } } : {}),
    ...(n.contatoId ? { contato: { id: Number(n.contatoId) } } : {}),
  };
}

/** Janelas [de, ate] de no máximo `dias`, do fim para o começo (o recente primeiro). */
export function janelas(de: string, ate: string, dias: number): [string, string][] {
  const out: [string, string][] = [];
  const um = 86_400_000;
  let fim = new Date(`${ate}T12:00:00Z`).getTime();
  const ini = new Date(`${de}T12:00:00Z`).getTime();
  while (fim >= ini) {
    const comeco = Math.max(ini, fim - (dias - 1) * um);
    out.push([new Date(comeco).toISOString().slice(0, 10), new Date(fim).toISOString().slice(0, 10)]);
    fim = comeco - um;
  }
  return out;
}

// ── Transferência entre contas (20261276) ───────────────────────────────────
// A API não tem transferência: são DOIS lançamentos — saída na origem, entrada
// no destino — e o par fica em fin_caixas_transferencias.
export interface TransferenciaNova {
  origemId: number;
  destinoId: number;
  origemNome?: string | null;
  destinoNome?: string | null;
  valor: number;
  data: string;            // a saída
  floatDias?: number;      // a entrada cai `floatDias` depois
  historico?: string | null;
  /** Origem e destino no MESMO Bling (padrão). Entre matriz e filial os ids são de
   *  cadastros diferentes e podem coincidir: aí "mesma conta" não se aplica. */
  mesmaEmpresa?: boolean;
}

const somaDias = (dia: string, n: number) =>
  new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** Os dois lançamentos da transferência, ou os erros (vazio = pode mandar). */
export function lancamentosDaTransferencia(t: TransferenciaNova, hoje: string):
  { erros: string[]; saida?: LancamentoNovo; entrada?: LancamentoNovo; dataEntrada?: string } {
  const erros: string[] = [];
  const float = Number(t.floatDias ?? 0);
  if (!(Number(t.origemId) > 0)) erros.push("Escolha a conta de origem.");
  if (!(Number(t.destinoId) > 0)) erros.push("Escolha a conta de destino.");
  if ((t.mesmaEmpresa ?? true) && Number(t.origemId) > 0 && Number(t.origemId) === Number(t.destinoId)) {
    erros.push("Origem e destino são a mesma conta.");
  }
  if (!(Number(t.valor) > 0)) erros.push("Informe o valor (maior que zero).");
  if (!DIA.test(t.data ?? "")) erros.push("Informe a data da transferência.");
  if (!Number.isInteger(float) || float < 0 || float > 30) erros.push("Float bancário: de 0 a 30 dias.");
  if (erros.length) return { erros };
  const dataEntrada = somaDias(t.data, float);
  if (t.data > hoje) erros.push("A data não pode ser futura.");
  else if (dataEntrada > hoje) erros.push("Com o float, a entrada no destino cairia no futuro: lance quando o dinheiro entrar.");
  if (erros.length) return { erros };
  const nota = (t.historico ?? "").trim();
  const texto = (lado: string) => (nota ? `${lado} · ${nota}` : lado).slice(0, MAX_HISTORICO);
  const comum = { valor: Math.round(Number(t.valor) * 100) / 100, categoriaId: null, contatoId: null };
  return {
    erros,
    dataEntrada,
    saida: { ...comum, data: t.data, competencia: t.data, tipo: "saida", contaFinanceiraId: Number(t.origemId),
      historico: texto(`Transferência para ${t.destinoNome?.trim() || `conta ${t.destinoId}`}`) },
    entrada: { ...comum, data: dataEntrada, competencia: dataEntrada, tipo: "entrada", contaFinanceiraId: Number(t.destinoId),
      historico: texto(`Transferência de ${t.origemNome?.trim() || `conta ${t.origemId}`}`) },
  };
}
