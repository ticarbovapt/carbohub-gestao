// ─────────────────────────────────────────────────────────────────────────────
// Monitoria da célula de atendimento (Admin). Plano: docs/atendimento-celula/PLANO.md
// (Etapa 3). Tudo por função do banco (migração 20261217): lista paginada e
// contada no banco; erro SOBE.
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { RespostaCriterio } from "@/lib/monitoriaNota";

export type StatusMonitoria = "pendente" | "avaliada" | "descartada";

export interface PessoaMonitoria {
  user_id: string; nome: string; avatar_url: string | null; ativo: boolean;
  sorteadas: number; avaliadas: number; descartadas: number; cientes: number;
  media: number | null; disponiveis: number;
}
export interface LinhaMonitoria {
  id: string; user_id: string; nome: string; item_tipo: "conversa" | "caso"; cliente: string | null;
  encerrado_em: string; status: StatusMonitoria; nota: number | null; falha_critica: boolean;
  ciente_em: string | null; tem_resposta: boolean; sorteada_por: string | null;
  /** Como entrou (20261229): nulo = sorteio; resolvida | em_atendimento | csat:<nota> = pedida. */
  pedido?: string | null;
  /** A última contestação (20261240): aberta | mantida | revisada | nulo. */
  contestacao?: "aberta" | "mantida" | "revisada" | null;
}
export interface PainelMonitoria {
  semana: string; semana_fim: string; hoje: string;
  config: { por_semana: number; sorteio_automatico: boolean };
  pessoas: PessoaMonitoria[];
  contagens: Record<StatusMonitoria | "todas", number>;
  total: number; pagina: number; por_pagina: number; linhas: LinhaMonitoria[];
}

export interface Criterio {
  criterio_id: string; titulo: string; descricao?: string | null; peso: number; critico: boolean;
  resposta?: RespostaCriterio; obs?: string | null;
}
export interface MensagemMonitoria {
  wamid: string; direcao: "entrada" | "saida"; tipo: string; texto: string | null;
  ocorrido_em: string; enviado_por_nome: string | null; etapa: string | null;
}
export interface HistCaso {
  acao: string; tipo: string | null; passo: string | null; opcao: string | null; proximo: string | null;
  desfecho: string | null; nota: string | null; campos: Record<string, unknown> | null; em: string; por_nome: string | null;
}
export interface ItemMonitoria {
  id: string; semana: string; user_id: string; nome: string | null; item_tipo: "conversa" | "caso";
  numero_id: string | null; wa_id: string | null; caso_id: string | null; numero_rotulo: string | null;
  cliente: string | null; encerrado_em: string; janela_de: string | null; status: StatusMonitoria;
  nota: number | null; falha_critica: boolean; comentario: string | null; avaliador_nome: string | null;
  avaliada_em: string | null; editada_em: string | null; descarte_motivo: string | null;
  ciente_em: string | null; resposta_atendente: string | null;
  pedido?: string | null;
  /** Ausente = banco antes da 20261240. */
  contestacoes?: Contestacao[];
  criterios: Criterio[];
  conteudo: {
    mensagens?: MensagemMonitoria[];
    caso?: { id: string; bling_id: number; tipo: string; passo: string; desfecho: string | null; valor: number | null;
             aberto_em: string; encerrado_em: string | null; pedido_loja: string | null } | null;
    historico?: HistCaso[];
  } | null;
}
export interface Contestacao {
  id: string; motivo: string; nota_antes: number | null; aberta_em: string;
  desfecho: "mantida" | "revisada" | null; resposta: string | null; nota_depois: number | null;
  respondida_em: string | null; respondida_por_nome: string | null;
}
export interface LinhaContestacao {
  id: string; monitoria_id: string; user_id: string; nome: string; semana: string; item_tipo: "conversa" | "caso";
  cliente: string | null; motivo: string; nota_antes: number | null; nota_atual: number | null; falha_critica: boolean;
  aberta_em: string; desfecho: "mantida" | "revisada" | null; respondida_em: string | null; respondida_por_nome: string | null;
}
export interface ListaContestacoes {
  contagens: { abertas: number; respondidas: number; todas: number };
  total: number; pagina: number; por_pagina: number; linhas: LinhaContestacao[];
}
export interface CriterioCadastro {
  id: string; titulo: string; descricao: string | null; peso: number; critico: boolean; ordem: number; ativo: boolean;
}

