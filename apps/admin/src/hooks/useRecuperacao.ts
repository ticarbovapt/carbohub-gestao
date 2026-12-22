// Admin → E-commerce → Recuperação e recompra. Só IO: as contas moram no banco
// (`carbo_recuperacao_painel`, migração 20261301) e a soma por dia, semana ou
// mês em `lib/recuperacao.ts`.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { DiaCarrinho, DiaRecompra } from "@/lib/recuperacao";

export interface PainelRecuperacao {
  de: string; ate: string; anterior_de: string; anterior_ate: string;
  carrinho: DiaCarrinho[]; recompra: DiaRecompra[];
  carrinho_anterior: DiaCarrinho[]; recompra_anterior: DiaRecompra[];
  recompra_fluxo?: { fluxo: string; ofertados: number; recompraram: number; valor: number }[];
  gerado_em: string;
}
export interface HistoricoRecuperacao {
  desde: string;
  carrinho: { pessoas: number; recuperados: number; valor_recuperado: number };
  recompra: { ofertados: number; recompraram: number; valor: number; soma_dias: number };
}

/** Os totais desde o primeiro dado: a régua de comparação. Falhou ou ainda sem a 20261303 ⇒ a tela segue sem ela. */
export function useRecuperacaoHistorico() {
  return useQuery({
    queryKey: ["recuperacao-historico"],
    staleTime: 10 * 60 * 1000,
    retry: false,
    queryFn: async (): Promise<HistoricoRecuperacao | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("carbo_recuperacao_historico");
      if (error) { if (error.code === "PGRST202") return null; throw error; }
      return data as HistoricoRecuperacao;
    },
  });
}

export function useRecuperacao(de: string, ate: string) {
  return useQuery({
    queryKey: ["recuperacao-painel", de, ate],
    enabled: !!de && !!ate,
    staleTime: 60 * 1000,
    placeholderData: (anterior) => anterior,
    queryFn: async (): Promise<PainelRecuperacao> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("carbo_recuperacao_painel", { p_de: de, p_ate: ate });
      if (error) throw error;
      return data as PainelRecuperacao;
    },
  });
}
