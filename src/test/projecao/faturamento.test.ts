import { describe, it, expect } from "vitest";
import {
  CANAIS_FAT, hojeEmBrasilia, lerVendido, normalizarLinhas, periodosDoMes, resumirFaturamento, type LinhaFat,
} from "../../../apps/admin/src/lib/projecaoFaturamento";

const l = (dia: string, canal: LinhaFat["canal"], valor: number, notas = 1, plataforma = 0, pedidosPlataforma = 0): LinhaFat =>
  ({ dia, canal, valor, notas, plataforma, pedidosPlataforma });

describe("projeção · faturamento: os períodos", () => {
  it("o mês vai do dia 1 até hoje; o anterior vem inteiro", () => {
    const p = periodosDoMes("2026-12-22");
    expect(p.atual).toEqual({ de: "2026-12-01", ate: "2026-12-22" });
    expect(p.anterior).toEqual({ de: "2026-11-01", ate: "2026-11-30" });
    expect([p.dia, p.diasNoMes, p.diasNoAnterior]).toEqual([22, 31, 30]);
    expect([p.nomeMes, p.nomeAnterior]).toEqual(["dezembro de 2026", "novembro"]);
  });
  it("janeiro olha dezembro do ano anterior; março olha fevereiro (bissexto ou não)", () => {
    expect(periodosDoMes("2027-01-05").anterior).toEqual({ de: "2026-12-01", ate: "2026-12-31" });
    expect(periodosDoMes("2027-03-31").anterior).toEqual({ de: "2027-02-01", ate: "2027-02-28" });
    expect(periodosDoMes("2028-03-31").anterior.ate).toBe("2028-02-29");
  });
  it("o dia de hoje é o de Brasília, mesmo quando em UTC já virou", () => {
    // 22/12 às 23h de Brasília = 23/12 02h UTC
    expect(hojeEmBrasilia(new Date("2026-12-23T02:00:00Z"))).toBe("2026-12-22");
    expect(hojeEmBrasilia(new Date("2026-12-23T03:00:00Z"))).toBe("2026-12-23");
  });
});

describe("projeção · faturamento: a leitura do banco", () => {
  it("fica só com linha de dia e canal conhecidos", () => {
    const linhas = normalizarLinhas([
      { dia: "2026-12-03", canal: "b2b", valor: "1000.50", notas: 2 },
      { dia: "2026-12-03T00:00:00", canal: "online", valor: 10, notas: 1 },
      { dia: "2026-12-04", canal: "tiktok", valor: 5, notas: 1 },
      { dia: "ontem", canal: "b2b", valor: 5, notas: 1 },
      null,
    ]);
    expect(linhas).toEqual([l("2026-12-03", "b2b", 1000.5, 2), l("2026-12-03", "online", 10)]);
    expect(normalizarLinhas(undefined)).toEqual([]);
  });
});

describe("projeção · faturamento: o resumo", () => {
  const dez = [
    l("2026-12-03", "b2b", 1000), l("2026-12-10", "b2b", 2500),
    l("2026-12-11", "online", 150), l("2026-12-22", "online", 59.9),
    l("2026-12-11", "carbovapt", 700), l("2026-12-18", "carbovapt", 1400),
  ];
  const nov = [
    l("2026-11-08", "carbovapt", 2800), l("2026-11-10", "b2b", 5000),
    l("2026-11-22", "online", 400), l("2026-11-30", "online", 100),
  ];
  const r = resumirFaturamento(dez, nov, "2026-12-22");

  it("soma por canal e o total; as partes fecham em 100%", () => {
    expect(r.canais.b2b.valor).toBe(3500);
    expect(r.canais.online.valor).toBe(209.9);
    expect(r.canais.carbovapt.valor).toBe(2100);
    expect(r.total).toBe(5809.9);
    expect(r.notas).toBe(6);
    const partes = CANAIS_FAT.reduce((s, c) => s + (r.canais[c.key].parte ?? 0), 0);
    expect(Math.abs(partes - 100)).toBeLessThanOrEqual(0.2);
  });
  it("o que entrou hoje", () => {
    expect(r.hoje).toBe(59.9);
    expect(r.canais.online.hoje).toBe(59.9);
    expect(r.canais.b2b.hoje).toBe(0);
  });
  it("compara com o mês anterior ATÉ O MESMO DIA, não com ele inteiro", () => {
    // até 22/11: 2800 + 5000 + 400; os 100 do dia 30 ficam de fora
    expect(r.anterior.ateODia).toBe(8200);
    expect(r.anterior.total).toBe(8300);
    expect(r.canais.online.antes).toBe(400);
    expect(r.variacao).toBe(-29.1);
    expect(r.canais.b2b.variacao).toBe(-30);
    expect(r.canais.carbovapt.variacao).toBe(-25);
  });
  it("sem nada no mês anterior não inventa percentual", () => {
    const s = resumirFaturamento(dez, [], "2026-12-22");
    expect(s.variacao).toBeNull();
    expect(s.canais.b2b.variacao).toBeNull();
    expect(s.anterior.total).toBe(0);
  });
  it("mês sem nota: zero, e parte nula", () => {
    const s = resumirFaturamento([], nov, "2026-12-22");
    expect(s.total).toBe(0);
    expect(s.canais.b2b.parte).toBeNull();
    expect(s.variacao).toBe(-100);
  });
  it("ignora linha de fora do mês e de depois de hoje", () => {
    const s = resumirFaturamento([...dez, l("2026-12-23", "b2b", 999), l("2026-11-30", "b2b", 999)], nov, "2026-12-22");
    expect(s.total).toBe(5809.9);
  });
});

