// ─────────────────────────────────────────────────────────────────────────────
// Atendimento → Mercado Livre (`/mercado-livre`). Etapa 5b da célula
// (docs/atendimento-celula/PLANO.md): reclamações e mensagens pós-venda das duas
// contas do ML (LogHouse e Full), LIDAS do espelho que o cron atualiza a cada
// 15 min. Só leitura — responder pelo sistema é a 5c.
// Estado na URL: ?aba=abertas|reclamacoes|mensagens &conta= &busca= &pagina=
//                &reclamacao=<id> &conversa=<pack>:<seller>
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { useParamUrl } from "@carbo/shell";
import { Loader2, Search, Store, MessageSquare, Paperclip, ChevronLeft, ChevronRight } from "lucide-react";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  useListaML, useReclamacaoML, useConversaML, POR_PAGINA_ML,
  type AbaML, type ReclamacaoML, type ConversaML, type PedidoML,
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

function linhaPedido(p: PedidoML | null, id: string | null, comComprador = true) {
  const partes = [p?.produtos, comComprador ? p?.comprador : null, id || p?.pedido ? `pedido ${id ?? p?.pedido}` : null].filter(Boolean);
  return partes.join(" · ");
}

export default function MercadoLivre() {
  const [abaUrl, setAba] = useParamUrl("aba", "abertas");
  const aba: AbaML = abaUrl === "reclamacoes" || abaUrl === "mensagens" ? abaUrl : "abertas";
  const [conta, setConta] = useParamUrl("conta", "");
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

  const q = useListaML(aba, conta, busca, pagina);
  const d = q.data;
  const c = d?.contagens;
  const paginas = d ? Math.max(1, Math.ceil(d.total / POR_PAGINA_ML)) : 1;

  const trocarAba = (a: AbaML) => { setAba(a === "abertas" ? null : a); setPagina(null); };

  const abas: { id: AbaML; rotulo: string; n?: number; alerta?: number }[] = [
    { id: "abertas", rotulo: "Reclamações abertas", n: c?.abertas, alerta: c?.vendedor_age },
    { id: "reclamacoes", rotulo: "Todas as reclamações", n: c?.reclamacoes },
    { id: "mensagens", rotulo: "Mensagens", n: c?.mensagens, alerta: c?.nao_lidas },
  ];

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
                  title={a.id === "mensagens" ? "conversas não lidas no ML" : "esperando a sua resposta"}>
                  {a.alerta}
                </span>
              )}
            </button>
          ))}
        </div>
        <Select value={conta || "todas"} onValueChange={(v) => { setConta(v === "todas" ? null : v); setPagina(null); }}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as contas</SelectItem>
            <SelectItem value="mercadolivre">LogHouse</SelectItem>
            <SelectItem value="mercadolivre_full">Full</SelectItem>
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
              {CONTA[k] ?? k}: lido {haQuanto(s.em)}{s.ok ? "" : " · com erro"}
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
                        <CarboBadge variant="outline" size="sm">{CONTA[m.conta] ?? m.conta}</CarboBadge>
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
                          <span className="font-medium">{r.titulo ?? `Reclamação ${r.claim_id}`}</span>
                          <CarboBadge variant="outline" size="sm">{CONTA[r.conta] ?? r.conta}</CarboBadge>
                          {r.tipo && TIPO[r.tipo] && r.tipo !== "mediations" && <CarboBadge variant="info" size="sm">{TIPO[r.tipo]}</CarboBadge>}
                          {r.etapa && r.etapa !== "claim" && ETAPA[r.etapa] && <CarboBadge variant="secondary" size="sm">{ETAPA[r.etapa]}</CarboBadge>}
                          {!aberta && <CarboBadge variant="draft" size="sm">Encerrada</CarboBadge>}
                          {aberta && quem && (
                            <CarboBadge variant={r.acao_responsavel === "seller" ? "destructive" : "outline"} size="sm">{quem}</CarboBadge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {[r.problema, linhaPedido(r.pedido, r.pedido_id)].filter(Boolean).join(" · ")}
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
                <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1 <= 1 ? null : String(pagina - 1))}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="sm" disabled={pagina >= paginas} onClick={() => setPagina(String(pagina + 1))}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </footer>
          )}
        </section>
      )}

      <DetalheReclamacao id={reclamacao ? Number(reclamacao) : null}
        fechar={() => setReclamacao(null)}
        abrirConversa={(k) => { setReclamacao(null); setConversa(k); }} />
      <DetalheConversa chave={conversa || null}
        fechar={() => setConversa(null)}
        abrirReclamacao={(id) => { setConversa(null); setReclamacao(String(id)); }} />
    </main>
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

