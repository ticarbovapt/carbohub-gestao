import { useEffect, useMemo, useRef, useState } from "react";
import { getDate, getDaysInMonth, startOfMonth } from "date-fns";
import { ChevronsUp, TrendingDown, TrendingUp } from "lucide-react";
import { ErroDeLeitura, brlCompacto, inicialMaiuscula, pct as pctFmt } from "@carbo/shell";
import { ProfileAvatar } from "@/components/ui/profile-avatar";
import {
  useMetasFilial, useMetasSemMeta, useMetasVendedores, useMetasVendido,
} from "@/hooks/useMetasVendedores";
import { escalaDoPodio, vezesAMeta } from "@/lib/projecao";

// Metas dos vendedores para a TV: os MESMOS números do Placar de Metas
// (`crm_metas_board` + filial + sem meta + vendido), numa tela só, sem rolagem.
// À esquerda o time e o pódio; à direita uma linha fina por vendedor.
// ⚠️ Só leitura e só o mês corrente. Regra nova de meta entra no Placar
// (`DashboardsMetas.tsx`) e aqui — as contas abaixo são as de lá.

type Cor = "green" | "yellow" | "red" | "gray";
const COR: Record<Cor, { barra: string; texto: string }> = {
  green:  { barra: "#22c55e", texto: "text-green-500" },
  yellow: { barra: "#f59e0b", texto: "text-amber-500" },
  red:    { barra: "#ef4444", texto: "text-red-500" },
  gray:   { barra: "#64748b", texto: "text-muted-foreground" },
};
function corDoRitmo(pct: number, temMeta: boolean, esperado: number): Cor {
  if (!temMeta) return "gray";
  if (pct >= esperado) return "green";
  if (pct >= esperado - 15) return "yellow";
  return "red";
}
const corDaProjecao = (p: number | null): Cor => (p == null ? "gray" : p >= 100 ? "green" : p >= 85 ? "yellow" : "red");
const brl0 = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0, maximumFractionDigits: 0 });

function commercialWeekStartOf(d: Date): Date {
  const n = new Date(d);
  n.setDate(n.getDate() - ((n.getDay() - 5 + 7) % 7));
  n.setHours(0, 0, 0, 0);
  return n;
}

// Em tela estreita (notebook com o menu aberto) saem Projeção e Mês anterior.
const GRADE = "grid-cols-[1.5rem_minmax(0,1.4fr)_minmax(0,1fr)_9.5rem_4rem] min-[1500px]:grid-cols-[1.5rem_minmax(0,1.3fr)_minmax(0,1.6fr)_9.5rem_4rem_4.5rem_5.5rem]";
const SO_LARGO = "hidden min-[1500px]:block";

function Barra({ pct, cor, esperado, alta = false }: { pct: number; cor: string; esperado?: number; alta?: boolean }) {
  return (
    <div className={`relative w-full overflow-hidden rounded-full bg-muted ${alta ? "h-3" : "h-2"}`}>
      <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, backgroundColor: cor }} />
      {esperado != null && esperado > 0 && esperado < 100 && (
        <div className="absolute bottom-0 top-0 w-0.5 bg-foreground/50" style={{ left: `${esperado}%` }} />
      )}
    </div>
  );
}

