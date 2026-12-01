// ─────────────────────────────────────────────────────────────────────────────
// "Resolver" com motivo e desfecho (Etapa 9.3, migração 20261244). Os TRÊS
// botões de resolver das Conversas passam por `useResolverConversa`: desligado
// no Admin, resolve direto como sempre; ligado, pergunta antes.
// ⚠️ A resolução continua pela `carbo_wa_definir_status` (travas de mensagem
//    nova e de dono) — `carbo_wa_resolver_tabulado` só a chama e classifica.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState, type ReactNode } from "react";
import { CheckCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useDefinirStatus } from "@/hooks/useConversas";
import {
  useOpcoesTabulacao, useResolverComMotivo, useClassificar, type ItemTab, type Tabulacao,
} from "@/hooks/useMotivoAoResolver";

const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface Alvo { wa_id: string; numero_id: string | null; ultima_entrada_em?: string | null }

function Escolha({ titulo, itens, valor, onEscolher }: {
  titulo: string; itens: ItemTab[]; valor: number | null; onEscolher: (id: number) => void;
}) {
  return (
    <div className="space-y-1.5" role="radiogroup" aria-label={titulo}>
      <p className="text-xs font-medium text-muted-foreground">{titulo}</p>
      <div className="flex flex-wrap gap-1.5">
        {itens.map((i) => (
          <button key={i.id} type="button" role="radio" aria-checked={valor === i.id} onClick={() => onEscolher(i.id)}
            className={cn("rounded-full border px-3 py-1 text-xs",
              valor === i.id ? "border-primary bg-primary/10 font-medium text-foreground" : "hover:bg-muted")}>
            {i.rotulo}
          </button>
        ))}
      </div>
    </div>
  );
}

/** O diálogo: resolver (com motivo) ou só classificar a resolução atual. */
export function DialogoMotivo({ alvo, modo, inicial, onFechar, onResolvidaSemMotivo }: {
  alvo: Alvo | null;
  modo: "resolver" | "classificar";
  inicial?: Tabulacao | null;
  onFechar: (resolveu: boolean) => void;
  onResolvidaSemMotivo?: () => void;
}) {
  const { data: op } = useOpcoesTabulacao();
  const resolver = useResolverComMotivo();
  const classificar = useClassificar();
  const [motivo, setMotivo] = useState<number | null>(null);
  const [desfecho, setDesfecho] = useState<number | null>(null);
  const [obs, setObs] = useState("");

  useEffect(() => {
    setMotivo(inicial?.motivo_id ?? null);
    setDesfecho(inicial?.desfecho_id ?? null);
    setObs(inicial?.obs ?? "");
  }, [alvo?.wa_id, alvo?.numero_id, inicial]);

  const ocupado = resolver.isPending || classificar.isPending;
  const pronto = motivo != null && desfecho != null;

  const confirmar = () => {
    if (!alvo || !pronto) return;
    const base = { numero_id: alvo.numero_id, wa_id: alvo.wa_id, motivo: motivo!, desfecho: desfecho!, obs };
    if (modo === "resolver") {
      resolver.mutate({ ...base, visto_ate: alvo.ultima_entrada_em ?? null }, {
        onSuccess: () => { toast.success("Conversa resolvida."); onFechar(true); },
        onError: (e) => toast.error(erroDe(e)),
      });
    } else {
      classificar.mutate(base, {
        onSuccess: () => { toast.success("Classificação salva."); onFechar(false); },
        onError: (e) => toast.error(erroDe(e)),
      });
    }
  };

  return (
    <Dialog open={!!alvo} onOpenChange={(v) => { if (!v) onFechar(false); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{modo === "resolver" ? "Resolver a conversa" : "Classificar o atendimento"}</DialogTitle>
        </DialogHeader>
        <div className="min-w-0 space-y-4">
          <Escolha titulo="Do que o cliente tratou" itens={op?.motivos ?? []} valor={motivo} onEscolher={setMotivo} />
          <Escolha titulo="Como terminou" itens={op?.desfechos ?? []} valor={desfecho} onEscolher={setDesfecho} />
          <Textarea value={obs} onChange={(e) => setObs(e.target.value)} rows={2} maxLength={1000}
            placeholder="Observação (opcional)" />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {modo === "resolver" && !op?.obrigatoria && onResolvidaSemMotivo && (
              <Button size="sm" variant="ghost" className="mr-auto" disabled={ocupado} onClick={onResolvidaSemMotivo}>
                Resolver sem classificar
              </Button>
            )}
            <Button size="sm" variant="outline" disabled={ocupado} onClick={() => onFechar(false)}>Cancelar</Button>
            <Button size="sm" className="gap-1.5" disabled={ocupado || !pronto} onClick={confirmar}>
              {ocupado ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCheck className="h-3.5 w-3.5" />}
              <span>{modo === "resolver" ? "Resolver" : "Salvar"}</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * O "Resolver" das Conversas. `resolver(c)` resolve direto quando a
 * classificação está desligada; ligada, abre o diálogo. Renderize `dialogo`.
 */
export function useResolverConversa(): {
  resolver: (c: Alvo, opts?: { toast?: string }) => void;
  pendente: boolean;
  dialogo: ReactNode;
} {
  const { data: op } = useOpcoesTabulacao();
  const definir = useDefinirStatus();
  const [alvo, setAlvo] = useState<Alvo | null>(null);
  const [aviso, setAviso] = useState<string | undefined>();

  const direto = (c: Alvo, msg?: string) => definir.mutate(
    { wa_id: c.wa_id, numero_id: c.numero_id, status: "resolvido", visto_ate: c.ultima_entrada_em ?? null },
    { onSuccess: () => { if (msg) toast.success(msg); }, onError: (e) => toast.error(erroDe(e)) });

  const resolver = (c: Alvo, opts?: { toast?: string }) => {
    if (op?.ativo && (op.motivos.length > 0 && op.desfechos.length > 0)) {
      setAviso(opts?.toast);
      setAlvo(c);
      return;
    }
    direto(c, opts?.toast);
  };

  return {
    resolver,
    pendente: definir.isPending,
    dialogo: (
      <DialogoMotivo alvo={alvo} modo="resolver" onFechar={() => setAlvo(null)}
        onResolvidaSemMotivo={() => { if (alvo) direto(alvo, aviso); setAlvo(null); }} />
    ),
  };
}
