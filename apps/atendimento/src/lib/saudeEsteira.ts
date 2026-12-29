// A SAÚDE da Esteira na tela: o que está funcionando e o que não está.
// Regras PURAS; quem lê o banco é o `useSaudeEsteira`
// (função `carbo_esteira_saude`, 20261339). IDÊNTICO em admin · mkt · atendimento.

export type Nivel = "ok" | "atencao" | "problema" | "sem_dado";

export interface AvisoEtapa {
  etapa: string; total: number; lido: number; entregue: number; enviado: number;
  falhou: number; esperando: number; ignorado: number;
}
export interface Esperando { etapa: string; motivo: string; n: number; desde: string | null }
export interface Alarme { chave: string; desde: string | null; motivo: string | null }
export interface ProblemaRecente {
  bling_id: number; problema: string; titulo: string | null; em: string | null;
  estado: string; cliente: string | null; pedido: string | null; canal: string | null; etapa: string | null;
}
export interface SaudeEsteira {
  gerado_em: string | null;
  alarmes: Alarme[];
  leituras: { esteira: string | null; transportadora: string | null; aviso_enviado: string | null };
  avisos: AvisoEtapa[];
  esperando: Esperando[];
  transportadora: null | {
    pendentes: number; em_tratamento: number; resolvidos: number; novos_24h: number; novos_7d: number;
    por_tipo: { problema: string; n: number }[]; recentes: ProblemaRecente[];
  };
  cards: null | { em_andamento: number; etiqueta_morta: number; em_transito_30d: number };
  erros: Record<string, string>;
}

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const txt = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const lista = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

/** O que o banco devolve → forma certa. Parte ausente fica nula ou vazia, nunca inventada. */
export function lerSaude(bruto: unknown): SaudeEsteira {
  const b = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const l = (b.leituras && typeof b.leituras === "object" ? b.leituras : {}) as Record<string, unknown>;
  const t = (b.transportadora && typeof b.transportadora === "object" ? b.transportadora : null) as Record<string, unknown> | null;
  const c = (b.cards && typeof b.cards === "object" ? b.cards : null) as Record<string, unknown> | null;
  const e = (b.erros && typeof b.erros === "object" ? b.erros : {}) as Record<string, unknown>;
  return {
    gerado_em: txt(b.gerado_em),
    alarmes: lista(b.alarmes).map((a) => ({ chave: String(a.chave ?? ""), desde: txt(a.desde), motivo: txt(a.motivo) })),
    leituras: { esteira: txt(l.esteira), transportadora: txt(l.transportadora), aviso_enviado: txt(l.aviso_enviado) },
    avisos: lista(b.avisos).map((a) => ({
      etapa: String(a.etapa ?? ""), total: num(a.total), lido: num(a.lido), entregue: num(a.entregue),
      enviado: num(a.enviado), falhou: num(a.falhou), esperando: num(a.esperando), ignorado: num(a.ignorado),
    })),
    esperando: lista(b.esperando).map((x) => ({ etapa: String(x.etapa ?? ""), motivo: String(x.motivo ?? ""), n: num(x.n), desde: txt(x.desde) })),
    transportadora: t && {
      pendentes: num(t.pendentes), em_tratamento: num(t.em_tratamento), resolvidos: num(t.resolvidos),
      novos_24h: num(t.novos_24h), novos_7d: num(t.novos_7d),
      por_tipo: lista(t.por_tipo).map((p) => ({ problema: String(p.problema ?? ""), n: num(p.n) })),
      recentes: lista(t.recentes).map((r) => ({
        bling_id: num(r.bling_id), problema: String(r.problema ?? ""), titulo: txt(r.titulo), em: txt(r.em),
        estado: String(r.estado ?? "pendente"), cliente: txt(r.cliente), pedido: txt(r.pedido),
        canal: txt(r.canal), etapa: txt(r.etapa),
      })),
    },
    cards: c && { em_andamento: num(c.em_andamento), etiqueta_morta: num(c.etiqueta_morta), em_transito_30d: num(c.em_transito_30d) },
    erros: Object.fromEntries(Object.entries(e).map(([k, v]) => [k, String(v)])),
  };
}

// ── Avisos do WhatsApp ───────────────────────────────────────────────────────

