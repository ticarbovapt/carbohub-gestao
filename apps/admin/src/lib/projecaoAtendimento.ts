// ─────────────────────────────────────────────────────────────────────────────
// Projeção · Atendimento (22/12/2026) — regras PURAS
// (teste em `src/test/projecao/atendimento.test.ts`).
//
// A tela NÃO tem conta própria: lê as mesmas funções do Admin → Atendimento
//   carbo_atend_ao_vivo      quem espera resposta AGORA e a equipe
//   carbo_atend_producao     o que foi respondido hoje
//   carbo_atend_csat_resumo  a pesquisa de satisfação (últimos 30 dias)
// Aqui só se escolhe o que cabe na TV e como se diz.
//
// ⚠️ Na TV aparece só o PRIMEIRO NOME do cliente e nunca o texto da mensagem:
//    a tela fica à vista de quem passa.
// ─────────────────────────────────────────────────────────────────────────────
import type { AoVivo, ItemAoVivo } from "@/hooks/useAoVivo";
import type { Producao } from "@/hooks/useProducaoAtendimento";

/** "12 min" · "2 h 10" · "3 d 4 h" — a mesma forma da tela Ao vivo. */
export function esperaCurta(iso: string | null | undefined, agora: number): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "—";
  const min = Math.max(0, Math.round((agora - t) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h${min % 60 ? ` ${min % 60}` : ""}`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

export const minutosDeEspera = (iso: string | null | undefined, agora: number): number => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? Math.max(0, (agora - t) / 60000) : 0;
};

/** "30 min" · "2 h" — o prazo de espera que o gestor configurou. */
export const rotuloDoPrazo = (m: number) => (m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`);

/** Só o primeiro nome; sem nome, "Cliente". */
export function primeiroNome(nome: string | null | undefined): string {
  const p = (nome ?? "").trim().split(/\s+/)[0];
  return p || "Cliente";
}

export type EstadoDaFila = "vazia" | "em_dia" | "atrasada" | "risco";
/** A cor do número grande: risco vence atraso, que vence "em dia". */
export function estadoDaFila(r: Pick<AoVivo["resumo"], "esperando" | "acima" | "risco">): EstadoDaFila {
  if (r.risco > 0) return "risco";
  if (r.acima > 0) return "atrasada";
  return r.esperando > 0 ? "em_dia" : "vazia";
}

/** Quem espera há MAIS tempo primeiro; sem data vai para o fim. Empate: risco antes. */
export function filaPorEspera(fila: ItemAoVivo[]): ItemAoVivo[] {
  const t = (i: ItemAoVivo) => { const v = i.espera_desde ? Date.parse(i.espera_desde) : NaN; return Number.isFinite(v) ? v : Infinity; };
  return [...fila].sort((a, b) => t(a) - t(b) || Number(b.risco) - Number(a.risco) || a.ref.localeCompare(b.ref));
}

export interface HojeNoAtendimento {
  /** Respostas a quem pedia resposta: WhatsApp + Mercado Livre + Shopee. */
  respondidas: number;
  resolvidas: number;
  /** % das respostas do WhatsApp dadas dentro da meta; nulo sem resposta no dia. */
  noPrazo: number | null;
  metaMin: number | null;
  /** user_id → respondidas hoje (WhatsApp + marketplace), para o cartão da pessoa. */
  porPessoa: Record<string, number>;
}

export function hojeNoAtendimento(p: Producao | null | undefined): HojeNoAtendimento {
  const pessoas = p?.pessoas ?? [];
  let whats = 0, dentro = 0, mkt = 0, resolvidas = 0;
  const porPessoa: Record<string, number> = {};
  for (const x of pessoas) {
    const m = (x.mkt_ml || 0) + (x.mkt_shopee || 0);
    whats += x.respondidas || 0;
    dentro += x.dentro_meta || 0;
    mkt += m;
    resolvidas += x.resolvidas || 0;
    porPessoa[x.chave] = (x.respondidas || 0) + m;
  }
  return {
    respondidas: whats + mkt,
    resolvidas,
    noPrazo: whats > 0 ? Math.round((dentro / whats) * 100) : null,
    metaMin: p?.config?.meta_resposta_min ?? null,
    porPessoa,
  };
}

/** Os últimos `dias` dias até hoje (inclusive), em datas de calendário. */
export function periodoDoCsat(hoje: string, dias = 30): { de: string; ate: string } {
  const [a, m, d] = hoje.split("-").map(Number);
  const ini = new Date(Date.UTC(a, m - 1, d - (dias - 1)));
  return { de: ini.toISOString().slice(0, 10), ate: hoje };
}
