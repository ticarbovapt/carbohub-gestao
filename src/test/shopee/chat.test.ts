// Shopee → Mensagens: os erros do envio em português, o corpo de "marcar como
// lida" e os rótulos da tela (22/12/2026).
import { describe, it, expect } from "vitest";
import { corpoMarcarLida, erroDaShopee, protegerIdsGrandes, soDigitos, MAX_TEXTO } from "../../../supabase/functions/_shared/shopeeChat";
import {
  SITUACAO, situacaoDe, previaDaMensagem, haQuanto, esperaLonga, foraDaJanelaDeEnvio, iniciais,
} from "../../../apps/atendimento/src/lib/shopeeChat";

describe("a recusa da Shopee em português", () => {
  it("comprador que bloqueou a loja sai da fila", () => {
    const e = erroDaShopee("error_blocked", "Receiver blocks the sender");
    expect(e.bloqueado).toBe(true);
    expect(e.texto).toMatch(/bloqueou a loja/);
    // a mensagem sozinha, sem o código, também é reconhecida
    expect(erroDaShopee(null, "Receiver blocks the sender").bloqueado).toBe(true);
  });
  it("a loja ter bloqueado o comprador NÃO é o mesmo caso", () => {
    const e = erroDaShopee("error_sender_block_receiver", "");
    expect(e.bloqueado).toBe(false);
    expect(e.texto).toMatch(/Desbloqueie/);
  });
  it("janela de envio, limite de 5 e mensagem repetida", () => {
    expect(erroDaShopee("user_is_forbidden", "x").texto).toMatch(/7 dias/);
    expect(erroDaShopee("reach_5_message_limit", "").texto).toMatch(/5 mensagens/);
    expect(erroDaShopee("error_business", "").texto).toMatch(/24 horas/);
  });
  it("o que vale tentar de novo", () => {
    expect(erroDaShopee("system_busy", "").tentarDeNovo).toBe(true);
    expect(erroDaShopee("exceed_send_limitaion", "").tentarDeNovo).toBe(true);
    expect(erroDaShopee("error_blocked", "").tentarDeNovo).toBe(false);
  });
  it("código desconhecido aparece cru, nunca some", () => {
    const e = erroDaShopee("coisa_nova", "detalhe");
    expect(e.texto).toBe("A Shopee recusou: coisa_nova detalhe");
    expect(erroDaShopee(null, null).texto).toBe("A Shopee recusou a mensagem.");
  });
  it("o limite de texto é o da documentação", () => { expect(MAX_TEXTO).toBe(600); });
});

describe("marcar como lida", () => {
  it("a conversa vai como número, sem perder dígito; a mensagem como texto", () => {
    expect(corpoMarcarLida("4706615164342644702", "2181170212812276081"))
      .toBe('{"conversation_id":4706615164342644702,"last_read_message_id":"2181170212812276081"}');
  });
  it("sem id de mensagem, ou com id que não é número, não monta", () => {
    expect(corpoMarcarLida("4706615164342644702", null)).toBeNull();
    expect(corpoMarcarLida("4706615164342644702", "")).toBeNull();
    expect(corpoMarcarLida('1,"x":1', "2")).toBeNull();
    expect(corpoMarcarLida("1", '2"}')).toBeNull();
  });
  it("soDigitos", () => {
    expect(soDigitos(" 123 ")).toBe("123");
    expect(soDigitos("12a")).toBeNull();
    expect(soDigitos(null)).toBeNull();
  });
  it("id grande sem aspas na resposta vira texto antes do parse", () => {
    const cru = '{"response":{"message_id":"2181170212812276081","conversation_id":4706615164342644702,"created_timestamp":1766400000}}';
    const j = JSON.parse(protegerIdsGrandes(cru));
    expect(j.response.conversation_id).toBe("4706615164342644702");
    expect(j.response.created_timestamp).toBe(1766400000);
    expect(j.response.message_id).toBe("2181170212812276081");
  });
});

