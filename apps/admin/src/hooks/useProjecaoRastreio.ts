import { useQuery } from "@tanstack/react-query";
import { lerSemTeto } from "@carbo/shell";
import { supabase } from "@/integrations/supabase/client";
import type { PedidoProjecao } from "@/lib/projecao";

// ─────────────────────────────────────────────────────────────────────────────
// Rastreio de vendas para a tela de projeção. Só LEITURA.
//
// O recorte é o MESMO do Rastreio do Ops (`usePosVendaOrders`): vendas manuais
// (sem `external_ref`, ou V… que já passou das etapas iniciais), sem orçamento.
// Mudou a regra lá, mude aqui.
//
// Em andamento vem TUDO (sem teto). Entregue e cancelado só os dos últimos
// `DIAS_FINALIZADOS` dias, pela data em que foram movidos.
// ─────────────────────────────────────────────────────────────────────────────
export const DIAS_FINALIZADOS = 7;

const COLUNAS =
  "id, order_number, customer_name, vendedor_name, total, fulfillment_stage, " +
  "stage_changed_at, updated_at, created_at, delivery_city, delivery_state";

const db = supabase as unknown as { from: (t: string) => any };

export function useProjecaoRastreio(ativo = true) {
  return useQuery({
    queryKey: ["projecao", "rastreio"],
    enabled: ativo,
    // o Realtime (`useProjecaoAoVivo`) relê na hora; isto é a rede de segurança
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
    queryFn: async (): Promise<PedidoProjecao[]> => {
      const base = () => db.from("carboze_orders").select(COLUNAS)
        .or("external_ref.is.null,and(order_number.like.V*,fulfillment_stage.not.in.(nova_venda,separacao_pendente))")
        .or("status.is.null,status.neq.quote");
      const desde = new Date(Date.now() - DIAS_FINALIZADOS * 86_400_000).toISOString();
      const [ativos, finalizados] = await Promise.all([
        lerSemTeto<PedidoProjecao>(() => base()
          .not("fulfillment_stage", "in", "(entregue,cancelado)")
          .order("created_at", { ascending: false }).order("id")),
        lerSemTeto<PedidoProjecao>(() => base()
          .in("fulfillment_stage", ["entregue", "cancelado"])
          .gte("updated_at", desde)
          .order("updated_at", { ascending: false }).order("id")),
      ]);
      // um pedido que mudou de etapa entre as duas leituras não entra duas vezes
      return [...new Map([...ativos, ...finalizados].map((p) => [p.id, p])).values()];
    },
  });
}