export type GrupoAviso = "pedido" | "recompra" | "carrinho";
export const GRUPOS_AVISO: { id: GrupoAviso; rotulo: string }[] = [
  { id: "pedido", rotulo: "Avisos do pedido" },
  { id: "recompra", rotulo: "Recompra" },
  { id: "carrinho", rotulo: "Carrinho" },
];

/** Recompra e carrinho são oferta (a Meta limita por pessoa); o resto é aviso do pedido. */
export function grupoDaEtapa(etapa: string): GrupoAviso {
  if (etapa.startsWith("recompra")) return "recompra";
  if (etapa.startsWith("carrinho")) return "carrinho";
  return "pedido";
}

/** A ordem do pedido na Esteira; etapa fora da lista vai para o fim, por nome. */
const ORDEM_PEDIDO = ["pagamento", "confirmado", "nf_emitida", "etiqueta", "em_transito", "saiu_entrega", "entregue", "aviso_atraso"];
export function ordenarEtapas(avisos: AvisoEtapa[]): AvisoEtapa[] {
  const peso = (e: string) => { const i = ORDEM_PEDIDO.indexOf(e); return i < 0 ? ORDEM_PEDIDO.length : i; };
  return [...avisos].sort((a, b) => peso(a.etapa) - peso(b.etapa) || a.etapa.localeCompare(b.etapa));
}

export interface ResumoAvisos { sairam: number; lidos: number; falhou: number; esperando: number; ignorado: number; taxa: number | null }

/** Saíram = enviado + entregue + lido. Taxa de falha = falhou ÷ (saíram + falhou); sem base, nula. */
export function resumirAvisos(avisos: AvisoEtapa[]): ResumoAvisos {
  let sairam = 0, lidos = 0, falhou = 0, esperando = 0, ignorado = 0;
  for (const a of avisos) {
    sairam += a.lido + a.entregue + a.enviado; lidos += a.lido; falhou += a.falhou;
    esperando += a.esperando; ignorado += a.ignorado;
  }
  const base = sairam + falhou;
  return { sairam, lidos, falhou, esperando, ignorado, taxa: base > 0 ? (falhou / base) * 100 : null };
}

/** Limites de falha, medidos em 29/12/2026: pedido ~0,5%; oferta 10 a 15% (limite da Meta). */
export const LIMITE_FALHA: Record<GrupoAviso, { atencao: number; problema: number }> = {
  pedido: { atencao: 2, problema: 5 },
  recompra: { atencao: 25, problema: 40 },
  carrinho: { atencao: 25, problema: 40 },
};
/** Com menos envios que isto a taxa não julga nada. */
export const BASE_MINIMA = 20;

export function nivelDoGrupo(grupo: GrupoAviso, r: ResumoAvisos): Nivel {
  if (r.taxa === null || r.sairam + r.falhou < BASE_MINIMA) return r.sairam + r.falhou === 0 ? "sem_dado" : "ok";
  const l = LIMITE_FALHA[grupo];
  return r.taxa >= l.problema ? "problema" : r.taxa >= l.atencao ? "atencao" : "ok";
}

const horasDesde = (iso: string | null, agora: number) => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? (agora - t) / 3_600_000 : null;
};

/** Aviso esperando há mais de um dia, em quantidade: algo o segura (dado que falta, modelo). */
export const ESPERA_HORAS = 24;
export const ESPERA_MINIMA = 10;
export function esperasAntigas(esperando: Esperando[], agora = Date.now()): Esperando[] {
  return esperando.filter((e) => e.n >= ESPERA_MINIMA && (horasDesde(e.desde, agora) ?? 0) >= ESPERA_HORAS);
}

const pior = (ns: Nivel[]): Nivel =>
  ns.includes("problema") ? "problema" : ns.includes("atencao") ? "atencao" : ns.every((n) => n === "sem_dado") ? "sem_dado" : "ok";

export function nivelDosAvisos(s: SaudeEsteira, agora = Date.now()): Nivel {
  if (s.erros.avisos) return "sem_dado";
  const ns = GRUPOS_AVISO.map((g) => nivelDoGrupo(g.id, resumirAvisos(s.avisos.filter((a) => grupoDaEtapa(a.etapa) === g.id))));
  if (esperasAntigas(s.esperando, agora).length) ns.push("atencao");
  return pior(ns);
}

