/**
 * Transcrição de áudio na conversa — regras PURAS da tela
 * (teste em `src/test/whatsapp-meta/transcricao.test.ts`).
 */

export function ehAudio(tipo: string | null | undefined): boolean {
  return tipo === "audio" || tipo === "voice" || tipo === "ptt";
}

interface MensagemComAudio {
  wamid: string; tipo: string; direcao: string; midia_id: string | null; ocorrido_em: string;
}

/** Os wamids dos áudios da conversa (com arquivo). */
export function audiosDaConversa(mensagens: MensagemComAudio[]): string[] {
  const ids: string[] = [];
  for (const m of mensagens) if (ehAudio(m.tipo) && m.midia_id) ids.push(m.wamid);
  return ids;
}

/**
 * Há áudio do CLIENTE recém-chegado ainda sem desfecho? É o que faz a tela
 * reler sozinha: o robô transcreve em até um minuto ou dois.
 */
export function esperandoTranscricao(
  mensagens: MensagemComAudio[],
  feitas: { has(wamid: string): boolean; get(wamid: string): { status: string } | undefined } | null | undefined,
  agora: number = Date.now(),
  janelaMs: number = 15 * 60_000,
): boolean {
  for (const m of mensagens) {
    if (!ehAudio(m.tipo) || !m.midia_id || m.direcao !== "entrada") continue;
    if (agora - new Date(m.ocorrido_em).getTime() > janelaMs) continue;
    const t = feitas?.get(m.wamid);
    if (!t || t.status === "pendente") return true;
  }
  return false;
}

/** O que mostrar embaixo do player. */
export type VisaoDaTranscricao =
  | { tipo: "texto"; texto: string }
  | { tipo: "sem_fala" }
  | { tipo: "transcrevendo" }
  | { tipo: "falhou"; erro: string | null }
  | { tipo: "pedir" }
  | { tipo: "nada" };

export function visaoDaTranscricao(
  t: { status: string; texto: string | null; erro: string | null; tentativas: number } | undefined,
  ligada: boolean,
  m: { direcao: string; ocorrido_em: string },
  agora: number = Date.now(),
): VisaoDaTranscricao {
  if (t?.status === "feito" && t.texto) return { tipo: "texto", texto: t.texto };
  if (t?.status === "sem_fala") return { tipo: "sem_fala" };
  if (!ligada) return { tipo: "nada" };
  if (t?.status === "falhou") return { tipo: "falhou", erro: t.erro };
  if (t?.status === "pendente") return t.tentativas >= 3 ? { tipo: "falhou", erro: t.erro } : { tipo: "transcrevendo" };
  // Áudio do cliente que acabou de chegar: o robô já vai pegar.
  if (m.direcao === "entrada" && agora - new Date(m.ocorrido_em).getTime() < 3 * 60_000) {
    return { tipo: "transcrevendo" };
  }
  return { tipo: "pedir" };
}
