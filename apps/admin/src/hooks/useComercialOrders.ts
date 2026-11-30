// Tela mãe (fonte de dados): as linhas cruas de carboze_orders que alimentam
// TODOS os gráficos do Dashboard Comercial. Mesma base, mesmos filtros.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lerTudo } from "@/lib/lerTudo";
import { valorDaVenda } from "@/hooks/useDashComercial";

const db = supabase as unknown as { from: (t: string) => any };

export interface ComercialFonteFilters { vendedorId?: string | null; from?: string; to?: string; segmento?: string }

export interface ComercialOrderRow {
  id: string;
  order_number: string | null;
  created_at: string | null;
  /** Dia da venda (YYYY-MM-DD) — o que o Painel usa para o mês. */
  data_efetiva: string | null;
  customer_name: string | null;
  cnpj: string | null;
  vendedor_name: string | null;
  vendedor_id: string | null;
  segmento: string | null;
  status: string | null;
  /** A VENDA, sem frete — o valor que o Painel soma (`valorDaVenda`). */
  total: number | null;
  /** O total da NOTA (venda + frete). */
  total_nota: number;
  frete: number;
  excluir_metricas: boolean | null;
  external_ref: string | null;
  origem_override: string | null;
  // derivados (mesmas regras dos hooks do dashboard):
  contaPedido: boolean;   // status NOT IN (quote, cancelled)
  contaMetrica: boolean;  // A REGRA (view carbo_vendas_metrica.conta_metrica)
  nf_numero: string | null;
  nf_situacao: string | null;
  nf_valida: boolean;
  motivoFora: string | null;
}

export interface ComercialFonteData {
  rows: ComercialOrderRow[];
  totalRows: number;      // total após filtros
  totalPedidos: number;   // que contam como pedido
  totalBRL: number;       // soma dos que contam pedido
  ticketMedio: number;
  excluidos: number;      // pedido válido que NÃO conta (sem NF, NF inválida ou excluído)
}

const isPedido = (s: string | null) => s !== "quote" && s !== "cancelled";

export function useComercialOrders(filters: ComercialFonteFilters = {}) {
  const { vendedorId, from, to, segmento } = filters;
  return useQuery({
    queryKey: ["comercial-fonte", vendedorId ?? "all", from ?? "", to ?? "", segmento ?? "all"],
    queryFn: async (): Promise<ComercialFonteData> => {
      // ⚠️ `lerTudo`, e NÃO `.limit(5000)`. O teto do PostgREST é 1.000 e ele
      // NÃO avisa: não há erro, não há campo "truncado", a resposta parece
      // completa — o `.limit(5000)` era ignorado e o rodapé da tela dizia
      // "197 de 1000 linhas" com 1.229 pedidos na base. Com `ascending: false`
      // o que sobrevive são os 1.000 MAIS RECENTES, então o histórico caía
      // fora em silêncio, do mês mais velho para o mais novo.
      //
      // ⚠️ O desempate (`id`) é obrigatório ao paginar: `created_at` tem
      // dezenas de empates por dia, e sem ordem estável a mesma linha volta em
      // duas páginas e outra não volta em nenhuma — o erro sairia como número
      // LIGEIRAMENTE errado, que é pior que tela vazia, porque ninguém nota.
      const data = await lerTudo<any>((de, ate) =>
        db
          .from("carbo_vendas_metrica")
          .select("id, order_number, created_at, customer_name, cnpj, vendedor_name, vendedor_id, segmento, status, total, valor_venda, valor_frete, excluir_metricas, external_ref, origem_override, bling_nf_id, nf_numero, nf_situacao, nf_valida, conta_metrica, motivo_fora, data_efetiva")
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(de, ate),
      );

      const rows: ComercialOrderRow[] = ((data ?? []) as any[])
        .filter((o) => {
          if (vendedorId && o.vendedor_id !== vendedorId) return false;
          if (segmento && segmento !== "all") {
            if (segmento === "none" ? o.segmento != null : o.segmento !== segmento) return false;
          }
          // ⚠️ O período é o da DATA DA VENDA (`data_efetiva`), a MESMA do
          // Painel. Recortar por `created_at` abria "Ver pedidos →" num
          // conjunto diferente: pedido faturado num mês e criado em outro, e
          // todo pedido do Bling 1 (gravado às 00:00 UTC = 21h do dia anterior)
          // caía no mês de antes. `data_efetiva` é DATE: compara como texto.
          if (from || to) {
            const dia = String(o.data_efetiva ?? o.created_at ?? "").slice(0, 10);
            if (from && dia < from) return false;
            if (to && dia > to) return false;
          }
          return true;
        })
        .map((o) => {
          const contaPedido = isPedido(o.status);
          // ⚠️ A view NÃO olha `excluir_metricas` em `conta_metrica` (20261138):
          // quem soma tem de filtrar os dois. Sem isto os pedidos marcados à mão
          // (e os 20 de brinde) somavam aqui e saíam do Sales e da comissão.
          const excluido = o.excluir_metricas === true;
          return {
            ...o,
            // conta_metrica vem da VIEW — é a fonte única. Recalcular aqui
            // criaria a 15ª definição de "venda que conta".
            nf_numero: o.nf_numero ?? null,
            nf_situacao: o.nf_situacao ?? null,
            nf_valida: o.nf_valida === true,
            motivoFora: excluido && o.conta_metrica === true ? "excluido_manualmente" : (o.motivo_fora ?? null),
            // ⚠️ `total` aqui é a VENDA (sem frete), o MESMO valor do Painel:
            // "Ver pedidos" tem de fechar com o número de onde se veio.
            total: valorDaVenda(o),
            total_nota: Number(o.total) || 0,
            frete: Number(o.valor_frete) || 0,
            contaPedido,
            contaMetrica: o.conta_metrica === true && !excluido,
          } as ComercialOrderRow;
        });

      // KPIs somam o que CONTA PARA MÉTRICA, não "todo pedido não cancelado".
      // Antes o hook calculava contaMetrica e somava por contaPedido — o card
      // "Excluídos das métricas" era decorativo e o total incluía os excluídos,
      // os sem NF e os com NF inválida.
      const pedidos = rows.filter((r) => r.contaMetrica);
      const totalBRL = pedidos.reduce((s, r) => s + (r.total || 0), 0);
      return {
        rows,
        totalRows: rows.length,
        totalPedidos: pedidos.length,
        totalBRL,
        ticketMedio: pedidos.length ? totalBRL / pedidos.length : 0,
        // `pedidos` já é só quem conta — os de fora saem da lista completa.
        excluidos: rows.filter((r) => r.contaPedido && !r.contaMetrica).length,
      };
    },
  });
}
