// ─────────────────────────────────────────────────────────────────────────────
// Motivo e desfecho dos atendimentos (migração 20261244, Etapa 9.3 de
// docs/atendimento-celula/PLANO.md): o relatório, a lista e o interruptor.
// ⚠️ Funções jsonb; erro SOBE (nunca vira tela vazia).
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface ContaRotulo { id: number; rotulo: string; total: number }
export interface MotivoResumo extends ContaRotulo { desfechos: ContaRotulo[] | null }
export interface ItemLista { id: number; tipo: "motivo" | "desfecho"; rotulo: string; ordem: number; ativo: boolean; usado: boolean }
export interface ResumoMotivos {
  config: { ativo: boolean; obrigatoria: boolean };
  resolvidas: number;
  classificadas: number;
  tabuladas_total: number;
  motivos: MotivoResumo[];
  desfechos: ContaRotulo[];
  por_atendente: { id: string; nome: string | null; resolvidas: number; classificadas: number }[];
  itens: ItemLista[];
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

const CHAVE = ["motivos-atendimento"] as const;

export function useResumoMotivos(de: string, ate: string, pessoa: string | null) {
  return useQuery({
    queryKey: [...CHAVE, de, ate, pessoa],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_atend_tab_resumo", { p_de: de, p_ate: ate, p_pessoa: pessoa });
      if (error) throw new Error(error.message);
      return data as ResumoMotivos;
    },
    placeholderData: keepPreviousData,
  });
}

function useMutacao<T>(fn: (a: T) => Promise<void>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries({ queryKey: CHAVE }) });
}

export function useDefinirConfigMotivos() {
  return useMutacao(async (a: { ativo?: boolean; obrigatoria?: boolean }) => {
    const { error } = await rpc("carbo_atend_tab_config_definir", { p_ativo: a.ativo ?? null, p_obrigatoria: a.obrigatoria ?? null });
    if (error) throw new Error(error.message);
  });
}

export function useSalvarItemMotivo() {
  return useMutacao(async (a: { id: number | null; tipo: "motivo" | "desfecho"; rotulo: string; ativo?: boolean }) => {
    const { error } = await rpc("carbo_atend_tab_item_salvar", {
      p_id: a.id, p_tipo: a.tipo, p_rotulo: a.rotulo, p_ordem: null, p_ativo: a.ativo ?? null,
    });
    if (error) throw new Error(error.message);
  });
}
