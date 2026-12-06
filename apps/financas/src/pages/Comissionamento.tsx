import { Fragment, useMemo, useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Percent, DollarSign, Wallet, Receipt, CheckCircle2, FileText, Download, Loader2, Trash2 } from "lucide-react";
import { confirmar, ErroDeLeitura, pct as fmtPct } from "@carbo/shell";
import { MenuAcoes } from "@/components/financeiro/ContasUI";
import { useNfeLinks } from "@/hooks/useNfeLinks";
import { toast } from "sonner";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboCard, CarboCardContent } from "@/components/ui/carbo-card";
import { CarboButton } from "@/components/ui/carbo-button";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { CarboKPI } from "@/components/ui/carbo-kpi";
import { CarboTable, CarboTableHeader, CarboTableBody, CarboTableRow, CarboTableHead, CarboTableCell } from "@/components/ui/carbo-table";
import { CarboSkeleton } from "@/components/ui/CarboSkeleton";
import { CarboEmptyState } from "@/components/ui/carbo-empty-state";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { CarboInput } from "@/components/ui/carbo-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { AlertCircle } from "lucide-react";
import {
  useComissaoAgregado, useComissaoDescarb, useCommissionStatements, useCreateStatement, useAddPayment,
  useDeleteStatement, useDeletePayment,
  useCommissionRules, useUpsertCommissionRule, useStatementItems, useStatementPayments,
  type CommissionStatement,
  useNfsDaComissao, useNfsDosFechamentos, type NfDaBase,
  useNfsesDaComissao, baixarPdfNfse, baixarXmlEmissaoNfse, type NfseDaBase,
} from "@/hooks/useComissao";

const brl = (v: number) => (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmtDate = (s: string) => { const d = (s || "").slice(0, 10).split("-"); return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : s; };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const monthStart = () => { const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth(), 1)); };
const monthEnd = () => { const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
/** Mês inteiro vira "Outubro de 2026"; qualquer outro intervalo, as duas datas. */
function rotuloPeriodo(ini: string, fim: string): string {
  const [ai, mi, di] = ini.slice(0, 10).split("-").map(Number);
  const [af, mf, df] = fim.slice(0, 10).split("-").map(Number);
  const ultimo = new Date(af, mf, 0).getDate();
  if (ai === af && mi === mf && di === 1 && df === ultimo) return `${MESES[mi - 1]} de ${ai}`;
  return `${fmtDate(ini)} – ${fmtDate(fim)}`;
}

/* ─── O estado da tela mora na URL ──────────────────────────────────────────
 *
 * `?aba=&de=&ate=&vendedor=`. Antes era `useState` puro: trocar para
 * "Pagamentos", dar F5 e voltar para "Calcular" — e o período digitado ia
 * junto. Também não dava para mandar "olha a comissão de julho" a alguém.
 *
 * ⚠️ NÃO há `localStorage` aqui, de propósito. Duas fontes para o mesmo estado
 * é como o Comparativo do admin passou a abrir com a aba de uma sessão e o
 * período de outra. A URL é a única fonte.
 */
/* ⚠️ Toda gravação parte da URL ATUAL do navegador, NUNCA do `prev` do
 * `setSp`: no React Router 6.30 o `prev` é o do ÚLTIMO RENDER, e duas trocas no
 * mesmo clique apagavam uma à outra (a regra do `useParamUrl`, no CLAUDE.md). */
const urlAtual = () => new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");

const PARAM_ABA = "aba";
const PARAM_DE = "de";
const PARAM_ATE = "ate";
const PARAM_VENDEDOR = "vendedor";

const ABAS = ["calcular", "pagamentos"] as const;
type Aba = (typeof ABAS)[number];

/**
 * ⚠️ Valor desconhecido volta para `calcular`, nunca passa adiante. O `Tabs` do
 * Radix com um `value` que nenhum `TabsContent` casa renderiza **nada** — a
 * página abriria em branco, sem erro, para quem tivesse um link antigo ou
 * digitasse errado.
 */
function lerAba(sp: URLSearchParams): Aba {
  const v = (sp.get(PARAM_ABA) ?? "").toLowerCase();
  return (ABAS as readonly string[]).includes(v) ? (v as Aba) : "calcular";
}

/* ⚠️ A aba Pagamentos tem parâmetros PRÓPRIOS (`pg_`), e não reaproveita o
 * `vendedor` da aba Calcular. As duas dividem a mesma URL, e o mesmo nome com
 * dois significados é o erro do `bling_nf_id`: quem filtrasse um vendedor aqui
 * mudaria o cálculo lá, e o link mandado a alguém abriria outra coisa. */
const PARAM_PG_VENDEDOR = "pg_vendedor";
const PARAM_PG_STATUS = "pg_status";
const PARAM_PG_ORDEM = "pg_ordem";
const PARAM_MEMORIA = "memoria";

const ORDENS = {
  // Os períodos são GRUPOS (mais recente primeiro); a ordem vale DENTRO de cada um.
  devido: { label: "Maior devido", cmp: (a: CommissionStatement, b: CommissionStatement) => Number(b.amount_due) - Number(a.amount_due) },
  vendedor: { label: "Vendedor (A-Z)", cmp: (a: CommissionStatement, b: CommissionStatement) => (a.vendedor_name ?? "").localeCompare(b.vendedor_name ?? "", "pt-BR") },
  saldo: { label: "Maior saldo", cmp: (a: CommissionStatement, b: CommissionStatement) => (Number(b.amount_due) - Number(b.amount_paid)) - (Number(a.amount_due) - Number(a.amount_paid)) },
} as const;
type Ordem = keyof typeof ORDENS;

function lerOrdem(sp: URLSearchParams): Ordem {
  const v = (sp.get(PARAM_PG_ORDEM) ?? "") as Ordem;
  return v in ORDENS ? v : "devido";
}

/** `YYYY-MM-DD` ou o padrão. Data inválida na URL não vira consulta. */
function lerData(sp: URLSearchParams, chave: string, padrao: string): string {
  const v = sp.get(chave) ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : padrao;
}

const STATUS: Record<string, { label: string; variant: "success" | "warning" | "secondary" }> = {
  pago:    { label: "Pago",    variant: "success" },
  parcial: { label: "Parcial", variant: "warning" },
  aberto:  { label: "Aberto",  variant: "secondary" },
};

// ── Dialog: regras de % (padrão + por vendedor) ──────────────────────────────
function RegrasDialog({ open, onClose, vendedores, defaultRate, defaultRateDesc, rateFor, rateDescFor }: {
  open: boolean; onClose: () => void; vendedores: { id: string; name: string }[];
  defaultRate: number; defaultRateDesc: number;
  rateFor: (id: string) => number; rateDescFor: (id: string) => number;
}) {
  const upsert = useUpsertCommissionRule();
  const [padrao, setPadrao] = useState(defaultRate);
  const [padraoDesc, setPadraoDesc] = useState(defaultRateDesc);
  const [porVend, setPorVend] = useState<Record<string, number>>({});
  const [porVendDesc, setPorVendDesc] = useState<Record<string, number>>({});
  const [lastOpen, setLastOpen] = useState(false);
  if (open && !lastOpen) {
    setLastOpen(true);
    setPadrao(defaultRate); setPadraoDesc(defaultRateDesc);
    setPorVend(Object.fromEntries(vendedores.map((v) => [v.id, rateFor(v.id)])));
    setPorVendDesc(Object.fromEntries(vendedores.map((v) => [v.id, rateDescFor(v.id)])));
  }
  if (!open && lastOpen) setLastOpen(false);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Regras de comissão (%)</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          {/* Cabeçalho das colunas */}
          <div className="grid grid-cols-[minmax(0,1fr)_64px_64px_auto] sm:grid-cols-[1fr_110px_110px_auto] gap-2 sm:gap-3 items-end border-b border-border pb-3">
            <Label className="text-xs text-muted-foreground">Padrão</Label>
            <span className="text-[11px] font-medium text-muted-foreground text-center">Produto (NF)</span>
            <span className="text-[11px] font-medium text-muted-foreground text-center">Descarb.</span>
            <span />
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_64px_64px_auto] sm:grid-cols-[1fr_110px_110px_auto] gap-2 sm:gap-3 items-center border-b border-border pb-3">
            <Label>% padrão</Label>
            <DecimalInput value={padrao} onValueChange={setPadrao} min={0} max={100} />
            <DecimalInput value={padraoDesc} onValueChange={setPadraoDesc} min={0} max={100} />
            <CarboButton size="sm" disabled={upsert.isPending}
              onClick={() => upsert.mutate({ vendedor_id: null, rate_pct: padrao, rate_descarb_pct: padraoDesc })}>
              Salvar
            </CarboButton>
          </div>

          <p className="text-xs text-muted-foreground">Por vendedor</p>
          {vendedores.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sem vendedores no período.</p>
          ) : vendedores.map((v) => (
            <div key={v.id} className="grid grid-cols-[minmax(0,1fr)_64px_64px_auto] sm:grid-cols-[1fr_110px_110px_auto] gap-2 sm:gap-3 items-center">
              <Label className="truncate">{v.name}</Label>
              <DecimalInput value={porVend[v.id] ?? 0} min={0} max={100}
                onValueChange={(val) => setPorVend((p) => ({ ...p, [v.id]: val }))} />
              <DecimalInput value={porVendDesc[v.id] ?? 0} min={0} max={100}
                onValueChange={(val) => setPorVendDesc((p) => ({ ...p, [v.id]: val }))} />
              <CarboButton size="sm" variant="outline" disabled={upsert.isPending}
                onClick={() => upsert.mutate({
                  vendedor_id: v.id, vendedor_name: v.name,
                  rate_pct: porVend[v.id] ?? 0, rate_descarb_pct: porVendDesc[v.id] ?? 0,
                })}>
                Salvar
              </CarboButton>
            </div>
          ))}
        </div>
        <DialogFooter><CarboButton variant="outline" onClick={onClose}>Fechar</CarboButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Aba: calcular e gerar comissões ──────────────────────────────────────────
