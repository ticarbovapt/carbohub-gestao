import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DndContext, PointerSensor, useSensor, useSensors, useDraggable, useDroppable, closestCorners, pointerWithin, type CollisionDetection,
  DragOverlay, type DragStartEvent, type DragEndEvent,
} from "@dnd-kit/core";
import { toast } from "sonner";
import { ShoppingBag, Loader2, User, Calendar, MapPin, Phone, Mail, Package, FileText, CreditCard, Truck, Boxes, Weight, Tag, Pencil, CheckCircle2, Gift, Download, FileWarning, Lock } from "lucide-react";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CarboBadge } from "@/components/ui/carbo-badge";
import {
  usePosVendaOrders, usePosVendaRealtime, useUpdateFulfillmentStage, useUpdateShipmentInfo,
  useEstoqueDoPedido, useOpsBySource, fetchNfFiles, type NfFiles,
  POSVENDA_STAGES, colunaDaEtapa, type FulfillmentStage, type PosVendaOrder,
} from "@/hooks/usePosVenda";
import { QuadroRolavel, useParamUrl, intervaloDoAtalho, ErroDeLeitura, type Periodo } from "@carbo/shell";
import { PeriodoFiltro } from "@/components/ui/PeriodoFiltro";
import { gerarEtiquetaPDF, type EtiquetaData } from "@/lib/etiquetaPdf";

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);
const fmtDate = (s: string) => new Date(s).toLocaleDateString("pt-BR");
// Data-only (yyyy-mm-dd) sem shift de fuso.
const fmtDay = (s: string | null) => (s ? new Date(s + "T00:00:00").toLocaleDateString("pt-BR") : "—");
// Formata CNPJ (14 díg.) ou CPF (11 díg.); mantém como veio se não bater.
const fmtDoc = (v: string | null) => {
  const d = (v ?? "").replace(/\D/g, "");
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return v?.trim() || "—";
};
const stageLabel = (k: FulfillmentStage) => POSVENDA_STAGES.find((s) => s.key === colunaDaEtapa(k))?.label ?? k;
// Normaliza volumes (≥1) e peso (aceita vírgula) dos campos de expedição.
const parseVolumes = (v: string): number => { const n = Math.round(Number(v.trim())); return v.trim() !== "" && Number.isFinite(n) && n > 0 ? n : 1; };
const parsePesoKg = (p: string): number | null => { const s = p.trim().replace(",", "."); if (s === "") return null; const n = Number(s); return Number.isFinite(n) && n >= 0 ? n : null; };
// Cotação de frete: campo OPCIONAL. Vazio vira null, nunca zero — zero parece
// "frete grátis" e é indistinguível de "ninguém informou".
const parseCotacao = (v: string): number | null => { const s = v.trim().replace(/\./g, "").replace(",", "."); if (s === "") return null; const n = Number(s); return Number.isFinite(n) && n >= 0 ? n : null; };
const fmtBRLopt = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * A nota interna que interessa à PRODUÇÃO: o texto que o vendedor escreveu em
 * "Notas internas" no `/vender`. A linha "[Estratégico] …" (tipo de ponto,
 * volume, diesel…) é dado COMERCIAL que a mesma coluna carrega
 * (`buildInternalNotes`), e no card só ocuparia espaço — ela fica no detalhe.
 */
function notaParaProducao(t: string | null | undefined): string {
  return (t ?? "").split("\n").filter((l) => !l.trim().startsWith("[Estratégico]")).join("\n").trim();
}

/** "CarboZé 100ml × 100" — o essencial do pedido em uma linha. */
function resumoItens(items: PosVendaOrder["items"] | null | undefined): string {
  if (!Array.isArray(items) || items.length === 0) return "";
  const parte = (i: any) => {
    const nome = i?.produto ?? i?.name ?? "item";
    const qtd = Number(i?.quantidade ?? i?.quantity ?? 0);
    return qtd > 0 ? `${nome} × ${qtd}` : String(nome);
  };
  if (items.length === 1) return parte(items[0]);
  return `${parte(items[0])} +${items.length - 1}`;
}

/**
 * O pedido tem item bonificado?
 *
 * ⚠️ Serve à FÁBRICA, não ao comercial: item bonificado sai em caixa separada,
 * com nota própria (natureza "Remessa em bonificação, doação ou brinde"). Sem
 * este aviso o único sinal é o sufixo "- bonificação" no fim do nome do
 * produto, dentro de um resumo que corta em duas linhas — ou seja, sinal
 * nenhum. Quem separa embala tudo junto e a nota não fecha com o volume.
 *
 * Lê os DOIS modelos: `is_bonificacao` (linha própria, atual) e
 * `bonus_quantity` (quantidade extra na linha paga, histórico).
 */
function itensBonificados(items: PosVendaOrder["items"] | null | undefined) {
  if (!Array.isArray(items)) return [] as { nome: string; qtd: number }[];
  return items
    .map((i: any) => ({
      nome: String(i?.produto ?? i?.name ?? "item"),
      qtd: Number(i?.quantidade ?? i?.quantity ?? 0),
      bonif: i?.is_bonificacao === true,
      legado: Number(i?.bonificacao ?? i?.bonus_quantity ?? 0),
    }))
    .flatMap((i) =>
      i.bonif ? [{ nome: i.nome, qtd: i.qtd }]
      : i.legado > 0 ? [{ nome: i.nome, qtd: i.legado }]
      : [],
    );
}

/**
 * O número da NF no card, agora CLICÁVEL — abre o DANFE.
 *
 * Pedido da logística em 23/09/2026: o papel precisa acompanhar a carga, e até
 * aqui o número era só informação. Baixá-lo exigia abrir a modal de etiqueta,
 * que nem sempre é a etapa em que a pessoa está.
 *
 * ⚠️ **BUSCA PRIMEIRO, abre depois** — e as duas tentativas anteriores de ser
 * mais esperto que isso custaram dois commits.
 *
 * Eu abria uma aba em branco no clique e só depois a levava até a URL, com medo
 * de o bloqueador de pop-up recusar um `window.open` feito após o `await`.
 * Deu duas coisas erradas, nesta ordem:
 *
 *   1ª  `window.open("", "_blank", "noopener")` devolve **null por
 *       ESPECIFICAÇÃO** — "sem opener" é literalmente não devolver a
 *       referência. O código leu o null como bloqueio e abandonou a aba que
 *       ele mesmo tinha aberto: `about:blank` empilhados e nenhum arquivo.
 *   2ª  Corrigido isso, o arquivo abria — mas a aba em branco ainda piscava
 *       antes, e quando a busca falha ela sobra na barra.
 *
 * O `BaixarNFButton` do Finanças nunca teve nada disso: ele busca e chama
 * `window.open(pdf, "_blank", "noopener")` no `onSuccess`. Funciona porque o
 * Chrome libera o pop-up numa janela curta depois do gesto, e uma chamada só
 * cabe nela. **O padrão que já estava provado no repo era o simples** — eu
 * inventei um mais defensivo sem medir se o problema existia.
 *
 * ⚠️ Sem PDF, cai no XML; sem os dois, avisa. O DANFE só existe no detalhe
 * `GET /nfe/{id}` do Bling, e o `fetchNfFiles` busca ao vivo quando falta — mas
 * nota recém-emitida pode não ter link ainda, e isso precisa ser DITO.
 *
 * ⚠️ `stopPropagation` nos dois: o card inteiro abre o detalhe no clique e o
 * kanban é arrastável (`onPointerDown`). Sem isso, baixar a nota arrastaria o
 * card de coluna.
 */
/**
 * Qual nota, e de QUAL conta Bling.
 *
 * ⚠️ A nota pode estar na matriz (`bling_nf_id`) ou na filial (`bling2_nf_id`),
 * e as duas contas numeram do zero: procurar um id da filial em `bling_nfe` ou
 * não acha NADA, ou — pior — acha a nota de outra empresa com o mesmo número e
 * entrega o PDF errado para o cliente.
 *
 * ⚠️ Num lugar SÓ porque o Rastreio pergunta isto em cinco pontos (o chip de
 * "NF Finalizada", o de "Emitir etiqueta", o portão fiscal, a chave do código
 * de barras e o nº impresso na etiqueta). Cinco condições iguais em cinco
 * lugares são cinco condições que divergem depois — a mesma regra do
 * `enderecoFaturamentoOuNulo()` no /vender.
 */
function notaDoPedido(o: PosVendaOrder, qual: "venda" | "bonificacao") {
  const daFilial = qual === "bonificacao" ? o.bling2_nf_bonificacao_id : o.bling2_nf_id;
  if (daFilial) {
    return {
      id: daFilial,
      numero: qual === "bonificacao" ? o.invoice2_bonificacao_number : o.invoice2_number,
      chave: qual === "bonificacao" ? o.nf2_bonificacao_access_key : o.nf2_access_key,
      conta: 2 as const,
    };
  }
  return {
    id: qual === "bonificacao" ? o.bling_nf_bonificacao_id : o.bling_nf_id,
    numero: qual === "bonificacao" ? o.invoice_bonificacao_number : o.invoice_number,
    chave: qual === "bonificacao" ? o.nf_bonificacao_access_key : o.nf_access_key,
    conta: 1 as const,
  };
}

