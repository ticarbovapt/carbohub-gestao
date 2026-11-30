import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { intervaloDoAtalho, type Periodo } from "@carbo/shell";
import { User, CalendarDays } from "lucide-react";
import { Loader2, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { lerTudo } from "@/lib/lerTudo";
import { PeriodoFiltro } from "@/components/ui/PeriodoFiltro";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useVendedoresDir } from "@/hooks/useVendedoresDir";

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
// ⚠️ É a TELA Vendas do Sales trazida para cá, e por isso tem FILTRO PRÓPRIO
// (`?vendas_de=&vendas_ate=&vendas_vendedor=`), separado do topo do Painel:
// o padrão é o mês corrente inteiro, como lá. O recorte também é o de lá:
// sem on-line, sem `excluir_metricas`, sem os pedidos importados do Bling 1
// (`BLING-`, que o Sales esconde por padrão), com os pedidos de SERVIÇO
// (CarboVAPT vendido no /vender) e o valor do pedido (`total`, como lá).
// Por isso o "Total faturado" pode diferir do cartão do topo, que soma a venda
// sem frete e inclui os `BLING-`.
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
  order_number?: string | null;
  order_type?: string | null;
  is_recurring?: boolean | null;
  items?: { kind?: string | null; name?: string | null }[] | null;
};

const ehPedidoBling = (v: Linha) => /^BLING-/i.test(v.order_number ?? "");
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
const soma = (l: Linha[]) => l.reduce((s, v) => s + (Number(v.total) || 0), 0);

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

function LinhaDoCartao({ rotulo, valor, qtd }: { rotulo: string; valor: number; qtd: number }) {
  return (
    <div className="flex items-baseline justify-between gap-2 px-1 py-0.5 text-left">
      <span className="text-[11px] text-board-muted">{rotulo} <span className="opacity-60">· {qtd}</span></span>
      <span className="text-xs font-semibold tabular-nums text-board-text">{brl0(valor)}</span>
    </div>
  );
}