function Lugar({ n }: { n: number }) {
  const medalha = n === 1 ? "bg-yellow-400 text-yellow-950" : n === 2 ? "bg-slate-300 text-slate-900" : n === 3 ? "bg-amber-600 text-amber-50" : "";
  return (
    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${medalha || "text-muted-foreground"}`}>
      {n}
    </span>
  );
}

// O pódio: a altura de cada degrau é a % da meta (escala linear, do zero até o
// líder, com teto de 3× a meta — `escalaDoPodio`). A linha tracejada é a meta;
// o trecho do degrau acima dela vem mais forte. Quem passa do teto ganha as
// setas no topo, e o número de verdade está sempre escrito em cima do degrau.
const MEDALHA: Record<number, { cor: string; borda: string }> = {
  1: { cor: "250 204 21", borda: "border-yellow-400" },
  2: { cor: "203 213 225", borda: "border-slate-300" },
  3: { cor: "217 119 6", borda: "border-amber-600" },
};
interface NoPodio { id: string; nome: string | null; avatar: string | null; pct: number; valor: number | null; lugar: number }

function Podio({ itens, esperado }: { itens: NoPodio[]; esperado: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setH(el.clientHeight);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const grande = h >= 430;
  // o que fica em cima do degrau do 1º (foto, nome, valor e a %) é MEDIDO:
  // o degrau mais alto usa exatamente o que sobra
  const topoRef = useRef<HTMLDivElement>(null);
  const [topo, setTopo] = useState(grande ? 200 : 140);
  useEffect(() => {
    const el = topoRef.current;
    if (!el) return;
    const medir = () => setTopo(el.offsetHeight);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [h > 0, grande, itens.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const area = Math.max(0, h - topo - 2);
  const esc = escalaDoPodio(itens.map((x) => x.pct));
  const metaPx = esc.linhas[0] ? Math.round(esc.linhas[0].fracao * area) : null;

  return (
    <div ref={ref} className="relative min-h-[15rem] flex-1 lg:min-h-0" data-podio>
      {h > 0 && (
        <>
          {esc.linhas.map((l) => (
            <div key={l.vezes} className="pointer-events-none absolute inset-x-0 flex items-end" style={{ bottom: Math.round(l.fracao * area) }} aria-hidden>
              <span className={`pr-2 text-[10px] font-semibold uppercase leading-none tracking-wider ${l.vezes === 1 ? "text-foreground/70" : "text-muted-foreground/50"}`}>
                {l.vezes === 1 ? "meta" : `${l.vezes}×`}
              </span>
              <span className={`flex-1 border-t border-dashed ${l.vezes === 1 ? "border-foreground/45" : "border-border"}`} />
            </div>
          ))}
          <div className="absolute inset-0 flex items-end justify-center gap-4 border-b border-border px-10 min-[1500px]:gap-6">
            {itens.map((x, i) => {
              const m = MEDALHA[x.lugar];
              const d = esc.degraus[i];
              const alto = Math.max(28, Math.round(d.fracao * area));
              const acima = metaPx != null && alto > metaPx;
              const vezes = vezesAMeta(x.pct);
              const corPct = COR[corDoRitmo(x.pct, true, esperado)].texto;
              const foto = grande ? (x.lugar === 1 ? 92 : 72) : x.lugar === 1 ? 56 : 46;
              return (
                <div key={x.id} className="flex min-w-0 max-w-[10rem] flex-1 flex-col items-center" data-podio-lugar={x.lugar}>
                  {/* fundo do cartão: as linhas da escala passam por trás, não por cima do texto */}
                  <div ref={x.lugar === 1 ? topoRef : undefined} className="flex w-full flex-col items-center bg-card pt-1">
                  <div className={`overflow-hidden rounded-xl border-2 ${m.borda}`}
                       style={x.lugar === 1 && x.pct >= 100 ? { boxShadow: `0 0 28px -4px rgb(${m.cor} / 0.55)` } : undefined}>
                    <ProfileAvatar avatarUrl={x.avatar} fullName={x.nome} userId={x.id} size={foto} square />
                  </div>
                  <p className={`mt-1 max-w-full truncate font-semibold text-foreground ${grande ? "text-base" : "text-sm"}`}>{x.nome?.split(" ")[0] || "—"}</p>
                  {x.valor != null && <p className="text-xs tabular-nums leading-tight text-muted-foreground">{brl0(x.valor)}</p>}
                  <p className={`font-black tabular-nums leading-none ${corPct} ${grande ? "mb-1.5 mt-1.5 text-4xl" : "mb-1.5 mt-1 text-2xl"}`} data-podio-pct>{pctFmt(x.pct)}</p>
                  </div>
                  <div className="relative flex w-full flex-col items-center justify-between overflow-hidden rounded-t-lg border-t-2 px-1 pb-1.5 pt-1.5"
                       data-podio-degrau
                       style={{
                         height: alto,
                         borderColor: `rgb(${m.cor})`,
                         background: acima
                           ? `linear-gradient(to top, rgb(${m.cor} / 0.16) 0, rgb(${m.cor} / 0.16) ${metaPx}px, rgb(${m.cor} / 0.5) ${metaPx}px, rgb(${m.cor} / 0.62) 100%)`
                           : `rgb(${m.cor} / 0.16)`,
                       }}>
                    <div className="flex flex-col items-center">
                      {d.estourou && <ChevronsUp className="h-5 w-5 text-white" aria-label="Passou do topo da escala" />}
                      {vezes && alto >= 70 && (
                        <span className={`whitespace-nowrap font-bold leading-tight text-white ${grande ? "text-sm" : "text-[11px]"}`}>{vezes}</span>
                      )}
                    </div>
                    <span className="text-sm font-black leading-none text-foreground/70">{x.lugar}º</span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export function MetasProjecao({ ativa }: { ativa: boolean }) {
  // a TV fica dias aberta: o mês e a semana viram sozinhos
  const hoje = new Date();
  const chaveDia = `${hoje.getFullYear()}-${hoje.getMonth()}-${hoje.getDate()}`;
  const mes = useMemo(() => startOfMonth(new Date()), [chaveDia.slice(0, chaveDia.lastIndexOf("-"))]); // eslint-disable-line react-hooks/exhaustive-deps
  const semana = useMemo(() => commercialWeekStartOf(new Date()), [chaveDia]); // eslint-disable-line react-hooks/exhaustive-deps

  const metasQ = useMetasVendedores(mes, semana);
  const filialQ = useMetasFilial(mes);
  const semMetaQ = useMetasSemMeta(mes);
  const vendidoQ = useMetasVendido(mes);
  // relê quando a tela entra em cena (uma vez por volta)
  useEffect(() => {
    if (!ativa) return;
    void metasQ.refetch(); void filialQ.refetch(); void semMetaQ.refetch(); void vendidoQ.refetch();
  }, [ativa]); // eslint-disable-line react-hooks/exhaustive-deps

  const metas = metasQ.data ?? [];
  const filial = filialQ.data ?? null;
  const semMeta = semMetaQ.data ?? null;
  const vendido = vendidoQ.data ?? null;

  const dias = getDaysInMonth(mes);
  const dia = getDate(hoje);
  const restam = dias - dia;
  const esperado = (dia / dias) * 100;

  const linhas = [...metas].sort((a, b) => (b.pct_amount || 0) - (a.pct_amount || 0));
  const totalMeta = metas.reduce((s, m) => s + m.target_amount, 0);
  const semMetaFat = semMeta?.faturado ?? 0;
  const totalFat = metas.reduce((s, m) => s + (m.actual_amount || 0), 0) + semMetaFat;
  const timePct = (metas[0]?.team_pct ?? 0) + (semMeta?.pct_faturado ?? 0);
  const veValores = totalMeta > 0;
  const naMeta = metas.filter((m) => (m.pct_amount || 0) >= 100).length;
  const corTime = COR[corDoRitmo(timePct, veValores || timePct > 0, esperado)];
  const falta = Math.max(0, totalMeta - totalFat);
  const porDia = restam > 0 && falta > 0 ? Math.ceil(falta / restam) : 0;
  const projPct = dia > 2 && timePct > 0 ? (timePct * dias) / dia : null;
  const projValor = veValores && projPct != null && totalFat > 0 ? Math.round((totalFat / dia) * dias) : null;
  const vendidoPct = vendido ? vendido.time_pct + (semMeta?.pct_vendido ?? 0) : null;
  const vendidoValor = vendido?.time_vendido != null ? vendido.time_vendido + (semMeta?.vendido ?? 0) : null;
  const aguardando = vendidoValor != null ? Math.max(0, vendidoValor - totalFat) : null;

  const podio = [linhas[1], linhas[0], linhas[2]].map((m, i) => (m ? { m, lugar: [2, 1, 3][i] } : null)).filter(Boolean) as { m: typeof linhas[number]; lugar: number }[];
  const nomeMes = inicialMaiuscula(mes.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }));

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4 lg:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="flex items-baseline gap-4">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Metas dos vendedores</h1>
          <p className="text-sm text-muted-foreground">{nomeMes}</p>
        </div>
        <p className="text-sm text-muted-foreground">
          Esperado hoje <b className="font-semibold text-foreground tabular-nums">{pctFmt(esperado)}</b> · dia {dia}/{dias}
        </p>
      </div>

      {metasQ.error ? (
        <ErroDeLeitura erro={metasQ.error} tentar={() => void metasQ.refetch()} o="as metas" />
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
          {/* o time */}
          <div className="flex min-h-0 flex-col gap-3">
            <section className="rounded-xl border border-border bg-card p-4 lg:p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Total do time</p>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
                {veValores ? (
                  <>
                    <p className={`text-4xl font-bold tabular-nums leading-none xl:text-5xl ${corTime.texto}`}>{brl0(totalFat)}</p>
                    <p className="text-lg text-muted-foreground tabular-nums">/ {brl0(totalMeta)}</p>
                  </>
                ) : (
                  <p className={`text-4xl font-bold tabular-nums leading-none xl:text-5xl ${corTime.texto}`}>{pctFmt(timePct)}</p>
                )}
              </div>

              <div className="mt-4 space-y-3">
                <div>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                    <p className="min-w-0 truncate">
                      <span className="font-semibold uppercase tracking-wider text-muted-foreground">Faturado</span>
                      {veValores && filial?.time != null && filial.time > 0 && (
                        <span className="ml-2 font-medium text-violet-500">{brlCompacto(filial.time)} da Filial SP</span>
                      )}
                      {veValores && semMetaFat > 0 && (
                        <span className="ml-2 font-medium text-sky-500">{brlCompacto(semMetaFat)} sem meta individual</span>
                      )}
                    </p>
                    <p className={`shrink-0 text-sm font-bold tabular-nums ${corTime.texto}`}>{pctFmt(timePct)}</p>
                  </div>
                  <Barra pct={timePct} cor={corTime.barra} esperado={esperado} alta />
                </div>
                {vendidoPct != null && (
                  <div>
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                      <p className="min-w-0 truncate">
                        <span className="font-semibold uppercase tracking-wider text-blue-500">Vendido</span>
                        {vendidoValor != null && <span className="ml-2 font-semibold text-blue-500 tabular-nums">{brl0(vendidoValor)}</span>}
                        {aguardando != null && aguardando > 0 && (
                          <span className="ml-2 text-muted-foreground">{brlCompacto(aguardando)} aguardando faturamento</span>
                        )}
                      </p>
                      <p className="shrink-0 text-sm font-bold tabular-nums text-blue-500">{pctFmt(vendidoPct)}</p>
                    </div>
                    <Barra pct={vendidoPct} cor="#3b82f6" esperado={esperado} alta />
                  </div>
                )}
              </div>

              <div className="mt-4 grid grid-cols-4 gap-2 border-t border-border pt-3 text-center">
                <div>
                  <p className="text-lg font-bold tabular-nums text-foreground min-[1500px]:text-xl">{restam}</p>
                  <p className="text-[11px] text-muted-foreground">dias restantes</p>
                </div>
                <div>
                  <p className="text-lg font-bold tabular-nums text-foreground min-[1500px]:text-xl">{naMeta}/{metas.length}</p>
                  <p className="text-[11px] text-muted-foreground">na meta</p>
                </div>
                <div>
                  <p className="text-lg font-bold tabular-nums text-foreground min-[1500px]:text-xl">{veValores && porDia > 0 ? brlCompacto(porDia) : "—"}</p>
                  <p className="text-[11px] text-muted-foreground">precisa por dia</p>
                </div>
                <div>
                  <p className={`text-lg font-bold tabular-nums min-[1500px]:text-xl ${COR[corDaProjecao(projPct)].texto}`}>
                    {projValor != null ? brlCompacto(projValor) : projPct != null ? pctFmt(projPct) : "—"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">projeção do mês{projValor != null && projPct != null ? ` · ${pctFmt(projPct)}` : ""}</p>
                </div>
              </div>
            </section>

            {podio.length > 0 && (
              <section className="flex min-h-0 flex-1 flex-col rounded-xl border border-border bg-card p-4">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Top 3 do mês · % da meta</p>
                <div className="flex min-h-0 flex-1 flex-col pt-3">
                  <Podio esperado={esperado} itens={podio.map(({ m, lugar }) => ({
                    id: m.vendedor_id, nome: m.full_name, avatar: m.avatar_url, pct: m.pct_amount || 0,
                    valor: veValores ? m.actual_amount || 0 : null, lugar,
                  }))} />
                </div>
              </section>
            )}
          </div>

          {/* um vendedor por linha */}
          <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
            <div className={`grid ${GRADE} items-center gap-x-3 border-b border-border px-4 py-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground`}>
              <span />
              <span>Vendedor</span>
              <span />
              <span className="text-right">Faturado / meta</span>
              <span className="text-right">%</span>
              <span className={`text-right ${SO_LARGO}`}>Projeção</span>
              <span className={`text-right ${SO_LARGO}`}>Mês ant.</span>
            </div>
            <div className="flex min-h-0 flex-1 flex-col divide-y divide-border overflow-hidden">
              {linhas.map((m, i) => {
                const pct = m.pct_amount || 0;
                const cor = COR[corDoRitmo(pct, true, esperado)];
                const proj = dia > 2 && pct > 0 ? (pct * dias) / dia : null;
                const resto = Math.max(0, m.target_amount - (m.actual_amount || 0));
                const precisa = restam > 0 && resto > 0 ? Math.ceil(resto / restam) : 0;
                const daFilial = filial?.porVendedor.get(m.vendedor_id) ?? 0;
                const ant = m.prev_amount;
                const delta = ant > 0 ? (((m.actual_amount || 0) - ant) / ant) * 100 : null;
                return (
                  <div key={m.vendedor_id}
                       className={`grid min-h-[2.75rem] flex-1 ${GRADE} items-center gap-x-3 px-4`}
                       style={{ maxHeight: "6.5rem", boxShadow: `inset 3px 0 0 ${cor.barra}` }}>
                    <Lugar n={i + 1} />
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ProfileAvatar avatarUrl={m.avatar_url} fullName={m.full_name} userId={m.vendedor_id} size={30} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold leading-tight text-foreground">{m.full_name || "—"}</p>
                        {veValores && (precisa > 0 || (daFilial ?? 0) > 0) && (
                          <p className="truncate text-[11px] leading-tight text-muted-foreground">
                            {precisa > 0 && (
                              <>falta {brlCompacto(resto)} · <span className="font-medium text-amber-500">{brlCompacto(precisa)}/dia</span></>
                            )}
                            {precisa > 0 && (daFilial ?? 0) > 0 && " · "}
                            {(daFilial ?? 0) > 0 && <span className="font-medium text-violet-500">{brlCompacto(daFilial ?? 0)} da Filial SP</span>}
                          </p>
                        )}
                      </div>
                    </div>
                    <Barra pct={pct} cor={cor.barra} esperado={esperado} />
                    <p className="whitespace-nowrap text-right text-sm tabular-nums">
                      {veValores ? (
                        <>
                          <span className={`font-bold ${cor.texto}`}>{brl0(m.actual_amount || 0)}</span>
                          <span className="text-xs text-muted-foreground"> / {brlCompacto(m.target_amount)}</span>
                        </>
                      ) : <span className="text-muted-foreground">—</span>}
                    </p>
                    <p className={`text-right text-sm font-bold tabular-nums ${cor.texto}`}>{pctFmt(pct)}</p>
                    <p className={`text-right text-sm tabular-nums ${SO_LARGO} ${COR[corDaProjecao(proj)].texto}`}>{proj != null ? pctFmt(proj) : "—"}</p>
                    <p className={`hidden items-center justify-end gap-0.5 text-right text-xs font-semibold tabular-nums min-[1500px]:flex ${delta == null ? "text-muted-foreground" : delta >= 0 ? "text-green-500" : "text-red-500"}`}>
                      {delta == null ? "—" : (
                        <>{delta >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}{delta >= 0 ? "+" : ""}{pctFmt(delta)}</>
                      )}
                    </p>
                  </div>
                );
              })}
              {linhas.length === 0 && !metasQ.isLoading && (
                <p className="py-10 text-center text-sm text-muted-foreground">Nenhuma meta neste mês.</p>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
