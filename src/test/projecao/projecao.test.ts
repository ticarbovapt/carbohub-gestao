import { describe, it, expect } from "vitest";
import { POSVENDA_STAGES, ETAPA_ANTIGA } from "../../../packages/posvenda/src";
import {
  COLUNA_DA_ETAPA, COLUNAS_PROJECAO, FORA_DAS_COLUNAS, haQuanto, montarQuadro,
  proximaTela, quantosCabem, tempoDaUrl, type PedidoProjecao, TETO_DO_PODIO, escalaDoPodio, vezesAMeta,
} from "../../../apps/admin/src/lib/projecao";

const pedido = (id: string, etapa: string | null, total = 100, quando = "2026-12-18T12:00:00Z"): PedidoProjecao => ({
  id, order_number: `V${id}`, customer_name: `Cliente ${id}`, vendedor_name: "Ana Souza", total,
  fulfillment_stage: etapa, stage_changed_at: quando, updated_at: quando, created_at: quando,
  delivery_city: "Natal", delivery_state: "RN",
});

describe("projeção: rastreio resumido", () => {
  it("toda etapa do Rastreio tem destino (coluna ou contador)", () => {
    const colunas = new Set(COLUNAS_PROJECAO.map((c) => c.key));
    for (const etapa of [...POSVENDA_STAGES.map((s) => s.key), ...Object.keys(ETAPA_ANTIGA)]) {
      const fora = (FORA_DAS_COLUNAS as readonly string[]).includes(etapa);
      const destino = COLUNA_DA_ETAPA[etapa];
      expect(fora || !!destino, `etapa ${etapa} sem destino na projeção`).toBe(true);
      if (destino) expect(colunas.has(destino.coluna)).toBe(true);
    }
  });

  it("junta as etapas na coluna certa e diz a etapa de verdade", () => {
    const q = montarQuadro([
      pedido("1", "nova_venda"), pedido("2", "separacao_pendente"),
      pedido("3", "criar_op"), pedido("4", "separando"),
      pedido("5", "emitir_etiqueta"), pedido("6", "etiqueta_emitida"), pedido("7", "nf_finalizada"),
      pedido("8", "agendado"), pedido("9", "cancelado"), pedido("10", "entregue", 250),
    ]);
    expect(q.colunas.nova_venda.cards.map((c) => c.etiqueta)).toEqual([null, "Pedido recebido"]);
    expect(q.colunas.produzindo.cards.map((c) => [c.etiqueta, c.pede])).toEqual([
      ["Criar ordem de produção", true], ["Em separação", false],
    ]);
    expect(q.colunas.etiqueta.cards).toHaveLength(3);
    expect(q.colunas.etiqueta.cards.filter((c) => c.pede)).toHaveLength(2);
    expect(q.colunas.entregue.total).toBe(250);
    expect(q.agendados).toBe(1);
    expect(q.cancelados).toBe(1);
  });

  it("etapa desconhecida ou vazia aparece na primeira coluna, nunca some", () => {
    const q = montarQuadro([pedido("1", "etapa_nova"), pedido("2", null)]);
    expect(q.colunas.nova_venda.cards).toHaveLength(2);
    expect(q.colunas.nova_venda.cards[0].etiqueta).toBe("etapa_nova");
  });

  it("em andamento: o que espera há mais tempo primeiro; entregue: o mais recente", () => {
    const q = montarQuadro([
      pedido("a", "gerar_nf", 1, "2026-12-18T10:00:00Z"), pedido("b", "gerar_nf", 1, "2026-12-10T10:00:00Z"),
      pedido("c", "entregue", 1, "2026-12-10T10:00:00Z"), pedido("d", "entregue", 1, "2026-12-18T10:00:00Z"),
    ]);
    expect(q.colunas.gerar_nf.cards.map((c) => c.pedido.id)).toEqual(["b", "a"]);
    expect(q.colunas.entregue.cards.map((c) => c.pedido.id)).toEqual(["d", "c"]);
  });

  it("quantos cabem: sobra guarda a última vaga para o + N", () => {
    expect(quantosCabem(0, 62, 6, 10)).toBe(0);
    expect(quantosCabem(62 * 5 + 6 * 4, 62, 6, 5)).toBe(5);
    expect(quantosCabem(62 * 5 + 6 * 4, 62, 6, 9)).toBe(4);
    expect(quantosCabem(30, 62, 6, 3)).toBe(0);
  });

  it("há quanto tempo, curto", () => {
    const agora = Date.parse("2026-12-18T12:00:00Z");
    expect(haQuanto(agora - 2 * 60_000, agora)).toBe("agora");
    expect(haQuanto(agora - 40 * 60_000, agora)).toBe("há 40 min");
    expect(haQuanto(agora - 5 * 3_600_000, agora)).toBe("há 5 h");
    expect(haQuanto(agora - 3 * 86_400_000, agora)).toBe("há 3 d");
    expect(haQuanto(0, agora)).toBe("");
  });
});

