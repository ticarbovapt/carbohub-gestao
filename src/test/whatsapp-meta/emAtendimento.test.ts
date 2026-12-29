import { describe, expect, it } from "vitest";
import {
  atendendoPorConversa, chaveDoAviso, destaquesDaConversa, outroAtendendo,
  perguntaAntesDeEnviar, primeiroNomeDe, type AvisosDaCaixa,
} from "../../../apps/atendimento/src/lib/emAtendimento";

const AGORA = new Date("2026-12-29T15:00:00Z").getTime();
const avisos: AvisosDaCaixa = {
  minutos: 10,
  atendendo: [
    { wa_id: "5584", user_id: "ana", nome: "Ana Souza", desde: "2026-12-29T14:55:00Z", ate: "2026-12-29T15:05:00Z" },
    { wa_id: "5511", user_id: "eu", nome: "Eu Mesmo", desde: "2026-12-29T14:58:00Z", ate: "2026-12-29T15:08:00Z" },
    { wa_id: "5521", user_id: "bia", nome: "Bia", desde: "2026-12-29T14:00:00Z", ate: "2026-12-29T14:10:00Z" },
  ],
  destaques: [
    { id: "n1", wa_id: "5584", texto: "Não conduzir", autor_nome: "Ana", criado_em: "2026-12-29T12:00:00Z" },
  ],
};

describe("em atendimento por X", () => {
  it("mostra quem está na conversa, menos eu e menos a trava vencida", () => {
    expect(outroAtendendo(avisos, "5584", "eu", AGORA)?.nome).toBe("Ana Souza");
    expect(outroAtendendo(avisos, "5511", "eu", AGORA)).toBeNull();
    expect(outroAtendendo(avisos, "5521", "eu", AGORA)).toBeNull();
    expect(outroAtendendo(null, "5584", "eu", AGORA)).toBeNull();
    expect([...atendendoPorConversa(avisos, "eu", AGORA)]).toEqual([["5584", "Ana"]]);
  });

  it("recado em destaque é da conversa dele", () => {
    expect(destaquesDaConversa(avisos, "5584")).toHaveLength(1);
    expect(destaquesDaConversa(avisos, "5511")).toHaveLength(0);
  });

  it("sem ninguém na frente não pergunta nada", () => {
    expect(perguntaAntesDeEnviar({ outra_pessoa: null, respondeu: null }, null)).toBeNull();
    expect(perguntaAntesDeEnviar(null, null)).toBeNull();
  });

  it("pergunta quando outra pessoa está na conversa ou já respondeu", () => {
    const r = {
      outra_pessoa: { user_id: "ana", nome: "Ana Souza", desde: "2026-12-29T14:55:00Z", ate: "2026-12-29T15:05:00Z" },
      respondeu: { wamid: "w3", nome: "Ana Souza", em: "2026-12-29T14:56:00Z", tipo: "text", texto: "já vejo" },
    };
    const p = perguntaAntesDeEnviar(r, null)!;
    expect(p.titulo).toBe("Ana está atendendo");
    expect(p.mensagem).toContain("11:55");
    expect(p.mensagem).toContain('"já vejo"');
    expect(perguntaAntesDeEnviar({ ...r, outra_pessoa: null }, null)!.titulo).toBe("Ana já respondeu");
  });

  it("o mesmo aviso, já confirmado, não é perguntado de novo; resposta nova é", () => {
    const r = { outra_pessoa: null, respondeu: { wamid: "w3", nome: "Ana", em: "2026-12-29T14:56:00Z", tipo: "image", texto: "" } };
    const chave = chaveDoAviso(r);
    expect(perguntaAntesDeEnviar(r, chave)).toBeNull();
    expect(perguntaAntesDeEnviar({ ...r, respondeu: { ...r.respondeu, wamid: "w9" } }, chave)).not.toBeNull();
    expect(perguntaAntesDeEnviar(r, null)!.mensagem).toContain("(arquivo)");
  });

  it("primeiro nome nunca sai vazio", () => {
    expect(primeiroNomeDe("  Lorran Barba ")).toBe("Lorran");
    expect(primeiroNomeDe(null)).toBe("Alguém");
  });
});
