// Fixtures da área "atendimento" (ver areas.ts): Admin → Atendimento → Equipe.
// Pessoas FICTÍCIAS (as mesmas de pessoas.ts, mais uma que saiu da equipe).
import { U } from "./pessoas";

const hoje = (() => { const d = new Date(); d.setHours(12); return d; })();
const dia = (n: number) => { const d = new Date(hoje); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const ha = (min: number) => new Date(Date.now() - min * 60000).toISOString();

const FILAS = [
  { codigo: "sac", rotulo: "WhatsApp · CarboZé SAC", tipo: "whatsapp", numero_id: "1", ativa: true, distribuicao_ativa: true },
  { codigo: "posvenda", rotulo: "Casos de pós-venda", tipo: "posvenda", numero_id: null, ativa: true, distribuicao_ativa: false },
];

const m = (u: { id: string; full_name: string; avatar_url: string }, extra: Record<string, unknown>) => ({
  user_id: u.id, nome: u.full_name, avatar_url: u.avatar_url, papel: "atendente", ativo: true, pausado: false,
  pausado_desde: null, capacidade: 15, filas: ["sac", "posvenda"], situacao: "disponivel", ausencia_atual: null,
  proximas_ausencias: [], tem_app: true, entrou_em: ha(60 * 24 * 40), saiu_em: null, ...extra,
});

const avatar = (nome: string, cor: string) => {
  const ini = nome.split(" ").map((x) => x[0]).slice(0, 2).join("");
  return "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='96' height='96'><rect width='96' height='96' fill='${cor}'/><text x='48' y='60' font-family='Arial' font-size='38' font-weight='700' fill='white' text-anchor='middle'>${ini}</text></svg>`);
};
const JULIA = { id: "u-julia", full_name: "Júlia Mendes", avatar_url: avatar("Júlia Mendes", "#0EA5E9") };

const MEMBROS = [
  m(U.gestor, { papel: "lider", capacidade: null, filas: ["sac", "posvenda"] }),
  m(U.colab, { proximas_ausencias: [{ id: "a2", motivo: "ferias", de: dia(12), ate: dia(26), observacao: null }] }),
  m(U.vend2, { situacao: "ausente", ausencia_atual: { id: "a1", motivo: "atestado", de: dia(-1), ate: dia(1), observacao: "2 dias" } }),
  m(U.closer, { situacao: "pausado", pausado: true, pausado_desde: ha(35), filas: ["sac"], capacidade: 10 }),
  m(JULIA, { ativo: false, situacao: "fora", saiu_em: ha(60 * 24 * 9), filas: ["posvenda"], tem_app: true }),
];

const chave = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function equipe(a: Record<string, unknown>) {
  const busca = a.p_busca ? chave(String(a.p_busca)) : "";
  const fila = (a.p_fila as string) || "";
  const sit = (a.p_situacao as string) || "ativos";
  const semSit = MEMBROS.filter((x) => (!busca || chave(x.nome).includes(busca)) && (!fila || x.filas.includes(fila)));
  const linhas = semSit.filter((x) => (sit === "ativos" ? x.situacao !== "fora" : x.situacao === sit));
  const conta = (s: string) => semSit.filter((x) => x.situacao === s).length;
  const ativos = MEMBROS.filter((x) => x.situacao !== "fora");
  return {
    hoje: dia(0), pagina: 1, por_pagina: 50, total: linhas.length,
    contagens: { ativos: semSit.filter((x) => x.situacao !== "fora").length, disponivel: conta("disponivel"),
      pausado: conta("pausado"), ausente: conta("ausente"), fora: conta("fora") },
    filas: FILAS.map((f) => ({ ...f,
      membros: ativos.filter((x) => x.filas.includes(f.codigo)).length,
      disponiveis: ativos.filter((x) => x.filas.includes(f.codigo) && x.situacao === "disponivel").length })),
    linhas,
  };
}

const HIST = [
  { id: 6, em: ha(35), acao: "pausado", detalhe: null, por_nome: U.gestor.full_name },
  { id: 5, em: ha(60 * 24 * 2), acao: "ausencia", detalhe: { motivo: "ferias", de: dia(12), ate: dia(26) }, por_nome: U.gestor.full_name },
  { id: 4, em: ha(60 * 24 * 20), acao: "editado", detalhe: { depois: { papel: "atendente", capacidade: 15, filas: ["sac", "posvenda"] } }, por_nome: U.gestor.full_name },
  { id: 1, em: ha(60 * 24 * 40), acao: "entrou", detalhe: { depois: { papel: "atendente", capacidade: 10, filas: ["sac"] } }, por_nome: U.gestor.full_name },
];

export const RPC_FX: Record<string, unknown> = {
  carbo_atend_equipe: equipe,
  carbo_atend_candidatos: () => [
    { user_id: "u-c1", nome: "Carla Nunes", avatar_url: avatar("Carla Nunes", "#8B5CF6"), saiu_da_equipe: false },
    { user_id: JULIA.id, nome: JULIA.full_name, avatar_url: JULIA.avatar_url, saiu_da_equipe: true },
  ],
  carbo_atend_membro_ausencias: () => ({
    vigentes: [{ id: "a2", motivo: "ferias", de: dia(12), ate: dia(26), observacao: null }],
    passadas: [{ id: "a0", motivo: "folga", de: dia(-30), ate: dia(-30), observacao: null }],
  }),
  carbo_atend_membro_hist: () => ({ linhas: HIST, proximo: null }),
  carbo_atend_cargas: () => ({
    cargas: { [U.gestor.id]: 2, [U.colab.id]: 9, [U.vend2.id]: 0, [U.closer.id]: 10 },
    filas: { sac: { modo: "rodizio", distribuir_desde: ha(60 * 24 * 3) }, posvenda: { modo: "rodizio", distribuir_desde: null } },
  }),
  carbo_atend_redistribuir: (a: Record<string, unknown>) => ({ conversas: 7, casos: 2, sem_ninguem: 0, ensaio: !!a.p_ensaio }),
};
