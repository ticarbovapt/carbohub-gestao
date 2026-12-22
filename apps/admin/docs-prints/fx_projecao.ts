// Fixtures da tela de projeção (`/projecao`). Dados FICTÍCIOS.
// ⚠️ Esta área vem por ÚLTIMO em `areas.ts`: fora de `/projecao` devolve o que
// as outras áreas responderiam (senão atropelaria os prints delas).
import * as comercial from "./fx_comercial";
import * as painelcom from "./fx_painelcom";
import * as paineis from "./fx_paineis";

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
export const RPC_FX: Record<string, unknown> = {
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
    const linhas: { dia: string; canal: string; valor: number; notas: number }[] = [];
    for (let d = 1; d <= ultimo; d++) {
      const dia = `${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const semana = new Date(Date.UTC(ano, mes - 1, d)).getUTCDay();
      const util = semana !== 0 && semana !== 6;
      const onda = 1 + ((d * 7) % 5) / 10;
      linhas.push({ dia, canal: "online", valor: Math.round(9800 * onda * peso * (util ? 1 : 0.7)), notas: 60 + ((d * 13) % 25) });
      if (util) linhas.push({ dia, canal: "b2b", valor: Math.round(21500 * onda * peso), notas: 3 + (d % 4) });
      if (util && d % 2 === 0) linhas.push({ dia, canal: "carbovapt", valor: Math.round(5600 * onda * peso), notas: 1 + (d % 3) });
    }
    return { de, ate, hoje: ate, linhas };
  },
  crm_metas_sem_meta: () => (aqui()
    ? { faturado: 6600, vendido: 6600, pct_faturado: 4.3, pct_vendido: 4.3, pedidos: [] }
    : null),
};
