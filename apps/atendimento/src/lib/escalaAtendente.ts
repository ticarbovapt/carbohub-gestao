// ─────────────────────────────────────────────────────────────────────────────
// A escala do atendente em texto ("Ter a Sáb · 08:00–14:00"). A REGRA de estar
// no horário mora no banco (`carbo_atend_no_horario`, 20261238); aqui só se
// escreve. PURO — testado em src/test/atendimento/escalaAtendente.test.ts.
// ⚠️ IDÊNTICO em apps/admin e apps/atendimento: mudou um, copie o outro.
// ─────────────────────────────────────────────────────────────────────────────
export const DIAS_SEMANA: { dia: number; curto: string }[] = [
  { dia: 1, curto: "Seg" }, { dia: 2, curto: "Ter" }, { dia: 3, curto: "Qua" }, { dia: 4, curto: "Qui" },
  { dia: 5, curto: "Sex" }, { dia: 6, curto: "Sáb" }, { dia: 7, curto: "Dom" },
];

const curto = (d: number) => DIAS_SEMANA.find((x) => x.dia === d)?.curto ?? String(d);

/** "Seg a Sex", "Seg, Qua e Sex", "Todos os dias". Sequência de 3+ vira faixa. */
export function textoDias(dias: number[]): string {
  const ds = [...new Set(dias)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  if (ds.length === 7) return "Todos os dias";
  const blocos: string[] = [];
  let i = 0;
  while (i < ds.length) {
    let j = i;
    while (j + 1 < ds.length && ds[j + 1] === ds[j] + 1) j++;
    if (j - i >= 2) blocos.push(`${curto(ds[i])} a ${curto(ds[j])}`);
    else for (let k = i; k <= j; k++) blocos.push(curto(ds[k]));
    i = j + 1;
  }
  return blocos.length <= 1 ? (blocos[0] ?? "") : `${blocos.slice(0, -1).join(", ")} e ${blocos[blocos.length - 1]}`;
}

/** A escala inteira em texto; nula/sem dias = "Sem escala". */
export function textoEscala(e: { dias: number[] | null; hora_inicio?: string | null; hora_fim?: string | null } | null | undefined): string {
  if (!e || !e.dias || e.dias.length === 0) return "Sem escala";
  const dias = textoDias(e.dias);
  return e.hora_inicio && e.hora_fim ? `${dias} · ${e.hora_inicio}–${e.hora_fim}` : dias;
}
