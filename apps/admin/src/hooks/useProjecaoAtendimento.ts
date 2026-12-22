import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AoVivo } from "@/hooks/useAoVivo";
import type { CsatResumo } from "@/hooks/useCsat";
import type { Producao } from "@/hooks/useProducaoAtendimento";
import { hojeEmBrasilia } from "@/lib/projecaoFaturamento";
import { periodoDoCsat } from "@/lib/projecaoAtendimento";

// ─────────────────────────────────────────────────────────────────────────────
// Atendimento para a tela de projeção. Só LEITURA, das MESMAS funções do
// Admin → Atendimento (Ao vivo, Produção do dia e CSAT) — nenhuma conta nova.
//
// ⚠️ Leituras próprias (chave "projecao-atendimento"), e não os hooks das telas:
//    aqui o ritmo depende de a tela estar em cena. Em cena: quem espera a cada
//    30 s e o dia a cada minuto; fora de cena, bem mais devagar. O CSAT muda
//    pouco: de 10 em 10 minutos.
// ─────────────────────────────────────────────────────────────────────────────

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

async function chamar<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(nome, args);
  if (error) throw new Error(error.message);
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

  const aoVivo = useQuery({
    queryKey: ["projecao-atendimento", "ao-vivo"],
    queryFn: () => chamar<AoVivo>("carbo_atend_ao_vivo", { p_limite: 100 }),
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

  return { hoje, aoVivo, producao, csat };
}
