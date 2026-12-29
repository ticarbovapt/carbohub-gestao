import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AntesDeEnviar, AvisosDaCaixa } from "@/lib/emAtendimento";

/**
 * Quem atende o quê agora e quais conversas têm recado em destaque
 * (20261334). Uma leitura por número; o ao vivo só manda reler.
 *
 * ⚠️ Sem a migração (PGRST202) devolve nulo e a tela segue como antes.
 */
const semFuncao = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "PGRST202" || /could not find the function/i.test(e.message ?? ""));

/**
 * ⚠️ `aoVivo` só na PÁGINA: a conversa aberta lê a mesma consulta (mesma chave)
 * sem abrir um segundo canal com o mesmo nome.
 */
export function useAvisosDaCaixa(numeroId: string | null | undefined, aoVivo = true) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!numeroId || !aoVivo) return;
    let relendo: ReturnType<typeof setTimeout> | null = null;
    const reler = () => {
      if (relendo) return;
      relendo = setTimeout(() => {
        relendo = null;
        qc.invalidateQueries({ queryKey: ["wa-avisos-da-caixa", numeroId] });
      }, 400);
    };
    const canal = supabase
      .channel(`wa-em-atendimento-${numeroId}`)
      .on("postgres_changes" as never,
          { event: "*", schema: "public", table: "carbo_wa_em_atendimento", filter: `numero_id=eq.${numeroId}` } as never,
          reler)
      .on("postgres_changes" as never,
          { event: "UPDATE", schema: "public", table: "carbo_wa_notas" } as never,
          reler)
      .subscribe();
    return () => {
      if (relendo) clearTimeout(relendo);
      supabase.removeChannel(canal);
    };
  }, [qc, numeroId, aoVivo]);

  return useQuery({
    queryKey: ["wa-avisos-da-caixa", numeroId ?? null],
    enabled: !!numeroId,
    refetchInterval: 60_000,
    queryFn: async (): Promise<AvisosDaCaixa | null> => {
      const { data, error } = await (supabase as any).rpc("carbo_wa_caixa_avisos", { p_numero: numeroId });
      if (semFuncao(error)) return null;
      if (error) throw error;
      return {
        minutos: Number(data?.minutos ?? 10),
        atendendo: (data?.atendendo ?? []) as AvisosDaCaixa["atendendo"],
        destaques: (data?.destaques ?? []) as AvisosDaCaixa["destaques"],
      };
    },
  });
}

/** Fico com a conversa (ou renovo). Falha é muda: não pode atrapalhar quem escreve. */
export async function baterEmAtendimento(numeroId: string, waId: string, forcar = false): Promise<void> {
  try {
    await (supabase as any).rpc("carbo_wa_em_atendimento_bater",
      { p_numero: numeroId, p_wa_id: waId, p_forcar: forcar });
  } catch { /* aviso entre colegas: sem ele o envio segue */ }
}

export async function soltarEmAtendimento(numeroId: string, waId: string): Promise<void> {
  try {
    await (supabase as any).rpc("carbo_wa_em_atendimento_soltar", { p_numero: numeroId, p_wa_id: waId });
  } catch { /* vence sozinha */ }
}

/**
 * Pergunta ao banco, logo antes de enviar, se há alguém na frente.
 * ⚠️ Erro devolve nulo (deixa enviar): o aviso nunca pode impedir a resposta.
 */
export async function antesDeEnviar(numeroId: string, waId: string): Promise<AntesDeEnviar | null> {
  try {
    const { data, error } = await (supabase as any).rpc("carbo_wa_antes_de_enviar",
      { p_numero: numeroId, p_wa_id: waId });
    if (error) return null;
    return (data ?? null) as AntesDeEnviar | null;
  } catch {
    return null;
  }
}

export function useDestacarNota() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, destaque }: { id: string; wa_id: string; destaque: boolean }) => {
      const { error } = await (supabase as any).rpc("carbo_wa_nota_destacar",
        { p_id: id, p_destaque: destaque });
      if (semFuncao(error)) throw new Error("O destaque do recado ainda não está disponível.");
      if (error) throw new Error(error.message);
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["wa-notas", v.wa_id] });
      qc.invalidateQueries({ queryKey: ["wa-avisos-da-caixa"] });
    },
  });
}
