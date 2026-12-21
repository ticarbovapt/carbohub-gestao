// Jornada da equipe de atendimento (migração 20261291): por pessoa e dia, o
// tempo com o app aberto dentro e fora da jornada cadastrada e as mensagens
// enviadas dentro e fora dela.
// ⚠️ Sem a função (front antes do SQL) devolve nulo e a seção some; outro erro
// aparece na tela.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { JornadaEquipe } from "@/lib/jornadaAtendimento";

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>)(nome, args);

export function useJornadaEquipe(de: string, ate: string) {
  return useQuery({
    queryKey: ["atend-jornada", de, ate],
    queryFn: async (): Promise<JornadaEquipe | null> => {
      const { data, error } = await rpc("carbo_atend_jornada", { p_de: de, p_ate: ate });
      if (error) {
        if (error.code === "PGRST202") return null;
        throw new Error(error.message);
      }
      return (data ?? null) as JornadaEquipe | null;
    },
    refetchInterval: 60_000,
    staleTime: 20_000,
  });
}
