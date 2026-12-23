import { describe, it, expect, vi } from "vitest";
import {
  MINUTOS_DO_CHECKOUT, atenderAviso, atenderCobranca, baseDoAsaas, corpoDoCheckout, estadoDoPagamento, iguais,
  lerAvisoDoAsaas, motivoSemChave, podeEmbutir, type PortaDaCobranca, type PortaDoAviso,
} from "../../../supabase/functions/_shared/vaptPagamento";

const CONVERSA = "3f2b6c1e-8a4d-4c2b-9e1f-0a1b2c3d4e5f";
const COBRANCA = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const reserva = { id: COBRANCA, valor: 700, categoria: "Leve", nome: "Mirian Souza", telefone: "(84) 99999-0000" };
const cab = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null });

describe("pagamento do assistente: regras", () => {
  it("o ambiente vem da chave; chave estranha não chama ninguém", () => {
    expect(baseDoAsaas("$aact_prod_abc")).toBe("https://api.asaas.com/v3");
    expect(baseDoAsaas("  $aact_hmlg_abc ")).toBe("https://api-sandbox.asaas.com/v3");
    expect(baseDoAsaas("")).toBeNull();
    expect(baseDoAsaas("sk_live_123")).toBeNull();
    expect(baseDoAsaas(undefined)).toBeNull();
  });

  it("checkout de Pix: à vista, com a conversa como referência", () => {
    const c = corpoDoCheckout(CONVERSA, "Pix", reserva, "IMG") as any;
    expect(c.billingTypes).toEqual(["PIX"]);
    expect(c.chargeTypes).toEqual(["DETACHED"]);
    expect(c).not.toHaveProperty("installment");
    expect(c.externalReference).toBe(CONVERSA);
    expect(c.minutesToExpire).toBe(MINUTOS_DO_CHECKOUT);
    expect(c.items).toEqual([{ name: "Descarbonização CarboVapt", description: "Descarbonização de motor · veículo leve", quantity: 1, value: 700, imageBase64: "IMG" }]);
    expect(c.items[0].name.length).toBeLessThanOrEqual(30);
    expect(c.callback.successUrl).toMatch(/^https:\/\/carbovapt\.com\//);
    expect(c.callback.cancelUrl).toMatch(/^https:\/\/carbovapt\.com\//);
    expect(c.customerData).toEqual({ name: "Mirian Souza", phone: "84999990000" });
  });

  it("checkout de cartão: à vista ou em até 6x", () => {
    const c = corpoDoCheckout(CONVERSA, "Cartão", { ...reserva, valor: 1400, categoria: "Pesado" }, "IMG") as any;
    expect(c.billingTypes).toEqual(["CREDIT_CARD"]);
    expect(c.chargeTypes).toEqual(["DETACHED", "INSTALLMENT"]);
    expect(c.installment).toEqual({ maxInstallmentCount: 6 });
    expect(c.items[0].value).toBe(1400);
  });

  it("sem nome ou com telefone estranho, não inventa dado do cliente", () => {
    expect(corpoDoCheckout(CONVERSA, "Pix", { ...reserva, nome: null, telefone: "123" }, "IMG")).not.toHaveProperty("customerData");
    expect((corpoDoCheckout(CONVERSA, "Pix", { ...reserva, telefone: null }, "IMG") as any).customerData).toEqual({ name: "Mirian Souza" });
  });

  it("⚠️ só o que o Asaas chama de recebido ou confirmado é pago", () => {
    for (const s of ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"]) expect(estadoDoPagamento(s), s).toBe("pago");
    for (const s of ["PENDING", "OVERDUE", "REFUNDED", "AWAITING_RISK_ANALYSIS", "", null, undefined, "pago"]) expect(estadoDoPagamento(s as string), String(s)).toBeNull();
  });

  it("lê os avisos do Asaas", () => {
    expect(lerAvisoDoAsaas({ id: "evt_1", event: "CHECKOUT_PAID", checkout: { id: "chk_1" } }))
      .toEqual({ id: "evt_1", evento: "CHECKOUT_PAID", estado: "pago", checkoutId: "chk_1", conversa: null, pagamentoId: null });
    expect(lerAvisoDoAsaas({ id: "evt_2", event: "PAYMENT_RECEIVED", payment: { id: "pay_1", checkoutSession: "chk_1", externalReference: CONVERSA.toUpperCase(), status: "RECEIVED" } }))
      .toEqual({ id: "evt_2", evento: "PAYMENT_RECEIVED", estado: "pago", checkoutId: "chk_1", conversa: CONVERSA, pagamentoId: "pay_1" });
    expect(lerAvisoDoAsaas({ id: "evt_3", event: "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED", payment: { id: "pay_2" } })?.estado).toBe("recusado");
    expect(lerAvisoDoAsaas({ id: "evt_4", event: "PAYMENT_REPROVED_BY_RISK_ANALYSIS", payment: {} })?.estado).toBe("recusado");
    expect(lerAvisoDoAsaas({ id: "evt_5", event: "CHECKOUT_CANCELED", checkout: { id: "c" } })?.estado).toBe("cancelado");
    expect(lerAvisoDoAsaas({ id: "evt_6", event: "CHECKOUT_EXPIRED", checkout: { id: "c" } })?.estado).toBe("expirado");
    // Criado, visto, vencido, estornado: registrados, mas não mudam o estado.
    for (const e of ["PAYMENT_CREATED", "CHECKOUT_CREATED", "PAYMENT_OVERDUE", "PAYMENT_REFUNDED", "PAYMENT_CHECKOUT_VIEWED"]) {
      expect(lerAvisoDoAsaas({ id: "x", event: e, payment: { id: "p" } })?.estado, e).toBeNull();
    }
    // A referência externa só vale se for um id de conversa.
    expect(lerAvisoDoAsaas({ id: "x", event: "PAYMENT_RECEIVED", payment: { externalReference: "pedido 123" } })?.conversa).toBeNull();
    for (const ruim of [null, "texto", [], {}, { id: "x" }, { event: "PAYMENT_RECEIVED" }, { id: 1, event: "PAYMENT_RECEIVED" }]) expect(lerAvisoDoAsaas(ruim)).toBeNull();
  });

  it("abrir dentro da conversa: só se a página não proibir", () => {
    expect(podeEmbutir(cab({}))).toBe(true);
    expect(podeEmbutir(cab({ "x-frame-options": "SAMEORIGIN" }))).toBe(false);
    expect(podeEmbutir(cab({ "x-frame-options": "DENY" }))).toBe(false);
    expect(podeEmbutir(cab({ "content-security-policy": "default-src 'self'; frame-ancestors 'self'" }))).toBe(false);
    expect(podeEmbutir(cab({ "content-security-policy": "frame-ancestors 'none'" }))).toBe(false);
    expect(podeEmbutir(cab({ "content-security-policy": "frame-ancestors https://carbovapt.com" }))).toBe(true);
    expect(podeEmbutir(cab({ "content-security-policy": "frame-ancestors *" }))).toBe(true);
    expect(podeEmbutir(cab({ "content-security-policy": "default-src 'self'" }))).toBe(true);
  });

  it("comparação do token", () => {
    expect(iguais("abc", "abc")).toBe(true);
    expect(iguais("abc", "abd")).toBe(false);
    expect(iguais("abc", "abcd")).toBe(false);
    expect(iguais("", "")).toBe(false);
  });
});

const porta = (p: Partial<PortaDaCobranca> = {}) => {
  const d = {
    ligado: true, imagem: "IMG",
    resumirOrigem: vi.fn(async (ip: string) => `r(${ip})`),
    reservar: vi.fn(async () => ({ ok: true, ...reserva })),
    criarCheckout: vi.fn(async () => ({ id: "chk_1", link: "https://www.asaas.com/checkoutSession/show/chk_1" })),
    verEmbutir: vi.fn(async () => false),
    concluir: vi.fn(async () => {}),
    estado: vi.fn(async () => ({ status: "aguardando", checkout_id: "chk_1", conferir: false })),
    conferirNoAsaas: vi.fn(async () => ({ estado: null, pagamentoId: null })),
    marcar: vi.fn(async () => {}),
    ...p,
  };
  return d as typeof d & PortaDaCobranca;
};
const URL_F = "https://x.supabase.co/functions/v1/vapt-chat-cobranca";
const pedir = (corpo: unknown, origin: string | null = "https://carbovapt.com") => new Request(URL_F, {
  method: "POST", headers: { "content-type": "text/plain", ...(origin ? { origin } : {}) }, body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
});
const consultar = (q: string, origin = "https://carbovapt.com") => new Request(`${URL_F}?${q}`, { method: "GET", headers: { origin } });

describe("pagamento do assistente: abrir o checkout", () => {
  it("fora do site: 403 e nada acontece", async () => {
    const d = porta();
    expect((await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }, "https://outro.example"), d)).status).toBe(403);
    expect((await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }, null), d)).status).toBe(403);
    expect(d.reservar).not.toHaveBeenCalled();
  });

  it("pedido torto: 400, sem tocar no banco", async () => {
    const d = porta();
    for (const b of ["{", { conversa: "123", forma: "Pix" }, { conversa: CONVERSA, forma: "Boleto" }, { conversa: CONVERSA }, [1]]) {
      expect((await atenderCobranca(pedir(b), d)).status, JSON.stringify(b)).toBe(400);
    }
    expect(d.reservar).not.toHaveBeenCalled();
  });

  it("⚠️ sem a chave do Asaas no servidor: 503, e não cria nada", async () => {
    const d = porta({ ligado: false });
    const r = await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }), d);
    expect(r.status).toBe(503);
    expect(d.reservar).not.toHaveBeenCalled();
    expect(d.criarCheckout).not.toHaveBeenCalled();
  });

  it("⚠️ o valor que vai ao Asaas é o do banco, nunca o do pedido", async () => {
    const d = porta();
    const r = await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Cartão", valor: 1, value: 1, items: [{ value: 1 }] }), d);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ cobranca: COBRANCA, link: "https://www.asaas.com/checkoutSession/show/chk_1", embutir: false, valor: 700 });
    const corpo = d.criarCheckout.mock.calls[0][0] as any;
    expect(corpo.items[0].value).toBe(700);
    expect(corpo.externalReference).toBe(CONVERSA);
    expect(d.reservar).toHaveBeenCalledWith(CONVERSA, "Cartão", "r(desconhecido)");
    expect(d.concluir).toHaveBeenCalledWith(COBRANCA, expect.objectContaining({ checkoutId: "chk_1", embutir: false }));
  });

  it("conversa de teste não abre checkout", async () => {
    const d = porta({ reservar: vi.fn(async () => ({ ok: true, teste: true })) });
    const r = await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }), d);
    expect(await r.json()).toEqual({ teste: true });
    expect(d.criarCheckout).not.toHaveBeenCalled();
  });

  it("checkout ainda aberto: devolve o mesmo, não abre outro", async () => {
    const d = porta({ reservar: vi.fn(async () => ({ ok: true, reuso: true, id: COBRANCA, link: "https://www.asaas.com/c/1", embutir: true, valor: 700 })) });
    const r = await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }), d);
    expect(await r.json()).toEqual({ cobranca: COBRANCA, link: "https://www.asaas.com/c/1", embutir: true, valor: 700 });
    expect(d.criarCheckout).not.toHaveBeenCalled();
  });

  it("banco recusou (sem orçamento, limite): 409 com o motivo; já pago: 200 dizendo pago", async () => {
    const r = await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }), porta({ reservar: vi.fn(async () => ({ ok: false, motivo: "sem_orcamento" })) }));
    expect(r.status).toBe(409);
    expect((await r.json()).motivo).toBe("sem_orcamento");
    const p = await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }), porta({ reservar: vi.fn(async () => ({ ok: false, motivo: "ja_pago" })) }));
    expect(p.status).toBe(200);
    expect((await p.json()).status).toBe("pago");
  });

  it("o Asaas falhou: 502 com o motivo dele, a reserva fica como falha e nada que pareça chave sai", async () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = porta({ criarCheckout: vi.fn(async () => { throw new Error("Asaas 401 em POST /checkouts — invalid_access_token: chave $aact_prod_SEGREDO:abc== inválida"); }) });
    const r = await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }), d);
    expect(r.status).toBe(502);
    const corpo = await r.json();
    expect(corpo).toEqual({ erro: "pagamento indisponível", detalhe: "Asaas 401 em POST /checkouts — invalid_access_token: chave [chave] inválida" });
    expect(JSON.stringify(corpo)).not.toContain("SEGREDO");
    expect(d.criarCheckout).toHaveBeenCalledTimes(1);
    expect(d.concluir).toHaveBeenCalledWith(COBRANCA, expect.objectContaining({ erro: expect.stringContaining("Asaas 401") }));
    erro.mockRestore();
  });

  it("⚠️ o Asaas recusou os dados do cliente (400): tenta de novo sem eles, e o pagamento sai", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const criar = vi.fn()
      .mockRejectedValueOnce(new Error("Asaas 400 em POST /checkouts — invalid_object: telefone inválido"))
      .mockResolvedValueOnce({ id: "chk_2", link: "https://www.asaas.com/checkoutSession/show/chk_2" });
    const d = porta({ criarCheckout: criar });
    const r = await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }), d);
    expect(r.status).toBe(200);
    expect(criar).toHaveBeenCalledTimes(2);
    expect(criar.mock.calls[0][0]).toHaveProperty("customerData");
    expect(criar.mock.calls[1][0]).not.toHaveProperty("customerData");
    expect((criar.mock.calls[1][0] as any).items[0].value).toBe(700);
    expect(d.concluir).toHaveBeenCalledWith(COBRANCA, expect.objectContaining({ checkoutId: "chk_2" }));
    aviso.mockRestore();
  });

  it("recusa que não é do pedido (401, 500) não é tentada de novo; 400 duas vezes vira 502", async () => {
    const e = vi.spyOn(console, "error").mockImplementation(() => {}); const w = vi.spyOn(console, "warn").mockImplementation(() => {});
    const d5 = porta({ criarCheckout: vi.fn(async () => { throw new Error("Asaas 500 em POST /checkouts — erro"); }) });
    expect((await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }), d5)).status).toBe(502);
    expect(d5.criarCheckout).toHaveBeenCalledTimes(1);
    const d4 = porta({ criarCheckout: vi.fn(async () => { throw new Error("Asaas 400 em POST /checkouts — invalid_object: domínio não cadastrado"); }) });
    const r = await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }), d4);
    expect(r.status).toBe(502);
    expect((await r.json()).detalhe).toContain("domínio não cadastrado");
    expect(d4.criarCheckout).toHaveBeenCalledTimes(2);
    e.mockRestore(); w.mockRestore();
  });

  it("o motivo sai sem chave e curto", () => {
    expect(motivoSemChave("a $aact_hmlg_000:zz== b")).toBe("a [chave] b");
    expect(motivoSemChave("x".repeat(500)).length).toBe(240);
  });

  it("link que não é https não vai para o cliente", async () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await atenderCobranca(pedir({ conversa: CONVERSA, forma: "Pix" }), porta({ criarCheckout: vi.fn(async () => ({ id: "c", link: "javascript:alert(1)" })) }));
    expect(r.status).toBe(502);
    erro.mockRestore();
  });
});