/**
 * O pedido tem alguma linha PAGA, ou é 100% brinde?
 *
 * ⚠️ É esta pergunta — e não "tem nota?" — que separa pedido com documento
 * faltando de pedido que nunca vai ter nota de venda. Existem os dois:
 * `BLING-21`, `BLING-61` e `BLING-72` são só de bonificação, têm uma nota e
 * nenhuma de venda, e estão CERTOS assim (a `20260996` os deixou fora do
 * faturamento de propósito).
 *
 * Lê os dois modelos, como `itensBonificados`: `is_bonificacao` é a marca
 * atual; no histórico a bonificação era quantidade extra numa linha paga, e
 * essa linha é de venda.
 */
function temLinhaDeVenda(items: PosVendaOrder["items"] | null | undefined) {
  if (!Array.isArray(items)) return false;
  return items.some((i: any) => i?.is_bonificacao !== true);
}

/**
 * ⚠️ A REMESSA chegou e a nota de VENDA não — o caso OPOSTO do aviso que já
 * existe na modal de etiqueta, e ninguém avisava.
 *
 * Medido em 01/10/2026 no `V2026090001`: R$ 2.600 (CarboPRO 100ml × 200, linha
 * PAGA), `fulfillment_stage = 'em_transporte'`, com a remessa de bonificação
 * `000940` vinculada e `bling2_nf_id` NULO. A carga saiu com nota de brinde e
 * sem nota de venda, e alguém moveu o card à mão passando por cima disso — sem
 * erro nenhum, porque nada olhava para esta combinação.
 *
 * O aviso da modal cobre "tem item bonificado e falta a REMESSA". Este cobre
 * "tem a remessa e falta a VENDA". Mesma dupla de notas, faltas opostas: um
 * aviso só nunca ia pegar os dois.
 *
 * ⚠️ E ele mora no CARD, não na modal — a modal de etiqueta é de UMA etapa, e
 * este pedido já tinha passado dela. Aviso que só aparece na etapa em que o
 * erro ainda não aconteceu é aviso que chega tarde.
 */
function faltaNotaDeVenda(o: PosVendaOrder) {
  return !notaDoPedido(o, "venda").id
    && !!notaDoPedido(o, "bonificacao").id
    && temLinhaDeVenda(o.items);
}

/**
 * As notas do pedido, prontas para baixar.
 *
 * ⚠️ Aparece EM TODA ETAPA a partir do momento em que existe nota — não só em
 * "NF Finalizada" e "Emitir etiqueta", como era. O pedido continua precisando
 * do papel depois de sair para transporte e depois de entregue: é aí que o
 * cliente liga pedindo a DANFE, e quem atende tinha de abrir o Faturamento
 * para achá-la. Chip que some quando o card anda é chip que só serve na
 * etapa em que ninguém precisava dele.
 *
 * ⚠️ E as DUAS notas quando houver bonificação — a de venda e a remessa. Elas
 * viajam juntas com a carga, e mostrar só a primeira é como a logística ficou
 * sem a segunda até 22/09.
 */
function ChipsDaNota({ o, variant }: {
  o: PosVendaOrder;
  variant: "success" | "info" | "warning";
}) {
  const venda = notaDoPedido(o, "venda");
  const bonif = notaDoPedido(o, "bonificacao");
  if (!venda.id && !bonif.id) return null;

  return (
    /* ⚠️ `stopPropagation`: o card inteiro abre o detalhe no clique, e sem isto
       baixar a nota abriria a modal por cima do download. */
    <div className="flex flex-wrap gap-1.5"
         onClick={(e) => e.stopPropagation()}
         onPointerDown={(e) => e.stopPropagation()}>
      {venda.id && (
        <ChipNf nfId={venda.id} numero={venda.numero} conta={venda.conta}
                variant={variant} rotulo={bonif.id ? "NF venda" : "NF"} />
      )}
      {bonif.id && (
        <ChipNf nfId={bonif.id} numero={bonif.numero} conta={bonif.conta}
                variant="warning" rotulo="NF bonif." />
      )}
    </div>
  );
}