function Balao({ lado, autor, texto, em, anexos }: {
  lado: "esq" | "dir" | "centro"; autor: string; texto: string | null; em: string | null; anexos: number;
}) {
  const cor = lado === "dir" ? "bg-primary/10 ml-auto" : lado === "centro" ? "bg-amber-500/10 mx-auto" : "bg-muted";
  return (
    <div className={`max-w-[85%] rounded-lg px-3 py-2 ${cor}`}>
      <div className="mb-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="font-medium">{autor}</span><span>{quando(em)}</span>
        {anexos > 0 && <span className="inline-flex items-center gap-0.5"><Paperclip className="h-3 w-3" />{anexos}</span>}
      </div>
      <p className="whitespace-pre-wrap text-sm break-words">{texto ?? ""}</p>
    </div>
  );
}

function DetalheReclamacao({ id, fechar, abrirConversa }: {
  id: number | null; fechar: () => void; abrirConversa: (chave: string) => void;
}) {
  const q = useReclamacaoML(id);
  const r = q.data;
  const aberta = r?.status === "opened";
  return (
    <Dialog open={id != null} onOpenChange={(o) => { if (!o) fechar(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{r?.titulo ?? (id ? `Reclamação ${id}` : "")}</DialogTitle>
        </DialogHeader>
        {q.error ? (
          <p className="text-sm text-destructive">{q.error instanceof Error ? q.error.message : String(q.error)}</p>
        ) : !r ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              <CarboBadge variant="outline">{CONTA[r.conta] ?? r.conta}</CarboBadge>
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
            {(r.problema || r.descricao) && (
              <div className="rounded-lg bg-muted/50 p-3 text-sm">
                {r.problema && <div className="font-medium">{r.problema}</div>}
                {r.descricao && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{r.descricao}</p>}
              </div>
            )}
            <Pedido p={r.pedido} id={r.pedido_id} />
            {r.detalhe_erro && <p className="text-xs text-destructive">{r.detalhe_erro}</p>}
            <div className="space-y-2">
              <div className="text-sm font-semibold">Mensagens da reclamação</div>
              {r.mensagens.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma mensagem.</p>
              ) : r.mensagens.map((m, i) => (
                <Balao key={i} lado={m.de === "respondent" ? "dir" : m.de === "mediator" ? "centro" : "esq"}
                  autor={PAPEL[m.de ?? ""] ?? m.de ?? "—"} texto={m.texto} em={m.em} anexos={m.anexos} />
              ))}
            </div>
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

function DetalheConversa({ chave, fechar, abrirReclamacao }: {
  chave: string | null; fechar: () => void; abrirReclamacao: (id: number) => void;
}) {
  const [pack, seller] = (chave ?? "").split(":");
  const q = useConversaML(pack || null, seller ? Number(seller) : null);
  const c = q.data;
  return (
    <Dialog open={!!chave} onOpenChange={(o) => { if (!o) fechar(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{c?.pedido?.comprador ?? (pack ? `Pedido ${pack}` : "")}</DialogTitle>
        </DialogHeader>
        {q.error ? (
          <p className="text-sm text-destructive">{q.error instanceof Error ? q.error.message : String(q.error)}</p>
        ) : !c ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              <CarboBadge variant="outline">{CONTA[c.conta] ?? c.conta}</CarboBadge>
              {c.nao_lidas > 0 && <CarboBadge variant="warning">não lida no ML</CarboBadge>}
            </div>
            <Pedido p={c.pedido} id={c.pedido?.pedidos?.join(", ") ?? null} />
            {c.reclamacoes.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {c.reclamacoes.map((r) => (
                  <Button key={r.claim_id} variant="outline" size="sm" onClick={() => abrirReclamacao(r.claim_id)}>
                    <span>{r.titulo ?? `Reclamação ${r.claim_id}`}{r.status === "opened" ? " · aberta" : ""}</span>
                  </Button>
                ))}
              </div>
            )}
            <div className="space-y-2">
              {c.mensagens.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma mensagem.</p>
              ) : c.mensagens.map((m) => (
                <Balao key={m.id} lado={m.de_vendedor ? "dir" : "esq"} autor={m.de_vendedor ? "Você" : "Comprador"}
                  texto={m.texto} em={m.em} anexos={m.anexos} />
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
