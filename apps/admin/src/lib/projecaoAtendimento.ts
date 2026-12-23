// ─────────────────────────────────────────────────────────────────────────────
// Projeção · Atendimento — regras PURAS
// (teste em `src/test/projecao/atendimento.test.ts`).
//
// De onde vem cada coisa (a tela não reescreve regra de ninguém):
//   carbo_atend_ao_vivo          quem espera resposta AGORA, a equipe, a fila
//   carbo_projecao_atendimento   o dia até agora × o dia útil anterior até a
//                                mesma hora, chegaram × respondidas por hora,
//                                reembolsos no Financeiro e escalados (20261310)
//   carbo_posvenda_painel        casos de pós-venda abertos e as reclamações do
//                                WhatsApp por assunto (7 dias × 7 anteriores)
//   carbo_atend_csat_resumo      a pesquisa de satisfação (últimos 30 dias)
//   carbo_atend_tab_resumo       o que mais procuram (motivo ao resolver, 7 dias)
// Aqui só se escolhe o que cabe na TV e como se diz.
//
// ⚠️ A TV fica à vista de quem passa: nada por PESSOA (só a situação de cada
//    um), nenhum nome de cliente e nunca o texto da mensagem.
// ─────────────────────────────────────────────────────────────────────────────
import type { AoVivo, ItemAoVivo } from "@/hooks/useAoVivo";
import type { CsatKpis } from "@/hooks/useCsat";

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

// ── A frase do topo ──────────────────────────────────────────────────────────
export interface FraseDeEstado { estado: EstadoDaFila; titulo: string; detalhe: string }
const pl = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;
/** O que quem passa precisa ler em três segundos. Risco vence atraso, que vence "em dia". */
export function fraseDeEstado(r: Pick<AoVivo["resumo"], "esperando" | "acima" | "risco">, prazoMin: number): FraseDeEstado {
  const estado = estadoDaFila(r);
  const prazo = rotuloDoPrazo(prazoMin);
  if (estado === "risco") {
    return {
      estado, titulo: `${pl(r.risco, "conversa", "conversas")} com risco`,
      detalhe: r.acima > 0 ? `${pl(r.acima, "cliente", "clientes")} além do prazo de ${prazo}` : `${pl(r.esperando, "esperando", "esperando")} resposta`,
    };
  }
  if (estado === "atrasada") {
    return { estado, titulo: `${pl(r.acima, "cliente", "clientes")} além do prazo`, detalhe: `esperando há mais de ${prazo} de atendimento` };
  }
  if (estado === "em_dia") {
    return { estado, titulo: "Tudo em dia", detalhe: `${pl(r.esperando, "cliente esperando", "clientes esperando")}, dentro do prazo de ${prazo}` };
  }
  return { estado, titulo: "Ninguém esperando", detalhe: "todas as conversas respondidas" };
}

// ── Prazos do Mercado Livre e da Shopee ──────────────────────────────────────
const diaEmBrasilia = (ms: number) => new Date(ms - 3 * 3600_000).toISOString().slice(0, 10);
/** Dos que esperam no marketplace: quantos já passaram do prazo da plataforma e quantos vencem hoje. */
export function prazosDoMarketplace(fila: Pick<ItemAoVivo, "prazo">[], agora: number): { vencidos: number; vencemHoje: number } {
  let vencidos = 0, vencemHoje = 0;
  const hoje = diaEmBrasilia(agora);
  for (const i of fila) {
    const t = i.prazo ? Date.parse(i.prazo) : NaN;
    if (!Number.isFinite(t)) continue;
    if (t < agora) vencidos += 1;
    else if (diaEmBrasilia(t) === hoje) vencemHoje += 1;
  }
  return { vencidos, vencemHoje };
}

