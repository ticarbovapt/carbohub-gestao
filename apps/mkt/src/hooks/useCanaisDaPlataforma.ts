import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { canaisDaPlataforma } from "@/lib/canalDaPlataforma";

/**
 * Os canais em que a plataforma cuida da entrega e do atendimento
 * (`carbo_esteira_canais_da_plataforma`, 20261352). Só leitura; é cadastro,
 * muda raramente. IDÊNTICO em admin · mkt · atendimento.
 *
 * ⚠️ Sem a função (PGRST202, front antes do SQL) devolve conjunto VAZIO: nada
 * sai do quadro, como antes. Qualquer outro erro SOBE.
 */
export function useCanaisDaPlataforma() {
  return useQuery({
    queryKey: ["esteira-canais-da-plataforma"],
    queryFn: async (): Promise<Set<string>> => {
      const { data, error } = await (supabase as any).rpc("carbo_esteira_canais_da_plataforma");
      if (error) {
        if (error.code === "PGRST202") return new Set<string>();
        throw error;
      }
      return canaisDaPlataforma(data);
    },
    staleTime: 30 * 60_000,
  });
}
