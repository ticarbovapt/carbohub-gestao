import { useEffect, useMemo, useRef, useState } from "react";
import { ErroDeLeitura, brlCompacto, numero } from "@carbo/shell";
import { DIAS_FINALIZADOS, useProjecaoRastreio } from "@/hooks/useProjecaoRastreio";
import { COLUNAS_PROJECAO, haQuanto, montarQuadro, quantosCabem, type CardProjecao } from "@/lib/projecao";

// Rastreio de vendas RESUMIDO para a TV: sete colunas, sem rolagem. O que não
// cabe na altura vira "+ N" no pé da coluna — a contagem e o valor do cabeçalho
// são sempre de TODOS os pedidos da coluna.

const ALTURA_CARD = 62;
const VAO = 6;

function Card({ c, agora }: { c: CardProjecao; agora: number }) {
  const p = c.pedido;
  const vendedor = p.vendedor_name?.trim().split(/\s+/)[0];
  const local = [p.delivery_city, p.delivery_state].filter(Boolean).join(" · ");
  return (
    <div className="rounded-lg border border-border bg-card px-2.5 py-1.5" style={{ height: ALTURA_CARD }}>
      <p className="truncate text-sm font-semibold leading-tight text-foreground">{p.customer_name || "Sem nome"}</p>
      <div className="mt-0.5 flex items-baseline justify-between gap-2 text-[11px] leading-tight text-muted-foreground">
        <p className="min-w-0 truncate">
          <span className="text-xs font-semibold tabular-nums text-foreground">{brlCompacto(Number(p.total) || 0)}</span>
          {p.order_number ? ` · ${p.order_number}` : ""}
        </p>
        <p className="shrink-0 tabular-nums">{haQuanto(c.desde, agora)}</p>
      </div>
      <p className="truncate text-[11px] leading-tight text-muted-foreground/70">
        {c.etiqueta && (
          <span className={`mr-1.5 font-semibold ${c.pede ? "text-amber-500" : "text-foreground/80"}`}>{c.etiqueta}</span>
        )}
        {[vendedor, local].filter(Boolean).join(" · ") || (c.etiqueta ? "" : " ")}
      </p>
    </div>
  );
}

export function RastreioProjecao({ ativa }: { ativa: boolean }) {
  const { data, error, isLoading, refetch } = useProjecaoRastreio();
  const quadro = useMemo(() => montarQuadro(data ?? []), [data]);

  const [agora, setAgora] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 60_000); return () => clearInterval(t); }, []);
  useEffect(() => { if (ativa) setAgora(Date.now()); }, [ativa]);

  // altura útil de uma coluna (todas têm a mesma)
  const corpoRef = useRef<HTMLDivElement>(null);
  const [altura, setAltura] = useState(0);
  useEffect(() => {
    const el = corpoRef.current;
    if (!el) return;
    const medir = () => setAltura(el.clientHeight);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const emAndamento = COLUNAS_PROJECAO.filter((c) => c.key !== "entregue");
  const qtdAndamento = emAndamento.reduce((s, c) => s + quadro.colunas[c.key].cards.length, 0);
  const valorAndamento = emAndamento.reduce((s, c) => s + quadro.colunas[c.key].total, 0);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4 lg:p-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div className="flex items-baseline gap-4">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Rastreio de vendas</h1>
          <p className="text-sm text-muted-foreground">
            <b className="font-semibold text-foreground tabular-nums">{numero(qtdAndamento)}</b> em andamento ·{" "}
            <b className="font-semibold text-foreground tabular-nums">{brlCompacto(valorAndamento)}</b>
          </p>
        </div>
        <p className="flex gap-4 text-sm text-muted-foreground">
          <span>Agendados <b className="font-semibold text-foreground tabular-nums">{numero(quadro.agendados)}</b></span>
          <span>Cancelados em {DIAS_FINALIZADOS} dias <b className="font-semibold text-foreground tabular-nums">{numero(quadro.cancelados)}</b></span>
        </p>
      </div>

      {error ? (
        <ErroDeLeitura erro={error} tentar={refetch} o="o rastreio de vendas" />
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-7 gap-2.5">
          {COLUNAS_PROJECAO.map((col, i) => {
            const c = quadro.colunas[col.key];
            const cabem = quantosCabem(altura, ALTURA_CARD, VAO, c.cards.length);
            const sobra = c.cards.length - cabem;
            return (
              <section key={col.key} className="flex min-h-0 min-w-0 flex-col rounded-xl border border-border bg-muted/30">
                <header className="border-b border-border px-2.5 py-2" style={{ boxShadow: `inset 0 3px 0 ${col.cor}`, borderTopLeftRadius: 12, borderTopRightRadius: 12 }}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="min-w-0 truncate text-sm font-semibold text-foreground">{col.label}</p>
                    <p className="shrink-0 text-lg font-bold tabular-nums leading-none text-foreground">{numero(c.cards.length)}</p>
                  </div>
                  <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                    {brlCompacto(c.total)}{col.key === "entregue" ? ` · ${DIAS_FINALIZADOS} dias` : ""}
                  </p>
                </header>
                <div ref={i === 0 ? corpoRef : undefined} className="min-h-0 flex-1 overflow-hidden p-1.5">
                  <div className="flex flex-col" style={{ gap: VAO }}>
                    {c.cards.slice(0, cabem).map((card) => <Card key={card.pedido.id} c={card} agora={agora} />)}
                    {sobra > 0 && (
                      <p className="flex items-center justify-center rounded-lg border border-dashed border-border text-sm font-semibold tabular-nums text-muted-foreground"
                         style={{ height: ALTURA_CARD }}>
                        + {numero(sobra)}
                      </p>
                    )}
                    {c.cards.length === 0 && !isLoading && (
                      <p className="py-3 text-center text-xs text-muted-foreground/60">—</p>
                    )}
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
