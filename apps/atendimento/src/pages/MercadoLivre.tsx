// ─────────────────────────────────────────────────────────────────────────────
// Atendimento → Mercado Livre (`/mercado-livre`). Etapa 5b da célula
// (docs/atendimento-celula/PLANO.md): reclamações e mensagens pós-venda do ML,
// LIDAS do espelho que o cron atualiza a cada 15 min. 5c: cada item tem DONO
// (Assumir) e a resposta sai daqui (`ml-posvenda`, acao "responder"), quando
// `ml_posvenda_config.responder_ativo` está ligado.
// ⚠️ As contas vêm do banco (`ml_posvenda_config.contas`): com uma só, o
// seletor e a etiqueta de conta somem.
// Estado na URL: ?aba=abertas|reclamacoes|mensagens &conta= &dono=meus|sem_dono
//                &busca= &pagina= &reclamacao=<id> &conversa=<pack>:<seller>
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { useParamUrl } from "@carbo/shell";
import { Loader2, Search, Store, MessageSquare, Paperclip, ChevronLeft, ChevronRight, Send, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EscalarParaGestor } from "@/components/escalar/EscalarParaGestor";
import { Midias, type OrigemMl } from "@/components/marketplace/Midias";
import { useMidiasMkt, porMensagem, type MidiaMkt } from "@/hooks/useMidiasMarketplace";
import { ChatMarketplace, BlocoLateral, CaixaResposta, ResponsavelLateral, type MsgChat } from "@/components/marketplace/ChatMarketplace";
import {
  useListaML, useReclamacaoML, useConversaML, useAssumirML, useResponderML, POR_PAGINA_ML,
  type AbaML, type ReclamacaoML, type ConversaML, type PedidoML, type TipoML,
} from "@/hooks/useMercadoLivre";

const CONTA: Record<string, string> = { mercadolivre: "LogHouse", mercadolivre_full: "Full" };
const ETAPA: Record<string, string> = {
  claim: "Reclamação", dispute: "Mediação", recontact: "Recontato", stale: "Sem andamento", none: "",
};
const TIPO: Record<string, string> = {
  mediations: "Reclamação", returns: "Devolução", cancel_sale: "Cancelamento", cancel_purchase: "Cancelamento",
  change: "Troca", fulfillment: "Full", ml_case: "Caso do ML", service: "Serviço",
};
const QUEM: Record<string, string> = {
  seller: "Você responde", respondent: "Você responde",
  complainant: "Aguardando comprador", buyer: "Aguardando comprador", mediator: "Com o Mercado Livre",
};
const PAPEL: Record<string, string> = { complainant: "Comprador", respondent: "Você", mediator: "Mercado Livre" };
const DESTINO: Record<string, string> = { complainant: "Comprador", mediator: "Mediação do Mercado Livre" };
const STATUS_PEDIDO: Record<string, string> = {
  paid: "Pago", shipped: "Enviado", delivered: "Entregue", cancelled: "Cancelado", pending: "Pendente",
};

const quando = (iso: string | null) => iso
  ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : "—";
const brl = (v: number | null | undefined) => v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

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

/** Reclamação de cancelamento não tem título no ML (não há /detail para ela). */
const CANCELAMENTO = new Set(["cancel_purchase", "cancel_sale"]);
function tituloDa(r: { titulo: string | null; tipo: string | null; claim_id: number }) {
  return r.titulo ?? (r.tipo && CANCELAMENTO.has(r.tipo) ? "Compra cancelada" : `Reclamação ${r.claim_id}`);
}
/** O motivo vem como código (PNR9661); o prefixo diz o que é. */
const MOTIVO: [string, string][] = [["PNR", "Produto não recebido"], ["PDD", "Produto diferente ou com defeito"]];
const motivoDe = (id: string | null) => (id && MOTIVO.find(([p]) => id.startsWith(p))?.[1]) || null;

