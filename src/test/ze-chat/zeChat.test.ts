import { describe, it, expect, vi } from "vitest";
import {
  TETO_DO_CORPO, atender, limparEnvio, origemDoZe, separarCidade, telefoneDoBrasil, type Dependencias,
} from "../../../supabase/functions/_shared/zeChat";

const CONVERSA = "3f2b6c1e-8a4d-4c2b-9e1f-0a1b2c3d4e5f";
const SITE = "https://assistente.grupocarbo.com.br";
const parceiro = (extra: Record<string, unknown> = {}) => ({
  caminho: "parceiro", conversa: CONVERSA, nome: "Rita Almeida", cidade: "Caicó/RN",
  whatsapp: "(84) 98888-7777", perfil: "est", pagina: `${SITE}/?fbclid=abc`, ...extra,
});
const chamada = (corpo: unknown, init: { origin?: string | null; method?: string } = {}) => {
  const headers = new Headers({ "cf-connecting-ip": "203.0.113.9" });
  const origin = init.origin === undefined ? SITE : init.origin;
  if (origin) headers.set("origin", origin);
  const method = init.method ?? "POST";
  return new Request("https://x.supabase.co/functions/v1/ze-chat-lead", {
    method, headers,
    body: method === "POST" ? (typeof corpo === "string" ? corpo : JSON.stringify(corpo)) : undefined,
  });
};
const dep = (r: { ok: boolean; motivo?: string } | Error = { ok: true }) => ({
  registrar: vi.fn(async () => { if (r instanceof Error) throw r; return r; }),
  resumirOrigem: vi.fn(async () => "resumo"),
}) satisfies Dependencias;

describe("Zé: de onde pode chamar", () => {
  it("aceita o domínio e os endereços da Vercel do projeto", () => {
    for (const o of [SITE, "https://asistente.grupocarbo.com.br", "https://landing-grupocarbo.vercel.app",
      "https://landing-grupocarbo-git-claude-x-time.vercel.app"]) expect(origemDoZe(o)).toBe(o);
  });
  it("recusa o resto", () => {
    for (const o of [null, "", "http://assistente.grupocarbo.com.br", `${SITE}.evil.example`,
      "https://outro.vercel.app", "https://landing-grupocarboX.vercel.app",
      "https://landing-grupocarbo.vercel.app.evil.example"]) expect(origemDoZe(o)).toBeNull();
  });
});

describe("Zé: o envio é limpo", () => {
  it("lê nome, cidade, UF, telefone, perfil e página sem a query", () => {
    const r = limparEnvio(parceiro({ intruso: "x" }));
    expect(r).toEqual({ ok: true, envio: {
      conversa: CONVERSA, nome: "Rita Almeida", cidade: "Caicó", uf: "RN", telefone: "(84) 98888-7777",
      perfil: "Tenho estabelecimento comercial", segmento: "pdv_carboze", pagina: `${SITE}/`,
      dados: { nome: "Rita Almeida", cidade: "Caicó/RN", whatsapp: "(84) 98888-7777", perfil: "Tenho estabelecimento comercial" },
    } });
  });
  it("recusa o que falta ou não é conhecido", () => {
    expect(limparEnvio(null).ok).toBe(false);
    expect(limparEnvio(parceiro({ caminho: "sac" }))).toEqual({ ok: false, erro: "caminho desconhecido" });
    expect(limparEnvio(parceiro({ conversa: "1" }))).toEqual({ ok: false, erro: "conversa inválida" });
    expect(limparEnvio(parceiro({ nome: " \n " }))).toEqual({ ok: false, erro: "nome vazio" });
    expect(limparEnvio(parceiro({ whatsapp: "123" }))).toEqual({ ok: false, erro: "whatsapp inválido" });
    expect(limparEnvio(parceiro({ perfil: "constructor" }))).toEqual({ ok: false, erro: "perfil desconhecido" });
  });
  it("corta texto comprido e tira quebra de linha", () => {
    const r = limparEnvio(parceiro({ nome: "Ana\nMaria " + "x".repeat(300) }));
    expect(r.ok && r.envio.nome.startsWith("Ana Maria")).toBe(true);
    expect(r.ok && r.envio.nome.length).toBe(120);
  });
  it("separa cidade e UF", () => {
    expect(separarCidade("Natal/RN")).toEqual({ cidade: "Natal", uf: "RN" });
    expect(separarCidade("natal - rn")).toEqual({ cidade: "natal", uf: "RN" });
    expect(separarCidade("natal rn")).toEqual({ cidade: "natal", uf: "RN" });
    expect(separarCidade("São Paulo, SP")).toEqual({ cidade: "São Paulo", uf: "SP" });
    expect(separarCidade("Remanso Se")).toEqual({ cidade: "Remanso Se", uf: null });
    expect(separarCidade("Natal")).toEqual({ cidade: "Natal", uf: null });
    expect(separarCidade("Natal/XX")).toEqual({ cidade: "Natal/XX", uf: null });
  });
  it("telefone com e sem 55, fixo e celular", () => {
    expect(telefoneDoBrasil("+55 84 98888-7777")).toBe("(84) 98888-7777");
    expect(telefoneDoBrasil("5532221100")).toBe("(55) 3222-1100");
    expect(telefoneDoBrasil("84 3222-1100")).toBe("(84) 3222-1100");
    expect(telefoneDoBrasil(84988887777)).toBeNull();
  });
});

describe("Zé: a resposta", () => {
  it("200 só depois de gravar", async () => {
    const d = dep();
    const r = await atender(chamada(parceiro()), d);
    expect(r.status).toBe(200);
    expect(r.headers.get("access-control-allow-origin")).toBe(SITE);
    expect(d.resumirOrigem).toHaveBeenCalledWith("203.0.113.9");
    expect(d.registrar).toHaveBeenCalledTimes(1);
  });
  it("freio vira 429 e erro do banco vira 500, nunca 200", async () => {
    expect((await atender(chamada(parceiro()), dep({ ok: false, motivo: "limite_da_origem" }))).status).toBe(429);
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await atender(chamada(parceiro()), dep(new Error("caiu")))).status).toBe(500);
    expect(JSON.stringify(erro.mock.calls)).not.toContain("Rita");
    erro.mockRestore();
  });
  it("recusa origem, método, JSON e tamanho sem gravar", async () => {
    const d = dep();
    expect((await atender(chamada(parceiro(), { origin: "https://evil.example" }), d)).status).toBe(403);
    expect((await atender(chamada(parceiro(), { origin: null }), d)).status).toBe(403);
    expect((await atender(chamada(null, { method: "GET" }), d)).status).toBe(405);
    expect((await atender(chamada(null, { method: "OPTIONS" }), d)).status).toBe(204);
    expect((await atender(chamada("{"), d)).status).toBe(400);
    expect((await atender(chamada(parceiro({ x: "y".repeat(TETO_DO_CORPO) })), d)).status).toBe(413);
    expect(d.registrar).not.toHaveBeenCalled();
  });
});
