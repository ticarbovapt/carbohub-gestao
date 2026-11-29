import { describe, it, expect } from "vitest";
import { conversasParadas, avisoParadasPodeVoltar } from "../../../apps/atendimento/src/lib/conversas";

const AGORA = new Date("2026-11-27T12:00:00Z").getTime();
const h = (n: number) => new Date(AGORA - n * 3_600_000).toISOString();

describe("conversasParadas — o aviso ao abrir um número", () => {
  it("conta sem resposta só depois de 24 h, e guarda a mais antiga", () => {
    const r = conversasParadas([
      { status: "aberto", aguardando_desde: h(23), ultima_em: h(23) },
      { status: "aberto", aguardando_desde: h(30), ultima_em: h(30) },
      { status: "aberto", aguardando_desde: h(200), ultima_em: h(200) },
    ], AGORA);
    expect(r.semResposta).toBe(2);
    expect(r.maisAntigaSemResposta).toBe(h(200));
  });

  it("conta respondida e não encerrada só depois de 48 h", () => {
    const r = conversasParadas([
      { status: "em_atendimento", aguardando_desde: null, ultima_em: h(47) },
      { status: "em_atendimento", aguardando_desde: null, ultima_em: h(49) },
    ], AGORA);
    expect(r.semEncerrar).toBe(1);
    expect(r.semResposta).toBe(0);
  });

  it("aguardando, resolvida e só-aviso nunca entram", () => {
    const r = conversasParadas([
      { status: "aguardando", aguardando_desde: null, ultima_em: h(500) },
      { status: "resolvido", aguardando_desde: null, ultima_em: h(500) },
      { status: null, aguardando_desde: null, ultima_em: h(500) },
    ], AGORA);
    expect(r).toEqual({ semResposta: 0, semEncerrar: 0, maisAntigaSemResposta: null, maisAntigas: [] });
  });

  it("nomeia as três que esperam há mais tempo, da mais antiga", () => {
    const r = conversasParadas([
      { wa_id: "1", cliente: "Ana", status: "aberto", aguardando_desde: h(30), ultima_em: h(30) },
      { wa_id: "2", cliente: null, nome_whatsapp: "Beto", status: "aberto", aguardando_desde: h(300), ultima_em: h(300) },
      { wa_id: "3", cliente: "Caio", status: "aberto", aguardando_desde: h(100), ultima_em: h(100) },
      { wa_id: "4", cliente: "Duda", status: "aberto", aguardando_desde: h(50), ultima_em: h(50) },
    ], AGORA);
    expect(r.maisAntigas.map((x) => x.nome)).toEqual(["Beto", "Caio", "Duda"]);
    expect(r.maisAntigas[0]).toEqual({ wa_id: "2", nome: "Beto", desde: h(300) });
  });
});

describe("avisoParadasPodeVoltar — no máximo de hora em hora", () => {
  it("nunca visto, pode", () => {
    expect(avisoParadasPodeVoltar(null, AGORA)).toBe(true);
    expect(avisoParadasPodeVoltar(undefined, AGORA)).toBe(true);
  });
  it("visto há menos de 1 h, não; há 1 h ou mais, sim", () => {
    expect(avisoParadasPodeVoltar(h(0.5), AGORA)).toBe(false);
    expect(avisoParadasPodeVoltar(AGORA - 59 * 60_000, AGORA)).toBe(false);
    expect(avisoParadasPodeVoltar(h(1), AGORA)).toBe(true);
  });
});
