// Fixtures da área "assistente" (ver areas.ts): o quadro /assistente-do-site e a
// conversa aberta. Pessoas, telefones e documentos FICTÍCIOS.
const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

type Cartao = Record<string, unknown> & { id: string; etapa: string; atendida_em: string | null; teste: boolean };
const cartao = (id: string, etapa: string, nome: string, telefone: string, min: number, extra: Record<string, unknown> = {}): Cartao => ({
  id, tipo: "cliente", etapa, nome, telefone, centro: null, cidade: null, valor: null, forma_pagamento: null,
  veiculo: null, empresa: null, duvida: null, abriu_whatsapp: false, pago: false, teste: false, atendida_em: null,
  criado_em: ha(min + 12), atualizado_em: ha(min), ...extra,
});
const NATAL = { centro: "Estúdio Carbo", cidade: "Natal/RN", valor: 700 };

const CARTOES: Cartao[] = [
  cartao("a1", "contato", "Marcos Pereira", "(84) 90000-0101", 14),
  cartao("a2", "contato", "Juliana Rocha", "(81) 90000-0102", 190),
  cartao("a3", "sem_centro", "Tiago Nunes", "(91) 90000-0103", 320, { cidade: "Belém/PA", veiculo: "Kwid 2023" }),
  cartao("a4", "orcamento", "Carla Mendes", "(84) 90000-0104", 26, { ...NATAL, veiculo: "Fox 2014" }),
  cartao("a5", "orcamento", "Rafael Costa", "(85) 90000-0105", 75, { centro: "Nordeste Diesel", cidade: "Fortaleza/CE", valor: 1400, veiculo: "Scania R450 2019" }),
  cartao("a6", "duvida", "Bianca Farias", "(84) 90000-0106", 48, { ...NATAL, veiculo: "Onix 2020", duvida: "Posso fazer se o carro tiver kit gás?" }),
  cartao("a7", "quer_agendar", "Diego Martins", "(84) 90000-0107", 9, { centro: "Alpha Garage", cidade: "Mossoró/RN", valor: 700, veiculo: "Hilux 2021" }),
  cartao("a8", "pagamento_escolhido", "Sabrina Lopes", "(71) 90000-0108", 130, { centro: "BravoCar", cidade: "Salvador/BA", valor: 700, veiculo: "Corolla 2018", forma_pagamento: "Pix" }),
  cartao("a9", "resumo_pronto", "Mirian Souza", "(84) 90000-0109", 35, { ...NATAL, veiculo: "Gol 2016", forma_pagamento: "Pix", abriu_whatsapp: true }),
  cartao("a10", "resumo_pronto", "Otávio Ramos", "(84) 90000-0110", 410, { ...NATAL, veiculo: "HB20 2019", forma_pagamento: "Cartão" }),
  { ...cartao("a11", "ficha", "Carlos", "(84) 90000-0111", 95, { cidade: "Caicó/RN", empresa: "Auto Center Seridó", abriu_whatsapp: true }), tipo: "licenciamento" },
  cartao("a12", "orcamento", "Helena Duarte", "(84) 90000-0112", 600, { ...NATAL, veiculo: "Polo 2022", atendida_em: ha(120) }),
];

const DETALHE: Record<string, unknown> = {
  conversa: {
    ...CARTOES[8], email: null, pago_em: null, eventos: 6, atendida_nota: null, atendida_por_nome: null,
    dados: {
      cliente: { nomeCompleto: "Mirian Souza", nome: "Mirian", whatsapp: "(84) 90000-0109", tipoVeiculo: "Carro ou caminhonete",
        modelo: "Gol", ano: "2016", categoria: "Leve", valor: 700, combustivel: "Flex",
        centro: { nome: "Estúdio Carbo", cidade: "Natal", uf: "RN" }, cidade: "Natal/RN", pagamento: "Pix",
        semana: "semana que vem", periodo: "manhã" },
      linhas: ["Nome: Mirian Souza", "WhatsApp: (84) 90000-0109", "Veículo: Gol 2016 (Leve)", "Combustível: Flex",
        "Centro: Estúdio Carbo, Natal/RN", "Preferência: semana que vem, manhã", "Pagamento: Pix"],
      mensagemDoWhatsapp: "Olá! Quero garantir meu agendamento CarboVapt.\nNome: Mirian Souza\nWhatsApp: (84) 90000-0109\nVeículo: Gol 2016 (Leve)\nCombustível: Flex\nCentro: Estúdio Carbo, Natal/RN\nPreferência: semana que vem, manhã\nPagamento: Pix",
    },
  },
  eventos: [
    { id: 1, tipo: "contato_informado", recebido_em: ha(47) },
    { id: 2, tipo: "orcamento_apresentado", recebido_em: ha(44) },
    { id: 3, tipo: "quer_agendar", recebido_em: ha(41) },
    { id: 4, tipo: "pagamento_escolhido", recebido_em: ha(40) },
    { id: 5, tipo: "resumo_pronto", recebido_em: ha(36) },
    { id: 6, tipo: "whatsapp_botao", recebido_em: ha(35) },
  ],
};

