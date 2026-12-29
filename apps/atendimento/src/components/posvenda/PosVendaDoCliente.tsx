import { useState } from "react";
import { statusDoMelhorEnvio } from "@/lib/rastreioStatus";
import { Link, useNavigate } from "react-router-dom";
import { Copy, ExternalLink, MousePointerClick, PackageX, Paperclip, Plus, Truck } from "lucide-react";
import { toast } from "sonner";
import { brl } from "@carbo/shell";
import { cn } from "@/lib/utils";
import { passoDe } from "@/lib/posvendaCasos";
import { ETAPA_ROTULO } from "@/hooks/usePendenciasEntrega";
import {
  useComprasDoCliente, usePosVendaDoCliente, type CompraDoCliente, type PedidoDoCliente,
} from "@/hooks/usePosVendaCasos";
import { AbrirCaso, ChipDesfecho, ChipTipo } from "@/components/posvenda/CasoPosVenda";
import { EscolhaDoCliente } from "@/components/posvenda/EscolhaDoCliente";
import { AnexarDaConversa } from "@/components/posvenda/AnexosDoCaso";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// ─────────────────────────────────────────────────────────────────────
// O cartão "Pós-venda" da conversa (Conversas, painel do contato): os pedidos
// do MESMO telefone (`carbo_posvenda_do_cliente`) e o caso de cada um, com o
// atalho para tratar no Pós-venda. Liga a conversa ao caso sem depender de a
// mensagem ter vindo de um aviso de pedido.
//
// Desde 23/11/2026 o caso também NASCE daqui ("Abrir caso" no pedido sem caso
// aberto): o mesmo `AbrirCaso` do Pós-venda, e o caso aparece lá na hora.
//
// Desde 29/12/2026 (etapa 3 do documento de 28/12, migração 20261326) o
// atendente vê o pedido INTEIRO sem sair da conversa: etapa, valor, NF,
// rastreio, o que a transportadora diz, os dias úteis desde a compra com o
// prazo do CD e o aviso de canal que o pós-venda não atende. Em cima, as
// compras do telefone que ainda não viraram pedido na Esteira.
// ─────────────────────────────────────────────────────────────────────

const dia = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${a.slice(2)}`; };
const diaHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});
const PLATAFORMA: Record<string, string> = {
  payt: "PayT", nuvemshop: "Nuvemshop", mercadolivre: "Mercado Livre", mercadolivre_full: "ML Full",
  shopee: "Shopee", amazon: "Amazon",
};
const numeroDoPedido = (p: PedidoDoCliente) => p.pedido_codigo ?? p.pedido_numero ?? `#${Math.abs(p.bling_id)}`;

const copiar = (texto: string, oQue: string) => {
  void navigator.clipboard.writeText(texto).then(
    () => toast.success(`${oQue} copiado`),
    () => toast.error("Não consegui copiar"),
  );
};

const chip = "inline-flex max-w-full items-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-medium";

function Etapa({ p }: { p: PedidoDoCliente }) {
  // A transportadora já entregou e o card ainda não andou: vale a entrega.
  const etapa = p.transp?.situacao === "entregue" && p.etapa !== "cancelado" ? "entregue" : p.etapa;
  return (
    <span className={cn(chip,
      etapa === "entregue" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
        : etapa === "cancelado" ? "bg-muted text-muted-foreground"
        : "bg-sky-500/15 text-sky-700 dark:text-sky-400")}>
      {ETAPA_ROTULO[etapa] ?? etapa}
    </span>
  );
}

/** Os dias úteis desde a compra. Com o pedido ainda com a gente, diz se está no prazo do CD. */
function Prazo({ p }: { p: PedidoDoCliente }) {
  if (p.prazo_cd) {
    return p.prazo_cd.dentro
      ? <span className={cn(chip, "bg-muted text-muted-foreground")}>No prazo do CD · {p.prazo_cd.dias}/{p.prazo_cd.limite} dias úteis</span>
      : <span className={cn(chip, "bg-red-500/15 text-red-700 dark:text-red-400")}>Fora do prazo do CD · {p.prazo_cd.dias} dias úteis</span>;
  }
  if (p.dias_uteis == null || p.etapa === "entregue" || p.etapa === "cancelado" || p.transp?.situacao === "entregue") return null;
  return <span className={cn(chip, "bg-muted text-muted-foreground")}>{p.dias_uteis} dias úteis desde a compra</span>;
}

