// Fixtures da área "atendimento" (ver areas.ts): Admin → Atendimento → Equipe.
import { csatResumo } from "./fx_csat";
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
const CAIO = { id: "u-caio", full_name: "Caio Ribeiro", avatar_url: avatar("Caio Ribeiro", "#F59E0B") };
const ESC_COLAB = { vigente_desde: dia(-20), dias: [1, 2, 3, 4, 5], hora_inicio: "08:00", hora_fim: "17:00" };
const ESC_CAIO = { vigente_desde: dia(-20), dias: [2, 3, 4, 5, 6], hora_inicio: "13:00", hora_fim: "19:00" };

const MEMBROS = [
  m(U.gestor, { papel: "lider", capacidade: null, filas: ["sac", "posvenda"] }),
  m(U.colab, { escala: { atual: ESC_COLAB }, proximas_ausencias: [{ id: "a2", motivo: "ferias", de: dia(12), ate: dia(26), observacao: null }] }),
  m(U.vend2, { situacao: "ausente", ausencia_atual: { id: "a1", motivo: "atestado", de: dia(-1), ate: dia(1), observacao: "2 dias" } }),
  m(U.closer, { situacao: "pausado", pausado: true, pausado_desde: ha(35), filas: ["sac"], capacidade: 10 }),
  m(CAIO, { situacao: "fora_horario", filas: ["sac"], capacidade: 12, escala: { atual: ESC_CAIO,
    proxima: { vigente_desde: dia(6), dias: [1, 2, 3, 4, 5], hora_inicio: "12:00", hora_fim: "18:00" } } }),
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
      pausado: conta("pausado"), ausente: conta("ausente"), fora_horario: conta("fora_horario"), fora: conta("fora") },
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

// Escalados (01/12/2026: no Admin) — pessoas FICTÍCIAS.
const haE = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const ESCALADOS = [
  { id: "e1", origem: "shopee_devolucao", ref: "2611300ABCDE01", titulo: "comprador_teste1", detalhe: "Shopee · devolução 2611300ABCDE01",
    motivo: "Cliente quer reembolso total e diz que o frasco veio quebrado; mandou 2 fotos.", status: "aberto",
    escalado_em: haE(35), escalado_por: "u-ana", escalado_por_nome: "Ana Souza", fechado_em: null, fechado_por_nome: null, nota: null },
  { id: "e2", origem: "whatsapp", ref: "1347087218483622:5584900000001", titulo: "Carla Mendes", detalhe: "CarboZé SAC",
    motivo: "Ameaçou abrir reclamação no Procon por atraso de 12 dias.", status: "aberto",
    escalado_em: haE(130), escalado_por: "u-bruno", escalado_por_nome: "Bruno Lima", fechado_em: null, fechado_por_nome: null, nota: null },
];


// Ao vivo (20261236) — pessoas e clientes FICTÍCIOS.
const AT = (u: { id: string; full_name: string; avatar_url: string }, x: Record<string, unknown>) => ({
  user_id: u.id, nome: u.full_name, avatar_url: u.avatar_url, papel: "atendente", situacao: "disponivel",
  ausencia: null, pausado_desde: null, capacidade: 15, esperando: 0, acima: 0, risco: 0, mais_antiga: null,
  em_atendimento: 0, casos: 0, ultima_resposta: null, ...x,
});
const FILA_AV = [
  { origem: "whatsapp", ref: "1:5584900000011", nome: "Carla Mendes", onde: "CarboZé SAC", texto: "Vou abrir reclamação no Procon, já são 12 dias sem o pedido.",
    espera_desde: haE(95), responsavel: U.colab.id, responsavel_nome: U.colab.full_name, risco: true, prazo: null },
  { origem: "ml_claim", ref: "5001234567", nome: "comprador_teste2", onde: "Mercado Livre · reclamação", texto: "O produto chegou vazando.",
    espera_desde: haE(70), responsavel: null, responsavel_nome: null, risco: false, prazo: null },
  { origem: "whatsapp", ref: "1:5584900000012", nome: "Igor Nunes", onde: "CarboZé SAC", texto: "Qual o prazo para chegar em Natal?",
    espera_desde: haE(22), responsavel: U.vend2.id, responsavel_nome: U.vend2.full_name, risco: false, prazo: null },
  { origem: "whatsapp", ref: "1:5584900000013", nome: "Fernanda Luz", onde: "CarboZé SAC", texto: "Bom dia, quero trocar o kit.",
    espera_desde: haE(8), responsavel: U.colab.id, responsavel_nome: U.colab.full_name, risco: false, prazo: null },
];
const AO_VIVO = {
  agora: new Date().toISOString(),
  config: { ativo: true, ativo_desde: haE(60 * 24), espera_min: 60, repetir_min: 120, risco: true, so_no_horario: true },
  destinatarios: [{ user_id: U.gestor.id, nome: U.gestor.full_name }],
  resumo: { esperando: 4, acima: 2, sem_dono: 1, risco: 1, mais_antiga: haE(95), escalados: 2 },
  atendentes: [
    AT(U.colab, { esperando: 2, acima: 1, risco: 1, mais_antiga: haE(95), em_atendimento: 3, casos: 2, ultima_resposta: haE(4) }),
    AT(U.vend2, { esperando: 1, mais_antiga: haE(22), em_atendimento: 1, casos: 1, ultima_resposta: haE(12) }),
    AT(U.closer, { situacao: "pausado", pausado_desde: haE(25), em_atendimento: 2, ultima_resposta: haE(40) }),
    AT(CAIO, { situacao: "fora_horario", em_atendimento: 1, casos: 1, ultima_resposta: haE(60 * 15) }),
  ],
  fora_da_equipe: [],
  fila: FILA_AV,
  fila_total: FILA_AV.length,
};

// A produção do dia (20261285). Números FICTÍCIOS, coerentes entre si.
const PN = (numero_id: string, mensagens: number, conversas: number, respondidas = 0, resolvidas = 0) =>
  ({ numero_id, mensagens, conversas, respondidas, resolvidas });
const PP = (u: { id: string; full_name: string }, x: Record<string, unknown>) => ({
  chave: u.id, nome: u.full_name, avatar_url: null, papel: "atendente", na_equipe: true,
  respondidas: 0, dentro_meta: 0, tmr_mediana: null, tmr_util_mediana: null,
  mensagens: 0, falharam: 0, conversas: 0, primeira_hora: null, ultima_hora: null,
  resolvidas: 0, mkt_ml: 0, mkt_shopee: 0, por_hora: {}, por_numero: [], ...x });
