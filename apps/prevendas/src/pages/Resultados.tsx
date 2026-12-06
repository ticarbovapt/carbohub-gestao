import { useMemo, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { format, startOfMonth } from "date-fns";
import { useParamUrl, intervaloDoAtalho, detectarAtalho, rotuloDoPeriodo, CaixaTabela, ErroDeLeitura } from "@carbo/shell";
import { PeriodoFiltro, atalhosDoFiltro, type Periodo } from "@/components/ui/PeriodoFiltro";
import {
  BarChart3, Send, CheckCircle2, Percent, TrendingUp, Timer,
} from "lucide-react";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboKPI } from "@/components/ui/carbo-kpi";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useRepasses, useLeadsSdr, type Repasse } from "@/hooks/useResultados";
import { FUNNEL_CONFIG, isWonStage, isLostStage, stageLabelAnywhere } from "@/types/crm";

// ─────────────────────────────────────────────────────────────────────────────
// Resultados — o que aconteceu com o que o SDR passou ao closer.
//
// Tudo aqui é COORTE pela data do repasse: "dos que repassei em outubro, quantos
// fecharam", mesmo que tenham fechado em novembro. É o que mantém a conversão
// honesta — contar fechamentos do mês sobre repasses do mês misturaria leads
// de meses diferentes e a taxa passaria de 100%.
//
// O SDR vê os PRÓPRIOS repasses. O gestor vê todos e escolhe um SDR. A visão do
// closer ("o que eu recebi do meu SDR") é uma segunda tela, combinada para
// depois — por isso quem não é gestor vê só o que ELE repassou, mesmo que a
// função também devolva o que ele recebeu como closer.
// ─────────────────────────────────────────────────────────────────────────────

const CLOSER = FUNNEL_CONFIG.f15;

const COR = {
  fechado: "#22C55E",
  andamento: "#3B82F6",
  fila: "#F59E0B",
  perdido: "#EF4444",
};

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pct = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 100) : null);
const fmtPct = (v: number | null) => (v == null ? "—" : `${v}%`);

const DIA = 24 * 60 * 60 * 1000;
function dias(desde: string, ate: Date | string = new Date()) {
  const fim = typeof ate === "string" ? new Date(ate) : ate;
  return Math.max(0, (fim.getTime() - new Date(desde).getTime()) / DIA);
}
function fmtIdade(d: number) {
  const n = Math.floor(d);
  return n === 0 ? "hoje" : n === 1 ? "1 dia" : `${n} dias`;
}
function fmtDuracao(d: number | null) {
  if (d == null) return "—";
  if (d < 1) return "< 1 dia";
  return `${d.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} dias`;
}

type Situacao = "fechado" | "perdido" | "fila" | "andamento";
const situacaoDe = (r: Repasse): Situacao =>
  isWonStage(r.etapa) ? "fechado"
    : isLostStage(r.etapa) ? "perdido"
    : !r.closer_id ? "fila"
    : "andamento";

/** Os números de um recorte de repasses — a mesma conta para o topo e para cada linha das tabelas. */
function resumo(lista: Repasse[]) {
  const fechados = lista.filter((r) => situacaoDe(r) === "fechado");
  const tempos = fechados.filter((r) => r.ganho_em).map((r) => dias(r.repassado_em, r.ganho_em!));
  return {
    total: lista.length,
    fechados: fechados.length,
    perdidos: lista.filter((r) => situacaoDe(r) === "perdido").length,
    fila: lista.filter((r) => situacaoDe(r) === "fila").length,
    andamento: lista.filter((r) => situacaoDe(r) === "andamento").length,
    receita: lista.reduce((s, r) => s + r.valor_vendido, 0),
    tempoMedio: tempos.length ? tempos.reduce((s, d) => s + d, 0) / tempos.length : null,
  };
}

function Secao({ titulo, direita, children, className = "" }: {
  titulo: string; direita?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`min-w-0 rounded-xl border bg-card ${className}`}>
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
        <h2 className="text-sm font-semibold">{titulo}</h2>
        {direita}
      </header>
      {children}
    </section>
  );
}

const th = "px-3 py-2.5 sm:px-5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground";

