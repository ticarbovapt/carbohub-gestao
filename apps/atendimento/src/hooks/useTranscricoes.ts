/**
 * O texto do que foi falado nos áudios (20261337). Só IO; a tela é
 * `components/conversas/TranscricaoDoAudio.tsx`.
 *
 * ⚠️ Front antes do SQL: sem a tabela, as leituras voltam vazias e a conversa
 * fica como era (só o player).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface Transcricao {
  wamid: string;
  status: "pendente" | "feito" | "sem_fala" | "falhou";
  texto: string | null;
  erro: string | null;
  tentativas: number;
}

const semTabela = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));

/** A transcrição está ligada? (o botão "Transcrever" só aparece ligada) */
export function useTranscricaoLigada() {
  return useQuery({
    queryKey: ["wa-transcricao-ligada"],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase
        .from("carbo_wa_transcricao_config" as never).select("ativo").maybeSingle();
      if (error) {
        if (semTabela(error)) return false;
        throw error;
      }
      return !!(data as { ativo?: boolean } | null)?.ativo;
    },
  });
}

/**
 * As transcrições dos áudios da conversa aberta, por wamid.
 * `esperando` = há áudio recém-chegado ainda sem texto: relê de 15 em 15 s.
 */
export function useTranscricoes(wamids: string[], esperando: boolean) {
  const chave = [...wamids].sort().join(",");
  return useQuery({
    queryKey: ["wa-transcricoes", chave],
    enabled: wamids.length > 0,
    refetchInterval: esperando ? 15_000 : false,
    // Áudio novo muda a chave: o que já estava na tela não some enquanto relê.
    placeholderData: (antes) => antes,
    queryFn: async (): Promise<Map<string, Transcricao>> => {
      const mapa = new Map<string, Transcricao>();
      for (let i = 0; i < wamids.length; i += 100) {
        const { data, error } = await supabase
          .from("carbo_wa_transcricoes" as never)
          .select("wamid, status, texto, erro, tentativas")
          .in("wamid", wamids.slice(i, i + 100));
        if (error) {
          if (semTabela(error)) return mapa;
          throw error;
        }
        for (const t of (data ?? []) as unknown as Transcricao[]) mapa.set(t.wamid, t);
      }
      return mapa;
    },
  });
}

/** Pede a transcrição de UM áudio (o servidor confere quem pede). */
export function useTranscrever() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (wamid: string) => {
      const res = await supabase.functions.invoke("whatsapp-transcrever", { body: { wamid } });
      if (res.error) {
        const ctx = (res.error as { context?: Response }).context;
        const corpo = ctx ? await ctx.json().catch(() => null) : null;
        throw new Error(corpo?.detalhe || corpo?.error || res.error.message || "Não foi possível transcrever.");
      }
      return res.data as { ok: boolean; texto?: string; sem_fala?: boolean; ja?: boolean };
    },
    onSettled: () => { qc.invalidateQueries({ queryKey: ["wa-transcricoes"] }); },
  });
}
