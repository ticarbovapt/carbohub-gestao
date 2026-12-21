// Fixtures da área "minhafila" (ver areas.ts): a tela /minha-fila. Pessoas e
// clientes FICTÍCIOS; os horários andam com o relógio.
const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const SAC = "1347087218483622";

export const RPC_FX: Record<string, unknown> = {
  carbo_atend_minha_fila: () => ({
    membro: {
      papel: "atendente", ativo: true, pausado: false, pausado_desde: null, capacidade: 15, disponivel: true,
      ausencia: null, filas: ["WhatsApp · CarboZé SAC", "Casos de pós-venda", "Mercado Livre · Full", "Shopee"],
    },
    conversas_total: 4, esperando: 2,
    conversas: [
      { numero_id: SAC, wa_id: "5584900000001", status: "aberto", nome: "Carla Mendes", ultima_em: ha(52),
        ultima_texto: "Meu pedido ainda não chegou, vocês conseguem ver?", ultima_direcao: "entrada", espera_desde: ha(52), numero_rotulo: "CarboZé SAC" },
      { numero_id: SAC, wa_id: "5511900000002", status: "aberto", nome: "Diego Prado", ultima_em: ha(18),
        ultima_texto: "Como uso o sachê no tanque de 50 litros?", ultima_direcao: "entrada", espera_desde: ha(18), numero_rotulo: "CarboZé SAC" },
      { numero_id: SAC, wa_id: "5521900000003", status: "em_atendimento", nome: "Fernanda Luz", ultima_em: ha(9),
        ultima_texto: "Já pedi a troca, chega em até 5 dias úteis.", ultima_direcao: "saida", espera_desde: null, numero_rotulo: "CarboZé SAC" },
      { numero_id: SAC, wa_id: "5531900000004", status: "em_atendimento", nome: "Gustavo Rocha", ultima_em: ha(140),
        ultima_texto: "Obrigado pela ajuda, vou testar hoje.", ultima_direcao: "entrada", espera_desde: null, numero_rotulo: "CarboZé SAC" },
    ],
    casos_total: 2,
    casos: [
      { id: "c1", bling_id: 91001, tipo: "faltante", passo: "lacre", estado: "em_atendimento", aberto_em: ha(60 * 26),
        atualizado_em: ha(30), cliente: "Helena Costa", pedido_loja: "#48211" },
      { id: "c2", bling_id: 91002, tipo: "avaria", passo: "fotos", estado: "aguardando_cliente", aberto_em: ha(60 * 50),
        atualizado_em: ha(60 * 5), cliente: "Igor Nunes", pedido_loja: "#48190" },
    ],
  }),
  carbo_atend_eu_pausar: () => null,
};
// Mercado Livre esperando resposta comigo (Etapa 5c).
const filaBase = RPC_FX.carbo_atend_minha_fila as () => Record<string, unknown>;
RPC_FX.carbo_atend_minha_fila = () => ({
  ...filaBase(),
  ml_total: 2,
  marketplace_total: 3,
  marketplace: [
    { plataforma: "mercadolivre_full", tipo: "reclamacao", ref: "5300000001", seller_id: 3644714010, titulo: "Recebi o produto danificado",
      texto: "O frasco chegou vazado", prazo: new Date(Date.now() + 9 * 3600_000).toISOString(), quando: ha(40),
      pedido: "2000011223344", comprador: "COMPRADOR_TESTE1" },
    { plataforma: "shopee", tipo: "devolucao", ref: "2611300ABCDE01", seller_id: null, titulo: "ITEM_DAMAGED",
      texto: "O frasco chegou com a tampa quebrada", prazo: new Date(Date.now() + 20 * 3600_000).toISOString(), quando: ha(300),
      pedido: "261125XYZ001", comprador: "comprador_teste1" },
    { plataforma: "mercadolivre_full", tipo: "conversa", ref: "2000006655443", seller_id: 3644714010, titulo: null,
      texto: "Boa tarde, quanto tempo leva para chegar em Recife?", prazo: null, quando: ha(25),
      pedido: "2000006655443", comprador: "COMPRADOR_TESTE6" },
  ],
  ml: [
    { tipo: "reclamacao", ref: "5300000001", seller_id: 3644714010, titulo: "Recebi o produto danificado",
      texto: "O frasco chegou vazado", prazo: new Date(Date.now() + 9 * 3600_000).toISOString(), quando: ha(40),
      pedido: "2000011223344", comprador: "COMPRADOR_TESTE1" },
    { tipo: "conversa", ref: "2000006655443", seller_id: 3644714010, titulo: null,
      texto: "Boa tarde, quanto tempo leva para chegar em Recife?", prazo: null, quando: ha(25),
      pedido: "2000006655443", comprador: "COMPRADOR_TESTE6" },
  ],
});

