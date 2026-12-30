// Dias úteis para a previsão de entrega (30/12/2026).
//
// O prazo do Melhor Envio (`delivery_max`) é em dias ÚTEIS. Somado em dias
// corridos, a previsão saía adiantada: postado em 21/12 com prazo 8 dava 29/12,
// e o rastreio da transportadora dizia 31/12 (21/12 + 8 dias úteis).
// Só sábado e domingo ficam de fora: é a conta que reproduz a data da
// transportadora (ela contou 25/12).
// ⚠️ Espelho de `public.carbo_somar_dias_uteis` (20261349). Mudou um, mude o outro.

/** `dia` em AAAA-MM-DD (ou ISO: valem os 10 primeiros caracteres). */
export function somarDiasUteis(dia: string, n: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dia ?? ""));
  if (!m || !Number.isFinite(n) || n < 0) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (isNaN(d.getTime())) return null;
  let falta = Math.floor(n);
  while (falta > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const semana = d.getUTCDay();
    if (semana !== 0 && semana !== 6) falta--;
  }
  return d.toISOString().slice(0, 10);
}
