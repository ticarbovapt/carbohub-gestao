import { useState } from "react";
import { CheckCircle2, XCircle, Receipt, FileUp, Download } from "lucide-react";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { ErroDeLeitura } from "@carbo/shell";
import { usePurchaseInvoices, usePurchaseOrders } from "@/hooks/usePurchasing";
import { LancarNFDialog } from "./OCActionsDialogs";
import type { PurchaseOrder } from "@/types/purchasing";
import { dataBR } from "@/lib/datas";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  CarboTable, CarboTableHeader, CarboTableBody, CarboTableRow, CarboTableHead, CarboTableCell,
} from "@/components/ui/carbo-table";

function MatchIcon({ match, okTitle, failTitle }: { match: boolean; okTitle: string; failTitle: string }) {
  return match ? (
    <CheckCircle2 className="h-4 w-4 text-success" aria-label={okTitle}><title>{okTitle}</title></CheckCircle2>
  ) : (
    <XCircle className="h-4 w-4 text-destructive" aria-label={failTitle}><title>{failTitle}</title></XCircle>
  );
}

// O bucket `purchase-invoices` é PRIVADO desde 02/12/2026 (antes a URL da NF
// de fornecedor abria sem login). `file_url` continua guardando a URL antiga
// (pública): daqui sai só o caminho, e o link assinado é pedido no clique.
const MARCA_BUCKET = "/purchase-invoices/";
function caminhoNoBucket(fileUrl: string): string {
  const i = fileUrl.indexOf(MARCA_BUCKET);
  const bruto = i >= 0 ? fileUrl.slice(i + MARCA_BUCKET.length) : fileUrl;
  return decodeURIComponent(bruto.split("?")[0]);
}

async function abrirNF(fileUrl: string) {
  const aba = window.open("", "_blank");
  const { data, error } = await supabase.storage
    .from("purchase-invoices")
    .createSignedUrl(caminhoNoBucket(fileUrl), 300);
  if (error || !data?.signedUrl) {
    aba?.close();
    toast.error("Não foi possível abrir a NF", { description: error?.message });
    return;
  }
  if (aba) aba.location.href = data.signedUrl;
  else window.location.href = data.signedUrl;
}

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v ?? 0);

