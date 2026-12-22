import { describe, it, expect } from "vitest";
import {
  esperaCurta, estadoDaFila, filaPorEspera, hojeNoAtendimento, minutosDeEspera, periodoDoCsat, primeiroNome, rotuloDoPrazo,
} from "../../../apps/admin/src/lib/projecaoAtendimento";

const AGORA = Date.parse("2026-12-22T15:00:00Z");
const ha = (min: number) => new Date(AGORA - min * 60000).toISOString();
const item = (ref: string, min: number | null, risco = false) => ({
  origem: "whatsapp" as const, ref, nome: "Maria da Silva", onde: "CarboZé SAC", texto: "mensagem",
  espera_desde: min == null ? null : ha(min), responsavel: null, responsavel_nome: null, risco, prazo: null,
});

describe("projeção · atendimento: a espera", () => {
  it("diz a espera curta, como a tela Ao vivo", () => {
    expect(esperaCurta(ha(12), AGORA)).toBe("12 min");
    expect(esperaCurta(ha(60), AGORA)).toBe("1 h");
    expect(esperaCurta(ha(130), AGORA)).toBe("2 h 10");
    expect(esperaCurta(ha(60 * 28), AGORA)).toBe("1 d 4 h");
    expect(esperaCurta(null, AGORA)).toBe("—");
    expect(esperaCurta("ontem", AGORA)).toBe("—");
    // relógio da TV atrás do servidor: nunca negativo
    expect(esperaCurta(new Date(AGORA + 90_000).toISOString(), AGORA)).toBe("0 min");
  });
  it("minutos de espera e o rótulo do prazo", () => {
    expect(minutosDeEspera(ha(45), AGORA)).toBe(45);
    expect(minutosDeEspera(null, AGORA)).toBe(0);
    expect(rotuloDoPrazo(30)).toBe("30 min");
    expect(rotuloDoPrazo(120)).toBe("2 h");
    expect(rotuloDoPrazo(90)).toBe("90 min");
  });
  it("a fila vem de quem espera há mais tempo; sem data fica no fim", () => {
    const f = filaPorEspera([item("b", 10), item("sem", null), item("a", 95), item("c", 10, true)]);
    expect(f.map((i) => i.ref)).toEqual(["a", "c", "b", "sem"]);
  });
});

describe("projeção · atendimento: o que vai para a TV", () => {
  it("só o primeiro nome do cliente", () => {
    expect(primeiroNome("Maria da Silva")).toBe("Maria");
    expect(primeiroNome("  joão ")).toBe("joão");
    expect(primeiroNome(null)).toBe("Cliente");
    expect(primeiroNome("")).toBe("Cliente");
  });
  it("a cor do número: risco vence atraso, que vence em dia", () => {
    expect(estadoDaFila({ esperando: 0, acima: 0, risco: 0 })).toBe("vazia");
    expect(estadoDaFila({ esperando: 3, acima: 0, risco: 0 })).toBe("em_dia");
    expect(estadoDaFila({ esperando: 3, acima: 1, risco: 0 })).toBe("atrasada");
    expect(estadoDaFila({ esperando: 3, acima: 1, risco: 1 })).toBe("risco");
  });
});

describe("projeção · atendimento: hoje", () => {
  const pessoa = (chave: string, x: Record<string, number>) => ({
    chave, nome: chave, avatar_url: null, papel: "atendente" as const, na_equipe: true,
    respondidas: 0, dentro_meta: 0, tmr_mediana: null, tmr_util_mediana: null, mensagens: 0, falharam: 0, conversas: 0,
    primeira_hora: null, ultima_hora: null, resolvidas: 0, mkt_ml: 0, mkt_shopee: 0, por_hora: {}, por_numero: [], ...x,
  });
  const base = { gerado_em: "", de: "2026-12-22", ate: "2026-12-22", config: { meta_resposta_min: 15, hora_inicio: "08:00", hora_fim: "17:00" }, numeros: [] };

  it("soma WhatsApp e marketplace; o prazo é só do WhatsApp", () => {
    const h = hojeNoAtendimento({ ...base, pessoas: [
      pessoa("a", { respondidas: 20, dentro_meta: 15, resolvidas: 12, mkt_ml: 3, mkt_shopee: 1 }),
      pessoa("b", { respondidas: 10, dentro_meta: 9, resolvidas: 4 }),
    ] });
    expect(h.respondidas).toBe(34);
    expect(h.resolvidas).toBe(16);
    expect(h.noPrazo).toBe(80); // 24 de 30
    expect(h.metaMin).toBe(15);
    expect(h.porPessoa).toEqual({ a: 24, b: 10 });
  });
  it("dia sem resposta: zero, e o prazo não vira 0% nem 100%", () => {
    const h = hojeNoAtendimento({ ...base, pessoas: [pessoa("a", {})] });
    expect(h.respondidas).toBe(0);
    expect(h.noPrazo).toBeNull();
    expect(hojeNoAtendimento(null)).toMatchObject({ respondidas: 0, resolvidas: 0, noPrazo: null, metaMin: null });
  });
});

describe("projeção · atendimento: o período do CSAT", () => {
  it("os últimos 30 dias, com hoje", () => {
    expect(periodoDoCsat("2026-12-22")).toEqual({ de: "2026-11-23", ate: "2026-12-22" });
    expect(periodoDoCsat("2027-01-05")).toEqual({ de: "2026-12-07", ate: "2027-01-05" });
    expect(periodoDoCsat("2026-03-01", 1)).toEqual({ de: "2026-03-01", ate: "2026-03-01" });
  });
});