// ── Robôs ────────────────────────────────────────────────────────────────────

const NOME_DO_ALARME: Record<string, string> = {
  rastreio: "Rastreio", carrinho: "Carrinhos da loja", fila_timeout: "Fila do WhatsApp",
  whatsapp_vivo: "Envio do WhatsApp", falhas_msg: "Falhas de mensagem", ecommerce: "Pedidos das lojas",
  bling2: "Conexão do Bling 2", robo_esteira: "Robô da Esteira",
};
export const nomeDoAlarme = (chave: string) => NOME_DO_ALARME[chave] ?? chave;

/** Minutos sem leitura a partir dos quais o robô conta como parado. */
export const LIMITE_LEITURA_MIN = { esteira: 10, transportadora: 60, aviso_enviado: 12 * 60 } as const;

export function minutosDesde(iso: string | null, agora = Date.now()): number | null {
  const h = horasDesde(iso, agora);
  return h === null ? null : Math.max(0, Math.round(h * 60));
}

export function nivelDosRobos(s: SaudeEsteira, fontesParadas: number, agora = Date.now()): Nivel {
  if (s.alarmes.length > 0 || fontesParadas > 0) return "problema";
  if (s.erros.alarmes || s.erros.leituras) return "sem_dado";
  const e = minutosDesde(s.leituras.esteira, agora);
  if (e !== null && e > LIMITE_LEITURA_MIN.esteira) return "problema";
  const t = minutosDesde(s.leituras.transportadora, agora);
  if (t !== null && t > LIMITE_LEITURA_MIN.transportadora) return "atencao";
  const a = minutosDesde(s.leituras.aviso_enviado, agora);
  if (a !== null && a > LIMITE_LEITURA_MIN.aviso_enviado) return "atencao";
  return "ok";
}

// ── Pago ─────────────────────────────────────────────────────────────────────

/**
 * Pago há mais de 8 horas pede atenção (dono do processo, 29/12/2026): o
 * cliente pagou e o pedido ainda não chegou ao Bling. A PayT leva até 8 horas.
 */
export const PAGO_PARADO_MIN = 8 * 60;
export interface ResumoPago { total: number; parados: number; valorParados: number; maisAntigoMin: number }
export function resumirPago(pagos: { minutos_parado: number; total: number }[] | null | undefined): ResumoPago | null {
  if (!pagos) return null;
  const parados = pagos.filter((p) => p.minutos_parado > PAGO_PARADO_MIN);
  return {
    total: pagos.length, parados: parados.length,
    valorParados: parados.reduce((s, p) => s + (Number(p.total) || 0), 0),
    maisAntigoMin: pagos.reduce((m, p) => Math.max(m, p.minutos_parado || 0), 0),
  };
}
export function nivelDoPago(r: ResumoPago | null): Nivel {
  if (!r) return "sem_dado";
  return r.parados >= 20 ? "problema" : r.parados > 0 ? "atencao" : "ok";
}

// ── Transportadora e cards ───────────────────────────────────────────────────

export function nivelDaTransp(s: SaudeEsteira): Nivel {
  if (!s.transportadora) return "sem_dado";
  return s.transportadora.pendentes > 0 ? "problema" : "ok";
}
export function nivelDosCards(s: SaudeEsteira): Nivel {
  if (!s.cards) return "sem_dado";
  return s.cards.etiqueta_morta > 0 ? "atencao" : "ok";
}

// ── Texto dos números ────────────────────────────────────────────────────────

/** "0,5%" · "12%" · "—" quando não há base. */
export function pctFalha(taxa: number | null): string {
  if (taxa === null) return "—";
  return `${taxa < 10 ? taxa.toFixed(1).replace(".", ",") : Math.round(taxa)}%`;
}

/** "agora" · "há 12 min" · "há 3 h" · "há 2 dias" · "—". */
export function haQuanto(iso: string | null, agora = Date.now()): string {
  const m = minutosDesde(iso, agora);
  if (m === null) return "—";
  if (m < 2) return "agora";
  if (m < 90) return `há ${m} min`;
  if (m < 48 * 60) return `há ${Math.round(m / 60)} h`;
  return `há ${Math.round(m / 1440)} dias`;
}
