// ─────────────────────────────────────────────────────────────────────────────
// CSAT — a pesquisa de satisfação do atendimento (migração 20261228,
// docs/atendimento-celula/PLANO.md, Etapa 7b). IDÊNTICO no Atendimento e no
// Admin.
// ⚠️ Tudo vem agregado do banco (`carbo_atend_csat_resumo`); quem não é gestor
//    recebe sempre o próprio (o banco ignora o atendente pedido).
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface CsatKpis {
  enviados: number; falharam: number; respondidos: number;
  satisfeitos: number; insatisfeitos: number; media: number | null;
}
export interface CsatResumo {
  gerado_em: string; gestor: boolean; pessoa: string | null;
  config: { ativo: boolean; numeros: { id: string; rotulo: string }[]; intervalo_dias: number; atraso_min: number };
  kpis: { atual?: CsatKpis; anterior?: CsatKpis };
  distribuicao: { nota: number; n: number }[];
  diario: { dia: string; respondidos: number; satisfeitos: number }[];
  por_atendente: ({ id: string; nome: string | null } & CsatKpis)[];
  equipe: { id: string; nome: string | null }[];
  ultimas: {
    id: string; numero_id: string; wa_id: string; cliente: string | null; nota: number;
    respondido_em: string; resolvido_em: string; atendente_nome: string | null; atendente: string | null; numero: string | null;
  }[];
}

const db = supabase as unknown as { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> };

export function useCsatResumo(de: string, ate: string, atendente: string | null, numero: string | null) {
  return useQuery({
    queryKey: ["csat-resumo", de, ate, atendente, numero],
    enabled: !!de && !!ate,
    refetchInterval: 120_000,
    staleTime: 30_000,
    queryFn: async (): Promise<CsatResumo> => {
      const { data, error } = await db.rpc("carbo_atend_csat_resumo", {
        p_de: de, p_ate: ate, p_pessoa: atendente, p_numero: numero,
      });
      if (error) throw error;
      return data as CsatResumo;
    },
  });
}

export function useLigarCsat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ativo: boolean) => {
      const { error } = await db.rpc("carbo_atend_csat_config_definir", { p_ativo: ativo });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["csat-resumo"] }),
  });
}

/** CSAT = satisfeitos (nota 4 ou 5) ÷ quem respondeu. */
export const csatPct = (k?: CsatKpis | null) =>
  k && k.respondidos > 0 ? Math.round((100 * k.satisfeitos) / k.respondidos) : null;
/** Taxa de resposta = quem respondeu ÷ quem recebeu. */
export const respostaPct = (k?: CsatKpis | null) =>
  k && k.enviados > 0 ? Math.round((100 * k.respondidos) / k.enviados) : null;
