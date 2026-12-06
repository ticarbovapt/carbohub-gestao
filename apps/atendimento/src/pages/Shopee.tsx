// ─────────────────────────────────────────────────────────────────────────────
// Atendimento → Shopee (`/shopee`). Etapa 6b da célula
// (docs/atendimento-celula/PLANO.md): devoluções/reembolsos e o chat do
// vendedor, LIDOS do espelho que o cron atualiza a cada 15 min, com DONO
// (Assumir). 6c: a resposta ao comprador sai daqui, pelo chat, quando
// `shopee_posvenda_config.responder_ativo` está ligado. Devolução (aceitar,
// contestar) continua no painel da Shopee: mexe no reembolso.
// Estado na URL: ?aba=abertas|devolucoes|mensagens &dono=meus|sem_dono &busca=
//                &pagina= &devolucao=<return_sn> &conversa=<conversation_id>
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { useParamUrl } from "@carbo/shell";
import { Loader2, Search, ShoppingBag, MessageSquare, ChevronLeft, ChevronRight, UserCheck, Image as ImageIcon } from "lucide-react";
import { toast } from "sonner";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EscalarParaGestor } from "@/components/escalar/EscalarParaGestor";
import { DecisaoDevolucaoShopee } from "@/components/escalar/DecisaoDevolucaoShopee";
import { useEscaladoDe } from "@/hooks/useEscalados";
import { ChatMarketplace, BlocoLateral, CaixaResposta, ResponsavelLateral, type MsgChat } from "@/components/marketplace/ChatMarketplace";
import { Midias } from "@/components/marketplace/Midias";
import { useMidiasMkt, porMensagem } from "@/hooks/useMidiasMarketplace";
import {
  useListaShopee, useDevolucaoShopee, useConversaShopee, useAssumirShopee, useResponderShopee, POR_PAGINA_SHOPEE,
  type AbaShopee, type DevolucaoShopee, type ConversaShopee, type PedidoShopee,
} from "@/hooks/useShopee";

const STATUS: Record<string, string> = {
  REQUESTED: "Pedida", ACCEPTED: "Aceita", CANCELLED: "Cancelada", JUDGING: "Em análise na Shopee",
  CLOSED: "Encerrada", PROCESSING: "Em andamento", SELLER_DISPUTE: "Contestada",
};
const MOTIVO: Record<string, string> = {
  NONRECEIPT: "Não recebeu", NOT_RECEIPT: "Não recebeu", WRONG_ITEM: "Produto errado",
  ITEM_DAMAGED: "Produto danificado", DAMAGED: "Produto danificado", PHYSICAL_DMG: "Avaria",
  FUNCTIONAL_DMG: "Defeito", DIFFERENT_DESCRIPTION: "Diferente do anunciado", ITEM_MISSING: "Faltou item",
  CHANGE_MIND: "Desistiu", MUTUAL_AGREE: "Acordo com o comprador", EXPECTATION_FAILED: "Não atendeu à expectativa",
  ITEM_FAKE: "Produto falsificado", OTHER: "Outro",
};
const SOLUCAO: Record<string, string> = { "0": "Devolução e reembolso", "1": "Só reembolso" };
const STATUS_PEDIDO: Record<string, string> = {
  delivered: "Entregue", shipped: "Enviado", paid: "Pago", cancelled: "Cancelado", pending: "Pendente",
  completed: "Concluído", invoiced: "Faturado", UNPAID: "Não pago", READY_TO_SHIP: "A enviar", PROCESSED: "Processado", SHIPPED: "Enviado",
  TO_CONFIRM_RECEIVE: "Enviado", COMPLETED: "Concluído", IN_CANCEL: "Cancelamento pedido",
  CANCELLED: "Cancelado", TO_RETURN: "Em devolução",
};
const ABERTAS = ["REQUESTED", "PROCESSING", "JUDGING", "SELLER_DISPUTE"];

const motivo = (m: string | null) => (m ? MOTIVO[m] ?? m.replace(/_/g, " ").toLowerCase() : null);
const quando = (iso: string | null) => iso
  ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : "—";
const brl = (v: number | null | undefined) => v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function haQuanto(iso: string | null) {
  if (!iso) return "";
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}

