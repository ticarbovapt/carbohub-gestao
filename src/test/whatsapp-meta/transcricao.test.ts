import { describe, expect, it } from "vitest";
import {
  arquivoDoAudio, desfechoSemResposta, ehAudio, lerResposta, limparTexto, mimeLimpo, MOTIVOS,
} from "../../../supabase/functions/_shared/transcricao";
import {
  audiosDaConversa, esperandoTranscricao, visaoDaTranscricao,
} from "../../../apps/atendimento/src/lib/transcricao";

describe("o arquivo que vai para o serviço de transcrição", () => {
  it("o áudio do WhatsApp (ogg/opus) vai como .ogg", () => {
    expect(arquivoDoAudio("audio/ogg; codecs=opus")).toBe("audio.ogg");
    expect(arquivoDoAudio("AUDIO/OGG")).toBe("audio.ogg");
    expect(mimeLimpo("audio/ogg; codecs=opus")).toBe("audio/ogg");
  });
  it("sem tipo, supõe ogg (é o que o WhatsApp manda)", () => {
    expect(arquivoDoAudio(null)).toBe("audio.ogg");
    expect(arquivoDoAudio("application/octet-stream")).toBe("audio.ogg");
    expect(mimeLimpo("")).toBe("audio/ogg");
  });
  it("mp3, m4a, wav e webm têm a extensão certa", () => {
    expect(arquivoDoAudio("audio/mpeg")).toBe("audio.mp3");
    expect(arquivoDoAudio("audio/mp4")).toBe("audio.m4a");
    expect(arquivoDoAudio("audio/wav")).toBe("audio.wav");
    expect(arquivoDoAudio("audio/webm;codecs=opus")).toBe("audio.webm");
  });
  it("aac e amr soltos não são aceitos", () => {
    expect(arquivoDoAudio("audio/aac")).toBeNull();
    expect(arquivoDoAudio("audio/amr")).toBeNull();
  });
  it("só áudio é áudio", () => {
    expect(ehAudio("audio")).toBe(true);
    expect(ehAudio("ptt")).toBe(true);
    expect(ehAudio("video")).toBe(false);
    expect(ehAudio(null)).toBe(false);
  });
});

describe("a resposta do serviço", () => {
  it("texto vira o desfecho feito, limpo, com o idioma", () => {
    const d = lerResposta(200, { text: "  Oi,\n meu pedido   não chegou ", languages: [{ code: "pt" }] });
    expect(d).toEqual({ tipo: "feito", texto: "Oi, meu pedido não chegou", idioma: "pt" });
  });
  it("resposta sem idioma continua valendo", () => {
    expect(lerResposta(200, { text: "ok", languages: [] })).toEqual({ tipo: "feito", texto: "ok", idioma: null });
  });
  it("texto vazio é áudio sem fala", () => {
    expect(lerResposta(200, { text: "   " }).tipo).toBe("sem_fala");
    expect(lerResposta(200, null).tipo).toBe("sem_fala");
  });
  it("chave recusada e conta sem saldo param a rodada", () => {
    expect(lerResposta(401, { error: { message: "Incorrect API key" } }).tipo).toBe("parar");
    expect(lerResposta(429, { error: { code: "insufficient_quota", message: "You exceeded your current quota" } }).tipo).toBe("parar");
    expect(lerResposta(404, { error: { code: "model_not_found", message: "The model does not exist" } }).tipo).toBe("parar");
  });
  it("limite de chamadas e serviço fora tentam de novo", () => {
    expect(lerResposta(429, { error: { code: "rate_limit_exceeded", message: "Rate limit reached" } }).tipo).toBe("tentar");
    expect(lerResposta(503, null).tipo).toBe("tentar");
    expect(desfechoSemResposta(new Error("timeout")).tipo).toBe("tentar");
  });
  it("áudio recusado não é tentado de novo, e o motivo aparece", () => {
    const d = lerResposta(400, { error: { message: "Audio file might be corrupted" } });
    expect(d.tipo).toBe("falhou");
    expect("erro" in d && d.erro).toContain("corrupted");
  });
  it("o texto tem teto", () => {
    expect(limparTexto("a".repeat(9000))).toHaveLength(8000);
  });
  it("todo motivo de recusa tem frase", () => {
    for (const m of ["desligada", "nao_e_audio", "em_andamento", "limite_do_dia", "sem_chave"]) {
      expect(MOTIVOS[m]).toBeTruthy();
    }
  });
});

