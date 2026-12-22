// ─────────────────────────────────────────────────────────────────────────────
// Regras PURAS das contas a pagar/receber do Bling — sem rede, sem banco.
//
// Usadas pelas DUAS contas: `bling-contas-baixar` (matriz, Bling 1) e
// `bling2-contas` (filial, Bling 2). Uma regra só para dar baixa: duas cópias
// divergiriam, e divergir aqui não dá erro — dá borderô diferente conforme a
// empresa. Testadas em `src/test/bling/contasRegra.test.ts`.
// ─────────────────────────────────────────────────────────────────────────────

export type TipoConta = "pagar" | "receber";

/** Situações do Bling em que o título ainda tem o que pagar/receber. */
export const SITUACOES_ABERTAS = ["1", "3"] as const;
export const estaAberta = (situacao: string | null | undefined) =>
  situacao === "1" || situacao === "3";

/** Dia de Brasília de um instante (o Bling quer AAAA-MM-DD). */
export function diaBrasilia(instante: string | Date | null): string {
  const d = instante ? new Date(instante) : new Date();
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
}

/**
 * O que a pessoa escolheu no diálogo de baixa. Tudo opcional: sem nada, a baixa
 * é a de sempre (o saldo inteiro, pela conta do título).
 * ⚠️ `valor` é o que SAIU/ENTROU de fato (o "Valor pago" do Bling), já com juros
 * e multa somados e o desconto abatido. A parte que abate o título é
 * `valor − juros − multa + desconto`; menor que o saldo = baixa PARCIAL.
 */
export interface AjustesBaixa {
  portadorId?: number | null;
  juros?: number | null;
  multa?: number | null;
  desconto?: number | null;
  tarifa?: number | null;
  valor?: number | null;
  /** O texto que a pessoa escreveu (vai para o histórico da baixa no Bling). */
  historico?: string | null;
}

/** O que o título tem de mostrar no Bling DEPOIS da baixa — é o que se confere. */
export interface EsperadoBaixa {
  saldoAntes: number;
  /** Quanto do título esta baixa abate. */
  principal: number;
  valor: number;
  parcial: boolean;
  saldoDepois: number;
}

export type DecisaoBaixa =
  | { decisao: "enviar"; corpo: Record<string, unknown>; esperado: EsperadoBaixa }
  | { decisao: "ja_pago_no_bling" | "cancelado_no_bling" | "sem_portador" | "ajuste_invalido"; mensagem: string };

const centavos = (v: number) => Math.round(v * 100);
const reais = (c: number) => c / 100;
const brl = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;

/** Limite do campo no Bling ("2.000 caracteres" na tela de baixa). */
export const MAX_HISTORICO = 2000;

/** O histórico da tela, limpo: vazio = null (usa a marca padrão); passa do limite = cortado. */
export function historicoDaBaixa(h: unknown): string | null {
  const t = typeof h === "string" ? h.trim() : "";
  return t ? t.slice(0, MAX_HISTORICO) : null;
}

/** Lê um ajuste: vazio = 0; negativo, não numérico ou com mais de 2 casas = inválido (null). */
function ajuste(v: unknown): number | null {
  if (v == null || v === "") return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return null;
  return n;
}

/**
 * O que a baixa FARIA com este título do Bling (o detalhe `d`, lido AGORA) —
 * a MESMA regra no envio de verdade e no ensaio (teste por outro caminho
 * provaria o caminho errado).
 */