const FECHOU: Record<string, string> = { mediator: "pelo Mercado Livre", complainant: "pelo comprador", respondent: "por você" };
const DESFECHO: Record<string, string> = {
  payment_refunded: "dinheiro devolvido", partial_refunded: "parte do dinheiro devolvida", item_returned: "produto devolvido",
  product_delivered: "produto entregue", respondent_timeout: "sem resposta no prazo", already_shipped: "já tinha sido enviado",
};
/** Como a reclamação terminou, por extenso, a partir de `resolution`. */
function textoResolucao(res: unknown): string | null {
  if (!res || typeof res !== "object") return null;
  const o = res as { reason?: string; closed_by?: string; benefited?: string[]; applied_coverage?: boolean; date_created?: string };
  const a = Array.isArray(o.benefited) ? o.benefited : [];
  const partes = [
    o.closed_by && FECHOU[o.closed_by] ? `Encerrada ${FECHOU[o.closed_by]}` : "Encerrada",
    a.includes("complainant") ? "a favor do comprador" : a.includes("respondent") ? "a seu favor" : null,
    o.reason ? DESFECHO[o.reason] ?? null : null,
    o.applied_coverage ? "com cobertura do Mercado Livre" : null,
    o.date_created ? `em ${quando(o.date_created)}` : null,
  ].filter(Boolean);
  return partes.join(" · ");
}

function linhaPedido(p: PedidoML | null, id: string | null, comComprador = true) {
  const partes = [p?.produtos, comComprador ? p?.comprador : null, id || p?.pedido ? `pedido ${id ?? p?.pedido}` : null].filter(Boolean);
  return partes.join(" · ");
}

