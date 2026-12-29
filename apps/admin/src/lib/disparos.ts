// Regras PURAS da tela de Disparos (Admin → E-commerce → Disparos). O banco é
// quem decide o público e as travas (`carbo_campanha_*`, migração 20261299);
// aqui só rótulo, prévia e conta de tela. Teste: `src/test/disparos/tela.test.ts`.

export type Publico = "carrinho" | "clientes" | "recompra" | "todos";

/** O que a tela oferece. ⚠️ Os ids são os que `carbo_campanha_publico_base` aceita.
 *  `recompra` saiu da lista (29/12/2026): é "Clientes" com a última compra há mais
 *  de N dias. O id continua LIDO nos disparos antigos (`rotuloDoPublico`). */
export const PUBLICOS: { id: Publico; rotulo: string }[] = [
  { id: "clientes", rotulo: "Clientes" },
  { id: "carrinho", rotulo: "Carrinhos" },
  { id: "todos", rotulo: "Clientes + carrinhos" },
];
const ROTULO_DO_PUBLICO: Record<string, string> = {
  clientes: "Clientes", carrinho: "Carrinhos abandonados", todos: "Clientes + carrinhos", recompra: "Clientes",
};

export const temClientes = (p: string | null | undefined) => p === "clientes" || p === "todos" || p === "recompra";
export const temCarrinhos = (p: string | null | undefined) => p === "carrinho" || p === "todos";

/** Como recortar os clientes pela ÚLTIMA compra. */
export type ModoCompra = "qualquer" | "periodo" | "sem_comprar";
export const MODOS_COMPRA: { id: ModoCompra; rotulo: string }[] = [
  { id: "qualquer", rotulo: "Qualquer data" },
  { id: "periodo", rotulo: "No período" },
  { id: "sem_comprar", rotulo: "Há mais de" },
];

/** O filtro por disparo anterior. ⚠️ Os ids são os do banco (`ref_quem`, 20261324). */
export type RefQuem = "respondeu" | "nao_respondeu" | "recebeu" | "fora_respondeu" | "fora_recebeu";
export const FILTROS_REF: { id: RefQuem; rotulo: string }[] = [
  { id: "respondeu", rotulo: "Só quem respondeu" },
  { id: "nao_respondeu", rotulo: "Só quem recebeu e não respondeu" },
  { id: "recebeu", rotulo: "Só quem recebeu" },
  { id: "fora_respondeu", rotulo: "Tirar quem respondeu" },
  { id: "fora_recebeu", rotulo: "Tirar quem recebeu" },
];
/** De qual disparo: qualquer um, os do modelo escolhido, ou o id de um disparo. */
export const REF_QUALQUER = "qualquer";
export const REF_MODELO = "modelo";

export type OrigemVar = "primeiro_nome" | "nome" | "fixo";
export const ORIGENS: { id: OrigemVar; rotulo: string }[] = [
  { id: "primeiro_nome", rotulo: "Primeiro nome" },
  { id: "nome", rotulo: "Nome completo" },
  { id: "fixo", rotulo: "Texto fixo" },
];

/** O formato do `montarPayload` do servidor: `fixo` é a reserva de uma origem que não existe. */
export interface VarDisparo { nome: string; de: OrigemVar; fallback?: string }

export interface ParamsPublico {
  /** Antigos: `dias` vale para os dois lados; `sem_comprar_dias` só no público `recompra`. */
  dias?: number; sem_comprar_dias?: number;
  pular_dias?: number;
  comprou_de?: string; comprou_ate?: string;
  carrinho_dias?: number;
  ref_quem?: RefQuem; ref_disparo?: string; ref_modelo?: string; ref_dias?: number;
}

/** O que a pessoa preencheu no bloco Público. */
export interface CamposPublico {
  compra: ModoCompra; comprouDe: string; comprouAte: string; semComprar: string;
  carrinhoDias: string;
  pular: string;
  refQuem: RefQuem | ""; refAlvo: string; refDias: string;
}
export const CAMPOS_VAZIOS: CamposPublico = {
  compra: "qualquer", comprouDe: "", comprouAte: "", semComprar: "30",
  carrinhoDias: "", pular: "", refQuem: "", refAlvo: REF_MODELO, refDias: "",
};

