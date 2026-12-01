import { describe, it, expect } from "vitest";
import {
  acoesDoVendedor, destinosDaReclamacao, recusaDeDestino, ehAcaoInvalida,
} from "../../../supabase/functions/_shared/mlReclamacao";

const corpo = (acoes: unknown[] | undefined) => ({
  players: [
    { role: "complainant", available_actions: [] },
    { role: "respondent", ...(acoes ? { available_actions: acoes } : {}) },
  ],
});

describe("destinos da reclamação do ML", () => {
  it("comprador e mediação quando o ML oferece os dois", () => {
    const raw = corpo([{ action: "send_message_to_complainant" }, { action: "send_message_to_mediator" }]);
    expect(destinosDaReclamacao(raw, "opened")).toEqual(["complainant", "mediator"]);
  });

  it("depois da decisão do ML: só a mediação", () => {
    const raw = corpo([{ action: "send_message_to_mediator", due_date: "2026-12-02" }]);
    expect(destinosDaReclamacao(raw, "opened")).toEqual(["mediator"]);
  });

  it("lista presente sem ação de mensagem = ninguém (nunca o comprador por palpite)", () => {
    const raw = corpo([{ action: "allow_return" }, { action: "refund" }]);
    expect(destinosDaReclamacao(raw, "opened")).toEqual([]);
    expect(destinosDaReclamacao(corpo([]), "opened")).toEqual([]);
  });

  it("corpo sem a lista: palpite comprador", () => {
    expect(destinosDaReclamacao({}, "opened")).toEqual(["complainant"]);
    expect(destinosDaReclamacao(corpo(undefined), "opened")).toEqual(["complainant"]);
    expect(acoesDoVendedor(null)).toBeNull();
  });

  it("aceita ação como texto e reclamação fechada não aceita nada", () => {
    expect(destinosDaReclamacao(corpo(["send_message_to_complainant"]), "opened")).toEqual(["complainant"]);
    expect(destinosDaReclamacao(corpo(["send_message_to_complainant"]), "closed")).toEqual([]);
  });

  it("frases da recusa", () => {
    expect(recusaDeDestino("complainant", ["mediator"])).toMatch(/só para a mediação do Mercado Livre/);
    expect(recusaDeDestino("complainant", [])).toMatch(/não aceita mensagem/);
    expect(ehAcaoInvalida("Invalid action send_message_to_complainant for player.")).toBe(true);
    expect(ehAcaoInvalida("outra coisa")).toBe(false);
  });
});