// ── O dia (carbo_projecao_atendimento) ───────────────────────────────────────
export interface DiaHoje {
  /** conversas da célula que pediram resposta hoje */
  pediram: number;
  /** das que pediram hoje: respondidas · ainda esperando · fechadas ou perdidas sem resposta */
  respondidas: number; aguardando: number; sem_resposta: number;
  /** respondidas dentro da meta ÷ `sla_base` (a que espera só entra depois de passar da meta) */
  dentro_meta: number; sla_base: number;
  /** respostas de gente DADAS hoje, também a quem escreveu antes */
  respostas: number;
  tempo_mediana: number | null;
  resolvidas: number;
  marketplace: number;
}
export interface DiaAntes { pediram: number; respostas: number; resolvidas: number; marketplace: number; dentro_meta: number; sla_base: number }
export interface HoraDoDia { hora: number; chegaram: number; respondidas: number; chegaram_antes: number; respondidas_antes: number }
export interface DiaDaProjecao {
  agora: string; dia: string; antes_dia: string;
  config: { hora_inicio: string; hora_fim: string; dias: number[]; meta_resposta_min: number; meta_sla_pct: number; meta_taxa_resposta_pct: number };
  hoje: DiaHoje | null;
  antes: DiaAntes | null;
  horas: HoraDoDia[];
  reembolsos: { esperando: number; mais_antigo: string | null } | null;
  escalados: { abertos: number | null; mais_antigo: string | null } | null;
  erros: Record<string, string>;
}

/** % no prazo; sem base não há percentual (nunca 0% nem 100% inventado). */
export const pctNoPrazo = (dentro: number | null | undefined, base: number | null | undefined): number | null =>
  base && base > 0 ? Math.round((100 * (dentro ?? 0)) / base) : null;

export type SituacaoDaMeta = "ok" | "perto" | "abaixo";
/** Contra a meta: bateu · até 10 pontos abaixo · mais que isso. */
export function situacaoDaMeta(pct: number | null, meta: number): SituacaoDaMeta | null {
  if (pct == null) return null;
  return pct >= meta ? "ok" : pct >= meta - 10 ? "perto" : "abaixo";
}

/** "ontem", ou o dia da semana quando o dia de comparação não é ontem (a sexta, numa segunda). */
export function rotuloDoDiaAntes(hoje: string, antes: string): string {
  const d = (iso: string) => { const [a, m, x] = iso.split("-").map(Number); return Date.UTC(a, m - 1, x); };
  if (Math.round((d(hoje) - d(antes)) / 86400_000) === 1) return "ontem";
  return ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][new Date(d(antes)).getUTCDay()];
}

export interface PontoDaHora { hora: number; rotulo: string; chegaram: number | null; respondidas: number | null }
const horaDe = (t: string | null | undefined, reserva: number) => { const h = Number((t ?? "").slice(0, 2)); return Number.isFinite(h) && (t ?? "") !== "" ? h : reserva; };
/**
 * As horas do gráfico: o horário de atendimento, alargado até onde houve
 * movimento hoje. A hora que ainda não chegou vai sem valor (nulo), não zero.
 */
export function horasDoDia(d: Pick<DiaDaProjecao, "horas" | "config"> | null | undefined, horaAgora: number): PontoDaHora[] {
  if (!d) return [];
  const com = d.horas.filter((h) => h.chegaram > 0 || h.respondidas > 0).map((h) => h.hora);
  const ini = Math.min(horaDe(d.config.hora_inicio, 8), ...com);
  // 18:00 fecha a hora das 17h; 18:30 ainda tem a das 18h
  const fimCfg = (d.config.hora_fim ?? "").slice(3, 5) === "00" ? horaDe(d.config.hora_fim, 18) - 1 : horaDe(d.config.hora_fim, 18);
  const fim = Math.max(fimCfg, ...com);
  const porHora = new Map(d.horas.map((h) => [h.hora, h]));
  const out: PontoDaHora[] = [];
  for (let h = ini; h <= fim; h++) {
    const x = porHora.get(h);
    const futura = h > horaAgora;
    out.push({ hora: h, rotulo: `${h}h`, chegaram: futura ? null : x?.chegaram ?? 0, respondidas: futura ? null : x?.respondidas ?? 0 });
  }
  return out;
}

/** Chegaram menos respondidas até agora: positivo = a fila encheu no dia. */
export const saldoDoDia = (h: Pick<DiaHoje, "pediram" | "respostas"> | null | undefined): number | null =>
  h ? h.pediram - h.respostas : null;

