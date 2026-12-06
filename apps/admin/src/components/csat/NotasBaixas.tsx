// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → CSAT, aba "Notas baixas" (migração 20261243, Etapa 9.2
// de docs/atendimento-celula/PLANO.md). Nota até `detrator_ate` (padrão 2) vira
// tarefa: a tratar → em contato → encerrada com desfecho.
// Estado na URL: ?situacao=abertos|encerrados|todos &pagina= &nota=<id>
// ⚠️ Só no Admin (o `CsatResumo.tsx` é o arquivo idêntico nos dois apps).
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { useParamUrl } from "@carbo/shell";
import { ChevronLeft, ChevronRight, ExternalLink, Loader2, Phone, RotateCcw, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  DESFECHO, SITUACAO, useNotaBaixa, useNotasBaixas, useTratarNota,
  type DesfechoNota, type FiltroNotas, type NotaBaixa, type SituacaoNota,
} from "@/hooks/useCsatNotasBaixas";

const ATENDIMENTO = "https://atendimento.carbohub.com.br";
const linkConversa = (n: NotaBaixa) => `${ATENDIMENTO}/conversas?${new URLSearchParams({ numero: n.numero_id, de: n.wa_id }).toString()}`;
const quando = (iso: string | null | undefined) => iso
  ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : "—";
function haQuanto(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}
const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
const cliente = (n: NotaBaixa) => n.cliente ?? `+${n.wa_id}`;

const COR_SITUACAO: Record<SituacaoNota, string> = {
  a_tratar: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  em_contato: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  encerrado: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
};
const ACAO: Record<string, string> = { em_contato: "em contato", encerrou: "encerrou", reabriu: "reabriu", anotou: "anotou" };

function Estrela({ n }: { n: number }) {
  return (
    <span className={cn("inline-flex items-center gap-1 font-semibold tabular-nums", n <= 1 ? "text-rose-600" : "text-orange-600")}>
      <Star className="h-3.5 w-3.5 fill-current" />{n}
    </span>
  );
}
function Situacao({ s }: { s: SituacaoNota }) {
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium", COR_SITUACAO[s])}>{SITUACAO[s]}</span>;
}

export function NotasBaixas() {
  const [filtroUrl, setFiltro] = useParamUrl("situacao", "abertos");
  const filtro: FiltroNotas = filtroUrl === "encerrados" || filtroUrl === "todos" ? filtroUrl : "abertos";
  const [paginaUrl, setPagina] = useParamUrl("pagina", "1");
  const pagina = Math.max(1, Number(paginaUrl) || 1);
  const [aberta, setAberta] = useParamUrl("nota", "");

  const q = useNotasBaixas(filtro, pagina);
  const d = q.data;
  const paginas = d ? Math.max(1, Math.ceil(d.total / d.por_pagina)) : 1;

  const filtros: { id: FiltroNotas; rotulo: string; n?: number }[] = [
    { id: "abertos", rotulo: "Abertas", n: d ? d.contagens.a_tratar + d.contagens.em_contato : undefined },
    { id: "encerrados", rotulo: "Encerradas", n: d?.contagens.encerrados },
    { id: "todos", rotulo: "Todas" },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1 rounded-lg border p-1 w-fit">
        {filtros.map((f) => (
          <button key={f.id} type="button" onClick={() => { setFiltro(f.id === "abertos" ? null : f.id); setPagina(null); }}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${filtro === f.id ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
            <span>{f.rotulo}</span>
            {f.n != null && f.n > 0 && <span className="tabular-nums opacity-80">{f.n}</span>}
          </button>
        ))}
      </div>

      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler: {erroDe(q.error)}
        </div>
      ) : q.isLoading || !d ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : d.itens.length === 0 ? (
        <div className="rounded-lg border p-6 text-sm text-muted-foreground">
          {filtro === "abertos" ? "Nenhuma nota baixa esperando." : "Nenhuma nota baixa aqui."}
        </div>
      ) : (
        <section className="rounded-lg border">
          <ul className="divide-y">
            {d.itens.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => setAberta(n.id)}
                  className={cn("flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-muted/50",
                    aberta === n.id && "bg-muted/50")}>
                  <span className="w-8"><Estrela n={n.nota} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{cliente(n)}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[n.atendente_nome ?? "Sem atendente", n.numero].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">{haQuanto(n.respondido_em)}</span>
                  <span className="flex min-w-36 flex-col items-end gap-0.5">
                    <Situacao s={n.situacao} />
                    {n.situacao === "encerrado" && n.desfecho && <span className="text-xs text-muted-foreground">{DESFECHO[n.desfecho]}</span>}
                    {n.situacao === "em_contato" && n.responsavel_nome && <span className="text-xs text-muted-foreground">{n.responsavel_nome}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {paginas > 1 && (
            <footer className="flex items-center justify-between border-t px-4 py-2 text-sm">
              <span className="text-muted-foreground tabular-nums">Página {pagina} de {paginas} · {d.total}</span>
              <div className="flex gap-1">
                <Button aria-label="Página anterior" variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1 <= 1 ? null : String(pagina - 1))}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button aria-label="Próxima página" variant="outline" size="sm" disabled={pagina >= paginas} onClick={() => setPagina(String(pagina + 1))}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </footer>
          )}
        </section>
      )}

      <NotaAberta id={aberta || null} onFechar={() => setAberta(null)} />
    </div>
  );
}

