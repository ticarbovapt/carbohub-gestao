// Fixtures da tela de projeção (`/projecao`). Dados FICTÍCIOS.
// ⚠️ Esta área vem por ÚLTIMO em `areas.ts`: fora de `/projecao` devolve o que
// as outras áreas responderiam (senão atropelaria os prints delas).
import * as comercial from "./fx_comercial";
import * as painelcom from "./fx_painelcom";
import * as paineis from "./fx_paineis";
import * as atendimento from "./fx_atendimento";

const rota = () => { try { return location.pathname; } catch { return ""; } };
const aqui = () => rota().startsWith("/projecao");
const resolve = (v: unknown, a?: unknown) => (typeof v === "function" ? (v as (x?: unknown) => unknown)(a) : v);
const antes = (chave: string) => {
  for (const a of [paineis, painelcom, comercial] as { FX?: Record<string, unknown> }[]) {
    if (a.FX && chave in a.FX) return resolve(a.FX[chave]);
  }
  return [];
};

const AGORA = Date.now();
const ha = (horas: number) => new Date(AGORA - horas * 3_600_000).toISOString();
const CLIENTES = [
  "Posto Ponta Negra", "Auto Posto Planalto", "Rede Litoral Combustíveis", "Cooperativa Rota Sul", "Posto Serra Verde",
  "Transportadora Litoral Ltda", "Frota Nordeste Logística", "Agro Vale do Açu", "Posto Boa Viagem Ltda", "Construtora Horizonte",
  "Posto Caminho do Sol", "Auto Posto Estrela", "Posto Rota 101", "Locadora Sol Nascente", "Posto Cidade Verde",
  "Distribuidora Potiguar", "Posto Alto da Serra", "Oficina Mecânica Central", "Posto Beira Rio", "Viação Costa Dourada",
];
const VENDEDORES = ["Bruno Lima", "Ana Souza", "Rafael Costa", "Diego Martins", "Carla Mendes"];
const CIDADES: [string, string][] = [["Natal", "RN"], ["Recife", "PE"], ["João Pessoa", "PB"], ["Fortaleza", "CE"], ["Mossoró", "RN"], ["Caruaru", "PE"], ["Maceió", "AL"]];
// [etapa, quantos, horas na etapa do mais antigo]
const ETAPAS: [string, number, number][] = [
  ["nova_venda", 3, 5], ["separacao_pendente", 2, 20], ["criar_op", 2, 52], ["separando", 3, 30], ["separado", 2, 9],
  ["gerar_nf", 4, 70], ["emitir_etiqueta", 2, 6], ["etiqueta_emitida", 3, 26], ["em_transporte", 7, 120],
  ["entregue", 14, 150], ["agendado", 6, 400], ["cancelado", 1, 60],
];
let n = 0;
const PEDIDOS = ETAPAS.flatMap(([etapa, quantos, horas]) => Array.from({ length: quantos }, (_, i) => {
  n++;
  const [cidade, uf] = CIDADES[n % CIDADES.length];
  const quando = ha(Math.max(0.2, horas * (1 - i / (quantos + 0.5))));
  return {
    id: `pj-${String(n).padStart(3, "0")}`, order_number: `V202612${String(100 + n).padStart(4, "0")}`,
    customer_name: CLIENTES[n % CLIENTES.length], vendedor_name: VENDEDORES[n % VENDEDORES.length],
    total: Math.round((480 + ((n * 7919) % 9200)) / 10) * 10, fulfillment_stage: etapa,
    stage_changed_at: quando, updated_at: quando, created_at: ha(horas + 30),
    delivery_city: cidade, delivery_state: uf, external_ref: null, status: "pending",
  };
}));

export const FX: Record<string, unknown> = {
  carboze_orders: () => (aqui() ? PEDIDOS : antes("carboze_orders")),
  mapa_conquista: () => (aqui() ? paineis.conquistaAoVivo() : antes("mapa_conquista")),
};

