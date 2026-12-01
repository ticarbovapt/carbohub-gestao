import { describe, it, expect } from "vitest";
import { buscaCasaNumero } from "../../../apps/atendimento/src/lib/conversas";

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
});