const CHAVE = ["atend-monitoria"] as const;

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);
async function chamar<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function usePainelMonitoria(f: { semana: string; pessoa: string; status: string; pagina: number; porPagina: number }) {
  return useQuery({
    queryKey: [...CHAVE, "painel", f],
    queryFn: () => chamar<PainelMonitoria>("carbo_atend_monit_painel", {
      p_semana: f.semana || null, p_pessoa: f.pessoa || null, p_status: f.status || null,
      p_pagina: f.pagina, p_por_pagina: f.porPagina,
    }),
    placeholderData: keepPreviousData,
  });
}

export function useItemMonitoria(id: string | null) {
  return useQuery({
    queryKey: [...CHAVE, "item", id],
    queryFn: () => chamar<ItemMonitoria>("carbo_atend_monit_item", { p_id: id }),
    enabled: !!id,
  });
}

export function useContestacoes(status: "abertas" | "respondidas" | "todas", pagina: number) {
  return useQuery({
    queryKey: [...CHAVE, "contestacoes", status, pagina],
    queryFn: () => chamar<ListaContestacoes>("carbo_atend_monit_contestacoes", { p_status: status, p_pagina: pagina, p_por_pagina: 50 }),
    placeholderData: keepPreviousData,
  });
}

export function useCriterios(ativo: boolean) {
  return useQuery({
    queryKey: [...CHAVE, "criterios"],
    queryFn: () => chamar<{ config: { por_semana: number; sorteio_automatico: boolean }; criterios: CriterioCadastro[] }>(
      "carbo_atend_monit_criterios_lista", {}),
    enabled: ativo,
  });
}

function useAcao<A, R = { ok: boolean }>(nome: string, montar: (a: A) => Record<string, unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: A) => chamar<R>(nome, montar(a)),
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

export const useSortear = () =>
  useAcao<{ semana: string }, { sorteadas: number }>("carbo_atend_monit_sortear", (a) => ({ p_semana: a.semana }));

/** Uma linha do pedido: o tipo, a nota (só no CSAT) e quantas POR ATENDENTE. */
export interface RegraPedido { tipo: "resolvidas" | "em_atendimento" | "csat"; nota?: number; quantidade: number }
export const usePedirMonitorias = () =>
  useAcao<{ semana: string; regras: RegraPedido[]; atendentes: string[] },
    { sorteadas: number; detalhe: { nome: string | null; tipo: string; nota: number | null; pedidas: number; sorteadas: number }[] }>(
    "carbo_atend_monit_pedir", (a) => ({ p_semana: a.semana, p_regras: a.regras, p_atendentes: a.atendentes.length ? a.atendentes : null }));

export const useAvaliar = () =>
  useAcao<{ id: string; respostas: { criterio_id: string; resposta: RespostaCriterio; obs?: string | null }[]; comentario: string },
    { nota: number; falha_critica: boolean }>(
    "carbo_atend_monit_avaliar", (a) => ({ p_id: a.id, p_respostas: a.respostas, p_comentario: a.comentario || null }));

export const useDescartar = () =>
  useAcao<{ id: string; motivo: string }, { nova: number }>("carbo_atend_monit_descartar", (a) => ({ p_id: a.id, p_motivo: a.motivo }));

export const useSalvarCriterio = () =>
  useAcao<{ id: string | null; titulo: string; descricao: string; peso: number; critico: boolean; ativo: boolean }>(
    "carbo_atend_monit_criterio_salvar",
    (a) => ({ p_id: a.id, p_titulo: a.titulo, p_descricao: a.descricao || null, p_peso: a.peso, p_critico: a.critico, p_ativo: a.ativo }));

export const useOrdenarCriterios = () =>
  useAcao<{ ids: string[] }>("carbo_atend_monit_criterio_ordem", (a) => ({ p_ids: a.ids }));

export const useSalvarConfigMonitoria = () =>
  useAcao<{ porSemana: number; automatico: boolean }>("carbo_atend_monit_config_salvar",
    (a) => ({ p_por_semana: a.porSemana, p_sorteio_automatico: a.automatico }));

export const useResponderContestacao = () =>
  useAcao<{ id: string; desfecho: "mantida" | "revisada"; resposta: string }, { desfecho: string; nota: number }>(
    "carbo_atend_monit_contestacao_responder", (a) => ({ p_id: a.id, p_desfecho: a.desfecho, p_resposta: a.resposta || null }));
