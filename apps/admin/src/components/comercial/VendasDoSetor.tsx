import { useQuery } from "@tanstack/react-query";
import { useParamUrl } from "@carbo/shell";
import { Loader2, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { lerTudo } from "@/lib/lerTudo";
import { valorDaVenda } from "@/hooks/useDashComercial";

// ═══════════════════════════════════════════════════════════════════════════
// "Vendas e Orçamentos" da Comercial Expansão, no Painel Comercial.
//
// DUAS formas de ver o mesmo conjunto de pedidos (`?visao=`):
//
//   faturamento (padrão)  a conta do `/vendas` do Sales: o pedido entra no mês
//                         da NOTA (`data_efetiva`). O "Total faturado" é o
//                         mesmo número do cartão Comercial Expansão do Painel,
//                         e inclui venda fechada em mês anterior ("Veio de
//                         meses anteriores" mostra quanto).
//   venda                 o pedido entra no dia em que foi VENDIDO (`created_at`,
//                         dia de Brasília). Dentro do vendido: o que já virou
//                         nota (mesmo que a nota seja de outro mês) e o que
//                         ainda espera.
//
// ⚠️ `sale_date` NÃO serve para a segunda: desde a 20260850 ele segue a NOTA
// (é a competência), e `data_efetiva` = coalesce(sale_date, created_at). A
// única data que guarda "quando a venda aconteceu" é a de criação do pedido.
//
// ⚠️ A régua de cada pedido é a da TELA do Sales (`apps/crm/src/pages/Vendas.tsx`):
// ativo = não cancelado e não orçamento; faturado = `conta_metrica`; aguardando
// = ativo e não faturado; veio de mês anterior = criado antes do mês efetivo e
// não é recorrência. Mudou lá, mude aqui.
//
// ⚠️ O recorte é o do PAINEL, não o do Sales: Comercial Expansão = tudo que não
// é `segmento = 'online'`, sem `excluir_metricas`, com os filtros Vendedor e
// Canal do topo, e o valor é a VENDA sem frete (`valorDaVenda`). Pedido só de
// SERVIÇO fica fora: é CarboVAPT, faturado por NFS-e, e no Sales ele ficaria
// em "Aguardando faturamento" para sempre.
// ═══════════════════════════════════════════════════════════════════════════

type Linha = {
  id: string;
  status: string | null;
  fulfillment_stage?: string | null;
  created_at: string;
  data_efetiva: string | null;
  conta_metrica: boolean | null;
  excluir_metricas: boolean | null;
  vendedor_id: string | null;
  segmento: string | null;
  valor_venda?: number | null;
  total: number | null;
  order_type?: string | null;
  is_recurring?: boolean | null;
  items?: { kind?: string | null; name?: string | null }[] | null;
};

const ehLinhaServico = (i: { kind?: string | null; name?: string | null }) =>
  i?.kind === "service" || /descarboniza/i.test(i?.name ?? "");
const soServico = (v: Linha) => {
  const itens = Array.isArray(v.items) ? v.items : [];
  return itens.length > 0 && itens.every(ehLinhaServico);
};
const estaCancelada = (v: Linha) => v.status === "cancelled" || v.fulfillment_stage === "cancelado";
const ehRecorrente = (v: Linha) => v.order_type === "recorrente" || v.is_recurring === true;
// O dia da venda em Brasília — `created_at` é instante (UTC).
const diaSP = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const diaEfetivo = (v: Linha) => (v.data_efetiva ?? diaSP(v.created_at)).slice(0, 10);

function useLinhasDaVenda() {
  return useQuery({
    queryKey: ["painel-vendas-do-setor"],
    staleTime: 60_000,
    queryFn: async () =>
      // ⚠️ `*`, como o `useCarbozeVendas` do Sales: a view congelou as colunas
      // de `carboze_orders` no dia em que nasceu, e pedir uma que não existe lá
      // derruba a consulta inteira (400).
      lerTudo<Linha>((de, ate) =>
        supabase
          .from("carbo_vendas_metrica" as never)
          .select("*")
          // Não classificado (nulo) é Expansão: `.neq` sozinho o deixaria fora.
          .or("segmento.is.null,segmento.neq.online")
          .order("data_efetiva", { ascending: false })
          .order("id", { ascending: false })
          .range(de, ate) as never,
      ),
  });
}

const brl0 = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "0%");
const soma = (l: Linha[]) => l.reduce((s, v) => s + valorDaVenda(v), 0);

function Cartao({ valor, rotulo, sub, cor, children, className = "" }: {
  valor: string; rotulo: string; sub?: string; cor: string; children?: React.ReactNode; className?: string;
}) {
  return (
    <div className={`rounded-xl border border-border bg-board-surface px-4 py-3 text-center ${className}`}>
      <p className={`text-xl sm:text-2xl font-bold tabular-nums leading-tight ${cor}`}>{valor}</p>
      <p className="mt-1 text-xs text-board-text">{rotulo}</p>
      {sub && <p className="mt-0.5 text-[11px] text-board-muted">{sub}</p>}
      {children}
    </div>
  );
}