const PRODUCAO = (a: { p_de?: string }) => ({
  gerado_em: new Date().toISOString(), de: a?.p_de ?? "2026-12-21", ate: a?.p_de ?? "2026-12-21",
  config: { meta_resposta_min: 15, hora_inicio: "08:00", hora_fim: "18:00" },
  numeros: [
    { id: "n-disparos", rotulo: "CarboZé", celula: false, pedem: 21, respondidas: 14, aguardando: 5, mensagens: 52 },
    { id: "n-sac", rotulo: "CarboZé SAC", celula: true, pedem: 34, respondidas: 31, aguardando: 3, mensagens: 96 },
  ],
  pessoas: [
    PP(U.colab, { respondidas: 22, dentro_meta: 19, tmr_mediana: 9, tmr_util_mediana: 7.5, mensagens: 71, falharam: 1,
      conversas: 26, primeira_hora: "08:04", ultima_hora: "16:52", resolvidas: 18, mkt_ml: 3, mkt_shopee: 1,
      por_hora: { 8: 9, 9: 12, 10: 8, 11: 10, 13: 7, 14: 11, 15: 9, 16: 5 },
      por_numero: [PN("n-sac", 59, 21, 19, 16), PN("n-disparos", 12, 5, 3, 2)], pausa_min: 35 }),
    PP(U.vend2, { respondidas: 12, dentro_meta: 8, tmr_mediana: 31, tmr_util_mediana: 24, mensagens: 37,
      conversas: 14, primeira_hora: "09:11", ultima_hora: "17:40", resolvidas: 9,
      por_hora: { 9: 6, 10: 4, 11: 5, 14: 8, 15: 6, 16: 4, 17: 4 },
      por_numero: [PN("n-sac", 37, 14, 12, 9)] }),
    PP(U.closer, { pausa_min: 95 }),
    PP(U.gestor, { papel: null, na_equipe: false, respondidas: 11, dentro_meta: 6, tmr_mediana: 48, tmr_util_mediana: 40,
      mensagens: 40, conversas: 17, primeira_hora: "08:30", ultima_hora: "19:12", resolvidas: 21,
      por_hora: { 8: 5, 10: 9, 12: 6, 15: 8, 18: 7, 19: 5 },
      por_numero: [PN("n-disparos", 40, 17, 11, 21)] }),
  ],
});

export const RPC_FX: Record<string, unknown> = {
  carbo_atend_ao_vivo: AO_VIVO,
  carbo_atend_producao: PRODUCAO,
  // Presença (20261290) — quem está com o app aberto e o tempo online do dia. FICTÍCIO.
  carbo_atend_presenca_resumo: (a: { p_de?: string }) => ({
    agora: new Date().toISOString(), de: a?.p_de ?? "2026-12-21", ate: a?.p_de ?? "2026-12-21",
    desde: haE(60 * 24 * 20),
    pessoas: [
      { user_id: U.colab.id, online: true, visto_em: haE(0.5), online_min: 372, primeira: null, ultima: null, periodos: 2 },
      { user_id: U.vend2.id, online: false, visto_em: haE(12), online_min: 298, primeira: null, ultima: null, periodos: 4 },
      { user_id: U.closer.id, online: false, visto_em: haE(25), online_min: 241, primeira: null, ultima: null, periodos: 3 },
      { user_id: CAIO.id, online: false, visto_em: haE(60 * 15), online_min: 0, primeira: null, ultima: null, periodos: 0 },
    ],
  }),
  // Jornada (20261291) — por dia: app aberto dentro e fora da jornada e mensagens. FICTÍCIO.
  carbo_atend_jornada: (a: { p_de?: string; p_ate?: string }) => {
    const hoje = new Date(); const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const umDia = (a?.p_de ?? "") === (a?.p_ate ?? "x");
    const n = umDia ? 1 : 7;
    const em = (d: Date, h: number, m: number) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x.toISOString(); };
    const pessoas = [
      { id: U.colab.id, nome: U.colab.full_name, f: 1 },
      { id: U.vend2.id, nome: U.vend2.full_name, f: 0.8 },
      { id: U.closer.id, nome: U.closer.full_name, f: 0.62 },
    ];
    const linhas: unknown[] = [];
    for (let i = 0; i < n; i++) {
      const d = new Date(hoje); d.setDate(d.getDate() - i);
      const fds = d.getDay() === 0 || d.getDay() === 6;
      for (const p of pessoas) {
        const base = { user_id: p.id, nome: p.nome, dia: iso(d), ausencia: null as string | null, medida: i < 5, parcial: i === 4 };
        if (fds) {
          linhas.push({ ...base, escala_inicio: null, escala_fim: null, prevista_min: null, decorrida_min: null, online_min: null, sem_app_min: null,
            online_fora_min: i < 5 && p.f === 1 ? 24 : 0, entrou: i < 5 && p.f === 1 ? em(d, 10, 12) : null, saiu: i < 5 && p.f === 1 ? em(d, 10, 36) : null, online_agora: false,
            enviadas_dentro: null, enviadas_fora: p.f === 1 ? 6 : 0, primeira_msg: p.f === 1 ? em(d, 10, 14) : null, ultima_msg: p.f === 1 ? em(d, 10, 33) : null });
          continue;
        }
        if (i === 3 && p.f === 0.8) {
          linhas.push({ ...base, ausencia: "folga", escala_inicio: "08:00", escala_fim: "17:00", prevista_min: null, decorrida_min: null, online_min: null, sem_app_min: null,
            online_fora_min: 0, entrou: null, saiu: null, online_agora: false, enviadas_dentro: null, enviadas_fora: 0, primeira_msg: null, ultima_msg: null });
          continue;
        }
        const decorrida = i === 0 ? 372 : i === 4 ? 240 : 540;
        const online = Math.round(decorrida * (0.86 - i * 0.02) * p.f);
        const dentro = Math.round((i === 0 ? 58 : 96 - i * 5) * p.f * (p.f < 0.7 && i === 2 ? 0 : 1));
        linhas.push({ ...base, escala_inicio: "08:00", escala_fim: "17:00", prevista_min: 540,
          decorrida_min: base.medida ? decorrida : 0, online_min: base.medida ? online : 0, sem_app_min: base.medida ? decorrida - online : 0,
          online_fora_min: base.medida && p.f === 1 && i % 2 === 1 ? 38 : 0,
          entrou: base.medida ? em(d, 8, p.f === 1 ? 2 : 14 + i) : null, saiu: base.medida ? em(d, 17, p.f === 1 ? 41 : 3) : null,
          online_agora: i === 0 && p.f === 1,
          enviadas_dentro: dentro, enviadas_fora: p.f === 1 && i % 2 === 1 ? 9 : 0,
          primeira_msg: dentro > 0 ? em(d, 8, 9 + i) : null, ultima_msg: dentro > 0 ? em(d, p.f === 1 && i % 2 === 1 ? 19 : 16, 48) : null });
      }
    }
    return { agora: new Date().toISOString(), hoje: iso(hoje), de: a?.p_de ?? iso(hoje), ate: a?.p_ate ?? iso(hoje), desde: haE(60 * 24 * 4), linhas };
  },
  carbo_atend_esperando_serie: () => {
    const hoje = new Date(); const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const v = [[14, 6, 19], [11, 4, 16], [9, 3, 15], [12, 5, 18], [7, 2, 13], [5, 1, 11], [8, 3, 12], [4, 1, 9], [3, 0, 8], [4, 2, 7]];
    return { hoje: iso(hoje), hora_fim: "18:00", dias: v.map(([fechou, acima, pico], i) => {
      const d = new Date(hoje); d.setDate(d.getDate() - (v.length - 1 - i));
      return { dia: iso(d), fotos: 24, fechou, fechou_acima: acima, fechou_sem_dono: 1, pico, pico_acima: acima + 2 };
    }) };
  },
  carbo_atend_escalados_numeros: () => ({
    de: "2026-11-22", ate: "2026-12-21", escalados: 14, resolvidos: 11, desfeitos: 1, ainda_abertos: 2,
    horas_mediana: 3.5, horas_p90: 21, abertos_agora: 2, mais_antigo_aberto: haE(60 * 26),
    por_pessoa: [{ user_id: U.colab.id, nome: U.colab.full_name, escalados: 9, resolvidos: 7 },
                 { user_id: U.vend2.id, nome: U.vend2.full_name, escalados: 5, resolvidos: 4 }],
    por_origem: [{ origem: "whatsapp", escalados: 10 }, { origem: "ml_reclamacao", escalados: 3 }, { origem: "shopee_devolucao", escalados: 1 }],
  }),
  carbo_atend_alerta_config_definir: { ok: true },
  carbo_atend_escalados_lista: (a: { p_status?: string; p_por_pagina?: number }) => ({
    gestor: true, eu: "u-gestor", status: (a?.p_status ?? "aberto") === "aberto" ? "aberto" : "fechado",
    total: (a?.p_status ?? "aberto") === "aberto" ? ESCALADOS.length : 0, abertos: ESCALADOS.length,
    pagina: 1, por_pagina: a?.p_por_pagina ?? 50, itens: (a?.p_status ?? "aberto") === "aberto" ? ESCALADOS : [] }),
  carbo_atendimento_config_ler: { hora_inicio: "08:00", hora_fim: "18:00", dias: [1, 2, 3, 4, 5],
    meta_resposta_min: 15, meta_sla_pct: 90, meta_taxa_resposta_pct: 95 },
  carbo_atend_csat_resumo: csatResumo,
  carbo_atend_csat_config_definir: { ativo: true },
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
  carbo_atend_escala_ler: () => ({
    hoje: dia(0), no_horario: true, escala: { atual: ESC_COLAB },
    historico: [
      { ...ESC_COLAB, atualizado_em: ha(60 * 24 * 20), por_nome: U.gestor.full_name },
      { vigente_desde: dia(-60), dias: [1, 2, 3, 4, 5, 6], hora_inicio: "09:00", hora_fim: "15:00", atualizado_em: ha(60 * 24 * 60), por_nome: U.gestor.full_name },
    ],
  }),
  carbo_atend_escala_definir: { ok: true },
  carbo_atend_cargas: () => ({
    cargas: { [U.gestor.id]: 2, [U.colab.id]: 9, [U.vend2.id]: 3, [U.closer.id]: 10, [CAIO.id]: 2 },
    filas: { sac: { modo: "rodizio", distribuir_desde: ha(60 * 24 * 3) }, posvenda: { modo: "rodizio", distribuir_desde: null } },
  }),
  carbo_atend_redistribuir: (a: Record<string, unknown>) => ({ conversas: 7, casos: 2, sem_ninguem: 0, ensaio: !!a.p_ensaio }),
};

