// Fixtures da área "shopee" (ver areas.ts): a tela /shopee.
// Compradores, pedidos e textos FICTÍCIOS; os horários andam com o relógio.
import { EM_FOTO_SHOPEE } from "./fx_fotos";
const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const daqui = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const EU = "u-eu";
const dono = (eu: boolean | null) => eu == null ? { responsavel: null, responsavel_nome: null }
  : eu ? { responsavel: EU, responsavel_nome: "Ana Souza" } : { responsavel: "u-outro", responsavel_nome: "Bruno Lima" };
const ped = (produtos: string, total: number, status = "COMPLETED") =>
  ({ produtos, unidades: 1, total, status, comprado_em: ha(60 * 24 * 8), comprador: "Cliente Teste" });

const DEV = [
  { return_sn: "2611300ABCDE01", order_sn: "261125XYZ001", status: "REQUESTED", negociacao: null, prova: null,
    motivo: "ITEM_DAMAGED", texto_motivo: "O frasco chegou com a tampa quebrada", valor: 149, moeda: "BRL",
    criada_em: ha(60 * 6), atualizada_em: ha(60 * 5), prazo: daqui(60 * 20), esperando: true,
    comprador: "comprador_teste1", itens: "CarboZé Kit 5 Frascos 100ml", pedido: ped("CarboZé Kit 5 Frascos 100ml", 149), ...dono(true) },
  { return_sn: "2611290ABCDE02", order_sn: "261120XYZ002", status: "PROCESSING", negociacao: "PENDING_BUYER_RESPOND", prova: null,
    motivo: "NONRECEIPT", texto_motivo: "Não chegou", valor: 89.9, moeda: "BRL",
    criada_em: ha(60 * 30), atualizada_em: ha(60 * 12), prazo: daqui(60 * 50), esperando: false,
    comprador: "comprador_teste2", itens: "CarboZé Sachê 10ml (kit 10)", pedido: ped("CarboZé Sachê 10ml (kit 10)", 89.9, "SHIPPED"), ...dono(false) },
];
const DEV_TODAS = [...DEV,
  { return_sn: "2610200ABCDE03", order_sn: "261015XYZ003", status: "ACCEPTED", negociacao: null, prova: null,
    motivo: "CHANGE_MIND", texto_motivo: null, valor: 39.9, moeda: "BRL", criada_em: ha(60 * 24 * 40),
    atualizada_em: ha(60 * 24 * 38), prazo: null, esperando: false, comprador: "comprador_teste3",
    itens: "CarboZé 100ml", pedido: ped("CarboZé 100ml", 39.9), ...dono(null) },
];
const CONV = [
  { conversation_id: "4706615164342644701", comprador: "comprador_teste4", nao_lidas: 2, mensagens: 3, ultima_em: ha(18),
    ultima_texto: "Bom dia, o kit serve para moto?", ultima_de_vendedor: false, esperando: true,
    ultimo_comprador_em: ha(18), pedido_sn: null, pedido: null, ...dono(null) },
  { conversation_id: "4706615164342644702", comprador: "comprador_teste1", nao_lidas: 0, mensagens: 4, ultima_em: ha(60 * 4),
    ultima_texto: "Já abrimos a devolução, o reembolso sai em até 3 dias.", ultima_de_vendedor: true, esperando: false,
    ultimo_comprador_em: ha(60 * 5), pedido_sn: "261125XYZ001", pedido: ped("CarboZé Kit 5 Frascos 100ml", 149), ...dono(true) },
];
const CONTAGENS = { abertas: 2, esperando: 1, devolucoes: 3, mensagens: 2, esperando_conversas: 1, nao_lidas: 1 };

export const RPC_FX: Record<string, unknown> = {
  carbo_shopee_posvenda_lista: (a: { p_aba?: string }) => {
    const aba = a?.p_aba ?? "abertas";
    const itens = aba === "mensagens" ? CONV : aba === "devolucoes" ? DEV_TODAS : DEV;
    return { aba, total: itens.length, pagina: 1, por_pagina: 50, itens, contagens: CONTAGENS,
      sincronizacao: { em: ha(7), ok: true, erro: null }, eu: EU };
  },
  carbo_shopee_posvenda_devolucao: () => ({
    ...DEV[0], ...dono(null), solucao: "0", precisa_envio: true, rastreio: null, fotos: 2, videos: 0, eu: EU,
    itens: [{ nome: "CarboZé Kit 5 Frascos 100ml", quantidade: 1, preco: 149, sku: "124" }],
    conversa: { conversation_id: CONV[1].conversation_id, mensagens: 4 },
  }),
  carbo_shopee_posvenda_conversa: () => ({
    conversation_id: CONV[1].conversation_id, comprador: "comprador_teste1", nao_lidas: 0, verificado_em: ha(7),
    pedido_sn: "261125XYZ001", pedido: ped("CarboZé Kit 5 Frascos 100ml", 149), esperando: false, ...dono(true), eu: EU,
    responder_ativo: true, max_caracteres: 1000,
    devolucoes: [{ return_sn: DEV[0].return_sn, status: "REQUESTED", motivo: "ITEM_DAMAGED" }],
    mensagens: [
      { id: "s0", de_vendedor: null, tipo: "notification", texto: "[aviso da Shopee]", em: ha(60 * 6.5) },
      { id: "s1", de_vendedor: false, tipo: "order", texto: "[pedido 261125XYZ001]", em: ha(60 * 6) },
      { id: "s2", de_vendedor: false, tipo: "text", texto: "Chegou com a tampa quebrada, o que faço?", em: ha(60 * 5) },
      { id: "s2f", de_vendedor: false, tipo: "image", texto: "[imagem]", em: EM_FOTO_SHOPEE },
      { id: "s3", de_vendedor: true, tipo: "text", texto: "Que pena! Pode abrir a devolução pelo app da Shopee, com uma foto.", em: ha(60 * 4.5) },
      { id: "s4", de_vendedor: true, tipo: "text", texto: "Já abrimos a devolução, o reembolso sai em até 3 dias.", em: ha(60 * 4) },
    ],
  }),
  carbo_shopee_posvenda_assumir: () => null,
};
