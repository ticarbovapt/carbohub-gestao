// Jornada da equipe de atendimento (migração 20261291): regras PURAS da
// leitura. Teste em `src/test/atendimento/jornada.test.ts`.
//
// Por pessoa e dia: quanto da jornada CADASTRADA (Equipe → escala) a pessoa
// ficou com o app Atendimento aberto, quanto ficou sem o app, e quantas
// mensagens enviou dentro e fora dela.
// ⚠️ Sem pausa na conta (decisão do dono do processo): ninguém sinaliza pausa.
// ⚠️ O registro do app aberto tem um começo (`desde`): dia anterior não tem
// medida (`medida = false`) e a tela mostra "—", nunca zero. As mensagens têm
// histórico e valem para qualquer dia.

export interface JornadaLinha {
  user_id: string;
  nome: string | null;
  dia: string;
  ausencia: string | null;
  escala_inicio: string | null;
  escala_fim: string | null;
  medida: boolean;
  parcial: boolean;
  /** Nulos = o dia não tem jornada (fora da escala, ausência, ou sem horário). */
  prevista_min: number | null;
  decorrida_min: number | null;
  online_min: number | null;
  sem_app_min: number | null;
  online_fora_min: number;
  entrou: string | null;
  saiu: string | null;
  online_agora: boolean;
  enviadas_dentro: number | null;
  enviadas_fora: number;
  primeira_msg: string | null;
  ultima_msg: string | null;
}
export interface JornadaEquipe {
  agora: string; hoje: string; de: string; ate: string;
  desde: string | null;
  linhas: JornadaLinha[];
}

/** AAAA-MM-DD menos N dias (data pura, sem fuso). */
export function diaMenos(dia: string, n: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  const t = new Date(Date.UTC(a, m - 1, d - n, 12));
  return t.toISOString().slice(0, 10);
}

const HORA_BR = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false });
/** Instante → "08:10" de Brasília. Nulo = "—". */
export const horaBr = (iso: string | null | undefined) => (iso ? HORA_BR.format(new Date(iso)) : "—");

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
/** "2026-12-21" → "seg 21/12". */
export function diaCurto(dia: string): string {
  const [a, m, d] = dia.split("-").map(Number);
  const t = new Date(Date.UTC(a, m - 1, d, 12));
  return `${SEMANA[t.getUTCDay()]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}

/** O dia tem jornada para medir? */
export const temJornada = (l: JornadaLinha) => l.prevista_min != null;

/** % da jornada decorrida com o app aberto. Nulo = sem jornada, sem medida ou nada decorrido. */
export function pctComApp(l: Pick<JornadaLinha, "medida" | "decorrida_min" | "online_min">): number | null {
  if (!l.medida || l.decorrida_min == null || l.online_min == null || l.decorrida_min <= 0) return null;
  return Math.min(100, Math.round((l.online_min / l.decorrida_min) * 100));
}

export interface JornadaPessoa { user_id: string; nome: string | null; linhas: JornadaLinha[] }

/** As linhas agrupadas por pessoa (nome em ordem), cada uma do dia mais recente ao mais antigo. */
export function porPessoa(j: JornadaEquipe | null | undefined): JornadaPessoa[] {
  const mapa = new Map<string, JornadaPessoa>();
  for (const l of j?.linhas ?? []) {
    const p = mapa.get(l.user_id) ?? { user_id: l.user_id, nome: l.nome, linhas: [] };
    p.linhas.push(l);
    mapa.set(l.user_id, p);
  }
  const lista = [...mapa.values()];
  for (const p of lista) p.linhas.sort((a, b) => (a.dia < b.dia ? 1 : a.dia > b.dia ? -1 : 0));
  return lista.sort((a, b) => (a.nome ?? "").localeCompare(b.nome ?? "", "pt-BR"));
}

export interface JornadaTotal {
  /** Dias com jornada E com medida do app. */
  dias: number;
  decorrida_min: number;
  online_min: number;
  sem_app_min: number;
  online_fora_min: number;
  enviadas_dentro: number;
  enviadas_fora: number;
  /** Dias com jornada em que nenhuma mensagem saiu dentro dela (até hoje). */
  dias_sem_mensagem: number;
  pct: number | null;
}

/**
 * A soma do período. O tempo de app só soma os dias COM medida; as mensagens
 * somam todos os dias (elas têm histórico anterior ao registro do app).
 */
export function totalDaJornada(linhas: JornadaLinha[]): JornadaTotal {
  const t: JornadaTotal = {
    dias: 0, decorrida_min: 0, online_min: 0, sem_app_min: 0, online_fora_min: 0,
    enviadas_dentro: 0, enviadas_fora: 0, dias_sem_mensagem: 0, pct: null,
  };
  for (const l of linhas) {
    t.enviadas_fora += l.enviadas_fora ?? 0;
    if (l.medida) t.online_fora_min += l.online_fora_min ?? 0;
    if (!temJornada(l)) continue;
    t.enviadas_dentro += l.enviadas_dentro ?? 0;
    if ((l.enviadas_dentro ?? 0) === 0 && (l.decorrida_min ?? 0) > 0) t.dias_sem_mensagem += 1;
    if (!l.medida) continue;
    t.dias += 1;
    t.decorrida_min += l.decorrida_min ?? 0;
    t.online_min += l.online_min ?? 0;
    t.sem_app_min += l.sem_app_min ?? 0;
  }
  t.pct = t.decorrida_min > 0 ? Math.min(100, Math.round((t.online_min / t.decorrida_min) * 100)) : null;
  return t;
}

/** A linha de HOJE da pessoa (para o cartão do Ao vivo). */
export function jornadaDeHoje(j: JornadaEquipe | null | undefined, userId: string): JornadaLinha | null {
  if (!j) return null;
  return j.linhas.find((l) => l.user_id === userId && l.dia === j.hoje) ?? null;
}
