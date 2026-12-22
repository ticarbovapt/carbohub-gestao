// ─────────────────────────────────────────────────────────────────────────────
// Admin → E-commerce → Recuperação e recompra (`/ecommerce/recuperacao`).
// Como anda a recuperação de carrinho e a recompra, por dia, semana ou mês, e
// contra o período anterior de mesmo tamanho (migração 20261301).
//
// Estado na URL: ?aba=carrinho|recompra · ?de=&ate= · ?por=dia|semana|mes.
// ⚠️ Carrinho conta PESSOAS (o último carrinho de cada uma no período), e
// "recuperado" olha telefone e e-mail: não é a coluna "Recuperado" da Esteira,
// que conta carrinhos e só olha o e-mail.
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDownRight, ArrowUpRight, Repeat2 } from "lucide-react";
import {
  CaixaTabela, ErroDeLeitura, brl, brlCompacto, dataBr, intervaloDoAtalho, numero as fmtNumero, numeroCompacto, useParamUrl,
} from "@carbo/shell";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PeriodoFiltro, type Periodo } from "@/components/ui/PeriodoFiltro";
import { useRecuperacao, useRecuperacaoHistorico } from "@/hooks/useRecuperacao";
import {
  CAMPOS_CARRINHO, CAMPOS_RECOMPRA, agrupar, agruparPadrao, media, pontos, somar, taxa, variacao, type Agrupar,
} from "@/lib/recuperacao";

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const COR = { base: "#64748b", bom: "#10b981", bom2: "#6ee7b7", taxa: "#f59e0b" };
const TOOLTIP = { background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: 12 };
const EIXO = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
const pct1 = (v: number | null) => (v == null ? "—" : `${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);

function Variacao({ valor, sufixo }: { valor: number | null; sufixo: string }) {
  if (valor == null) return <span className="text-xs text-muted-foreground">—</span>;
  const sobe = valor >= 0;
  const Icone = sobe ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs ${sobe ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
      <Icone className="h-3.5 w-3.5" />
      {Math.abs(valor).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}{sufixo}
    </span>
  );
}

function Cartao({ titulo, valor, detalhe, children }: { titulo: string; valor: string; detalhe?: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <span className="text-xs font-medium text-muted-foreground">{titulo}</span>
      <span className="mt-1 block text-2xl font-semibold tabular-nums">{valor}</span>
      {detalhe && <span className="block text-xs text-muted-foreground">{detalhe}</span>}
      {children && <div className="mt-1.5">{children}</div>}
    </div>
  );
}

function Quadro({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="mb-3 text-sm font-semibold">{titulo}</h2>
      {children}
    </section>
  );
}

/** A taxa em destaque: este período, o anterior e a história, na mesma régua. */
function Destaque({ titulo, agora, legenda, antes, historico, lado }: {
  titulo: string; agora: number | null; legenda: string; antes: number | null; historico: number | null; lado: [string, string][];
}) {
  const barras: [string, number | null, string][] = [
    ["Este período", agora, COR.bom], ["Período anterior", antes, COR.base], ["Histórico", historico, COR.taxa],
  ];
  const teto = Math.max(1, ...barras.map(([, v]) => v ?? 0));
  return (
    <section className="grid gap-5 rounded-xl border bg-card p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)]">
      <div>
        <span className="text-xs font-medium text-muted-foreground">{titulo}</span>
        <span className="mt-1 block text-4xl font-semibold tabular-nums">{pct1(agora)}</span>
        <span className="mt-1 block text-xs text-muted-foreground">{legenda}</span>
        <div className="mt-2"><Variacao valor={pontos(agora, antes)} sufixo=" p.p." /></div>
      </div>
      <ul className="space-y-2.5 self-center">
        {barras.map(([rotulo, v, cor]) => (
          <li key={rotulo}>
            <div className="mb-1 flex items-baseline justify-between text-xs">
              <span className="text-muted-foreground">{rotulo}</span>
              <span className="font-medium tabular-nums">{pct1(v)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full" style={{ width: `${v == null ? 0 : Math.min(100, (v / teto) * 100)}%`, background: cor }} />
            </div>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 self-center">
        {lado.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="text-base font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Caminho({ etapas }: { etapas: { rotulo: string; valor: number }[] }) {
  const topo = Math.max(1, etapas[0]?.valor ?? 1);
  return (
    <ul className="space-y-2.5">
      {etapas.map((e) => (
        <li key={e.rotulo}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span>{e.rotulo}</span>
            <span className="tabular-nums">
              <span className="font-medium">{fmtNumero(e.valor)}</span>
              <span className="ml-2 text-xs text-muted-foreground">{pct1(taxa(e.valor, topo))}</span>
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, (e.valor / topo) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const LINHAS = 10;
function MaisLinhas({ total, tudo, alternar }: { total: number; tudo: boolean; alternar: () => void }) {
  if (total <= LINHAS) return null;
  return (
    <div className="border-t p-2 text-center">
      <button type="button" onClick={alternar} className="text-xs font-medium text-muted-foreground hover:text-foreground">
        {tudo ? "Mostrar só os mais recentes" : `Mostrar os ${total}`}
      </button>
    </div>
  );
}

export default function RecuperacaoRecompra() {
  const padrao = intervaloDoAtalho("30d");
  const [abaUrl, setAba] = useParamUrl("aba", "carrinho");
  const aba = abaUrl === "recompra" ? "recompra" : "carrinho";
  const [deUrl, setDe] = useParamUrl("de", padrao.from);
  const [ateUrl, setAte] = useParamUrl("ate", padrao.to);
  // "Todo o período" (`?de=tudo`) = do primeiro dado até hoje.
  const hist = useRecuperacaoHistorico();
  const tudoPeriodo = deUrl === "tudo";
  const [de, ate] = tudoPeriodo ? [hist.data?.desde ?? intervaloDoAtalho("365d").from, intervaloDoAtalho("today").to]
    : DIA.test(deUrl) && DIA.test(ateUrl) ? (deUrl <= ateUrl ? [deUrl, ateUrl] : [ateUrl, deUrl]) : [padrao.from, padrao.to];
  const [porUrl, setPor] = useParamUrl("por", "");
  const por: Agrupar = porUrl === "dia" || porUrl === "semana" || porUrl === "mes" ? porUrl : agruparPadrao(de, ate);
  const [tudo, setTudo] = useState(false);
  const q = useRecuperacao(de, ate);
  const d = q.data;

  const carr = useMemo(() => {
    if (!d) return null;
    const t = somar(d.carrinho, CAMPOS_CARRINHO);
    const a = somar(d.carrinho_anterior, CAMPOS_CARRINHO);
    const serie = agrupar(d.carrinho, de, ate, por, CAMPOS_CARRINHO).map((b) => ({
      ...b, taxa: taxa(b.recuperados, b.pessoas),
      valor_sem_msg: b.valor_recuperado - b.valor_recuperado_com_msg,
    }));
    return { t, a, serie };
  }, [d, de, ate, por]);

  const rec = useMemo(() => {
    if (!d) return null;
    const t = somar(d.recompra, CAMPOS_RECOMPRA);
    const a = somar(d.recompra_anterior, CAMPOS_RECOMPRA);
    const serie = agrupar(d.recompra, de, ate, por, CAMPOS_RECOMPRA).map((b) => ({ ...b, taxa: taxa(b.recompraram, b.ofertados) }));
    return { t, a, serie };
  }, [d, de, ate, por]);

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-4 md:p-6">
      <CarboPageHeader title="Recuperação e recompra" icon={Repeat2} />

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex w-fit gap-1 rounded-lg border p-1">
          {([["carrinho", "Carrinho abandonado"], ["recompra", "Recompra"]] as const).map(([id, rotulo]) => (
            <button
              key={id} type="button" onClick={() => setAba(id === "carrinho" ? null : id)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${aba === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >{rotulo}</button>
          ))}
        </div>
        <PeriodoFiltro longos comTodo value={tudoPeriodo ? { from: "", to: "" } : { from: de, to: ate }}
          onChange={(p: Periodo) => { if (!p.from) { setDe("tudo"); setAte(null); } else { setDe(p.from); setAte(p.to); } setPor(null); }} />
        <Select value={por} onValueChange={(v) => setPor(v)}>
          <SelectTrigger className="w-36" aria-label="Agrupar por"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="dia">Por dia</SelectItem>
            <SelectItem value="semana">Por semana</SelectItem>
            <SelectItem value="mes">Por mês</SelectItem>
          </SelectContent>
        </Select>
        {d && !tudoPeriodo && <span className="text-xs text-muted-foreground">Comparado com {dataBr(d.anterior_de)} a {dataBr(d.anterior_ate)}</span>}
        {d && tudoPeriodo && <span className="text-xs text-muted-foreground">Desde {dataBr(de)}</span>}
      </div>

      {q.error ? <ErroDeLeitura erro={q.error} tentar={() => q.refetch()} o="o painel" />
        : !d || !carr || !rec ? <Skeleton className="h-96 w-full" />
        : aba === "carrinho" ? (
          <>
            <Destaque
              titulo="Taxa de recuperação" agora={taxa(carr.t.recuperados, carr.t.pessoas)}
              legenda={`${fmtNumero(carr.t.recuperados)} de ${fmtNumero(carr.t.pessoas)} que abandonaram`}
              antes={tudoPeriodo ? null : taxa(carr.a.recuperados, carr.a.pessoas)}
              historico={hist.data ? taxa(hist.data.carrinho.recuperados, hist.data.carrinho.pessoas) : null}
              lado={[
                ["Valor recuperado", brl(carr.t.valor_recuperado)],
                ["Ticket do carrinho recuperado", media(carr.t.valor_recuperado, carr.t.recuperados) == null ? "—" : brl(media(carr.t.valor_recuperado, carr.t.recuperados)!)],
                ["Ainda no carrinho", brl(carr.t.valor - carr.t.valor_recuperado)],
              ]}
            />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Cartao titulo="Abandonaram" valor={fmtNumero(carr.t.pessoas)} detalhe={`${brl(carr.t.valor)} em carrinhos`}>
                <Variacao valor={variacao(carr.t.pessoas, carr.a.pessoas)} sufixo="%" />
              </Cartao>
              <Cartao titulo="Recuperados" valor={fmtNumero(carr.t.recuperados)} detalhe={`${pct1(taxa(carr.t.recuperados, carr.t.pessoas))} de quem abandonou`}>
                <Variacao valor={pontos(taxa(carr.t.recuperados, carr.t.pessoas), taxa(carr.a.recuperados, carr.a.pessoas))} sufixo=" p.p." />
              </Cartao>
              <Cartao titulo="Valor recuperado" valor={brl(carr.t.valor_recuperado)}>
                <Variacao valor={variacao(carr.t.valor_recuperado, carr.a.valor_recuperado)} sufixo="%" />
              </Cartao>
              <Cartao titulo="Recuperados após mensagem" valor={fmtNumero(carr.t.recuperados_com_msg)}
                detalhe={`${brl(carr.t.valor_recuperado_com_msg)} · ${pct1(taxa(carr.t.recuperados_com_msg, carr.t.abordados))} de quem recebeu`}>
                <Variacao valor={variacao(carr.t.recuperados_com_msg, carr.a.recuperados_com_msg)} sufixo="%" />
              </Cartao>
              <Cartao titulo="Responderam" valor={fmtNumero(carr.t.responderam)} detalhe={`${pct1(taxa(carr.t.responderam, carr.t.abordados))} de quem recebeu`}>
                <Variacao valor={variacao(carr.t.responderam, carr.a.responderam)} sufixo="%" />
              </Cartao>
            </div>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Quadro titulo="Abandonaram e recuperaram">
                <ResponsiveContainer width="100%" height={300}>
                  <ComposedChart data={carr.serie} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} minTickGap={16} />
                    <YAxis yAxisId="q" tick={EIXO} tickLine={false} axisLine={false} width={40} tickFormatter={(v) => numeroCompacto(v)} />
                    <YAxis yAxisId="t" orientation="right" tick={EIXO} tickLine={false} axisLine={false} width={44} tickFormatter={(v) => `${v}%`} />
                    <Tooltip contentStyle={TOOLTIP} formatter={(v: number, nome: string) => (nome === "Taxa de recuperação" ? [pct1(v), nome] : [fmtNumero(v), nome])} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar yAxisId="q" dataKey="pessoas" name="Abandonaram" fill={COR.base} radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="q" dataKey="recuperados" name="Recuperados" fill={COR.bom} radius={[3, 3, 0, 0]} />
                    <Line yAxisId="t" dataKey="taxa" name="Taxa de recuperação" stroke={COR.taxa} strokeWidth={2} dot={false} connectNulls />
                  </ComposedChart>
                </ResponsiveContainer>
              </Quadro>
              <Quadro titulo="Caminho">
                <Caminho etapas={[
                  { rotulo: "Abandonaram", valor: carr.t.pessoas },
                  { rotulo: "Com telefone", valor: carr.t.com_telefone },
                  { rotulo: "Receberam mensagem", valor: carr.t.abordados },
                  { rotulo: "Responderam", valor: carr.t.responderam },
                  { rotulo: "Recuperados após mensagem", valor: carr.t.recuperados_com_msg },
                ]} />
              </Quadro>
            </div>

            <Quadro titulo="Valor recuperado">
              <ResponsiveContainer width="100%" height={240}>
                <ComposedChart data={carr.serie} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} minTickGap={16} />
                  <YAxis tick={EIXO} tickLine={false} axisLine={false} width={64} tickFormatter={(v) => brlCompacto(v)} />
                  <Tooltip contentStyle={TOOLTIP} formatter={(v: number, nome: string) => [brl(v), nome]} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="valor_recuperado_com_msg" name="Após mensagem" stackId="v" fill={COR.bom} />
                  <Bar dataKey="valor_sem_msg" name="Sem mensagem" stackId="v" fill={COR.bom2} radius={[3, 3, 0, 0]} />
                </ComposedChart>
              </ResponsiveContainer>
            </Quadro>

            <section className="rounded-xl border bg-card">
              <CaixaTabela className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">{por === "mes" ? "Mês" : por === "semana" ? "Semana de" : "Dia"}</th>
                      <th className="px-4 py-2.5 text-right font-medium">Abandonaram</th>
                      <th className="px-4 py-2.5 text-right font-medium">Receberam mensagem</th>
                      <th className="px-4 py-2.5 text-right font-medium">Responderam</th>
                      <th className="px-4 py-2.5 text-right font-medium">Recuperados</th>
                      <th className="px-4 py-2.5 text-right font-medium">Taxa</th>
                      <th className="px-4 py-2.5 text-right font-medium">Valor recuperado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {[...carr.serie].reverse().slice(0, tudo ? undefined : LINHAS).map((b) => (
                      <tr key={b.chave}>
                        <td className="px-4 py-2.5">{b.rotulo}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{fmtNumero(b.pessoas)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{fmtNumero(b.abordados)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{fmtNumero(b.responderam)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{fmtNumero(b.recuperados)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{pct1(b.taxa)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{brl(b.valor_recuperado)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CaixaTabela>
              <MaisLinhas total={carr.serie.length} tudo={tudo} alternar={() => setTudo((v) => !v)} />
            </section>
          </>
        ) : (
          <>
            <Destaque
              titulo="Taxa de recompra" agora={taxa(rec.t.recompraram, rec.t.ofertados)}
              legenda={`${fmtNumero(rec.t.recompraram)} de ${fmtNumero(rec.t.ofertados)} clientes ofertados`}
              antes={tudoPeriodo ? null : taxa(rec.a.recompraram, rec.a.ofertados)}
              historico={hist.data ? taxa(hist.data.recompra.recompraram, hist.data.recompra.ofertados) : null}
              lado={[
                ["Ticket da recompra", media(rec.t.valor, rec.t.recompraram) == null ? "—" : brl(media(rec.t.valor, rec.t.recompraram)!)],
                ["Receita por cliente ofertado", media(rec.t.valor, rec.t.ofertados) == null ? "—" : brl(media(rec.t.valor, rec.t.ofertados)!)],
                ["Dias até recomprar (média)", media(rec.t.soma_dias, rec.t.recompraram) == null ? "—" : media(rec.t.soma_dias, rec.t.recompraram)!.toLocaleString("pt-BR", { maximumFractionDigits: 1 })],
                ["Recompraram entre quem respondeu", pct1(taxa(rec.t.responderam_recompraram, rec.t.responderam))],
              ]}
            />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Cartao titulo="Clientes ofertados" valor={fmtNumero(rec.t.ofertados)}>
                <Variacao valor={variacao(rec.t.ofertados, rec.a.ofertados)} sufixo="%" />
              </Cartao>
              <Cartao titulo="Recompraram" valor={fmtNumero(rec.t.recompraram)} detalhe={`${pct1(taxa(rec.t.recompraram, rec.t.ofertados))} dos ofertados`}>
                <Variacao valor={pontos(taxa(rec.t.recompraram, rec.t.ofertados), taxa(rec.a.recompraram, rec.a.ofertados))} sufixo=" p.p." />
              </Cartao>
              <Cartao titulo="Valor de recompra" valor={brl(rec.t.valor)}>
                <Variacao valor={variacao(rec.t.valor, rec.a.valor)} sufixo="%" />
              </Cartao>
              <Cartao titulo="Responderam" valor={fmtNumero(rec.t.responderam)} detalhe={`${pct1(taxa(rec.t.responderam, rec.t.ofertados))} dos ofertados`}>
                <Variacao valor={variacao(rec.t.responderam, rec.a.responderam)} sufixo="%" />
              </Cartao>
              <Cartao titulo="Mensagens enviadas" valor={fmtNumero(rec.t.mensagens)}
                detalhe={rec.t.ofertados ? `${(rec.t.mensagens / rec.t.ofertados).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por cliente` : undefined}>
                <Variacao valor={variacao(rec.t.mensagens, rec.a.mensagens)} sufixo="%" />
              </Cartao>
            </div>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Quadro titulo="Ofertados e recompraram">
                <ResponsiveContainer width="100%" height={300}>
                  <ComposedChart data={rec.serie} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} minTickGap={16} />
                    <YAxis yAxisId="q" tick={EIXO} tickLine={false} axisLine={false} width={40} tickFormatter={(v) => numeroCompacto(v)} />
                    <YAxis yAxisId="t" orientation="right" tick={EIXO} tickLine={false} axisLine={false} width={44} tickFormatter={(v) => `${v}%`} />
                    <Tooltip contentStyle={TOOLTIP} formatter={(v: number, nome: string) => (nome === "Taxa de recompra" ? [pct1(v), nome] : [fmtNumero(v), nome])} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar yAxisId="q" dataKey="ofertados" name="Ofertados" fill={COR.base} radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="q" dataKey="recompraram" name="Recompraram" fill={COR.bom} radius={[3, 3, 0, 0]} />
                    <Line yAxisId="t" dataKey="taxa" name="Taxa de recompra" stroke={COR.taxa} strokeWidth={2} dot={false} connectNulls />
                  </ComposedChart>
                </ResponsiveContainer>
              </Quadro>
              <div className="space-y-5">
                <Quadro titulo="Caminho">
                  <Caminho etapas={[
                    { rotulo: "Ofertados", valor: rec.t.ofertados },
                    { rotulo: "Responderam", valor: rec.t.responderam },
                    { rotulo: "Recompraram", valor: rec.t.recompraram },
                  ]} />
                </Quadro>
                {(d.recompra_fluxo?.length ?? 0) > 0 && (
                  <Quadro titulo="Por kit">
                    <ul className="space-y-2 text-sm">
                      {d.recompra_fluxo!.map((f) => (
                        <li key={f.fluxo} className="flex items-baseline justify-between gap-3">
                          <span>{f.fluxo === "sache" ? "Sachês" : "Frascos"}</span>
                          <span className="tabular-nums text-muted-foreground">
                            <span className="font-medium text-foreground">{pct1(taxa(f.recompraram, f.ofertados))}</span>
                            <span className="ml-2 text-xs">{fmtNumero(f.recompraram)} de {fmtNumero(f.ofertados)} · {brl(f.valor)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Quadro>
                )}
              </div>
            </div>

            <Quadro titulo="Valor de recompra">
              <ResponsiveContainer width="100%" height={240}>
                <ComposedChart data={rec.serie} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} minTickGap={16} />
                  <YAxis tick={EIXO} tickLine={false} axisLine={false} width={64} tickFormatter={(v) => brlCompacto(v)} />
                  <Tooltip contentStyle={TOOLTIP} formatter={(v: number) => [brl(v), "Valor de recompra"]} />
                  <Bar dataKey="valor" name="Valor de recompra" fill={COR.bom} radius={[3, 3, 0, 0]} />
                </ComposedChart>
              </ResponsiveContainer>
            </Quadro>

            <section className="rounded-xl border bg-card">
              <CaixaTabela className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">{por === "mes" ? "Mês" : por === "semana" ? "Semana de" : "Dia"}</th>
                      <th className="px-4 py-2.5 text-right font-medium">Ofertados</th>
                      <th className="px-4 py-2.5 text-right font-medium">Mensagens</th>
                      <th className="px-4 py-2.5 text-right font-medium">Responderam</th>
                      <th className="px-4 py-2.5 text-right font-medium">Recompraram</th>
                      <th className="px-4 py-2.5 text-right font-medium">Taxa</th>
                      <th className="px-4 py-2.5 text-right font-medium">Valor de recompra</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {[...rec.serie].reverse().slice(0, tudo ? undefined : LINHAS).map((b) => (
                      <tr key={b.chave}>
                        <td className="px-4 py-2.5">{b.rotulo}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{fmtNumero(b.ofertados)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{fmtNumero(b.mensagens)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{fmtNumero(b.responderam)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{fmtNumero(b.recompraram)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{pct1(b.taxa)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{brl(b.valor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CaixaTabela>
              <MaisLinhas total={rec.serie.length} tudo={tudo} alternar={() => setTudo((v) => !v)} />
            </section>
          </>
        )}
    </div>
  );
}
