// Fixture dos Disparos (Admin → E-commerce → Disparos): dados FICTÍCIOS.
import { FX as FX_ESTEIRA } from "./fx_esteira";
const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const TEXTO = "Oi, {{1}}! 💚\n\nÚltima chamada: o kit de 5 frascos do CarboZé com frete grátis sai do ar hoje à meia-noite.\n\nO que vem no kit:\n\n• 5 frascos de 100 ml\n• Frete grátis para todo o Brasil\n• Nota fiscal e rastreio\n\nA oferta vale só para quem já passou pela loja.\n\nQuer garantir o seu? É só responder esta mensagem.";
const NOMES = ["Luana Pereira", "Carlos Menezes", "Fernanda Souza", "Paulo Ribeiro", "Beatriz Teixeira", "Diego Antunes", "Renata Campos", "Igor Fonseca", null, "Sílvia Prado", "Otávio Lins", "Camila Rocha"];
const fone = (i: number) => `(84) 9${String(8100 + i).padStart(4, "0")}-${String(1200 + i * 37).padStart(4, "0")}`;

const DISPAROS = [
  { id: "d-1", nome: "Última chamada · frete grátis", status: "enviando", pausa_motivo: null, espera_motivo: null,
    numero_id: "1255756280958635", numero: "CarboZé", modelo_nome: "carboze_ultima_chamada", publico: "todos", publico_params: {},
    total: 2431, criado_em: ha(95), criado_por_nome: "Marina Alves", iniciado_em: ha(31), concluido_em: null,
    enviados: 1180, falharam: 62, pulados: 9, na_fila: 1180 },
  { id: "d-2", nome: "Carrinho · cupom de volta", status: "concluido", pausa_motivo: null, espera_motivo: null,
    numero_id: "1255756280958635", numero: "CarboZé", modelo_nome: "carrinho_cupom_volta", publico: "carrinho", publico_params: { dias: 30 },
    total: 318, criado_em: ha(60 * 26), criado_por_nome: "Marina Alves", iniciado_em: ha(60 * 25), concluido_em: ha(60 * 25 - 9),
    enviados: 289, falharam: 24, pulados: 5, na_fila: 0 },
  { id: "d-3", nome: "Recompra de dezembro", status: "rascunho", pausa_motivo: null, espera_motivo: null,
    numero_id: "1255756280958635", numero: "CarboZé", modelo_nome: "carboze_recompra_lembrete", publico: "recompra", publico_params: { sem_comprar_dias: 45 },
    total: 742, criado_em: ha(12), criado_por_nome: "Rafael Costa", iniciado_em: null, concluido_em: null,
    enviados: 0, falharam: 0, pulados: 0, na_fila: 742 },
];
const SIT = ["lido", "entregue", "enviado", "lido", "falhou", "entregue", "lido", "pendente", "pulado", "entregue", "lido", "pendente"];

// Custo e resultado: pessoas FICTÍCIAS.
const haH = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const COMPRAS = [
  ["Luana Pereira", "5584981001200", 2, 119.6, "CarboZé Kit 5 Frascos 100ml", "payt", 0.4],
  ["Carlos Menezes", "5584981011237", 5, 167.52, "CarboZé Kit 5 Frascos 100ml + CarboZé Sachê 10ml", "payt", 1.2],
  ["Fernanda Souza", "5584981021274", 9, 47.92, "CarboZé Sachê 10ml", "nuvemshop", 3.5],
  ["Paulo Ribeiro", "5584981031311", 20, 119.6, "CarboZé Kit 5 Frascos 100ml", "payt", 18],
  ["Beatriz Teixeira", "5584981041348", 27, 119.6, "CarboZé Kit 5 Frascos 100ml", "payt", 25],
  ["Diego Antunes", "5584981051385", 30, 47.92, "CarboZé Sachê 10ml", "payt", 28],
  ["Renata Campos", "5584981061422", 44, 239.2, "CarboZé Kit 5 Frascos 100ml", "nuvemshop", 41],
  ["Igor Fonseca", "5584981071459", 50, 119.6, "CarboZé Kit 5 Frascos 100ml", "payt", 49],
  ["Sara Nogueira", "5584981081496", 52, 47.92, "CarboZé Sachê 10ml", "payt", 51],
  ["Tiago Barros", "5584981091533", 60, 119.6, "CarboZé Kit 5 Frascos 100ml", "payt", 58],
].map(([nome, telefone, h, valor, produtos, plataforma, horas]) => ({ nome, telefone, quando: haH(Number(h)), valor, produtos, plataforma, horas }));
const dia = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const RESULTADO = {
  janela_dias: 7, custo_msg: 0.4, desde: haH(72), ate: haH(-96), encerrada: false,
  aceitos: 1435, entregues: 1373, lidos: 453, compradores: 10, compradores_leram: 7, compradores_responderam: 3,
  pedidos: 10, valor: 1148.48, pendentes: { pedidos: 3, valor: 287.12 }, carrinhos: 21,
  produtos: [{ nome: "CarboZé Kit 5 Frascos 100ml", qtd: 8, valor: 956.8, pedidos: 7 }, { nome: "CarboZé Sachê 10ml", qtd: 4, valor: 191.68, pedidos: 4 }],
  dias: [{ dia: dia(2), pedidos: 3, valor: 406.72 }, { dia: dia(1), pedidos: 4, valor: 406.72 }, { dia: dia(0), pedidos: 3, valor: 335.04 }],
  compras: COMPRAS,
};

