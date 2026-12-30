import { describe, it, expect } from "vitest";
import {
  chaveDoPago, lerPagoNoBling, linhaDoCandidato, linhaDoResolvido, melhorCandidato, nomeDaSituacao, provaLiga,
  type CandidatoDoPago,
} from "../../../apps/admin/src/lib/pagoNoBling";

const c = (x: Partial<CandidatoDoPago>): CandidatoDoPago => ({
  prova: "transacao", conta: 2, bling_id: 1, numero: "5001", situacao_id: 9, situacao: "Atendido",
  nf_numero: "006001", na_esteira: true, de_outra_compra: false, valor_igual: true, ...x,
});

describe("esteira · pago no Bling: leitura", () => {
  it("junta os candidatos por pedido e põe o melhor primeiro", () => {
    const r = lerPagoNoBling({
      resolvidos: [{ platform: "payt", pedido_loja: "CA", como: "transacao", bling_numero: "5001", nf_numero: "006001", motivo: "no Bling 2: pedido 5001" }],
      candidatos: [
        { platform: "payt", pedido_loja: "CB", prova: "documento", conta: 2, bling_id: 7, numero: "5007", situacao_id: 9 },
        { platform: "payt", pedido_loja: "CB", prova: "transacao", conta: 2, bling_id: 8, numero: "5008", situacao_id: 9, na_esteira: true },
        { platform: "payt", pedido_loja: "CB", prova: "inventada", bling_id: 9 },
        { platform: "payt", pedido_loja: "CC", prova: "documento_valor", bling_id: null },
      ],
    });
    expect(r.resolvidos.get(chaveDoPago("payt", "CA"))?.como).toBe("transacao");
    expect(r.candidatos.get(chaveDoPago("payt", "CB"))?.map((x) => x.numero)).toEqual(["5008", "5007"]);
    expect(r.candidatos.has(chaveDoPago("payt", "CC"))).toBe(false);
    expect(r.erro).toBeNull();
  });
  it("resposta vazia ou estranha não quebra; o erro do banco chega", () => {
    expect(lerPagoNoBling(null).resolvidos.size).toBe(0);
    expect(lerPagoNoBling({ erro: "timeout" }).erro).toBe("timeout");
  });
  it("pedido de outra compra nunca é o melhor quando há outro", () => {
    const m = melhorCandidato([c({ bling_id: 2, numero: "A" }), c({ bling_id: 3, numero: "B", de_outra_compra: true })]
      .sort(() => 1));
    const lido = lerPagoNoBling({ candidatos: [
      { platform: "payt", pedido_loja: "X", prova: "transacao", bling_id: 3, numero: "B", situacao_id: 9, de_outra_compra: true },
      { platform: "payt", pedido_loja: "X", prova: "documento_valor", bling_id: 2, numero: "A", situacao_id: 9 },
    ] });
    expect(melhorCandidato(lido.candidatos.get("payt:X"))?.numero).toBe("A");
    expect(m).not.toBeNull();
  });
});

describe("esteira · pago no Bling: o que o card diz", () => {
  it("atendido, na Esteira, com nota: verde", () => {
    expect(linhaDoCandidato(c({}))).toEqual({ texto: "No Bling: pedido 5001 · NF 006001", tom: "ok" });
  });
  it("no Bling mas não atendido: diz a situação, em laranja", () => {
    expect(linhaDoCandidato(c({ situacao_id: 6, situacao: "Em aberto" })))
      .toEqual({ texto: "No Bling: pedido 5001 · NF 006001 · Em aberto", tom: "atencao" });
  });
  it("o Bling manda a situação como número: o nome sai do id (medido em 30/12: '6 0')", () => {
    expect(linhaDoCandidato(c({ situacao_id: 6, situacao: "0", nf_numero: null })))
      .toEqual({ texto: "No Bling: pedido 5001 · Em aberto · sem nota", tom: "atencao" });
    expect(nomeDaSituacao(15, "2")).toBe("Em andamento");
    expect(nomeDaSituacao(77, "3")).toBe("situação 77");
    expect(nomeDaSituacao(null, null)).toBe("não atendido");
    expect(nomeDaSituacao(6, "Em aberto")).toBe("Em aberto");
  });
  it("atendido e fora da Esteira: laranja", () => {
    expect(linhaDoCandidato(c({ na_esteira: false })).texto).toBe("No Bling: pedido 5001 · NF 006001 · fora da Esteira");
  });
  it("cancelado no Bling", () => {
    expect(linhaDoCandidato(c({ situacao_id: 12, nf_numero: null }))).toEqual({ texto: "No Bling: pedido 5001 · cancelado", tom: "atencao" });
  });
  it("só o mesmo CPF não liga o pedido à compra", () => {
    const so = c({ prova: "documento", valor_igual: false });
    expect(provaLiga(so)).toBe(false);
    expect(linhaDoCandidato(so)).toEqual({ texto: "Mesmo CPF no Bling: pedido 5001 · NF 006001", tom: "neutro" });
    expect(provaLiga(c({ prova: "documento_valor" }))).toBe(true);
    expect(provaLiga(c({ prova: "documento_valor", de_outra_compra: true }))).toBe(false);
    expect(linhaDoCandidato(c({ prova: "documento_valor", de_outra_compra: true })).texto).toContain("de outra compra");
  });
  it("quem saiu do Pago: o motivo, e quem tirou quando foi à mão", () => {
    expect(linhaDoResolvido({ como: "transacao", bling_numero: "5001", nf_numero: "006001", motivo: "no Bling 2: pedido 5001 · NF 006001", por: null, em: null }))
      .toBe("Fora do Pago: no Bling 2: pedido 5001 · NF 006001");
    expect(linhaDoResolvido({ como: "manual", bling_numero: null, nf_numero: null, motivo: "cliente recebeu por fora", por: "Lia Souza", em: null }))
      .toBe("Fora do Pago: cliente recebeu por fora · Lia");
    expect(linhaDoResolvido({ como: "manual", bling_numero: "5009", nf_numero: null, motivo: null, por: null, em: null }))
      .toBe("Fora do Pago: pedido 5009 do Bling");
  });
});
