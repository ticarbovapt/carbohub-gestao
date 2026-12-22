import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { hojeEmBrasilia, normalizarLinhas, periodosDoMes, type LinhaFat } from "@/lib/projecaoFaturamento";

// ─────────────────────────────────────────────────────────────────────────────
// Faturamento do mês para a tela de projeção. Só LEITURA
// (`carbo_projecao_faturamento`, 20261294).
//
// Duas leituras, porque mudam em ritmos diferentes:
//   o mês corrente (dia 1 até hoje)   a cada minuto enquanto a tela está em cena
//   o mês anterior inteiro            de hora em hora (já fechou)
// ⚠️ Fica FORA do `useProjecaoAoVivo`: a função lê as notas do mês inteiro, e
//    reler a cada pedido que muda seria custo sem ganho — a nota entra em até
//    um minuto com a tela em cena, e na hora em que a tela volta.
// ─────────────────────────────────────────────────────────────────────────────

const db = supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: any; error: any }> };

async function ler(de: string, ate: string): Promise<LinhaFat[]> {
  const { data, error } = await db.rpc("carbo_projecao_faturamento", { p_de: de, p_ate: ate });
  if (error) throw error;
  return normalizarLinhas(data?.linhas);
}

export function useProjecaoFaturamento(ativa: boolean) {
  // a TV fica dias aberta: o dia (e o mês) viram sozinhos
  const [hoje, setHoje] = useState(() => hojeEmBrasilia());
  useEffect(() => {
    const t = setInterval(() => setHoje((h) => { const n = hojeEmBrasilia(); return n === h ? h : n; }), 60_000);
    return () => clearInterval(t);
  }, []);
  const p = periodosDoMes(hoje);

  const atual = useQuery({
    queryKey: ["projecao-faturamento", p.atual.de, p.atual.ate],
    queryFn: () => ler(p.atual.de, p.atual.ate),
    refetchInterval: ativa ? 60_000 : 5 * 60_000,
    refetchIntervalInBackground: true,
    placeholderData: (antes) => antes,
  });
  const anterior = useQuery({
    queryKey: ["projecao-faturamento", p.anterior.de, p.anterior.ate],
    queryFn: () => ler(p.anterior.de, p.anterior.ate),
    staleTime: 30 * 60_000,
    refetchInterval: 60 * 60_000,
    refetchIntervalInBackground: true,
  });

  return { hoje, periodos: p, atual, anterior };
}
