import { describe, it, expect } from "vitest";
import {
  lancamentoDoBling, corpoLancamento, errosDoLancamento, janelas, diaDe, lancamentosDaTransferencia,
} from "../../../supabase/functions/_shared/blingCaixas";

describe("Caixas e Bancos — lançamento do Bling", () => {
  it("lê a linha da lista (a forma do SDK)", () => {
    const l = lancamentoDoBling({
      id: "123456", debCred: "D", situacao: "R", valor: 5300, data: "2026-11-03",
      observacoes: "TRANSF. P/ CARBO SOLUÇÕES", descricao: "x",
      origem: { id: 9, tipo: "caixa" }, contato: { id: 7, nome: "JAMEF", cnpj: "00.000/0001-00" },
      contaFinanceira: { id: 55, descricao: "BRADESCO" },
    })!;
    expect(l).toMatchObject({
      bling_id: 123456, data: "2026-11-03", deb_cred: "D", valor: 5300, historico: "TRANSF. P/ CARBO SOLUÇÕES",
      conta_financeira_id: 55, conta_financeira: "BRADESCO", origem_tipo: "caixa", contato_nome: "JAMEF",
    });
  });

  it("o detalhe completa categoria, competência e transferência", () => {
    const l = lancamentoDoBling({ id: 1, debCred: "C", valor: 323.11, data: "2026-11-03" },
      { id: 1, debCred: "C", valor: 323.11, data: "2026-11-03", competencia: "2026-11-01",
        categoria: { id: 4, descricao: "Transferências de entrada" }, transferencia: "S" })!;
    expect(l.categoria).toBe("Transferências de entrada");
    expect(l.competencia).toBe("2026-11-01");
    expect(l.transferencia).toBe(true);
  });

  it("linha sem o essencial NÃO entra (não inventa saldo)", () => {
    expect(lancamentoDoBling({ id: 1, debCred: "X", valor: 1, data: "2026-11-03" })).toBeNull();
    expect(lancamentoDoBling({ id: 1, debCred: "C", valor: "abc", data: "2026-11-03" })).toBeNull();
    expect(lancamentoDoBling({ id: 1, debCred: "C", valor: 1, data: "0000-00-00" })).toBeNull();
    expect(lancamentoDoBling({ debCred: "C", valor: 1, data: "2026-11-03" })).toBeNull();
  });

  it("valor negativo é sempre saída (com D ou com C)", () => {
    expect(lancamentoDoBling({ id: 1, debCred: "C", valor: -10, data: "2026-11-03" })).toMatchObject({ deb_cred: "D", valor: 10 });
    expect(lancamentoDoBling({ id: 1, debCred: "D", valor: -10, data: "2026-11-03" })).toMatchObject({ deb_cred: "D", valor: 10 });
    expect(lancamentoDoBling({ id: 1, debCred: "D", valor: 10, data: "2026-11-03" })).toMatchObject({ deb_cred: "D", valor: 10 });
    expect(lancamentoDoBling({ id: 1, debCred: "C", valor: 10, data: "2026-11-03" })).toMatchObject({ deb_cred: "C", valor: 10 });
  });

  it("dia com hora", () => { expect(diaDe("2026-11-03 10:00:00")).toBe("2026-11-03"); });
});

describe("Caixas e Bancos — lançamento novo", () => {
  const ok = {
    data: "2026-12-14", competencia: "2026-12-14", valor: 12.5, tipo: "saida" as const,
    historico: "Tarifa", contaFinanceiraId: 55, categoriaId: null, contatoId: 7,
  };
  it("o corpo do POST", () => {
    expect(corpoLancamento(ok)).toEqual({
      data: "2026-12-14", competencia: "2026-12-14", valor: 12.5, debCred: "D", observacoes: "Tarifa",
      contaFinanceira: { id: 55 }, contato: { id: 7 },
    });
    expect(corpoLancamento({ ...ok, tipo: "entrada", categoriaId: 3 }).debCred).toBe("C");
  });
  it("o que falta", () => {
    expect(errosDoLancamento(ok, "2026-12-14")).toEqual([]);
    expect(errosDoLancamento({ ...ok, valor: 0, historico: " ", contaFinanceiraId: 0 }, "2026-12-14")).toHaveLength(3);
    expect(errosDoLancamento({ ...ok, data: "2026-12-15" }, "2026-12-14")).toEqual(["A data não pode ser futura."]);
  });
});

describe("janelas de leitura", () => {
  it("do fim para o começo, sem buraco nem sobreposição", () => {
    expect(janelas("2026-11-01", "2026-12-14", 31)).toEqual([["2026-11-14", "2026-12-14"], ["2026-11-01", "2026-11-13"]]);
    expect(janelas("2026-12-14", "2026-12-14", 31)).toEqual([["2026-12-14", "2026-12-14"]]);
  });
});

describe("Caixas e Bancos — transferência entre contas", () => {
  const base = { origemId: 10, destinoId: 20, origemNome: "BRADESCO", destinoNome: "CAIXA", valor: 100, data: "2026-12-10" };
  it("vira saída na origem e entrada no destino, mesmo valor", () => {
    const r = lancamentosDaTransferencia(base, "2026-12-14");
    expect(r.erros).toEqual([]);
    expect(corpoLancamento(r.saida!)).toMatchObject({ debCred: "D", valor: 100, contaFinanceira: { id: 10 }, observacoes: "Transferência para CAIXA" });
    expect(corpoLancamento(r.entrada!)).toMatchObject({ debCred: "C", valor: 100, contaFinanceira: { id: 20 }, observacoes: "Transferência de BRADESCO", data: "2026-12-10" });
  });
  it("float bancário empurra a entrada, nunca para o futuro", () => {
    expect(lancamentosDaTransferencia({ ...base, floatDias: 2 }, "2026-12-14").entrada!.data).toBe("2026-12-12");
    expect(lancamentosDaTransferencia({ ...base, floatDias: 5 }, "2026-12-14").erros[0]).toMatch(/futuro/);
  });
  it("recusa mesma conta, valor zero e data futura", () => {
    expect(lancamentosDaTransferencia({ ...base, destinoId: 10 }, "2026-12-14").erros).toContain("Origem e destino são a mesma conta.");
    expect(lancamentosDaTransferencia({ ...base, valor: 0 }, "2026-12-14").erros.length).toBe(1);
    expect(lancamentosDaTransferencia({ ...base, data: "2026-12-20" }, "2026-12-14").erros).toContain("A data não pode ser futura.");
  });
  it("entre matriz e filial o mesmo id não é a mesma conta", () => {
    const r = lancamentosDaTransferencia({ ...base, destinoId: 10, mesmaEmpresa: false,
      origemNome: "Matriz · BRADESCO", destinoNome: "Filial SP · BRADESCO" }, "2026-12-14");
    expect(r.erros).toEqual([]);
    expect(r.saida!.historico).toBe("Transferência para Filial SP · BRADESCO");
    expect(r.entrada!.historico).toBe("Transferência de Matriz · BRADESCO");
  });
  it("a observação acompanha os dois lados", () => {
    const r = lancamentosDaTransferencia({ ...base, historico: "aplicação" }, "2026-12-14");
    expect(r.saida!.historico).toBe("Transferência para CAIXA · aplicação");
    expect(r.entrada!.historico).toBe("Transferência de BRADESCO · aplicação");
  });
});
