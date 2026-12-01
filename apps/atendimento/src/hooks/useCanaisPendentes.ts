import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * O que espera resposta no Mercado Livre e na Shopee (a bolinha do menu).
 * Vem do BANCO (`carbo_atend_canais_pendentes`, 20261229), com a MESMA régua
 * de "esperando a gente" da Minha fila.
 * ⚠️ Sem a função (front antes do SQL) ou com erro: `undefined`, e o menu fica
 * SEM bolinha — nunca "0", que diria "está tudo respondido".
 */
export function useCanaisPendentes() {
  return useQuery({
    queryKey: ["atend-canais-pendentes"],
    queryFn: async (): Promise<{ mercado_livre?: number; shopee?: number }> => {
      const { data, error } = await (supabase as any).rpc("carbo_atend_canais_pendentes");
      if (error) throw error;
      return (data ?? {}) as { mercado_livre?: number; shopee?: number };
    },
    refetchInterval: 120_000,
    staleTime: 30_000,
    retry: 1,
  });
}
