// ─────────────────────────────────────────────────────────────────────────────
// Escalar para o gestor (docs/atendimento-celula/PLANO.md, migração 20261225).
// Admin → Atendimento → Escalados (01/12/2026: saiu do app Atendimento). O
// atendente escala lá; o gestor trata pela tela normal do item e resolve aqui.
// ⚠️ Funções jsonb; erro SOBE (nunca vira lista vazia).
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type OrigemEscalado = "whatsapp" | "ml_reclamacao" | "ml_conversa" | "shopee_devolucao" | "shopee_conversa";

export interface EscaladoAberto {
  id: string; motivo: string; escalado_em: string; escalado_por: string | null; escalado_por_nome: string | null;
}
export interface EscaladoDe { escalado: EscaladoAberto | null; gestor: boolean; eu: string | null }
export interface Escalado {
  id: string; origem: OrigemEscalado; ref: string; titulo: string | null; detalhe: string | null; motivo: string;
  status: "aberto" | "resolvido" | "cancelado"; escalado_em: string; escalado_por: string | null;
  escalado_por_nome: string | null; fechado_em: string | null; fechado_por_nome: string | null; nota: string | null;
}
export interface ListaEscalados {
  gestor: boolean; eu: string | null; status: "aberto" | "fechado"; total: number; abertos: number;
  pagina: number; por_pagina: number; itens: Escalado[];
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

const CHAVE = ["escalados"] as const;

const ATENDIMENTO = "https://atendimento.carbohub.com.br";

/** Onde o item mora (no app Atendimento: o gestor trata pela tela normal do item). */
export function linkDoItem(origem: OrigemEscalado, ref: string) {
  switch (origem) {
    case "whatsapp": { const [n, w] = ref.split(":"); return `${ATENDIMENTO}/conversas?numero=${n}&de=${w}`; }
    case "ml_reclamacao": return `${ATENDIMENTO}/mercado-livre?reclamacao=${ref}`;
    case "ml_conversa": return `${ATENDIMENTO}/mercado-livre?aba=mensagens&conversa=${ref}`;
    case "shopee_devolucao": return `${ATENDIMENTO}/shopee?devolucao=${ref}`;
    case "shopee_conversa": return `${ATENDIMENTO}/shopee?aba=mensagens&conversa=${ref}`;
  }
}

export function useEscaladosLista(status: "aberto" | "fechado", pagina: number) {
  return useQuery({
    queryKey: [...CHAVE, "lista", status, pagina],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_atend_escalados_lista", { p_status: status, p_pagina: pagina, p_por_pagina: 50 });
      if (error) throw new Error(error.message);
      return data as ListaEscalados;
    },
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

/** Para a bolinha do menu: quantos estão abertos (gestor: todos; os outros: os seus). */
export function useEscaladosAbertos() {
  return useQuery({
    queryKey: [...CHAVE, "abertos"],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_atend_escalados_lista", { p_status: "aberto", p_pagina: 1, p_por_pagina: 1 });
      if (error) throw new Error(error.message);
      return (data as ListaEscalados).abertos;
    },
    refetchInterval: 120_000,
    retry: false,
  });
}

function useMutacao<T>(fn: (a: T) => Promise<void>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: CHAVE });
      qc.invalidateQueries({ queryKey: ["minha-fila"] });
    },
  });
}

export function useResolverEscalado() {
  return useMutacao(async (a: { id: string; nota: string }) => {
    const { error } = await rpc("carbo_atend_escalado_resolver", { p_id: a.id, p_nota: a.nota || null });
    if (error) throw new Error(error.message);
  });
}

export function useCancelarEscalado() {
  return useMutacao(async (a: { id: string }) => {
    const { error } = await rpc("carbo_atend_escalado_cancelar", { p_id: a.id });
    if (error) throw new Error(error.message);
  });
}

// ── Os números dos escalados (20261288) ─────────────────────────────────────
export interface EscaladosNumeros {
  de: string; ate: string;
  escalados: number; resolvidos: number; desfeitos: number; ainda_abertos: number;
  horas_mediana: number | null; horas_p90: number | null;
  abertos_agora: number; mais_antigo_aberto: string | null;
  por_pessoa: { user_id: string | null; nome: string | null; escalados: number; resolvidos: number }[];
  por_origem: { origem: OrigemEscalado; escalados: number }[];
}

/** ⚠️ Sem a função (front antes do SQL) devolve `null` e a tela não mostra os cartões. Outro erro SOBE. */
export function useEscaladosNumeros(de: string, ate: string) {
  return useQuery({
    queryKey: ["atend-escalados-numeros", de, ate],
    queryFn: async (): Promise<EscaladosNumeros | null> => {
      const { data, error } = await (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) =>
        Promise<{ data: unknown; error: { message: string; code?: string } | null }>)("carbo_atend_escalados_numeros", { p_de: de, p_ate: ate });
      if (error) {
        if (error.code === "PGRST202") return null;
        throw new Error(error.message);
      }
      return data as EscaladosNumeros;
    },
    staleTime: 60_000,
  });
}