function Rastreio({ p }: { p: PedidoDoCliente }) {
  if (!p.rastreio) return null;
  const problema = p.transp?.problema_titulo ?? null;
  const doMe = statusDoMelhorEnvio(p.rastreio_status);
  const ultimo = problema ?? p.transp?.titulo ?? (doMe ? `Melhor Envio: ${doMe}` : null);
  return (
    <div className="space-y-0.5">
      <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
        <Truck className="h-3 w-3 shrink-0" />
        <span className="min-w-0 truncate">
          {p.transportadora ? `${p.transportadora} · ` : ""}<span className="font-mono">{p.rastreio}</span>
        </span>
        <button type="button" aria-label="Copiar rastreio" onClick={() => copiar(p.rastreio!, "Rastreio")}
          className="shrink-0 rounded p-0.5 hover:bg-muted hover:text-foreground">
          <Copy className="h-3 w-3" />
        </button>
        {p.url_rastreio && (
          <a href={p.url_rastreio} target="_blank" rel="noreferrer" aria-label="Abrir rastreio"
            className="shrink-0 rounded p-0.5 hover:bg-muted hover:text-foreground">
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
      {ultimo && (
        <p className={cn("text-[11px] leading-snug", problema ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground")}>
          {ultimo}{p.transp?.em ? ` · ${diaHora(p.transp.em)}` : ""}
        </p>
      )}
      {p.previsao && p.etapa !== "entregue" && p.transp?.situacao !== "entregue" && (
        <p className="text-[11px] text-muted-foreground">Previsão {dia(p.previsao)}</p>
      )}
    </div>
  );
}

function CanalFora({ p }: { p: PedidoDoCliente }) {
  const c = p.canal_fora;
  if (!c) return null;
  return (
    <div className="rounded-md bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium">{c.rotulo}</span>
        {c.orientacao && (
          <button type="button" aria-label="Copiar o texto" onClick={() => copiar(c.orientacao!, "Texto")}
            className="shrink-0 rounded p-0.5 hover:bg-amber-500/20">
            <Copy className="h-3 w-3" />
          </button>
        )}
      </div>
      {c.orientacao && <p className="mt-0.5 leading-snug">{c.orientacao}</p>}
    </div>
  );
}

function Compra({ c }: { c: CompraDoCliente }) {
  const itens = c.itens.map((i) => `${i.qtd && i.qtd > 1 ? `${i.qtd}× ` : ""}${(i.nome ?? "").split(" - ")[0]}`).filter(Boolean).join(" · ");
  return (
    <li className="space-y-1 px-3 py-2">
      <span className="block truncate text-[12px]">
        <span className="font-mono font-semibold">{c.compra}</span>
        <span className="text-muted-foreground"> · {diaHora(c.em)} · {PLATAFORMA[c.plataforma] ?? c.plataforma}</span>
      </span>
      <span className="flex flex-wrap items-center gap-1">
        <span className={cn(chip, c.situacao === "paga"
          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
          : "bg-amber-500/15 text-amber-800 dark:text-amber-300")}>
          {c.situacao === "paga" ? "Paga · ainda sem pedido" : "Aguardando pagamento"}
        </span>
        {c.valor != null && <span className="text-[11px] tabular-nums text-muted-foreground">{brl(Number(c.valor))}</span>}
      </span>
      {itens && <span className="block text-[11px] leading-snug text-muted-foreground">{itens}</span>}
    </li>
  );
}

export default function PosVendaDoCliente({ waId, numeroId }: { waId: string; numeroId?: string | null }) {
  const q = usePosVendaDoCliente(waId);
  const qc = useComprasDoCliente(waId);
  const [abrindo, setAbrindo] = useState<PedidoDoCliente | null>(null);
  const [escolhendo, setEscolhendo] = useState<PedidoDoCliente | null>(null);
  const [anexando, setAnexando] = useState<PedidoDoCliente | null>(null);
  const [todos, setTodos] = useState(false);
  const navigate = useNavigate();
  const pedidos = q.data ?? [];
  const compras = qc.data ?? [];
  if (q.isLoading || (!q.error && !pedidos.length && !compras.length && !qc.error)) return null;
  const visiveis = todos ? pedidos : pedidos.slice(0, 3);

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-muted/40" data-posvenda-do-cliente>
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <PackageX className="h-4 w-4 shrink-0 text-carbo-green" />
        <span className="text-[13px] font-semibold">Pós-venda</span>
      </div>
      {qc.error ? (
        <p className="border-b border-border px-3 py-2 text-[11px] text-red-500">Não consegui ler as compras: {(qc.error as Error).message}</p>
      ) : compras.length > 0 && (
        <ul className="divide-y divide-border border-b border-border">
          {compras.slice(0, 3).map((c) => <Compra key={`${c.plataforma}:${c.compra}`} c={c} />)}
        </ul>
      )}
      {q.error ? (
        <p className="px-3 py-2 text-[11px] text-red-500">Não consegui ler os pedidos: {(q.error as Error).message}</p>
      ) : (
        <ul className="divide-y divide-border">
          {visiveis.map((p) => {
            const aberto = p.caso?.status === "aberto";
            return (
              <li key={p.bling_id} className="space-y-1.5 px-3 py-2">
                <Link to={`/pos-venda?pedido=${p.bling_id}`}
                  className="-mx-1 flex items-start gap-2 rounded px-1 transition-colors hover:bg-carbo-green/5">
                  <span className="block min-w-0 flex-1 truncate text-[12px]">
                    <span className="font-mono font-semibold">{numeroDoPedido(p)}</span>
                    <span className="text-muted-foreground"> · {dia(p.data_pedido)} · {p.canal}</span>
                  </span>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </Link>
                <div className="flex flex-wrap items-center gap-1">
                  <Etapa p={p} />
                  <Prazo p={p} />
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    {[p.total != null ? brl(Number(p.total)) : null, p.nf_numero ? `NF ${p.nf_numero}` : null].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <Rastreio p={p} />
                <CanalFora p={p} />
                {p.caso ? (
                  <span className="flex flex-wrap items-center gap-1">
                    <ChipTipo tipo={p.caso.tipo} className="text-[11px]" />
                    {aberto
                      ? <span className="truncate text-[11px] text-muted-foreground">{passoDe(p.caso.tipo, p.caso.passo)?.titulo ?? p.caso.passo}</span>
                      : p.caso.desfecho && <ChipDesfecho desfecho={p.caso.desfecho} />}
                  </span>
                ) : (
                  <span className="block text-[11px] text-muted-foreground">sem caso</span>
                )}
                <span className="flex flex-wrap gap-1.5">
                  {!aberto && (
                    <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[11px]"
                      onClick={() => setAbrindo(p)}>
                      <Plus className="mr-1 h-3 w-3" />Abrir caso
                    </Button>
                  )}
                  {/* O cliente já disse o que quer (novo envio ou reembolso): um clique leva o caso ao passo certo. */}
                  {p.etapa !== "cancelado" && !p.canal_fora && (
                    <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[11px]"
                      onClick={() => setEscolhendo(p)}>
                      <MousePointerClick className="mr-1 h-3 w-3" />Cliente escolheu
                    </Button>
                  )}
                  {aberto && p.caso && (
                    <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[11px]"
                      onClick={() => setAnexando(p)}>
                      <Paperclip className="mr-1 h-3 w-3" />Anexar fotos
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {pedidos.length > 3 && (
        <button type="button" onClick={() => setTodos((v) => !v)}
          className="w-full border-t border-border px-3 py-1.5 text-left text-[11px] font-medium text-muted-foreground hover:text-foreground">
          {todos ? "Mostrar só os 3 mais recentes" : `Mostrar os ${pedidos.length} pedidos`}
        </button>
      )}
      {anexando?.caso && (
        <Dialog open onOpenChange={(o) => !o && setAnexando(null)}>
          <AnexarDaConversa casoId={anexando.caso.id} waId={waId} numeroId={numeroId}
            titulo={numeroDoPedido(anexando)} fechar={() => setAnexando(null)} />
        </Dialog>
      )}
      {escolhendo && (
        <Dialog open onOpenChange={(o) => !o && setEscolhendo(null)}>
          <EscolhaDoCliente p={escolhendo} numero={numeroDoPedido(escolhendo)} fechar={() => setEscolhendo(null)} />
        </Dialog>
      )}
      {abrindo && (
        <Dialog open onOpenChange={(o) => !o && setAbrindo(null)}>
          <DialogContent className="sm:max-w-4xl">
            <DialogHeader>
              <DialogTitle>
                {numeroDoPedido(abrindo)}
                <span className="ml-2 text-sm font-normal text-muted-foreground">{dia(abrindo.data_pedido)} · {abrindo.canal}</span>
              </DialogTitle>
            </DialogHeader>
            <AbrirCaso blingId={abrindo.bling_id} onAberto={() => {
              const id = abrindo.bling_id;
              setAbrindo(null);
              toast.success("Caso aberto", {
                action: { label: "Ver no pós-venda", onClick: () => navigate(`/pos-venda?pedido=${id}`) },
              });
            }} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
