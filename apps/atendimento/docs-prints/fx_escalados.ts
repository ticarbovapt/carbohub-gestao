// Fixtures da área "escalados" (ver areas.ts): a aba /escalados, o botão
// "Escalar" e a decisão do gestor na devolução. Pessoas FICTÍCIAS.
// `?gestor=1` na URL do print mostra a visão do gestor.
const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const gestor = () => typeof window !== "undefined" && window.location.search.includes("gestor=1");

const ITENS = [
  { id: "e1", origem: "shopee_devolucao", ref: "2611300ABCDE01", titulo: "comprador_teste1", detalhe: "Shopee · devolução 2611300ABCDE01",
    motivo: "Cliente quer reembolso total e diz que o frasco veio quebrado; mandou 2 fotos.", status: "aberto",
    escalado_em: ha(35), escalado_por: "u-ana", escalado_por_nome: "Ana Souza", fechado_em: null, fechado_por_nome: null, nota: null },
  { id: "e2", origem: "whatsapp", ref: "1347087218483622:5584900000001", titulo: "Carla Mendes", detalhe: "CarboZé SAC",
    motivo: "Ameaçou abrir reclamação no Procon por atraso de 12 dias.", status: "aberto",
    escalado_em: ha(130), escalado_por: "u-bruno", escalado_por_nome: "Bruno Lima", fechado_em: null, fechado_por_nome: null, nota: null },
];
const FECHADOS = [
  { id: "e0", origem: "ml_reclamacao", ref: "5300000001", titulo: "Recebi o produto danificado", detalhe: "Mercado Livre · reclamação 5300000001",
    motivo: "Pede troca e reembolso do frete.", status: "resolvido", escalado_em: ha(60 * 26), escalado_por: "u-ana",
    escalado_por_nome: "Ana Souza", fechado_em: ha(60 * 20), fechado_por_nome: "Marina Alves", nota: "Reenviamos o kit; frete por nossa conta." },
];

// "Meus escalados" da Ana: um esperando, dois com retorno.
const MEUS_ABERTOS = [ITENS[0]];
const MEUS_FECHADOS = [
  { id: "e5", origem: "whatsapp", ref: "1347087218483622:5584900000002", titulo: "Rafael Costa", detalhe: "CarboZé SAC",
    motivo: "Quer reembolso de dois kits; diz que um veio vazado.", status: "resolvido", escalado_em: ha(60 * 5),
    fechado_em: ha(60 * 2), fechado_por_nome: "Marina Alves",
    nota: "Pode reembolsar um kit pelo Pix e reenviar o outro. Abra o caso de avaria no pós-venda." },
  { ...FECHADOS[0] },
];

export const RPC_FX: Record<string, unknown> = {
  carbo_atend_escalados_meus: (a: { p_status?: string; p_por_pagina?: number; p_id?: string | null }) => {
    const aberto = (a?.p_status ?? "aberto") === "aberto";
    const itens = aberto ? MEUS_ABERTOS : MEUS_FECHADOS;
    return { status: aberto ? "aberto" : "fechado", total: itens.length, abertos: MEUS_ABERTOS.length,
      fechados: MEUS_FECHADOS.length, pagina: 1, por_pagina: a?.p_por_pagina ?? 30, itens,
      item: [...MEUS_ABERTOS, ...MEUS_FECHADOS].find((e) => e.id === a?.p_id) ?? null };
  },
  carbo_atend_escalados_lista: (a: { p_status?: string; p_por_pagina?: number }) => {
    const aberto = (a?.p_status ?? "aberto") === "aberto";
    const itens = aberto ? ITENS : FECHADOS;
    return { gestor: gestor(), eu: gestor() ? "u-gestor" : "u-ana", status: aberto ? "aberto" : "fechado", total: itens.length, abertos: ITENS.length,
      pagina: 1, por_pagina: a?.p_por_pagina ?? 50, itens };
  },
  carbo_atend_escalado_de: (a: { p_origem?: string }) => ({
    escalado: gestor() && a?.p_origem === "shopee_devolucao"
      ? { id: "e1", motivo: ITENS[0].motivo, escalado_em: ITENS[0].escalado_em, escalado_por: "u-ana", escalado_por_nome: "Ana Souza" }
      : null,
    gestor: gestor(), eu: gestor() ? "u-gestor" : "u-ana",
  }),
};
