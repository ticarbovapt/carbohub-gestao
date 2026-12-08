import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { decodificarMalha, type Malha, type MalhaCrua, type MapaAoVivoDados, type MunicipioLinha } from "@/lib/mapaAoVivo";
import type { MapaAoVivoMes } from "@/lib/mapaAoVivoMes";

/**
 * Mapa ao vivo — as vendas do DIA (`carbo_mapa_ao_vivo`, 20261262), relidas a
 * cada 15 s. A tela compara com o que já viu: o que é novo cai como gota.
 *
 * ⚠️ Erro SOBE (nunca vira lista vazia): mapa vazio por falha de leitura se
 * leria como "não vendemos nada hoje".
 */
export function useMapaAoVivo(dia: string | null) {
  return useQuery({
    queryKey: ["mapa-ao-vivo", dia],
    queryFn: async (): Promise<MapaAoVivoDados> => {
      const { data, error } = await (supabase as any).rpc("carbo_mapa_ao_vivo", dia ? { p_dia: dia } : {});
      if (error) {
        if (error.code === "PGRST202") throw new Error("O banco ainda não tem a consulta do mapa ao vivo (20261262).");
        throw new Error(error.message);
      }
      const vendas = ((data?.vendas ?? []) as any[]).map((v) => ({ ...v, valor: Number(v.valor ?? 0) }));
      return { dia: String(data?.dia ?? ""), agora: String(data?.agora ?? ""), vendas };
    },
    refetchInterval: dia ? false : 15_000,
    refetchIntervalInBackground: true,
    staleTime: 10_000,
  });
}

/**
 * O mês até aqui, por canal (`carbo_mapa_ao_vivo_mes`, 20261265), relido a
 * cada minuto. ⚠️ Sem a função (front antes do SQL, PGRST202) volta NULO e a
 * tela esconde o mês — nunca mostra zero. Outro erro SOBE.
 */
export function useMapaAoVivoMes(dia: string | null) {
  return useQuery({
    queryKey: ["mapa-ao-vivo-mes", dia],
    queryFn: async (): Promise<MapaAoVivoMes | null> => {
      const { data, error } = await (supabase as any).rpc("carbo_mapa_ao_vivo_mes", dia ? { p_dia: dia } : {});
      if (error) {
        if (error.code === "PGRST202") return null;
        throw new Error(error.message);
      }
      const canais = ((data?.canais ?? []) as any[]).map((c) => ({
        canal: String(c.canal), online: !!c.online, pedidos: Number(c.pedidos ?? 0),
        valor: Number(c.valor ?? 0), ultima: c.ultima ?? null,
      }));
      return { de: String(data?.de ?? ""), ate: String(data?.ate ?? ""), canais };
    },
    refetchInterval: dia ? false : 60_000,
    refetchIntervalInBackground: true,
    staleTime: 30_000,
  });
}

/** O desenho do Brasil (país, UFs e municípios) — arquivo estático do app. */
export function useMalhaBrasil() {
  return useQuery({
    queryKey: ["mapa-ao-vivo-malha"],
    queryFn: async (): Promise<Malha> => {
      const r = await fetch("/mapa/brasil-malha.json");
      if (!r.ok) throw new Error("Não consegui carregar o desenho do Brasil.");
      return decodificarMalha((await r.json()) as MalhaCrua);
    },
    staleTime: Infinity,
  });
}

/** Coordenada de cada município do IBGE — arquivo estático do app. */
export function useMunicipiosCoord() {
  return useQuery({
    queryKey: ["mapa-ao-vivo-municipios"],
    queryFn: async (): Promise<MunicipioLinha[]> => {
      const r = await fetch("/mapa/municipios.json");
      if (!r.ok) throw new Error("Não consegui carregar a lista de municípios.");
      return r.json();
    },
    staleTime: Infinity,
  });
}
