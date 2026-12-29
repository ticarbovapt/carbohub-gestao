// ─────────────────────────────────────────────────────────────────────────────
// Projeção · Faturamento do mês (22/12/2026) — regras PURAS
// (teste em `src/test/projecao/faturamento.test.ts`).
//
// O banco (`carbo_projecao_faturamento`, 20261294 + 20261342) devolve o
// faturamento por DIA e por CANAL, pelas NOTAS emitidas no período — a mesma
// regra do Finanças → NFs do mês (nota de venda que soma, pelo dia da emissão):
//   online     NF-e de pedido on-line + a venda paga do ML Full (a nota do
//              Full é emitida pelo Mercado Livre, não pelo Bling)
//   b2b        NF-e de pedido que não é on-line
//   carbovapt  NFS-e do Portal Nacional
// ⚠️ 29/12/2026: sem o ML Full a tela dizia R$ 242 mil de on-line e a Meta
//    Ecommerce, R$ 290 mil. `plataforma`/`pedidosPlataforma` dizem quanto do
//    canal veio de plataforma (sem nota no Bling); `notas` é só nota do Bling.
//    O VENDIDO do mês (`lerVendido`) é o número da Meta Ecommerce: faturado e
//    vendido não são iguais (pago que ainda não tem nota).
// Aqui as linhas viram: o total do mês até hoje, cada canal, o que entrou
// hoje, a comparação com o mês anterior ATÉ O MESMO DIA e a curva acumulada.
//
// ⚠️ A comparação é dia a dia do mês (dia 22 contra dia 22), nunca o mês
//    anterior inteiro contra o mês pela metade — isso daria sempre "caiu".
// ─────────────────────────────────────────────────────────────────────────────

export type CanalFat = "online" | "b2b" | "carbovapt";

/** Ordem e cores fixas: a cor é do CANAL, nunca da posição. As três são os
 *  tons do Dashboard Comercial (on-line azul, equipe verde, descarbonização
 *  ciano), no passo que separa bem sobre o fundo escuro da Projeção. */
export const CANAIS_FAT: { key: CanalFat; label: string; cor: string }[] = [
  { key: "online", label: "On-line", cor: "#3b82f6" },
  { key: "b2b", label: "B2B", cor: "#1fb055" },
  { key: "carbovapt", label: "CarboVAPT", cor: "#06a5c0" },
];

export interface LinhaFat {
  dia: string; canal: CanalFat; valor: number; notas: number;
  /** Quanto de `valor` veio de plataforma que fatura fora do Bling (ML Full), e em quantos pedidos. */
  plataforma: number; pedidosPlataforma: number;
}

/** O vendido on-line do período (a régua da Meta Ecommerce). Nulo = o banco não devolveu. */
export interface VendidoOnline { valor: number; pedidos: number }
export function lerVendido(x: unknown): VendidoOnline | null {
  if (!x || typeof x !== "object") return null;
  const v = Number((x as any).valor);
  if (!Number.isFinite(v)) return null;
  return { valor: v, pedidos: Number((x as any).pedidos) || 0 };
}

const EH_DIA = /^\d{4}-\d{2}-\d{2}$/;
const centavos = (v: number) => Math.round(v * 100) / 100;

export function normalizarLinhas(x: unknown): LinhaFat[] {
  const lista = Array.isArray(x) ? x : [];
  const out: LinhaFat[] = [];
  for (const l of lista as any[]) {
    const dia = String(l?.dia ?? "").slice(0, 10);
    const canal = l?.canal as CanalFat;
    if (!EH_DIA.test(dia) || !CANAIS_FAT.some((c) => c.key === canal)) continue;
    out.push({
      dia, canal, valor: Number(l?.valor) || 0, notas: Number(l?.notas) || 0,
      plataforma: Number(l?.valor_plataforma) || 0, pedidosPlataforma: Number(l?.pedidos_plataforma) || 0,
    });
  }
  return out;
}

