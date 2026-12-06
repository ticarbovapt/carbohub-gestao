import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useParamUrl, CaixaTabela, ErroDeLeitura } from "@carbo/shell";
import {
  Database, AlertTriangle, Search, Download, ShoppingCart, DollarSign, Target, EyeOff,
  Users, Building2, ListOrdered, Globe, FileText, ArrowUp, ArrowDown, ChevronsUpDown, Layers, Loader2, CheckCircle2, UserPlus, Pencil, Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboCard, CarboCardContent } from "@/components/ui/carbo-card";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { useComercialOrders, type ComercialOrderRow } from "@/hooks/useComercialOrders";
import { ComercialFilterBar } from "@/components/comercial/ComercialFilterBar";
import { useFiltrosComerciaisUrl } from "@/hooks/useFiltrosComerciaisUrl";
import { ComercialTabs } from "@/components/comercial/ComercialTabs";
import { useFollowupLeadStatus, useCreateFollowupLead } from "@/hooks/useFollowupLead";
import { useVendedoresDir } from "@/hooks/useVendedoresDir";
import { useServicosNfse, type ServicoLinha } from "@/hooks/useServicosNfse";

const brl = (v: number) => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
// Dia da venda (`data_efetiva`, DATE): meio-dia local para o fuso não trocar o dia.
const fmtDia = (s: string | null) => (s ? paraData(s.slice(0, 10)).toLocaleDateString("pt-BR") : "—");
const diaDaVenda = (o: { data_efetiva: string | null; created_at: string | null }) =>
  o.data_efetiva ? o.data_efetiva.slice(0, 10) : (o.created_at ?? "");
