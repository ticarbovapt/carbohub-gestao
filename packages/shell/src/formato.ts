// ─────────────────────────────────────────────────────────────────────────────
// Formato de número, dinheiro e data em pt-BR — UM lugar para os oito apps
// (revisão de UX, 06/12/2026). Antes cada tela tinha o seu, e saía "R$9k",
// "1.2M", "13.64%", "189.0 un/dia", "6905" e "Out De 2026".
//
// ⚠️ Texto que a pessoa LÊ passa por aqui; `toFixed` e `String(n)` dão ponto
// decimal e nenhum separador de milhar.
// ⚠️ `capitalize` do CSS põe maiúscula em TODA palavra ("Out De 2026",
// "Leves E Caminhonetes"). Use `inicialMaiuscula` no texto.
// ─────────────────────────────────────────────────────────────────────────────

const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** R$ 1.234,56 — `casas` padrão 2. */
export function brl(n: number | null | undefined, casas = 2): string {
  if (!ok(n)) return "—";
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: casas, maximumFractionDigits: casas });
}

/** R$ 950 · R$ 9,4 mil · R$ 1,2 mi — para cartão e rótulo curto (o valor exato vai no `title`). */
export function brlCompacto(n: number | null | undefined): string {
  if (!ok(n)) return "—";
  return `${n < 0 ? "−" : ""}R$ ${numeroCompacto(Math.abs(n))}`;
}

/** 950 · 9,4 mil · 1,2 mi · 3 bi — também o rótulo de eixo de gráfico. */
export function numeroCompacto(n: number | null | undefined): string {
  if (!ok(n)) return "—";
  const a = Math.abs(n), s = n < 0 ? "−" : "";
  const f = (v: number, suf: string) =>
    `${s}${v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 })} ${suf}`;
  if (a >= 1e9) return f(a / 1e9, "bi");
  if (a >= 1e6) return f(a / 1e6, "mi");
  if (a >= 1e3) return f(a / 1e3, "mil");
  return `${s}${a.toLocaleString("pt-BR", { maximumFractionDigits: a < 10 ? 1 : 0 })}`;
}

/** 6.905 · 189,5 — milhar com ponto e decimal com vírgula; `casas` = máximo de casas. */
export function numero(n: number | null | undefined, casas = 0): string {
  if (!ok(n)) return "—";
  return n.toLocaleString("pt-BR", { maximumFractionDigits: casas });
}

/** 13,6% — recebe o PERCENTUAL (13.64), não a fração. `casas` padrão 1. */
export function pct(n: number | null | undefined, casas = 1): string {
  if (!ok(n)) return "—";
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: casas })}%`;
}

/** "outubro de 2026" → "Outubro de 2026": maiúscula só na primeira letra. */
export function inicialMaiuscula(s: string | null | undefined): string {
  if (!s) return "";
  return s.charAt(0).toLocaleUpperCase("pt-BR") + s.slice(1);
}

/** Data de calendário "AAAA-MM-DD" → "dd/mm/aaaa" SEM passar por fuso (new Date("AAAA-MM-DD") é UTC e volta um dia). */
export function dataBr(iso: string | null | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** "AAAA-MM" (ou data) → "out/2026". */
export function mesCurto(iso: string | null | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const nomes = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  return `${nomes[Number(m[2]) - 1] ?? m[2]}/${m[1]}`;
}
