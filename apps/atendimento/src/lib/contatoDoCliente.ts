// O mesmo cliente em mais de um número nosso (etapa 3 do pós-venda). Regras
// puras; quem lê o banco é `hooks/useConversasDoFone.ts`.

export interface ConversaDoFone {
  numero_id: string;
  rotulo: string;
  cor: string | null;
  funcao: string | null;
  wa_id: string;
  nome: string | null;
  ultima_em: string;
  ultima_entrada_em: string | null;
  ultima_direcao: string | null;
}

export interface ConversasDoFone {
  chave: string | null;
  nao_contatar: boolean;
  conversas: ConversaDoFone[];
}

/**
 * O número para onde a mensagem vai, a partir do telefone do pedido: 55 + DDD
 * + número. Telefone que não é brasileiro inteiro devolve nulo (não se chuta).
 */
export function destinoDoFone(fone: string | null | undefined): string | null {
  const d = String(fone ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d;
  return null;
}

/** A conversa para abrir: a do número preferido; sem ela, a mais recente. */
export function conversaPreferida(conversas: ConversaDoFone[], numeroPreferido: string | null | undefined): ConversaDoFone | null {
  if (!conversas.length) return null;
  const doNumero = numeroPreferido ? conversas.find((c) => c.numero_id === numeroPreferido) : null;
  if (doNumero) return doNumero;
  return [...conversas].sort((a, b) => b.ultima_em.localeCompare(a.ultima_em))[0];
}

/** As conversas do mesmo cliente nos OUTROS números. */
export function outrasCaixas(conversas: ConversaDoFone[], numeroAtual: string | null | undefined): ConversaDoFone[] {
  return conversas.filter((c) => c.numero_id !== numeroAtual);
}

/**
 * As mensagens desta conversa e as das outras caixas numa linha do tempo só,
 * na ordem em que aconteceram. Mensagem repetida (mesmo wamid) entra uma vez,
 * e a desta conversa vence.
 */
export function juntarMensagens<M extends { wamid: string; ocorrido_em: string }>(atual: M[], outras: M[]): M[] {
  const vistos = new Set(atual.map((m) => m.wamid));
  const novas = outras.filter((m) => !vistos.has(m.wamid) && (vistos.add(m.wamid), true));
  return [...atual, ...novas].sort((a, b) =>
    a.ocorrido_em.localeCompare(b.ocorrido_em) || a.wamid.localeCompare(b.wamid));
}
