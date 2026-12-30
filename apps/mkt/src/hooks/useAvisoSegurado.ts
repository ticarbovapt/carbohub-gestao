import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Libera o aviso que a trava da transportadora segurou: ele volta à fila. */
export function useLiberarAviso() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { blingId: number; etapa: string }) => {
      const { data, error } = await (supabase as any).rpc("carbo_aviso_segurado_liberar", {
        p_bling_id: v.blingId, p_etapa: v.etapa,
      });
      if (error) throw error;
      if (data && data.ok === false) throw new Error("Este aviso não está mais segurado.");
      return data;
    },
    onSettled: () => { qc.invalidateQueries({ queryKey: ["msg-envios-por-pedido"] }); },
  });
}
