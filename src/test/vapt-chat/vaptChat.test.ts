import { describe, it, expect, vi } from "vitest";
import {
  ETAPAS, TETO_DO_CORPO, TIPOS_DE_EVENTO, atender, ipDaChamada, limparEvento, origemDoSite,
  type Dependencias, type EventoLimpo,
} from "../../../supabase/functions/_shared/vaptChat";

const CONVERSA = "3f2b6c1e-8a4d-4c2b-9e1f-0a1b2c3d4e5f";
const cliente = {
  nomeCompleto: "Mirian Souza", nome: "Mirian", whatsapp: "(84) 99999-0000",
  tipoVeiculo: "Carro ou caminhonete", modelo: "Fox", ano: "2014", categoria: "Leve", valor: 700,
  combustivel: "Flex", centro: { nome: "Estúdio Carbo", cidade: "Natal", uf: "RN" }, cidade: "Natal/RN",
  pagamento: "", pago: true, semana: "", periodo: "", notaFiscal: null, teste: false,
};
const evento = (tipo: string, dados: unknown, extra: Record<string, unknown> = {}) => ({
  tipo, dados, conversa: CONVERSA, teste: false, quando: "2026-12-23T15:00:00.000Z",
  pagina: "https://carbovapt.com/?fbclid=abc123#licenciado", ...extra,
});
const limpo = (bruto: unknown): EventoLimpo => {
  const r = limparEvento(bruto);
  if (!r.ok) throw new Error(r.erro);
  return r.evento;
};

describe("assistente do site: de onde o chat pode chamar", () => {
  it("aceita só as origens do site, exatas", () => {
    expect(origemDoSite("https://carbovapt.com")).toBe("https://carbovapt.com");
    expect(origemDoSite("https://www.carbovapt.com.br")).toBe("https://www.carbovapt.com.br");
    expect(origemDoSite("https://carbovapt.com.evil.example")).toBeNull();
    expect(origemDoSite("http://carbovapt.com")).toBeNull();
    expect(origemDoSite("https://carbovapt.com/")).toBeNull();
    expect(origemDoSite(null)).toBeNull();
    expect(origemDoSite("")).toBeNull();
  });
});

