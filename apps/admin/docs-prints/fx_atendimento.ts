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
  L("mo5", U.colab, "conversa", "Gustavo Rocha", em(1, 14), "avaliada", { nota: 78.6 }),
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
    conteudo: { mensagens: MSGS },
  };
}
Object.assign(RPC_FX, {
  carbo_atend_monit_painel: painelMonit,
  carbo_atend_monit_item: itemMonit,
  carbo_atend_monit_criterios_lista: () => ({ config: { por_semana: 5, sorteio_automatico: true }, criterios: CRITERIOS }),
});
