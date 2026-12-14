// Caixas e Bancos (20261274) — dados FICTÍCIOS para a tela /caixas-e-bancos.
const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const mes = hoje.slice(0, 7);
const d = (n: number) => `${mes}-${String(n).padStart(2, "0")}`;
const L = [
  { bling_id: 11, data: d(1), deb_cred: "D", valor: 5300, historico: "TRANSF. P/ CARBO SOLUÇÕES", categoria: null, contato_nome: null, origem_tipo: "caixa" },
  { bling_id: 12, data: d(1), deb_cred: "C", valor: 323.11, historico: "Transferência AMAZON -> BRADESCO", categoria: "Transferências de entrada", contato_nome: null, origem_tipo: "caixa", transferencia: true },
  { bling_id: 13, data: d(1), deb_cred: "C", valor: 32619.8, historico: "REC. DE VENDAS NO PAYT", categoria: "Vendas de Mercadorias", contato_nome: null, origem_tipo: "caixa" },
  { bling_id: 14, data: d(2), deb_cred: "D", valor: 153.58, historico: "FRETE, BOLETO DOC. 6408344", categoria: null, contato_nome: "Transportadora Exemplo Ltda", origem_tipo: "duplicata" },
  { bling_id: 15, data: d(2), deb_cred: "D", valor: 223.95, historico: "FRETES REF. A DOC. 57-002436248", categoria: null, contato_nome: "Transportadora Exemplo Ltda", origem_tipo: "duplicata" },
  { bling_id: 16, data: d(2), deb_cred: "C", valor: 678.52, historico: "Transferência AMAZON -> BRADESCO", categoria: "Transferências de entrada", contato_nome: null, origem_tipo: "caixa", transferencia: true },
  { bling_id: 17, data: d(2), deb_cred: "C", valor: 0.01, historico: "APLIC. FACILCRED", categoria: "Rendimentos", contato_nome: null, origem_tipo: "caixa" },
];
const INI = 4326.29;

export const FX: Record<string, unknown> = {
  fin_caixas_config: [{ conta: 1, escrita_ativa: true }, { conta: 2, escrita_ativa: false }],
  "fn:fin-caixas": (b: Record<string, unknown>) => {
    if (b.acao === "contas") return { ok: true, contas: [{ id: 55, nome: "BRADESCO", tipo: null }, { id: 56, nome: "Caixa", tipo: null }, { id: 57, nome: "Mercado Pago", tipo: null }] };
    if (b.acao === "sincronizar") return { ok: true, lidos: L.length, completa: true, em: new Date().toISOString() };
    if (b.acao === "cadastros") return { ok: true, categorias: [{ id: 1, nome: "Rendimentos", tipo: 1 }, { id: 2, nome: "Tarifas bancárias", tipo: 2 }, { id: 3, nome: "Vendas de Mercadorias", tipo: 1 }] };
    if (b.acao === "contatos") return { ok: true, contatos: [] };
    return { ok: true };
  },
};

export const RPC_FX: Record<string, unknown> = {
  fin_caixas_lista: (a: { p_tipo?: string; p_busca?: string | null }) => {
    let s = INI;
    const todos = L.map((l) => ({ ...l, competencia: l.data, categoria_id: null, contato_doc: null, conta_financeira: "BRADESCO",
      conta_financeira_id: 55, transferencia: (l as any).transferencia ?? false, com_detalhe: true,
      saldo_apos: (s += l.deb_cred === "C" ? l.valor : -l.valor) }));
    const ent = todos.filter((l) => l.deb_cred === "C").reduce((x, l) => x + l.valor, 0);
    const sai = todos.filter((l) => l.deb_cred === "D").reduce((x, l) => x + l.valor, 0);
    const q = (a.p_busca ?? "").toLowerCase();
    const itens = todos.filter((l) => (a.p_tipo === "entradas" ? l.deb_cred === "C" : a.p_tipo === "saidas" ? l.deb_cred === "D" : true)
      && (!q || `${l.historico} ${l.categoria ?? ""} ${l.contato_nome ?? ""}`.toLowerCase().includes(q)));
    return {
      itens, total: itens.length,
      resumo: { saldo_inicial: INI, entradas: ent, saidas: sai, saldo_final: INI + ent - sai, quantidade: todos.length, saldo_atual: INI + ent - sai },
      historico: { completo: true, lido_desde: "2019-01-01", ultima_ok: new Date().toISOString(), ultimo_erro: null },
    };
  },
};
