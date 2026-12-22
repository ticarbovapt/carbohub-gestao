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
const base = { pedido_sn: null, pedido: null, ultima_tipo: "text", produto: null, tratada_em: null, tratada_motivo: null };
const CONV = [
  { ...base, conversation_id: "4706615164342644701", comprador: "comprador_teste4", nao_lidas: 2, mensagens: 3, ultima_em: ha(18),
    ultima_texto: "Bom dia, o kit serve para moto?", ultima_de_vendedor: false, esperando: true, situacao: "responder",
    ultimo_comprador_em: ha(18), ...dono(null) },
  { ...base, conversation_id: "4706615164342644705", comprador: "joana.silva22", nao_lidas: 1, mensagens: 5, ultima_em: ha(60 * 15),
    ultima_texto: "Meu pedido ainda não saiu, tem previsão?", ultima_de_vendedor: false, esperando: true, situacao: "responder",
    ultimo_comprador_em: ha(60 * 15), pedido_sn: "261218XYZ009", pedido: ped("CarboZé Sachê 10ml (kit 10)", 59.9, "READY_TO_SHIP"), ...dono(false) },
  { ...base, conversation_id: "4706615164342644703", comprador: "marcos_auto", nao_lidas: 1, mensagens: 1, ultima_em: ha(60 * 26),
    ultima_texto: "[produto]", ultima_tipo: "item", produto: "CarboZé Kit 5 Frascos 100ml", ultima_de_vendedor: false, esperando: false,
    situacao: "so_cartao", ultimo_comprador_em: ha(60 * 26), ...dono(null) },
  { ...base, conversation_id: "4706615164342644702", comprador: "comprador_teste1", nao_lidas: 0, mensagens: 4, ultima_em: ha(60 * 4),
    ultima_texto: "Já abrimos a devolução, o reembolso sai em até 3 dias.", ultima_de_vendedor: true, esperando: false, situacao: "respondida",
    ultimo_comprador_em: ha(60 * 5), pedido_sn: "261125XYZ001", pedido: ped("CarboZé Kit 5 Frascos 100ml", 149), ...dono(true) },
  { ...base, conversation_id: "4706615164342644706", comprador: "oficina.central", nao_lidas: 0, mensagens: 2, ultima_em: ha(60 * 24 * 3),
    ultima_texto: "Vocês entregam em Manaus?", ultima_de_vendedor: false, esperando: false, situacao: "tratada",
    tratada_em: ha(60 * 24 * 2), tratada_motivo: "Respondido no painel da Shopee", ultimo_comprador_em: ha(60 * 24 * 3), ...dono(true) },
  { ...base, conversation_id: "4706615164342644707", comprador: "luana.c08", nao_lidas: 0, mensagens: 3, ultima_em: ha(60 * 24 * 6),
    ultima_texto: "Quero cancelar", ultima_de_vendedor: false, esperando: false, situacao: "bloqueada",
    ultimo_comprador_em: ha(60 * 24 * 6), ...dono(null) },
];
const CONTAGENS = { abertas: 2, esperando: 1, devolucoes: 3, mensagens: 6, esperando_conversas: 2, nao_lidas: 3, tratadas: 2 };
const naSituacao = (sit?: string | null) => !sit ? CONV
  : sit === "responder" ? CONV.filter((c) => c.situacao === "responder")
  : sit === "nao_lidas" ? CONV.filter((c) => c.nao_lidas > 0)
  : CONV.filter((c) => c.situacao === "tratada" || c.situacao === "bloqueada");
const MSGS_DEVOLUCAO = [
  { id: "s0", de_vendedor: null, tipo: "notification", texto: "[aviso da Shopee]", em: ha(60 * 6.5) },
  { id: "s1", de_vendedor: false, tipo: "order", texto: "[pedido 261125XYZ001]", pedido_sn: "261125XYZ001", em: ha(60 * 6) },
  { id: "s2", de_vendedor: false, tipo: "text", texto: "Chegou com a tampa quebrada, o que faço?", em: ha(60 * 5) },
  { id: "s2f", de_vendedor: false, tipo: "image", texto: "[imagem]", em: EM_FOTO_SHOPEE },
  { id: "s3", de_vendedor: true, tipo: "text", texto: "Que pena! Pode abrir a devolução pelo app da Shopee, com uma foto.", em: ha(60 * 4.5) },
  { id: "s4", de_vendedor: true, tipo: "text", texto: "Já abrimos a devolução, o reembolso sai em até 3 dias.", em: ha(60 * 4) },
];
const MSGS_PERGUNTA = [
  { id: "p1", de_vendedor: false, tipo: "item", texto: "[produto]", produto: "CarboZé Kit 5 Frascos 100ml", em: ha(22) },
  { id: "p2", de_vendedor: true, tipo: "text", texto: "Olá! Bem-vindo à loja CarboZé. Já vamos te atender.", automatica: true, em: ha(22) },
  { id: "p3", de_vendedor: false, tipo: "text", texto: "Bom dia, o kit serve para moto?", em: ha(18) },
];

export const RPC_FX: Record<string, unknown> = {
  carbo_shopee_posvenda_lista: (a: { p_aba?: string; p_situacao?: string | null }) => {
    const aba = a?.p_aba ?? "abertas";
    const itens = aba === "mensagens" ? naSituacao(a?.p_situacao) : aba === "devolucoes" ? DEV_TODAS : DEV;
    return { aba, total: itens.length, pagina: 1, por_pagina: 50, itens, contagens: CONTAGENS,
      sincronizacao: { em: ha(2), ok: true, erro: null }, eu: EU };
  },
  carbo_shopee_posvenda_devolucao: () => ({
    ...DEV[0], ...dono(null), solucao: "0", precisa_envio: true, rastreio: null, fotos: 2, videos: 0, eu: EU,
    itens: [{ nome: "CarboZé Kit 5 Frascos 100ml", quantidade: 1, preco: 149, sku: "124" }],
    conversa: { conversation_id: CONV[1].conversation_id, mensagens: 4 },
  }),
  carbo_shopee_posvenda_conversa: (a: { p_conversa?: string }) => {
    const c = CONV.find((x) => x.conversation_id === a?.p_conversa) ?? CONV[3];
    const daDevolucao = c.conversation_id === CONV[3].conversation_id;
    return {
      ...c, verificado_em: ha(1), eu: EU, responder_ativo: true, max_caracteres: 600,
      tratada_por_nome: c.tratada_em ? "Ana Souza" : null, bloqueada_em: c.situacao === "bloqueada" ? ha(60 * 24 * 5) : null,
      devolucoes: daDevolucao ? [{ return_sn: DEV[0].return_sn, status: "REQUESTED", motivo: "ITEM_DAMAGED" }] : [],
      mensagens: daDevolucao ? MSGS_DEVOLUCAO : MSGS_PERGUNTA,
    };
  },
  carbo_shopee_posvenda_conversa_tratar: () => ({ ok: true, situacao: "tratada" }),
  "fn:shopee-posvenda": () => ({ ok: true, pulou: true }),
  carbo_shopee_posvenda_assumir: () => null,
};