// ── Monitoria (Etapa 3) ─────────────────────────────────────────────────────
const domingo = (() => { const d = new Date(hoje); d.setDate(d.getDate() - d.getDay() - 7); return d.toISOString().slice(0, 10); })();
const somaD = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const CRITERIOS = [
  { id: "k1", titulo: "Cumprimentou e se apresentou", descricao: "Saudação cordial, com o nome do cliente quando possível.", peso: 1, critico: false, ordem: 10, ativo: true },
  { id: "k2", titulo: "Entendeu o que o cliente precisava", descricao: "Fez as perguntas certas antes de responder; não respondeu outra coisa.", peso: 2, critico: false, ordem: 20, ativo: true },
  { id: "k3", titulo: "Informação correta", descricao: "Prazo, política, produto e procedimento certos. Informação errada zera a nota.", peso: 3, critico: true, ordem: 30, ativo: true },
  { id: "k4", titulo: "Seguiu o roteiro do caso", descricao: "No pós-venda, o passo a passo do tipo de caso (fotos, prazos, Financeiro).", peso: 2, critico: false, ordem: 40, ativo: true },
  { id: "k5", titulo: "Português e tom adequados", descricao: "Educado, claro, sem gíria nem erro que atrapalhe a leitura.", peso: 1, critico: false, ordem: 50, ativo: true },
  { id: "k6", titulo: "Respondeu no tempo certo", descricao: "Sem deixar o cliente esperando sem necessidade.", peso: 1, critico: false, ordem: 60, ativo: true },
  { id: "k7", titulo: "Resolveu ou deu o próximo passo", descricao: "O cliente saiu sabendo o que acontece e quando.", peso: 2, critico: false, ordem: 70, ativo: true },
  { id: "k8", titulo: "Encerrou confirmando com o cliente", descricao: "Perguntou se ficou alguma dúvida antes de resolver.", peso: 1, critico: false, ordem: 80, ativo: true },
  { id: "k9", titulo: "Usou a mensagem padrão do fluxo", descricao: null, peso: 1, critico: false, ordem: 90, ativo: false },
];
const em = (dias: number, h: number) => { const d = new Date(`${somaD(domingo, dias)}T${String(h).padStart(2, "0")}:20:00-03:00`); return d.toISOString(); };
const L = (id: string, u: { id: string; full_name: string }, tipo: string, cliente: string, quando: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, user_id: u.id, nome: u.full_name, item_tipo: tipo, cliente, encerrado_em: quando, status, nota: null,
  falha_critica: false, ciente_em: null, tem_resposta: false, sorteada_por: null, ...extra,
});
const LINHAS = [
  L("mo1", U.colab, "conversa", "Carla Mendes", em(4, 15), "pendente"),
  L("mo2", U.colab, "caso", "Helena Costa", em(3, 11), "pendente"),
  L("mo3", U.closer, "conversa", "Diego Prado", em(2, 16), "pendente"),
  L("mo4", U.colab, "conversa", "Fernanda Luz", em(5, 10), "avaliada", { nota: 92.9, ciente_em: ha(60 * 20), tem_resposta: true }),
  L("mo5", U.colab, "conversa", "Gustavo Rocha", em(1, 14), "avaliada", { nota: 78.6, ciente_em: ha(60 * 3), contestacao: "aberta" }),
  L("mo6", U.closer, "caso", "Igor Nunes", em(2, 9), "avaliada", { nota: 0, falha_critica: true }),
  L("mo7", U.closer, "conversa", "Lívia Prates", em(4, 17), "avaliada", { nota: 100, ciente_em: ha(60 * 5) }),
];
const PESSOAS_M = [
  { user_id: U.colab.id, nome: U.colab.full_name, avatar_url: U.colab.avatar_url, ativo: true, sorteadas: 5, avaliadas: 2, descartadas: 0, cientes: 1, media: 85.8, disponiveis: 14 },
  { user_id: U.vend2.id, nome: U.vend2.full_name, avatar_url: U.vend2.avatar_url, ativo: true, sorteadas: 2, avaliadas: 0, descartadas: 0, cientes: 0, media: null, disponiveis: 0 },
  { user_id: U.closer.id, nome: U.closer.full_name, avatar_url: U.closer.avatar_url, ativo: true, sorteadas: 5, avaliadas: 3, descartadas: 1, cientes: 1, media: 66.7, disponiveis: 6 },
];
function painelMonit(a: Record<string, unknown>) {
  const st = (a.p_status as string) || "";
  const pes = (a.p_pessoa as string) || "";
  const base = LINHAS.filter((l) => !pes || l.user_id === pes);
  const linhas = base.filter((l) => !st || st === "todas" || l.status === st);
  return {
    semana: domingo, semana_fim: somaD(domingo, 6), hoje: hoje.toISOString().slice(0, 10),
    config: { por_semana: 5, sorteio_automatico: true }, pessoas: PESSOAS_M,
    contagens: { pendente: base.filter((l) => l.status === "pendente").length, avaliada: base.filter((l) => l.status === "avaliada").length,
                 descartada: 1, todas: base.length + 1 },
    total: linhas.length, pagina: 1, por_pagina: 50, linhas,
  };
}
const MSGS = [
  { wamid: "w1", direcao: "entrada", tipo: "text", texto: "Boa tarde! Comprei o kit de 5 frascos na terça e ainda não chegou. Vocês conseguem ver?", ocorrido_em: em(4, 13), enviado_por_nome: null, etapa: null },
  { wamid: "w2", direcao: "saida", tipo: "text", texto: "Boa tarde, Carla! Aqui é o Rafael, do CarboZé. Vou olhar agora, um minuto.", ocorrido_em: em(4, 13), enviado_por_nome: "Rafael Costa", etapa: null },
  { wamid: "w3", direcao: "saida", tipo: "text", texto: "Seu pedido #48211 saiu na quarta pela Jadlog e está em trânsito para Natal. A previsão é sexta-feira.", ocorrido_em: em(4, 14), enviado_por_nome: "Rafael Costa", etapa: null },
  { wamid: "w4", direcao: "entrada", tipo: "image", texto: null, ocorrido_em: em(4, 14), enviado_por_nome: null, etapa: null },
  { wamid: "w5", direcao: "entrada", tipo: "text", texto: "Esse é o rastreio que recebi, está parado desde ontem.", ocorrido_em: em(4, 14), enviado_por_nome: null, etapa: null },
  { wamid: "w6", direcao: "saida", tipo: "text", texto: "Vi aqui: ele passou pelo centro de distribuição hoje cedo. Se não chegar até sexta, me chama que eu abro a reclamação com a transportadora.", ocorrido_em: em(4, 15), enviado_por_nome: "Rafael Costa", etapa: null },
  { wamid: "w7", direcao: "entrada", tipo: "text", texto: "Combinado, obrigada!", ocorrido_em: em(4, 15), enviado_por_nome: null, etapa: null },
];
const crit = (respostas?: Record<string, string>) => CRITERIOS.filter((c) => c.ativo).map((c) => ({
  criterio_id: c.id, titulo: c.titulo, descricao: c.descricao, peso: c.peso, critico: c.critico,
  ...(respostas ? { resposta: respostas[c.id] ?? "sim", obs: respostas[c.id] === "nao" ? "Não perguntou o número do pedido antes de procurar." : null } : {}),
}));
function itemMonit(a: Record<string, unknown>) {
  const l = LINHAS.find((x) => x.id === a.p_id) ?? LINHAS[0];
  const avaliada = l.status === "avaliada";
  return {
    id: l.id, semana: domingo, user_id: l.user_id, nome: l.nome, item_tipo: "conversa", numero_id: "1347087218483622",
    wa_id: "5584900000001", caso_id: null, numero_rotulo: "CarboZé SAC", cliente: l.cliente, encerrado_em: l.encerrado_em,
    janela_de: em(4, 12), status: l.status, nota: l.nota, falha_critica: l.falha_critica,
    comentario: avaliada ? "Boa condução. Antes de procurar, peça o número do pedido: economiza uma volta." : null,
    avaliador_nome: avaliada ? U.gestor.full_name : null, avaliada_em: avaliada ? ha(60 * 30) : null, editada_em: null,
    descarte_motivo: null, ciente_em: l.ciente_em, resposta_atendente: l.tem_resposta ? "Entendi, vou pedir o número primeiro." : null,
    criterios: crit(avaliada ? { k2: "nao", k4: "na" } : undefined),
    contestacoes: l.id === "mo5" ? [CONTEST[0]] : [],
    conteudo: { mensagens: MSGS },
  };
}
// Contestações (20261240) — FICTÍCIAS.
const CONTEST = [
  { id: "ct1", motivo: "A cliente já tinha mandado o número do pedido na primeira mensagem, por isso fui direto procurar.",
    nota_antes: 78.6, aberta_em: ha(60 * 3), desfecho: null, resposta: null, nota_depois: null, respondida_em: null, respondida_por_nome: null },
  { id: "ct2", motivo: "O caso não tinha roteiro de troca, por isso não pedi as fotos.",
    nota_antes: 0, aberta_em: ha(60 * 26), desfecho: null, resposta: null, nota_depois: null, respondida_em: null, respondida_por_nome: null },
  { id: "ct3", motivo: "Respondi dentro do horário; o cliente escreveu de madrugada.",
    nota_antes: 85.7, aberta_em: ha(60 * 24 * 8), desfecho: "revisada", resposta: "Você tem razão: o tempo conta só no horário de atendimento.",
    nota_depois: 100, respondida_em: ha(60 * 24 * 7), respondida_por_nome: U.gestor.full_name },
];
const LINHAS_CONTEST = [
  { ...CONTEST[0], monitoria_id: "mo5", user_id: U.colab.id, nome: U.colab.full_name, semana: domingo, item_tipo: "conversa", cliente: "Gustavo Rocha", nota_atual: 78.6, falha_critica: false },
  { ...CONTEST[1], monitoria_id: "mo6", user_id: U.closer.id, nome: U.closer.full_name, semana: domingo, item_tipo: "caso", cliente: "Igor Nunes", nota_atual: 0, falha_critica: true },
  { ...CONTEST[2], monitoria_id: "mo8", user_id: U.closer.id, nome: U.closer.full_name, semana: somaD(domingo, -7), item_tipo: "conversa", cliente: "Paulo Tavares", nota_atual: 100, falha_critica: false },
];
function contestacoes(a: Record<string, unknown>) {
  const st = (a.p_status as string) || "abertas";
  const linhas = LINHAS_CONTEST.filter((l) => st === "todas" || (st === "abertas" ? !l.respondida_em : !!l.respondida_em));
  return { contagens: { abertas: 2, respondidas: 1, todas: 3 }, total: linhas.length, pagina: 1, por_pagina: 50, linhas };
}
Object.assign(RPC_FX, {
  carbo_atend_monit_painel: painelMonit,
  carbo_atend_monit_item: itemMonit,
  carbo_atend_monit_contestacoes: contestacoes,
  carbo_atend_monit_criterios_lista: () => ({ config: { por_semana: 5, sorteio_automatico: true }, criterios: CRITERIOS }),
});

