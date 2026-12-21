import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** A chave do cache — a tela de Conversas a atualiza com a contagem que ela já tem. */
export const CHAVE_NAO_LIDAS_POR_NUMERO = ["wa-nao-lidas-por-numero"] as const;

/**
 * Quantas conversas estão NÃO LIDAS em cada número (a bolinha do menu).
 *
 * ⚠️ Desde 21/12/2026 a bolinha conta as NÃO LIDAS, não as abertas (dono do
 * processo: "a ideia é sempre ter zero não lidas; não adianta ter 0 abertas e
 * 100 não lidas"). Vem do BANCO (`carbo_wa_nao_lidas_por_numero`, 20261286),
 * ESPELHO da aba "Não lidas" (`conversaDoResumo` + `conversaNaoLida`) — e não
 * da lista da tela, porque o menu aparece em todas as páginas do app e baixar
 * a caixa inteira em cada uma não escala.
 *
 * ⚠️ Sem a função (front antes do SQL) ou com erro, devolve `undefined` e o
 * menu fica SEM bolinha — nunca "0", que diria "está tudo lido".
 */
export function useNaoLidasPorNumero() {
  return useQuery({
    queryKey: CHAVE_NAO_LIDAS_POR_NUMERO,
    queryFn: async (): Promise<Record<string, number>> => {
      const { data, error } = await (supabase as any).rpc("carbo_wa_nao_lidas_por_numero");
      if (error) throw error;
      return (data ?? {}) as Record<string, number>;
    },
    // Rede de segurança: na tela de Conversas a contagem é atualizada na hora.
    refetchInterval: 120_000,
    staleTime: 30_000,
    retry: 1,
  });
}

/**
 * Grava que a pessoa viu o aviso de conversas paradas (`carbo_wa_aviso_ciente`):
 * quem, quando, quantas havia e o que fez. Falha só vai ao console — o aviso
 * não pode travar a caixa.
 */
export async function registrarAvisoCiente(r: {
  numero_id: string;
  sem_resposta: number;
  sem_resolver: number;
  acao: "ciente" | "ver_sem_resposta" | "ver_sem_resolver";
}) {
  const { error } = await (supabase as any).from("carbo_wa_aviso_ciente").insert(r);
  if (error) console.warn("[conversas] não registrou o 'ciente':", error.message);
}

/**
 * Quando ESTA pessoa viu o aviso de conversas paradas neste número pela última
 * vez (`carbo_wa_aviso_ciente`). O aviso volta no máximo de hora em hora.
 * ⚠️ Falha ⇒ `undefined` (quem chama decide pela marca local do navegador).
 */
export async function ultimoAvisoParadas(numeroId: string, userId: string): Promise<string | null | undefined> {
  const { data, error } = await (supabase as any).from("carbo_wa_aviso_ciente")
    .select("em").eq("numero_id", numeroId).eq("user_id", userId)
    .order("em", { ascending: false }).limit(1);
  if (error) { console.warn("[conversas] último aviso ilegível:", error.message); return undefined; }
  return data?.[0]?.em ?? null;
}
