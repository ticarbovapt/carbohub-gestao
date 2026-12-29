// Regras PURAS da tela de Disparos (Admin → E-commerce → Disparos). O banco é
// quem decide o público e as travas (`carbo_campanha_*`, migração 20261299);
// aqui só rótulo, prévia e conta de tela. Teste: `src/test/disparos/tela.test.ts`.

export type Publico = "carrinho" | "clientes" | "recompra" | "todos";

/** ⚠️ Os ids são os que `carbo_campanha_publico_base` aceita: id novo aqui sem o banco é recusado lá. */
export const PUBLICOS: { id: Publico; rotulo: string }[] = [
  { id: "carrinho", rotulo: "Carrinhos abandonados" },
  { id: "clientes", rotulo: "Clientes (quem já comprou)" },
  { id: "recompra", rotulo: "Clientes sem comprar há um tempo" },
  { id: "todos", rotulo: "Clientes + carrinhos abandonados" },
];

/** Os públicos que têm o lado CLIENTE e aceitam "Última compra até" (20261322). */
export const aceitaComprouAte = (publico: string | null | undefined) => publico === "clientes" || publico === "todos";

export type OrigemVar = "primeiro_nome" | "nome" | "fixo";
export const ORIGENS: { id: OrigemVar; rotulo: string }[] = [
  { id: "primeiro_nome", rotulo: "Primeiro nome" },
  { id: "nome", rotulo: "Nome completo" },
  { id: "fixo", rotulo: "Texto fixo" },
];

/** O formato do `montarPayload` do servidor: `fixo` é a reserva de uma origem que não existe. */
export interface VarDisparo { nome: string; de: OrigemVar; fallback?: string }

export interface ParamsPublico { dias?: number; sem_comprar_dias?: number; pular_dias?: number; comprou_ate?: string }

const inteiro = (v: string | number | null | undefined): number | null => {
  const n = Math.floor(Number(String(v ?? "").trim()));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** O que vai ao banco: só o que foi preenchido, e `sem_comprar_dias` só na recompra. */
export function paramsDoPublico(publico: Publico, campos: { dias?: string; semComprar?: string; pular?: string; comprouAte?: string }): ParamsPublico {
  const p: ParamsPublico = {};
  const dias = inteiro(campos.dias);
  if (dias) p.dias = dias;
  if (publico === "recompra") p.sem_comprar_dias = inteiro(campos.semComprar) ?? 30;
  // Só o dia inteiro (AAAA-MM-DD): o banco converte com `::date` e recusaria outra coisa.
  const ate = (campos.comprouAte ?? "").trim();
  if (aceitaComprouAte(publico) && /^\d{4}-\d{2}-\d{2}$/.test(ate)) p.comprou_ate = ate;
  const pular = inteiro(campos.pular);
  if (pular) p.pular_dias = pular;
  return p;
}

export function rotuloDoPublico(publico: string, params: ParamsPublico | null | undefined): string {
  const base = publico === "recompra" ? "Clientes" : PUBLICOS.find((x) => x.id === publico)?.rotulo ?? publico;
  const partes = [base];
  if (publico === "recompra") partes.push(`sem comprar há ${params?.sem_comprar_dias ?? 30} dias`);
  if (params?.comprou_ate && aceitaComprouAte(publico)) {
    const [a, m, d] = params.comprou_ate.split("-");
    partes.push(`última compra até ${d}/${m}/${a}`);
  }
  if (params?.dias) partes.push(`últimos ${params.dias} dias`);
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
