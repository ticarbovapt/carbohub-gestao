// ─────────────────────────────────────────────────────────────────────────────
// Shopee → devoluções/reembolsos e chat do vendedor (Etapa 6b da célula,
// docs/atendimento-celula/PLANO.md). LÊ o espelho `shopee_posvenda_*` (cron
// `shopee-posvenda-15min`), ASSUME (dono) e, na 6c, RESPONDE pelo chat
// (`shopee-posvenda`, acao "responder", com o JWT de quem clicou).
// ⚠️ Funções jsonb, paginadas no banco; erro SOBE (nunca vira lista vazia).
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type AbaShopee = "abertas" | "devolucoes" | "mensagens";

export interface PedidoShopee {
  produtos: string | null; unidades: number | null; total: number | null; status: string | null;
  comprado_em: string | null; comprador: string | null;
}
interface Dono { responsavel: string | null; responsavel_nome: string | null }
export interface DevolucaoShopee extends Dono {
  return_sn: string; order_sn: string | null; status: string | null; negociacao: string | null; prova: string | null;
  motivo: string | null; texto_motivo: string | null; valor: number | null; moeda: string | null;
  criada_em: string | null; atualizada_em: string | null; prazo: string | null; esperando: boolean;
  comprador: string | null; itens: string | null; pedido: PedidoShopee | null;
}
export interface ConversaShopee extends Dono {
  conversation_id: string; comprador: string | null; nao_lidas: number; mensagens: number;
  ultima_em: string | null; ultima_texto: string | null; ultima_de_vendedor: boolean | null;
  esperando: boolean; ultimo_comprador_em: string | null; pedido_sn: string | null; pedido: PedidoShopee | null;
  /** Da 20261307 em diante. */
  situacao?: string | null; ultima_tipo?: string | null; produto?: string | null;
  tratada_em?: string | null; tratada_motivo?: string | null;
}
export type SituacaoFiltro = "" | "responder" | "nao_lidas" | "tratadas";
export interface ListaShopee {
  aba: AbaShopee; total: number; pagina: number; por_pagina: number;
  itens: (DevolucaoShopee | ConversaShopee)[];
  contagens: { abertas: number; esperando: number; devolucoes: number; mensagens: number;
    esperando_conversas: number; nao_lidas: number; tratadas?: number };
  sincronizacao: { em: string; ok: boolean; erro: string | null } | null;
  eu: string | null;
}
export interface DevolucaoDetalheShopee extends Omit<DevolucaoShopee, "itens"> {
  solucao: string | null; precisa_envio: boolean | null; rastreio: string | null; fotos: number; videos: number;
  itens: { nome: string | null; quantidade: number | null; preco: number | null; sku: string | null }[];
  eu: string | null;
  conversa: { conversation_id: string; mensagens: number } | null;
}
export interface ConversaDetalheShopee extends Dono {
  conversation_id: string; comprador: string | null; nao_lidas: number; verificado_em: string | null;
  pedido_sn: string | null; pedido: PedidoShopee | null; esperando: boolean; eu: string | null;
  /** Ausentes antes da 20261223. */
  responder_ativo?: boolean; max_caracteres?: number;
  devolucoes: { return_sn: string; status: string | null; motivo: string | null }[];
  mensagens: { id: string; de_vendedor: boolean | null; tipo: string | null; texto: string | null; em: string | null;
    produto?: string | null; pedido_sn?: string | null; automatica?: boolean | null }[];
  /** Da 20261307 em diante. */
  situacao?: string | null; ultimo_comprador_em?: string | null; tratada_em?: string | null; tratada_motivo?: string | null;
  tratada_por_nome?: string | null; bloqueada_em?: string | null;
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>)(nome, args);