export function decidirBaixa(
  tipo: TipoConta, d: any, portadorPadrao: unknown, dia: string, quem: string | null, aj: AjustesBaixa = {},
): DecisaoBaixa {
  const situacao = d?.situacao != null ? String(d.situacao) : null;
  if (situacao === "2") return { decisao: "ja_pago_no_bling", mensagem: "Já estava baixado no Bling — nada enviado." };
  if (situacao === "4" || situacao === "5") {
    return { decisao: "cancelado_no_bling", mensagem: "O título está cancelado no Bling — a baixa não foi enviada." };
  }
  // A conta escolhida na tela vence a do título, que vence a padrão.
  const portador = Number(aj.portadorId) || Number(d?.portador?.id) || Number(portadorPadrao) || null;
  // ⚠️ Categoria é a do PRÓPRIO título, ou nenhuma. Medido em 21/10/2026:
  // 160 de 161 títulos abertos não têm categoria no Bling — e categoria de
  // receita ≠ de despesa, então um "padrão" único erraria metade. Sem ela o
  // campo não vai; se o Bling exigir, a recusa dele aparece na linha.
  const categoria = Number(d?.categoria?.id) || null;
  if (!portador) {
    return { decisao: "sem_portador", mensagem: "O Bling exige a conta (portador) para dar baixa, e o título não tem" +
      " — escolha a conta no diálogo, preencha no título no Bling, ou o portador padrão na configuração da baixa." };
  }

  const corpo: Record<string, unknown> = {
    data: dia,
    usarDataVencimento: false,
    portador: { id: portador },
    ...(categoria ? { categoria: { id: categoria } } : {}),
    // O texto da pessoa vai como ela escreveu (é por ele que ela acha a baixa
    // no Bling depois); vazio, a marca de sempre.
    historico: historicoDaBaixa(aj.historico) ?? `Baixa pelo CarboHub Finanças${quem ? ` (${quem})` : ""}`,
  };
  const juros = ajuste(aj.juros), multa = ajuste(aj.multa), desconto = ajuste(aj.desconto), tarifa = ajuste(aj.tarifa);
  if (juros == null || multa == null || desconto == null || tarifa == null) {
    return { decisao: "ajuste_invalido", mensagem: "Juros, multa, desconto e tarifa têm de ser valores em reais, sem sinal de menos." };
  }
  // ⚠️ Tarifa só no RECEBIMENTO. Medido nos borderôs reais da matriz (22/10/2026,
  // 24 de 30 a receber, todas do ML): a tarifa é o que a plataforma/banco RETEVE,
  // e o Bling a soma ao valor recebido para quitar — 28,26 recebidos + 11,64 de
  // tarifa quitam 39,90. No pagamento nenhum dos 30 borderôs usou tarifa, e o
  // sentido dela ali não está medido: recusar é melhor que adivinhar.
  if (tipo === "pagar" && tarifa > 0) {
    return { decisao: "ajuste_invalido", mensagem: "Tarifa só existe no recebimento — no pagamento, some o custo ao valor pago como juros ou multa." };
  }
  const saldoAntes = Number(d?.saldo) > 0 ? Number(d.saldo) : Number(d?.valor) || 0;
  const cSaldo = centavos(saldoAntes);
  // O que o valor de fato tem A MAIS que o principal: juros e multa somam,
  // desconto e tarifa (retida) abatem.
  const cAcres = centavos(juros) + centavos(multa) - centavos(desconto) - centavos(tarifa);
  const informado = aj.valor == null || (aj.valor as unknown) === "" ? null : Number(aj.valor);
  if (informado != null && (!Number.isFinite(informado) || informado <= 0 || Math.abs(informado * 100 - Math.round(informado * 100)) > 1e-6)) {
    return { decisao: "ajuste_invalido", mensagem: "O valor pago tem de ser maior que zero, com até 2 casas." };
  }
  // Saldo que o Bling não informou: só a baixa de sempre (sem valor) é segura —
  // parcial ou ajuste exigiriam saber de quanto é o título.
  if (cSaldo <= 0) {
    if (informado != null || cAcres !== 0 || centavos(tarifa) > 0) {
      return { decisao: "ajuste_invalido", mensagem: "O Bling não informou o saldo do título — dê a baixa sem ajustes, ou faça-a no Bling." };
    }
    return { decisao: "enviar", corpo, esperado: { saldoAntes: 0, principal: 0, valor: 0, parcial: false, saldoDepois: 0 } };
  }
  const cValor = informado != null ? centavos(informado) : cSaldo + cAcres;
  const cPrincipal = cValor - cAcres;
  if (cPrincipal <= 0) {
    return { decisao: "ajuste_invalido", mensagem: "O valor pago não cobre os juros e a multa — nada abateria do título." };
  }
  if (cPrincipal > cSaldo) {
    return { decisao: "ajuste_invalido", mensagem: `O valor pago passa do saldo em aberto (${brl(saldoAntes)}) — a diferença entra como juros ou multa.` };
  }
  const parcial = cPrincipal < cSaldo;
  const temAjuste = cAcres !== 0 || centavos(tarifa) > 0;

  // Os nomes `juros`, `desconto`, `acrescimo` (a MULTA da tela do Bling) e
  // `tarifa` são os que o Bling devolve nos borderôs reais (raio-x de
  // 22/10/2026: `pagamentos[].juros/tarifa/desconto/acrescimo/valorPago`).
  // ⚠️ O Bling IGNORA CALADO campo que não conhece, então quem prova que o
  // POST os leu continua sendo a CONFERÊNCIA (`conferirBaixa`), nunca o 200.
  if (juros > 0) corpo.juros = juros;
  if (multa > 0) corpo.acrescimo = multa;
  if (desconto > 0) corpo.desconto = desconto;
  if (tarifa > 0) corpo.tarifa = tarifa;
  // ⚠️ Valor só quando é preciso: sem ele o Bling baixa o SALDO, que é o caso
  // comum (o corpo do ensaio de 22/10). Parcial, título já parcial ou com
  // ajuste mandam o valor de fato.
  // ⚠️ Vão os DOIS nomes, com o mesmo valor, nos DOIS tipos: o borderô real
  // devolve `valorPago` (a pagar e a receber), e a especificação da API v3
  // (o SDK gerado dela, bling-erp-api 6.0.0) declara `valorRecebido` no corpo
  // do /baixar — também no de contas a PAGAR. O que o Bling não conhecer ele
  // ignora; e se ignorasse o valor, uma baixa com tarifa quitaria pelo valor
  // CHEIO — certo no saldo, errado no banco, e a conferência não veria.
  if (parcial || temAjuste || situacao === "3") {
    corpo.valorPago = reais(cValor);
    corpo.valorRecebido = reais(cValor);
  }
  return {
    decisao: "enviar", corpo,
    esperado: { saldoAntes, principal: reais(cPrincipal), valor: reais(cValor), parcial, saldoDepois: reais(cSaldo - cPrincipal) },
  };
}

