import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { mapaDeAtendimentos, type AtendimentoDoPedido } from "@/lib/atendimentoDoPedido";

/**
 * A conversa e o caso de pós-venda dos pedidos dados (os da coluna "Com problema").
 * `null` = a função ainda não existe no banco: o card não diz nada (nem "sem atendimento").
 */
export function useAtendimentosDosPedidos(ids: number[]) {
  const chave = [...new Set(ids)].sort((a, b) => a - b).slice(0, 600).join(",");
  return useQuery({
    queryKey: ["esteira-atendimentos", chave],
    enabled: chave.length > 0,
    queryFn: async (): Promise<Map<number, AtendimentoDoPedido> | null> => {
      const lista = chave.split(",").map(Number).filter(Boolean);
      const { data, error } = await (supabase as any).rpc("carbo_esteira_atendimentos", { p_ids: lista });
      if (error) {
        if (error.code === "PGRST202") return null;
        throw error;
      }
      return mapaDeAtendimentos(data);
    },
    refetchInterval: 2 * 60_000,
    refetchOnWindowFocus: true,
  });
}
