// ─────────────────────────────────────────────────────────────────────────────
// Tela de projeção (`/projecao`, 18/12/2026) — regras PURAS.
//
// O Rastreio de venda tem 12 etapas; na TV cabem sete colunas. As outras NÃO
// somem: cada etapa cai na coluna em que faz mais sentido e o card diz, numa
// etiqueta, a etapa de verdade quando ela não é a do nome da coluna.
// `agendado` e `cancelado` não são trabalho em andamento: viram contador no
// topo da tela.
//
// ⚠️ Etapa nova no `packages/posvenda` precisa entrar em `COLUNA_DA_ETAPA` (o
// teste `src/test/projecao/projecao.test.ts` recusa etapa sem destino). Etapa
// que este arquivo NÃO conhece aparece na primeira coluna com o nome cru —
// nunca é escondida.
// ─────────────────────────────────────────────────────────────────────────────

export type ColunaProjecao =
  | "nova_venda" | "produzindo" | "separado" | "gerar_nf" | "etiqueta" | "em_transporte" | "entregue";

export const COLUNAS_PROJECAO: { key: ColunaProjecao; label: string; cor: string }[] = [
  { key: "nova_venda",    label: "Nova venda",        cor: "#9333ea" },
  { key: "produzindo",    label: "Produzindo",        cor: "#3b82f6" },
  { key: "separado",      label: "Separado",          cor: "#8b5cf6" },
  { key: "gerar_nf",      label: "Gerar nota fiscal", cor: "#f43f5e" },
  { key: "etiqueta",      label: "Etiqueta emitida",  cor: "#6366f1" },
  { key: "em_transporte", label: "Em transporte",     cor: "#06b6d4" },
  { key: "entregue",      label: "Entregue",          cor: "#10b981" },
];

/** Para onde cada etapa do Rastreio vai. `etiqueta` = o que o card mostra
 *  quando a etapa não é a que dá nome à coluna; `pede` marca a etiqueta de
 *  quem ainda espera uma ação (sai em âmbar). */
export const COLUNA_DA_ETAPA: Record<string, { coluna: ColunaProjecao; etiqueta?: string; pede?: boolean }> = {
  nova_venda:         { coluna: "nova_venda" },
  separacao_pendente: { coluna: "nova_venda", etiqueta: "Pedido recebido" },
  criar_op:           { coluna: "produzindo", etiqueta: "Criar ordem de produção", pede: true },
  separando:          { coluna: "produzindo", etiqueta: "Em separação" },
  separado:           { coluna: "separado" },
  gerar_nf:           { coluna: "gerar_nf" },
  emitir_etiqueta:    { coluna: "etiqueta", etiqueta: "Falta emitir", pede: true },
  nf_finalizada:      { coluna: "etiqueta", etiqueta: "Falta emitir", pede: true },
  etiqueta_emitida:   { coluna: "etiqueta" },
  em_transporte:      { coluna: "em_transporte" },
  entregue:           { coluna: "entregue" },
};

/** Etapas que não são coluna: contador no topo. */
export const FORA_DAS_COLUNAS = ["agendado", "cancelado"] as const;

export interface PedidoProjecao {
  id: string;
  order_number: string | null;
  customer_name: string | null;
  vendedor_name: string | null;
  total: number | null;
  fulfillment_stage: string | null;
  stage_changed_at: string | null;
  updated_at: string | null;
  created_at: string | null;
  delivery_city: string | null;
  delivery_state: string | null;
}

export interface CardProjecao {
  pedido: PedidoProjecao;
  etiqueta: string | null;
  pede: boolean;
  /** desde quando está na etapa (ms) */
  desde: number;
}

export interface QuadroProjecao {
  colunas: Record<ColunaProjecao, { cards: CardProjecao[]; total: number }>;
  agendados: number;
  cancelados: number;
}

const instante = (p: PedidoProjecao): number =>
  Date.parse(p.stage_changed_at ?? p.updated_at ?? p.created_at ?? "") || 0;

/** Monta as sete colunas. Em andamento: o que espera há MAIS tempo primeiro
 *  (é o que pede atenção). Entregue: o mais recente primeiro. */
