import { useEffect, useMemo, useState } from "react";
import { ShoppingBag, Loader2, Calendar, MapPin, Phone, Mail, Package, User, Users, FileText, CreditCard, Truck, Boxes, Weight, Lock } from "lucide-react";
import { QuadroRolavel, useParamUrl, ErroDeLeitura } from "@carbo/shell";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { useAuth } from "@/contexts/AuthContext";
import { useVendedoresDir } from "@/hooks/useVendas";
import { usePosVendaOrders, POSVENDA_STAGES, colunaDaEtapa, type FulfillmentStage, type PosVendaOrder } from "@/hooks/usePosVenda";

/**
 * A nota interna que vai no CARD: o texto das "Notas internas" do `/vender`.
 * A linha "[Estratégico] …" é dado comercial que a mesma coluna carrega
 * (`buildInternalNotes`) e fica só no detalhe. Mesma regra do Rastreio do Ops.
 */
function notaDoCard(t: string | null | undefined): string {
  return (t ?? "").split("\n").filter((l) => !l.trim().startsWith("[Estratégico]")).join("\n").trim();
}

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);
const fmtDate = (s: string) => new Date(s).toLocaleDateString("pt-BR");
// Data-only (yyyy-mm-dd) sem shift de fuso.
const fmtDay = (s: string | null) => (s ? new Date(s + "T00:00:00").toLocaleDateString("pt-BR") : "—");
const stageLabel = (k: FulfillmentStage) => POSVENDA_STAGES.find((s) => s.key === colunaDaEtapa(k))?.label ?? k;
// Mesma formatação do Ops: o vendedor confere o documento contra o pedido.
const fmtDoc = (v: string | null) => {
  const d = (v ?? "").replace(/\D/g, "");
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return v?.trim() || "—";
};

