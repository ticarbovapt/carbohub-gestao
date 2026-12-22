// ─────────────────────────────────────────────────────────────────────────────
// Projeção · Atendimento (22/12/2026) — regras PURAS
// (teste em `src/test/projecao/atendimento.test.ts`).
//
// A tela NÃO tem conta própria: lê as mesmas funções do Admin → Atendimento
//   carbo_atend_ao_vivo          quem espera resposta AGORA e a equipe
//   carbo_atend_producao         o que foi respondido hoje (e no dia útil anterior)
//   carbo_atend_csat_resumo      a pesquisa de satisfação (últimos 30 dias)
//   carbo_atend_esperando_serie  com quantos esperando cada dia fechou
//   carbo_atend_tab_resumo       os motivos dos atendimentos (últimos 7 dias)
// Aqui só se escolhe o que cabe na TV e como se diz.
//
// ⚠️ Na TV aparece só o PRIMEIRO NOME do cliente e nunca o texto da mensagem:
//    a tela fica à vista de quem passa.
// ─────────────────────────────────────────────────────────────────────────────
import type { AoVivo, ItemAoVivo } from "@/hooks/useAoVivo";
import type { CsatKpis } from "@/hooks/useCsat";
import type { Producao } from "@/hooks/useProducaoAtendimento";
import { horasDaFaixa } from "./producaoAtendimento"; // relativo: o teste da raiz não resolve "@/" do app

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

// ── Quem espera, por canal ───────────────────────────────────────────────────
export type CanalAtd = "whatsapp" | "ml" | "shopee";
// Cores conferidas em fundo escuro, nesta ordem (o rótulo vai sempre ao lado).
export const CANAIS_ATD: { key: CanalAtd; label: string; cor: string }[] = [
  { key: "whatsapp", label: "WhatsApp", cor: "#1fb055" },
  { key: "ml", label: "Mercado Livre", cor: "#3b82f6" },
  { key: "shopee", label: "Shopee", cor: "#f0562e" },
];
export const canalDaOrigem = (origem: string): CanalAtd =>
  origem.startsWith("ml_") ? "ml" : origem.startsWith("shopee_") ? "shopee" : "whatsapp";

/**
 * Quantos esperam em cada canal, contados na fila que a leitura trouxe.
 * `completo` = a fila veio inteira; se não veio, a tela não mostra a divisão
 * (uma parte da fila não diz como o total se divide).
 */
export function esperandoPorCanal(fila: Pick<ItemAoVivo, "origem">[], total: number): { canais: Record<CanalAtd, number>; completo: boolean } {
  const canais: Record<CanalAtd, number> = { whatsapp: 0, ml: 0, shopee: 0 };
  for (const i of fila) canais[canalDaOrigem(i.origem)] += 1;
  return { canais, completo: fila.length >= total };
}

// ── Hoje ─────────────────────────────────────────────────────────────────────
export interface PessoaHoje { respondidas: number; resolvidas: number; mensagens: number; tempo: number | null }
export interface HojeNoAtendimento {
  /** Conversas do WhatsApp da célula que pediram resposta no dia; nulo se a leitura não marca a célula. */
  pediram: number | null;
  /** Das que pediram hoje, quantas ainda esperam. */
  aguardando: number | null;
  /** Respostas a quem pedia resposta: WhatsApp + Mercado Livre + Shopee. */
  respondidas: number;
  /** A parte das respondidas que saiu pelo Mercado Livre e pela Shopee. */
  marketplace: number;
  resolvidas: number;
  mensagens: number;
  /** % das respostas do WhatsApp dadas dentro da meta; nulo sem resposta no dia. */
  noPrazo: number | null;
  metaMin: number | null;
  /** chave da pessoa → o dia dela, para a linha da equipe. */
  porPessoa: Record<string, PessoaHoje>;
}

export function hojeNoAtendimento(p: Producao | null | undefined): HojeNoAtendimento {
  const pessoas = p?.pessoas ?? [];
  let whats = 0, dentro = 0, mkt = 0, resolvidas = 0, mensagens = 0;
  const porPessoa: Record<string, PessoaHoje> = {};
  for (const x of pessoas) {
    const m = (x.mkt_ml || 0) + (x.mkt_shopee || 0);
    whats += x.respondidas || 0;
    dentro += x.dentro_meta || 0;
    mkt += m;
    resolvidas += x.resolvidas || 0;
    mensagens += x.mensagens || 0;
    porPessoa[x.chave] = {
      respondidas: (x.respondidas || 0) + m, resolvidas: x.resolvidas || 0, mensagens: x.mensagens || 0,
      tempo: x.tmr_util_mediana ?? x.tmr_mediana ?? null,
    };
  }
  const celula = (p?.numeros ?? []).filter((n) => n.celula);
  return {
    pediram: celula.length ? celula.reduce((s, n) => s + (n.pedem || 0), 0) : null,
    aguardando: celula.length ? celula.reduce((s, n) => s + (n.aguardando || 0), 0) : null,
    respondidas: whats + mkt,
    marketplace: mkt,
    resolvidas,
    mensagens,
    noPrazo: whats > 0 ? Math.round((dentro / whats) * 100) : null,
    metaMin: p?.config?.meta_resposta_min ?? null,
    porPessoa,
  };
}

/** O dia útil anterior, para comparar com hoje: "ontem", ou "sexta" numa segunda. */
export function diaDeComparacao(hoje: string): { dia: string; rotulo: string } {
  const [a, m, d] = hoje.split("-").map(Number);
  const x = new Date(Date.UTC(a, m - 1, d));
  let passos = 0;
  do { x.setUTCDate(x.getUTCDate() - 1); passos++; } while (x.getUTCDay() === 0 || x.getUTCDay() === 6);
  const nomes = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  return { dia: x.toISOString().slice(0, 10), rotulo: passos === 1 ? "ontem" : nomes[x.getUTCDay()] };
}

export interface PontoDaHora { hora: number; rotulo: string; hoje: number; antes: number | null }
/** Mensagens enviadas por hora: hoje (barras) contra o dia de comparação (linha). */
export function mensagensPorHora(hoje: Producao | null | undefined, antes: Producao | null | undefined): PontoDaHora[] {
  if (!hoje) return [];
  const todas = [...hoje.pessoas, ...(antes?.pessoas ?? [])];
  const soma = (p: Producao | null | undefined, h: number) => (p?.pessoas ?? []).reduce((s, x) => s + (Number(x.por_hora?.[String(h)]) || 0), 0);
  return horasDaFaixa(todas, hoje.config.hora_inicio, hoje.config.hora_fim)
    .map((h) => ({ hora: h, rotulo: `${h}h`, hoje: soma(hoje, h), antes: antes ? soma(antes, h) : null }));
}

// ── Satisfação ───────────────────────────────────────────────────────────────
const csat = (k?: CsatKpis | null) => (k && k.respondidos > 0 ? Math.round((100 * k.satisfeitos) / k.respondidos) : null);
/** O CSAT do período anterior, só quando houve resposta lá. */
export const csatDeAntes = (anterior?: CsatKpis | null): number | null => csat(anterior);

/** Os últimos `dias` dias até hoje (inclusive), em datas de calendário. */
export function periodoDoCsat(hoje: string, dias = 30): { de: string; ate: string } {
  const [a, m, d] = hoje.split("-").map(Number);
  const ini = new Date(Date.UTC(a, m - 1, d - (dias - 1)));
  return { de: ini.toISOString().slice(0, 10), ate: hoje };
}
