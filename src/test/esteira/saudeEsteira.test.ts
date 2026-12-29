import { describe, expect, it } from "vitest";
import {
  esperasAntigas, grupoDaEtapa, haQuanto, lerSaude, nivelDaTransp, nivelDoGrupo, nivelDoPago, nivelDosAvisos,
  nivelDosCards, nivelDosRobos, nomeDoAlarme, ordenarEtapas, pctFalha, resumirAvisos, resumirPago,
  type AvisoEtapa,
} from "../../../apps/admin/src/lib/saudeEsteira";

const AGORA = new Date("2026-12-29T20:00:00Z").getTime();
const ha = (min: number) => new Date(AGORA - min * 60_000).toISOString();
const av = (etapa: string, x: Partial<AvisoEtapa>): AvisoEtapa =>
  ({ etapa, total: 0, lido: 0, entregue: 0, enviado: 0, falhou: 0, esperando: 0, ignorado: 0, ...x });

// A medição de produção de 29/12/2026, resumida.
const REAL = [
  av("confirmado", { lido: 663, entregue: 222, enviado: 8, falhou: 3, esperando: 179 }),
  av("nf_emitida", { lido: 447, entregue: 150, enviado: 1, falhou: 2 }),
  av("etiqueta", { lido: 742, entregue: 294, enviado: 6, falhou: 7, esperando: 32 }),
  av("em_transito", { lido: 175, entregue: 68, enviado: 1, falhou: 1, esperando: 1, ignorado: 121 }),
  av("saiu_entrega", { ignorado: 332 }),
  av("entregue", { lido: 127, entregue: 46, falhou: 4, esperando: 7, ignorado: 15 }),
  av("recompra_frasco_d1", { lido: 183, entregue: 96, enviado: 1, falhou: 18, ignorado: 1 }),
  av("recompra_frasco_d7", { lido: 19, entregue: 14, enviado: 2, falhou: 18 }),
  av("carrinho_2", { ignorado: 1 }),
];

