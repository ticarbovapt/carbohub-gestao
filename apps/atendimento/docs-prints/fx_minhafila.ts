// Fixtures da área "minhafila" (ver areas.ts): a tela /minha-fila. Pessoas e
// clientes FICTÍCIOS; os horários andam com o relógio.
const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const SAC = "1347087218483622";

export const RPC_FX: Record<string, unknown> = {
  carbo_atend_minha_fila: () => ({
    membro: {
      papel: "atendente", ativo: true, pausado: false, pausado_desde: null, capacidade: 15, disponivel: true,
      ausencia: null, filas: ["WhatsApp · CarboZé SAC", "Casos de pós-venda"],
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
