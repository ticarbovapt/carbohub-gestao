import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ConversasDoFone } from "@/lib/contatoDoCliente";

/**
 * As conversas do mesmo telefone em todos os números ativos
 * (`carbo_wa_conversas_do_fone`, 20261336). Aceita o telefone do pedido ou o
 * `wa_id` da conversa.
 * ⚠️ Sem a função (front antes do SQL) devolve `null`: quem chama mantém o
 * comportamento de antes. Outro erro sobe.
 */
export function useConversasDoFone(fone: string | null | undefined) {
  const d = String(fone ?? "").replace(/\D/g, "");
  return useQuery({
    queryKey: ["wa-conversas-do-fone", d],
    enabled: d.length >= 10,
    staleTime: 60_000,
    queryFn: async (): Promise<ConversasDoFone | null> => {
      const { data, error } = await (supabase as any).rpc("carbo_wa_conversas_do_fone", { p_fone: d });
      if (error) {
        if (error.code === "PGRST202") return null;
        throw error;
      }
      return (data ?? null) as ConversasDoFone | null;
    },
  });
}
