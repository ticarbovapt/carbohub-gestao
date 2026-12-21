import { describe, it, expect } from "vitest";
import {
  devoBater, JANELA_DE_USO_MS, MINIMO_ENTRE_BATIDAS_MS, chaveDaBatida,
} from "../../../apps/atendimento/src/lib/presenca";
import {
  diaDeBrasilia, onlineMin, rotuloPresenca, temMedida, type PresencaEquipe,
} from "../../../apps/admin/src/lib/presencaAtendimento";

const T = Date.parse("2026-12-21T15:00:00Z");
const E = (x: Partial<Parameters<typeof devoBater>[0]> = {}) => ({
  agora: T, visivel: true, ultimaMexida: T, ultimaBatida: 0, esperarAte: 0, ...x,
});

describe("presença: quando o app avisa", () => {
  it("aba à vista avisa, mesmo sem mexer há muito tempo", () => {
    expect(devoBater(E({ ultimaMexida: T - 60 * 60_000 }))).toBe(true);
  });
  it("aba escondida só conta enquanto a pessoa mexeu há pouco", () => {
    expect(devoBater(E({ visivel: false, ultimaMexida: T - 60_000 }))).toBe(true);
    expect(devoBater(E({ visivel: false, ultimaMexida: T - JANELA_DE_USO_MS }))).toBe(true);
    expect(devoBater(E({ visivel: false, ultimaMexida: T - JANELA_DE_USO_MS - 1 }))).toBe(false);
  });
  it("não repete a batida que esta ou outra aba acabou de dar", () => {
    expect(devoBater(E({ ultimaBatida: T - MINIMO_ENTRE_BATIDAS_MS + 1 }))).toBe(false);
    expect(devoBater(E({ ultimaBatida: T - MINIMO_ENTRE_BATIDAS_MS }))).toBe(true);
  });
  it("batida marcada no futuro (relógio mexido) não trava a aba", () => {
    expect(devoBater(E({ ultimaBatida: T + 10 * 60_000 }))).toBe(true);
  });
  it("quem não é da equipe (ou deu erro) espera", () => {
    expect(devoBater(E({ esperarAte: T + 1 }))).toBe(false);
    expect(devoBater(E({ esperarAte: T }))).toBe(true);
  });
  it("a chave do navegador é por pessoa", () => {
    expect(chaveDaBatida("u1")).not.toBe(chaveDaBatida("u2"));
  });
});

const P = (x: Partial<PresencaEquipe> = {}): PresencaEquipe => ({
  agora: "2026-12-21T15:00:00Z", de: "2026-12-21", ate: "2026-12-21",
  desde: "2026-12-21T11:10:00Z",
  pessoas: [
    { user_id: "a", online: true, visto_em: "2026-12-21T14:59:30Z", online_min: 220.5, primeira: null, ultima: null, periodos: 2 },
    { user_id: "b", online: false, visto_em: "2026-12-21T14:18:00Z", online_min: 95, primeira: null, ultima: null, periodos: 3 },
    { user_id: "c", online: false, visto_em: null, online_min: 0, primeira: null, ultima: null, periodos: 0 },
  ],
  ...x,
});

describe("presença: o que a tela do gestor diz", () => {
  it("o dia é o de Brasília", () => {
    expect(diaDeBrasilia("2026-12-22T01:30:00Z")).toBe("2026-12-21");
    expect(diaDeBrasilia("2026-12-22T03:00:00Z")).toBe("2026-12-22");
  });
  it("online, fora há quanto tempo, nunca abriu", () => {
    expect(rotuloPresenca(P(), "a", T)).toEqual({ texto: "app aberto", online: true });
    expect(rotuloPresenca(P(), "b", T)).toEqual({ texto: "fora do app há 42 min", online: false });
    expect(rotuloPresenca(P(), "c", T)).toEqual({ texto: "app não aberto", online: false });
    // pessoa da equipe que a leitura nem trouxe
    expect(rotuloPresenca(P(), "z", T)).toEqual({ texto: "app não aberto", online: false });
  });
  it("sem registro nenhum (ou sem leitura) não diz nada", () => {
    expect(rotuloPresenca(P({ desde: null }), "a", T)).toBeNull();
    expect(rotuloPresenca(null, "a", T)).toBeNull();
  });
  it("dia anterior ao começo do registro não tem medida: nulo, nunca zero", () => {
    const ontem = P({ de: "2026-12-20", ate: "2026-12-20", pessoas: [] });
    expect(temMedida(ontem)).toBe(false);
    expect(onlineMin(ontem, "a")).toBeNull();
  });
  it("com medida, quem não apareceu tem zero; quem apareceu, os minutos", () => {
    expect(temMedida(P())).toBe(true);
    expect(onlineMin(P(), "a")).toBe(220.5);
    expect(onlineMin(P(), "z")).toBe(0);
  });
});
