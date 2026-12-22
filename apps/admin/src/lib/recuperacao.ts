// Regras PURAS da tela "Recuperação e recompra" (Admin → E-commerce). O banco
// devolve as séries DIÁRIAS (`carbo_recuperacao_painel`, migração 20261301);
// aqui elas são juntadas por dia, semana ou mês e somadas.
// Teste: `src/test/recuperacao/recuperacao.test.ts`.

export interface DiaCarrinho {
  dia: string; pessoas: number; carrinhos: number; valor: number; com_telefone: number; abordados: number;
  mensagens: number; responderam: number; recuperados: number; recuperados_com_msg: number;
  valor_recuperado: number; valor_recuperado_com_msg: number;
}
export interface DiaRecompra {
  dia: string; ofertados: number; mensagens: number; responderam: number; recompraram: number; valor: number;
  /** Dias entre a oferta e a recompra, somados (20261303); ausente antes dela. */
  soma_dias?: number; responderam_recompraram?: number;
}
export type Agrupar = "dia" | "semana" | "mes";

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const utc = (dia: string) => new Date(`${dia}T12:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** A chave do balde: o próprio dia, o DOMINGO da semana ou o dia 1 do mês. */
export function chaveDoBalde(dia: string, por: Agrupar): string {
  if (por === "dia") return dia;
  if (por === "mes") return `${dia.slice(0, 7)}-01`;
  const d = utc(dia);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return iso(d);
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export function rotuloDoBalde(chave: string, por: Agrupar): string {
  const [a, m, d] = chave.split("-");
  if (por === "mes") return `${MESES[Number(m) - 1]}/${a.slice(2)}`;
  return `${d}/${m}`;
}

/** Todos os baldes do período, inclusive os vazios (dia sem carrinho aparece como zero). */
export function baldesDoPeriodo(de: string, ate: string, por: Agrupar): string[] {
  const chaves: string[] = [];
  for (let d = utc(de); iso(d) <= ate; d.setUTCDate(d.getUTCDate() + 1)) {
    const k = chaveDoBalde(iso(d), por);
    if (chaves[chaves.length - 1] !== k) chaves.push(k);
  }
  return chaves;
}

export type Balde<K extends string> = { chave: string; rotulo: string } & Record<K, number>;

/** Soma as linhas diárias nos baldes; `campos` são as colunas numéricas. */
export function agrupar<T extends { dia: string }, K extends keyof T & string>(
  linhas: T[], de: string, ate: string, por: Agrupar, campos: readonly K[],
): Balde<K>[] {
  const mapa = new Map<string, Record<string, number>>();
  for (const k of baldesDoPeriodo(de, ate, por)) mapa.set(k, Object.fromEntries(campos.map((c) => [c, 0])));
  for (const l of linhas) {
    const alvo = mapa.get(chaveDoBalde(String(l.dia).slice(0, 10), por));
    if (!alvo) continue;
    for (const c of campos) alvo[c] += n(l[c]);
  }
  return [...mapa.entries()].map(([chave, v]) => ({ ...v, chave, rotulo: rotuloDoBalde(chave, por) }) as Balde<K>);
}

export function somar<T, K extends keyof T & string>(linhas: T[], campos: readonly K[]): Record<K, number> {
  const t: Record<string, number> = Object.fromEntries(campos.map((c) => [c, 0]));
  for (const l of linhas) for (const c of campos) t[c] += n(l[c]);
  return t as Record<K, number>;
}

/** Parte ÷ todo em %, ou nulo quando não há base (nunca 0% inventado). */
export const taxa = (parte: number, todo: number): number | null => (todo > 0 ? (parte / todo) * 100 : null);

/** Diferença entre duas taxas, em pontos percentuais; nulo se alguma não existe. */
export const pontos = (agora: number | null, antes: number | null): number | null =>
  (agora == null || antes == null ? null : agora - antes);

/** Variação relativa em %; nulo quando o período anterior é zero. */
export const variacao = (agora: number, antes: number): number | null => (antes > 0 ? ((agora - antes) / antes) * 100 : null);

export const CAMPOS_CARRINHO = [
  "pessoas", "carrinhos", "valor", "com_telefone", "abordados", "mensagens", "responderam",
  "recuperados", "recuperados_com_msg", "valor_recuperado", "valor_recuperado_com_msg",
] as const satisfies readonly (keyof DiaCarrinho)[];
export const CAMPOS_RECOMPRA = ["ofertados", "mensagens", "responderam", "recompraram", "valor", "soma_dias", "responderam_recompraram"] as const satisfies readonly (keyof DiaRecompra)[];

/** Dia quando cabe, semana no trimestre, mês acima disso. */
export function agruparPadrao(de: string, ate: string): Agrupar {
  const dias = Math.round((utc(ate).getTime() - utc(de).getTime()) / 86_400_000) + 1;
  return dias <= 45 ? "dia" : dias <= 180 ? "semana" : "mes";
}

/** Parte ÷ todo como número simples (ticket, média de dias); nulo sem base. */
export const media = (soma: number, qtd: number): number | null => (qtd > 0 ? soma / qtd : null);
