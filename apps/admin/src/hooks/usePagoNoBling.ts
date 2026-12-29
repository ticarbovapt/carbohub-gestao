import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lerPagoNoBling, type PagoNoBling } from "@/lib/pagoNoBling";

/**
 * Coluna "Pago" da Esteira: quem saiu dela e o que o Bling já tem de cada
 * pedido parado (`carbo_pago_situacao`, 20261343). IDÊNTICO em admin · mkt ·
 * atendimento.
 *
 * ⚠️ `null` quando a função não existe (PGRST202, front antes do SQL): a
 * coluna fica como era. Qualquer outro erro SOBE.
 */
export function usePagoNoBling() {
  return useQuery({
    queryKey: ["esteira-pago-no-bling"],
    queryFn: async (): Promise<PagoNoBling | null> => {
      const { data, error } = await (supabase as any).rpc("carbo_pago_situacao");
      if (error) {
        if (error.code === "PGRST202") return null;
        throw error;
      }
      return lerPagoNoBling(data);
    },
    refetchInterval: 2 * 60_000,
    refetchOnWindowFocus: true,
  });
}

/** Tira o pedido do Pago (com o pedido do Bling que é ele, ou com o motivo). */
export function useResolverPago() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { platform: string; pedido: string; motivo?: string | null; conta?: number; blingId?: number }) => {
      const { error } = await (supabase as any).rpc("carbo_pago_resolver", {
        p_platform: v.platform, p_pedido: v.pedido, p_motivo: v.motivo ?? null,
        p_conta: v.conta ?? null, p_bling_id: v.blingId ?? null,
      });
      if (error) throw error;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["esteira-pago-no-bling"] }),
  });
}

/** Devolve o pedido à coluna Pago. */
export function useReabrirPago() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { platform: string; pedido: string }) => {
      const { error } = await (supabase as any).rpc("carbo_pago_reabrir", { p_platform: v.platform, p_pedido: v.pedido });
      if (error) throw error;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["esteira-pago-no-bling"] }),
  });
}
