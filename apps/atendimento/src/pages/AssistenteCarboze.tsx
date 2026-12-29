// ─────────────────────────────────────────────────────────────────────────────
// Atendimento → `/assistente-carboze`: quem pediu o SAC ao Zé, o assistente do
// CarboZé (20261330). O nosso número manda a primeira mensagem no WhatsApp, e o
// quadro mostra quem respondeu, quem está sendo atendido e quem falta chamar.
// Estado na URL: ?periodo=7|30|90 &busca= &ver=<cartões por coluna> &pedido=<id>
// ⚠️ Ninguém arrasta cartão: a coluna sai da conversa do WhatsApp.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { QuadroRolavel, ErroDeLeitura, cn, useParamUrl } from "@carbo/shell";
import { Headset, Search } from "lucide-react";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PedidoCarbozeAberto } from "@/components/assistente/PedidoCarbozeAberto";
import { useQuadroCarboze, type CartaoCarboze } from "@/hooks/useAssistenteCarboze";
import { COLUNAS, ehParceiro, rotuloDoAssunto } from "@/lib/assistenteCarboze";
import { PASSO, PERIODOS, TETO, foneBr, haQuanto } from "@/lib/assistenteSite";

function Cartao({ c, abrir }: { c: CartaoCarboze; abrir: () => void }) {
  return (
    <article role="button" tabIndex={0} onClick={abrir}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); abrir(); } }}
      className="shrink-0 cursor-pointer space-y-1.5 rounded-lg border bg-card p-3 shadow-sm transition-colors hover:border-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-medium">{c.nome}</span>
        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{haQuanto(c.ultima_em)}</span>
      </div>
      <p className="truncate text-xs tabular-nums text-muted-foreground">{[foneBr(c.telefone), c.empresa].filter(Boolean).join(" · ")}</p>
      <p className="truncate text-xs font-medium">{rotuloDoAssunto(c.assunto)}</p>
      {c.mensagem && <p className="line-clamp-2 break-words text-xs text-muted-foreground">{c.mensagem}</p>}
      <div className="flex flex-wrap items-center gap-1">
        {ehParceiro(c.assunto) && <CarboBadge variant="success" size="sm">Parceiro</CarboBadge>}
        {c.situacao === "atendimento" && c.espera && <CarboBadge variant="warning" size="sm">Esperando resposta</CarboBadge>}
        {c.situacao === "chamar" && c.falhou && <CarboBadge variant="destructive" size="sm">Mensagem não entregue</CarboBadge>}
        {c.engano && <CarboBadge variant="destructive" size="sm">Não foi a pessoa</CarboBadge>}
        {c.responsavel_nome && <span className="ml-auto truncate text-[11px] text-muted-foreground">{c.responsavel_nome}</span>}
      </div>
    </article>
  );
}

export default function AssistenteCarboze() {
  const [periodoUrl, setPeriodo] = useParamUrl("periodo", "30");
  const [buscaUrl, setBusca] = useParamUrl("busca", "", { replace: true });
  const [verUrl, setVer] = useParamUrl("ver", String(PASSO), { replace: true });
  const [aberto, setAberto] = useParamUrl("pedido", "");

  const dias = PERIODOS.some((p) => String(p.dias) === periodoUrl) ? Number(periodoUrl) : 30;
  const ver = Math.max(PASSO, Math.min(TETO, Number(verUrl) || PASSO));

  // A busca vai para a URL depois que a pessoa para de digitar.
  const [digitado, setDigitado] = useState(buscaUrl);
  useEffect(() => { setDigitado(buscaUrl); }, [buscaUrl]);
  useEffect(() => {
    if (digitado.trim() === buscaUrl) return;
    const t = window.setTimeout(() => { setBusca(digitado.trim() || null); setVer(null); }, 350);
    return () => window.clearTimeout(t);
  }, [digitado, buscaUrl, setBusca, setVer]);

  const q = useQuadroCarboze({ dias, busca: buscaUrl, ver });
  const d = q.data;

  return (
    <div className="p-4 md:p-6">
      <div className="mx-auto max-w-[1800px] space-y-4">
        <CarboPageHeader icon={Headset} title="Assistente CarboZé" />

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-lg border p-1">
            {PERIODOS.map((p) => (
              <button key={p.dias} type="button" onClick={() => { setPeriodo(p.dias === 30 ? null : String(p.dias)); setVer(null); }}
                className={cn("rounded-md px-3 py-1.5 text-sm", dias === p.dias ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                <span>{p.rotulo}</span>
              </button>
            ))}
          </div>
          <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Buscar por nome, empresa ou telefone" placeholder="Nome, empresa ou telefone" className="h-9 pl-8"
              value={digitado} onChange={(e) => setDigitado(e.target.value)} />
          </div>
        </div>

        {q.error ? (
          <ErroDeLeitura erro={q.error} tentar={() => void q.refetch()} o="os pedidos" />
        ) : q.isLoading || !d ? (
          <div className="flex gap-3 overflow-hidden">
            {COLUNAS.map((c) => <div key={c.id} className="h-80 w-72 shrink-0 animate-pulse rounded-xl bg-muted/50" />)}
          </div>
        ) : (
          <QuadroRolavel envolve="relative" className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 md:snap-none">
            {COLUNAS.map((col) => {
              const { itens = [], total = 0 } = d.colunas[col.id] ?? {};
              return (
                <section key={col.id} aria-label={col.rotulo}
                  className="flex h-[70dvh] w-[86vw] shrink-0 snap-start flex-col rounded-xl border bg-muted/30 md:h-[max(440px,calc(100dvh-17rem))] md:w-72">
                  <header className="flex items-center gap-2 px-3.5 py-3">
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", col.ponto)} />
                    <h3 className="text-sm font-semibold tracking-tight">{col.rotulo}</h3>
                    <span className="ml-auto rounded-full border bg-background px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{total}</span>
                  </header>
                  <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2.5 pb-2.5 [scrollbar-width:thin]">
                    {itens.length === 0 ? (
                      <div className="rounded-lg border border-dashed py-6 text-center text-xs text-muted-foreground">Nenhum pedido</div>
                    ) : itens.map((c) => <Cartao key={c.id} c={c} abrir={() => setAberto(c.id)} />)}
                    {total > itens.length && (
                      <div className="shrink-0 space-y-1.5 pt-1 text-center">
                        <p className="text-[11px] tabular-nums text-muted-foreground">{itens.length} de {total}</p>
                        {ver < TETO && (
                          <Button size="sm" variant="outline" className="h-8 w-full" disabled={q.isFetching}
                            onClick={() => setVer(String(Math.min(TETO, ver + PASSO)))}>
                            <span>Mostrar mais</span>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </section>
              );
            })}
          </QuadroRolavel>
        )}
      </div>

      {aberto && <PedidoCarbozeAberto key={aberto} id={aberto} onFechar={() => setAberto(null)} />}
    </div>
  );
}
