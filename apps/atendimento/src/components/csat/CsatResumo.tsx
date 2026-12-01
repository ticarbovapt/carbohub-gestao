// ─────────────────────────────────────────────────────────────────────────────
// CSAT — o painel da pesquisa de satisfação (Etapa 7b). IDÊNTICO no Atendimento
// (aba CSAT da tela da célula) e no Admin (`/atendimento/csat`). Cada app passa
// o próprio link para a conversa.
// ─────────────────────────────────────────────────────────────────────────────
import { Loader2, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { useCsatResumo, csatPct, respostaPct, type CsatKpis } from "@/hooks/useCsat";

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const num = (v: number | null | undefined, casas = 0) =>
  v == null ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const COR: Record<number, string> = {
  5: "bg-emerald-500", 4: "bg-lime-500", 3: "bg-amber-400", 2: "bg-orange-500", 1: "bg-red-500",
};
const TEXTO_NOTA: Record<number, string> = {
  5: "text-emerald-600 dark:text-emerald-400", 4: "text-lime-600 dark:text-lime-400",
  3: "text-amber-600 dark:text-amber-400", 2: "text-orange-600 dark:text-orange-400", 1: "text-red-600 dark:text-red-400",
};

function Variacao({ atual, anterior, sufixo = "p.p." }: { atual: number | null; anterior: number | null; sufixo?: string }) {
  if (atual == null || anterior == null) return null;
  const d = atual - anterior;
  if (d === 0) return <span className="text-xs text-muted-foreground">estável vs. anterior</span>;
  return (
    <span className={cn("text-xs", d > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400")}>
      {d > 0 ? "+" : ""}{num(d, sufixo === "p.p." ? 0 : 2)} {sufixo} vs. anterior
    </span>
  );
}

function Cartao({ titulo, valor, sub, rodape }: { titulo: string; valor: string; sub?: string; rodape?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-sm text-muted-foreground">{titulo}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{valor}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
      {rodape && <div className="mt-2">{rodape}</div>}
    </div>
  );
}

function Nota({ n }: { n: number }) {
  return (
    <span className={cn("inline-flex items-center gap-1 font-semibold tabular-nums", TEXTO_NOTA[n])}>
      <Star className="h-3.5 w-3.5 fill-current" />{n}
    </span>
  );
}

export function CsatResumoPainel({ de, ate, atendente, numero, linkConversa, onAtendente }: {
  de: string; ate: string; atendente: string | null; numero: string | null;
  /** O endereço da conversa no app (ou nulo, sem link). */
  linkConversa: (numeroId: string, waId: string) => string | null;
  onAtendente?: (id: string) => void;
}) {
  const q = useCsatResumo(de, ate, atendente, numero);
  const d = q.data;
  if (q.error) {
    const msg = (q.error as { message?: string })?.message ?? String(q.error);
    return <p className="rounded-xl border border-red-500/40 bg-red-500/[0.06] p-4 text-sm">Não foi possível carregar o CSAT: {msg}</p>;
  }
  if (!d) {
    return (
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[104px] rounded-xl" />)}
      </div>
    );
  }
  const k: CsatKpis | undefined = d.kpis.atual;
  const a: CsatKpis | undefined = d.kpis.anterior;
  const maxDist = Math.max(1, ...d.distribuicao.map((x) => x.n));
  const totalDist = d.distribuicao.reduce((s, x) => s + x.n, 0);

  return (
    <div className="space-y-4">
      {!d.config.ativo && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
          Pesquisa desligada.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Cartao titulo="CSAT" valor={csatPct(k) == null ? "—" : `${csatPct(k)}%`}
          sub={k ? `${num(k.satisfeitos)} de ${num(k.respondidos)} deram 4 ou 5` : "sem respostas"}
          rodape={<Variacao atual={csatPct(k)} anterior={csatPct(a)} />} />
        <Cartao titulo="Nota média" valor={k?.media == null ? "—" : num(k.media, 1)} sub="de 1 a 5"
          rodape={<Variacao atual={k?.media ?? null} anterior={a?.media ?? null} sufixo="" />} />
        <Cartao titulo="Responderam" valor={respostaPct(k) == null ? "—" : `${respostaPct(k)}%`}
          sub={k ? `${num(k.respondidos)} de ${num(k.enviados)} pesquisas` : "nenhuma pesquisa"} />
        <Cartao titulo="Insatisfeitos" valor={num(k?.insatisfeitos ?? 0)} sub="nota 1 ou 2"
          rodape={k?.falharam ? <span className="text-xs text-muted-foreground">{num(k.falharam)} pesquisa(s) não saíram</span> : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">Notas</h2>
          <div className="space-y-2">
            {d.distribuicao.map((x) => (
              <div key={x.nota} className="flex items-center gap-2 text-sm">
                <span className="w-6"><Nota n={x.nota} /></span>
                <div className="h-2 flex-1 rounded-full bg-muted">
                  <div className={cn("h-2 rounded-full", COR[x.nota])} style={{ width: `${(100 * x.n) / maxDist}%` }} />
                </div>
                <span className="w-16 text-right tabular-nums text-muted-foreground">
                  {num(x.n)}{totalDist ? ` · ${Math.round((100 * x.n) / totalDist)}%` : ""}
                </span>
              </div>
            ))}
          </div>
        </section>

        {d.gestor && !d.pessoa ? (
          <section className="rounded-xl border bg-card p-4 lg:col-span-2">
            <h2 className="mb-3 text-sm font-semibold">Por atendente</h2>
            {d.por_atendente.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma pesquisa no período.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr><th className="pb-2 font-medium">Atendente</th><th className="pb-2 text-right font-medium">CSAT</th>
                    <th className="pb-2 text-right font-medium">Média</th><th className="pb-2 text-right font-medium">Responderam</th>
                    <th className="pb-2 text-right font-medium">Insatisfeitos</th></tr>
                </thead>
                <tbody className="divide-y">
                  {d.por_atendente.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2">
                        {onAtendente
                          ? <button type="button" className="font-medium hover:underline" onClick={() => onAtendente(p.id)}>{p.nome ?? "—"}</button>
                          : <span className="font-medium">{p.nome ?? "—"}</span>}
                      </td>
                      <td className="py-2 text-right tabular-nums">{csatPct(p) == null ? "—" : `${csatPct(p)}%`}</td>
                      <td className="py-2 text-right tabular-nums">{num(p.media, 1)}</td>
                      <td className="py-2 text-right tabular-nums">{num(p.respondidos)} de {num(p.enviados)}</td>
                      <td className="py-2 text-right tabular-nums">{num(p.insatisfeitos)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        ) : (
          <section className="rounded-xl border bg-card p-4 lg:col-span-2">
            <h2 className="mb-3 text-sm font-semibold">Por dia</h2>
            <div className="flex h-32 items-end gap-0.5">
              {(() => {
                const max = Math.max(1, ...d.diario.map((x) => x.respondidos));
                return d.diario.map((x) => (
                  <div key={x.dia} className="flex h-full flex-1 flex-col justify-end"
                    title={`${x.dia.slice(8, 10)}/${x.dia.slice(5, 7)}: ${x.satisfeitos} de ${x.respondidos} satisfeitos`}>
                    <div className="w-full rounded-t bg-red-400/70" style={{ height: `${(100 * (x.respondidos - x.satisfeitos)) / max}%` }} />
                    <div className="w-full bg-emerald-500" style={{ height: `${(100 * x.satisfeitos) / max}%` }} />
                  </div>
                ));
              })()}
            </div>
          </section>
        )}
      </div>

      <section className="rounded-xl border bg-card">
        <h2 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
          Últimas avaliações {q.isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        </h2>
        {d.ultimas.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Nenhuma avaliação no período.</p>
        ) : (
          <ul className="divide-y">
            {d.ultimas.map((u) => {
              const href = linkConversa(u.numero_id, u.wa_id);
              const nome = u.cliente ?? `+${u.wa_id}`;
              return (
                <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                  <Nota n={u.nota} />
                  {href ? <a href={href} className="font-medium hover:underline">{nome}</a> : <span className="font-medium">{nome}</span>}
                  <span className="text-xs text-muted-foreground">{[u.numero, u.atendente_nome].filter(Boolean).join(" · ")}</span>
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">{quando(u.respondido_em)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
