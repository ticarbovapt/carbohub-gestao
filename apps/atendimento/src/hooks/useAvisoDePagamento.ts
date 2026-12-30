import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  chaveDoAvisoDePagamento, lerAvisosDePagamento, type AvisoDePagamento, type PedidoDoPago,
} from "@/lib/avisoDePagamento";

/**
 * O aviso de pagamento dos pedidos da coluna "Pago"
 * (`carbo_pagamento_aviso_situacao`, 20261353). IDÊNTICO em admin · mkt ·
 * atendimento.
 *
 * ⚠️ `null` quando a função não existe (PGRST202, front antes do SQL): o card
 * fica como era. Qualquer outro erro SOBE.
 */
export function useAvisosDePagamento(pedidos: PedidoDoPago[]) {
  const chave = pedidos.map((p) => chaveDoAvisoDePagamento(p.platform, p.pedido)).join("|");
  return useQuery({
    queryKey: ["esteira-aviso-de-pagamento", chave],
    enabled: pedidos.length > 0,
    queryFn: async (): Promise<Map<string, AvisoDePagamento> | null> => {
      const { data, error } = await (supabase as any).rpc("carbo_pagamento_aviso_situacao", { p_pedidos: pedidos });
      if (error) {
        if (error.code === "PGRST202") return null;
        throw error;
      }
      return lerAvisosDePagamento(data);
    },
    placeholderData: keepPreviousData,
    refetchInterval: 2 * 60_000,
    refetchOnWindowFocus: true,
  });
}
