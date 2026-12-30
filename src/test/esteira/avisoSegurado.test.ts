import { describe, expect, it } from "vitest";
import { esperandoATransp, motivoDoSegurado, seguradoPelaTransp } from "../../../apps/admin/src/lib/avisoSegurado";

describe("aviso segurado pela transportadora", () => {
  it("só o ignorado com o prefixo é segurado", () => {
    expect(seguradoPelaTransp({ status: "ignorado", motivo: "transportadora: avaria registrada em 28/12" })).toBe(true);
    expect(seguradoPelaTransp({ status: "ignorado", motivo: "telefone inválido" })).toBe(false);
    expect(seguradoPelaTransp({ status: "ignorado", motivo: "freio 20261320: a transportadora informou coleta" })).toBe(false);
    expect(seguradoPelaTransp({ status: "pendente", motivo: "transportadora: avaria" })).toBe(false);
    expect(seguradoPelaTransp(undefined)).toBe(false);
  });
  it("o motivo sai sem o prefixo", () => {
    expect(motivoDoSegurado({ status: "ignorado", motivo: "transportadora: avaria registrada em 28/12" }))
      .toBe("avaria registrada em 28/12");
    expect(motivoDoSegurado({ status: "ignorado", motivo: "transportadora:" }))
      .toBe("problema registrado pela transportadora");
  });
  it("esperando a leitura é pendente, não segurado", () => {
    const e = { status: "pendente", motivo: "esperando: transportadora" };
    expect(esperandoATransp(e)).toBe(true);
    expect(seguradoPelaTransp(e)).toBe(false);
    expect(esperandoATransp({ status: "pendente", motivo: "esperando: rastreio" })).toBe(false);
  });
});
