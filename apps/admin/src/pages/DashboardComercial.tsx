import { useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useParamUrl, ErroDeLeitura, brlCompacto, numeroCompacto, numero, pct as pctFmt, mesCurto } from "@carbo/shell";
import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LabelList,
} from "recharts";
import {
  TrendingUp, ShoppingCart, DollarSign, Trophy, Repeat2, BarChart3,
  ArrowUpRight, ArrowDownRight, Minus, Loader2, Pencil, AlertTriangle, Globe, Wrench, Package,
  Droplets,
} from "lucide-react";
import { useServicosNfse } from "@/hooks/useServicosNfse";
import { useUnidadesVendidas } from "@/hooks/useUnidadesVendidas";
import { useConsumoEstabilizador } from "@/hooks/useConsumoEstabilizador";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDashComercial } from "@/hooks/useDashComercial";
import { useComercialCanais, type CanalKey } from "@/hooks/useComercialCanais";
import { useCanalMetas } from "@/hooks/useCanalMetas";
import { ComercialFilterBar } from "@/components/comercial/ComercialFilterBar";
import { useFiltrosComerciaisUrl, queryDoRecorte } from "@/hooks/useFiltrosComerciaisUrl";
import { ComercialTabs } from "@/components/comercial/ComercialTabs";
import { CanalMetasDialog } from "@/components/comercial/CanalMetasDialog";
import { VendasDoSetor } from "@/components/comercial/VendasDoSetor";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

// ── Helpers ───────────────────────────────────────────────────────────────────
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
// Quantidade inteira com separador de milhar — contagem, nunca dinheiro.
const fmtNum = (v: number) => Math.round(v).toLocaleString("pt-BR");
const fmtK = (v: number) => (Math.abs(v) >= 1000 ? brlCompacto(v) : brl(v));
const kAxis = (v: number) => semQuebra(numeroCompacto(v));
// Rótulo de gráfico: o Recharts quebra linha no espaço ("6,5" / "mil"), o NBSP segura.
const semQuebra = (s: string) => s.replace(/ /g, "\u00a0");
const mesLbl = (y: number, m: number) => format(new Date(y, m - 1, 1), "MMM/yy", { locale: ptBR });
// Paleta da barra empilhada de insumo. Fixa e na ORDEM da lista: a cor de
// cada produto é a mesma na legenda, na barra e na linha da tabela abaixo —
// cor que muda entre dois lugares da mesma seção é pior que cor nenhuma.
const CORES_INSUMO = ["#22d3ee", "#38bdf8", "#34d399", "#a78bfa", "#fbbf24", "#f472b6", "#94a3b8"];

const boxStyle = { background: "#1a2234", border: "1px solid rgba(255,255,255,0.14)", boxShadow: "0 8px 28px rgba(0,0,0,0.45)", borderRadius: 10, padding: "8px 14px", fontSize: 12 } as const;
const titleStyle = { color: "#fff", fontWeight: 700, marginBottom: 6, fontSize: 13 } as const;

function DarkTip({ active, payload, label, fmt, unit }: any) {
  if (!active || !payload?.length) return null;
  // ⚠️ O `content` próprio recebe TODA série, inclusive a marcada
  // `tooltipType="none"` (a linha que repete a barra): sem este filtro o
  // número saía duas vezes, uma delas na cor translúcida do preenchimento.
  const itens = payload.filter((p: any) => p.type !== "none");
  return (
    <div style={boxStyle}>
      <p style={titleStyle}>{label}</p>
      {itens.map((p: any, i: number) => (
        <p key={i} style={{ color: p.stroke && p.stroke !== "none" ? p.stroke : p.color }}>
          {p.name}: {fmt ? fmt(Number(p.value)) : `${numero(Number(p.value))}${unit ?? ""}`}
        </p>
      ))}
    </div>
  );
}

/** Tooltip do consumo mensal: cada produto e, no fim, o TOTAL do mês.
 *  ⚠️ O total vai explícito. Numa barra empilhada ele é a altura, e somar
 *  cinco parcelas de cabeça para saber quanto o mês consumiu é justamente o
 *  trabalho que o gráfico deveria poupar. */
