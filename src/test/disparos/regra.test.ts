import { describe, it, expect } from "vitest";
import {
  classificarEnvio, comCabecalhoDeImagem, imagemDoCabecalho, primeiroNome, renderizar, suporteDoModelo, variaveisDoCorpo,
} from "../../../supabase/functions/_shared/disparoRegra";
import { montarPayload } from "../../../supabase/functions/_shared/metaTemplate";

describe("disparos: variáveis do corpo", () => {
  it("acha na ordem, sem repetir, por número ou por nome", () => {
    expect(variaveisDoCorpo("Oi, {{1}}! Seu link: {{2}}. Até, {{1}}.")).toEqual(["1", "2"]);
    expect(variaveisDoCorpo("Oi, {{ primeiro_nome }}!")).toEqual(["primeiro_nome"]);
    expect(variaveisDoCorpo("Sem variável")).toEqual([]);
    expect(variaveisDoCorpo(null)).toEqual([]);
  });
  it("renderiza o que o cliente leu e deixa à vista o que faltou", () => {
    expect(renderizar("Oi, {{1}}! {{2}}", { "1": "Lucas" })).toBe("Oi, Lucas! {{2}}");
    expect(renderizar("Oi, {{nome}}!", { nome: "Ana" })).toBe("Oi, Ana!");
  });
  it("primeiro nome sem gritar", () => {
    expect(primeiroNome("MARIA DA SILVA")).toBe("Maria");
    expect(primeiroNome("  joão ")).toBe("João");
    expect(primeiroNome(null)).toBe("");
  });
});

describe("disparos: o payload é o que a Meta espera", () => {
  it("modelo com {{1}} = nome sai POSICIONAL, igual ao exemplo do painel", () => {
    const m = montarPayload("5584900000000", "carboze_noronha_ultima_chamada", "pt_BR",
      [{ nome: "1", de: "primeiro_nome", fallback: "tudo bem" }] as never, { primeiro_nome: "Lucas" }, null);
    expect(m.faltando).toEqual([]);
    expect((m.body as { template: unknown }).template).toEqual({
      name: "carboze_noronha_ultima_chamada",
      language: { code: "pt_BR" },
      components: [{ type: "body", parameters: [{ type: "text", text: "Lucas" }] }],
    });
  });
  it("sem nome usa a reserva; sem reserva, falta", () => {
    const com = montarPayload("5584900000000", "m", "pt_BR",
      [{ nome: "1", de: "primeiro_nome", fallback: "tudo bem" }] as never, { primeiro_nome: "" }, null);
    expect(com.valores).toEqual({ "1": "tudo bem" });
    const sem = montarPayload("5584900000000", "m", "pt_BR",
      [{ nome: "1", de: "primeiro_nome" }] as never, { primeiro_nome: "" }, null);
    expect(sem.faltando).toEqual(["1"]);
  });
  it("texto fixo é a reserva de uma origem que não existe", () => {
    const m = montarPayload("5584900000000", "m", "pt_BR",
      [{ nome: "1", de: "primeiro_nome", fallback: "tudo bem" }, { nome: "2", de: "fixo", fallback: "NORONHA10" }] as never,
      { primeiro_nome: "Ana" }, null);
    expect(m.valores).toEqual({ "1": "Ana", "2": "NORONHA10" });
  });
});

