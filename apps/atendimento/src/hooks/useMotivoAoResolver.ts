// ─────────────────────────────────────────────────────────────────────────────
// Motivo e desfecho ao resolver (migração 20261244, Etapa 9.3 de
// docs/atendimento-celula/PLANO.md). A lista e o interruptor são do Admin; aqui
// só se lê e se classifica.
// ⚠️ Desligado (ou sem a função no banco) = o "Resolver" segue como sempre.
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface ItemTab { id: number; rotulo: string }
export interface OpcoesTab { ativo: boolean; obrigatoria: boolean; motivos: ItemTab[]; desfechos: ItemTab[] }
export interface Tabulacao {
  motivo_id: number; motivo: string; desfecho_id: number; desfecho: string;
  obs: string | null; por_nome: string | null; em: string;
}

const rpc = (nome: string, args: Record<string, unknown> = {}) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>)(nome, args);

const DESLIGADO: OpcoesTab = { ativo: false, obrigatoria: false, motivos: [], desfechos: [] };

/** O interruptor e a lista. Falhou (front antes do SQL) ⇒ desligado: o Resolver não muda. */
export function useOpcoesTabulacao() {
  return useQuery({
    queryKey: ["tabulacao", "opcoes"],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_atend_tab_opcoes");
      if (error) {
        console.warn("[tabulação] opções indisponíveis:", error.message);
        return DESLIGADO;
      }
      return (data as OpcoesTab) ?? DESLIGADO;
    },
    staleTime: 5 * 60_000,
  });
}

/** A classificação da resolução ATUAL desta conversa (null = sem classificar). */
export function useTabulacaoDaConversa(numeroId: string | null | undefined, waId: string, ligado: boolean) {
  return useQuery({
    queryKey: ["tabulacao", "conversa", numeroId, waId],
    enabled: ligado && !!numeroId,
    queryFn: async () => {
      const { data, error } = await rpc("carbo_wa_tabulacoes_da_caixa", { p_numero_id: numeroId, p_wa_ids: [waId] });
      if (error) throw new Error(error.message);
      return ((data as Record<string, Tabulacao>) ?? {})[waId] ?? null;
    },
  });
}

export interface PedidoTab { numero_id: string | null; wa_id: string; motivo: number; desfecho: number; obs: string }

/** Resolve E classifica numa transação. Recusa do banco (mensagem nova) vira erro. */
export function useResolverComMotivo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: PedidoTab & { visto_ate: string | null }) => {
      const { data, error } = await rpc("carbo_wa_resolver_tabulado", {
        p_numero_id: p.numero_id, p_wa_id: p.wa_id, p_visto_ate: p.visto_ate,
        p_motivo: p.motivo, p_desfecho: p.desfecho, p_obs: p.obs.trim() || null,
      });
      if (error) throw new Error(error.message);
      const r = data as { ok?: boolean; motivo?: string } | null;
      if (r?.ok === false) {
        throw new Error(r.motivo === "mensagem_nova"
          ? "Chegou mensagem nova do cliente — confira antes de marcar."
          : "Não foi possível resolver.");
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["wa-conversas"] });
      qc.invalidateQueries({ queryKey: ["tabulacao", "conversa"] });
    },
  });
}

/** Classifica (ou corrige) a resolução atual de uma conversa já resolvida. */
export function useClassificar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: PedidoTab) => {
      const { error } = await rpc("carbo_wa_tabular", {
        p_numero_id: p.numero_id, p_wa_id: p.wa_id, p_motivo: p.motivo, p_desfecho: p.desfecho,
        p_obs: p.obs.trim() || null,
      });
      if (error) throw new Error(error.message);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["tabulacao", "conversa"] }),
  });
}
