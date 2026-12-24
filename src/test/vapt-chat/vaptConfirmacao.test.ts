import { describe, it, expect } from "vitest";
import {
  TEXTO_DE_RESERVA, VARIAVEIS, linhaDoCatalogo, pedidoDaConfirmacao, textoDaConfirmacao, type ItemDaConfirmacao,
} from "../../../supabase/functions/_shared/vaptConfirmacao";

const agenda: ItemDaConfirmacao = {
  conversa: "3f2b6c1e-8a4d-4c2b-9e1f-0a1b2c3d4e5f", tipo: "agenda", modelo: "vapt_confirmacao_agendamento",
  telefone: "(84) 99999-0000", nome: "Mirian", veiculo: "Fox 2014", centro: "Studio Carbo, Natal/RN",
  preferencia: "semana que vem, manhã", pagamento: "Pix (confirmado)",
};

describe("confirmação do assistente no WhatsApp", () => {
  it("agendamento: modelo, idioma, destino e as 5 variáveis NA ORDEM, sem nome de parâmetro", () => {
    const p = pedidoDaConfirmacao(agenda, "pt_BR");
    expect(p.para).toBe("5584999990000");
    expect(p.body).toEqual({
      messaging_product: "whatsapp", recipient_type: "individual", to: "5584999990000", type: "template",
      template: {
        name: "vapt_confirmacao_agendamento", language: { code: "pt_BR" },
        components: [{ type: "body", parameters: [
          { type: "text", text: "Mirian" }, { type: "text", text: "Fox 2014" }, { type: "text", text: "Studio Carbo, Natal/RN" },
          { type: "text", text: "semana que vem, manhã" }, { type: "text", text: "Pix (confirmado)" },
        ] }],
      },
    });
  });

  it("⚠️ variável vazia nunca vai vazia (seria recusa da Meta): entra o texto de reserva", () => {
    const p = pedidoDaConfirmacao({ ...agenda, nome: null, veiculo: "", centro: undefined, preferencia: null, pagamento: " " }, "pt_BR");
    const textos = ((p.body as any).template.components[0].parameters as { text: string }[]).map((x) => x.text);
    expect(textos).toEqual(["cliente", "a confirmar", "a confirmar", "a combinar", "a combinar com o consultor"]);
    expect(textos.every((t) => t.trim().length > 0)).toBe(true);
  });

  it("consultor: duas variáveis, com reserva para o veículo", () => {
    const p = pedidoDaConfirmacao({ conversa: agenda.conversa, tipo: "consultor", modelo: "vapt_contato_consultor", telefone: "84999990000", nome: "Rafael" }, "pt_BR");
    expect((p.body as any).template.name).toBe("vapt_contato_consultor");
    expect((p.body as any).template.components[0].parameters).toEqual([{ type: "text", text: "Rafael" }, { type: "text", text: "veículo" }]);
  });

  it("retomada: uma variável só, o nome", () => {
    const p = pedidoDaConfirmacao({ conversa: agenda.conversa, tipo: "retomada", modelo: "vapt_retomada_atendimento", telefone: "84999990000", nome: "Carla", veiculo: "Onix" }, "pt_BR");
    expect((p.body as any).template.name).toBe("vapt_retomada_atendimento");
    expect((p.body as any).template.components[0].parameters).toEqual([{ type: "text", text: "Carla" }]);
    expect(textoDaConfirmacao(TEXTO_DE_RESERVA.retomada, p.valores)).toContain("Olá, Carla! Aqui é a CarboVapt. Vimos que você começou");
  });

  it("o modelo lido na Meta vira a linha do catálogo", () => {
    const daMeta = { id: "1489930832510527", name: "vapt_confirmacao_agendamento", status: "approved", language: "pt_BR", category: "UTILITY",
      components: [{ type: "BODY", text: "Olá, {{1}}! Confira: {{2}}" }, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Está tudo certo" }] }] };
    const l = linhaDoCatalogo("1777955220017913", "vapt_confirmacao_agendamento", daMeta, new Date("2026-12-24T12:00:00Z"));
    expect(l).toEqual({ waba_id: "1777955220017913", nome: "vapt_confirmacao_agendamento", idioma: "pt_BR", categoria: "UTILITY", status: "APPROVED",
      meta_template_id: "1489930832510527", texto: "Olá, {{1}}! Confira: {{2}}", tem_variaveis: true, componentes: daMeta.components, origem: "meta", lido_em: "2026-12-24T12:00:00.000Z" });
    // A busca por nome na Meta é por pedaço: modelo de outro nome não entra.
    expect(linhaDoCatalogo("w", "vapt_confirmacao_agendamento", { ...daMeta, name: "vapt_confirmacao_agendamento_v2" })).toBeNull();
    for (const ruim of [null, "x", {}, { name: "vapt_confirmacao_agendamento" }]) expect(linhaDoCatalogo("w", "vapt_confirmacao_agendamento", ruim)).toBeNull();
    expect(linhaDoCatalogo("w", "m", { name: "m", language: "pt_BR", status: "PENDING" })).toMatchObject({ status: "PENDING", texto: null, tem_variaveis: null, componentes: [] });
  });

  it("quebra de linha e espaços em excesso não passam para a Meta", () => {
    const p = pedidoDaConfirmacao({ ...agenda, veiculo: "Fox\n2014\t  1.6" }, "pt_BR");
    expect((p.body as any).template.components[0].parameters[1].text).toBe("Fox 2014 1.6");
  });

  it("telefone que não é brasileiro não vira chamada à Meta", () => {
    for (const t of [null, "", "123", "+1 415 555 0100 99"]) {
      const p = pedidoDaConfirmacao({ ...agenda, telefone: t }, "pt_BR");
      expect(p.body, String(t)).toBeNull();
      expect(p.faltando).toEqual(["telefone"]);
    }
  });

  it("as variáveis do texto que foi para aprovação batem com as que o sistema manda", () => {
    for (const tipo of ["agenda", "consultor", "retomada"] as const) {
      const noTexto = [...TEXTO_DE_RESERVA[tipo].matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1]);
      expect(noTexto, tipo).toEqual(VARIAVEIS[tipo].map((v) => v.nome));
      // Regras da Meta: o corpo não começa nem termina com variável, e não passa de 1024.
      expect(/^\{\{|\}\}$/.test(TEXTO_DE_RESERVA[tipo].trim()), tipo).toBe(false);
      expect(TEXTO_DE_RESERVA[tipo].length).toBeLessThan(1024);
    }
  });

  it("o balão da caixa do Atendimento sai com os valores no lugar", () => {
    const p = pedidoDaConfirmacao(agenda, "pt_BR");
    const t = textoDaConfirmacao(TEXTO_DE_RESERVA.agenda, p.valores);
    expect(t).toContain("Olá, Mirian! Aqui é a CarboVapt.");
    expect(t).toContain("Veículo: Fox 2014\nCentro Autorizado: Studio Carbo, Natal/RN\nPreferência: semana que vem, manhã\nPagamento: Pix (confirmado)");
    expect(t).not.toMatch(/\{\{/);
  });
});