export function montarQuadro(pedidos: PedidoProjecao[]): QuadroProjecao {
  const colunas = Object.fromEntries(
    COLUNAS_PROJECAO.map((c) => [c.key, { cards: [] as CardProjecao[], total: 0 }]),
  ) as QuadroProjecao["colunas"];
  let agendados = 0, cancelados = 0;
  for (const p of pedidos) {
    const etapa = p.fulfillment_stage ?? "nova_venda";
    if (etapa === "agendado") { agendados++; continue; }
    if (etapa === "cancelado") { cancelados++; continue; }
    const destino = COLUNA_DA_ETAPA[etapa] ?? { coluna: "nova_venda" as ColunaProjecao, etiqueta: etapa, pede: false };
    const col = colunas[destino.coluna];
    col.cards.push({ pedido: p, etiqueta: destino.etiqueta ?? null, pede: !!destino.pede, desde: instante(p) });
    col.total += Number(p.total) || 0;
  }
  for (const c of COLUNAS_PROJECAO) {
    const lista = colunas[c.key].cards;
    lista.sort((a, b) => (c.key === "entregue" ? b.desde - a.desde : a.desde - b.desde) || a.pedido.id.localeCompare(b.pedido.id));
  }
  return { colunas, agendados, cancelados };
}

/** "há 3 d", "há 5 h", "agora" — curto, para caber no card. */
export function haQuanto(desde: number, agora: number): string {
  if (!desde) return "";
  const min = Math.max(0, Math.floor((agora - desde) / 60_000));
  if (min < 60) return min < 5 ? "agora" : `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}

/** Quantos cards cabem na altura da coluna; sobra ⇒ a última vaga vira "+ N". */
export function quantosCabem(altura: number, alturaCard: number, vao: number, total: number): number {
  if (altura <= 0) return 0;
  const cabem = Math.max(0, Math.floor((altura + vao) / (alturaCard + vao)));
  if (total <= cabem) return total;
  return Math.max(0, cabem - 1);
}

// ── O pódio das Metas ────────────────────────────────────────────────────────
// A altura de cada degrau é a % da meta, em escala LINEAR a partir do zero.
// O topo da escala é o líder, até 3× a meta: quem passa disso bate no teto e o
// degrau é marcado como "estourou" (o número de verdade vai escrito em cima).
// Enquanto ninguém bateu a meta não há linha da meta (ela ficaria fora da escala).
export const TETO_DO_PODIO = 300;
export interface EscalaDoPodio {
  /** % da meta que corresponde à altura inteira. */
  teto: number;
  degraus: { fracao: number; estourou: boolean }[];
  /** Linhas de referência dentro da escala: a meta (1×) e os múltiplos inteiros. */
  linhas: { vezes: number; fracao: number }[];
}
export function escalaDoPodio(pcts: (number | null | undefined)[]): EscalaDoPodio {
  const v = pcts.map((p) => (Number.isFinite(p) && (p as number) > 0 ? (p as number) : 0));
  const maior = Math.max(0, ...v);
  const teto = Math.min(TETO_DO_PODIO, maior);
  const linhas: EscalaDoPodio["linhas"] = [];
  for (let x = 1; x * 100 <= teto; x++) linhas.push({ vezes: x, fracao: (x * 100) / teto });
  return {
    teto,
    degraus: v.map((p) => ({ fracao: teto > 0 ? Math.min(1, p / teto) : 0, estourou: p > TETO_DO_PODIO })),
    linhas,
  };
}
/** "4,6× a meta" a partir de 1,5×; abaixo disso a % já diz tudo. */
export function vezesAMeta(pct: number | null | undefined): string | null {
  if (!Number.isFinite(pct) || (pct as number) < 150) return null;
  return `${((pct as number) / 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}× a meta`;
}

// ── A troca de telas ─────────────────────────────────────────────────────────
export const TELAS_PROJECAO = [
  { key: "mapa", label: "Mapa ao vivo" },
  { key: "faturamento", label: "Faturamento" },
  { key: "metas", label: "Metas" },
  { key: "rastreio", label: "Rastreio de vendas" },
  { key: "atendimento", label: "Atendimento" },
] as const;
export type TelaProjecao = (typeof TELAS_PROJECAO)[number]["key"];

export const TEMPO_PADRAO = 30;
/** `?tempo=` em segundos; fora de 10–600 vale o padrão. */
export function tempoDaUrl(v: string | null | undefined): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 10 && n <= 600 ? Math.round(n) : TEMPO_PADRAO;
}
export function proximaTela(atual: TelaProjecao, passo: 1 | -1 = 1): TelaProjecao {
  const i = TELAS_PROJECAO.findIndex((t) => t.key === atual);
  const n = TELAS_PROJECAO.length;
  return TELAS_PROJECAO[(i + passo + n) % n].key;
}
