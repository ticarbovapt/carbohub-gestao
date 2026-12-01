// ─────────────────────────────────────────────────────────────────────────────
// Feedback 1:1 por atendente (migração 20261246, Etapa 9.5 de
// docs/atendimento-celula/PLANO.md): a equipe, o histórico de uma pessoa e o
// registro. ⚠️ Funções jsonb da gestão; erro SOBE (nunca vira tela vazia).
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Feedback1a1, Numeros1a1 } from "@/components/feedback/Feedback1a1Ui";

export type { Feedback1a1, Numeros1a1 };

export interface PessoaLista {
  user_id: string; nome: string; avatar_url: string | null; papel: string | null; ativo: boolean | null;
  ultimo_em: string | null; proximo_em: string | null; total: number; sem_ciencia: number; acoes_abertas: number;
}
export interface Pessoa1a1 {
  pessoa: { user_id: string; nome: string; avatar_url: string | null; papel: string | null; ativo: boolean | null };
  contexto: Numeros1a1;
  feedbacks: Feedback1a1[];
}
export interface NovoFeedback {
  id: string | null; user_id: string; data: string; pontos_fortes: string; a_melhorar: string;
  nota_privada: string; proximo_em: string; acoes: { id: string | null; texto: string; prazo: string }[];
}

const rpc = (nome: string, args: Record<string, unknown> = {}) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);
async function chamar<T>(nome: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await rpc(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const CHAVE = ["feedback-1a1"] as const;

export function useListaFeedbacks() {
  return useQuery({ queryKey: [...CHAVE, "lista"], queryFn: () => chamar<PessoaLista[]>("carbo_atend_fb_lista") });
}

export function usePessoaFeedbacks(pessoa: string | null, item: string | null) {
  return useQuery({
    queryKey: [...CHAVE, "pessoa", pessoa, pessoa ? null : item],
    enabled: !!pessoa || !!item,
    queryFn: () => chamar<Pessoa1a1>("carbo_atend_fb_pessoa", { p_user: pessoa, p_item: pessoa ? null : item }),
  });
}

function useMutacao<T>(fn: (a: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries({ queryKey: CHAVE }) });
}

export function useSalvarFeedback() {
  return useMutacao((f: NovoFeedback) => chamar("carbo_atend_fb_salvar", {
    p_id: f.id, p_user: f.user_id, p_data: f.data,
    p_pontos_fortes: f.pontos_fortes, p_a_melhorar: f.a_melhorar, p_nota_privada: f.nota_privada,
    p_proximo_em: f.proximo_em || null,
    p_acoes: f.acoes.filter((a) => a.texto.trim()).map((a) => ({ id: a.id, texto: a.texto.trim(), prazo: a.prazo || null })),
  }));
}

export function useExcluirFeedback() {
  return useMutacao((id: string) => chamar("carbo_atend_fb_excluir", { p_id: id }));
}

export function useMarcarAcao() {
  return useMutacao((a: { id: string; feita: boolean }) => chamar("carbo_atend_fb_acao", { p_id: a.id, p_feita: a.feita }));
}