describe("pagamento do assistente: já pagou?", () => {
  it("devolve o estado guardado", async () => {
    const r = await atenderCobranca(consultar(`conversa=${CONVERSA}&cobranca=${COBRANCA}`), porta({ estado: vi.fn(async () => ({ status: "pago" })) }));
    expect(await r.json()).toEqual({ status: "pago" });
  });

  it("⚠️ aviso atrasado: pergunta ao Asaas e marca pago com o que ELE disse", async () => {
    const d = porta({
      estado: vi.fn(async () => ({ status: "aguardando", checkout_id: "chk_1", conferir: true })),
      conferirNoAsaas: vi.fn(async () => ({ estado: "pago" as const, pagamentoId: "pay_9" })),
    });
    const r = await atenderCobranca(consultar(`conversa=${CONVERSA}&cobranca=${COBRANCA}`), d);
    expect(await r.json()).toEqual({ status: "pago" });
    expect(d.marcar).toHaveBeenCalledWith("chk_1", CONVERSA, "pago", "pay_9");
  });

  it("Asaas fora do ar na conferência: continua aguardando, sem erro para o chat", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const d = porta({
      estado: vi.fn(async () => ({ status: "aguardando", checkout_id: "chk_1", conferir: true })),
      conferirNoAsaas: vi.fn(async () => { throw new Error("timeout"); }),
    });
    const r = await atenderCobranca(consultar(`conversa=${CONVERSA}&cobranca=${COBRANCA}`), d);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ status: "aguardando" });
    expect(d.marcar).not.toHaveBeenCalled();
    aviso.mockRestore();
  });

  it("ids tortos: 400", async () => {
    expect((await atenderCobranca(consultar(`conversa=1&cobranca=${COBRANCA}`), porta())).status).toBe(400);
    expect((await atenderCobranca(consultar(`conversa=${CONVERSA}`), porta())).status).toBe(400);
  });
});