function Prazo({ iso, ativo }: { iso: string | null; ativo: boolean }) {
  if (!iso) return null;
  const falta = new Date(iso).getTime() - Date.now();
  const cor = !ativo ? "text-muted-foreground" : falta < 0 ? "text-destructive font-semibold"
    : falta < 24 * 3600_000 ? "text-destructive" : "text-muted-foreground";
  return <span className={cor}>{falta < 0 && ativo ? "venceu " : "até "}{quando(iso)}</span>;
}

function Dono({ nome, eu }: { nome: string | null; eu: boolean }) {
  if (!nome) return null;
  return <div className={eu ? "text-primary" : "text-muted-foreground"}>{eu ? "com você" : nome}</div>;
}

export default function Shopee() {
  const [abaUrl, setAba] = useParamUrl("aba", "abertas");
  const aba: AbaShopee = abaUrl === "devolucoes" || abaUrl === "mensagens" ? abaUrl : "abertas";
  const [donoUrl, setDono] = useParamUrl("dono", "");
  const dono = donoUrl === "meus" || donoUrl === "sem_dono" ? donoUrl : "";
  const [busca, setBusca] = useParamUrl("busca", "", { replace: true });
  const [paginaUrl, setPagina] = useParamUrl("pagina", "1");
  const pagina = Math.max(1, Number(paginaUrl) || 1);
  const [devolucao, setDevolucao] = useParamUrl("devolucao", "");
  const [conversa, setConversa] = useParamUrl("conversa", "");

  const [texto, setTexto] = useState(busca);
  useEffect(() => { setTexto(busca); }, [busca]);
  useEffect(() => {
    const t = setTimeout(() => { if (texto.trim() !== busca) { setBusca(texto.trim()); setPagina(null); } }, 400);
    return () => clearTimeout(t);
  }, [texto]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = useListaShopee(aba, busca, pagina, dono);
  const d = q.data;
  const c = d?.contagens;
  const paginas = d ? Math.max(1, Math.ceil(d.total / POR_PAGINA_SHOPEE)) : 1;
  const trocarAba = (a: AbaShopee) => { setAba(a === "abertas" ? null : a); setPagina(null); };

  const abas: { id: AbaShopee; rotulo: string; n?: number; alerta?: number }[] = [
    { id: "abertas", rotulo: "Devoluções abertas", n: c?.abertas, alerta: c?.esperando },
    { id: "devolucoes", rotulo: "Todas as devoluções", n: c?.devolucoes },
    { id: "mensagens", rotulo: "Mensagens", n: c?.mensagens, alerta: c?.esperando_conversas },
  ];
  const s = d?.sincronizacao;

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 space-y-4">
      <CarboPageHeader icon={ShoppingBag} title="Shopee" />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg border p-1">
          {abas.map((a) => (
            <button key={a.id} type="button" onClick={() => trocarAba(a.id)}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${aba === a.id ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
              <span>{a.rotulo}</span>
              {a.n != null && <span className="tabular-nums opacity-70">{a.n}</span>}
              {!!a.alerta && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold text-white tabular-nums"
                  title="esperando resposta">{a.alerta}</span>
              )}
            </button>
          ))}
        </div>
        <Select value={dono || "todos"} onValueChange={(v) => { setDono(v === "todos" ? null : v); setPagina(null); }}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos</SelectItem>
            <SelectItem value="meus">Comigo</SelectItem>
            <SelectItem value="sem_dono">Sem responsável</SelectItem>
          </SelectContent>
        </Select>
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Pedido, produto, comprador…" className="pl-8" />
        </div>
      </div>

      {s && (
        <div className="text-xs text-muted-foreground">
          <span className={s.ok ? "" : "text-destructive"} title={s.erro ?? undefined}>
            lido {haQuanto(s.em)}{s.ok ? "" : " · com erro"}
          </span>
        </div>
      )}

      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler: {q.error instanceof Error ? q.error.message : String(q.error)}
        </div>
      ) : q.isLoading || !d ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : d.itens.length === 0 ? (
        <div className="rounded-lg border p-6 text-sm text-muted-foreground">
          {busca ? "Nada encontrado." : aba === "mensagens" ? "Nenhuma conversa." : aba === "abertas" ? "Nenhuma devolução aberta." : "Nenhuma devolução."}
        </div>
      ) : (
        <section className="rounded-lg border">
          <ul className="divide-y">
            {aba === "mensagens"
              ? (d.itens as ConversaShopee[]).map((m) => (
                <li key={m.conversation_id}>
                  <button type="button" onClick={() => setConversa(m.conversation_id)}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/50">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-medium truncate">{m.comprador ?? "Comprador"}</span>
                        {m.esperando && <CarboBadge variant="destructive" size="sm">Você responde</CarboBadge>}
                        {m.nao_lidas > 0 && <CarboBadge variant="warning" size="sm">não lida</CarboBadge>}
                      </div>
                      {(m.pedido?.produtos || m.pedido_sn) && (
                        <p className="text-xs text-muted-foreground truncate">
                          {[m.pedido?.produtos, m.pedido_sn ? `pedido ${m.pedido_sn}` : null].filter(Boolean).join(" · ")}
                        </p>
                      )}
                      {m.ultima_texto && (
                        <p className="text-sm line-clamp-1">{m.ultima_de_vendedor ? "Você: " : ""}{m.ultima_texto}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right text-xs text-muted-foreground">
                      <div>{quando(m.ultima_em)}</div>
                      {m.mensagens > 0 && <div className="tabular-nums">{m.mensagens} msg</div>}
                      <Dono nome={m.responsavel_nome} eu={m.responsavel != null && m.responsavel === d.eu} />
                    </div>
                  </button>
                </li>
              ))
              : (d.itens as DevolucaoShopee[]).map((r) => {
                const aberta = ABERTAS.includes(r.status ?? "");
                return (
                  <li key={r.return_sn}>
                    <button type="button" onClick={() => setDevolucao(r.return_sn)}
                      className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/50">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{motivo(r.motivo) ?? `Devolução ${r.return_sn}`}</span>
                          <CarboBadge variant={aberta ? "info" : "draft"} size="sm">{STATUS[r.status ?? ""] ?? r.status}</CarboBadge>
                          {r.esperando && <CarboBadge variant="destructive" size="sm">Você responde</CarboBadge>}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {[r.texto_motivo, r.itens ?? r.pedido?.produtos, r.comprador, r.order_sn ? `pedido ${r.order_sn}` : null].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <div className="shrink-0 space-y-0.5 text-right text-xs">
                        {r.esperando && <div><Prazo iso={r.prazo} ativo /></div>}
                        <div className="tabular-nums">{brl(r.valor)}</div>
                        <div className="text-muted-foreground">{haQuanto(r.atualizada_em)}</div>
                        <Dono nome={r.responsavel_nome} eu={r.responsavel != null && r.responsavel === d.eu} />
                      </div>
                    </button>
                  </li>
                );
              })}
          </ul>
          {paginas > 1 && (
            <footer className="flex items-center justify-between border-t px-4 py-2 text-sm">
              <span className="text-muted-foreground tabular-nums">Página {pagina} de {paginas} · {d.total}</span>
              <div className="flex gap-1">
                <Button aria-label="Página anterior" variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1 <= 1 ? null : String(pagina - 1))}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button aria-label="Próxima página" variant="outline" size="sm" disabled={pagina >= paginas} onClick={() => setPagina(String(pagina + 1))}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </footer>
          )}
        </section>
      )}

      <DetalheDevolucao sn={devolucao || null} fechar={() => setDevolucao(null)}
        abrirConversa={(id) => { setDevolucao(null); setConversa(id); }} />
      <DetalheConversa id={conversa || null} fechar={() => setConversa(null)}
        abrirDevolucao={(sn) => { setConversa(null); setDevolucao(sn); }} />
    </main>
  );
}

