import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lerSaude, type SaudeEsteira } from "@/lib/saudeEsteira";

/**
 * A saúde da Esteira (`carbo_esteira_saude`, 20261339): alarmes abertos,
 * última leitura dos robôs, avisos do WhatsApp em 7 dias, problemas da
 * transportadora e peso morto. Só leitura. IDÊNTICO em admin · mkt · atendimento.
 *
 * ⚠️ Front antes do SQL: sem a função (PGRST202) devolve `null` e a faixa não
 * aparece. Qualquer outro erro SOBE (a tela mostra).
 */
export function useSaudeEsteira() {
  return useQuery({
    queryKey: ["esteira-saude"],
    queryFn: async (): Promise<SaudeEsteira | null> => {
      const { data, error } = await (supabase as any).rpc("carbo_esteira_saude");
      if (error) {
        if (error.code === "PGRST202") return null;
        throw error;
      }
      return lerSaude(data);
    },
    refetchInterval: 2 * 60_000,
    refetchOnWindowFocus: true,
  });
}