const inteiro = (v: string | number | null | undefined): number | null => {
  const n = Math.floor(Number(String(v ?? "").trim()));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const ehDia = (v: string | null | undefined): v is string => /^\d{4}-\d{2}-\d{2}$/.test((v ?? "").trim());
const ehUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Hoje em Brasília (AAAA-MM-DD). */
export function hojeEmBrasilia(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
}
/** O dia `dias` antes de `dia` (data pura, sem fuso). */
export function diaMenos(dia: string, dias: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d - dias, 12)).toISOString().slice(0, 10);
}
const diaBr = (dia: string) => { const [a, m, d] = dia.split("-"); return `${d}/${m}/${a}`; };

/** O que vai ao banco: só o que foi preenchido e só o que vale para o público. */
export function paramsDoPublico(
  publico: Publico, c: Partial<CamposPublico>, ctx: { modelo?: string | null; hoje?: string } = {},
): ParamsPublico {
  const p: ParamsPublico = {};
  if (temClientes(publico)) {
    if (c.compra === "periodo") {
      if (ehDia(c.comprouDe)) p.comprou_de = c.comprouDe.trim();
      if (ehDia(c.comprouAte)) p.comprou_ate = c.comprouAte.trim();
    } else if (c.compra === "sem_comprar") {
      // "Há mais de N dias" = a última compra foi até N dias atrás.
      const n = inteiro(c.semComprar);
      if (n) p.comprou_ate = diaMenos(ctx.hoje ?? hojeEmBrasilia(), n);
    }
  }
  if (temCarrinhos(publico)) {
    const carr = inteiro(c.carrinhoDias);
    if (carr) p.carrinho_dias = carr;
  }
  const pular = inteiro(c.pular);
  if (pular) p.pular_dias = pular;
  if (c.refQuem) {
    p.ref_quem = c.refQuem;
    const alvo = c.refAlvo ?? REF_QUALQUER;
    if (alvo === REF_MODELO) { if (ctx.modelo) p.ref_modelo = ctx.modelo; }
    else if (ehUuid(alvo)) p.ref_disparo = alvo;
    const dias = inteiro(c.refDias);
    if (dias) p.ref_dias = dias;
  }
  return p;
}

/** O que falta no bloco Público para o disparo poder ser salvo; nulo = pode. */
export function faltaNoPublico(publico: Publico | "", c: Partial<CamposPublico>, ctx: { modelo?: string | null } = {}): string | null {
  if (!publico) return "Escolha o público.";
  if (temClientes(publico)) {
    if (c.compra === "periodo" && ehDia(c.comprouDe) && ehDia(c.comprouAte) && c.comprouDe > c.comprouAte) {
      return "Na última compra, a data inicial é depois da final.";
    }
    if (c.compra === "periodo" && !ehDia(c.comprouDe) && !ehDia(c.comprouAte)) return "Escolha o período da última compra.";
    if (c.compra === "sem_comprar" && !inteiro(c.semComprar)) return "Informe há quantos dias foi a última compra.";
  }
  if (c.refQuem && (c.refAlvo ?? REF_QUALQUER) === REF_MODELO && !ctx.modelo) return "Escolha o modelo.";
  return null;
}

export function rotuloDoPublico(publico: string, params: ParamsPublico | null | undefined): string {
  const partes = [ROTULO_DO_PUBLICO[publico] ?? publico];
  if (publico === "recompra") partes.push(`sem comprar há ${params?.sem_comprar_dias ?? 30} dias`);
  if (temClientes(publico)) {
    const de = ehDia(params?.comprou_de) ? params!.comprou_de! : null;
    const ate = ehDia(params?.comprou_ate) ? params!.comprou_ate! : null;
    if (de && ate) partes.push(`última compra de ${diaBr(de)} a ${diaBr(ate)}`);
    else if (ate) partes.push(`última compra até ${diaBr(ate)}`);
    else if (de) partes.push(`última compra a partir de ${diaBr(de)}`);
  }
  if (params?.carrinho_dias && temCarrinhos(publico)) partes.push(`carrinhos dos últimos ${params.carrinho_dias} dias`);
  if (params?.dias) partes.push(`últimos ${params.dias} dias`);
  if (params?.ref_quem) {
    const filtro = FILTROS_REF.find((f) => f.id === params.ref_quem)?.rotulo ?? params.ref_quem;
    const alvo = params.ref_modelo ? `modelo ${params.ref_modelo}` : params.ref_disparo ? "um disparo" : "qualquer disparo";
    partes.push(`${filtro.toLowerCase()} (${alvo}${params.ref_dias ? `, últimos ${params.ref_dias} dias` : ""})`);
  }
  return partes.join(" · ");
}

