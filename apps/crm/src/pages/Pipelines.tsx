import { FiltrosCelular, FAIXA_KPI_CELULAR } from "@/components/FiltrosCelular";
import { useState, useMemo, useEffect } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useParamUrl, ErroDeLeitura } from "@carbo/shell";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboKPI } from "@/components/ui/carbo-kpi";
import { CarboButton } from "@/components/ui/carbo-button";
import { CarboCard, CarboCardContent } from "@/components/ui/carbo-card";
import { CarboSearchInput } from "@/components/ui/carbo-input";
import { CarboSkeleton } from "@/components/ui/CarboSkeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Plus, Users, TrendingUp, AlertTriangle, Flame, LayoutGrid, List, KanbanSquare } from "lucide-react";
import { useCRMLeads, useAllCRMLeads, useCRMStats, useAdvanceLeadStage, useMarkLeadLost, useCRMLeadsRealtime } from "@/hooks/useCRMLeads";
import { useRepassarLead } from "@/hooks/useRepasse";
import { useLeadPorId } from "@/hooks/useLeadPorId";
import { useVendedoresDir } from "@/hooks/useVendas";
import { useAuth } from "@/contexts/AuthContext";
import { KanbanBoard } from "@/components/crm/KanbanBoard";
import { LeadCard, type LeadOwner } from "@/components/crm/LeadCard";
import { LeadForm } from "@/components/crm/LeadForm";
import { DealDetail } from "@/components/crm/DealDetail";
import { AcaoPosMove } from "@/components/crm/AcaoPosMove";
import {
  FUNNEL_CONFIG, getStagesForFunnel, getNextStage, getCloseReasons,
  WON_STAGES, LOST_STAGES, HANDOFF_STAGES, isLostStage, isHandoffStage,
  isTerminalStage, isWonStage, esperaValida, esperaVencida,
} from "@/types/crm";

const hojeISO = () => new Date().toISOString().slice(0, 10);
import type { FunnelType, CRMLead } from "@/types/crm";
import { toast } from "sonner";
import { playMoveSuccess } from "@/lib/sfx";
import { SEGMENTS, segmentOf, isFunilDeSdr } from "@/types/crm";
import { FUNIS_VISIVEIS, FUNIL_PADRAO, USA_SEGMENTO, MOSTRA_QUENTES_E_TENTATIVAS, FUNIL_ASSISTENTE, telaDoFunil } from "@/lib/funisDoApp";

// Só as pipelines vivas viram aba. As antigas seguem em FUNNEL_CONFIG para
// resolver nome/ícone de histórico e links antigos.
const FUNNELS = FUNIS_VISIVEIS.map((id) => FUNNEL_CONFIG[id]);

// Estágios normalizados para a visão "Todos" (funis têm estágios diferentes).
const NORMALIZED = [
  { id: "novo", label: "Novos", color: "#94A3B8",
    match: ["a_contatar", "novo", "prospeccao", "a_reativar"] },
  { id: "andamento", label: "Em andamento", color: "#F59E0B",
    match: ["tentativa_1", "tentativa_2", "contatado", "contato", "qualificado", "apresentacao",
            "diagnostico", "poc", "visita_agendada", "reagendar", "cadencia", "conectado",
            "reuniao", "nutricao", "reengajado"] },
  { id: "negociacao", label: "Negociação / Proposta", color: "#3B82F6",
    match: ["em_negociacao", "negociacao", "orcamento", "proposta", "proposta_tecnica",
            "formalizacao", "contrato", "pedido_inicial", "oferta"] },
  { id: "ganho", label: "Ganhos", color: "#22C55E", match: [...WON_STAGES] },
  { id: "perdido", label: "Perdidos", color: "#EF4444", match: [...LOST_STAGES] },
  // `repassado` tinha balde próprio nenhum e caía em "Ganhos": o card do SDR
  // contava como venda fechada. Agora tem o seu.
  { id: "repassado", label: "Repassados", color: "#8B5CF6", match: [...HANDOFF_STAGES] },
];
const normalizeStage = (stage: string) => NORMALIZED.find((n) => n.match.includes(stage))?.id ?? "andamento";

// ── Visão "Todos os funis": mesmo card do pipeline + linha de origem ───────
const leadOwnerId = (l: CRMLead) =>
  (l as { assigned_to?: string | null; created_by?: string | null }).assigned_to ??
  (l as { created_by?: string | null }).created_by ?? "";

