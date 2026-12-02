// Fixtures da área "mercadolivre" (ver areas.ts): a tela /mercado-livre.
// Compradores, pedidos e textos FICTÍCIOS; os horários andam com o relógio.
import { EM_FOTO_ML } from "./fx_fotos";
const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const daqui = (min: number) => new Date(Date.now() + min * 60_000).toISOString();

const ped = (pedido: string, produtos: string, comprador: string, total: number, status = "delivered", pack = pedido) => ({
  platform: "mercadolivre_full", pedido, pack, produtos, unidades: 1, total, status,
  comprado_em: ha(60 * 24 * 9), comprador, pedidos: [pedido],
});

const EU = "u-eu";
const dono = (eu: boolean | null) => eu == null ? { responsavel: null, responsavel_nome: null }
  : eu ? { responsavel: EU, responsavel_nome: "Ana Souza" } : { responsavel: "u-outro", responsavel_nome: "Bruno Lima" };
const SID = 3644714010;

const RECL = [
  { claim_id: 5300000001, conta: "mercadolivre_full", status: "opened", tipo: "mediations", etapa: "claim", motivo: "PDD9939",
    acao_responsavel: "seller", prazo: daqui(60 * 9), titulo: "Recebi o produto danificado", problema: "O frasco chegou vazado",
    criada_em: ha(60 * 30), atualizada_em: ha(40), recurso: "order", pedido_id: "2000011223344", mensagens: 2,
    pedido: ped("2000011223344", "CarboZé Kit 5 Frascos 100ml", "COMPRADOR_TESTE1", 149) },
  { claim_id: 5300000002, conta: "mercadolivre_full", status: "opened", tipo: "mediations", etapa: "claim", motivo: "PNR",
    acao_responsavel: "seller", prazo: daqui(60 * 40), titulo: "Não recebi o produto", problema: "O pacote não chegou",
    criada_em: ha(60 * 20), atualizada_em: ha(60 * 3), recurso: "order", pedido_id: "2000011223355", mensagens: 1,
    pedido: ped("2000011223355", "CarboZé Sachê 10ml (kit 10)", "COMPRADOR_TESTE2", 89.9, "shipped") },
  { claim_id: 5300000003, conta: "mercadolivre_full", status: "opened", tipo: "returns", etapa: "dispute", motivo: "PDD",
    acao_responsavel: "mediator", prazo: null, titulo: "Quero devolver o produto", problema: "Não era o que esperava",
    criada_em: ha(60 * 24 * 4), atualizada_em: ha(60 * 10), recurso: "order", pedido_id: "2000011223366", mensagens: 3,
    pedido: ped("2000011223366", "CarboZé 1 Litro", "COMPRADOR_TESTE3", 229) },
  { claim_id: 5300000004, conta: "mercadolivre_full", status: "opened", tipo: "mediations", etapa: "claim", motivo: "PDD",
    acao_responsavel: "complainant", prazo: null, titulo: "O produto é diferente do anunciado", problema: "Veio outra versão",
    criada_em: ha(60 * 24 * 2), atualizada_em: ha(60 * 26), recurso: "order", pedido_id: "2000011223377", mensagens: 2,
    pedido: ped("2000011223377", "CarboZé Kit 5 Frascos 100ml", "COMPRADOR_TESTE4", 149) },
];
const ENCERRADAS = [
  { ...RECL[0], claim_id: 5299999991, status: "closed", etapa: "none", acao_responsavel: null, prazo: null,
    titulo: "Faltou um frasco no kit", problema: "Recebi 4 de 5", atualizada_em: ha(60 * 24 * 12),
    pedido: ped("2000011220001", "CarboZé Kit 5 Frascos 100ml", "COMPRADOR_TESTE5", 149) },
  // Cancelamento: o ML não tem detalhe (sem título nem problema); o pedido vem pelo ENVIO.
  { ...RECL[0], claim_id: 5299999992, status: "closed", tipo: "cancel_purchase", etapa: "none", motivo: "PNR9661",
    acao_responsavel: null, prazo: null, titulo: null, problema: null, criada_em: ha(60 * 24 * 3 + 3), atualizada_em: ha(60 * 24 * 3), recurso: "shipment",
    pedido_id: "2000011220002", mensagens: 0,
    pedido: ped("2000011220002", "CarboZé Frasco 100ml", "COMPRADOR_TESTE9", 59.9, "cancelled") },
];

