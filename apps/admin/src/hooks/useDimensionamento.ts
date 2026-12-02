// ─────────────────────────────────────────────────────────────────────────────
// Dimensionamento da célula (migração 20261247, Etapa 9.6 de
// docs/atendimento-celula/PLANO.md): quantos atendentes cada dia × hora pede,
// pelo que chegou nas últimas semanas, contra a escala cadastrada.
// ⚠️ jsonb da gestão; erro SOBE (nunca vira grade vazia).
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface CelulaDim {
  dia: number; hora: number;
  whats: number; mkt: number; carga_min: number;
  precisa: number; escalados: number; falta: number;
  no_horario: boolean;
}
export interface ParametrosDim { min_por_rodada: number; min_por_item_mkt: number; ocupacao_pct: number; semanas: number }
export interface PessoaDim {
  user_id: string; nome: string; dias: number[] | null;
  hora_inicio: string | null; hora_fim: string | null; sem_escala: boolean;
}
export interface Dimensionamento {
  de: string; ate: string; semanas: number;
  parametros: ParametrosDim;
  horario: { hora_inicio: string; hora_fim: string; dias: number[] };
  grade: CelulaDim[];
  totais: {
    chegadas_semana_whats: number; chegadas_semana_mkt: number;
    horas_pessoa_precisa: number; horas_pessoa_escala: number;
    horas_descobertas: number; horas_descobertas_no_horario: number; horas_ociosas: number;
    maximo_simultaneo: number;
    pico: { dia: number; hora: number; precisa: number; carga_min: number } | null;
  };
  pessoas: PessoaDim[];
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

const CHAVE = ["dimensionamento-celula"] as const;

export function useDimensionamento(semanas: number | null) {
  return useQuery({
    queryKey: [...CHAVE, semanas],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_atend_dimensionamento", { p_semanas: semanas });
      if (error) throw new Error(error.message);
      return data as Dimensionamento;
    },
    placeholderData: keepPreviousData,
  });
}

export function useSalvarParametrosDim() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: ParametrosDim) => {
      const { error } = await rpc("carbo_atend_dim_config_definir", {
        p_min_por_rodada: p.min_por_rodada, p_min_por_item_mkt: p.min_por_item_mkt,
        p_ocupacao_pct: p.ocupacao_pct, p_semanas: p.semanas,
      });
      if (error) throw new Error(error.message);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}