describe("projeção · faturamento: a curva acumulada", () => {
  const dez = [l("2026-12-03", "b2b", 1000), l("2026-12-11", "online", 150), l("2026-12-11", "carbovapt", 700)];
  const nov = [l("2026-11-10", "b2b", 5000), l("2026-11-30", "online", 100)];
  const r = resumirFaturamento(dez, nov, "2026-12-12");

  it("um ponto por dia do mês mais longo", () => {
    expect(r.curva).toHaveLength(31);
    expect(r.curva[0].dia).toBe(1);
  });
  it("acumula por canal e nunca desce", () => {
    expect(r.curva[1].atual).toBe(0);
    expect(r.curva[2]).toMatchObject({ b2b: 1000, online: 0, carbovapt: 0, atual: 1000 });
    expect(r.curva[10]).toMatchObject({ b2b: 1000, online: 150, carbovapt: 700, atual: 1850 });
    const vals = r.curva.filter((p) => p.atual != null).map((p) => p.atual as number);
    expect(vals.every((v, i) => i === 0 || v >= vals[i - 1])).toBe(true);
    expect(vals[vals.length - 1]).toBe(r.total);
  });
  it("o mês corrente para em hoje; o anterior para no último dia dele", () => {
    expect(r.curva[11].atual).toBe(1850); // dia 12 = hoje
    expect(r.curva[12].atual).toBeNull(); // dia 13 ainda não chegou
    expect(r.curva[29].anterior).toBe(5100); // dia 30 de novembro
    expect(r.curva[30].anterior).toBeNull(); // novembro não tem dia 31
  });
  it("mês de 30 dias depois de um de 31: a curva vai até 31 e o corrente para no 30", () => {
    const s = resumirFaturamento([l("2026-11-30", "b2b", 10)], [l("2026-10-31", "b2b", 7)], "2026-11-30");
    expect(s.curva).toHaveLength(31);
    expect(s.curva[29].atual).toBe(10);
    expect(s.curva[30].atual).toBeNull();
    expect(s.curva[30].anterior).toBe(7);
    // o dia 31 de outubro não entra no "até o mesmo dia" (dia 30)
    expect(s.anterior.ateODia).toBe(0);
  });
});

// 29/12/2026: sem o ML Full a Projeção dizia R$ 242 mil de on-line e a Meta
// Ecommerce, R$ 290 mil. A nota do Full é emitida pelo Mercado Livre.
describe("projeção · faturamento: o ML Full e o vendido", () => {
  it("lê do banco quanto do canal veio de plataforma", () => {
    const linhas = normalizarLinhas([
      { dia: "2026-12-02", canal: "online", valor: 225, notas: 2, valor_plataforma: 75, pedidos_plataforma: 2 },
      { dia: "2026-12-02", canal: "b2b", valor: 1000, notas: 1 },
    ]);
    expect(linhas[0]).toMatchObject({ valor: 225, notas: 2, plataforma: 75, pedidosPlataforma: 2 });
    expect(linhas[1]).toMatchObject({ plataforma: 0, pedidosPlataforma: 0 });
  });
  it("o on-line soma nota e plataforma; as notas continuam só as do Bling", () => {
    const r = resumirFaturamento([
      l("2026-12-02", "online", 225, 2, 75, 2), l("2026-12-10", "online", 105, 1, 5, 1),
      l("2026-12-02", "b2b", 1000, 1),
    ], [], "2026-12-29");
    expect(r.canais.online).toMatchObject({ valor: 330, notas: 3, plataforma: 80, pedidosPlataforma: 3 });
    expect(r.canais.b2b).toMatchObject({ plataforma: 0, pedidosPlataforma: 0 });
    expect(r.total).toBe(1330);
    expect(r.notas).toBe(4);
  });
  it("o vendido: nulo quando o banco não devolve, nunca zero inventado", () => {
    expect(lerVendido({ valor: "290197.4", pedidos: 2100 })).toEqual({ valor: 290197.4, pedidos: 2100 });
    expect(lerVendido(null)).toBeNull();
    expect(lerVendido({})).toBeNull();
    expect(lerVendido({ valor: 0, pedidos: 0 })).toEqual({ valor: 0, pedidos: 0 });
  });
});
