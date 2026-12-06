import { useState } from "react";
import { CheckCircle2, XCircle, Send, PackagePlus, Ban, Search, MessageSquare } from "lucide-react";
import { useParamUrl, confirmar, pedirTexto, CaixaTabela, ErroDeLeitura } from "@carbo/shell";
import { toast } from "sonner";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  usePurchaseRequests, useApprovePurchaseRequest, usePodeAutoaprovar,
  useComentariosRC, useComentarRC,
} from "@/hooks/usePurchasing";
import { Textarea } from "@/components/ui/textarea";
import { useEnviarParaAprovacao, useCancelarRequisicao, podeCancelarRequisicao } from "@/hooks/useRequisicaoAcoes";
import { PurchaseRequestForm } from "./PurchaseRequestForm";
import {
  REQUEST_STATUS_LABELS,
  PURCHASE_TYPE_LABELS,
  MOTIVO_LABELS,
  PRIORITY_LABELS,
  type PurchaseRequest,
  type PurchaseRequestStatus,
} from "@/types/purchasing";
import { useAuth } from "@/contexts/AuthContext";
import { useTimeInterno } from "@/hooks/useTimeInterno";
import { useOrgLabels } from "@/hooks/useTeamMembers";
import { CotacoesPanel } from "./CotacoesPanel";
import { useQuotes } from "@/hooks/useCotacoes";
import { GerarOCDialog } from "./GerarOCDialog";
import { dataBR } from "@/lib/datas";
import {
  CarboTable,
  CarboTableHeader,
  CarboTableBody,
  CarboTableRow,
  CarboTableHead,
  CarboTableCell,
} from "@/components/ui/carbo-table";

interface PurchaseRequestsListProps {
  showNewForm: boolean;
  onCloseForm: () => void;
}

const statusVariantMap: Record<PurchaseRequestStatus, any> = {
  rascunho: "draft",
  aguardando_aprovacao: "warning",
  aprovada: "success",
  rejeitada: "destructive",
  cancelada: "cancelled",
  convertida: "default",
};

// O que "precisa de ação" significa depende de quem olha:
//   gestor  → aprovar (aguardando) e virar OC (aprovada) — de todo mundo
//   todos   → as SUAS em rascunho/aguardando/aprovada/rejeitada
const ACAO_DO_GESTOR: PurchaseRequestStatus[] = ["aguardando_aprovacao", "aprovada"];
const ACAO_DO_SOLICITANTE: PurchaseRequestStatus[] = ["rascunho", "aguardando_aprovacao", "aprovada", "rejeitada"];

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ─────────────────────────────────────────────────────────────────────────────
// O QUE ESTÁ SENDO PEDIDO
//
// A lista mostrava número, solicitante, centro de custo, tipo, valor, prazo,
// status e data — tudo menos a única coisa que a pergunta "aprovo ou não?"
// começa por: O QUE É. Para saber, era preciso abrir cada linha.
//
// ⚠️ O dado já estava na mão: `items` é coluna da própria `purchase_requests`
// (jsonb) e a lista já usa `select("*")` — o detalhe lê daí. Não há consulta
// nova aqui, só um campo que não estava sendo mostrado.
// ─────────────────────────────────────────────────────────────────────────────

/** ⚠️ Blindado: `items` é jsonb e no histórico há RC sem item nenhum. */
const itensDaRC = (rc: PurchaseRequest) => (Array.isArray(rc.items) ? rc.items : []);

const qtdDoItem = (i: { quantidade?: number; unidade?: string }) =>
  `${Number(i?.quantidade) || 0} ${i?.unidade || "un"}`;

/** Todos os itens em texto — serve ao `title` da célula e à busca. */
const textoDosItens = (rc: PurchaseRequest) =>
  itensDaRC(rc).map((i) => `${i?.descricao ?? ""} (${qtdDoItem(i)})`).join(" · ");