function CalcularTab() {
  const [sp, setSp] = useSearchParams();

  const from = lerData(sp, PARAM_DE, monthStart());
  const to = lerData(sp, PARAM_ATE, monthEnd());
  const vendFilter = sp.get(PARAM_VENDEDOR) || "__all__";

  /**
   * ⚠️ `replace: true`: trocar aba ou data é refinar a pergunta, não navegar.
   * Com `push`, o botão Voltar percorreria cada clique em vez de sair da tela.
   *
   * ⚠️ E a atualização parte da URL ATUAL (`urlAtual()`): a aba mora na mesma
   * URL, e sobrescrever com um objeto novo apagaria `?aba=pagamentos` ao mexer
   * numa data. Não do `prev`, que é o do último render.
   */
  const setParam = (patch: Record<string, string | null>) => {
    setSp(() => {
      const next = urlAtual();
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === "") next.delete(k);
        else next.set(k, v);
      }
      return next;
    }, { replace: true });
  };

  /**
   * ⚠️ As duas pontas do intervalo são gravadas JUNTAS, mesmo mudando uma só.
   * Meio intervalo na URL faria a outra ponta cair no padrão do mês corrente
   * calado — a tela mostrando uma data e a consulta respondendo outra pergunta.
   */
  const setFrom = (v: string) => setParam({ [PARAM_DE]: v, [PARAM_ATE]: to });
  const setTo = (v: string) => setParam({ [PARAM_DE]: from, [PARAM_ATE]: v });
  const setVendFilter = (v: string) =>
    setParam({ [PARAM_VENDEDOR]: v === "__all__" ? null : v });
  const [pcts, setPcts] = useState<Record<string, number>>({});        // produto (com NF)
  const [pctsDesc, setPctsDesc] = useState<Record<string, number>>({}); // descarbonização
  const [showRegras, setShowRegras] = useState(false);

  const { data: agg = [], isLoading, error: erroAgg, refetch: relerAgg } = useComissaoAgregado(from, to);
  const { data: descarb = [], isLoading: loadingDescarb, error: erroDescarb, refetch: relerDescarb } = useComissaoDescarb(from, to);
  const { data: regras = [], error: erroRegras, refetch: relerRegras } = useCommissionRules();
  const create = useCreateStatement();
  // ⚠️ Gerar de novo um período já fechado paga a comissão em dobro: a linha
  // mostra o fechamento existente e o clique sempre confirma.
  const { data: fechamentos = [], error: erroFech, refetch: relerFech } = useCommissionStatements();
  // Base, % e "já gerada" saem de quatro leituras: qualquer uma falhando, a
  // tela mostraria comissão errada (ou a 0%) com cara de certa.
  const erroCalc = erroAgg ?? erroDescarb ?? erroRegras ?? erroFech;
  const relerCalc = () => { void relerAgg(); void relerDescarb(); void relerRegras(); void relerFech(); };
  const jaGerada = (vid: string) =>
    fechamentos.find((f) => f.vendedor_id === vid && f.period_start <= to && f.period_end >= from);
  const gerar = async (r: { vendedor_id: string; vendedor_name: string | null; prod: number; descarb: number },
                       qtd: number, pct: number, pctD: number, comissao: number) => {
    const existe = jaGerada(r.vendedor_id);
    const ok = await confirmar({
      titulo: existe
        ? `${r.vendedor_name || "Este vendedor"} já tem comissão neste período`
        : `Gerar a comissão de ${r.vendedor_name || "vendedor"}?`,
      mensagem: existe
        ? `Já existe o fechamento de ${rotuloPeriodo(existe.period_start, existe.period_end)} (${brl(existe.amount_due)}). Gerar de novo cria um segundo fechamento de ${brl(comissao)}.`
        : `${rotuloPeriodo(from, to)} · ${brl(comissao)}.`,
      confirmar: existe ? "Gerar mesmo assim" : "Gerar",
      perigo: !!existe,
    });
    if (!ok) return;
    create.mutate({
      vendedor_id: r.vendedor_id, vendedor_name: r.vendedor_name,
      period_start: from, period_end: to,
      base_produto: r.prod, base_descarb: r.descarb,
      sales_count: qtd, rate_pct: pct, rate_descarb_pct: pctD,
    });
  };

  // Resolve o % de cada vendedor: regra específica > regra padrão > 0.
  const defaultRate = regras.find((r) => r.vendedor_id === null)?.rate_pct ?? 0;
  const rateFor = (vid: string) => regras.find((r) => r.vendedor_id === vid)?.rate_pct ?? defaultRate;
  // Descarbonização tem percentual PRÓPRIO — comissiona diferente do produto.
  const defaultRateDesc = regras.find((r) => r.vendedor_id === null)?.rate_descarb_pct ?? 0;
  const rateDescFor = (vid: string) =>
    regras.find((r) => r.vendedor_id === vid)?.rate_descarb_pct ?? defaultRateDesc;

  // Une produto (NF do Bling) + descarbonização (NFS-e) por vendedor. Ambos entram
  // na base de comissão; a descarbonização aparece em coluna própria.
  const merged = useMemo(() => {
    const map = new Map<string, { vendedor_id: string; vendedor_name: string | null; prod: number; prodQtd: number; descarb: number; descarbQtd: number }>();
    const ensure = (id: string, name: string | null) => {
      let e = map.get(id);
      if (!e) { e = { vendedor_id: id, vendedor_name: name, prod: 0, prodQtd: 0, descarb: 0, descarbQtd: 0 }; map.set(id, e); }
      if (!e.vendedor_name && name) e.vendedor_name = name;
      return e;
    };
    for (const a of agg) { const e = ensure(a.vendedor_id, a.vendedor_name); e.prod += a.total; e.prodQtd += a.qtd; }
    for (const d of descarb) { const e = ensure(d.vendedor_id, d.vendedor_name); e.descarb += d.total; e.descarbQtd += d.qtd; }
    return Array.from(map.values()).sort((x, y) => (y.prod + y.descarb) - (x.prod + x.descarb));
  }, [agg, descarb]);

  // Pré-preenche o % a partir das regras (sem sobrescrever o que já foi digitado).
  useEffect(() => {
    setPcts((prev) => {
      const next = { ...prev };
      for (const a of merged) if (next[a.vendedor_id] == null) next[a.vendedor_id] = rateFor(a.vendedor_id);
      return next;
    });
    setPctsDesc((prev) => {
      const next = { ...prev };
      for (const a of merged) if (next[a.vendedor_id] == null) next[a.vendedor_id] = rateDescFor(a.vendedor_id);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merged, regras]);

  const vendedores = useMemo(() => merged.map((a) => ({ id: a.vendedor_id, name: a.vendedor_name || "—" })), [merged]);
  const comNf = useMemo(() => merged.filter((a) => a.prodQtd > 0).map((a) => a.vendedor_id), [merged]);
  const { data: nfsPorVendedor, isLoading: loadingNfs } = useNfsDaComissao(from, to, comNf);
  const comNfse = useMemo(() => merged.filter((a) => a.descarbQtd > 0).map((a) => a.vendedor_id), [merged]);
  const { data: nfsesPorVendedor, isLoading: loadingNfses } = useNfsesDaComissao(from, to, comNfse);
  const rows = vendFilter === "__all__" ? merged : merged.filter((a) => a.vendedor_id === vendFilter);
  const totalBase = rows.reduce((s, r) => s + r.prod + r.descarb, 0);
  const totalDescarb = rows.reduce((s, r) => s + r.descarb, 0);

  return (
    <div className="space-y-4">
      <CarboCard>
        <CarboCardContent className="pt-6 flex flex-col lg:flex-row lg:flex-wrap lg:items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>De</Label>
            <DatePickerInput value={from} onChange={setFrom} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Até</Label>
            <DatePickerInput value={to} onChange={setTo} />
          </div>
          <div className="space-y-1.5 lg:min-w-56">
            <Label>Vendedor</Label>
            <Select value={vendFilter} onValueChange={setVendFilter}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Todos os vendedores</SelectItem>
                {vendedores.map((v) => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="lg:ml-auto flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-muted-foreground">
              Base total: <strong className="text-foreground">{erroAgg || erroDescarb ? "—" : brl(totalBase)}</strong>
              {totalDescarb > 0 && <span className="text-muted-foreground"> · descarb. {brl(totalDescarb)}</span>}
            </span>
            <CarboButton size="sm" variant="outline" onClick={() => setShowRegras(true)}>Regras de %</CarboButton>
          </div>
        </CarboCardContent>
      </CarboCard>
      <RegrasDialog open={showRegras} onClose={() => setShowRegras(false)} vendedores={vendedores}
        defaultRate={defaultRate} defaultRateDesc={defaultRateDesc}
        rateFor={rateFor} rateDescFor={rateDescFor} />

      <CarboCard>
        <CarboCardContent className="pt-6">
          {erroCalc ? (
            <ErroDeLeitura erro={erroCalc} tentar={relerCalc} o="as vendas do período" />
          ) : isLoading || loadingDescarb ? (
            <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <CarboSkeleton key={i} className="h-12 w-full" />)}</div>
          ) : rows.length === 0 ? (
            <CarboEmptyState icon={DollarSign} title="Sem vendas no período" />
          ) : (
            <CarboTable className="min-w-[760px]">
              <CarboTableHeader>
                <CarboTableRow>
                  <CarboTableHead>Vendedor</CarboTableHead>
                  <CarboTableHead className="text-right">Vendas faturadas</CarboTableHead>
                  <CarboTableHead className="text-right">Descarbonização<span className="text-[10px] font-normal text-muted-foreground"> (NFS-e)</span></CarboTableHead>
                  <CarboTableHead className="w-24 text-center">% NF</CarboTableHead>
                  <CarboTableHead className="w-24 text-center">% descarb.</CarboTableHead>
                  <CarboTableHead className="text-right">Comissão</CarboTableHead>
                  <CarboTableHead className="text-right">Ação</CarboTableHead>
                </CarboTableRow>
              </CarboTableHeader>
              <CarboTableBody>
                {rows.map((r) => {
                  const pct = pcts[r.vendedor_id] ?? 0;
                  const pctD = pctsDesc[r.vendedor_id] ?? 0;
                  const qtd = r.prodQtd + r.descarbQtd;
                  // Cada base com o seu percentual.
                  const cent = (n: number) => Math.round(n * 100) / 100;
                  const comProd = cent(r.prod * (pct / 100));
                  const comDesc = cent(r.descarb * (pctD / 100));
                  const comissao = cent(comProd + comDesc);
                  return (
                    <CarboTableRow key={r.vendedor_id}>
                      <CarboTableCell className="font-medium">{r.vendedor_name || "—"}</CarboTableCell>
                      <CarboTableCell className="text-right">
                        {brl(r.prod)}
                        <BotaoNfs titulo={r.vendedor_name || "vendedor"} qtd={r.prodQtd}
                          nfs={nfsPorVendedor?.get(r.vendedor_id)} carregando={r.prodQtd > 0 && loadingNfs} />
                      </CarboTableCell>
                      <CarboTableCell className="text-right">
                        {r.descarb > 0 ? (
                          <>
                            <span className="text-carbo-green font-medium">{brl(r.descarb)}</span>
                            <BotaoNfses titulo={r.vendedor_name || "vendedor"} qtd={r.descarbQtd}
                              nfses={nfsesPorVendedor?.get(r.vendedor_id)} carregando={loadingNfses} />
                          </>
                        ) : <span className="text-muted-foreground">—</span>}
                      </CarboTableCell>
                      <CarboTableCell>
                        <DecimalInput value={pct} onValueChange={(v) => setPcts((p) => ({ ...p, [r.vendedor_id]: v }))}
                          min={0} max={100} className="h-9 min-w-16" placeholder="0" />
                      </CarboTableCell>
                      <CarboTableCell>
                        <DecimalInput value={pctD} onValueChange={(v) => setPctsDesc((p) => ({ ...p, [r.vendedor_id]: v }))}
                          min={0} max={100} className="h-9 min-w-16" placeholder="0"
                          disabled={r.descarb <= 0} />
                      </CarboTableCell>
                      <CarboTableCell className="text-right">
                        <span className="font-semibold text-carbo-green">{brl(comissao)}</span>
                        {r.descarb > 0 && (comProd > 0 || comDesc > 0) && (
                          <span className="block text-[11px] text-muted-foreground">
                            {brl(comProd)} + {brl(comDesc)}
                          </span>
                        )}
                      </CarboTableCell>
                      <CarboTableCell className="text-right">
                        <CarboButton
                          size="sm"
                          variant={jaGerada(r.vendedor_id) ? "outline" : undefined}
                          disabled={comissao <= 0 || create.isPending}
                          onClick={() => gerar(r, qtd, pct, pctD, comissao)}
                        >
                          Gerar comissão
                        </CarboButton>
                        {jaGerada(r.vendedor_id) && (
                          <span className="block text-[11px] text-warning mt-1">Já gerada neste período</span>
                        )}
                      </CarboTableCell>
                    </CarboTableRow>
                  );
                })}
              </CarboTableBody>
            </CarboTable>
          )}
        </CarboCardContent>
      </CarboCard>
    </div>
  );
}

// Formas de pagamento — lista fechada para o dado sair padronizado. Antes era
// texto livre, e "PIX", "pix" e "Pix Bradesco" viravam três formas diferentes
// na hora de somar. "Outro" segue existindo com campo aberto: fechar a lista
// sem escape faria alguém registrar errado só para conseguir salvar.
const FORMAS_PAGAMENTO = [
  "PIX",
  "Transferência (TED/DOC)",
  "Dinheiro",
  "Boleto",
  "Cartão",
  "Cheque",
  "Desconto em folha",
] as const;
const OUTRO = "__outro__";

// ── Diálogo de pagamento ─────────────────────────────────────────────────────
function PayDialog({ st, onClose }: { st: CommissionStatement | null; onClose: () => void }) {
  const add = useAddPayment();
  const saldo = st ? Math.max(0, Number(st.amount_due) - Number(st.amount_paid)) : 0;
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState("");
  const [methodOutro, setMethodOutro] = useState("");
  // Data em que o dinheiro saiu — nem sempre é hoje. Quem lança na segunda o
  // PIX feito na sexta precisa registrar sexta, senão o histórico mente.
  const [paidAt, setPaidAt] = useState(() => iso(new Date()));
  const [notes, setNotes] = useState("");
  // Reinicia o valor sugerido quando abre outro fechamento
  const [lastId, setLastId] = useState<string | null>(null);
  if (st && st.id !== lastId) {
    setLastId(st.id); setAmount(saldo);
    setMethod(""); setMethodOutro(""); setPaidAt(iso(new Date())); setNotes("");
  }

  if (!st) return null;

  const metodoFinal = method === OUTRO ? methodOutro.trim() : method;
  const hoje = iso(new Date());
  // Pagamento no futuro não é pagamento — é promessa, e o saldo ficaria errado.
  const dataInvalida = !paidAt || paidAt > hoje;
  const outroVazio = method === OUTRO && !methodOutro.trim();

  const submit = () => add.mutate(
    { statement_id: st.id, amount, method: metodoFinal, notes, paid_at: paidAt },
    { onSuccess: onClose },
  );

  return (
    <Dialog open={!!st} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar pagamento — {st.vendedor_name || "Vendedor"}</DialogTitle>
          <DialogDescription>
            Devido {brl(st.amount_due)} · Pago {brl(st.amount_paid)} · <strong className="text-foreground">Saldo {brl(saldo)}</strong>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="space-y-1.5">
            <Label>Valor pago agora</Label>
            <DecimalInput value={amount} onValueChange={setAmount} min={0} placeholder="0,00" />
            <div className="flex gap-2">
              <button className="text-xs text-carbo-green hover:underline" onClick={() => setAmount(saldo)}>Pagar saldo total ({brl(saldo)})</button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Data do pagamento</Label>
            <DatePickerInput value={paidAt} onChange={setPaidAt} disableFuture clearable={false} />
            {dataInvalida && (
              <p className="text-xs text-destructive">
                {paidAt ? "A data não pode ser futura." : "Informe a data do pagamento."}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Forma de pagamento (opcional)</Label>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger><SelectValue placeholder="Selecione…" /></SelectTrigger>
              <SelectContent>
                {FORMAS_PAGAMENTO.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                <SelectItem value={OUTRO}>Outro…</SelectItem>
              </SelectContent>
            </Select>
            {method === OUTRO && (
              <CarboInput
                value={methodOutro}
                onChange={(e) => setMethodOutro(e.target.value)}
                placeholder="Qual forma?"
                autoFocus
              />
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Observação (opcional)</Label>
            <CarboInput value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anotação" />
          </div>
        </div>
        <DialogFooter>
          <CarboButton variant="outline" onClick={onClose}>Cancelar</CarboButton>
          <CarboButton onClick={submit} disabled={amount <= 0 || amount > saldo + 0.01 || dataInvalida || outroVazio || add.isPending}>{add.isPending ? "Registrando…" : "Registrar pagamento"}</CarboButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Aba: pagamentos das comissões geradas ────────────────────────────────────
function PagamentosTab() {
  const { data: statements = [], isLoading, error, refetch } = useCommissionStatements();
  const [sp, setSp] = useSearchParams();

  /**
   * ⚠️ O "Registrar pagamento" continua em `useState`, e isso é decisão.
   * A Memória só LÊ; o pagamento ESCREVE. Um diálogo de escrita reaberto por
   * link deixaria alguém receber uma URL já apontada para o botão de pagar um
   * fechamento específico — e, no F5, o formulário voltaria vazio por baixo de
   * um diálogo que parece continuar de onde parou.
   */
  const [paying, setPaying] = useState<CommissionStatement | null>(null);
  const { data: nfsFech, isLoading: loadingNfsFech } = useNfsDosFechamentos(statements.map((s) => s.id));

  const vendFiltro = sp.get(PARAM_PG_VENDEDOR) || "__all__";
  const statusFiltro = sp.get(PARAM_PG_STATUS) || "__all__";
  const ordem = lerOrdem(sp);

  const setParam = (chave: string, valor: string | null) => {
    setSp(() => {
      const next = urlAtual();
      if (valor === null || valor === "" || valor === "__all__") next.delete(chave);
      else next.set(chave, valor);
      return next;
    }, { replace: true });
  };

  /**
   * A Memória sai da URL (`?memoria=<id>`), como o `?card=` da Esteira.
   * ⚠️ Enquanto a lista carrega ela é `null` e o diálogo abre sozinho quando os
   * dados chegam — de propósito. Id que não existe mais simplesmente não abre
   * nada, em vez de deixar um diálogo vazio na tela.
   */
  const memoriaId = sp.get(PARAM_MEMORIA);
  const memoria = memoriaId ? statements.find((x) => x.id === memoriaId) ?? null : null;

  const vendedores = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of statements) m.set(x.vendedor_id, x.vendedor_name || "—");
    return [...m].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  }, [statements]);

  const visiveis = useMemo(() => {
    const lista = statements.filter(
      (x) =>
        (vendFiltro === "__all__" || x.vendedor_id === vendFiltro) &&
        (statusFiltro === "__all__" || x.status === statusFiltro),
    );
    return [...lista].sort(ORDENS[ordem].cmp);
  }, [statements, vendFiltro, statusFiltro, ordem]);

  // Um grupo por PERÍODO, o mais recente primeiro; dentro dele, a ordem escolhida.
  const grupos = useMemo(() => {
    const m = new Map<string, CommissionStatement[]>();
    for (const x of visiveis) {
      const k = `${x.period_start}|${x.period_end}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(x);
    }
    return [...m.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([k, itens]) => {
        const [ini, fim] = k.split("|");
        return {
          k, ini, fim, itens,
          devido: itens.reduce((t, x) => t + Number(x.amount_due), 0),
          saldo: itens.reduce((t, x) => t + Math.max(0, Number(x.amount_due) - Number(x.amount_paid)), 0),
        };
      });
  }, [visiveis]);

  const excluir = useDeleteStatement();
  const pedirExclusao = async (s: CommissionStatement) => {
    if (Number(s.amount_paid) > 0) {
      toast.error("Esta comissão tem pagamento lançado. Exclua os pagamentos na Memória antes.");
      setParam(PARAM_MEMORIA, s.id);
      return;
    }
    const ok = await confirmar({
      titulo: `Excluir a comissão de ${s.vendedor_name || "vendedor"}?`,
      mensagem: `${rotuloPeriodo(s.period_start, s.period_end)} · ${brl(s.amount_due)}. O fechamento e a memória de cálculo saem, e o período pode ser gerado de novo na aba Calcular.`,
      confirmar: "Excluir", perigo: true,
    });
    if (ok) excluir.mutate(s.id);
  };

  /**
   * ⚠️ Os KPIs somam o que está FILTRADO, não a tabela inteira.
   * Cabeçalho que ignora o filtro faz o número de cima brigar com as linhas de
   * baixo, e quem lê acredita no maior. O rótulo diz quando há recorte.
   */
  const filtrado = vendFiltro !== "__all__" || statusFiltro !== "__all__";
  const totalDevido = visiveis.reduce((s, x) => s + Number(x.amount_due), 0);
  const totalPago = visiveis.reduce((s, x) => s + Number(x.amount_paid), 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        <CarboKPI title={filtrado ? "Comissões (filtrado)" : "Comissões geradas"} value={error ? "—" : visiveis.length} icon={Receipt} iconColor="blue" />
        <CarboKPI title={filtrado ? "Devido (filtrado)" : "Total devido"} value={error ? "—" : brl(totalDevido)} icon={DollarSign} iconColor="warning" />
        <CarboKPI title={filtrado ? "Pago (filtrado)" : "Total pago"} value={error ? "—" : brl(totalPago)} icon={CheckCircle2} iconColor="green" />
      </div>

      <CarboCard>
        <CarboCardContent className="pt-6 flex flex-col sm:flex-row sm:flex-wrap gap-3">
          <div className="flex-1 min-w-[180px]">
            <Label className="text-xs text-muted-foreground">Vendedor</Label>
            <Select value={vendFiltro} onValueChange={(v) => setParam(PARAM_PG_VENDEDOR, v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Todos</SelectItem>
                {vendedores.map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex-1 min-w-[160px]">
            <Label className="text-xs text-muted-foreground">Status</Label>
            <Select value={statusFiltro} onValueChange={(v) => setParam(PARAM_PG_STATUS, v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Todos</SelectItem>
                {Object.entries(STATUS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex-1 min-w-[200px]">
            <Label className="text-xs text-muted-foreground">Ordenar por</Label>
            <Select value={ordem} onValueChange={(v) => setParam(PARAM_PG_ORDEM, v === "devido" ? null : v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(ORDENS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CarboCardContent>
      </CarboCard>

      <CarboCard>
        <CarboCardContent className="pt-6">
          {error ? (
            <ErroDeLeitura erro={error} tentar={refetch} o="as comissões geradas" />
          ) : isLoading ? (
            <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <CarboSkeleton key={i} className="h-12 w-full" />)}</div>
          ) : statements.length === 0 ? (
            <CarboEmptyState icon={Wallet} title="Nenhuma comissão gerada" description="Gere comissões na aba Calcular." />
          ) : visiveis.length === 0 ? (
            /* ⚠️ "não existe" e "o filtro escondeu" têm a MESMA cara numa tela
               vazia, e causas opostas. Sem esta distinção alguém conclui que as
               comissões sumiram — e o filtro veio da URL, então pode nem ter
               sido essa pessoa que o escolheu. */
            <CarboEmptyState icon={Wallet} title="Nada com esse filtro" />
          ) : (
            <CarboTable className="min-w-[860px]">
              <CarboTableHeader>
                <CarboTableRow>
                  <CarboTableHead>Vendedor</CarboTableHead>
                  <CarboTableHead className="text-right">Base</CarboTableHead>
                  <CarboTableHead className="text-center">%</CarboTableHead>
                  <CarboTableHead className="text-right">Devido</CarboTableHead>
                  <CarboTableHead className="text-right">Pago</CarboTableHead>
                  <CarboTableHead className="text-right">Saldo</CarboTableHead>
                  <CarboTableHead>Status</CarboTableHead>
                  <CarboTableHead className="w-[150px]" />
                </CarboTableRow>
              </CarboTableHeader>
              <CarboTableBody>
                {grupos.map((g) => (
                  <Fragment key={g.k}>
                    <CarboTableRow className="bg-muted/40 hover:bg-muted/40">
                      <CarboTableCell colSpan={8} className="py-2">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <span className="font-semibold">{rotuloPeriodo(g.ini, g.fim)}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {g.itens.length} {g.itens.length === 1 ? "comissão" : "comissões"} · devido {brl(g.devido)} · saldo{" "}
                            <strong className="text-foreground">{brl(g.saldo)}</strong>
                          </span>
                        </div>
                      </CarboTableCell>
                    </CarboTableRow>
                    {g.itens.map((s) => {
                      const saldo = Math.max(0, Number(s.amount_due) - Number(s.amount_paid));
                      const st = STATUS[s.status] ?? STATUS.aberto;
                      const tituloNf = `${s.vendedor_name || "vendedor"} · ${fmtDate(s.period_start)} – ${fmtDate(s.period_end)}`;
                      return (
                        <CarboTableRow key={s.id}>
                          <CarboTableCell className="font-medium">
                            <button type="button" className="text-left hover:underline" onClick={() => setParam(PARAM_MEMORIA, s.id)}>
                              {s.vendedor_name || "—"}
                            </button>
                          </CarboTableCell>
                          <CarboTableCell className="text-right">
                            <span className="tabular-nums">{brl(s.base_sales)}</span>
                            {Number(s.base_descarb) > 0 && (
                              <span className="block text-[11px] text-muted-foreground">
                                NF {brl(s.base_produto)} · descarb. {brl(s.base_descarb)}
                              </span>
                            )}
                            <span className="flex flex-wrap justify-end gap-1">
                              <BotaoNfs titulo={tituloNf} nfs={nfsFech?.porFechamento.get(s.id)} carregando={loadingNfsFech} />
                              {Number(s.base_descarb) > 0 && (
                                <BotaoNfses titulo={tituloNf} nfses={nfsFech?.nfsePorFechamento.get(s.id)} carregando={loadingNfsFech} />
                              )}
                            </span>
                          </CarboTableCell>
                          <CarboTableCell className="text-center tabular-nums">
                            {fmtPct(Number(s.rate_pct), 2)}
                            {Number(s.base_descarb) > 0 && (
                              <span className="block text-[11px] text-muted-foreground">
                                {fmtPct(Number(s.rate_descarb_pct), 2)} descarb.
                              </span>
                            )}
                          </CarboTableCell>
                          <CarboTableCell className="text-right font-medium tabular-nums">{brl(s.amount_due)}</CarboTableCell>
                          <CarboTableCell className="text-right tabular-nums">{brl(s.amount_paid)}</CarboTableCell>
                          <CarboTableCell className="text-right font-medium tabular-nums">{brl(saldo)}</CarboTableCell>
                          <CarboTableCell><CarboBadge variant={st.variant}>{st.label}</CarboBadge></CarboTableCell>
                          <CarboTableCell>
                            <div className="flex items-center justify-end gap-1">
                              {s.status !== "pago" && (
                                <CarboButton size="sm" onClick={() => setPaying(s)}>Pagar</CarboButton>
                              )}
                              <MenuAcoes itens={[
                                { l: "Memória de cálculo", onClick: () => setParam(PARAM_MEMORIA, s.id) },
                                { l: "Excluir", onClick: () => pedirExclusao(s), perigo: true, disabled: excluir.isPending },
                              ]} />
                            </div>
                          </CarboTableCell>
                        </CarboTableRow>
                      );
                    })}
                  </Fragment>
                ))}
              </CarboTableBody>
            </CarboTable>
          )}
        </CarboCardContent>
      </CarboCard>

      <PayDialog st={paying} onClose={() => setPaying(null)} />
      <MemoriaDialog st={memoria} onClose={() => setParam(PARAM_MEMORIA, null)} />
    </div>
  );
}

/** Botão "N NF(s)" que abre a lista das notas da base, com DANFE e XML. */
function BotaoNfs({ titulo, nfs, carregando, qtd }: {
  titulo: string; nfs?: NfDaBase[]; carregando?: boolean; qtd?: number;
}) {
  const [aberto, setAberto] = useState(false);
  const n = nfs?.length ?? qtd ?? 0;
  if (!carregando && n === 0) return null;
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} disabled={carregando && !nfs}
        className="mt-1 inline-flex min-h-8 sm:min-h-0 items-center gap-1 rounded-md border border-border bg-background px-2.5 sm:px-2 py-1 sm:py-0.5 text-xs sm:text-[11px] font-medium text-muted-foreground hover:text-foreground hover:border-foreground/30 disabled:opacity-60">
        <FileText className="h-3 w-3" />
        {carregando && !nfs ? "carregando NFs…" : `${n} NF(s)`}
      </button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Notas fiscais — {titulo}</DialogTitle>
          </DialogHeader>
          <div className="rounded-lg border divide-y text-sm">
            {(nfs ?? []).map((nf) => <LinhaNf key={nf.bling_nf_id} nf={nf} />)}
          </div>
          {nfs && qtd != null && qtd > nfs.length && (
            <p className="text-[11px] text-muted-foreground">
              {qtd - nfs.length} pedido(s) ainda sem nota no espelho do Bling.
            </p>
          )}
          <DialogFooter><CarboButton variant="outline" onClick={() => setAberto(false)}>Fechar</CarboButton></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Botão "N NFS-e" da descarbonização — o mesmo desenho do "N NF(s)" do produto. */
function BotaoNfses({ titulo, nfses, carregando, qtd }: {
  titulo: string; nfses?: NfseDaBase[]; carregando?: boolean; qtd?: number;
}) {
  const [aberto, setAberto] = useState(false);
  const n = nfses?.length ?? qtd ?? 0;
  if (!carregando && n === 0) return null;
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} disabled={carregando && !nfses}
        className="mt-1 inline-flex min-h-8 sm:min-h-0 items-center gap-1 rounded-md border border-border bg-background px-2.5 sm:px-2 py-1 sm:py-0.5 text-xs sm:text-[11px] font-medium text-muted-foreground hover:text-foreground hover:border-foreground/30 disabled:opacity-60">
        <FileText className="h-3 w-3" />
        {carregando && !nfses ? "carregando NFS-e…" : `${n} NFS-e`}
      </button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>NFS-e de descarbonização — {titulo}</DialogTitle>
          </DialogHeader>
          <div className="rounded-lg border divide-y text-sm">
            {(nfses ?? []).map((nf) => <LinhaNfse key={nf.emissao_id} nf={nf} />)}
          </div>
          <DialogFooter><CarboButton variant="outline" onClick={() => setAberto(false)}>Fechar</CarboButton></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function LinhaNfse({ nf }: { nf: NfseDaBase }) {
  const [qual, setQual] = useState<"pdf" | "xml" | null>(null);
  const abrir = async (tipo: "pdf" | "xml") => {
    setQual(tipo);
    try {
      if (tipo === "pdf") await baixarPdfNfse(nf.chave_acesso);
      else await baixarXmlEmissaoNfse(nf.emissao_id, nf.numero);
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setQual(null); }
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="font-medium">NFS-e {nf.numero ?? "—"}</p>
        <p className="truncate text-[11px] text-muted-foreground">
          {nf.order_number ?? "—"} · {nf.customer_name ?? "—"}
          {nf.emissao ? ` · ${fmtDate(nf.emissao)}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {nf.valor != null && <span className="tabular-nums text-xs">{brl(nf.valor)}</span>}
        <CarboButton size="sm" variant="outline" onClick={() => abrir("pdf")} disabled={qual !== null}>
          {qual === "pdf" ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Download className="h-3.5 w-3.5 mr-1" />}
          PDF
        </CarboButton>
        <CarboButton size="sm" variant="outline" onClick={() => abrir("xml")} disabled={qual !== null}>
          {qual === "xml" ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Download className="h-3.5 w-3.5 mr-1" />}
          XML
        </CarboButton>
      </div>
    </div>
  );
}

function LinhaNf({ nf }: { nf: NfDaBase }) {
  const links = useNfeLinks();
  const [qual, setQual] = useState<"pdf" | "xml" | null>(null);
  // O link do DANFE costuma faltar no espelho (a listagem do Bling não traz):
  // usa o guardado e, se não houver, busca ao vivo no `bling-sync`.
  const abrir = (tipo: "pdf" | "xml") => {
    const guardado = tipo === "pdf" ? nf.pdf_url : nf.xml_url;
    if (guardado) { window.open(guardado, "_blank", "noopener"); return; }
    setQual(tipo);
    links.mutate(nf.bling_nf_id, {
      onSuccess: (r) => {
        const url = tipo === "pdf" ? r.pdf : r.xml;
        if (url) window.open(url, "_blank", "noopener");
        else toast.error(`O Bling não devolveu o ${tipo === "pdf" ? "PDF" : "XML"} da NF ${nf.numero ?? ""}.`);
      },
      onError: (e: Error) => toast.error("Erro ao buscar a NF: " + e.message),
      onSettled: () => setQual(null),
    });
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="font-medium">NF {nf.numero ?? "— (ainda não sincronizada)"}</p>
        <p className="truncate text-[11px] text-muted-foreground">
          {nf.order_number ?? "—"} · {nf.customer_name ?? "—"}
          {nf.emissao ? ` · ${fmtDate(nf.emissao)}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {nf.valor != null && <span className="tabular-nums text-xs">{brl(nf.valor)}</span>}
        <CarboButton size="sm" variant="outline" onClick={() => abrir("pdf")} disabled={links.isPending}>
          {qual === "pdf" ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Download className="h-3.5 w-3.5 mr-1" />}
          DANFE
        </CarboButton>
        <CarboButton size="sm" variant="outline" onClick={() => abrir("xml")} disabled={links.isPending}>
          {qual === "xml" ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Download className="h-3.5 w-3.5 mr-1" />}
          XML
        </CarboButton>
      </div>
    </div>
  );
}

// ── Dialog: memória de cálculo (NFs que compõem o fechamento) ─────────────────
function MemoriaDialog({ st, onClose }: { st: CommissionStatement | null; onClose: () => void }) {
  const { data: items = [], isLoading, error: erroItens, refetch: relerItens } = useStatementItems(st?.id ?? null);
  // Pagamentos já lançados. A data e a forma eram gravadas e não apareciam em
  // lugar nenhum — dado que ninguém vê não serve para conferir nada.
  const { data: pagamentos = [], error: erroPag, refetch: relerPag } = useStatementPayments(st?.id ?? null);
  const { data: nfsMem } = useNfsDosFechamentos(st ? [st.id] : []);
  const delPag = useDeletePayment();
  if (!st) return null;
  const soma = items.reduce((s, i) => s + Number(i.total), 0);
  return (
    <Dialog open={!!st} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Memória de cálculo — {st.vendedor_name || "Vendedor"}</DialogTitle>
          <DialogDescription>
            {fmtDate(st.period_start)} – {fmtDate(st.period_end)} · Total {brl(st.amount_due)}
          </DialogDescription>
        </DialogHeader>

        {/* Composição: cada base com o seu percentual */}
        <div className="rounded-lg border divide-y text-sm">
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-muted-foreground">
              Faturado (com NF) · {fmtPct(Number(st.rate_pct), 2)}
            </span>
            <span className="tabular-nums">
              {brl(st.base_produto)} → <strong>{brl(st.amount_produto)}</strong>
            </span>
          </div>
          {Number(st.base_descarb) > 0 && (
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-muted-foreground">
                Descarbonização (NFS-e) · {fmtPct(Number(st.rate_descarb_pct), 2)}
              </span>
              <span className="tabular-nums">
                {brl(st.base_descarb)} → <strong>{brl(st.amount_descarb)}</strong>
              </span>
            </div>
          )}
        </div>
        {erroPag && <ErroDeLeitura compacto erro={erroPag} tentar={relerPag} o="os pagamentos" />}
        {pagamentos.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Pagamentos lançados
            </p>
            <div className="rounded-lg border divide-y text-sm">
              {pagamentos.map((p) => (
                <div key={p.id} className="flex items-start justify-between gap-3 px-3 py-2">
                  <span className="min-w-0">
                    <span className="block">{fmtDate(p.paid_at)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {p.method || "forma não informada"}
                      {p.notes ? ` · ${p.notes}` : ""}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <strong className="tabular-nums">{brl(Number(p.amount))}</strong>
                    <button type="button" aria-label="Excluir pagamento" disabled={delPag.isPending}
                      className="rounded p-1 text-muted-foreground hover:text-destructive disabled:opacity-50"
                      onClick={async () => {
                        const ok = await confirmar({
                          titulo: "Excluir este pagamento?",
                          mensagem: `${brl(Number(p.amount))} de ${fmtDate(p.paid_at)}. O valor volta para o saldo da comissão.`,
                          confirmar: "Excluir", perigo: true,
                        });
                        if (ok) delPag.mutate({ id: p.id, statement_id: st.id });
                      }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {erroItens ? <ErroDeLeitura compacto erro={erroItens} tentar={relerItens} o="os itens" />
          : isLoading ? <p className="text-sm text-muted-foreground py-4">Carregando…</p>
          : items.length === 0 ? <p className="text-sm text-muted-foreground py-4">Sem itens registrados.</p>
          : (
            <div className="space-y-1.5 py-1">
              {items.map((i) => (
                <div key={i.id} className="flex items-center justify-between text-sm border-b border-border pb-1.5">
                  <div className="min-w-0">
                    <p className="font-mono truncate">
                      {i.order_number || "—"}
                      {i.order_id && nfsMem?.porPedido.get(i.order_id)?.numero && (
                        <span className="ml-2 rounded border border-border bg-muted/40 px-1 text-[11px] text-muted-foreground">
                          NF {nfsMem.porPedido.get(i.order_id)!.numero}
                        </span>
                      )}
                      {i.order_id && nfsMem?.nfsePorPedido.get(i.order_id)?.numero && (
                        <span className="ml-2 rounded border border-border bg-muted/40 px-1 text-[11px] text-muted-foreground">
                          NFS-e {nfsMem.nfsePorPedido.get(i.order_id)!.numero}
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">{i.customer_name || "—"}{i.sale_date ? ` · ${fmtDate(i.sale_date)}` : ""}</p>
                  </div>
                  <span className="font-medium shrink-0">{brl(Number(i.total))}</span>
                </div>
              ))}
              <div className="flex items-center justify-between pt-1 text-sm font-semibold">
                <span>{items.length} NF(s)</span><span>{brl(soma)}</span>
              </div>
              {Number(st.base_descarb) > 0 && (
                <p className="text-[11px] text-muted-foreground pt-1">
                  Fechamentos anteriores a 30/10/2026 não listam a descarbonização.
                </p>
              )}
            </div>
          )}
        <DialogFooter><CarboButton variant="outline" onClick={onClose}>Fechar</CarboButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function Comissionamento() {
  const { gestor } = useAuth();
  const [sp, setSp] = useSearchParams();
  const aba = lerAba(sp);
  if (!gestor) {
    return (
      <div className="space-y-6">
        <CarboPageHeader title="Comissionamento" icon={Percent} />
        <CarboCard><CarboCardContent>
          <CarboEmptyState icon={AlertCircle} title="Acesso restrito"
            description="Só gestores podem gerar e pagar comissões." />
        </CarboCardContent></CarboCard>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <CarboPageHeader title="Comissionamento" icon={Percent} />
      <Tabs
        value={aba}
        onValueChange={(v) =>
          setSp(() => {
            const next = urlAtual();
            next.set(PARAM_ABA, v);
            return next;
          }, { replace: true })
        }
      >
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="calcular" className="gap-2"><Percent className="h-4 w-4" /> Calcular</TabsTrigger>
          <TabsTrigger value="pagamentos" className="gap-2"><Wallet className="h-4 w-4" /> Pagamentos</TabsTrigger>
        </TabsList>
        <TabsContent value="calcular" className="mt-4"><CalcularTab /></TabsContent>
        <TabsContent value="pagamentos" className="mt-4"><PagamentosTab /></TabsContent>
      </Tabs>
    </div>
  );
}
