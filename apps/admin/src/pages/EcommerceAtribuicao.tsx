import { useMemo, useState } from "react";
import { useParamUrl, intervaloDoAtalho, detectarAtalho, type AtalhoPeriodo, type Periodo, CaixaTabela, ErroDeLeitura } from "@carbo/shell";
import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import {
  Megaphone, RefreshCw, Wallet, ShoppingBag, TrendingUp, Target,
  Eye, MousePointerClick, ChevronRight, AlertTriangle, Info, Plug,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  useMetaAds, useMetaAdsContas, useMetaAdsSync, useMetaAdsUltimoSync, useMetaAdsPainel, useMetaCriativos, useMetaSegmentos, derivar,
  fmtMoeda, fmtNum, fmtPct, fmtRoas,
  type MetaNo, type MetaDerivadas,
} from "@/hooks/useMetaAds";
import { cn } from "@/lib/utils";
import { PeriodoFiltro, atalhosDoFiltro } from "@/components/ui/PeriodoFiltro";
import { ContasDaMeta } from "@/components/ContasDaMeta";
import { ChipVariacao, Destaques, Funil, LojaReal, TodosOsCanais, variacao } from "@/components/meta/PainelMeta";
import { CriativosProvider, Miniatura, Segmentos, StatusDoAnuncio } from "@/components/meta/SegmentosMeta";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

// ─────────────────────────────────────────────────────────────────────────────
// Anúncios da Meta — investimento, alcance e a conversão que a META atribui.
//
// ⚠️ O QUE ESTA TELA NÃO É (e por que isso está escrito na própria tela)
//
// "Vendas" aqui é o que a Meta diz ter vendido, pela atribuição dela
// (7 dias de clique / 1 dia de visualização). NÃO é o faturamento de
// `ecommerce_orders`. Os dois não batem, e nunca vão bater:
//
//   · a Meta credita a si mesma uma venda que o cliente fechou depois de ver o
//     anúncio e entrar pelo Google;
//   · ela não sabe de cancelamento, devolução nem estorno;
//   · ela não conhece a margem do SKU — R$ 3 de ROAS em kit de baixa margem
//     pode ser prejuízo.
//
// A ficha da atribuição própria (cruzar campanha com a venda real do banco via
// UTM) é a etapa seguinte; enquanto ela não existe, mentir por omissão seria
// deixar o usuário achar que este ROAS é o ROAS do negócio. Daí o aviso fixo no
// rodapé — ele sai quando a coluna "ROAS real" entrar ao lado.
// ─────────────────────────────────────────────────────────────────────────────

// O período na URL. Atalho RELATIVO fica pelo nome (`?periodo=ontem`), para
// o link de "últimos 7 dias" continuar sendo os últimos 7 dias amanhã; mês
// fechado e intervalo livre vão como datas (`?de=&ate=`).
// ⚠️ Os nomes são os de antes do `PeriodoFiltro` — link antigo abre igual.
const PERIODO_NA_URL: Partial<Record<AtalhoPeriodo, string>> = {
  today: "hoje", yesterday: "ontem", "7d": "7d", "30d": "30d", month: "este-mes",
};
const ATALHO_DA_URL: Record<string, AtalhoPeriodo> = {
  ...Object.fromEntries(Object.entries(PERIODO_NA_URL).map(([a, u]) => [u, a])),
  today: "today", yesterday: "yesterday", month: "month",
};
const OPCOES = atalhosDoFiltro();
const DIA = /^\d{4}-\d{2}-\d{2}$/;

// ── Card de indicador ────────────────────────────────────────────────────────