/** Chama a função `shopee-posvenda` com o JWT de quem clicou; o erro vem em português. */
async function funcao<T>(body: Record<string, unknown>, padrao: string): Promise<T> {
  const res = await supabase.functions.invoke("shopee-posvenda", { body });
  if (res.error) {
    const ctx = (res.error as { context?: Response }).context;
    const corpo = ctx ? await ctx.json().catch(() => null) : null;
    throw new Error(corpo?.erro || res.error.message || padrao);
  }
  const d = res.data as { ok?: boolean; erro?: string | null } & T;
  if (!d?.ok) throw new Error(d?.erro || padrao);
  return d;
}

export const POR_PAGINA_SHOPEE = 50;

export function useListaShopee(aba: AbaShopee, busca: string, pagina: number, dono: string, situacao: SituacaoFiltro = "") {
  return useQuery({
    queryKey: ["shopee-posvenda", "lista", aba, busca, pagina, dono, situacao],
    queryFn: async () => {
      const base = { p_aba: aba, p_busca: busca || null, p_pagina: pagina, p_por_pagina: POR_PAGINA_SHOPEE, p_dono: dono || null };
      let r = await rpc("carbo_shopee_posvenda_lista", aba === "mensagens" && situacao ? { ...base, p_situacao: situacao } : base);
      // Antes da 20261307 a função não conhece `p_situacao`: vai sem o filtro.
      if (r.error?.code === "PGRST202" && situacao) r = await rpc("carbo_shopee_posvenda_lista", base);
      if (r.error) throw new Error(r.error.message);
      return r.data as ListaShopee;
    },
    placeholderData: keepPreviousData,
    refetchInterval: 120_000,
  });
}

export function useDevolucaoShopee(sn: string | null) {
  return useQuery({
    queryKey: ["shopee-posvenda", "devolucao", sn],
    enabled: !!sn,
    queryFn: async () => {
      const { data, error } = await rpc("carbo_shopee_posvenda_devolucao", { p_return_sn: sn });
      if (error) throw new Error(error.message);
      return data as DevolucaoDetalheShopee;
    },
  });
}

export function useConversaShopee(id: string | null) {
  return useQuery({
    queryKey: ["shopee-posvenda", "conversa", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await rpc("carbo_shopee_posvenda_conversa", { p_conversa: id });
      if (error) throw new Error(error.message);
      return data as ConversaDetalheShopee;
    },
  });
}

/** A pessoa vira dona. Trava pelo dono que a tela mostrava (o banco recusa se mudou). */
export function useAssumirShopee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { tipo: "devolucao" | "conversa"; ref: string; dono_visto: string | null }) => {
      const { error } = await rpc("carbo_shopee_posvenda_assumir", { p_tipo: a.tipo, p_ref: a.ref, p_dono_visto: a.dono_visto });
      if (error) {
        const m = /mudou_de_dono:\s*(.*)/.exec(error.message);
        throw new Error(m ? `${m[1]} assumiu antes.` : error.message);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["shopee-posvenda"] });
      qc.invalidateQueries({ queryKey: ["minha-fila"] });
    },
  });
}

/** Manda UMA mensagem ao comprador pelo chat da Shopee. Quem relê as mensagens é a função. */
export function useResponderShopee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { conversation_id: string; texto: string }) => {
      await funcao({ acao: "responder", conversation_id: a.conversation_id, texto: a.texto }, "A Shopee recusou a mensagem.");
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["shopee-posvenda"] });
      qc.invalidateQueries({ queryKey: ["minha-fila"] });
      qc.invalidateQueries({ queryKey: ["atend-canais-pendentes"] });
    },
  });
}

/** Relê na Shopee, AGORA, a lista de conversas (`conversation_id` vazio) ou as mensagens de uma.
 *  A função segura o excesso (não relê o que leu há segundos) e nunca derruba a tela: falhou, fica o espelho. */
