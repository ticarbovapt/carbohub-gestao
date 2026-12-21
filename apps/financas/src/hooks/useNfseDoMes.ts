import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { normalizarNfse, type NotaDoMes } from "@/lib/nfsDoMes";
import { baixarXmlNfse } from "@/hooks/useNfse";
import { baixarXmlEmissaoNfse } from "@/hooks/useComissao";

const db = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: any; error: any }>;
  from: (t: string) => any;
};

/**
 * As NFS-e emitidas pela empresa e válidas no período — a aba CarboVAPT de
 * "NFs do mês" (`carbo_nfse_do_mes`, 20261293). Vêm do espelho do Portal
 * Nacional, mais a emissão do sistema que ainda não chegou ao espelho.
 */
export function useNfseDoMes(de: string, ate: string, ligado: boolean) {
  return useQuery({
    queryKey: ["nfs-do-mes", "nfse", de, ate],
    enabled: ligado && !!de && !!ate,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<NotaDoMes[]> => {
      const { data, error } = await db.rpc("carbo_nfse_do_mes", { p_de: de, p_ate: ate });
      if (error) throw error;
      return ((data?.notas ?? []) as any[]).map(normalizarNfse);
    },
  });
}

/**
 * PDF da NFS-e: a representação do CarboHub (`lib/nfsePdf.ts`) montada do XML
 * que o Portal Nacional devolveu. ⚠️ Só existe para nota que já está no
 * espelho; a recém-emitida pelo sistema ainda não chegou, e isso é DITO.
 */
export async function baixarPdfDaNfse(nt: NotaDoMes) {
  if (!nt.nfse) throw new Error("Esta nota não é uma NFS-e.");
  if (nt.nfse.nsu == null) {
    throw new Error("A nota ainda não chegou do Portal Nacional (a leitura roda de hora em hora). Use o XML por enquanto.");
  }
  const { data, error } = await db.from("carbo_nfse_visao").select("*")
    .eq("ambiente", "producao").eq("nsu", nt.nfse.nsu).limit(1);
  if (error) throw new Error(error.message);
  const row = (data ?? [])[0];
  if (!row) throw new Error("Não foi possível ler esta NFS-e no espelho do Portal Nacional.");
  const { gerarPdfNfse } = await import("@/lib/nfsePdf");
  gerarPdfNfse(row);
}

/** XML oficial: o do espelho do Portal Nacional; sem ele, o devolvido na emissão pelo sistema. */
export async function baixarXmlDaNfse(nt: NotaDoMes) {
  if (!nt.nfse) throw new Error("Esta nota não é uma NFS-e.");
  if (nt.nfse.nsu != null) return baixarXmlNfse({ ambiente: "producao", nsu: nt.nfse.nsu, numero: nt.numero });
  if (nt.nfse.emissaoId) return baixarXmlEmissaoNfse(nt.nfse.emissaoId, nt.numero);
  throw new Error("Esta NFS-e não tem XML guardado.");
}
