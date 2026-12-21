// Regras PURAS da "Produção do dia" (Admin → Atendimento → Ao vivo).
// Teste: src/test/atendimento/producao.test.ts
import type { Producao, ProducaoPessoa } from "@/hooks/useProducaoAtendimento";

/** Minutos → "<1 min" · "12 min" · "1h56". Nulo = não há medida ("—"). */
export function fmtMinutos(m: number | null | undefined): string {
  if (m == null || !Number.isFinite(m)) return "—";
  if (m < 1) return "<1 min";
  const t = Math.round(m);
  if (t < 60) return `${t} min`;
  return `${Math.floor(t / 60)}h${String(t % 60).padStart(2, "0")}`;
}

/** Mensagens por conversa, com uma casa. Sem conversa não há razão. */
export function porConversa(p: Pick<ProducaoPessoa, "mensagens" | "conversas">): number | null {
  return p.conversas > 0 ? Math.round((p.mensagens / p.conversas) * 10) / 10 : null;
}

export interface ForaDaCelula { mensagens: number; rotulo: string | null }

/**
 * Quanto do que a pessoa enviou foi em número que NÃO é da célula. Com um
 * número só, devolve o rótulo dele ("31 no CarboZé"); com mais de um, nulo
 * ("31 fora da célula"). Número que a lista não traz conta como fora.
 */
export function foraDaCelula(p: ProducaoPessoa, d: Pick<Producao, "numeros">): ForaDaCelula {
  const daCelula = new Set(d.numeros.filter((n) => n.celula).map((n) => n.id));
  const fora = p.por_numero.filter((x) => x.mensagens > 0 && !daCelula.has(x.numero_id));
  const mensagens = fora.reduce((s, x) => s + x.mensagens, 0);
  const rotulo = fora.length === 1 ? d.numeros.find((n) => n.id === fora[0].numero_id)?.rotulo ?? null : null;
  return { mensagens, rotulo };
}

/** As horas que a faixa de atividade desenha: o horário de atendimento, alargado até onde houve envio. */
export function horasDaFaixa(pessoas: ProducaoPessoa[], horaInicio: string, horaFim: string): number[] {
  const h = (s: string, reserva: number) => { const n = parseInt(s.slice(0, 2), 10); return Number.isFinite(n) ? n : reserva; };
  let de = h(horaInicio, 8);
  let ate = Math.max(de, h(horaFim, 18) - 1);
  for (const p of pessoas) {
    for (const [k, v] of Object.entries(p.por_hora)) {
      const n = Number(k);
      if (!v || !Number.isInteger(n) || n < 0 || n > 23) continue;
      if (n < de) de = n;
      if (n > ate) ate = n;
    }
  }
  return Array.from({ length: ate - de + 1 }, (_, i) => de + i);
}

export interface TotalProducao { respondidas: number; mensagens: number; falharam: number; resolvidas: number; mkt: number }

/** Soma do que SE PODE somar. Conversas e tempo ficam de fora: o mesmo cliente pode ter sido atendido por dois. */
export function totalDaProducao(pessoas: ProducaoPessoa[]): TotalProducao {
  return pessoas.reduce<TotalProducao>((t, p) => ({
    respondidas: t.respondidas + p.respondidas,
    mensagens: t.mensagens + p.mensagens,
    falharam: t.falharam + p.falharam,
    resolvidas: t.resolvidas + p.resolvidas,
    mkt: t.mkt + p.mkt_ml + p.mkt_shopee,
  }), { respondidas: 0, mensagens: 0, falharam: 0, resolvidas: 0, mkt: 0 });
}

/** Quem não fez nada no dia e não é da equipe não aparece; membro ativo aparece com zero. */
export function linhasDaProducao(pessoas: ProducaoPessoa[]): ProducaoPessoa[] {
  return pessoas.filter((p) => p.na_equipe || p.mensagens > 0 || p.respondidas > 0 || p.resolvidas > 0 || p.mkt_ml + p.mkt_shopee > 0);
}