describe("assistente do site: o evento é limpo antes de gravar", () => {
  it("recusa o que não é evento", () => {
    expect(limparEvento(null)).toEqual({ ok: false, erro: "corpo inválido" });
    expect(limparEvento([1, 2])).toEqual({ ok: false, erro: "corpo inválido" });
    expect(limparEvento(evento("contato_informado", cliente, { conversa: "123" }))).toEqual({ ok: false, erro: "conversa inválida" });
    expect(limparEvento(evento("apagar_tudo", cliente))).toEqual({ ok: false, erro: "tipo de evento desconhecido" });
    for (const tipo of ["__proto__", "constructor", "toString"]) {
      expect(limparEvento(evento(tipo, cliente)), tipo).toEqual({ ok: false, erro: "tipo de evento desconhecido" });
    }
  });

  it("todo tipo aceito tem etapa conhecida", () => {
    for (const t of TIPOS_DE_EVENTO) {
      const e = limpo(evento(t, t === "ficha_licenciamento" ? {} : cliente));
      expect(ETAPAS[e.retrato.etapa], t).toBeTypeOf("number");
      expect(e.retrato.ordem).toBe(ETAPAS[e.retrato.etapa]);
    }
  });

  it("guarda o contato e o retrato do cliente", () => {
    const e = limpo(evento("orcamento_apresentado", cliente));
    expect(e.conversa).toBe(CONVERSA);
    expect(e.retrato).toMatchObject({
      tipo_conversa: "cliente", etapa: "orcamento", ordem: 30, nome: "Mirian Souza",
      telefone: "(84) 99999-0000", centro: "Estúdio Carbo", cidade: "Natal/RN", valor: 700, abriu_whatsapp: false,
    });
    expect(e.dados).toMatchObject({ modelo: "Fox", centro: { nome: "Estúdio Carbo", cidade: "Natal", uf: "RN" } });
  });

  it("⚠️ pago NUNCA vem do chat: o evento do navegador só informa", () => {
    const e = limpo(evento("pagamento_aprovado", { ...cliente, pago: true }));
    expect(e.retrato.etapa).toBe("pagamento_informado");
    expect(e.dados).not.toHaveProperty("pago");
    expect(e.retrato).not.toHaveProperty("pago");
    expect(JSON.stringify(e.retrato.dados)).not.toContain("pago");
  });

  it("⚠️ a etapa é do tipo do evento, não do que o corpo diz", () => {
    const e = limpo(evento("contato_informado", { ...cliente, etapa: "confirmacao", ordem: 999 }, { etapa: "confirmacao" }));
    expect(e.retrato.etapa).toBe("contato");
    expect(e.retrato.ordem).toBe(10);
  });

  it("descarta campo desconhecido e corta o que passa do teto", () => {
    const e = limpo(evento("contato_informado", {
      ...cliente, nomeCompleto: "A".repeat(500), segredo: "x", centro: { nome: "C", admin: true },
      valor: 1e12, whatsapp: "84\u0000999990000",
    }));
    expect((e.dados.nomeCompleto as string).length).toBe(120);
    expect(e.dados).not.toHaveProperty("segredo");
    expect(e.dados.centro).toEqual({ nome: "C" });
    expect(e.dados).not.toHaveProperty("valor");
    expect(e.retrato.valor).toBeNull();
    expect(e.dados.whatsapp).toBe("84999990000");
  });

  it("valor que não é número não entra", () => {
    for (const valor of ["700; drop table", -1, NaN, {}, [700]]) {
      expect(limpo(evento("orcamento_apresentado", { ...cliente, valor })).retrato.valor, String(valor)).toBeNull();
    }
    expect(limpo(evento("orcamento_apresentado", { ...cliente, valor: "1400" })).retrato.valor).toBe(1400);
  });

  it("a página fica sem a query string (pode trazer identificador de anúncio)", () => {
    expect(limpo(evento("contato_informado", cliente)).pagina).toBe("https://carbovapt.com/");
    expect(limpo(evento("contato_informado", cliente, { pagina: "não é url" })).pagina).toBeNull();
  });

  it("hora ilegível vira nula em vez de derrubar", () => {
    expect(limpo(evento("contato_informado", cliente, { quando: "ontem" })).quando).toBeNull();
    expect(limpo(evento("contato_informado", cliente)).quando).toBe("2026-12-23T15:00:00.000Z");
  });

  it("nota fiscal: documento só com dígitos e o e-mail vai para o retrato", () => {
    const e = limpo(evento("nota_fiscal", {
      ...cliente,
      notaFiscal: { tipo: "CPF", nome: "Mirian Souza", doc: "529.982.247-25", email: "mirian@exemplo.com.br", endereco: "Rua das Flores, 120", contato: "(84) 99999-0000", extra: 1 },
    }));
    expect(e.dados.notaFiscal).toEqual({
      tipo: "CPF", nome: "Mirian Souza", doc: "52998224725", email: "mirian@exemplo.com.br",
      endereco: "Rua das Flores, 120", contato: "(84) 99999-0000",
    });
    expect(e.retrato.email).toBe("mirian@exemplo.com.br");
    expect(e.retrato.etapa).toBe("nota_fiscal");
  });

  it("fim da conversa: agenda vira resumo pronto, dúvida vira dúvida com o texto dela", () => {
    const agenda = limpo(evento("resumo_pronto", { tipo: "agenda", cliente, linhas: ["Nome: Mirian Souza", "Pagamento: Pix"] }));
    expect(agenda.retrato).toMatchObject({ etapa: "resumo_pronto", ordem: 80, nome: "Mirian Souza", duvida: null });
    expect(agenda.dados).toMatchObject({ encerramento: "agenda", linhas: ["Nome: Mirian Souza", "Pagamento: Pix"] });

    const duvida = limpo(evento("resumo_pronto", { tipo: "duvida", cliente, linhas: ["Nome: Mirian Souza", "Dúvida: Posso fazer com kit gás?"] }));
    expect(duvida.retrato).toMatchObject({ etapa: "duvida", ordem: 35, duvida: "Posso fazer com kit gás?" });

    const auto = limpo(evento("confirmacao_whatsapp", { tipo: "agenda", cliente, linhas: [] }));
    expect(auto.retrato.etapa).toBe("confirmacao");
  });

  it("ficha de licenciamento: vira conversa de licenciamento com o contato", () => {
    const e = limpo(evento("ficha_licenciamento", {
      nome: "Carlos", emp: "Auto Center Seridó", cid: "Caicó/RN", tel: "(84) 98888-7777", mail: "carlos@exemplo.com.br",
      tempo: "3 a 5 anos", ig: "@autocenter", dia: "6 a 15", tipos: ["Carros", "Caminhonetes", 7, ""], equipe: "1 a 5",
      desc: "Não", tipo: "Preventivos", desafio: "Mão de obra", senha: "123",
    }));
    expect(e.retrato).toMatchObject({
      tipo_conversa: "licenciamento", etapa: "ficha", nome: "Carlos", telefone: "(84) 98888-7777",
      email: "carlos@exemplo.com.br", cidade: "Caicó/RN",
    });
    expect(e.dados).toMatchObject({ empresa: "Auto Center Seridó", tiposDeVeiculo: ["Carros", "Caminhonetes", "7"] });
    expect(e.dados).not.toHaveProperty("senha");
    expect(e.retrato.dados).toHaveProperty("ficha");
  });

  it("ficha começada e largada: já é conversa de licenciamento, antes da ficha inteira", () => {
    const e = limpo(evento("ficha_iniciada", { nome: "Carlos", emp: "Auto Center Seridó", cid: "Caicó/RN", tel: "(84) 98888-7777" }));
    expect(e.retrato).toMatchObject({
      tipo_conversa: "licenciamento", etapa: "ficha_iniciada", ordem: 85, nome: "Carlos", telefone: "(84) 98888-7777", cidade: "Caicó/RN",
    });
    expect(e.retrato.dados).toEqual({ ficha: { nome: "Carlos", empresa: "Auto Center Seridó", cidade: "Caicó/RN", whatsapp: "(84) 98888-7777" } });
    expect(ETAPAS.ficha_iniciada).toBeLessThan(ETAPAS.ficha);
  });

  it("botão do WhatsApp: marca que abriu e NÃO mexe na etapa", () => {
    const e = limpo(evento("whatsapp_botao", { numero: "5584981747452", texto: "Olá! Quero garantir meu agendamento." }));
    expect(e.retrato).toMatchObject({ abriu_whatsapp: true, etapa: "inicio", ordem: 0, tipo_conversa: null });
    expect(e.retrato.dados).toEqual({ mensagemDoWhatsapp: "Olá! Quero garantir meu agendamento." });
  });

  it("link do checkout só entra se for https", () => {
    expect(limpo(evento("checkout_aberto", { ...cliente, forma: "Pix", link: "https://www.asaas.com/c/abc" })).dados.link).toBe("https://www.asaas.com/c/abc");
    expect(limpo(evento("checkout_aberto", { ...cliente, forma: "Pix", link: "javascript:alert(1)" })).dados).not.toHaveProperty("link");
  });

  it("marca de teste só com true de verdade", () => {
    expect(limpo(evento("contato_informado", cliente, { teste: true })).teste).toBe(true);
    expect(limpo(evento("contato_informado", cliente, { teste: "true" })).teste).toBe(false);
  });
});

