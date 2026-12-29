import { describe, expect, it } from "vitest";
import {
  alertasDoJulgamento, contarPorMotivo, mapaDeJulgamentos, motivoDaFila, naFila, pesoDoMotivo,
  problemaPedeAlguem, textoDoProblema, type JulgamentoDoPedido,
} from "../../../apps/admin/src/lib/atencaoEsteira";

const AGORA = new Date("2026-12-29T20:00:00Z").getTime();
const j = (x: Partial<JulgamentoDoPedido>): JulgamentoDoPedido => ({
  bling_id: 1, problema: null, atencao: null, aguardando: null, desde: null, previsao: null, dias_uteis: null,
  transp_em: null, transp_titulo: null, transp_problema: null, trato: null, caso: null,
  reclamou: false, antiga: false, respondida: false, cliente: null, pedido: null, canal: null, etapa: null, ...x,
});

describe("julgamento do Pós-venda na Esteira", () => {
  it("lê a lista do banco; linha sem pedido fica de fora", () => {
    const m = mapaDeJulgamentos([
      { bling_id: 10, problema: "parado", atencao: "agir", dias_uteis: null, reclamou: true },
      { bling_id: "11", atencao: "qualquer", aguardando: "reenvio", dias_uteis: "8" },
      { bling_id: null, atencao: "agir" }, { atencao: "agir" },
    ]);
    expect([...m.keys()]).toEqual([10, 11]);
    expect(m.get(10)).toMatchObject({ problema: "parado", atencao: "agir", reclamou: true, dias_uteis: null });
    expect(m.get(11)).toMatchObject({ atencao: null, aguardando: "reenvio", dias_uteis: 8 });
    expect(mapaDeJulgamentos(null).size).toBe(0);
  });
  it("na fila = pede atenção, menos a reclamação antiga sem problema de entrega", () => {
    expect(naFila(j({ atencao: "agir", problema: "parado" }))).toBe(true);
    expect(naFila(j({ atencao: "responder", reclamou: true }))).toBe(true);
    expect(naFila(j({ atencao: "agir", reclamou: true, antiga: true }))).toBe(false);
    expect(naFila(j({ atencao: "agir", reclamou: true, antiga: true, problema: "parado" }))).toBe(true);
    expect(naFila(j({ aguardando: "transportadora", problema: "parado" }))).toBe(false);
    expect(naFila(j({}))).toBe(false);
    expect(naFila(undefined)).toBe(false);
  });
  it("o problema só pede alguém sem caso aberto, sem tratativa final e sem espera", () => {
    expect(problemaPedeAlguem(j({ problema: "parado" }))).toBe(true);
    expect(problemaPedeAlguem(j({ problema: "parado", caso: "aberto" }))).toBe(false);
    expect(problemaPedeAlguem(j({ problema: "parado", trato: "reembolsado" }))).toBe(false);
    expect(problemaPedeAlguem(j({ problema: "parado", aguardando: "transportadora" }))).toBe(false);
    expect(problemaPedeAlguem(j({ problema: "parado", caso: "encerrado", trato: "em_contato" }))).toBe(true);
  });
  it("motivo: o cliente esperando vem antes do problema; etiqueta e CD agrupam", () => {
    expect(motivoDaFila(j({ atencao: "responder", reclamou: true, problema: "parado" }))).toBe("responder");
    expect(motivoDaFila(j({ atencao: "agir", problema: "transportadora" }))).toBe("transportadora");
    expect(motivoDaFila(j({ atencao: "agir", problema: "nao_postado" }))).toBe("nao_saiu");
    expect(motivoDaFila(j({ atencao: "agir", problema: "sem_nf" }))).toBe("nao_saiu");
    expect(motivoDaFila(j({ atencao: "agir", problema: "cancelada" }))).toBe("etiqueta");
    expect(motivoDaFila(j({ atencao: "agir", reclamou: true }))).toBe("reclamacao");
    expect(motivoDaFila(j({ atencao: "agir", reclamou: true, problema: "atrasado", caso: "aberto" }))).toBe("reclamacao");
    expect(motivoDaFila(j({ aguardando: "cliente" }))).toBeNull();
    expect(pesoDoMotivo("responder")).toBeLessThan(pesoDoMotivo("parado"));
    expect(pesoDoMotivo(null)).toBeGreaterThan(pesoDoMotivo("reclamacao"));
  });
  it("texto do problema com o número que o explica", () => {
    expect(textoDoProblema(j({ problema: "parado", transp_em: "2026-12-17T12:00:00Z" }), AGORA)).toBe("parado na transportadora há 12d");
    expect(textoDoProblema(j({ problema: "parado" }), AGORA)).toBe("parado na transportadora");
    expect(textoDoProblema(j({ problema: "atrasado", previsao: "2026-12-24" }), AGORA)).toBe("atrasado · previa 24/12");
    expect(textoDoProblema(j({ problema: "nao_postado", dias_uteis: 8 }), AGORA)).toBe("não coletado · 8 dias úteis");
    expect(textoDoProblema(j({ problema: "sem_etiqueta", dias_uteis: 6 }), AGORA)).toBe("sem etiqueta · 6 dias úteis");
    expect(textoDoProblema(j({ problema: "vencida", dias_uteis: 40 }), AGORA)).toBe("etiqueta vencida");
    expect(textoDoProblema(j({ problema: "transportadora" }), AGORA)).toBe("problema na transportadora");
  });
  it("alertas do card", () => {
    expect(alertasDoJulgamento(j({ atencao: "agir", problema: "transportadora", transp_titulo: "Seu pacote foi avariado" }), "avaria · 23/12", AGORA))
      .toEqual([{ nivel: "erro", texto: "avaria · 23/12", dica: "Seu pacote foi avariado", tipo: "entrega" }]);
    const dois = alertasDoJulgamento(j({ atencao: "responder", reclamou: true, problema: "parado", transp_em: "2026-12-20T20:00:00Z" }), null, AGORA);
    expect(dois.map((a) => a.texto)).toEqual(["cliente esperando resposta", "parado na transportadora há 9d"]);
    expect(alertasDoJulgamento(j({ atencao: "agir", reclamou: true }), null, AGORA).map((a) => a.texto)).toEqual(["cliente reclamou"]);
    expect(alertasDoJulgamento(j({ aguardando: "transportadora", problema: "transportadora" }), "extravio · 20/12", AGORA))
      .toEqual([{ nivel: "aviso", texto: "extravio · aguardando a transportadora", tipo: "espera" }]);
    expect(alertasDoJulgamento(j({ aguardando: "cliente", reclamou: true }), null, AGORA)[0].texto).toBe("aguardando o cliente");
    // reclamação antiga sem problema: fora da fila, sem alerta
    expect(alertasDoJulgamento(j({ atencao: "agir", reclamou: true, antiga: true }), null, AGORA)).toEqual([]);
    expect(alertasDoJulgamento(null)).toEqual([]);
  });
  it("conta por motivo na ordem dos botões, só quem está na fila", () => {
    const c = contarPorMotivo([
      j({ atencao: "agir", problema: "parado" }), j({ atencao: "agir", problema: "parado" }),
      j({ atencao: "agir", problema: "transportadora" }), j({ atencao: "responder", reclamou: true }),
      j({ aguardando: "reenvio", problema: "transportadora" }), j({ atencao: "agir", reclamou: true, antiga: true }),
    ]);
    expect(c.map((x) => [x.motivo, x.n])).toEqual([["responder", 1], ["transportadora", 1], ["parado", 2]]);
  });
});
