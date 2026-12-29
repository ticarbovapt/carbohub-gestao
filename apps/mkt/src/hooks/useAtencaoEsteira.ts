import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { mapaDeJulgamentos, type JulgamentoDoPedido } from "@/lib/atencaoEsteira";

/**
 * O julgamento do PÓS-VENDA para a Esteira (`carbo_esteira_atencao`, 20261340):
 * quem pede atenção, por quê, e quem está aguardando. A regra mora no banco
 * (`carbo_posvenda`), a mesma da tela do Pós-venda. Só leitura.
 * IDÊNTICO em admin · mkt · atendimento.
 *
 * ⚠️ Devolve `null` quando a função não existe (PGRST202, front antes do SQL):
 * a Esteira usa então as regras antigas da tela. Qualquer outro erro SOBE.
 * ⚠️ Mapa VAZIO não é `null`: é "o Pós-venda julgou e ninguém pede atenção".
 */
export function useAtencaoEsteira() {
  return useQuery({
    queryKey: ["esteira-atencao"],
    queryFn: async (): Promise<Map<number, JulgamentoDoPedido> | null> => {
      const { data, error } = await (supabase as any).rpc("carbo_esteira_atencao");
      if (error) {
        if (error.code === "PGRST202") return null;
        throw error;
      }
      return mapaDeJulgamentos((data as { itens?: unknown } | null)?.itens);
    },
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
  });
}