export default function MercadoLivre() {
  const [abaUrl, setAba] = useParamUrl("aba", "abertas");
  const aba: AbaML = abaUrl === "reclamacoes" || abaUrl === "mensagens" ? abaUrl : "abertas";
  const [conta, setConta] = useParamUrl("conta", "");
  const [donoUrl, setDono] = useParamUrl("dono", "");
  const dono = donoUrl === "meus" || donoUrl === "sem_dono" ? donoUrl : "";
  const [busca, setBusca] = useParamUrl("busca", "", { replace: true });
  const [paginaUrl, setPagina] = useParamUrl("pagina", "1");
  const pagina = Math.max(1, Number(paginaUrl) || 1);
  const [reclamacao, setReclamacao] = useParamUrl("reclamacao", "");
  const [conversa, setConversa] = useParamUrl("conversa", "");

  const [texto, setTexto] = useState(busca);
  useEffect(() => { setTexto(busca); }, [busca]);
  useEffect(() => {
    const t = setTimeout(() => { if (texto.trim() !== busca) { setBusca(texto.trim()); setPagina(null); } }, 400);
    return () => clearTimeout(t);
  }, [texto]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = useListaML(aba, conta, busca, pagina, dono);
  const d = q.data;
  const c = d?.contagens;
  const paginas = d ? Math.max(1, Math.ceil(d.total / POR_PAGINA_ML)) : 1;

  const trocarAba = (a: AbaML) => { setAba(a === "abertas" ? null : a); setPagina(null); };

  const abas: { id: AbaML; rotulo: string; n?: number; alerta?: number }[] = [
    { id: "abertas", rotulo: "Reclamações abertas", n: c?.abertas, alerta: c?.vendedor_age },
    { id: "reclamacoes", rotulo: "Todas as reclamações", n: c?.reclamacoes },
    { id: "mensagens", rotulo: "Mensagens", n: c?.mensagens, alerta: c?.esperando_conversas ?? c?.nao_lidas },
  ];
  const contas = d?.contas ?? ["mercadolivre_full"];
  const variasContas = contas.length > 1;

  const syncs = Object.entries(d?.sincronizacao ?? {});

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 space-y-4">
      <CarboPageHeader icon={Store} title="Mercado Livre" />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg border p-1">
          {abas.map((a) => (
            <button key={a.id} type="button" onClick={() => trocarAba(a.id)}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${aba === a.id ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
              <span>{a.rotulo}</span>
              {a.n != null && <span className="tabular-nums opacity-70">{a.n}</span>}
              {!!a.alerta && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold text-white tabular-nums"
                  title="esperando resposta">
                  {a.alerta}
                </span>
              )}
            </button>
          ))}
        </div>
        {variasContas && (
          <Select value={conta || "todas"} onValueChange={(v) => { setConta(v === "todas" ? null : v); setPagina(null); }}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas as contas</SelectItem>
              {contas.map((k) => <SelectItem key={k} value={k}>{CONTA[k] ?? k}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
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

      {syncs.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {syncs.map(([k, s]) => (
            <span key={k} className={s.ok ? "" : "text-destructive"} title={s.erro ?? undefined}>
              {variasContas ? `${CONTA[k] ?? k}: ` : ""}lido {haQuanto(s.em)}{s.ok ? "" : " · com erro"}
            </span>
          ))}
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
          {busca ? "Nada encontrado." : aba === "mensagens" ? "Nenhuma conversa." : aba === "abertas" ? "Nenhuma reclamação aberta." : "Nenhuma reclamação."}
        </div>
      ) : (
        <section className="rounded-lg border">
          <ul className="divide-y">
            {aba === "mensagens"
              ? (d.itens as ConversaML[]).map((m) => (
                <li key={`${m.pack_id}:${m.seller_id}`}>
                  <button type="button" onClick={() => setConversa(`${m.pack_id}:${m.seller_id}`)}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/50">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-medium truncate">{m.pedido?.comprador ?? `Pedido ${m.pack_id}`}</span>
                        {variasContas && <CarboBadge variant="outline" size="sm">{CONTA[m.conta] ?? m.conta}</CarboBadge>}
                        {m.esperando && <CarboBadge variant="destructive" size="sm">Você responde</CarboBadge>}
                        {m.nao_lidas > 0 && <CarboBadge variant="warning" size="sm">não lida</CarboBadge>}
                      </div>
                      <p className="text-xs text-muted-foreground truncate">{linhaPedido(m.pedido, null, !m.pedido?.comprador)}</p>
                      {m.ultima?.texto && (
                        <p className="text-sm line-clamp-1">{m.ultima.de_vendedor ? "Você: " : ""}{m.ultima.texto}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right text-xs text-muted-foreground">
                      <div>{quando(m.ultima_msg_em)}</div>
                      <div className="tabular-nums">{m.mensagens} msg</div>
                      <Dono nome={m.responsavel_nome} eu={m.responsavel != null && m.responsavel === d.eu} />
                    </div>
                  </button>
                </li>
              ))
              : (d.itens as ReclamacaoML[]).map((r) => {
                const aberta = r.status === "opened";
                const quem = r.acao_responsavel ? QUEM[r.acao_responsavel] : null;
                return (
                  <li key={r.claim_id}>
                    <button type="button" onClick={() => setReclamacao(String(r.claim_id))}
                      className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/50">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{tituloDa(r)}</span>
                          {variasContas && <CarboBadge variant="outline" size="sm">{CONTA[r.conta] ?? r.conta}</CarboBadge>}
                          {r.tipo && TIPO[r.tipo] && r.tipo !== "mediations" && <CarboBadge variant="info" size="sm">{TIPO[r.tipo]}</CarboBadge>}
                          {r.etapa && r.etapa !== "claim" && ETAPA[r.etapa] && <CarboBadge variant="secondary" size="sm">{ETAPA[r.etapa]}</CarboBadge>}
                          {!aberta && <CarboBadge variant="draft" size="sm">Encerrada</CarboBadge>}
                          {aberta && quem && (
                            <CarboBadge variant={r.acao_responsavel === "seller" ? "destructive" : "outline"} size="sm">{quem}</CarboBadge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {[r.problema ?? motivoDe(r.motivo), linhaPedido(r.pedido, r.pedido_id)].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <div className="shrink-0 space-y-0.5 text-right text-xs">
                        {aberta && r.acao_responsavel === "seller" && <div><Prazo iso={r.prazo} ativo /></div>}
                        <div className="text-muted-foreground">{haQuanto(r.atualizada_em)}</div>
                        {r.mensagens > 0 && (
                          <div className="flex items-center justify-end gap-1 text-muted-foreground tabular-nums">
                            <MessageSquare className="h-3 w-3" />{r.mensagens}
                          </div>
                        )}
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

      <DetalheReclamacao id={reclamacao ? Number(reclamacao) : null} variasContas={variasContas}
        fechar={() => setReclamacao(null)}
        abrirConversa={(k) => { setReclamacao(null); setConversa(k); }} />
      <DetalheConversa chave={conversa || null} variasContas={variasContas}
        fechar={() => setConversa(null)}
        abrirReclamacao={(id) => { setConversa(null); setReclamacao(String(id)); }} />
    </main>
  );
}

function Dono({ nome, eu }: { nome: string | null; eu: boolean }) {
  if (!nome) return null;
  return <div className={eu ? "text-primary" : "text-muted-foreground"}>{eu ? "com você" : nome}</div>;
}

/** Dono do item + "Assumir". A trava é o dono que a tela mostrava. */
function Responsavel({ tipo, ref_, seller, responsavel, nome, eu }: {
  tipo: TipoML; ref_: string; seller: number; responsavel: string | null; nome: string | null; eu: string | null;
}) {
  const assumir = useAssumirML();
  const meu = responsavel != null && responsavel === eu;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
      <span>
        <span className="text-muted-foreground">Responsável: </span>
        <span className="font-medium">{meu ? "você" : nome ?? "ninguém"}</span>
      </span>
      {!meu && (
        <Button size="sm" variant="outline" className="gap-2" disabled={assumir.isPending}
          onClick={() => assumir.mutate({ tipo, ref: ref_, seller_id: seller, dono_visto: responsavel }, {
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

// O rascunho fica no navegador até o ML aceitar: recusa (etapa que mudou,
// rede) não pode apagar o que a pessoa escreveu.
const chaveRascunho = (tipo: TipoML, ref: string) => `carbo:ml:rascunho:${tipo}:${ref}`;
function lerRascunho(tipo: TipoML, ref: string) {
  try { return localStorage.getItem(chaveRascunho(tipo, ref)) ?? ""; } catch { return ""; }
}
function gravarRascunho(tipo: TipoML, ref: string, texto: string) {
  try {
    if (texto) localStorage.setItem(chaveRascunho(tipo, ref), texto);
    else localStorage.removeItem(chaveRascunho(tipo, ref));
  } catch { /* sem armazenamento: segue só na tela */ }
}

/** A caixa de resposta. Some quando o envio está desligado ou o ML não aceita. */
function Responder({ tipo, ref_, seller, max, destinos }: {
  tipo: TipoML; ref_: string; seller: number; max: number; destinos?: string[];
}) {
  const [texto, setTextoTela] = useState(() => lerRascunho(tipo, ref_));
  const setTexto = (t: string) => { setTextoTela(t); gravarRascunho(tipo, ref_, t); };
  const [para, setPara] = useState(destinos?.[0] ?? "");
  useEffect(() => { setTextoTela(lerRascunho(tipo, ref_)); }, [tipo, ref_]);
  useEffect(() => { if (destinos && !destinos.includes(para)) setPara(destinos[0] ?? ""); }, [destinos, para]);
  const enviar = useResponderML();
  const passou = texto.length > max;
  const pode = texto.trim().length > 0 && !passou && !enviar.isPending && (tipo === "conversa" || !!para);
  return (
    <div className="space-y-2 rounded-lg border p-3">
      {destinos && destinos.length > 1 && (
        <Select value={para} onValueChange={setPara}>
          <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            {destinos.map((k) => <SelectItem key={k} value={k}>{DESTINO[k] ?? k}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      {destinos && destinos.length === 1 && (
        <div className="text-xs text-muted-foreground">Para: <span className="font-medium text-foreground">{DESTINO[destinos[0]] ?? destinos[0]}</span></div>
      )}
      <Textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3}
        placeholder={destinos && destinos.length === 1 ? `Mensagem para ${DESTINO[destinos[0]] ?? destinos[0]}` : "Mensagem"} />
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs tabular-nums ${passou ? "text-destructive" : "text-muted-foreground"}`}>{texto.length}/{max}</span>
        <Button size="sm" className="gap-2" disabled={!pode}
          onClick={() => enviar.mutate({ tipo, ref: ref_, seller_id: seller, texto: texto.trim(), destino: tipo === "reclamacao" ? para : null }, {
            onSuccess: () => { setTexto(""); toast.success("Enviada ao Mercado Livre."); },
            onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
          })}>
          {enviar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          <span>Enviar</span>
        </Button>
      </div>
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

function Pedido({ p, id }: { p: PedidoML | null; id: string | null }) {
  return (
    <div className="grid grid-cols-2 gap-3 rounded-lg border p-3 sm:grid-cols-4">
      <Campo rotulo="Pedido">{id ?? p?.pedido ?? "—"}</Campo>
      <Campo rotulo="Comprador">{p?.comprador ?? "—"}</Campo>
      <Campo rotulo="Produtos">{p?.produtos ?? "—"}</Campo>
      <Campo rotulo="Total">{brl(p?.total)}{p?.status ? ` · ${STATUS_PEDIDO[p.status] ?? p.status}` : ""}</Campo>
    </div>
  );
}

function Balao({ lado, autor, texto, em, anexos, midias, origemMl }: {
  lado: "esq" | "dir" | "centro"; autor: string; texto: string | null; em: string | null; anexos: number;
  midias?: MidiaMkt[]; origemMl?: OrigemMl;
}) {
  const cor = lado === "dir" ? "bg-primary/10 ml-auto" : lado === "centro" ? "bg-amber-500/10 mx-auto" : "bg-muted";
  return (
    <div className={`max-w-[85%] rounded-lg px-3 py-2 ${cor}`}>
      <div className="mb-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="font-medium">{autor}</span><span>{quando(em)}</span>
        {anexos > 0 && !midias?.length && <span className="inline-flex items-center gap-0.5"><Paperclip className="h-3 w-3" />{anexos}</span>}
      </div>
      {(texto || !midias?.length) && <p className="whitespace-pre-wrap text-sm break-words">{texto ?? ""}</p>}
      {!!midias?.length && <Midias midias={midias} origemMl={origemMl} />}
    </div>
  );
}

function DetalheReclamacao({ id, fechar, abrirConversa, variasContas }: {
  id: number | null; fechar: () => void; abrirConversa: (chave: string) => void; variasContas: boolean;
}) {
  const q = useReclamacaoML(id);
  const r = q.data;
  const midiasQ = useMidiasMkt("ml", "reclamacao", id == null ? null : String(id));
  const midias = porMensagem(midiasQ.data);
  const aberta = r?.status === "opened";
  return (
    <Dialog open={id != null} onOpenChange={(o) => { if (!o) fechar(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{r ? tituloDa(r) : id ? `Reclamação ${id}` : ""}</DialogTitle>
        </DialogHeader>
        {q.error ? (
          <p className="text-sm text-destructive">{q.error instanceof Error ? q.error.message : String(q.error)}</p>
        ) : !r ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {variasContas && <CarboBadge variant="outline">{CONTA[r.conta] ?? r.conta}</CarboBadge>}
              {r.tipo && r.tipo !== "mediations" && <CarboBadge variant="info">{TIPO[r.tipo] ?? r.tipo}</CarboBadge>}
              {r.etapa && r.etapa !== "claim" && ETAPA[r.etapa] && <CarboBadge variant="secondary">{ETAPA[r.etapa]}</CarboBadge>}
              <CarboBadge variant={aberta ? "active" : "draft"}>{aberta ? "Aberta" : "Encerrada"}</CarboBadge>
              {aberta && r.acao_responsavel && (
                <CarboBadge variant={r.acao_responsavel === "seller" ? "destructive" : "outline"}>
                  {QUEM[r.acao_responsavel] ?? r.acao_responsavel}
                </CarboBadge>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Campo rotulo="Reclamação">{r.claim_id}</Campo>
              <Campo rotulo="Aberta em">{quando(r.criada_em)}</Campo>
              <Campo rotulo="Atualizada">{quando(r.atualizada_em)}</Campo>
              <Campo rotulo="Prazo">{r.prazo ? <Prazo iso={r.prazo} ativo={aberta && r.acao_responsavel === "seller"} /> : "—"}</Campo>
            </div>
            {(r.problema || r.descricao || motivoDe(r.motivo) || (!aberta && textoResolucao(r.resolucao))) && (
              <div className="rounded-lg bg-muted/50 p-3 text-sm">
                {(r.problema ?? motivoDe(r.motivo)) && <div className="font-medium">{r.problema ?? motivoDe(r.motivo)}</div>}
                {r.descricao && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{r.descricao}</p>}
                {!aberta && textoResolucao(r.resolucao) && <p className="mt-1 text-muted-foreground">{textoResolucao(r.resolucao)}</p>}
              </div>
            )}
            <Responsavel tipo="reclamacao" ref_={String(r.claim_id)} seller={r.seller_id}
              responsavel={r.responsavel} nome={r.responsavel_nome} eu={r.eu} />
            {aberta && <EscalarParaGestor origem="ml_reclamacao" refItem={String(r.claim_id)} />}
            <Pedido p={r.pedido} id={r.pedido_id} />
            {r.detalhe_erro && (
              <p className="text-xs text-destructive" title={r.detalhe_erro}>Não foi possível ler esta reclamação no Mercado Livre agora.</p>
            )}
            {(r.mensagens.length > 0 || !(r.tipo && CANCELAMENTO.has(r.tipo))) && (
              <div className="space-y-2">
                <div className="text-sm font-semibold">Mensagens da reclamação</div>
                {r.mensagens.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhuma mensagem.</p>
                ) : r.mensagens.map((m, i) => (
                  <Balao key={i} lado={m.de === "respondent" ? "dir" : m.de === "mediator" ? "centro" : "esq"}
                    autor={PAPEL[m.de ?? ""] ?? m.de ?? "—"} texto={m.texto} em={m.em} anexos={m.anexos}
                    midias={m.em ? midias.get(m.em) : undefined}
                    origemMl={{ tipo: "reclamacao", ref: String(r.claim_id), seller: r.seller_id }} />
                ))}
              </div>
            )}
            {r.responder_ativo && aberta && r.destinos.length > 0 && (
              <Responder tipo="reclamacao" ref_={String(r.claim_id)} seller={r.seller_id} max={2000} destinos={r.destinos} />
            )}
            {r.responder_ativo && aberta && r.destinos.length === 0 && (
              <p className="rounded-lg border px-3 py-2 text-sm text-muted-foreground">
                Nesta etapa o Mercado Livre não aceita mensagem nesta reclamação.
              </p>
            )}
            {r.conversa && (
              <Button variant="outline" className="gap-2" onClick={() => abrirConversa(`${r.conversa!.pack_id}:${r.conversa!.seller_id}`)}>
                <MessageSquare className="h-4 w-4" />
                <span>Conversa do pedido · {r.conversa.mensagens} msg</span>
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DetalheConversa({ chave, fechar, abrirReclamacao, variasContas }: {
  chave: string | null; fechar: () => void; abrirReclamacao: (id: number) => void; variasContas: boolean;
}) {
  const [pack, seller] = (chave ?? "").split(":");
  const q = useConversaML(pack || null, seller ? Number(seller) : null);
  const c = q.data;
  const midiasQ = useMidiasMkt("ml", "conversa", pack || null, seller ? Number(seller) : null);
  const midias = porMensagem(midiasQ.data);
  const bloqueada = c?.conversa_status?.status === "blocked";
  const assumir = useAssumirML();
  const responder = useResponderML();
  const comprador = c?.pedido?.comprador ?? "Comprador";
  const pedidos = c?.pedido?.pedidos?.join(", ") ?? c?.pack_id ?? null;
  return (
    <ChatMarketplace
      aberto={!!chave} fechar={fechar}
      titulo={c?.pedido?.comprador ?? (pack ? `Pedido ${pack}` : "Conversa")}
      subtitulo={c?.pedido?.produtos ?? "Mercado Livre"}
      etiquetas={c && (
        <>
          {variasContas && <CarboBadge variant="outline" size="sm">{CONTA[c.conta] ?? c.conta}</CarboBadge>}
          {c.esperando && <CarboBadge variant="destructive" size="sm">Você responde</CarboBadge>}
          {c.nao_lidas > 0 && <CarboBadge variant="warning" size="sm">não lida no ML</CarboBadge>}
          {bloqueada && <CarboBadge variant="draft" size="sm">Fechada pelo Mercado Livre</CarboBadge>}
        </>
      )}
      carregando={!c && !q.error}
      erro={q.error ? (q.error instanceof Error ? q.error.message : String(q.error)) : null}
      mensagens={(c?.mensagens ?? []).map((m): MsgChat => ({
        id: m.id,
        lado: m.de_vendedor ? "loja" : "comprador",
        autor: m.de_vendedor ? "Loja" : comprador,
        texto: m.texto, em: m.em, anexos: m.anexos, midias: midias.get(m.id),
      }))}
      origemMl={c ? { tipo: "conversa", ref: c.pack_id, seller: c.seller_id } : undefined}
      lateral={c && (
        <>
          <EscalarParaGestor origem="ml_conversa" refItem={`${c.pack_id}:${c.seller_id}`} compacto />
          <ResponsavelLateral responsavel={c.responsavel} nome={c.responsavel_nome} eu={c.eu}
            pendente={assumir.isPending}
            assumir={() => assumir.mutate({ tipo: "conversa", ref: c.pack_id, seller_id: c.seller_id, dono_visto: c.responsavel }, {
              onSuccess: () => toast.success("Agora é seu."),
              onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
            })} />
          <BlocoLateral titulo="Pedido">
            <div className="space-y-1">
              <div className="font-medium tabular-nums break-all">{pedidos ?? "—"}</div>
              {c.pedido?.produtos && <div className="text-muted-foreground">{c.pedido.produtos}</div>}
              <div className="flex justify-between gap-2">
                <span className="tabular-nums">{brl(c.pedido?.total)}</span>
                {c.pedido?.status && <span className="text-muted-foreground">{STATUS_PEDIDO[c.pedido.status] ?? c.pedido.status}</span>}
              </div>
            </div>
          </BlocoLateral>
          {c.reclamacoes.length > 0 && (
            <BlocoLateral titulo="Reclamações">
              <div className="space-y-1.5">
                {c.reclamacoes.map((r) => (
                  <button key={r.claim_id} type="button" onClick={() => abrirReclamacao(r.claim_id)}
                    className="w-full rounded-md border px-2.5 py-1.5 text-left hover:bg-muted/50">
                    <div className="font-medium">{r.titulo ?? `Reclamação ${r.claim_id}`}</div>
                    <div className="text-xs text-muted-foreground">{r.status === "opened" ? "Aberta" : "Encerrada"}</div>
                  </button>
                ))}
              </div>
            </BlocoLateral>
          )}
        </>
      )}
      resposta={c?.responder_ativo && !bloqueada ? (
        <CaixaResposta chave={c.pack_id} max={c.max_caracteres || 350} placeholder="Mensagem para o comprador"
          pendente={responder.isPending}
          enviar={async (texto) => {
            await responder.mutateAsync({ tipo: "conversa", ref: c.pack_id, seller_id: c.seller_id, texto });
            toast.success("Enviada ao Mercado Livre.");
          }} />
      ) : undefined}
    />
  );
}