// ── Painel da célula (Etapa 4) ──────────────────────────────────────────────
function painelCelula(a: Record<string, unknown>) {
  const n = Number(a.p_semanas) || 8;
  const ult = (() => { const d = new Date(hoje); d.setDate(d.getDate() - d.getDay()); return d.toISOString().slice(0, 10); })();
  const semanas = Array.from({ length: n }, (_, i) => somaD(ult, -7 * (n - 1 - i)));
  // Números FICTÍCIOS, com tendência suave e um pouco de ruído determinístico.
  const ruido = (i: number, k: number) => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
  const base = (s: string, i: number, chave: string, k: number, peso: number) => {
    const parcial = s === ult ? 0.45 : 1;
    const r = (x: number) => Math.round(x * parcial);
    const resp = r(peso * (38 + i * 2 + ruido(i, k) * 10));
    const dentro = Math.round(resp * (0.74 + ruido(i, k + 1) * 0.2));
    const fsr = Math.round(ruido(i, k + 2) * (peso < 0.9 ? 4 : 2));
    const encerr = r(peso * (6 + ruido(i, k + 3) * 5));
    return comMkt({
      semana: s, chave, respondidas: resp, primeiras: Math.round(resp * 0.6), dentro_meta: dentro,
      tmr_util_mediana: Math.round((9 + ruido(i, k + 4) * 14) * 10) / 10, tmr_util_p90: Math.round((40 + ruido(i, k + 5) * 80) * 10) / 10,
      tmr_mediana: Math.round((14 + ruido(i, k + 4) * 30) * 10) / 10,
      pedem: resp + fsr + 2, pedem_encerradas: resp + fsr + 1, sla_base: resp + fsr + 1, perdidas: 1, fechadas_sem_resposta: fsr,
      fcr: s >= somaD(ult, -7) ? 0 : Math.round(resp * 0.5 * (0.8 + ruido(i, k + 6) * 0.3)), fcr_base: s >= somaD(ult, -7) ? 0 : Math.round(resp * 0.6),
      mensagens: resp * 4, falharam: Math.round(ruido(i, k + 7) * 2), resolvidas: Math.round(resp * 0.8),
      resolvidas_maduras: s >= somaD(ult, -7) ? 0 : Math.round(resp * 0.8), reabertas_maduras: s >= somaD(ult, -7) ? 0 : Math.round(resp * 0.08),
      casos_abertos: encerr + 1, casos_encerrados: encerr, caso_horas_mediana: Math.round((20 + ruido(i, k + 8) * 50) * 10) / 10,
      reembolsos: Math.round(ruido(i, k + 9) * 3), reembolsos_valor: Math.round(ruido(i, k + 9) * 3) * 149.5,
      monit_avaliadas: s === ult ? 0 : 5, monit_media: s === ult ? null : Math.round((72 + ruido(i, k + 10) * 26) * 10) / 10, monit_falhas: 0,
      mkt_ml: Math.round(peso * (3 + ruido(i, k + 11) * 6)), mkt_shopee: Math.round(peso * ruido(i, k + 12) * 3),
      mkt_respondidas: 0, mkt_tmr_util_mediana: Math.round((25 + ruido(i, k + 13) * 60) * 10) / 10,
    });
  };
  const comMkt = <T extends Record<string, unknown>>(l: T) => ({ ...l, mkt_respondidas: Number(l.mkt_ml) + Number(l.mkt_shopee) });
  const pes = [{ u: U.colab, peso: 1.1, k: 1 }, { u: U.vend2, peso: 0.9, k: 20 }, { u: U.closer, peso: 0.7, k: 40 }];
  const linhas: Record<string, unknown>[] = [];
  semanas.forEach((s, i) => {
    const ls = pes.map((p) => {
      const l = base(s, i, p.u.id, p.k, p.peso);
      if (p.u === U.vend2 && s >= somaD(ult, -7)) { Object.keys(l).forEach((key) => { if (typeof (l as Record<string, unknown>)[key] === "number") (l as Record<string, unknown>)[key] = 0; }); (l as Record<string, unknown>).tmr_util_mediana = null; (l as Record<string, unknown>).monit_media = null; (l as Record<string, unknown>).caso_horas_mediana = null; (l as Record<string, unknown>).mkt_tmr_util_mediana = null; }
      return l;
    });
    linhas.push(...ls);
    const soma = (k: string) => ls.reduce((t, l) => t + Number((l as Record<string, unknown>)[k] ?? 0), 0);
    const t: Record<string, unknown> = { semana: s, chave: "*" };
    for (const k of Object.keys(ls[0])) if (typeof (ls[0] as Record<string, unknown>)[k] === "number") t[k] = soma(k);
    t.tmr_util_mediana = ls[0].tmr_util_mediana; t.tmr_util_p90 = ls[0].tmr_util_p90; t.tmr_mediana = ls[0].tmr_mediana;
    t.caso_horas_mediana = ls[0].caso_horas_mediana;
    t.mkt_tmr_util_mediana = ls[0].mkt_tmr_util_mediana;
    const mon = ls.filter((l) => l.monit_media != null);
    t.monit_media = mon.length ? Math.round((mon.reduce((x, l) => x + Number(l.monit_media), 0) / mon.length) * 10) / 10 : null;
    linhas.push(t);
  });
  return {
    gerado_em: new Date().toISOString(), hoje: hoje.toISOString().slice(0, 10), semanas,
    config: { meta_resposta_min: 15, meta_sla_pct: 90, hora_inicio: "08:00", hora_fim: "18:00" },
    numeros: [{ id: "1347087218483622", rotulo: "CarboZé SAC" }], numero: null,
    pessoas: [
      { user_id: U.gestor.id, nome: U.gestor.full_name, avatar_url: U.gestor.avatar_url, papel: "lider", ativo: true, na_equipe: true },
      { user_id: U.colab.id, nome: U.colab.full_name, avatar_url: U.colab.avatar_url, papel: "atendente", ativo: true, na_equipe: true },
      { user_id: U.vend2.id, nome: U.vend2.full_name, avatar_url: U.vend2.avatar_url, papel: "atendente", ativo: true, na_equipe: true },
      { user_id: U.closer.id, nome: U.closer.full_name, avatar_url: U.closer.avatar_url, papel: "atendente", ativo: true, na_equipe: true },
    ],
    linhas,
  };
}
Object.assign(RPC_FX, { carbo_atend_celula_painel: painelCelula });

