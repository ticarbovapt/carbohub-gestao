// ─────────────────────────────────────────────────────────────────────────────
// Mercado Livre → reclamações e mensagens pós-venda (Etapa 5b da célula,
// docs/atendimento-celula/PLANO.md). LÊ o espelho `ml_posvenda_*` (cron
// `ml-posvenda-15min`) e, na 5c, ASSUME e RESPONDE (`ml-posvenda`, acao
// "responder", com o JWT de quem clicou).
// ⚠️ Funções jsonb, paginadas no banco; erro SOBE (nunca vira lista vazia).
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type AbaML = "abertas" | "reclamacoes" | "mensagens";

export interface PedidoML {
  platform: string; pedido: string | null; pack: string | null; produtos: string | null;
  unidades: number | null; total: number | null; status: string | null;
  comprado_em: string | null; comprador: string | null; pedidos: string[] | null;
}
export interface DonoML { responsavel: string | null; responsavel_nome: string | null }
export interface ReclamacaoML extends DonoML {
  claim_id: number; seller_id: number; conta: string; esperando: boolean; status: string | null; tipo: string | null; etapa: string | null;
  motivo: string | null; acao_responsavel: string | null; prazo: string | null;
  titulo: string | null; problema: string | null; criada_em: string | null; atualizada_em: string | null;
  recurso: string | null; pedido_id: string | null; mensagens: number; pedido: PedidoML | null;
}
export interface ConversaML extends DonoML {
  esperando: boolean; ultimo_comprador_em: string | null;
  pack_id: string; seller_id: number; conta: string; nao_lidas: number; mensagens: number;
  ultima_msg_em: string | null; ultima: { texto: string | null; de_vendedor: boolean | null } | null;
  pedido: PedidoML | null;
}
export interface ListaML {
  aba: AbaML; total: number; pagina: number; por_pagina: number;
  itens: (ReclamacaoML | ConversaML)[];
  contagens: { abertas: number; vendedor_age: number; vencendo: number; reclamacoes: number; mensagens: number;
    nao_lidas: number; esperando_conversas?: number };
  sincronizacao: Record<string, { em: string; ok: boolean; erro: string | null }>;
  contas?: string[]; eu?: string | null; responder_ativo?: boolean;
}
export interface ReclamacaoDetalheML extends Omit<ReclamacaoML, "mensagens"> {
  descricao: string | null; resolucao: unknown; detalhe_em: string | null; detalhe_erro: string | null;
  eu: string | null; responder_ativo: boolean; destinos: string[];
  mensagens: { de: string | null; para: string | null; texto: string | null; em: string | null; anexos: number }[];
  conversa: { pack_id: string; seller_id: number; mensagens: number } | null;
}
export interface ConversaDetalheML extends DonoML {
  esperando: boolean; eu: string | null; responder_ativo: boolean; max_caracteres: number;
  conversa_status: { status?: string; substatus?: string } | null;
  pack_id: string; seller_id: number; conta: string; nao_lidas: number; verificado_em: string | null;
  pedido: PedidoML | null;
  reclamacoes: { claim_id: number; status: string | null; titulo: string | null }[];
  mensagens: { id: string; de_vendedor: boolean | null; texto: string | null; em: string | null; lida_em: string | null; anexos: number }[];
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

export const POR_PAGINA_ML = 50;

export function useListaML(aba: AbaML, conta: string, busca: string, pagina: number, dono: string) {
  return useQuery({
    queryKey: ["ml-posvenda", "lista", aba, conta, busca, pagina, dono],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_ml_posvenda_lista", {
        p_aba: aba, p_conta: conta || null, p_busca: busca || null, p_pagina: pagina, p_por_pagina: POR_PAGINA_ML,
        p_dono: dono || null,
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

export type TipoML = "reclamacao" | "conversa";

/** A pessoa vira dona. Trava pelo dono que a tela mostrava (o banco recusa se mudou). */
export function useAssumirML() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { tipo: TipoML; ref: string; seller_id: number; dono_visto: string | null }) => {
      const { error } = await rpc("carbo_ml_posvenda_assumir", {
        p_tipo: a.tipo, p_ref: a.ref, p_seller: a.seller_id, p_dono_visto: a.dono_visto,
      });
      if (error) {
        const m = /mudou_de_dono:\s*(.*)/.exec(error.message);
        throw new Error(m ? `${m[1]} assumiu antes.` : error.message);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["ml-posvenda"] });
      qc.invalidateQueries({ queryKey: ["minha-fila"] });
    },
  });
}

/** Manda UMA mensagem ao ML (conversa do pedido ou reclamação). Quem relê o espelho é a função. */
export function useResponderML() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { tipo: TipoML; ref: string; seller_id: number; texto: string; destino?: string | null }) => {
      const res = await supabase.functions.invoke("ml-posvenda", {
        body: { acao: "responder", tipo: a.tipo, ref: a.ref, seller_id: a.seller_id, texto: a.texto, destino: a.destino ?? null },
      });
      if (res.error) {
        const ctx = (res.error as { context?: Response }).context;
        const corpo = ctx ? await ctx.json().catch(() => null) : null;
        throw new Error(corpo?.erro || res.error.message || "Não foi possível enviar.");
      }
      const d = res.data as { ok: boolean; erro?: string | null };
      if (!d?.ok) throw new Error(d?.erro || "O Mercado Livre recusou a mensagem.");
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["ml-posvenda"] });
      qc.invalidateQueries({ queryKey: ["minha-fila"] });
    },
  });
}
