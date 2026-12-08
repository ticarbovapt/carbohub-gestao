import { describe, it, expect } from "vitest";
import {
  hojeBr, inicioDoDiaBr, retomadaFeita, retomadaVencida, fixarRetomadas, rotuloDoDiaRetomar,
} from "../../../apps/atendimento/src/lib/conversas";

describe("Retomar contato (20261263)", () => {
  it("hoje é o dia de Brasília, não o de UTC", () => {
    // 23h30 de Brasília em 08/12 = 02h30 UTC de 09/12
    expect(hojeBr(new Date("2026-12-09T02:30:00Z"))).toBe("2026-12-08");
    expect(hojeBr(new Date("2026-12-09T03:00:00Z"))).toBe("2026-12-09");
  });
  it("o dia começa à meia-noite de Brasília", () => {
    expect(inicioDoDiaBr("2026-12-08")).toBe(Date.parse("2026-12-08T03:00:00Z"));
  });
  it("feito = resposta de gente a partir do começo do dia; antes do dia não conta", () => {
    const r = { dia: "2026-12-10", feito: false };
    expect(retomadaFeita(r, "2026-12-09T20:00:00-03:00")).toBe(false);
    expect(retomadaFeita(r, "2026-12-10T00:00:00-03:00")).toBe(true);
    expect(retomadaFeita(r, null)).toBe(false);
    expect(retomadaFeita({ dia: "2026-12-10", feito: true }, null)).toBe(true);
  });
  it("vencida só quando o dia chegou e ninguém escreveu", () => {
    const r = { dia: "2026-12-10", feito: false };
    expect(retomadaVencida(r, null, "2026-12-09")).toBe(false);
    expect(retomadaVencida(r, null, "2026-12-10")).toBe(true);
    expect(retomadaVencida(r, null, "2026-12-15")).toBe(true);
    expect(retomadaVencida(r, "2026-12-10T09:00:00-03:00", "2026-12-10")).toBe(false);
  });
  it("fixa as vencidas no topo (dia mais antigo primeiro) e mantém a ordem do resto", () => {
    const l = [
      { id: 1, retomar_vencida: false, retomar_dia: null },
      { id: 2, retomar_vencida: true, retomar_dia: "2026-12-08" },
      { id: 3, retomar_vencida: false, retomar_dia: "2026-12-20" },
      { id: 4, retomar_vencida: true, retomar_dia: "2026-12-05" },
      { id: 5 },
    ];
    expect(fixarRetomadas(l).map((c) => c.id)).toEqual([4, 2, 1, 3, 5]);
    const semFixa = [{ id: 1 }, { id: 2 }];
    expect(fixarRetomadas(semFixa)).toBe(semFixa);
  });
  it("rótulo do dia", () => {
    expect(rotuloDoDiaRetomar("2026-12-08", "2026-12-08")).toBe("hoje");
    expect(rotuloDoDiaRetomar("2026-12-09", "2026-12-08")).toBe("amanhã");
    expect(rotuloDoDiaRetomar("2026-12-07", "2026-12-08")).toBe("ontem");
    expect(rotuloDoDiaRetomar("2026-12-25", "2026-12-08")).toBe("25/12");
  });
});
