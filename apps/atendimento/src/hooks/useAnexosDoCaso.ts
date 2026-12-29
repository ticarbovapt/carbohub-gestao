import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * Arquivos da conversa anexados a um caso de pós-venda (20261335).
 *
 * ⚠️ O anexo é uma REFERÊNCIA à mensagem (wamid + id da mídia): o arquivo fica
 * no cofre das conversas e chega pela mesma `whatsapp-midia-baixar` do balão.
 */
export interface AnexoDoCaso {
  id: string;
  wamid: string;
  midia_id: string;
  mime: string | null;
  tipo: string | null;
  nome: string | null;
  direcao: "entrada" | "saida" | null;
  ocorrido_em: string | null;
  numero_id: string | null;
  wa_id: string | null;
  anexado_por_nome: string | null;
  anexado_em: string;
}

const db = supabase as any;
const semFuncao = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "PGRST202" || /could not find the function/i.test(e.message ?? ""));

export function useAnexosDoCaso(casoId: string | null | undefined) {
  return useQuery({
    queryKey: ["posvenda-caso-anexos", casoId ?? null],
    enabled: !!casoId,
    queryFn: async (): Promise<AnexoDoCaso[]> => {
      const { data, error } = await db.rpc("carbo_posvenda_caso_anexos_lista", { p_caso: casoId });
      if (semFuncao(error)) return [];
      if (error) throw error;
      return (data ?? []) as AnexoDoCaso[];
    },
  });
}

export function useAnexarAoCaso() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ caso, wamids }: { caso: string; wamids: string[] }) => {
      const { data, error } = await db.rpc("carbo_posvenda_caso_anexar", { p_caso: caso, p_wamids: wamids });
      if (semFuncao(error)) throw new Error("Os anexos do caso ainda não estão disponíveis.");
      if (error) throw new Error(error.message);
      return data as { anexados: number; ja_estavam: number; sem_arquivo: number };
    },
    onSettled: (_d, _e, v) => {
      qc.invalidateQueries({ queryKey: ["posvenda-caso-anexos", v.caso] });
      qc.invalidateQueries({ queryKey: ["posvenda_casos"] });
    },
  });
}

export function useRemoverAnexoDoCaso() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id }: { id: string; caso: string }) => {
      const { error } = await db.rpc("carbo_posvenda_caso_anexo_remover", { p_id: id });
      if (error) throw new Error(error.message);
    },
    onSettled: (_d, _e, v) => { qc.invalidateQueries({ queryKey: ["posvenda-caso-anexos", v.caso] }); },
  });
}

/** Foto e vídeo são para OLHAR; o resto é arquivo para abrir. */
export const ehVisual = (tipo: string | null | undefined) => tipo === "image" || tipo === "video" || tipo === "sticker";

/** O que faz sentido anexar a um caso: foto, vídeo e documento (áudio e figurinha ficam de fora). */
export const anexavel = (tipo: string | null | undefined) =>
  tipo === "image" || tipo === "video" || tipo === "document";
