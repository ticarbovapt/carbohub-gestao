// ─────────────────────────────────────────────────────────────────────────────
// zeMensagem — a primeira mensagem que o número do SAC manda no WhatsApp a quem
// pediu contato ao Zé (20261329). Regras puras, sem Deno e sem rede.
//
// Três modelos da Meta, na conta da CarboZé, todos com {{1}} nome · {{2}} assunto:
//   ze_sac_atendimento      dúvida, pedido, FDS, outro assunto
//   ze_sac_fotos            problema com o produto e troca: já pede as fotos
//   ze_comercial_recebido   parceria e compra de 500 mL ou 1 L (só avisa)
//
// ⚠️ As variáveis são POSICIONAIS. Mudou o modelo na Meta, mudou aqui. Variável
//    vazia é recusa da Meta (132000): as duas têm texto de reserva.
// ⚠️ O telefone é digitado por um desconhecido e pode ser de outra pessoa: nada
//    do que ele escreveu entra na mensagem. O nome passa por `primeiroNome` e o
//    assunto é da lista fechada (`ASSUNTOS`).
// ⚠️ "Não fui eu" é comparado por texto no webhook e na `carbo_assistente_engano`.
// ─────────────────────────────────────────────────────────────────────────────
import { montarPayload, normalizarBR, type PayloadMontado, type VarTemplate } from "./metaTemplate.ts";

export type TipoDeMensagem = "sac" | "fotos" | "comercial";
export const BOTAO_CONTINUAR = "Continuar atendimento";
export const BOTAO_ENGANO = "Não fui eu";

const VARIAVEIS: VarTemplate[] = [
  { nome: "1", de: "nome", fallback: "tudo bem" },
  { nome: "2", de: "assunto", fallback: "Atendimento do CarboZé" },
];

const HORARIO = "Atendemos de segunda a sexta, das 8h às 17h, exceto feriados.";
/** Os textos que foram para aprovação: o balão nas Conversas quando o catálogo ainda não tem o corpo. */
export const TEXTO_DE_RESERVA: Record<TipoDeMensagem, string> = {
  sac:
    "Olá, {{1}}! Aqui é o SAC do CarboZé.\n\n" +
    "Você pediu atendimento no chat do nosso site e vamos continuar por aqui.\n\nAssunto: {{2}}\n\n" +
    `Para falar com o nosso time, toque em *${BOTAO_CONTINUAR}*.\n\n${HORARIO}`,
  fotos:
    "Olá, {{1}}! Aqui é o SAC do CarboZé.\n\n" +
    "Você pediu atendimento no chat do nosso site e vamos continuar por aqui.\n\nAssunto: {{2}}\n\n" +
    "Para o nosso time analisar o seu caso, envie nesta conversa:\n1. Fotos e vídeo do problema\n" +
    "2. Foto do lote e da validade, que ficam no rótulo\n3. Fotos do saco de envio, do jeito que chegou\n" +
    "4. Fotos da embalagem dos frascos ou dos sachês\n\n" +
    `Se não tiver as fotos agora, toque em *${BOTAO_CONTINUAR}*.\n\n${HORARIO}`,
  comercial:
    "Olá, {{1}}! Aqui é o CarboZé.\n\n" +
    "Recebemos o pedido de contato que você fez no chat do nosso site.\n\nAssunto: {{2}}\n\n" +
    "O nosso time comercial vai te chamar no WhatsApp por outro número, de segunda a sexta, das 8h às 17h, exceto feriados.",
};

/** Só letras, até 20: "Ana www.golpe.com" vira "Ana". Sem nome que preste, `null` (entra a reserva). */
export function primeiroNome(nome: string | null | undefined): string | null {
  const p = String(nome ?? "").trim().split(/\s+/)[0] ?? "";
  if (!/^\p{L}[\p{L}'’-]{1,19}$/u.test(p)) return null;
  return p[0].toUpperCase() + p.slice(1);
}

/** O que a `carbo_assistente_mensagem_reservar` devolve. */
export interface Reserva {
  enviar: boolean; motivo?: string;
  numero_id?: string; idioma?: string; modelo?: string; tipo?: TipoDeMensagem;
  nome?: string | null; telefone?: string | null; assunto?: string | null; corpo?: string | null;
}

export function pedidoDaMensagem(r: Reserva): PayloadMontado & { para: string | null; texto: string } {
  const para = normalizarBR(r.telefone ?? "");
  if (!para || !r.modelo) return { body: null, faltando: ["telefone"], valores: {}, para: null, texto: "" };
  const m = montarPayload(para, r.modelo, r.idioma ?? "pt_BR", VARIAVEIS, { nome: primeiroNome(r.nome), assunto: r.assunto });
  const corpo = r.corpo || TEXTO_DE_RESERVA[r.tipo ?? "sac"];
  return { ...m, para, texto: corpo.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, k) => m.valores[k] ?? "") };
}

/** A pessoa tocou em "Não fui eu"? (resposta de botão de modelo) */
export const ehEngano = (formato: string | null | undefined, texto: string | null | undefined) =>
  formato === "button" && String(texto ?? "").trim().toLowerCase() === BOTAO_ENGANO.toLowerCase();