export const RPC_FX: Record<string, unknown> = {
  carbo_campanha_resultado: () => RESULTADO,
  carbo_campanha_custo_definir: (a: { p_custo?: number }) => a.p_custo ?? 0.4,
  carbo_campanha_lista: () => DISPAROS,
  carbo_campanha_detalhe: (a: { p_id?: string }) => {
    const d = DISPAROS.find((x) => x.id === a?.p_id) ?? DISPAROS[0];
    const rasc = d.status === "rascunho";
    return {
      ...d, numero_exibicao: "(84) 98876-9187", qualidade: "GREEN", limite: "TIER_10K",
      modelo_idioma: "pt_BR", modelo_texto: TEXTO, variaveis: [{ nome: "1", de: "primeiro_nome", fallback: "tudo bem" }],
      por_minuto: 40, hora_inicio: 8, hora_fim: 21,
      contagem: rasc
        ? { na_fila: d.total, aceitos: 0, enviado: 0, entregue: 0, lido: 0, falhou: 0, pulado: 0, respondeu: 0 }
        : { na_fila: d.na_fila, aceitos: d.enviados, enviado: 96, entregue: d.enviados - 96 - 58, lido: Math.round(d.enviados * 0.61), falhou: d.falharam + 58, pulado: d.pulados, respondeu: Math.round(d.enviados * 0.07), seguradas: 58, reenviaveis: d.status === "concluido" ? 58 : 0 },
      falhas: rasc ? [] : [
        { motivo: "healthy ecosystem", codigo: 131049, qtd: 58 },
        { motivo: "undeliverable", codigo: 131026, qtd: d.falharam },
        { motivo: "não contatar", codigo: null, qtd: d.pulados },
      ],
    };
  },
  carbo_campanha_pessoas: (a: { p_id?: string }) => {
    const rasc = a?.p_id === "d-3";
    return {
      total: rasc ? 742 : 2431,
      linhas: NOMES.map((nome, i) => {
        const situacao = rasc ? "pendente" : SIT[i];
        const saiu = !["pendente", "pulado"].includes(situacao);
        return {
          chave: `84${81000000 + i}`, nome, telefone: fone(i), origem: i % 3 ? "cliente" : "carrinho", situacao,
          enviado_em: saiu ? ha(30 - i) : null, entregue_em: null, lido_em: null, wa_id: saiu ? `55848${1000000 + i}` : null,
          codigo: situacao === "falhou" ? 131049 : null, motivo: situacao === "pulado" ? "não contatar" : null,
          respondeu: !rasc && (i === 0 || i === 6),
        };
      }),
    };
  },
  carbo_campanha_previa: (a: { p_publico?: string; p_params?: Record<string, unknown> }) => {
    const cheio = a?.p_publico === "carrinho" ? [612, 0, 612] : a?.p_publico === "clientes" ? [1819, 1819, 0] : a?.p_publico === "recompra" ? [742, 742, 0] : [2431, 1819, 612];
    const par = a?.p_params ?? {};
    // Cada recorte encolhe o público, para o print mostrar a conta andando.
    const fator = (par.comprou_ate || par.comprou_de ? 0.62 : 1) * (par.ref_quem ? 0.18 : 1);
    const base = cheio.map((n, i) => (i === 2 ? Math.round(n * (par.carrinho_dias ? 0.4 : 1) * (par.ref_quem ? 0.18 : 1)) : Math.round(n * fator)));
    base[0] = a?.p_publico === "carrinho" ? base[2] : a?.p_publico === "todos" || !a?.p_publico ? base[1] + base[2] : base[1];
    const pulados = par.pular_dias ? 143 : 0;
    return {
      encontrados: base[0] + 37 + pulados, nao_contatar: 37, recebeu_recente: pulados, total: base[0], sem_nome: 54, clientes: base[1], carrinhos: base[2],
      ...(par.ref_quem ? { fora_do_filtro: Math.round(base[0] / 0.18) - base[0] } : {}),
      amostra: NOMES.slice(0, 8).map((nome, i) => ({ nome, telefone: fone(i), origem: i % 3 ? "cliente" : "carrinho", quando: ha(60 * (i + 2)) })),
    };
  },
};