describe("pagamento do assistente: o aviso do Asaas", () => {
  const TOKEN = "um-token-com-mais-de-trinta-e-dois-caracteres";
  const dep = (p: Partial<PortaDoAviso> = {}) => {
    const d = { token: TOKEN, registrar: vi.fn(async () => true), marcar: vi.fn(async () => {}), ...p };
    return d as typeof d & PortaDoAviso;
  };
  const aviso = (corpo: unknown, token: string | null = TOKEN, method = "POST") => new Request("https://x.supabase.co/functions/v1/asaas-webhook", {
    method, headers: token === null ? {} : { "asaas-access-token": token }, body: method === "POST" ? (typeof corpo === "string" ? corpo : JSON.stringify(corpo)) : undefined,
  });
  const PAGO = { id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1", checkoutSession: "chk_1", status: "RECEIVED" } };

  it("⚠️ segredo ausente no servidor FECHA (500); token errado ou faltando é 401", async () => {
    const e = vi.spyOn(console, "error").mockImplementation(() => {}); const w = vi.spyOn(console, "warn").mockImplementation(() => {});
    const semSegredo = dep({ token: "" });
    expect((await atenderAviso(aviso(PAGO, ""), semSegredo)).status).toBe(500);
    expect((await atenderAviso(aviso(PAGO), semSegredo)).status).toBe(500);
    const d = dep();
    expect((await atenderAviso(aviso(PAGO, "errado"), d)).status).toBe(401);
    expect((await atenderAviso(aviso(PAGO, null), d)).status).toBe(401);
    expect(d.registrar).not.toHaveBeenCalled();
    expect(semSegredo.marcar).not.toHaveBeenCalled();
    e.mockRestore(); w.mockRestore();
  });

  it("pago: registra e marca, e responde 200", async () => {
    const d = dep();
    const r = await atenderAviso(aviso(PAGO), d);
    expect(r.status).toBe(200);
    expect(d.marcar).toHaveBeenCalledWith("chk_1", null, "pago", "pay_1");
  });

  it("aviso repetido não marca de novo, e ainda é 200", async () => {
    const d = dep({ registrar: vi.fn(async () => false) });
    const r = await atenderAviso(aviso(PAGO), d);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, repetido: true });
    expect(d.marcar).not.toHaveBeenCalled();
  });

  it("⚠️ o que não interessa ou não dá para ler volta 200 (senão o Asaas pausa a fila)", async () => {
    const d = dep();
    expect((await atenderAviso(aviso({ id: "evt_9", event: "PAYMENT_CREATED", payment: { id: "p" } }), d)).status).toBe(200);
    expect((await atenderAviso(aviso("{quebrado"), d)).status).toBe(200);
    expect((await atenderAviso(aviso({ sem: "id" }), d)).status).toBe(200);
    expect(d.marcar).not.toHaveBeenCalled();
  });

  it("banco fora: 500, para o Asaas tentar de novo", async () => {
    const e = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await atenderAviso(aviso(PAGO), dep({ registrar: vi.fn(async () => { throw new Error("fora"); }) }))).status).toBe(500);
    e.mockRestore();
  });

  it("só POST", async () => {
    expect((await atenderAviso(aviso(null, TOKEN, "GET"), dep())).status).toBe(405);
  });
});
