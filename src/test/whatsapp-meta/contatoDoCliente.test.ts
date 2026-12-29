import { describe, expect, it } from "vitest";
import { conversaPreferida, destinoDoFone, juntarMensagens, outrasCaixas, type ConversaDoFone } from "../../../apps/atendimento/src/lib/contatoDoCliente";
import { variantesDoWaId, waIdDoEnvio } from "../../../supabase/functions/_shared/waDestino";

const c = (numero_id: string, ultima_em: string, wa_id = "558491234567"): ConversaDoFone =>
  ({ numero_id, rotulo: numero_id, cor: null, funcao: null, wa_id, nome: null, ultima_em, ultima_entrada_em: null, ultima_direcao: null });

describe("o destino a partir do telefone do pedido", () => {
  it("põe o 55 no telefone com DDD e aceita o que já vem com ele", () => {
    expect(destinoDoFone("(84) 99123-4567")).toBe("5584991234567");
    expect(destinoDoFone("084 3222-1100")).toBe("558432221100");
    expect(destinoDoFone("+55 84 99123-4567")).toBe("5584991234567");
  });
  it("telefone incompleto ou de fora não vira destino", () => {
    expect(destinoDoFone("99123-4567")).toBeNull();
    expect(destinoDoFone("")).toBeNull();
    expect(destinoDoFone("+1 415 555 0100 22")).toBeNull();
  });
});

describe("a conversa para abrir e as outras caixas", () => {
  const lista = [c("carboze", "2026-12-20T10:00:00Z"), c("sac", "2026-12-10T10:00:00Z")];
  it("prefere o número pedido; sem ele, a mais recente", () => {
    expect(conversaPreferida(lista, "sac")?.numero_id).toBe("sac");
    expect(conversaPreferida(lista, "vapt")?.numero_id).toBe("carboze");
    expect(conversaPreferida([], "sac")).toBeNull();
  });
  it("as outras caixas não incluem a atual", () => {
    expect(outrasCaixas(lista, "sac").map((x) => x.numero_id)).toEqual(["carboze"]);
  });
});

describe("as duas caixas numa linha do tempo", () => {
  it("ordena pelo instante e não repete mensagem", () => {
    const atual = [{ wamid: "a", ocorrido_em: "2026-12-01T10:00:00Z" }, { wamid: "c", ocorrido_em: "2026-12-03T10:00:00Z" }];
    const outras = [{ wamid: "b", ocorrido_em: "2026-12-02T10:00:00Z" }, { wamid: "a", ocorrido_em: "2026-12-01T10:00:00Z" }];
    expect(juntarMensagens(atual, outras).map((m) => m.wamid)).toEqual(["a", "b", "c"]);
  });
});

describe("as duas formas do mesmo número", () => {
  it("com e sem o nono dígito", () => {
    expect(variantesDoWaId("5584991234567")).toEqual(["5584991234567", "558491234567"]);
    expect(variantesDoWaId("558491234567")).toEqual(["558491234567", "5584991234567"]);
    expect(variantesDoWaId("14155550100")).toEqual(["14155550100"]);
  });
  it("grava no número que a Meta devolveu; sem ele, no que foi mandado", () => {
    expect(waIdDoEnvio({ contacts: [{ wa_id: "558491234567" }] }, "5584991234567")).toBe("558491234567");
    expect(waIdDoEnvio({}, "5584991234567")).toBe("5584991234567");
  });
});
