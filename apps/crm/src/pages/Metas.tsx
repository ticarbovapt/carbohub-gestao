import { useMemo } from "react";
import { format, startOfMonth, addMonths, subMonths, getDaysInMonth, getDate } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useParamUrl, ErroDeLeitura, pct, brlCompacto, inicialMaiuscula } from "@carbo/shell";
import { CarboCard, CarboCardContent } from "@/components/ui/carbo-card";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import {
  ChevronLeft, ChevronRight, Trophy, TrendingUp, TrendingDown,
  Calendar, Zap,
} from "lucide-react";
import { ProfileAvatar } from "@/components/ui/profile-avatar";
import { dicaSemMeta, useMetasFilial, useMetasSemMeta, useMetasVendedores, useMetasVendido } from "@/hooks/useMetas";
import { useAuth } from "@/contexts/AuthContext";

// Visual 1:1 com o Controle (/dashboards/metas/vendedores); lógica nova.
// No Sales é SÓ ACOMPANHAMENTO (ver quadro + ranking). Configurar metas é no Ops.

// ── Tipos ─────────────────────────────────────────────────────────────────
interface VendedorProfile { full_name: string | null; avatar_url: string | null; department?: string; secondary_department?: string; }
interface MetaTarget {
  id: string; vendedor_id: string; target_amount: number; actual_amount: number;
  pct_amount: number; target_qty: number; actual_qty: number; vendedor: VendedorProfile;
}
interface WeeklyEntry { vendedor_id: string; total: number; pct: number | null; profile: VendedorProfile; }

// ── Helpers ───────────────────────────────────────────────────────────────
function getProgressColor(actual: number, target: number, dayOfMonth: number, daysInMonth: number): "green" | "yellow" | "red" | "gray" {
  if (target === 0) return "gray";
  const actualPct = (actual / target) * 100;
  const expectedPct = (dayOfMonth / daysInMonth) * 100;
  if (actualPct >= expectedPct) return "green";
  if (actualPct >= expectedPct - 15) return "yellow";
  return "red";
}
function commercialWeekStartOf(d: Date): Date {
  // Semana comercial começa na sexta (getDay()===5)
  const n = new Date(d);
  const diff = (n.getDay() - 5 + 7) % 7;
  n.setDate(n.getDate() - diff);
  n.setHours(0, 0, 0, 0);
  return n;
}
function fmtBRL(v: number) { return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0, maximumFractionDigits: 0 }); }
function fmtPct(v: number) { return pct(v, 1); }

const COLOR_MAP = {
  green:  { bar: "#22c55e", badge: "success"     as const, text: "text-green-500",        bg: "bg-green-500/10" },
  yellow: { bar: "#f59e0b", badge: "warning"     as const, text: "text-amber-500",        bg: "bg-amber-500/10" },
  red:    { bar: "#ef4444", badge: "destructive" as const, text: "text-red-500",          bg: "bg-red-500/10" },
  gray:   { bar: "#64748b", badge: "secondary"   as const, text: "text-muted-foreground", bg: "bg-muted/30" },
};

