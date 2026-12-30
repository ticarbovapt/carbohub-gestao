import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  DIAS_SEM_DESFECHO, canaisDaLista, canaisDaPlataforma, ehDaPlataforma, semDesfecho,
} from "../../../apps/admin/src/lib/canalDaPlataforma";

const AGORA = new Date("2026-12-30T15:00:00-03:00").getTime();
const dias = (n: number) => new Date(AGORA - n * 86_400_000).toISOString();
const canais = canaisDaPlataforma(["Mercado Livre", "Amazon", "ML Full"]);

describe("canais da plataforma", () => {
  it("lê a lista do banco e ignora o que não é nome", () => {
    expect(canaisDaPlataforma(null).size).toBe(0);
    expect(canaisDaPlataforma("Mercado Livre").size).toBe(0);
    expect(canaisDaPlataforma(["Mercado Livre", "", null, 3, "  amazon "]).size).toBe(2);
  });

  it("casa o nome sem acento, caixa nem espaço sobrando", () => {
    expect(ehDaPlataforma("mercado  livre", canais)).toBe(true);
    expect(ehDaPlataforma("AMAZON", canais)).toBe(true);
    expect(ehDaPlataforma("PayT", canais)).toBe(false);
    expect(ehDaPlataforma("Nuvemshop", canais)).toBe(false);
    expect(ehDaPlataforma(null, canais)).toBe(false);
  });

  it("sem a lista ninguém é da plataforma", () => {
    expect(ehDaPlataforma("Mercado Livre", new Set())).toBe(false);
    expect(ehDaPlataforma("Mercado Livre", null)).toBe(false);
    expect(semDesfecho({ canal: "Mercado Livre", etapa: "nf_emitida", data_pedido: dias(115) }, undefined, AGORA)).toBe(false);
  });
});

describe("sem desfecho", () => {
  const ml = (etapa: string, n: number) => ({ canal: "Mercado Livre", etapa, data_pedido: dias(n) });

  it("pedido do Mercado Livre parado há meses sai do quadro", () => {
    expect(semDesfecho(ml("nf_emitida", 115), canais, AGORA)).toBe(true);
    expect(semDesfecho(ml("confirmado", 94), canais, AGORA)).toBe(true);
    expect(semDesfecho({ canal: "Amazon", etapa: "etiqueta", data_pedido: dias(190) }, canais, AGORA)).toBe(true);
    expect(semDesfecho({ canal: "ML Full", etapa: "em_transito", data_pedido: dias(45) }, canais, AGORA)).toBe(true);
  });

  it("o recente fica no quadro", () => {
    expect(semDesfecho(ml("nf_emitida", 3), canais, AGORA)).toBe(false);
    expect(semDesfecho(ml("em_transito", DIAS_SEM_DESFECHO - 1), canais, AGORA)).toBe(false);
    expect(semDesfecho(ml("em_transito", DIAS_SEM_DESFECHO + 1), canais, AGORA)).toBe(true);
  });

  it("entregue e cancelado têm desfecho", () => {
    expect(semDesfecho(ml("entregue", 200), canais, AGORA)).toBe(false);
    expect(semDesfecho(ml("cancelado", 200), canais, AGORA)).toBe(false);
  });

  it("canal nosso nunca sai por esta regra, por mais velho que seja", () => {
    expect(semDesfecho({ canal: "PayT", etapa: "confirmado", data_pedido: dias(300) }, canais, AGORA)).toBe(false);
    expect(semDesfecho({ canal: "Nuvemshop", etapa: "etiqueta", data_pedido: dias(93) }, canais, AGORA)).toBe(false);
    expect(semDesfecho({ canal: "Shopee", etapa: "etiqueta", data_pedido: dias(93) }, canais, AGORA)).toBe(false);
  });

  it("sem data ou sem etapa não se julga", () => {
    expect(semDesfecho({ canal: "Mercado Livre", etapa: "nf_emitida", data_pedido: null }, canais, AGORA)).toBe(false);
    expect(semDesfecho({ canal: "Mercado Livre", etapa: "nf_emitida", data_pedido: "ontem" }, canais, AGORA)).toBe(false);
    expect(semDesfecho({ canal: "Mercado Livre", etapa: null, data_pedido: dias(100) }, canais, AGORA)).toBe(false);
  });

  it("data pura (sem hora) também vale", () => {
    expect(semDesfecho({ canal: "Mercado Livre", etapa: "nf_emitida", data_pedido: "2026-09-06" }, canais, AGORA)).toBe(true);
    expect(semDesfecho({ canal: "Mercado Livre", etapa: "nf_emitida", data_pedido: "2026-12-20" }, canais, AGORA)).toBe(false);
  });

  it("nomeia os canais da lista, o de mais pedidos primeiro", () => {
    expect(canaisDaLista([{ canal: "Amazon" }, { canal: "Mercado Livre" }, { canal: "Mercado Livre" }, { canal: null }]))
      .toBe("Mercado Livre, Amazon");
    expect(canaisDaLista([])).toBe("");
  });
});

describe("as três cópias são idênticas", () => {
  for (const arq of ["lib/canalDaPlataforma.ts", "hooks/useCanaisDaPlataforma.ts"]) {
    it(arq, () => {
      const [a, b, c] = ["admin", "mkt", "atendimento"].map((app) => readFileSync(`apps/${app}/src/${arq}`, "utf8"));
      expect(b).toBe(a);
      expect(c).toBe(a);
    });
  }
});
