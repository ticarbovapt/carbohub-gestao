import { describe, expect, it } from "vitest";
import { statusDoMelhorEnvio } from "../../../apps/atendimento/src/lib/rastreioStatus";

describe("status do Melhor Envio em português", () => {
  it("traduz o que a lista conhece, sem olhar maiúscula", () => {
    expect(statusDoMelhorEnvio("released")).toBe("etiqueta liberada");
    expect(statusDoMelhorEnvio("Received")).toBe("recebido");
    expect(statusDoMelhorEnvio(" delivered ")).toBe("entregue");
  });
  it("palavra desconhecida aparece como veio; vazio é nulo", () => {
    expect(statusDoMelhorEnvio("held_at_customs")).toBe("held_at_customs");
    expect(statusDoMelhorEnvio("")).toBeNull();
    expect(statusDoMelhorEnvio(null)).toBeNull();
  });
});
