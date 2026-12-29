/**
 * "Em atendimento por X", o aviso antes de enviar e o recado em destaque
 * (etapa 7 do documento do pós-venda, 29/12/2026). Regras PURAS; quem fala com
 * o banco é `hooks/useEmAtendimento.ts`.
 *
 * ⚠️ A trava é AVISO entre colegas, não permissão: quem confirma na tela envia
 * mesmo assim. Por isso leitura que falha deixa passar.
 */

export interface Atendendo {
  wa_id: string;
  user_id: string;
  nome: string | null;
  desde: string;
  ate: string;
}

export interface RecadoEmDestaque {
  id: string;
  wa_id: string;
  texto: string;
  autor_nome: string | null;
  criado_em: string;
}

export interface AvisosDaCaixa {
  minutos: number;
  atendendo: Atendendo[];
  destaques: RecadoEmDestaque[];
}

/** O que o banco responde logo antes de um envio. */
export interface AntesDeEnviar {
  outra_pessoa: { user_id: string; nome: string | null; desde: string; ate: string } | null;
  respondeu: { wamid: string; nome: string | null; em: string; tipo: string; texto: string } | null;
}

export function primeiroNomeDe(nome: string | null | undefined): string {
  const n = (nome ?? "").trim().split(/\s+/)[0] ?? "";
  return n || "Alguém";
}

/** Quem está com a conversa AGORA e não sou eu. Vencida não conta. */
export function outroAtendendo(
  avisos: AvisosDaCaixa | null | undefined, waId: string, meuId: string | null | undefined,
  agora: number = Date.now(),
): Atendendo | null {
  const t = avisos?.atendendo.find((a) => a.wa_id === waId);
  if (!t || t.user_id === meuId) return null;
  return new Date(t.ate).getTime() > agora ? t : null;
}

/** Mapa wa_id → primeiro nome de quem atende (sem mim), para a lista. */
export function atendendoPorConversa(
  avisos: AvisosDaCaixa | null | undefined, meuId: string | null | undefined,
  agora: number = Date.now(),
): Map<string, string> {
  const m = new Map<string, string>();
  for (const a of avisos?.atendendo ?? []) {
    if (a.user_id === meuId) continue;
    if (new Date(a.ate).getTime() <= agora) continue;
    m.set(a.wa_id, primeiroNomeDe(a.nome));
  }
  return m;
}

export function destaquesDaConversa(
  avisos: AvisosDaCaixa | null | undefined, waId: string,
): RecadoEmDestaque[] {
  return (avisos?.destaques ?? []).filter((d) => d.wa_id === waId);
}

function horaCurta(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", {
    hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo",
  });
}

/**
 * A chave do que já foi confirmado nesta visita: confirmar de novo a MESMA
 * resposta da MESMA pessoa a cada envio seria clique sem leitura.
 */
export function chaveDoAviso(r: AntesDeEnviar): string | null {
  const partes: string[] = [];
  if (r.outra_pessoa) partes.push(`p:${r.outra_pessoa.user_id}`);
  if (r.respondeu) partes.push(`r:${r.respondeu.wamid}`);
  return partes.length ? partes.join("|") : null;
}

/**
 * A pergunta que a tela faz antes de enviar — ou nulo quando não há o que
 * perguntar (ninguém na frente, ou a pessoa já confirmou este mesmo aviso).
 */
export function perguntaAntesDeEnviar(
  r: AntesDeEnviar | null | undefined, jaConfirmado: string | null,
): { titulo: string; mensagem: string; chave: string } | null {
  if (!r) return null;
  const chave = chaveDoAviso(r);
  if (!chave || chave === jaConfirmado) return null;

  const linhas: string[] = [];
  if (r.outra_pessoa) {
    linhas.push(`${primeiroNomeDe(r.outra_pessoa.nome)} está escrevendo nesta conversa desde ${horaCurta(r.outra_pessoa.desde)}.`);
  }
  if (r.respondeu) {
    const dito = r.respondeu.texto.trim()
      ? `"${r.respondeu.texto.trim().slice(0, 240)}"`
      : r.respondeu.tipo === "template" ? "(modelo de mensagem)" : "(arquivo)";
    linhas.push(`${primeiroNomeDe(r.respondeu.nome)} respondeu às ${horaCurta(r.respondeu.em)}, depois da última mensagem do cliente: ${dito}`);
  }
  const quem = primeiroNomeDe(r.outra_pessoa?.nome ?? r.respondeu?.nome);
  return {
    titulo: r.outra_pessoa ? `${quem} está respondendo agora` : `${quem} já respondeu`,
    mensagem: linhas.join("\n\n"),
    chave,
  };
}

/** De quanto em quanto tempo a tela renova a trava enquanto a pessoa escreve. */
export const BATIDA_MS = 60_000;
