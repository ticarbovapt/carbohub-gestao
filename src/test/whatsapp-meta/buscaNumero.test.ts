import { describe, it, expect } from "vitest";
import { buscaCasaNumero, termoDeBusca, nomeLegivel } from "../../../apps/atendimento/src/lib/conversas";

describe("buscaCasaNumero — achar o cliente pelo telefone", () => {
  it("acha com o 9 digitado e o wa_id sem o 9", () => {
    expect(buscaCasaNumero("(81) 99294-0838", "558192940838")).toBe(true);
  });
  it("acha sem o 9 digitado e o wa_id com o 9", () => {
    expect(buscaCasaNumero("81 9294-0838", "5581992940838")).toBe(true);
  });
  it("acha com o 55 digitado", () => {
    expect(buscaCasaNumero("+55 81 99294-0838", "558192940838")).toBe(true);
  });
  it("trecho do número continua valendo", () => {
    expect(buscaCasaNumero("0838", "558192940838")).toBe(true);
    expect(buscaCasaNumero("2940", "5581992940838")).toBe(true);
  });
  it("não casa outro DDD nem outro final", () => {
    expect(buscaCasaNumero("(84) 99294-0838", "558192940838")).toBe(false);
    expect(buscaCasaNumero("(81) 99294-0839", "558192940838")).toBe(false);
  });
  it("texto sem dígito não casa ninguém", () => {
    expect(buscaCasaNumero("maria", "558192940838")).toBe(false);
  });
  it("acha o celular de nove dígitos sem DDD quando o wa_id vem sem o 9", () => {
    expect(buscaCasaNumero("99294-0838", "558192940838")).toBe(true);
    expect(buscaCasaNumero("99294-0838", "5581992940838")).toBe(true);
    expect(buscaCasaNumero("99294-0839", "558192940838")).toBe(false);
  });
  it("o zero na frente do DDD não atrapalha", () => {
    expect(buscaCasaNumero("081 99294-0838", "558192940838")).toBe(true);
  });
});

describe("termoDeBusca — o que vai ao banco", () => {
  it("número vai só em dígitos, sem o zero da frente", () => {
    expect(termoDeBusca("+55 (81) 99294-0838")).toBe("5581992940838");
    expect(termoDeBusca("081 99294-0838")).toBe("81992940838");
  });
  it("celular de nove dígitos sem DDD vai pelos oito finais", () => {
    expect(termoDeBusca("99294-0838")).toBe("92940838");
  });
  it("número curto e texto ficam como foram digitados", () => {
    expect(termoDeBusca("0838")).toBe("0838");
    expect(termoDeBusca(" Maria Silva ")).toBe("Maria Silva");
    expect(termoDeBusca("CZ2026120613")).toBe("CZ2026120613");
  });
  it("fonte enfeitada vira letra comum", () => {
    expect(termoDeBusca("𝖏𝖔𝖓𝖆𝖙𝖍𝖆𝖓")).toBe("jonathan");
    expect(nomeLegivel("𝖏𝖔𝖓𝖆𝖙𝖍𝖆𝖓  🚗")).toBe("jonathan 🚗");
    expect(nomeLegivel(null)).toBe("");
  });
});