/** A justificativa como COMPLEMENTO, nunca no lugar do item.
 *  ⚠️ Link não entra: metade das justificativas é uma URL de marketplace
 *  colada, e uma linha de `https://www.mercadolivre.com.br/kit-3-cont…`
 *  empurra para fora da tela justamente o texto que explicaria a compra. */
const notaDaRC = (rc: PurchaseRequest) => {
  const t = (rc.justification ?? "").trim();
  if (!t || /^https?:\/\//i.test(t)) return null;
  return t;
};

export function PurchaseRequestsList({ showNewForm, onCloseForm }: PurchaseRequestsListProps) {
  const [statusFilter, setStatusFilter] = useParamUrl("status", "all");
  const [tipoFilter, setTipoFilter] = useParamUrl("tipo", "all");
  const [setorFilter, setSetorFilter] = useParamUrl("setor", "all");
  const [escopoFilter, setEscopoFilter] = useParamUrl("escopo", "all");
  const [ver, setVer] = useParamUrl("ver", "acao");
  const [busca, setBusca] = useParamUrl("busca", "", { replace: true });

  const { data: allRequests, isLoading, error, refetch } = usePurchaseRequests(
    statusFilter !== "all" ? { status: statusFilter } : undefined
  );
  const approveRC = useApprovePurchaseRequest();
  const enviar = useEnviarParaAprovacao();
  const cancelar = useCancelarRequisicao();
  const { gestor, user } = useAuth();
  const meuId = user?.id ?? null;
  // Exceção nominal: quem está em `fin_compras_autoaprovacao` decide a
  // própria RC. Hoje é uma pessoa — o time lança requisição em nome dela, o
  // que a tornava solicitante sem ter registrado nada.
  const { data: podeAutoaprovar = false } = usePodeAutoaprovar();

  // Nomes e setores SÓ do time interno (carbo_time_interno_lista). O
  // `carbo_all_profiles` devolvia a tabela inteira, lojista e licenciado inclusos.
  const { data: pessoas = [] } = useTimeInterno();
  const pessoaPorId = new Map(pessoas.map((p) => [p.id, p]));
  const { data: labels } = useOrgLabels();
  const deptLabel = labels?.deptLabel ?? {};

  const setorOf = (rc: PurchaseRequest) => pessoaPorId.get(rc.requested_by)?.department ?? null;
  const requesterName = (rc: PurchaseRequest) => pessoaPorId.get(rc.requested_by)?.full_name ?? "—";
  // Quem CLICOU em criar. Só interessa mostrar quando difere do solicitante.
  const registradoPor = (rc: PurchaseRequest) => {
    const autor = rc.created_by;
    if (!autor || autor === rc.requested_by) return null;
    return pessoaPorId.get(autor)?.full_name ?? "—";
  };
  const escopoOf = (rc: PurchaseRequest) => rc.escopo ?? "individual";
  // "Minha" = sou o solicitante ou fui eu quem lançou em nome de alguém.
  const ehMinha = (rc: PurchaseRequest) => !!meuId && (rc.requested_by === meuId || rc.created_by === meuId);

  const setores = Array.from(new Set((allRequests ?? []).map(setorOf).filter(Boolean) as string[]))
    .sort((a, b) => (deptLabel[a] ?? a).localeCompare(deptLabel[b] ?? b, "pt-BR"));

  // Status escolhido explicitamente vale SOBRE a visão.
  const visao = statusFilter !== "all" ? "todas" : ver;
  const precisaDeAcao = (rc: PurchaseRequest) =>
    (gestor && ACAO_DO_GESTOR.includes(rc.status)) ||
    (ehMinha(rc) && ACAO_DO_SOLICITANTE.includes(rc.status));

  const termo = semAcento(busca.trim());
  const requests = (allRequests ?? []).filter((rc) => {
    if (visao === "acao" && !precisaDeAcao(rc)) return false;
    if (tipoFilter !== "all" && rc.purchase_type !== tipoFilter) return false;
    if (setorFilter !== "all" && setorOf(rc) !== setorFilter) return false;
    if (escopoFilter !== "all" && escopoOf(rc) !== escopoFilter) return false;
    if (termo) {
      // ⚠️ O item entra na busca. Ele virou a coluna principal da tabela, e
      // campo que se lê e não se procura é a pior combinação: quem vê
      // "Rótulo Carbozé 100 mL" na tela digita isso na caixa.
      const alvo = semAcento([
        rc.rc_number, requesterName(rc), rc.cost_center, rc.suggested_supplier ?? "",
        textoDosItens(rc), rc.justification ?? "",
      ].join(" "));
      if (!alvo.includes(termo)) return false;
    }
    return true;
  });

  const [selectedRC, setSelectedRC] = useState<PurchaseRequest | null>(null);
  const [gerarOC, setGerarOC] = useState<PurchaseRequest | null>(null);
  /** O que está sendo escrito na caixa de observação da RC aberta. */
  const [obs, setObs] = useState("");
  const { data: comentarios = [] } = useComentariosRC(selectedRC?.id);
  const comentar = useComentarRC();

  // Cotações da RC aberta — o total NEGOCIADO, que é o que importa pra aprovar.
  const { data: selQuotes = [] } = useQuotes(selectedRC?.id ?? null);
  const totalCotado = selQuotes.filter((q) => q.selected).reduce((s, q) => s + q.unit_price * q.quantidade, 0);
  const itensComCotacao = new Set(selQuotes.filter((q) => q.selected).map((q) => q.item_index)).size;
  const itensSemCotacao = Math.max(0, (selectedRC?.items?.length ?? 0) - itensComCotacao);

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val);

  const ocupado = approveRC.isPending || enviar.isPending || cancelar.isPending;

  // Aprovar confirma UMA vez: o rodapé do detalhe já mostra estimado × cotado ×
  // itens sem cotação, que é exatamente o que a segunda confirmação repetia.
  // ⚠️ A observação vai JUNTO com a decisão, na mesma chamada: o banco grava
  // as duas na mesma transação. Comentar numa chamada e aprovar noutra deixa
  // a porta aberta para a aprovação existir sem o porquê.
  const aprovar = (rc: PurchaseRequest) =>
    approveRC.mutate(
      { id: rc.id, approved: true, observacao: obs.trim() || undefined },
      { onSuccess: () => setSelectedRC(null) },
    );

  const rejeitar = async (rc: PurchaseRequest) => {
    // ⚠️ Se já escreveu na caixa, é ESSE o motivo — não se pede duas vezes o
    // mesmo texto. E ele vai para `rejection_reason`, onde o solicitante já
    // lê hoje, em vez de virar um comentário que repetiria a mesma frase.
    const digitado = obs.trim();
    const motivo = digitado || await pedirTexto({
      titulo: `Rejeitar a ${rc.rc_number}?`,
      rotulo: "Motivo *",
      placeholder: "O solicitante vai ler isto.",
      obrigatorio: true,
      multilinha: true,
      confirmar: "Rejeitar",
      perigo: true,
    });
    if (!motivo) return;
    approveRC.mutate({ id: rc.id, approved: false, rejection_reason: motivo }, { onSuccess: () => setSelectedRC(null) });
  };

  const enviarParaAprovacao = (rc: PurchaseRequest) => {
    if (!(Number(rc.estimated_value) > 0)) {
      // Mesma regra do formulário: sem valor não vai para aprovação.
      toast.error("Falta o valor", { description: "O valor estimado precisa ser maior que zero para enviar à aprovação." });
      return;
    }
    enviar.mutate(rc.id, { onSuccess: () => setSelectedRC(null) });
  };

  const cancelarRC = async (rc: PurchaseRequest) => {
    const ok = await confirmar({
      titulo: `Cancelar a ${rc.rc_number}?`,
      mensagem: "A requisição sai do fluxo e não pode ser reaberta.",
      confirmar: "Cancelar requisição",
      cancelar: "Voltar",
      perigo: true,
    });
    if (!ok) return;
    cancelar.mutate({ id: rc.id, de: rc.status }, { onSuccess: () => setSelectedRC(null) });
  };

  const sel = selectedRC;
  const souDono = sel ? ehMinha(sel) : false;
  const podeMexer = souDono || gestor;
  /**
   * Gestor não decide a PRÓPRIA RC — salvo quem está na lista de autoaprovação.
   *
   * ⚠️ A regra NÃO mora só aqui (o comentário anterior dizia que sim, e estava
   * errado): o gatilho `fin_rc_guarda` aplica a mesma coisa no banco, e vale
   * para qualquer caminho de escrita. Esta linha e o gatilho perguntam à MESMA
   * função; mudar uma sem a outra devolve um botão que recusa ou um botão que
   * mente.
   */
  const bloqueadoPorSerDono = !!sel && souDono && !podeAutoaprovar;
  /** É minha E eu tenho a exceção: decide, mas com aviso na cara. */
  const autoaprovando = !!sel && souDono && podeAutoaprovar;
  const editavel = !!sel && (sel.status === "rascunho" || sel.status === "aguardando_aprovacao");

  const vazio = visao === "acao" && !termo && tipoFilter === "all" && setorFilter === "all" && escopoFilter === "all";

  return (
    <div className="space-y-4">
      {showNewForm && <PurchaseRequestForm onClose={onCloseForm} />}

      {/* Visão + busca */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex w-fit rounded-lg border border-border p-0.5">
          {([["acao", "Precisa de ação"], ["todas", "Todas"]] as const).map(([v, rotulo]) => (
            <button
              key={v}
              type="button"
              onClick={() => { setVer(v); if (statusFilter !== "all") setStatusFilter("all"); }}
              className={`rounded-md px-3 py-1.5 text-sm transition-colors ${visao === v ? "bg-carbo-green text-white font-medium" : "text-muted-foreground hover:text-foreground"}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Item, nº, solicitante, centro de custo…"
            className="pl-8"
          />
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[190px]">
            <SelectValue placeholder="Filtrar por status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os status</SelectItem>
            {Object.entries(REQUEST_STATUS_LABELS).map(([key, label]) => (
              <SelectItem key={key} value={key}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={tipoFilter} onValueChange={setTipoFilter}>
          <SelectTrigger className="w-[170px]">
            <SelectValue placeholder="Tipo de compra" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os tipos</SelectItem>
            {Object.entries(PURCHASE_TYPE_LABELS).map(([key, label]) => (
              <SelectItem key={key} value={key}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={setorFilter} onValueChange={setSetorFilter}>
          <SelectTrigger className="w-[170px]">
            <SelectValue placeholder="Setor solicitante" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os setores</SelectItem>
            {setores.map((d) => <SelectItem key={d} value={d}>{deptLabel[d] ?? d}</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={escopoFilter} onValueChange={setEscopoFilter}>
          <SelectTrigger className="w-[170px]">
            <SelectValue placeholder="Escopo" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Setor e Individual</SelectItem>
            <SelectItem value="setor">Do setor</SelectItem>
            <SelectItem value="individual">Individual</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Tabela — a linha inteira abre o detalhe */}
      <CarboTable>
        <CarboTableHeader>
          <CarboTableRow>
            <CarboTableHead>Nº RC</CarboTableHead>
            {/* ⭐ A segunda coluna é O QUE ESTÁ SENDO PEDIDO, e é a mais larga.
                Antes a leitura começava por quem pediu e de que centro de
                custo — dados de rateio, não a necessidade. */}
            <CarboTableHead>Item / necessidade</CarboTableHead>
            <CarboTableHead>Solicitante</CarboTableHead>
            <CarboTableHead>Centro de Custo</CarboTableHead>
            <CarboTableHead>Tipo</CarboTableHead>
            <CarboTableHead>Valor Estimado</CarboTableHead>
            <CarboTableHead>Prazo</CarboTableHead>
            <CarboTableHead>Status</CarboTableHead>
            <CarboTableHead><span className="sr-only">Ação</span></CarboTableHead>
          </CarboTableRow>
        </CarboTableHeader>
        <CarboTableBody>
          {isLoading ? (
            <CarboTableRow>
              <CarboTableCell colSpan={9} className="text-center text-muted-foreground py-8">
                Carregando...
              </CarboTableCell>
            </CarboTableRow>
          ) : error ? (
            <CarboTableRow>
              <CarboTableCell colSpan={9}>
                <ErroDeLeitura erro={error} tentar={refetch} o="as requisições" />
              </CarboTableCell>
            </CarboTableRow>
          ) : !requests.length ? (
            <CarboTableRow>
              <CarboTableCell colSpan={9} className="text-center text-muted-foreground py-8">
                {vazio ? (
                  <div className="flex flex-col items-center gap-2">
                    <span>Nada precisa da sua ação agora.</span>
                    <Button variant="outline" size="sm" onClick={() => setVer("todas")}>Ver todas as requisições</Button>
                  </div>
                ) : (
                  "Nenhuma requisição encontrada"
                )}
              </CarboTableCell>
            </CarboTableRow>
          ) : (
            requests.map((rc) => (
              <CarboTableRow key={rc.id} interactive onClick={() => setSelectedRC(rc)}>
                {/* A data desceu para cá: ela é carimbo do registro, e ocupava
                    uma coluna inteira ao lado da que faltava. */}
                <CarboTableCell className="font-mono font-medium whitespace-nowrap">
                  <div className="leading-tight">
                    <p>{rc.rc_number}</p>
                    <p className="text-[11px] font-sans font-normal text-muted-foreground">{dataBR(rc.created_at)}</p>
                  </div>
                </CarboTableCell>
                <CarboTableCell className="max-w-[22rem]">
                  {/* ⚠️ `truncate` com `title`: descrição é texto livre e já
                      chega com 50 caracteres ("Controle Remoto P/ Porta De Aço
                      Automática do Galpão"). Quebrar em três linhas faria cada
                      RC ter altura diferente e a varredura da fila morreria. */}
                  {itensDaRC(rc).length === 0 ? (
                    <span className="text-sm text-muted-foreground">— sem itens</span>
                  ) : (
                    <div className="leading-tight" title={textoDosItens(rc)}>
                      <p className="font-medium truncate">{itensDaRC(rc)[0]?.descricao || "(sem descrição)"}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {qtdDoItem(itensDaRC(rc)[0])}
                        {itensDaRC(rc).length > 1 && (
                          <span className="ml-1 text-primary">
                            +{itensDaRC(rc).length - 1} {itensDaRC(rc).length === 2 ? "item" : "itens"}
                          </span>
                        )}
                        {notaDaRC(rc) && <span> · {notaDaRC(rc)}</span>}
                      </p>
                    </div>
                  )}
                </CarboTableCell>
                <CarboTableCell>
                  <div className="leading-tight">
                    <p className="font-medium">{requesterName(rc)}</p>
                    {setorOf(rc) && <p className="text-xs text-muted-foreground">{deptLabel[setorOf(rc)!] ?? setorOf(rc)}</p>}
                  </div>
                </CarboTableCell>
                <CarboTableCell>{rc.cost_center}</CarboTableCell>
                <CarboTableCell>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span>{rc.motivo ? (MOTIVO_LABELS[rc.motivo] ?? PURCHASE_TYPE_LABELS[rc.purchase_type]) : PURCHASE_TYPE_LABELS[rc.purchase_type]}</span>
                    <CarboBadge variant={escopoOf(rc) === "setor" ? "info" : "secondary"} className="text-[10px]">
                      {escopoOf(rc) === "setor" ? "Setor" : "Individual"}
                    </CarboBadge>
                    {(rc.priority === "critica" || rc.priority === "alta") && (
                      <CarboBadge variant={rc.priority === "critica" ? "destructive" : "warning"} className="text-[10px]">
                        {PRIORITY_LABELS[rc.priority]}
                      </CarboBadge>
                    )}
                  </div>
                </CarboTableCell>
                <CarboTableCell className="font-mono">{formatCurrency(rc.estimated_value)}</CarboTableCell>
                <CarboTableCell className="text-sm text-muted-foreground">{dataBR(rc.needed_by)}</CarboTableCell>
                <CarboTableCell>
                  <CarboBadge variant={statusVariantMap[rc.status]} dot>
                    {REQUEST_STATUS_LABELS[rc.status]}
                  </CarboBadge>
                </CarboTableCell>
                <CarboTableCell onClick={(e) => e.stopPropagation()}>
                  {rc.status === "aprovada" && (
                    <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setGerarOC(rc)}>
                      <PackagePlus className="h-4 w-4" /> Gerar OC
                    </Button>
                  )}
                </CarboTableCell>
              </CarboTableRow>
            ))
          )}
        </CarboTableBody>
      </CarboTable>

      {/* Detalhe */}
      {/* ⚠️ A caixa zera ao FECHAR: observação digitada numa RC não pode
          reaparecer na próxima que se abrir — seria texto de um pedido indo
          parar na decisão de outro. */}
      <Dialog open={!!sel} onOpenChange={(o) => { if (!o) { setSelectedRC(null); setObs(""); } }}>
        <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              Requisição {sel?.rc_number}
              {sel && <CarboBadge variant={statusVariantMap[sel.status]} dot>{REQUEST_STATUS_LABELS[sel.status]}</CarboBadge>}
            </DialogTitle>
            <DialogDescription>
              {sel ? `Aberta em ${dataBR(sel.created_at)}` : "Detalhes da requisição de compra"}
            </DialogDescription>
          </DialogHeader>
          {sel && (
            <div className="space-y-4 min-w-0">
              <div className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
                <div><span className="text-muted-foreground">Solicitante:</span> <strong>{requesterName(sel)}</strong></div>
                {registradoPor(sel) && (
                  <div><span className="text-muted-foreground">Registrado por:</span> <strong>{registradoPor(sel)}</strong></div>
                )}
                <div><span className="text-muted-foreground">Setor:</span> <strong>{setorOf(sel) ? (deptLabel[setorOf(sel)!] ?? setorOf(sel)) : "—"}</strong></div>
                <div><span className="text-muted-foreground">Escopo:</span> <strong>{escopoOf(sel) === "setor" ? "Do setor" : "Individual"}</strong></div>
                {sel.motivo && (
                  <div><span className="text-muted-foreground">Motivo:</span> <strong>{MOTIVO_LABELS[sel.motivo] ?? sel.motivo}</strong></div>
                )}
                {sel.priority && sel.priority !== "normal" && (
                  <div><span className="text-muted-foreground">Prioridade:</span> <strong>{PRIORITY_LABELS[sel.priority]}</strong></div>
                )}
                {sel.needed_by && (
                  <div><span className="text-muted-foreground">Precisa até:</span> <strong>{dataBR(sel.needed_by)}</strong></div>
                )}
                <div><span className="text-muted-foreground">Centro de Custo:</span> <strong>{sel.cost_center}</strong></div>
                <div><span className="text-muted-foreground">Tipo:</span> <strong>{PURCHASE_TYPE_LABELS[sel.purchase_type]}</strong></div>
                <div><span className="text-muted-foreground">Fornecedor sugerido:</span> <strong>{sel.suggested_supplier || "—"}</strong></div>
                <div><span className="text-muted-foreground">Valor estimado:</span> <strong className="kpi-number">{formatCurrency(sel.estimated_value)}</strong></div>
                {sel.reference_url && (
                  <div className="sm:col-span-2"><span className="text-muted-foreground">Link:</span> <a href={sel.reference_url} target="_blank" rel="noopener" className="text-carbo-green underline break-all">{sel.reference_url}</a></div>
                )}
              </div>
              {sel.justification && (
                <div>
                  <p className="text-sm text-muted-foreground mb-1">Justificativa</p>
                  <p className="text-sm bg-muted/50 rounded-lg p-3 whitespace-pre-wrap">{sel.justification}</p>
                </div>
              )}
              {sel.operational_impact && (
                <div>
                  <p className="text-sm text-muted-foreground mb-1">Impacto Operacional</p>
                  <p className="text-sm bg-muted/50 rounded-lg p-3 whitespace-pre-wrap">{sel.operational_impact}</p>
                </div>
              )}
              {sel.items?.length > 0 && (
                <div>
                  <p className="text-sm text-muted-foreground mb-2">Itens</p>
                  <CaixaTabela className="border border-border rounded-lg overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50">
                        <tr>
                          <th className="text-left p-2">Descrição</th>
                          <th className="text-right p-2">Qtd</th>
                          <th className="text-right p-2">Valor Unit.</th>
                          <th className="text-right p-2">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sel.items.map((item, idx) => (
                          <tr key={idx} className="border-t border-border">
                            <td className="p-2">{item.descricao}</td>
                            <td className="p-2 text-right whitespace-nowrap">{item.quantidade} {item.unidade}</td>
                            <td className="p-2 text-right font-mono">{formatCurrency(item.valor_unitario)}</td>
                            <td className="p-2 text-right font-mono">{formatCurrency(item.quantidade * item.valor_unitario)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </CaixaTabela>
                </div>
              )}
              {sel.items?.length > 0 && (
                <div>
                  <p className="text-sm text-muted-foreground mb-2">
                    Cotações por item
                    {!editavel && <span className="ml-1 text-xs">(só leitura)</span>}
                  </p>
                  <CotacoesPanel requestId={sel.id} items={sel.items as any} editable={editavel} />
                </div>
              )}
              {sel.rejection_reason && (
                <div className="bg-destructive/10 rounded-lg p-3">
                  <p className="text-sm font-medium text-destructive">Motivo da Rejeição</p>
                  <p className="text-sm mt-1 whitespace-pre-wrap">{sel.rejection_reason}</p>
                </div>
              )}
            </div>
          )}

          {/* ── Observações e comentários ─────────────────────────────────
              O que se diz ANTES de decidir. A RC tinha texto livre só na ponta
              de quem pede (justificativa) e na de quem recusa (motivo); o meio
              — "pede cotação antes", "fecha com o fornecedor X" — acontecia no
              WhatsApp e não chegava junto com a requisição. */}
          {sel && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground flex items-center gap-1.5">
                <MessageSquare className="h-3.5 w-3.5" /> Observações e comentários
              </p>

              {comentarios.length > 0 && (
                <div className="space-y-2">
                  {comentarios.map((c) => (
                    <div key={c.id} className="rounded-lg bg-muted/50 p-3">
                      <p className="text-xs text-muted-foreground">
                        <strong className="text-foreground">{pessoaPorId.get(c.autor)?.full_name ?? "—"}</strong>
                        {" · "}{dataBR(c.criado_em)}
                        {/* O comentário que veio junto da decisão fica marcado:
                            "comentei no meio do caminho" e "foi isto que eu
                            disse ao aprovar" não são a mesma coisa. */}
                        {c.decisao && (
                          <CarboBadge variant={c.decisao === "aprovada" ? "success" : "destructive"} className="ml-1.5 text-[10px]">
                            ao {c.decisao === "aprovada" ? "aprovar" : "rejeitar"}
                          </CarboBadge>
                        )}
                      </p>
                      <p className="text-sm mt-1 whitespace-pre-wrap">{c.texto}</p>
                    </div>
                  ))}
                </div>
              )}

              {podeMexer && (
                <>
                  <Textarea
                    value={obs}
                    onChange={(e) => setObs(e.target.value)}
                    rows={2}
                    placeholder={sel.status === "aguardando_aprovacao"
                      ? "Observação para esta decisão, ou um recado para quem pediu…"
                      : "Deixe uma observação…"}
                  />
                  <div className="flex items-center justify-between gap-2">
                    {/* ⚠️ O aviso existe porque o texto tem DOIS destinos
                        possíveis, e qual deles é depende do botão. Sem isto,
                        quem escreve e clica em Aprovar não sabe se o que
                        digitou foi junto. */}
                    <p className="text-[11px] text-muted-foreground">
                      {sel.status === "aguardando_aprovacao"
                        ? "Vai junto com a decisão ao aprovar ou rejeitar."
                        : "Fica registrado com seu nome."}
                    </p>
                    <Button
                      variant="outline" size="sm"
                      disabled={!obs.trim() || comentar.isPending}
                      onClick={() => comentar.mutate({ id: sel.id, texto: obs.trim() }, { onSuccess: () => setObs("") })}
                    >
                      Comentar sem decidir
                    </Button>
                  </div>
                </>
              )}

              {!podeMexer && comentarios.length === 0 && (
                <p className="text-xs text-muted-foreground">Nenhuma observação.</p>
              )}
            </div>
          )}

          {sel && (
            <DialogFooter className="flex-col gap-3 sm:flex-col sm:space-x-0">
              <div className="text-xs text-muted-foreground">
                {(sel.status === "aguardando_aprovacao" || sel.status === "aprovada") && (
                  <>
                    Estimado <strong>{formatCurrency(sel.estimated_value)}</strong>
                    {totalCotado > 0 && <> · Cotado <strong className="text-carbo-green">{formatCurrency(totalCotado)}</strong></>}
                    {itensSemCotacao > 0 && <> · <span className="text-warning-foreground">{itensSemCotacao} item(ns) sem cotação</span></>}
                  </>
                )}
                {gestor && sel.status === "aguardando_aprovacao" && bloqueadoPorSerDono && (
                  <p className="mt-1 text-warning-foreground">
                    Esta requisição é sua — quem aprova é outro gestor.
                  </p>
                )}
                {/* ⚠️ A exceção aparece ESCRITA, toda vez. Autoaprovação que
                    acontece em silêncio é a mesma coisa que não ter controle:
                    quem decide precisa ver que está decidindo sozinho, e quem
                    auditar depois precisa achar isto na tela, não só no log. */}
                {gestor && sel.status === "aguardando_aprovacao" && autoaprovando && (
                  <p className="mt-1 text-warning-foreground">
                    Autoaprovação: a requisição é sua e você decide sozinho. Fica registrada em seu nome.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                {podeMexer && podeCancelarRequisicao(sel.status) && (
                  <Button variant="ghost" className="gap-1.5 text-destructive" disabled={ocupado} onClick={() => cancelarRC(sel)}>
                    <Ban className="h-4 w-4" /> Cancelar requisição
                  </Button>
                )}

                {sel.status === "rascunho" && podeMexer && (
                  <Button className="gap-1.5 bg-carbo-green hover:bg-carbo-green/90 text-white" disabled={ocupado} onClick={() => enviarParaAprovacao(sel)}>
                    <Send className="h-4 w-4" /> Enviar para aprovação
                  </Button>
                )}

                {sel.status === "aguardando_aprovacao" && gestor && (
                  <>
                    <Button variant="outline" className="gap-1.5 text-destructive" disabled={ocupado || bloqueadoPorSerDono} onClick={() => rejeitar(sel)}>
                      <XCircle className="h-4 w-4" /> Rejeitar
                    </Button>
                    <Button
                      className="gap-1.5 bg-carbo-green hover:bg-carbo-green/90 text-white"
                      disabled={ocupado || bloqueadoPorSerDono}
                      title={bloqueadoPorSerDono ? "Você não pode aprovar a própria requisição" : undefined}
                      onClick={() => aprovar(sel)}
                    >
                      <CheckCircle2 className="h-4 w-4" /> Aprovar
                    </Button>
                  </>
                )}

                {sel.status === "aprovada" && (
                  <Button
                    className="gap-1.5 bg-carbo-green hover:bg-carbo-green/90 text-white"
                    onClick={() => { setGerarOC(sel); setSelectedRC(null); }}
                  >
                    <PackagePlus className="h-4 w-4" /> Gerar Ordem de Compra
                  </Button>
                )}
              </div>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      <GerarOCDialog rc={gerarOC} onClose={() => setGerarOC(null)} />
    </div>
  );
}