/**
 * Confere o título relido no Bling DEPOIS da baixa contra o esperado. Devolve o
 * motivo da divergência, ou null se bate. ⚠️ Existe porque o Bling ignora campo
 * desconhecido em silêncio: medido por terceiros, um valor parcial mal nomeado
 * QUITOU o título inteiro com 200. Divergiu ⇒ quem chama desfaz o borderô.
 */
export function conferirBaixa(esp: EsperadoBaixa, depois: { situacao?: unknown; saldo?: unknown }): string | null {
  const sit = depois?.situacao != null ? String(depois.situacao) : null;
  const saldo = Number(depois?.saldo);
  if (esp.parcial) {
    if (sit === "2") return `O Bling quitou o título inteiro em vez da baixa parcial de ${brl(esp.principal)}.`;
    if (sit !== "3") return `O título não ficou parcial no Bling (situação ${sit ?? "desconhecida"}).`;
    if (Number.isFinite(saldo) && Math.abs(centavos(saldo) - centavos(esp.saldoDepois)) > 1) {
      return `O Bling deixou ${brl(saldo)} em aberto; o esperado era ${brl(esp.saldoDepois)}.`;
    }
    return null;
  }
  if (sit === "3") {
    return `O Bling deixou ${Number.isFinite(saldo) ? brl(saldo) : "um saldo"} em aberto em vez de quitar o título.`;
  }
  if (sit !== "2") return `O título não ficou baixado no Bling (situação ${sit ?? "desconhecida"}).`;
  return null;
}

/** Os ajustes que vieram da tela (JSON solto) — só os campos conhecidos. */
export function lerAjustes(x: unknown): AjustesBaixa {
  const o = (x && typeof x === "object") ? x as Record<string, unknown> : {};
  const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
  return {
    portadorId: Number(o.portador_id ?? o.portadorId) > 0 ? Number(o.portador_id ?? o.portadorId) : null,
    juros: num(o.juros), multa: num(o.multa), desconto: num(o.desconto), tarifa: num(o.tarifa),
    valor: num(o.valor),
    historico: historicoDaBaixa(o.historico),
  };
}

/** Os ids de borderô do detalhe do título (a lista vem como `[{id}]` ou `[id]`). */
export function idsDeBordero(lista: unknown): number[] {
  return (Array.isArray(lista) ? lista : [])
    .map((x: any) => Number(typeof x === "object" ? x?.id : x))
    .filter((n) => Number.isFinite(n) && n > 0);
}

