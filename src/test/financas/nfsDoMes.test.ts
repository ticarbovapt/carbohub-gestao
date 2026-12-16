import { describe, it, expect } from "vitest";
import { agruparPorPedido, casaBusca, normalizarNota, resumir } from "../../../apps/financas/src/lib/nfsDoMes";

const nota = (o: Record<string, unknown>) => normalizarNota({
  conta: 1, bling_id: 1, numero: "000500", data_emissao: "2026-12-03", valor: 100, papel: "venda", motivo: null,
  pedido_id: "p1", order_number: "V1", pedido_em: "2026-10-10T12:00:00Z", customer_name: "JVC", vendedor_name: "Rodrigo",
  pedido_total: 100, ...o,
});

describe("NFs do mês", () => {
  it("o pedido de outubro faturado em dezembro entra com a data da NOTA", () => {
    const [l] = agruparPorPedido([nota({})]);
    expect(l.faturadoEm).toBe("2026-12-03");
    expect(l.pedidoEm?.slice(0, 10)).toBe("2026-10-10");
  });

  it("bonificação aparece e não soma; o total é o valor da nota de venda", () => {
    const linhas = agruparPorPedido([
      nota({ bling_id: 1, valor: 1920, pedido_total: 1920 }),
      nota({ bling_id: 2, numero: "000501", valor: 96, papel: "bonificacao", motivo: "bonificacao" }),
    ]);
    expect(linhas).toHaveLength(1);
    expect(linhas[0].total).toBe(1920);
    expect(linhas[0].soma).toBe(1920);
    expect(linhas[0].bonificacoes).toHaveLength(1);
    const r = resumir(linhas);
    expect(r.faturamento).toBe(1920);
    expect(r.bonificacao).toBe(96);
    expect(r.pedidos).toBe(1);
  });

  it("pedido cancelado mostra a nota e não soma", () => {
    const [l] = agruparPorPedido([nota({ motivo: "cancelado" })]);
    expect(l.soma).toBe(0);
    expect(l.total).toBe(100);
    expect(l.motivo).toBe("cancelado");
    expect(resumir([l]).foraDaSoma).toBe(1);
  });

  it("nota sem pedido vira linha própria e não soma", () => {
    const linhas = agruparPorPedido([
      nota({ pedido_id: null, bling_id: 9, motivo: "sem_pedido", customer_name: null, contato_nome: "Fulano" }),
      nota({ pedido_id: null, bling_id: 10, motivo: "sem_pedido", customer_name: null, contato_nome: "Beltrano" }),
    ]);
    expect(linhas).toHaveLength(2);
    expect(linhas.map((l) => l.cliente).sort()).toEqual(["Beltrano", "Fulano"]);
    expect(resumir(linhas).faturamento).toBe(0);
  });

  it("só bonificação no período: linha sem total que soma, motivo bonificação", () => {
    const [l] = agruparPorPedido([nota({ papel: "bonificacao", motivo: "bonificacao", valor: 50 })]);
    expect(l.total).toBe(0);
    expect(l.motivo).toBe("bonificacao");
  });

  it("avisa quando o total do pedido difere do das notas", () => {
    const [l] = agruparPorPedido([nota({ valor: 72.89, pedido_total: 59.9 })]);
    expect(l.pedidoTotalDiferente).toBe(59.9);
    const [igual] = agruparPorPedido([nota({ valor: 100, pedido_total: 100 })]);
    expect(igual.pedidoTotalDiferente).toBeNull();
  });

  it("busca por cliente sem acento, pedido, nº da NF sem zeros e CNPJ", () => {
    const [l] = agruparPorPedido([nota({ customer_name: "José Comércio", contato_cnpj: "35.298.330/0001-90" })]);
    expect(casaBusca(l, "jose comercio")).toBe(true);
    expect(casaBusca(l, "V1")).toBe(true);
    expect(casaBusca(l, "500")).toBe(true);
    expect(casaBusca(l, "35298330")).toBe(true);
    expect(casaBusca(l, "outro")).toBe(false);
  });
});

import { daAba } from "../../../apps/financas/src/lib/nfsDoMes";

describe("NFs do mês · B2B × On-line", () => {
  it("separa por segmento; nota sem pedido fica no On-line; nunca nas duas", () => {
    const [b2b] = agruparPorPedido([nota({ segmento: "revenda" })]);
    const [online] = agruparPorPedido([nota({ pedido_id: "p2", segmento: "online" })]);
    const [solta] = agruparPorPedido([nota({ pedido_id: null, motivo: "sem_pedido" })]);
    expect([daAba(b2b, "b2b"), daAba(b2b, "online")]).toEqual([true, false]);
    expect([daAba(online, "b2b"), daAba(online, "online")]).toEqual([false, true]);
    expect([daAba(solta, "b2b"), daAba(solta, "online")]).toEqual([false, true]);
  });
});
