// ─────────────────────────────────────────────────────────────────────────────
// Nota BAIXA no CSAT vira tarefa do gestor (migração 20261243, Etapa 9.2 de
// docs/atendimento-celula/PLANO.md). Só no Admin — `useCsat.ts` é idêntico no
// Atendimento e no Admin, por isso isto mora num arquivo próprio.
// ⚠️ Funções jsonb; erro SOBE (nunca vira lista vazia).
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type SituacaoNota = "a_tratar" | "em_contato" | "encerrado";
export type DesfechoNota = "recuperado" | "sem_retorno" | "nao_procede" | "virou_caso";
export type FiltroNotas = "abertos" | "encerrados" | "todos";

export const DESFECHO: Record<DesfechoNota, string> = {
  recuperado: "Cliente recuperado",
  sem_retorno: "Sem retorno do cliente",
  nao_procede: "Não procede",
  virou_caso: "Virou caso no pós-venda",
};
export const SITUACAO: Record<SituacaoNota, string> = {
  a_tratar: "A tratar",
  em_contato: "Em contato",
  encerrado: "Encerrada",
};

export interface PassoNota { em: string; por_nome: string | null; acao: "em_contato" | "encerrou" | "reabriu" | "anotou"; desfecho: DesfechoNota | null; obs: string | null }
export interface NotaBaixa {
  id: string; numero_id: string; wa_id: string; nota: number; respondido_em: string; resolvido_em: string;
  atendente: string | null; atendente_nome: string | null; cliente: string | null; numero: string | null;
  situacao: SituacaoNota; desfecho: DesfechoNota | null; obs: string | null;
  responsavel: string | null; responsavel_nome: string | null; atualizado_em: string | null;
  historico?: PassoNota[] | null;
}
export interface ListaNotasBaixas {
  limite: number; total: number; pagina: number; por_pagina: number;
  contagens: { a_tratar: number; em_contato: number; encerrados: number };
  itens: NotaBaixa[];
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

const CHAVE = ["csat-notas-baixas"] as const;

async function ler(args: Record<string, unknown>) {
  const { data, error } = await rpc("carbo_atend_csat_detratores", args);
  if (error) throw new Error(error.message);
  return data as ListaNotasBaixas;
}

export function useNotasBaixas(filtro: FiltroNotas, pagina: number, ligado = true) {
  return useQuery({
    queryKey: [...CHAVE, "lista", filtro, pagina],
    queryFn: () => ler({ p_status: filtro, p_pagina: pagina, p_por_pagina: 30 }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    enabled: ligado,
  });
}

/** Uma nota, com o histórico (o diálogo aberto por `?nota=`). */
export function useNotaBaixa(id: string | null) {
  return useQuery({
    queryKey: [...CHAVE, "uma", id],
    queryFn: async () => (await ler({ p_id: id, p_status: "todos" })).itens[0] ?? null,
    enabled: !!id,
  });
}

/** Para a bolinha do menu: quantas notas baixas ninguém pegou ainda. */
export function useNotasBaixasATratar() {
  return useQuery({
    queryKey: [...CHAVE, "a_tratar"],
    queryFn: async () => (await ler({ p_status: "a_tratar", p_pagina: 1, p_por_pagina: 5 })).contagens.a_tratar,
    refetchInterval: 120_000,
    retry: false,
  });
}

export interface TratarNota {
  id: string; acao: "em_contato" | "encerrar" | "reabrir" | "anotar";
  desfecho?: DesfechoNota | null; obs?: string | null; esperado: SituacaoNota;
}

export function useTratarNota() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (t: TratarNota) => {
      const { error } = await rpc("carbo_atend_csat_tratar", {
        p_id: t.id, p_acao: t.acao, p_desfecho: t.desfecho ?? null, p_obs: t.obs?.trim() || null, p_esperado: t.esperado,
      });
      if (error) throw new Error(error.message);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}