describe("projeção: a troca de telas", () => {
  it("anda em círculo, nos dois sentidos", () => {
    expect(proximaTela("mapa")).toBe("faturamento");
    expect(proximaTela("faturamento")).toBe("metas");
    expect(proximaTela("metas")).toBe("rastreio");
    expect(proximaTela("rastreio")).toBe("atendimento");
    expect(proximaTela("atendimento")).toBe("mapa");
    expect(proximaTela("mapa", -1)).toBe("atendimento");
  });
  it("tempo da URL: 10 a 600 s, senão 60", () => {
    expect(tempoDaUrl("")).toBe(30);
    expect(tempoDaUrl("90")).toBe(90);
    expect(tempoDaUrl("5")).toBe(30);
    expect(tempoDaUrl("abc")).toBe(30);
    expect(tempoDaUrl("9999")).toBe(30);
  });
});

describe("projeção · metas: a escala do pódio", () => {
  it("altura linear pela % da meta; o líder é o topo enquanto não passa de 3×", () => {
    const e = escalaDoPodio([120, 240, 60]);
    expect(e.teto).toBe(240);
    expect(e.degraus.map((d) => d.fracao)).toEqual([0.5, 1, 0.25]);
    expect(e.degraus.every((d) => !d.estourou)).toBe(true);
    // a meta e o 2× cabem na escala
    expect(e.linhas).toEqual([{ vezes: 1, fracao: 100 / 240 }, { vezes: 2, fracao: 200 / 240 }]);
  });
  it("quem passa de 3× a meta bate no teto e é marcado; os outros seguem proporcionais", () => {
    const e = escalaDoPodio([124, 461, 150]);
    expect(e.teto).toBe(TETO_DO_PODIO);
    expect(e.degraus[1]).toEqual({ fracao: 1, estourou: true });
    expect(e.degraus[0].fracao).toBeCloseTo(124 / 300);
    expect(e.degraus[2].fracao).toBeCloseTo(0.5);
    expect(e.linhas.map((l) => l.vezes)).toEqual([1, 2, 3]);
    // o líder fica pelo menos 2× mais alto que o segundo
    expect(e.degraus[1].fracao / e.degraus[2].fracao).toBeGreaterThanOrEqual(2);
  });
  it("ninguém bateu a meta: sem linha da meta, e o líder é a altura inteira", () => {
    const e = escalaDoPodio([30, 45, 15]);
    expect(e.linhas).toEqual([]);
    expect(e.degraus.map((d) => d.fracao)).toEqual([30 / 45, 1, 15 / 45]);
  });
  it("sem venda ou valor inválido não quebra", () => {
    expect(escalaDoPodio([0, 0, 0])).toEqual({ teto: 0, degraus: [0, 0, 0].map(() => ({ fracao: 0, estourou: false })), linhas: [] });
    expect(escalaDoPodio([null, undefined, NaN, -5]).degraus.every((d) => d.fracao === 0)).toBe(true);
    expect(escalaDoPodio([]).degraus).toEqual([]);
  });
  it("\"vezes a meta\" só a partir de 1,5×", () => {
    expect(vezesAMeta(461)).toBe("4,6× a meta");
    expect(vezesAMeta(200)).toBe("2× a meta");
    expect(vezesAMeta(150)).toBe("1,5× a meta");
    expect(vezesAMeta(149)).toBeNull();
    expect(vezesAMeta(null)).toBeNull();
  });
});
