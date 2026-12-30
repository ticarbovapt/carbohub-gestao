// ─────────────────────────────────────────────────────────────────────────────
// Transcrição de áudio do WhatsApp — as REGRAS (puras, sem rede).
//
// Quem fala com o serviço de transcrição é `whatsapp-transcrever`; aqui mora
// só o que dá para testar sem ele: que arquivo mandar, como ler a resposta e o
// que fazer com cada tipo de recusa.
//
// O serviço é o da OpenAI (`POST /v1/audio/transcriptions`, lido na
// documentação em 29/12/2026: modelo `gpt-transcribe`; ogg, mp3, m4a, mp4,
// wav, webm, flac; 25 MB por arquivo; resposta `{ text, languages }`).
// ⚠️ O modelo é configuração (`TRANSCRICAO_MODELO`): os modelos antigos saem
//    do ar em 26/02/2027 e o nome muda de novo um dia.
// ─────────────────────────────────────────────────────────────────────────────

export const URL_TRANSCRICAO = "https://api.openai.com/v1/audio/transcriptions";
export const MODELO_PADRAO = "gpt-transcribe";

/**
 * Os serviços que a função sabe usar (30/12/2026). Os dois têm o MESMO formato
 * de pedido e de resposta (`multipart` com `file` e `model`; resposta `{ text }`).
 *   openai  pago por uso
 *   groq    Whisper com plano gratuito limitado (teto de áudio por hora e por dia)
 * ⚠️ Lista FECHADA de propósito: o áudio é do cliente, e um endereço livre num
 *    secret mandaria esse áudio para qualquer servidor por um erro de digitação.
 * Quem escolhe é o secret `TRANSCRICAO_SERVICO`; a chave é `TRANSCRICAO_API_KEY`
 * (ou a do próprio serviço: `OPENAI_API_KEY` / `GROQ_API_KEY`).
 */
export interface ServicoDeTranscricao {
  id: "openai" | "groq";
  url: string;
  modelo: string;
  /** Nome do secret com a chave própria do serviço. */
  chave: string;
  /** Campos a mais do pedido (o Whisper acerta mais quando sabe o idioma). */
  extras: Record<string, string>;
}

export const SERVICOS: Record<ServicoDeTranscricao["id"], ServicoDeTranscricao> = {
  openai: { id: "openai", url: URL_TRANSCRICAO, modelo: MODELO_PADRAO, chave: "OPENAI_API_KEY", extras: {} },
  groq: {
    id: "groq", url: "https://api.groq.com/openai/v1/audio/transcriptions", modelo: "whisper-large-v3-turbo",
    chave: "GROQ_API_KEY", extras: { language: "pt", response_format: "json" },
  },
};

/**
 * Qual serviço usar. Sem `TRANSCRICAO_SERVICO`, vale o que tiver chave: a da
 * OpenAI primeiro (era o único antes), depois a do Groq. Nome desconhecido não
 * escolhe nada: devolve `null` e a função diz que falta configurar.
 */
export function servicoEscolhido(env: (nome: string) => string | undefined): { servico: ServicoDeTranscricao; chave: string } | null {
  const pedido = (env("TRANSCRICAO_SERVICO") ?? "").trim().toLowerCase();
  const tenta = (s: ServicoDeTranscricao) => {
    const chave = (env("TRANSCRICAO_API_KEY") || env(s.chave) || "").trim();
    return chave ? { servico: s, chave } : null;
  };
  if (pedido) return pedido in SERVICOS ? tenta(SERVICOS[pedido as ServicoDeTranscricao["id"]]) : null;
  for (const s of [SERVICOS.openai, SERVICOS.groq]) {
    const chave = (env(s.chave) ?? "").trim();
    if (chave) return { servico: s, chave };
  }
  return null;
}
export const LIMITE_BYTES = 25 * 1024 * 1024;
export const MAX_TEXTO = 8000;

export function ehAudio(tipo: string | null | undefined): boolean {
  return tipo === "audio" || tipo === "voice" || tipo === "ptt";
}

/**
 * O nome do arquivo que vai para o serviço: ele descobre o formato pela
 * EXTENSÃO. `null` = formato que ele não aceita (aac e amr soltos).
 * O WhatsApp manda quase sempre `audio/ogg; codecs=opus`.
 */
