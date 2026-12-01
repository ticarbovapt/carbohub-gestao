// ─────────────────────────────────────────────────────────────────────────────
// "Minha fila": o que está COMIGO agora (conversas do SAC, casos abertos e o
// marketplace (ML, Shopee) que espera resposta) e a
// minha pausa. Plano: docs/atendimento-celula/PLANO.md (Etapa 2).
// ⚠️ Lê de UMA função (`carbo_atend_minha_fila`, jsonb, só o que é meu); erro SOBE.
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface ConversaMinha {
  numero_id: string; wa_id: string; status: string; nome: string | null;
  ultima_em: string | null; ultima_texto: string | null; ultima_direcao: string | null;
  espera_desde: string | null; numero_rotulo: string | null;
}
export interface CasoMeu {
  id: string; bling_id: number; tipo: string; passo: string; estado: string | null;
  aberto_em: string; atualizado_em: string; cliente: string | null; pedido_loja: string | null;
}
export interface MlMeu {
  tipo: "reclamacao" | "conversa" | "devolucao"; ref: string; seller_id: number | null; titulo: string | null; texto: string | null;
  prazo: string | null; quando: string | null; pedido: string | null; comprador: string | null;
}
export interface MktMeu extends MlMeu { plataforma: string }
export interface MinhaFila {
  membro: null | {
    papel: "atendente" | "lider"; ativo: boolean; pausado: boolean; pausado_desde: string | null;
    capacidade: number | null; disponivel: boolean;
    no_horario?: boolean;
    escala?: { atual?: { dias: number[] | null; hora_inicio?: string | null; hora_fim?: string | null } } | null;
    ausencia: { motivo: string; de: string; ate: string } | null; filas: string[];
  };
  conversas_total: number; esperando: number; conversas: ConversaMinha[];
  casos_total: number; casos: CasoMeu[];
  /** Mercado Livre esperando resposta comigo (Etapa 5c). Ausente antes da 20261220. */
  ml_total?: number; ml?: MlMeu[];
  /** Mercado Livre + Shopee esperando resposta comigo (Etapa 6b). Ausente antes da 20261221. */
  marketplace_total?: number; marketplace?: MktMeu[];
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

export function useMinhaFila() {
  return useQuery({
    queryKey: ["minha-fila"],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_atend_minha_fila", { p_limite: 100 });
      if (error) throw new Error(error.message);
      return data as MinhaFila;
    },
    refetchInterval: 60_000,
  });
}

export function usePausarEu() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (pausar: boolean) => {
      const { error } = await rpc("carbo_atend_eu_pausar", { p_pausar: pausar });
      if (error) throw new Error(error.message);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["minha-fila"] }),
  });
}
