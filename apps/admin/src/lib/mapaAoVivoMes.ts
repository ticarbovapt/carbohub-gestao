// ─────────────────────────────────────────────────────────────────────────────
// Mapa ao vivo — o MÊS até aqui e o faturamento por plataforma (08/12/2026).
// Regras PURAS, em arquivo próprio (sem alias do app) para o teste da raiz
// (`src/test/mapa/mapaAoVivo.test.ts`) poder importá-las.
// ─────────────────────────────────────────────────────────────────────────────

import type { VendaAoVivo } from "./mapaAoVivo";

// `carbo_mapa_ao_vivo_mes` (20261265)

export interface CanalMes { canal: string; online: boolean; pedidos: number; valor: number; ultima: string | null }
export interface MapaAoVivoMes { de: string; ate: string; canais: CanalMes[] }

/** "12 min" · "1 h 05 min" · "3 dias" — quanto tempo passou desde `iso`. */
export function tempoDesde(iso: string, agora: number): string {
  const min = Math.max(0, Math.floor((agora - Date.parse(iso)) / 60_000));
  if (min < 1) return "menos de 1 min";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? `${h} h ${String(min % 60).padStart(2, "0")} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return `${d} dia${d === 1 ? "" : "s"}`;
}

export interface LinhaCanal {
  canal: string;
  online: boolean;
  hojePedidos: number;
  hojeValor: number;
  mesPedidos: number | null;
  mesValor: number | null;
}

/**
 * Faturamento por plataforma: HOJE (as vendas que a tela já mostra) e o MÊS
 * (do banco). Entra quem vendeu no mês ou hoje; maior mês primeiro. `mes` nulo
 * (front antes do SQL) ⇒ só hoje, com o mês em branco — nunca zero.
 */
export function faturamentoPorCanal(hoje: VendaAoVivo[], mes: CanalMes[] | null): LinhaCanal[] {
  const m = new Map<string, LinhaCanal>();
  const linha = (canal: string, online: boolean) => {
    let l = m.get(canal);
    if (!l) {
      l = { canal, online, hojePedidos: 0, hojeValor: 0, mesPedidos: mes ? 0 : null, mesValor: mes ? 0 : null };
      m.set(canal, l);
    }
    return l;
  };
  for (const c of mes ?? []) {
    const l = linha(c.canal, c.online);
    l.mesPedidos = c.pedidos;
    l.mesValor = c.valor;
  }
  for (const v of hoje) {
    const l = linha(v.canal, v.online);
    l.hojePedidos += 1;
    l.hojeValor += v.valor;
  }
  return [...m.values()].sort((a, b) =>
    (b.mesValor ?? 0) - (a.mesValor ?? 0) || b.hojeValor - a.hojeValor || a.canal.localeCompare(b.canal));
}

/** A venda mais recente: a de hoje (relida a cada 15 s) ou, sem ela, a do mês. */
export function ultimaVenda(hoje: VendaAoVivo[], mes: CanalMes[] | null): string | null {
  let ms = -Infinity;
  for (const v of hoje) ms = Math.max(ms, Date.parse(v.hora));
  for (const c of mes ?? []) if (c.ultima) ms = Math.max(ms, Date.parse(c.ultima));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}
