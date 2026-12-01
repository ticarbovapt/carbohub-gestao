// ─────────────────────────────────────────────────────────────────────────────
// "Meus 1:1": os feedbacks da PRÓPRIA pessoa (migração 20261246, Etapa 9.5 de
// docs/atendimento-celula/PLANO.md). Ciência e combinado feito. Quem registra é
// a gestão, no Admin. ⚠️ A nota privada não vem nesta leitura. Erro SOBE.
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Feedback1a1 } from "@/components/feedback/Feedback1a1Ui";

export interface Meus1a1 { a_dar_ciencia: number; acoes_abertas: number; proximo_em: string | null; feedbacks: Feedback1a1[] }

const rpc = (nome: string, args: Record<string, unknown> = {}) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);
async function chamar<T>(nome: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await rpc(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const CHAVE = ["meus-1a1"] as const;

export function useMeus1a1() {
  return useQuery({ queryKey: CHAVE, queryFn: () => chamar<Meus1a1>("carbo_atend_fb_meus") });
}

export function useCiente1a1() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { id: string; comentario: string }) =>
      chamar("carbo_atend_fb_ciente", { p_id: a.id, p_comentario: a.comentario.trim() || null }),
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

export function useMarcarCombinado() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { id: string; feita: boolean }) => chamar("carbo_atend_fb_acao", { p_id: a.id, p_feita: a.feita }),
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}