export default function PosVenda() {
  const { user, isGestor } = useAuth();
  // Vendedor e pedido aberto moram na URL (`?vendedor=<id>&pedido=<id>`): o F5
  // e o link mandado ao colega abrem o MESMO recorte e o MESMO detalhe.
  const [vendedorFilter, setVendedorFilter] = useParamUrl("vendedor", "__all__");
  const { data: orders = [], isLoading, error, refetch } = usePosVendaOrders({
    isGestor, userId: user?.id, vendedorFilter,
  });
  const { data: dir = [] } = useVendedoresDir();
  const [detail, setDetailState] = useState<PosVendaOrder | null>(null);
  // Abrir grava com push (o Voltar fecha); fechar pelo X grava com replace,
  // senão o Voltar seguinte reabriria o pedido que a pessoa acabou de fechar.
  const [pedidoUrl, setPedidoUrl] = useParamUrl("pedido");
  const [, tirarPedidoUrl] = useParamUrl("pedido", "", { replace: true });
  const setDetail = (novo: PosVendaOrder | null) => {
    setDetailState(novo);
    if ((novo?.id ?? "") === pedidoUrl) return;
    if (novo) setPedidoUrl(novo.id); else tirarPedidoUrl(null);
  };
  useEffect(() => {
    if (!pedidoUrl) { if (detail) setDetailState(null); return; }
    if (detail?.id === pedidoUrl) return;
    const achado = orders.find((o) => o.id === pedidoUrl);
    if (achado) setDetailState(achado);
  }, [pedidoUrl, orders]); // eslint-disable-line react-hooks/exhaustive-deps

  const byStage = useMemo(() => {
    const map: Record<string, PosVendaOrder[]> = {};
    for (const s of POSVENDA_STAGES) map[s.key] = [];
    // `colunaDaEtapa`: etapa que deixou de ser coluna (nf_finalizada) não pode
    // sumir do quadro — ela aparece na coluna que a substituiu.
    for (const o of orders) (map[colunaDaEtapa(o.fulfillment_stage)] ??= []).push(o);
    return map;
  }, [orders]);

  return (
    <div className="p-4 md:p-6 h-[calc(100dvh-3.5rem)] flex flex-col overflow-hidden">
      <div className="max-w-[1700px] mx-auto w-full flex flex-col flex-1 min-h-0 gap-4">
        <CarboPageHeader
          title={isGestor ? "Pós-venda — Rastreio de venda" : "Pós-venda — Meus Pedidos"}
          icon={ShoppingBag}
        />

        {/* Filtro só para gestor: o vendedor já vê apenas o que é dele, pela
            RLS. Oferecer o seletor a ele prometeria dado que não vem. */}
        {isGestor && (
          <div className="flex flex-wrap items-center gap-3">
            <Select value={vendedorFilter} onValueChange={setVendedorFilter}>
              <SelectTrigger className="h-9 w-[230px] text-sm">
                <span className="flex items-center gap-1.5 truncate">
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  <SelectValue placeholder="Todos os vendedores" />
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Todos os vendedores</SelectItem>
                {dir.map((v) => (
                  <SelectItem key={v.id} value={v.id}>{v.full_name || "—"}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {error ? (
          <ErroDeLeitura erro={error} tentar={refetch} o="os pedidos" />
        ) : isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" /> Carregando…
          </div>
        ) : orders.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            {isGestor && vendedorFilter !== "__all__"
              ? "Este vendedor não tem pedidos em acompanhamento."
              : "Nenhum pedido manual em acompanhamento."}
          </p>
        ) : (
          <QuadroRolavel className="flex gap-3 overflow-x-auto flex-1 min-h-0 snap-x snap-mandatory sm:snap-none">
            {POSVENDA_STAGES.map((stage) => {
              const items = byStage[stage.key] ?? [];
              return (
                <div key={stage.key} className="flex-1 min-w-[85vw] sm:min-w-[230px] snap-start h-full rounded-2xl border border-border bg-board-surface/40 flex flex-col">
                  <div className="px-3 py-2.5 border-b border-border flex items-center justify-between shrink-0">
                    <span className="flex flex-col min-w-0">
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: stage.color }} />
                        {stage.label}
                      </span>
                      {stage.sub && <span className="pl-[18px] text-[11px] text-muted-foreground">{stage.sub}</span>}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">{items.length}</span>
                  </div>
                  <div className="p-2 space-y-2 overflow-y-auto flex-1 min-h-0">
                    {items.length === 0 ? (
                      <p className="text-xs text-muted-foreground/60 text-center py-6">Vazio</p>
                    ) : (
                      items.map((o) => (
                        <div
                          key={o.id}
                          onClick={() => setDetail(o)}
                          className="rounded-xl border border-border bg-card p-3 space-y-1.5 cursor-pointer hover:border-carbo-green/40 transition"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-medium text-sm truncate min-w-0">{o.customer_name}</span>
                            <span className="text-xs font-semibold tabular-nums shrink-0">{brl(Number(o.total))}</span>
                          </div>
                          <p className="text-[11px] text-muted-foreground font-mono">{o.order_number || "—"}</p>
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1"><Calendar className="h-3 w-3" /> {fmtDate(o.created_at)}</p>
                          {/* Com o quadro de todos, sem o nome o card fica anônimo. */}
                          {isGestor && o.vendedor_name && (
                            <p className="text-[11px] text-muted-foreground flex items-center gap-1 truncate">
                              <User className="h-3 w-3 shrink-0" /> {o.vendedor_name}
                            </p>
                          )}
                          {o.fulfillment_stage !== "entregue" && o.fulfillment_stage !== "cancelado" && notaDoCard(o.internal_notes) && (
                            <div className="rounded-md border border-sky-500/40 bg-sky-500/5 px-2 py-1" title={notaDoCard(o.internal_notes)}>
                              <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1">
                                <Lock className="h-3 w-3 shrink-0" /> Nota interna
                              </p>
                              <p className="text-[11px] text-foreground/80 whitespace-pre-line line-clamp-3">{notaDoCard(o.internal_notes)}</p>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </QuadroRolavel>
        )}
      </div>

      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="sm:max-w-lg max-h-[88dvh] overflow-y-auto [&>*]:min-w-0">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center justify-between gap-3">
                  <span>{detail.customer_name}</span>
                  <CarboBadge variant="default">{stageLabel(detail.fulfillment_stage)}</CarboBadge>
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4 text-sm">
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
                  <span className="font-mono">{detail.order_number || "—"}</span>
                  {detail.vendedor_name && (
                    <span className="flex items-center gap-1"><User className="h-3 w-3" /> {detail.vendedor_name}</span>
                  )}
                  <span className="flex items-center gap-1"><Calendar className="h-3 w-3" /> {fmtDate(detail.created_at)}</span>
                </div>

                {(detail.customer_phone || detail.customer_email) && (
                  <div className="space-y-1">
                    {detail.customer_phone && <p className="flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-muted-foreground" /> {detail.customer_phone}</p>}
                    {detail.customer_email && <p className="flex items-center gap-2 break-all"><Mail className="h-3.5 w-3.5 text-muted-foreground" /> {detail.customer_email}</p>}
                  </div>
                )}

                {(detail.delivery_address || detail.delivery_city) && (
                  <div className="flex items-start gap-2">
                    <MapPin className="h-3.5 w-3.5 text-muted-foreground mt-0.5 shrink-0" />
                    <span>
                      {detail.delivery_address}
                      {detail.delivery_city && <>{detail.delivery_address ? " · " : ""}{detail.delivery_city}{detail.delivery_state ? `/${detail.delivery_state}` : ""}</>}
                      {detail.delivery_zip && <> · CEP {detail.delivery_zip}</>}
                    </span>
                  </div>
                )}

                {detail.internal_notes?.trim() && (
                  <div className="space-y-1 rounded-lg border border-amber-500/25 bg-amber-500/5 p-3">
                    <p className="text-xs font-semibold text-amber-600 dark:text-amber-500 uppercase tracking-wide flex items-center gap-1.5">
                      <Lock className="h-3 w-3" /> Notas internas — não mostrar ao cliente
                    </p>
                    <p className="text-xs whitespace-pre-line">{detail.internal_notes.trim()}</p>
                  </div>
                )}

                <div>
                  <p className="flex items-center gap-2 font-medium mb-1.5"><Package className="h-4 w-4 text-carbo-green" /> Itens</p>
                  <div className="rounded-lg border border-border divide-y">
                    {(Array.isArray(detail.items) ? detail.items : []).map((it, i) => (
                      <div key={i} className="flex items-center justify-between px-3 py-2 text-xs">
                        <span className="truncate min-w-0">{it.name ?? "Item"} <span className="text-muted-foreground">× {it.quantity ?? 1}</span></span>
                        <span className="tabular-nums shrink-0">{brl(Number(it.total ?? (it.quantity ?? 0) * (it.unit_price ?? 0)))}</span>
                      </div>
                    ))}
                    {(!Array.isArray(detail.items) || detail.items.length === 0) && (
                      <p className="px-3 py-2 text-xs text-muted-foreground">Sem itens.</p>
                    )}
                  </div>
                </div>

                <div className="space-y-1 text-xs border-t border-border pt-2">
                  <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="tabular-nums">{brl(Number(detail.subtotal))}</span></div>
                  {Number(detail.shipping_cost) > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Frete</span><span className="tabular-nums">{brl(Number(detail.shipping_cost))}</span></div>}
                  {Number(detail.discount) > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Desconto</span><span className="tabular-nums">- {brl(Number(detail.discount))}</span></div>}
                  <div className="flex justify-between font-semibold text-sm pt-1"><span>Total</span><span className="tabular-nums">{brl(Number(detail.total))}</span></div>
                </div>

                {/* Dados fiscais e de pagamento — existiam no pedido e nunca
                    chegavam ao vendedor. É ele quem o cliente liga a cobrar. */}
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs rounded-lg border border-border p-3">
                  <div>
                    <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><FileText className="h-3.5 w-3.5" /> CNPJ / CPF</p>
                    <p className="font-medium">{fmtDoc(detail.cnpj)}</p>
                  </div>
                  <div>
                    <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><FileText className="h-3.5 w-3.5" /> Inscrição Estadual</p>
                    <p className="font-medium">{detail.customer_ie?.trim() || "Isento / não informado"}</p>
                  </div>
                  <div>
                    <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><CreditCard className="h-3.5 w-3.5" /> Forma de pagamento</p>
                    <p className="font-medium">{detail.payment_terms || "—"}</p>
                  </div>
                  <div>
                    <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Truck className="h-3.5 w-3.5" /> Frete</p>
                    <p className="font-medium">{detail.freight_type || "—"}</p>
                  </div>
                  {detail.invoice_number && (
                    <div>
                      <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><FileText className="h-3.5 w-3.5" /> Nota fiscal</p>
                      <p className="font-medium">{detail.invoice_number}</p>
                    </div>
                  )}
                </div>

                {/* Prazos combinados na venda. O vendedor prometeu a data; ele
                    precisa ver se ela ainda está de pé. */}
                {(detail.agreed_delivery_date || detail.ppf_date || detail.ppe_date) && (
                  <div className="grid grid-cols-3 gap-x-4 text-xs rounded-lg border border-border p-3">
                    <div>
                      <p className="text-muted-foreground mb-0.5">Entrega combinada</p>
                      <p className="font-medium">{fmtDay(detail.agreed_delivery_date)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground mb-0.5">Fabricar até (PPF)</p>
                      <p className="font-medium">{fmtDay(detail.ppf_date)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground mb-0.5">Expedir até (PPE)</p>
                      <p className="font-medium">{fmtDay(detail.ppe_date)}</p>
                    </div>
                  </div>
                )}

                {/* Expedição. Só aparece quando a operação já preencheu — bloco
                    vazio em todo pedido novo seria ruído. */}
                {(detail.shipment_volumes != null || detail.shipment_weight_kg != null || detail.shipment_carrier) && (
                  <div className="grid grid-cols-3 gap-x-4 text-xs rounded-lg border border-border p-3">
                    <div>
                      <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Boxes className="h-3.5 w-3.5" /> Volumes</p>
                      <p className="font-medium">{detail.shipment_volumes ?? "—"}</p>
                    </div>
                    <div>
                      <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Weight className="h-3.5 w-3.5" /> Peso bruto</p>
                      <p className="font-medium">{detail.shipment_weight_kg != null ? `${String(detail.shipment_weight_kg).replace(".", ",")} kg` : "—"}</p>
                    </div>
                    <div>
                      <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Truck className="h-3.5 w-3.5" /> Transportadora</p>
                      <p className="font-medium">{detail.shipment_carrier || "—"}</p>
                    </div>
                  </div>
                )}

                {detail.notes && (
                  <div className="text-xs"><span className="text-muted-foreground">Observações: </span>{detail.notes}</div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