function Indicador({
  icone: Icone, titulo, valor, apoio, destaque, extra,
}: {
  icone: typeof Wallet; titulo: string; valor: string; apoio?: string; destaque?: boolean;
  /** A linha de comparação com o período anterior. */
  extra?: React.ReactNode;
}) {
  return (
    <Card className={cn(destaque && "border-primary/50 bg-primary/5")}>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <Icone className="h-3.5 w-3.5" /> {titulo}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className={cn("text-2xl font-bold tabular-nums", destaque && "text-primary")}>{valor}</div>
        {apoio && <p className="mt-0.5 text-xs text-muted-foreground">{apoio}</p>}
        {extra && <div className="mt-1">{extra}</div>}
      </CardContent>
    </Card>
  );
}

// ── Linha da árvore campanha → conjunto → anúncio ────────────────────────────

function LinhaNo({
  no, nivel, moeda, aberto, alternar,
}: {
  no: MetaNo; nivel: number; moeda: string;
  aberto: Set<string>; alternar: (id: string) => void;
}) {
  const temFilhos = !!no.filhos?.length;
  const estaAberto = aberto.has(no.id);

  return (
    <>
      <tr className={cn("border-t hover:bg-muted/40", nivel > 0 && "bg-muted/20")}>
        <td className="px-3 py-2">
          <button
            onClick={() => temFilhos && alternar(no.id)}
            disabled={!temFilhos}
            className={cn(
              "flex items-center gap-1.5 text-left max-w-[26rem]",
              temFilhos ? "hover:text-primary" : "cursor-default",
            )}
            style={{ paddingLeft: `${nivel * 1.25}rem` }}
          >
            {temFilhos
              ? <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 transition-transform", estaAberto && "rotate-90")} />
              : <span className="w-3.5 shrink-0" />}
            {/* O nível 2 é o ANÚNCIO: é ali que o criativo existe. */}
            {nivel === 2 && <Miniatura adId={no.id} tamanho={28} />}
            <span className={cn("truncate", nivel === 0 && "font-medium")} title={no.nome}>{no.nome}</span>
            {nivel === 2 && <StatusDoAnuncio adId={no.id} />}
          </button>
        </td>
        <td className="px-3 py-2 text-right tabular-nums">{fmtMoeda(no.spend, moeda)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{fmtNum(no.impressions)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{fmtPct(no.ctr)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{fmtMoeda(no.cpc, moeda)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{fmtNum(no.compras)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{fmtMoeda(no.cpa, moeda)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{fmtMoeda(no.valor, moeda)}</td>
        <td className="px-3 py-2 text-right">
          <span className={cn(
            "tabular-nums font-medium",
            // Sem meta de ROAS cadastrada, 1x é o único corte que não é chute:
            // abaixo disso a campanha devolve menos do que custou.
            no.roas != null && (no.roas >= 1 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"),
          )}>
            {fmtRoas(no.roas)}
          </span>
        </td>
      </tr>

      {estaAberto && no.filhos?.map((f) => (
        <LinhaNo key={f.id} no={f} nivel={nivel + 1} moeda={moeda} aberto={aberto} alternar={alternar} />
      ))}
    </>
  );
}

// ── Estados vazios: cada um com a causa e o próximo passo ───────────────────

function Vazio({ icone: Icone, titulo, children }: {
  icone: typeof Plug; titulo: string; children?: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
        <Icone className="h-9 w-9 text-muted-foreground/60" />
        <div className="text-base font-medium">{titulo}</div>
        {children && <div className="max-w-md text-sm text-muted-foreground">{children}</div>}
      </CardContent>
    </Card>
  );
}

export default function EcommerceAtribuicao() {
  // Período e conta na URL (`?periodo=7d&conta=act_…`, ou `?de=&ate=`): F5 e
  // link abrem o mesmo recorte. Ausente = 30 dias, todas as contas.
  const [periodoUrl, setPeriodoUrl] = useParamUrl("periodo", "30d", { replace: true });
  const [deUrl, setDeUrl] = useParamUrl("de", "", { replace: true });
  const [ateUrl, setAteUrl] = useParamUrl("ate", "", { replace: true });
  const periodo: Periodo = useMemo(() => {
    if (DIA.test(deUrl) && DIA.test(ateUrl) && deUrl <= ateUrl) return { from: deUrl, to: ateUrl };
    return intervaloDoAtalho(ATALHO_DA_URL[periodoUrl] ?? "30d");
  }, [periodoUrl, deUrl, ateUrl]);
  const setPeriodo = (p: Periodo) => {
    const nome = PERIODO_NA_URL[detectarAtalho(p, OPCOES).atalho];
    setPeriodoUrl(nome ?? null);
    setDeUrl(nome ? null : p.from);
    setAteUrl(nome ? null : p.to);
  };
  const [actId, setActId] = useParamUrl("conta", "todas");
  // A seção "Todos os canais" (fechada por padrão) mora na URL: `?canais=1`.
  const [canaisUrl, setCanaisUrl] = useParamUrl("canais", "", { replace: true });
  const [aberto, setAberto] = useState<Set<string>>(new Set());
  const [verContas, setVerContas] = useState(false);

  const contas = useMetaAdsContas();
  const { data, isLoading, error } = useMetaAds(periodo, actId === "todas" ? undefined : actId);
  const sync = useMetaAdsSync();
  const logs = useMetaAdsUltimoSync();
  const painel = useMetaAdsPainel(periodo, actId === "todas" ? undefined : actId);
  const criativos = useMetaCriativos();
  const segmentos = useMetaSegmentos(periodo, actId === "todas" ? undefined : actId);

  const alternar = (id: string) =>
    setAberto((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const moeda = data?.moeda ?? "BRL";
  const t: MetaDerivadas | undefined = data?.total;
  // ⚠️ Só a falha que AINDA vale: a última rodada de cada tipo (gasto, e os
  // extras de criativo/segmento) e de cada conta. Uma falha seguida de rodada
  // boa do mesmo tipo já passou — mostrá-la seria erro velho com cara de atual.
  const ultimoErro = useMemo(() => {
    const visto = new Set<string>();
    for (const l of logs.data ?? []) {
      const k = `${l.act_id ?? ""}|${l.origem.endsWith(":extras") ? "extras" : "gasto"}`;
      if (visto.has(k)) continue;
      visto.add(k);
      if (!l.ok) return l;
    }
    return undefined;
  }, [logs.data]);

  // O período anterior, pela MESMA conta do total (`derivar`). Sem dado antes
  // (conta ligada há pouco), a comparação diz isso em vez de mostrar −100%.
  const p = painel.data;
  const ant = p && p.anterior.linhas > 0 ? derivar(p.anterior) : null;
  const delta = (atual: number | null | undefined, antes: number | null | undefined, bomQuandoSobe?: boolean) =>
    p ? <ChipVariacao pct={ant ? variacao(atual ?? null, antes ?? null) : null} bomQuandoSobe={bomQuandoSobe} /> : null;

  // O faturamento REAL da loja entra no gráfico ao lado do que a Meta atribui.
  const lojaPorDia = new Map((p?.loja.serie ?? []).map((s) => [s.dia, s.faturamento]));
  const serie = (data?.serie ?? []).map((d) => ({ ...d, loja: lojaPorDia.get(d.dia) ?? 0 }));

  return (
    <CriativosProvider value={criativos.data ?? new Map()}>
    <main className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-6">
      {/* ── Cabeçalho ── */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Megaphone className="h-6 w-6 text-primary" /> Anúncios da Meta
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          {(contas.data?.length ?? 0) > 1 && (
            <Select value={actId} onValueChange={setActId}>
              <SelectTrigger className="w-[190px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as contas</SelectItem>
                {contas.data?.map((c) => (
                  <SelectItem key={c.act_id} value={c.act_id}>{c.apelido}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <PeriodoFiltro value={periodo} onChange={setPeriodo} desde="2026-07" disableFuture />

          {(contas.data?.length ?? 0) > 0 && (
            <Button variant="ghost" onClick={() => setVerContas(true)}>
              <Plug className="mr-2 h-4 w-4" /> Contas
            </Button>
          )}

          <Button variant="outline" onClick={() => sync.mutate(30)} disabled={sync.isPending}>
            <RefreshCw className={cn("mr-2 h-4 w-4", sync.isPending && "animate-spin")} />
            {sync.isPending ? "Sincronizando…" : "Sincronizar agora"}
          </Button>
        </div>
      </div>

      {/* ⚠️ Erro da ÚLTIMA rodada aparece mesmo com dado velho na tela — sem
          isto, o painel mostra números de dias atrás com cara de atual. */}
      {ultimoErro && (
        <div className="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <span className="font-medium">A última sincronização falhou</span>
            {ultimoErro.act_id && <> na conta <code className="text-xs">{ultimoErro.act_id}</code></>}:{" "}
            <span className="text-muted-foreground">{ultimoErro.erro}</span>
            <div className="text-xs text-muted-foreground">
              Os números abaixo podem estar desatualizados.
            </div>
          </div>
        </div>
      )}

      {/* ── Corpo ── */}
      {contas.error ? (
        <ErroDeLeitura erro={contas.error} tentar={contas.refetch} o="as contas de anúncio" />

      ) : error ? (
        <Vazio icone={AlertTriangle} titulo="Não foi possível ler os dados">
          {error instanceof Error ? error.message : "Erro desconhecido ao consultar meta_ads_diario."}
        </Vazio>

      ) : contas.isLoading || isLoading ? (
        <Card><CardContent className="py-14 text-center text-sm text-muted-foreground">Carregando…</CardContent></Card>

      ) : (contas.data?.length ?? 0) === 0 ? (
        // Sem conta ligada, a própria tela guia: falta o token → como gerar;
        // há token → as contas que ele enxerga, com "Usar esta conta".
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Plug className="h-4 w-4 text-primary" /> Conectar a conta de anúncios
            </CardTitle>
          </CardHeader>
          <CardContent><ContasDaMeta /></CardContent>
        </Card>

      ) : !data || data.linhas === 0 ? (
        <Vazio icone={Info} titulo="Sem veiculação no período" />

      ) : (
        <>
          {/* ── Indicadores ── */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <Indicador icone={Wallet} titulo="Investimento" valor={fmtMoeda(t!.spend, moeda)}
              apoio={`${fmtNum(t!.impressions)} impressões`} extra={delta(t!.spend, ant?.spend)} />
            <Indicador icone={ShoppingBag} titulo="Vendas (Meta)" valor={fmtMoeda(t!.valor, moeda)}
              apoio={`${fmtNum(t!.compras)} compras atribuídas`} extra={delta(t!.valor, ant?.valor, true)} />
            <Indicador icone={TrendingUp} titulo="ROAS (Meta)" valor={fmtRoas(t!.roas)}
              destaque extra={delta(t!.roas, ant?.roas, true)} />
            <Indicador icone={Target} titulo="CPA" valor={fmtMoeda(t!.cpa, moeda)}
              extra={delta(t!.cpa, ant?.cpa, false)} />
            <Indicador icone={Eye} titulo="CPM" valor={fmtMoeda(t!.cpm, moeda)}
              extra={delta(t!.cpm, ant?.cpm, false)} />
            <Indicador icone={MousePointerClick} titulo="CTR" valor={fmtPct(t!.ctr)}
              apoio={`${fmtNum(t!.link_clicks)} cliques no link`} extra={delta(t!.ctr, ant?.ctr, true)} />
          </div>

          {/* ── A loja de verdade, ao lado do que a Meta atribui ── */}
          {p && <LojaReal painel={p} moeda={moeda} filtrandoConta={actId !== "todas"} />}
          {p && (
            <TodosOsCanais painel={p} moeda={moeda} range={periodo} filtrandoConta={actId !== "todas"}
              aberto={canaisUrl === "1"} onAlternar={() => setCanaisUrl(canaisUrl === "1" ? "" : "1")} />
          )}
          {painel.error && (
            <p className="text-xs text-destructive">
              Não foi possível carregar o funil e a loja: {painel.error instanceof Error ? painel.error.message : String(painel.error)}
            </p>
          )}

          {/* ── Curva do período ── */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Investimento × retorno por dia</CardTitle>
            </CardHeader>
            <CardContent className="h-[320px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={serie} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                  <XAxis dataKey="dia" tickFormatter={(d: string) => d.slice(8) + "/" + d.slice(5, 7)}
                    fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis fontSize={11} tickLine={false} axisLine={false}
                    tickFormatter={(v: number) => v.toLocaleString("pt-BR", { notation: "compact" })} />
                  <Tooltip
                    labelFormatter={(d) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR")}
                    formatter={(v: number, nome: string) => [fmtMoeda(v, moeda), nome]}
                    contentStyle={{ fontSize: 12, borderRadius: 8 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="spend" name="Investimento" fill="#f43f5e" radius={[3, 3, 0, 0]} />
                  <Line type="monotone" dataKey="valor" name="Vendas (Meta)"
                    stroke="#10b981" strokeWidth={2} dot={false} />
                  {p && (
                    <Line type="monotone" dataKey="loja" name="Faturamento real (loja)"
                      stroke="#3b82f6" strokeWidth={2} strokeDasharray="5 4" dot={false} />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          {/* ── Funil e destaques ── */}
          {p && <Funil painel={p} moeda={moeda} />}
          {p && <Destaques painel={p} moeda={moeda} />}
          {segmentos.error && <ErroDeLeitura compacto erro={segmentos.error} tentar={segmentos.refetch} o="os segmentos" />}
          {segmentos.data && <Segmentos segmentos={segmentos.data} moeda={moeda} />}

          {/* ── Drilldown ── */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Campanhas</CardTitle>
            </CardHeader>
            <CardContent className="px-0">
              <CaixaTabela className="overflow-x-auto">
                <table className="w-full min-w-[60rem] text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Campanha / conjunto / anúncio</th>
                      <th className="px-3 py-2 text-right font-medium">Investido</th>
                      <th className="px-3 py-2 text-right font-medium">Impressões</th>
                      <th className="px-3 py-2 text-right font-medium">CTR</th>
                      <th className="px-3 py-2 text-right font-medium">CPC</th>
                      <th className="px-3 py-2 text-right font-medium">Compras</th>
                      <th className="px-3 py-2 text-right font-medium">CPA</th>
                      <th className="px-3 py-2 text-right font-medium">Vendas</th>
                      <th className="px-3 py-2 text-right font-medium">ROAS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.arvore.map((no) => (
                      <LinhaNo key={no.id} no={no} nivel={0} moeda={moeda}
                        aberto={aberto} alternar={alternar} />
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 font-medium">
                      <td className="px-3 py-2">Total</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmtMoeda(t!.spend, moeda)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmtNum(t!.impressions)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmtPct(t!.ctr)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmtMoeda(t!.cpc, moeda)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmtNum(t!.compras)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmtMoeda(t!.cpa, moeda)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmtMoeda(t!.valor, moeda)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmtRoas(t!.roas)}</td>
                    </tr>
                  </tfoot>
                </table>
              </CaixaTabela>
            </CardContent>
          </Card>

          {/* ── O aviso que não pode sair enquanto não houver atribuição própria ── */}
          <div className="flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <p>
              “Vendas” e “ROAS” são a atribuição da Meta, não o faturamento.
              {data.atualizadoEm && (
                <> Última atualização: {new Date(data.atualizadoEm).toLocaleString("pt-BR")}.</>
              )}
            </p>
          </div>
        </>
      )}
      <Dialog open={verContas} onOpenChange={setVerContas}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Contas de anúncio</DialogTitle>
          </DialogHeader>
          {verContas && <ContasDaMeta />}
        </DialogContent>
      </Dialog>
    </main>
    </CriativosProvider>
  );
}
