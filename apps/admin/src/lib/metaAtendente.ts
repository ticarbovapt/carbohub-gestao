// ─────────────────────────────────────────────────────────────────────────────
// A META do atendente comparada com o que ele fez na semana (Painel da célula).
// A meta vem do banco (`carbo_atend_metas_painel`, 20261237): campo a campo, a
// da pessoa vence a da equipe, e `fator` é a fração da semana em que ela estava
// disponível (ausência, entrada/saída da equipe). As MEDIDAS são as do painel
// (20261218): aqui só se compara. "Respondidas" soma WhatsApp e marketplace
// (20261242); as outras metas são do WhatsApp. PURO — testado em src/test/metaAtendente.test.ts.
// ─────────────────────────────────────────────────────────────────────────────
import type { LinhaCelula } from "@/hooks/usePainelCelula";

export type CampoMeta =
  | "respondidas" | "dentro_meta_pct" | "tmr_util_max" | "fcr_pct"
  | "sem_resposta_max" | "casos_encerrados" | "monit_nota";

export type ValoresMeta = Partial<Record<CampoMeta, number | null>>;

export interface MetaSemana {
  semana: string; chave: string; meta: ValoresMeta; proprios: CampoMeta[];
  dias_semana: number; dias_pessoa: number; fator: number;
}

/** Os campos, na ordem da tela. `volume` = proporcional aos dias da pessoa. */
export const CAMPOS_META: { campo: CampoMeta; rotulo: string; curto: string; unidade: string;
  volume?: boolean; maximo?: boolean }[] = [
  { campo: "respondidas", rotulo: "Respondidas por semana", curto: "Respondidas", unidade: "", volume: true },
  { campo: "dentro_meta_pct", rotulo: "Dentro da meta de resposta (%)", curto: "Dentro da meta", unidade: "%" },
  { campo: "tmr_util_max", rotulo: "Tempo de resposta máximo (min)", curto: "Tempo de resposta", unidade: " min", maximo: true },
  { campo: "fcr_pct", rotulo: "Resolvidas no 1º contato (%)", curto: "1º contato", unidade: "%" },
  { campo: "sem_resposta_max", rotulo: "Fechadas sem resposta (máximo)", curto: "Sem resposta", unidade: "", maximo: true },
  { campo: "casos_encerrados", rotulo: "Casos encerrados por semana", curto: "Casos", unidade: "", volume: true },
  { campo: "monit_nota", rotulo: "Nota da monitoria (mínima)", curto: "Monitoria", unidade: "" },
];

const pct = (a: number, b: number) => (b > 0 ? (100 * a) / b : null);

/** Respondidas no WhatsApp + respostas no Mercado Livre e na Shopee (20261242). */
export const respondidasTotal = (l: Pick<LinhaCelula, "respondidas" | "mkt_respondidas">) =>
  l.respondidas + (l.mkt_respondidas ?? 0);

/** O que a pessoa fez, na unidade da meta. Nulo = não há o que medir. */
export function realizado(campo: CampoMeta, l: LinhaCelula, time: boolean): number | null {
  switch (campo) {
    case "respondidas": return respondidasTotal(l);
    case "dentro_meta_pct": return pct(l.dentro_meta, time ? l.sla_base : l.respondidas);
    case "tmr_util_max": return l.tmr_util_mediana;
    case "fcr_pct": return pct(l.fcr, l.fcr_base);
    case "sem_resposta_max": return l.fechadas_sem_resposta;
    case "casos_encerrados": return l.casos_encerrados;
    case "monit_nota": return l.monit_media;
  }
}

/** A meta daquela semana já com o desconto dos dias fora. Nulo = sem meta. */
export function alvo(campo: CampoMeta, m: Pick<MetaSemana, "meta" | "fator"> | null | undefined): number | null {
  const v = m?.meta[campo];
  if (v == null) return null;
  const c = CAMPOS_META.find((x) => x.campo === campo)!;
  if (!c.volume) return v;
  if (m!.fator <= 0) return null;          // a semana inteira fora: sem meta de volume
  return Math.round(v * m!.fator);
}

export type Resultado = "atingiu" | "faltou" | null;

export function avaliar(campo: CampoMeta, real: number | null, meta: number | null): Resultado {
  if (meta == null || real == null) return null;
  const c = CAMPOS_META.find((x) => x.campo === campo)!;
  return (c.maximo ? real <= meta : real >= meta) ? "atingiu" : "faltou";
}

/** A meta do TIME: volume = soma da meta de cada atendente; taxa = a da equipe. */
export function metaDoTime(semana: string, metas: MetaSemana[]): Pick<MetaSemana, "meta" | "fator"> | null {
  const daSemana = metas.filter((m) => m.semana === semana);
  const equipe = daSemana.find((m) => m.chave === "*");
  if (!equipe) return null;
  const meta: ValoresMeta = { ...equipe.meta };
  for (const c of CAMPOS_META) {
    if (!c.volume) continue;
    const parcelas = daSemana.filter((m) => m.chave !== "*").map((m) => alvo(c.campo, m)).filter((v): v is number => v != null);
    meta[c.campo] = parcelas.length ? parcelas.reduce((s, v) => s + v, 0) : null;
  }
  return { meta, fator: 1 };
}

/** Quantas metas a pessoa bateu na semana. Nulo = nenhuma meta que dê para julgar. */
export function placar(l: LinhaCelula, m: Pick<MetaSemana, "meta" | "fator"> | null, time: boolean) {
  let atingiu = 0; let total = 0;
  for (const c of CAMPOS_META) {
    const r = avaliar(c.campo, realizado(c.campo, l, time), alvo(c.campo, m));
    if (r == null) continue;
    total++;
    if (r === "atingiu") atingiu++;
  }
  return total ? { atingiu, total } : null;
}

/** Texto "120", "90%", "15 min" de uma meta. */
export function fmtMeta(campo: CampoMeta, v: number | null | undefined) {
  if (v == null) return "—";
  const c = CAMPOS_META.find((x) => x.campo === campo)!;
  return `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${c.unidade}`;
}

/** Lê o que foi digitado: vazio = sem meta (usa a da equipe), número com vírgula aceito. */
export function lerNumero(txt: string): number | null | "invalido" {
  const t = txt.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : "invalido";
}
