import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const db = supabase as unknown as {
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
};

/**
 * Assume um card da fila do assistente (sem dono). Quem decide a disputa é o
 * banco: o segundo a clicar recebe "já tem responsável" e a fila se atualiza.
 */
export function usePegarDoAssistente() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.rpc("carbo_assistente_lead_pegar", { p_lead: id });
      if (error) throw error;
    },
    onSuccess: () => toast.success("Card assumido"),
    onError: (e: unknown) =>
      toast.error((e as { message?: string } | null)?.message || "Não foi possível assumir o card."),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["crm-leads"] });
      qc.invalidateQueries({ queryKey: ["crm-stats"] });
      qc.invalidateQueries({ queryKey: ["crm-lead-activities"] });
    },
  });
}