/** O dia de HOJE em Brasília ("AAAA-MM-DD"), qualquer que seja o fuso da TV. */
export function hojeEmBrasilia(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

const dois = (n: number) => String(n).padStart(2, "0");
/** Último dia do mês (mes = 1..12), sem passar por fuso. */
const diasDoMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

export interface PeriodosFat {
  atual: { de: string; ate: string };
  anterior: { de: string; ate: string };
  dia: number;
  diasNoMes: number;
  diasNoAnterior: number;
  /** "dezembro de 2026" / "novembro" — em minúsculas, para compor frase. */
  nomeMes: string;
  nomeAnterior: string;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** O mês de `hoje` (do dia 1 até hoje) e o mês anterior INTEIRO. */
export function periodosDoMes(hoje: string): PeriodosFat {
  const [ano, mes, dia] = hoje.split("-").map(Number);
  const anoAnt = mes === 1 ? ano - 1 : ano;
  const mesAnt = mes === 1 ? 12 : mes - 1;
  const diasNoAnterior = diasDoMes(anoAnt, mesAnt);
  return {
    atual: { de: `${ano}-${dois(mes)}-01`, ate: hoje },
    anterior: { de: `${anoAnt}-${dois(mesAnt)}-01`, ate: `${anoAnt}-${dois(mesAnt)}-${dois(diasNoAnterior)}` },
    dia,
    diasNoMes: diasDoMes(ano, mes),
    diasNoAnterior,
    nomeMes: `${MESES[mes - 1]} de ${ano}`,
    nomeAnterior: MESES[mesAnt - 1],
  };
}

export interface CanalResumo {
  valor: number;
  notas: number;
  /** Do valor, quanto veio de plataforma (ML Full) e em quantos pedidos. */
  plataforma: number;
  pedidosPlataforma: number;
  /** % do total do mês; nulo quando o total é zero. */
  parte: number | null;
  hoje: number;
  /** O mesmo canal no mês anterior, até o mesmo dia. */
  antes: number;
  /** % contra o mês anterior até o mesmo dia; nulo quando lá era zero. */
  variacao: number | null;
}

export interface PontoCurva {
  dia: number;
  /** Acumulado do mês até o dia, por canal; nulo nos dias que ainda não chegaram. */
  online: number | null;
  b2b: number | null;
  carbovapt: number | null;
  atual: number | null;
  /** Acumulado do mês anterior; nulo depois do último dia dele. */
  anterior: number | null;
}

export interface ResumoFat {
  total: number;
  notas: number;
  hoje: number;
  canais: Record<CanalFat, CanalResumo>;
  anterior: { total: number; ateODia: number };
  variacao: number | null;
  curva: PontoCurva[];
}

const variacao = (agora: number, antes: number): number | null =>
  antes > 0 ? Math.round((agora / antes - 1) * 1000) / 10 : null;

export function resumirFaturamento(atual: LinhaFat[], anterior: LinhaFat[], hoje: string): ResumoFat {
  const p = periodosDoMes(hoje);
  const doMes = atual.filter((l) => l.dia >= p.atual.de && l.dia <= p.atual.ate);
  const doAnterior = anterior.filter((l) => l.dia >= p.anterior.de && l.dia <= p.anterior.ate);
  const diaDe = (l: LinhaFat) => Number(l.dia.slice(8, 10));

  const canais = {} as Record<CanalFat, CanalResumo>;
  let total = 0, notas = 0, hojeTotal = 0, antesTotal = 0;
  for (const c of CANAIS_FAT) {
    const meus = doMes.filter((l) => l.canal === c.key);
    const valor = centavos(meus.reduce((s, l) => s + l.valor, 0));
    const qtd = meus.reduce((s, l) => s + l.notas, 0);
    const plat = centavos(meus.reduce((s, l) => s + (l.plataforma || 0), 0));
    const pedPlat = meus.reduce((s, l) => s + (l.pedidosPlataforma || 0), 0);
    const doDia = centavos(meus.filter((l) => l.dia === hoje).reduce((s, l) => s + l.valor, 0));
    const antes = centavos(doAnterior.filter((l) => l.canal === c.key && diaDe(l) <= p.dia).reduce((s, l) => s + l.valor, 0));
    canais[c.key] = { valor, notas: qtd, plataforma: plat, pedidosPlataforma: pedPlat, parte: null, hoje: doDia, antes, variacao: variacao(valor, antes) };
    total += valor; notas += qtd; hojeTotal += doDia; antesTotal += antes;
  }
  total = centavos(total); hojeTotal = centavos(hojeTotal); antesTotal = centavos(antesTotal);
  for (const c of CANAIS_FAT) canais[c.key].parte = total > 0 ? Math.round((canais[c.key].valor / total) * 1000) / 10 : null;

  // a curva: um ponto por dia do mês (o mais longo dos dois), acumulando
  const porDia = (linhas: LinhaFat[]) => {
    const m = new Map<number, Record<CanalFat, number>>();
    for (const l of linhas) {
      const d = diaDe(l);
      const v = m.get(d) ?? { online: 0, b2b: 0, carbovapt: 0 };
      v[l.canal] += l.valor;
      m.set(d, v);
    }
    return m;
  };
  const mAtual = porDia(doMes), mAnt = porDia(doAnterior);
  const curva: PontoCurva[] = [];
  const ac = { online: 0, b2b: 0, carbovapt: 0 };
  let acAnt = 0;
  for (let d = 1; d <= Math.max(p.diasNoMes, p.diasNoAnterior); d++) {
    const a = mAtual.get(d), b = mAnt.get(d);
    if (a) for (const c of CANAIS_FAT) ac[c.key] += a[c.key];
    if (b) acAnt += b.online + b.b2b + b.carbovapt;
    const chegou = d <= p.dia && d <= p.diasNoMes;
    curva.push({
      dia: d,
      online: chegou ? centavos(ac.online) : null,
      b2b: chegou ? centavos(ac.b2b) : null,
      carbovapt: chegou ? centavos(ac.carbovapt) : null,
      atual: chegou ? centavos(ac.online + ac.b2b + ac.carbovapt) : null,
      anterior: d <= p.diasNoAnterior ? centavos(acAnt) : null,
    });
  }

  return {
    total, notas, hoje: hojeTotal, canais,
    anterior: { total: centavos(doAnterior.reduce((s, l) => s + l.valor, 0)), ateODia: antesTotal },
    variacao: variacao(total, antesTotal),
    curva,
  };
}
