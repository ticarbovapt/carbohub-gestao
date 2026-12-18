import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// ─────────────────────────────────────────────────────────────────────────────
// A Projeção AO VIVO: o banco avisa (Realtime) e a tela relê na hora.
//
//   carboze_orders    pedido criado, faturado ou que mudou de etapa
//                     → rastreio, metas e mapa
//   ecommerce_orders  venda on-line que entrou ou foi paga → mapa
//
// ⚠️ O Realtime é o CAMINHO, não a garantia: ele não reentrega o que passou
// (rede caiu, aba dormiu). Por isso cada leitura continua com o próprio
// intervalo, e as metas são relidas aqui a cada minuto. Sem o canal, a tela
// segue atualizando — só mais devagar — e o rodapé diz que está reconectando.
//
// ⚠️ O sync do e-commerce regrava dezenas de linhas de uma vez: os avisos são
// juntados (1,5 s) e viram UMA releitura.
// ─────────────────────────────────────────────────────────────────────────────
const CHAVES_PEDIDO = [["projecao"], ["admin_crm_metas"], ["crm_metas_filial"], ["crm_metas_sem_meta"], ["crm_metas_vendido"], ["mapa-ao-vivo"], ["mapa-ao-vivo-mes"]];
const CHAVES_ONLINE = [["mapa-ao-vivo"], ["mapa-ao-vivo-mes"]];
const CHAVES_METAS = [["admin_crm_metas"], ["crm_metas_filial"], ["crm_metas_sem_meta"], ["crm_metas_vendido"]];

export function useProjecaoAoVivo(): { conectado: boolean } {
  const qc = useQueryClient();
  const [canal, setCanal] = useState(false);
  const [rede, setRede] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));

  useEffect(() => {
    const pendentes = new Set<string>();
    let timer: number | null = null;
    const reler = (chaves: string[][]) => {
      chaves.forEach((c) => pendentes.add(c[0]));
      if (timer != null) return;
      timer = window.setTimeout(() => {
        timer = null;
        const agora = [...pendentes]; pendentes.clear();
        agora.forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
      }, 1500);
    };

    const ch = (supabase as any)
      .channel("admin-projecao-ao-vivo")
      .on("postgres_changes", { event: "*", schema: "public", table: "carboze_orders" }, () => reler(CHAVES_PEDIDO))
      .on("postgres_changes", { event: "*", schema: "public", table: "ecommerce_orders" }, () => reler(CHAVES_ONLINE))
      .subscribe((status: string) => {
        setCanal(status === "SUBSCRIBED");
        // voltou a conectar: o que mudou enquanto esteve fora não é reentregue
        if (status === "SUBSCRIBED") reler(CHAVES_PEDIDO);
      });

    // rede de segurança das metas (as outras leituras já têm intervalo próprio)
    const pulso = window.setInterval(() => reler(CHAVES_METAS), 60_000);
    const online = () => { setRede(true); reler(CHAVES_PEDIDO); };
    const offline = () => setRede(false);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => {
      if (timer != null) clearTimeout(timer);
      clearInterval(pulso);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      void (supabase as any).removeChannel(ch);
    };
  }, [qc]);

  return { conectado: canal && rede };
}
