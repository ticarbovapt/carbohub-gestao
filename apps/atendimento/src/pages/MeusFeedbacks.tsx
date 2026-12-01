// ─────────────────────────────────────────────────────────────────────────────
// Atendimento → Meus 1:1 (`/feedbacks`). Etapa 9.5 de docs/atendimento-celula/PLANO.md.
// O atendente lê os 1:1 que a gestão registrou, marca os combinados que fez e dá
// ciência (com comentário). Estado: ?item=<id> (o 1:1 do aviso, em destaque).
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { useParamUrl } from "@carbo/shell";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Handshake, Loader2 } from "lucide-react";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CartaoFeedback, TabelaNumeros, dataBR, hojeBR, type Feedback1a1 } from "@/components/feedback/Feedback1a1Ui";
import { useMeus1a1, useCiente1a1, useMarcarCombinado } from "@/hooks/useMeus1a1";

const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function MeusFeedbacks() {
  const [item] = useParamUrl("item", "");
  const q = useMeus1a1();
  const marcar = useMarcarCombinado();
  const d = q.data;

  useEffect(() => {
    if (item && d) document.getElementById(`fb-${item}`)?.scrollIntoView({ block: "center" });
  }, [item, d]);

  const onMarcar = (id: string, feita: boolean) =>
    marcar.mutate({ id, feita }, { onError: (e) => toast.error(erroDe(e)) });
  const atrasado = !!d?.proximo_em && d.proximo_em < hojeBR();

  return (
    <main className="mx-auto max-w-4xl px-4 sm:px-6 py-6 space-y-5">
      <CarboPageHeader icon={Handshake} title="Meus 1:1" />
      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler: {erroDe(q.error)}
        </div>
      ) : !d ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg border p-4">
              <div className="text-xs text-muted-foreground">Esperando sua ciência</div>
              <div className={`text-2xl font-semibold tabular-nums ${d.a_dar_ciencia > 0 ? "text-warning-foreground" : ""}`}>{d.a_dar_ciencia}</div>
            </div>
            <div className="rounded-lg border p-4">
              <div className="text-xs text-muted-foreground">Combinados em aberto</div>
              <div className="text-2xl font-semibold tabular-nums">{d.acoes_abertas}</div>
            </div>
            <div className="rounded-lg border p-4">
              <div className="text-xs text-muted-foreground">Próximo 1:1</div>
              <div className={`text-lg font-semibold tabular-nums ${atrasado ? "text-destructive" : ""}`}>{dataBR(d.proximo_em)}</div>
            </div>
          </div>
          {d.feedbacks.length === 0 ? (
            <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">Nenhum 1:1 ainda.</div>
          ) : (
            <div className="space-y-3">
              {d.feedbacks.map((f) => (
                <CartaoFeedback key={f.id} f={f} destaque={f.id === item}
                  onMarcar={onMarcar} marcando={marcar.isPending}
                  rodape={<Rodape f={f} />} />
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}

function Rodape({ f }: { f: Feedback1a1 }) {
  const ciente = useCiente1a1();
  const [comentario, setComentario] = useState("");
  const [numeros, setNumeros] = useState(false);
  return (
    <div className="space-y-3 border-t pt-3">
      {f.numeros && f.numeros.semanas.length > 0 && (
        <div className="space-y-2">
          <Button variant="ghost" size="sm" className="-ml-2 gap-1" onClick={() => setNumeros((v) => !v)}>
            {numeros ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            <span>Seus números na época</span>
          </Button>
          {numeros && <TabelaNumeros numeros={f.numeros} />}
        </div>
      )}
      {!f.ciente_em && (
        <div className="space-y-2">
          <Textarea rows={2} maxLength={2000} placeholder="Comentário (opcional)" value={comentario}
            onChange={(e) => setComentario(e.target.value)} />
          <div className="flex justify-end">
            <Button disabled={ciente.isPending}
              onClick={() => ciente.mutate({ id: f.id, comentario }, {
                onSuccess: () => toast.success("Ciência registrada."),
                onError: (e) => toast.error(erroDe(e)),
              })}>
              {ciente.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}<span>Dar ciência</span>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
