// Planilha do Contas a pagar e a receber (apps/financas/src/lib/planilhaContas.ts).
import { describe, expect, it } from "vitest";
import {
  PlanilhaGrandeDemais, TETO_DA_PLANILHA, csv, diaBR, lerTodasAsPaginas, nomeDoArquivo, situacaoFilial,
  tabelaFilial, tabelaPagarMatriz, tabelaReceberMatriz,
} from "../../../apps/financas/src/lib/planilhaContas";

const HOJE = "2026-12-21";
const BANCOS = new Map([["77", "Bradesco"]]);

describe("ler todas as páginas", () => {
  const fonte = (n: number) => {
    const pedidos: number[] = [];
    const buscar = async (page: number, pageSize: number) => {
      pedidos.push(page);
      const de = page * pageSize;
      return { rows: Array.from({ length: Math.max(0, Math.min(pageSize, n - de)) }, (_, i) => de + i), count: n };
    };
    return { buscar, pedidos };
  };
  it("lê além da primeira página, sem repetir nem pular", async () => {
    const f = fonte(2350);
    const tudo = await lerTodasAsPaginas(f.buscar);
    expect(tudo).toHaveLength(2350);
    expect(new Set(tudo).size).toBe(2350);
    expect(f.pedidos).toEqual([0, 1, 2]);
  });
  it("uma página só quando cabe", async () => {
    const f = fonte(37);
    expect(await lerTodasAsPaginas(f.buscar)).toHaveLength(37);
    expect(f.pedidos).toEqual([0]);
  });
  it("múltiplo exato da página não pede página a mais", async () => {
    const f = fonte(2000);
    expect(await lerTodasAsPaginas(f.buscar)).toHaveLength(2000);
    expect(f.pedidos).toEqual([0, 1]);
  });
  it("vazio devolve vazio", async () => {
    expect(await lerTodasAsPaginas(fonte(0).buscar)).toEqual([]);
  });
  it("recusa filtro largo demais já na primeira página", async () => {
    const f = fonte(TETO_DA_PLANILHA + 1);
    await expect(lerTodasAsPaginas(f.buscar)).rejects.toBeInstanceOf(PlanilhaGrandeDemais);
    expect(f.pedidos).toEqual([0]);
  });
  it("erro da consulta sobe", async () => {
    await expect(lerTodasAsPaginas(async () => { throw new Error("falhou"); })).rejects.toThrow("falhou");
  });
});

describe("datas", () => {
  it("data pura não muda de dia", () => {
    expect(diaBR("2026-12-01")).toBe("01/12/2026");
  });
  it("instante sai no dia de Brasília", () => {
    expect(diaBR("2026-12-02T01:30:00Z")).toBe("01/12/2026");
    expect(diaBR("2026-12-01T15:00:00Z")).toBe("01/12/2026");
  });
  it("sem data fica vazio", () => {
    expect(diaBR(null)).toBe("");
    expect(diaBR("")).toBe("");
  });
});

describe("contas a pagar da matriz", () => {
  const base = { id: "1", invoice_id: null, purchase_order_id: "", service_order_id: null, paid_by: null,
    payment_proof_url: null, notes: null, created_at: "", updated_at: "", bling_numero: "123" };
  const t = tabelaPagarMatriz([
    { ...base, supplier_name: "Fornecedor A", amount: 1234.5, due_date: "2026-12-10", paid_at: null, status: "programado", source: "bling", portador_id: 77 } as never,
    { ...base, supplier_name: "Fornecedor B", amount: 10, due_date: "2026-12-30", paid_at: null, status: "atrasado", source: "interno" } as never,
    { ...base, supplier_name: "Fornecedor C", amount: 99.9, due_date: "2026-12-05", paid_at: "2026-12-04T15:00:00Z", status: "pago", source: "bling", portador_id: 5 } as never,
    { ...base, supplier_name: "Fornecedor D", amount: 1, due_date: "2026-12-01", paid_at: null, status: "cancelado", source: "bling" } as never,
  ], BANCOS, HOJE);
  it("vencido é em aberto com vencimento antes de hoje, nunca o status gravado", () => {
    expect(t.linhas[0][5]).toBe("Vencido");     // gravado "programado", venceu
    expect(t.linhas[1][5]).toBe("Em aberto");   // gravado "atrasado", vence dia 30
    expect(t.linhas[2][5]).toBe("Pago");
    expect(t.linhas[3][5]).toBe("Cancelado");
  });
  it("valor com vírgula, banco pelo nome e o desconhecido pelo id", () => {
    expect(t.linhas[0][4]).toBe("1234,50");
    expect(t.linhas[0][7]).toBe("Bradesco");
    expect(t.linhas[1][7]).toBe("");
    expect(t.linhas[2][7]).toBe("Conta 5");
    expect(t.linhas[2][6]).toBe("04/12/2026");
    expect(t.linhas[0][2]).toBe("Bling");
    expect(t.linhas[1][2]).toBe("Sistema");
  });
  it("toda linha tem o tamanho do cabeçalho", () => {
    for (const l of t.linhas) expect(l).toHaveLength(t.cabecalho.length);
  });
});

