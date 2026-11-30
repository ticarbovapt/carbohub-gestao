import { describe, it, expect } from "vitest";
import {
  modeloDaMeta, ehFaltaDePermissao, cacheDeModelos, modeloCabe, detalheDoEnvio,
} from "../../../supabase/functions/_shared/waModelos";

describe("modeloDaMeta — um item de /{waba}/message_templates", () => {
  it("modelo sem variável (confirm da Carboflix)", () => {
    const m = modeloDaMeta({
      id: "1648196166519867", name: "confirm", status: "APPROVED", language: "pt_BR", category: "UTILITY",
      components: [{ type: "BODY", text: "Olá! Confirmamos o seu agendamento." }],
    });
    expect(m).toMatchObject({ nome: "confirm", idioma: "pt_BR", status: "APPROVED", categoria: "UTILITY",
                              id: "1648196166519867", texto: "Olá! Confirmamos o seu agendamento.", tem_variaveis: false });
  });
  it("variável no corpo, nomeada ou por número", () => {
    expect(modeloDaMeta({ name: "a", components: [{ type: "BODY", text: "Oi {{1}}" }] })!.tem_variaveis).toBe(true);
    expect(modeloDaMeta({ name: "b", components: [{ type: "BODY", text: "Oi {{primeiro_nome}}" }] })!.tem_variaveis).toBe(true);
  });
  it("botão de URL dinâmica também é variável", () => {
    const m = modeloDaMeta({ name: "c", components: [
      { type: "BODY", text: "Seu pedido saiu." },
      { type: "BUTTONS", buttons: [{ type: "URL", url: "https://x.com/r/{{1}}" }] },
    ] });
    expect(m!.tem_variaveis).toBe(true);
  });
  it("cabeçalho e rodapé sem variável (hello_world) não contam", () => {
    const m = modeloDaMeta({ name: "hello_world", language: "en_US", status: "approved", components: [
      { type: "HEADER", format: "TEXT", text: "Hello World" },
      { type: "BODY", text: "Welcome and congratulations!!" },
      { type: "FOOTER", text: "WhatsApp Business Platform sample message" },
    ] });
    expect(m).toMatchObject({ tem_variaveis: false, status: "APPROVED", texto: "Welcome and congratulations!!" });
  });
  it("sem nome não vira linha", () => {
    expect(modeloDaMeta({ status: "APPROVED" })).toBeNull();
  });
});

describe("ehFaltaDePermissao — o token não alcança a conta", () => {
  it("code 200 e 'does not have permission'", () => {
    expect(ehFaltaDePermissao(200, "Permissions error")).toBe(true);
    expect(ehFaltaDePermissao(10, "Application does not have permission for this action")).toBe(true);
  });
  it("code 100 'Object … does not exist'", () => {
    expect(ehFaltaDePermissao(100, "Unsupported get request. Object with ID '865968932866347' does not exist")).toBe(true);
  });
  it("code 0 'Authorization Error' (envio pelo Grupo Carbo, 30/11/2026)", () => {
    expect(ehFaltaDePermissao(0, "Authorization Error")).toBe(true);
    const d = detalheDoEnvio("Authorization Error", { error: { code: 0, message: "Authorization Error" } });
    expect(d).toContain("Usuários do sistema");
    expect(detalheDoEnvio("Re-engagement message", { error: { code: 131047, message: "Re-engagement message" } }))
      .toBe("Re-engagement message");
  });
  it("outros erros não", () => {
    expect(ehFaltaDePermissao(132001, "Template name does not exist in the translation")).toBe(false);
    expect(ehFaltaDePermissao(131047, "Re-engagement message")).toBe(false);
  });
});

describe("modeloCabe — pergunta ao banco", () => {
  const cliente = (resp: { data: unknown; error: unknown }) => {
    const chamadas: unknown[] = [];
    return { chamadas, rpc: (fn: string, args: Record<string, unknown>) => { chamadas.push([fn, args]); return Promise.resolve(resp); } };
  };
  it("nulo = pode", async () => {
    expect(await modeloCabe(cliente({ data: null, error: null }), "973490422516674", "confirm")).toBeNull();
  });
  it("texto = por que não", async () => {
    const motivo = "o modelo confirm é da conta 865968932866347 …";
    expect(await modeloCabe(cliente({ data: motivo, error: null }), "1255756280958635", "confirm")).toBe(motivo);
  });
  it("função ausente (front antes do SQL) não trava", async () => {
    expect(await modeloCabe(cliente({ data: null, error: { code: "PGRST202", message: "x" } }), "1", "a")).toBeNull();
  });
  it("o cache pergunta uma vez por par", async () => {
    const c = cliente({ data: null, error: null });
    const cabe = cacheDeModelos(c);
    await cabe("1", "a"); await cabe("1", "a"); await cabe("2", "a");
    expect(c.chamadas.length).toBe(2);
  });
});
