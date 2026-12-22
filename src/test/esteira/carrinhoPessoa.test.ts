import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { juntarPorPessoa } from "../../../apps/admin/src/lib/carrinhoPessoa";

const c = (id: number, dia: string, fone: string | null, email: string | null, coluna: string) =>
  ({ row: { checkout_id: id, abandonado_em: `2026-12-${dia}T10:00:00Z`, telefone: fone, email }, coluna });
const chave = (r: { telefone: string | null }) => (r.telefone ? r.telefone.replace(/\D/g, "").slice(-10) : null);
const ids = (l: { row: { checkout_id: number }; tentativas: number }[]) => l.map((x) => `${x.row.checkout_id}x${x.tentativas}`).sort();

describe("quadro de carrinho: uma pessoa, um cartão", () => {
  it("as três cópias do arquivo são idênticas", () => {
    const ler = (app: string) => readFileSync(resolve(__dirname, `../../../apps/${app}/src/lib/carrinhoPessoa.ts`), "utf8");
    expect(ler("mkt")).toBe(ler("admin"));
    expect(ler("atendimento")).toBe(ler("admin"));
  });
  it("tentativas antigas em Perdido se juntam ao carrinho mais novo", () => {
    const r = juntarPorPessoa([c(1, "01", "84988881111", null, "perdido"), c(2, "03", "(84) 98888-1111", null, "msg1"), c(3, "02", "84988881111", null, "perdido")], chave);
    expect(ids(r)).toEqual(["2x3"]);
    expect(r[0].coluna).toBe("msg1");
  });
  it("sem telefone junta pelo e-mail; sem os dois, não junta", () => {
    expect(ids(juntarPorPessoa([c(1, "01", null, "A@x.com ", "perdido"), c(2, "02", null, "a@x.com", "perdido")], chave))).toEqual(["2x2"]);
    expect(ids(juntarPorPessoa([c(1, "01", null, null, "perdido"), c(2, "02", null, null, "perdido")], chave))).toEqual(["1x1", "2x1"]);
  });
  it("carrinho antigo recuperado ou respondido continua aparecendo", () => {
    const r = juntarPorPessoa([c(1, "01", "84988881111", null, "recuperado"), c(2, "05", "84988881111", null, "aberto"), c(3, "03", "84988881111", null, "respondeu")], chave);
    expect(ids(r)).toEqual(["1x1", "2x1", "3x1"]);
  });
  it("vários recuperados da mesma pessoa contam uma vez", () => {
    expect(ids(juntarPorPessoa([c(1, "01", "84988881111", null, "recuperado"), c(2, "02", "84988881111", null, "recuperado")], chave))).toEqual(["2x2"]);
  });
  it("pessoas diferentes não se misturam", () => {
    expect(ids(juntarPorPessoa([c(1, "01", "84988881111", null, "perdido"), c(2, "02", "84988882222", null, "perdido")], chave))).toEqual(["1x1", "2x1"]);
  });
});