describe("os rótulos da tela", () => {
  it("toda situação do banco tem rótulo; a desconhecida cai no que `esperando` diz", () => {
    for (const s of ["responder", "tratada", "bloqueada", "antiga", "so_cartao", "respondida", "sem_fala"]) {
      expect(SITUACAO[situacaoDe(s)].rotulo.length).toBeGreaterThan(0);
      expect(situacaoDe(s)).toBe(s);
    }
    expect(situacaoDe(undefined, true)).toBe("responder");
    expect(situacaoDe(null, false)).toBe("respondida");
    expect(situacaoDe("coisa_nova", true)).toBe("responder");
  });
  it("o cartão do anúncio não aparece como [produto]", () => {
    expect(previaDaMensagem({ texto: "[produto]", tipo: "item", produto: "CarboZé Kit 5 Frascos 100ml" })).toBe("Anúncio: CarboZé Kit 5 Frascos 100ml");
    expect(previaDaMensagem({ texto: "[produto]", tipo: "item" })).toBe("Abriu o chat por um anúncio");
    expect(previaDaMensagem({ texto: "[product_new]", tipo: "product_new" })).toBe("Abriu o chat por um anúncio");
    // função antiga do banco (sem o tipo): o texto entre colchetes ainda é traduzido
    expect(previaDaMensagem({ texto: "[produto]" })).toBe("Abriu o chat por um anúncio");
    expect(previaDaMensagem({ texto: "[figurinha]" })).toBe("Figurinha");
    expect(previaDaMensagem({ texto: "[pedido 261125XYZ001]", tipo: "order", pedido_sn: "261125XYZ001" })).toBe("Pedido 261125XYZ001");
    expect(previaDaMensagem({ texto: "[pedido 261125XYZ001]", tipo: "order" })).toBe("Pedido 261125XYZ001");
    expect(previaDaMensagem({ texto: "Bom dia", tipo: "text" })).toBe("Bom dia");
  });
  it("há quanto tempo, e a espera longa (12 h)", () => {
    const agora = Date.parse("2026-12-22T15:00:00Z");
    expect(haQuanto("2026-12-22T14:48:00Z", agora)).toBe("há 12 min");
    expect(haQuanto("2026-12-22T12:00:00Z", agora)).toBe("há 3 h");
    expect(haQuanto("2026-12-21T12:00:00Z", agora)).toBe("há 1 dia");
    expect(haQuanto("2026-12-17T12:00:00Z", agora)).toBe("há 5 dias");
    expect(haQuanto(null, agora)).toBe("");
    expect(esperaLonga("2026-12-22T02:00:00Z", agora)).toBe(true);
    expect(esperaLonga("2026-12-22T10:00:00Z", agora)).toBe(false);
  });
  it("a janela de envio da Shopee: os TRÊS têm de faltar", () => {
    const agora = Date.parse("2026-12-22T15:00:00Z");
    const velho = "2026-12-01T10:00:00Z", novo = "2026-12-20T10:00:00Z";
    expect(foraDaJanelaDeEnvio({ ultimo_comprador_em: velho, pedido: null, devolucoes: [] }, agora)).toBe(true);
    expect(foraDaJanelaDeEnvio({ ultimo_comprador_em: novo, pedido: null, devolucoes: [] }, agora)).toBe(false);
    expect(foraDaJanelaDeEnvio({ ultimo_comprador_em: velho, pedido: { comprado_em: "2026-12-10T10:00:00Z" } }, agora)).toBe(false);
    expect(foraDaJanelaDeEnvio({ ultimo_comprador_em: velho, pedido: { comprado_em: "2026-10-10T10:00:00Z" } }, agora)).toBe(true);
    expect(foraDaJanelaDeEnvio({ ultimo_comprador_em: velho, pedido: null, devolucoes: [{ status: "PROCESSING" }] }, agora)).toBe(false);
    expect(foraDaJanelaDeEnvio({ ultimo_comprador_em: velho, pedido: null, devolucoes: [{ status: "CLOSED" }] }, agora)).toBe(true);
  });
  it("iniciais do comprador", () => {
    expect(iniciais("joana.silva_22")).toBe("JS");
    expect(iniciais("claytonluana08")).toBe("C");
    expect(iniciais(null)).toBe("?");
  });
});
