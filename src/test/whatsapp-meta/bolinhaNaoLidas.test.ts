import { describe, it, expect } from "vitest";
import { contagemDaTelaVale } from "../../../apps/atendimento/src/lib/conversas";

const ABRIU = 1_000_000;
const base = {
  desde: ABRIU,
  caixaLidaEm: ABRIU + 500, caixaProvisoria: false,
  leiturasLidasEm: ABRIU + 800, leiturasProvisorias: false, lendoLeituras: false,
  comBusca: false,
};

describe("contagemDaTelaVale — quando a tela pode escrever na bolinha do menu", () => {
  it("caixa e leituras lidas depois de abrir: vale", () => {
    expect(contagemDaTelaVale(base)).toBe(true);
  });
  it("voltou de outra página: a caixa guardada (lida antes de abrir) não vale", () => {
    expect(contagemDaTelaVale({ ...base, caixaLidaEm: ABRIU - 240_000 })).toBe(false);
  });
  it("trocou de número: a caixa do número anterior, ainda na tela, não vale", () => {
    expect(contagemDaTelaVale({ ...base, caixaProvisoria: true })).toBe(false);
  });
  it("a lista mudou e as leituras ainda são as da lista anterior: não vale", () => {
    expect(contagemDaTelaVale({ ...base, leiturasProvisorias: true })).toBe(false);
  });
  it("leituras guardadas sendo relidas por estarem velhas: espera a releitura", () => {
    expect(contagemDaTelaVale({ ...base, leiturasLidasEm: ABRIU - 60_000, lendoLeituras: true })).toBe(false);
  });
  it("leituras guardadas ainda dentro do prazo (não relê): vale", () => {
    expect(contagemDaTelaVale({ ...base, leiturasLidasEm: ABRIU - 10_000, lendoLeituras: false })).toBe(true);
  });
  it("releitura de rotina com tudo já lido depois de abrir: continua valendo", () => {
    expect(contagemDaTelaVale({ ...base, lendoLeituras: true })).toBe(true);
  });
  it("com busca: não vale (a busca traz conversa de fora da janela)", () => {
    expect(contagemDaTelaVale({ ...base, comBusca: true })).toBe(false);
  });
});
