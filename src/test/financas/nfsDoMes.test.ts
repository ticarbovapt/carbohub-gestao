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

import { chaveDaNota, liquidoDaLinha, normalizarNfse, origemDaLinha, ROTULO_ORIGEM, rotuloNfse } from "../../../apps/financas/src/lib/nfsDoMes";

const nfse = (o: Record<string, unknown>) => normalizarNfse({
  origem: "espelho", no_espelho: true, nsu: 10, emissao_id: null, tem_xml_emissao: false,
  chave_acesso: "2".repeat(50), numero: "195", serie: "00002", dps_numero: "15",
  data_emissao: "2026-12-10", valor: 2800, valor_liquido: 2800,
  tomador_nome: "Transportes Aurora Ltda", tomador_doc: "11.111.111/0001-11", descricao: "SERVIÇO",
  motivo: null, pedido_id: "p1", order_number: "V2026120001", pedido_em: "2026-12-08T12:00:00Z",
  customer_name: "Transportes Aurora Ltda", customer_trade_name: null,
  vendedor_id: "v1", vendedor_name: "Bruno", pedido_total: 2800, ...o,
});

describe("NFs do mês · NFS-e do Portal Nacional (aba CarboVAPT)", () => {
  it("a NFS-e é nota de venda, com número e série (sem os zeros à esquerda)", () => {
    const n1 = nfse({});
    expect(n1.papel).toBe("venda");
    expect(n1.nfse?.nsu).toBe(10);
    expect(rotuloNfse(n1)).toBe("195 · série 2");
    expect(rotuloNfse(nfse({ serie: "70000" }))).toBe("195 · série 70000");
    expect(rotuloNfse(nfse({ serie: null, numero: null }))).toBe("—");
  });

  it("fica só na aba CarboVAPT, nunca em B2B nem On-line", () => {
    const [l] = agruparPorPedido([nfse({})]);
    expect([daAba(l, "b2b"), daAba(l, "online"), daAba(l, "carbovapt")]).toEqual([false, false, true]);
    const [solta] = agruparPorPedido([nfse({ pedido_id: null, order_number: null })]);
    expect([daAba(solta, "b2b"), daAba(solta, "online"), daAba(solta, "carbovapt")]).toEqual([false, false, true]);
    // E a NF-e continua fora da aba CarboVAPT.
    const [nf] = agruparPorPedido([nota({ segmento: "revenda" })]);
    expect(daAba(nf, "carbovapt")).toBe(false);
  });

  it("NFS-e sem pedido no sistema soma, e aparece separada do que está no sistema", () => {
    const linhas = agruparPorPedido([
      nfse({}),
      nfse({ pedido_id: null, order_number: null, chave_acesso: "3".repeat(50), numero: "196", valor: 500, valor_liquido: 500 }),
      nfse({ pedido_id: null, order_number: null, chave_acesso: "4".repeat(50), numero: "197", valor: 300, valor_liquido: 300 }),
    ]);
    expect(linhas).toHaveLength(3);
    const r = resumir(linhas);
    expect(r.faturamento).toBe(3600);
    expect(r.notasVenda).toBe(3);
    expect(r.porFora).toBe(800);
    expect(r.notasPorFora).toBe(2);
    expect(r.noSistema).toBe(2800);
    expect(r.notasNoSistema).toBe(1);
    expect(r.noSistema + r.porFora).toBe(r.faturamento);
    expect(r.foraDaSoma).toBe(0);
    expect(linhas.map(origemDaLinha).sort()).toEqual(["fora", "fora", "sistema"]);
  });

  it("as duas origens fecham com o faturamento, e o que não soma fica fora das duas", () => {
    const linhas = agruparPorPedido([
      nfse({}),
      nfse({ pedido_id: "p9", order_number: "V2026120099", chave_acesso: "7".repeat(50), valor: 1400, motivo: "cancelado" }),
      nfse({ pedido_id: null, order_number: null, chave_acesso: "8".repeat(50), valor: 700.1 }),
      nfse({ pedido_id: null, order_number: null, chave_acesso: "9".repeat(50), valor: 0.2 }),
    ]);
    const r = resumir(linhas);
    expect(r.noSistema).toBe(2800);
    expect(r.notasNoSistema).toBe(1);
    expect(r.porFora).toBe(700.3);
    expect(r.notasPorFora).toBe(2);
    expect(Math.round((r.noSistema + r.porFora) * 100)).toBe(Math.round(r.faturamento * 100));
    expect(r.foraDaSoma).toBe(1);
    // Nota do emissor do portal que cita o pedido está NO SISTEMA: decide o pedido, não a série.
    const [citada] = agruparPorPedido([nfse({ serie: "70000" })]);
    expect(origemDaLinha(citada)).toBe("sistema");
    expect(ROTULO_ORIGEM.fora).toBe("Por fora do sistema");
  });

  it("pedido cancelado com NFS-e válida não soma", () => {
    const [l] = agruparPorPedido([nfse({ motivo: "cancelado" })]);
    expect(l.soma).toBe(0);
    expect(l.motivo).toBe("cancelado");
    expect(resumir([l]).foraDaSoma).toBe(1);
  });

  it("duas NFS-e sem pedido não se juntam na mesma linha", () => {
    const a = nfse({ pedido_id: null, chave_acesso: "5".repeat(50) });
    const b = nfse({ pedido_id: null, chave_acesso: "6".repeat(50) });
    expect(chaveDaNota(a)).not.toBe(chaveDaNota(b));
    expect(agruparPorPedido([a, b])).toHaveLength(2);
    // Recém-emitida pelo sistema, ainda sem chave lida do portal: a emissão identifica.
    const c = nfse({ pedido_id: null, chave_acesso: null, nsu: null, emissao_id: "e1", no_espelho: false });
    expect(chaveDaNota(c)).toBe("nfse:e1");
    expect(c.nfse?.noEspelho).toBe(false);
  });

  it("mostra o líquido só quando há retenção", () => {
    const [igual] = agruparPorPedido([nfse({})]);
    expect(liquidoDaLinha(igual)).toBeNull();
    const [retida] = agruparPorPedido([nfse({ valor_liquido: 2660 })]);
    expect(liquidoDaLinha(retida)).toBe(2660);
    const [semDado] = agruparPorPedido([nfse({ valor_liquido: null })]);
    expect(liquidoDaLinha(semDado)).toBeNull();
    // NF-e do Bling não tem líquido.
    const [nf] = agruparPorPedido([nota({})]);
    expect(liquidoDaLinha(nf)).toBeNull();
  });

  it("busca por tomador, número da NFS-e e CNPJ", () => {
    const [l] = agruparPorPedido([nfse({})]);
    expect(casaBusca(l, "aurora")).toBe(true);
    expect(casaBusca(l, "195")).toBe(true);
    expect(casaBusca(l, "11111111000111")).toBe(true);
    expect(casaBusca(l, "V2026120001")).toBe(true);
  });
});
