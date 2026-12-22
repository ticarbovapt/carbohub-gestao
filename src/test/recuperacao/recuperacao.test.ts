import { describe, it, expect } from "vitest";
import {
  agrupar, agruparPadrao, baldesDoPeriodo, chaveDoBalde, pontos, rotuloDoBalde, somar, taxa, variacao,
  type DiaCarrinho,
} from "../../../apps/admin/src/lib/recuperacao";

const dia = (d: string, pessoas: number, recuperados: number): DiaCarrinho => ({
  dia: d, pessoas, carrinhos: pessoas, valor: pessoas * 100, com_telefone: pessoas, abordados: 0, mensagens: 0,
  responderam: 0, recuperados, recuperados_com_msg: 0, valor_recuperado: recuperados * 100, valor_recuperado_com_msg: 0,
});

describe("recuperação e recompra (tela)", () => {
  it("balde: o dia, o domingo da semana, o dia 1 do mês", () => {
    expect(chaveDoBalde("2026-12-22", "dia")).toBe("2026-12-22");
    expect(chaveDoBalde("2026-12-22", "semana")).toBe("2026-12-20");   // terça → domingo
    expect(chaveDoBalde("2026-12-20", "semana")).toBe("2026-12-20");
    expect(chaveDoBalde("2026-12-22", "mes")).toBe("2026-12-01");
    expect(rotuloDoBalde("2026-12-01", "mes")).toBe("dez/26");
    expect(rotuloDoBalde("2026-12-20", "semana")).toBe("20/12");
  });
  it("período inteiro aparece, inclusive dia sem nada", () => {
    expect(baldesDoPeriodo("2026-12-19", "2026-12-22", "dia")).toEqual(["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22"]);
    expect(baldesDoPeriodo("2026-11-28", "2026-12-02", "mes")).toEqual(["2026-11-01", "2026-12-01"]);
    const g = agrupar([dia("2026-12-20", 3, 1), dia("2026-12-22", 2, 2)], "2026-12-19", "2026-12-22", "dia", ["pessoas", "recuperados"]);
    expect(g.map((x) => x.pessoas)).toEqual([0, 3, 0, 2]);
  });
  it("semana e mês somam os dias; fora do período não entra", () => {
    const linhas = [dia("2026-12-14", 1, 0), dia("2026-12-19", 2, 1), dia("2026-12-20", 4, 2), dia("2027-01-05", 9, 9)];
    const s = agrupar(linhas, "2026-12-14", "2026-12-22", "semana", ["pessoas", "recuperados"]);
    expect(s.map((x) => [x.chave, x.pessoas, x.recuperados])).toEqual([["2026-12-13", 3, 1], ["2026-12-20", 4, 2]]);
    expect(somar(linhas.slice(0, 3), ["pessoas", "valor_recuperado"])).toEqual({ pessoas: 7, valor_recuperado: 300 });
  });
  it("taxa sem base é nula, nunca zero", () => {
    expect(taxa(2, 8)).toBe(25);
    expect(taxa(0, 0)).toBeNull();
    expect(pontos(25, 20)).toBe(5);
    expect(pontos(25, null)).toBeNull();
    expect(variacao(150, 100)).toBe(50);
    expect(variacao(10, 0)).toBeNull();
  });
  it("agrupamento padrão pelo tamanho do período", () => {
    expect(agruparPadrao("2026-12-01", "2026-12-22")).toBe("dia");
    expect(agruparPadrao("2026-09-01", "2026-12-22")).toBe("semana");
    expect(agruparPadrao("2026-01-01", "2026-12-22")).toBe("mes");
  });
});