export default function Resultados() {
  const navigate = useNavigate();
  const { user, isGestor } = useAuth();
  // Período e SDR moram na URL (`?mes=2026-09&sdr=<id>`, ou `?de=&ate=`): o F5
  // não volta ao mês corrente no meio da conversa sobre setembro, e o link
  // mostra o mesmo recorte a quem o recebe. Mês corrente e "todos" não vão
  // para o endereço. O seletor é o das Vendas Online (`PeriodoFiltro`):
  // "Mês fechado…" grava `?mes=` (link antigo abre igual); os outros atalhos,
  // `?de=&ate=`.
  const mesAtual = format(startOfMonth(new Date()), "yyyy-MM");
  const [mesUrl, setMesUrl] = useParamUrl("mes", mesAtual, { replace: true });
  const [deUrl, setDeUrl] = useParamUrl("de", "", { replace: true });
  const [ateUrl, setAteUrl] = useParamUrl("ate", "", { replace: true });
  const periodo = useMemo<Periodo>(() => {
    if (deUrl && ateUrl) return { from: deUrl, to: ateUrl };
    const [a, m] = mesUrl.split("-").map(Number);
    return intervaloDoAtalho("mes", a && m ? mesUrl : mesAtual);
  }, [deUrl, ateUrl, mesUrl, mesAtual]);
  const mudarPeriodo = (p: Periodo) => {
    if (detectarAtalho(p, atalhosDoFiltro()).atalho === "mes") {
      setDeUrl(null); setAteUrl(null); setMesUrl(p.from.slice(0, 7));
    } else {
      setMesUrl(null); setDeUrl(p.from); setAteUrl(p.to);
    }
  };
  const recorte = useMemo(() => ({ de: periodo.from, ate: periodo.to }), [periodo]);
  const [sdrSel, setSdrSel] = useParamUrl("sdr", "todos");

  const repassesQ = useRepasses(recorte, user?.id);
  const leadsQ = useLeadsSdr(recorte, user?.id);
  const carregando = repassesQ.isLoading || leadsQ.isLoading;
  const erro = (repassesQ.error ?? leadsQ.error) as Error | null;

  // SDRs que aparecem no período — o seletor do gestor só oferece quem tem número.
  const sdrs = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of repassesQ.data ?? []) if (r.sdr_id) m.set(r.sdr_id, r.sdr_nome ?? "—");
    return Array.from(m, ([id, nome]) => ({ id, nome })).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [repassesQ.data]);

  // Quem está sendo olhado: o próprio SDR, ou o escolhido pelo gestor.
  const alvo = isGestor ? (sdrSel === "todos" ? null : sdrSel) : user?.id ?? null;
  const visaoGeral = isGestor && alvo == null;

  const repasses = useMemo(
    () => (repassesQ.data ?? []).filter((r) => (alvo ? r.sdr_id === alvo : true)),
    [repassesQ.data, alvo],
  );
  const leads = useMemo(
    () => (leadsQ.data ?? []).filter((l) => (alvo ? (l.assigned_to ?? l.created_by) === alvo : true)),
    [leadsQ.data, alvo],
  );

  const r = useMemo(() => resumo(repasses), [repasses]);
  const conversao = pct(r.fechados, r.total);

  const prospeccao = useMemo(() => ({
    criados: leads.length,
    repassados: leads.filter((l) => l.stage === "repassado").length,
    descartados: leads.filter((l) => isLostStage(l.stage)).length,
  }), [leads]);

  const porCloser = useMemo(() => {
    const m = new Map<string, { nome: string; lista: Repasse[] }>();
    for (const x of repasses) {
      if (!x.closer_id) continue;
      const e = m.get(x.closer_id) ?? { nome: x.closer_nome ?? "—", lista: [] };
      e.lista.push(x);
      m.set(x.closer_id, e);
    }
    return Array.from(m.values())
      .map((e) => ({ nome: e.nome, ...resumo(e.lista) }))
      .sort((a, b) => b.total - a.total || b.fechados - a.fechados);
  }, [repasses]);

  const porSdr = useMemo(() => {
    const m = new Map<string, { nome: string; lista: Repasse[] }>();
    for (const x of repasses) {
      const k = x.sdr_id ?? "—";
      const e = m.get(k) ?? { nome: x.sdr_nome ?? "—", lista: [] };
      e.lista.push(x);
      m.set(k, e);
    }
    return Array.from(m.values())
      .map((e) => ({ nome: e.nome, ...resumo(e.lista) }))
      .sort((a, b) => b.total - a.total || b.fechados - a.fechados);
  }, [repasses]);

  // Os que estão com o closer agora, por etapa, na ORDEM da pipeline dele.
  const porEtapa = useMemo(() => {
    const abertos = repasses.filter((x) => situacaoDe(x) === "andamento");
    return CLOSER.stages
      .filter((s) => !isWonStage(s.id) && !isLostStage(s.id))
      .map((s) => ({ ...s, qtd: abertos.filter((x) => x.etapa === s.id).length }))
      .filter((s) => s.qtd > 0);
  }, [repasses]);
  const maxEtapa = Math.max(1, ...porEtapa.map((s) => s.qtd));

  const situacoes: { id: Situacao; rotulo: string; qtd: number }[] = [
    { id: "fechado", rotulo: "Fechados", qtd: r.fechados },
    { id: "andamento", rotulo: "Em negociação", qtd: r.andamento },
    { id: "fila", rotulo: "Na fila, sem closer", qtd: r.fila },
    { id: "perdido", rotulo: "Perdidos", qtd: r.perdidos },
  ];

  const filtros = (
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      {isGestor && (
        <Select value={sdrSel} onValueChange={setSdrSel}>
          <SelectTrigger className="h-9 w-full sm:w-[200px]"><SelectValue placeholder="Todos os SDRs" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os SDRs</SelectItem>
            {sdrs.map((s) => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      <PeriodoFiltro value={periodo} onChange={mudarPeriodo} className="w-full sm:w-auto" />
    </div>
  );

  return (
    <div className="space-y-6 p-4 md:p-6">
      <CarboPageHeader title="Resultados" icon={BarChart3} actions={filtros}
        className="md:flex-col md:items-stretch lg:flex-row lg:items-center" />

      {erro && (
        <ErroDeLeitura erro={erro} tentar={() => { void repassesQ.refetch(); void leadsQ.refetch(); }} o="os resultados" />
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:grid-flow-dense xl:grid-cols-3 min-[1800px]:grid-cols-5">
        <CarboKPI title="Repassados" value={erro ? "—" : r.total} icon={Send} iconColor="blue" loading={carregando} />
        <CarboKPI title="Fechados" value={erro ? "—" : r.fechados} icon={CheckCircle2} iconColor="success" loading={carregando} />
        <CarboKPI title="Conversão" value={erro ? "—" : fmtPct(conversao)} icon={Percent} iconColor="green" loading={carregando} />
        <div className="sm:col-span-2 min-[1800px]:col-span-1">
          <CarboKPI title="Receita gerada" value={erro ? "—" : brl(r.receita)} icon={TrendingUp} iconColor="green" loading={carregando} />
        </div>
        <CarboKPI title="Tempo até fechar" value={erro ? "—" : fmtDuracao(r.tempoMedio)} icon={Timer} iconColor="muted" loading={carregando} />
      </div>

      {erro ? null : !carregando && r.total === 0 ? (
        <div className="rounded-xl border border-dashed px-6 py-14 text-center text-sm text-muted-foreground">
          Nenhum lead repassado ({rotuloDoPeriodo(periodo)}).
        </div>
      ) : !carregando && (
        <>
          <div className="grid gap-4 2xl:grid-cols-5">
            <Secao titulo="Situação dos repassados" className="2xl:col-span-2">
              <div className="space-y-5 px-4 py-4 sm:px-5">
                <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
                  {situacoes.filter((s) => s.qtd > 0).map((s) => (
                    <div key={s.id} style={{ width: `${(s.qtd / r.total) * 100}%`, background: COR[s.id] }} />
                  ))}
                </div>
                <ul className="space-y-2.5">
                  {situacoes.map((s) => (
                    <li key={s.id} className="flex items-center gap-2.5 text-sm">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: COR[s.id] }} />
                      <span className="flex-1 text-muted-foreground">{s.rotulo}</span>
                      <span className="font-semibold tabular-nums">{s.qtd}</span>
                      <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{fmtPct(pct(s.qtd, r.total))}</span>
                    </li>
                  ))}
                </ul>

                {porEtapa.length > 0 && (
                  <div className="space-y-2.5 border-t pt-4">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Em negociação, por etapa</p>
                    {porEtapa.map((s) => (
                      <div key={s.id} className="flex items-center gap-3 text-sm">
                        <span className="w-28 shrink-0 truncate text-muted-foreground sm:w-32">{s.label}</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full" style={{ width: `${(s.qtd / maxEtapa) * 100}%`, background: s.color }} />
                        </div>
                        <span className="w-6 text-right font-semibold tabular-nums">{s.qtd}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Secao>

            <Secao titulo="Por closer" className="2xl:col-span-3">
              <TabelaResumo linhas={porCloser} rotulo="Closer" rotuloTotal="Recebidos"
                rodape={r.fila > 0 ? `${r.fila} ${r.fila === 1 ? "lead aguarda" : "leads aguardam"} um closer pegar na fila.` : null} />
            </Secao>
          </div>

          {visaoGeral && porSdr.length > 1 && (
            <Secao titulo="Por SDR">
              <TabelaResumo linhas={porSdr} rotulo="SDR" rotuloTotal="Repassados" />
            </Secao>
          )}

          <Secao titulo="Antes do repasse">
            <div className="grid grid-cols-3 divide-x">
              {[
                { rotulo: "Leads criados", valor: String(prospeccao.criados) },
                { rotulo: "Descartados", valor: String(prospeccao.descartados) },
                { rotulo: "Taxa de repasse", valor: fmtPct(pct(prospeccao.repassados, prospeccao.criados)) },
              ].map((x) => (
                <div key={x.rotulo} className="min-w-0 px-3 py-4 sm:px-5">
                  <p className="text-xl font-bold tabular-nums sm:text-2xl">{x.valor}</p>
                  <p className="text-xs text-muted-foreground">{x.rotulo}</p>
                </div>
              ))}
            </div>
          </Secao>

          <Secao titulo="Repasses" direita={<span className="text-xs tabular-nums text-muted-foreground">{r.total}</span>}>
            <CaixaTabela className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b">
                  <tr className="text-left">
                    <th className={th}>Lead</th>
                    <th className={th}>Repassado</th>
                    {visaoGeral && <th className={th}>SDR</th>}
                    <th className={th}>Closer</th>
                    <th className={th}>Etapa</th>
                    <th className={`${th} text-right`}>Vendido</th>
                  </tr>
                </thead>
                <tbody>
                  {repasses.map((x) => {
                    const etapa = CLOSER.stages.find((s) => s.id === x.etapa);
                    const cor = etapa?.color ?? "#94A3B8";
                    return (
                      <tr key={x.lead_id}
                        onClick={() => navigate(`/funis?funil=f15&lead=${x.lead_id}`)}
                        className="cursor-pointer border-b last:border-0 hover:bg-muted/40">
                        <td className="max-w-[180px] truncate sm:max-w-[260px] px-3 py-3 sm:px-5 font-medium">
                          {/* Link de verdade no nome: Ctrl/meio-clique abre o card em
                              outra aba. O stopPropagation evita que a linha navegue
                              junto na aba atual. */}
                          <Link to={`/funis?funil=f15&lead=${x.lead_id}`}
                            onClick={(e) => e.stopPropagation()} className="hover:underline">
                            {x.cliente}
                          </Link>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 sm:px-5 text-muted-foreground">
                          {format(new Date(x.repassado_em), "dd/MM")}
                          <span className="ml-1.5 text-xs">· {fmtIdade(dias(x.repassado_em))}</span>
                        </td>
                        {visaoGeral && <td className="whitespace-nowrap px-3 py-3 sm:px-5 text-muted-foreground">{x.sdr_nome ?? "—"}</td>}
                        <td className="whitespace-nowrap px-3 py-3 sm:px-5">
                          {x.closer_id
                            ? <span className="text-muted-foreground">{x.closer_nome ?? "—"}</span>
                            : <span className="text-amber-500">Na fila</span>}
                        </td>
                        <td className="px-3 py-3 sm:px-5">
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium"
                            style={{ background: cor + "1f", color: cor }}>
                            <span className="h-1.5 w-1.5 rounded-full" style={{ background: cor }} />
                            {stageLabelAnywhere(x.etapa, "f15")}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 sm:px-5 text-right tabular-nums">
                          {x.valor_vendido > 0 ? brl(x.valor_vendido) : <span className="text-muted-foreground">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CaixaTabela>
          </Secao>
        </>
      )}
    </div>
  );
}

function TabelaResumo({ linhas, rotulo, rotuloTotal, rodape }: {
  linhas: (ReturnType<typeof resumo> & { nome: string })[];
  rotulo: string;
  rotuloTotal: string;
  rodape?: string | null;
}) {
  return (
    <div className="overflow-x-auto">
      <CaixaTabela className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="border-b">
          <tr className="text-left">
            <th className={th}>{rotulo}</th>
            <th className={`${th} text-right`}>{rotuloTotal}</th>
            <th className={`${th} text-right`}>Fechados</th>
            <th className={`${th} text-right`}>Conversão</th>
            <th className={`${th} text-right`}>Receita</th>
          </tr>
        </thead>
        <tbody>
          {linhas.length === 0 ? (
            <tr><td colSpan={5} className="px-5 py-6 text-center text-muted-foreground">Ninguém pegou os repasses ainda.</td></tr>
          ) : linhas.map((l) => (
            <tr key={l.nome} className="border-b last:border-0">
              <td className="max-w-[220px] truncate px-3 py-3 sm:px-5 font-medium" title={l.nome}>{l.nome}</td>
              <td className="px-3 py-3 sm:px-5 text-right tabular-nums">{l.total}</td>
              <td className="px-3 py-3 sm:px-5 text-right tabular-nums">{l.fechados}</td>
              <td className="px-3 py-3 sm:px-5 text-right tabular-nums">{fmtPct(pct(l.fechados, l.total))}</td>
              <td className="whitespace-nowrap px-3 py-3 sm:px-5 text-right tabular-nums">{brl(l.receita)}</td>
            </tr>
          ))}
        </tbody>
      </table></CaixaTabela>
      {rodape && <p className="border-t px-5 py-2.5 text-xs text-amber-500">{rodape}</p>}
    </div>
  );
}