export const FX: Record<string, unknown> = {
  // ⚠️ A Esteira também lê esta tabela: fora dos Disparos, vale a fixture dela.
  carbo_wa_numeros: () => {
    if (!location.pathname.includes("/ecommerce/disparos")) {
      const f = (FX_ESTEIRA as Record<string, unknown>).carbo_wa_numeros;
      return typeof f === "function" ? (f as () => unknown)() : f ?? [];
    }
    return [
      { phone_number_id: "1255756280958635", rotulo: "CarboZé", numero_exibicao: "(84) 98876-9187", funcao: "servico", ativo: true, qualidade: "GREEN", qualidade_limite: "TIER_10K" },
      { phone_number_id: "1347087218483622", rotulo: "CarboZé SAC", numero_exibicao: "(84) 98175-8713", funcao: "sac", ativo: true, qualidade: "GREEN", qualidade_limite: "TIER_2K" },
    ];
  },
  "fn:whatsapp-disparo": (body: { acao?: string }) => (body?.acao === "testar"
    ? { ok: true, para: "5584900000000", numero: "CarboZé" }
    : { ok: true, todos: [
      { nome: "carboze_ultima_chamada", idioma: "pt_BR", categoria: "MARKETING", status: "APPROVED", texto: TEXTO, motivo_recusa: null, qualidade: "GREEN", enviavel: true, componentes: [{ type: "HEADER", format: "TEXT", text: "Última chamada" }, { type: "BODY", text: TEXTO, example: { body_text: [["Lucas"]] } }, { type: "FOOTER", text: "CarboZé" }, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Quero o meu" }, { type: "URL", text: "Ver no site", url: "https://www.carboze.com.br/" }] }] },
      { nome: "carboze_recompra_lembrete", idioma: "pt_BR", categoria: "MARKETING", status: "APPROVED", texto: "Oi, {{1}}! Já está na hora de repor o seu CarboZé?", motivo_recusa: null },
      { nome: "natal_frete_gratis", idioma: "pt_BR", categoria: "MARKETING", status: "PENDING", texto: "Oi, {{1}}! O frete grátis de Natal vai até sexta.", motivo_recusa: null },
      { nome: "pedido_confirmado", idioma: "pt_BR", categoria: "UTILITY", status: "APPROVED", texto: "Recebemos o seu pedido {{1}}.", motivo_recusa: null },
      { nome: "promo_relampago", idioma: "pt_BR", categoria: "MARKETING", status: "REJECTED", texto: "{{1}}, corre!", motivo_recusa: "INVALID_FORMAT" },
    ], modelos: [
      { nome: "carboze_ultima_chamada", idioma: "pt_BR", categoria: "MARKETING", texto: TEXTO, variaveis: ["1"], enviavel: true, motivo: null },
      { nome: "carboze_recompra_lembrete", idioma: "pt_BR", categoria: "MARKETING", texto: "Oi, {{1}}! Já está na hora de repor o seu CarboZé?", variaveis: ["1"], enviavel: true, motivo: null },
      { nome: "carrinho_cupom_volta", idioma: "pt_BR", categoria: "MARKETING", texto: "Oi, {{1}}! Seu cupom {{2}} vale até hoje.", variaveis: ["1", "2"], enviavel: true, motivo: null },
      { nome: "promo_com_foto", idioma: "pt_BR", categoria: "MARKETING", texto: "Oi!", variaveis: [], enviavel: false, motivo: "o cabeçalho é imagem" },
    ] }),
};