// Aba Notas Fiscais = posto de trabalho de quem lança a NF (fiscal/financeiro).
// Fila: OCs já recebidas que ainda não têm NF lançada. A ação de lançar mora
// AQUI (não na aba de Ordens de Compra).
export function InvoicesList() {
  const { data: invoices, isLoading, error: erroNF, refetch: relerNF } = usePurchaseInvoices();
  const { data: orders, error: erroOC, refetch: relerOC } = usePurchaseOrders();
  const [nfOC, setNfOC] = useState<PurchaseOrder | null>(null);

  const ocNumberById = new Map((orders ?? []).map((o: any) => [o.id, o.oc_number]));
  const ocValueById = new Map((orders ?? []).map((o: any) => [o.id, Number(o.total_value) || 0]));
  const ocSupplierById = new Map((orders ?? []).map((o: any) => [o.id, o.supplier_name as string]));
  const ocWithInvoice = new Set((invoices ?? []).map((i) => i.purchase_order_id));

  // OCs recebidas (total ou parcial) e ainda sem NF lançada.
  const aguardando = (orders ?? []).filter(
    (o) => (o.status === "recebida" || o.status === "parcialmente_recebida") && !ocWithInvoice.has(o.id)
  );

  return (
    <div className="space-y-6">
      {/* Fila: aguardando lançamento de NF */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">Aguardando lançamento de NF</h3>
          {aguardando.length > 0 && <CarboBadge variant="warning" className="text-[10px]">{aguardando.length}</CarboBadge>}
        </div>
        <CarboTable>
          <CarboTableHeader>
            <CarboTableRow>
              <CarboTableHead>OC</CarboTableHead>
              <CarboTableHead>Fornecedor</CarboTableHead>
              <CarboTableHead>Valor OC</CarboTableHead>
              <CarboTableHead><span className="sr-only">Ação</span></CarboTableHead>
            </CarboTableRow>
          </CarboTableHeader>
          <CarboTableBody>
            {erroOC || erroNF ? (
              <CarboTableRow>
                <CarboTableCell colSpan={4}>
                  <ErroDeLeitura erro={erroOC ?? erroNF} tentar={() => { void relerOC(); void relerNF(); }} o="as ordens aguardando NF" />
                </CarboTableCell>
              </CarboTableRow>
            ) : !aguardando.length ? (
              <CarboTableRow>
                <CarboTableCell colSpan={4} className="text-center text-muted-foreground py-8">
                  <div className="flex flex-col items-center gap-2">
                    <FileUp className="h-8 w-8 text-muted-foreground/50" />
                    <span>Nenhuma OC aguardando NF</span>
                  </div>
                </CarboTableCell>
              </CarboTableRow>
            ) : (
              aguardando.map((oc) => (
                <CarboTableRow key={oc.id}>
                  <CarboTableCell className="font-mono font-medium">
                    <div className="flex items-center gap-2">
                      {oc.oc_number}
                      {oc.status === "parcialmente_recebida" && <CarboBadge variant="warning" className="text-[10px]">parcial</CarboBadge>}
                    </div>
                  </CarboTableCell>
                  <CarboTableCell>{oc.supplier_name}</CarboTableCell>
                  <CarboTableCell className="font-mono">{brl(oc.total_value)}</CarboTableCell>
                  <CarboTableCell>
                    <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setNfOC(oc)}>
                      <FileUp className="h-4 w-4" /> Lançar NF
                    </Button>
                  </CarboTableCell>
                </CarboTableRow>
              ))
            )}
          </CarboTableBody>
        </CarboTable>
      </div>

      {/* Histórico de NFs */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Notas fiscais lançadas</h3>
        <CarboTable>
          <CarboTableHeader>
            <CarboTableRow>
              <CarboTableHead>Nº NF</CarboTableHead>
              <CarboTableHead>OC</CarboTableHead>
              <CarboTableHead>Fornecedor</CarboTableHead>
              <CarboTableHead>Data NF</CarboTableHead>
              <CarboTableHead>Valor</CarboTableHead>
              <CarboTableHead>OC ✓</CarboTableHead>
              <CarboTableHead>Receb. ✓</CarboTableHead>
              <CarboTableHead>Valor ✓</CarboTableHead>
              <CarboTableHead>Verificação</CarboTableHead>
              <CarboTableHead>Anexo</CarboTableHead>
            </CarboTableRow>
          </CarboTableHeader>
          <CarboTableBody>
            {isLoading ? (
              <CarboTableRow>
                <CarboTableCell colSpan={10} className="text-center text-muted-foreground py-8">Carregando...</CarboTableCell>
              </CarboTableRow>
            ) : erroNF ? (
              <CarboTableRow>
                <CarboTableCell colSpan={10}><ErroDeLeitura erro={erroNF} tentar={relerNF} o="as notas fiscais" /></CarboTableCell>
              </CarboTableRow>
            ) : !invoices?.length ? (
              <CarboTableRow>
                <CarboTableCell colSpan={10} className="text-center text-muted-foreground py-8">
                  <div className="flex flex-col items-center gap-2">
                    <Receipt className="h-8 w-8 text-muted-foreground/50" />
                    <span>Nenhuma nota fiscal registrada</span>
                  </div>
                </CarboTableCell>
              </CarboTableRow>
            ) : (
              invoices.map((inv) => {
                const allMatch = inv.oc_match && inv.receiving_match && inv.value_match;
                return (
                  <CarboTableRow key={inv.id}>
                    <CarboTableCell className="font-mono font-medium">{inv.invoice_number}</CarboTableCell>
                    <CarboTableCell className="font-mono text-sm">{ocNumberById.get(inv.purchase_order_id) ?? "—"}</CarboTableCell>
                    <CarboTableCell className="text-sm">{ocSupplierById.get(inv.purchase_order_id) ?? "—"}</CarboTableCell>
                    <CarboTableCell className="text-sm">{dataBR(inv.invoice_date)}</CarboTableCell>
                    <CarboTableCell className="font-mono">
                      {brl(inv.invoice_value)}
                      {!inv.value_match && ocValueById.has(inv.purchase_order_id) && (
                        <span className="block text-[11px] text-destructive">OC {brl(ocValueById.get(inv.purchase_order_id)!)}</span>
                      )}
                    </CarboTableCell>
                    <CarboTableCell><MatchIcon match={inv.oc_match} okTitle="OC vinculada" failTitle="Sem OC vinculada" /></CarboTableCell>
                    <CarboTableCell><MatchIcon match={inv.receiving_match} okTitle="Recebimento conferido" failTitle="Sem recebimento conferido" /></CarboTableCell>
                    <CarboTableCell><MatchIcon match={inv.value_match} okTitle="Valor bate com a OC" failTitle="Valor diverge da OC" /></CarboTableCell>
                    <CarboTableCell>
                      <CarboBadge variant={allMatch ? "success" : "warning"} dot>
                        {allMatch ? "Conferida" : "Pendente"}
                      </CarboBadge>
                    </CarboTableCell>
                    <CarboTableCell>
                      {inv.file_url ? (
                        <button type="button" onClick={() => abrirNF(inv.file_url!)} className="inline-flex items-center gap-1 text-carbo-green text-sm hover:underline">
                          <Download className="h-3.5 w-3.5" /> Baixar
                        </button>
                      ) : (
                        <span className="text-muted-foreground text-sm">—</span>
                      )}
                    </CarboTableCell>
                  </CarboTableRow>
                );
              })
            )}
          </CarboTableBody>
        </CarboTable>
      </div>

      <LancarNFDialog oc={nfOC} onClose={() => setNfOC(null)} />
    </div>
  );
}