function NotaAberta({ id, onFechar }: { id: string | null; onFechar: () => void }) {
  const q = useNotaBaixa(id);
  const n = q.data;
  const tratar = useTratarNota();
  const [encerrando, setEncerrando] = useState(false);
  const [desfecho, setDesfecho] = useState<DesfechoNota | null>(null);
  const [obs, setObs] = useState("");

  useEffect(() => { setEncerrando(false); setDesfecho(null); setObs(""); }, [id]);

  const agir = (acao: "em_contato" | "encerrar" | "reabrir" | "anotar", ok: string) => {
    if (!n) return;
    tratar.mutate({ id: n.id, acao, desfecho: acao === "encerrar" ? desfecho : null, obs, esperado: n.situacao }, {
      onSuccess: () => { toast.success(ok); setObs(""); setEncerrando(false); setDesfecho(null); },
      onError: (e) => toast.error(erroDe(e)),
    });
  };

  return (
    <Dialog open={!!id} onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nota baixa no CSAT</DialogTitle>
        </DialogHeader>
        {q.error ? (
          <p className="text-sm text-destructive">Não foi possível ler: {erroDe(q.error)}</p>
        ) : q.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : !n ? (
          <p className="text-sm text-muted-foreground">Esta avaliação não é uma nota baixa.</p>
        ) : (
          <div className="min-w-0 space-y-4">
            <div className="flex items-start gap-3">
              <div className="text-lg"><Estrela n={n.nota} /></div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{cliente(n)}</p>
                <p className="text-xs text-muted-foreground">
                  {[n.atendente_nome ?? "Sem atendente", n.numero, `avaliou ${quando(n.respondido_em)}`].filter(Boolean).join(" · ")}
                </p>
              </div>
              <Situacao s={n.situacao} />
            </div>

            <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
              <a href={linkConversa(n)} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /><span>Abrir a conversa</span></a>
            </Button>

            {!!n.historico?.length && (
              <ol className="space-y-2 border-l pl-3">
                {n.historico.map((h, i) => (
                  <li key={i} className="text-sm">
                    <p className="text-xs text-muted-foreground">
                      {h.por_nome ?? "—"} {ACAO[h.acao]}{h.desfecho ? `: ${DESFECHO[h.desfecho]}` : ""} · {quando(h.em)}
                    </p>
                    {h.obs && <p className="whitespace-pre-wrap break-words">{h.obs}</p>}
                  </li>
                ))}
              </ol>
            )}

            {encerrando && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Como terminou">
                {(Object.keys(DESFECHO) as DesfechoNota[]).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={desfecho === k} onClick={() => setDesfecho(k)}
                    className={cn("rounded-md border px-3 py-2 text-left text-sm",
                      desfecho === k ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted")}>
                    {DESFECHO[k]}
                  </button>
                ))}
              </div>
            )}

            {n.situacao !== "encerrado" || encerrando ? (
              <Textarea value={obs} onChange={(e) => setObs(e.target.value)} rows={3} maxLength={2000}
                placeholder={encerrando && desfecho === "nao_procede" ? "Por que não procede" : "Observação"} />
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              {n.situacao === "a_tratar" && !encerrando && (
                <Button size="sm" variant="outline" className="gap-1.5" disabled={tratar.isPending}
                  onClick={() => agir("em_contato", "Marcada em contato.")}>
                  <Phone className="h-3.5 w-3.5" /><span>Estou em contato</span>
                </Button>
              )}
              {n.situacao === "em_contato" && !encerrando && (
                <Button size="sm" variant="ghost" disabled={tratar.isPending || !obs.trim()}
                  onClick={() => agir("anotar", "Anotado.")}>Anotar</Button>
              )}
              {n.situacao !== "encerrado" && !encerrando && (
                <Button size="sm" disabled={tratar.isPending} onClick={() => setEncerrando(true)}>Encerrar</Button>
              )}
              {encerrando && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => { setEncerrando(false); setDesfecho(null); }}>Voltar</Button>
                  <Button size="sm" disabled={tratar.isPending || !desfecho || (desfecho === "nao_procede" && !obs.trim())}
                    onClick={() => agir("encerrar", "Encerrada.")}>Encerrar</Button>
                </>
              )}
              {n.situacao === "encerrado" && (
                <Button size="sm" variant="outline" className="gap-1.5" disabled={tratar.isPending}
                  onClick={() => agir("reabrir", "Reaberta.")}>
                  <RotateCcw className="h-3.5 w-3.5" /><span>Reabrir</span>
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
