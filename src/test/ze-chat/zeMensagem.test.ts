import { describe, it, expect } from "vitest";
import {
  BOTAO_CONTINUAR, BOTAO_ENGANO, TEXTO_DE_RESERVA, ehEngano, pedidoDaMensagem, primeiroNome,
} from "../../../supabase/functions/_shared/zeMensagem";
import { validarModelo } from "../../../supabase/functions/_shared/modeloMeta";

const reserva = { enviar: true, numero_id: "1", idioma: "pt_BR", modelo: "ze_sac_atendimento", tipo: "sac" as const,
  nome: "rita almeida", telefone: "(84) 98888-7777", assunto: "Onde está meu pedido" };

describe("Zé: a primeira mensagem do SAC", () => {
  it("vai posicional, com o primeiro nome e o assunto", () => {
    const p = pedidoDaMensagem(reserva);
    expect(p.para).toBe("5584988887777");
    const corpo = JSON.stringify(p.body);
    expect(corpo).toContain('"name":"ze_sac_atendimento"');
    expect(corpo).not.toContain("parameter_name");
    expect(corpo.indexOf("Rita")).toBeLessThan(corpo.indexOf("Onde está meu pedido"));
    expect(p.texto).toContain("Olá, Rita!");
    expect(p.texto).not.toContain("{{");
  });
  it("nome que não é nome não vai ao WhatsApp de ninguém", () => {
    for (const n of ["www.golpe.com ligue", "84999998888", "", null, "x", "a".repeat(40)]) expect(primeiroNome(n)).toBeNull();
    expect(primeiroNome("  joão d'ávila")).toBe("João");
    expect(pedidoDaMensagem({ ...reserva, nome: "http://x.co" }).texto).toContain("Olá, tudo bem!");
  });
  it("sem telefone não monta", () => { expect(pedidoDaMensagem({ ...reserva, telefone: "123" }).body).toBeNull(); });
  it("os três textos passam nas regras de modelo da Meta", () => {
    for (const [nome, corpo] of Object.entries(TEXTO_DE_RESERVA)) {
      const botoes = nome === "comercial" ? [] : [BOTAO_CONTINUAR, BOTAO_ENGANO].map((texto) => ({ tipo: "QUICK_REPLY" as const, texto }));
      expect(validarModelo({ nome: `ze_${nome}`, categoria: "UTILITY", corpo, exemplos: ["Maria", "Assunto"], botoes }).erros).toEqual([]);
    }
  });
  it("só o botão conta como engano", () => {
    expect(ehEngano("button", "Não fui eu")).toBe(true);
    expect(ehEngano("text", "Não fui eu")).toBe(false);
    expect(ehEngano("button", "Continuar atendimento")).toBe(false);
  });
});
