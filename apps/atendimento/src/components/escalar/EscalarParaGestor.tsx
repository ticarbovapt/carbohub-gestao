// ─────────────────────────────────────────────────────────────────────────────
// "Escalar para o gestor" no item (conversa do WhatsApp, Mercado Livre, Shopee).
// O atendente escala com o motivo; o item ganha a etiqueta "Escalado" e sai da
// fila e das métricas dele. O gestor resolve (aqui ou na aba Escalados).
// Migração 20261225; regra em docs/atendimento-celula/PLANO.md.
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { ArrowUpCircle, Check, Loader2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { confirmar, pedirTexto } from "@carbo/shell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  useEscaladoDe, useEscalar, useResolverEscalado, useCancelarEscalado, type OrigemEscalado,
} from "@/hooks/useEscalados";

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const erro = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

export function EscalarParaGestor({ origem, refItem, compacto, cabecalho }: {
  origem: OrigemEscalado; refItem: string | null; compacto?: boolean;
  /** No cabeçalho da conversa: botão curto "Escalar" e, se escalado, a etiqueta que abre o detalhe. */
  cabecalho?: boolean;
}) {
  const [verDetalhe, setVerDetalhe] = useState(false);
  const q = useEscaladoDe(origem, refItem);
  const escalar = useEscalar();
  const resolver = useResolverEscalado();
  const cancelar = useCancelarEscalado();
  if (!refItem || !q.data) return null;
  const { escalado: e, gestor, eu } = q.data;
  const ocupado = escalar.isPending || resolver.isPending || cancelar.isPending;

  if (!e) {
    if (gestor) return null;
    return (
      <Button size="sm" variant="outline" className={`gap-1.5 ${compacto ? "h-8" : ""}`} disabled={ocupado}
        onClick={async () => {
          const motivo = await pedirTexto({
            titulo: "Escalar para o gestor",
            rotulo: "Por que precisa do gestor?",
            placeholder: "Ex.: cliente pede reembolso total; ameaçou Procon",
            obrigatorio: true, multilinha: true, confirmar: "Escalar",
          });
          if (!motivo || !refItem) return;
          escalar.mutate({ origem, ref: refItem, motivo }, {
            onSuccess: () => toast.success("Escalado. O gestor foi avisado."),
            onError: erro,
          });
        }}>
        {escalar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUpCircle className="h-3.5 w-3.5" />}
        <span>{cabecalho ? "Escalar" : "Escalar para o gestor"}</span>
      </Button>
    );
  }

  const cartao = (
    <div className="space-y-2 rounded-lg border border-violet-500/40 bg-violet-500/10 p-3 text-sm">
      <div className="flex items-center gap-1.5 font-medium text-violet-700 dark:text-violet-300">
        <ArrowUpCircle className="h-4 w-4" /><span>Escalado para o gestor</span>
      </div>
      <p className="whitespace-pre-wrap break-words">{e.motivo}</p>
      <p className="text-xs text-muted-foreground">{e.escalado_por_nome ?? "—"} · {quando(e.escalado_em)}</p>
      <div className="flex flex-wrap gap-2">
        {gestor && (
          <Button size="sm" className="h-8 gap-1.5" disabled={ocupado}
            onClick={async () => {
              const nota = await pedirTexto({
                titulo: "Marcar como resolvido",
                rotulo: "Retorno para quem escalou (opcional)",
                multilinha: true, confirmar: "Resolver",
              });
              if (nota === null) return;
              resolver.mutate({ id: e.id, nota }, { onSuccess: () => toast.success("Resolvido."), onError: erro });
            }}>
            <Check className="h-3.5 w-3.5" /><span>Resolver</span>
          </Button>
        )}
        {(gestor || e.escalado_por === eu) && (
          <Button size="sm" variant="ghost" className="h-8 gap-1.5" disabled={ocupado}
            onClick={async () => {
              if (!(await confirmar({ titulo: "Desfazer o escalado?", mensagem: "O atendimento volta para quem escalou.", confirmar: "Desfazer" }))) return;
              cancelar.mutate({ id: e.id }, { onSuccess: () => toast.success("Desfeito."), onError: erro });
            }}>
            <Undo2 className="h-3.5 w-3.5" /><span>Desfazer</span>
          </Button>
        )}
      </div>
    </div>
  );

  if (!cabecalho) return cartao;
  return (
    <>
      <Button size="sm" variant="outline" className="h-8 gap-1.5 border-violet-500/50 text-violet-700 dark:text-violet-300"
        title={e.motivo} onClick={() => setVerDetalhe(true)}>
        <ArrowUpCircle className="h-3.5 w-3.5" /><span>Escalado</span>
      </Button>
      <Dialog open={verDetalhe} onOpenChange={setVerDetalhe}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Escalado para o gestor</DialogTitle></DialogHeader>
          {cartao}
        </DialogContent>
      </Dialog>
    </>
  );
}