/**
 * A data escolhida na tela para a baixa: AAAA-MM-DD válida, nunca no futuro
 * (dia de Brasília) e nunca antes de 2000. Vazia = hoje. Devolve `null` quando
 * inválida — a função recusa, nunca troca por outra data calada.
 */
export function dataDaBaixa(informada: unknown, hoje: string): string | null {
  if (informada == null || informada === "") return hoje;
  const s = String(informada).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00Z`);
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;
  if (s > hoje || s < "2000-01-01") return null;
  return s;
}

// ── Espelho da filial: o que fazer com uma rodada da listagem de ABERTOS ────

export interface LocalConta { situacao: string | null; valor: number | null; saldo: number | null; vencimento: string | null }
export interface ListadaConta { bling_id: number; situacao: string | null; valor: number | null; saldo: number | null; vencimento: string | null }

export interface PlanoEspelho {
  /** O Bling IGNOROU o filtro "só em aberto": veio título quitado/cancelado. */
  filtroIgnorado: boolean;
  /** Ids listados que não existem aqui: entram por inteiro. */
  novos: number[];
  /** Ids que existem aqui e mudaram de situação, valor, saldo ou vencimento. */
  mudaram: number[];
  /** Abertos AQUI que sumiram da lista de abertos do Bling: pede o detalhe. */
  sumiram: number[];
}

/**
 * Compara o espelho com a listagem COMPLETA de abertos do Bling.
 *
 * ⚠️ Se a listagem traz um título fora de {1,3}, o filtro não foi aplicado e a
 * lista NÃO é "os abertos" — `sumiram` viria inteiro errado (tudo o que não
 * caiu na 1ª página pareceria quitado). Nesse caso o plano sai VAZIO e marca
 * `filtroIgnorado`: melhor não andar do que andar errado.
 */
export function planejarEspelho(locais: Map<number, LocalConta>, listados: ListadaConta[]): PlanoEspelho {
  if (listados.some((l) => !estaAberta(l.situacao))) {
    return { filtroIgnorado: true, novos: [], mudaram: [], sumiram: [] };
  }
  const vistos = new Set<number>();
  const novos: number[] = [];
  const mudaram: number[] = [];
  const mesmoNumero = (a: number | null, b: number | null) =>
    (a == null && b == null) || (a != null && b != null && Math.abs(a - b) < 0.005);
  for (const l of listados) {
    vistos.add(l.bling_id);
    const loc = locais.get(l.bling_id);
    if (!loc) { novos.push(l.bling_id); continue; }
    // ⚠️ Campo que a LISTAGEM não traz (o saldo costuma vir só no detalhe) não
    // conta como mudança: senão todo título "mudaria" em toda rodada e a
    // gravação apagaria o saldo bom com nulo.
    if (loc.situacao !== l.situacao
        || (l.valor != null && !mesmoNumero(loc.valor, l.valor))
        || (l.saldo != null && !mesmoNumero(loc.saldo, l.saldo))
        || (l.vencimento != null && loc.vencimento !== l.vencimento)) {
      mudaram.push(l.bling_id);
    }
  }
  const sumiram: number[] = [];
  for (const [id, loc] of locais) if (estaAberta(loc.situacao) && !vistos.has(id)) sumiram.push(id);
  return { filtroIgnorado: false, novos, mudaram, sumiram };
}

// ── Conta a pagar E a receber CRIADA pelo sistema no Bling ──────────────────
// O formulário é o do Bling ("Conta a pagar" / "Conta a receber"): contato,
// valor, emissão, competência, vencimento, histórico, forma de pagamento, conta
// financeira (portador), categoria, nº do documento e — só no receber — vendedor.
// Os nomes dos campos são os do POST /contas/pagar e /contas/receber da API v3.
// ⚠️ Juros mensal (%) e multa (%) NÃO são campos da conta: no Bling eles vêm da
// FORMA DE PAGAMENTO (`/formas-pagamentos` traz `juros` e `multa`). É por isso
// que a tela do Bling os preenche ao escolher a forma — e por isso a nossa os
// MOSTRA da forma escolhida, sem mandá-los. Mandar um campo que a API não tem
// seria ignorado calado.

export interface ParcelaNova { vencimento: string; valor: number }
export interface ContaPagarNova {
  contatoId: number;
  portadorId: number | null;
  historico: string;
  numeroDocumento: string | null;
  parcelas: ParcelaNova[];
  /** AAAA-MM-DD; ausente = hoje. */
  emissao?: string | null;
  /** AAAA-MM-DD; ausente = hoje. */
  competencia?: string | null;
  formaPagamentoId?: number | null;
  categoriaId?: number | null;
  /** Só no RECEBER. */
  vendedorId?: number | null;
}
/** O nome diz pagar por história; vale para os dois tipos. */
export type ContaNova = ContaPagarNova;

export const MAX_PARCELAS = 36;
/** "0 de 2.000 caracteres", como na tela do Bling. */
export const MAX_HISTORICO_CONTA = 2000;

const diaValido = (v: string | null | undefined) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v ?? "")) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && v! >= "2000-01-01" && v! <= "2100-12-31";
};

/**
 * Confere o pedido da tela ANTES de falar com o Bling. Devolve o motivo da
 * recusa, ou null. ⚠️ Nada é corrigido calado: data inválida, valor zerado ou
 * parcela demais RECUSAM — trocar por outro valor seria criar título errado.
 * O histórico é opcional, como no Bling.
 */
export function erroDaContaNova(c: ContaPagarNova, hoje: string, tipo: TipoConta = "pagar"): string | null {
  if (!Number.isFinite(c.contatoId) || c.contatoId <= 0) return tipo === "receber" ? "Escolha o cliente." : "Escolha o fornecedor.";
  if ((c.historico ?? "").trim().length > MAX_HISTORICO_CONTA) return `O histórico passa de ${MAX_HISTORICO_CONTA.toLocaleString("pt-BR")} caracteres.`;
  if (c.emissao != null && c.emissao !== "" && !diaValido(c.emissao)) return "Data de emissão inválida.";
  if (c.competencia != null && c.competencia !== "" && !diaValido(c.competencia)) return "Competência inválida.";
  if (tipo === "pagar" && Number(c.vendedorId) > 0) return "Vendedor só existe na conta a receber.";
  if (!Array.isArray(c.parcelas) || c.parcelas.length === 0) return "Informe ao menos uma parcela.";
  if (c.parcelas.length > MAX_PARCELAS) return `No máximo ${MAX_PARCELAS} parcelas.`;
  for (const [i, p] of c.parcelas.entries()) {
    const n = c.parcelas.length > 1 ? ` (parcela ${i + 1})` : "";
    if (!diaValido(p.vencimento)) return `Vencimento inválido${n}.`;
    if (!Number.isFinite(p.valor) || p.valor <= 0) return `Valor inválido${n}.`;
    if (Math.round(p.valor * 100) !== Math.round(p.valor * 100 * 1e6) / 1e6) return `Valor com mais de 2 casas${n}.`;
  }
  void hoje;
  return null;
}

/**
 * O corpo do POST /contas/pagar (ou /contas/receber) de UMA parcela — a forma
 * de uma conta real que o Bling já aceitou (medida em 22/10/2026), com os
 * campos opcionais da API v3. ⚠️ Cada parcela vira uma conta de ocorrência
 * ÚNICA (tipo 1, 1.342 das contas medidas): número, datas e valores ficam sob o
 * nosso controle, e o espelho traz cada uma como sempre trouxe.
 */
export function corpoContaPagar(c: ContaPagarNova, i: number, hoje: string, tipo: TipoConta = "pagar"): Record<string, unknown> {
  const p = c.parcelas[i];
  const total = c.parcelas.length;
  const h = (c.historico ?? "").trim();
  const historico = total > 1 ? (h ? `${h} — parcela ${i + 1}/${total}` : `Parcela ${i + 1}/${total}`) : h;
  return {
    vencimento: p.vencimento,
    valor: Math.round(p.valor * 100) / 100,
    contato: { id: c.contatoId },
    ...(Number(c.formaPagamentoId) > 0 ? { formaPagamento: { id: Number(c.formaPagamentoId) } } : {}),
    ...(c.portadorId ? { portador: { id: c.portadorId } } : {}),
    ...(Number(c.categoriaId) > 0 ? { categoria: { id: Number(c.categoriaId) } } : {}),
    ...(tipo === "receber" && Number(c.vendedorId) > 0 ? { vendedor: { id: Number(c.vendedorId) } } : {}),
    historico,
    dataEmissao: c.emissao || hoje,
    competencia: c.competencia || hoje,
    ...(c.numeroDocumento?.trim() ? { numeroDocumento: c.numeroDocumento.trim() } : {}),
    ocorrencia: { tipo: 1 },
  };
}

/**
 * O que o Bling NÃO guardou do que foi mandado: o detalhe é relido depois de
 * criar, e cada id pedido é conferido. ⚠️ O Bling ignora campo desconhecido
 * calado — sem esta conferência, uma categoria recusada viraria conta "sem
 * categoria" sem ninguém saber.
 */
export function camposNaoGuardados(corpo: Record<string, unknown>, detalhe: any): string[] {
  const faltou: string[] = [];
  const rotulos: Record<string, string> = {
    formaPagamento: "forma de pagamento", portador: "conta financeira", categoria: "categoria", vendedor: "vendedor",
  };
  for (const k of Object.keys(rotulos)) {
    const pedido = Number((corpo[k] as any)?.id);
    if (!(pedido > 0)) continue;
    if (Number(detalhe?.[k]?.id) !== pedido) faltou.push(rotulos[k]);
  }
  return faltou;
}

/**
 * Parcelas iguais a partir de um total: centavos da sobra na ÚLTIMA (a mesma
 * regra do contas a receber), vencimentos de mês em mês a partir do primeiro.
 * ⚠️ Dia 31 em mês curto vira o último dia daquele mês, nunca o mês seguinte.
 */
export function dividirEmParcelas(total: number, n: number, primeiroVencimento: string): ParcelaNova[] {
  if (!(n >= 1) || !Number.isFinite(total) || total <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(primeiroVencimento)) return [];
  const centavos = Math.round(total * 100);
  const base = Math.floor(centavos / n);
  const [a, m, d] = primeiroVencimento.split("-").map(Number);
  const out: ParcelaNova[] = [];
  for (let i = 0; i < n; i++) {
    const ultimoDia = new Date(Date.UTC(a, m - 1 + i + 1, 0)).getUTCDate();
    const dt = new Date(Date.UTC(a, m - 1 + i, Math.min(d, ultimoDia)));
    const valor = i === n - 1 ? centavos - base * (n - 1) : base;
    out.push({ vencimento: dt.toISOString().slice(0, 10), valor: valor / 100 });
  }
  return out;
}

// ── Raio-x dos borderôs (ENSAIO, só lê) ─────────────────────────────────────
// Os nomes de juros/multa/desconto/tarifa e do valor parcial vieram da doc, e o
// Bling IGNORA calado campo desconhecido. A prova mais barata, sem escrever
// nada, é ler os borderôs que o time JÁ fez no próprio Bling: neles, cada campo
// que vem com valor diferente de zero é um nome que o Bling de fato usa.

const AJUSTE = /juro|multa|desc|acresc|tarifa|taxa/i;

/** Conta as chaves dos borderôs (topo e pagamentos) e separa os exemplos que importam. */
export function censoBorderos(lista: { titulo: number; situacao: string | null; bordero: any }[]) {
  const topo: Record<string, number> = {};
  const pag: Record<string, number> = {};
  const naoZero: Record<string, number> = {};
  const historicos: string[] = [];
  let doCarbohub = 0;
  const comAjuste: unknown[] = [];
  const parciais: unknown[] = [];
  for (const { titulo, situacao, bordero } of lista) {
    const bo = bordero ?? {};
    for (const k of Object.keys(bo)) topo[k] = (topo[k] ?? 0) + 1;
    const h = typeof bo.historico === "string" ? bo.historico.trim() : "";
    if (h) { if (historicos.length < 8 && !historicos.includes(h)) historicos.push(h); if (/carbohub/i.test(h)) doCarbohub++; }
    let temAjuste = false;
    for (const p of Array.isArray(bo.pagamentos) ? bo.pagamentos : []) {
      for (const [k, v] of Object.entries(p ?? {})) {
        pag[k] = (pag[k] ?? 0) + 1;
        if (typeof v === "number" && v !== 0) { naoZero[k] = (naoZero[k] ?? 0) + 1; if (AJUSTE.test(k)) temAjuste = true; }
      }
    }
    for (const [k, v] of Object.entries(bo)) {
      if (typeof v === "number" && v !== 0 && AJUSTE.test(k)) { naoZero[`(topo) ${k}`] = (naoZero[`(topo) ${k}`] ?? 0) + 1; temAjuste = true; }
    }
    if (temAjuste && comAjuste.length < 5) comAjuste.push({ titulo, situacao, bordero: bo });
    if (situacao === "3" && parciais.length < 3) parciais.push({ titulo, bordero: bo });
  }
  return {
    lidos: lista.length,
    chaves_do_bordero: topo,
    chaves_dos_pagamentos: pag,
    campos_com_valor: naoZero,
    historicos_exemplo: historicos,
    historicos_do_carbohub: doCarbohub,
    exemplos_com_ajuste: comAjuste,
    exemplos_parcial: parciais,
    exemplo_simples: lista.find((x) => !comAjuste.some((c: any) => c.titulo === x.titulo))?.bordero ?? null,
  };
}

/** O último borderô de cada título (o `detalhe->borderos` do espelho). */
export function ultimoBordero(borderos: unknown): number | null {
  if (!Array.isArray(borderos)) return null;
  const ids = borderos.map((x: any) => Number(typeof x === "object" ? x?.id : x)).filter((n) => n > 0);
  return ids.length ? Math.max(...ids) : null;
}

// ── O espelho IGUAL ao Bling: o que reler, e quando ─────────────────────────
// A listagem do Bling só traz id, situação, valor e vencimento. Saldo (baixa
// parcial), número do documento, histórico, conta financeira e os borderôs (a
// data e o valor de cada baixa) vêm do DETALHE — que antes era lido UMA vez,
// quando o título nascia ou mudava de situação. Segunda baixa parcial, título
// editado no Bling e baixa refeita com outra data ficavam para sempre com o
// dado velho. Aqui se decide a fila de releitura de cada rodada.

/** Uma linha do espelho, só com o que a fila precisa. */
export interface LinhaEspelho {
  bling_id: number;
  situacao: string | null;
  detalhe_em: string | null;
  visto_em: string | null;
  data_pagamento: string | null;
}

export interface PlanoReleitura {
  /** Os títulos a reler nesta rodada, na ordem. */
  fila: number[];
  /** Estão no espelho e a listagem COMPLETA não trouxe: podem ter sido excluídos no Bling. */
  naoVistos: number[];
  /** Muita coisa fora da lista: a listagem provavelmente não é a lista inteira. */
  suspeita: boolean;
}

export const SITUACAO_EXCLUIDO = "excluido";
/** Título em aberto é relido no máximo a cada 30 min; o resto, a cada 12 h. */
export const INTERVALO_ABERTO_MS = 30 * 60 * 1000;
export const INTERVALO_RESTO_MS = 12 * 60 * 60 * 1000;
/** Por rodada: quantos "não vistos" e quantos "quitado sem data" entram na fila. */
export const NAO_VISTOS_POR_RODADA = 15;
export const SEM_DATA_POR_RODADA = 15;

const instante = (s: string | null) => (s ? new Date(s).getTime() : 0);
const maisAntigoPrimeiro = (a: LinhaEspelho, b: LinhaEspelho) =>
  instante(a.detalhe_em) - instante(b.detalhe_em) || a.bling_id - b.bling_id;

/**
 * A fila de releitura do detalhe, por prioridade:
 *   1. novo ou mudou de situação na listagem (`urgentes`);
 *   2. nunca teve detalhe (os mais recentes primeiro);
 *   3. não veio na listagem completa (o GET diz se foi excluído: 404);
 *   4. quitado ou parcial sem data de baixa;
 *   5. o resto em rodízio, do detalhe mais antigo: 70% para os em aberto (é onde
 *      o saldo muda), 30% para os demais — sem a cota, com muitos títulos em
 *      aberto o histórico quitado nunca seria relido.
 * ⚠️ `naoVistos` só existe com a listagem COMPLETA: lista cortada não prova nada.
 * ⚠️ Nada é relido antes do intervalo mínimo: com poucos títulos a rodada
 * releria tudo a cada 10 min, gastando a cota da API do Bling à toa.
 */
export function planejarReleitura(o: {
  linhas: LinhaEspelho[];
  urgentes: number[];
  listagemCompleta: boolean;
  inicioDaListagem: string;
  agora: string;
  teto: number;
}): PlanoReleitura {
  const agora = instante(o.agora);
  const vivas = o.linhas.filter((l) => l.situacao !== SITUACAO_EXCLUIDO);
  const naoVistosLinhas = o.listagemCompleta
    ? vivas.filter((l) => instante(l.visto_em) < instante(o.inicioDaListagem)).sort(maisAntigoPrimeiro)
    : [];
  const suspeita = naoVistosLinhas.length > Math.max(20, Math.floor(vivas.length * 0.1));

  const fila: number[] = [];
  const posto = new Set<number>();
  const por = (id: number) => {
    if (fila.length >= o.teto || posto.has(id)) return false;
    posto.add(id); fila.push(id); return true;
  };

  o.urgentes.forEach(por);
  vivas.filter((l) => !l.detalhe_em).sort((a, b) => b.bling_id - a.bling_id).forEach((l) => por(l.bling_id));
  naoVistosLinhas.slice(0, NAO_VISTOS_POR_RODADA).forEach((l) => por(l.bling_id));
  vivas.filter((l) => (l.situacao === "2" || l.situacao === "3") && !l.data_pagamento && l.detalhe_em)
    .sort(maisAntigoPrimeiro).slice(0, SEM_DATA_POR_RODADA).forEach((l) => por(l.bling_id));

  const vencida = (l: LinhaEspelho, intervalo: number) => !!l.detalhe_em && agora - instante(l.detalhe_em) >= intervalo;
  const abertos = vivas.filter((l) => estaAberta(l.situacao) && vencida(l, INTERVALO_ABERTO_MS)).sort(maisAntigoPrimeiro);
  const resto = vivas.filter((l) => !estaAberta(l.situacao) && vencida(l, INTERVALO_RESTO_MS)).sort(maisAntigoPrimeiro);
  const sobra = Math.max(0, o.teto - fila.length);
  const cotaAbertos = Math.ceil(sobra * 0.7);
  let postosAbertos = 0;
  for (const l of abertos) { if (postosAbertos >= cotaAbertos) break; if (por(l.bling_id)) postosAbertos++; }
  for (const l of resto) if (!por(l.bling_id) && fila.length >= o.teto) break;
  for (const l of abertos) if (!por(l.bling_id) && fila.length >= o.teto) break;

  return { fila, naoVistos: naoVistosLinhas.map((l) => l.bling_id), suspeita };
}

/** O que o borderô diz desta baixa: o dia e, quando dá para saber qual é a linha do título, os valores. */
export interface BaixaDoBordero {
  id: number | null;
  data: string | null;
  valorPago: number | null;
  juros: number | null;
  desconto: number | null;
  acrescimo: number | null;
  tarifa: number | null;
}

/**
 * Lê o borderô de um título. O borderô pode cobrir VÁRIOS títulos e as linhas
 * (`pagamentos`) não trazem o id do título — só contato e número do documento.
 * Uma linha só ⇒ é ela. Várias ⇒ a que casa por número do documento (e contato,
 * se o número repetir); sem casamento ÚNICO os valores ficam nulos e só a data
 * vale. ⚠️ Escolher uma linha "parecida" poria o valor pago de outro título aqui.
 */
export function baixaDoBordero(bordero: any, titulo: { numero?: string | null; contato_id?: number | null }): BaixaDoBordero {
  const dia = typeof bordero?.data === "string" ? bordero.data.slice(0, 10) : "";
  const data = /^\d{4}-\d{2}-\d{2}$/.test(dia) && dia !== "0000-00-00" ? dia : null;
  const vazio: BaixaDoBordero = { id: Number(bordero?.id) || null, data, valorPago: null, juros: null, desconto: null, acrescimo: null, tarifa: null };
  const pags: any[] = Array.isArray(bordero?.pagamentos) ? bordero.pagamentos : [];
  let linha: any = pags.length === 1 ? pags[0] : null;
  if (!linha && pags.length > 1) {
    const numero = String(titulo.numero ?? "").trim();
    let cands = numero ? pags.filter((p) => String(p?.numeroDocumento ?? "").trim() === numero) : [];
    if (cands.length > 1 && titulo.contato_id) cands = cands.filter((p) => Number(p?.contato?.id) === Number(titulo.contato_id));
    if (cands.length === 1) linha = cands[0];
  }
  if (!linha) return vazio;
  const n = (v: unknown) => (v == null || v === "" || isNaN(Number(v)) ? null : Number(v));
  return { ...vazio, valorPago: n(linha.valorPago), juros: n(linha.juros), desconto: n(linha.desconto), acrescimo: n(linha.acrescimo), tarifa: n(linha.tarifa) };
}