function Responsavel({ tipo, ref_, responsavel, nome, eu }: {
  tipo: "devolucao" | "conversa"; ref_: string; responsavel: string | null; nome: string | null; eu: string | null;
}) {
  const assumir = useAssumirShopee();
  const meu = responsavel != null && responsavel === eu;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
      <span>
        <span className="text-muted-foreground">Responsável: </span>
        <span className="font-medium">{meu ? "você" : nome ?? "ninguém"}</span>
      </span>
      {!meu && (
        <Button size="sm" variant="outline" className="gap-2" disabled={assumir.isPending}
          onClick={() => assumir.mutate({ tipo, ref: ref_, dono_visto: responsavel }, {
            onSuccess: () => toast.success("Agora é seu."),
            onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
          })}>
          {assumir.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserCheck className="h-4 w-4" />}
          <span>Assumir</span>
        </Button>
      )}
    </div>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{rotulo}</div>
      <div className="text-sm break-words">{children}</div>
    </div>
  );
}

function Pedido({ p, sn, comprador }: { p: PedidoShopee | null; sn: string | null; comprador?: string | null }) {
  return (
    <div className="grid grid-cols-2 gap-3 rounded-lg border p-3 sm:grid-cols-4">
      <Campo rotulo="Pedido">{sn ?? "—"}</Campo>
      <Campo rotulo="Cliente">{p?.comprador ?? comprador ?? "—"}</Campo>
      <Campo rotulo="Produtos">{p?.produtos ?? "—"}</Campo>
      <Campo rotulo="Total">{brl(p?.total)}{p?.status ? ` · ${STATUS_PEDIDO[p.status] ?? p.status}` : ""}</Campo>
    </div>
  );
}