// ── Minhas monitorias (Etapa 3) ─────────────────────────────────────────────
const domingo = (() => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - d.getDay() - 7); return d.toISOString().slice(0, 10); })();
const domAnt = (() => { const d = new Date(`${domingo}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 7); return d.toISOString().slice(0, 10); })();
const MONIT = [
  { id: "mm1", semana: domingo, item_tipo: "conversa", cliente: "Carla Mendes", encerrado_em: ha(60 * 24 * 5), nota: 81.8, falha_critica: false, avaliada_em: ha(60 * 3), ciente_em: null, avaliador_nome: "Marina Alves" },
  { id: "mm2", semana: domingo, item_tipo: "caso", cliente: "Helena Costa", encerrado_em: ha(60 * 24 * 6), nota: 100, falha_critica: false, avaliada_em: ha(60 * 4), ciente_em: ha(60 * 2), avaliador_nome: "Marina Alves" },
  { id: "mm3", semana: domAnt, item_tipo: "conversa", cliente: "Gustavo Rocha", encerrado_em: ha(60 * 24 * 11), nota: 92.9, falha_critica: false, avaliada_em: ha(60 * 24 * 6), ciente_em: ha(60 * 24 * 5), avaliador_nome: "Marina Alves", contestacao: "mantida" },
  { id: "mm4", semana: domAnt, item_tipo: "conversa", cliente: "Otávio Reis", encerrado_em: ha(60 * 24 * 12), nota: 0, falha_critica: true, avaliada_em: ha(60 * 24 * 6), ciente_em: ha(60 * 24 * 5), avaliador_nome: "Marina Alves" },
];
const MSG = (wamid: string, direcao: string, texto: string | null, min: number, por: string | null = null, tipo = "text") =>
  ({ wamid, direcao, tipo, texto, ocorrido_em: ha(60 * 24 * 5 - min), enviado_por_nome: por, etapa: null });
const CRIT = [
  ["k1", "Cumprimentou e se apresentou", 1, false, "sim"], ["k2", "Entendeu o que o cliente precisava", 2, false, "nao"],
  ["k3", "Informação correta", 3, true, "sim"], ["k4", "Seguiu o roteiro do caso", 2, false, "na"],
  ["k5", "Português e tom adequados", 1, false, "sim"], ["k6", "Respondeu no tempo certo", 1, false, "sim"],
  ["k7", "Resolveu ou deu o próximo passo", 2, false, "sim"], ["k8", "Encerrou confirmando com o cliente", 1, false, "sim"],
] as const;
Object.assign(RPC_FX, {
  carbo_atend_minhas_monitorias: () => ({ a_dar_ciencia: 1, media_4_semanas: 68.7, total: MONIT.length, pagina: 1, por_pagina: 30, linhas: MONIT }),
  carbo_atend_monit_item: (a: Record<string, unknown>) => {
    const l = MONIT.find((x) => x.id === a.p_id) ?? MONIT[0];
    return {
      id: l.id, item_tipo: "conversa", numero_id: SAC, wa_id: "5584900000001", numero_rotulo: "CarboZé SAC",
      cliente: l.cliente, encerrado_em: l.encerrado_em, nota: l.nota, falha_critica: l.falha_critica,
      comentario: "Boa condução. Antes de procurar, peça o número do pedido: economiza uma volta.",
      avaliador_nome: l.avaliador_nome, avaliada_em: l.avaliada_em, ciente_em: l.ciente_em, resposta_atendente: null,
      editada_em: null,
      contestacoes: l.id !== "mm3" ? [] : [{
        id: "ct1", motivo: "O cliente já tinha mandado o número do pedido na mensagem anterior, por isso não perguntei de novo.",
        nota_antes: 92.9, aberta_em: ha(60 * 24 * 5), desfecho: "mantida",
        resposta: "Ele mandou o número do pedido da compra anterior. Confirmar o número antes de procurar continua valendo.",
        nota_depois: 92.9, respondida_em: ha(60 * 24 * 4), respondida_por_nome: "Marina Alves" }],
      criterios: CRIT.map(([criterio_id, titulo, peso, critico, resposta]) => ({ criterio_id, titulo, peso, critico, resposta,
        obs: resposta === "nao" ? "Não perguntou o número do pedido antes de procurar." : null })),
      conteudo: { mensagens: [
        MSG("w1", "entrada", "Boa tarde! Comprei o kit de 5 frascos na terça e ainda não chegou. Vocês conseguem ver?", 0),
        MSG("w2", "saida", "Boa tarde, Carla! Aqui é o Rafael, do CarboZé. Vou olhar agora, um minuto.", 3, "Rafael Costa"),
        MSG("w3", "saida", "Seu pedido #48211 saiu na quarta pela Jadlog e está em trânsito para Natal. A previsão é sexta-feira.", 20, "Rafael Costa"),
        MSG("w4", "entrada", "Combinado, obrigada!", 35),
      ] },
    };
  },
});

// Meus 1:1 (Etapa 9.5, 20261246). Pessoas fictícias.
const FB_NUM = { ate: "2026-11-28", csat_notas: 37, csat_media: 4.6, semanas: [
  { semana: "2026-11-01", respondidas: 118, dentro_meta: 104, tmr_util_mediana: 9, fechadas_sem_resposta: 0, casos_encerrados: 6, monit_media: 91 },
  { semana: "2026-11-08", respondidas: 131, dentro_meta: 112, tmr_util_mediana: 11, fechadas_sem_resposta: 1, casos_encerrados: 8, monit_media: 88 },
  { semana: "2026-11-15", respondidas: 124, dentro_meta: 101, tmr_util_mediana: 14, fechadas_sem_resposta: 2, casos_encerrados: 5, monit_media: 84 },
  { semana: "2026-11-22", respondidas: 140, dentro_meta: 126, tmr_util_mediana: 8, fechadas_sem_resposta: 0, casos_encerrados: 9, monit_media: 93 },
] };
Object.assign(RPC_FX, {
  carbo_atend_fb_meus: { a_dar_ciencia: 1, acoes_abertas: 2, proximo_em: "2026-12-15", feedbacks: [
    { id: "fb-2", user_id: "u-ana", data: "2026-11-17", pontos_fortes: "Clientes elogiaram a paciência nas trocas de produto.",
      a_melhorar: "Tempo de resposta subiu na semana de 15/11; usar as respostas rápidas do pós-venda.",
      nota_privada: null, proximo_em: "2026-12-15", numeros: FB_NUM, criado_por_nome: "Carla Mendes",
      criado_em: "2026-11-17T15:10:00Z", editado_em: null, ciente_em: null, comentario_atendente: null,
      acoes: [
        { id: "a-1", texto: "Usar as respostas rápidas nos casos de avaria", prazo: "2026-12-24", feita_em: null, feita_por_nome: null },
        { id: "a-2", texto: "Revisar os 3 casos abertos há mais de 7 dias", prazo: "2026-12-05", feita_em: null, feita_por_nome: null },
      ] },
    { id: "fb-1", user_id: "u-ana", data: "2026-11-03", pontos_fortes: "Primeira semana com a fila do Mercado Livre sem atraso.",
      a_melhorar: null, nota_privada: null, proximo_em: "2026-11-17", numeros: FB_NUM, criado_por_nome: "Carla Mendes",
      criado_em: "2026-11-03T14:00:00Z", editado_em: null, ciente_em: "2026-11-03T18:22:00Z", comentario_atendente: "Combinado, obrigada!",
      acoes: [{ id: "a-0", texto: "Estudar o fluxo de arrependimento", prazo: "2026-11-10", feita_em: "2026-11-08T12:00:00Z", feita_por_nome: "Ana Souza" }] },
  ] },
});

// Presença (20261290): a batida de minuto em minuto do app. Sem tela própria.
RPC_FX.carbo_atend_presenca_bater = () => ({ membro: true });
