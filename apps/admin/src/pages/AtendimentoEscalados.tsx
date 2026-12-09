// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Escalados (`/atendimento/escalados`). O que os
// atendentes escalaram para o gestor (migração 20261225, docs/atendimento-celula/
// PLANO.md). Saiu do app Atendimento em 01/12/2026 ("só eu ver"). O gestor abre
// o item (no Atendimento), trata pela tela normal dele e marca resolvido aqui.
// Estado na URL: ?aba=aguardando|resolvidos &pagina= &escalado=<id>
// ─────────────────────────────────────────────────────────────────────────────
import { useParamUrl, confirmar, pedirTexto } from "@carbo/shell";
import { ArrowUpCircle, Check, ChevronLeft, ChevronRight, ExternalLink, Loader2, MessageCircle, ShoppingBag, Store, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import {
  useEscaladosLista, useResolverEscalado, useCancelarEscalado, linkDoItem, type Escalado, type OrigemEscalado,
} from "@/hooks/useEscalados";

const ORIGEM: Record<OrigemEscalado, { rotulo: string; Icone: typeof Store }> = {
  whatsapp: { rotulo: "WhatsApp", Icone: MessageCircle },
  ml_reclamacao: { rotulo: "Mercado Livre · reclamação", Icone: Store },
  ml_conversa: { rotulo: "Mercado Livre · mensagem", Icone: Store },
  shopee_devolucao: { rotulo: "Shopee · devolução", Icone: ShoppingBag },
  shopee_conversa: { rotulo: "Shopee · chat", Icone: ShoppingBag },
};

const quando = (iso: string | null) => iso
  ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : "—";
function haQuanto(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}
const erro = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

export default function Escalados() {
  const [abaUrl, setAba] = useParamUrl("aba", "aguardando");
  const aba = abaUrl === "resolvidos" ? "resolvidos" : "aguardando";
  const [paginaUrl, setPagina] = useParamUrl("pagina", "1");
  const pagina = Math.max(1, Number(paginaUrl) || 1);
  const [destaque] = useParamUrl("escalado", "");

  const q = useEscaladosLista(aba === "aguardando" ? "aberto" : "fechado", pagina);
  const d = q.data;
  const paginas = d ? Math.max(1, Math.ceil(d.total / d.por_pagina)) : 1;
  const resolver = useResolverEscalado();
  const cancelar = useCancelarEscalado();

  const abas = [
    { id: "aguardando", rotulo: "Aguardando", n: d?.abertos },
    { id: "resolvidos", rotulo: "Resolvidos" },
  ] as const;

  const resolverItem = async (e: Escalado) => {
    const nota = await pedirTexto({ titulo: "Marcar como resolvido", rotulo: "Retorno para quem escalou (opcional)", multilinha: true, confirmar: "Resolver" });
    if (nota === null) return;
    resolver.mutate({ id: e.id, nota }, { onSuccess: () => toast.success("Resolvido."), onError: erro });
  };
  const desfazer = async (e: Escalado) => {
    if (!(await confirmar({ titulo: "Desfazer o escalado?", mensagem: "O atendimento volta para quem escalou.", confirmar: "Desfazer" }))) return;
    cancelar.mutate({ id: e.id }, { onSuccess: () => toast.success("Desfeito."), onError: erro });
  };

  return (
    <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-4">
      <CarboPageHeader icon={ArrowUpCircle} title="Escalados" />

      <div className="flex flex-wrap gap-1 rounded-lg border p-1 w-fit">
        {abas.map((a) => (
          <button key={a.id} type="button" onClick={() => { setAba(a.id === "aguardando" ? null : a.id); setPagina(null); }}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${aba === a.id ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
            <span>{a.rotulo}</span>
            {"n" in a && !!a.n && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-500 px-1.5 text-[10px] font-semibold text-white tabular-nums">{a.n}</span>
            )}
          </button>
        ))}
      </div>

      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler: {q.error instanceof Error ? q.error.message : String(q.error)}
        </div>
      ) : q.isLoading || !d ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : d.itens.length === 0 ? (
        <div className="rounded-lg border p-6 text-sm text-muted-foreground">
          {aba === "aguardando" ? "Nada escalado esperando." : "Nada resolvido ainda."}
        </div>
      ) : (
        <section className="rounded-lg border">
          <ul className="divide-y">
            {d.itens.map((e) => {
              const o = ORIGEM[e.origem];
              const meu = e.escalado_por === d.eu;
              return (
                <li key={e.id} className={`flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start ${destaque === e.id ? "bg-violet-500/5" : ""}`}>
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-500/10 text-violet-600 dark:text-violet-300">
                    <o.Icone className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium">{e.titulo ?? "Atendimento"}</span>
                      <span className="text-xs text-muted-foreground">{e.detalhe ?? o.rotulo}</span>
                      {e.status === "cancelado" && <CarboBadge variant="draft" size="sm">Desfeito</CarboBadge>}
                    </div>
                    <p className="whitespace-pre-wrap break-words text-sm">{e.motivo}</p>
                    <p className="text-xs text-muted-foreground">
                      {meu ? "Você" : e.escalado_por_nome ?? "—"} escalou {aba === "aguardando" ? haQuanto(e.escalado_em) : `em ${quando(e.escalado_em)}`}
                      {e.status !== "aberto" && ` · ${e.status === "resolvido" ? "resolvido" : "desfeito"} por ${e.fechado_por_nome ?? "—"} em ${quando(e.fechado_em)}`}
                    </p>
                    {e.nota && <p className="rounded-md bg-muted/50 px-2.5 py-1.5 text-sm"><span className="text-muted-foreground">Retorno: </span>{e.nota}</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                    <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
                      <a href={linkDoItem(e.origem, e.ref)}><ExternalLink className="h-3.5 w-3.5" /><span>Abrir</span></a>
                    </Button>
                    {e.status === "aberto" && d.gestor && (
                      <Button size="sm" className="h-8 gap-1.5" disabled={resolver.isPending} onClick={() => void resolverItem(e)}>
                        <Check className="h-3.5 w-3.5" /><span>Resolver</span>
                      </Button>
                    )}
                    {e.status === "aberto" && (d.gestor || meu) && (
                      <Button size="sm" variant="ghost" className="h-8 gap-1.5" disabled={cancelar.isPending} onClick={() => void desfazer(e)}>
                        <Undo2 className="h-3.5 w-3.5" /><span>Desfazer</span>
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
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
    </main>
  );
}
