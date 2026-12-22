// Chat da Shopee (v2.sellerchat): o que a documentação diz e a função precisa
// saber. PURO — teste em `src/test/shopee/chat.test.ts`.
//
// Fontes (22/12/2026): páginas v2.sellerchat.* (send_message, read_conversation,
// get_one_conversation), FAQ 65 (tipos de mensagem) e comunicados 1168/1197
// (janela de envio) do Shopee Open Platform.

export const MAX_TEXTO = 600; // limite da Shopee para mensagem de texto

export interface ErroShopee {
  /** O que a pessoa lê. */
  texto: string;
  /** O comprador bloqueou a loja: a conversa sai da fila. */
  bloqueado: boolean;
  /** Vale tentar de novo daqui a pouco. */
  tentarDeNovo: boolean;
}

const REGRAS: { quando: RegExp; texto: string; bloqueado?: boolean; tentarDeNovo?: boolean }[] = [
  { quando: /error_blocked|receiver blocks? the sender/i, bloqueado: true,
    texto: "O comprador bloqueou a loja no chat da Shopee. Não dá para enviar mensagem a ele." },
  { quando: /error_sender_block_receiver|sender blocks? the receiver/i,
    texto: "A loja bloqueou este comprador na Shopee. Desbloqueie no painel da Shopee para escrever." },
  { quando: /user_is_forbidden/i,
    texto: "A Shopee só aceita mensagem por aqui quando o comprador escreveu nos últimos 7 dias, tem pedido nos últimos 30 dias ou devolução em andamento. Responda pelo painel da Shopee." },
  { quando: /reach_5_message_limit/i,
    texto: "A Shopee permite até 5 mensagens seguidas sem resposta do comprador." },
  { quando: /first_chat_without_order_info/i,
    texto: "Primeira mensagem para este comprador: a Shopee exige que ela parta de um pedido. Abra a conversa pelo pedido no painel da Shopee." },
  { quando: /exceed_send_limit/i, tentarDeNovo: true,
    texto: "Limite de envio da Shopee atingido. Tente de novo mais tarde." },
  { quando: /system_busy|error_server|rate.?limit/i, tentarDeNovo: true,
    texto: "A Shopee está ocupada agora. Tente de novo em instantes." },
  { quando: /error_business/i,
    texto: "A Shopee recusou: esta mesma mensagem já foi enviada a este comprador nas últimas 24 horas." },
  { quando: /message_is_censored|block_by_internal_safety/i,
    texto: "A Shopee bloqueou o texto (telefone, link ou palavra não permitida). Reescreva a mensagem." },
  { quando: /message_too_long/i,
    texto: `A mensagem passa do limite da Shopee (${MAX_TEXTO} caracteres).` },
  { quando: /frozen_re[cv]ei?ver/i, texto: "A conta do comprador está suspensa na Shopee." },
  { quando: /frozen_sender|sender_banned/i, texto: "O chat da loja está suspenso na Shopee. Veja o painel da Shopee." },
  { quando: /p2p_disable/i, texto: "O chat deste comprador está desativado na Shopee." },
  { quando: /shop_bound_subaccount|assigned_to_subaccount/i,
    texto: "A Shopee recusou: a distribuição do chat para subcontas está ligada na loja. Desligue em Configurações de chat, no painel da Shopee." },
  { quando: /need_verify_phone/i, texto: "A Shopee pede a verificação do telefone da loja antes de enviar." },
  { quando: /invalid_to_id|to_id_region_mismatch/i, texto: "A Shopee não reconheceu o comprador desta conversa." },
  { quando: /user_is_unauthorized|not_open_market|error_auth|error_permission|invalid_acc?ess_token|error_shop/i,
    texto: "A integração com a Shopee está sem permissão para o chat agora. Avise o TI." },
];

/** A recusa da Shopee (código + mensagem crus) em português. */
export function erroDaShopee(codigo: unknown, mensagem: unknown): ErroShopee {
  const cru = `${String(codigo ?? "")} ${String(mensagem ?? "")}`.trim();
  for (const r of REGRAS) {
    if (r.quando.test(cru)) return { texto: r.texto, bloqueado: !!r.bloqueado, tentarDeNovo: !!r.tentarDeNovo };
  }
  return { texto: cru ? `A Shopee recusou: ${cru.slice(0, 240)}` : "A Shopee recusou a mensagem.", bloqueado: false, tentarDeNovo: false };
}

/** Só dígitos: id de conversa e de mensagem passam de 2^53 e NUNCA viram Number. */
export const soDigitos = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  return /^[0-9]{1,25}$/.test(s) ? s : null;
};

/**
 * O corpo do `read_conversation`, escrito à mão: `conversation_id` é int64 na
 * Shopee (número, sem aspas) e não cabe num Number do JavaScript.
 */
export function corpoMarcarLida(conversa: unknown, ultimaMensagem: unknown): string | null {
  const c = soDigitos(conversa);
  const m = soDigitos(ultimaMensagem);
  if (!c || !m) return null;
  return `{"conversation_id":${c},"last_read_message_id":"${m}"}`;
}

/**
 * Ids grandes sem aspas na resposta da Shopee (o `conversation_id` do
 * `send_message` vem como número): vira texto ANTES do JSON.parse.
 */
export function protegerIdsGrandes(texto: string): string {
  return texto.replace(/("(?:conversation_id|message_id|last_read_message_id|latest_message_id|offset|next_offset)"\s*:\s*)(\d{16,})/g, '$1"$2"');
}
