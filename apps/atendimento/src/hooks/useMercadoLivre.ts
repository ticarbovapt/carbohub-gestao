// ─────────────────────────────────────────────────────────────────────────────
// Mercado Livre → reclamações e mensagens pós-venda (Etapa 5b da célula,
// docs/atendimento-celula/PLANO.md). Só LEITURA do espelho `ml_posvenda_*`,
// que o cron `ml-posvenda-15min` preenche. Responder pelo sistema é a 5c.
// ⚠️ Três funções jsonb, paginadas no banco; erro SOBE (nunca vira lista vazia).
// ─────────────────────────────────────────────────────────────────────────────
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type AbaML = "abertas" | "reclamacoes" | "mensagens";

export interface PedidoML {
  platform: string; pedido: string | null; pack: string | null; produtos: string | null;
  unidades: number | null; total: number | null; status: string | null;
  comprado_em: string | null; comprador: string | null; pedidos: string[] | null;
}
export interface ReclamacaoML {
  claim_id: number; conta: string; status: string | null; tipo: string | null; etapa: string | null;
  motivo: string | null; acao_responsavel: string | null; prazo: string | null;
  titulo: string | null; problema: string | null; criada_em: string | null; atualizada_em: string | null;
  recurso: string | null; pedido_id: string | null; mensagens: number; pedido: PedidoML | null;
}
export interface ConversaML {
  pack_id: string; seller_id: number; conta: string; nao_lidas: number; mensagens: number;
  ultima_msg_em: string | null; ultima: { texto: string | null; de_vendedor: boolean | null } | null;
  pedido: PedidoML | null;
}
export interface ListaML {
  aba: AbaML; total: number; pagina: number; por_pagina: number;
  itens: (ReclamacaoML | ConversaML)[];
  contagens: { abertas: number; vendedor_age: number; vencendo: number; reclamacoes: number; mensagens: number; nao_lidas: number };
  sincronizacao: Record<string, { em: string; ok: boolean; erro: string | null }>;
}
export interface ReclamacaoDetalheML extends Omit<ReclamacaoML, "mensagens"> {
  descricao: string | null; resolucao: unknown; detalhe_em: string | null; detalhe_erro: string | null;
  mensagens: { de: string | null; para: string | null; texto: string | null; em: string | null; anexos: number }[];
  conversa: { pack_id: string; seller_id: number; mensagens: number } | null;
}
export interface ConversaDetalheML {
  pack_id: string; seller_id: number; conta: string; nao_lidas: number; verificado_em: string | null;
  pedido: PedidoML | null;
  reclamacoes: { claim_id: number; status: string | null; titulo: string | null }[];
  mensagens: { id: string; de_vendedor: boolean | null; texto: string | null; em: string | null; lida_em: string | null; anexos: number }[];
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

export const POR_PAGINA_ML = 50;

export function useListaML(aba: AbaML, conta: string, busca: string, pagina: number) {
  return useQuery({
    queryKey: ["ml-posvenda", "lista", aba, conta, busca, pagina],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_ml_posvenda_lista", {
        p_aba: aba, p_conta: conta || null, p_busca: busca || null, p_pagina: pagina, p_por_pagina: POR_PAGINA_ML,
      });
      if (error) throw new Error(error.message);
      return data as ListaML;
    },
    placeholderData: keepPreviousData,
    refetchInterval: 120_000,
  });
}

export function useReclamacaoML(claim: number | null) {
  return useQuery({
    queryKey: ["ml-posvenda", "reclamacao", claim],
    enabled: claim != null,
    queryFn: async () => {
      const { data, error } = await rpc("carbo_ml_posvenda_reclamacao", { p_claim: claim });
      if (error) throw new Error(error.message);
      return data as ReclamacaoDetalheML;
    },
  });
}

export function useConversaML(pack: string | null, seller: number | null) {
  return useQuery({
    queryKey: ["ml-posvenda", "conversa", pack, seller],
    enabled: !!pack && seller != null,
    queryFn: async () => {
      const { data, error } = await rpc("carbo_ml_posvenda_conversa", { p_pack: pack, p_seller: seller });
      if (error) throw new Error(error.message);
      return data as ConversaDetalheML;
    },
  });
}