// ── Reclamações por assunto (carbo_posvenda_painel) ──────────────────────────
export interface AssuntoReclamado { codigo: string; rotulo: string; clientes: number; pedidos: number; com_caso: number }
export interface ReclamacoesDoPeriodo { clientes: number; pedidos: number; com_caso: number; sem_caso_total: number; ameacas: number; por_assunto: AssuntoReclamado[] }
export interface PosVendaAgora { abertos: number; vencidos: number; mais_antigo: string | null }
export interface PainelPosVenda { agora: PosVendaAgora; reclamacoes: ReclamacoesDoPeriodo }

export interface LinhaReclamacao {
  codigo: string; rotulo: string;
  /** clientes que reclamaram disso no período */
  clientes: number;
  /** no período anterior; nulo quando a leitura de antes não veio */
  antes: number | null;
  /** pedidos reclamados sem caso de pós-venda */
  semCaso: number;
}
// Nome curto, para ler de longe. O que não está aqui usa o rótulo do cadastro.
const ROTULO_CURTO: Record<string, string> = {
  atraso: "Atraso na entrega",
  entrega_falhou: "Consta entregue e não recebeu",
  faltou_item: "Veio faltando ou errado",
  avaria: "Chegou violado ou vazando",
  nao_funcionou: "Não funcionou",
  produto_diferente: "Produto diferente",
  cobranca_duplicada: "Cobrança em dobro",
  pagamento: "Site ou pagamento",
  rastreio: "Rastreio não funciona",
  ameaca: "Ameaça (Procon, redes)",
  outra_reclamacao: "Outra reclamação",
};
/**
 * As reclamações do período, da maior para a menor, com o período anterior ao
 * lado. Assunto que só existiu antes também aparece (com zero): sumir da lista
 * esconderia a queda.
 */
export function reclamacoesComVariacao(atual: ReclamacoesDoPeriodo | null | undefined, antes: ReclamacoesDoPeriodo | null | undefined): LinhaReclamacao[] {
  if (!atual) return [];
  const de = new Map((antes?.por_assunto ?? []).map((a) => [a.codigo, a]));
  const linhas: LinhaReclamacao[] = atual.por_assunto.map((a) => ({
    codigo: a.codigo, rotulo: ROTULO_CURTO[a.codigo] ?? a.rotulo, clientes: a.clientes,
    antes: antes ? de.get(a.codigo)?.clientes ?? 0 : null,
    semCaso: Math.max(0, (a.pedidos || 0) - (a.com_caso || 0)),
  }));
  const tem = new Set(linhas.map((l) => l.codigo));
  for (const a of antes?.por_assunto ?? []) {
    if (!tem.has(a.codigo) && a.clientes > 0) linhas.push({ codigo: a.codigo, rotulo: ROTULO_CURTO[a.codigo] ?? a.rotulo, clientes: 0, antes: a.clientes, semCaso: 0 });
  }
  return linhas.sort((x, y) => y.clientes - x.clientes || (y.antes ?? 0) - (x.antes ?? 0) || x.rotulo.localeCompare(y.rotulo));
}

/** O que mais procuram além de reclamar: os motivos marcados ao resolver, sem o "Outro". */
export function maisProcurados(motivos: { rotulo: string; total: number }[] | null | undefined, quantos = 3): { rotulo: string; total: number }[] {
  return (motivos ?? []).filter((m) => m.total > 0 && !/^outr[oa]s?$/i.test(m.rotulo.trim())).slice(0, quantos);
}

/** Os dois períodos de 7 dias: o de agora (com hoje) e o anterior. */
export function periodosDasReclamacoes(hoje: string): { atual: { de: string; ate: string }; antes: { de: string; ate: string } } {
  const [a, m, d] = hoje.split("-").map(Number);
  const dia = (n: number) => new Date(Date.UTC(a, m - 1, d - n)).toISOString().slice(0, 10);
  return { atual: { de: dia(6), ate: hoje }, antes: { de: dia(13), ate: dia(7) } };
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
