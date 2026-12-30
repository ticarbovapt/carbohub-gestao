import { describe, expect, it } from "vitest";
import { SERVICOS, servicoEscolhido } from "../../../supabase/functions/_shared/transcricao";

const env = (v: Record<string, string>) => (n: string) => v[n];

describe("qual serviço transcreve o áudio", () => {
  it("sem chave nenhuma, não escolhe nada", () => {
    expect(servicoEscolhido(env({}))).toBeNull();
    expect(servicoEscolhido(env({ TRANSCRICAO_SERVICO: "groq" }))).toBeNull();
  });

  it("só a chave da OpenAI: continua como era", () => {
    const e = servicoEscolhido(env({ OPENAI_API_KEY: "k1" }));
    expect(e?.servico.id).toBe("openai");
    expect(e?.chave).toBe("k1");
    expect(e?.servico.url).toBe("https://api.openai.com/v1/audio/transcriptions");
  });

  it("só a chave do Groq: usa o Groq, com o Whisper e o idioma", () => {
    const e = servicoEscolhido(env({ GROQ_API_KEY: "g1" }));
    expect(e?.servico.id).toBe("groq");
    expect(e?.servico.url).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    expect(e?.servico.modelo).toBe("whisper-large-v3-turbo");
    expect(e?.servico.extras.language).toBe("pt");
  });

  it("com as duas chaves, quem decide é TRANSCRICAO_SERVICO (sem ele, a OpenAI)", () => {
    const duas = { OPENAI_API_KEY: "k1", GROQ_API_KEY: "g1" };
    expect(servicoEscolhido(env(duas))?.servico.id).toBe("openai");
    expect(servicoEscolhido(env({ ...duas, TRANSCRICAO_SERVICO: "Groq " }))?.chave).toBe("g1");
  });

  it("TRANSCRICAO_API_KEY vale para o serviço escolhido", () => {
    const e = servicoEscolhido(env({ TRANSCRICAO_SERVICO: "groq", TRANSCRICAO_API_KEY: "x" }));
    expect(e?.servico.id).toBe("groq");
    expect(e?.chave).toBe("x");
  });

  it("serviço desconhecido não manda o áudio para lugar nenhum", () => {
    expect(servicoEscolhido(env({ TRANSCRICAO_SERVICO: "outro", OPENAI_API_KEY: "k1" }))).toBeNull();
  });

  it("a lista de serviços é fechada e só tem https", () => {
    expect(Object.keys(SERVICOS).sort()).toEqual(["groq", "openai"]);
    for (const s of Object.values(SERVICOS)) expect(s.url.startsWith("https://")).toBe(true);
  });
});