function DetalheDevolucao({ sn, fechar, abrirConversa }: {
  sn: string | null; fechar: () => void; abrirConversa: (id: string) => void;
}) {
  const provas = useMidiasMkt("shopee", "devolucao", sn);
  const q = useDevolucaoShopee(sn);
  const r = q.data;
  const aberta = ABERTAS.includes(r?.status ?? "");
  const esc = useEscaladoDe("shopee_devolucao", sn);
  return (
    <Dialog open={!!sn} onOpenChange={(o) => { if (!o) fechar(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{r ? motivo(r.motivo) ?? `Devolução ${r.return_sn}` : sn ? `Devolução ${sn}` : ""}</DialogTitle>
        </DialogHeader>
        {q.error ? (
          <p className="text-sm text-destructive">{q.error instanceof Error ? q.error.message : String(q.error)}</p>
        ) : !r ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              <CarboBadge variant={aberta ? "active" : "draft"}>{STATUS[r.status ?? ""] ?? r.status}</CarboBadge>
              {r.esperando && <CarboBadge variant="destructive">Você responde</CarboBadge>}
              {r.solucao != null && SOLUCAO[String(r.solucao)] && <CarboBadge variant="info">{SOLUCAO[String(r.solucao)]}</CarboBadge>}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Campo rotulo="Devolução">{r.return_sn}</Campo>
              <Campo rotulo="Pedida em">{quando(r.criada_em)}</Campo>
              <Campo rotulo="Reembolso">{brl(r.valor)}</Campo>
              <Campo rotulo="Prazo">{r.prazo ? <Prazo iso={r.prazo} ativo={r.esperando} /> : "—"}</Campo>
            </div>
            {(r.motivo || r.texto_motivo) && (
              <div className="rounded-lg bg-muted/50 p-3 text-sm">
                {r.motivo && <div className="font-medium">{motivo(r.motivo)}</div>}
                {r.texto_motivo && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{r.texto_motivo}</p>}
                {provas.data && provas.data.length > 0 ? (
                  <Midias midias={provas.data} />
                ) : (r.fotos > 0 || r.videos > 0) && (
                  <p className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <ImageIcon className="h-3.5 w-3.5" />
                    {[r.fotos ? `${r.fotos} foto${r.fotos > 1 ? "s" : ""}` : null, r.videos ? `${r.videos} vídeo${r.videos > 1 ? "s" : ""}` : null].filter(Boolean).join(" e ")} na Shopee
                  </p>
                )}
              </div>
            )}
            <Responsavel tipo="devolucao" ref_={r.return_sn} responsavel={r.responsavel} nome={r.responsavel_nome} eu={r.eu} />
            {aberta && <EscalarParaGestor origem="shopee_devolucao" refItem={r.return_sn} />}
            {aberta && esc.data?.gestor && <DecisaoDevolucaoShopee sn={r.return_sn} valor={r.valor} negociacao={r.negociacao} />}
            {r.itens.length > 0 && (
              <div className="rounded-lg border p-3 text-sm">
                <div className="mb-1 text-xs text-muted-foreground">Itens devolvidos</div>
                <ul className="space-y-0.5">
                  {r.itens.map((it, i) => (
                    <li key={i} className="flex justify-between gap-2">
                      <span className="min-w-0 truncate">{it.quantidade ?? 1} × {it.nome ?? "—"}</span>
                      {it.preco != null && <span className="tabular-nums text-muted-foreground">{brl(it.preco)}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Pedido p={r.pedido} sn={r.order_sn} comprador={r.comprador} />
            {r.rastreio && <Campo rotulo="Rastreio da devolução">{r.rastreio}</Campo>}
            {r.conversa && (
              <Button variant="outline" className="gap-2" onClick={() => abrirConversa(r.conversa!.conversation_id)}>
                <MessageSquare className="h-4 w-4" />
                <span>Conversa com o comprador · {r.conversa.mensagens} msg</span>
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DetalheConversa({ id, fechar, abrirDevolucao }: {
  id: string | null; fechar: () => void; abrirDevolucao: (sn: string) => void;
}) {
  const q = useConversaShopee(id);
  const midiasQ = useMidiasMkt("shopee", "conversa", id);
  const midias = porMensagem(midiasQ.data);
  const c = q.data;
  const assumir = useAssumirShopee();
  const responder = useResponderShopee();
  const comprador = c?.comprador ?? "Comprador";
  return (
    <ChatMarketplace
      aberto={!!id} fechar={fechar}
      titulo={c?.comprador ?? "Conversa"}
      subtitulo={c?.pedido?.produtos ?? (c?.pedido_sn ? `Pedido ${c.pedido_sn}` : "Shopee")}
      etiquetas={c && (
        <>
          {c.esperando && <CarboBadge variant="destructive" size="sm">Você responde</CarboBadge>}
          {c.nao_lidas > 0 && <CarboBadge variant="warning" size="sm">não lida na Shopee</CarboBadge>}
        </>
      )}
      carregando={!c && !q.error}
      erro={q.error ? (q.error instanceof Error ? q.error.message : String(q.error)) : null}
      mensagens={(c?.mensagens ?? []).map((m): MsgChat => ({
        id: m.id,
        lado: m.de_vendedor == null ? "sistema" : m.de_vendedor ? "loja" : "comprador",
        autor: m.de_vendedor == null ? "Shopee" : m.de_vendedor ? "Loja" : comprador,
        texto: m.de_vendedor == null && m.texto === "[aviso da Shopee]" ? "aviso automático" : m.texto,
        em: m.em,
        especial: m.tipo !== "text",
        midias: midias.get(m.id),
      }))}
      lateral={c && (
        <>
          <EscalarParaGestor origem="shopee_conversa" refItem={c.conversation_id} compacto />
          <ResponsavelLateral responsavel={c.responsavel} nome={c.responsavel_nome} eu={c.eu}
            pendente={assumir.isPending}
            assumir={() => assumir.mutate({ tipo: "conversa", ref: c.conversation_id, dono_visto: c.responsavel }, {
              onSuccess: () => toast.success("Agora é seu."),
              onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
            })} />
          {c.pedido_sn ? (
            <BlocoLateral titulo="Pedido">
              <div className="space-y-1">
                <div className="font-medium tabular-nums">{c.pedido_sn}</div>
                {c.pedido?.produtos && <div className="text-muted-foreground">{c.pedido.produtos}</div>}
                <div className="flex justify-between gap-2">
                  <span className="tabular-nums">{brl(c.pedido?.total)}</span>
                  {c.pedido?.status && <span className="text-muted-foreground">{STATUS_PEDIDO[c.pedido.status] ?? c.pedido.status}</span>}
                </div>
              </div>
            </BlocoLateral>
          ) : (
            <BlocoLateral titulo="Pedido"><span className="text-muted-foreground">A conversa não cita pedido.</span></BlocoLateral>
          )}
          {c.devolucoes.length > 0 && (
            <BlocoLateral titulo="Devoluções">
              <div className="space-y-1.5">
                {c.devolucoes.map((r) => (
                  <button key={r.return_sn} type="button" onClick={() => abrirDevolucao(r.return_sn)}
                    className="w-full rounded-md border px-2.5 py-1.5 text-left hover:bg-muted/50">
                    <div className="font-medium">{motivo(r.motivo) ?? "Devolução"}</div>
                    <div className="text-xs text-muted-foreground">{STATUS[r.status ?? ""] ?? r.status}</div>
                  </button>
                ))}
              </div>
            </BlocoLateral>
          )}
        </>
      )}
      resposta={c?.responder_ativo ? (
        <CaixaResposta chave={c.conversation_id} max={c.max_caracteres || 1000} placeholder="Mensagem para o comprador"
          pendente={responder.isPending}
          enviar={async (texto) => {
            await responder.mutateAsync({ conversation_id: c.conversation_id, texto });
            toast.success("Enviada pela Shopee.");
          }} />
      ) : undefined}
    />
  );
}
