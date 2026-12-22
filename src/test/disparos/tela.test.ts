import { describe, it, expect } from "vitest";
import {
  faltaNasVariaveis, limiteDoNumero, motivoLegivel, paramsDoPublico, previaDoTexto, previsao, progresso,
  rotuloDoPublico, variaveisIniciais, ritmoValido, podeReenviarDepois, motivoDaRecusa, nomeTecnico, variaveisNumeradas, statusDoModelo, duracao,
} from "../../../apps/admin/src/lib/disparos";

describe("disparos (tela)", () => {
  it("manda ao banco só o que foi preenchido", () => {
    expect(paramsDoPublico("clientes", { dias: "", semComprar: "45", pular: "" })).toEqual({});
    expect(paramsDoPublico("recompra", { dias: "90", semComprar: "", pular: "7" })).toEqual({ dias: 90, sem_comprar_dias: 30, pular_dias: 7 });
    expect(paramsDoPublico("carrinho", { dias: "abc", pular: "-3" })).toEqual({});
  });
  it("rótulo do público", () => {
    expect(rotuloDoPublico("carrinho", { dias: 30 })).toBe("Carrinho abandonado · últimos 30 dias");
    expect(rotuloDoPublico("recompra", {})).toBe("Recompra · sem comprar há 30 dias");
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
    expect(nomeTecnico("Natal frete grátis!")).toBe("natal_frete_gratis");
    expect(variaveisNumeradas("Oi {{2}} e {{1}}, {{1}}")).toEqual(["1", "2"]);
    expect(duracao("2026-12-22T10:00:00Z", "2026-12-22T11:12:00Z")).toBe("1 h 12 min");
    expect(duracao(null, "2026-12-22T11:12:00Z")).toBeNull();
  });
  it("motivo da falha em português", () => {
    expect(motivoLegivel("x", 131049)).toMatch(/limite de marketing/);
    expect(motivoLegivel("telefone inválido", null)).toBe("Telefone inválido");
    expect(motivoLegivel(null, 999)).toBe("Recusado pela Meta (999)");
  });
});