// ── Metas por atendente (20261237) — FICTÍCIAS ──────────────────────────────
function metasPainel(a: Record<string, unknown>) {
  const p = painelCelula(a);
  const equipe = { respondidas: 45, dentro_meta_pct: 85, tmr_util_max: 20, fcr_pct: 55, sem_resposta_max: 2, casos_encerrados: 6, monit_nota: 80 };
  const metas: Record<string, unknown>[] = [];
  for (const s of p.semanas) {
    metas.push({ semana: s, chave: "*", meta: equipe, proprios: [], dias_semana: 5, dias_pessoa: 5, fator: 1 });
    for (const u of [U.colab, U.vend2, U.closer]) {
      const proprio = u === U.colab ? { respondidas: 55 } : {};
      // Ana de atestado nas duas últimas semanas: sem meta de volume.
      const fora = u === U.vend2 && s >= somaD(p.semanas[p.semanas.length - 1], -7);
      metas.push({ semana: s, chave: u.id, meta: { ...equipe, ...proprio }, proprios: Object.keys(proprio),
        dias_semana: 5, dias_pessoa: fora ? 0 : 5, fator: fora ? 0 : 1 });
    }
  }
  return { semanas: p.semanas, metas };
}
const semanaAtual = (() => { const d = new Date(hoje); d.setDate(d.getDate() - d.getDay()); return d.toISOString().slice(0, 10); })();
const META_EQUIPE = { respondidas: 45, dentro_meta_pct: 85, tmr_util_max: 20, fcr_pct: 55, sem_resposta_max: 2, casos_encerrados: 6, monit_nota: 80, vigente_desde: somaD(semanaAtual, -21) };
function metaLer(a: Record<string, unknown>) {
  const pessoa = a.p_user as string | null;
  const propria = pessoa === U.colab.id
    ? { respondidas: 55, dentro_meta_pct: null, tmr_util_max: null, fcr_pct: null, sem_resposta_max: null, casos_encerrados: null, monit_nota: null, vigente_desde: somaD(semanaAtual, -14) }
    : null;
  const hist = pessoa
    ? (propria ? [{ vigente_desde: propria.vigente_desde, valores: { respondidas: 55 }, atualizado_em: ha(60 * 24 * 14), por_nome: U.gestor.full_name }] : [])
    : [{ vigente_desde: META_EQUIPE.vigente_desde, valores: { ...META_EQUIPE, vigente_desde: undefined }, atualizado_em: ha(60 * 24 * 21), por_nome: U.gestor.full_name }];
  return { semana_atual: semanaAtual, proxima_semana: somaD(semanaAtual, 7), equipe: META_EQUIPE, equipe_proxima: META_EQUIPE,
    propria, propria_proxima: propria, historico: hist };
}
Object.assign(RPC_FX, {
  carbo_atend_metas_painel: metasPainel,
  carbo_atend_meta_ler: metaLer,
  carbo_atend_meta_definir: { ok: true },
});