function AllFunnelsBoard({ leads, ownersById, onLeadClick, onAdvance, onMarkLost }: {
  leads: CRMLead[];
  ownersById: Record<string, LeadOwner>;
  onLeadClick: (l: CRMLead) => void;
  onAdvance: (l: CRMLead) => void;
  onMarkLost: (l: CRMLead) => void;
}) {
  const byCol = useMemo(() => {
    const map: Record<string, CRMLead[]> = {};
    for (const n of NORMALIZED) map[n.id] = [];
    for (const l of leads) (map[normalizeStage(l.stage)] ||= []).push(l);
    return map;
  }, [leads]);

  return (
    // Colunas se adaptam à largura da tela (5 estágios normalizados).
    <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {NORMALIZED.map((col) => {
        const items = byCol[col.id] ?? [];
        return (
          <div key={col.id} className="rounded-2xl border border-border bg-[hsl(var(--kanban-col))] flex flex-col min-h-[200px] max-h-[calc(100vh-280px)]">
            {/* Header da coluna com faixa de cor */}
            <div className="rounded-t-2xl px-3 py-2.5 border-b border-border" style={{ background: col.color + "12" }}>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-semibold">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: col.color }} /> {col.label}
                </span>
                <span className="text-xs font-bold tabular-nums rounded-full px-2 py-0.5" style={{ background: col.color + "20", color: col.color }}>{items.length}</span>
              </div>
            </div>
            {/* Cards — idênticos aos do pipeline, com a linha de origem do funil */}
            <div className="flex-1 overflow-y-auto p-2 space-y-2">
              {items.map((lead) => {
                const cfg = FUNNEL_CONFIG[lead.funnel_type as FunnelType];
                return (
                  <LeadCard
                    key={lead.id}
                    lead={lead}
                    funnelType={lead.funnel_type as FunnelType}
                    owner={lead.origin_lead_id && !lead.assigned_to
                      ? undefined
                      : ownersById[leadOwnerId(lead)]}
                    repassadoPor={lead.origin_lead_id
                      ? (ownersById[lead.created_by ?? ""]?.name ?? null)
                      : null}
                    originFunnel={cfg ? { icon: cfg.icon, name: cfg.shortName, color: cfg.color } : undefined}
                    onClick={onLeadClick}
                    onAdvance={onAdvance}
                    onMarkLost={onMarkLost}
                  />
                );
              })}
              {items.length === 0 && (
                <div className="flex flex-col items-center justify-center gap-1 py-10 text-center">
                  <div className="h-8 w-8 rounded-full border-2 border-dashed border-muted-foreground/20" />
                  <p className="text-[11px] text-muted-foreground/50">Sem leads</p>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const FUNNEL_IDS = FUNNELS.map((f) => f.id as string);

// Botão-aba de um funil, com contagem de leads (escopo já resolvido no query).
function FunnelTab({ active, onClick, icon, label, count, color, loading }: {
  active: boolean; onClick: () => void; icon?: string; label: string; count: number | string; color?: string; loading?: boolean;
}) {
  const accent = color ?? "#22C55E";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group inline-flex items-center gap-2 rounded-lg border px-3 h-9 text-sm font-medium transition-colors ${
        active ? "text-foreground" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
      }`}
      style={active ? { borderColor: accent, background: accent + "14" } : undefined}
    >
      {icon && <span className="text-[15px] leading-none">{icon}</span>}
      <span className="truncate max-w-[140px]">{label}</span>
      <span
        className={`ml-0.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-xs font-bold tabular-nums ${
          active ? "" : "bg-muted text-muted-foreground group-hover:bg-background"
        }`}
        style={active ? { background: accent + "26", color: accent } : undefined}
      >
        {loading ? "…" : count}
      </span>
    </button>
  );
}

/**
 * `/funis` e as telas de um funil só (`/assistente/parceiros`). Com `funilFixo`
 * o quadro é o mesmo, sem a escolha de funil e sem cadastro à mão: quem cria o
 * card é o assistente.
 *
 * Link do Admin e link antigo dizem `/funis?funil=f16` — cai na tela certa.
 */
export default function Pipelines({ funilFixo }: { funilFixo?: FunnelType }) {
  const [sp] = useSearchParams();
  if (!funilFixo && sp.get("funil") === FUNIL_ASSISTENTE) {
    return <Navigate to={`${telaDoFunil(FUNIL_ASSISTENTE)}?${sp.toString()}`} replace />;
  }
  return <Quadro funilFixo={funilFixo} />;
}

function Quadro({ funilFixo }: { funilFixo?: FunnelType }) {
  // Funil ativo vem da URL (?funil=…): "todos" mostra o consolidado, ou um funil
  // específico. Default: f13 (Comercial Expansão), que absorveu as 9 antigas.
  const [searchParams, setSearchParams] = useSearchParams();
  const funilParam = searchParams.get("funil");
  // Link direto para um card (a lista de esquecidos do Admin manda assim). O
  // board só tem em mãos os leads do funil aberto, então um card de outro
  // funil — ou arquivado, que a RLS esconde — não estaria na lista. Busca pelo
  // id e abre o detalhe.
  const leadParam = searchParams.get("lead");
  // Link antigo (?funil=f3) apontaria pra uma pipeline sem aba e sem leads —
  // cai na Comercial Expansão, que é pra onde aqueles leads foram.
  const funil = (funilFixo ?? (funilParam === "todos" || (funilParam && FUNNEL_IDS.includes(funilParam))
    ? funilParam
    : FUNIL_PADRAO)) as FunnelType | "todos";
  // ⚠️ Parte de `window.location.search`, não do `prev`: no RR 6.30 o `prev`
  // é o do último render, e duas gravações no mesmo clique se apagariam (ver
  // `useParamUrl`). Push: o Voltar desfaz a troca de funil.
  const setFunil = (v: string) => {
    const n = new URLSearchParams(window.location.search); n.set("funil", v);
    setSearchParams(n);
  };

  // Busca, etapa, vendedor, situação e modo de exibição moram na URL — F5 e
  // link compartilhado mantêm o recorte. Busca com `replace` (uma entrada no
  // histórico por letra faria o Voltar apagar a busca letra a letra).
  const [searchQuery, setSearchQuery] = useParamUrl("busca", "", { replace: true });
  const [stageFilter, setStageFilter] = useParamUrl("etapa", "all");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formStage, setFormStage] = useState<string | undefined>(undefined);
  const [lostDialogLead, setLostDialogLead] = useState<CRMLead | null>(null);
  // Começa VAZIO de propósito. Vinha pré-marcado como "Preço" — o primeiro item
  // da lista — e quem só clicava em "Confirmar" gravava Preço sem ter escolhido.
  // A base de motivos de perda estava sendo fabricada por inércia de clique.
  const [lostReason, setLostReason] = useState<string>("");
  const [acao, setAcao] = useState<{ lead: CRMLead; tipo: "orcamento" | "ganho" } | null>(null);
  const [repasseLead, setRepasseLead] = useState<CRMLead | null>(null);
  const [repasseNota, setRepasseNota] = useState("");
  const [drawerLead, setDrawerLead] = useState<CRMLead | null>(null);
  const leadDoLink = useLeadPorId(leadParam);

  // ── Todo card tem endereço próprio ────────────────────────────────────────
  //
  // O card aberto vira `?lead=<id>` na URL, e a URL é a fonte da verdade sobre
  // qual card está aberto. Isso é o que permite copiar o endereço da barra e
  // mandar para alguém: quem abrir cai no MESMO card, mesmo que ele esteja em
  // outro funil ou arquivado (o useLeadPorId busca por id, sem depender de o
  // card estar na lista carregada).
  //
  // Antes o `?lead=` só era LIDO — quem clicava num card não ganhava endereço
  // nenhum, e o efeito ainda APAGAVA o parâmetro depois de abrir. O apagamento
  // existia para que fechar o card e recarregar não o reabrisse; agora isso é
  // resolvido na origem, porque fechar remove o parâmetro.
  //
  // `replace: false` de propósito: o Voltar do navegador fecha o card, que é o
  // que qualquer pessoa espera depois de abrir uma coisa.
  const abrirCard = (lead: CRMLead) => {
    setDrawerLead(lead);
    const n = new URLSearchParams(window.location.search); n.set("lead", lead.id);
    setSearchParams(n);
  };
  const fecharCard = () => {
    setDrawerLead(null);
    const n = new URLSearchParams(window.location.search); n.delete("lead");
    setSearchParams(n, { replace: true });
  };
  // Link direto (ou Voltar/Avançar do navegador) → abre o card que a URL pede.
  useEffect(() => {
    if (!leadParam) { setDrawerLead(null); return; }
    if (drawerLead?.id === leadParam) return;
    if (leadDoLink.data?.lead) setDrawerLead(leadDoLink.data.lead);
  }, [leadParam, leadDoLink.data]); // eslint-disable-line react-hooks/exhaustive-deps
  // `?ver=lista` (o quadro é o padrão e não vai para a URL). "list" é o valor
  // ANTIGO, em inglês (até 29/10/2026): link velho continua abrindo a lista.
  const [viewModeUrl, setViewModeUrl] = useParamUrl("ver", "quadro");
  const viewMode = (viewModeUrl === "lista" || viewModeUrl === "list" ? "list" : "kanban") as "kanban" | "list";
  const setViewMode = (v: "kanban" | "list") => setViewModeUrl(v === "list" ? "lista" : "quadro");
  const [vendedorFilter, setVendedorFilter] = useParamUrl("vendedor", "all");
  // Chips de situação. Respondem "o que exige a MINHA atenção agora?", que é
  // uma pergunta diferente de "em que etapa está?" — por isso filtro, e não
  // coluna.
  type Situacao = "all" | "meus" | "aguardando" | "sem_passo" | "vencido";
  const [situacaoUrl, setSituacao] = useParamUrl("situacao", "all");
  const situacao = situacaoUrl as Situacao;
  // Segmento: multi-seleção. O vendedor que só cuida de PDV volta ao CRM já no
  // mundo dele — é o que faz a fusão das pipelines não parecer perda de foco.
  // Na URL como `?segmento=a,b` (até 29/10/2026 era `?seg=`, ainda lido). O
  // localStorage só dá o valor INICIAL quando o link não diz nada.
  const SEG_KEY = "crm:segmentos";
  const [segFilter, setSegFilter] = useState<string[]>(() => {
    const fromUrl = searchParams.get("segmento") ?? searchParams.get("seg");
    if (fromUrl) return fromUrl.split(",").filter(Boolean);
    // O filtro lembrado é o de Funis: aplicado aqui, esconderia card da fila.
    if (funilFixo) return [];
    try { return JSON.parse(localStorage.getItem(SEG_KEY) || "[]") as string[]; } catch { return []; }
  });
  const toggleSeg = (id: string) => setSegFilter((prev) => {
    const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
    if (!funilFixo) try { localStorage.setItem(SEG_KEY, JSON.stringify(next)); } catch { /* ok */ }
    const sp = new URLSearchParams(window.location.search);
    sp.delete("seg");
    next.length ? sp.set("segmento", next.join(",")) : sp.delete("segmento");
    setSearchParams(sp, { replace: true });
    return next;
  });
  const limparSeg = () => {
    setSegFilter([]);
    if (!funilFixo) try { localStorage.setItem(SEG_KEY, "[]"); } catch { /* ok */ }
    const sp = new URLSearchParams(window.location.search); sp.delete("seg"); sp.delete("segmento");
    setSearchParams(sp, { replace: true });
  };
  const { isGestor, user } = useAuth();
  const { data: vendedoresDir = [] } = useVendedoresDir();
  const ownersById = useMemo(
    () => Object.fromEntries(vendedoresDir.map((v) => [v.id, { id: v.id, name: v.full_name, avatar_url: v.avatar_url }])),
    [vendedoresDir],
  );

  const isAll = funil === "todos";
  const ft = (isAll ? FUNIL_PADRAO : funil) as FunnelType;

  const { data: funnelLeads = [], isLoading: l1, error: e1, refetch: r1 } = useCRMLeads(ft);
  const { data: allLeads = [], isLoading: l2, error: e2, refetch: r2 } = useAllCRMLeads();
  const { data: stats, error: eStats } = useCRMStats(ft);
  useCRMLeadsRealtime(); // board ao vivo (ver os vendedores movimentando os cards)
  const advanceLead = useAdvanceLeadStage();
  const markLost = useMarkLeadLost();
  const repassar = useRepassarLead();
  const stages = getStagesForFunnel(ft);

  const baseLeads = isAll ? allLeads : funnelLeads;
  const isLoading = isAll ? l2 : l1;
  const leadsError = isAll ? e2 : e1;
  const refetchLeads = isAll ? r2 : r1;

  // Dialog do negócio sempre lê o lead VIVO da lista (que já se atualiza via
  // invalidateQueries/realtime), em vez do snapshot tirado no clique — assim
  // uma edição (ex.: nome fantasia) aparece na hora, sem precisar de F5.
  const liveDrawerLead = drawerLead ? (baseLeads.find((l) => l.id === drawerLead.id) ?? drawerLead) : null;

  // "Sem próximo passo" é o sinal de que ninguém está tocando o negócio: nem
  // follow-up marcado, nem espera declarada com prazo em dia. É a mesma regra
  // do "esquecido" da tela de acompanhamento, só que aqui sem o critério de
  // prazo da etapa — no board o closer quer ver TODOS os que estão soltos.
  const semProximoPasso = (l: CRMLead) =>
    !esperaValida(l) &&
    (!l.next_follow_up_at || l.next_follow_up_at.slice(0, 10) < hojeISO());

  const passaSituacao = (lead: CRMLead) => {
    if (situacao === "all") return true;
    if (isTerminalStage(lead.stage)) return false;   // encerrado não pede ação
    if (situacao === "meus") return lead.assigned_to === user?.id;
    if (situacao === "aguardando") return esperaValida(lead);
    if (situacao === "vencido") return esperaVencida(lead);
    return semProximoPasso(lead);
  };

  const passaBuscaEVendedor = (lead: CRMLead) => {
    if (!passaSituacao(lead)) return false;
    if (vendedorFilter !== "all") {
      const l = lead as { assigned_to?: string | null; created_by?: string | null };
      if (l.assigned_to !== vendedorFilter && l.created_by !== vendedorFilter) return false;
    }
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      (lead.contact_name || "").toLowerCase().includes(q) ||
      (lead.legal_name || "").toLowerCase().includes(q) ||
      (lead.trade_name || "").toLowerCase().includes(q) ||
      (lead.city || "").toLowerCase().includes(q) ||
      (lead.cnpj || "").includes(q)
    );
  };
  // Contagem dos chips: sobre o funil inteiro, ignorando os demais filtros.
  const contaSituacao = useMemo(() => {
    const abertos = baseLeads.filter((l) => !isTerminalStage(l.stage));
    return {
      meus:       abertos.filter((l) => l.assigned_to === user?.id).length,
      aguardando: abertos.filter((l) => esperaValida(l)).length,
      vencido:    abertos.filter((l) => esperaVencida(l)).length,
      sem_passo:  abertos.filter((l) => semProximoPasso(l)).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseLeads, user?.id]);

  const countBySegment = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of baseLeads) {
      if (!passaBuscaEVendedor(l)) continue;
      const k = l.lead_segment ?? "a_definir";
      m[k] = (m[k] ?? 0) + 1;
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseLeads, vendedorFilter, searchQuery, situacao, user?.id]);

  const filteredLeads = baseLeads.filter((lead) => {
    if (!passaSituacao(lead)) return false;
    if (segFilter.length && !segFilter.includes(lead.lead_segment ?? "a_definir")) return false;
    if (!isAll && stageFilter !== "all" && lead.stage !== stageFilter) return false;
    if (vendedorFilter !== "all") {
      const l = lead as { assigned_to?: string | null; created_by?: string | null };
      if (l.assigned_to !== vendedorFilter && l.created_by !== vendedorFilter) return false;
    }
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      (lead.contact_name || "").toLowerCase().includes(q) ||
      (lead.legal_name || "").toLowerCase().includes(q) ||
      (lead.trade_name || "").toLowerCase().includes(q) ||
      (lead.city || "").toLowerCase().includes(q) ||
      (lead.cnpj || "").includes(q)
    );
  });

  // Feedback do movimento disparado NO GESTO do usuário (clique/soltar) para o
  // som não esbarrar na autoplay policy e a confirmação ser instantânea. O toast
  // mostra ORIGEM → DESTINO para facilitar desfazer se mover errado. Em caso de
  // falha, o onError da mutation reverte e avisa.
  const notifyMove = (fromId: string, toId: string, funnel: FunnelType) => {
    playMoveSuccess();
    const stgs = getStagesForFunnel(funnel);
    const nameOf = (id: string) => stgs.find((s) => s.id === id)?.label ?? id;
    toast.success("Card movido", { description: `${nameOf(fromId)}  →  ${nameOf(toId)}` });
  };

  const confirmRepasse = () => {
    if (!repasseLead) return;
    repassar.mutate({ id: repasseLead.id, nota: repasseNota.trim() || undefined });
    setRepasseLead(null);
  };
  // Falta de qualificação não BLOQUEIA o repasse — o time ainda está se
  // formando e travar o fluxo por campo vazio seria pior que avisar. Mas o SDR
  // vê exatamente o que o closer NÃO vai receber.
  const faltaNoRepasse = repasseLead ? ([
    !repasseLead.qual_volume  && "volume",
    !repasseLead.qual_dor     && "dor",
    !repasseLead.qual_decisor && "decisor",
    !repasseLead.qual_prazo   && "prazo",
  ].filter(Boolean) as string[]) : [];

  const handleAdvance = (lead: CRMLead) => {
    const next = getNextStage(ft, lead.stage);
    if (!next) return;
    if (isHandoffStage(next)) { setRepasseNota(""); setRepasseLead(lead); return; }
    advanceLead.mutate({ id: lead.id, newStage: next, funnelType: ft });
    notifyMove(lead.stage, next, ft);
    ofereceAcao(lead, next, ft);
  };
  // Na visão "Todos", cada card avança no SEU próprio funil (não no `ft` ativo).
  const handleAdvanceAny = (lead: CRMLead) => {
    const lf = lead.funnel_type as FunnelType;
    const next = getNextStage(lf, lead.stage);
    if (!next) return;
    if (isHandoffStage(next)) { setRepasseNota(""); setRepasseLead(lead); return; }
    advanceLead.mutate({ id: lead.id, newStage: next, funnelType: lf });
    notifyMove(lead.stage, next, lf);
    ofereceAcao(lead, next, lf);
  };
  const handleDragMove = (lead: CRMLead, toStage: string) => {
    // Repassar não é mover: cria um card no Inbound com toda a timeline junto.
    // Por isso passa por um diálogo, e não pelo advance normal.
    if (isHandoffStage(toStage)) { setRepasseNota(""); setRepasseLead(lead); return; }
    // Soltar na coluna de perda abre o diálogo de motivo em vez de mover direto.
    // Antes o card ia para "Perdido" sem motivo nenhum — e o motivo é justamente
    // o dado que diz se a prospecção está errada ou se o produto é que não serve.
    if (isLostStage(toStage)) {
      setLostReason("");
      setLostDialogLead(lead);
      return;
    }
    advanceLead.mutate({ id: lead.id, newStage: toStage, funnelType: ft });
    notifyMove(lead.stage, toStage, ft);
    ofereceAcao(lead, toStage, ft);
  };

  // Depois de mover para Orçamento ou Ganho, oferece o próximo passo na hora.
  // Antes a ação existia só dentro do card, e quem arrastava não tinha como
  // adivinhar que precisava abrir o detalhe — "não fica intuitivo que se clicar
  // no card vai estar lá para fazer as ações".
  //
  // Dispara DEPOIS da mutation, nunca de dentro dela: navegar com a mutation em
  // voo desmontaria a árvore, e uma falha posterior deixaria o estágio no banco
  // diferente do que o usuário viu, com o toast de erro órfão.
  const ofereceAcao = (lead: CRMLead, toStage: string, funil: FunnelType) => {
    const alvo = { ...lead, stage: toStage, funnel_type: funil };
    if (toStage === "orcamento") { setAcao({ lead: alvo, tipo: "orcamento" }); return; }
    if (isWonStage(toStage))     { setAcao({ lead: alvo, tipo: "ganho" }); }
  };
  const confirmLost = () => {
    if (lostDialogLead && lostReason) {
      markLost.mutate({ id: lostDialogLead.id, reason: lostReason, funnelType: lostDialogLead.funnel_type as FunnelType });
      setLostDialogLead(null);
    }
  };
  // Motivos e rótulos seguem o funil DO CARD — na visão "Todos" o diálogo pode
  // abrir para um lead de funil diferente do que está selecionado na aba.
  const closeReasons = getCloseReasons((lostDialogLead?.funnel_type ?? ft) as FunnelType);
  const isOutboundLost = isFunilDeSdr(lostDialogLead?.funnel_type ?? ft);

  // Contagem de leads por funil (respeita o escopo: membro vê os seus, gestor vê todos).
  const countByFunnel = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of allLeads) m[l.funnel_type] = (m[l.funnel_type] ?? 0) + 1;
    return m;
  }, [allLeads]);

  const allKpis = useMemo(() => {
    const now = Date.now(); const day3 = 3 * 24 * 60 * 60 * 1000;
    return {
      total: allLeads.length,
      hot: allLeads.filter((l) => (l as { temperature?: string }).temperature === "quente").length,
      stale: allLeads.filter((l) => now - new Date(l.updated_at).getTime() > day3).length,
    };
  }, [allLeads]);

  // Filtros: no computador ficam na tela; no celular, atrás do botão "Filtros"
  // (`FiltrosCelular`). Os MESMOS elementos nos dois lugares — um só estado.
  const blocoSituacao = (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground mr-1">Situação:</span>
          {([
            { id: "all",        label: "Todos",             cor: "#94A3B8", n: baseLeads.length },
            { id: "meus",       label: "Comigo",            cor: "#3B82F6", n: contaSituacao.meus },
            { id: "aguardando", label: "Aguardando",        cor: "#F59E0B", n: contaSituacao.aguardando },
            { id: "vencido",    label: "Espera vencida",    cor: "#EF4444", n: contaSituacao.vencido },
            { id: "sem_passo",  label: "Sem próximo passo", cor: "#F97316", n: contaSituacao.sem_passo },
          ] as const).map((c) => {
            const on = situacao === c.id;
            return (
              <button key={c.id} onClick={() => setSituacao(c.id)}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  on ? "text-foreground" : "border-input text-muted-foreground hover:bg-muted"}`}
                style={on ? { borderColor: c.cor, background: c.cor + "1a", color: c.cor } : undefined}>
                {c.label} <span className="opacity-70">{c.n}</span>
              </button>
            );
          })}
        </div>
  );
  const blocoSegmento = (<div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground mr-1">Segmento:</span>
          {SEGMENTS.filter((sg) => (countBySegment[sg.id] ?? 0) > 0 || segFilter.includes(sg.id)).map((sg) => {
            const on = segFilter.includes(sg.id);
            return (
              <button key={sg.id} onClick={() => toggleSeg(sg.id)} title={sg.label}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  on ? "text-foreground" : "border-input text-muted-foreground hover:bg-muted"}`}
                style={on ? { borderColor: sg.color, background: sg.color + "1a", color: sg.color } : undefined}>
                <span>{sg.icon}</span> {sg.shortName}
                <span className="opacity-70">{countBySegment[sg.id] ?? 0}</span>
              </button>
            );
          })}
          {segFilter.length > 0 && (
            <button onClick={limparSeg} className="text-[11px] text-muted-foreground hover:text-foreground underline underline-offset-2 ml-1">
              limpar
            </button>
          )}
        </div>
  );
  const blocoEstagio = (<Select value={stageFilter} onValueChange={setStageFilter}>
              <SelectTrigger className="w-full md:w-44 h-9 text-xs"><SelectValue placeholder="Estágio" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos Estágios</SelectItem>
                {stages.map((s) => <SelectItem key={s.id} value={s.id}>{s.icon} {s.label}</SelectItem>)}
              </SelectContent>
            </Select>
  );
  const blocoVendedor = (<Select value={vendedorFilter} onValueChange={setVendedorFilter}>
              <SelectTrigger className="w-full md:w-48 h-9 text-xs"><span className="flex items-center gap-1.5"><Users className="h-3.5 w-3.5" /><SelectValue placeholder="Vendedor" /></span></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os vendedores</SelectItem>
                {vendedoresDir.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    <span className="flex items-center gap-2">
                      {v.full_name || "—"}
                      {!v.is_vendedor && <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground border">Avulso</span>}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
  );
  const filtrosLigados = (situacao !== "all" ? 1 : 0) + segFilter.length
    + (!isAll && stageFilter !== "all" ? 1 : 0) + (isGestor && vendedorFilter !== "all" ? 1 : 0);

  return (
    <div className="p-4 md:p-6">
      <div className="space-y-4">
        <CarboPageHeader
          title={isAll ? "Todos os funis" : (FUNNEL_CONFIG[ft]?.name ?? "Funil de Vendas")}
          icon={KanbanSquare}
          actions={funilFixo ? undefined : <CarboButton onClick={() => { setFormStage(undefined); setIsFormOpen(true); }}><Plus className="h-4 w-4 mr-1" /> Novo Lead</CarboButton>}
        />

        {/* KPIs */}
        {isAll ? (
          <div className={`${FAIXA_KPI_CELULAR} md:grid md:grid-cols-4 md:gap-3`}>
            <CarboKPI title="Total Leads" value={e2 ? "—" : allKpis.total} icon={Users} iconColor="blue" loading={l2} />
            <CarboKPI title="Quentes" value={e2 ? "—" : allKpis.hot} icon={Flame} iconColor="warning" loading={l2} />
            <CarboKPI title="Sem Atividade >3d" value={e2 ? "—" : allKpis.stale} icon={AlertTriangle} iconColor="warning" loading={l2} />
            <CarboKPI title="Funis" value={FUNNELS.length} icon={KanbanSquare} iconColor="green" />
          </div>
        ) : (
          // No notebook (xl, barra lateral aberta) o 4º cartão — Pipeline (R$) —
          // é mais largo: com os cinco iguais o valor em reais quebrava em duas linhas.
          <div className={`${FAIXA_KPI_CELULAR} md:grid md:gap-3 ${MOSTRA_QUENTES_E_TENTATIVAS ? "md:grid-cols-3 xl:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.4fr)_minmax(0,1fr)] min-[1800px]:grid-cols-5" : "md:grid-cols-3"}`}>
            <CarboKPI title="Total Leads" value={eStats ? "—" : stats?.total || 0} icon={Users} iconColor="blue" loading={!stats && !eStats} />
            {MOSTRA_QUENTES_E_TENTATIVAS && <CarboKPI title="Quentes" value={eStats ? "—" : stats?.hot || 0} icon={Flame} iconColor="warning" loading={!stats && !eStats} />}
            <CarboKPI title="Sem Atividade >3d" value={eStats ? "—" : stats?.stale || 0} icon={AlertTriangle} iconColor="warning" loading={!stats && !eStats} />
            <CarboKPI title="Pipeline (R$)" value={eStats ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(stats?.totalRevenue || 0)} icon={TrendingUp} iconColor="green" loading={!stats && !eStats} />
            {MOSTRA_QUENTES_E_TENTATIVAS && <CarboKPI title="Média Tentativas" value={eStats ? "—" : stats?.avgAttempts || 0} icon={Users} iconColor="blue" loading={!stats && !eStats} />}
          </div>
        )}

        {/* Seletor de funil — botões, um por pipeline, com contagem de leads */}
        {!funilFixo && <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0 [&>*]:shrink-0">
          {/* "Todos" com uma pipeline só seria a mesma pipeline duas vezes. */}
          {FUNNELS.length > 1 && (
            <FunnelTab active={isAll} onClick={() => setFunil("todos")} icon="🗂️" label="Todos" count={e2 ? "—" : allLeads.length} loading={l2} />
          )}
          {FUNNELS.map((f) => (
            <FunnelTab key={f.id} active={funil === f.id} onClick={() => setFunil(f.id)}
              icon={f.icon} label={f.shortName} count={e2 ? "—" : countByFunnel[f.id] ?? 0} color={f.color} loading={l2} />
          ))}
        </div>}

        {/* SITUAÇÃO — "o que exige a minha atenção agora?". É uma pergunta
            diferente de "em que etapa está?", por isso filtro e não coluna.
            Contagens sobre o funil inteiro, sem os outros filtros: o chip
            precisa mostrar quanto existe, senão o usuário não sabe se vale
            clicar. */}
        <div className="hidden md:block">{blocoSituacao}</div>

        {/* Segmento — o que o lead É. Substitui as pipelines por tipo: o
            vendedor filtra sem precisar trocar de quadro. */}
        {USA_SEGMENTO && <div className="hidden md:block">{blocoSegmento}</div>}

        {/* Filtros */}
        <div className="flex flex-wrap items-center gap-2 md:gap-3">
          <div className="min-w-0 basis-full md:basis-auto md:flex-1 md:max-w-sm">
            <CarboSearchInput placeholder="Buscar por nome, CNPJ, cidade..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
          </div>
          <FiltrosCelular ativos={filtrosLigados}>
            {!isAll && <div className="space-y-1.5"><p className="text-xs text-muted-foreground">Estágio</p>{blocoEstagio}</div>}
            {isGestor && <div className="space-y-1.5"><p className="text-xs text-muted-foreground">Vendedor</p>{blocoVendedor}</div>}
            {blocoSituacao}
            {USA_SEGMENTO && blocoSegmento}
          </FiltrosCelular>
          {!isAll && <div className="hidden md:block">{blocoEstagio}</div>}
          {isGestor && <div className="hidden md:block">{blocoVendedor}</div>}
          {!isAll && (
            <div className="flex gap-1 border rounded-lg p-0.5">
              <Button aria-label="Visão em quadro" variant={viewMode === "kanban" ? "default" : "ghost"} size="sm" className="h-7" onClick={() => setViewMode("kanban")}><LayoutGrid className="h-3 w-3" /></Button>
              <Button aria-label="Visão em lista" variant={viewMode === "list" ? "default" : "ghost"} size="sm" className="h-7" onClick={() => setViewMode("list")}><List className="h-3 w-3" /></Button>
            </div>
          )}
          <span className="ml-auto text-xs text-muted-foreground">{leadsError ? "—" : filteredLeads.length} leads</span>
        </div>

        {/* Conteúdo */}
        {leadsError ? (
          <ErroDeLeitura erro={leadsError} tentar={refetchLeads} o="os leads" />
        ) : isLoading ? (
          <div className="space-y-3">{[1, 2, 3].map((i) => <CarboSkeleton key={i} className="h-20 w-full" />)}</div>
        ) : isAll ? (
          <AllFunnelsBoard
            leads={filteredLeads}
            ownersById={ownersById}
            onLeadClick={abrirCard}
            onAdvance={handleAdvanceAny}
            onMarkLost={(lead) => { setLostReason(""); setLostDialogLead(lead); }}
          />
        ) : viewMode === "kanban" ? (
          <KanbanBoard
            leads={filteredLeads}
            funnelType={ft}
            onAdvance={handleAdvance}
            onMarkLost={(lead) => { setLostReason(""); setLostDialogLead(lead); }}
            onLeadClick={abrirCard}
            onDragMove={handleDragMove}
            onAddLead={funilFixo ? undefined : (stageId) => { setFormStage(stageId); setIsFormOpen(true); }}
            ownersById={ownersById}
          />
        ) : (
          <CarboCard>
            <CarboCardContent className="p-0">
              <div className="divide-y">
                {filteredLeads.map((lead) => {
                  const st = stages.find((s) => s.id === lead.stage);
                  return (
                    <div key={lead.id} className="flex items-center justify-between p-3 hover:bg-muted/50 cursor-pointer" onClick={() => abrirCard(lead)}>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm truncate">{lead.trade_name || lead.legal_name || lead.contact_name}</p>
                        <p className="text-xs text-muted-foreground">{lead.city} · {lead.contact_phone}</p>
                      </div>
                      <span className="text-xs px-2 py-0.5 rounded-full" style={{ backgroundColor: (st?.color ?? "#94A3B8") + "20", color: st?.color ?? "#94A3B8" }}>{st?.label}</span>
                    </div>
                  );
                })}
              </div>
            </CarboCardContent>
          </CarboCard>
        )}
      </div>

      {leadParam && leadDoLink.isError && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
          Não consegui abrir o card do link: {(leadDoLink.error as Error)?.message ?? "sem permissão"}.
        </div>
      )}

      {acao && <AcaoPosMove lead={acao.lead} tipo={acao.tipo} onClose={() => setAcao(null)} />}

      {isFormOpen && <LeadForm funnelType={ft} initialStage={isAll ? undefined : formStage} onClose={() => setIsFormOpen(false)} />}
      {liveDrawerLead && <DealDetail lead={liveDrawerLead} funnelType={liveDrawerLead.funnel_type as FunnelType} onClose={fecharCard} />}

      <Dialog open={!!repasseLead} onOpenChange={(o) => { if (!o) setRepasseLead(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Passar ao closer</DialogTitle></DialogHeader>
          <div className="py-2 space-y-3">
            {faltaNoRepasse.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                <p className="text-xs">
                  Falta <strong>{faltaNoRepasse.join(", ")}</strong> na qualificação.
                </p>
              </div>
            )}
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Recado ao closer (opcional)</p>
              <textarea
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-y min-h-[64px] focus:outline-none focus:ring-2 focus:ring-ring"
                placeholder="Ex.: prefere ser chamado à tarde"
                value={repasseNota} onChange={(e) => setRepasseNota(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRepasseLead(null)}>Cancelar</Button>
            <Button onClick={confirmRepasse} disabled={repassar.isPending}>
              {repassar.isPending ? "Repassando…" : "Passar ao closer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!lostDialogLead} onOpenChange={(o) => { if (!o) setLostDialogLead(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{isOutboundLost ? "Descartar lead" : "Marcar lead como perdido"}</DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-2">
            <p className="text-sm text-muted-foreground">
              {isOutboundLost ? "Motivo do descarte:" : "Motivo da perda:"}
            </p>
            {/* Motivos vêm do funil: o SDR descarta por "fora do perfil", o closer
                perde por "preço". Uma lista só não servia para nenhum dos dois. */}
            <Select value={lostReason} onValueChange={setLostReason}>
              <SelectTrigger><SelectValue placeholder="Selecione o motivo…" /></SelectTrigger>
              <SelectContent>
                {closeReasons.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLostDialogLead(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={confirmLost} disabled={!lostReason}>
              {isOutboundLost ? "Confirmar descarte" : "Confirmar perda"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
