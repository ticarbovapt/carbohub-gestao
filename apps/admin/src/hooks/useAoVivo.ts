// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Ao vivo (migração 20261236, docs/atendimento-celula/
// PLANO.md). O que espera resposta AGORA, por atendente, e os alertas do gestor.
// ⚠️ Funções jsonb; erro SOBE (nunca vira tela vazia).
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { OrigemEscalado } from "@/hooks/useEscalados";

export type SituacaoAoVivo = "disponivel" | "pausado" | "ausente" | "fora_horario";

export interface ConfigAlertas {
  ativo: boolean; ativo_desde: string | null; espera_min: number; repetir_min: number;
  risco: boolean; so_no_horario: boolean;
}

export interface AtendenteAoVivo {
  user_id: string; nome: string | null; avatar_url: string | null; papel: "atendente" | "lider";
  situacao: SituacaoAoVivo; ausencia: string | null; pausado_desde: string | null; capacidade: number | null;
  esperando: number; acima: number; risco: number; mais_antiga: string | null;
  em_atendimento: number; casos: number; ultima_resposta: string | null;
}

export interface ItemAoVivo {
  origem: OrigemEscalado; ref: string; nome: string | null; onde: string | null; texto: string | null;
  espera_desde: string | null; responsavel: string | null; responsavel_nome: string | null;
  risco: boolean; prazo: string | null;
}

export interface AoVivo {
  agora: string;
  config: ConfigAlertas;
  destinatarios: { user_id: string; nome: string | null }[];
  resumo: { esperando: number; acima: number; sem_dono: number; risco: number; mais_antiga: string | null; escalados: number };
  atendentes: AtendenteAoVivo[];
  fora_da_equipe: { user_id: string; nome: string | null; esperando: number; mais_antiga: string | null }[];
  fila: ItemAoVivo[];
  fila_total: number;
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

async function chamar<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const CHAVE = ["atend-ao-vivo"] as const;

export function useAoVivo() {
  return useQuery({
    queryKey: [...CHAVE],
    queryFn: () => chamar<AoVivo>("carbo_atend_ao_vivo", { p_limite: 300 }),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}

export function useTransferirAoVivo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { origem: string; ref: string; para: string | null; esperado: string | null }) =>
      chamar<{ ok: boolean; motivo?: string; responsavel_nome?: string | null }>("carbo_atend_ao_vivo_transferir", {
        p_origem: v.origem, p_ref: v.ref, p_para: v.para, p_esperado: v.esperado,
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

export function useDefinirAlertas() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (c: Omit<ConfigAlertas, "ativo_desde">) =>
      chamar<{ ok: boolean }>("carbo_atend_alerta_config_definir", {
        p_ativo: c.ativo, p_espera_min: c.espera_min, p_repetir_min: c.repetir_min,
        p_risco: c.risco, p_so_no_horario: c.so_no_horario,
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

// ── A evolução do "esperando" (20261288): uma foto por hora, lida por dia ───
export interface DiaEsperando {
  dia: string; fotos: number;
  /** Como o dia FECHOU: a última foto até o fim do horário de atendimento. */
  fechou: number; fechou_acima: number; fechou_sem_dono: number;
  pico: number; pico_acima: number;
}
export interface SerieEsperando { hoje: string; hora_fim: string; dias: DiaEsperando[] }

/** ⚠️ Sem a função (front antes do SQL) devolve `null` e a seção não aparece. Outro erro SOBE. */
export function useSerieEsperando(dias = 14) {
  return useQuery({
    queryKey: ["atend-esperando-serie", dias],
    queryFn: async (): Promise<SerieEsperando | null> => {
      const { data, error } = await (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) =>
        Promise<{ data: unknown; error: { message: string; code?: string } | null }>)("carbo_atend_esperando_serie", { p_dias: dias });
      if (error) {
        if (error.code === "PGRST202") return null;
        throw new Error(error.message);
      }
      return data as SerieEsperando;
    },
    refetchInterval: 15 * 60_000,
    staleTime: 5 * 60_000,
  });
}
