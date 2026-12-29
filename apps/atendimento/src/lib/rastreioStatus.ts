// O status que o Melhor Envio devolve vem em inglês ("released", "received").
// Aqui ele vira a palavra que a tela mostra. Palavra que a lista não conhece
// aparece como veio: é melhor que esconder.
const ROTULO: Record<string, string> = {
  pending: "etiqueta pendente",
  released: "etiqueta liberada",
  generated: "etiqueta gerada",
  posted: "postado",
  received: "recebido",
  in_transit: "em trânsito",
  transit: "em trânsito",
  out_for_delivery: "saiu para entrega",
  delivered: "entregue",
  undelivered: "não entregue",
  problem: "com problema",
  returning: "voltando ao remetente",
  returned: "devolvido ao remetente",
  canceled: "cancelado",
  cancelled: "cancelado",
  expired: "etiqueta vencida",
  paused: "pausado",
  suspended: "suspenso",
};

/** O status do Melhor Envio em português; desconhecido volta como veio. */
export function statusDoMelhorEnvio(s: string | null | undefined): string | null {
  const t = (s ?? "").trim();
  if (!t) return null;
  return ROTULO[t.toLowerCase()] ?? t;
}