/** Variáveis iniciais de um modelo: a primeira é o nome de quem recebe. */
export function variaveisIniciais(nomes: string[], origens?: { nome: string; de: string }[] | null): VarDisparo[] {
  const guardada = (nome: string) => {
    const de = origens?.find((o) => o.nome === nome)?.de;
    return de === "primeiro_nome" || de === "nome" || de === "fixo" ? de : null;
  };
  // Quem criou o modelo pela tela já disse o que é cada variável: vale isso.
  if (origens?.length) return nomes.map((nome) => ({ nome, de: guardada(nome) ?? "fixo", fallback: "" }));
  return nomes.map((nome, i) => (i === 0
    ? { nome, de: "primeiro_nome" as const, fallback: "" }
    : { nome, de: "fixo" as const, fallback: "" }));
}

/** O que falta para as variáveis poderem sair; nulo = pode. */
export function faltaNasVariaveis(vars: VarDisparo[]): string | null {
  for (const v of vars) {
    if (v.de === "fixo" && !(v.fallback ?? "").trim()) return `Preencha o texto da variável {{${v.nome}}}.`;
  }
  return null;
}

/** O corpo com um exemplo no lugar das variáveis — a prévia do balão. */
export function previaDoTexto(texto: string | null | undefined, vars: VarDisparo[], nomeExemplo: string): string {
  const nome = nomeExemplo.trim();
  const primeiro = nome.split(/\s+/)[0] ?? "";
  return String(texto ?? "").replace(/\{\{\s*([\w.]+)\s*\}\}/g, (inteiro_, chave) => {
    const v = vars.find((x) => x.nome === chave);
    if (!v) return inteiro_;
    const valor = v.de === "primeiro_nome" ? primeiro : v.de === "nome" ? nome : "";
    return valor || (v.fallback ?? "").trim() || inteiro_;
  });
}

/** O teto de conversas por dia que a Meta dá ao número (`TIER_2K` → 2000); nulo = sem teto ou desconhecido. */
export function limiteDoNumero(tier: string | null | undefined): number | null {
  const m = /^TIER_(\d+)(K)?$/i.exec(String(tier ?? "").trim());
  if (!m) return null;
  return Number(m[1]) * (m[2] ? 1000 : 1);
}

