import { describe, expect, it } from "vitest";
import {
  alertaDoProblema, contarPendentes, mapaDeProblemas, pesoDoProblema, porqueDoProblema,
  problemaPendente, rotuloDoProblema, type ProblemaTransp,
} from "../../../apps/admin/src/lib/problemaTransp";

const p = (x: Partial<ProblemaTransp>): ProblemaTransp => ({
  bling_id: 1, problema: "avaria", titulo: "Seu pacote foi avariado", em: "2026-12-23T15:00:00Z",
  situacao: "entregue", ultimo_titulo: null, ultimo_em: null, lido_em: null,
  estado: "pendente", porque: null, ...x,
});

describe("problema da transportadora na Esteira", () => {
  it("nomes", () => {
    expect(rotuloDoProblema("avaria")).toBe("Avaria");
    expect(rotuloDoProblema("devolucao")).toBe("Devolução ao remetente");
    expect(rotuloDoProblema("coisa_nova")).toBe("Problema na transportadora");
    expect(rotuloDoProblema(null)).toBe("Problema na transportadora");
  });
  it("pendente é erro e diz o dia (Brasília)", () => {
    const a = alertaDoProblema(p({}))!;
    expect(a.nivel).toBe("erro");
    expect(a.texto).toBe("avaria · 23/12");
    expect(a.dica).toContain("Seu pacote foi avariado");
    // 01:00 UTC do dia 24 ainda é dia 23 em Brasília
    expect(alertaDoProblema(p({ em: "2026-12-24T01:00:00Z" }))!.texto).toBe("avaria · 23/12");
    expect(alertaDoProblema(p({ em: null }))!.texto).toBe("avaria");
  });
  it("em tratamento é aviso e diz com quem está", () => {
    const a = alertaDoProblema(p({ estado: "em_tratamento", porque: "caso_aberto" }))!;
    expect(a.nivel).toBe("aviso");
    expect(a.texto).toBe("avaria · caso aberto no Pós-venda");
    expect(alertaDoProblema(p({ estado: "em_tratamento", porque: "reenvio", problema: "extravio" }))!.texto)
      .toBe("extravio · reenvio no quadro");
    expect(alertaDoProblema(p({ estado: "em_tratamento", porque: null }))!.texto).toBe("avaria · em tratamento");
  });
  it("resolvido não é alerta", () => {
    expect(alertaDoProblema(p({ estado: "resolvido", porque: "reembolsado" }))).toBeNull();
    expect(alertaDoProblema(null)).toBeNull();
    expect(problemaPendente(p({ estado: "resolvido" }))).toBe(false);
    expect(problemaPendente(p({ estado: "em_tratamento" }))).toBe(false);
    expect(problemaPendente(p({}))).toBe(true);
    expect(problemaPendente(undefined)).toBe(false);
  });
  it("o que o banco devolve vira mapa; lixo fica de fora", () => {
    const m = mapaDeProblemas([
      { bling_id: 10, problema: "avaria", estado: "pendente", em: "2026-12-23T15:00:00Z" },
      { bling_id: "11", problema: "extravio", estado: "em_tratamento", porque: "reenvio" },
      { bling_id: 12, problema: "devolucao", estado: "qualquer" },
      { bling_id: null, problema: "avaria" },
      { bling_id: 13, problema: "" },
    ]);
    expect([...m.keys()]).toEqual([10, 11, 12]);
    expect(m.get(11)!.estado).toBe("em_tratamento");
    expect(m.get(12)!.estado).toBe("pendente");
    expect(mapaDeProblemas(null).size).toBe(0);
    expect(mapaDeProblemas({}).size).toBe(0);
  });
  it("conta só os pendentes, do mais grave para o menos", () => {
    const c = contarPendentes([
      p({ problema: "devolucao" }), p({ problema: "avaria" }), p({ problema: "avaria" }),
      p({ problema: "extravio", estado: "em_tratamento" }), p({ problema: "outro" }),
    ]);
    expect(c).toEqual([{ problema: "avaria", n: 2 }, { problema: "devolucao", n: 1 }, { problema: "outro", n: 1 }]);
    expect(pesoDoProblema("avaria")).toBeLessThan(pesoDoProblema("devolucao"));
    expect(pesoDoProblema("desconhecido")).toBeGreaterThan(pesoDoProblema("outro"));
  });
  it("por que", () => {
    expect(porqueDoProblema("aguardando_transportadora")).toBe("aguardando a transportadora");
    expect(porqueDoProblema("x")).toBeNull();
    expect(porqueDoProblema(null)).toBeNull();
  });
});
