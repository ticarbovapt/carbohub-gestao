import { describe, expect, it } from "vitest";
import { contarNaColuna, etiquetaMorta, idsComProblema, motivoNaColuna, ordenarColuna } from "../../../apps/admin/src/lib/colunaProblema";
import type { JulgamentoDoPedido } from "../../../apps/admin/src/lib/atencaoEsteira";
import type { ProblemaTransp } from "../../../apps/admin/src/lib/problemaTransp";
import { readFileSync } from "node:fs";

const p = (bling_id: number, problema: string, estado: ProblemaTransp["estado"], em = "2026-12-20T12:00:00Z") =>
  ({ bling_id, problema, estado, em, titulo: null, situacao: null, ultimo_titulo: null, ultimo_em: null, lido_em: null, porque: null }) as unknown as ProblemaTransp;
const j = (bling_id: number, extra: Partial<JulgamentoDoPedido>): JulgamentoDoPedido => ({
  bling_id, problema: null, atencao: "agir", aguardando: null, desde: null, previsao: null, dias_uteis: null,
  transp_em: null, transp_titulo: null, transp_problema: null, trato: null, caso: null, reclamou: false,
  antiga: false, respondida: false, cliente: null, pedido: null, canal: null, etapa: null, ...extra,
});

describe("coluna Com problema", () => {
  it("problema da transportadora sem tratamento entra; em tratamento e resolvido não", () => {
    expect(motivoNaColuna("entregue", p(1, "avaria", "pendente"), null)).toBe("transportadora");
    expect(motivoNaColuna("em_transito", p(1, "extravio", "em_tratamento"), null)).toBeNull();
    expect(motivoNaColuna("entregue", p(1, "avaria", "resolvido"), null)).toBeNull();
  });

  it("pedido cancelado nunca entra", () => {
    expect(motivoNaColuna("cancelado", p(1, "avaria", "pendente"), null)).toBeNull();
  });

  it("etiqueta vencida ou cancelada entra só enquanto ninguém pegou", () => {
    expect(motivoNaColuna("etiqueta", null, j(2, { problema: "vencida" }))).toBe("etiqueta");
    expect(motivoNaColuna("etiqueta", null, j(2, { problema: "cancelada" }))).toBe("etiqueta");
    expect(etiquetaMorta(j(2, { problema: "vencida", caso: "aberto" }))).toBe(false);
    expect(etiquetaMorta(j(2, { problema: "vencida", trato: "resolvido" }))).toBe(false);
    expect(etiquetaMorta(j(2, { problema: "vencida", aguardando: "reenvio" }))).toBe(false);
    expect(motivoNaColuna("etiqueta", null, j(2, { problema: "atrasado" }))).toBeNull();
    expect(motivoNaColuna("etiqueta", null, j(2, { problema: "nao_postado" }))).toBeNull();
  });

  it("o cliente esperando resposta não tira a etiqueta morta da coluna", () => {
    expect(motivoNaColuna("etiqueta", null, j(2, { problema: "vencida", atencao: "responder" }))).toBe("etiqueta");
  });

  it("os ids juntam as duas fontes, sem repetir", () => {
    const problemas = new Map([[1, p(1, "avaria", "pendente")], [3, p(3, "extravio", "resolvido")]]);
    const julgamentos = new Map([[1, j(1, { problema: "vencida" })], [2, j(2, { problema: "cancelada" })], [4, j(4, { problema: "parado" })]]);
    expect(idsComProblema(problemas, julgamentos)).toEqual([1, 2]);
    expect(idsComProblema(problemas, null)).toEqual([1]);
  });

  it("ordem: transportadora antes de etiqueta; o mais grave e o mais antigo em cima", () => {
    const problemas = new Map([
      [1, p(1, "devolucao", "pendente", "2026-12-10T12:00:00Z")],
      [2, p(2, "avaria", "pendente", "2026-12-22T12:00:00Z")],
      [3, p(3, "avaria", "pendente", "2026-12-05T12:00:00Z")],
    ]);
    const julgamentos = new Map([[4, j(4, { problema: "vencida", desde: "2026-12-01T12:00:00Z" })], [5, j(5, { problema: "vencida", desde: "2026-11-01T12:00:00Z" })]]);
    const linhas = [5, 4, 3, 2, 1].map((bling_id) => ({ bling_id, etapa: "em_transito", data_pedido: "2026-12-01" }));
    const ordem = ordenarColuna(linhas, problemas, julgamentos).map((r) => r.bling_id);
    expect(ordem.slice(-2)).toEqual([5, 4]);
    expect(ordem.indexOf(3)).toBeLessThan(ordem.indexOf(2));
    expect(contarNaColuna(linhas, problemas, julgamentos)).toEqual({ transportadora: 3, etiqueta: 2 });
  });

  it("o arquivo é idêntico nos três apps", () => {
    const ler = (app: string) => readFileSync(`apps/${app}/src/lib/colunaProblema.ts`, "utf8");
    expect(ler("mkt")).toBe(ler("admin"));
    expect(ler("atendimento")).toBe(ler("admin"));
  });
});
