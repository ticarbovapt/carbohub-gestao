// ─────────────────────────────────────────────────────────────────────────────
// Atendimento → Minha fila (`/minha-fila`). Plano: docs/atendimento-celula/PLANO.md
// O que a distribuição (ou um colega) deixou COMIGO, a conversa que espera há
// mais tempo primeiro, e a minha pausa. Gestão da equipe mora no Admin.
// ─────────────────────────────────────────────────────────────────────────────
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ListTodo, Pause, Play, Loader2, MessageCircle, PackageX, ClipboardCheck, Store } from "lucide-react";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { useMinhaFila, usePausarEu } from "@/hooks/useMinhaFila";
import { useMinhasMonitorias } from "@/hooks/useMinhasMonitorias";
import { passoDe, rotuloTipo } from "@/lib/posvendaCasos";

const MOTIVO: Record<string, string> = { folga: "Folga", ferias: "Férias", atestado: "Atestado", outro: "Ausente" };
const ESTADO: Record<string, string> = { aguardando_cliente: "Aguardando cliente", aguardando_terceiro: "Aguardando terceiro" };

const dataBR = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${a.slice(2)}`; };
const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function haQuanto(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

export default function MinhaFila() {
  const q = useMinhaFila();
  const pausar = usePausarEu();
  const monit = useMinhasMonitorias(1);
  const d = q.data;
  const m = d?.membro ?? null;

  const alternar = () => m && pausar.mutate(!m.pausado, {
    onSuccess: () => toast.success(m.pausado ? "Você voltou a receber." : "Pausado: você não recebe novos atendimentos."),
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  });

  return (
    <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-5">
      <CarboPageHeader
        icon={ListTodo}
        title="Minha fila"
        actions={m && m.ativo && !m.ausencia ? (
          <Button variant={m.pausado ? "default" : "outline"} onClick={alternar} disabled={pausar.isPending} className="gap-2">
            {m.pausado ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            <span>{m.pausado ? "Voltar a receber" : "Pausar"}</span>
          </Button>
        ) : undefined}
      />

      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler a sua fila: {q.error instanceof Error ? q.error.message : String(q.error)}
        </div>
      ) : q.isLoading || !d ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {!m || !m.ativo ? (
              <CarboBadge variant="draft">Fora da equipe do atendimento</CarboBadge>
            ) : m.ausencia ? (
              <CarboBadge variant="cancelled">{MOTIVO[m.ausencia.motivo] ?? "Ausente"} até {dataBR(m.ausencia.ate)}</CarboBadge>
            ) : m.pausado ? (
              <CarboBadge variant="paused">Pausado{m.pausado_desde ? ` desde ${quando(m.pausado_desde)}` : ""}</CarboBadge>
            ) : (
              <CarboBadge variant="completed">Recebendo</CarboBadge>
            )}
            {m && m.ativo && m.filas.length > 0 && <span className="text-muted-foreground">{m.filas.join(" · ")}</span>}
            {m && m.ativo && m.capacidade != null && (
              <span className="text-muted-foreground tabular-nums">· {d.conversas_total + d.casos.filter((c) => !c.estado || c.estado === "em_atendimento").length + (d.ml_total ?? 0)} de {m.capacidade} abertos</span>
            )}
          </div>

          {(monit.data?.a_dar_ciencia ?? 0) > 0 && (
            <Link to="/monitoria" className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm hover:bg-warning/15">
              <ClipboardCheck className="h-4 w-4 text-warning-foreground" />
              <span>
                {monit.data!.a_dar_ciencia === 1 ? "1 monitoria esperando sua ciência" : `${monit.data!.a_dar_ciencia} monitorias esperando sua ciência`}
              </span>
            </Link>
          )}

          <section className="rounded-lg border">
            <header className="flex items-center gap-2 border-b px-4 py-3">
              <MessageCircle className="h-4 w-4 text-muted-foreground" />
              <h2 className="font-semibold">Conversas</h2>
              <span className="text-sm text-muted-foreground tabular-nums">{d.conversas_total}</span>
              {d.esperando > 0 && <CarboBadge variant="warning">{d.esperando} esperando resposta</CarboBadge>}
            </header>
            {d.conversas.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">Nenhuma conversa com você.</p>
            ) : (
              <ul className="divide-y">
                {d.conversas.map((c) => (
                  <li key={`${c.numero_id}:${c.wa_id}`}>
                    <Link to={`/conversas?numero=${c.numero_id}&de=${c.wa_id}`}
                      className="flex items-start gap-3 px-4 py-3 hover:bg-muted/50">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-medium truncate">{c.nome ?? `+${c.wa_id}`}</span>
                          {c.numero_rotulo && <span className="text-xs text-muted-foreground">{c.numero_rotulo}</span>}
                        </div>
                        {c.ultima_texto && <p className="text-sm text-muted-foreground line-clamp-1">{c.ultima_direcao === "saida" ? "Você: " : ""}{c.ultima_texto}</p>}
                      </div>
                      <div className="shrink-0 text-right text-xs">
                        {c.espera_desde
                          ? <span className="font-semibold text-destructive">esperando há {haQuanto(c.espera_desde)}</span>
                          : c.ultima_em ? <span className="text-muted-foreground">{quando(c.ultima_em)}</span> : null}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {d.conversas_total > d.conversas.length && (
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                Mostrando {d.conversas.length} de {d.conversas_total}. As demais estão em Conversas → Minhas.
              </p>
            )}
          </section>

          {(d.ml_total ?? 0) > 0 && (
            <section className="rounded-lg border">
              <header className="flex items-center gap-2 border-b px-4 py-3">
                <Store className="h-4 w-4 text-muted-foreground" />
                <h2 className="font-semibold">Mercado Livre</h2>
                <span className="text-sm text-muted-foreground tabular-nums">{d.ml_total}</span>
              </header>
              <ul className="divide-y">
                {(d.ml ?? []).map((x) => (
                  <li key={`${x.tipo}:${x.ref}:${x.seller_id}`}>
                    <Link to={x.tipo === "reclamacao" ? `/mercado-livre?reclamacao=${x.ref}` : `/mercado-livre?aba=mensagens&conversa=${x.ref}:${x.seller_id}`}
                      className="flex items-start gap-3 px-4 py-3 hover:bg-muted/50">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-medium truncate">{x.tipo === "reclamacao" ? x.titulo : x.comprador ?? `Pedido ${x.ref}`}</span>
                          <span className="text-xs text-muted-foreground">{x.tipo === "reclamacao" ? x.comprador ?? "" : "mensagem"}</span>
                        </div>
                        {x.texto && <p className="text-sm text-muted-foreground line-clamp-1">{x.texto}</p>}
                      </div>
                      <div className="shrink-0 text-right text-xs">
                        {x.prazo
                          ? <span className={new Date(x.prazo).getTime() < Date.now() + 24 * 3600_000 ? "font-semibold text-destructive" : "text-muted-foreground"}>até {quando(x.prazo)}</span>
                          : x.quando ? <span className="font-semibold text-destructive">esperando há {haQuanto(x.quando)}</span> : null}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
              {(d.ml_total ?? 0) > (d.ml?.length ?? 0) && (
                <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                  Mostrando {d.ml?.length ?? 0} de {d.ml_total}. Os demais estão em Mercado Livre → Comigo.
                </p>
              )}
            </section>
          )}

          <section className="rounded-lg border">
            <header className="flex items-center gap-2 border-b px-4 py-3">
              <PackageX className="h-4 w-4 text-muted-foreground" />
              <h2 className="font-semibold">Casos de pós-venda</h2>
              <span className="text-sm text-muted-foreground tabular-nums">{d.casos_total}</span>
            </header>
            {d.casos.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">Nenhum caso com você.</p>
            ) : (
              <ul className="divide-y">
                {d.casos.map((c) => (
                  <li key={c.id}>
                    <Link to={`/pos-venda?pedido=${c.bling_id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-muted/50">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-medium truncate">{c.cliente ?? "Cliente"}</span>
                          {c.pedido_loja && <span className="text-xs text-muted-foreground">{c.pedido_loja}</span>}
                        </div>
                        <p className="text-sm text-muted-foreground line-clamp-1">
                          {rotuloTipo(c.tipo)} · {passoDe(c.tipo, c.passo)?.titulo ?? c.passo}
                        </p>
                      </div>
                      <div className="shrink-0 text-right text-xs space-y-1">
                        {c.estado && ESTADO[c.estado] && <CarboBadge variant="outline">{ESTADO[c.estado]}</CarboBadge>}
                        <div className="text-muted-foreground">desde {quando(c.aberto_em)}</div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {d.casos_total > d.casos.length && (
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                Mostrando {d.casos.length} de {d.casos_total}. Os demais estão em Pós-venda → Casos abertos.
              </p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
