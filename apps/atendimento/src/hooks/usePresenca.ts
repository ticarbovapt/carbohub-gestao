import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  ESPERA_DEPOIS_DE_ERRO_MS, INTERVALO_MS, RECONFERIR_NAO_MEMBRO_MS,
  chaveDaBatida, devoBater,
} from "@/lib/presenca";

/**
 * Avisa o banco, de minuto em minuto, de que a pessoa está com o app
 * Atendimento aberto e em uso (`carbo_atend_presenca_bater`, migração
 * 20261290). É o que alimenta "online agora" e o tempo online no Admin.
 *
 * ⚠️ Só a EQUIPE da célula é registrada: para quem não é, o banco responde
 * `membro = false` e a aba para de avisar (confere de novo a cada 15 min).
 * ⚠️ Várias abas da mesma pessoa dividem a última batida pelo `localStorage`:
 * uma avisa, as outras se calam.
 * ⚠️ Falha é MUDA, de propósito: presença é medida, nunca pode atrapalhar o
 * atendimento. Sem a função (front antes do SQL) a aba espera e tenta depois.
 */
export function usePresenca(userId: string | null | undefined) {
  useEffect(() => {
    if (!userId) return;
    const chave = chaveDaBatida(userId);
    let ultimaMexida = Date.now();
    let esperarAte = 0;
    let batendo = false;
    let parado = false;

    const lerBatida = () => {
      try { return Number(localStorage.getItem(chave)) || 0; } catch { return 0; }
    };
    const gravarBatida = (t: number) => {
      try { localStorage.setItem(chave, String(t)); } catch { /* sem armazenamento: cada aba bate por si */ }
    };

    const conferir = async () => {
      if (parado || batendo) return;
      const agora = Date.now();
      if (!devoBater({
        agora, visivel: document.visibilityState === "visible",
        ultimaMexida, ultimaBatida: lerBatida(), esperarAte,
      })) return;
      batendo = true;
      // Marca ANTES de chamar: outra aba que confira no mesmo segundo se cala.
      gravarBatida(agora);
      try {
        const { data, error } = await (supabase as any).rpc("carbo_atend_presenca_bater");
        if (error) esperarAte = Date.now() + ESPERA_DEPOIS_DE_ERRO_MS;
        else if ((data as { membro?: boolean } | null)?.membro === false) {
          esperarAte = Date.now() + RECONFERIR_NAO_MEMBRO_MS;
        }
      } catch {
        esperarAte = Date.now() + ESPERA_DEPOIS_DE_ERRO_MS;
      } finally {
        batendo = false;
      }
    };

    const mexeu = () => { ultimaMexida = Date.now(); };
    const voltou = () => { if (document.visibilityState === "visible") { mexeu(); void conferir(); } };

    const eventos: (keyof WindowEventMap)[] = ["pointerdown", "keydown", "wheel", "touchstart"];
    eventos.forEach((e) => window.addEventListener(e, mexeu, { passive: true }));
    document.addEventListener("visibilitychange", voltou);
    window.addEventListener("focus", voltou);
    const relogio = window.setInterval(() => void conferir(), INTERVALO_MS);
    void conferir();

    return () => {
      parado = true;
      window.clearInterval(relogio);
      eventos.forEach((e) => window.removeEventListener(e, mexeu));
      document.removeEventListener("visibilitychange", voltou);
      window.removeEventListener("focus", voltou);
    };
  }, [userId]);
}
