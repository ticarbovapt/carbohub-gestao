// ─────────────────────────────────────────────────────────────────────────────
// Resumo das Conversas → tabela "Por atendente": a PRODUÇÃO do período no
// número aberto (`carbo_atendimento_producao`, migração 20261287). É a MESMA
// conta do Admin → Atendimento → Ao vivo → Produção: a resposta conta no dia em
// que foi DADA (os cartões "No período" continuam sendo a procura do período).
// ⚠️ Sem a função (front antes do SQL) devolve `null` e a tela usa a lista do
// painel, como antes. Outro erro SOBE.
// ─────────────────────────────────────────────────────────────────────────────
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface ProducaoAtendente {
  chave: string; nome: string | null; na_equipe: boolean;
  respondidas: number; mensagens: number; falharam: number; conversas: number; resolvidas: number;
  tmr_mediana: number | null; tmr_util_mediana: number | null;
}

export function useProducaoConversas(de: string, ate: string, numero: string | null) {
  return useQuery({
    queryKey: ["conversas-producao", de, ate, numero],
    enabled: !!numero && !!de && !!ate,
    queryFn: async (): Promise<ProducaoAtendente[] | null> => {
      const { data, error } = await (supabase as any).rpc("carbo_atendimento_producao", { p_de: de, p_ate: ate, p_numero: numero });
      if (error) {
        if (error.code === "PGRST202") return null;
        throw error;
      }
      return ((data as { pessoas?: ProducaoAtendente[] } | null)?.pessoas ?? []);
    },
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}
