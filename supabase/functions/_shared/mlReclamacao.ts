// ─────────────────────────────────────────────────────────────────────────────
// Para QUEM o vendedor pode mandar mensagem numa reclamação do Mercado Livre,
// e a recusa do ML em português. PURO — testado em src/test/ml/reclamacao.test.ts.
//
// ⚠️ Quem diz é o próprio ML, no corpo da reclamação: `players[]` do papel
// `respondent` (nós) traz `available_actions`. `send_message_to_complainant`
// = comprador, `send_message_to_mediator` = mediação do ML. Depois que o ML
// decide (devolução aplicada, mediação), o comprador some da lista — e mandar
// para ele dá "Invalid action send_message_to_complainant for player".
// ⚠️ Lista PRESENTE e sem ação de mensagem = NINGUÉM, nunca "o comprador".
// O palpite "comprador" só vale quando o corpo NÃO traz a lista (reclamação
// lida pela listagem, sem players): aí o ML responde na hora do envio.
// ⚠️ ESPELHO de `public.ml_posvenda_destinos` (20261239). Mudou um, mude o outro.
// ─────────────────────────────────────────────────────────────────────────────
type Obj = Record<string, unknown>;

const ACAO_DESTINO: Record<string, string> = {
  send_message_to_complainant: "complainant",
  send_message_to_mediator: "mediator",
};

/** As ações que o ML oferece ao vendedor agora; nulo = o corpo não diz. */
export function acoesDoVendedor(raw: unknown): string[] | null {
  const players = (raw as Obj | null)?.players;
  if (!Array.isArray(players)) return null;
  let viu = false;
  const out: string[] = [];
  for (const p of players as Obj[]) {
    if (p?.role !== "respondent" || !Array.isArray(p.available_actions)) continue;
    viu = true;
    for (const a of p.available_actions as unknown[]) {
      const nome = typeof a === "string" ? a : typeof (a as Obj)?.action === "string" ? (a as Obj).action as string : null;
      if (nome && !out.includes(nome)) out.push(nome);
    }
  }
  return viu ? out : null;
}

/** Para quem dá para escrever: "complainant", "mediator". Reclamação fechada = []. */
export function destinosDaReclamacao(raw: unknown, status: string | null | undefined): string[] {
  if ((status ?? "") !== "opened") return [];
  const acoes = acoesDoVendedor(raw);
  if (acoes == null) return ["complainant"];
  const out: string[] = [];
  for (const a of acoes) {
    const d = ACAO_DESTINO[a];
    if (d && !out.includes(d)) out.push(d);
  }
  return out;
}

const NOME_DESTINO: Record<string, string> = { complainant: "o comprador", mediator: "a mediação do Mercado Livre" };

/** Frase para a tela quando o destino escolhido não vale nesta etapa. */
export function recusaDeDestino(escolhido: string, destinos: string[]): string {
  const quem = NOME_DESTINO[escolhido] ?? escolhido;
  if (destinos.length === 0) {
    return `Nesta etapa o Mercado Livre não aceita mensagem de vocês nesta reclamação (nem para ${quem}). A mensagem continua escrita aqui.`;
  }
  const outros = destinos.map((d) => NOME_DESTINO[d] ?? d).join(" ou ");
  return `Nesta etapa o Mercado Livre não aceita mensagem para ${quem}, só para ${outros}. Escolha o destino acima e envie de novo.`;
}

/** A recusa do ML é "ação inválida para este papel"? (o destino mudou de etapa) */
export function ehAcaoInvalida(erro: string | null | undefined): boolean {
  return /invalid action/i.test(erro ?? "");
}