// Notas baixas do CSAT (Etapa 9.2, 20261243). Clientes fictícios.
const agoraMenos = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const notasBaixas = [
  { id: "nb-1", numero_id: "SAC", wa_id: "5584900000101", nota: 1, respondido_em: agoraMenos(2), resolvido_em: agoraMenos(3),
    atendente: "u-marina", atendente_nome: "Marina Alves", cliente: "Ana Souza", numero: "CarboZé SAC",
    situacao: "a_tratar", desfecho: null, obs: null, responsavel: null, responsavel_nome: null, atualizado_em: null },
  { id: "nb-2", numero_id: "SAC", wa_id: "5584900000102", nota: 2, respondido_em: agoraMenos(20), resolvido_em: agoraMenos(22),
    atendente: "u-rafael", atendente_nome: "Rafael Costa", cliente: "Bruno Lima", numero: "CarboZé SAC",
    situacao: "em_contato", desfecho: null, obs: "Liguei, pediu retorno amanhã", responsavel: "u-gestor", responsavel_nome: "Gestor da célula", atualizado_em: agoraMenos(5),
    historico: [{ em: agoraMenos(5), por_nome: "Gestor da célula", acao: "em_contato", desfecho: null, obs: "Liguei, pediu retorno amanhã" }] },
  { id: "nb-3", numero_id: "SAC", wa_id: "5584900000103", nota: 1, respondido_em: agoraMenos(70), resolvido_em: agoraMenos(72),
    atendente: "u-marina", atendente_nome: "Marina Alves", cliente: "Carla Mendes", numero: "CarboZé SAC",
    situacao: "encerrado", desfecho: "recuperado", obs: "Reenviamos o produto", responsavel: "u-gestor", responsavel_nome: "Gestor da célula", atualizado_em: agoraMenos(30) },
];
Object.assign(RPC_FX, {
  carbo_atend_csat_detratores: (a: { p_status?: string; p_id?: string }) => {
    const todos = notasBaixas;
    const itens = a?.p_id ? todos.filter((n) => n.id === a.p_id)
      : a?.p_status === "encerrados" ? todos.filter((n) => n.situacao === "encerrado")
      : a?.p_status === "a_tratar" ? todos.filter((n) => n.situacao === "a_tratar")
      : a?.p_status === "todos" ? todos
      : todos.filter((n) => n.situacao !== "encerrado");
    return { limite: 2, total: itens.length, pagina: 1, por_pagina: 30,
      contagens: { a_tratar: 1, em_contato: 1, encerrados: 1 }, itens };
  },
  carbo_atend_csat_tratar: { ok: true, situacao: "em_contato" },
});

