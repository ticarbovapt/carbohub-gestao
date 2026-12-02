// ─────────────────────────────────────────────────────────────────────────────
// Fotos e arquivos das reclamações e conversas do Mercado Livre e da Shopee
// (migração 20261248). A LISTA vem do banco (`carbo_mkt_midias`); o arquivo do
// ML só abre com o token da conta, então a URL vem do `ml-posvenda`
// (acao "anexo"), que baixa uma vez e guarda no cofre. A da Shopee é a da
// própria Shopee.
// ⚠️ Sem a função no banco (front antes do SQL) a lista vem vazia — a contagem
//    no balão continua; qualquer outro erro SOBE.
// ─────────────────────────────────────────────────────────────────────────────
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type CanalMkt = "ml" | "shopee";
export type TipoItemMkt = "reclamacao" | "conversa" | "devolucao";

export interface MidiaMkt {
  /** a chave da mensagem (ML conversa: id · ML reclamação: `em` · Shopee: id); nula = do item */
  msg: string | null;
  de: string | null;
  em: string | null;
  arquivo: string | null;
  nome: string | null;
  mime: string | null;
  tamanho: number | null;
  tipo: "imagem" | "video" | "arquivo";
  url: string | null;
  miniatura: string | null;
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>)(nome, args);

export function useMidiasMkt(canal: CanalMkt, tipo: TipoItemMkt, ref: string | null, seller?: number | null) {
  return useQuery({
    queryKey: ["mkt-midias", canal, tipo, ref, seller ?? null],
    enabled: !!ref,
    queryFn: async () => {
      const { data, error } = await rpc("carbo_mkt_midias", {
        p_canal: canal, p_tipo: tipo, p_ref: ref, p_seller: seller ?? null,
      });
      if (error) {
        if (error.code === "PGRST202" || /could not find the function/i.test(error.message)) return [] as MidiaMkt[];
        throw new Error(error.message);
      }
      return (data ?? []) as MidiaMkt[];
    },
    staleTime: 60_000,
  });
}

/** As mídias agrupadas pela chave da mensagem. */
export function porMensagem(lista: MidiaMkt[] | undefined) {
  const m = new Map<string, MidiaMkt[]>();
  for (const x of lista ?? []) {
    if (!x.msg) continue;
    const l = m.get(x.msg);
    if (l) l.push(x); else m.set(x.msg, [x]);
  }
  return m;
}

/** A URL de UM arquivo do ML (assinada, 1 h). Só pede quando aparece na tela. */
export function useUrlAnexoMl(a: { tipo: "reclamacao" | "conversa"; ref: string; seller: number; arquivo: string } | null) {
  return useQuery({
    queryKey: ["mkt-anexo-ml", a?.tipo, a?.ref, a?.seller, a?.arquivo],
    enabled: !!a,
    staleTime: 50 * 60_000,
    gcTime: 55 * 60_000,
    retry: false,
    queryFn: async () => {
      const res = await supabase.functions.invoke("ml-posvenda", {
        body: { acao: "anexo", tipo: a!.tipo, ref: a!.ref, seller_id: a!.seller, arquivo: a!.arquivo },
      });
      if (res.error) {
        const ctx = (res.error as { context?: Response }).context;
        const corpo = ctx ? await ctx.json().catch(() => null) : null;
        throw new Error(corpo?.erro || res.error.message || "Não foi possível abrir o arquivo.");
      }
      const d = res.data as { ok: boolean; url?: string | null; mime?: string | null; erro?: string };
      if (!d?.ok || !d.url) throw new Error(d?.erro || "O Mercado Livre não entregou o arquivo.");
      return { url: d.url, mime: d.mime ?? null };
    },
  });
}
