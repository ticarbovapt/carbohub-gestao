// Presença da equipe de atendimento (migração 20261290): quem está com o app
// Atendimento aberto agora e quanto tempo ficou online no dia.
// ⚠️ Leitura AUXILIAR: sem a função (front antes do SQL) devolve nulo e as
// telas seguem sem a linha de presença; ela nunca esvazia o Ao vivo.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { PresencaEquipe } from "@/lib/presencaAtendimento";

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>)(nome, args);

export function usePresencaEquipe(dia: string, aoVivo: boolean) {
  return useQuery({
    queryKey: ["atend-presenca", dia],
    queryFn: async (): Promise<PresencaEquipe | null> => {
      const { data, error } = await rpc("carbo_atend_presenca_resumo", { p_de: dia, p_ate: dia });
      if (error) {
        if (error.code === "PGRST202") return null;
        throw new Error(error.message);
      }
      return (data ?? null) as PresencaEquipe | null;
    },
    refetchInterval: aoVivo ? 60_000 : 10 * 60_000,
    staleTime: 20_000,
  });
}
