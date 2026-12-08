// ─────────────────────────────────────────────────────────────────────────────
// Mapa ao vivo — as regras PURAS da tela (08/12/2026).
//
//   onde cai a gota     cidade do IBGE (nome normalizado + UF) → coordenada;
//                       sem cidade conhecida mas com UF → o centro do estado
//                       (a tela DIZ "cidade não informada"); sem UF → só no feed.
//   a cor               on-line verde · B2B dourado · CarboVAPT ciano
//   o desenho           pontos do Brasil (grade fixa, gerada por
//                       docs/mapa-ao-vivo/gerar.py) em projeção equiretangular
//                       com cos(15°) — o Brasil inteiro sem distorcer o Nordeste.
// ─────────────────────────────────────────────────────────────────────────────

import { normalizaCidade } from "@/hooks/useMapaConquista";

export interface VendaAoVivo {
  id: string;
  canal: string;
  online: boolean;
  hora: string;
  valor: number;
  cidade: string | null;
  chave_cidade: string | null;
  uf: string | null;
}

export interface MapaAoVivoDados { dia: string; agora: string; vendas: VendaAoVivo[] }

/** `brasil.json`: UFs (ordem do índice), pontos [lon, lat, índiceUF] e contornos por UF. */
export interface BrasilPontos {
  ufs: string[];
  pontos: [number, number, number][];
  contornos: Record<string, [number, number][][]>;
}

/** `municipios.json`: [ibge, nome, UF, lat, lon]. */
export type MunicipioLinha = [number, string, string, number, number];

export interface Local {
  lon: number;
  lat: number;
  /** Nome para mostrar ("Natal"), ou nulo quando caiu no centro do estado. */
  nome: string | null;
  uf: string | null;
  /** true = caiu no centro do estado porque a cidade não foi achada. */
  aproximado: boolean;
}

export const K_PROJ = Math.cos((15 * Math.PI) / 180);

export type TipoVenda = "online" | "b2b" | "carbovapt";
export const tipoDaVenda = (v: Pick<VendaAoVivo, "online" | "canal">): TipoVenda =>
  v.online ? "online" : v.canal === "carbovapt" ? "carbovapt" : "b2b";

/** Cor base (r, g, b) de cada tipo de venda — o mesmo tom no canvas e no painel. */
export const COR: Record<TipoVenda, [number, number, number]> = {
  online: [52, 211, 153],
  b2b: [251, 191, 36],
  carbovapt: [34, 211, 238],
};
export const corCss = (t: TipoVenda, a = 1) => `rgba(${COR[t].join(",")},${a})`;

export const NOME_TIPO: Record<TipoVenda, string> = {
  online: "On-line",
  b2b: "B2B",
  carbovapt: "CarboVAPT",
};

const NOME_CANAL: Record<string, string> = {
  nuvemshop: "Loja (Nuvemshop)",
  payt: "PayT",
  mercadolivre: "Mercado Livre",
  mercadolivre_full: "ML Full",
  amazon: "Amazon",
  shopee: "Shopee",
  tiktok: "TikTok",
  b2b: "Venda B2B",
  carbovapt: "CarboVAPT",
};
export const nomeDoCanal = (c: string) => NOME_CANAL[c] ?? c;

/** Índice "NOME NORMALIZADO|UF" → município. */
export function indiceMunicipios(linhas: MunicipioLinha[]): Map<string, MunicipioLinha> {
  const m = new Map<string, MunicipioLinha>();
  for (const l of linhas) m.set(`${normalizaCidade(l[1])}|${l[2]}`, l);
  return m;
}

/** Centro de cada UF = média dos pontos dela na grade (fica DENTRO do desenho). */
export function centrosDasUfs(b: BrasilPontos): Map<string, { lon: number; lat: number }> {
  const soma = new Map<number, { x: number; y: number; n: number }>();
  for (const [lon, lat, i] of b.pontos) {
    const s = soma.get(i) ?? { x: 0, y: 0, n: 0 };
    s.x += lon; s.y += lat; s.n += 1;
    soma.set(i, s);
  }
  const out = new Map<string, { lon: number; lat: number }>();
  soma.forEach((s, i) => out.set(b.ufs[i], { lon: s.x / s.n, lat: s.y / s.n }));
  return out;
}

export function localizar(
  v: VendaAoVivo,
  municipios: Map<string, MunicipioLinha>,
  centros: Map<string, { lon: number; lat: number }>,
): Local | null {
  const uf = v.uf?.toUpperCase() ?? null;
  if (v.chave_cidade && uf) {
    const m = municipios.get(`${normalizaCidade(v.chave_cidade)}|${uf}`);
    if (m) return { lon: m[4], lat: m[3], nome: m[1], uf, aproximado: false };
  }
  if (uf && centros.has(uf)) {
    const c = centros.get(uf)!;
    return { lon: c.lon, lat: c.lat, nome: null, uf, aproximado: true };
  }
  return null;
}

/** Chave do PONTO no mapa: a cidade, ou o estado quando a cidade não foi achada. */
export const chaveDoLocal = (l: Local) => (l.aproximado ? `UF|${l.uf}` : `${l.nome}|${l.uf}`);

export interface CidadeDoDia {
  chave: string;
  local: Local;
  vendas: number;
  valor: number;
  /** Tipo da venda mais recente — a cor do ponto. */
  tipo: TipoVenda;
  ultima: number;
}

/** Agrupa as vendas do dia por ponto do mapa (a cidade que pisca). */
export function cidadesDoDia(
  vendas: VendaAoVivo[],
  localDe: (v: VendaAoVivo) => Local | null,
): CidadeDoDia[] {
  const m = new Map<string, CidadeDoDia>();
  for (const v of vendas) {
    const l = localDe(v);
    if (!l) continue;
    const k = chaveDoLocal(l);
    const t = Date.parse(v.hora);
    const c = m.get(k);
    if (!c) {
      m.set(k, { chave: k, local: l, vendas: 1, valor: v.valor, tipo: tipoDaVenda(v), ultima: t });
    } else {
      c.vendas += 1;
      c.valor += v.valor;
      if (t >= c.ultima) { c.ultima = t; c.tipo = tipoDaVenda(v); }
    }
  }
  return [...m.values()];
}

/** Vendas por hora do dia (0–23), pela hora de Brasília. */
export function porHora(vendas: VendaAoVivo[]): number[] {
  const h = new Array(24).fill(0) as number[];
  for (const v of vendas) {
    const hora = Number(new Date(v.hora).toLocaleString("en-US", { hour: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" })) % 24;
    if (Number.isFinite(hora)) h[hora] += 1;
  }
  return h;
}

/** "agora" · "há 3 min" · "há 2 h". */
export function haQuanto(iso: string, agora: number): string {
  const s = Math.max(0, (agora - Date.parse(iso)) / 1000);
  if (s < 60) return "agora";
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  return `há ${Math.floor(s / 3600)} h`;
}

export const horaBr = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