describe("assistente do site: a resposta HTTP", () => {
  const dep = (registrar: Dependencias["registrar"] = async () => ({ ok: true })) => ({
    registrar: vi.fn(registrar),
    resumirOrigem: vi.fn(async (ip: string) => `resumo(${ip})`),
  });
  const chamada = (corpo: unknown, init: { origin?: string | null; method?: string; headers?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { "content-type": "text/plain;charset=UTF-8", ...init.headers };
    if (init.origin !== null) headers.origin = init.origin ?? "https://carbovapt.com";
    const method = init.method ?? "POST";
    return new Request("https://exemplo.supabase.co/functions/v1/vapt-chat-eventos", {
      method, headers, body: method === "POST" ? (typeof corpo === "string" ? corpo : JSON.stringify(corpo)) : undefined,
    });
  };

  it("⚠️ fora do site: 403, e nada é gravado", async () => {
    for (const origin of [null, "https://outro.example", "https://carbovapt.com.evil.example"]) {
      const d = dep();
      const r = await atender(chamada(evento("contato_informado", cliente), { origin }), d);
      expect(r.status, String(origin)).toBe(403);
      expect(r.headers.get("access-control-allow-origin")).toBeNull();
      expect(d.registrar).not.toHaveBeenCalled();
    }
  });

  it("preflight do navegador: 204 com a origem de volta", async () => {
    const r = await atender(chamada(null, { method: "OPTIONS", origin: "https://www.carbovapt.com" }), dep());
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-origin")).toBe("https://www.carbovapt.com");
    expect(r.headers.get("access-control-allow-methods")).toContain("POST");
  });

  it("só POST", async () => {
    expect((await atender(chamada(null, { method: "GET" }), dep())).status).toBe(405);
    expect((await atender(chamada(null, { method: "PUT" }), { ...dep(), confirmacao: async () => ({ agenda: true, consultor: true }) })).status).toBe(405);
  });

  it("GET: diz ao chat se a mensagem automática no WhatsApp está valendo; na dúvida, não está", async () => {
    const pergunta = (confirmacao: () => Promise<any>, origin = "https://carbovapt.com") =>
      atender(new Request("https://x.supabase.co/functions/v1/vapt-chat-eventos", { method: "GET", headers: { origin } }), { ...dep(), confirmacao });
    const r = await pergunta(async () => ({ agenda: true, consultor: false }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ confirmacao: { agenda: true, consultor: false } });
    expect(r.headers.get("access-control-allow-origin")).toBe("https://carbovapt.com");
    // Valor que não é exatamente `true` não liga nada.
    expect(await (await pergunta(async () => ({ agenda: "sim", consultor: 1 }))).json()).toEqual({ confirmacao: { agenda: false, consultor: false } });
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await (await pergunta(async () => { throw new Error("banco fora"); })).json()).toEqual({ confirmacao: { agenda: false, consultor: false } });
    aviso.mockRestore();
    expect((await pergunta(async () => ({ agenda: true, consultor: true }), "https://outro.example")).status).toBe(403);
  });

  it("grava o evento limpo, com o resumo de quem chamou (nunca o IP)", async () => {
    const d = dep();
    const r = await atender(chamada(evento("contato_informado", cliente), { headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" } }), d);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    expect(r.headers.get("access-control-allow-origin")).toBe("https://carbovapt.com");
    expect(d.resumirOrigem).toHaveBeenCalledWith("203.0.113.7");
    const [gravado, origem] = d.registrar.mock.calls[0];
    expect(origem).toBe("resumo(203.0.113.7)");
    expect(gravado.tipo).toBe("contato_informado");
    expect(gravado.retrato.nome).toBe("Mirian Souza");
  });

  it("corpo grande demais: 413, declarado ou não", async () => {
    const grande = "x".repeat(TETO_DO_CORPO + 1);
    const d = dep();
    expect((await atender(chamada(grande, { headers: { "content-length": String(grande.length) } }), d)).status).toBe(413);
    expect((await atender(chamada(grande, { headers: { "content-length": "10" } }), d)).status).toBe(413);
    expect(d.registrar).not.toHaveBeenCalled();
  });

  it("JSON quebrado e evento inválido: 400", async () => {
    expect((await atender(chamada("{não é json"), dep())).status).toBe(400);
    const r = await atender(chamada(evento("inventado", cliente)), dep());
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ erro: "tipo de evento desconhecido" });
  });

  it("freio do banco recusou: 429 com o motivo", async () => {
    const r = await atender(chamada(evento("contato_informado", cliente)), dep(async () => ({ ok: false, motivo: "limite_da_origem" })));
    expect(r.status).toBe(429);
    expect(await r.json()).toMatchObject({ motivo: "limite_da_origem" });
  });

  it("banco fora: 500 sem vazar o erro nem dado de cliente", async () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await atender(chamada(evento("contato_informado", cliente)), dep(async () => { throw new Error("relation does not exist"); }));
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ erro: "não foi possível registrar" });
    expect(JSON.stringify(erro.mock.calls)).not.toContain("Mirian");
    erro.mockRestore();
  });

  it("quem chamou: o endereço que a borda põe vence o que o cliente manda", () => {
    const req = (h: Record<string, string>) => new Request("https://x.example", { method: "POST", headers: h });
    expect(ipDaChamada(req({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(ipDaChamada(req({ "x-forwarded-for": "203.0.113.8, 10.0.0.1" }))).toBe("203.0.113.8");
    expect(ipDaChamada(req({ "cf-connecting-ip": "  " }))).toBe("desconhecido");
    expect(ipDaChamada(req({}))).toBe("desconhecido");
  });
});
