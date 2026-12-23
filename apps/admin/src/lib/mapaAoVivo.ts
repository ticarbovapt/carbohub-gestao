// ─────────────────────────────────────────────────────────────────────────────
// Mapa ao vivo — as regras PURAS da tela (08/12/2026).
//
//   o desenho    a malha do IBGE (país, UFs e os 5.570 municípios), gerada por
//                docs/mapa-ao-vivo/gerar.py em `public/mapa/brasil-malha.json`;
//                projeção equiretangular com cos(15°) — o Brasil inteiro sem
//                achatar o Nordeste
//   as cores     VERDE = município que já vendeu (a conquista, de sempre)
//                AMARELO piscando = venda de HOJE (mesmo em cidade repetida)
//   onde cai     município do IBGE (nome normalizado + UF) → coordenada da sede;
//                só com a UF → o centro do estado (a tela diz "cidade não
//                informada"); sem UF → só no painel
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

export interface MapaAoVivoDados {
  /** Primeiro dia do recorte. ⚠️ A tela compara este campo para saber que o
   *  DIA VIROU — e aí tudo entra de uma vez, sem gota. */
  dia: string;
  de: string;
  ate: string;
  agora: string;
  vendas: VendaAoVivo[];
  /** O banco respondeu só um dia porque ainda não tem o intervalo (20261308). */
  parcial?: boolean;
}

/** `brasil-malha.json` cru: anéis em inteiros (milésimos de grau), em diferença. */
export interface MalhaCrua {
  pais: number[][];
  ufs: Record<string, number[][]>;
  mun: Record<string, number[][]>;
}

/** Anel decodificado: [lon0, lat0, lon1, lat1, …] em graus. */
export type Anel = Float64Array;
export interface Malha {
  pais: Anel[];
  ufs: Record<string, Anel[]>;
  mun: Map<string, Anel[]>;
}

/** `municipios.json`: [ibge, nome, UF, lat, lon]. */
export type MunicipioLinha = [number, string, string, number, number];

export interface Local {
  lon: number;
  lat: number;
  /** Código IBGE do município; nulo quando caiu no centro do estado. */
  codigo: string | null;
  /** Nome para mostrar ("Natal"), ou nulo quando caiu no centro do estado. */
  nome: string | null;
  uf: string | null;
  aproximado: boolean;
}

export const K_PROJ = Math.cos((15 * Math.PI) / 180);

/** Verde = já vendeu · amarelo = venda de hoje · a gota é verde CarboZé. */
export const VERDE: [number, number, number] = [34, 197, 94];
export const AMARELO: [number, number, number] = [250, 204, 21];
export const rgbaDe = (c: [number, number, number], a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export type TipoVenda = "online" | "b2b" | "carbovapt";
export const tipoDaVenda = (v: Pick<VendaAoVivo, "online" | "canal">): TipoVenda =>
  v.online ? "online" : v.canal === "carbovapt" ? "carbovapt" : "b2b";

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

function decodificar(a: number[]): Anel {
  const out = new Float64Array(a.length);
  let x = 0, y = 0;
  for (let i = 0; i < a.length; i += 2) {
    x += a[i]; y += a[i + 1];
    out[i] = x / 1000; out[i + 1] = y / 1000;
  }
  return out;
}

export function decodificarMalha(m: MalhaCrua): Malha {
  const ufs: Record<string, Anel[]> = {};
  for (const [uf, aneis] of Object.entries(m.ufs)) ufs[uf] = aneis.map(decodificar);
  const mun = new Map<string, Anel[]>();
  for (const [cod, aneis] of Object.entries(m.mun)) mun.set(cod, aneis.map(decodificar));
  return { pais: m.pais.map(decodificar), ufs, mun };
}

/** Índice "NOME NORMALIZADO|UF" → município. */
export function indiceMunicipios(linhas: MunicipioLinha[]): Map<string, MunicipioLinha> {
  const m = new Map<string, MunicipioLinha>();
  for (const l of linhas) m.set(`${normalizaCidade(l[1])}|${l[2]}`, l);
  return m;
}

/** Centro de cada UF = média das sedes dos municípios dela (cai DENTRO do estado). */
export function centrosDasUfs(linhas: MunicipioLinha[]): Map<string, { lon: number; lat: number }> {
  const soma = new Map<string, { x: number; y: number; n: number }>();
  for (const l of linhas) {
    const s = soma.get(l[2]) ?? { x: 0, y: 0, n: 0 };
    s.x += l[4]; s.y += l[3]; s.n += 1;
    soma.set(l[2], s);
  }
  const out = new Map<string, { lon: number; lat: number }>();
  soma.forEach((s, uf) => out.set(uf, { lon: s.x / s.n, lat: s.y / s.n }));
  return out;
}

/** Município pelo nome (já normalizado no banco) + UF. */
export function municipioDe(
  cidade: string | null | undefined, uf: string | null | undefined, municipios: Map<string, MunicipioLinha>,
): MunicipioLinha | null {
  if (!cidade || !uf) return null;
  return municipios.get(`${normalizaCidade(cidade)}|${uf.toUpperCase()}`) ?? null;
}

export function localizar(
  v: VendaAoVivo,
  municipios: Map<string, MunicipioLinha>,
  centros: Map<string, { lon: number; lat: number }>,
): Local | null {
  const uf = v.uf?.toUpperCase() ?? null;
  const m = municipioDe(v.chave_cidade, uf, municipios);
  if (m) return { lon: m[4], lat: m[3], codigo: String(m[0]), nome: m[1], uf, aproximado: false };
  if (uf && centros.has(uf)) {
    const c = centros.get(uf)!;
    return { lon: c.lon, lat: c.lat, codigo: null, nome: null, uf, aproximado: true };
  }
  return null;
}

/** Chave do PONTO no mapa: o município, ou o estado quando a cidade não foi achada. */
export const chaveDoLocal = (l: Local) => (l.codigo ? l.codigo : `UF|${l.uf}`);

export interface CidadeDoDia {
  chave: string;
  local: Local;
  vendas: number;
  valor: number;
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
    if (!c) m.set(k, { chave: k, local: l, vendas: 1, valor: v.valor, ultima: t });
    else { c.vendas += 1; c.valor += v.valor; if (t > c.ultima) c.ultima = t; }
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

