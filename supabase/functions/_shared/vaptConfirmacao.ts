// ─────────────────────────────────────────────────────────────────────────────
// vaptConfirmacao — a mensagem que a CarboVapt manda no WhatsApp quando a
// conversa do site termina (20261316). Regras puras, sem Deno e sem rede.
//
// Dois modelos (templates) da Meta, os dois com PERGUNTA e dois botões de
// resposta rápida — a resposta abre a conversa na caixa do Atendimento:
//
//   vapt_confirmacao_agendamento   {{1}} nome · {{2}} veículo · {{3}} Centro
//                                  {{4}} preferência · {{5}} pagamento
//   vapt_contato_consultor         {{1}} nome · {{2}} veículo
//   vapt_retomada_atendimento      {{1}} nome   (quem deixou o telefone e parou há 1 hora — 20261317)
//
// ⚠️ As variáveis são POSICIONAIS e a ordem é a de cima. Mudou o modelo na
//    Meta, mudou aqui. Variável vazia é recusa da Meta (132000): toda variável
//    tem um texto de reserva.
// ⚠️ Os textos abaixo são os que foram para aprovação. Servem para o balão na
//    caixa do Atendimento quando o catálogo ainda não tem o corpo aprovado.
// ─────────────────────────────────────────────────────────────────────────────
import { montarPayload, normalizarBR, type PayloadMontado, type VarTemplate } from "./metaTemplate.ts";

export type TipoDeConfirmacao = "agenda" | "consultor" | "retomada";

export interface ItemDaConfirmacao {
  conversa: string;
  tipo: TipoDeConfirmacao;
  modelo: string;
  telefone: string | null;
  nome?: string | null;
  veiculo?: string | null;
  centro?: string | null;
  preferencia?: string | null;
  pagamento?: string | null;
}

export const VARIAVEIS: Record<TipoDeConfirmacao, VarTemplate[]> = {
  agenda: [
    { nome: "1", de: "nome", fallback: "cliente" },
    { nome: "2", de: "veiculo", fallback: "a confirmar" },
    { nome: "3", de: "centro", fallback: "a confirmar" },
    { nome: "4", de: "preferencia", fallback: "a combinar" },
    { nome: "5", de: "pagamento", fallback: "a combinar com o consultor" },
  ],
  consultor: [
    { nome: "1", de: "nome", fallback: "cliente" },
    { nome: "2", de: "veiculo", fallback: "veículo" },
  ],
  retomada: [
    { nome: "1", de: "nome", fallback: "cliente" },
  ],
};

export const TEXTO_DE_RESERVA: Record<TipoDeConfirmacao, string> = {
  agenda:
    "Olá, {{1}}! Aqui é a CarboVapt. Recebemos o seu pedido de agendamento da descarbonização pelo nosso site. Confira os dados:\n\n" +
    "Veículo: {{2}}\nCentro Autorizado: {{3}}\nPreferência: {{4}}\nPagamento: {{5}}\n\n" +
    "Está tudo certo? Depois da sua resposta, o nosso consultor continua o atendimento por aqui.",
  consultor:
    "Olá, {{1}}! Aqui é a CarboVapt. Recebemos o seu contato pelo nosso site sobre a descarbonização do seu {{2}}.\n\n" +
    "O nosso consultor vai te atender por este número. Podemos continuar a conversa por aqui?",
  retomada:
    "Olá, {{1}}! Aqui é a CarboVapt. Vimos que você começou o seu atendimento pelo nosso site e não chegou a concluir.\n\n" +
    "Ficou alguma dúvida ou quer uma ajuda para continuar? É só responder por aqui que o nosso consultor te atende.",
};

/**
 * Um modelo, como a Meta o devolve em `GET /{waba}/message_templates`, virando
 * a linha do catálogo (`carbo_wa_modelos_meta`). `null` quando não é o modelo
 * pedido ou vem sem nome/idioma.
 */
export function linhaDoCatalogo(waba: string, nome: string, bruto: unknown, agora = new Date()): Record<string, unknown> | null {
  const m = bruto && typeof bruto === "object" ? bruto as Record<string, unknown> : null;
  if (!m || m.name !== nome || typeof m.language !== "string" || !m.language) return null;
  const componentes = Array.isArray(m.components) ? m.components as Record<string, unknown>[] : [];
  const corpo = componentes.find((c) => String(c?.type ?? "").toUpperCase() === "BODY");
  const texto = typeof corpo?.text === "string" ? corpo.text : null;
  return {
    waba_id: waba, nome, idioma: m.language,
    categoria: typeof m.category === "string" ? m.category : null,
    status: typeof m.status === "string" ? m.status.toUpperCase() : null,
    meta_template_id: m.id != null ? String(m.id) : null,
    texto, tem_variaveis: texto ? /\{\{[^}]+\}\}/.test(texto) : null,
    componentes, origem: "meta", lido_em: agora.toISOString(),
  };
}

/** O pedido à Meta. `body: null` quando o telefone não serve ou falta variável (não deveria: há reserva). */
export function pedidoDaConfirmacao(it: ItemDaConfirmacao, idioma: string): PayloadMontado & { para: string | null } {
  const para = normalizarBR(it.telefone);
  if (!para) return { body: null, faltando: ["telefone"], valores: {}, para: null };
  const m = montarPayload(para, it.modelo, idioma, VARIAVEIS[it.tipo], it as unknown as Record<string, unknown>);
  return { ...m, para };
}

/** O texto que fica na conversa da caixa do Atendimento. */
export function textoDaConfirmacao(corpo: string | null | undefined, valores: Record<string, string>): string {
  return String(corpo ?? "").replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => valores[k] ?? "");
}