export function VendasDoSetor({ from, to, vendedorId, segmento }: {
  from: string; to: string; vendedorId: string | null; segmento: string;
}) {
  const { data, isLoading, error } = useLinhasDaVenda();
  const [visaoUrl, setVisao] = useParamUrl("visao", "faturamento");
  const visao: "faturamento" | "venda" = visaoUrl === "venda" ? "venda" : "faturamento";

  const base = (data ?? []).filter((v) => {
    if (v.segmento === "online" || v.excluir_metricas === true || soServico(v)) return false;
    if (vendedorId && v.vendedor_id !== vendedorId) return false;
    if (segmento !== "all" && (segmento === "none" ? v.segmento != null : v.segmento !== segmento)) return false;
    return true;
  });
  const noPeriodo = (dia: string) => (!from || dia >= from) && (!to || dia <= to);
  const recorte = base.filter((v) => noPeriodo(visao === "venda" ? diaSP(v.created_at) : diaEfetivo(v)));

  const orcamentos = recorte.filter((v) => v.status === "quote");
  const ativos = recorte.filter((v) => !estaCancelada(v) && v.status !== "quote");
  const faturados = ativos.filter((v) => v.conta_metrica === true);
  const aguardando = ativos.filter((v) => v.conta_metrica !== true);
  const canceladas = recorte.filter(estaCancelada);
  const veioAntes = ativos.filter((v) => !ehRecorrente(v) && diaSP(v.created_at).slice(0, 7) < diaEfetivo(v).slice(0, 7));

  const tVendido = soma(ativos), tFaturado = soma(faturados), tAguardando = soma(aguardando);
  const tVeioAntes = soma(veioAntes), tOrcamento = soma(orcamentos);

  return (
    <div className="rounded-2xl border border-border bg-board-surface overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 sm:px-6 py-3">
        <h2 className="text-base font-bold text-board-text">Vendas e Orçamentos</h2>
        <div role="group" className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
          {([["faturamento", "Pelo faturamento"], ["venda", "Pela data da venda"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setVisao(k === "faturamento" ? null : k)} aria-pressed={visao === k}
                    className={`px-3 py-1.5 font-medium transition-colors ${visao === k ? "bg-primary text-primary-foreground" : "text-board-muted hover:bg-muted/50"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="flex items-start gap-2 px-4 sm:px-6 py-4 text-xs text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Não foi possível carregar as vendas: {(error as { message?: string })?.message ?? "erro desconhecido"}
        </div>
      ) : isLoading ? (
        <div className="flex items-center justify-center h-28"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : visao === "faturamento" ? (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 p-4">
          <Cartao valor={brl0(tVendido)} rotulo="Total vendido" cor="text-violet-500"
                  sub={`${ativos.length} venda(s) no período`} />
          <Cartao valor={brl0(tFaturado)} rotulo="Total faturado" cor="text-green-500"
                  sub={`${faturados.length} venda(s) faturada(s)`} />
          <Cartao valor={brl0(tAguardando)} rotulo="Aguardando faturamento" cor="text-amber-500"
                  sub={`${aguardando.length} venda(s) a faturar · ${pct(tAguardando, tVendido)} do vendido`} />
          <Cartao valor={brl0(tVeioAntes)} rotulo="Veio de meses anteriores" cor="text-sky-500"
                  sub={`${veioAntes.length} venda(s) · ${pct(tVeioAntes, tVendido)} do vendido`} />
          <Cartao valor={brl0(tOrcamento)} rotulo="Em orçamento" cor="text-blue-500"
                  sub={`${orcamentos.length} orçamento(s)`} />
          <Cartao valor={String(canceladas.length)} rotulo="Canceladas" cor="text-red-500" />
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-4">
          <div className="col-span-2 rounded-xl border border-border bg-board-surface px-4 py-3">
            <div className="text-center">
              <p className="text-xl sm:text-2xl font-bold tabular-nums leading-tight text-violet-500">{brl0(tVendido)}</p>
              <p className="mt-1 text-xs text-board-text">Total vendido</p>
              <p className="mt-0.5 text-[11px] text-board-muted">{ativos.length} venda(s) no período</p>
            </div>
            <div className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-green-500" style={{ width: tVendido > 0 ? `${(tFaturado / tVendido) * 100}%` : "0%" }} />
              <div className="h-full bg-amber-400" style={{ width: tVendido > 0 ? `${(tAguardando / tVendido) * 100}%` : "0%" }} />
            </div>
            <div className="mt-3 grid grid-cols-2 divide-x divide-border/60">
              <div className="px-2 text-center">
                <p className="text-lg font-bold tabular-nums text-green-500">{brl0(tFaturado)}</p>
                <p className="text-xs text-board-text">Total faturado</p>
                <p className="text-[11px] text-board-muted">{faturados.length} venda(s) · {pct(tFaturado, tVendido)}</p>
              </div>
              <div className="px-2 text-center">
                <p className="text-lg font-bold tabular-nums text-amber-500">{brl0(tAguardando)}</p>
                <p className="text-xs text-board-text">Aguardando faturamento</p>
                <p className="text-[11px] text-board-muted">{aguardando.length} venda(s) · {pct(tAguardando, tVendido)}</p>
              </div>
            </div>
          </div>
          <Cartao valor={brl0(tOrcamento)} rotulo="Em orçamento" cor="text-blue-500"
                  sub={`${orcamentos.length} orçamento(s)`} className="flex flex-col justify-center" />
          <Cartao valor={String(canceladas.length)} rotulo="Canceladas" cor="text-red-500" className="flex flex-col justify-center" />
        </div>
      )}
    </div>
  );
}
