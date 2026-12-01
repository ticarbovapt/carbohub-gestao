// ─────────────────────────────────────────────────────────────────────────────
// Painel da célula de atendimento (Admin). Plano: docs/atendimento-celula/PLANO.md
// (Etapa 4). Uma função do banco (`carbo_atend_celula_painel`, 20261218) devolve
// tudo agregado por pessoa e por semana; a tela só divide e formata. Erro SOBE.
// ─────────────────────────────────────────────────────────────────────────────
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface LinhaCelula {
  semana: string; chave: string;
  respondidas: number; primeiras: number; dentro_meta: number;
  tmr_util_mediana: number | null; tmr_util_p90: number | null; tmr_mediana: number | null;
  pedem: number; pedem_encerradas: number; sla_base: number; perdidas: number; fechadas_sem_resposta: number;
  fcr: number; fcr_base: number; mensagens: number; falharam: number;
  resolvidas: number; resolvidas_maduras: number; reabertas_maduras: number;
  casos_abertos: number; casos_encerrados: number; caso_horas_mediana: number | null;
  reembolsos: number; reembolsos_valor: number;
  monit_avaliadas: number; monit_media: number | null; monit_falhas: number;
  /** Respostas que SAÍRAM pelo sistema no Mercado Livre e na Shopee (20261242). */
  mkt_respondidas: number; mkt_ml: number; mkt_shopee: number; mkt_tmr_util_mediana: number | null;
}
export interface PessoaCelula {
  user_id: string; nome: string; avatar_url: string | null; papel: "atendente" | "lider" | null;
  ativo: boolean | null; na_equipe: boolean;
}
export interface PainelCelula {
  gerado_em: string; hoje: string; semanas: string[];
  config: { meta_resposta_min: number; meta_sla_pct: number; hora_inicio: string; hora_fim: string };
  numeros: { id: string; rotulo: string }[]; numero: string | null;
  pessoas: PessoaCelula[]; linhas: LinhaCelula[];
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

export function usePainelCelula(f: { semanas: number; numero: string }) {
  return useQuery({
    queryKey: ["atend-celula-painel", f],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_atend_celula_painel", { p_ate: null, p_semanas: f.semanas, p_numero: f.numero || null });
      if (error) throw new Error(error.message);
      const d = data as PainelCelula;
      // Front antes do SQL (20261242): sem as colunas do marketplace, vale zero.
      return { ...d, linhas: d.linhas.map((l) => ({
        mkt_respondidas: 0, mkt_ml: 0, mkt_shopee: 0, mkt_tmr_util_mediana: null, ...l })) };
    },
    placeholderData: keepPreviousData,
    refetchInterval: 5 * 60_000,
  });
}
