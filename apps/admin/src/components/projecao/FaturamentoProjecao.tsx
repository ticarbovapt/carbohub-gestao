import { useEffect, useMemo } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { ErroDeLeitura, brlCompacto, inicialMaiuscula, numeroCompacto, pct as pctFmt } from "@carbo/shell";
import { useProjecaoFaturamento } from "@/hooks/useProjecaoFaturamento";
import { CANAIS_FAT, resumirFaturamento, type PontoCurva } from "@/lib/projecaoFaturamento";

// Faturamento do mês para a TV: o que já foi faturado pelas NOTAS emitidas no
// mês (a regra do Finanças → NFs do mês), em On-line, B2B e CarboVAPT, e a soma.
// À esquerda o total e os canais; à direita o acumulado dia a dia contra o mês
// anterior. ⚠️ Só leitura. A conta mora em `lib/projecaoFaturamento.ts`.

const brl0 = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0, maximumFractionDigits: 0 });

function Variacao({ v, contra, grande = false }: { v: number | null; contra: string; grande?: boolean }) {
  if (v == null) return <span className="text-xs text-muted-foreground">sem {contra} para comparar</span>;
  const Icone = v > 0 ? TrendingUp : v < 0 ? TrendingDown : Minus;
  const cor = v > 0 ? "text-emerald-400" : v < 0 ? "text-red-400" : "text-muted-foreground";
  return (
    <span className={`inline-flex items-center gap-1.5 font-semibold tabular-nums ${cor} ${grande ? "text-lg" : "text-sm"}`}>
      <Icone className={grande ? "h-5 w-5" : "h-4 w-4"} aria-hidden />
      {v > 0 ? "+" : ""}{pctFmt(v)}
      <span className="font-normal text-muted-foreground">contra {contra}</span>
    </span>
  );
}

function Dica({ active, payload, label, nomeAnterior }: { active?: boolean; payload?: any[]; label?: number; nomeAnterior: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]?.payload as PontoCurva | undefined;
  if (!p) return null;
  return (
    <div className="rounded-lg border border-border px-3 py-2 text-xs shadow-xl" style={{ background: "hsl(var(--popover))" }}>
      <p className="mb-1 font-semibold text-foreground">Até o dia {label}</p>
      {p.atual != null && CANAIS_FAT.map((c) => (
        <p key={c.key} className="flex items-center justify-between gap-6 text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: c.cor }} />{c.label}</span>
          <span className="tabular-nums text-foreground">{brl0(p[c.key] ?? 0)}</span>
        </p>
      ))}
      {p.atual != null && (
        <p className="mt-1 flex items-center justify-between gap-6 border-t border-border pt-1 font-semibold text-foreground">
          <span>Total</span><span className="tabular-nums">{brl0(p.atual)}</span>
        </p>
      )}
      {p.anterior != null && (
        <p className="mt-1 flex items-center justify-between gap-6 text-muted-foreground">
          <span>{inicialMaiuscula(nomeAnterior)}</span><span className="tabular-nums">{brl0(p.anterior)}</span>
        </p>
      )}
    </div>
  );
}