const CONV = [
  { pack_id: "2000006655443", seller_id: 3644714010, conta: "mercadolivre_full", nao_lidas: 1, mensagens: 3, ultima_msg_em: ha(25),
    ultima: { texto: "Boa tarde, quanto tempo leva para chegar em Recife?", de_vendedor: false },
    pedido: ped("2000006655443", "CarboZé Kit 5 Frascos 100ml", "COMPRADOR_TESTE6", 149, "shipped") },
  { pack_id: "2000006655444", seller_id: 3644714010, conta: "mercadolivre_full", nao_lidas: 0, mensagens: 2, ultima_msg_em: ha(60 * 5),
    ultima: { texto: "Pode usar em motor flex sim, a dosagem é a mesma.", de_vendedor: true },
    pedido: ped("2000006655444", "CarboZé 100ml", "COMPRADOR_TESTE7", 39.9, "delivered") },
  { pack_id: "2000006655445", seller_id: 3644714010, conta: "mercadolivre_full", nao_lidas: 0, mensagens: 1, ultima_msg_em: ha(60 * 30),
    ultima: { texto: "Chegou certinho, obrigado!", de_vendedor: false },
    pedido: ped("2000006655445", "CarboZé Sachê 10ml (kit 10)", "COMPRADOR_TESTE8", 89.9) },
];

// Dono e "esperando" por item (5c): 1ª reclamação com você, 2ª sem dono, 3ª com um colega.
const DONOS_RECL = [true, null, false, null];
const RECL_DONO = RECL.map((r, i) => ({ ...r, seller_id: SID, ...dono(DONOS_RECL[i]),
  esperando: r.status === "opened" && r.acao_responsavel === "seller" }));
const ENC_DONO = ENCERRADAS.map((r) => ({ ...r, seller_id: SID, ...dono(false), esperando: false }));
const CONV_DONO = CONV.map((c, i) => ({ ...c, ...dono(i === 0 ? null : i === 2 ? true : false),
  esperando: c.ultima?.de_vendedor === false && i === 0, ultimo_comprador_em: c.ultima_msg_em }));

const CONTAGENS = { abertas: 4, vendedor_age: 2, vencendo: 1, reclamacoes: 6, mensagens: 3, nao_lidas: 1, esperando_conversas: 1 };
const SYNC = { mercadolivre_full: { em: ha(6), ok: true, erro: null } };

export const RPC_FX: Record<string, unknown> = {
  carbo_ml_posvenda_lista: (a: { p_aba?: string }) => {
    const aba = a?.p_aba ?? "abertas";
    const itens = aba === "mensagens" ? CONV_DONO : aba === "reclamacoes" ? [...RECL_DONO, ...ENC_DONO] : RECL_DONO;
    return { aba, total: itens.length, pagina: 1, por_pagina: 50, itens, contagens: CONTAGENS, sincronizacao: SYNC,
      contas: ["mercadolivre_full"], eu: EU, responder_ativo: true };
  },
  carbo_ml_posvenda_reclamacao: (a: { p_claim?: number }) => a?.p_claim === 5299999992 ? ({
    ...ENC_DONO[1], eu: EU, responder_ativo: true, destinos: [], descricao: null, detalhe_em: ha(10), detalhe_erro: null,
    resolucao: { reason: "coverage_decision", closed_by: "mediator", benefited: ["complainant"], applied_coverage: true,
                 date_created: ha(60 * 24 * 3) },
    mensagens: [], conversa: null,
  }) : ({
    ...RECL_DONO[1], titulo: RECL[0].titulo, problema: RECL[0].problema, prazo: RECL[0].prazo, pedido: RECL[0].pedido,
    pedido_id: RECL[0].pedido_id, claim_id: RECL[0].claim_id,
    eu: EU, responder_ativo: true, destinos: ["complainant", "mediator"],
    descricao: "O comprador informou que o frasco chegou com a tampa quebrada e o produto vazou dentro da caixa.",
    resolucao: null, detalhe_em: ha(10), detalhe_erro: null,
    mensagens: [
      { de: "complainant", para: "respondent", texto: "O frasco veio com a tampa quebrada e vazou tudo na caixa. Mandei as fotos.", em: EM_FOTO_ML, anexos: 2 },
      { de: "mediator", para: "respondent", texto: "Responda ao comprador até o prazo indicado para evitar a mediação.", em: ha(60 * 29), anexos: 0 },
    ],
    conversa: { pack_id: "2000011223344", seller_id: 3644714010, mensagens: 2 },
  }),
  carbo_ml_posvenda_conversa: () => ({
    pack_id: CONV[0].pack_id, seller_id: CONV[0].seller_id, conta: CONV[0].conta, nao_lidas: 1, verificado_em: ha(6),
    ...dono(true), esperando: true, eu: EU, responder_ativo: true, max_caracteres: 350, conversa_status: { status: "active" },
    pedido: CONV[0].pedido, reclamacoes: [],
    mensagens: [
      { id: "m1", de_vendedor: false, texto: "Olá! Comprei ontem, já foi enviado?", em: ha(60 * 20), lida_em: ha(60 * 19), anexos: 0 },
      { id: "m2", de_vendedor: true, texto: "Olá! Já saiu do centro de distribuição, o código de rastreio está no seu pedido.", em: ha(60 * 18), lida_em: ha(60 * 17), anexos: 0 },
      { id: "m3", de_vendedor: false, texto: "Boa tarde, quanto tempo leva para chegar em Recife?", em: ha(25), lida_em: null, anexos: 0 },
    ],
  }),
};

RPC_FX.carbo_ml_posvenda_assumir = () => null;
