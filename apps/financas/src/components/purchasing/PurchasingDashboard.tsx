import { useMemo } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend,
  ComposedChart, Line, Area, AreaChart, LabelList,
} from "recharts";
import { CarboCard, CarboCardContent, CarboCardHeader, CarboCardTitle } from "@/components/ui/carbo-card";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { useParamUrl, ErroDeLeitura, brlCompacto, numero, pct } from "@carbo/shell";
import { hojeISO, diaBrasilia, diasAte, dataBR } from "@/lib/datas";
import { usePurchaseRequests } from "@/hooks/usePurchasing";
import { useSubscriptions } from "@/hooks/useSubscriptions";
import { subscriptionMonthlyCost } from "@/types/purchasing";
import {
  useFinAging, useFinForecast, useFinStatusSummary, useFinMonthly, useFinTopSuppliers,
  useFinOnTime, useFinCycleTimes, useFin3Way, useFinSavings,
} from "@/hooks/useFinanceDashboard";

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);
const brlC = (v: number) => brlCompacto(v || 0);
const usd = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD" }).format(v || 0);

// ⚠️ `semana`/`mes` das RPCs são DATE (`AAAA-MM-DD`). `new Date("2026-10-19")`
// é meia-noite UTC — 21h do DOMINGO em Brasília: a semana aparecia como
// domingo e o mês de outubro saía rotulado "set/26". Tudo aqui é lido como texto.
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloMes = (iso: string) => `${MESES_CURTOS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
const diaMes = (iso: string) => dataBR(iso).slice(0, 5);
/** `AAAA-MM-DD` menos N meses, por texto (dia limitado ao fim do mês). */
function subtrairMeses(iso: string, n: number): string {
  const t = Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1 - n;
  const a = Math.floor(t / 12), m = (t % 12) + 1;
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const d = Math.min(Number(iso.slice(8, 10)), ultimo);
  return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
/** Dias desde um instante (`created_at`, `submitted_at`), pelo dia de Brasília. */
const diasDesde = (instante: string) => -(diasAte(diaBrasilia(new Date(instante))) ?? 0);

const ORIGENS: [string, string][] = [["all", "Todas"], ["interno", "Sistema"], ["bling", "Bling"]];
const PERIODOS: [string, string][] = [["6", "6 meses"], ["12", "12 meses"], ["tudo", "Tudo"]];

const AGING = [
  { key: "vencido_30_mais", label: "Vencido +30d", color: "hsl(0, 72%, 45%)" },
  { key: "vencido_1_30", label: "Vencido ≤30d", color: "hsl(0, 72%, 60%)" },
  { key: "vence_hoje", label: "Vence hoje", color: "hsl(45, 93%, 54%)" },
  { key: "a_vencer_7", label: "A vencer 7d", color: "hsl(207, 77%, 61%)" },
  { key: "a_vencer_30", label: "A vencer 30d", color: "hsl(207, 60%, 45%)" },
  { key: "a_vencer_mais", label: "A vencer +30d", color: "hsl(145, 45%, 45%)" },
];
const STATUS_META: Record<string, { label: string; color: string }> = {
  pago: { label: "Pago", color: "hsl(145, 55%, 51%)" },
  programado: { label: "Programado", color: "hsl(207, 77%, 61%)" },
  atrasado: { label: "Atrasado", color: "hsl(0, 72%, 51%)" },
  cancelado: { label: "Cancelado", color: "hsl(220, 9%, 60%)" },
};

function Kpi({ label, value, tone = "", erro, tentar }: { label: string; value: string; tone?: string; erro?: unknown; tentar?: () => unknown }) {
  return (
    <CarboCard variant="kpi" padding="sm">
      <CarboCardContent>
        <p className="text-xs text-muted-foreground mb-1">{label}</p>
        {erro ? (
          <>
            <p className="text-xl font-bold kpi-number">—</p>
            <ErroDeLeitura compacto erro={erro} tentar={tentar} o="o valor" />
          </>
        ) : (
          <p className={`text-xl font-bold kpi-number ${tone}`}>{value}</p>
        )}
      </CarboCardContent>
    </CarboCard>
  );
}
const empty = <p className="text-muted-foreground text-sm text-center py-12">Sem dados disponíveis</p>;

export function PurchasingDashboard() {
  // Filtros na URL (nunca no localStorage): período é PERGUNTA, não preferência —
  // grudado, traria "6 meses" de volta semanas depois com cara de padrão.
  const [origemUrl, setSource] = useParamUrl("origem", "all");
  const [periodoUrl, setPeriodo] = useParamUrl("periodo", "12");
  const source = ORIGENS.some(([v]) => v === origemUrl) ? origemUrl : "all";
  const periodoSel = PERIODOS.some(([v]) => v === periodoUrl) ? periodoUrl : "12";
  const meses = periodoSel === "tudo" ? 0 : Number(periodoSel);
  const hoje = hojeISO();
  const periodo = useMemo(() => (
    meses > 0 ? { from: subtrairMeses(hoje, meses), to: hoje } : { from: undefined, to: undefined }
  ), [meses, hoje]);

  const agingQ = useFinAging(source);
  const forecastQ = useFinForecast(source, 8);
  const statusQ = useFinStatusSummary(source, periodo.from, periodo.to);
  const monthlyQ = useFinMonthly(source, periodo.from, periodo.to);
  const suppliersQ = useFinTopSuppliers(source, periodo.from, periodo.to, 8);
  const onTimeQ = useFinOnTime(source, periodo.from, periodo.to);
  const cycleQ = useFinCycleTimes();
  const threeWayQ = useFin3Way();
  const { data: savings } = useFinSavings();
  const pendentesQ = usePurchaseRequests({ status: "aguardando_aprovacao" });
  const subsQ = useSubscriptions();
  const aging = agingQ.data ?? [];
  const forecast = forecastQ.data ?? [];
  const statusSum = statusQ.data ?? [];
  const monthly = monthlyQ.data ?? [];
  const suppliers = suppliersQ.data ?? [];
  const onTime = onTimeQ.data;
  const cycle = cycleQ.data ?? [];
  const threeWay = threeWayQ.data;
  const pendentes = pendentesQ.data ?? [];
  const subs = subsQ.data ?? [];
  // Curva ABC soma as duas leituras: qualquer uma falhando, o gráfico mente.
  const abcErro = suppliersQ.error ?? statusQ.error;

  // ── Derivados ──────────────────────────────────────────────────────────────
  const agingData = useMemo(() => {
    const by = new Map(aging.map((a) => [a.bucket, Number(a.total)]));
    return AGING.map((b) => ({ label: b.label, valor: by.get(b.key) ?? 0, color: b.color }));
  }, [aging]);
  const totalVencido = useMemo(() => aging.filter((a) => a.bucket.startsWith("vencido")).reduce((s, a) => s + Number(a.total), 0), [aging]);
  const aVencer30 = useMemo(() => aging.filter((a) => a.bucket === "vence_hoje" || a.bucket === "a_vencer_7" || a.bucket === "a_vencer_30").reduce((s, a) => s + Number(a.total), 0), [aging]);

  const forecastData = useMemo(() => forecast.map((f) => ({
    semana: diaMes(f.semana), valor: Number(f.total),
  })), [forecast]);

  const statusData = useMemo(() => statusSum
    .filter((s) => s.status_efetivo !== "cancelado")
    .map((s) => ({ name: STATUS_META[s.status_efetivo]?.label ?? s.status_efetivo, value: Number(s.total), color: STATUS_META[s.status_efetivo]?.color ?? "hsl(220,9%,60%)" })), [statusSum]);

  const monthlyData = useMemo(() => monthly.map((m) => ({
    mes: rotuloMes(m.mes), Pago: Number(m.pago), "Em aberto": Number(m.aberto),
  })), [monthly]);

  // Curva ABC (Pareto): barra de gasto + linha de % acumulado sobre o TOTAL do
  // período (não só o top-N) — senão o acumulado bate 100% no último e
  // superestima a concentração.
  const gastoTotalPeriodo = useMemo(
    () => statusSum.filter((s) => s.status_efetivo !== "cancelado").reduce((acc, s) => acc + Number(s.total), 0),
    [statusSum]
  );
  const abcData = useMemo(() => {
    const base = gastoTotalPeriodo || suppliers.reduce((s, x) => s + Number(x.total), 0) || 1;
    let acc = 0;
    return suppliers.map((x) => {
      acc += Number(x.total);
      return {
        nome: x.supplier_name.length > 16 ? x.supplier_name.slice(0, 16) + "…" : x.supplier_name,
        valor: Number(x.total), acumulado: Math.min(100, Math.round((acc / base) * 100)),
      };
    });
  }, [suppliers, gastoTotalPeriodo]);

  const cycleData = useMemo(() => cycle.map((c) => ({ etapa: c.etapa, dias: Number(c.p50_dias), n: c.n })), [cycle]);

  const subsData = useMemo(() => {
    const acc: Record<string, { setor: string; BRL: number; USD: number }> = {};
    (subs ?? []).forEach((s) => {
      if (s.status !== "ativa") return;
      const setor = s.departamento || "Sem setor";
      acc[setor] = acc[setor] ?? { setor, BRL: 0, USD: 0 };
      const m = subscriptionMonthlyCost(s);
      if (s.currency === "USD") acc[setor].USD += m; else acc[setor].BRL += m;
    });
    return Object.values(acc).sort((a, b) => (b.BRL + b.USD) - (a.BRL + a.USD));
  }, [subs]);
  const hasUSD = subsData.some((d) => d.USD > 0);

  const renovacoes = useMemo(() => (subs ?? [])
    .filter((s) => s.status === "ativa" && s.proximo_vencimento && (diasAte(s.proximo_vencimento, hoje) ?? 999) <= 60)
    .sort((a, b) => a.proximo_vencimento!.slice(0, 10).localeCompare(b.proximo_vencimento!.slice(0, 10)))
    .slice(0, 8), [subs, hoje]);

  return (
    <div className="space-y-6">
      {/* Filtros globais */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-border p-0.5" role="group" aria-label="Origem">
          {ORIGENS.map(([v, l]) => (
            <button key={v} onClick={() => setSource(v)} aria-pressed={source === v}
              className={`px-3 py-1.5 text-sm rounded-md transition-colors ${source === v ? "bg-carbo-green text-white" : "text-muted-foreground hover:text-foreground"}`}>{l}</button>
          ))}
        </div>
        <div className="inline-flex rounded-lg border border-border p-0.5" role="group" aria-label="Período">
          {PERIODOS.map(([v, l]) => (
            <button key={v} onClick={() => setPeriodo(v)} aria-pressed={periodoSel === v}
              className={`px-3 py-1.5 text-sm rounded-md transition-colors ${periodoSel === v ? "bg-carbo-green text-white" : "text-muted-foreground hover:text-foreground"}`}>{l}</button>
          ))}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Vencido (em aberto)" value={brl(totalVencido)} tone={totalVencido > 0 ? "text-destructive" : ""} erro={agingQ.error} tentar={agingQ.refetch} />
        <Kpi label="A vencer (30 dias)" value={brl(aVencer30)} erro={agingQ.error} tentar={agingQ.refetch} />
        <Kpi label="Pago no prazo" value={onTime?.pct_no_prazo != null ? pct(onTime.pct_no_prazo) : "—"} tone={(onTime?.pct_no_prazo ?? 100) < 80 ? "text-warning" : "text-success"} erro={onTimeQ.error} tentar={onTimeQ.refetch} />
        <Kpi label="3-way OK" value={threeWay?.pct_ok != null ? pct(threeWay.pct_ok) : "—"} erro={threeWayQ.error} tentar={threeWayQ.refetch} />
      </div>

      {/* Seção Caixa */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <CarboCard>
          <CarboCardHeader><CarboCardTitle>Aging — contas a pagar em aberto</CarboCardTitle></CarboCardHeader>
          <CarboCardContent>
            {agingQ.error ? <ErroDeLeitura erro={agingQ.error} tentar={agingQ.refetch} o="o aging" /> : agingData.every((d) => d.valor === 0) ? empty : (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={agingData} margin={{ left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} angle={-15} textAnchor="end" height={50} />
                  <YAxis tickFormatter={brlC} width={80} />
                  <Tooltip formatter={(v: number) => brl(v)} />
                  <Bar dataKey="valor" radius={[4, 4, 0, 0]}>
                    {agingData.map((d, i) => <Cell key={i} fill={d.color} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CarboCardContent>
        </CarboCard>

        <CarboCard>
          <CarboCardHeader><CarboCardTitle>Previsão de desembolso — próximas 8 semanas</CarboCardTitle></CarboCardHeader>
          <CarboCardContent>
            {forecastQ.error ? <ErroDeLeitura erro={forecastQ.error} tentar={forecastQ.refetch} o="a previsão" /> : forecastData.length === 0 ? empty : (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={forecastData} margin={{ left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="semana" tick={{ fontSize: 11 }} />
                  <YAxis tickFormatter={brlC} width={80} />
                  <Tooltip formatter={(v: number) => brl(v)} labelFormatter={(l) => `Semana de ${l}`} />
                  <Bar dataKey="valor" fill="hsl(207, 77%, 61%)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CarboCardContent>
        </CarboCard>
      </div>

      {/* Seção Pagamento + Spend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <CarboCard>
          <CarboCardHeader><CarboCardTitle>Contas a pagar por status</CarboCardTitle></CarboCardHeader>
          <CarboCardContent>
            {statusQ.error ? <ErroDeLeitura erro={statusQ.error} tentar={statusQ.refetch} o="o resumo por status" /> : statusData.length === 0 ? empty : (
              <ResponsiveContainer width="100%" height={300}>
                <PieChart>
                  <Pie data={statusData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={100} label={({ name, value }) => `${name}: ${brlC(value)}`}>
                    {statusData.map((d, i) => <Cell key={i} fill={d.color} />)}
                  </Pie>
                  <Legend />
                  <Tooltip formatter={(v: number) => brl(v)} />
                </PieChart>
              </ResponsiveContainer>
            )}
            {onTime && onTime.pagos > 0 && (
              <p className="text-[11px] text-muted-foreground mt-1">No período: {onTime.no_prazo} pagas no prazo · {onTime.atrasados} com atraso ({pct(onTime.pct_no_prazo)} em dia).</p>
            )}
          </CarboCardContent>
        </CarboCard>

        <CarboCard>
          <CarboCardHeader><CarboCardTitle>Evolução mensal do desembolso</CarboCardTitle></CarboCardHeader>
          <CarboCardContent>
            {monthlyQ.error ? <ErroDeLeitura erro={monthlyQ.error} tentar={monthlyQ.refetch} o="a evolução mensal" /> : monthlyData.length === 0 ? empty : (
              <ResponsiveContainer width="100%" height={300}>
                <AreaChart data={monthlyData} margin={{ left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
                  <YAxis tickFormatter={brlC} width={80} />
                  <Tooltip formatter={(v: number) => brl(v)} />
                  <Legend />
                  <Area type="monotone" dataKey="Pago" stackId="1" stroke="hsl(145, 55%, 51%)" fill="hsl(145, 55%, 51%)" fillOpacity={0.5} />
                  <Area type="monotone" dataKey="Em aberto" stackId="1" stroke="hsl(207, 77%, 61%)" fill="hsl(207, 77%, 61%)" fillOpacity={0.5} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CarboCardContent>
        </CarboCard>
      </div>

      {/* Curva ABC */}
      <CarboCard>
        <CarboCardHeader><CarboCardTitle>Concentração por fornecedor (curva ABC)</CarboCardTitle></CarboCardHeader>
        <CarboCardContent>
          {abcErro ? <ErroDeLeitura erro={abcErro} tentar={() => { void suppliersQ.refetch(); void statusQ.refetch(); }} o="a concentração por fornecedor" /> : abcData.length === 0 ? empty : (
            <ResponsiveContainer width="100%" height={320}>
              <ComposedChart data={abcData} margin={{ left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="nome" tick={{ fontSize: 11 }} interval={0} angle={-15} textAnchor="end" height={60} />
                <YAxis yAxisId="l" tickFormatter={brlC} width={80} />
                <YAxis yAxisId="r" orientation="right" tickFormatter={(v) => pct(v, 0)} domain={[0, 100]} />
                <Tooltip formatter={(v: number, n: string) => n === "% acumulado" ? pct(v) : brl(v)} />
                <Bar yAxisId="l" dataKey="valor" name="Gasto" fill="hsl(145, 55%, 51%)" radius={[4, 4, 0, 0]} />
                <Line yAxisId="r" type="monotone" dataKey="acumulado" name="% acumulado" stroke="hsl(45, 93%, 54%)" strokeWidth={2} dot />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </CarboCardContent>
      </CarboCard>

      {/* Seção Processo P2P */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <CarboCard>
          <CarboCardHeader><CarboCardTitle>Tempo de ciclo por etapa (dias, mediana)</CarboCardTitle></CarboCardHeader>
          <CarboCardContent>
            {cycleQ.error ? <ErroDeLeitura erro={cycleQ.error} tentar={cycleQ.refetch} o="o tempo de ciclo" /> : cycleData.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-12">Sem histórico do fluxo interno ainda</p>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={cycleData} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis type="number" tickFormatter={(v) => `${numero(v, 1)}d`} />
                  <YAxis type="category" dataKey="etapa" width={130} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => `${numero(v, 1)} dias`} />
                  <Bar dataKey="dias" fill="hsl(207, 77%, 61%)" radius={[0, 4, 4, 0]}>
                    <LabelList dataKey="dias" position="right" formatter={(v: number) => `${numero(v, 1)}d`} className="fill-foreground text-xs" />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
            {threeWay && threeWay.total > 0 && (
              <p className="text-[11px] text-muted-foreground mt-1">3-way match: {threeWay.ok}/{threeWay.total} NFs OK · {threeWay.divergentes} com divergência.</p>
            )}
          </CarboCardContent>
        </CarboCard>

        <CarboCard>
          <CarboCardHeader>
            <CarboCardTitle className="flex items-center gap-2">
              RCs paradas em aprovação
              {pendentes.length > 0 && <CarboBadge variant="warning" className="text-[10px]">{pendentes.length}</CarboBadge>}
            </CarboCardTitle>
          </CarboCardHeader>
          <CarboCardContent>
            {pendentesQ.error ? <ErroDeLeitura erro={pendentesQ.error} tentar={pendentesQ.refetch} o="as RCs" /> : pendentes.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-12">Nenhuma RC aguardando aprovação</p>
            ) : (
              <div className="space-y-2 max-h-[260px] overflow-y-auto">
                {pendentes.slice(0, 12).map((rc) => {
                  const dias = diasDesde(rc.submitted_at ?? rc.created_at);
                  return (
                    <div key={rc.id} className="flex items-center justify-between text-sm border-b border-border pb-1.5">
                      <div className="min-w-0">
                        <p className="font-mono truncate">{rc.rc_number}</p>
                        <p className="text-[11px] text-muted-foreground truncate">{rc.cost_center} · {brl(rc.estimated_value)}</p>
                      </div>
                      <CarboBadge variant={dias >= 3 ? "destructive" : "secondary"} className="text-[10px] shrink-0">{dias}d parada</CarboBadge>
                    </div>
                  );
                })}
              </div>
            )}
            {savings && savings.n > 0 && (
              <p className="text-[11px] text-muted-foreground mt-2 border-t border-border pt-2">
                Economia de cotação: <strong className="text-carbo-green">{brl(savings.economia)}</strong> (estimado {brlC(savings.total_estimado)} → cotado {brlC(savings.total_escolhido)}, {savings.n} RCs).
              </p>
            )}
          </CarboCardContent>
        </CarboCard>
      </div>

      {/* Seção Assinaturas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <CarboCard>
          <CarboCardHeader><CarboCardTitle>Assinaturas ativas — custo mensal por setor</CarboCardTitle></CarboCardHeader>
          <CarboCardContent>
            {subsQ.error ? <ErroDeLeitura erro={subsQ.error} tentar={subsQ.refetch} o="as assinaturas" /> : subsData.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-12">Nenhuma assinatura ativa</p>
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(220, subsData.length * 46)}>
                <BarChart data={subsData} layout="vertical" margin={{ left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis type="number" tickFormatter={brlC} />
                  <YAxis type="category" dataKey="setor" width={110} tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(v: number, n: string) => n === "USD/mês" ? usd(v) : brl(v)} />
                  <Legend />
                  <Bar dataKey="BRL" name="BRL/mês" fill="hsl(145, 55%, 51%)" radius={[0, 4, 4, 0]} />
                  {hasUSD && <Bar dataKey="USD" name="USD/mês" fill="hsl(207, 77%, 61%)" radius={[0, 4, 4, 0]} />}
                </BarChart>
              </ResponsiveContainer>
            )}
          </CarboCardContent>
        </CarboCard>

        <CarboCard>
          <CarboCardHeader><CarboCardTitle>Próximas renovações (60 dias)</CarboCardTitle></CarboCardHeader>
          <CarboCardContent>
            {subsQ.error ? <ErroDeLeitura erro={subsQ.error} tentar={subsQ.refetch} o="as assinaturas" /> : renovacoes.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-12">Nada renovando nos próximos 60 dias</p>
            ) : (
              <div className="space-y-2 max-h-[300px] overflow-y-auto">
                {renovacoes.map((s) => {
                  const dias = diasAte(s.proximo_vencimento!, hoje) ?? 0;
                  const money = s.currency === "USD" ? usd : brl;
                  return (
                    <div key={s.id} className="flex items-center justify-between text-sm border-b border-border pb-1.5">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{s.nome}</p>
                        <p className="text-[11px] text-muted-foreground truncate">{s.departamento || "—"} · {money(Number(s.valor))} · {s.cobranca === "manual" ? "manual" : "automática"}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs">{diaMes(s.proximo_vencimento!)}</p>
                        <CarboBadge variant={dias <= 7 && s.cobranca === "manual" ? "destructive" : "secondary"} className="text-[10px]">{dias <= 0 ? "hoje/venc." : `${dias}d`}</CarboBadge>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CarboCardContent>
        </CarboCard>
      </div>
    </div>
  );
}