describe("contas a receber da matriz", () => {
  const t = tabelaReceberMatriz([
    { id: "1", source: "nf", bling_numero: null, customer_name: "Cliente; Ltda", order_id: null, amount: 500, currency: "BRL",
      due_date: "2026-12-25", status: "programado", received_at: null, notes: null, created_at: "", updated_at: "",
      parcela: 2, parcelas_total: 3, nf_numero: "000767", documento: "12345678000199", order_number: "V2026120048" },
    { id: "2", source: "bling", bling_numero: "88", customer_name: "Outro", order_id: null, amount: 39.9, currency: "BRL",
      due_date: "2026-12-10", status: "recebido", received_at: "2026-12-11T12:00:00-03:00", notes: "obs", created_at: "", updated_at: "",
      valor_recebido: 28.26 },
  ], BANCOS, HOJE);
  it("leva parcela, pedido, NF e o valor recebido", () => {
    expect(t.linhas[0].slice(1, 7)).toEqual(["12345678000199", "", "V2026120048", "000767", "2/3", "NF"]);
    expect(t.linhas[0][9]).toBe("Em aberto");
    expect(t.linhas[1][9]).toBe("Recebido");
    expect(t.linhas[1][10]).toBe("11/12/2026");
    expect(t.linhas[1][11]).toBe("28,26");
    expect(t.linhas[0][11]).toBe("");            // sem valor recebido: vazio, nunca zero
  });
  it("o CSV protege o ponto e vírgula do nome", () => {
    const texto = csv(t);
    expect(texto.charCodeAt(0)).toBe(0xfeff);
    expect(texto).toContain('"Cliente; Ltda"');
    expect(texto.split("\r\n")).toHaveLength(3);
  });
});

describe("filial", () => {
  const c = (x: Record<string, unknown>) => ({ id: "1", bling_id: 1, numero: "10", nome: "Nome", valor: 100, saldo: null,
    vencimento: "2026-12-30", data_emissao: "2026-12-01", data_pagamento: null, situacao: "1", historico: null,
    cb_baixa_em: null, cb_baixa_por_nome: null, cb_baixa_bordero: null, cb_baixa_erro: null, cb_criado_nome: null,
    baixa_ajustes: null, portador_id: null, ...x }) as never;
  it("situação como a lista escreve", () => {
    expect(situacaoFilial({ situacao: "1", vencimento: "2026-12-30" }, "pagar", HOJE)).toBe("Em aberto");
    expect(situacaoFilial({ situacao: "1", vencimento: "2026-12-01" }, "pagar", HOJE)).toBe("Vencido");
    expect(situacaoFilial({ situacao: "3", vencimento: "2026-12-30" }, "receber", HOJE)).toBe("Parcial");
    expect(situacaoFilial({ situacao: "2", vencimento: "2026-12-01" }, "receber", HOJE)).toBe("Recebido");
    expect(situacaoFilial({ situacao: "2", vencimento: "2026-12-01" }, "pagar", HOJE)).toBe("Pago");
    expect(situacaoFilial({ situacao: "excluido", vencimento: null }, "pagar", HOJE)).toBe("Excluído no Bling");
    expect(situacaoFilial({ situacao: "9", vencimento: null }, "pagar", HOJE)).toBe("9");
  });
  it("cabeçalho muda com o lado; saldo só no parcial", () => {
    const r = tabelaFilial([c({ situacao: "3", saldo: 40, portador_id: 77 }), c({ saldo: 100 })], "receber", BANCOS, HOJE);
    expect(r.cabecalho[0]).toBe("Cliente");
    expect(r.cabecalho[7]).toBe("Recebido em");
    expect(r.linhas[0][5]).toBe("40,00");
    expect(r.linhas[1][5]).toBe("");
    expect(r.linhas[0][8]).toBe("Bradesco");
    expect(tabelaFilial([], "pagar", BANCOS, HOJE).cabecalho[0]).toBe("Fornecedor");
  });
});

describe("nome do arquivo", () => {
  const a = { tipo: "pagar" as const, empresa: "matriz" as const, hoje: HOJE };
  it("diz o recorte", () => {
    expect(nomeDoArquivo({ ...a, mes: "2026-12" })).toBe("contas-a-pagar-matriz-2026-12.csv");
    expect(nomeDoArquivo({ ...a, de: "2026-12-01", ate: "2026-12-07" })).toBe("contas-a-pagar-matriz-2026-12-01-a-2026-12-07.csv");
    expect(nomeDoArquivo({ ...a, de: "2026-12-01" })).toBe("contas-a-pagar-matriz-2026-12-01-a-hoje.csv");
    expect(nomeDoArquivo({ ...a, situacao: "fila" })).toBe("contas-a-pagar-matriz-fila-2026-12-21.csv");
    expect(nomeDoArquivo({ tipo: "receber", empresa: "filial", hoje: HOJE, busca: "João & Cia" })).toBe("contas-a-receber-filial-busca-joao-cia.csv");
  });
  it("a busca manda no nome, como manda na lista", () => {
    expect(nomeDoArquivo({ ...a, mes: "2026-12", busca: "posto" })).toBe("contas-a-pagar-matriz-busca-posto.csv");
  });
});