export type StatusDisparo = "rascunho" | "enviando" | "pausado" | "concluido" | "cancelado";
export const STATUS: Record<StatusDisparo, { rotulo: string; classe: string }> = {
  rascunho:  { rotulo: "Rascunho",  classe: "bg-muted text-muted-foreground" },
  enviando:  { rotulo: "Enviando",  classe: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  pausado:   { rotulo: "Pausado",   classe: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  concluido: { rotulo: "Concluído", classe: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  cancelado: { rotulo: "Cancelado", classe: "bg-destructive/15 text-destructive" },
};

export const SITUACOES: { id: string; rotulo: string }[] = [
  { id: "todos", rotulo: "Todos" },
  { id: "pendente", rotulo: "Na fila" },
  { id: "enviado", rotulo: "Enviado" },
  { id: "entregue", rotulo: "Entregue" },
  { id: "lido", rotulo: "Lido" },
  { id: "respondeu", rotulo: "Respondeu" },
  { id: "falhou", rotulo: "Falhou" },
  { id: "pulado", rotulo: "Pulado" },
];
export const rotuloDaSituacao = (s: string) => SITUACOES.find((x) => x.id === s)?.rotulo ?? s;

/** Quanto do disparo já teve desfecho (enviado, falhou ou pulado), de 0 a 100. */
export function progresso(total: number, naFila: number): number {
  if (!total) return 0;
  return Math.max(0, Math.min(100, Math.round(((total - naFila) / total) * 100)));
}

/** "≈ 1 h 02 min" para esvaziar a fila no ritmo do disparo. */
export function previsao(naFila: number, porMinuto: number): string | null {
  if (!naFila || !porMinuto) return null;
  const min = Math.ceil(naFila / porMinuto);
  if (min < 60) return `≈ ${min} min`;
  return `≈ ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
}

/** O ritmo: padrão e teto (os mesmos do banco, `carbo_campanhas.por_minuto`). */
export const RITMO_PADRAO = 300;
export const RITMO_MAXIMO = 600;
export function ritmoValido(v: string | number): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(RITMO_MAXIMO, n) : RITMO_PADRAO;
}

/** Dá para tentar de novo depois? Só o que a Meta segurou pelo limite de marketing por pessoa. */
export const podeReenviarDepois = (codigo: number | null | undefined) => Number(codigo) === 131049;

/** O erro da Meta que o time mais vê, em português. */
export function motivoLegivel(motivo: string | null | undefined, codigo: number | null | undefined): string {
  const c = Number(codigo);
  if (c === 131049) return "A Meta segurou (limite de marketing por pessoa)";
  if (c === 131026) return "Número sem WhatsApp ou não entregável";
  if (c === 131050) return "A pessoa bloqueou marketing no WhatsApp";
  if (c === 131048) return "A Meta freou a conta (taxa de spam)";
  if (c === 130472) return "A Meta não entregou (número em teste de marketing da Meta)";
  if (c === 131000) return "Falha da Meta ao enviar";
  const texto = (motivo ?? "").trim();
  if (texto) return texto.charAt(0).toUpperCase() + texto.slice(1);
  return codigo ? `Recusado pela Meta (${codigo})` : "Sem detalhe";
}

/** A planilha das pessoas de um disparo: `;`, BOM e data de Brasília (abre no Excel). */
export function csvDasPessoas(linhas: {
  nome: string | null; telefone: string; origem: string | null; situacao: string; respondeu: boolean;
  enviado_em: string | null; entregue_em: string | null; lido_em: string | null; codigo: number | null; motivo: string | null;
}[]): string {
  const quando = (iso: string | null) => (iso
    ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "")
    : "");
  const celula = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const cab = ["Nome", "Telefone", "Origem", "Situação", "Respondeu", "Enviado em", "Entregue em", "Lido em", "Motivo"];
  const corpo = linhas.map((l) => [
    l.nome ?? "", l.telefone, l.origem === "carrinho" ? "Carrinho" : l.origem === "cliente" ? "Cliente" : (l.origem ?? ""),
    rotuloDaSituacao(l.situacao), l.respondeu ? "Sim" : "Não", quando(l.enviado_em), quando(l.entregue_em), quando(l.lido_em),
    l.situacao === "falhou" || l.situacao === "pulado" ? motivoLegivel(l.motivo, l.codigo) : "",
  ].map(celula).join(";"));
  return "\uFEFF" + [cab.join(";"), ...corpo].join("\r\n");
}

/** "1 h 12 min" entre dois instantes; nulo sem os dois. */
export function duracao(de: string | null | undefined, ate: string | null | undefined): string | null {
  if (!de || !ate) return null;
  const min = Math.max(0, Math.round((new Date(ate).getTime() - new Date(de).getTime()) / 60_000));
  if (min < 1) return "menos de 1 min";
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
}

/** A situação do modelo na Meta, em português. */
export const STATUS_MODELO: Record<string, { rotulo: string; classe: string }> = {
  APPROVED: { rotulo: "Aprovado", classe: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  PENDING: { rotulo: "Em análise", classe: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  IN_APPEAL: { rotulo: "Em recurso", classe: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  REJECTED: { rotulo: "Recusado", classe: "bg-destructive/15 text-destructive" },
  PAUSED: { rotulo: "Pausado pela Meta", classe: "bg-destructive/15 text-destructive" },
  DISABLED: { rotulo: "Desativado", classe: "bg-muted text-muted-foreground" },
};
export const statusDoModelo = (s: string | null | undefined) =>
  STATUS_MODELO[String(s ?? "").toUpperCase()] ?? { rotulo: s || "Sem situação", classe: "bg-muted text-muted-foreground" };

/** Por que a Meta recusou o modelo, em português; nulo quando não há motivo. */
export function motivoDaRecusa(codigo: string | null | undefined): string | null {
  const c = String(codigo ?? "").toUpperCase();
  if (!c || c === "NONE") return null;
  const mapa: Record<string, string> = {
    INVALID_FORMAT: "Formato inválido (variáveis, exemplos ou quebras de linha)",
    INCORRECT_CATEGORY: "Categoria errada para este conteúdo",
    ABUSIVE_CONTENT: "Conteúdo considerado abusivo",
    PROMOTIONAL: "Conteúdo promocional fora da categoria Marketing",
    TAG_CONTENT_MISMATCH: "A categoria não combina com o conteúdo",
    SCAM: "Conteúdo considerado golpe",
  };
  return mapa[c] ?? c;
}
