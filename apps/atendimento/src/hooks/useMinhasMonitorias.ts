// ─────────────────────────────────────────────────────────────────────────────
// "Minhas monitorias": as avaliações de qualidade do PRÓPRIO atendente (só as
// já avaliadas) e a ciência. Plano: docs/atendimento-celula/PLANO.md (Etapa 3).
// ⚠️ Lê por função (migração 20261217); erro SOBE. A avaliação é do Admin.
// ─────────────────────────────────────────────────────────────────────────────
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface MinhaMonitoria {
  id: string; semana: string; item_tipo: "conversa" | "caso"; cliente: string | null; encerrado_em: string;
  nota: number | null; falha_critica: boolean; avaliada_em: string; ciente_em: string | null; avaliador_nome: string | null;
  /** A última contestação (20261240): aberta | mantida | revisada | nulo. */
  contestacao?: "aberta" | "mantida" | "revisada" | null;
}
export interface Contestacao {
  id: string; motivo: string; nota_antes: number | null; aberta_em: string;
  desfecho: "mantida" | "revisada" | null; resposta: string | null; nota_depois: number | null;
  respondida_em: string | null; respondida_por_nome: string | null;
}
export interface MinhasMonitorias {
  a_dar_ciencia: number; media_4_semanas: number | null; total: number;
  pagina: number; por_pagina: number; linhas: MinhaMonitoria[];
}
export interface CriterioAvaliado {
  criterio_id: string; titulo: string; peso: number; critico: boolean; resposta: "sim" | "nao" | "na"; obs: string | null;
}
export interface MensagemMonitoria {
  wamid: string; direcao: "entrada" | "saida"; tipo: string; texto: string | null;
  ocorrido_em: string; enviado_por_nome: string | null; etapa: string | null;
}
export interface HistCaso {
  acao: string; tipo: string | null; passo: string | null; opcao: string | null; proximo: string | null;
  desfecho: string | null; nota: string | null; campos: Record<string, unknown> | null; em: string; por_nome: string | null;
}
export interface MonitoriaDetalhe {
  id: string; item_tipo: "conversa" | "caso"; numero_id: string | null; wa_id: string | null; numero_rotulo: string | null;
  cliente: string | null; encerrado_em: string; nota: number | null; falha_critica: boolean; comentario: string | null;
  avaliador_nome: string | null; avaliada_em: string | null; editada_em?: string | null;
  ciente_em: string | null; resposta_atendente: string | null;
  /** Ausente = banco antes da 20261240. */
  contestacoes?: Contestacao[];
  criterios: CriterioAvaliado[];
  conteudo: {
    mensagens?: MensagemMonitoria[];
    caso?: { id: string; bling_id: number; tipo: string; passo: string; desfecho: string | null; valor: number | null;
             aberto_em: string; encerrado_em: string | null; pedido_loja: string | null } | null;
    historico?: HistCaso[];
  } | null;
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);
async function chamar<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function useMinhasMonitorias(pagina: number) {
  return useQuery({
    queryKey: ["minhas-monitorias", pagina],
    queryFn: () => chamar<MinhasMonitorias>("carbo_atend_minhas_monitorias", { p_pagina: pagina, p_por_pagina: 30 }),
    placeholderData: keepPreviousData,
  });
}

export function useMonitoriaDetalhe(id: string | null) {
  return useQuery({
    queryKey: ["minhas-monitorias", "item", id],
    queryFn: () => chamar<MonitoriaDetalhe>("carbo_atend_monit_item", { p_id: id }),
    enabled: !!id,
  });
}

export function useDarCiencia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { id: string; resposta: string }) =>
      chamar<{ ok: boolean }>("carbo_atend_monit_ciente", { p_id: a.id, p_resposta: a.resposta || null }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["minhas-monitorias"] }),
  });
}

export function useContestar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { id: string; motivo: string }) =>
      chamar<{ ok: boolean }>("carbo_atend_monit_contestar", { p_id: a.id, p_motivo: a.motivo }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["minhas-monitorias"] }),
  });
}

/** Dá para contestar: sem contestação aberta e nenhuma respondida depois da última avaliação. */
export function podeContestar(it: Pick<MonitoriaDetalhe, "contestacoes" | "avaliada_em" | "editada_em">): boolean {
  if (!it.contestacoes) return false;
  const ultima = it.contestacoes[it.contestacoes.length - 1];
  if (!ultima) return true;
  if (!ultima.respondida_em) return false;
  const versao = it.editada_em ?? it.avaliada_em;
  return !!versao && new Date(ultima.respondida_em).getTime() < new Date(versao).getTime();
}
