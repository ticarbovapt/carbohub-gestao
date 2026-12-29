// Leitura e ações do quadro de Reenvios. IDÊNTICO em admin · mkt · atendimento.
// Tudo passa por função do banco (`carbo_reenvio*`, 20261327): a tabela não tem
// leitura direta, e a coluna de cada reenvio é decidida lá.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Reenvio } from "@/lib/reenvios";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface QuadroReenvios { itens: Reenvio[]; parado_dias: number; lido_em: string }

export interface EtiquetaCandidata {
  me_id: string; codigo: string | null; protocolo: string | null; transportadora: string | null;
  destinatario: string | null; cep: string | null; criado_em: string | null; situacao: string; porque: string;
}

const CHAVE = ["esteira", "reenvios"] as const;

/** `ativo` = o quadro está na tela (as outras réguas não pagam esta leitura). */
export function useReenvios(ativo = true) {
  return useQuery({
    queryKey: CHAVE,
    enabled: ativo,
    staleTime: 30_000,
    refetchInterval: ativo ? 60_000 : false,
    retry: (n, e: { code?: string }) => n < 1 && !["PGRST202", "42883", "42501"].includes(e?.code ?? ""),
    queryFn: async (): Promise<QuadroReenvios> => {
      const { data, error } = await db.rpc("carbo_reenvios_quadro");
      if (error) throw error;
      return { itens: (data?.itens ?? []) as Reenvio[], parado_dias: data?.parado_dias ?? 7, lido_em: data?.lido_em ?? "" };
    },
  });
}

export function useCandidatas(id: string | null) {
  return useQuery({
    queryKey: [...CHAVE, "candidatas", id],
    enabled: !!id,
    staleTime: 15_000,
    queryFn: async (): Promise<EtiquetaCandidata[]> => {
      const { data, error } = await db.rpc("carbo_reenvio_candidatas", { p_id: id });
      if (error) throw error;
      return (data ?? []) as EtiquetaCandidata[];
    },
  });
}

type Acao =
  | { acao: "vincular"; id: string; me_id?: string; codigo?: string }
  | { acao: "desvincular"; id: string }
  | { acao: "nao_enviar"; id: string; motivo: string }
  | { acao: "reativar"; id: string }
  | { acao: "anotar"; id: string; texto: string }
  | { acao: "criar"; pedido: string; motivo?: string; codigo?: string };

export function useAcaoReenvio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: Acao): Promise<{ ok: boolean; etiqueta?: boolean; id?: string }> => {
      const chamada = a.acao === "vincular" ? db.rpc("carbo_reenvio_vincular", { p_id: a.id, p_me_id: a.me_id ?? null, p_codigo: a.codigo ?? null })
        : a.acao === "desvincular" ? db.rpc("carbo_reenvio_desvincular", { p_id: a.id })
        : a.acao === "nao_enviar" ? db.rpc("carbo_reenvio_nao_enviar", { p_id: a.id, p_motivo: a.motivo, p_desfazer: false })
        : a.acao === "reativar" ? db.rpc("carbo_reenvio_nao_enviar", { p_id: a.id, p_motivo: null, p_desfazer: true })
        : a.acao === "anotar" ? db.rpc("carbo_reenvio_anotar", { p_id: a.id, p_texto: a.texto })
        : db.rpc("carbo_reenvio_criar", { p_pedido: a.pedido, p_motivo: a.motivo ?? null, p_codigo: a.codigo ?? null });
      const { data, error } = await chamada;
      if (error) throw error;
      return data;
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: CHAVE }); },
  });
}