// Vendido, filial e "sem meta" só existem na projeção (o Placar segue sem eles).
const board = () => resolve((comercial as { RPC_FX: Record<string, unknown> }).RPC_FX.crm_metas_board) as { vendedor_id: string; actual_amount: number | null; team_target: number | null; team_actual: number | null }[];
const ATD = (atendimento as { RPC_FX: Record<string, unknown> }).RPC_FX;
const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const RPC_FX: Record<string, unknown> = {
  // Na projeção o líder passa MUITO da meta (para o pódio mostrar a escala); fora dela, o Placar de sempre.
  crm_metas_board: () => {
    const b = board() as unknown as Record<string, number | null>[];
    if (!aqui()) return b;
    return b.map((v, i) => (i === 1 && v.target_amount ? {
      ...v, actual_amount: Math.round((v.target_amount as number) * 3.42), pct_amount: 342,
    } : v));
  },
  // `?mock=emdia`: a fila sem ninguém além do prazo (a frase verde do topo) e a equipe grande.
  carbo_atend_ao_vivo: (a: unknown) => {
    const base = resolve(ATD.carbo_atend_ao_vivo, a) as { resumo: Record<string, unknown>; fila: Record<string, unknown>[]; atendentes: Record<string, unknown>[]; fila_total: number };
    if (!aqui() || !location.search.includes("mock=emdia")) return base;
    const fila = base.fila.slice(0, 2).map((f) => ({ ...f, risco: false, espera_desde: new Date(Date.now() - 9 * 60_000).toISOString(), prazo: null }));
    const gente = Array.from({ length: 9 }, (_, i) => ({ ...base.atendentes[i % base.atendentes.length], user_id: `p${i}`, situacao: ["disponivel", "disponivel", "disponivel", "pausado", "fora_horario", "disponivel", "ausente", "disponivel", "disponivel"][i], em_atendimento: 2 }));
    return { ...base, resumo: { ...base.resumo, esperando: 2, acima: 0, risco: 0, sem_dono: 0, mais_antiga: fila[0]?.espera_desde ?? null, escalados: 0 }, fila, fila_total: 2, atendentes: gente };
  },
  // Atendimento na TV (20261310): o dia até agora, chegaram × respondidas por hora. FICTÍCIO.
  carbo_projecao_atendimento: () => {
    const real = new Date();
    // o print não depende da hora em que é tirado: para a tela, são 15h40 de hoje
    const agora = new Date(real); agora.setUTCHours(18, 40, 0, 0); // 15h40 em Brasília
    const hAgora = 15;
    const CHEG = [0, 0, 0, 0, 0, 0, 0, 1, 9, 12, 8, 6, 4, 7, 9, 6, 5, 3, 1, 0, 0, 0, 0, 0];
    const RESP = [0, 0, 0, 0, 0, 0, 0, 0, 7, 13, 9, 5, 3, 6, 8, 7, 6, 3, 0, 0, 0, 0, 0, 0];
    const ate = hAgora;
    const horas = CHEG.map((c, h) => ({
      hora: h, chegaram: h <= ate ? c : 0, respondidas: h <= ate ? RESP[h] : 0,
      chegaram_antes: Math.round(c * 1.2), respondidas_antes: Math.round(RESP[h] * 1.15),
    }));
    const pediram = horas.reduce((s2, x) => s2 + x.chegaram, 0);
    const respostas = horas.reduce((s2, x) => s2 + x.respondidas, 0);
    const haH = (n: number) => new Date(real.getTime() - n * 3600_000).toISOString();
    return {
      agora: agora.toISOString(), dia: hojeIso(), antes_dia: (() => { const d = new Date(agora); d.setDate(d.getDate() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })(),
      config: { hora_inicio: "08:00:00", hora_fim: "18:00:00", dias: [1, 2, 3, 4, 5], meta_resposta_min: 15, meta_sla_pct: 90, meta_taxa_resposta_pct: 95 },
      hoje: { pediram, respondidas: pediram - 6, aguardando: 4, sem_resposta: 2, dentro_meta: pediram - 13, sla_base: pediram - 2, respostas, tempo_mediana: 7.5, resolvidas: 31, marketplace: 9 },
      antes: { pediram: pediram + 8, respostas: respostas + 5, resolvidas: 36, marketplace: 6, dentro_meta: 61, sla_base: 70 },
      horas,
      reembolsos: { esperando: 3, mais_antigo: haH(52) },
      escalados: { abertos: 2, mais_antigo: haH(5) },
      erros: {},
    };
  },
  // Pós-venda agora e reclamações do WhatsApp por assunto (7 dias × os 7 anteriores). FICTÍCIO.
  carbo_posvenda_painel: (a: { p_ate?: string }) => {
    const atual = !a?.p_ate || a.p_ate === hojeIso();
    const k = atual ? 1 : 0.8;
    const as = (codigo: string, rotulo: string, clientes: number, com_caso: number) =>
      ({ codigo, rotulo, clientes: Math.round(clientes * (atual ? 1 : codigo === "avaria" ? 1.6 : codigo === "nao_funcionou" ? 1 : k)), pedidos: clientes, com_caso });
    const por = [
      as("atraso", "Atraso, ainda não chegou", 23, 9),
      as("entrega_falhou", "Consta entregue e não recebeu", 11, 7),
      as("faltou_item", "Veio faltando ou veio errado", 8, 8),
      as("avaria", "Chegou violado, vazando ou amassado", 5, 4),
      as("nao_funcionou", "Não funcionou ou piorou", 4, 1),
      as("cobranca_duplicada", "Cobrança ou pedido em dobro (roleta)", 3, 2),
      as("rastreio", "Rastreio não funciona", 2, 0),
      as("outra_reclamacao", "Outra reclamação", 6, 1),
    ];
    return {
      gerado_em: new Date().toISOString(),
      agora: { abertos: 14, vencidos: 1, mais_antigo: new Date(Date.now() - 26 * 86400_000).toISOString(), por_tipo: [] },
      periodo: {},
      reclamacoes: { mensagens: 131, clientes: atual ? 54 : 47, pedidos: 49, com_caso: 31, sem_pedido: 5, ameacas: atual ? 1 : 0, por_assunto: por, sem_caso: [], sem_caso_total: atual ? 18 : 12 },
    };
  },
  crm_metas_vendido: () => {
    if (!aqui()) return null;
    const b = board(); const meta = b[0]?.team_target ?? 0; const fat = b[0]?.team_actual ?? 0;
    const vendido = fat + 18400;
    return { time_meta: meta, time_vendido: vendido, time_pct: meta ? Math.round((vendido / meta) * 1000) / 10 : 0, vendedores: [] };
  },
  crm_metas_filial: () => {
    if (!aqui()) return null;
    const b = board();
    return { time: 9840, meu: 0, vendedores: b.slice(0, 1).map((v) => ({ vendedor_id: v.vendedor_id, valor: 9840 })) };
  },
  // Faturamento do mês: valores FICTÍCIOS e fixos por dia (o mesmo print em qualquer data).
  carbo_projecao_faturamento: (a: { p_de?: string; p_ate?: string }) => {
    const de = String(a?.p_de ?? ""), ate = String(a?.p_ate ?? "");
    const [ano, mes] = de.split("-").map(Number);
    const ultimo = Number(ate.slice(8, 10)) || 0;
    const peso = mes % 2 === 0 ? 1 : 0.86; // um mês um pouco abaixo do outro
    const linhas: { dia: string; canal: string; valor: number; notas: number; valor_plataforma?: number; pedidos_plataforma?: number }[] = [];
    let vendido = 0, pedidos = 0;
    for (let d = 1; d <= ultimo; d++) {
      const dia = `${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const semana = new Date(Date.UTC(ano, mes - 1, d)).getUTCDay();
      const util = semana !== 0 && semana !== 6;
      const onda = 1 + ((d * 7) % 5) / 10;
      // on-line = notas do Bling + a venda paga do ML Full (20261342)
      const notasOn = Math.round(9800 * onda * peso * (util ? 1 : 0.7)), full = Math.round(1500 * onda * peso), pedFull = 9 + (d % 6);
      linhas.push({ dia, canal: "online", valor: notasOn + full, notas: 60 + ((d * 13) % 25), valor_plataforma: full, pedidos_plataforma: pedFull });
      vendido += Math.round(notasOn * 1.02) + full; pedidos += 60 + ((d * 13) % 25) + pedFull + 2;
      if (util) linhas.push({ dia, canal: "b2b", valor: Math.round(21500 * onda * peso), notas: 3 + (d % 4) });
      if (util && d % 2 === 0) linhas.push({ dia, canal: "carbovapt", valor: Math.round(5600 * onda * peso), notas: 1 + (d % 3) });
    }
    return { de, ate, hoje: ate, linhas, vendido_online: { valor: vendido, pedidos }, erros: {} };
  },
  crm_metas_sem_meta: () => (aqui()
    ? { faturado: 6600, vendido: 6600, pct_faturado: 4.3, pct_vendido: 4.3, pedidos: [] }
    : null),
};
