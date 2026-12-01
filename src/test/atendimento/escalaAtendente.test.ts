import { describe, expect, it } from "vitest";
import { textoDias, textoEscala } from "../../../apps/admin/src/lib/escalaAtendente";

describe("escala do atendente em texto", () => {
  it("faixa de dias seguidos", () => {
    expect(textoDias([1, 2, 3, 4, 5])).toBe("Seg a Sex");
    expect(textoDias([2, 3, 4, 5, 6])).toBe("Ter a Sáb");
  });
  it("dias soltos e pares", () => {
    expect(textoDias([1, 3, 5])).toBe("Seg, Qua e Sex");
    expect(textoDias([6, 7])).toBe("Sáb e Dom");
    expect(textoDias([4])).toBe("Qui");
    expect(textoDias([1, 2, 3, 5])).toBe("Seg a Qua e Sex");
  });
  it("todos os dias, repetidos e fora de ordem", () => {
    expect(textoDias([7, 6, 5, 4, 3, 2, 1])).toBe("Todos os dias");
    expect(textoDias([5, 1, 1, 3])).toBe("Seg, Qua e Sex");
  });
  it("escala inteira", () => {
    expect(textoEscala({ dias: [1, 2, 3, 4, 5], hora_inicio: "08:00", hora_fim: "17:00" })).toBe("Seg a Sex · 08:00–17:00");
    expect(textoEscala({ dias: [1, 3, 5] })).toBe("Seg, Qua e Sex");
    expect(textoEscala({ dias: null })).toBe("Sem escala");
    expect(textoEscala(null)).toBe("Sem escala");
  });
});
