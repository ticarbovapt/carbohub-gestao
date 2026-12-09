// ─────────────────────────────────────────────────────────────────────────────
// Escalar para o gestor (docs/atendimento-celula/PLANO.md, migração 20261225).
// O atendente escala; o gestor trata pela tela normal do item e marca resolvido.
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

/** Onde o item mora na tela (a lista e o aviso levam para lá). */
export function linkDoItem(origem: OrigemEscalado, ref: string) {
  switch (origem) {
    case "whatsapp": { const [n, w] = ref.split(":"); return `/conversas?numero=${n}&de=${w}`; }
    case "ml_reclamacao": return `/mercado-livre?reclamacao=${ref}`;
    case "ml_conversa": return `/mercado-livre?aba=mensagens&conversa=${ref}`;
    case "shopee_devolucao": return `/shopee?devolucao=${ref}`;
    case "shopee_conversa": return `/shopee?aba=mensagens&conversa=${ref}`;
  }
}

export function useEscaladoDe(origem: OrigemEscalado, ref: string | null) {
  return useQuery({
    queryKey: [...CHAVE, "de", origem, ref],
    enabled: !!ref,
    queryFn: async () => {
      const { data, error } = await rpc("carbo_atend_escalado_de", { p_origem: origem, p_ref: ref });
      if (error) throw new Error(error.message);
      return data as EscaladoDe;
    },
  });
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

export interface MeuEscalado {
  id: string; origem: OrigemEscalado; ref: string; titulo: string | null; detalhe: string | null; motivo: string;
  status: "aberto" | "resolvido" | "cancelado"; escalado_em: string; fechado_em: string | null;
  fechado_por_nome: string | null; nota: string | null;
}
export interface MeusEscalados {
  status: "aberto" | "fechado"; total: number; abertos: number; fechados: number | null;
  pagina: number; por_pagina: number; itens: MeuEscalado[]; item: MeuEscalado | null;
}

/**
 * O que EU escalei, com o retorno do gestor (migração 20261270). `id` traz
 * aquele escalado em destaque — o aviso "resolvido" abre nele.
 * ⚠️ Sem a função (front antes do SQL): cai na lista antiga, que para quem não
 * é gestor já é só o que a pessoa escalou; o destaque vem da própria página.
 */
export function useMeusEscalados(status: "aberto" | "fechado", pagina: number, id: string | null, eu: string | null) {
  return useQuery({
    queryKey: [...CHAVE, "meus", status, pagina, id],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_atend_escalados_meus",
        { p_status: status, p_pagina: pagina, p_por_pagina: 30, p_id: id || null });
      if (!error) return data as MeusEscalados;
      if (!/PGRST202|could not find the function/i.test(error.message)) throw new Error(error.message);
      const r = await rpc("carbo_atend_escalados_lista", { p_status: status, p_pagina: pagina, p_por_pagina: 30 });
      if (r.error) throw new Error(r.error.message);
      const l = r.data as ListaEscalados;
      const itens = l.itens.filter((e) => e.escalado_por === eu);
      return {
        status, total: l.gestor ? itens.length : l.total, abertos: l.abertos, fechados: null,
        pagina: l.pagina, por_pagina: l.por_pagina, itens, item: itens.find((e) => e.id === id) ?? null,
      } as MeusEscalados;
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

export function useEscalar() {
  return useMutacao(async (a: { origem: OrigemEscalado; ref: string; motivo: string }) => {
    const { error } = await rpc("carbo_atend_escalar", { p_origem: a.origem, p_ref: a.ref, p_motivo: a.motivo });
    if (error) throw new Error(error.message);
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