function TipLitros({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((s: number, p: any) => s + (Number(p.value) || 0), 0);
  return (
    <div style={boxStyle}>
      <p style={titleStyle}>{label}</p>
      {payload.filter((p: any) => Number(p.value) > 0).map((p: any, i: number) => (
        <p key={i} style={{ color: p.color }}>{p.name}: {fmtL(Number(p.value))}</p>
      ))}
      <p style={{ color: "hsl(var(--foreground))", fontWeight: 700, marginTop: 4 }}>Total: {fmtL(total)}</p>
    </div>
  );
}

function RestrictedNotice() {
  return (
    <div className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-6 flex flex-col items-center gap-2 text-center">
      <AlertTriangle className="h-8 w-8 text-amber-500/70" />
      <p className="text-sm font-medium">Área restrita a gestores.</p>
    </div>
  );
}

// ── KPI card ──────────────────────────────────────────────────────────────────
/**
 * O frete das notas, À PARTE, abaixo do número grande.
 *
 * ⚠️ Desde 30/11/2026 o número grande é a VENDA, sem frete (decisão do dono do
 * processo): é o que as telas do e-commerce somam, e com o frete dentro o
 * on-line de nov/26 dava R$ 383 mil aqui contra R$ 347 mil lá. O frete que o
 * cliente pagou continua visível, mas fora da soma. `venda`/`barra` ficaram na
 * assinatura para as chamadas não mudarem.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function QuebraVendaFrete({ venda, frete, barra }: { venda: number; frete: number; barra: string }) {
  if (frete <= 0) return null;
  return (
    <p
      className="mt-1 text-[11px] text-board-muted"
      title={frete.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
    >
      + frete {fmtK(frete)}
    </p>
  );
}

function KpiCard({ title, value, sub, Icon, accent, iconBg, quebra }: {
  title: string; value: string; sub?: string; Icon: React.ElementType; accent: string; iconBg: string;
  /** Barra venda/frete, entre o número e o subtítulo. */
  quebra?: React.ReactNode;
}) {
  const len = value.length;
  // No celular os cards vão DOIS por linha: o número desce um degrau até `sm`.
  const valSize = len <= 6 ? "text-2xl sm:text-3xl" : len <= 10 ? "text-xl sm:text-2xl" : len <= 16 ? "text-lg sm:text-xl" : "text-sm sm:text-base";
  return (
    <div className={`relative overflow-hidden rounded-xl bg-board-surface p-3 sm:p-4 border-l-4 ${accent} kpi-glow transition-all hover:-translate-y-0.5`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-board-muted truncate">{title}</p>
          <p className={`mt-1.5 font-bold text-board-text leading-tight break-words ${valSize}`}>{value}</p>
          {quebra}
          {sub && <p className="mt-1 text-xs text-board-muted leading-snug line-clamp-3 sm:line-clamp-2" title={sub}>{sub}</p>}
        </div>
        <div className={`flex h-7 w-7 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg ${iconBg}`}><Icon className="h-4 w-4 sm:h-4.5 sm:w-4.5" /></div>
      </div>
    </div>
  );
}

// ── Growth group ──────────────────────────────────────────────────────────────
function PctBadge({ pct }: { pct: number | null }) {
  if (pct == null) return <span className="flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-bold bg-muted text-board-muted shrink-0"><Minus className="h-3 w-3" /> s/d</span>;
  const up = pct >= 0;
  return (
    <span className={`flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-bold shrink-0 ${up ? "bg-green-500/10 text-green-500" : "bg-red-400/10 text-red-400"}`}>
      {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}{pctFmt(Math.abs(pct))}
    </span>
  );
}
function GrowthSub({ label, pct, value, refLine }: { label: string; pct: number | null; value: string; refLine: string }) {
  const tone = pct == null ? "text-board-text" : pct >= 0 ? "text-green-500" : "text-red-400";
  return (
    <div className="p-3 sm:p-4 space-y-2 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="text-[10px] font-semibold text-board-muted uppercase tracking-wider">{label}</p>
        <PctBadge pct={pct} />
      </div>
      <p className={`text-xl font-bold tabular-nums leading-none ${tone}`}>{value}</p>
      <p className="text-[11px] text-board-muted">{refLine}</p>
    </div>
  );
}

// ⚠️ `descarbonizacao` NÃO vem de `segmento` — não existe pedido com esse
// canal em `carboze_orders`. Ele sai da NFS-e, e o card o busca em `servicos`.
// Criar o valor na coluna `segmento` seria inventar pedido de serviço no Bling.
// Participação sobre a MESMA base do número grande do card. Base diferente
// engana calado, e por isso o rótulo dela vai escrito na tela ("dos packs" /
// "dos itens"), não só aqui.
const pctDe = (v: number, total: number) => (total > 0 ? pctFmt((v / total) * 100) : "—");
// Volume: litro com uma casa até 1.000 L, inteiro daí para cima — ninguém lê
// "12.345,7 L", e a casa decimal só importa nos números pequenos.
const fmtL = (v: number) =>
  v >= 1000 ? `${Math.round(v).toLocaleString("pt-BR")} L` : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L`;

/** Card de produto — o mesmo formato da tela de Vendas Online. */
function UnidadeCard({ nome, codigo, mapeado, numero, rotulo, detalhe, aviso }: {
  nome: string; codigo: string | null; mapeado: boolean;
  numero: number; rotulo: string; detalhe: string; aviso: string | null;
}) {
  // Sem mapeamento o multiplicador é desconhecido e o número é um PISO. O card
  // diz isso na cara — somá-lo aos outros apagaria a pista de que falta cadastro.
  const cor = mapeado ? "#a78bfa" : "#f59e0b";
  return (
    <div className="rounded-xl border border-border bg-board-surface/60 p-3 flex flex-col gap-1 transition-all hover:-translate-y-0.5"
         style={{ borderLeftColor: cor, borderLeftWidth: 3 }}
         title={`${nome}${codigo ? ` · ${codigo}` : ""}\n${numero.toLocaleString("pt-BR")} ${rotulo}\n${detalhe}`}>
      <div className="flex items-start justify-between gap-1.5">
        <p className="text-[11px] font-medium text-board-muted leading-tight line-clamp-2">{nome}</p>
        <div className="p-1 rounded-lg shrink-0" style={{ background: cor + "20", color: cor }}>
          <Package className="h-4 w-4" />
        </div>
      </div>
      <p className="text-lg font-bold leading-none text-board-text tabular-nums">
        {numero.toLocaleString("pt-BR")}
        <span className="text-[11px] font-medium text-board-muted ml-1">{rotulo}</span>
      </p>
      <p className="text-[11px] text-board-muted leading-snug">
        {detalhe}
        {aviso && <span className="text-amber-500"> · {aviso}</span>}
      </p>
    </div>
  );
}

const CANAL_CARDS: { key: CanalKey | "naoClassificado" | "descarbonizacao" | "outrosServicos"; label: string; accent: string; bar: string; text: string }[] = [
  { key: "consumo", label: "Consumo (B2B)", accent: "border-l-blue-500", bar: "bg-blue-500", text: "text-blue-400" },
  { key: "revenda", label: "Revenda (PDV)", accent: "border-l-amber-400", bar: "bg-amber-400", text: "text-amber-500" },
  { key: "online", label: "On-line", accent: "border-l-green-500", bar: "bg-green-500", text: "text-green-500" },
  // ⚠️ O RÓTULO é "CarboVAPT" e a CHAVE continua `descarbonizacao` — o dado é a
  // NFS-e de descarbonização (código 140101), e renomear a chave quebraria o
  // `useServicosNfse` e a série mensal sem erro de compilação. Mesma regra do
  // "Comercial Expansão", cuja chave continua `equipe` / `naoOnline`.
  { key: "descarbonizacao", label: "CarboVAPT", accent: "border-l-cyan-500", bar: "bg-cyan-500", text: "text-cyan-500" },
  // Notas de serviço que NÃO são descarbonização (ex.: 170101, comissão). Entram
  // no faturamento total, então precisam de linha própria para os percentuais
  // fecharem — e só aparecem quando existem.
  { key: "outrosServicos", label: "Outros serviços", accent: "border-l-teal-300", bar: "bg-teal-300", text: "text-teal-500" },
  { key: "naoClassificado", label: "Não classificado", accent: "border-l-slate-400", bar: "bg-slate-400", text: "text-board-muted" },
];
const META_CARDS: { key: CanalKey; title: string; color: string }[] = [
  { key: "consumo", title: "Consumo (B2B)", color: "#3b82f6" },
  { key: "revenda", title: "Revenda (PDV)", color: "#f59e0b" },
  { key: "online", title: "On-line", color: "#22c55e" },
];
// ═══════════════════════════════════════════════════════════════════════════
// SETOR (`?setor=`): "Tudo" é a tela inteira; cada setor mostra só o que é
// dele, e é onde entra o que só serve a um setor.
// ⚠️ O Canal do topo passa a caber no setor: no On-line e no CarboVAPT ele não
// existe, na Comercial Expansão só os canais dela. Um `canal` que não cabe é
// lido como "todos" — senão `?setor=carbovapt&canal=consumo` escondia o serviço.
// ═══════════════════════════════════════════════════════════════════════════
type Setor = "tudo" | "expansao" | "online" | "carbovapt";
const SETORES: { k: Setor; rotulo: string; cor: string }[] = [
  { k: "tudo",      rotulo: "Tudo",               cor: "bg-amber-400" },
  { k: "expansao",  rotulo: "Comercial Expansão", cor: "bg-green-500" },
  { k: "online",    rotulo: "On-line",            cor: "bg-blue-500" },
  { k: "carbovapt", rotulo: "CarboVAPT",          cor: "bg-cyan-500" },
];
const CANAIS_DO_SETOR: Record<Setor, string[] | null | undefined> = {
  tudo: undefined, expansao: ["consumo", "revenda", "none"], online: null, carbovapt: null,
};
const canalCabe = (setor: Setor, canal: string) =>
  canal === "all" || setor === "tudo" || (CANAIS_DO_SETOR[setor] ?? []).includes(canal);
// Os cartões de "mês contra o anterior", na ordem dos gráficos.
const MOM_CARDS = [
  { k: "total",   rotulo: "Total",              borda: "border-amber-400/20", barra: "bg-amber-400", chip: "bg-amber-400/10 text-amber-500", un: "vendas"  },
  { k: "online",  rotulo: "On-line",            borda: "border-blue-500/20",  barra: "bg-blue-500",  chip: "bg-blue-500/10 text-blue-500",   un: "pedidos" },
  { k: "equipe",  rotulo: "Comercial Expansão", borda: "border-green-500/20", barra: "bg-green-500", chip: "bg-green-500/10 text-green-600", un: "pedidos" },
  { k: "descarb", rotulo: "CarboVAPT",          borda: "border-cyan-500/20",  barra: "bg-cyan-500",  chip: "bg-cyan-500/10 text-cyan-500",   un: "notas"   },
] as const;
// O cartão de crescimento (`mom`) de cada setor.
const MOM_DO_SETOR: Record<Exclude<Setor, "tudo">, "online" | "equipe" | "descarb"> = {
  expansao: "equipe", online: "online", carbovapt: "descarb",
};
// Os canais da lista "Vendas por Canal" na Comercial Expansão (o não
// classificado entra quando existe: ele também é venda que não é on-line).
const CANAIS_EXPANSAO = ["consumo", "revenda", "naoClassificado"] as const;
const lerSetor = (v: string | null): Setor =>
  v === "expansao" || v === "online" || v === "carbovapt" ? v : "tudo";

const MODO_LABEL: Record<string, string> = {
  acum: "Total acumulado (tamanho da base)", ativos: "Ativos no mês (compraram no mês)", novos: "Novos no mês (1ª compra)",
};

// ═══════════════════════════════════════════════════════════════════════════
// Um gráfico de série mensal. Existe porque as três seções (faturado, vendas,
// ticket) passaram a ter QUATRO recortes cada — doze gráficos escritos à mão
// seriam doze lugares para divergir em cor, eixo e formatação.
// ═══════════════════════════════════════════════════════════════════════════
function SerieMensal({
  titulo, acumulado, cor, dados, campo, moeda = true,
}: {
  titulo: string; acumulado: string; cor: string;
  dados: Array<Record<string, unknown>>; campo: string; moeda?: boolean;
}) {
  // No celular (390px) os 12 meses com `interval={0}` se atropelavam no eixo:
  // o rótulo vai inclinado e menor, e o valor sobre a barra encolhe — continua
  // mostrando TODOS os meses (ver o comentário do XAxis), só cabe.
  const mobile = useIsMobile();
  return (
    <div className="rounded-lg border border-border bg-board-surface/40 p-3 sm:p-4">
      <div className="flex items-center justify-between mb-3">
        <div>
          <p className="text-[10px] font-bold text-board-muted uppercase tracking-widest">{titulo}</p>
          <p className="text-xl font-bold leading-none tabular-nums mt-0.5" style={{ color: cor }}>{acumulado}</p>
        </div>
      </div>
      {/* ⚠️ A altura é FIXA e generosa de propósito. Com quatro gráficos numa
          linha os rótulos de valor se sobrepunham e o eixo pulava meses — um
          gráfico que esconde o próprio número não serve para nada. Por isso a
          grade é de DUAS colunas (ver abaixo) e a altura sobe junto: o espaço
          vertical é o que dá ar aos rótulos em cima das barras. */}
      <ResponsiveContainer width="100%" height={260}>
        <ComposedChart data={dados} margin={{ top: 26, right: mobile ? 4 : 10, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          {/* `interval={0}` obriga a mostrar TODOS os meses: deixar o Recharts
              decidir faz ele pular rótulo quando aperta, e mês faltando num
              eixo se lê como mês sem venda. */}
          <XAxis dataKey="mes" tick={{ fontSize: mobile ? 9 : 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false}
                 dy={4} interval={0} angle={mobile ? -45 : 0} textAnchor={mobile ? "end" : "middle"} height={mobile ? 40 : 30} />
          <YAxis allowDecimals={false} tick={{ fontSize: mobile ? 10 : 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false}
                 width={moeda ? (mobile ? 40 : 48) : 28} tickFormatter={moeda ? kAxis : undefined} />
          <Tooltip cursor={{ fill: "rgba(148,163,184,0.08)" }}
                   content={moeda ? <DarkTip fmt={brl} /> : <DarkTip unit=" vendas" />} />
          <Bar dataKey={campo} name={titulo} fill={`${cor}30`} stroke={cor} strokeWidth={1.4}
               radius={[4, 4, 0, 0]} maxBarSize={56} isAnimationActive={false}>
            <LabelList dataKey={campo} position="top"
                       formatter={(v: any) => (moeda ? semQuebra(numeroCompacto(Number(v))) : numero(Number(v)))}
                       style={{ fontSize: mobile ? 8 : 11, fill: cor, fontWeight: 700 }} />
          </Bar>
          {/* ⚠️ `tooltipType="none"`: a linha e a barra são o MESMO dataKey, e
              sem isto o tooltip mostrava o valor DUAS vezes, uma embaixo da
              outra — parecia que havia duas séries diferentes com o mesmo
              número. A linha é enfeite de leitura, não uma segunda medida. */}
          <Line type="monotoneX" dataKey={campo} name={titulo} tooltipType="none" stroke={cor} strokeWidth={2.2}
                dot={{ r: 2.5, fill: cor, stroke: "#fff", strokeWidth: 1.5 }} activeDot={{ r: 4.5 }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function DashboardComercial() {
  const { canAdmin } = useAuth();
  // ⚠️ Filtros e modo de clientes na URL (`?de=&ate=&vendedor=&canal=&clientes=`):
  // F5 e link compartilhado mantêm o recorte, e o Voltar desfaz a troca. As
  // chaves são as MESMAS dos Dados Comerciais (`useFiltrosComerciaisUrl`), então
  // o seletor Gráficos ↔ Dados e o "Ver pedidos →" levam o recorte junto.
  const [filtrosUrl, setFilters] = useFiltrosComerciaisUrl();
  const [params, setParams] = useSearchParams();
  const setor = lerSetor(params.get("setor"));
  const ve = (...s: Setor[]) => setor === "tudo" || s.includes(setor);
  const filters = canalCabe(setor, filtrosUrl.segmento) ? filtrosUrl : { ...filtrosUrl, segmento: "all" };
  // UMA escrita: troca o setor e tira o canal que deixou de caber.
  const trocarSetor = (novo: Setor) => {
    const p = new URLSearchParams(window.location.search);
    if (novo === "tudo") p.delete("setor"); else p.set("setor", novo);
    if (!canalCabe(novo, p.get("canal") ?? "all")) p.delete("canal");
    setParams(p);
  };
  const { search } = useLocation();
  const verPedidos = `/dados-comerciais/pedidos${queryDoRecorte(search)}`;
  const [modoUrl, setModoUrl] = useParamUrl("clientes", "acum");
  const modoClientes: "acum" | "ativos" | "novos" =
    modoUrl === "ativos" || modoUrl === "novos" ? modoUrl : "acum";
  const setModoClientes = (v: "acum" | "ativos" | "novos") => setModoUrl(v);
  const [metasOpen, setMetasOpen] = useState(false);

  const vendedorId = filters.vendedor === "all" ? null : filters.vendedor;
  const { data, isLoading, error } = useDashComercial(vendedorId, 12, { from: filters.from, to: filters.to, segmento: filters.segmento });
  // ⚠️ Receita de SERVIÇO vem de OUTRA base (NFS-e Nacional), porque serviço não
  // gera NF-e e por isso NUNCA entrou em `carbo_vendas_metrica`. Medido em
  // 24/09: zero pedidos com item de serviço contando no Bling — ou seja, somar
  // as duas NÃO duplica nada. A conferência veio primeiro porque um total
  // inflado é plausível e ninguém desconfia de número que só cresce.
  const { data: servicosBrutos, error: erroServicos, refetch: refetchServicos } = useServicosNfse({ from: filters.from, to: filters.to });
  // ⚠️ A NFS-e não tem vendedor nem canal. Com Vendedor ou Canal escolhido no
  // topo, somar o CarboVAPT da empresa inteira ao recorte inflava o total, o
  // ticket e a "maior venda" de quem foi filtrado. Fora do filtro, o serviço
  // sai de TODA a tela, e o cartão diz por quê.
  const servicoForaDoFiltro = vendedorId ? "vendedor" : filters.segmento !== "all" ? "canal" : null;
  const servicos = servicoForaDoFiltro ? undefined : servicosBrutos;
  const anoRef = filters.to ? Number(filters.to.slice(0, 4)) : new Date().getFullYear();
  const { data: canais, error: erroCanais, refetch: refetchCanais } = useComercialCanais({ vendedorId, from: filters.from, to: filters.to, segmento: filters.segmento, ano: anoRef });
  const year = canais?.year ?? anoRef;
  const { data: canalMetas, error: erroMetas, refetch: refetchMetas } = useCanalMetas(year);
  // Unidades vendidas por produto — o mesmo recorte de período do resto da tela.
  const { data: unidades, error: erroUnidades } = useUnidadesVendidas({ from: filters.from, to: filters.to });
  // ⚠️ SEM filtro, de propósito — e a tela escreve isso. A pergunta do
  // estabilizador é de produção ("quanto líquido esta operação já consumiu"),
  // não de recorte comercial; amarrá-la ao filtro do topo faria o número do
  // insumo mudar ao escolher um vendedor.
  const estabilizador = useConsumoEstabilizador();
  // Mesma régua de largura dos gráficos de venda: no celular o eixo com um
  // rótulo por mês se atropela, então ele inclina e encolhe.
  const mobile = useIsMobile();
  // Série do gráfico: uma linha por mês, uma coluna por produto-base.
  // ⚠️ Mês SEM consumo precisa existir com zero — o Recharts desenha só o que
  // recebe, e um buraco no eixo se lê como "não houve venda" quando na
  // verdade foi o mês que sumiu da lista.
  const serieEstabilizador = useMemo(() => {
    const meses = estabilizador.meses;
    if (meses.length === 0) return [];
    const chaves = estabilizador.linhas.map((l) => l.baseId);
    const porMes = new Map(meses.map((m) => [m.mes, m]));
    const [y0, m0] = meses[0].mes.split("-").map(Number);
    const [y1, m1] = meses[meses.length - 1].mes.split("-").map(Number);
    const saida: Record<string, string | number>[] = [];
    for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1); m === 12 ? (m = 1, y++) : m++) {
      const chave = `${y}-${String(m).padStart(2, "0")}`;
      const dados = porMes.get(chave);
      const linha: Record<string, string | number> = { mes: chave, label: mesLbl(y, m) };
      for (const k of chaves) linha[k] = Math.round((dados?.porProduto[k] ?? 0) * 10) / 10;
      saida.push(linha);
    }
    return saida;
  }, [estabilizador.meses, estabilizador.linhas]);

  const canalSeries = useMemo(() => {
    const real = canais?.realByCanal;
    if (!real) return null;
    const metas = canalMetas ?? { consumo: {}, revenda: {}, online: {} };
    const build = (canal: CanalKey) =>
      Array.from({ length: 12 }, (_, i) => {
        const mes = i + 1;
        const stored = (metas as any)[canal]?.[mes];
        // ⚠️ Sem meta cadastrada, NÃO há meta. Antes a tela desenhava 115% do
        // mês anterior para o Consumo — um número inventado com cara de dado.
        const meta: number | null = stored != null ? Number(stored) : null;
        return { mes: mesLbl(year, mes), real: real[canal][mes], meta };
      });
    return { consumo: build("consumo"), revenda: build("revenda"), online: build("online") };
  }, [canais, canalMetas, year]);

  // ⚠️ A descarbonização entra por `mesIso` (YYYY-MM), nunca pelo rótulo
  // "set/26". E mês do Bling sem nota de serviço vira ZERO, não `undefined`:
  // buraco na linha se lê como "não sei", e aqui a resposta é "nenhum cliente".
  const clientesChart = useMemo(
    () => {
      const porIso = new Map((servicos?.clientesPorMes ?? []).map((m) => [m.mes, m] as const));
      return (canais?.clientes ?? []).map((r: any) => {
        const sv = porIso.get(r.mesIso);
        return {
          mes: r.mes,
          b2b: r[`consumo_${modoClientes}`],
          pdv: r[`revenda_${modoClientes}`],
          online: r[`online_${modoClientes}`],
          descarb: sv ? sv[modoClientes === "acum" ? "acum" : modoClientes] : 0,
        };
      });
    },
    [canais, modoClientes, servicos?.clientesPorMes],
  );
  const pdvDelta = useMemo(() => {
    const n = clientesChart.length;
    if (n < 2) return null;
    const cur = Number(clientesChart[n - 1].pdv ?? 0), prev = Number(clientesChart[n - 2].pdv ?? 0);
    if (prev <= 0) return null;
    return { pct: ((cur - prev) / prev) * 100, cur, prev, curLabel: clientesChart[n - 1].mes, prevLabel: clientesChart[n - 2].mes };
  }, [clientesChart]);

  if (!canAdmin) return <main className="mx-auto max-w-6xl px-4 sm:px-6 py-8"><RestrictedNotice /></main>;

  // ⚠️ `data.growth` deixou de ser lido aqui: o crescimento mês a mês passou a
  // ser calculado por ORIGEM, em `mom`, sobre a série que já soma o serviço.
  // O hook continua devolvendo `growth` — outras telas o usam.
  const k = data?.kpis, monthly = data?.monthly ?? [], seg = canais?.segmentacao;

  // ⚠️ Recorrência juntando as duas bases pelo DOCUMENTO, nunca pelo nome.
  // Casar por nome misturaria empresas diferentes e separaria a mesma — é a
  // lição já paga no cadastro de PDV ("Postos RCM (Afogados)" e "Posto RF
  // Afogados" são a MESMA loja; nomes parecidos costumam ser filiais
  // distintas). Cliente sem documento fica na própria chave e nunca se funde
  // com outro por acaso.
  // ⚠️ NÃO é `useMemo`, e isso não é preguiça: este cálculo fica DEPOIS do
  // `if (!canAdmin) return`, e hook depois de retorno antecipado muda a
  // contagem de hooks entre renders — React #310, tela branca. Foi o que
  // aconteceu ao introduzir este card. O custo de recalcular é percorrer dois
  // mapas de ~1.500 entradas, irrelevante por render.
  const topGeral = (() => {
    const soma = new Map<string, { nome: string; qtd: number }>();
    for (const mapa of [data?.porCliente, servicos?.porCliente]) {
      if (!mapa) continue;
      for (const [chave, v] of mapa) {
        const atual = soma.get(chave) ?? { nome: v.nome, qtd: 0 };
        atual.qtd += v.qtd;
        soma.set(chave, atual);
      }
    }
    let melhor = { nome: "—", qtd: 0 };
    for (const v of soma.values()) if (v.qtd > melhor.qtd) melhor = v;
    return melhor;
  })();

  // Total dividido pelo total — ver a nota no card.
  const ticketGeral = (() => {
    const valor = (data?.totalBRL ?? 0) + (servicos?.total ?? 0);
    const qtd = (data?.totalVendas ?? 0) + (servicos?.notas ?? 0);
    return qtd > 0 ? valor / qtd : 0;
  })();
  // Ticket do CarboVAPT = descarbonização ÷ notas de descarbonização (a régua
  // do cartão do topo). O `ticketMedio` do hook mistura as notas de comissão.
  const ticketDescarb = (servicos?.notasDescarbonizacao ?? 0) > 0
    ? (servicos?.descarbonizacao ?? 0) / (servicos?.notasDescarbonizacao ?? 1) : 0;
  // ⚠️ A junção é pelo `mesIso` (YYYY-MM), nunca pelo rótulo "set/26". Casar
  // por rótulo é frágil de um jeito silencioso: bastaria alguém mudar a
  // abreviação para os dois lados deixarem de se encontrar, e o gráfico
  // mostraria a descarbonização ZERADA, sem erro nenhum.
  // ⚠️ IIFE, não `useMemo` — pela MESMA razão do `topGeral` logo acima: isto
  // fica depois do `if (!canAdmin) return`, e hook depois de retorno antecipado
  // muda a contagem entre renders (React #310, tela branca). Nem o `tsc` nem o
  // `npm run build` pegam isso; quem pega é abrir a tela com outro perfil.
  const serie = (() => {
    const porIso = new Map(
      (servicos?.porMes ?? []).map((m) => [m.mes, m] as const),
    );
    return monthly.map((m) => {
      const sv = porIso.get(m.mesIso);
      const descFat = sv?.descarbonizacao ?? 0;
      // ⚠️ Só as notas de DESCARBONIZAÇÃO. Contar todas (com as de comissão)
      // dividia o faturamento de uma coisa pela quantidade de outra no ticket.
      const descQtd = sv?.notasDescarbonizacao ?? 0;
      const outrasQtd = (sv?.notas ?? 0) - descQtd;
      const totalFat = m.faturado + descFat + (sv?.outros ?? 0);
      const totalQtd = m.pedidos + descQtd + outrasQtd;
      return {
        mes: m.mes,
        // Total
        totalFat, totalQtd,
        totalTicket: totalQtd > 0 ? totalFat / totalQtd : 0,
        // On-line
        onFat: m.faturadoOnline, onQtd: m.pedidosOnline,
        onTicket: m.pedidosOnline > 0 ? m.faturadoOnline / m.pedidosOnline : 0,
        // Equipe / balcão
        eqFat: m.faturadoEquipe, eqQtd: m.pedidosEquipe,
        eqTicket: m.pedidosEquipe > 0 ? m.faturadoEquipe / m.pedidosEquipe : 0,
        // Descarbonização
        dsFat: descFat, dsQtd: descQtd,
        dsTicket: descQtd > 0 ? descFat / descQtd : 0,
      };
    });
  })();

  // O que o cabeçalho da Evolução e do Ticket diz, no setor escolhido.
  const resumoSetor = setor === "online"
    ? { qtd: data?.qtdOnline ?? 0, un: "pedidos", valor: data?.totalOnline ?? 0, ticket: data?.ticketOnline ?? 0 }
    : setor === "expansao"
      ? { qtd: data?.qtdNaoOnline ?? 0, un: "pedidos", valor: data?.totalNaoOnline ?? 0, ticket: data?.ticketNaoOnline ?? 0 }
      : setor === "carbovapt"
        ? { qtd: servicos?.notasDescarbonizacao ?? 0, un: "notas", valor: servicos?.descarbonizacao ?? 0, ticket: ticketDescarb }
        : { qtd: (k?.totalVendas ?? 0) + (servicos?.notas ?? 0), un: "vendas",
            valor: (k?.totalBRL ?? 0) + (servicos?.total ?? 0), ticket: ticketGeral };

  // Crescimento mês a mês, por ORIGEM — o mês do FIM do período contra o
  // anterior, nos MESMOS DIAS.
  // ⚠️ Antes era o mês corrente (pela metade) contra o anterior fechado: no
  // dia 5 todo cartão mostrava −80%. Hoje, com o mês de referência ainda em
  // curso, os dois lados vão do dia 1 ao dia de hoje (ou ao `ate` do filtro).
  // E a comparação lê a base SEM o recorte de período — com "outubro" no
  // filtro o mês anterior ficava de fora e virava 0.
  // ⚠️ IIFE, não `useMemo`: fica depois do `if (!canAdmin) return` (React #310).
  const mom = (() => {
    if (!data) return null;
    const hoje = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
    const fim = filters.to && filters.to < hoje ? filters.to : hoje;
    const y = Number(fim.slice(0, 4)), m = Number(fim.slice(5, 7)), diaFim = Number(fim.slice(8, 10));
    const ultimoDia = (yy: number, mm: number) => new Date(yy, mm, 0).getDate();
    const fechado = diaFim === ultimoDia(y, m);
    const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    const corte = fechado ? ultimoDia(py, pm) : Math.min(diaFim, ultimoDia(py, pm));
    const pre = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, "0")}-`;
    const curIni = `${pre(y, m)}01`, curFim = fim;
    const prevIni = `${pre(py, pm)}01`, prevFim = `${pre(py, pm)}${String(corte).padStart(2, "0")}`;
    const no = (d: string, a: string, b: string) => d >= a && d <= b;

    const somar = (a: string, b: string) => {
      const r = { onFat: 0, onQtd: 0, eqFat: 0, eqQtd: 0, dsFat: 0, dsQtd: 0, svFat: 0, svQtd: 0 };
      for (const p of data.diario) {
        if (!no(p.dia, a, b)) continue;
        if (p.online) { r.onFat += p.total; r.onQtd++; } else { r.eqFat += p.total; r.eqQtd++; }
      }
      for (const n of servicos?.diario ?? []) {
        if (!no(n.dia, a, b)) continue;
        r.svFat += n.valor; r.svQtd++;
        if (n.descarbonizacao) { r.dsFat += n.valor; r.dsQtd++; }
      }
      return r;
    };
    const cur = somar(curIni, curFim), prev = somar(prevIni, prevFim);
    const p = (a: number, b: number) => (b > 0 ? ((a - b) / b) * 100 : null);
    // ⚠️ O valor ANTERIOR viaja junto do percentual. Percentual sozinho engana
    // em base pequena — +300% sobre R$ 400 e +300% sobre R$ 400 mil têm a mesma
    // cara, e é a linha de referência que separa as duas.
    const par = (a: number, b: number, qa: number, qb: number) =>
      ({ valor: a, valorAnterior: b, pct: p(a, b), qtd: qa, qtdAnterior: qb, qtdPct: p(qa, qb) });
    const rot = (yy: number, mm: number) => mesLbl(yy, mm);
    const faixa = (d: number) => (fechado ? "" : ` (1–${d})`);
    return {
      curLabel: `${rot(y, m)}${faixa(diaFim)}`, prevLabel: `${rot(py, pm)}${faixa(corte)}`,
      online: par(cur.onFat, prev.onFat, cur.onQtd, prev.onQtd),
      equipe: par(cur.eqFat, prev.eqFat, cur.eqQtd, prev.eqQtd),
      descarb: par(cur.dsFat, prev.dsFat, cur.dsQtd, prev.dsQtd),
      total: par(cur.onFat + cur.eqFat + cur.svFat, prev.onFat + prev.eqFat + prev.svFat,
                 cur.onQtd + cur.eqQtd + cur.svQtd, prev.onQtd + prev.eqQtd + prev.svQtd),
    };
  })();

  // Crescimento Anual: o ANO INTEIRO (o do fim do período), produto + serviço,
  // sem o recorte de período. ⚠️ A meta NÃO muda: ela foi configurada contra o
  // faturamento de produto, e mexer nela aqui mudaria o alvo de quem a definiu
  // sem ninguém decidir isso.
  const annualGrowth = (() => {
    const servicoDoMes = new Map<number, number>();
    for (const n of servicos?.diario ?? []) {
      if (Number(n.dia.slice(0, 4)) !== (data?.ano ?? anoRef)) continue;
      const mes = Number(n.dia.slice(5, 7));
      servicoDoMes.set(mes, (servicoDoMes.get(mes) ?? 0) + n.valor);
    }
    return (data?.annualGrowth ?? []).map((pt, i) => {
      const real = (pt.real ?? 0) + (servicoDoMes.get(i + 1) ?? 0);
      return { ...pt, real: real > 0 ? real : null };
    });
  })();

  // ⚠️ Duas listas a partir da MESMA agregação. Um produto vendido nos dois
  // canais aparece nas duas, com o número de cada uma — é o que deixa comparar
  // "quanto saiu por fora" contra "quanto a equipe vendeu" sem somar unidades
  // diferentes.
  const unidadesOnline = (unidades?.produtos ?? [])
    .filter((p) => p.onPacks > 0)
    .sort((a, b) => b.onUnidades - a.onUnidades || b.onReceita - a.onReceita);
  const unidadesEquipe = (unidades?.produtos ?? [])
    .filter((p) => p.eqItens > 0)
    .sort((a, b) => b.eqItens - a.eqItens || b.eqReceita - a.eqReceita);

  // Sem filtro, o recorte é TODO o histórico — e dizer isso por escrito é o
  // que evita alguém ler um acumulado de um ano como se fosse do mês.
  const periodoLabel = (() => {
    const d = (s?: string) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString("pt-BR") : null);
    const de = d(filters.from), ate = d(filters.to);
    if (de && ate) return `${de} a ${ate}`;
    if (de) return `de ${de} até hoje`;
    if (ate) return `até ${ate}`;
    return "todo o histórico";
  })();

  const hasData = serie.some((m) => m.totalQtd > 0);

  // Um cartão de "mês contra o anterior". Em Tudo vêm os quatro numa linha; no
  // setor, o dele vai na MESMA linha dos cartões do setor.
  const cartaoMom = (c: (typeof MOM_CARDS)[number], extra = "") => {
    if (!mom) return null;
    const d = mom[c.k];
    return (
      <div key={c.k} className={`rounded-xl border overflow-hidden bg-board-surface ${c.borda} ${extra}`}>
        <div className={`h-1 w-full ${c.barra}`} />
        <div className="px-4 pt-3 pb-2 border-b border-border/50">
          <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${c.chip}`}>{c.rotulo}</span>
          <p className="text-[11px] text-board-muted mt-0.5 font-medium">{mom.curLabel} vs {mom.prevLabel}</p>
        </div>
        <div className="grid grid-cols-2 divide-x divide-border/50">
          <GrowthSub label="Faturamento" pct={d.pct} value={fmtK(d.valor)}
                     refLine={`${mom.prevLabel}: ${fmtK(d.valorAnterior)}`} />
          <GrowthSub label="Volume" pct={d.qtdPct} value={`${numero(d.qtd)} ${c.un}`}
                     refLine={`${mom.prevLabel}: ${numero(d.qtdAnterior)} ${c.un}`} />
        </div>
      </div>
    );
  };
  const momDoSetor = setor === "tudo" ? null
    : cartaoMom(MOM_CARDS.find((c) => c.k === MOM_DO_SETOR[setor])!, "col-span-2 lg:col-span-2");

  return (
    <main className="p-3 sm:p-4 lg:p-6 board-fade-in">
      <div className="space-y-3 max-w-[1600px] mx-auto">
        {/* Falha de consulta tem de aparecer. Sem isto, um erro no banco vira
            um dashboard zerado — indistinguível de "não vendemos nada". */}
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/[0.06] px-3 py-2.5 text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-destructive" />
            <div>
              <p className="font-semibold text-destructive">Não foi possível carregar os dados comerciais</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {(error as { message?: string })?.message ?? "Erro desconhecido"}
              </p>
            </div>
          </div>
        )}
        {erroServicos && <ErroDeLeitura compacto erro={erroServicos} tentar={refetchServicos} o="as notas de serviço (CarboVAPT)" />}
        {erroCanais && <ErroDeLeitura compacto erro={erroCanais} tentar={refetchCanais} o="os canais" />}
        {erroMetas && <ErroDeLeitura compacto erro={erroMetas} tentar={refetchMetas} o="as metas por canal" />}

        {/* 1. Header + filtros */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <CarboPageHeader icon={TrendingUp} title="Dashboard — Comercial" />
          <ComercialTabs />
        </div>

        {/* O setor e os filtros da TELA INTEIRA numa barra só. Quadro com
            filtro próprio (Vendas e Orçamentos) o mostra DENTRO dele. */}
        <div className="flex flex-col min-[1800px]:flex-row min-[1800px]:items-center min-[1800px]:justify-between gap-2 rounded-xl border border-border bg-board-surface p-2">
          <div className="-mx-2 px-2 overflow-x-auto min-[1800px]:mx-0 min-[1800px]:px-0">
            <div role="tablist" className="inline-flex gap-1">
              {SETORES.map((st) => (
                <button key={st.k} role="tab" aria-selected={setor === st.k} onClick={() => trocarSetor(st.k)}
                        className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                          setor === st.k ? "bg-primary text-primary-foreground" : "text-board-muted hover:bg-muted/50"}`}>
                  <span className={`h-2 w-2 rounded-full ${setor === st.k ? "bg-primary-foreground" : st.cor}`} /> {st.rotulo}
                </button>
              ))}
            </div>
          </div>
          <ComercialFilterBar filters={filters} onChange={setFilters} canais={CANAIS_DO_SETOR[setor]}
                              className="border-t border-border pt-2 px-1 min-[1800px]:border-0 min-[1800px]:pt-0 min-[1800px]:justify-end" />
        </div>

        {setor === "tudo" && (<>
        <div className="grid gap-2 sm:gap-3 grid-cols-2 lg:grid-cols-4">
          <KpiCard title="CarboZé on-line" value={fmtK(data?.totalOnline ?? 0)}
                   quebra={<QuebraVendaFrete venda={data?.vendaOnline ?? 0} frete={data?.freteOnline ?? 0} barra="bg-blue-500" />}
                   sub={`${numero(data?.qtdOnline ?? 0)} pedidos`}
                   Icon={Globe} accent="border-l-blue-500" iconBg="bg-blue-500/10 text-blue-500" />
          <KpiCard title="Comercial Expansão" value={fmtK(data?.totalNaoOnline ?? 0)}
                   quebra={<QuebraVendaFrete venda={data?.vendaNaoOnline ?? 0} frete={data?.freteNaoOnline ?? 0} barra="bg-green-500" />}
                   sub={`${numero(data?.qtdNaoOnline ?? 0)} pedidos`}
                   Icon={ShoppingCart} accent="border-l-green-500" iconBg="bg-green-500/10 text-green-600" />
          <KpiCard title="CarboVAPT" value={servicoForaDoFiltro || erroServicos ? "—" : fmtK(servicos?.descarbonizacao ?? 0)}
                   sub={servicoForaDoFiltro === "vendedor" ? "A NFS-e não tem vendedor"
                     : servicoForaDoFiltro === "canal" ? "Fora do canal escolhido"
                     : `${numero(servicos?.notasDescarbonizacao ?? 0)} notas de serviço${servicos?.outros ? ` · +${fmtK(servicos.outros)} em outros serviços` : ""}`}
                   Icon={Wrench} accent="border-l-cyan-500" iconBg="bg-cyan-500/10 text-cyan-500" />
          {/* ⚠️ CarboVAPT entra INTEIRO como venda: é serviço, não tem frete.
              Por isso só o produto contribui para a parcela de frete aqui. */}
          <KpiCard title="Faturamento total"
                   value={fmtK((data?.totalBRL ?? 0) + (servicos?.total ?? 0))}
                   quebra={<QuebraVendaFrete venda={(data?.vendaBRL ?? 0) + (servicos?.total ?? 0)} frete={data?.freteBRL ?? 0} barra="bg-amber-400" />}
                   sub={`${numero((data?.totalVendas ?? 0) + (servicos?.notas ?? 0))} vendas`}
                   Icon={DollarSign} accent="border-l-amber-400" iconBg="bg-amber-400/10 text-amber-500" />
        </div>

        {/* ⚠️ A série de serviço COMEÇA em jan/2026 e o Bling vai até out/25.
            Sem dizer isso, os meses anteriores com zero de descarbonização se
            leem como "o serviço começou em janeiro" — e é ausência de DADO no
            portal, não ausência de serviço. */}
        {servicos && servicos.primeiroMes && (
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            CarboVAPT: NFS-e disponível a partir de <strong className="text-foreground">{mesCurto(servicos.primeiroMes)}</strong> · {numero(servicos.notas)} nota(s) no período.
          </div>
        )}

        {/* 2b. KPIs */}
        <div className="grid gap-2 sm:gap-3 grid-cols-2 lg:grid-cols-4">
          {/* ⚠️ A unidade NÃO é a mesma nas duas bases: no Bling conta-se
              PEDIDO, na NFS-e conta-se NOTA de serviço. Somar só é honesto com
              a composição escrita embaixo — um "1551" sozinho esconderia que
              320 daquilo são documentos de outra natureza. */}
          <KpiCard title="Total de Vendas"
                   value={numero((k?.totalVendas ?? 0) + (servicos?.notas ?? 0))}
                   sub={`${numero(data?.qtdOnline ?? 0)} on-line · ${numero(data?.qtdNaoOnline ?? 0)} Comercial Expansão${servicoForaDoFiltro ? "" : ` · ${numero(servicos?.notas ?? 0)} serviço`}`}
                   Icon={ShoppingCart} accent="border-l-green-500" iconBg="bg-green-500/10 text-green-600" />
          {/* O card "R$ Vendido (produto)" saiu: on-line e equipe já estão nos
              cards de ORIGEM acima, e quem quiser o produto sozinho soma os
              dois. Um número a menos que repete outros dois. */}
          {/* ⚠️ "Maior venda" olha as DUAS bases. Antes via só a NF-e do Bling,
              então uma descarbonização maior que qualquer pedido de produto
              ficava invisível — e o card afirmava um recorde que não era o
              recorde. */}
          <KpiCard title="Maior Venda"
                   value={fmtK(Math.max(k?.maiorVenda ?? 0, servicos?.maiorNota ?? 0))}
                   sub={(servicos?.maiorNota ?? 0) > (k?.maiorVenda ?? 0)
                     ? `${servicos?.maiorNotaCliente ?? "—"} · CarboVAPT`
                     : `${k?.maiorCliente ?? "—"} · produto`}
                   Icon={Trophy} accent="border-l-amber-400" iconBg="bg-amber-400/10 text-amber-500" />
          <KpiCard title="Top Recorrência" value={topGeral.nome}
                   sub={`${topGeral.qtd} operação(ões)`}
                   Icon={Repeat2} accent="border-l-blue-400" iconBg="bg-blue-400/10 text-blue-500" />
          {/* ⚠️ O ticket GERAL não é a média das três médias — é o total
              dividido pelo total. Média de médias daria peso igual a um canal
              de 320 notas e a outro de 1.100 pedidos. */}
          {/* O ticket é sobre a VENDA (sem frete), como os totais acima. */}
          <KpiCard title="Ticket Médio" value={fmtK(ticketGeral)}
                   sub={`on-line ${fmtK(data?.ticketOnline ?? 0)} · Comercial Expansão ${fmtK(data?.ticketNaoOnline ?? 0)}${servicoForaDoFiltro ? "" : ` · CarboVAPT ${fmtK(ticketDescarb)}`}`}
                   Icon={TrendingUp} accent="border-l-violet-400" iconBg="bg-violet-400/10 text-violet-500" />
        </div>
        </>)}

        {setor === "online" && (
          <div className="grid gap-2 sm:gap-3 grid-cols-2 lg:grid-cols-5 items-stretch">
            <KpiCard title="CarboZé on-line" value={fmtK(data?.totalOnline ?? 0)}
                     quebra={<QuebraVendaFrete venda={data?.vendaOnline ?? 0} frete={data?.freteOnline ?? 0} barra="bg-blue-500" />}
                     sub={`${numero(data?.qtdOnline ?? 0)} pedidos`}
                     Icon={Globe} accent="border-l-blue-500" iconBg="bg-blue-500/10 text-blue-500" />
            <KpiCard title="Pedidos" value={numero(data?.qtdOnline ?? 0)}
                     Icon={ShoppingCart} accent="border-l-blue-500" iconBg="bg-blue-500/10 text-blue-500" />
            <KpiCard title="Ticket Médio" value={fmtK(data?.ticketOnline ?? 0)}
                     Icon={TrendingUp} accent="border-l-blue-500" iconBg="bg-blue-500/10 text-blue-500" />
            {momDoSetor}
          </div>
        )}
        {setor === "expansao" && (
          <div className="grid gap-2 sm:gap-3 grid-cols-2 lg:grid-cols-5 items-stretch">
            <KpiCard title="Comercial Expansão" value={fmtK(data?.totalNaoOnline ?? 0)}
                     quebra={<QuebraVendaFrete venda={data?.vendaNaoOnline ?? 0} frete={data?.freteNaoOnline ?? 0} barra="bg-green-500" />}
                     sub={`${numero(data?.qtdNaoOnline ?? 0)} pedidos`}
                     Icon={ShoppingCart} accent="border-l-green-500" iconBg="bg-green-500/10 text-green-600" />
            <KpiCard title="Pedidos" value={numero(data?.qtdNaoOnline ?? 0)}
                     Icon={ShoppingCart} accent="border-l-green-500" iconBg="bg-green-500/10 text-green-600" />
            <KpiCard title="Ticket Médio" value={fmtK(data?.ticketNaoOnline ?? 0)}
                     Icon={TrendingUp} accent="border-l-green-500" iconBg="bg-green-500/10 text-green-600" />
            {momDoSetor}
          </div>
        )}
        {setor === "expansao" && (
          <VendasDoSetor />
        )}
        {setor === "carbovapt" && (
          <div className="grid gap-2 sm:gap-3 grid-cols-2 lg:grid-cols-5 items-stretch">
            <KpiCard title="CarboVAPT" value={servicoForaDoFiltro || erroServicos ? "—" : fmtK(servicos?.descarbonizacao ?? 0)}
                     sub={servicoForaDoFiltro === "vendedor" ? "A NFS-e não tem vendedor"
                       : `${numero(servicos?.notasDescarbonizacao ?? 0)} notas de serviço${servicos?.outros ? ` · +${fmtK(servicos.outros)} em outros serviços` : ""}`}
                     Icon={Wrench} accent="border-l-cyan-500" iconBg="bg-cyan-500/10 text-cyan-500" />
            <KpiCard title="Notas de serviço" value={servicoForaDoFiltro || erroServicos ? "—" : numero(servicos?.notasDescarbonizacao ?? 0)}
                     Icon={ShoppingCart} accent="border-l-cyan-500" iconBg="bg-cyan-500/10 text-cyan-500" />
            <KpiCard title="Ticket Médio" value={servicoForaDoFiltro || erroServicos ? "—" : fmtK(ticketDescarb)}
                     Icon={TrendingUp} accent="border-l-cyan-500" iconBg="bg-cyan-500/10 text-cyan-500" />
            {momDoSetor}
          </div>
        )}
        {setor === "carbovapt" && servicos && servicos.primeiroMes && (
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            CarboVAPT: NFS-e disponível a partir de <strong className="text-foreground">{mesCurto(servicos.primeiroMes)}</strong> · {numero(servicos.notas)} nota(s) no período.
          </div>
        )}

        {/* 3. Crescimento mês a mês, UM CARD POR ORIGEM.
            ⚠️ O bloco "Último Mês vs Janeiro" foi ABSORVIDO, não perdido: os
            dois passariam a mostrar a mesma comparação, e duas caixas dizendo
            o mesmo número fazem quem lê procurar a diferença que não existe.
            A ordem é a MESMA dos gráficos abaixo (total · on-line · Comercial
            Expansão · CarboVAPT) — ordem diferente entre blocos do mesmo painel é
            o que faz comparar a caixa errada. */}
        {setor === "tudo" && mom && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-start">
            {MOM_CARDS.map((c) => cartaoMom(c))}
          </div>
        )}

        {/* 4. Evolução Mensal */}
        <div className="rounded-2xl border border-border bg-board-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 sm:px-6 py-3">
            <div>
              <h2 className="text-base font-bold text-board-text flex items-center gap-2"><BarChart3 className="h-4 w-4 text-primary" /> Evolução Mensal de Vendas</h2>
              <p className="text-xs text-board-muted mt-0.5"><span className="font-semibold text-board-text">{numero(resumoSetor.qtd)} {resumoSetor.un}</span> · <span className="font-semibold text-green-500">{brl(resumoSetor.valor)} acumulado</span></p>
            </div>
            <Link to={verPedidos} className="text-xs font-semibold text-primary hover:underline shrink-0">Ver pedidos →</Link>
          </div>
          {isLoading ? (
            <div className="flex items-center justify-center h-72"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : !hasData ? (
            <div className="flex items-center justify-center h-72 text-sm text-board-muted">Nenhum dado encontrado para o período selecionado.</div>
          ) : (
            <div className="px-4 pt-4 pb-4 space-y-4">
              {/* ⚠️ QUATRO recortes, e a ordem é a mesma nos três blocos:
                  Total · On-line · Comercial Expansão · CarboVAPT. Ordem diferente
                  entre blocos faria a pessoa comparar o gráfico errado. */}
              {setor === "tudo" ? (<>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SerieMensal titulo="Faturado · TOTAL" acumulado={fmtK((k?.totalBRL ?? 0) + (servicos?.total ?? 0))}
                             cor="#1a7a4a" dados={serie} campo="totalFat" />
                <SerieMensal titulo="Faturado · on-line" acumulado={fmtK(data?.totalOnline ?? 0)}
                             cor="#3b82f6" dados={serie} campo="onFat" />
                <SerieMensal titulo="Faturado · Comercial Expansão" acumulado={fmtK(data?.totalNaoOnline ?? 0)}
                             cor="#22c55e" dados={serie} campo="eqFat" />
                <SerieMensal titulo="Faturado · CarboVAPT" acumulado={fmtK(servicos?.descarbonizacao ?? 0)}
                             cor="#06b6d4" dados={serie} campo="dsFat" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <SerieMensal titulo="Vendas · TOTAL" moeda={false}
                             acumulado={numero((k?.totalVendas ?? 0) + (servicos?.notas ?? 0))}
                             cor="#3b6ea5" dados={serie} campo="totalQtd" />
                <SerieMensal titulo="Vendas · on-line" moeda={false} acumulado={numero(data?.qtdOnline ?? 0)}
                             cor="#3b82f6" dados={serie} campo="onQtd" />
                <SerieMensal titulo="Vendas · Comercial Expansão" moeda={false} acumulado={numero(data?.qtdNaoOnline ?? 0)}
                             cor="#22c55e" dados={serie} campo="eqQtd" />
                <SerieMensal titulo="Vendas · CarboVAPT" moeda={false}
                             acumulado={numero(servicos?.notasDescarbonizacao ?? 0)}
                             cor="#06b6d4" dados={serie} campo="dsQtd" />
              </div>
              </>) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {setor === "online" && (<>
                    <SerieMensal titulo="Faturado · on-line" acumulado={fmtK(data?.totalOnline ?? 0)}
                                 cor="#3b82f6" dados={serie} campo="onFat" />
                    <SerieMensal titulo="Vendas · on-line" moeda={false} acumulado={numero(data?.qtdOnline ?? 0)}
                                 cor="#3b82f6" dados={serie} campo="onQtd" />
                  </>)}
                  {setor === "expansao" && (<>
                    <SerieMensal titulo="Faturado · Comercial Expansão" acumulado={fmtK(data?.totalNaoOnline ?? 0)}
                                 cor="#22c55e" dados={serie} campo="eqFat" />
                    <SerieMensal titulo="Vendas · Comercial Expansão" moeda={false} acumulado={numero(data?.qtdNaoOnline ?? 0)}
                                 cor="#22c55e" dados={serie} campo="eqQtd" />
                  </>)}
                  {setor === "carbovapt" && (<>
                    <SerieMensal titulo="Faturado · CarboVAPT" acumulado={fmtK(servicos?.descarbonizacao ?? 0)}
                                 cor="#06b6d4" dados={serie} campo="dsFat" />
                    <SerieMensal titulo="Vendas · CarboVAPT" moeda={false}
                                 acumulado={numero(servicos?.notasDescarbonizacao ?? 0)}
                                 cor="#06b6d4" dados={serie} campo="dsQtd" />
                  </>)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 5. Crescimento Anual + Ticket
            ⚠️ Empilhados, não lado a lado. O Ticket virou QUATRO gráficos, e
            meia largura dividida em dois dava um quarto de tela a cada um —
            rótulo em cima de rótulo. Painel com vários gráficos ocupa a linha
            inteira; painel de um gráfico só é que pode dividir. */}
        <div className="space-y-3">
          {setor === "tudo" && (
          <div className="rounded-2xl border border-border bg-board-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 sm:px-6 py-3">
              <div>
                <h2 className="text-base font-bold text-board-text flex items-center gap-2"><TrendingUp className="h-4 w-4 text-orange-400" /> Crescimento Anual</h2>
                <p className="text-xs text-board-muted mt-0.5">{year}</p>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-board-muted">
                <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 rounded-sm bg-emerald-500/70" /> Real</span>
                <span className="flex items-center gap-1"><span className="inline-block w-5 border-t-2 border-dashed border-orange-400" /> Meta</span>
              </div>
            </div>
            <div className="px-4 pt-4 pb-4">
              <ResponsiveContainer width="100%" height={260}>
                <ComposedChart data={annualGrowth} margin={{ top: 24, right: 10, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} dy={4} interval={0} />
                  <YAxis tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={48} tickFormatter={kAxis} />
                  <Tooltip content={<DarkTip fmt={fmtK} />} />
                  <Bar dataKey="real" name="Real" fill="rgba(16,185,129,0.55)" stroke="#10b981" strokeWidth={1.5} radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false}>
                    <LabelList dataKey="real" position="top" formatter={(v: any) => (v != null ? semQuebra(numeroCompacto(Number(v))) : "")} style={{ fontSize: 11, fill: "#6ee7b7", fontWeight: 700 }} />
                  </Bar>
                  <Line dataKey="meta" name="Meta" type="monotone" stroke="#fb923c" strokeWidth={2} strokeDasharray="5 3" dot={false} connectNulls isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
          )}

          <div className="rounded-2xl border border-border bg-board-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 sm:px-6 py-3">
              <div>
                <h2 className="text-base font-bold text-board-text flex items-center gap-2"><TrendingUp className="h-4 w-4 text-violet-500" /> Evolução do Ticket Médio</h2>
                <p className="text-xs text-board-muted mt-0.5"><span className="font-semibold text-violet-500">{fmtK(resumoSetor.ticket)} {setor === "tudo" ? "média geral" : "média"}</span></p>
              </div>
            </div>
            <div className={`px-4 pt-4 pb-4 grid grid-cols-1 gap-4 ${setor === "tudo" ? "lg:grid-cols-2" : ""}`}>
              {/* ⚠️ O ticket do TOTAL é o faturamento total dividido pelas
                  vendas totais — não a média das outras três. Média de médias
                  daria o mesmo peso a um canal de 320 notas e a outro de 1.100
                  pedidos. */}
              {setor === "tudo" && (
              <SerieMensal titulo="Ticket · TOTAL" acumulado={fmtK(ticketGeral)}
                           cor="#8b5cf6" dados={serie} campo="totalTicket" />
              )}
              {ve("online") && (
              <SerieMensal titulo="Ticket · on-line" acumulado={fmtK(data?.ticketOnline ?? 0)}
                           cor="#3b82f6" dados={serie} campo="onTicket" />
              )}
              {ve("expansao") && (
              <SerieMensal titulo="Ticket · Comercial Expansão" acumulado={fmtK(data?.ticketNaoOnline ?? 0)}
                           cor="#22c55e" dados={serie} campo="eqTicket" />
              )}
              {ve("carbovapt") && (
              <SerieMensal titulo="Ticket · CarboVAPT"
                           acumulado={fmtK(ticketDescarb)}
                           cor="#06b6d4" dados={serie} campo="dsTicket" />
              )}
            </div>
          </div>
        </div>

        {/* 6. Divider */}
        {setor === "tudo" && (
        <div className="flex items-center gap-2 pt-2">
          <div className="h-px flex-1 bg-border" />
          <span className="text-xs font-semibold uppercase tracking-wider text-board-muted">Análise por Canal</span>
          <div className="h-px flex-1 bg-border" />
        </div>
        )}

        {/* 7. Vendas por canal + Clientes por canal */}
        <div className={`grid grid-cols-1 gap-3 items-start ${ve("expansao") ? "lg:grid-cols-2" : ""}`}>
          {ve("expansao") && (
          <div className="rounded-2xl border border-border bg-board-surface overflow-hidden">
            <div className="border-b border-border px-4 sm:px-6 py-3">
              <h2 className="text-base font-bold text-board-text flex items-center gap-2"><BarChart3 className="h-4 w-4 text-blue-400" /> Vendas por Canal</h2>
            </div>
            {/* ⚠️ LINHAS, não azulejos 2×3. Cinco canais em duas colunas davam
                três fileiras com a última pela metade — altura de painel de
                gráfico para cinco números. Em linha, o canal, o valor e a
                participação ficam alinhados em COLUNA, que é a leitura que
                essa tela pede: comparar cinco valores entre si. */}
            <div className="divide-y divide-border/50">
              {/* ⚠️ O percentual é sobre o total COM a descarbonização. Enquanto
                  o denominador era só o Bling, os quatro canais somavam 100% e
                  o serviço ficava de fora — acrescentar o card sem mexer na
                  base faria a tela exibir cinco fatias somando ~160%. */}
              {seg && setor === "tudo" && CANAL_CARDS.map((c) => {
                // ⚠️ CarboVAPT = só descarbonização (140101), como o cartão do
                // topo. As notas de comissão (170101) têm linha própria.
                const b = c.key === "descarbonizacao"
                  ? { qtd: servicos?.notasDescarbonizacao ?? 0, brl: servicos?.descarbonizacao ?? 0 }
                  : c.key === "outrosServicos"
                    ? { qtd: (servicos?.notas ?? 0) - (servicos?.notasDescarbonizacao ?? 0), brl: servicos?.outros ?? 0 }
                    : (seg as any)[c.key] as { qtd: number; brl: number };
                if (c.key === "outrosServicos" && b.brl <= 0) return null;
                const baseTotal = seg.totalBRL + (servicos?.total ?? 0);
                const p = baseTotal > 0 ? (b.brl / baseTotal) * 100 : 0;
                return (
                  <div key={c.key} className={`flex items-center gap-3 border-l-4 ${c.accent} px-4 py-2.5`}>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-board-muted uppercase tracking-wider truncate">{c.label}</p>
                      {/* A barra fica sob o rótulo, fina: ela é comparação
                          visual, não um segundo número. */}
                      <div className="mt-1.5 h-1 w-full rounded-full bg-muted overflow-hidden">
                        <div className={`h-full ${c.bar} rounded-full`} style={{ width: `${p}%` }} />
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-lg font-bold text-board-text tabular-nums leading-none">{fmtK(b.brl)}</p>
                      <p className="mt-0.5 text-[11px] text-board-muted tabular-nums">
                        {b.qtd} {c.key === "descarbonizacao" || c.key === "outrosServicos" ? "nota(s)" : "pedido(s)"}
                      </p>
                    </div>
                    <span className={`w-10 text-right text-sm font-bold tabular-nums shrink-0 ${c.text}`}>{pctFmt(p, 0)}</span>
                  </div>
                );
              })}
              {/* Na Comercial Expansão o percentual é sobre ELA, não sobre o total. */}
              {seg && setor === "expansao" && (() => {
                const base = CANAIS_EXPANSAO.reduce((t, ck) => t + seg[ck].brl, 0);
                return CANAIS_EXPANSAO.map((ck) => {
                  const b = seg[ck];
                  if (ck === "naoClassificado" && b.brl <= 0 && b.qtd === 0) return null;
                  const c = CANAL_CARDS.find((x) => x.key === ck)
                    ?? { label: "Não classificado", accent: "border-l-slate-400", bar: "bg-slate-400", text: "text-slate-400" };
                  const p = base > 0 ? (b.brl / base) * 100 : 0;
                  return (
                    <div key={ck} className={`flex items-center gap-3 border-l-4 ${c.accent} px-4 py-2.5`}>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-semibold text-board-muted uppercase tracking-wider truncate">{c.label}</p>
                        <div className="mt-1.5 h-1 w-full rounded-full bg-muted overflow-hidden">
                          <div className={`h-full ${c.bar} rounded-full`} style={{ width: `${p}%` }} />
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-lg font-bold text-board-text tabular-nums leading-none">{fmtK(b.brl)}</p>
                        <p className="mt-0.5 text-[11px] text-board-muted tabular-nums">{b.qtd} pedido(s)</p>
                      </div>
                      <span className={`w-10 text-right text-sm font-bold tabular-nums shrink-0 ${c.text}`}>{pctFmt(p, 0)}</span>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
          )}

          <div className="rounded-2xl border border-border bg-board-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 sm:px-6 py-3">
              <div>
                <h2 className="text-base font-bold text-board-text flex items-center gap-2"><Repeat2 className="h-4 w-4 text-blue-400" /> Crescimento de Clientes por Canal</h2>
                {/* Dito na tela: a linha PDV sai do CADASTRO de pontos, as
                    outras duas saem de pedido. São perguntas diferentes e
                    misturá-las foi o que fez o gráfico mostrar 110 PDVs
                    existindo 73. */}
                <p className="text-xs text-board-muted mt-0.5">
                  {MODO_LABEL[modoClientes]}
                </p>
                {pdvDelta && ve("expansao") && (
                  <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-amber-400/10 px-2 py-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-500">PDV {pdvDelta.curLabel} vs {pdvDelta.prevLabel}</span>
                    <span className={`flex items-center gap-0.5 text-xs font-bold ${pdvDelta.pct >= 0 ? "text-green-500" : "text-red-400"}`}>
                      {pdvDelta.pct >= 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}{pdvDelta.pct >= 0 ? "+" : ""}{pctFmt(pdvDelta.pct)}
                    </span>
                    <span className="text-[10px] text-board-muted">({pdvDelta.prev} → {pdvDelta.cur})</span>
                  </div>
                )}
              </div>
              <div className="flex flex-col items-start sm:items-end gap-1.5">
                <div className="inline-flex rounded-lg border border-border overflow-hidden text-[11px]">
                  {([["acum", "Acumulado"], ["ativos", "Ativos/mês"], ["novos", "Novos/mês"]] as const).map(([k2, l]) => (
                    <button key={k2} onClick={() => setModoClientes(k2)} className={`px-2.5 py-1.5 sm:py-1 font-medium transition-colors ${modoClientes === k2 ? "bg-primary text-primary-foreground" : "text-board-muted hover:bg-muted/50"}`}>{l}</button>
                  ))}
                </div>
                <div className="hidden sm:flex items-center gap-3 text-[10px] text-board-muted">
                  {ve("expansao") && <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2" style={{ borderColor: "#3b82f6" }} /> B2B (Consumo)</span>}
                  {ve("expansao") && <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2" style={{ borderColor: "#f59e0b" }} /> PDV (Revenda)</span>}
                  {ve("online") && <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2" style={{ borderColor: "#22c55e" }} /> On-line</span>}
                  {ve("carbovapt") && <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2" style={{ borderColor: "#06b6d4" }} /> CarboVAPT</span>}
                </div>
              </div>
            </div>
            <div className="px-4 pt-4 pb-4">
              <ResponsiveContainer width="100%" height={200}>
                <ComposedChart data={clientesChart} margin={{ top: 22, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="mes" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} dy={4} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={28} />
                  <Tooltip cursor={{ stroke: "rgba(148,163,184,0.2)" }} content={<DarkTip unit=" clientes" />} />
                  {ve("expansao") && <Line type="monotone" dataKey="b2b" name="B2B (Consumo)" stroke="#3b82f6" strokeWidth={2.5} dot={{ r: 3, fill: "#3b82f6", stroke: "#fff", strokeWidth: 1.5 }} activeDot={{ r: 5 }} isAnimationActive={false}>
                    <LabelList dataKey="b2b" position="top" style={{ fontSize: 10, fill: "#60a5fa", fontWeight: 700 }} />
                  </Line>}
                  {ve("expansao") && <Line type="monotone" dataKey="pdv" name="PDV (Revenda)" stroke="#f59e0b" strokeWidth={2.5} dot={{ r: 3, fill: "#f59e0b", stroke: "#fff", strokeWidth: 1.5 }} activeDot={{ r: 5 }} isAnimationActive={false}>
                    <LabelList dataKey="pdv" position="bottom" style={{ fontSize: 10, fill: "#fbbf24", fontWeight: 700 }} />
                  </Line>}
                  {ve("online") && <Line type="monotone" dataKey="online" name="On-line" stroke="#22c55e" strokeWidth={2} strokeDasharray="4 3" dot={{ r: 2.5, fill: "#22c55e" }} isAnimationActive={false}>
                    {setor === "online" && <LabelList dataKey="online" position="top" style={{ fontSize: 10, fill: "#4ade80", fontWeight: 700 }} />}
                  </Line>}
                  {/* Descarbonização: cliente único por CNPJ/CPF do TOMADOR da
                      NFS-e — a mesma pergunta das duas primeiras linhas, feita
                      na outra base. A série começa em jan/26 porque é de lá que
                      o portal nacional entrega as emitidas. */}
                  {ve("carbovapt") && <Line type="monotone" dataKey="descarb" name="CarboVAPT" stroke="#06b6d4" strokeWidth={2} dot={{ r: 2.5, fill: "#06b6d4" }} isAnimationActive={false}>
                    {setor === "carbovapt" && <LabelList dataKey="descarb" position="top" style={{ fontSize: 10, fill: "#22d3ee", fontWeight: 700 }} />}
                  </Line>}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* 8. Metas por canal */}
        {setor !== "carbovapt" && (
        <div className="rounded-2xl border border-border bg-board-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 sm:px-6 py-3">
            <h2 className="text-base font-bold text-board-text flex items-center gap-2"><BarChart3 className="h-4 w-4 text-blue-400" /> Metas por Canal · {year}</h2>
            <button onClick={() => setMetasOpen(true)} className="text-xs font-semibold text-primary hover:underline shrink-0 flex items-center gap-1"><Pencil className="h-3.5 w-3.5" /> Editar metas</button>
          </div>
          <div className={`grid grid-cols-1 gap-4 p-4 ${setor === "tudo" ? "lg:grid-cols-3" : setor === "expansao" ? "lg:grid-cols-2" : ""}`}>
            {META_CARDS.filter((c) => setor === "tudo" || (setor === "online") === (c.key === "online")).map((c) => (
              <div key={c.key} className="rounded-xl border border-border bg-board-surface/40 p-3">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-sm font-semibold text-board-text">{c.title}</span>
                  <div className="flex items-center gap-2 text-[9px] text-board-muted">
                    <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: c.color }} />Real</span>
                    <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2 border-dashed border-orange-400" />Meta</span>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={160}>
                  <ComposedChart data={canalSeries?.[c.key] ?? []} margin={{ top: 16, right: 6, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="mes" tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} interval={1} />
                    <YAxis tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={40} tickFormatter={kAxis} />
                    <Tooltip content={<DarkTip fmt={fmtK} />} />
                    <Bar dataKey="real" name="Real" fill={c.color} fillOpacity={0.75} radius={[3, 3, 0, 0]} maxBarSize={26} isAnimationActive={false} />
                    <Line dataKey="meta" name="Meta" type="monotone" stroke="#fb923c" strokeWidth={2} strokeDasharray="5 3" dot={false} connectNulls isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            ))}
          </div>
        </div>
        )}

        {/* 8.5 Unidades vendidas — DUAS seções separadas, on-line e equipe.
            ⚠️ Elas não se somam num número só: o on-line conta PACKS (o que a
            plataforma anunciou) e a equipe conta ITENS DO CATÁLOGO. O kit de
            sachês é o caso — 1 pack entrega 10 sachês e 1 item de catálogo
            TAMBÉM é o kit de 10. Um total único diria 2 onde foram 20. */}
        {setor !== "carbovapt" && (<>
        <div className="flex items-center gap-2 pt-2">
          <div className="h-px flex-1 bg-border" />
          <span className="text-xs font-semibold uppercase tracking-wider text-board-muted">Unidades Vendidas</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        {/* ⚠️ O PERÍODO fica escrito na tela. "De quando são esses números" não
            pode depender de lembrar qual filtro está aplicado no topo — e o
            padrão aqui é o histórico INTEIRO, que é justamente o que ninguém
            adivinha olhando um total. A régua também: só pedido que conta
            métrica, ou seja, com NF válida. */}
        <p className="-mt-1 text-xs text-board-muted">
          Período: <span className="font-semibold text-board-text">{periodoLabel}</span>
        </p>
        {/* ⚠️ A COBERTURA fica na tela, ao lado do número. "Posso confiar
            nisto?" não pode ser uma investigação de meia hora cada vez que
            alguém olha — e um total sem cobertura ao lado é a doença do
            relatório que só sabe concordar consigo mesmo.
            O denominador exclui cancelado, orçamento e bonificação de
            propósito: eles ficam de fora CORRETAMENTE, e contá-los faria a
            cobertura acusar problema sempre — número que sempre acusa ensina
            a ser ignorado. */}
        {unidades?.cobertura != null && (
          <p className={`-mt-2 text-[11px] ${unidades.cobertura >= 95 ? "text-board-muted" : "text-amber-500"}`}>
            Cobertura: <span className="font-semibold">{pctFmt(unidades.cobertura)}</span>
            {unidades.semNotaPedidos > 0
              ? ` · ${unidades.semNotaPedidos} pedido(s) sem NF válida (${fmtK(unidades.semNotaValor)})`
              : ""}
            {/* ⚠️ Dito à parte, e nunca somado ao buraco: entrega programada
                para o futuro não é venda que faltou, é venda que ainda não
                aconteceu. Misturar as duas faria a cobertura acusar um
                problema que não existe. */}
            {unidades.agendadosPedidos > 0 && (
              <span className="text-board-muted">
                {" · "}{unidades.agendadosPedidos} entrega(s) agendada(s) fora da conta ({fmtK(unidades.agendadosValor)})
              </span>
            )}
          </p>
        )}
        {/* ⚠️ Correção de dado NUNCA é silenciosa. Sem esta linha o painel
            mostraria um número diferente do Bling e ninguém saberia por quê —
            e a correção de verdade é no cadastro de origem, não aqui. */}
        {!!unidades?.linhasCorrigidas && (
          <p className="-mt-2 text-[11px] text-amber-500">
            {unidades.linhasCorrigidas} linha(s) do Bling com quantidade corrigida (÷100).
          </p>
        )}

        {erroUnidades && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/[0.06] px-3 py-2.5 text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-destructive" />
            <p className="text-xs text-board-muted">Não foi possível carregar as unidades: {(erroUnidades as { message?: string })?.message ?? "erro desconhecido"}</p>
          </div>
        )}

        <div className={`grid grid-cols-1 gap-3 items-start ${setor === "tudo" ? "xl:grid-cols-2" : ""}`}>
          {/* ── On-line ───────────────────────────────────────────────────── */}
          {ve("online") && (
          <div className="rounded-2xl border border-border bg-board-surface overflow-hidden">
            <div className="border-b border-border px-4 sm:px-6 py-3">
              <h2 className="text-base font-bold text-board-text flex items-center gap-2"><Globe className="h-4 w-4 text-blue-400" /> Unidades · On-line</h2>
              <p className="text-xs text-board-muted mt-0.5">
                <span className="font-semibold text-blue-500">{fmtNum(unidades?.onUnidades ?? 0)} unidades</span> ao cliente · {fmtNum(unidades?.onPacks ?? 0)} packs · {fmtK(unidades?.onReceita ?? 0)}
              </p>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 p-3">
              {(unidadesOnline ?? []).map((p) => (
                <UnidadeCard key={p.key} nome={p.nome} codigo={p.productCode} mapeado={p.mapeado}
                             numero={p.onPacks} rotulo="packs"
                             detalhe={`${pctDe(p.onPacks, unidades?.onPacks ?? 0)} dos packs · ${fmtNum(p.onUnidades)} un. · ${fmtK(p.onReceita)}`}
                             aviso={!p.mapeado ? "sem mapa, é o mínimo" : null} />
              ))}
              {unidades && unidadesOnline.length === 0 && (
                <p className="col-span-full py-6 text-center text-xs text-board-muted">Nenhuma venda on-line no período.</p>
              )}
            </div>
          </div>
          )}

          {/* ── Comercial Expansão (chave `eq*`, ex-"equipe / balcão") ────── */}
          {ve("expansao") && (
          <div className="rounded-2xl border border-border bg-board-surface overflow-hidden">
            <div className="border-b border-border px-4 sm:px-6 py-3">
              <h2 className="text-base font-bold text-board-text flex items-center gap-2"><ShoppingCart className="h-4 w-4 text-green-500" /> Unidades · Comercial Expansão</h2>
              {/* ⚠️ O número grande da equipe é o ITEM DO CATÁLOGO, e o rótulo
                  diz isso. Chamá-lo de "unidade" faria o kit de sachês valer 1
                  ao lado de um frasco que também vale 1 — o mesmo erro que
                  somar packs com itens. */}
              <p className="text-xs text-board-muted mt-0.5">
                <span className="font-semibold text-green-500">{fmtNum(unidades?.eqItens ?? 0)} itens</span> do catálogo · {fmtK(unidades?.eqReceita ?? 0)}
              </p>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 p-3">
              {(unidadesEquipe ?? []).map((p) => (
                <UnidadeCard key={p.key} nome={p.nome} codigo={p.productCode} mapeado
                             numero={p.eqItens} rotulo="itens"
                             detalhe={`${pctDe(p.eqItens, unidades?.eqItens ?? 0)} dos itens · ${p.eqUnidades != null && p.eqUnidades !== p.eqItens ? `${fmtNum(p.eqUnidades)} un. · ` : ""}${fmtK(p.eqReceita)}`}
                             aviso={p.eqBonificadas > 0 ? `inclui ${fmtNum(p.eqBonificadas)} bonif.` : null} />
              ))}
              {unidades && unidadesEquipe.length === 0 && (
                <p className="col-span-full py-6 text-center text-xs text-board-muted">Nenhuma venda da Comercial Expansão no período.</p>
              )}
            </div>
          </div>
          )}
        </div>
        </>)}

        {/* 8.6 Estabilizador consumido — a venda lida pela LISTA DE MATERIAIS.
            ⚠️ A conta é por ITEM DE CATÁLOGO, não por pack nem por unidade
            exibida: a BOM diz "1 CZ100 leva 100 ml", e um pack do SKU 124 são
            cinco CZ100. É a mesma venda dos cards acima, convertida. */}
        {setor === "tudo" && (
        <div className="rounded-2xl border border-border bg-board-surface overflow-hidden">
          <div className="border-b border-border px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-board-text flex items-center gap-2">
                <Droplets className="h-4 w-4 text-cyan-400" /> Estabilizador consumido
              </h2>
              {/* ⚠️ O período vai ESCRITO: este bloco ignora o filtro do topo
                  de propósito, e um total sem data ao lado seria lido como "do
                  recorte atual". */}
              <p className="text-xs text-board-muted mt-0.5">
                Todo o histórico · {fmtNum(estabilizador.unidades)} unidades vendidas
              </p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-bold text-cyan-400 leading-none">{fmtL(estabilizador.litros)}</p>
              <p className="text-[11px] text-board-muted mt-1">líquido CARBO (INS-LIQ-CARBO)</p>
            </div>
          </div>

          {estabilizador.carregando && (
            <p className="px-4 sm:px-6 py-6 text-center text-xs text-board-muted">
              <Loader2 className="h-4 w-4 animate-spin inline mr-1.5" /> Resolvendo a lista de materiais…
            </p>
          )}

          {/* ── Consumo × tempo ──────────────────────────────────────────────
              Barra empilhada por produto: o total do mês responde "quanto
              comprar", e a composição responde "por causa de quê". Só o total
              esconderia uma troca de mix que muda o insumo sem mudar a altura
              da barra. */}
          {!estabilizador.carregando && estabilizador.meses.length > 0 && (
            <div className="border-b border-border px-2 sm:px-4 pt-4 pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-2">
                <p className="text-xs font-semibold text-board-text">Consumo por mês</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {estabilizador.linhas.map((l, i) => (
                    <span key={l.baseId} className="flex items-center gap-1 text-[10px] text-board-muted">
                      <span className="h-2 w-2 rounded-sm" style={{ background: CORES_INSUMO[i % CORES_INSUMO.length] }} />
                      {l.nome}
                    </span>
                  ))}
                </div>
              </div>
              <ResponsiveContainer width="100%" height={mobile ? 200 : 240}>
                <ComposedChart data={serieEstabilizador} margin={{ top: 8, right: mobile ? 4 : 10, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  {/* `interval={0}`: mês pulado no eixo se lê como mês sem
                      consumo — o mesmo cuidado do gráfico de vendas acima. */}
                  <XAxis dataKey="label" tick={{ fontSize: mobile ? 9 : 11, fill: "hsl(var(--muted-foreground))" }}
                         axisLine={false} tickLine={false} dy={4} interval={0}
                         angle={mobile ? -45 : 0} textAnchor={mobile ? "end" : "middle"} height={mobile ? 40 : 30} />
                  <YAxis tick={{ fontSize: mobile ? 10 : 11, fill: "hsl(var(--muted-foreground))" }}
                         axisLine={false} tickLine={false} width={mobile ? 34 : 44}
                         tickFormatter={kAxis} />
                  <Tooltip cursor={{ fill: "rgba(148,163,184,0.08)" }} content={<TipLitros />} />
                  {estabilizador.linhas.map((l, i) => (
                    <Bar key={l.baseId} dataKey={l.baseId} name={l.nome} stackId="litros"
                         fill={CORES_INSUMO[i % CORES_INSUMO.length]} maxBarSize={48} isAnimationActive={false}
                         radius={i === estabilizador.linhas.length - 1 ? [4, 4, 0, 0] : undefined} />
                  ))}
                </ComposedChart>
              </ResponsiveContainer>
              {/* ⚠️ O mês corrente é PARCIAL, e isso precisa estar escrito: a
                  última barra sempre parece queda, e sem o aviso ela é lida
                  como tendência. */}
              <p className="px-2 pt-1 text-[10px] text-board-muted">
                Mês corrente parcial.
              </p>
            </div>
          )}

          {!estabilizador.carregando && (
            <div className="divide-y divide-border">
              {estabilizador.linhas.map((l, i) => (
                <div key={l.baseId} className="flex items-center justify-between gap-3 px-4 sm:px-6 py-2.5">
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: CORES_INSUMO[i % CORES_INSUMO.length] }} />
                    <div className="min-w-0">
                      <p className="text-sm text-board-text truncate">{l.nome}</p>
                      {/* ⚠️ "unidades", não "itens": o grupo soma o frasco
                          avulso com o que veio dentro do kit, e em unidades os
                          dois são a mesma coisa. */}
                      <p className="text-[11px] text-board-muted">
                        {l.codigo ?? "—"} · {fmtNum(l.unidades)} un. × {(l.litrosPorUnidade * 1000).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} ml
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold text-board-text">{fmtL(l.litros)}</p>
                    <p className="text-[11px] text-board-muted">{pctDe(l.litros, estabilizador.litros)}</p>
                  </div>
                </div>
              ))}
              {estabilizador.linhas.length === 0 && (
                <p className="py-6 text-center text-xs text-board-muted">Nenhum produto com lista de materiais resolvida.</p>
              )}
            </div>
          )}

          {/* ⚠️ O que ficou FORA aparece, e com o tamanho do buraco. Sem esta
              linha o total pareceria completo, e o cadastro que falta nunca
              seria feito — é a mesma regra da cobertura logo acima. */}
          {estabilizador.semBom.length > 0 && (
            <div className="border-t border-border bg-amber-500/[0.06] px-4 sm:px-6 py-2.5">
              <p className="text-[11px] text-amber-500">
                Sem lista de materiais:{" "}
                {estabilizador.semBom.map((p) => `${p.nome} (${fmtNum(p.itens)} itens)`).join(" · ")}
              </p>
            </div>
          )}
          {estabilizador.onlineIncompleto && (
            <div className="border-t border-border bg-amber-500/[0.06] px-4 sm:px-6 py-2.5">
              <p className="text-[11px] text-amber-500">
                SKU on-line sem <span className="font-semibold">unidades por venda</span> no mapa de SKU — fora do consumo.
              </p>
            </div>
          )}
          {!!estabilizador.erro && (
            <div className="border-t border-border px-4 sm:px-6 py-2.5">
              <p className="text-[11px] text-destructive">
                Não foi possível calcular: {(estabilizador.erro as { message?: string })?.message ?? "erro desconhecido"}
              </p>
            </div>
          )}
        </div>
        )}

        {/* 9. Footer */}
        <div className="flex items-center justify-end gap-4 pb-1">
          <Link to={verPedidos} className="text-xs text-board-muted hover:text-primary transition-colors flex items-center gap-1">Ver pedidos detalhados →</Link>
        </div>
      </div>

      <CanalMetasDialog open={metasOpen} onOpenChange={setMetasOpen} ano={year} />
    </main>
  );
}
