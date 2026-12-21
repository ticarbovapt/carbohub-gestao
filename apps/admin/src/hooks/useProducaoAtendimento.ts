// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Ao vivo: a PRODUÇÃO DO DIA por pessoa (migração
// 20261285, `carbo_atend_producao`). As contas são as do Resumo das Conversas
// (`carbo_atendimento_painel`), em TODOS os números, com o recorte por número.
// ⚠️ Erro SOBE (a tela mostra); nunca vira lista vazia.
// ─────────────────────────────────────────────────────────────────────────────
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface ProducaoNumero {
  id: string; rotulo: string; celula: boolean;
  /** Rodadas do dia que pediam resposta, as respondidas e as que ainda esperam. */
  pedem: number; respondidas: number; aguardando: number;
  mensagens: number;
}
export interface ProducaoPorNumero {
  numero_id: string; mensagens: number; conversas: number; respondidas: number; resolvidas: number;
}
export interface ProducaoPessoa {
  /** uuid do perfil, ou "nome:<nome>" para mensagem antiga sem id. */
  chave: string; nome: string | null; avatar_url: string | null;
  papel: "atendente" | "lider" | null; na_equipe: boolean;
  respondidas: number; dentro_meta: number;
  tmr_mediana: number | null; tmr_util_mediana: number | null;
  mensagens: number; falharam: number; conversas: number;
  primeira_hora: string | null; ultima_hora: string | null;
  resolvidas: number; mkt_ml: number; mkt_shopee: number;
  /** hora do dia (0–23, Brasília) → mensagens enviadas. */
  por_hora: Record<string, number>;
  por_numero: ProducaoPorNumero[];
  /** Minutos em pausa no período, só dentro do horário de atendimento (20261288). */
  pausa_min?: number;
}
export interface Producao {
  gerado_em: string; de: string; ate: string;
  config: { meta_resposta_min: number; hora_inicio: string; hora_fim: string };
  numeros: ProducaoNumero[];
  pessoas: ProducaoPessoa[];
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

export function useProducaoAtendimento(dia: string, aoVivo: boolean) {
  return useQuery({
    queryKey: ["atend-producao", dia],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_atend_producao", { p_de: dia, p_ate: dia });
      if (error) throw new Error(error.message);
      return data as Producao;
    },
    placeholderData: keepPreviousData,
    // Hoje anda; o dia fechado não muda (relê só para pegar correção tardia).
    refetchInterval: aoVivo ? 60_000 : 10 * 60_000,
    refetchOnWindowFocus: aoVivo,
  });
}