const agora = new Date("2026-12-29T15:00:00Z").getTime();
const m = (wamid: string, tipo: string, direcao: string, minAtras: number, midia: string | null = "x") =>
  ({ wamid, tipo, direcao, midia_id: midia, ocorrido_em: new Date(agora - minAtras * 60_000).toISOString() });
const t = (status: string, texto: string | null = null, tentativas = 1, erro: string | null = null) =>
  ({ status, texto, erro, tentativas });

describe("a transcrição na conversa", () => {
  it("lista só os áudios que têm arquivo", () => {
    expect(audiosDaConversa([m("a", "audio", "entrada", 1), m("b", "text", "entrada", 1, null),
      m("c", "audio", "saida", 1), m("d", "audio", "entrada", 1, null)])).toEqual(["a", "c"]);
  });
  it("relê sozinha só com áudio recente do cliente ainda sem texto", () => {
    const novo = [m("a", "audio", "entrada", 2)];
    expect(esperandoTranscricao(novo, new Map(), agora)).toBe(true);
    expect(esperandoTranscricao(novo, new Map([["a", t("pendente")]]), agora)).toBe(true);
    expect(esperandoTranscricao(novo, new Map([["a", t("feito", "oi")]]), agora)).toBe(false);
    expect(esperandoTranscricao([m("a", "audio", "entrada", 40)], new Map(), agora)).toBe(false);
    expect(esperandoTranscricao([m("a", "audio", "saida", 2)], new Map(), agora)).toBe(false);
  });
  it("mostra o texto quando existe, mesmo com a transcrição desligada", () => {
    expect(visaoDaTranscricao(t("feito", "oi"), false, m("a", "audio", "entrada", 1), agora)).toEqual({ tipo: "texto", texto: "oi" });
    expect(visaoDaTranscricao(t("sem_fala"), false, m("a", "audio", "entrada", 1), agora).tipo).toBe("sem_fala");
  });
  it("desligada e sem texto: nada aparece", () => {
    expect(visaoDaTranscricao(undefined, false, m("a", "audio", "entrada", 500), agora).tipo).toBe("nada");
    expect(visaoDaTranscricao(t("falhou"), false, m("a", "audio", "entrada", 500), agora).tipo).toBe("nada");
  });
  it("áudio do cliente que acabou de chegar aparece como transcrevendo", () => {
    expect(visaoDaTranscricao(undefined, true, m("a", "audio", "entrada", 1), agora).tipo).toBe("transcrevendo");
    expect(visaoDaTranscricao(t("pendente"), true, m("a", "audio", "entrada", 30), agora).tipo).toBe("transcrevendo");
  });
  it("áudio antigo e áudio nosso têm o botão de transcrever", () => {
    expect(visaoDaTranscricao(undefined, true, m("a", "audio", "entrada", 600), agora).tipo).toBe("pedir");
    expect(visaoDaTranscricao(undefined, true, m("a", "audio", "saida", 1), agora).tipo).toBe("pedir");
  });
  it("falha (ou três tentativas sem sair) oferece tentar de novo", () => {
    expect(visaoDaTranscricao(t("falhou", null, 3, "x"), true, m("a", "audio", "entrada", 30), agora)).toEqual({ tipo: "falhou", erro: "x" });
    expect(visaoDaTranscricao(t("pendente", null, 3), true, m("a", "audio", "entrada", 30), agora).tipo).toBe("falhou");
  });
});