function DeltaBadge({ current, prev }: { current: number; prev: number }) {
  if (prev <= 0 && current <= 0) return null;
  if (prev <= 0) return <span className="text-[10px] text-muted-foreground italic">primeiro mês</span>;
  const delta = ((current - prev) / prev) * 100;
  const up = delta >= 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[10px] font-semibold ${up ? "text-green-500" : "text-red-500"}`}>
      {up ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
      {up ? "+" : ""}{pct(delta, 1)} vs mês ant.
    </span>
  );
}

type TeamFilter = "todos" | "cgc" | "expansao";
type PeriodView = "mensal" | "semanal";

// ── Top3Card (mensal) ────────────────────────────────────────────────────
function Top3Card({ entries, label, canSeeValues }: {
  entries: Array<{ rank: number; vendedor_id: string; total: number; pct: number | null; profile: VendedorProfile | null }>;
  label: string; canSeeValues: boolean;
}) {
  if (entries.length === 0) return null;
  return (
    <CarboCard>
      <CarboCardContent className="p-4">
        <p className="text-xs uppercase tracking-wider text-muted-foreground mb-3 font-medium">{label}</p>
        {(() => {
          // Ordem do pódio: 2º à esquerda, 1º no meio (mais alto), 3º à direita.
          const order = [
            { e: entries[1], place: 2 },
            { e: entries[0], place: 1 },
            { e: entries[2], place: 3 },
          ].filter((x) => x.e) as { e: typeof entries[number]; place: number }[];
          const stepH: Record<number, string> = { 1: "h-20", 2: "h-14", 3: "h-10" };
          const stepBg: Record<number, string> = {
            1: "bg-yellow-400/15 border-yellow-400",
            2: "bg-gray-400/15 border-gray-400",
            3: "bg-amber-600/15 border-amber-600",
          };
          const border: Record<number, string> = { 1: "border-yellow-400", 2: "border-gray-400", 3: "border-amber-600" };
          const medal: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };
          return (
            <div className="flex items-end justify-center gap-3 sm:gap-5 pt-4">
              {order.map(({ e, place }) => (
                <div key={e.vendedor_id} className="flex flex-col items-center w-24">
                  <span className="text-xl leading-none mb-1">{medal[place]}</span>
                  <div className={`border-2 rounded-xl overflow-hidden shadow-md ${border[place]}`}>
                    <ProfileAvatar avatarUrl={e.profile?.avatar_url} fullName={e.profile?.full_name} userId={e.vendedor_id} size={place === 1 ? 76 : 56} square />
                  </div>
                  <p className="text-xs font-semibold text-center max-w-[88px] truncate mt-1.5">{e.profile?.full_name?.split(" ")[0] || "—"}</p>
                  {canSeeValues
                    ? <p className="text-[11px] text-muted-foreground tabular-nums">{fmtBRL(e.total)}</p>
                    : e.pct != null && <p className="text-[11px] text-muted-foreground tabular-nums">{pct(e.pct, 0)}</p>}
                  <div className={`mt-1.5 w-full ${stepH[place]} rounded-t-lg border-t-2 ${stepBg[place]} flex items-start justify-center pt-1`}>
                    <span className="text-lg font-black text-foreground/60">{place}º</span>
                  </div>
                </div>
              ))}
            </div>
          );
        })()}
      </CarboCardContent>
    </CarboCard>
  );
}

// ── WeeklyPanel ─────────────────────────────────────────────────────────
function weeklyBarColor(projPct: number | null): string {
  if (projPct === null) return "#64748b";
  if (projPct >= 100) return "#22c55e";
  if (projPct >= 70) return "#f59e0b";
  return "#ef4444";
}
function WeeklyPanel({ entries, elapsedDays, canSeeValues }: {
  entries: WeeklyEntry[]; elapsedDays: number; canSeeValues: boolean;
}) {
  if (entries.length === 0) return null;
  const top3 = entries.slice(0, 3);
  const alphabetical = [...entries].sort((a, b) => (a.profile?.full_name || "").localeCompare(b.profile?.full_name || "", "pt-BR"));
  const maxTotal = Math.max(...entries.map((e) => e.total), 1);
  const MAX_BAR_H = 160;
  return (
    <CarboCard>
      <CarboCardContent className="p-0">
        <div className="flex flex-col sm:flex-row">
          {/* Top 3 vertical */}
          <div className="sm:w-44 shrink-0 p-4 border-b sm:border-b-0 sm:border-r border-border">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-4 font-medium">Top 3 da Semana</p>
            <div className="space-y-3">
              {top3.map((entry, idx) => (
                <div key={entry.vendedor_id} className="flex items-center gap-3">
                  <div className="relative shrink-0">
                    <ProfileAvatar avatarUrl={entry.profile?.avatar_url} fullName={entry.profile?.full_name} userId={entry.vendedor_id} size={52} square />
                    <span className="absolute -top-1.5 -right-1.5 text-base leading-none">{idx === 0 ? "🥇" : idx === 1 ? "🥈" : "🥉"}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">{entry.profile?.full_name?.split(" ")[0] || "—"}</p>
                    {canSeeValues
                      ? <p className="text-xs text-muted-foreground tabular-nums">{entry.total >= 1000 ? brlCompacto(entry.total) : fmtBRL(entry.total)}</p>
                      : entry.pct != null && <p className="text-xs text-muted-foreground tabular-nums">{pct(entry.pct, 0)}</p>}
                  </div>
                </div>
              ))}
            </div>
          </div>
          {/* Bar chart */}
          <div className="flex-1 min-w-0 p-4">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium mb-3">Desempenho da Semana</p>
            <div className="overflow-x-auto pb-1">
              <div className="flex gap-3 items-end px-1">
                {alphabetical.map((entry) => {
                  const attainPct = entry.pct;
                  const projPct = attainPct != null && elapsedDays > 0 ? Math.round((attainPct / elapsedDays) * 7) : null;
                  const barFill = weeklyBarColor(projPct);
                  const fillRatio = attainPct != null ? Math.min(1, attainPct / 100) : entry.total / maxTotal;
                  const barH = Math.max(6, Math.round(fillRatio * MAX_BAR_H));
                  const perfRank = entries.findIndex((e) => e.vendedor_id === entry.vendedor_id) + 1;
                  const medal = perfRank === 1 ? "🥇" : perfRank === 2 ? "🥈" : perfRank === 3 ? "🥉" : null;
                  return (
                    <div key={entry.vendedor_id} className="flex flex-col items-center gap-1 w-14 shrink-0">
                      <div className="flex flex-col items-center justify-end gap-1" style={{ height: `${MAX_BAR_H + 70}px` }}>
                        <p className="text-[11px] font-bold leading-none" style={{ color: attainPct == null ? "#64748b" : barFill }}>{attainPct == null ? "—" : pct(attainPct, 0)}</p>
                        <ProfileAvatar avatarUrl={entry.profile?.avatar_url} fullName={entry.profile?.full_name} userId={entry.vendedor_id} size={34} />
                        <div className="w-9 rounded-t-lg transition-[height] duration-1000 ease-out" style={{ height: `${barH}px`, backgroundColor: barFill }} />
                      </div>
                      <p className="text-[10px] font-semibold truncate max-w-[56px] text-center leading-tight">{entry.profile?.full_name?.split(" ")[0] || "—"}</p>
                      {medal ? <span className="text-xs leading-none">{medal}</span> : <span className="text-[10px] font-bold text-muted-foreground">{perfRank}º</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </CarboCardContent>
    </CarboCard>
  );
}

// ── Página ───────────────────────────────────────────────────────────────
export default function Metas() {
  // Mês, semana, visão e equipe moram na URL (`?mes=2026-09&ver=semanal&
  // semana=2026-10-23&equipe=cgc`): F5 e link mandado ao colega mostram o
  // MESMO recorte. O padrão (mês e semana correntes, mensal, todos) não vai
  // para o endereço. A semana é o dia LOCAL de início (sexta), nunca
  // `toISOString()`, que à noite já é o dia seguinte em UTC.
  const [mesUrl, setMesUrl] = useParamUrl("mes", format(startOfMonth(new Date()), "yyyy-MM"));
  const month = useMemo(() => {
    const [a, m] = mesUrl.split("-").map(Number);
    return a && m ? new Date(a, m - 1, 1) : startOfMonth(new Date());
  }, [mesUrl]);
  const setMonth = (f: (m: Date) => Date) => setMesUrl(format(f(month), "yyyy-MM"));
  const [equipeUrl, setEquipeUrl] = useParamUrl("equipe", "todos");
  const teamFilter = (["cgc", "expansao"].includes(equipeUrl) ? equipeUrl : "todos") as TeamFilter;
  const setTeamFilter = (v: TeamFilter) => setEquipeUrl(v);
  const [verUrl, setVerUrl] = useParamUrl("ver", "mensal");
  const periodView: PeriodView = verUrl === "semanal" ? "semanal" : "mensal";
  const setPeriodView = (v: PeriodView) => setVerUrl(v);
  const [semanaUrl, setSemanaUrl] = useParamUrl("semana", format(commercialWeekStartOf(new Date()), "yyyy-MM-dd"));
  const weekStart = useMemo(() => {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(semanaUrl) ? new Date(`${semanaUrl}T00:00:00`) : new Date();
    return commercialWeekStartOf(Number.isNaN(d.getTime()) ? new Date() : d);
  }, [semanaUrl]);
  const setWeekStart = (f: (w: Date) => Date) => setSemanaUrl(format(f(weekStart), "yyyy-MM-dd"));

  const { isGestor, user } = useAuth();
  const meuId = user?.id ?? null;

  // VALOR EM R$ só para GESTOR (pedido do dono do processo, 13/10/2026):
  // colaborador vê só o %, para não saber a meta do colega.
  //
  // ⚠️ A trava de verdade é o SERVIDOR: a `crm_metas_board` devolve os valores
  // zerados para quem não é gestor (`useMetas.ts`). Esta flag só decide o que
  // a tela desenha — sem ela o colaborador veria "R$ 0 / R$ 0", não a meta.
  const canSeeValues: boolean = isGestor;
  // A PRÓPRIA linha mostra R$ para todo mundo (pedido do dono do processo,
  // 01/12/2026): o vendedor vê quanto falta e quanto precisa por dia; dos
  // colegas, só o %. O servidor devolve os R$ da linha de quem pergunta.
  const veValoresDe = (vendedorId: string) => isGestor || vendedorId === meuId;

  // ⚠️ `isGestor` continua decidindo o ESCOPO — time inteiro × meta própria —
  // e os rótulos. Eram a MESMA flag, e por isso desligar o valor trocaria
  // "Total do Time" por "Sua meta do mês" na tela do gestor, que continua
  // vendo o time. Duas perguntas diferentes, duas variáveis.

  // ── Dados reais ──
  const { data: metas = [], isLoading, error, refetch } = useMetasVendedores(month, weekStart);
  // VENDIDO = faturado + aguardando faturamento (pedido do dono do processo,
  // 09/12/2026): linha azul no cartão do topo, contra a MESMA meta.
  const vendidoQ = useMetasVendido(month);
  const filial = useMetasFilial(month).data ?? null;
  const semMeta = useMetasSemMeta(month).data ?? null;
  const vend = vendidoQ.data ?? null;
  // A LISTA de vendedores (ranking, pódio, linhas) troca entre faturado e
  // vendido (`?base=vendido`). O cartão do topo mostra os dois sempre.
  const [baseUrl, setBaseUrl] = useParamUrl("base", "faturado");
  const temVendidoPorVendedor = !!vend && vend.vendedores.length > 0;
  const base: "faturado" | "vendido" = baseUrl === "vendido" && temVendidoPorVendedor ? "vendido" : "faturado";
  const targetsData: MetaTarget[] = useMemo(() => {
    const v = base === "vendido" && vend ? new Map(vend.vendedores.map((x) => [x.vendedor_id, x])) : null;
    return metas.map((m) => {
      const x = v?.get(m.vendedor_id);
      return {
        id: m.vendedor_id,
        vendedor_id: m.vendedor_id,
        target_amount: m.target_amount,
        actual_amount: v ? (x?.vendido ?? 0) : m.actual_amount,
        pct_amount: v ? (x?.pct ?? 0) : m.pct_amount,
        target_qty: m.target_qty,
        actual_qty: v ? (x?.qtd ?? 0) : m.actual_qty,
        vendedor: {
          full_name: m.full_name, avatar_url: m.avatar_url,
          department: m.department ?? undefined, secondary_department: m.secondary_department ?? undefined,
        },
      };
    });
  }, [metas, base, vend]);
  // O cartão do topo é SEMPRE o faturado (a linha azul traz o vendido).
  const faturadoDe = useMemo(() => new Map(metas.map((m) => [m.vendedor_id, m])), [metas]);
  const prevMap: Record<string, number> = useMemo(() => {
    if (base === "vendido" && vend) return Object.fromEntries(vend.vendedores.map((x) => [x.vendedor_id, x.anterior ?? 0]));
    return Object.fromEntries(metas.map((m) => [m.vendedor_id, m.prev_amount]));
  }, [metas, base, vend]);
  // Ranking semanal por % de meta (nulls por último); R$ só existe para gestor.
  const weeklyData: WeeklyEntry[] = useMemo(() => metas
    .filter((m) => m.pct_week != null || m.week_amount > 0)
    .map((m) => ({ vendedor_id: m.vendedor_id, total: m.week_amount, pct: m.pct_week, profile: { full_name: m.full_name, avatar_url: m.avatar_url } }))
    .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || b.total - a.total), [metas]);

  const currentWeekStart = commercialWeekStartOf(new Date());
  const isCurrentWeek = weekStart.toISOString().slice(0, 10) === currentWeekStart.toISOString().slice(0, 10);

  // Contexto de dias
  const today = new Date();
  const isCurrentMonth = month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth();
  const daysInMonth = getDaysInMonth(month);
  const dayOfMonth = isCurrentMonth ? getDate(today) : daysInMonth;
  const remainingDays = isCurrentMonth ? daysInMonth - dayOfMonth : 0;
  const expectedPct = (dayOfMonth / daysInMonth) * 100;

  // Dias decorridos da semana (semana atual)
  const elapsedDays = isCurrentWeek ? Math.min(7, Math.max(1, Math.ceil((today.getTime() - weekStart.getTime()) / 86400000))) : 7;

  const sorted = [...targetsData].sort((a, b) => (b.pct_amount || 0) - (a.pct_amount || 0));
  const filteredTargets = teamFilter === "todos" ? sorted : sorted.filter((t) => t.vendedor?.department === teamFilter || t.vendedor?.secondary_department === teamFilter);

  // Colaborador: o cartão do topo é a meta DELE ("Sua meta do mês"); antes
  // mostrava o % do time com esse rótulo.
  const minha = isGestor ? null : (meuId ? faturadoDe.get(meuId) ?? null : null);
  const valoresNoTopo = isGestor || !!minha;
  const totalTarget = minha ? minha.target_amount : metas.reduce((s, t) => s + t.target_amount, 0);
  // Venda de quem não tem meta individual soma no TIME, nunca na linha de alguém.
  const semMetaFat = !minha ? (semMeta?.faturado ?? 0) : 0;
  const totalActual = minha ? (minha.actual_amount || 0) : metas.reduce((s, t) => s + (t.actual_amount || 0), 0) + semMetaFat;
  // % do time vem do servidor — funciona mesmo sem os R$ (não-gestor).
  const teamPct = minha ? (minha.pct_amount || 0) : (metas[0]?.team_pct ?? 0) + (semMeta?.pct_faturado ?? 0);
  // "na meta" mora no cartão do topo, que é o faturado.
  const hitting = metas.filter((t) => (t.pct_amount || 0) >= 100).length;
  const totalColor = valoresNoTopo
    ? getProgressColor(totalActual, totalTarget, dayOfMonth, daysInMonth)
    : (teamPct > 0 ? getProgressColor(teamPct, 100, dayOfMonth, daysInMonth) : "gray");
  const totalColors = COLOR_MAP[totalColor];

  const vendidoValor = vend ? (isGestor ? (vend.time_vendido == null ? null : vend.time_vendido + (semMeta?.vendido ?? 0)) : vend.meu_vendido) : null;
  const vendidoPct = vend
    ? (isGestor ? vend.time_pct + (semMeta?.pct_vendido ?? 0)
      : (vend.meu_pct ?? (minha ? 0 : vend.time_pct + (semMeta?.pct_vendido ?? 0))))
    : null;
  const aguardando = vendidoValor != null && valoresNoTopo ? Math.max(0, vendidoValor - totalActual) : null;

  const teamRemaining = Math.max(0, totalTarget - totalActual);
  const teamDailyNeeded = isCurrentMonth && remainingDays > 0 && teamRemaining > 0 ? Math.ceil(teamRemaining / remainingDays) : 0;
  const teamProjPct = isCurrentMonth && dayOfMonth > 2 && teamPct > 0 ? (teamPct * daysInMonth) / dayOfMonth : null;
  const teamProjected = valoresNoTopo && teamProjPct !== null && totalActual > 0 ? Math.round((totalActual / dayOfMonth) * daysInMonth) : null;
  const teamProjKey = (teamProjPct === null ? "gray" : teamProjPct >= 100 ? "green" : teamProjPct >= 85 ? "yellow" : "red") as keyof typeof COLOR_MAP;
  const teamProjColors = COLOR_MAP[teamProjKey];

  // `pct` entrou junto com `total`: sem valor em R$ na tela, o pódio ficaria
  // com nome e medalha e nenhum número — o semanal já mostrava percentual, e
  // os dois pódios da mesma tela não podem falar línguas diferentes.
  const monthlyTop3 = filteredTargets.slice(0, 3).map((t, idx) => ({
    rank: idx + 1,
    vendedor_id: t.vendedor_id,
    total: t.actual_amount || 0,
    // % do SERVIDOR: sem os R$ dos colegas, a conta local dava nulo e o pódio
    // mostrava o número só da própria pessoa.
    pct: t.pct_amount ?? null,
    profile: t.vendedor || null,
  }));

  return (
    <div className="w-full p-4 md:p-6 space-y-5 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Meta de Vendedores</h1>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex gap-1 bg-muted/40 rounded-lg p-1">
            {(["mensal", "semanal"] as PeriodView[]).map((v) => (
              <button key={v} onClick={() => setPeriodView(v)} className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${periodView === v ? "bg-carbo-green text-white" : "text-muted-foreground hover:text-foreground"}`}>
                {v === "mensal" ? "Mensal" : "Semanal"}
              </button>
            ))}
          </div>

          {periodView === "mensal" && (
            <div className="flex items-center gap-1 bg-muted/40 rounded-lg px-2 py-1.5">
              <Button aria-label="Mês anterior" variant="ghost" size="icon" className="h-7 w-7" onClick={() => setMonth((m) => startOfMonth(subMonths(m, 1)))}><ChevronLeft className="h-4 w-4" /></Button>
              <span className="text-sm font-semibold w-32 text-center">{inicialMaiuscula(format(month, "MMM 'de' yyyy", { locale: ptBR }))}</span>
              <Button aria-label="Próximo mês" variant="ghost" size="icon" className="h-7 w-7" onClick={() => setMonth((m) => startOfMonth(addMonths(m, 1)))} disabled={isCurrentMonth}><ChevronRight className="h-4 w-4" /></Button>
            </div>
          )}

          {periodView === "semanal" && (
            <div className="flex items-center gap-1 bg-muted/40 rounded-lg px-2 py-1.5">
              <Button aria-label="Semana anterior" variant="ghost" size="icon" className="h-7 w-7" onClick={() => setWeekStart((w) => { const n = new Date(w); n.setDate(w.getDate() - 7); return n; })}><ChevronLeft className="h-4 w-4" /></Button>
              <span className="text-sm font-semibold w-40 text-center">
                {format(weekStart, "dd/MM", { locale: ptBR })} — {format(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6), "dd/MM", { locale: ptBR })}
              </span>
              <Button aria-label="Próxima semana" variant="ghost" size="icon" className="h-7 w-7" onClick={() => setWeekStart((w) => { const n = new Date(w); n.setDate(w.getDate() + 7); return n; })} disabled={isCurrentWeek}><ChevronRight className="h-4 w-4" /></Button>
            </div>
          )}

        </div>
      </div>

      {/* Department filter + base da lista (faturado × vendido) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          {(["todos", "cgc", "expansao"] as const).map((opt) => (
            <button key={opt} onClick={() => setTeamFilter(opt)} className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${teamFilter === opt ? "bg-carbo-green text-white" : "bg-muted/40 text-muted-foreground hover:bg-muted"}`}>
              {opt === "todos" ? "Todos" : opt === "cgc" ? "CGC" : "Expansão"}
            </button>
          ))}
        </div>
        {periodView === "mensal" && temVendidoPorVendedor && (
          <div data-base-lista className="flex gap-1 bg-muted/40 rounded-lg p-1">
            {(["faturado", "vendido"] as const).map((b) => (
              <button key={b} onClick={() => setBaseUrl(b)} aria-pressed={base === b}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${base === b ? (b === "vendido" ? "bg-blue-500 text-white" : "bg-carbo-green text-white") : "text-muted-foreground hover:text-foreground"}`}>
                {b === "faturado" ? "Faturado" : "Vendido"}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Info bar — mensal */}
      {periodView === "mensal" && (
        <p className="text-sm text-muted-foreground">
          Esperado hoje: <strong className="text-foreground">{fmtPct(expectedPct)}</strong> (dia {dayOfMonth}/{daysInMonth})
        </p>
      )}

      {error ? (
        <ErroDeLeitura erro={error} tentar={refetch} o="as metas" />
      ) : isLoading ? (
        <p className="py-16 text-center text-sm text-muted-foreground">Carregando…</p>
      ) : (<>
      {/* SEMANAL */}
      {periodView === "semanal" && (
        <WeeklyPanel entries={weeklyData} elapsedDays={elapsedDays} canSeeValues={canSeeValues} />
      )}

      {/* MENSAL */}
      {periodView === "mensal" && (
        <>
          {/* Team total */}
          <CarboCard className={`border ${totalColor === "green" ? "border-green-500/30" : totalColor === "yellow" ? "border-amber-500/30" : totalColor === "red" ? "border-red-500/30" : ""}`}>
            <CarboCardContent className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-3">
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">{isGestor ? "Total do Time" : "Sua meta do mês"}</p>
                  {valoresNoTopo ? (
                    <div className="flex flex-wrap items-end gap-x-2 mt-0.5">
                      <p className={`text-2xl font-bold tabular-nums ${totalColors.text}`}>{fmtBRL(totalActual)}</p>
                      <p className="text-muted-foreground mb-0.5">/ {fmtBRL(totalTarget)}</p>
                    </div>
                  ) : (
                    <p className={`text-2xl font-bold tabular-nums mt-0.5 ${totalColors.text}`}>{fmtPct(teamPct)} <span className="text-sm font-normal text-muted-foreground">cumprido</span></p>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {isCurrentMonth && remainingDays > 0 && (
                    <div className="text-center">
                      <p className="text-sm font-bold tabular-nums flex items-center gap-0.5"><Calendar className="h-3 w-3 text-muted-foreground" /> {remainingDays}d</p>
                      <p className="text-[10px] text-muted-foreground">restantes</p>
                    </div>
                  )}
                  {valoresNoTopo && teamDailyNeeded > 0 && (
                    <div className="text-center">
                      <p className="text-sm font-bold tabular-nums text-amber-500 flex items-center gap-0.5"><Zap className="h-3 w-3" /> {fmtBRL(teamDailyNeeded)}</p>
                      <p className="text-[10px] text-muted-foreground">precisa/dia</p>
                    </div>
                  )}
                  {/* Contagem, não valor — fica para o gestor mesmo sem R$. */}
                  {isGestor && (
                    <div className="text-center">
                      <p className="text-lg font-bold tabular-nums">{hitting}/{targetsData.length}</p>
                      <p className="text-[10px] text-muted-foreground">na meta</p>
                    </div>
                  )}
                  <CarboBadge variant={totalColors.badge}>{fmtPct(teamPct)}</CarboBadge>
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-2 text-[11px] mb-1">
                <span className="font-semibold uppercase tracking-wider text-muted-foreground">Faturado
                  {(() => {
                    const v = filial ? (minha ? filial.meu : filial.time) : null;
                    return valoresNoTopo && v != null && v > 0
                      ? <span data-filial className="ml-1.5 normal-case tracking-normal font-medium text-violet-600 dark:text-violet-400">inclui {fmtBRL(v)} da Filial SP</span>
                      : null;
                  })()}
                  {!minha && semMetaFat > 0 && semMeta && (
                    <span data-sem-meta title={dicaSemMeta(semMeta.pedidos, true)} className="ml-1.5 normal-case tracking-normal font-medium text-sky-600 dark:text-sky-400">inclui {fmtBRL(semMetaFat)} sem meta individual</span>
                  )}
                </span>
                <span className={`font-bold tabular-nums ${totalColors.text}`}>{fmtPct(teamPct)}</span>
              </div>
              <div className="relative h-2.5 bg-muted rounded-full overflow-hidden">
                <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, teamPct)}%`, backgroundColor: totalColors.bar }} />
                {expectedPct > 0 && expectedPct < 100 && <div className="absolute top-0 bottom-0 w-0.5 bg-foreground/40" style={{ left: `${expectedPct}%` }} />}
              </div>
              {vendidoQ.error ? (
                <p className="text-[11px] text-muted-foreground mt-2.5">Vendido: —</p>
              ) : vendidoPct != null && (
                <div data-vendido className="mt-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[11px] mb-1">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-semibold uppercase tracking-wider text-blue-500">Vendido</span>
                      {valoresNoTopo && vendidoValor != null && (
                        <span className="tabular-nums">
                          <strong className="text-sm text-blue-500">{fmtBRL(vendidoValor)}</strong>
                          <span className="text-muted-foreground"> / {fmtBRL(totalTarget)}</span>
                        </span>
                      )}
                      {aguardando != null && aguardando > 0 && (
                        <span className="text-muted-foreground tabular-nums">{fmtBRL(aguardando)} aguardando faturamento</span>
                      )}
                    </span>
                    <span className="font-bold tabular-nums text-blue-500">{fmtPct(vendidoPct)}</span>
                  </div>
                  <div className="relative h-2.5 bg-muted rounded-full overflow-hidden">
                    <div className="h-full rounded-full bg-blue-500 transition-all duration-700" style={{ width: `${Math.min(100, vendidoPct)}%` }} />
                    {expectedPct > 0 && expectedPct < 100 && <div className="absolute top-0 bottom-0 w-0.5 bg-foreground/40" style={{ left: `${expectedPct}%` }} />}
                  </div>
                </div>
              )}
              {teamProjPct !== null && (
                <div className="flex items-center gap-1.5 text-xs mt-2 pt-2 border-t border-border/50">
                  <TrendingUp className="h-3 w-3 text-muted-foreground shrink-0" />
                  <span className="text-muted-foreground">Projeção {isGestor ? "do time " : ""}ao fim do mês:</span>
                  {valoresNoTopo && <span className={`font-bold ${teamProjColors.text}`}>{fmtBRL(teamProjected)}</span>}
                  <CarboBadge variant={teamProjColors.badge} size="sm">{fmtPct(teamProjPct)}</CarboBadge>
                </div>
              )}
            </CarboCardContent>
          </CarboCard>

          {/* Top 3 do Mês */}
          <Top3Card entries={monthlyTop3} label={base === "vendido" ? "Top 3 do Mês · vendido" : "Top 3 do Mês"} canSeeValues={canSeeValues} />

          {/* Lista */}
          {filteredTargets.length === 0 ? (
            <CarboCard>
              <CarboCardContent className="py-16 text-center space-y-3">
                <Trophy className="h-12 w-12 mx-auto text-muted-foreground/30" />
                <p className="text-muted-foreground">Nenhuma meta para o filtro selecionado.</p>
              </CarboCardContent>
            </CarboCard>
          ) : (
            <div className="space-y-3">
              {filteredTargets.map((t, idx) => {
                const pctVal = t.pct_amount || 0;
                const color = getProgressColor(pctVal, 100, dayOfMonth, daysInMonth);
                const colors = COLOR_MAP[color];
                const actual = t.actual_amount || 0;
                const target = t.target_amount;
                const remaining = Math.max(0, target - actual);
                const dailyNeeded = isCurrentMonth && remainingDays > 0 && remaining > 0 ? Math.ceil(remaining / remainingDays) : 0;
                const prevActual = prevMap[t.vendedor_id] ?? 0;
                // Projeção a partir do % (server) — mostra para todos, sem depender do R$.
                const projPct = isCurrentMonth && dayOfMonth > 2 && pctVal > 0 ? (pctVal * daysInMonth) / dayOfMonth : null;
                const projKey = (projPct === null ? "gray" : projPct >= 100 ? "green" : projPct >= 85 ? "yellow" : "red") as keyof typeof COLOR_MAP;
                const projColors = COLOR_MAP[projKey];
                const veValores = veValoresDe(t.vendedor_id);
                const rankBadge = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}º`;
                return (
                  <CarboCard key={t.id} className={`border-l-2 ${color === "red" ? "border-l-red-500" : color === "yellow" ? "border-l-amber-500" : color === "green" ? "border-l-green-500" : "border-l-transparent"}`}>
                    <CarboCardContent className="px-3 py-2">
                      <div className="flex items-center gap-2.5">
                        <span className="w-6 text-center shrink-0 text-sm font-bold text-muted-foreground">{rankBadge}</span>
                        <ProfileAvatar avatarUrl={t.vendedor?.avatar_url} fullName={t.vendedor?.full_name} userId={t.vendedor_id} size={28} />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-x-2">
                            <p className="font-semibold text-sm truncate">{t.vendedor?.full_name || "—"}</p>
                            <div className="flex flex-wrap items-center gap-x-2 min-w-0">
                              {veValores && <span className={`text-sm font-bold tabular-nums ${colors.text}`}>{fmtBRL(actual)}<span className="text-[10px] font-normal text-muted-foreground"> /{fmtBRL(target)}</span></span>}
                              <CarboBadge variant={colors.badge} size="sm">{fmtPct(pctVal)}</CarboBadge>
                            </div>
                          </div>
                          <div className="relative h-1.5 bg-muted rounded-full overflow-hidden mt-1">
                            <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, pctVal)}%`, backgroundColor: colors.bar }} />
                            {expectedPct > 0 && expectedPct < 100 && <div className="absolute top-0 bottom-0 w-0.5 bg-foreground/40" style={{ left: `${expectedPct}%` }} />}
                          </div>
                          <div className="flex items-center gap-x-3 gap-y-0 flex-wrap text-[11px] text-muted-foreground mt-0.5">
                            {veValores && remaining > 0 && <span>Faltam {fmtBRL(remaining)}</span>}
                            {veValores && dailyNeeded > 0 && <span className="inline-flex items-center gap-0.5 text-amber-500 font-medium"><Zap className="h-2.5 w-2.5" /> {fmtBRL(dailyNeeded)}/dia</span>}
                            {projPct !== null && <span style={{ color: projColors.bar }} className="font-medium">proj. {fmtPct(projPct)}</span>}
                            {veValores && t.target_qty > 0 && <span>{t.actual_qty || 0}/{t.target_qty} ped.</span>}
                            {veValores && base === "faturado" && (filial?.porVendedor.get(t.vendedor_id) ?? 0) > 0 && (
                              <span data-filial className="font-medium text-violet-600 dark:text-violet-400">{fmtBRL(filial!.porVendedor.get(t.vendedor_id) ?? 0)} da Filial SP</span>
                            )}
                            {veValores && <DeltaBadge current={actual} prev={prevActual} />}
                          </div>
                        </div>
                      </div>
                    </CarboCardContent>
                  </CarboCard>
                );
              })}
            </div>
          )}
        </>
      )}
      </>)}
    </div>
  );
}
