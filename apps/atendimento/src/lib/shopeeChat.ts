// Shopee → aba Mensagens: os RÓTULOS da tela. A regra de quem espera resposta
// mora no banco (`shopee_conversa_situacao`, migração 20261307); aqui só o que
// a pessoa lê. PURO — teste em `src/test/shopee/chat.test.ts`.

export type SituacaoShopee =
  | "responder" | "tratada" | "bloqueada" | "antiga" | "so_cartao" | "respondida" | "sem_fala";

export const SITUACAO: Record<SituacaoShopee, { rotulo: string; tom: "urgente" | "neutro" | "feito" | "aviso" }> = {
  responder:  { rotulo: "Para responder", tom: "urgente" },
  tratada:    { rotulo: "Tratada", tom: "feito" },
  bloqueada:  { rotulo: "Comprador bloqueou a loja", tom: "aviso" },
  antiga:     { rotulo: "Sem resposta há mais de 30 dias", tom: "neutro" },
  so_cartao:  { rotulo: "Só abriu o chat", tom: "neutro" },
  respondida: { rotulo: "Respondida", tom: "feito" },
  sem_fala:   { rotulo: "Só avisos da Shopee", tom: "neutro" },
};

export function situacaoDe(s: string | null | undefined, esperando?: boolean | null): SituacaoShopee {
  if (s && s in SITUACAO) return s as SituacaoShopee;
  // Antes da 20261307 a função só devolvia `esperando`.
  return esperando ? "responder" : "respondida";
}

/** Os motivos de "Marcar como tratada" (texto que fica no histórico). */
export const MOTIVOS_TRATAR = [
  "Respondido no painel da Shopee",
  "Não precisa de resposta",
  "Resolvido por outro canal",
  "Comprador bloqueou a loja",
] as const;

/** O que mostrar no lugar de "[produto]", "[figurinha]"… */
export function previaDaMensagem(m: { texto: string | null; tipo?: string | null; produto?: string | null; pedido_sn?: string | null }): string {
  const t = (m.texto ?? "").trim();
  switch (m.tipo ?? "") {
    case "item": case "product": case "product_new": return m.produto ? `Anúncio: ${m.produto}` : "Abriu o chat por um anúncio";
    case "item_list": return "Lista de produtos";
    case "order": return m.pedido_sn ? `Pedido ${m.pedido_sn}` : t.replace(/^\[|\]$/g, "").replace(/^pedido/, "Pedido") || "Pedido";
    case "sticker": return "Figurinha";
    case "image": return "Imagem";
    case "video": return "Vídeo";
    case "voucher": return "Cupom";
    case "notification": case "system": case "system_message": return "Aviso da Shopee";
  }
  if (/^\[.*\]$/.test(t)) {
    const d = t.slice(1, -1);
    const mapa: Record<string, string> = { produto: "Abriu o chat por um anúncio", produtos: "Lista de produtos", figurinha: "Figurinha",
      imagem: "Imagem", "vídeo": "Vídeo", cupom: "Cupom", "aviso da Shopee": "Aviso da Shopee" };
    return mapa[d] ?? d.charAt(0).toUpperCase() + d.slice(1);
  }
  return t;
}

/** "há 12 min", "há 3 h", "há 5 dias". */
export function haQuanto(iso: string | null | undefined, agora = Date.now()): string {
  if (!iso) return "";
  const min = Math.max(0, Math.round((agora - new Date(iso).getTime()) / 60000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  return `há ${d} ${d === 1 ? "dia" : "dias"}`;
}

/** Espera longa (para pintar de vermelho): mais de 12 h, o prazo da taxa de resposta da Shopee. */
export const esperaLonga = (iso: string | null | undefined, agora = Date.now()) =>
  !!iso && agora - new Date(iso).getTime() > 12 * 3600_000;

/** O erro do envio, em português. Espelho curto de `_shared/shopeeChat.ts` para a mensagem crua que sobrar. */
export function erroDoEnvio(msg: string): string {
  const m = msg || "";
  if (/blocks? the sender|blocked/i.test(m)) return "O comprador bloqueou a loja no chat da Shopee. Não dá para enviar mensagem a ele.";
  return m;
}

/**
 * A Shopee recusa mensagem enviada pela integração quando as três coisas valem:
 * o comprador não escreve há mais de 7 dias, não há pedido nos últimos 30 e não
 * há devolução em andamento (comunicados 1168 e 1197 do Open Platform).
 * Aqui só o que a tela SABE: é aviso, quem recusa é a Shopee.
 */
export function foraDaJanelaDeEnvio(c: {
  ultimo_comprador_em?: string | null; pedido?: { comprado_em: string | null } | null;
  devolucoes?: { status: string | null }[];
}, agora = Date.now()): boolean {
  const dias = (iso: string | null | undefined) => (iso ? (agora - new Date(iso).getTime()) / 86400_000 : Infinity);
  if (dias(c.ultimo_comprador_em) <= 7) return false;
  if (dias(c.pedido?.comprado_em) <= 30) return false;
  const abertas = (c.devolucoes ?? []).some((d) => ["REQUESTED", "PROCESSING", "JUDGING", "SELLER_DISPUTE", "ACCEPTED"].includes(d.status ?? ""));
  return !abertas;
}

export const iniciais = (nome: string | null | undefined) =>
  (nome ?? "?").replace(/[^A-Za-zÀ-ÿ0-9 ]/g, " ").trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "?";