export function FaturamentoProjecao({ ativa }: { ativa: boolean }) {
  const { hoje, periodos: p, atual, anterior } = useProjecaoFaturamento(ativa);
  // relê quando a tela entra em cena (uma vez por volta)
  useEffect(() => { if (ativa) void atual.refetch(); }, [ativa]); // eslint-disable-line react-hooks/exhaustive-deps

  const r = useMemo(
    () => resumirFaturamento(atual.data?.linhas ?? [], anterior.data?.linhas ?? [], hoje),
    [atual.data, anterior.data, hoje],
  );
  const temAnterior = !anterior.error && anterior.data != null;
  const carregando = atual.isLoading && !atual.data;
  const marcas = [1, 5, 10, 15, 20, 25, r.curva.length].filter((d, i, a) => a.indexOf(d) === i);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4 lg:overflow-hidden lg:p-5" data-faturamento>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="flex items-baseline gap-4">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Faturamento do mês</h1>
          <p className="text-sm text-muted-foreground">{inicialMaiuscula(p.nomeMes)}</p>
        </div>
        <p className="text-sm text-muted-foreground">
          Notas emitidas até o dia <b className="font-semibold tabular-nums text-foreground">{p.dia}</b> de {p.diasNoMes}
        </p>
      </div>

      {atual.error ? (
        <ErroDeLeitura erro={atual.error} tentar={() => void atual.refetch()} o="o faturamento do mês" />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
          <div className="flex flex-col gap-3 lg:min-h-0">
            <section className="rounded-xl border border-border bg-card p-4 lg:p-5" data-fat-total>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Total faturado</p>
              <p className="mt-1 text-5xl font-bold leading-none tracking-tight tabular-nums text-foreground min-[1500px]:text-6xl">
                {carregando ? "…" : brl0(r.total)}
              </p>
              <p className="mt-3">
                {temAnterior ? <Variacao v={r.variacao} contra={`${p.nomeAnterior} até o dia ${p.dia}`} grande /> : <span className="text-sm text-muted-foreground">—</span>}
              </p>
              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
                <div data-fat-hoje>
                  <p className="text-lg font-bold tabular-nums text-foreground min-[1500px]:text-xl">{carregando ? "…" : brlCompacto(r.hoje)}</p>
                  <p className="text-[11px] text-muted-foreground">faturado hoje</p>
                </div>
                <div>
                  <p className="text-lg font-bold tabular-nums text-foreground min-[1500px]:text-xl">{carregando ? "…" : r.notas.toLocaleString("pt-BR")}</p>
                  <p className="text-[11px] text-muted-foreground">notas no mês</p>
                </div>
                <div>
                  <p className="text-lg font-bold tabular-nums text-foreground min-[1500px]:text-xl">{temAnterior ? brlCompacto(r.anterior.total) : "—"}</p>
                  <p className="text-[11px] text-muted-foreground">{p.nomeAnterior} fechou em</p>
                </div>
              </div>
            </section>

            <section className="flex flex-col justify-around gap-5 rounded-xl lg:min-h-0 lg:flex-1 lg:gap-3 border border-border bg-card p-4 lg:p-5" data-fat-canais>
              {CANAIS_FAT.map((c) => {
                const k = r.canais[c.key];
                return (
                  <div key={c.key} data-fat-canal={c.key}>
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="flex min-w-0 items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                        <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: c.cor }} aria-hidden />
                        {c.label}
                      </p>
                      <p className="shrink-0 text-3xl font-bold leading-none tabular-nums text-foreground min-[1500px]:text-4xl">
                        {carregando ? "…" : brl0(k.valor)}
                      </p>
                    </div>
                    <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full transition-all duration-700" style={{ width: `${k.parte ?? 0}%`, background: c.cor }} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted-foreground">
                      <p className="tabular-nums">
                        {k.notas.toLocaleString("pt-BR")} {k.notas === 1 ? "nota" : "notas"}
                        {k.pedidosPlataforma > 0 && (
                          <span data-fat-plataforma> + {k.pedidosPlataforma.toLocaleString("pt-BR")} {k.pedidosPlataforma === 1 ? "pedido" : "pedidos"} do ML Full</span>
                        )}
                        {k.parte != null && <> · {pctFmt(k.parte)} do total</>}
                        {k.hoje > 0 && <> · hoje {brlCompacto(k.hoje)}</>}
                      </p>
                      {temAnterior && <Variacao v={k.variacao} contra={p.nomeAnterior} />}
                    </div>
                    {/* O vendido do mês é o número da Meta Ecommerce: faturado e
                        vendido não são iguais (pago que ainda não tem nota). */}
                    {c.key === "online" && atual.data?.vendido && (
                      <p className="mt-1 text-xs tabular-nums text-muted-foreground" data-fat-vendido>
                        Vendido no mês <span className="font-semibold text-foreground">{brl0(atual.data.vendido.valor)}</span>
                        {" · "}{atual.data.vendido.pedidos.toLocaleString("pt-BR")} pedidos
                      </p>
                    )}
                    {c.key === "online" && atual.data?.erros.plataforma && (
                      <p className="mt-1 text-xs text-red-500">ML Full não foi lido: {atual.data.erros.plataforma}</p>
                    )}
                  </div>
                );
              })}
            </section>
          </div>

          <section className="flex h-80 flex-col rounded-xl border border-border bg-card p-4 lg:h-auto lg:min-h-0 lg:p-5" data-fat-curva>
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Acumulado no mês</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {CANAIS_FAT.map((c) => (
                  <span key={c.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.cor }} aria-hidden />{c.label}</span>
                ))}
                {temAnterior && (
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block w-5 border-t-2 border-dashed border-muted-foreground" aria-hidden />{inicialMaiuscula(p.nomeAnterior)}
                  </span>
                )}
              </div>
            </div>
            <div className="mt-3 min-h-0 flex-1" role="img"
                 aria-label={`Faturamento acumulado de ${p.nomeMes} até o dia ${p.dia}: ${brl0(r.total)}.${temAnterior ? ` ${inicialMaiuscula(p.nomeAnterior)} até o mesmo dia: ${brl0(r.anterior.ateODia)}.` : ""}`}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={r.curva} margin={{ top: 22, right: 16, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeOpacity={0.6} vertical={false} />
                  <XAxis dataKey="dia" type="number" domain={[1, r.curva.length]} ticks={marcas} allowDecimals={false}
                         tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} dy={4} />
                  <YAxis tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={68}
                         tickFormatter={(v: number) => numeroCompacto(v).replace(/ /g, "\u00a0")} />
                  <Tooltip content={<Dica nomeAnterior={p.nomeAnterior} />} cursor={{ stroke: "hsl(var(--muted-foreground))", strokeOpacity: 0.5 }} />
                  {CANAIS_FAT.map((c) => (
                    <Area key={c.key} type="monotone" dataKey={c.key} name={c.label} stackId="mes"
                          fill={c.cor} fillOpacity={0.9} stroke="hsl(var(--card))" strokeWidth={2}
                          isAnimationActive={false} activeDot={false} />
                  ))}
                  {temAnterior && (
                    <Line type="monotone" dataKey="anterior" name={inicialMaiuscula(p.nomeAnterior)} stroke="hsl(var(--muted-foreground))"
                          strokeWidth={2} strokeDasharray="6 5" dot={false} isAnimationActive={false} />
                  )}
                  {p.dia < r.curva.length && (
                    <ReferenceLine x={p.dia} stroke="hsl(var(--foreground))" strokeOpacity={0.35}
                                   label={{ value: "hoje", position: "top", fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
