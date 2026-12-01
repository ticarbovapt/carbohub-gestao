// ─────────────────────────────────────────────────────────────────────────────
// "Resumo semanal" do Painel da célula (Etapa 9.4, migração 20261245): liga o
// aviso de segunda-feira e mostra o texto que vai sair. Os números são os do
// próprio painel (`carbo_atend_celula_painel`), montados no banco.
// ─────────────────────────────────────────────────────────────────────────────
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useDefinirResumoSemanal, useResumoSemanal } from "@/hooks/useResumoSemanal";

const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
const dataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export function ResumoSemanalDialog({ onFechar }: { onFechar: () => void }) {
  const q = useResumoSemanal(true);
  const definir = useDefinirResumoSemanal();
  const d = q.data;

  const alternar = (v: boolean) => definir.mutate(v, {
    onSuccess: () => toast.success(v ? "Resumo semanal ligado." : "Resumo semanal desligado."),
    onError: (e) => toast.error(erroDe(e)),
  });

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Resumo semanal</DialogTitle></DialogHeader>
        {q.error ? (
          <p className="text-sm text-destructive">Não foi possível ler o resumo: {erroDe(q.error)}</p>
        ) : !d ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <div className="min-w-0 space-y-4 text-sm">
            <label className="flex items-center justify-between gap-4">
              <span className="font-medium">Enviar toda segunda às 8h37</span>
              <Switch checked={d.config.ativo} disabled={definir.isPending} onCheckedChange={alternar} />
            </label>
            <div>
              <p className="text-muted-foreground">Recebem</p>
              <p>{d.destinatarios.length ? d.destinatarios.join(", ") : "Ninguém"}</p>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3">
              <p className="font-medium">{d.previa.titulo}</p>
              <p className="mt-1 text-muted-foreground">{d.previa.texto}</p>
            </div>
            {d.enviados.length > 0 && (
              <div className="space-y-2">
                <p className="text-muted-foreground">Enviados</p>
                <ul className="space-y-2">
                  {d.enviados.map((e) => (
                    <li key={e.semana} className="rounded-md border p-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="font-medium">{e.titulo}</span>
                        <span className="text-xs text-muted-foreground">
                          {dataHora(e.enviado_em)} · {e.destinatarios} {e.destinatarios === 1 ? "pessoa" : "pessoas"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{e.texto}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
