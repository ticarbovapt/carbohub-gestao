import { describe, expect, it } from "vitest";
import { somarDiasUteis } from "../../../supabase/functions/_shared/diasUteis";

describe("previsão de entrega em dias úteis", () => {
  it("o caso medido: postado em 21/12 com prazo de 8 dias úteis dá 31/12 (a data da transportadora)", () => {
    expect(somarDiasUteis("2026-12-21T23:25:00.000Z", 8)).toBe("2026-12-31");
  });
  it("pula sábado e domingo", () => {
    expect(somarDiasUteis("2026-12-18", 1)).toBe("2026-12-21"); // sexta + 1 = segunda
    expect(somarDiasUteis("2026-12-19", 1)).toBe("2026-12-21"); // sábado + 1 = segunda
    expect(somarDiasUteis("2026-12-14", 5)).toBe("2026-12-21"); // segunda + 5 = segunda
  });
  it("prazo zero é o próprio dia; entrada ruim não inventa data", () => {
    expect(somarDiasUteis("2026-12-21", 0)).toBe("2026-12-21");
    expect(somarDiasUteis("", 3)).toBeNull();
    expect(somarDiasUteis("2026-12-21", -1)).toBeNull();
    expect(somarDiasUteis("2026-12-21", Number.NaN)).toBeNull();
  });
});