describe("disparos: quais modelos a tela consegue enviar", () => {
  const corpo = { type: "BODY", text: "Oi, {{1}}!" };
  it("só corpo, rodapé e botões fixos: pode", () => {
    expect(suporteDoModelo([corpo]).ok).toBe(true);
    expect(suporteDoModelo([{ type: "HEADER", format: "TEXT", text: "Última chamada" }, corpo, { type: "FOOTER", text: "CarboZé" },
      { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Quero" }, { type: "URL", text: "Ver", url: "https://carboze.com.br/noronha" }] }]).ok).toBe(true);
  });
  it("cabeçalho de imagem com a imagem de exemplo: sim, e o envio leva a imagem", () => {
    const topo = { type: "HEADER", format: "IMAGE", example: { header_handle: ["https://scontent.whatsapp.net/v/abc.jpg?oe=1"] } };
    expect(suporteDoModelo([topo, corpo]).ok).toBe(true);
    expect(imagemDoCabecalho([topo, corpo])).toBe("https://scontent.whatsapp.net/v/abc.jpg?oe=1");
    expect(imagemDoCabecalho([{ type: "HEADER", format: "IMAGE" }, corpo])).toBeNull();
    expect(imagemDoCabecalho([{ type: "HEADER", format: "IMAGE", example: { header_handle: ["javascript:x"] } }])).toBeNull();
    expect(imagemDoCabecalho([{ type: "HEADER", format: "TEXT", text: "Oi" }, corpo])).toBeNull();
    expect(imagemDoCabecalho([corpo])).toBeNull();
    expect(imagemDoCabecalho(null)).toBeNull();
    const envio = { to: "5584999990000", type: "template",
      template: { name: "m", language: { code: "pt_BR" }, components: [{ type: "body", parameters: [{ type: "text", text: "Ana" }] }] } };
    const com = comCabecalhoDeImagem(envio, { id: "123" });
    expect(com.template.components).toEqual([
      { type: "header", parameters: [{ type: "image", image: { id: "123" } }] },
      { type: "body", parameters: [{ type: "text", text: "Ana" }] },
    ]);
    expect(envio.template.components).toHaveLength(1);
    const semCorpo = comCabecalhoDeImagem({ template: { name: "m", language: { code: "pt_BR" } } } as any, { link: "https://x.y/i.jpg" });
    expect(semCorpo.template.components).toEqual([{ type: "header", parameters: [{ type: "image", image: { link: "https://x.y/i.jpg" } }] }]);
  });
  it("cabeçalho com mídia, cabeçalho com variável e link variável: não", () => {
    expect(suporteDoModelo([{ type: "HEADER", format: "IMAGE" }, corpo])).toEqual({ ok: false, motivo: "o cabeçalho é imagem" });
    expect(suporteDoModelo([{ type: "HEADER", format: "VIDEO", example: { header_handle: ["https://x.y/v.mp4"] } }, corpo]).ok).toBe(false);
    expect(suporteDoModelo([{ type: "HEADER", format: "TEXT", text: "Oi {{1}}" }, corpo]).ok).toBe(false);
    expect(suporteDoModelo([corpo, { type: "BUTTONS", buttons: [{ type: "URL", url: "https://x.com/{{1}}" }] }]).motivo).toBe("tem botão com link variável");
    expect(suporteDoModelo([corpo, { type: "BUTTONS", buttons: [{ type: "COPY_CODE" }] }]).ok).toBe(false);
    expect(suporteDoModelo([]).ok).toBe(false);
    expect(suporteDoModelo(null).ok).toBe(false);
  });
});

describe("disparos: o que fazer com a recusa da Meta", () => {
  it("soluço volta à fila", () => {
    expect(classificarEnvio(0, null)).toBe("repetir");
    expect(classificarEnvio(503, null)).toBe("repetir");
    expect(classificarEnvio(400, 130429)).toBe("repetir");
    expect(classificarEnvio(400, 2)).toBe("repetir");
  });
  it("erro do modelo, do token ou da conta pausa o disparo", () => {
    for (const c of [132001, 132000, 132012, 132015, 190, 131042, 131048, 368]) {
      expect(classificarEnvio(400, c)).toBe("disparo");
    }
    expect(classificarEnvio(401, null)).toBe("disparo");
    expect(classificarEnvio(400, 100, "Template name does not exist in the translation")).toBe("disparo");
  });
  it("erro daquela pessoa marca e segue", () => {
    expect(classificarEnvio(400, 131026)).toBe("pessoa");
    expect(classificarEnvio(400, 131049)).toBe("pessoa");
    expect(classificarEnvio(400, 131050)).toBe("pessoa");
    expect(classificarEnvio(400, 100, "Invalid parameter")).toBe("pessoa");
  });
});