describe("saúde da Esteira", () => {
  it("lê o que o banco devolve e não inventa o que falta", () => {
    const s = lerSaude({ avisos: [{ etapa: "confirmado", total: "5", lido: 3 }], erros: { cards: "x" }, transportadora: null });
    expect(s.avisos[0]).toMatchObject({ etapa: "confirmado", total: 5, lido: 3, falhou: 0 });
    expect(s.transportadora).toBeNull();
    expect(s.cards).toBeNull();
    expect(s.erros.cards).toBe("x");
    expect(lerSaude(null).alarmes).toEqual([]);
    expect(lerSaude("lixo").leituras.esteira).toBeNull();
  });
  it("grupos e ordem das etapas", () => {
    expect(grupoDaEtapa("recompra_sache_d3")).toBe("recompra");
    expect(grupoDaEtapa("recompra")).toBe("recompra");
    expect(grupoDaEtapa("carrinho_1")).toBe("carrinho");
    expect(grupoDaEtapa("etiqueta")).toBe("pedido");
    expect(ordenarEtapas([av("entregue", {}), av("zzz", {}), av("confirmado", {})]).map((a) => a.etapa))
      .toEqual(["confirmado", "entregue", "zzz"]);
  });
  it("a medição real: pedido saudável, recompra dentro do normal da Meta", () => {
    const pedido = resumirAvisos(REAL.filter((a) => grupoDaEtapa(a.etapa) === "pedido"));
    expect(pedido.falhou).toBe(17);
    expect(pedido.taxa!).toBeLessThan(1);
    expect(nivelDoGrupo("pedido", pedido)).toBe("ok");
    const recompra = resumirAvisos(REAL.filter((a) => grupoDaEtapa(a.etapa) === "recompra"));
    expect(nivelDoGrupo("recompra", recompra)).toBe("ok");
    expect(pctFalha(pedido.taxa)).toBe("0,6%");
  });
  it("falha acima do limite acusa, e pouca base não julga", () => {
    expect(nivelDoGrupo("pedido", resumirAvisos([av("etiqueta", { lido: 90, falhou: 10 })]))).toBe("problema");
    expect(nivelDoGrupo("pedido", resumirAvisos([av("etiqueta", { lido: 97, falhou: 3 })]))).toBe("atencao");
    expect(nivelDoGrupo("recompra", resumirAvisos([av("recompra", { lido: 60, falhou: 40 })]))).toBe("problema");
    expect(nivelDoGrupo("pedido", resumirAvisos([av("etiqueta", { lido: 2, falhou: 3 })]))).toBe("ok");
    expect(nivelDoGrupo("carrinho", resumirAvisos([av("carrinho_2", { ignorado: 1 })]))).toBe("sem_dado");
    expect(pctFalha(null)).toBe("—");
    expect(pctFalha(12.4)).toBe("12%");
  });
  it("aviso esperando há mais de um dia, em quantidade, pede atenção", () => {
    const esp = [
      { etapa: "confirmado", motivo: "esperando: pedido", n: 179, desde: ha(6 * 1440) },
      { etapa: "entregue", motivo: "aguardando 180 min do template", n: 7, desde: ha(60) },
      { etapa: "etiqueta", motivo: "esperando: rastreio", n: 32, desde: ha(3 * 60) },
    ];
    expect(esperasAntigas(esp, AGORA).map((e) => e.etapa)).toEqual(["confirmado"]);
    expect(nivelDosAvisos(lerSaude({ avisos: REAL, esperando: esp }), AGORA)).toBe("atencao");
    expect(nivelDosAvisos(lerSaude({ avisos: REAL, esperando: [] }), AGORA)).toBe("ok");
    expect(nivelDosAvisos(lerSaude({ avisos: [], erros: { avisos: "falhou" } }), AGORA)).toBe("sem_dado");
  });
  it("robôs: alarme aberto ou fonte parada é problema; leitura velha também", () => {
    const base = { leituras: { esteira: ha(1), transportadora: ha(5), aviso_enviado: ha(10) } };
    expect(nivelDosRobos(lerSaude(base), 0, AGORA)).toBe("ok");
    expect(nivelDosRobos(lerSaude(base), 1, AGORA)).toBe("problema");
    expect(nivelDosRobos(lerSaude({ ...base, alarmes: [{ chave: "rastreio", desde: ha(40), motivo: "x" }] }), 0, AGORA)).toBe("problema");
    expect(nivelDosRobos(lerSaude({ leituras: { ...base.leituras, esteira: ha(30) } }), 0, AGORA)).toBe("problema");
    expect(nivelDosRobos(lerSaude({ leituras: { ...base.leituras, transportadora: ha(200) } }), 0, AGORA)).toBe("atencao");
    expect(nivelDosRobos(lerSaude({ erros: { leituras: "x" } }), 0, AGORA)).toBe("sem_dado");
    expect(nomeDoAlarme("bling2")).toBe("Conexão do Bling 2");
    expect(nomeDoAlarme("novo")).toBe("novo");
  });
  it("Pago: só conta como parado depois de 3 dias", () => {
    const pagos = [
      { minutos_parado: 30, total: 100 }, { minutos_parado: 72 * 60, total: 50 },
      { minutos_parado: 72 * 60 + 1, total: 107.8 }, { minutos_parado: 244 * 60, total: 59.9 },
    ];
    const r = resumirPago(pagos)!;
    expect(r).toMatchObject({ total: 4, parados: 2, maisAntigoMin: 244 * 60 });
    expect(r.valorParados).toBeCloseTo(167.7);
    expect(nivelDoPago(r)).toBe("atencao");
    expect(nivelDoPago(resumirPago([{ minutos_parado: 10, total: 1 }]))).toBe("ok");
    expect(nivelDoPago(resumirPago(undefined))).toBe("sem_dado");
    expect(nivelDoPago({ total: 30, parados: 20, valorParados: 0, maisAntigoMin: 0 })).toBe("problema");
  });
  it("transportadora e cards", () => {
    const s = lerSaude({ transportadora: { pendentes: 88, em_tratamento: 55, resolvidos: 68, novos_24h: 3, por_tipo: [], recentes: [] },
                         cards: { em_andamento: 2100, etiqueta_morta: 55, em_transito_30d: 413 } });
    expect(nivelDaTransp(s)).toBe("problema");
    expect(nivelDosCards(s)).toBe("atencao");
    expect(nivelDaTransp(lerSaude({ transportadora: { pendentes: 0 } }))).toBe("ok");
    expect(nivelDaTransp(lerSaude({}))).toBe("sem_dado");
    expect(nivelDosCards(lerSaude({ cards: { etiqueta_morta: 0 } }))).toBe("ok");
  });
  it("há quanto tempo", () => {
    expect(haQuanto(ha(0), AGORA)).toBe("agora");
    expect(haQuanto(ha(12), AGORA)).toBe("há 12 min");
    expect(haQuanto(ha(180), AGORA)).toBe("há 3 h");
    expect(haQuanto(ha(3 * 1440), AGORA)).toBe("há 3 dias");
    expect(haQuanto(null, AGORA)).toBe("—");
  });
});