// Motivo e desfecho (Etapa 9.3, 20261244). Nomes fictícios.
const itensMotivos = [
  ["motivo", "Onde está meu pedido"], ["motivo", "Problema com o produto"], ["motivo", "Dúvida sobre o produto ou o uso"],
  ["motivo", "Quer comprar / orçamento"], ["motivo", "Troca, devolução ou reembolso"], ["motivo", "Cancelamento"],
  ["motivo", "Pagamento ou nota fiscal"], ["motivo", "Elogio"], ["motivo", "Outro"],
  ["desfecho", "Resolvido no atendimento"], ["desfecho", "Virou caso no pós-venda"], ["desfecho", "Encaminhado a outra área"],
  ["desfecho", "Venda encaminhada"], ["desfecho", "Cliente não respondeu"], ["desfecho", "Sem solução"],
].map(([tipo, rotulo], i) => ({ id: i + 1, tipo, rotulo, ordem: (i + 1) * 10, ativo: rotulo !== "Sem solução", usado: i < 6 }));
Object.assign(RPC_FX, {
  carbo_atend_tab_resumo: {
    config: { ativo: true, obrigatoria: false },
    resolvidas: 142, classificadas: 118, tabuladas_total: 118,
    motivos: [
      { id: 1, rotulo: "Onde está meu pedido", total: 54, desfechos: [{ id: 10, rotulo: "Resolvido no atendimento", total: 47 }, { id: 12, rotulo: "Encaminhado a outra área", total: 7 }] },
      { id: 3, rotulo: "Dúvida sobre o produto ou o uso", total: 27, desfechos: [{ id: 10, rotulo: "Resolvido no atendimento", total: 25 }, { id: 13, rotulo: "Venda encaminhada", total: 2 }] },
      { id: 2, rotulo: "Problema com o produto", total: 18, desfechos: [{ id: 11, rotulo: "Virou caso no pós-venda", total: 14 }, { id: 10, rotulo: "Resolvido no atendimento", total: 4 }] },
      { id: 4, rotulo: "Quer comprar / orçamento", total: 11, desfechos: [{ id: 13, rotulo: "Venda encaminhada", total: 9 }, { id: 14, rotulo: "Cliente não respondeu", total: 2 }] },
      { id: 5, rotulo: "Troca, devolução ou reembolso", total: 8, desfechos: [{ id: 11, rotulo: "Virou caso no pós-venda", total: 8 }] },
    ],
    desfechos: [
      { id: 10, rotulo: "Resolvido no atendimento", total: 76 }, { id: 11, rotulo: "Virou caso no pós-venda", total: 22 },
      { id: 13, rotulo: "Venda encaminhada", total: 11 }, { id: 12, rotulo: "Encaminhado a outra área", total: 7 },
      { id: 14, rotulo: "Cliente não respondeu", total: 2 },
    ],
    por_atendente: [
      { id: "u-marina", nome: "Marina Alves", resolvidas: 81, classificadas: 77 },
      { id: "u-rafael", nome: "Rafael Costa", resolvidas: 61, classificadas: 41 },
    ],
    itens: itensMotivos,
  },
  carbo_atend_tab_config_definir: { ok: true },
  carbo_atend_tab_item_salvar: { ok: true, id: 99 },
});

// Resumo semanal (Etapa 9.4, 20261245).
Object.assign(RPC_FX, {
  carbo_atend_resumo_previa: {
    config: { ativo: true },
    destinatarios: ["Bruno Lima", "Carla Mendes"],
    previa: {
      semana: "2026-11-22", titulo: "Resumo da semana · 22/11 a 28/11",
      texto: "412 respondidas (+6%) · dentro da meta 87% (meta 90%) · resposta em 12 min · 3 sem resposta · CSAT 4,6 (38 notas) · 2 notas baixas a tratar · 1 escalado aberto · mais tratado: Onde está meu pedido",
    },
    enviados: [
      { semana: "2026-11-15", titulo: "Resumo da semana · 15/11 a 21/11", enviado_em: "2026-11-23T11:37:04Z", destinatarios: 2,
        texto: "389 respondidas (−3%) · dentro da meta 91% (meta 90%) · resposta em 9 min · CSAT 4,7 (31 notas) · 1 nota baixa a tratar" },
    ],
  },
});