export function arquivoDoAudio(mime: string | null | undefined): string | null {
  const m = String(mime ?? "").toLowerCase().split(";")[0].trim();
  if (m === "" || m === "application/octet-stream") return "audio.ogg";
  if (m === "audio/ogg" || m === "audio/opus" || m === "application/ogg") return "audio.ogg";
  if (m === "audio/mpeg" || m === "audio/mp3") return "audio.mp3";
  if (m === "audio/mp4" || m === "audio/m4a" || m === "audio/x-m4a" || m === "video/mp4") return "audio.m4a";
  if (m === "audio/wav" || m === "audio/x-wav" || m === "audio/wave") return "audio.wav";
  if (m === "audio/webm" || m === "video/webm") return "audio.webm";
  if (m === "audio/flac" || m === "audio/x-flac") return "audio.flac";
  return null;
}

/** O tipo que acompanha o arquivo (sem o `; codecs=…`). */
export function mimeLimpo(mime: string | null | undefined): string {
  const m = String(mime ?? "").toLowerCase().split(";")[0].trim();
  return m && m !== "application/octet-stream" ? m : "audio/ogg";
}

export type Desfecho =
  | { tipo: "feito"; texto: string; idioma: string | null }
  | { tipo: "sem_fala" }
  /** Pode dar certo na próxima rodada (limite de chamadas, serviço fora). */
  | { tipo: "tentar"; erro: string }
  /** Este áudio não vai: repetir não adianta. */
  | { tipo: "falhou"; erro: string }
  /** O problema é a NOSSA conta (chave, saldo): para a rodada inteira. */
  | { tipo: "parar"; erro: string };

export function limparTexto(t: unknown): string {
  return String(t ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXTO);
}

function mensagemDoErro(corpo: unknown): string {
  // deno-lint-ignore no-explicit-any
  const e = (corpo as any)?.error;
  const msg = typeof e === "string" ? e : String(e?.message ?? "");
  return msg.slice(0, 300);
}

/** Lê a resposta do serviço. `corpo` é o JSON já lido (ou null). */
export function lerResposta(status: number, corpo: unknown): Desfecho {
  if (status >= 200 && status < 300) {
    // deno-lint-ignore no-explicit-any
    const c = corpo as any;
    const texto = limparTexto(typeof c === "string" ? c : c?.text);
    if (!texto) return { tipo: "sem_fala" };
    const idioma = Array.isArray(c?.languages) && c.languages[0]?.code
      ? String(c.languages[0].code) : (typeof c?.language === "string" ? c.language : null);
    return { tipo: "feito", texto, idioma };
  }
  const msg = mensagemDoErro(corpo);
  // deno-lint-ignore no-explicit-any
  const codigo = String((corpo as any)?.error?.code ?? (corpo as any)?.error?.type ?? "");
  if (status === 401 || status === 403) {
    return { tipo: "parar", erro: `O serviço de transcrição recusou a chave (HTTP ${status}). ${msg}`.trim() };
  }
  if (status === 429 && /quota|billing|insufficient/i.test(`${codigo} ${msg}`)) {
    return { tipo: "parar", erro: `A conta do serviço de transcrição está sem saldo. ${msg}`.trim() };
  }
  if (status === 429 || status >= 500 || status === 408) {
    return { tipo: "tentar", erro: `O serviço de transcrição não respondeu agora (HTTP ${status}).` };
  }
  if (status === 404 && /model/i.test(`${codigo} ${msg}`)) {
    return { tipo: "parar", erro: `O modelo de transcrição não existe mais nesta conta. ${msg}`.trim() };
  }
  return { tipo: "falhou", erro: `O serviço não aceitou este áudio (HTTP ${status}). ${msg}`.trim() };
}

/** Rede caída ou resposta que não chegou: tenta de novo depois. */
export function desfechoSemResposta(e: unknown): Desfecho {
  return { tipo: "tentar", erro: `Sem resposta do serviço de transcrição: ${String((e as Error)?.message ?? e).slice(0, 200)}` };
}

/** O que a tela diz para cada motivo de recusa ANTES de transcrever. */
export const MOTIVOS: Record<string, string> = {
  desligada: "A transcrição de áudio está desligada.",
  nao_e_audio: "Esta mensagem não é um áudio.",
  em_andamento: "Este áudio já está sendo transcrito.",
  limite_do_dia: "O limite de transcrições de hoje foi atingido.",
  sem_chave: "A chave do serviço de transcrição não está configurada.",
  formato: "O formato deste áudio não é aceito pelo serviço de transcrição.",
  grande: "O áudio passa de 25 MB e não pode ser transcrito.",
};
