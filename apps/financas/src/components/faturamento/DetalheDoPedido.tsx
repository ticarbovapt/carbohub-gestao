import { Lock, Package } from "lucide-react";
import { BaixarNFButton } from "@/components/faturamento/BaixarNFButton";
import { serieDaNota } from "@/hooks/useNotasDosPedidos";
import { usePedidoDetalhe, type PedidoDetalhe } from "@/hooks/useNfsDoMes";
import { BaixarNfseButton } from "@/components/faturamento/BaixarNfseButton";
import { chaveDaNota, ROTULO_MOTIVO, rotuloNfse, type LinhaDoMes, type NotaDoMes } from "@/lib/nfsDoMes";
import { dataBR } from "@/lib/datas";

// ─────────────────────────────────────────────────────────────────────────────
// O detalhe da linha aberta em "NFs do mês" — o MESMO desenho do detalhe da
// venda no Sales (`apps/crm/src/pages/Vendas.tsx`): cliente, endereços, notas,
// produtos, resumo, pagamento, prazos, vendedor, observações e notas internas.
// Sem as ações (editar, cancelar): esta tela é de conferência do faturamento.
// ⚠️ Mudou o detalhe do Sales, confira este.
// ─────────────────────────────────────────────────────────────────────────────

const num = (v: unknown) => (v == null ? 0 : Number(v) || 0);
const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);
const pct = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

function fmtEntrega(r: PedidoDetalhe): string | null {
  const cityUf = [r.delivery_city, r.delivery_state].filter(Boolean).join("/");
  const cep = r.delivery_zip ? `CEP ${r.delivery_zip}` : "";
  return [r.delivery_address, cityUf, cep].filter(Boolean).join(" — ") || null;
}
function fmtFaturamento(e: Record<string, unknown> | null): string | null {
  if (!e) return null;
  const s = (k: string) => (e[k] != null ? String(e[k]) : "");
  const l1 = [s("logradouro"), s("numero")].filter(Boolean).join(", ");
  const l2 = [s("bairro"), [s("cidade"), s("uf")].filter(Boolean).join("/")].filter(Boolean).join(" · ");
  const cep = s("cep") ? `CEP ${s("cep")}` : "";
  return [l1, l2, cep].filter(Boolean).join(" — ") || null;
}

const Titulo = ({ children }: { children: React.ReactNode }) => (
  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{children}</p>
);

export function rotuloNota(nt: NotaDoMes): string {
  if (nt.nfse) return rotuloNfse(nt);
  const serie = serieDaNota(nt.serie, nt.chave_acesso);
  return `${nt.numero ?? `#${nt.bling_id}`}${serie ? ` · série ${serie}` : ""}`;
}

