import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  chaveDoAvisoDePagamento, etiquetaDoAviso, lerAvisosDePagamento, pedidosParaPerguntar, recebeAvisoDePagamento,
} from "../../../apps/admin/src/lib/avisoDePagamento";

describe("aviso de pagamento no card do Pago", () => {
  it("só as lojas próprias recebem o aviso", () => {
    expect(recebeAvisoDePagamento("payt")).toBe(true);
    expect(recebeAvisoDePagamento("nuvemshop")).toBe(true);
    expect(recebeAvisoDePagamento("mercadolivre")).toBe(false);
    expect(recebeAvisoDePagamento("shopee")).toBe(false);
  });

  it("pergunta só pelas lojas próprias, sem repetir e em ordem estável", () => {
    const a = pedidosParaPerguntar([
      { platform: "payt", pedido_loja: "ZZ9" }, { platform: "mercadolivre", pedido_loja: "2000" },
      { platform: "nuvemshop", pedido_loja: "880" }, { platform: "payt", pedido_loja: "ZZ9" },
      { platform: "payt", pedido_loja: "" }, { platform: "payt", pedido_loja: "AA1" },
    ]);
    expect(a).toEqual([
      { platform: "nuvemshop", pedido: "880" }, { platform: "payt", pedido: "AA1" }, { platform: "payt", pedido: "ZZ9" },
    ]);
    const b = pedidosParaPerguntar([
      { platform: "payt", pedido_loja: "AA1" }, { platform: "payt", pedido_loja: "ZZ9" }, { platform: "nuvemshop", pedido_loja: "880" },
    ]);
    expect(b).toEqual(a);
  });

  it("lê a resposta do banco e deixa de fora o que não conhece", () => {
    const m = lerAvisosDePagamento({
      ligado: true,
      itens: [
        { platform: "payt", pedido: "AA1", situacao: "lido", em: "2026-12-30T12:00:00Z", motivo: null, codigo: null },
        { platform: "nuvemshop", pedido: "880", situacao: "falhou", em: null, motivo: " Meta 131026 ", codigo: 131026 },
        { platform: "payt", pedido: "BB2", situacao: "situacao_nova" },
        { platform: "payt", situacao: "lido" },
        null,
      ],
    });
    expect(m.size).toBe(2);
    expect(m.get(chaveDoAvisoDePagamento("payt", "AA1"))?.situacao).toBe("lido");
    expect(m.get(chaveDoAvisoDePagamento("nuvemshop", "880"))).toEqual({ situacao: "falhou", em: null, motivo: "Meta 131026", codigo: 131026 });
    expect(lerAvisosDePagamento(null).size).toBe(0);
    expect(lerAvisosDePagamento({ itens: "x" }).size).toBe(0);
  });

  it("a etiqueta diz o que aconteceu com o aviso", () => {
    const e = (situacao: string, extra: object = {}) =>
      etiquetaDoAviso({ situacao, em: null, motivo: null, codigo: null, ...extra } as never);
    expect(e("lido")).toEqual({ texto: "pagamento avisado · lido", tom: "ok" });
    expect(e("entregue")?.tom).toBe("ok");
    expect(e("enviado")?.texto).toBe("pagamento avisado");
    expect(e("falhou", { motivo: "número sem WhatsApp" })).toEqual({ texto: "aviso de pagamento falhou", tom: "erro", dica: "número sem WhatsApp" });
    expect(e("falhou", { codigo: 131049 })?.dica).toBe("código 131049");
    expect(e("na_fila")?.tom).toBe("espera");
    for (const s of ["ignorado", "sem_telefone", "desligado", "antes_de_ligar", "nao_enviado"]) {
      expect(e(s)?.texto).toBe("sem aviso de pagamento");
      expect(e(s)?.tom).toBe("neutro");
    }
    expect(e("sem_telefone")?.dica).toBe("sem telefone");
    expect(e("sem_registro")).toBeNull();
    expect(etiquetaDoAviso(undefined)).toBeNull();
  });

  it("os arquivos são idênticos nos três apps", () => {
    for (const arq of ["lib/avisoDePagamento.ts", "hooks/useAvisoDePagamento.ts", "pages/EsteiraOnline.tsx"]) {
      const admin = readFileSync(`apps/admin/src/${arq}`, "utf8");
      expect(readFileSync(`apps/mkt/src/${arq}`, "utf8")).toBe(admin);
      expect(readFileSync(`apps/atendimento/src/${arq}`, "utf8")).toBe(admin);
    }
  });

  it("toda situação que o banco devolve é conhecida da tela", () => {
    const sql = readFileSync("supabase/migrations/20261353000000_aviso_de_pagamento_no_card_do_pago.sql", "utf8");
    const corpo = sql.slice(sql.indexOf("'situacao', case"), sql.indexOf("'em',"));
    const doBanco = [...corpo.matchAll(/then '([a-z_]+)'|else '([a-z_]+)'|in \(([^)]+)\) then v\.status/g)]
      .flatMap((m) => m[3] ? m[3].split(",").map((x) => x.trim().replace(/'/g, "")) : [m[1] ?? m[2]]);
    expect(doBanco.length).toBeGreaterThanOrEqual(10);
    for (const s of doBanco) {
      const lido = lerAvisosDePagamento({ itens: [{ platform: "payt", pedido: "X", situacao: s }] });
      expect(lido.size, s).toBe(1);
    }
  });
});