// O quadro /assistente-carboze (os pedidos do SAC pelo Zé).
type Pedido = Record<string, unknown> & { id: string; nome: string; situacao: string };
const pedido = (id: string, situacao: string, assunto: string, nome: string, telefone: string, min: number, mensagem: string | null, extra: Record<string, unknown> = {}): Pedido => ({
  id, situacao, assunto, nome, telefone, mensagem, empresa: null, espera: false, falhou: false, engano: false,
  responsavel_nome: null, recebido_em: ha(min + 3), ultima_em: ha(min), ...extra,
});
const PEDIDOS: Pedido[] = [
  pedido("s1", "chamar", "pedido", "Luciana Prado", "(84) 90000-0201", 22, "Comprei no site oficial há 8 dias", { falhou: true }),
  pedido("s2", "enviada", "duvida", "Bruno Tavares", "(81) 90000-0202", 4, "O CarboZé pode ser usado em motor de barco?"),
  pedido("s3", "enviada", "troca", "Célia Moura", "(85) 90000-0203", 51, "Recebi frascos em vez de sachês"),
  pedido("s4", "respondeu", "produto", "Fábio Lins", "(84) 90000-0204", 12, "Dois sachês vieram abertos"),
  pedido("s5", "respondeu", "carga_onde", "Renato", "(83) 90000-0205", 33, null, { empresa: "Distribuidora Agreste" }),
  pedido("s6", "atendimento", "pedido", "Patrícia Nóbrega", "(84) 90000-0206", 18, "Mercado Livre, o rastreio não atualiza", { responsavel_nome: "Ana Beatriz", espera: true }),
  pedido("s7", "atendimento", "fds", "Jonas Freitas", "(11) 90000-0207", 140, "Gostaria de receber a FDS do CarboZé.", { responsavel_nome: "Ana Beatriz" }),
  pedido("s8", "sem_resposta", "duvida", "Teresa Cunha", "(71) 90000-0208", 2900, "Funciona em motor a diesel antigo?"),
  pedido("s9", "resolvido", "outro", "Wagner Reis", "(84) 90000-0209", 1500, "Quero a nota fiscal da compra", { responsavel_nome: "Ana Beatriz" }),
];
const PEDIDO_ABERTO = {
  ...PEDIDOS[3], cpf: "123.456.789-09", pedido: null, wa_id: "558490000204", numero_id: "1347087218483622",
  msg_status: "enviada", msg_motivo: null, msg_em: ha(15), msg_erro: null, entregue_em: ha(15), lido_em: ha(13),
  msg_texto: "Olá, Fábio! Aqui é o SAC do CarboZé.\n\nVocê pediu atendimento no chat do nosso site e vamos continuar por aqui.\n\nAssunto: Problema com o produto\n\nPara o nosso time analisar o seu caso, envie nesta conversa:\n1. Fotos e vídeo do problema\n2. Foto do lote e da validade, que ficam no rótulo\n3. Fotos do saco de envio, do jeito que chegou\n4. Fotos da embalagem dos frascos ou dos sachês\n\nSe não tiver as fotos agora, toque em *Continuar atendimento*.\n\nAtendemos de segunda a sexta, das 8h às 17h, exceto feriados.",
  resolvido_em: null, resolvido_nota: null, resolvido_por_nome: null,
};

export const RPC_FX: Record<string, unknown> = {
  carbo_assistente_sac_quadro: (a: { p_busca?: string | null; p_limite?: number }) => {
    const colunas: Record<string, { total: number; itens: Pedido[] }> = {};
    for (const p of PEDIDOS.filter((x) => !a?.p_busca || x.nome.toLowerCase().includes(a.p_busca.toLowerCase()))) {
      const c = (colunas[p.situacao] ??= { total: 0, itens: [] });
      c.total++;
      if (c.itens.length < (a?.p_limite ?? 30)) c.itens.push(p);
    }
    return { dias: 30, limite: a?.p_limite ?? 30, colunas };
  },
  carbo_assistente_sac_detalhe: PEDIDO_ABERTO,
  carbo_assistente_sac_marcar: null,
  carbo_vapt_chat_quadro: (a: { p_colunas?: { id: string; etapas: string[]; limite?: number }[]; p_situacao?: string; p_teste?: boolean; p_dias?: number }) => {
    const sit = a?.p_situacao ?? "abertas";
    const base = CARTOES.filter((c) => c.teste === !!a?.p_teste);
    const visiveis = base.filter((c) => sit === "todas" || (sit === "abertas" ? !c.atendida_em : !!c.atendida_em));
    return {
      dias: a?.p_dias ?? 30, situacao: sit, teste: !!a?.p_teste,
      abertas: base.filter((c) => !c.atendida_em).length, atendidas: base.filter((c) => !!c.atendida_em).length,
      colunas: (a?.p_colunas ?? []).map((col) => {
        const itens = visiveis.filter((c) => col.etapas.includes(c.etapa));
        return { id: col.id, total: itens.length, limite: col.limite ?? 30, itens };
      }),
    };
  },
  carbo_vapt_chat_detalhe: () => DETALHE,
  carbo_vapt_chat_marcar: () => ({ id: "a9", atendida_em: new Date().toISOString() }),
};