function LinhaNota({ nt, rotulo }: { nt: NotaDoMes; rotulo: string }) {
  const bonif = nt.papel === "bonificacao";
  if (nt.nfse) {
    return (
      <div className="space-y-0.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="text-muted-foreground">NFS-e:</span>
          <span className="font-medium">{rotuloNfse(nt)}</span>
          <span className="text-muted-foreground">
            {dataBR(nt.data_emissao)} · {brl(nt.valor)}
            {nt.nfse.liquido != null && Math.abs(nt.nfse.liquido - nt.valor) >= 0.01 ? ` · líquido ${brl(nt.nfse.liquido)}` : ""}
            {" · Portal Nacional"}
          </span>
          {nt.motivo && <span className="text-amber-600 dark:text-amber-500">não soma: {ROTULO_MOTIVO[nt.motivo]}</span>}
          {!nt.nfse.noEspelho && <span className="text-amber-600 dark:text-amber-500">PDF disponível em até 1 h</span>}
          <BaixarNfseButton nota={nt} label="Baixar" />
        </div>
        {nt.nfse.descricao && <p className="text-xs text-muted-foreground">{nt.nfse.descricao}</p>}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="text-muted-foreground">{rotulo}:</span>
      <span className={bonif ? "font-medium text-amber-600 dark:text-amber-500" : "font-medium"}>{rotuloNota(nt)}</span>
      <span className="text-muted-foreground">{dataBR(nt.data_emissao)} · {brl(nt.valor)} · {nt.conta === 2 ? "Filial SP" : "Matriz"}</span>
      {nt.motivo && nt.papel === "venda" && <span className="text-amber-600 dark:text-amber-500">não soma: {ROTULO_MOTIVO[nt.motivo]}</span>}
      <BaixarNFButton blingNfId={nt.bling_id} conta={nt.conta} pdfUrl={nt.pdf_url} xmlUrl={nt.xml_url} label="Baixar"
        className={bonif ? "border-amber-500/40 text-amber-600 hover:bg-amber-500/10 dark:text-amber-500" : undefined} />
    </div>
  );
}

export function DetalheDoPedido({ linha }: { linha: LinhaDoMes }) {
  const { data: p, isLoading, error } = usePedidoDetalhe(linha.pedidoId);

  const notas = (
    <div className="space-y-1.5">
      {linha.vendas.map((nt) => (
        <LinhaNota key={chaveDaNota(nt)} nt={nt} rotulo={linha.bonificacoes.length ? "NF da venda" : "Nota Fiscal"} />
      ))}
      {linha.bonificacoes.map((nt) => (
        <div key={`${nt.conta}-${nt.bling_id}`} className="space-y-0.5">
          <LinhaNota nt={nt} rotulo="NF de bonificação" />
          <p className="text-xs text-muted-foreground">remessa, não gera receita</p>
        </div>
      ))}
      {linha.remessas.map((nt) => (
        <LinhaNota key={`${nt.conta}-${nt.bling_id}`} nt={nt} rotulo="NF de remessa" />
      ))}
    </div>
  );

  if (!linha.pedidoId) {
    const nt = [...linha.vendas, ...linha.bonificacoes, ...linha.remessas][0];
    return (
      <div className="space-y-3">
        <div>
          <Titulo>{nt?.nfse ? "NFS-e emitida por fora do sistema" : "Nota sem pedido no sistema"}</Titulo>
          <div className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
            <div><span className="text-muted-foreground">{nt?.nfse ? "Tomador" : "Destinatário"}:</span> <span className="font-medium">{nt?.contato_nome || "—"}</span></div>
            <div><span className="text-muted-foreground">CNPJ/CPF:</span> <span className="font-medium">{nt?.contato_cnpj || "—"}</span></div>
          </div>
        </div>
        {notas}
      </div>
    );
  }
  if (isLoading) return <p className="text-xs text-muted-foreground">Carregando o pedido…</p>;
  if (error) return <p className="text-xs text-destructive">Não foi possível ler o pedido: {(error as Error).message}</p>;
  if (!p) return <div className="space-y-3"><p className="text-xs text-muted-foreground">Pedido não encontrado.</p>{notas}</div>;

  const items = Array.isArray(p.items) ? p.items : [];
  const itemsBruto = items.reduce((s, i) => s + num(i.quantity) * num(i.unit_price), 0);
  const itemsDesc = items.reduce((s, i) => s + num(i.discount_amount), 0);
  const subtotal = p.subtotal != null ? num(p.subtotal) : (itemsBruto || null);
  const desconto = p.discount != null ? num(p.discount) : itemsDesc;
  const percent = p.discount_percent != null ? num(p.discount_percent)
    : (subtotal && subtotal > 0 ? Math.round((desconto / subtotal) * 10000) / 100 : 0);
  const buyerNotes = p.buyer_notes && p.buyer_notes !== p.notes ? p.buyer_notes : null;
  const generalNotes = p.general_notes && p.general_notes !== p.notes && p.general_notes !== p.buyer_notes ? p.general_notes : null;

  return (
    <div className="space-y-4">
      <div>
        <Titulo>Cliente</Titulo>
        <div className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div><span className="text-muted-foreground">Razão social:</span> <span className="font-medium">{p.customer_name}</span></div>
          <div><span className="text-muted-foreground">Nome fantasia:</span>{" "}
            {p.customer_trade_name?.trim()
              ? <span className="font-medium">{p.customer_trade_name}</span>
              : <span className="italic text-muted-foreground/70">não informado</span>}
          </div>
          <div><span className="text-muted-foreground">CNPJ/CPF:</span> <span className="font-medium">{p.cnpj || "—"}</span></div>
          <div><span className="text-muted-foreground">Inscr. Estadual:</span> <span className="font-medium">{p.customer_ie || "—"}</span></div>
          <div><span className="text-muted-foreground">Contato:</span> <span className="font-medium">{[p.customer_email, p.customer_phone].filter(Boolean).join(" · ") || "—"}</span></div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Titulo>Endereço de Entrega</Titulo>
          <p className="text-xs">{fmtEntrega(p) || <span className="text-muted-foreground">—</span>}</p>
        </div>
        <div>
          <Titulo>Endereço de Faturamento (NF)</Titulo>
          <p className="text-xs">{p.billing_address ? fmtFaturamento(p.billing_address) : <span className="text-muted-foreground">Mesmo da entrega</span>}</p>
        </div>
      </div>

      {notas}

      <div>
        <div className="mb-2 flex items-center gap-2"><Package className="h-3.5 w-3.5 text-muted-foreground" /><Titulo>Produtos</Titulo></div>
        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sem itens.</p>
        ) : (
          <div className="grid gap-1.5">
            {items.map((item, idx) => {
              const bruto = num(item.quantity) * num(item.unit_price);
              const desc = num(item.discount_amount);
              const liquido = item.total != null ? num(item.total) : bruto - desc;
              const descLabel = desc > 0
                ? (item.discount_type === "percent" && bruto > 0 ? `− ${pct(Math.round((desc / bruto) * 10000) / 100)}` : `− ${brl(desc)}`)
                : null;
              return (
                <div key={idx} className="flex items-start justify-between gap-3 text-xs">
                  <span className="min-w-0 font-medium">{item.name}</span>
                  <div className="flex items-center gap-3 whitespace-nowrap text-muted-foreground">
                    <span>{num(item.quantity)} × {brl(num(item.unit_price))}</span>
                    {descLabel && <span className="text-destructive">{descLabel}</span>}
                    <span className="font-semibold text-foreground">{brl(liquido)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <div className="w-full space-y-0.5 text-xs sm:w-64">
          {subtotal != null && <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="tabular-nums">{brl(subtotal)}</span></div>}
          {desconto > 0 && <div className="flex justify-between text-destructive"><span>Desconto{percent > 0 ? ` (${pct(percent)})` : ""}</span><span className="tabular-nums">− {brl(desconto)}</span></div>}
          <div className="flex justify-between border-t pt-0.5 text-sm font-bold"><span>Total</span><span className="tabular-nums">{brl(num(p.total))}</span></div>
        </div>
      </div>

      {(p.payment_terms || p.freight_type || num(p.shipping_cost) > 0) && (
        <div>
          <Titulo>Pagamento</Titulo>
          <div className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
            {p.payment_terms && <div><span className="text-muted-foreground">Forma/condição:</span> <span className="font-medium">{p.payment_terms}</span></div>}
            {(p.freight_type || num(p.shipping_cost) > 0) && (
              <div><span className="text-muted-foreground">Frete:</span> <span className="font-medium">{[p.freight_type, num(p.shipping_cost) > 0 ? brl(num(p.shipping_cost)) : null].filter(Boolean).join(" · ")}</span></div>
            )}
          </div>
        </div>
      )}

      {(p.agreed_delivery_date || p.ppf_date || p.ppe_date) && (
        <div>
          <Titulo>Prazo de Entrega</Titulo>
          <div className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-3">
            {p.agreed_delivery_date && <div><span className="text-muted-foreground">Combinada:</span> <span className="font-medium">{dataBR(p.agreed_delivery_date)}</span></div>}
            {p.ppf_date && <div><span className="text-muted-foreground">Fabricar até (PPF):</span> <span className="font-medium">{dataBR(p.ppf_date)}</span></div>}
            {p.ppe_date && <div><span className="text-muted-foreground">Expedir até (PPE):</span> <span className="font-medium">{dataBR(p.ppe_date)}</span></div>}
          </div>
        </div>
      )}

      {(p.vendedor_name || p.po_number) && (
        <div className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
          {p.vendedor_name && <div><span className="text-muted-foreground">Vendedor:</span> <span className="font-medium">{p.vendedor_name}</span></div>}
          {p.po_number && <div><span className="text-muted-foreground">Nº pedido de compra (cliente):</span> <span className="font-medium">{p.po_number}</span></div>}
        </div>
      )}

      {(p.notes || buyerNotes || generalNotes) && (
        <div className="space-y-1">
          <Titulo>Observações (o cliente vê)</Titulo>
          {p.notes && <p className="whitespace-pre-line text-xs">{p.notes}</p>}
          {buyerNotes && <p className="whitespace-pre-line text-xs"><span className="text-muted-foreground">Comprador:</span> {buyerNotes}</p>}
          {generalNotes && <p className="whitespace-pre-line text-xs"><span className="text-muted-foreground">Gerais:</span> {generalNotes}</p>}
        </div>
      )}

      {p.internal_notes && (
        <div className="space-y-1 rounded-lg border border-amber-500/25 bg-amber-500/5 p-2.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-500">
            <Lock className="h-3 w-3" /> Notas internas — não mostrar ao cliente
          </p>
          <p className="whitespace-pre-line text-xs">{p.internal_notes}</p>
        </div>
      )}
    </div>
  );
}
