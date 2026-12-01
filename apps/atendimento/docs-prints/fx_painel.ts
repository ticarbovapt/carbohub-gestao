// Fixtures da área "painel" (ver areas.ts): a tela /painel (Painel do atendimento).
// O payload veio do banco de TESTE (dados gerados), com os nomes das pessoas
// trocados pelos FICTÍCIOS de pessoas.ts. Os horários andam com o relógio:
// tudo é deslocado para "agora", senão a fila diria que esperam há dias.
import dados from "./fx_painel_dados.json";
import pessoa from "./fx_painel_pessoa.json";
import { csatResumo } from "./fx_csat";

const ISO = /^\d{4}-\d{2}-\d{2}T/;
const desloca = <T,>(v: T, ms: number): T => {
  if (typeof v === "string") return (ISO.test(v) ? new Date(new Date(v).getTime() + ms).toISOString() : v) as T;
  if (Array.isArray(v)) return v.map((x) => desloca(x, ms)) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, desloca(x, ms)])) as T;
  return v;
};
const delta = () => Date.now() - new Date((dados as { gerado_em: string }).gerado_em).getTime();
const VAZIO = { respondidas: [], fechadas_sem_resposta: [], reabertas: [], por_hora: [] };
// O detalhe gerado é o da primeira pessoa; as outras abrem sem lista.
const PRIMEIRA = (dados as { atendentes: { chave: string }[] }).atendentes[0]?.chave;

type Dados = { numeros: { id: string; funcao: string }[]; atendentes: { chave: string; nome: string | null }[] };
// A tela da célula (20261227): só os números de atendimento, e a equipe para o gestor escolher.
const celula = (a: { p_pessoa?: string | null }) => {
  const d = desloca(dados, delta()) as unknown as Dados & Record<string, unknown>;
  const equipe = d.atendentes.slice(0, 3).map((x) => ({ id: x.chave, nome: x.nome }));
  return {
    ...d, modo: "celula", gestor: true, pessoa: a?.p_pessoa ?? null, equipe,
    numeros: d.numeros.filter((n) => n.funcao !== "servico"),
    atendentes: a?.p_pessoa ? d.atendentes.filter((x) => x.chave === a.p_pessoa) : d.atendentes.slice(0, 3),
  };
};

export const RPC_FX: Record<string, unknown> = {
  carbo_atendimento_painel: () => desloca(dados, delta()),
  carbo_atendimento_painel_celula: celula,
  carbo_atend_csat_resumo: csatResumo,
  carbo_atendimento_pessoa: (a: { p_pessoa?: string }) => desloca(a.p_pessoa === PRIMEIRA ? pessoa : VAZIO, delta()),
  carbo_atendimento_config_definir: null,
};