export function useAtualizarShopee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (conversation_id?: string) => {
      try { return await funcao<{ pulou?: boolean }>({ acao: "atualizar", conversation_id: conversation_id ?? null }, "Não foi possível atualizar."); }
      catch (e) {
        // Função antiga (sem a ação) ou Shopee fora: a tela segue com o espelho do robô.
        if (/ação desconhecida/i.test((e as Error).message)) return { pulou: true };
        throw e;
      }
    },
    onSuccess: (r, conversation_id) => {
      if (r?.pulou) return;
      qc.invalidateQueries({ queryKey: conversation_id ? ["shopee-posvenda", "conversa", conversation_id] : ["shopee-posvenda", "lista"] });
      qc.invalidateQueries({ queryKey: ["atend-canais-pendentes"] });
    },
  });
}

/** Tira a conversa da fila (com o motivo) ou devolve. Tratar também marca como lida na Shopee. */
export function useTratarShopee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { conversation_id: string; motivo?: string; desfazer?: boolean }) => {
      try {
        await funcao({ acao: "tratar", conversation_id: a.conversation_id, motivo: a.motivo ?? null, desfazer: !!a.desfazer }, "Não foi possível gravar.");
      } catch (e) {
        if (!/ação desconhecida/i.test((e as Error).message)) throw e;
        // Função antiga no ar: grava direto no banco (sem marcar como lida lá).
        const { error } = await rpc("carbo_shopee_posvenda_conversa_tratar", {
          p_conversa: a.conversation_id, p_motivo: a.motivo ?? null, p_desfazer: !!a.desfazer });
        if (error) throw new Error(error.message);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["shopee-posvenda"] });
      qc.invalidateQueries({ queryKey: ["minha-fila"] });
      qc.invalidateQueries({ queryKey: ["atend-canais-pendentes"] });
    },
  });
}

/** Marca a conversa como lida no painel da Shopee. */
export function useMarcarLidaShopee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (conversation_id: string) => {
      await funcao({ acao: "lida", conversation_id }, "A Shopee não marcou como lida.");
    },
    onSettled: () => { qc.invalidateQueries({ queryKey: ["shopee-posvenda"] }); },
  });
}

export type OperacaoDevolucao = "aceitar" | "propor" | "aceitar_proposta" | "contestar";

/** O que a Shopee deixa fazer com a devolução agora (só gestor; só leitura). */
export function useOpcoesDevolucao(sn: string | null, ativo: boolean) {
  return useQuery({
    queryKey: ["shopee-posvenda", "opcoes", sn],
    enabled: !!sn && ativo,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await supabase.functions.invoke("shopee-posvenda", { body: { acao: "devolucao", return_sn: sn, operacao: "opcoes" } });
      if (res.error) throw new Error(res.error.message);
      const d = res.data as { ok: boolean; erro?: string; solucoes?: { ok: boolean; r?: Record<string, unknown>; erro?: string };
        motivos?: { ok: boolean; r?: Record<string, unknown>; erro?: string } };
      if (!d?.ok) throw new Error(d?.erro || "Não foi possível ler as opções.");
      return d;
    },
  });
}

/** Decisão do GESTOR na devolução (aceitar = reembolso). Vai UMA vez à Shopee. */
export function useAcaoDevolucao() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { return_sn: string; operacao: OperacaoDevolucao; solucao?: number; valor?: number;
      motivo_id?: number; texto?: string; email?: string }) => {
      const res = await supabase.functions.invoke("shopee-posvenda", { body: { acao: "devolucao", ...a } });
      if (res.error) {
        const ctx = (res.error as { context?: Response }).context;
        const corpo = ctx ? await ctx.json().catch(() => null) : null;
        throw new Error(corpo?.erro || res.error.message || "Não foi possível enviar.");
      }
      const d = res.data as { ok: boolean; erro?: string | null };
      if (!d?.ok) throw new Error(d?.erro || "A Shopee recusou.");
    },
    onSettled: () => { qc.invalidateQueries({ queryKey: ["shopee-posvenda"] }); },
  });
}
