// ─────────────────────────────────────────────────────────────────────────────
// Metas da célula de atendimento (migração 20261237, docs/atendimento-celula/PLANO.md).
// ⚠️ Funções jsonb; erro SOBE (nunca vira tela vazia).
// ─────────────────────────────────────────────────────────────────────────────
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { MetaSemana, ValoresMeta } from "@/lib/metaAtendente";

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

async function chamar<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export interface MetasPainel { semanas: string[]; metas: MetaSemana[] }
export type LinhaMeta = ValoresMeta & { vigente_desde?: string };
export interface MetaLida {
  semana_atual: string; proxima_semana: string;
  equipe: LinhaMeta | null; equipe_proxima: LinhaMeta | null;
  propria: LinhaMeta | null; propria_proxima: LinhaMeta | null;
  historico: { vigente_desde: string; valores: ValoresMeta; atualizado_em: string; por_nome: string | null }[];
}

/** As metas de cada semana do painel. Falha não derruba o painel: a tela segue sem as metas. */
export function useMetasPainel(semanas: number) {
  return useQuery({
    queryKey: ["atend-metas-painel", semanas],
    queryFn: () => chamar<MetasPainel>("carbo_atend_metas_painel", { p_ate: null, p_semanas: semanas }),
    placeholderData: keepPreviousData,
    refetchInterval: 5 * 60_000,
  });
}

export function useMetaLida(userId: string | null, ativo = true) {
  return useQuery({
    queryKey: ["atend-meta", userId ?? "equipe"],
    queryFn: () => chamar<MetaLida>("carbo_atend_meta_ler", { p_user: userId }),
    enabled: ativo,
  });
}

export function useDefinirMeta() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { userId: string | null; desde: string; valores: ValoresMeta }) =>
      chamar<{ ok: boolean; vigente_desde: string }>("carbo_atend_meta_definir", {
        p_user: v.userId, p_vigente_desde: v.desde, p_valores: v.valores,
      }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["atend-meta"] });
      qc.invalidateQueries({ queryKey: ["atend-metas-painel"] });
    },
  });
}