// Feedback 1:1 (Etapa 9.5, 20261246).
const FB_SEMANAS = [
  { semana: "2026-11-01", respondidas: 118, dentro_meta: 104, tmr_util_mediana: 9, fechadas_sem_resposta: 0, casos_encerrados: 6, monit_media: 91 },
  { semana: "2026-11-08", respondidas: 131, dentro_meta: 112, tmr_util_mediana: 11, fechadas_sem_resposta: 1, casos_encerrados: 8, monit_media: 88 },
  { semana: "2026-11-15", respondidas: 124, dentro_meta: 101, tmr_util_mediana: 14, fechadas_sem_resposta: 2, casos_encerrados: 5, monit_media: 84 },
  { semana: "2026-11-22", respondidas: 140, dentro_meta: 126, tmr_util_mediana: 8, fechadas_sem_resposta: 0, casos_encerrados: 9, monit_media: 93 },
];
const FB_NUMEROS = { ate: "2026-11-28", semanas: FB_SEMANAS, csat_notas: 37, csat_media: 4.6 };
Object.assign(RPC_FX, {
  carbo_atend_fb_lista: [
    { user_id: "u-ana", nome: "Ana Souza", avatar_url: null, papel: "atendente", ativo: true, ultimo_em: "2026-11-17", proximo_em: "2026-12-01", total: 3, sem_ciencia: 1, acoes_abertas: 2 },
    { user_id: "u-bruno", nome: "Bruno Lima", avatar_url: null, papel: "atendente", ativo: true, ultimo_em: "2026-11-03", proximo_em: "2026-11-24", total: 2, sem_ciencia: 0, acoes_abertas: 1 },
    { user_id: "u-marina", nome: "Marina Alves", avatar_url: null, papel: "atendente", ativo: true, ultimo_em: null, proximo_em: null, total: 0, sem_ciencia: 0, acoes_abertas: 0 },
    { user_id: "u-carla", nome: "Carla Mendes", avatar_url: null, papel: "lider", ativo: true, ultimo_em: "2026-11-10", proximo_em: "2026-12-08", total: 1, sem_ciencia: 0, acoes_abertas: 0 },
  ],
  carbo_atend_fb_pessoa: {
    pessoa: { user_id: "u-ana", nome: "Ana Souza", avatar_url: null, papel: "atendente", ativo: true },
    contexto: FB_NUMEROS,
    feedbacks: [
      { id: "fb-2", user_id: "u-ana", data: "2026-11-17", pontos_fortes: "Clientes elogiaram a paciência nas trocas de produto.",
        a_melhorar: "Tempo de resposta subiu na semana de 15/11; usar as respostas rápidas do pós-venda.",
        nota_privada: "Conversar sobre a escala de sábado.", proximo_em: "2026-12-01", numeros: FB_NUMEROS,
        criado_por_nome: "Carla Mendes", criado_em: "2026-11-17T15:10:00Z", editado_em: null,
        ciente_em: null, comentario_atendente: null,
        acoes: [
          { id: "a-1", texto: "Usar as respostas rápidas nos casos de avaria", prazo: "2026-11-24", feita_em: null, feita_por_nome: null },
          { id: "a-2", texto: "Revisar os 3 casos abertos há mais de 7 dias", prazo: "2026-12-05", feita_em: null, feita_por_nome: null },
        ] },
      { id: "fb-1", user_id: "u-ana", data: "2026-11-03", pontos_fortes: "Primeira semana com a fila do Mercado Livre sem atraso.",
        a_melhorar: null, nota_privada: null, proximo_em: "2026-11-17", numeros: FB_NUMEROS,
        criado_por_nome: "Carla Mendes", criado_em: "2026-11-03T14:00:00Z", editado_em: null,
        ciente_em: "2026-11-03T18:22:00Z", comentario_atendente: "Combinado, obrigada!",
        acoes: [{ id: "a-0", texto: "Estudar o fluxo de arrependimento", prazo: "2026-11-10", feita_em: "2026-11-08T12:00:00Z", feita_por_nome: "Ana Souza" }] },
    ],
  },
});

// Dimensionamento da célula (Etapa 9.6): a grade dia × hora com números FICTÍCIOS.
(() => {
  // chegadas por hora num dia útil (WhatsApp, marketplace)
  const perfil: Record<number, [number, number]> = {
    7: [2, 0], 8: [9, 1], 9: [16, 2], 10: [22, 3], 11: [19, 2], 12: [11, 1], 13: [14, 2],
    14: [18, 2], 15: [17, 2], 16: [13, 1], 17: [9, 1], 18: [6, 1], 19: [5, 0], 20: [4, 0], 21: [3, 0],
  };
  const escala = (dia: number, hora: number) => {
    let p = 0;
    if (dia <= 5 && hora >= 8 && hora < 17) p += 1;             // Júlia
    if (dia >= 2 && dia <= 6 && hora >= 13 && hora < 19) p += 1; // Caio
    return p;
  };
  const grade = [];
  let w = 0, mk = 0, precisaTot = 0, escTot = 0, desc = 0, descH = 0, ocio = 0;
  let pico = { dia: 1, hora: 10, precisa: 0, carga_min: 0 };
  for (let dia = 1; dia <= 7; dia++) for (let hora = 0; hora < 24; hora++) {
    const f = dia <= 5 ? 1 : dia === 6 ? 0.45 : 0.25;
    const [pw, pm] = perfil[hora] ?? [0, 0];
    const whats = Math.round(pw * f * (dia === 1 ? 1.3 : 1) * 10) / 10;
    const mkt = Math.round(pm * f * 10) / 10;
    const carga = Math.round((whats * 4 + mkt * 5) * 10) / 10;
    const precisa = Math.max(0, Math.ceil(carga / 60 / 0.75 - 0.25));
    const esc = escala(dia, hora);
    const no = dia <= 5 && hora >= 8 && hora < 18;
    const falta = Math.max(0, precisa - esc);
    w += whats; mk += mkt; precisaTot += precisa; escTot += esc;
    if (falta > 0) { desc++; if (no) descH++; }
    if (precisa === 0 && esc >= 1) ocio++;
    if (precisa > pico.precisa || (precisa === pico.precisa && carga > pico.carga_min)) pico = { dia, hora, precisa, carga_min: carga };
    grade.push({ dia, hora, whats, mkt, carga_min: carga, precisa, escalados: esc, falta, no_horario: no });
  }
  Object.assign(RPC_FX, {
    carbo_atend_dimensionamento: {
      de: dia(-28), ate: dia(-1), semanas: 4,
      parametros: { min_por_rodada: 4, min_por_item_mkt: 5, ocupacao_pct: 75, semanas: 4 },
      horario: { hora_inicio: "08:00", hora_fim: "18:00", dias: [1, 2, 3, 4, 5] },
      grade,
      totais: {
        chegadas_semana_whats: Math.round(w), chegadas_semana_mkt: Math.round(mk),
        horas_pessoa_precisa: precisaTot, horas_pessoa_escala: escTot,
        horas_descobertas: desc, horas_descobertas_no_horario: descH, horas_ociosas: ocio,
        maximo_simultaneo: pico.precisa, pico,
      },
      pessoas: [
        { user_id: JULIA.id, nome: JULIA.full_name, dias: [1, 2, 3, 4, 5], hora_inicio: "08:00", hora_fim: "17:00", sem_escala: false },
        { user_id: CAIO.id, nome: CAIO.full_name, dias: [2, 3, 4, 5, 6], hora_inicio: "13:00", hora_fim: "19:00", sem_escala: false },
        { user_id: "u-nova", nome: "Lara Nogueira", dias: null, hora_inicio: null, hora_fim: null, sem_escala: true },
      ],
    },
  });
})();
