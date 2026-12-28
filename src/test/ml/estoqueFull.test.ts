import { describe, expect, it } from "vitest";
import {
  desfechoDoItem, resumoDoQueFaltou, rodadaCompleta,
} from "../../../supabase/functions/_shared/mlEstoqueFull";

const inteira = { anuncios: 40, cortado: false, lotesFalhos: 0, recusados: 0, linhas: 44 };

describe("estoque do Full: quando dá para tirar da cópia o que não veio", () => {
  it("leitura inteira libera a limpeza", () => {
    expect(rodadaCompleta(inteira)).toBe(true);
  });

  it("nenhum lote respondeu: não apaga nada (o caso de 28/12/2026)", () => {
    expect(rodadaCompleta({ ...inteira, lotesFalhos: 2, linhas: 0 })).toBe(false);
  });

  it("um lote sem resposta já segura a limpeza", () => {
    expect(rodadaCompleta({ ...inteira, lotesFalhos: 1, linhas: 22 })).toBe(false);
  });

  it("anúncio recusado dentro de um lote que respondeu segura a limpeza", () => {
    expect(rodadaCompleta({ ...inteira, recusados: 1 })).toBe(false);
  });

  it("lista cortada no teto e lista vazia não provam nada", () => {
    expect(rodadaCompleta({ ...inteira, cortado: true })).toBe(false);
    expect(rodadaCompleta({ ...inteira, linhas: 0 })).toBe(false);
    expect(rodadaCompleta({ ...inteira, anuncios: 0, linhas: 0 })).toBe(false);
  });
});

describe("estoque do Full: cada anúncio do lote", () => {
  it("200 com corpo entra; 404 é anúncio que não existe mais; o resto é recusa", () => {
    expect(desfechoDoItem(200, true)).toBe("ok");
    expect(desfechoDoItem(404, true)).toBe("sumiu");
    expect(desfechoDoItem(404, false)).toBe("sumiu");
    expect(desfechoDoItem(200, false)).toBe("recusado");
    expect(desfechoDoItem(403, true)).toBe("recusado");
    expect(desfechoDoItem(429, false)).toBe("recusado");
    expect(desfechoDoItem(undefined, false)).toBe("recusado");
  });
});

describe("estoque do Full: o motivo que fica na conta", () => {
  it("diz o que faltou e traz a amostra do ML", () => {
    const t = resumoDoQueFaltou({ ...inteira, lotesFalhos: 2, recusados: 3, linhas: 0 }, "items 429: too many requests");
    expect(t).toContain("2 lote(s) de detalhe sem resposta");
    expect(t).toContain("3 anúncio(s) recusado(s)");
    expect(t).toContain("nenhum anúncio lido");
    expect(t).toContain("items 429");
  });

  it("cabe no campo mesmo com amostra longa", () => {
    expect(resumoDoQueFaltou({ ...inteira, lotesFalhos: 1 }, "x".repeat(2000)).length).toBeLessThanOrEqual(480);
  });
});
