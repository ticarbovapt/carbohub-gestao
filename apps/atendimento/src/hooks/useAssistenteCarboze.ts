// ─────────────────────────────────────────────────────────────────────────────
// Assistente CarboZé: os pedidos do SAC que chegam pelo Zé (20261330).
// ⚠️ Funções jsonb; erro SOBE (nunca vira quadro vazio).
// ⚠️ A tabela não tem policy, então o Realtime não entrega: a novidade chega pela
// releitura de 60 s.
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Situacao } from "@/lib/assistenteCarboze";

export interface CartaoCarboze {
  id: string; assunto: string; nome: string; telefone: string; empresa: string | null; mensagem: string | null;
  situacao: Situacao; espera: boolean; falhou: boolean; engano: boolean; responsavel_nome: string | null;
  recebido_em: string; ultima_em: string;
}
export interface QuadroCarboze { dias: number; limite: number; colunas: Partial<Record<Situacao, { total: number; itens: CartaoCarboze[] }>> }
export interface PedidoCarboze extends CartaoCarboze {
  cpf: string | null; pedido: string | null; wa_id: string | null; numero_id: string | null;
  msg_status: string | null; msg_motivo: string | null; msg_em: string | null; msg_erro: string | null; msg_texto: string | null;
  entregue_em: string | null; lido_em: string | null;
  resolvido_em: string | null; resolvido_nota: string | null; resolvido_por_nome: string | null;
}

async function rpc<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) =>
    Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}
const CHAVE = ["assistente-carboze"] as const;

export function useQuadroCarboze(f: { dias: number; busca: string; ver: number }) {
  return useQuery({
    queryKey: [...CHAVE, "quadro", f.dias, f.busca, f.ver],
    queryFn: () => rpc<QuadroCarboze>("carbo_assistente_sac_quadro", { p_dias: f.dias, p_busca: f.busca || null, p_limite: f.ver }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

export function usePedidoCarboze(id: string) {
  return useQuery({
    queryKey: [...CHAVE, "pedido", id],
    queryFn: () => rpc<PedidoCarboze | null>("carbo_assistente_sac_detalhe", { p_id: id }),
    refetchInterval: 60_000,
  });
}

export function useMarcarPedido() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { id: string; resolvido: boolean; nota?: string }) =>
      rpc<void>("carbo_assistente_sac_marcar", { p_id: a.id, p_resolvido: a.resolvido, p_nota: a.nota || null }),
    onSettled: () => { void qc.invalidateQueries({ queryKey: CHAVE }); },
  });
}
