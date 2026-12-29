import { describe, it, expect } from "vitest";
import {
  CAMPOS_VAZIOS, REF_MODELO, REF_QUALQUER, diaMenos, faltaNoPublico,
  faltaNasVariaveis, limiteDoNumero, motivoLegivel, paramsDoPublico, previaDoTexto, previsao, progresso,
  rotuloDoPublico, variaveisIniciais, ritmoValido, podeReenviarDepois, motivoDaRecusa, statusDoModelo, duracao,
} from "../../../apps/admin/src/lib/disparos";

describe("disparos (tela)", () => {
  it("manda ao banco só o que foi preenchido e só o que vale para o público", () => {
    expect(paramsDoPublico("clientes", { ...CAMPOS_VAZIOS })).toEqual({});
    expect(paramsDoPublico("carrinho", { ...CAMPOS_VAZIOS, carrinhoDias: "abc", pular: "-3" })).toEqual({});
    // Última compra no período: só data inteira, e só nos públicos com cliente.
    expect(paramsDoPublico("todos", { ...CAMPOS_VAZIOS, compra: "periodo", comprouDe: "2026-10-01", comprouAte: "2026-11-30" }))
      .toEqual({ comprou_de: "2026-10-01", comprou_ate: "2026-11-30" });
    expect(paramsDoPublico("clientes", { ...CAMPOS_VAZIOS, compra: "periodo", comprouAte: "30/11/2026" })).toEqual({});
    expect(paramsDoPublico("carrinho", { ...CAMPOS_VAZIOS, compra: "periodo", comprouAte: "2026-11-30" })).toEqual({});
    // Datas preenchidas mas o modo é "qualquer data": não vão.
    expect(paramsDoPublico("clientes", { ...CAMPOS_VAZIOS, compra: "qualquer", comprouAte: "2026-11-30" })).toEqual({});
    // "Há mais de N dias" vira a data de corte.
    expect(paramsDoPublico("clientes", { ...CAMPOS_VAZIOS, compra: "sem_comprar", semComprar: "30" }, { hoje: "2026-12-29" }))
      .toEqual({ comprou_ate: "2026-11-29" });
    expect(diaMenos("2026-03-01", 1)).toBe("2026-02-28");
    expect(diaMenos("2027-01-10", 30)).toBe("2026-12-11");
    // Carrinhos dos últimos dias só onde há carrinho; "não repetir" em todos.
    expect(paramsDoPublico("todos", { ...CAMPOS_VAZIOS, carrinhoDias: "30", pular: "7" })).toEqual({ carrinho_dias: 30, pular_dias: 7 });
    expect(paramsDoPublico("clientes", { ...CAMPOS_VAZIOS, carrinhoDias: "30" })).toEqual({});
  });

  it("monta o filtro por disparo anterior", () => {
    const id = "0b9f6c1e-3d2a-4c55-9a10-6f1e2d3c4b5a";
    expect(paramsDoPublico("clientes", { ...CAMPOS_VAZIOS, refQuem: "respondeu", refAlvo: REF_MODELO, refDias: "15" }, { modelo: "promo" }))
      .toEqual({ ref_quem: "respondeu", ref_modelo: "promo", ref_dias: 15 });
    expect(paramsDoPublico("todos", { ...CAMPOS_VAZIOS, refQuem: "fora_recebeu", refAlvo: id })).toEqual({ ref_quem: "fora_recebeu", ref_disparo: id });
    expect(paramsDoPublico("todos", { ...CAMPOS_VAZIOS, refQuem: "recebeu", refAlvo: REF_QUALQUER })).toEqual({ ref_quem: "recebeu" });
    // Sem filtro escolhido, o resto do bloco não vai.
    expect(paramsDoPublico("todos", { ...CAMPOS_VAZIOS, refQuem: "", refAlvo: id, refDias: "9" })).toEqual({});
    // Alvo que não é uuid não vira `ref_disparo` (o banco faria `::uuid` e recusaria).
    expect(paramsDoPublico("todos", { ...CAMPOS_VAZIOS, refQuem: "recebeu", refAlvo: "x" })).toEqual({ ref_quem: "recebeu" });
  });

  it("diz o que falta no público", () => {
    expect(faltaNoPublico("", CAMPOS_VAZIOS)).toBe("Escolha o público.");
    expect(faltaNoPublico("clientes", CAMPOS_VAZIOS)).toBeNull();
    expect(faltaNoPublico("clientes", { ...CAMPOS_VAZIOS, compra: "periodo" })).toMatch(/período/);
    expect(faltaNoPublico("clientes", { ...CAMPOS_VAZIOS, compra: "periodo", comprouDe: "2026-12-01", comprouAte: "2026-11-30" })).toMatch(/depois da final/);
    expect(faltaNoPublico("clientes", { ...CAMPOS_VAZIOS, compra: "periodo", comprouAte: "2026-11-30" })).toBeNull();
    expect(faltaNoPublico("clientes", { ...CAMPOS_VAZIOS, compra: "sem_comprar", semComprar: "" })).toMatch(/quantos dias/);
    // No público só de carrinho a última compra não é conferida.
    expect(faltaNoPublico("carrinho", { ...CAMPOS_VAZIOS, compra: "periodo" })).toBeNull();
    expect(faltaNoPublico("todos", { ...CAMPOS_VAZIOS, refQuem: "respondeu", refAlvo: REF_MODELO })).toBe("Escolha o modelo.");
    expect(faltaNoPublico("todos", { ...CAMPOS_VAZIOS, refQuem: "respondeu", refAlvo: REF_MODELO }, { modelo: "promo" })).toBeNull();
  });

  it("descreve o público", () => {
    expect(rotuloDoPublico("carrinho", { dias: 30 })).toBe("Carrinhos abandonados · últimos 30 dias");
    expect(rotuloDoPublico("recompra", {})).toBe("Clientes · sem comprar há 30 dias");
    expect(rotuloDoPublico("todos", { comprou_ate: "2026-11-30" })).toBe("Clientes + carrinhos · última compra até 30/11/2026");
    expect(rotuloDoPublico("clientes", { comprou_de: "2026-10-01", comprou_ate: "2026-11-30" })).toBe("Clientes · última compra de 01/10/2026 a 30/11/2026");
    expect(rotuloDoPublico("clientes", { comprou_de: "2026-12-01" })).toBe("Clientes · última compra a partir de 01/12/2026");
    expect(rotuloDoPublico("carrinho", { comprou_ate: "2026-11-30" })).toBe("Carrinhos abandonados");
    expect(rotuloDoPublico("todos", { carrinho_dias: 30 })).toBe("Clientes + carrinhos · carrinhos dos últimos 30 dias");
    expect(rotuloDoPublico("clientes", { ref_quem: "respondeu", ref_modelo: "promo", ref_dias: 15 }))
      .toBe("Clientes · só quem respondeu (modelo promo, últimos 15 dias)");
    expect(rotuloDoPublico("clientes", { ref_quem: "fora_recebeu" })).toBe("Clientes · tirar quem recebeu (qualquer disparo)");
    expect(rotuloDoPublico("outro", null)).toBe("outro");
  });

  it("a primeira variável nasce como o nome; texto fixo vazio não passa", () => {
    const v = variaveisIniciais(["1", "2"]);
    expect(v.map((x) => x.de)).toEqual(["primeiro_nome", "fixo"]);
    expect(faltaNasVariaveis(v)).toBe("Preencha o texto da variável {{2}}.");
    expect(faltaNasVariaveis([{ nome: "1", de: "primeiro_nome" }])).toBeNull();
  });
  it("prévia do balão: nome, reserva e o que ficou sem valor", () => {
    const vars = [{ nome: "1", de: "primeiro_nome" as const, fallback: "tudo bem" }, { nome: "2", de: "fixo" as const, fallback: "" }];
    expect(previaDoTexto("Oi, {{1}}! Cupom {{2}}", vars, "Lucas Souza")).toBe("Oi, Lucas! Cupom {{2}}");
    expect(previaDoTexto("Oi, {{1}}!", vars, "")).toBe("Oi, tudo bem!");
  });
  it("limite do número, progresso e previsão", () => {
    expect(limiteDoNumero("TIER_2K")).toBe(2000);
    expect(limiteDoNumero("TIER_250")).toBe(250);
    expect(limiteDoNumero("TIER_UNLIMITED")).toBeNull();
    expect(limiteDoNumero(null)).toBeNull();
    expect(progresso(200, 50)).toBe(75);
    expect(progresso(0, 0)).toBe(0);
    expect(previsao(100, 40)).toBe("≈ 3 min");
    expect(previsao(2500, 40)).toBe("≈ 1 h 03 min");
    expect(previsao(0, 40)).toBeNull();
  });
  it("ritmo: padrão 300, teto 600; só o 131049 volta depois", () => {
    expect(ritmoValido("")).toBe(300);
    expect(ritmoValido("9999")).toBe(600);
    expect(ritmoValido("120")).toBe(120);
    expect(podeReenviarDepois(131049)).toBe(true);
    expect(podeReenviarDepois(131026)).toBe(false);
  });
  it("modelos: situação, motivo da recusa, nome técnico e variáveis", () => {
    expect(statusDoModelo("approved").rotulo).toBe("Aprovado");
    expect(statusDoModelo("PENDING").rotulo).toBe("Em análise");
    expect(statusDoModelo(null).rotulo).toBe("Sem situação");
    expect(motivoDaRecusa("NONE")).toBeNull();
    expect(motivoDaRecusa("INVALID_FORMAT")).toMatch(/Formato/);
    expect(motivoDaRecusa("OUTRO")).toBe("OUTRO");
    expect(variaveisIniciais(["1", "2"], [{ nome: "1", de: "nome" }, { nome: "2", de: "xis" }]).map((v) => v.de)).toEqual(["nome", "fixo"]);
    expect(duracao("2026-12-22T10:00:00Z", "2026-12-22T11:12:00Z")).toBe("1 h 12 min");
    expect(duracao(null, "2026-12-22T11:12:00Z")).toBeNull();
  });
  it("motivo da falha em português", () => {
    expect(motivoLegivel("x", 131049)).toMatch(/limite de marketing/);
    expect(motivoLegivel("telefone inválido", null)).toBe("Telefone inválido");
    expect(motivoLegivel(null, 999)).toBe("Recusado pela Meta (999)");
  });
});