export function VendasDoSetor() {
  const { data, isLoading, error } = useLinhasDaVenda();
  const { data: vendedores = [] } = useVendedoresDir();
  const [params, setParams] = useSearchParams();
  // UMA escrita, partindo de `window.location.search` (a razão do `useParamUrl`).
  const grava = (mudar: Record<string, string | null>) => {
    const p = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(mudar)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };
  // Padrão = o mês corrente inteiro (o do Sales). "Todo o período" é o par
  // VAZIO, e par vazio na URL seria "sem nada" = o padrão: por isso ele tem
  // marca própria (`vendas_periodo=todo`).
  const padrao = intervaloDoAtalho("mes");
  const todo = params.get("vendas_periodo") === "todo";
  const periodo: Periodo = todo ? { from: "", to: "" } : {
    from: params.get("vendas_de") ?? padrao.from,
    to: params.get("vendas_ate") ?? padrao.to,
  };
  const mudarPeriodo = (p: Periodo) => {
    if (!p.from && !p.to) return grava({ vendas_periodo: "todo", vendas_de: null, vendas_ate: null });
    const ehPadrao = p.from === padrao.from && p.to === padrao.to;
    grava({ vendas_periodo: null, vendas_de: ehPadrao ? null : p.from, vendas_ate: ehPadrao ? null : p.to });
  };
  const vendedorId = params.get("vendas_vendedor");
  const visao: "faturamento" | "venda" = params.get("vendas_visao") === "venda" ? "venda" : "faturamento";
  const { from, to } = periodo;

  const base = (data ?? []).filter((v) => {
    if (v.segmento === "online" || v.excluir_metricas === true || ehPedidoBling(v)) return false;
    if (vendedorId && v.vendedor_id !== vendedorId) return false;
    return true;
  });
  const noPeriodo = (dia: string) => (!from || dia >= from) && (!to || dia <= to);
  const recorte = base.filter((v) => noPeriodo(visao === "venda" ? diaSP(v.created_at) : diaEfetivo(v)));

  const orcamentos = recorte.filter((v) => v.status === "quote");
  const ativos = recorte.filter((v) => !estaCancelada(v) && v.status !== "quote");
  const faturados = ativos.filter((v) => v.conta_metrica === true);
  const aguardando = ativos.filter((v) => v.conta_metrica !== true);
  const canceladas = recorte.filter(estaCancelada);
  // Vendas do mês e transbordo — a MESMA regra da tela Vendas do Sales
  // (`apps/crm/src/pages/Vendas.tsx`): vendida no período = criada no período
  // (recorrência: o mês efetivo da parcela); o transbordo é o faturado vendido
  // ANTES do período, e as duas linhas somam o Total faturado.
  const diaDaVenda = (v: Linha) => (ehRecorrente(v) ? diaEfetivo(v) : diaSP(v.created_at));
  const temRecorte = !!(from || to);
  const vendidasDoMes = temRecorte
    ? base.filter((v) => !estaCancelada(v) && v.status !== "quote" && noPeriodo(diaDaVenda(v))) : [];
  const transbordo = from ? faturados.filter((v) => diaDaVenda(v) < from) : [];
  const rotuloDoMes = from && to && from.endsWith("-01") && from.slice(0, 7) === to.slice(0, 7) ? "do mês" : "do período";

  const tVendido = soma(ativos), tFaturado = soma(faturados), tAguardando = soma(aguardando);
  const tOrcamento = soma(orcamentos);
  const tVendidoDoMes = soma(vendidasDoMes), tTransbordo = soma(transbordo);

  return (
    <div className="rounded-2xl border border-border bg-board-surface overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 sm:px-6 pt-3 pb-2">
        <h2 className="text-base font-bold text-board-text">Vendas e Orçamentos</h2>
        <div role="group" className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
          {([["faturamento", "Pelo faturamento"], ["venda", "Pela data da venda"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => grava({ vendas_visao: k === "faturamento" ? null : k })} aria-pressed={visao === k}
                    className={`px-3 py-1.5 font-medium transition-colors ${visao === k ? "bg-primary text-primary-foreground" : "text-board-muted hover:bg-muted/50"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {/* Filtros DESTE quadro: numa faixa dentro dele, para não se confundirem
          com os do topo, que valem para a tela inteira. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-border bg-muted/30 px-4 sm:px-6 py-2">
        <div className="flex w-full sm:w-auto items-center gap-2">
          <span className="flex w-20 sm:w-auto shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground"><CalendarDays className="h-3.5 w-3.5" /> Período:</span>
          <PeriodoFiltro comTodo value={periodo} onChange={mudarPeriodo} atalhoInicial={todo || params.get("vendas_de") ? undefined : "mes"}
                         className="min-w-0 flex-1 sm:flex-none" />
        </div>
        <div className="flex w-full sm:w-auto items-center gap-2">
          <span className="flex w-20 sm:w-auto shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground"><User className="h-3.5 w-3.5" /> Vendedor:</span>
          <Select value={vendedorId ?? "all"} onValueChange={(v) => grava({ vendas_vendedor: v === "all" ? null : v })}>
            <SelectTrigger className="h-9 min-w-0 flex-1 sm:flex-none sm:w-48 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos vendedores</SelectItem>
              {vendedores.map((v) => <SelectItem key={v.id} value={v.id}>{v.full_name || "—"}</SelectItem>)}
            </SelectContent>
          </Select>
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
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 p-4">
          <Cartao valor={brl0(tVendido)} rotulo="Total vendido" cor="text-violet-500"
                  sub={`${ativos.length} venda(s) no período`}>
            {temRecorte && (
              <div className="mt-2 border-t border-border/60 pt-1.5">
                <LinhaDoCartao rotulo={`Vendas ${rotuloDoMes}`} valor={tVendidoDoMes} qtd={vendidasDoMes.length} />
              </div>
            )}
          </Cartao>
          <Cartao valor={brl0(tFaturado)} rotulo="Total faturado" cor="text-green-500"
                  sub={`${faturados.length} venda(s) faturada(s)`}>
            {temRecorte && (
              <div className="mt-2 border-t border-border/60 pt-1.5 space-y-0.5">
                <LinhaDoCartao rotulo={`Vendas ${rotuloDoMes}`} valor={tFaturado - tTransbordo} qtd={faturados.length - transbordo.length} />
                <LinhaDoCartao rotulo="Transbordo" valor={tTransbordo} qtd={transbordo.length} />
              </div>
            )}
          </Cartao>
          <Cartao valor={brl0(tAguardando)} rotulo="Aguardando faturamento" cor="text-amber-500"
                  sub={`${aguardando.length} venda(s) a faturar · ${pct(tAguardando, tVendido)} do vendido`} />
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
