// ─────────────────────────────────────────────────────────────────────────────
// Resumo semanal ao gestor (migração 20261245, Etapa 9.4 de
// docs/atendimento-celula/PLANO.md): o interruptor, a prévia da última semana
// fechada e os que já foram enviados. ⚠️ Erro SOBE (nunca vira tela vazia).
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface ResumoSemana { semana: string; titulo: string; texto: string }
export interface ResumoEnviado extends ResumoSemana { enviado_em: string; destinatarios: number }
export interface ResumoSemanal {
  config: { ativo: boolean };
  previa: ResumoSemana;
  destinatarios: string[];
  enviados: ResumoEnviado[];
}

const rpc = (nome: string, args: Record<string, unknown> = {}) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

const CHAVE = ["resumo-semanal-atendimento"] as const;

export function useResumoSemanal(aberto: boolean) {
  return useQuery({
    queryKey: CHAVE,
    enabled: aberto,
    queryFn: async () => {
      const { data, error } = await rpc("carbo_atend_resumo_previa");
      if (error) throw new Error(error.message);
      return data as ResumoSemanal;
    },
  });
}

export function useDefinirResumoSemanal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ativo: boolean) => {
      const { error } = await rpc("carbo_atend_resumo_config_definir", { p_ativo: ativo });
      if (error) throw new Error(error.message);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}