function ChipNf({ nfId, numero, conta, variant, rotulo }: {
  nfId: number | null;
  numero: string | null;
  /** ⚠️ Decide a TABELA onde o PDF é procurado. Ver `notaDoPedido`. */
  conta: 1 | 2;
  variant: "success" | "info" | "warning";
  rotulo: string;
}) {
  const [baixando, setBaixando] = useState(false);
  const texto = `${rotulo} ${numero || (nfId ? `#${nfId}` : "emitida")}`;

  async function baixar(e: React.MouseEvent) {
    e.stopPropagation();
    if (!nfId || baixando) return;

    setBaixando(true);
    try {
      const nf = await fetchNfFiles(nfId, conta);
      const url = nf?.pdf_url || nf?.xml_url;
      if (!url) {
        // ⚠️ Diz QUAL conta. Com duas no ar, "não tem arquivo no Bling" manda a
        // pessoa conferir no painel errado — e conferir no painel errado
        // devolve "a nota está lá, o sistema é que está quebrado".
        toast.error(`A nota ainda não tem arquivo no Bling (${conta === 2 ? "filial SP" : "matriz"}). ` +
                    "Tente de novo em alguns minutos.");
        return;
      }
      // Mesma chamada do `BaixarNFButton` do Finanças. Nenhuma aba nasce antes:
      // ou abre no arquivo, ou não abre aba nenhuma.
      if (!window.open(url, "_blank", "noopener")) {
        toast.error("O navegador bloqueou a aba. Libere pop-ups para este site e tente de novo.");
      }
    } catch {
      toast.error("Não consegui buscar o arquivo da nota.");
    } finally {
      setBaixando(false);
    }
  }

  // Sem id da nota não há o que baixar — segue como etiqueta, não como botão.
  // Botão que não faz nada é pior que texto: ele promete.
  if (!nfId) return <CarboBadge variant={variant} className="gap-1">{texto}</CarboBadge>;

  return (
    <button type="button" onClick={baixar} onPointerDown={(e) => e.stopPropagation()}
      disabled={baixando} title="Baixar DANFE"
      className="inline-flex items-center gap-1 disabled:opacity-60">
      <CarboBadge variant={variant} className="gap-1 cursor-pointer hover:brightness-125 transition-[filter]">
        {baixando ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
        {texto}
      </CarboBadge>
    </button>
  );
}

/** "set/26" — mês devido da parcela. */
function fmtMes(d: string): string {
  return new Date(d + "T12:00:00").toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
}

/** Dias até a entrega combinada. Vermelho quando venceu, âmbar na semana. */
function diasAte(d: string): number {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  return Math.round((new Date(d + "T12:00:00").getTime() - hoje.getTime()) / 86400000);
}
function prazoTexto(d: string): string {
  const n = diasAte(d);
  if (n < 0) return `${Math.abs(n)}d atrasado`;
  if (n === 0) return "hoje";
  return `${n}d`;
}
function prazoCor(d: string): string {
  const n = diasAte(d);
  if (n < 0) return "text-destructive";
  if (n <= 3) return "text-amber-500";
  return "text-muted-foreground";
}

function VendedorTag({ name, avatar }: { name: string; avatar: string | null }) {
  return (
    <span className="flex items-center gap-1 min-w-0" title={name}>
      {avatar
        ? <img src={avatar} alt="" className="h-5 w-5 rounded-full object-cover shrink-0" />
        : <User className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate">{name}</span>
    </span>
  );
}

// Wrappers dnd-kit por render-prop — mantêm o JSX do card/coluna inline e só
// injetam os handlers de arraste (a lógica de etapa/portão fica no PosVenda).
/* eslint-disable @typescript-eslint/no-explicit-any */
function DraggableCard({ id, children }: { id: string; children: (d: { setNodeRef: (el: HTMLElement | null) => void; listeners: any; attributes: any; isDragging: boolean }) => ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id });
  return <>{children({ setNodeRef, listeners, attributes, isDragging })}</>;
}
function DroppableColumn({ id, children }: { id: string; children: (isOver: boolean, setNodeRef: (el: HTMLElement | null) => void) => ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <>{children(isOver, setNodeRef)}</>;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// A coluna é o alvo de quem está EMBAIXO do ponteiro (padrão dos quadros):
// `closestCorners` sozinho media cantos de colunas altas e às vezes escolhia a
// vizinha. Ele fica de reserva para o vão entre colunas.
const colunaSobOPonteiro: CollisionDetection = (args) => {
  const sob = pointerWithin(args);
  return sob.length ? sob : closestCorners(args);
};

// O CONTEÚDO do card, memorizado. Durante o arraste o dnd-kit re-renderiza
// todo card arrastável a cada coluna sobrevoada; com dezenas de cards (cada um
// com o seu Select) isso travava o movimento. Memorizado, o que re-renderiza é
// só a casca (`DraggableCard`), e o conteúdo fica como estava.
const CorpoDoCard = memo(function CorpoDoCard({ o, op, onStage, onEtiqueta }: {
  o: PosVendaOrder;
  op: { done: number; total: number; sector: string } | undefined;
  onStage: (o: PosVendaOrder, stage: FulfillmentStage) => void;
  onEtiqueta: (o: PosVendaOrder) => void;
}) {
  /* ⚠️ O card faz sentido com a COLUNA em que está: entregue ou cancelado não
     tem prazo a cumprir ("5d atrasado" num pedido entregue lia como problema),
     nem caixa a separar, nem carga a segurar. */
  const finalizado = o.fulfillment_stage === "entregue" || o.fulfillment_stage === "cancelado";
  return (
    <>
      {/* Recorrência primeiro: o mês devido é a informação que
          define este card — sem ela, três parcelas do mesmo
          cliente ficam indistinguíveis. */}
      {o.recurrence_total && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wide text-violet-400">
            {o.scheduled_month ? fmtMes(o.scheduled_month) : "recorrência"}
          </span>
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {o.recurrence_index}/{o.recurrence_total}
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-0.5">
        <span className="font-semibold text-[15px] leading-snug line-clamp-2 min-w-[9rem] flex-1">{o.customer_name}</span>
        <span className="text-sm font-semibold tabular-nums shrink-0 ml-auto">{brl(Number(o.total))}</span>
      </div>
      {/* O QUE é o pedido. Antes o card só dizia quem e quanto —
          a Separação tinha de abrir o detalhe para saber o item. */}
      {!finalizado && itensBonificados(o.items).length > 0 && (
        <div className="rounded-md border border-amber-400/50 bg-amber-50 dark:bg-amber-950/30 px-2 py-1">
          <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1">
            <Gift className="h-3 w-3 shrink-0" /> Caixa separada de bonificação
          </p>
          {itensBonificados(o.items).map((b, n) => (
            <p key={n} className="text-[11px] text-amber-700/90 dark:text-amber-300/90 truncate">
              {b.nome} × {b.qtd}
            </p>
          ))}
        </div>
      )}
      {/* Nota interna da venda — para a produção ver sem abrir o pedido
          (ex.: "faturar só quando for enviar"). Nunca vai ao cliente. */}
      {!finalizado && notaParaProducao(o.internal_notes) && (
        <div className="rounded-md border border-sky-500/40 bg-sky-500/5 px-2 py-1"
             title={notaParaProducao(o.internal_notes)}>
          <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1">
            <Lock className="h-3 w-3 shrink-0" /> Nota interna
          </p>
          <p className="text-[11px] text-foreground/80 whitespace-pre-line line-clamp-3">
            {notaParaProducao(o.internal_notes)}
          </p>
        </div>
      )}
      {/* ⚠️ VERMELHO, não âmbar: o de cima é procedimento
          ("embale separado"), este é documento fiscal
          faltando numa carga que pode já estar na rua. */}
      {/* Entregue sem a nota de venda continua sendo problema fiscal — o
          aviso fica, sem o "não despache". Cancelado não precisa de nota. */}
      {o.fulfillment_stage !== "cancelado" && faltaNotaDeVenda(o) && (
        <div className="rounded-md border border-red-400/60 bg-red-50 dark:bg-red-950/30 px-2 py-1">
          <p className="text-[11px] font-semibold text-red-700 dark:text-red-300 flex items-center gap-1">
            <FileWarning className="h-3 w-3 shrink-0" /> Só a NF de bonificação está vinculada
          </p>
          <p className="text-[11px] text-red-700/90 dark:text-red-300/90">
            {finalizado ? "Falta a NF de venda." : "Falta a NF de venda — não despache sem ela."}
          </p>
        </div>
      )}
      {resumoItens(o.items) && (
        <p className="text-xs text-foreground/80 leading-snug line-clamp-2">{resumoItens(o.items)}</p>
      )}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground font-mono">{o.order_number || "—"}</p>
        {!finalizado && o.status !== "agendado" && o.agreed_delivery_date && (
          <span className={`text-[11px] tabular-nums font-medium ${prazoCor(o.agreed_delivery_date)}`}>
            {prazoTexto(o.agreed_delivery_date)}
          </span>
        )}
      </div>
      {o.fulfillment_stage === "criar_op" && (
        o.production_done ? (
          <CarboBadge variant="success" className="gap-1">Produzido — mover p/ Em Separação</CarboBadge>
        ) : op ? (
          <CarboBadge variant="default" className="gap-1">
            {op.done}/{op.total} produzidas · {op.sector}
          </CarboBadge>
        ) : (
          <CarboBadge variant="warning" className="gap-1">Sem OP — mover p/ Pedido Recebido e voltar</CarboBadge>
        )
      )}
      {/* ⚠️ A nota de VENDA tem de ESTAR FALTANDO para o selo
          dizer que falta. Sem essa condição ele afirmava
          "aguardando NF" com o chip "NF 000303" renderizado
          logo abaixo, na mesma pilha — relatado pelo dono do
          processo em 01/10/2026, nos 9 cards da Brisanet.

          O selo lia a ETAPA e o chip lia o FATO, e quando os
          dois discordam quem está errado é quem não olhou o
          fato. A etapa travada é problema à parte (há
          `update` de destravamento para ela); um selo que
          mente não se conserta destravando — ele volta a
          mentir no próximo pedido que ficar preso. */}
      {o.fulfillment_stage === "gerar_nf"
        && !notaDoPedido(o, "venda").id && (
        <CarboBadge variant="warning" className="gap-1">Liberado no Faturamento — aguardando NF</CarboBadge>
      )}
      {/* ⚠️ SEM condição de etapa. A nota passa a acompanhar o
          card até o fim: é depois da entrega que o cliente liga
          pedindo a DANFE, e quem atende tinha de ir ao
          Faturamento procurar. A cor acompanha a etapa — verde em
          "NF Finalizada", azul daí em diante — porque ali ela é
          a conquista da etapa, e depois é referência.
          Desde 29/10/2026 "NF Finalizada" não existe: a nota traz o card
          direto para "Emitir Etiqueta", e é ali que ela fica verde. */}
      <ChipsDaNota o={o}
        variant={colunaDaEtapa(o.fulfillment_stage) === "emitir_etiqueta" ? "success" : "info"} />
      {(colunaDaEtapa(o.fulfillment_stage) === "emitir_etiqueta" || o.fulfillment_stage === "etiqueta_emitida") && (
        <div onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
          {/* Em "Etiqueta emitida" o botão continua, para REIMPRIMIR: caixa
              rasgada, volume a mais, impressora que travou. */}
          <Button size="sm" variant={o.fulfillment_stage === "etiqueta_emitida" ? "ghost" : "outline"}
            className="w-full h-9 text-xs gap-1.5"
            onClick={() => onEtiqueta(o)}>
            <Tag className="h-3.5 w-3.5" /> {o.fulfillment_stage === "etiqueta_emitida" ? "Reimprimir etiqueta" : "Emitir etiqueta"}
          </Button>
        </div>
      )}
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        {o.vendedor_name && <VendedorTag name={o.vendedor_name} avatar={o.vendedor_avatar} />}
        <span className="flex items-center gap-1 shrink-0"><Calendar className="h-3.5 w-3.5" /> {fmtDate(o.created_at)}</span>
      </div>
      {/* Parcela agendada não muda de etapa à mão: ela entra na
          fila sozinha quando o mês chega. Botão aqui só
          convidaria a puxar produção de dezembro em agosto. */}
      {o.status === "agendado" ? (
        <p className="text-[11px] text-muted-foreground leading-snug pt-0.5 border-t border-dashed border-border">
          Entra na fila em {o.scheduled_month ? fmtMes(o.scheduled_month) : "seu mês"} · editável até faturar
        </p>
      ) : (
      <div onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <Select
          value={colunaDaEtapa(o.fulfillment_stage)}
          onValueChange={(v) => onStage(o, v as FulfillmentStage)}
        >
          <SelectTrigger className="h-9 text-xs mt-0.5"><SelectValue /></SelectTrigger>
          <SelectContent>
            {POSVENDA_STAGES.map((s) => (
              <SelectItem key={s.key} value={s.key} className="text-xs">{s.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      )}
    </>
  );
});

export default function PosVenda() {
  /* Período dos FINALIZADOS (Entregue e Cancelado) — o seletor de período dos
     apps, e SÓ para essas duas colunas: os pedidos em andamento aparecem
     sempre todos (esconder um pedido em operação não faz sentido).
     URL: `?finalizados=de,ate` (ex. `2026-10-01,2026-10-31`) ou `=tudo`; sem
     nada, os últimos 30 dias. ⚠️ Os valores antigos (`30`, `90`, `tudo`)
     continuam lidos. */
  const [finalizadosUrl, setFinalizadosUrl] = useParamUrl("finalizados", "", { replace: true });
  const finalizados: Periodo = (() => {
    if (finalizadosUrl === "tudo") return { from: "", to: "" };
    const m = /^(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})$/.exec(finalizadosUrl);
    if (m) return m[1] <= m[2] ? { from: m[1], to: m[2] } : { from: m[2], to: m[1] };
    if (finalizadosUrl === "90") return intervaloDoAtalho("90d");
    return intervaloDoAtalho("30d");
  })();
  const setFinalizados = (p: Periodo) => {
    const padrao = intervaloDoAtalho("30d");
    if (p.from === padrao.from && p.to === padrao.to) return setFinalizadosUrl(null);
    setFinalizadosUrl(!p.from && !p.to ? "tudo" : `${p.from},${p.to}`);
  };
  const { data, isLoading, error, refetch } = usePosVendaOrders(finalizados);
  usePosVendaRealtime(); // move card → reflete na tela de todos ao vivo
  const orders = data?.orders ?? [];
  const updateStage = useUpdateFulfillmentStage();
  const updateShipInfo = useUpdateShipmentInfo();
  const [dragId, setDragId] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const [detail, setDetailState] = useState<PosVendaOrder | null>(null);
  // O pedido aberto vira `?pedido=<id>`: o endereço da barra abre o MESMO
  // detalhe no F5 e no colega que recebe o link, e o Voltar o fecha. O estado
  // local continua guardando o objeto (a edição de expedição o atualiza na
  // hora); a URL guarda só QUAL pedido.
  // Abrir grava com push (o Voltar fecha); fechar pelo X grava com replace,
  // senão o Voltar seguinte reabriria o pedido que a pessoa acabou de fechar.
  const [pedidoUrl, setPedidoUrl] = useParamUrl("pedido");
  const [, tirarPedidoUrl] = useParamUrl("pedido", "", { replace: true });
  const setDetail = (v: PosVendaOrder | null | ((d: PosVendaOrder | null) => PosVendaOrder | null)) => {
    const novo = typeof v === "function" ? v(detail) : v;
    setDetailState(novo);
    if ((novo?.id ?? "") === pedidoUrl) return;
    if (novo) setPedidoUrl(novo.id); else tirarPedidoUrl(null);
  };
  useEffect(() => {
    if (!pedidoUrl) { if (detail) setDetailState(null); return; }
    if (detail?.id === pedidoUrl) return;
    const achado = orders.find((o) => o.id === pedidoUrl);
    if (achado) setDetailState(achado);
  }, [pedidoUrl, orders]); // eslint-disable-line react-hooks/exhaustive-deps
  // Edição RÁPIDA de expedição no detalhe — só operacional (volumes/peso/
  // transportadora). Fiscal (CNPJ/IE/pagamento/faturamento) NÃO é editável aqui.
  const [editShip, setEditShip] = useState(false);
  const [edVolumes, setEdVolumes] = useState("");
  const [edPeso, setEdPeso] = useState("");
  const [edCarrier, setEdCarrier] = useState("");
  const [edCotacao, setEdCotacao] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  useEffect(() => { setEditShip(false); }, [detail?.id]);
  const startEditShip = () => {
    if (!detail) return;
    setEdVolumes(detail.shipment_volumes != null ? String(detail.shipment_volumes) : "");
    setEdPeso(detail.shipment_weight_kg != null ? String(detail.shipment_weight_kg).replace(".", ",") : "");
    setEdCarrier(detail.shipment_carrier ?? "");
    setEdCotacao(detail.shipment_quote_value != null ? String(detail.shipment_quote_value).replace(".", ",") : "");
    setEditShip(true);
  };
  async function saveEditShip() {
    if (!detail) return;
    setSavingEdit(true);
    try {
      const volumes = edVolumes.trim() === "" ? null : parseVolumes(edVolumes);
      const weightKg = parsePesoKg(edPeso);
      const carrier = edCarrier.trim() || null;
      const quoteValue = parseCotacao(edCotacao);
      await updateShipInfo.mutateAsync({ id: detail.id, volumes, weightKg, carrier, quoteValue });
      setDetail((d) => (d ? { ...d, shipment_volumes: volumes, shipment_weight_kg: weightKg, shipment_carrier: carrier, shipment_quote_value: quoteValue } : d));
      setEditShip(false);
    } finally {
      setSavingEdit(false);
    }
  }
  // Pedido + destino aguardando confirmação (Em Separação OU Criar Ordem de Produção).
  const [pending, setPending] = useState<{ order: PosVendaOrder; target: FulfillmentStage } | null>(null);
  // ── Expedição em DOIS momentos ────────────────────────────────────────────
  //
  // Antes tudo era perguntado de uma vez ao ir para "Gerar Nota Fiscal":
  // volumes, peso e transportadora. Só que quem sabe cada coisa é gente
  // diferente, em hora diferente.
  //
  // Volumes e peso saem da BANCADA, no momento em que o pedido é fechado —
  // quem separa acabou de contar as caixas e pesar. Transportadora e valor da
  // cotação vêm DEPOIS, de quem cota o frete, e dependem justamente do peso
  // e do volume já conhecidos. Perguntar tudo junto obrigava a adivinhar
  // metade ou a voltar no card para corrigir.
  //
  //   Em Separação → Separado   : volumes + peso
  //   Separado     → Gerar NF   : transportadora + valor da cotação (opcional)

  // 1º momento: ao SEPARAR.
  const [sepOrder, setSepOrder] = useState<PosVendaOrder | null>(null);
  const [sepVolumes, setSepVolumes] = useState("");
  const [sepPeso, setSepPeso] = useState("");
  const [sepSaving, setSepSaving] = useState(false);
  useEffect(() => {
    if (sepOrder) {
      setSepVolumes(sepOrder.shipment_volumes != null ? String(sepOrder.shipment_volumes) : "1");
      setSepPeso(sepOrder.shipment_weight_kg != null ? String(sepOrder.shipment_weight_kg).replace(".", ",") : "");
    }
  }, [sepOrder]);

  // 2º momento: ao ir para "Gerar Nota Fiscal".
  const [gnfOrder, setGnfOrder] = useState<PosVendaOrder | null>(null);
  const [gnfCarrier, setGnfCarrier] = useState("");
  const [gnfCotacao, setGnfCotacao] = useState("");
  const [gnfSaving, setGnfSaving] = useState(false);
  useEffect(() => {
    if (gnfOrder) {
      setGnfCarrier(gnfOrder.shipment_carrier ?? "");
      setGnfCotacao(gnfOrder.shipment_quote_value != null ? String(gnfOrder.shipment_quote_value).replace(".", ",") : "");
    }
  }, [gnfOrder]);

  // ── Emitir etiqueta (SÓ LEITURA — dados vêm do card; edição é no detalhe) ──
  const [etiquetaOrder, setEtiquetaOrder] = useState<PosVendaOrder | null>(null);
  const [etqChave, setEtqChave] = useState<string | null>(null);
  // ⚠️ As DUAS notas do pedido. Venda com brinde despacha com a nota de venda
  // MAIS a remessa de bonificação, que acompanha a caixa separada — sem as duas
  // o transporte recusa a carga. A tela já avisava da caixa; faltava o papel.
  const [etqNfs, setEtqNfs] = useState<{ venda: NfFiles | null; bonificacao: NfFiles | null }>(
    { venda: null, bonificacao: null },
  );
  const [gerando, setGerando] = useState(false);
  useEffect(() => {
    if (!etiquetaOrder) return;
    setEtqChave(null);
    setEtqNfs({ venda: null, bonificacao: null });

    // Busca best-effort. Nenhuma das duas bloqueia a emissão da etiqueta: NF
    // indisponível cai para o nº do pedido no código de barras, como sempre.
    const nfVenda = notaDoPedido(etiquetaOrder, "venda");
    const nfBonif = notaDoPedido(etiquetaOrder, "bonificacao");
    if (nfVenda.id) {
      fetchNfFiles(nfVenda.id, nfVenda.conta).then((nf) => {
        // ⚠️ O código de barras é o da nota de VENDA, nunca o da remessa. A
        // etiqueta identifica a carga faturada; a bonificação viaja junto.
        setEtqChave(nf?.chave_acesso ?? null);
        setEtqNfs((a) => ({ ...a, venda: nf }));
      }).catch(() => {});
    }
    if (nfBonif.id) {
      fetchNfFiles(nfBonif.id, nfBonif.conta)
        .then((nf) => setEtqNfs((a) => ({ ...a, bonificacao: nf })))
        .catch(() => {});
    }
  }, [etiquetaOrder]);

  // Volumes efetivos (mínimo 1) do card em emissão — nº de etiquetas.
  const etqTotalVolumes = etiquetaOrder?.shipment_volumes && etiquetaOrder.shipment_volumes > 0 ? etiquetaOrder.shipment_volumes : 1;

  // Gera a etiqueta usando os dados JÁ salvos no card (sem editar aqui).
  // Gerou o PDF ⇒ o card vai para "Etiqueta emitida · aguardando despacho";
  // moveToTransporte=true ⇒ direto para Em Transporte. Os dois respeitam o
  // portão da NF. Reimpressão (já em "Etiqueta emitida") não move nada.
  async function emitirEtiqueta(order: PosVendaOrder, moveToTransporte: boolean) {
    setGerando(true);
    try {
      const volumes = order.shipment_volumes && order.shipment_volumes > 0 ? order.shipment_volumes : 1;
      const payload: EtiquetaData = {
        order_number: order.order_number,
        // ⚠️ O nº impresso é o da nota de VENDA, da conta que a emitiu. Com a
        // leitura antiga, etiqueta de pedido faturado na filial saía SEM número
        // de nota — e a etiqueta é o documento que viaja com a carga.
        invoice_number: notaDoPedido(order, "venda").numero
          ?? (notaDoPedido(order, "venda").id ? `#${notaDoPedido(order, "venda").id}` : null),
        cnpj: order.cnpj,
        customer_name: order.customer_name,
        delivery_address: order.delivery_address,
        delivery_city: order.delivery_city,
        delivery_state: order.delivery_state,
        delivery_zip: order.delivery_zip,
        volumes,
        weightKg: order.shipment_weight_kg,
        transportadora: order.shipment_carrier,
        chaveAcesso: etqChave,
      };
      await gerarEtiquetaPDF(payload);
      if (moveToTransporte) {
        requestStage(order, "em_transporte");
      } else if (colunaDaEtapa(order.fulfillment_stage) === "emitir_etiqueta") {
        requestStage(order, "etiqueta_emitida");
      }
      setEtiquetaOrder(null);
    } finally {
      setGerando(false);
    }
  }

  // Estoque HUB-RN dos itens do pedido em confirmação (checagem real).
  const pendingItems = useMemo(
    () => (Array.isArray(pending?.order.items) ? pending!.order.items : []),
    [pending],
  );
  const { data: linhasEstoque = [], isLoading: stockLoading, error: stockError, refetch: refetchStock } = useEstoqueDoPedido(pendingItems, !!pending);
  // Uma linha por produto FÍSICO (a linha PDV e a bonificação caem no pai), mais
  // os itens sem produto vinculado, que não dá para conferir.
  const stockLines = [
    ...linhasEstoque.map((l) => ({ name: l.name, needed: l.needed, available: l.available as number | null, linked: true, ok: l.available >= l.needed })),
    ...pendingItems
      .filter((it) => !it.product_id && (it as { kind?: string }).kind !== "service")
      .map((it) => ({ name: it.name ?? "Item", needed: Number(it.quantity) || 0, available: null as number | null, linked: false, ok: false })),
  ];
  const allInStock = stockLines.length > 0 && stockLines.every((l) => l.linked && l.ok);
  const anyUnlinked = stockLines.some((l) => !l.linked);
  const stockKnown = stockLines.length > 0 && !anyUnlinked;
  const hasStock = stockKnown && allInStock;
  // Alvo de separação da caixa: se o operador mandou direto pra "Separado",
  // confirma pra "Separado" (deduz o estoque); senão, "Em Separação".
  const sepTarget: FulfillmentStage = pending?.target === "separado" ? "separado" : "separando";
  const sepLabel = sepTarget === "separado" ? "Separado" : "Em Separação";

  // Acompanhamento: em que setor da produção está cada pedido de "Criar OP".
  const criarOpIds = useMemo(
    () => orders.filter((o) => o.fulfillment_stage === "criar_op").map((o) => o.id),
    [orders],
  );
  const { data: opByOrder = {} } = useOpsBySource(criarOpIds, criarOpIds.length > 0);

  const byStage = useMemo(() => {
    const map: Record<string, PosVendaOrder[]> = {};
    for (const s of POSVENDA_STAGES) map[s.key] = [];
    // `colunaDaEtapa`: etapa que deixou de ser coluna (nf_finalizada) não pode
    // sumir do quadro — ela aparece na coluna que a substituiu.
    for (const o of orders) (map[colunaDaEtapa(o.fulfillment_stage)] ??= []).push(o);
    return map;
  }, [orders]);

  // Portão: mover para "Em Separação", "Separado" ou "Criar Ordem de Produção" abre
  // a caixa de confirmação ciente do estoque (a decisão final é do operador).
  // "Separado" é o ponto em que o estoque é REALMENTE deduzido — por isso também
  // passa pelo portão (B10: mover direto pra Separado não pode pular a conferência).
  // Portão fiscal: não deixa o pedido ir pra Transporte/Entregue sem NF emitida.
  // Considera "com NF" quem já tem bling_nf_id/nº ou já chegou a "Emitir Etiqueta"
  // (a etapa em que a NF vinculada põe o card).
  const STAGE_ORDER = POSVENDA_STAGES.map((s) => s.key);
  const hasNF = (o: PosVendaOrder) =>
    // ⚠️ `notaDoPedido` e não `o.bling_nf_id`: o portão fiscal recusava mover
    // para Transporte um pedido faturado na FILIAL, dizendo "emita a NF antes"
    // sobre um pedido que já tinha nota. A trava estava certa; ela é que não
    // enxergava a segunda conta.
    !!notaDoPedido(o, "venda").id || !!notaDoPedido(o, "venda").numero ||
    STAGE_ORDER.indexOf(colunaDaEtapa(o.fulfillment_stage)) >= STAGE_ORDER.indexOf("emitir_etiqueta");

  function requestStage(order: PosVendaOrder, stage: FulfillmentStage) {
    if (colunaDaEtapa(order.fulfillment_stage) === stage) return;
    if ((stage === "emitir_etiqueta" || stage === "etiqueta_emitida" || stage === "em_transporte" || stage === "entregue") && !hasNF(order)) {
      toast.error("Emita a NF antes de gerar etiqueta/enviar", {
        description: "Este pedido ainda não tem nota fiscal. A etiqueta mostra o nº da NF — quando a nota é vinculada em “Gerar Nota Fiscal”, o card vai sozinho para “Emitir Etiqueta”.",
      });
      return;
    }
    // Ao ir para "Gerar Nota Fiscal": abre a caixa de expedição (volumes/peso/
    // transportadora) — é onde operações informa esses dados p/ a etiqueta.
    if (stage === "gerar_nf") { setGnfOrder(order); return; }
    if (stage === "separando" || stage === "criar_op" || stage === "separado") { setPending({ order, target: stage }); return; }
    updateStage.mutate({ id: order.id, stage });
  }

  // Aplica a etapa escolhida na caixa de conferência de estoque e fecha.
  // "Separado" não vai direto: encadeia na caixa de volumes/peso, porque é o
  // momento em que quem separou tem as caixas contadas e pesadas na mão.
  function commitStage(stage: FulfillmentStage) {
    const order = pending?.order;
    setPending(null);
    if (!order) return;
    if (stage === "separado") { setSepOrder(order); return; }
    updateStage.mutate({ id: order.id, stage });
  }

  // 1º momento: salva volumes/peso e move p/ Separado (que deduz o estoque).
  async function confirmSeparado() {
    if (!sepOrder) return;
    setSepSaving(true);
    try {
      const volumes = parseVolumes(sepVolumes);
      const weightKg = parsePesoKg(sepPeso);
      // Vão junto no updateStage: é ele que grava volumes/peso ao separar, e
      // fazer numa tacada só evita o card piscar com dado pela metade.
      updateStage.mutate({ id: sepOrder.id, stage: "separado", volumes, weightKg });
      setSepOrder(null);
    } finally {
      setSepSaving(false);
    }
  }

  // 2º momento: salva transportadora/cotação e move p/ Gerar NF.
  async function confirmGerarNf() {
    if (!gnfOrder) return;
    setGnfSaving(true);
    try {
      await updateShipInfo.mutateAsync({
        id: gnfOrder.id,
        carrier: gnfCarrier.trim() || null,
        quoteValue: parseCotacao(gnfCotacao),
      });
      updateStage.mutate({ id: gnfOrder.id, stage: "gerar_nf" });
      setGnfOrder(null);
    } finally {
      setGnfSaving(false);
    }
  }

  // Fim do arraste → roteia pelo MESMO portão (requestStage). Sem update
  // otimista: quem confirma/persiste é o requestStage (trava fiscal/estoque).
  const onDragStart = (e: DragStartEvent) => setDragId(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null);
    if (!e.over) return;
    const cur = orders.find((o) => o.id === String(e.active.id));
    if (cur) requestStage(cur, String(e.over.id) as FulfillmentStage);
  };
  // Estável para o `CorpoDoCard` memorizado não re-renderizar a cada render.
  const requestStageRef = useRef(requestStage);
  requestStageRef.current = requestStage;
  const onStage = useCallback((o: PosVendaOrder, stage: FulfillmentStage) => requestStageRef.current(o, stage), []);
  const activeOrder = dragId ? orders.find((o) => o.id === dragId) ?? null : null;

  return (
    <div className="p-4 md:p-6 h-[calc(100dvh-3.5rem)] flex flex-col overflow-hidden">
      <div className="max-w-[1700px] mx-auto w-full flex flex-col flex-1 min-h-0 gap-4">
        <CarboPageHeader
          title="Rastreio de venda"
          icon={ShoppingBag}
        />

        {/* Período só dos finalizados — os em andamento aparecem sempre todos. */}
        <div className="flex items-center justify-end gap-2 shrink-0 -mt-1 flex-wrap">
          <span className="text-xs text-muted-foreground">Entregues e cancelados:</span>
          <PeriodoFiltro value={finalizados} onChange={setFinalizados} comTodo longos disableFuture />
        </div>

        {error ? (
          <ErroDeLeitura erro={error} tentar={refetch} o="os pedidos" />
        ) : isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" /> Carregando…
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={colunaSobOPonteiro} autoScroll={{ threshold: { x: 0.08, y: 0.15 }, acceleration: 12 }} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}>
          <QuadroRolavel className="flex flex-row gap-3 overflow-x-auto overflow-y-hidden flex-1 min-h-0 snap-x snap-mandatory scroll-px-4 md:snap-none md:scroll-px-0 -mx-4 px-4 md:mx-0 md:px-0">
            {POSVENDA_STAGES.map((stage) => {
              const items = byStage[stage.key] ?? [];
              return (
                <DroppableColumn key={stage.key} id={stage.key}>
                {(isOver, setDropRef) => (
                <div
                  ref={setDropRef}
                  className={`w-[85vw] shrink-0 snap-start sm:w-[340px] md:w-auto md:shrink md:flex-1 md:min-w-[280px] h-full min-h-0 rounded-2xl border flex flex-col transition-colors ${
                    isOver ? "border-carbo-green bg-carbo-green/5" : "border-border bg-board-surface/40"
                  }`}
                >
                  {/* ⚠️ O somatório fica no CABEÇALHO da coluna, com o
                      contador, porque é a pergunta que a coluna responde:
                      "quanto está parado nesta etapa?". A contagem sozinha não
                      distingue uma coluna com 17 pedidos de R$ 96 de outra com
                      3 de R$ 15 mil — e é a segunda que trava caixa.

                      Em REAIS CHEIOS, sem abreviar para "R$ 39k": este número
                      é conferido contra o Bling e contra a fila do faturamento,
                      e arredondar o que vai ser conciliado gera discussão sobre
                      diferença que não existe. */}
                  <div className="px-3 py-2 border-b border-border flex items-start justify-between gap-2 shrink-0">
                    <span className="flex flex-col min-w-0">
                      <span className="flex items-center gap-2 text-sm font-semibold min-w-0">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: stage.color }} />
                        <span className="truncate">{stage.label}</span>
                      </span>
                      {stage.sub && <span className="pl-[18px] text-[11px] text-muted-foreground truncate">{stage.sub}</span>}
                    </span>
                    <span className="flex flex-col items-end gap-0.5 shrink-0">
                      <span className="flex items-center gap-1.5">
                        {stage.key === "criar_op" && items.some((i) => i.production_done) && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" title="Produzidos aguardando mover para Em Separação">
                            {items.filter((i) => i.production_done).length} pronto{items.filter((i) => i.production_done).length > 1 ? "s" : ""}
                          </span>
                        )}
                        <span className="text-xs text-muted-foreground tabular-nums">{items.length}</span>
                      </span>
                      {items.length > 0 && (
                        <span
                          className="text-xs font-semibold tabular-nums leading-none"
                          style={{ color: stage.color }}
                          title={`${items.length} pedido(s) nesta etapa`}
                        >
                          {brl(items.reduce((s, o) => s + (Number(o.total) || 0), 0))}
                        </span>
                      )}
                    </span>
                  </div>
                  <div data-coluna-rola className="p-2 space-y-2 overflow-y-auto overscroll-contain flex-1 min-h-0">
                    {items.length === 0 ? (
                      <p className="text-xs text-muted-foreground/60 text-center py-6">Vazio</p>
                    ) : (
                      items.map((o) => (
                        <DraggableCard key={o.id} id={o.id}>
                        {(drag) => (
                        <div
                          ref={drag.setNodeRef}
                          {...drag.attributes}
                          {...drag.listeners}
                          data-card
                          onClick={() => setDetail(o)}
                          className={`rounded-xl border border-border bg-card p-4 space-y-3 cursor-pointer hover:border-carbo-green/40 transition ${
                            drag.isDragging ? "opacity-50" : ""
                          }`}
                        >
                          <CorpoDoCard o={o} op={opByOrder[o.id]} onStage={onStage} onEtiqueta={setEtiquetaOrder} />
                        </div>
                        )}
                        </DraggableCard>
                      ))
                    )}
                  </div>
                </div>
                )}
                </DroppableColumn>
              );
            })}
          </QuadroRolavel>
          <DragOverlay className="pointer-events-none">
            {activeOrder ? (
              <div className="rounded-xl border border-carbo-green/50 bg-card p-4 shadow-lg w-[260px] pointer-events-none">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-[15px] leading-snug line-clamp-2">{activeOrder.customer_name}</span>
                  <span className="text-sm font-semibold tabular-nums shrink-0">{brl(Number(activeOrder.total))}</span>
                </div>
                <p className="text-xs text-muted-foreground font-mono mt-1">{activeOrder.order_number || "—"}</p>
              </div>
            ) : null}
          </DragOverlay>
          </DndContext>
        )}

      </div>

      {/* Portão de estoque — vale para Em Separação e Criar Ordem de Produção */}
      <Dialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {stockLoading ? "Conferindo estoque…" : hasStock ? "Produto em estoque" : "Sem estoque"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            {/* Itens: quantidade pedida × disponível no HUB-RN */}
            <div className="rounded-lg border border-border divide-y">
              {stockError ? (
                <ErroDeLeitura compacto erro={stockError} tentar={refetchStock} o="o estoque do HUB-RN" className="px-3 py-3" />
              ) : stockLoading ? (
                <div className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Conferindo estoque no HUB-RN…
                </div>
              ) : stockLines.length === 0 ? (
                <p className="px-3 py-3 text-xs text-muted-foreground">Pedido sem itens.</p>
              ) : (
                stockLines.map((l, i) => (
                  <div key={i} className="px-3 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium truncate">{l.name}</span>
                      {!l.linked ? (
                        <CarboBadge variant="warning">Sem vínculo</CarboBadge>
                      ) : l.ok ? (
                        <CarboBadge variant="success">Em estoque</CarboBadge>
                      ) : (
                        <CarboBadge variant="destructive">Sem estoque</CarboBadge>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-baseline gap-1.5 rounded-md bg-muted/50 px-2 py-1">
                        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Pedido</span>
                        <span className="text-sm font-semibold tabular-nums">{l.needed}</span>
                      </span>
                      <span className="inline-flex items-baseline gap-1.5 rounded-md bg-muted/50 px-2 py-1">
                        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Estoque</span>
                        <span className={`text-sm font-semibold tabular-nums ${
                          !l.linked ? "text-muted-foreground" : l.ok ? "text-emerald-500" : "text-destructive"
                        }`}>
                          {l.linked ? l.available : "—"}
                        </span>
                      </span>
                      {l.linked && (
                        <span className="inline-flex items-baseline gap-1.5 rounded-md bg-muted/50 px-2 py-1">
                          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Sobra</span>
                          <span className={`text-sm font-semibold tabular-nums ${
                            (l.available! - l.needed) < 0 ? "text-destructive" : "text-foreground"
                          }`}>
                            {l.available! - l.needed}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {!stockLoading && (
              <>
                {/* Mensagem curta + ações, por caso */}
                {!stockKnown ? (
                  /* Não deu para conferir (item sem vínculo de produto). */
                  <>
                    <p className="text-xs text-amber-500">Não deu para conferir o estoque (item sem produto vinculado). Escolha:</p>
                    <div className="flex flex-col gap-2 pt-1">
                      <Button className="w-full" onClick={() => commitStage("criar_op")}>Produzir → Criar Ordem de Produção</Button>
                      <Button className="w-full" variant="outline" onClick={() => commitStage(sepTarget)}>Tem estoque → {sepLabel}</Button>
                    </div>
                  </>
                ) : hasStock ? (
                  pending?.target === "criar_op" ? (
                    /* Tem estoque, mas o operador mandou produzir. */
                    <>
                      <p className="text-xs text-muted-foreground">Este produto <strong>tem estoque</strong>. Deseja produzir mesmo assim?</p>
                      <div className="flex flex-col gap-2 pt-1">
                        <Button className="w-full" onClick={() => commitStage("criar_op")}>Sim, produzir</Button>
                        <Button className="w-full" variant="outline" onClick={() => commitStage(sepTarget)}>Não, usar o estoque → {sepLabel}</Button>
                      </div>
                    </>
                  ) : (
                    /* Tem estoque e vai separar. */
                    <>
                      <p className="text-xs text-emerald-500">Tem estoque para separar.</p>
                      <div className="flex flex-col gap-2 pt-1">
                        <Button className="w-full" onClick={() => commitStage(sepTarget)}>Confirmar → {sepLabel}</Button>
                      </div>
                    </>
                  )
                ) : (
                  /* Sem estoque → obrigatório produzir. */
                  <>
                    <p className="text-xs text-amber-500">Produto sem estoque — é necessário produzir.</p>
                    <div className="flex flex-col gap-2 pt-1">
                      <Button className="w-full" onClick={() => commitStage("criar_op")}>OK, produzir → Criar Ordem de Produção</Button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Emitir etiqueta de transporte (PDF 10×15) */}
      <Dialog open={!!etiquetaOrder} onOpenChange={(o) => !o && setEtiquetaOrder(null)}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Tag className="h-4 w-4 text-carbo-blue" /> Emitir etiqueta</DialogTitle>
          </DialogHeader>
          {etiquetaOrder && (
            <div className="space-y-4 text-sm">
              {/* Resumo do pedido */}
              <div className="rounded-lg border border-border p-3 space-y-1.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-sm">{etiquetaOrder.customer_name}</span>
                  <span className="font-mono text-muted-foreground shrink-0">{etiquetaOrder.order_number}</span>
                </div>
                {(etiquetaOrder.delivery_city || etiquetaOrder.delivery_state) && (
                  <p className="flex items-center gap-1.5 text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5" />
                    {[etiquetaOrder.delivery_city, etiquetaOrder.delivery_state].filter(Boolean).join(" / ")}
                    {etiquetaOrder.delivery_zip ? ` · CEP ${etiquetaOrder.delivery_zip}` : ""}
                  </p>
                )}
                {/* ── As notas que viajam com a carga ──────────────────────
                    ⚠️ Venda com bonificação despacha com DUAS: a de venda e a
                    remessa em bonificação, que acompanha a caixa separada. O
                    transporte recusa a carga sem a segunda. */}
                <p className="flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                  {/* ⚠️ `notaDoPedido` aqui também: lendo só a matriz, a prévia da
                      etiqueta de um pedido faturado na FILIAL dizia "NF venda: —"
                      com a nota vinculada do lado. */}
                  NF venda: <span className="font-medium">{
                    notaDoPedido(etiquetaOrder, "venda").numero
                    || (notaDoPedido(etiquetaOrder, "venda").id
                          ? `#${notaDoPedido(etiquetaOrder, "venda").id}` : "—")
                  }</span>
                  {etqNfs.venda?.pdf_url && (
                    <a href={etqNfs.venda.pdf_url} target="_blank" rel="noopener noreferrer"
                       className="underline text-primary">DANFE</a>
                  )}
                  {etqNfs.venda?.xml_url && (
                    <a href={etqNfs.venda.xml_url} target="_blank" rel="noopener noreferrer"
                       className="underline text-muted-foreground">XML</a>
                  )}
                </p>
                {notaDoPedido(etiquetaOrder, "bonificacao").id ? (
                  <p className="flex items-center gap-1.5">
                    <Gift className="h-3.5 w-3.5 text-amber-500" />
                    NF bonificação: <span className="font-medium">
                      {notaDoPedido(etiquetaOrder, "bonificacao").numero
                       || `#${notaDoPedido(etiquetaOrder, "bonificacao").id}`}
                    </span>
                    {etqNfs.bonificacao?.pdf_url && (
                      <a href={etqNfs.bonificacao.pdf_url} target="_blank" rel="noopener noreferrer"
                         className="underline text-primary">DANFE</a>
                    )}
                    {etqNfs.bonificacao?.xml_url && (
                      <a href={etqNfs.bonificacao.xml_url} target="_blank" rel="noopener noreferrer"
                         className="underline text-muted-foreground">XML</a>
                    )}
                  </p>
                ) : itensBonificados(etiquetaOrder.items).length > 0 ? (
                  /* ⚠️ Item bonificado no pedido e NENHUMA nota de remessa.
                     Dizer isto é o ponto: despachar assim manda a caixa sem
                     documento, e o silêncio faria o conferente presumir que
                     não havia segunda nota. */
                  <p className="flex items-center gap-1.5 text-amber-500">
                    <Gift className="h-3.5 w-3.5" />
                    Tem bonificação e a NF de remessa não está vinculada — confira no Bling antes de despachar.
                  </p>
                ) : null}
                <p className="text-[11px] text-muted-foreground">
                  Código de barras: {etqChave ? "chave de acesso da NF" : "nº do pedido (chave da NF indisponível)"}
                </p>
              </div>

              {/* Volumes / peso / transportadora — SÓ LEITURA. Para alterar, use
                  "Editar" no detalhe do pedido (evita mexer por engano na emissão). */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 text-xs rounded-lg border border-border p-3">
                <div>
                  <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Boxes className="h-3.5 w-3.5" /> Volumes</p>
                  <p className="font-semibold text-sm">{etqTotalVolumes}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Weight className="h-3.5 w-3.5" /> Peso bruto</p>
                  <p className="font-semibold text-sm">{etiquetaOrder.shipment_weight_kg != null ? `${String(etiquetaOrder.shipment_weight_kg).replace(".", ",")} kg` : "—"}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Truck className="h-3.5 w-3.5" /> Transportadora</p>
                  <p className="font-semibold text-sm truncate">{etiquetaOrder.shipment_carrier || "—"}</p>
                </div>
                <p className="col-span-3 text-[11px] text-muted-foreground pt-1">
                  Serão gerada(s) <strong>{etqTotalVolumes}</strong> etiqueta(s).
                </p>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <Button className="w-full gap-1.5" disabled={gerando}
                  onClick={() => emitirEtiqueta(etiquetaOrder, false)}>
                  {gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Tag className="h-4 w-4" />} Gerar PDF (10×15)
                </Button>
                <Button className="w-full" variant="outline" disabled={gerando}
                  onClick={() => emitirEtiqueta(etiquetaOrder, true)}>
                  Gerar e enviar → Em Transporte
                </Button>
                <Button className="w-full" variant="ghost" disabled={gerando}
                  onClick={() => setEtiquetaOrder(null)}>Fechar</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 1º momento — Em Separação → Separado: volumes e peso, medidos na bancada */}
      <Dialog open={!!sepOrder} onOpenChange={(o) => !o && setSepOrder(null)}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Boxes className="h-4 w-4 text-carbo-blue" /> Volumes e peso</DialogTitle>
          </DialogHeader>
          {sepOrder && (
            <div className="space-y-3 text-sm">
              <div className="rounded-lg border border-border p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{sepOrder.customer_name}</span>
                  <span className="font-mono text-xs text-muted-foreground shrink-0">{sepOrder.order_number}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  O estoque é deduzido do HUB-RN ao confirmar.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-border p-3">
                <div className="space-y-1.5">
                  <Label className="text-xs flex items-center gap-1.5"><Boxes className="h-3.5 w-3.5 text-muted-foreground" /> Volumes</Label>
                  <Input type="number" min={1} inputMode="numeric" value={sepVolumes}
                    onChange={(e) => setSepVolumes(e.target.value)} placeholder="1" autoFocus />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs flex items-center gap-1.5"><Weight className="h-3.5 w-3.5 text-muted-foreground" /> Peso bruto (kg)</Label>
                  <Input type="text" inputMode="decimal" value={sepPeso}
                    onChange={(e) => setSepPeso(e.target.value)} placeholder="ex.: 12,5" />
                </div>
              </div>
              <div className="flex flex-col gap-2 pt-1">
                <Button className="w-full gap-1.5" disabled={sepSaving} onClick={confirmSeparado}>
                  {sepSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Confirmar → Separado
                </Button>
                <Button className="w-full" variant="ghost" disabled={sepSaving} onClick={() => setSepOrder(null)}>Cancelar</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 2º momento — Separado → Gerar NF: transportadora e cotação do frete */}
      <Dialog open={!!gnfOrder} onOpenChange={(o) => !o && setGnfOrder(null)}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Truck className="h-4 w-4 text-carbo-blue" /> Frete</DialogTitle>
          </DialogHeader>
          {gnfOrder && (
            <div className="space-y-3 text-sm">
              <div className="rounded-lg border border-border p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{gnfOrder.customer_name}</span>
                  <span className="font-mono text-xs text-muted-foreground shrink-0">{gnfOrder.order_number}</span>
                </div>
              </div>

              {/* Volumes e peso já vieram da separação — mostrados só para conferir,
                  porque são eles que fundamentam a cotação. Editar é no detalhe. */}
              <div className="flex items-center gap-4 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5">
                  <Boxes className="h-3.5 w-3.5 text-muted-foreground" />
                  <strong>{gnfOrder.shipment_volumes ?? "—"}</strong> volume(s)
                </span>
                <span className="flex items-center gap-1.5">
                  <Weight className="h-3.5 w-3.5 text-muted-foreground" />
                  <strong>{gnfOrder.shipment_weight_kg != null ? `${String(gnfOrder.shipment_weight_kg).replace(".", ",")} kg` : "—"}</strong>
                </span>
              </div>

              <div className="space-y-3 rounded-lg border border-border p-3">
                <div className="space-y-1.5">
                  <Label className="text-xs flex items-center gap-1.5"><Truck className="h-3.5 w-3.5 text-muted-foreground" /> Transportadora</Label>
                  <Input type="text" value={gnfCarrier}
                    onChange={(e) => setGnfCarrier(e.target.value)} placeholder="Nome da transportadora" autoFocus />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs flex items-center gap-1.5">
                    <Weight className="h-3.5 w-3.5 text-muted-foreground" /> Valor da cotação (R$)
                    <span className="text-muted-foreground font-normal">— opcional</span>
                  </Label>
                  <Input type="text" inputMode="decimal" value={gnfCotacao}
                    onChange={(e) => setGnfCotacao(e.target.value)} placeholder="ex.: 180,00" />
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <Button className="w-full gap-1.5" disabled={gnfSaving} onClick={confirmGerarNf}>
                  {gnfSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Confirmar → Gerar Nota Fiscal
                </Button>
                <Button className="w-full" variant="ghost" disabled={gnfSaving} onClick={() => setGnfOrder(null)}>Cancelar</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Detalhes do pedido */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto grid-cols-[minmax(0,1fr)]">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center justify-between gap-3 pr-6">
                  <span className="min-w-0 break-words">{detail.customer_name}</span>
                  <CarboBadge variant="default" className="shrink-0 whitespace-nowrap">{stageLabel(detail.fulfillment_stage)}</CarboBadge>
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4 text-sm">
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
                  <span className="font-mono">{detail.order_number || "—"}</span>
                  {detail.vendedor_name && <VendedorTag name={detail.vendedor_name} avatar={detail.vendedor_avatar} />}
                  <span className="flex items-center gap-1"><Calendar className="h-3 w-3" /> {fmtDate(detail.created_at)}</span>
                </div>

                {/* ⚠️ A nota, logo abaixo da identificação do pedido. Ela faltava
                    AQUI — o card mostrava o chip e a modal que ele abre, não:
                    clicar para ver "os detalhes" e perder o documento mais
                    procurado do pedido é o contrário do que a palavra promete.

                    Em cima de tudo porque é o que se vem buscar: logo abaixo do
                    número do pedido, antes de contato e endereço. */}
                <ChipsDaNota o={detail} variant="info" />

                {(detail.customer_phone || detail.customer_email) && (
                  <div className="space-y-1">
                    {detail.customer_phone && <p className="flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-muted-foreground" /> {detail.customer_phone}</p>}
                    {detail.customer_email && <p className="flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-muted-foreground shrink-0" /> <span className="min-w-0 break-all">{detail.customer_email}</span></p>}
                  </div>
                )}

                {(detail.delivery_address || detail.delivery_city) && (
                  <div className="flex items-start gap-2">
                    <MapPin className="h-3.5 w-3.5 text-muted-foreground mt-0.5 shrink-0" />
                    <span>
                      {detail.delivery_address}
                      {detail.delivery_city && <>{detail.delivery_address ? " · " : ""}{detail.delivery_city}{detail.delivery_state ? `/${detail.delivery_state}` : ""}</>}
                      {detail.delivery_zip && <> · CEP {detail.delivery_zip}</>}
                    </span>
                  </div>
                )}

                {/* Dados fiscais e de pagamento preenchidos no ato da venda. */}
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs rounded-lg border border-border p-3">
                  <div>
                    <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><FileText className="h-3.5 w-3.5" /> CNPJ / CPF</p>
                    <p className="font-medium">{fmtDoc(detail.cnpj)}</p>
                  </div>
                  <div>
                    <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><FileText className="h-3.5 w-3.5" /> Inscrição Estadual</p>
                    <p className="font-medium">{detail.customer_ie?.trim() || "Isento / não informado"}</p>
                  </div>
                  <div>
                    <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><CreditCard className="h-3.5 w-3.5" /> Forma de pagamento</p>
                    <p className="font-medium">{detail.payment_terms?.trim() || "—"}</p>
                  </div>
                  {detail.freight_type && (
                    <div>
                      <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Truck className="h-3.5 w-3.5" /> Frete</p>
                      <p className="font-medium">{detail.freight_type === "CIF" ? "CIF (por conta do vendedor)" : detail.freight_type === "FOB" ? "FOB (por conta do comprador)" : detail.freight_type}</p>
                    </div>
                  )}
                </div>

                {/* Expedição — EDITÁVEL (só operacional: volumes/peso/transportadora). */}
                <div className="rounded-lg border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5"><Truck className="h-3.5 w-3.5" /> Expedição</p>
                    {!editShip ? (
                      <Button size="sm" variant="ghost" className="h-7 gap-1.5 text-xs" onClick={startEditShip}>
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </Button>
                    ) : (
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={savingEdit} onClick={() => setEditShip(false)}>Cancelar</Button>
                        <Button size="sm" className="h-7 gap-1.5 text-xs" disabled={savingEdit} onClick={saveEditShip}>
                          {savingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Salvar
                        </Button>
                      </div>
                    )}
                  </div>
                  {!editShip ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 text-xs">
                      <div>
                        <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Boxes className="h-3.5 w-3.5" /> Volumes</p>
                        <p className="font-medium">{detail.shipment_volumes ?? "—"}</p>
                      </div>
                      <div>
                        <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Weight className="h-3.5 w-3.5" /> Peso bruto</p>
                        <p className="font-medium">{detail.shipment_weight_kg != null ? `${String(detail.shipment_weight_kg).replace(".", ",")} kg` : "—"}</p>
                      </div>
                      <div>
                        <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Truck className="h-3.5 w-3.5" /> Transportadora</p>
                        <p className="font-medium">{detail.shipment_carrier || "—"}</p>
                      </div>
                      {/* Cotação do frete: o que a transportadora cobrou. Não confundir
                          com o frete repassado ao cliente (shipping_cost, na venda). */}
                      <div>
                        <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Truck className="h-3.5 w-3.5" /> Cotação do frete</p>
                        <p className="font-medium">{fmtBRLopt(detail.shipment_quote_value)}</p>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <Label className="text-[11px] flex items-center gap-1"><Boxes className="h-3 w-3" /> Volumes</Label>
                        <Input type="number" min={1} inputMode="numeric" value={edVolumes} onChange={(e) => setEdVolumes(e.target.value)} placeholder="1" className="h-8" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] flex items-center gap-1"><Weight className="h-3 w-3" /> Peso (kg)</Label>
                        <Input type="text" inputMode="decimal" value={edPeso} onChange={(e) => setEdPeso(e.target.value)} placeholder="ex.: 12,5" className="h-8" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] flex items-center gap-1"><Truck className="h-3 w-3" /> Transportadora</Label>
                        <Input type="text" value={edCarrier} onChange={(e) => setEdCarrier(e.target.value)} placeholder="Nome" className="h-8" />
                      </div>
                      <div className="space-y-1 col-span-2 sm:col-span-3">
                        <Label className="text-[11px] flex items-center gap-1">
                          <Truck className="h-3 w-3" /> Cotação do frete (R$)
                          <span className="text-muted-foreground font-normal">— opcional</span>
                        </Label>
                        <Input type="text" inputMode="decimal" value={edCotacao} onChange={(e) => setEdCotacao(e.target.value)} placeholder="ex.: 180,00" className="h-8" />
                      </div>
                    </div>
                  )}
                </div>

                {/* Prazos de fábrica definidos na venda (PPF/PPE). */}
                {detail.agreed_delivery_date && (
                  <div className="grid grid-cols-3 gap-x-4 text-xs rounded-lg border border-border p-3">
                    <div>
                      <p className="flex items-center gap-1.5 text-muted-foreground mb-0.5"><Calendar className="h-3.5 w-3.5" /> Entrega combinada</p>
                      <p className="font-medium">{fmtDay(detail.agreed_delivery_date)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground mb-0.5">Fabricar até (PPF)</p>
                      <p className="font-medium">{fmtDay(detail.ppf_date)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground mb-0.5">Expedir até (PPE)</p>
                      <p className="font-medium">{fmtDay(detail.ppe_date)}</p>
                    </div>
                  </div>
                )}

                {detail.internal_notes?.trim() && (
                  <div className="space-y-1 rounded-lg border border-amber-500/25 bg-amber-500/5 p-3">
                    <p className="text-xs font-semibold text-amber-600 dark:text-amber-500 uppercase tracking-wide flex items-center gap-1.5">
                      <Lock className="h-3 w-3" /> Notas internas — não mostrar ao cliente
                    </p>
                    <p className="text-xs whitespace-pre-line">{detail.internal_notes.trim()}</p>
                  </div>
                )}

                <div>
                  <p className="flex items-center gap-2 font-medium mb-1.5"><Package className="h-4 w-4 text-carbo-green" /> Itens</p>
                  <div className="rounded-lg border border-border divide-y">
                    {(Array.isArray(detail.items) ? detail.items : []).map((it: any, i) => (
                      <div key={i} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                        <span className="truncate flex-1">{it.produto ?? it.name ?? "Item"}</span>
                        <span className="text-muted-foreground tabular-nums">× {it.quantidade ?? it.quantity ?? 1}</span>
                        <span className="tabular-nums w-24 text-right">
                          {brl(Number(it.total ?? (it.quantidade ?? it.quantity ?? 0) * (it.preco_unitario ?? it.unit_price ?? 0)))}
                        </span>
                      </div>
                    ))}
                    {(!Array.isArray(detail.items) || detail.items.length === 0) && (
                      <p className="px-3 py-2 text-xs text-muted-foreground">Sem itens.</p>
                    )}
                  </div>
                </div>

                <div className="space-y-1 text-xs border-t border-border pt-2">
                  <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="tabular-nums">{brl(Number(detail.subtotal))}</span></div>
                  {Number(detail.shipping_cost) > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Frete</span><span className="tabular-nums">{brl(Number(detail.shipping_cost))}</span></div>}
                  {Number(detail.discount) > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Desconto</span><span className="tabular-nums">- {brl(Number(detail.discount))}</span></div>}
                  <div className="flex justify-between font-semibold text-sm pt-1"><span>Total</span><span className="tabular-nums">{brl(Number(detail.total))}</span></div>
                </div>

                {detail.notes && (
                  <div className="text-xs"><span className="text-muted-foreground">Observações: </span>{detail.notes}</div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