const fmtDateTime = (s: string | null) => (s ? new Date(s).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
// ⚠️ Data pura (`AAAA-MM-DD`) vira meio-dia LOCAL: `new Date("2026-11-01")` é
// meia-noite UTC, e em Brasília isso aparece como 31/10.
const paraData = (s: string) => new Date(s.length === 10 ? `${s}T12:00:00` : s);
const fmtDay = (s: string | null) => (s ? paraData(s).toLocaleDateString("pt-BR") : "—");
const fmtDoc = (v: string | null) => {
  const d = (v ?? "").replace(/\D/g, "");
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return v?.trim() || "—";
};
const diasDesde = (s: string | null) => (s ? Math.max(0, Math.floor((Date.now() - paraData(s).getTime()) / 86_400_000)) : null);

// Agregado por CNPJ (nível base).
interface ClienteAgg {
  key: string; cnpj: string | null; nome: string; nomes: Set<string>; vendedores: Set<string>;
  segmento: string | null; pedidos: number; totalBRL: number; primeira: string | null; ultima: string | null;
  orders: ComercialOrderRow[];
}
// Linha exibida (por CNPJ ou grupo de nome). Unifica o render/ordenação/popup.
interface RowVM {
  key: string;
  nome: string;
  cnpjs: string[];              // [] sem doc; 1 = por CNPJ; >1 = grupo de nome com vários CNPJs
  multiNome: number;            // nº de nomes diferentes no mesmo doc (modo por-CNPJ)
  vendedores: string[];
  segmento: string | null;
  pedidos: number;
  totalBRL: number;
  primeira: string | null;
  ultima: string | null;
  orders: ComercialOrderRow[];
  subCnpjs: ClienteAgg[];       // no modo agrupado, os CNPJs dentro do grupo
}
const COLS_CLIENTES = ["cnpj", "nome", "canal", "vendedor", "pedidos", "total", "primeira", "ultima"] as const;
type SortCol = (typeof COLS_CLIENTES)[number];
// Colunas da aba Pedidos.
const COLS_PEDIDOS = ["pedido", "data", "cliente", "vendedor", "canal", "status", "total", "conta", "origem"] as const;
type PedCol = (typeof COLS_PEDIDOS)[number];
// Colunas da aba Descarbonização. São as da NOTA — não há vendedor nem origem.
const COLS_SERVICOS = ["nota", "data", "cliente", "codigo", "valor", "situacao"] as const;
type ServCol = (typeof COLS_SERVICOS)[number];

// ── Ordem da tabela na URL (`?ordem=total` A→Z/menor primeiro, `?ordem=-total`
// do maior). UMA chave para as três listas: só uma aparece por vez, e trocar de
// aba apaga a ordem (`setView`). Coluna que não é desta lista cai no padrão —
// link antigo ou editado à mão não quebra a tabela. O padrão não vai para a URL.
type Ordem<C extends string> = { col: C; dir: "asc" | "desc" };
function useOrdemUrl<C extends string>(
  cols: readonly C[], padrao: Ordem<C>,
): [Ordem<C>, (f: Ordem<C> | ((o: Ordem<C>) => Ordem<C>)) => void] {
  const [v, setV] = useParamUrl("ordem", "");
  const desc = v.startsWith("-");
  const col = (desc ? v.slice(1) : v) as C;
  const atual: Ordem<C> = (cols as readonly string[]).includes(col)
    ? { col, dir: desc ? "desc" : "asc" } : padrao;
  const set = (f: Ordem<C> | ((o: Ordem<C>) => Ordem<C>)) => {
    const n = typeof f === "function" ? f(atual) : f;
    setV(n.col === padrao.col && n.dir === padrao.dir ? null : `${n.dir === "desc" ? "-" : ""}${n.col}`);
  };
  return [atual, set];
}

const CANAL_LABEL: Record<string, string> = { consumo: "Consumo (B2B)", revenda: "Revenda (PDV)", online: "On-line" };
// Status do pedido em português — os valores crus do banco (quote, pending…)
// estavam vazando para a tela. Mesmo vocabulário de apps/crm/src/pages/Pedidos.
const STATUS_LABEL: Record<string, string> = {
  quote: "Orçamento", pending: "Pendente", confirmed: "Confirmado",
  invoiced: "Faturado", shipped: "Enviado", delivered: "Entregue",
  cancelled: "Cancelado",
};
const STATUS_VARIANT: Record<string, "secondary" | "warning" | "info" | "success" | "destructive"> = {
  quote: "secondary", pending: "warning", confirmed: "info",
  invoiced: "info", shipped: "info", delivered: "success",
  cancelled: "destructive",
};
// Por que o pedido não conta — em linguagem de gestão, não de banco.
const MOTIVO_FORA: Record<string, string> = {
  orcamento: "Orçamento — ainda não é pedido",
  cancelado: "Pedido cancelado",
  excluido_manualmente: "Excluído das métricas manualmente",
  nf_invalida: "NF cancelada/rejeitada — não vale como faturamento",
  aguardando_nf: "Aguardando emissão da NF",
  // Nota com natureza "Remessa em bonificação" — brinde, não receita. Não é
  // "aguardando NF": a nota existe e é válida. Ver 20260981.
  bonificacao: "Bonificação — nota de remessa, não é receita",
  // ⚠️ Rótulo PRÓPRIO, e não juntado ao de bonificação. Os dois saem do
  // faturamento, mas por razões diferentes: ali é brinde, aqui o valor JÁ foi
  // faturado na nota mãe e esta só movimenta a mercadoria. Quem fecha o mês
  // precisa saber qual é — um nome que serve para os dois faz alguém concluir
  // a coisa errada. Ver 20261029.
  remessa_entrega_futura: "Remessa de entrega futura — já faturado na nota mãe",
};

const canalBadge = (s: string | null) =>
  s === "consumo" ? <CarboBadge variant="default">Consumo</CarboBadge>
  : s === "revenda" ? <CarboBadge variant="warning">Revenda</CarboBadge>
  : s === "online" ? <CarboBadge variant="success">On-line</CarboBadge>
  : <CarboBadge variant="secondary">Não classif.</CarboBadge>;

function RestrictedNotice() {
  return (
    <div className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-6 flex flex-col items-center gap-2 text-center">
      <AlertTriangle className="h-8 w-8 text-amber-500/70" />
      <p className="text-sm font-medium">Área restrita a gestores.</p>
    </div>
  );
}

function Tile({ icon: Icon, label, value, tone }: { icon: React.ElementType; label: string; value: string; tone: string }) {
  return (
    <CarboCard className="min-w-0 p-3 sm:p-6">
      <CarboCardContent className="p-0 sm:p-3">
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground mb-0.5"><Icon className={`h-3.5 w-3.5 shrink-0 ${tone}`} /> {label}</div>
        <p className="text-base sm:text-lg font-bold tabular-nums break-words">{value}</p>
      </CarboCardContent>
    </CarboCard>
  );
}

// Cabeçalho ordenável. Genérico em <C> para servir às duas abas — a de
// Clientes e a de Pedidos ordenam por colunas diferentes.
function SortTh<C extends string>({ col, label, sort, onSort, align = "left" }: {
  col: C; label: string; sort: { col: C; dir: "asc" | "desc" }; onSort: (c: C) => void; align?: "left" | "center" | "right";
}) {
  const active = sort.col === col;
  const justify = align === "right" ? "justify-end" : align === "center" ? "justify-center" : "justify-start";
  return (
    <th className="px-3 py-2 font-medium">
      <button onClick={() => onSort(col)} className={`flex items-center gap-1 w-full ${justify} hover:text-foreground transition-colors ${active ? "text-foreground" : ""}`}>
        {label}
        {active ? (sort.dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ChevronsUpDown className="h-3 w-3 opacity-40" />}
      </button>
    </th>
  );
}

// Último pedido (mais recente) do cliente — fonte de CNPJ/nome/vendedor do card.
const ultimoPedido = (r: RowVM): ComercialOrderRow | undefined =>
  [...r.orders].sort((a, b) => diaDaVenda(b).localeCompare(diaDaVenda(a)) || (b.created_at ?? "").localeCompare(a.created_at ?? ""))[0];
const cnpjDoRow = (r: RowVM): string | null =>
  (ultimoPedido(r)?.cnpj ?? "").replace(/\D/g, "") || r.cnpjs[0] || null;

// Célula "Ação" — 1 status query por cliente (funil f10 + CNPJ).
function FollowupCell({ row, pending, onCreate }: {
  row: RowVM; pending: boolean; onCreate: (r: RowVM) => void;
}) {
  const cnpjDigits = cnpjDoRow(row);
  const { data: status, error: erroStatus, refetch } = useFollowupLeadStatus(cnpjDigits);

  if (erroStatus) return <ErroDeLeitura compacto erro={erroStatus} tentar={refetch} o="o follow-up" />;
  if (!cnpjDigits)
    return <Button size="sm" variant="outline" className="h-7 text-xs" disabled title="sem CNPJ">Criar follow-up</Button>;
  if (status?.exists)
    return (
      <Button size="sm" variant="outline" className="h-7 text-xs text-carbo-green border-carbo-green/40" disabled>
        <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> No follow-up
      </Button>
    );
  return (
    <Button size="sm" variant="outline" className="h-7 text-xs" disabled={pending} onClick={() => onCreate(row)}>
      {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><UserPlus className="h-3.5 w-3.5 mr-1" /> Criar follow-up</>}
    </Button>
  );
}

export default function ComercialDados() {
  const { canAdmin } = useAuth();
  // Recorte, busca, status, "só os que contam", agrupamento e ordem na URL
  // (`?de=&ate=&vendedor=&canal=&busca=&status=&contam=1&agrupar=nome&ordem=-total`):
  // F5 e link compartilhado abrem a MESMA lista. As chaves do recorte são as do
  // Painel Comercial — o seletor Gráficos ↔ Dados leva o recorte junto.
  const [filters, setFilters] = useFiltrosComerciaisUrl();
  const [busca, setBusca] = useParamUrl("busca", "", { replace: true });
  const [statusFiltro, setStatusFiltro] = useParamUrl("status", "all");
  const [contamUrl, setContamUrl] = useParamUrl("contam", "");
  const soMetricas = contamUrl === "1";
  const setSoMetricas = (f: (v: boolean) => boolean) => setContamUrl(f(soMetricas) ? "1" : null);
  // A aba vive na URL: /dados-comerciais/pedidos, /pedidos-online, /clientes e
  // /clientes-online. Assim o link é compartilhável, o F5 volta na mesma aba e
  // o voltar do navegador funciona. Aba inválida cai em "pedidos".
  //
  // Interno × online são gestões diferentes: follow-up de marketplace não se
  // parece com follow-up de cliente B2B, e misturar os dois na mesma lista faz
  // um esconder o outro.
  //
  // ⚠️ O corte é por `segmento = 'online'`, NÃO por origem do dado. O pedido
  // BLING2-145 (R$ 16.800) veio da segunda conta Bling mas é venda direta de
  // balcão — separar por "veio do Bling 2" jogaria uma venda B2B desse tamanho
  // na gestão de marketplace.
  const { aba } = useParams<{ aba?: string }>();
  const navigate = useNavigate();
  const { search } = useLocation();
  const ABAS = ["pedidos", "pedidos-online", "descarbonizacao", "clientes", "clientes-online"] as const;
  type Aba = (typeof ABAS)[number];
  const view: Aba = (ABAS as readonly string[]).includes(aba ?? "") ? (aba as Aba) : "pedidos";
  // Trocar de aba leva o recorte e a busca junto (a query), menos a ORDEM: cada
  // lista tem as suas colunas, e a ordem de uma não é pergunta da outra.
  const setView = (v: Aba) => {
    const p = new URLSearchParams(window.location.search);
    p.delete("ordem");
    const q = p.toString();
    navigate(`/dados-comerciais/${v}${q ? `?${q}` : ""}`);
  };
  // Duas perguntas separadas: QUAL lista mostrar e QUAL recorte de canal.
  // ⚠️ A descarbonização é uma TERCEIRA lista, não um recorte de canal das
  // outras duas: a linha dela é uma NFS-e, não um pedido de `carboze_orders`.
  // Enfiá-la na tabela de pedidos daria checkbox, "classificar canal" e lápis
  // a linhas cujo id não existe naquela tabela — a ação em massa gravaria num
  // pedido inexistente e não diria nada.
  const lista: "pedidos" | "clientes" | "servicos" =
    view === "descarbonizacao" ? "servicos" : view.startsWith("clientes") ? "clientes" : "pedidos";
  const canal: "interno" | "online" = view.endsWith("-online") ? "online" : "interno";

  // /dados-comerciais sem aba, ou com aba inválida, vira a canônica. `replace`
  // para não empilhar no histórico — senão o voltar ficaria preso aqui. A query
  // vai junto: é ela que traz o recorte de quem mandou o link.
  useEffect(() => {
    if (aba !== view) navigate(`/dados-comerciais/${view}${search}`, { replace: true });
  }, [aba, view, navigate, search]);
  const [agruparUrl, setAgruparUrl] = useParamUrl("agrupar", "");
  const agrupado = agruparUrl === "nome";
  const setAgrupado = (f: (v: boolean) => boolean) => setAgruparUrl(f(agrupado) ? "nome" : null);
  const [detail, setDetail] = useState<RowVM | null>(null);
  const [sort, setSort] = useOrdemUrl<SortCol>(COLS_CLIENTES, { col: "ultima", dir: "desc" });
  // Aba Pedidos: começa pelo mais recente, que é como a tela já vinha.
  const [pedSort, setPedSort] = useOrdemUrl<PedCol>(COLS_PEDIDOS, { col: "data", dir: "desc" });

  // Follow-up (funil f10) — criação a partir da linha de cliente.
  const createFollowup = useCreateFollowupLead();
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [vendDialog, setVendDialog] = useState<RowVM | null>(null);
  const [vendSel, setVendSel] = useState("");
  const { data: vendedores } = useVendedoresDir();

  const qc = useQueryClient();

  // ── Seleção múltipla (aba Pedidos) ───────────────────────────────────────
  // Classificar canal e atribuir vendedor um a um em 249 linhas não é
  // trabalho, é castigo. A seleção some quando o filtro muda: manter ids
  // escondidos selecionados faria a ação em massa pegar linha que a pessoa
  // não está mais vendo.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkSeg, setBulkSeg] = useState("");
  const [bulkVend, setBulkVend] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);

  const toggleId = (id: string) => setSelectedIds((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  // Edição de linha (Canal + Origem) — gestor. Grava direto em carboze_orders (RLS de gestor).
  const [editRow, setEditRow] = useState<ComercialOrderRow | null>(null);
  const [editSeg, setEditSeg] = useState<string>("none");
  const [editOri, setEditOri] = useState<string>("auto");
  const [savingEdit, setSavingEdit] = useState(false);

  const origemLabel = (o: ComercialOrderRow): "Bling" | "Manual" => {
    if (o.origem_override === "bling") return "Bling";
    if (o.origem_override === "manual") return "Manual";
    return o.external_ref?.startsWith("bling-") ? "Bling" : "Manual";
  };

  const openEdit = (o: ComercialOrderRow) => {
    setEditRow(o);
    setEditSeg(o.segmento ?? "none");
    setEditOri(o.origem_override ?? "auto");
  };

  const saveEdit = async () => {
    if (!editRow) return;
    setSavingEdit(true);
    try {
      const { error } = await (supabase as any)
        .from("carboze_orders")
        .update({
          segmento: editSeg === "none" ? null : editSeg,
          origem_override: editOri === "auto" ? null : editOri,
        })
        .eq("id", editRow.id);
      if (error) throw error;
      toast.success("Pedido atualizado");
      qc.invalidateQueries({ queryKey: ["comercial-fonte"] });
      setEditRow(null);
    } catch (e) {
      toast.error("Erro ao salvar: " + (e instanceof Error ? e.message : "tente de novo"));
    } finally {
      setSavingEdit(false);
    }
  };

  /** Aplica a mesma alteração em todos os selecionados, numa chamada só. */
  async function aplicarEmMassa(patch: Record<string, unknown>, msg: (n: number) => string) {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    setBulkBusy(true);
    try {
      const { data, error } = await (supabase as any)
        .from("carboze_orders")
        .update(patch)
        .in("id", ids)
        .select("id");
      if (error) throw error;
      // Sem linha devolvida = RLS barrou. Silenciar isso faria a tela dizer
      // "pronto" enquanto nada mudou no banco.
      const n = (data as { id: string }[] | null)?.length ?? 0;
      if (n === 0) throw new Error("Nenhum pedido foi alterado — sem permissão para editar estes registros.");
      if (n < ids.length) toast.warning(`${n} de ${ids.length} alterados — o restante você não tem permissão para editar.`);
      else toast.success(msg(n));
      qc.invalidateQueries({ queryKey: ["comercial-fonte"] });
      setSelectedIds(new Set());
      setBulkSeg(""); setBulkVend("");
    } catch (e) {
      toast.error("Erro ao aplicar: " + (e instanceof Error ? e.message : "tente de novo"));
    } finally {
      setBulkBusy(false);
    }
  }

  const aplicarCanal = () => aplicarEmMassa(
    { segmento: bulkSeg === "none" ? null : bulkSeg },
    (n) => `Canal aplicado em ${n} pedido${n > 1 ? "s" : ""}.`,
  );

  const aplicarVendedor = () => {
    const v = (vendedores ?? []).find((x) => x.id === bulkVend);
    // Grava o nome junto: a tabela guarda os dois, e deixar o nome antigo
    // faria a listagem mostrar um vendedor e a métrica contar outro.
    return aplicarEmMassa(
      { vendedor_id: bulkVend, vendedor_name: v?.full_name ?? null },
      (n) => `Vendedor atribuído a ${n} pedido${n > 1 ? "s" : ""}.`,
    );
  };

  const runCreate = (r: RowVM, override?: string) => {
    setPendingKey(r.key);
    createFollowup.mutate(
      { row: r, assignedToOverride: override },
      { onSettled: () => setPendingKey(null), onSuccess: () => setVendDialog(null) },
    );
  };
  const onCreateFollowup = (r: RowVM) => {
    if (r.cnpjs.length > 1) toast.info(`Cliente com ${r.cnpjs.length} CNPJs; usando o do último pedido.`);
    if (ultimoPedido(r)?.vendedor_id) runCreate(r);
    else { setVendSel(""); setVendDialog(r); }
  };

  const vendedorId = filters.vendedor === "all" ? null : filters.vendedor;
  const { data, isLoading, error } = useComercialOrders({ vendedorId, from: filters.from, to: filters.to, segmento: filters.segmento });

  // ⚠️ A NFS-e NÃO tem vendedor, então o filtro de vendedor não é aplicado a
  // ela. Aplicá-lo como "nenhum vendedor casa" esvaziaria a aba ao escolher
  // qualquer vendedor, e a pessoa leria isso como "este vendedor não fez
  // descarbonização" — que é uma afirmação sobre o negócio, não sobre o dado.
  const { data: servicos, isLoading: loadingServicos, error: errServicos } =
    useServicosNfse({ from: filters.from, to: filters.to });
  const [servSort, setServSort] = useOrdemUrl<ServCol>(COLS_SERVICOS, { col: "data", dir: "desc" });
  const toggleServSort = (col: ServCol) =>
    setServSort((s) => (s.col === col
      ? { col, dir: s.dir === "asc" ? "desc" : "asc" }
      : { col, dir: (col === "valor" || col === "data") ? "desc" : "asc" }));

  const servicoRows = useMemo(() => {
    let r = servicos?.linhas ?? [];
    const t = busca.trim().toLowerCase();
    if (t) r = r.filter((l) => l.tomador.toLowerCase().includes(t) || (l.numero ?? "").toLowerCase().includes(t));
    // "Só os que contam" aqui é a MESMA pergunta da aba de pedidos: nota
    // cancelada não entra no faturamento.
    if (soMetricas) r = r.filter((l) => !l.cancelada);
    const dir = servSort.dir === "asc" ? 1 : -1;
    const val = (l: ServicoLinha): string | number => {
      switch (servSort.col) {
        case "nota":    return (l.numero ?? "").padStart(12, "0");
        case "data":    return l.emitida_em ?? "";
        case "cliente": return l.tomador.toLowerCase();
        case "codigo":  return l.codigo ?? "zzz";
        case "valor":   return l.valor;
        case "situacao":return l.cancelada ? 1 : 0;
      }
    };
    return [...r].sort((a, b) => {
      const va = val(a), vb = val(b);
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir || a.nsu - b.nsu;
      return String(va).localeCompare(String(vb), "pt-BR") * dir || a.nsu - b.nsu;
    });
  }, [servicos?.linhas, busca, soMetricas, servSort]);

  const kpisServico = useMemo(() => {
    const validas = servicoRows.filter((l) => !l.cancelada);
    const totalBRL = validas.reduce((s, l) => s + l.valor, 0);
    return {
      notas: validas.length,
      totalBRL,
      ticketMedio: validas.length ? totalBRL / validas.length : 0,
      canceladas: servicoRows.filter((l) => l.cancelada).length,
    };
  }, [servicoRows]);

  const rows = useMemo(() => {
    let r = data?.rows ?? [];
    // Recorte de canal primeiro: tudo o que vem depois (busca, KPIs, lista de
    // clientes) enxerga só o lado da aba.
    r = r.filter((o) => (canal === "online" ? o.segmento === "online" : o.segmento !== "online"));
    const t = busca.trim().toLowerCase();
    if (t) r = r.filter((o) => (o.customer_name ?? "").toLowerCase().includes(t) || (o.order_number ?? "").toLowerCase().includes(t));
    if (statusFiltro !== "all") r = r.filter((o) => (o.status ?? "") === statusFiltro);
    if (soMetricas) r = r.filter((o) => o.contaMetrica);
    return r;
  }, [data, canal, busca, statusFiltro, soMetricas]);

  // KPIs do que ESTÁ NA TELA.
  //
  // Antes vinham do hook, ou seja, do conjunto inteiro — os cards ignoravam
  // busca e status. Passava despercebido porque a diferença era pequena. Com a
  // divisão interno × online deixaria de passar: o card diria 401 pedidos com a
  // aba de online mostrando 174, e quem lesse concluiria (de novo) que o
  // sistema conta errado.
  //
  // Mesma regra do hook: KPI soma o que conta para métrica, não todo pedido.
  const kpis = useMemo(() => {
    const contam = rows.filter((r) => r.contaMetrica);
    const totalBRL = contam.reduce((s, r) => s + (r.total || 0), 0);
    return {
      totalPedidos: contam.length,
      totalBRL,
      ticketMedio: contam.length ? totalBRL / contam.length : 0,
      excluidos: rows.filter((r) => r.contaPedido && !r.contaMetrica).length,
    };
  }, [rows]);

  const togglePedSort = (col: PedCol) =>
    setPedSort((s) => (s.col === col
      ? { col, dir: s.dir === "asc" ? "desc" : "asc" }
      // Texto começa A→Z; número e data começam do maior/mais recente, que é
      // o que se quer ver primeiro em quase todo caso.
      : { col, dir: (col === "total" || col === "data" || col === "conta") ? "desc" : "asc" }));

  const rowsOrdenadas = useMemo(() => {
    const dir = pedSort.dir === "asc" ? 1 : -1;
    const val = (o: ComercialOrderRow): string | number => {
      switch (pedSort.col) {
        case "pedido":   return (o.order_number ?? "").toLowerCase();
        case "data":     return `${diaDaVenda(o)}|${o.created_at ?? ""}`;
        case "cliente":  return (o.customer_name ?? "").toLowerCase();
        case "vendedor": return (o.vendedor_name ?? "zzz").toLowerCase();
        // Sem canal vai para o fim em A→Z, senão os "não classificado"
        // ocupariam o topo e escondem o que interessa.
        case "canal":    return o.segmento ? (CANAL_LABEL[o.segmento] ?? o.segmento).toLowerCase() : "zzz";
        case "status":   return (STATUS_LABEL[o.status ?? ""] ?? o.status ?? "zzz").toLowerCase();
        case "total":    return o.total ?? 0;
        case "conta":    return o.contaMetrica ? 1 : 0;
        case "origem":   return origemLabel(o).toLowerCase();
      }
    };
    return [...rows].sort((a, b) => {
      const va = val(a), vb = val(b);
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir;
      return String(va).localeCompare(String(vb), "pt-BR") * dir;
    });
  }, [rows, pedSort]);

  // Os 500 que a tabela realmente desenha. "Selecionar todos" tem que marcar
  // exatamente o que está na tela — nem menos, nem as linhas cortadas pelo
  // limite, que a pessoa não viu e não conferiu.
  const visibleIds = useMemo(() => rowsOrdenadas.slice(0, 500).map((o) => o.id), [rowsOrdenadas]);

  // Filtro mudou → seleção morre. Manter id escondido selecionado faria a
  // ação em massa alterar pedido que a pessoa não está mais vendo.
  useEffect(() => { setSelectedIds(new Set()); }, [busca, statusFiltro, soMetricas, filters, view]);

  const statuses = useMemo(() => Array.from(new Set((data?.rows ?? []).map((o) => o.status).filter(Boolean))) as string[], [data]);

  // Nível base: agrega por CNPJ (fallback nome).
  const clientes = useMemo(() => {
    const map = new Map<string, ClienteAgg>();
    for (const o of rows) {
      if (!o.contaPedido) continue;
      const digits = (o.cnpj ?? "").replace(/\D/g, "");
      const nomeKey = (o.customer_name ?? "").trim().toLowerCase();
      const key = digits || (nomeKey ? `nome:${nomeKey}` : "");
      if (!key) continue;
      let g = map.get(key);
      if (!g) { g = { key, cnpj: digits || null, nome: o.customer_name ?? "—", nomes: new Set(), vendedores: new Set(), segmento: o.segmento, pedidos: 0, totalBRL: 0, primeira: null, ultima: null, orders: [] }; map.set(key, g); }
      if (o.customer_name?.trim()) g.nomes.add(o.customer_name.trim());
      if (o.vendedor_name?.trim()) g.vendedores.add(o.vendedor_name.trim());
      g.orders.push(o); g.pedidos++; g.totalBRL += o.total ?? 0;
      const d = diaDaVenda(o);
      if (d) {
        if (!g.primeira || d < g.primeira) g.primeira = d;
        if (!g.ultima || d > g.ultima) { g.ultima = d; g.nome = o.customer_name ?? g.nome; g.segmento = o.segmento ?? g.segmento; }
      }
    }
    return Array.from(map.values());
  }, [rows]);

  // Linhas exibidas: por CNPJ (default) ou agrupadas por nome (junta CNPJs iguais de nome).
  const rowsVM = useMemo<RowVM[]>(() => {
    if (!agrupado) {
      return clientes.map((c) => ({
        key: c.key, nome: c.nome, cnpjs: c.cnpj ? [c.cnpj] : [], multiNome: c.nomes.size,
        vendedores: Array.from(c.vendedores), segmento: c.segmento, pedidos: c.pedidos, totalBRL: c.totalBRL,
        primeira: c.primeira, ultima: c.ultima, orders: c.orders, subCnpjs: [c],
      }));
    }
    const map = new Map<string, RowVM>();
    for (const c of clientes) {
      const nkey = (c.nome ?? "").trim().toLowerCase() || c.key;
      let g = map.get(nkey);
      if (!g) { g = { key: `g:${nkey}`, nome: c.nome, cnpjs: [], multiNome: 0, vendedores: [], segmento: c.segmento, pedidos: 0, totalBRL: 0, primeira: null, ultima: null, orders: [], subCnpjs: [] }; map.set(nkey, g); }
      g.subCnpjs.push(c);
      if (c.cnpj && !g.cnpjs.includes(c.cnpj)) g.cnpjs.push(c.cnpj);
      for (const v of c.vendedores) if (!g.vendedores.includes(v)) g.vendedores.push(v);
      g.pedidos += c.pedidos; g.totalBRL += c.totalBRL; g.orders.push(...c.orders);
      if (c.primeira && (!g.primeira || c.primeira < g.primeira)) g.primeira = c.primeira;
      if (c.ultima && (!g.ultima || c.ultima > g.ultima)) { g.ultima = c.ultima; g.nome = c.nome; g.segmento = c.segmento; }
    }
    return Array.from(map.values());
  }, [clientes, agrupado]);

  const toggleSort = (col: SortCol) =>
    setSort((s) => (s.col === col ? { col, dir: s.dir === "asc" ? "desc" : "asc" } : { col, dir: (col === "nome" || col === "cnpj" || col === "canal" || col === "vendedor") ? "asc" : "desc" }));

  const rowsSorted = useMemo(() => {
    const dir = sort.dir === "asc" ? 1 : -1;
    const val = (r: RowVM): string | number => {
      switch (sort.col) {
        case "cnpj": return r.cnpjs.length > 1 ? `~${String(r.cnpjs.length).padStart(4, "0")}` : (r.cnpjs[0] ?? "zzzz");
        case "nome": return (r.nome ?? "").toLowerCase();
        case "canal": return r.segmento ?? "zzz";
        case "vendedor": return (r.vendedores[0] ?? "zzz").toLowerCase();
        case "pedidos": return r.pedidos;
        case "total": return r.totalBRL;
        case "primeira": return r.primeira ?? "";
        case "ultima": return r.ultima ?? "";
      }
    };
    return [...rowsVM].sort((a, b) => {
      const va = val(a), vb = val(b);
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir;
      return String(va).localeCompare(String(vb)) * dir;
    });
  }, [rowsVM, sort]);

  const nomesDistintos = useMemo(
    () => new Set(rows.filter((r) => r.contaPedido).map((r) => (r.customer_name ?? "").trim().toLowerCase()).filter(Boolean)).size,
    [rows],
  );
  const cnpjsDistintos = useMemo(() => new Set(clientes.map((c) => c.cnpj).filter(Boolean)).size, [clientes]);

  const download = (name: string, head: string[], lines: string[]) => {
    const csv = [head.join(","), ...lines].join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
  };
  const esc = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const exportCsv = () => {
    if (lista === "servicos") {
      const head = ["nota", "data", "tomador", "cnpj_cpf", "codigo_servico", "descarbonizacao", "valor", "situacao", "chave_acesso"];
      const lines = servicoRows.map((l) => [
        l.numero ?? "", l.emitida_em ?? "", l.tomador, l.doc ? fmtDoc(l.doc) : "",
        l.codigo ?? "", l.descarbonizacao ? "sim" : "não", l.valor,
        l.cancelada ? "cancelada" : "válida", l.chave ?? "",
      ].map(esc).join(","));
      download("comercial-descarbonizacao.csv", head, lines);
      return;
    }
    if (lista === "clientes") {
      const head = ["cnpjs", "cliente", "vendedor(es)", "canal", "pedidos", "total", "primeira_compra", "ultima_compra"];
      const lines = rowsSorted.map((r) => [
        r.cnpjs.map(fmtDoc).join(" | ") || "(sem doc)", r.nome, r.vendedores.join(" | ") || "—",
        r.segmento ? (CANAL_LABEL[r.segmento] ?? r.segmento) : "", r.pedidos, r.totalBRL, r.primeira, r.ultima,
      ].map(esc).join(","));
      download("comercial-clientes.csv", head, lines);
      return;
    }
    const head = ["pedido", "data", "cliente", "cnpj_cpf", "vendedor", "canal", "status", "nf", "nf_situacao", "venda", "frete", "total_nota", "conta_pedido", "conta_metrica", "origem"];
    // Exporta na ordem que está na tela — CSV em ordem diferente da
    // exibida faz quem conferiu na tela conferir de novo no Excel.
    const lines = rowsOrdenadas.map((o: ComercialOrderRow) => [
      o.order_number, diaDaVenda(o), o.customer_name, o.cnpj ? fmtDoc(o.cnpj) : "", o.vendedor_name,
      o.segmento ? (CANAL_LABEL[o.segmento] ?? o.segmento) : "",
      STATUS_LABEL[o.status ?? ""] ?? o.status ?? "", o.nf_numero ?? "", o.nf_situacao ?? "", o.total, o.frete, o.total_nota,
      o.contaPedido ? "sim" : "não", o.contaMetrica ? "sim" : "não",
      origemLabel(o).toLowerCase(),
    ].map(esc).join(","));
    download("comercial-fonte.csv", head, lines);
  };

  if (!canAdmin) return <main className="mx-auto max-w-6xl px-4 sm:px-6 py-8"><RestrictedNotice /></main>;

  const cnpjCell = (r: RowVM) => {
    if (r.cnpjs.length === 0) return <span className="text-muted-foreground">— (sem doc)</span>;
    if (r.cnpjs.length === 1) return <span className="font-mono text-xs">{fmtDoc(r.cnpjs[0])}</span>;
    return <CarboBadge variant="warning">{r.cnpjs.length} CNPJs</CarboBadge>;
  };

  return (
    <main className="p-3 sm:p-4 lg:p-6 board-fade-in">
      <div className="space-y-4 max-w-[1600px] mx-auto">
        <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4">
          <CarboPageHeader icon={Database} title="Dados Comerciais — Fonte" />
          <div className="flex w-full xl:w-auto min-w-0 flex-col items-end gap-2">
            <ComercialTabs />
            <ComercialFilterBar filters={filters} onChange={setFilters} />
          </div>
        </div>

        {/* Resumo — os cards são do que ESTÁ NA TELA, em qualquer aba. */}
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          {lista === "servicos" ? (
            <>
              <Tile icon={Wrench} label="Notas de serviço (válidas)" value={String(kpisServico.notas)} tone="text-cyan-500" />
              <Tile icon={DollarSign} label="R$ Total (NFS-e)" value={brl(kpisServico.totalBRL)} tone="text-carbo-green" />
              <Tile icon={Target} label="Ticket médio" value={brl(kpisServico.ticketMedio)} tone="text-violet-500" />
              <Tile icon={EyeOff} label="Canceladas" value={String(kpisServico.canceladas)} tone="text-amber-500" />
            </>
          ) : (
            <>
              <Tile icon={ShoppingCart} label={canal === "online" ? "Pedidos online (contam)" : "Pedidos internos (contam)"} value={String(kpis.totalPedidos)} tone="text-blue-500" />
              <Tile icon={DollarSign} label="R$ Vendas" value={brl(kpis.totalBRL)} tone="text-carbo-green" />
              <Tile icon={Target} label="Ticket médio" value={brl(kpis.ticketMedio)} tone="text-violet-500" />
              <Tile icon={EyeOff} label="Excluídos das métricas" value={String(kpis.excluidos)} tone="text-amber-500" />
            </>
          )}
        </div>

        {/* Modo de visão */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border p-1">
            {([
              ["pedidos",         "Pedidos internos",  ListOrdered],
              ["pedidos-online",  "Pedidos online",    Globe],
              ["descarbonizacao", "Descarbonização",   Wrench],
              ["clientes",        "Clientes internos", Users],
              ["clientes-online", "Clientes online",   Globe],
            ] as const).map(([k, l, Ico]) => (
              <button key={k} onClick={() => setView(k)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-2 sm:py-1.5 text-xs font-medium transition-colors ${view === k ? "bg-carbo-green/10 text-carbo-green" : "text-muted-foreground hover:bg-muted"}`}>
                <Ico className="h-3.5 w-3.5" /> {l}
              </button>
            ))}
          </div>
          {lista === "clientes" && (
            <>
              <Button variant={agrupado ? "default" : "outline"} size="sm" className="h-8" onClick={() => setAgrupado((v) => !v)}>
                <Layers className="h-3.5 w-3.5 mr-1" /> {agrupado ? "Agrupado por nome" : "Agrupar nomes iguais"}
              </Button>
              <p className="text-xs text-muted-foreground flex items-center gap-2">
                <Building2 className="h-3.5 w-3.5 text-carbo-green" />
                {agrupado
                  ? <><b className="text-foreground">{rowsVM.length}</b> grupos (por nome) · {cnpjsDistintos} CNPJs · {nomesDistintos} nomes</>
                  : <><b className="text-foreground">{cnpjsDistintos}</b> CNPJs · <b className="text-foreground">{nomesDistintos}</b> nomes distintos · {data?.totalPedidos ?? 0} pedidos</>}
              </p>
            </>
          )}
        </div>

        {/* Controles da tabela */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente ou nº do pedido…" className="pl-9 h-9" />
          </div>
          {/* O seletor de status lista os status de `carboze_orders`. Na aba de
              serviço ele não significa nada — uma NFS-e é válida ou cancelada,
              e isso já é coluna. Filtro que não filtra é pior que filtro
              ausente: quem escolhe uma opção e não vê mudança conclui que a
              tela está quebrada. */}
          {lista !== "servicos" && (
            <Select value={statusFiltro} onValueChange={setStatusFiltro}>
              <SelectTrigger className="h-9 w-44 text-xs"><SelectValue placeholder="Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os status</SelectItem>
                {statuses.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Button variant={soMetricas ? "default" : "outline"} size="sm" className="h-9" onClick={() => setSoMetricas((v) => !v)}>
            <EyeOff className="h-3.5 w-3.5 mr-1" /> Só os que contam métrica
          </Button>
          <Button variant="outline" size="sm" className="h-9"
                  onClick={exportCsv}
                  disabled={lista === "servicos" ? !servicoRows.length : lista === "pedidos" ? !rows.length : !rowsSorted.length}>
            <Download className="h-3.5 w-3.5 mr-1" /> Exportar CSV
          </Button>
          <p className="text-xs text-muted-foreground ml-auto">
            {lista === "servicos" ? `${servicoRows.length} de ${servicos?.linhas.length ?? 0} notas`
              : lista === "pedidos" ? `${rows.length} de ${data?.totalRows ?? 0} linhas`
              : `${rowsSorted.length} ${agrupado ? "grupos" : "clientes"}`}
          </p>
        </div>

        {/* Ações em massa — só na aba Pedidos e só com algo selecionado. */}
        {lista === "pedidos" && selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-carbo-green/40 bg-carbo-green/[0.06] px-3 py-2">
            <span className="text-sm font-semibold">
              {selectedIds.size} pedido{selectedIds.size > 1 ? "s" : ""} selecionado{selectedIds.size > 1 ? "s" : ""}
            </span>

            <div className="flex items-center gap-1.5">
              <Select value={bulkSeg} onValueChange={setBulkSeg}>
                <SelectTrigger className="h-8 w-[170px] text-xs"><SelectValue placeholder="Classificar canal…" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="consumo">Consumo (B2B)</SelectItem>
                  <SelectItem value="revenda">Revenda (PDV)</SelectItem>
                  <SelectItem value="online">On-line</SelectItem>
                  <SelectItem value="none">Não classificado</SelectItem>
                </SelectContent>
              </Select>
              <Button size="sm" className="h-8" disabled={!bulkSeg || bulkBusy} onClick={aplicarCanal}>
                {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Aplicar"}
              </Button>
            </div>

            <div className="flex items-center gap-1.5">
              <Select value={bulkVend} onValueChange={setBulkVend}>
                <SelectTrigger className="h-8 w-[190px] text-xs"><SelectValue placeholder="Atribuir vendedor…" /></SelectTrigger>
                <SelectContent>
                  {(vendedores ?? []).filter((v) => v.is_vendedor).map((v) => (
                    <SelectItem key={v.id} value={v.id}>{v.full_name || v.id}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" className="h-8" disabled={!bulkVend || bulkBusy} onClick={aplicarVendedor}>
                {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Aplicar"}
              </Button>
            </div>

            <Button variant="ghost" size="sm" className="h-8 ml-auto" onClick={() => setSelectedIds(new Set())}>
              Limpar seleção
            </Button>
          </div>
        )}

        {/* Falha de consulta NÃO pode virar "nenhum resultado" — foi assim que
            uma view faltando deixou a tela em branco sem dizer o motivo. */}
        {(lista === "servicos" ? errServicos : error) && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/[0.06] px-3 py-2.5 text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-destructive" />
            <div>
              <p className="font-semibold text-destructive">
                {lista === "servicos" ? "Não foi possível carregar as notas de serviço" : "Não foi possível carregar os pedidos"}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {((lista === "servicos" ? errServicos : error) as { message?: string })?.message ?? "Erro desconhecido"}
              </p>
            </div>
          </div>
        )}

        {/* Tabela */}
        <CarboCard className="p-2 sm:p-6">
          <CarboCardContent className="p-0 overflow-x-auto">
            {(lista === "servicos" ? errServicos : error) ? null : (lista === "servicos" ? loadingServicos : isLoading) ? (
              <p className="text-sm text-muted-foreground py-10 text-center">Carregando…</p>
            ) : lista === "servicos" ? (
              servicoRows.length === 0 ? (
                <p className="text-sm text-muted-foreground py-10 text-center">Nenhuma nota de serviço para os filtros atuais.</p>
              ) : (
              <CaixaTabela className="overflow-x-auto"><table className="w-full min-w-[860px] text-sm">
                <thead className="sticky top-0 bg-board-surface">
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <SortTh col="nota"     label="Nota"     sort={servSort} onSort={toggleServSort} />
                    <SortTh col="data"     label="Emissão"  sort={servSort} onSort={toggleServSort} />
                    <SortTh col="cliente"  label="Tomador"  sort={servSort} onSort={toggleServSort} />
                    <th className="px-3 py-2 font-medium">CNPJ / CPF</th>
                    <SortTh col="codigo"   label="Serviço"  sort={servSort} onSort={toggleServSort} />
                    <th className="px-3 py-2 font-medium">Canal</th>
                    <SortTh col="situacao" label="Situação" sort={servSort} onSort={toggleServSort} />
                    <SortTh col="valor"    label="Valor"    sort={servSort} onSort={toggleServSort} align="right" />
                    <th className="px-3 py-2 font-medium text-center">Conta?</th>
                  </tr>
                </thead>
                <tbody>
                  {servicoRows.slice(0, 500).map((l) => (
                    <tr key={`${l.nsu}`} className={`border-b last:border-0 hover:bg-accent/40 ${l.cancelada ? "opacity-50" : ""}`}>
                      <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{l.numero || "—"}</td>
                      <td className="px-3 py-2 text-xs whitespace-nowrap text-muted-foreground">{fmtDay(l.emitida_em)}</td>
                      <td className="px-3 py-2 max-w-[240px] truncate">{l.tomador}</td>
                      <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{l.doc ? fmtDoc(l.doc) : <span className="text-muted-foreground">—</span>}</td>
                      {/* O código nacional aparece CRU ao lado do rótulo: é ele
                          que separa descarbonização de comissão, e um código
                          novo tem de ficar visível em vez de virar "outros"
                          sem ninguém notar. */}
                      <td className="px-3 py-2 text-xs whitespace-nowrap text-muted-foreground">{l.codigo || "—"}</td>
                      <td className="px-3 py-2">
                        {l.descarbonizacao
                          ? <CarboBadge variant="info" size="sm">Descarbonização</CarboBadge>
                          : <CarboBadge variant="secondary" size="sm">Outro serviço</CarboBadge>}
                      </td>
                      <td className="px-3 py-2">
                        {l.cancelada
                          ? <CarboBadge variant="destructive" size="sm">Cancelada</CarboBadge>
                          : <CarboBadge variant="success" size="sm">Válida</CarboBadge>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium">{brl(l.valor)}</td>
                      <td className="px-3 py-2 text-center">
                        {l.cancelada
                          ? <CarboBadge variant="secondary">Não conta</CarboBadge>
                          : <CarboBadge variant="success">Conta</CarboBadge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></CaixaTabela>
              )
            ) : lista === "pedidos" ? (
              rows.length === 0 ? (
                <p className="text-sm text-muted-foreground py-10 text-center">Nenhuma linha para os filtros atuais.</p>
              ) : (
              <CaixaTabela className="overflow-x-auto"><table className="w-full min-w-[860px] text-sm">
                <thead className="sticky top-0 bg-board-surface">
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="pl-3 pr-1 py-2 w-8">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todos os pedidos visíveis"
                        className="h-4 w-4 cursor-pointer accent-carbo-green align-middle"
                        checked={visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id))}
                        ref={(el) => { if (el) el.indeterminate = selectedIds.size > 0 && !visibleIds.every((id) => selectedIds.has(id)); }}
                        onChange={(e) => setSelectedIds(e.target.checked ? new Set(visibleIds) : new Set())}
                      />
                    </th>
                    <SortTh col="pedido"   label="Pedido"   sort={pedSort} onSort={togglePedSort} />
                    <SortTh col="data"     label="Data"     sort={pedSort} onSort={togglePedSort} />
                    <SortTh col="cliente"  label="Cliente"  sort={pedSort} onSort={togglePedSort} />
                    <SortTh col="vendedor" label="Vendedor" sort={pedSort} onSort={togglePedSort} />
                    <SortTh col="canal"    label="Canal"    sort={pedSort} onSort={togglePedSort} />
                    <SortTh col="status"   label="Status"   sort={pedSort} onSort={togglePedSort} />
                    <SortTh col="total"    label="Venda"    sort={pedSort} onSort={togglePedSort} align="right" />
                    <SortTh col="conta"    label="Conta?"   sort={pedSort} onSort={togglePedSort} align="center" />
                    <SortTh col="origem"   label="Origem"   sort={pedSort} onSort={togglePedSort} />
                    <th className="px-3 py-2 font-medium text-center">Editar</th>
                  </tr>
                </thead>
                <tbody>
                  {rowsOrdenadas.slice(0, 500).map((o) => (
                    <tr key={o.id} className={`border-b last:border-0 hover:bg-accent/40 ${!o.contaPedido ? "opacity-50" : ""} ${selectedIds.has(o.id) ? "bg-carbo-green/[0.07]" : ""}`}>
                      <td className="pl-3 pr-1 py-2">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar pedido ${o.order_number || ""}`}
                          className="h-4 w-4 cursor-pointer accent-carbo-green align-middle"
                          checked={selectedIds.has(o.id)}
                          onChange={() => toggleId(o.id)}
                        />
                      </td>
                      <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{o.order_number || "—"}</td>
                      <td className="px-3 py-2 text-xs whitespace-nowrap text-muted-foreground" title={`Criado em ${fmtDateTime(o.created_at)}`}>{fmtDia(diaDaVenda(o))}</td>
                      <td className="px-3 py-2 max-w-[200px] truncate">{o.customer_name || "—"}</td>
                      <td className="px-3 py-2 max-w-[140px] truncate text-muted-foreground">{o.vendedor_name || "—"}</td>
                      <td className="px-3 py-2">{canalBadge(o.segmento)}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <CarboBadge variant={STATUS_VARIANT[o.status ?? ""] ?? "secondary"} size="sm">
                            {STATUS_LABEL[o.status ?? ""] ?? o.status ?? "—"}
                          </CarboBadge>
                          {/* NF ao lado do status: é a informação que diz se o
                              pedido virou faturamento de verdade. */}
                          {o.nf_numero && (
                            <span
                              title={o.nf_situacao ?? undefined}
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                o.nf_valida
                                  ? "bg-carbo-green/10 text-carbo-green"
                                  : "bg-destructive/10 text-destructive"}`}
                            >
                              <FileText className="h-3 w-3" />
                              NF {o.nf_numero}
                              {!o.nf_valida && ` · ${o.nf_situacao}`}
                            </span>
                          )}
                        </div>
                        {o.motivoFora && (
                          <span className="mt-0.5 block text-[10px] text-muted-foreground">
                            {MOTIVO_FORA[o.motivoFora] ?? o.motivoFora}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium"
                          title={o.frete > 0 ? `Nota ${brl(o.total_nota)} · frete ${brl(o.frete)}` : undefined}>{brl(o.total || 0)}</td>
                      <td className="px-3 py-2 text-center">
                        {o.contaMetrica
                          ? <CarboBadge variant="success">Conta</CarboBadge>
                          : <CarboBadge variant={o.contaPedido ? "warning" : "secondary"}>Não conta</CarboBadge>}
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{origemLabel(o)}</td>
                      <td className="px-3 py-2 text-center">
                        <button onClick={() => openEdit(o)} title="Editar canal e origem"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></CaixaTabela>
              )
            ) : (
              rowsSorted.length === 0 ? (
                <p className="text-sm text-muted-foreground py-10 text-center">Nenhum cliente para os filtros atuais.</p>
              ) : (
              <CaixaTabela className="overflow-x-auto"><table className="w-full min-w-[860px] text-sm">
                <thead className="sticky top-0 bg-board-surface">
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <SortTh col="cnpj" label={agrupado ? "CNPJ(s)" : "CNPJ / CPF"} sort={sort} onSort={toggleSort} />
                    <SortTh col="nome" label="Cliente" sort={sort} onSort={toggleSort} />
                    <SortTh col="vendedor" label="Vendedor dono" sort={sort} onSort={toggleSort} />
                    <SortTh col="canal" label="Canal" sort={sort} onSort={toggleSort} />
                    <SortTh col="pedidos" label="Pedidos" sort={sort} onSort={toggleSort} align="center" />
                    <SortTh col="total" label="Total" sort={sort} onSort={toggleSort} align="right" />
                    <SortTh col="primeira" label="1ª compra" sort={sort} onSort={toggleSort} />
                    <SortTh col="ultima" label="Última compra" sort={sort} onSort={toggleSort} />
                    <th className="px-3 py-2 font-medium text-right">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {rowsSorted.slice(0, 500).map((r) => {
                    const dias = diasDesde(r.ultima);
                    return (
                      <tr key={r.key} className="border-b last:border-0 hover:bg-accent/40 cursor-pointer" onClick={() => setDetail(r)}>
                        <td className="px-3 py-2 whitespace-nowrap">{cnpjCell(r)}</td>
                        <td className="px-3 py-2 max-w-[220px]">
                          <span className="truncate block">{r.nome || "—"}</span>
                          {!agrupado && r.multiNome > 1 && <span className="text-[10px] text-amber-500">{r.multiNome} nomes diferentes no mesmo doc</span>}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          {r.vendedores.length === 0 ? <span className="text-muted-foreground">—</span> : r.vendedores.map((v) => <div key={v} className="whitespace-nowrap">{v}</div>)}
                        </td>
                        <td className="px-3 py-2">{canalBadge(r.segmento)}</td>
                        <td className="px-3 py-2 text-center tabular-nums font-medium">{r.pedidos}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-medium">{brl(r.totalBRL)}</td>
                        <td className="px-3 py-2 text-xs whitespace-nowrap text-muted-foreground">{fmtDay(r.primeira)}</td>
                        <td className="px-3 py-2 text-xs whitespace-nowrap">{fmtDay(r.ultima)}{dias != null && <span className="text-[10px] text-muted-foreground ml-1">({dias === 0 ? "hoje" : `há ${dias}d`})</span>}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <FollowupCell row={r} pending={pendingKey === r.key} onCreate={onCreateFollowup} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></CaixaTabela>
              )
            )}
          </CarboCardContent>
        </CarboCard>
        {lista === "pedidos" && rows.length > 500 && <p className="text-xs text-muted-foreground text-center">Mostrando 500 de {rows.length}.</p>}
        {lista === "clientes" && rowsSorted.length > 500 && <p className="text-xs text-muted-foreground text-center">Mostrando 500 de {rowsSorted.length}.</p>}
      </div>

      {/* Detalhe — pedidos, CNPJs do grupo, datas (para follow-up). */}
      {/* Editar Canal + Origem do pedido (gestor) */}
      <Dialog open={!!editRow} onOpenChange={(o) => !o && setEditRow(null)}>
        <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar pedido {editRow?.order_number || ""}</DialogTitle>
          </DialogHeader>
          {editRow && (
            <div className="space-y-4 pt-1">
              <p className="text-xs text-muted-foreground truncate">{editRow.customer_name || "—"}</p>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Canal</label>
                <Select value={editSeg} onValueChange={setEditSeg}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Não classificado</SelectItem>
                    <SelectItem value="consumo">Consumo (B2B)</SelectItem>
                    <SelectItem value="revenda">Revenda (PDV)</SelectItem>
                    <SelectItem value="online">On-line</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Origem</label>
                <Select value={editOri} onValueChange={setEditOri}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Automática ({editRow.external_ref?.startsWith("bling-") ? "Bling" : "Manual"})</SelectItem>
                    <SelectItem value="manual">Manual</SelectItem>
                    <SelectItem value="bling">Bling</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="ghost" onClick={() => setEditRow(null)} disabled={savingEdit}>Cancelar</Button>
                <Button onClick={saveEdit} disabled={savingEdit}>
                  {savingEdit ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salvar"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
          {detail && (() => {
            const r = detail;
            const ordersSorted = [...r.orders].sort((a, b) => diaDaVenda(b).localeCompare(diaDaVenda(a)) || (b.created_at ?? "").localeCompare(a.created_at ?? ""));
            const dias = diasDesde(r.ultima);
            const multiCnpj = r.cnpjs.length > 1;
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 flex-wrap"><span>{r.nome || "—"}</span>{canalBadge(r.segmento)}</DialogTitle>
                  <p className="text-xs text-muted-foreground font-mono">
                    {r.cnpjs.length === 0 ? "— (sem documento)" : r.cnpjs.length === 1 ? fmtDoc(r.cnpjs[0]) : `${r.cnpjs.length} CNPJs agrupados por nome`}
                  </p>
                </DialogHeader>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="rounded-lg border p-2"><p className="text-[11px] text-muted-foreground">Pedidos</p><p className="text-lg font-bold tabular-nums">{r.pedidos}</p></div>
                  <div className="rounded-lg border p-2"><p className="text-[11px] text-muted-foreground">Total</p><p className="text-lg font-bold tabular-nums">{brl(r.totalBRL)}</p></div>
                  <div className="rounded-lg border p-2"><p className="text-[11px] text-muted-foreground">Ticket médio</p><p className="text-lg font-bold tabular-nums">{brl(r.pedidos ? r.totalBRL / r.pedidos : 0)}</p></div>
                  <div className="rounded-lg border p-2"><p className="text-[11px] text-muted-foreground">Última compra</p><p className="text-sm font-bold">{fmtDay(r.ultima)}{dias != null && <span className="block text-[10px] font-normal text-muted-foreground">{dias === 0 ? "hoje" : `há ${dias} dias`}</span>}</p></div>
                </div>

                {r.vendedores.length > 0 && (
                  <p className="text-xs text-muted-foreground">Vendedor(es): <b className="text-foreground">{r.vendedores.join(" · ")}</b></p>
                )}

                {/* Quando é grupo de nome com vários CNPJs, mostra o desdobramento. */}
                {multiCnpj && (
                  <div>
                    <p className="text-xs font-semibold mb-1">CNPJs neste grupo ({r.cnpjs.length})</p>
                    <div className="rounded-lg border divide-y">
                      {r.subCnpjs.slice().sort((a, b) => b.totalBRL - a.totalBRL).map((c) => (
                        <div key={c.key} className="flex items-center justify-between px-3 py-1.5 text-xs">
                          <span className="font-mono">{c.cnpj ? fmtDoc(c.cnpj) : "— (sem doc)"}</span>
                          <span className="text-muted-foreground">{c.pedidos} ped. · {brl(c.totalBRL)} · última {fmtDay(c.ultima)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Pedidos (com CNPJ por linha — dá pra ver os documentos diferentes). */}
                <CaixaTabela className="rounded-lg border overflow-x-auto">
                  <table className="w-full min-w-[520px] text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs text-muted-foreground bg-muted/30">
                        <th className="px-3 py-2 font-medium">Pedido</th>
                        <th className="px-3 py-2 font-medium">Data</th>
                        {multiCnpj && <th className="px-3 py-2 font-medium">CNPJ</th>}
                        <th className="px-3 py-2 font-medium text-right">Total</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ordersSorted.map((o, i) => (
                        <tr key={o.id} className="border-b last:border-0">
                          <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{o.order_number || "—"}{i === 0 && <span className="ml-1 text-[9px] font-semibold text-carbo-green">último</span>}</td>
                          <td className="px-3 py-2 text-xs whitespace-nowrap text-muted-foreground" title={`Criado em ${fmtDateTime(o.created_at)}`}>{fmtDia(diaDaVenda(o))}</td>
                          {multiCnpj && <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">{o.cnpj ? fmtDoc(o.cnpj) : "—"}</td>}
                          <td className="px-3 py-2 text-right tabular-nums font-medium"
                          title={o.frete > 0 ? `Nota ${brl(o.total_nota)} · frete ${brl(o.frete)}` : undefined}>{brl(o.total || 0)}</td>
                          <td className="px-3 py-2 text-xs">{o.status || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CaixaTabela>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Escolher vendedor — só quando o último pedido não tem vendedor. */}
      <Dialog open={!!vendDialog} onOpenChange={(o) => !o && setVendDialog(null)}>
        <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Escolher vendedor do follow-up</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Último pedido de <b className="text-foreground">{vendDialog?.nome || "—"}</b> sem vendedor.
          </p>
          <Select value={vendSel} onValueChange={setVendSel}>
            <SelectTrigger className="h-9"><SelectValue placeholder="Selecione o vendedor…" /></SelectTrigger>
            <SelectContent>
              {(vendedores ?? []).filter((v) => v.is_vendedor).map((v) => (
                <SelectItem key={v.id} value={v.id}>{v.full_name || v.id}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setVendDialog(null)}>Cancelar</Button>
            <Button
              size="sm"
              disabled={!vendSel || (!!pendingKey && pendingKey === vendDialog?.key)}
              onClick={() => vendDialog && runCreate(vendDialog, vendSel)}
            >
              {pendingKey && pendingKey === vendDialog?.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Criar follow-up"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
