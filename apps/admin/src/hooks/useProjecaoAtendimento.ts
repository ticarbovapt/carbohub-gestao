import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AoVivo } from "@/hooks/useAoVivo";
import type { CsatResumo } from "@/hooks/useCsat";
import type { ResumoMotivos } from "@/hooks/useMotivos";
import { hojeEmBrasilia } from "@/lib/projecaoFaturamento";
import { periodoDoCsat, periodosDasReclamacoes, type DiaDaProjecao, type PainelPosVenda } from "@/lib/projecaoAtendimento";

// ─────────────────────────────────────────────────────────────────────────────
// Atendimento para a tela de projeção. Só LEITURA:
//   carbo_atend_ao_vivo          quem espera agora, a equipe e a fila
//   carbo_projecao_atendimento   o dia × o dia útil anterior até a mesma hora,
//                                chegaram × respondidas por hora (20261310)
//   carbo_posvenda_painel        pós-venda agora e reclamações por assunto
//   carbo_atend_csat_resumo      satisfação (30 dias)
//   carbo_atend_tab_resumo       o que mais procuram (7 dias)
//
// ⚠️ Leituras próprias (chave "projecao-atendimento"), e não os hooks das telas:
//    aqui o ritmo depende de a tela estar em cena. Em cena: quem espera a cada
//    30 s e o dia a cada minuto; fora de cena, bem mais devagar. Ao ENTRAR em
//    cena os dois são relidos na hora: com 30 s por tela, o intervalo sozinho
//    deixaria a tela inteira com o dado de até 3 minutos atrás. Pós-venda e
//    reclamações mudam devagar: 5 min; o período anterior já fechou: 1 hora.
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
  const semana = periodoDoCsat(hoje, 7);
  const rec = periodosDasReclamacoes(hoje);

  const aoVivo = useQuery({
    queryKey: ["projecao-atendimento", "ao-vivo"],
    // a fila vem inteira (até 1.000): é dela que saem a divisão por canal e os prazos do marketplace
    queryFn: () => chamar<AoVivo>("carbo_atend_ao_vivo", { p_limite: 1000 }),
    refetchInterval: ativa ? 30_000 : 3 * 60_000,
    refetchIntervalInBackground: true,
  });
  const dia = useQuery({
    queryKey: ["projecao-atendimento", "dia"],
    queryFn: () => chamar<DiaDaProjecao>("carbo_projecao_atendimento", {}),
    refetchInterval: ativa ? 60_000 : 5 * 60_000,
    refetchIntervalInBackground: true,
    placeholderData: (antes) => antes,
  });
  const posvenda = useQuery({
    queryKey: ["projecao-atendimento", "posvenda", rec.atual.de, rec.atual.ate],
    queryFn: () => chamar<PainelPosVenda>("carbo_posvenda_painel", { p_de: rec.atual.de, p_ate: rec.atual.ate }),
    staleTime: 4 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: true,
    placeholderData: (antes) => antes,
  });
  const posvendaAntes = useQuery({
    queryKey: ["projecao-atendimento", "posvenda", rec.antes.de, rec.antes.ate],
    queryFn: () => chamar<PainelPosVenda>("carbo_posvenda_painel", { p_de: rec.antes.de, p_ate: rec.antes.ate }),
    staleTime: 30 * 60_000,
    refetchInterval: 60 * 60_000,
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
  const motivos = useQuery({
    queryKey: ["projecao-atendimento", "motivos", semana.de, semana.ate],
    queryFn: () => chamarSeExistir<ResumoMotivos>("carbo_atend_tab_resumo", { p_de: semana.de, p_ate: semana.ate, p_pessoa: null }),
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    refetchIntervalInBackground: true,
    placeholderData: (a) => a,
  });

  const relerAgora = aoVivo.refetch;
  const relerDia = dia.refetch;
  useEffect(() => {
    if (!ativa) return;
    relerAgora();
    relerDia();
  }, [ativa, relerAgora, relerDia]);

  return { hoje, aoVivo, dia, posvenda, posvendaAntes, csat, motivos };
}
