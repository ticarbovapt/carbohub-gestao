import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { normalizarNota, type NotaDoMes } from "@/lib/nfsDoMes";

const db = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: any; error: any }>;
  from: (t: string) => any;
};

/** As notas válidas emitidas no período, nas duas contas (`carbo_nfs_do_mes`). */
export function useNfsDoMes(de: string, ate: string, ligado = true) {
  return useQuery({
    queryKey: ["nfs-do-mes", de, ate],
    enabled: ligado && !!de && !!ate,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<NotaDoMes[]> => {
      const { data, error } = await db.rpc("carbo_nfs_do_mes", { p_de: de, p_ate: ate });
      if (error) throw error;
      return ((data?.notas ?? []) as any[]).map(normalizarNota);
    },
  });
}

/** O pedido inteiro, para o detalhe da linha aberta (o mesmo que o Sales mostra). */
export interface PedidoDetalhe {
  id: string;
  customer_name: string | null;
  customer_trade_name: string | null;
  cnpj: string | null;
  customer_ie: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  delivery_address: string | null;
  delivery_city: string | null;
  delivery_state: string | null;
  delivery_zip: string | null;
  billing_address: Record<string, unknown> | null;
  items: any[];
  total: number | null;
  subtotal: number | null;
  discount: number | null;
  discount_percent: number | null;
  payment_terms: string | null;
  freight_type: string | null;
  shipping_cost: number | null;
  agreed_delivery_date: string | null;
  ppf_date: string | null;
  ppe_date: string | null;
  po_number: string | null;
  notes: string | null;
  buyer_notes: string | null;
  general_notes: string | null;
  internal_notes: string | null;
  vendedor_name: string | null;
}

export function usePedidoDetalhe(id: string | null) {
  return useQuery({
    queryKey: ["nfs-do-mes", "pedido", id],
    enabled: !!id,
    staleTime: 60_000,
    queryFn: async (): Promise<PedidoDetalhe | null> => {
      const { data, error } = await db.from("carboze_orders").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      return (data ?? null) as PedidoDetalhe | null;
    },
  });
}
