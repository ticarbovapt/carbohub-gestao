// ─────────────────────────────────────────────────────────────────────────────
// Assistente CarboZé → o pedido aberto (`?pedido=<id>`): o que a pessoa contou ao
// Zé, a mensagem que mandamos e "marcar como resolvido" (20261328).
// ─────────────────────────────────────────────────────────────────────────────
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ErroDeLeitura } from "@carbo/shell";
import { CheckCircle2, Copy, Loader2, MessageCircle, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { useMarcarPedido, usePedidoCarboze, type PedidoCarboze } from "@/hooks/useAssistenteCarboze";
import { foneBr } from "@/lib/assistenteSite";
import { ehParceiro, linkDaConversa, porQueNaoSaiu, rotuloDaSituacao, rotuloDoAssunto } from "@/lib/assistenteCarboze";

const quando = (iso: string | null) => iso
  ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : null;
const erro = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-2 py-1 text-sm">
      <dt className="text-muted-foreground">{rotulo}</dt>
      <dd className="min-w-0 whitespace-pre-wrap break-words">{children}</dd>
    </div>
  );
}
function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
      <dl className="divide-y rounded-lg border px-3">{children}</dl>
    </section>
  );
}

function Corpo({ c }: { c: PedidoCarboze }) {
  return (
    <div className="mt-4 space-y-4">
      <Bloco titulo="Pedido">
        <Linha rotulo="Situação">{rotuloDaSituacao(c.situacao)}</Linha>
        <Linha rotulo="Assunto">{rotuloDoAssunto(c.assunto)}</Linha>
        <Linha rotulo="Empresa">{c.empresa}</Linha>
        <Linha rotulo="CPF">{c.cpf}</Linha>
        <Linha rotulo="Pedido ou nota">{c.pedido}</Linha>
        <Linha rotulo="Mensagem">{c.mensagem}</Linha>
        <Linha rotulo="Chegou">{quando(c.recebido_em)}</Linha>
        <Linha rotulo="Responsável">{c.responsavel_nome}</Linha>
      </Bloco>
      <Bloco titulo="WhatsApp">
        <Linha rotulo="Não saiu">{porQueNaoSaiu(c)}</Linha>
        {(c.msg_status === "enviada" || c.msg_status === "ja_enviada") && (
          <>
            <Linha rotulo="Enviada">{quando(c.msg_em)}</Linha>
            <Linha rotulo="Entregue">{quando(c.entregue_em)}</Linha>
            <Linha rotulo="Lida">{quando(c.lido_em)}</Linha>
            <Linha rotulo="Texto">{c.msg_texto}</Linha>
          </>
        )}
      </Bloco>
    </div>
  );
}

export function PedidoCarbozeAberto({ id, onFechar }: { id: string; onFechar: () => void }) {
  const q = usePedidoCarboze(id);
  const marcar = useMarcarPedido();
  const [nota, setNota] = useState("");
  const c = q.data;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(foneBr(c?.telefone));
      toast.success("Telefone copiado.");
    } catch (e) { erro(e); }
  };
  const resolver = (resolvido: boolean) => marcar.mutate(
    { id, resolvido, nota: resolvido ? nota.trim() : undefined },
    { onSuccess: () => { toast.success(resolvido ? "Marcado como resolvido." : "Voltou para o quadro."); setNota(""); }, onError: erro },
  );

  return (
    <Sheet open onOpenChange={(o) => { if (!o) onFechar(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader className="pr-8 text-left">
          <SheetTitle className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 break-words">{c?.nome ?? (q.isLoading ? "…" : "Pedido")}</span>
            {c && ehParceiro(c.assunto) && <CarboBadge variant="success" size="sm">Parceiro</CarboBadge>}
            {c?.engano && <CarboBadge variant="destructive" size="sm">Não foi a pessoa</CarboBadge>}
          </SheetTitle>
          {c && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm tabular-nums">{foneBr(c.telefone)}</span>
              <Button aria-label="Copiar telefone" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => void copiar()}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
              <Button asChild size="sm" variant="outline" className="h-7 gap-1.5">
                <Link to={linkDaConversa(c)}><MessageCircle className="h-3.5 w-3.5" /><span>Conversas</span></Link>
              </Button>
            </div>
          )}
        </SheetHeader>

        {q.error ? (
          <div className="mt-4"><ErroDeLeitura erro={q.error} tentar={() => void q.refetch()} o="o pedido" /></div>
        ) : q.isLoading ? (
          <div className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : !c ? (
          <p className="mt-6 rounded-lg border p-4 text-sm text-muted-foreground">Pedido não encontrado.</p>
        ) : (
          <>
            <Corpo c={c} />
            {c.resolvido_em ? (
              <section className="mt-4 space-y-2 rounded-lg border p-3">
                <div className="flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{["Resolvido", c.resolvido_por_nome && `por ${c.resolvido_por_nome}`].filter(Boolean).join(" ")} · {quando(c.resolvido_em)}</span>
                </div>
                {c.resolvido_nota && <p className="whitespace-pre-wrap break-words text-sm">{c.resolvido_nota}</p>}
                <Button size="sm" variant="ghost" className="h-8 gap-1.5" disabled={marcar.isPending} onClick={() => resolver(false)}>
                  <Undo2 className="h-3.5 w-3.5" /><span>Desfazer</span>
                </Button>
              </section>
            ) : c.situacao !== "resolvido" && (
              <section className="mt-4 space-y-2 rounded-lg border p-3">
                <Textarea aria-label="Anotação" placeholder="Anotação" value={nota} maxLength={1000} rows={2}
                  onChange={(e) => setNota(e.target.value)} />
                <Button size="sm" className="h-8 gap-1.5" disabled={marcar.isPending} onClick={() => resolver(true)}>
                  <CheckCircle2 className="h-3.5 w-3.5" /><span>Marcar como resolvido</span>
                </Button>
              </section>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
