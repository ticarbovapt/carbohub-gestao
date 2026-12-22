import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  errosDoModelo, modeloDosComponentes, nomeDeModelo, pedidoDoModelo, validarModelo, variaveisNumeradas,
} from "../../../supabase/functions/_shared/modeloMeta";

const base = { nome: "Última chamada Noronha!", categoria: "MARKETING", corpo: "Oi, {{1}}! Última chamada.", exemplos: ["Lucas"] };

describe("modelo da Meta: as duas cópias são a mesma", () => {
  it("servidor e tela têm o arquivo idêntico", () => {
    const a = readFileSync(resolve(__dirname, "../../../supabase/functions/_shared/modeloMeta.ts"), "utf8");
    const b = readFileSync(resolve(__dirname, "../../../apps/admin/src/lib/modeloMeta.ts"), "utf8");
    expect(b).toBe(a);
  });
});

describe("modelo da Meta: o pedido", () => {
  it("nome técnico e variáveis", () => {
    expect(nomeDeModelo("Última chamada Noronha!")).toBe("ultima_chamada_noronha");
    expect(variaveisNumeradas("Oi {{2}} e {{1}}, {{1}}")).toEqual(["1", "2"]);
  });
  it("corpo com exemplo em lista de listas, sem a Meta poder trocar a categoria", () => {
    expect(validarModelo({ ...base, rodape: "CarboZé" }).pedido).toEqual({
      name: "ultima_chamada_noronha", language: "pt_BR", category: "MARKETING", allow_category_change: false,
      components: [
        { type: "BODY", text: "Oi, {{1}}! Última chamada.", example: { body_text: [["Lucas"]] } },
        { type: "FOOTER", text: "CarboZé" },
      ],
    });
  });
  it("cabeçalho e botões: resposta rápida primeiro, telefone com +", () => {
    const p = pedidoDoModelo({ ...base, cabecalho: "Promoção de Natal", botoes: [
      { tipo: "URL", texto: "Comprar", destino: "https://www.carboze.com.br/" },
      { tipo: "QUICK_REPLY", texto: "Quero saber mais" },
      { tipo: "PHONE_NUMBER", texto: "Ligar", destino: "(55) 84 98876-9187" },
    ] }) as { components: { type: string; buttons?: unknown[] }[] };
    expect(p.components.map((c) => c.type)).toEqual(["HEADER", "BODY", "BUTTONS"]);
    expect(p.components[0]).toEqual({ type: "HEADER", format: "TEXT", text: "Promoção de Natal" });
    expect(p.components[2].buttons).toEqual([
      { type: "QUICK_REPLY", text: "Quero saber mais" },
      { type: "URL", text: "Comprar", url: "https://www.carboze.com.br/" },
      { type: "PHONE_NUMBER", text: "Ligar", phone_number: "+5584988769187" },
    ]);
  });
});

describe("modelo da Meta: o que é recusado antes de enviar", () => {
  const erro = (m: Partial<typeof base> & Record<string, unknown>) => errosDoModelo({ ...base, ...m } as never).join(" | ");
  it("corpo e variáveis", () => {
    expect(erro({ corpo: "{{1}}, última chamada." })).toMatch(/começar nem terminar/);
    expect(erro({ corpo: "Oi, {{2}}! Tchau." })).toMatch(/sem pular/);
    expect(erro({ corpo: "Oi, {{nome}}! Tchau." })).toMatch(/numeradas/);
    expect(erro({ corpo: "Oi, {{1}}{{2}} tchau.", exemplos: ["a", "b"] })).toMatch(/coladas/);
    expect(erro({ exemplos: [] })).toMatch(/exemplo/);
    expect(erro({ corpo: "Oi, {{1}}!\n\n\nTchau." })).toMatch(/linha em branco/);
    expect(erro({ corpo: "x".repeat(1025), exemplos: [] })).toMatch(/1\.024/);
    expect(erro({ categoria: "OUTRA" })).toMatch(/categoria/);
  });
  it("cabeçalho, rodapé e botões", () => {
    expect(erro({ cabecalho: "Oi {{1}}" })).toMatch(/cabeçalho não aceita variável/);
    expect(erro({ cabecalho: "x".repeat(61) })).toMatch(/cabeçalho tem 61/);
    expect(erro({ rodape: "x".repeat(61) })).toMatch(/rodapé tem 61/);
    expect(erro({ botoes: [{ tipo: "URL", texto: "Comprar", destino: "http://x.com" }] })).toMatch(/https/);
    expect(erro({ botoes: [{ tipo: "URL", texto: "Comprar", destino: "https://bit.ly/abc" }] })).toMatch(/link completo/);
    expect(erro({ botoes: [{ tipo: "QUICK_REPLY", texto: "x".repeat(26) }] })).toMatch(/25 caracteres/);
    expect(erro({ botoes: [1, 2, 3, 4].map(() => ({ tipo: "QUICK_REPLY", texto: "Sim" })) })).toMatch(/3 botões de resposta/);
    expect(erro({ botoes: [{ tipo: "PHONE_NUMBER", texto: "Ligar", destino: "98876-9187" }] })).toMatch(/55 \+ DDD/);
  });
  it("vários erros de uma vez, e nenhum quando está certo", () => {
    expect(errosDoModelo({ nome: "", categoria: "", corpo: "", exemplos: [] }).length).toBeGreaterThanOrEqual(3);
    expect(errosDoModelo(base)).toEqual([]);
  });
});

describe("modelo da Meta: de volta ao formulário (duplicar)", () => {
  it("lê cabeçalho, corpo, rodapé, botões e exemplos", () => {
    const m = modeloDosComponentes([
      { type: "HEADER", format: "TEXT", text: "Natal" },
      { type: "BODY", text: "Oi, {{1}}!", example: { body_text: [["Lucas"]] } },
      { type: "FOOTER", text: "CarboZé" },
      { type: "BUTTONS", buttons: [{ type: "URL", text: "Comprar", url: "https://x.com" }, { type: "QUICK_REPLY", text: "Sim" }] },
    ]);
    expect(m).toEqual({ cabecalho: "Natal", midia: null, corpo: "Oi, {{1}}!", rodape: "CarboZé", exemplos: ["Lucas"],
      botoes: [{ tipo: "URL", texto: "Comprar", destino: "https://x.com" }, { tipo: "QUICK_REPLY", texto: "Sim", destino: "" }] });
    expect(modeloDosComponentes([{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "x" }]).midia).toBe("IMAGE");
  });
});
