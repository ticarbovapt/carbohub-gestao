import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AoVivo, SerieEsperando } from "@/hooks/useAoVivo";
import type { CsatResumo } from "@/hooks/useCsat";
import type { ResumoMotivos } from "@/hooks/useMotivos";
import type { Producao } from "@/hooks/useProducaoAtendimento";
import { hojeEmBrasilia } from "@/lib/projecaoFaturamento";
import { diaDeComparacao, periodoDoCsat } from "@/lib/projecaoAtendimento";

// ─────────────────────────────────────────────────────────────────────────────
// Atendimento para a tela de projeção. Só LEITURA, das MESMAS funções do
// Admin → Atendimento (Ao vivo, Produção do dia, CSAT, a série do "esperando"
// e os Motivos) — nenhuma conta nova.
//
// ⚠️ Leituras próprias (chave "projecao-atendimento"), e não os hooks das telas:
//    aqui o ritmo depende de a tela estar em cena. Em cena: quem espera a cada
//    30 s e o dia a cada minuto; fora de cena, bem mais devagar. Ao ENTRAR em
//    cena os dois são relidos na hora: com 30 s por tela, o intervalo sozinho
//    deixaria a tela inteira com o dado de até 3 minutos atrás. O CSAT, os
//    motivos e a série mudam pouco: de 10 a 15 minutos. O dia de comparação
//    (ontem) já fechou: de hora em hora.
// ─────────────────────────────────────────────────────────────────────────────

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>)(nome, args);

async function chamar<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}
/** Leitura que pode não existir ainda no banco (front antes do SQL): devolve nulo e o bloco some. */
async function chamarSeExistir<T>(nome: string, args: Record<string, unknown>): Promise<T | null> {
  const { data, error } = await rpc(nome, args);
  if (error) {
    if (error.code === "PGRST202") return null;
    throw new Error(error.message);
  }
  return data as T;
}

export function useProjecaoAtendimento(ativa: boolean) {
  // a TV fica dias aberta: o dia vira sozinho
  const [hoje, setHoje] = useState(() => hojeEmBrasilia());
  useEffect(() => {
    const t = setInterval(() => setHoje((h) => { const n = hojeEmBrasilia(); return n === h ? h : n; }), 60_000);
    return () => clearInterval(t);
  }, []);
  const csatPeriodo = periodoDoCsat(hoje);
  const comparar = diaDeComparacao(hoje);
  const semana = periodoDoCsat(hoje, 7);

  const aoVivo = useQuery({
    queryKey: ["projecao-atendimento", "ao-vivo"],
    // a fila vem inteira (até 1.000) só para dividir quem espera por canal
    queryFn: () => chamar<AoVivo>("carbo_atend_ao_vivo", { p_limite: 1000 }),
    refetchInterval: ativa ? 30_000 : 3 * 60_000,
    refetchIntervalInBackground: true,
  });
  const producao = useQuery({
    queryKey: ["projecao-atendimento", "producao", hoje],
    queryFn: () => chamar<Producao>("carbo_atend_producao", { p_de: hoje, p_ate: hoje }),
    refetchInterval: ativa ? 60_000 : 5 * 60_000,
    refetchIntervalInBackground: true,
    placeholderData: (antes) => antes,
  });
  const csat = useQuery({
    queryKey: ["projecao-atendimento", "csat", csatPeriodo.de, csatPeriodo.ate],
    queryFn: () => chamar<CsatResumo>("carbo_atend_csat_resumo", { p_de: csatPeriodo.de, p_ate: csatPeriodo.ate, p_pessoa: null, p_numero: null }),
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    refetchIntervalInBackground: true,
    placeholderData: (antes) => antes,
  });

  const antes = useQuery({
    queryKey: ["projecao-atendimento", "producao", comparar.dia],
    queryFn: () => chamar<Producao>("carbo_atend_producao", { p_de: comparar.dia, p_ate: comparar.dia }),
    staleTime: 30 * 60_000,
    refetchInterval: 60 * 60_000,
    refetchIntervalInBackground: true,
    placeholderData: (a) => a,
  });
  const serie = useQuery({
    queryKey: ["projecao-atendimento", "serie"],
    queryFn: () => chamarSeExistir<SerieEsperando>("carbo_atend_esperando_serie", { p_dias: 14 }),
    staleTime: 5 * 60_000,
    refetchInterval: 15 * 60_000,
    refetchIntervalInBackground: true,
  });
  const motivos = useQuery({
    queryKey: ["projecao-atendimento", "motivos", semana.de, semana.ate],
    queryFn: () => chamarSeExistir<ResumoMotivos>("carbo_atend_tab_resumo", { p_de: semana.de, p_ate: semana.ate, p_pessoa: null }),
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    refetchIntervalInBackground: true,
    placeholderData: (a) => a,
  });

  const relerAgora = aoVivo.refetch;
  const relerDia = producao.refetch;
  useEffect(() => {
    if (!ativa) return;
    relerAgora();
    relerDia();
  }, [ativa, relerAgora, relerDia]);

  return { hoje, comparar, aoVivo, producao, antes, csat, serie, motivos };
}
