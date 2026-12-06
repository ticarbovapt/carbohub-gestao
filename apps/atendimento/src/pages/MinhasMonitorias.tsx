// ─────────────────────────────────────────────────────────────────────────────
// Atendimento → Minhas monitorias (`/monitoria`). Plano: docs/atendimento-celula/PLANO.md
// (Etapa 3). O atendente vê as avaliações de qualidade DELE (só as avaliadas) e dá
// ciência. Quem sorteia e avalia é a gestão, no Admin. Estado: ?pagina= ?item=
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { useParamUrl } from "@carbo/shell";
import { toast } from "sonner";
import { ClipboardCheck, Loader2, MessageCircle, PackageX, ChevronLeft, ChevronRight, AlertTriangle, CheckCircle2, Hand } from "lucide-react";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  useMinhasMonitorias, useMonitoriaDetalhe, useDarCiencia, useContestar, podeContestar,
  type MonitoriaDetalhe, type Contestacao,
} from "@/hooks/useMinhasMonitorias";
import { passoDe, rotuloTipo } from "@/lib/posvendaCasos";

const dataBR = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${a.slice(2)}`; };
const horaBR = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
const cor = (n: number | null) => n == null ? "text-muted-foreground" : n >= 90 ? "text-success" : n >= 70 ? "text-amber-600 dark:text-amber-400" : "text-destructive";
const humano = (s: string | null | undefined) => (s ? s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "");

function Nota({ nota, falha, grande }: { nota: number | null; falha?: boolean; grande?: boolean }) {
  if (nota == null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className={`tabular-nums font-semibold ${grande ? "text-2xl" : ""} ${cor(nota)}`}>
      {nota.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}
      {falha && <AlertTriangle className="inline h-3.5 w-3.5 ml-1 -mt-0.5" aria-label="Falha crítica" />}
    </span>
  );
}

export default function MinhasMonitorias() {
  const [paginaUrl, setPagina] = useParamUrl("pagina", "1");
  const [item, setItem] = useParamUrl("item", "");
  const pagina = Math.max(1, Number(paginaUrl) || 1);
  const q = useMinhasMonitorias(pagina);
  const d = q.data;
  const paginas = d ? Math.max(1, Math.ceil(d.total / d.por_pagina)) : 1;

  return (
    <main className="mx-auto max-w-4xl px-4 sm:px-6 py-6 space-y-5">
      <CarboPageHeader icon={ClipboardCheck} title="Minhas monitorias" />

      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler as monitorias: {erroDe(q.error)}
        </div>
      ) : q.isLoading || !d ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border p-4">
              <div className="text-xs text-muted-foreground">Média das últimas 4 semanas</div>
              <Nota nota={d.media_4_semanas} grande />
            </div>
            <div className="rounded-lg border p-4">
              <div className="text-xs text-muted-foreground">Esperando sua ciência</div>
              <div className={`text-2xl font-semibold tabular-nums ${d.a_dar_ciencia > 0 ? "text-warning-foreground" : ""}`}>{d.a_dar_ciencia}</div>
            </div>
          </div>

          {d.linhas.length === 0 ? (
            <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">Nenhuma monitoria ainda.</div>
          ) : (
            <ul className="divide-y rounded-lg border">
              {d.linhas.map((l) => (
                <li key={l.id}>
                  <button type="button" onClick={() => setItem(l.id)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50">
                    {l.item_tipo === "conversa"
                      ? <MessageCircle className="h-4 w-4 shrink-0 text-muted-foreground" aria-label="Conversa" />
                      : <PackageX className="h-4 w-4 shrink-0 text-muted-foreground" aria-label="Caso de pós-venda" />}
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{l.cliente ?? "Cliente"}</div>
                      <div className="text-xs text-muted-foreground">
                        Semana de {dataBR(l.semana)} · encerrado {horaBR(l.encerrado_em)}
                      </div>
                    </div>
                    <Nota nota={l.nota} falha={l.falha_critica} />
                    {l.contestacao === "aberta"
                      ? <CarboBadge variant="info">Contestada</CarboBadge>
                      : l.ciente_em
                      ? <CarboBadge variant="completed">{l.contestacao === "mantida" ? "Nota mantida" : "Ciente"}</CarboBadge>
                      : <CarboBadge variant="warning">{l.contestacao === "revisada" ? "Nota revista" : "Dar ciência"}</CarboBadge>}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {paginas > 1 && (
            <div className="flex items-center justify-end gap-2 text-sm">
              <Button aria-label="Página anterior" variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(String(pagina - 1))}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="tabular-nums text-muted-foreground">{pagina} de {paginas}</span>
              <Button aria-label="Próxima página" variant="outline" size="sm" disabled={pagina >= paginas} onClick={() => setPagina(String(pagina + 1))}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </>
      )}

      {item && <DialogoMonitoria id={item} onFechar={() => setItem(null)} />}
    </main>
  );
}

function DialogoMonitoria({ id, onFechar }: { id: string; onFechar: () => void }) {
  const q = useMonitoriaDetalhe(id);
  const it = q.data;
  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-5xl max-h-[92vh] overflow-hidden flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-3 border-b">
          <DialogTitle className="flex items-center gap-2">
            {it?.item_tipo === "caso" ? <PackageX className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
            <span>{it?.cliente ?? (it ? "Cliente" : "Carregando…")}</span>
          </DialogTitle>
          {it && (
            <div className="text-xs text-muted-foreground">
              {it.item_tipo === "caso" ? "Caso de pós-venda" : `Conversa${it.numero_rotulo ? ` · ${it.numero_rotulo}` : ""}`}
              {" · "}encerrado {horaBR(it.encerrado_em)}
            </div>
          )}
        </DialogHeader>
        {q.error ? (
          <div className="m-6 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{erroDe(q.error)}</div>
        ) : !it ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] min-h-0 flex-1 overflow-auto lg:overflow-hidden">
            <div className="min-h-0 lg:overflow-auto border-b lg:border-b-0 lg:border-r bg-muted/30 p-4">
              {it.item_tipo === "conversa" ? <Conversa it={it} /> : <Caso it={it} />}
            </div>
            <div className="min-h-0 lg:overflow-auto p-4"><Avaliacao it={it} onFechar={onFechar} /></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const TIPO_MSG: Record<string, string> = {
  image: "Imagem", audio: "Áudio", document: "Documento", video: "Vídeo", sticker: "Figurinha",
  location: "Localização", reaction: "Reação", template: "Mensagem automática", button: "Botão", contacts: "Contato",
};

function Conversa({ it }: { it: MonitoriaDetalhe }) {
  const msgs = it.conteudo?.mensagens ?? [];
  if (msgs.length === 0) return <p className="text-sm text-muted-foreground">Nenhuma mensagem no período desta conversa.</p>;
  return (
    <div className="space-y-2">
      {msgs.map((m) => {
        const nossa = m.direcao === "saida";
        const auto = nossa && !m.enviado_por_nome;
        return (
          <div key={m.wamid} className={`flex ${nossa ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm shadow-sm ${
              auto ? "bg-muted text-muted-foreground" : nossa ? "bg-carbo-green/15" : "bg-background"}`}>
              {m.tipo !== "text" && TIPO_MSG[m.tipo] && <div className="text-xs font-medium text-muted-foreground">[{TIPO_MSG[m.tipo]}]</div>}
              {m.texto && <div className="whitespace-pre-wrap break-words">{m.texto}</div>}
              <div className="mt-1 text-[11px] text-muted-foreground text-right">
                {nossa ? (m.enviado_por_nome ?? "automático") + " · " : ""}{horaBR(m.ocorrido_em)}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const ACAO_CASO: Record<string, string> = {
  abriu: "Abriu o caso", respondeu: "Respondeu", mudou_tipo: "Mudou o tipo", voltou: "Voltou um passo",
  nota: "Anotação", encerrou: "Encerrou", atribuiu: "Trocou o responsável",
};

function Caso({ it }: { it: MonitoriaDetalhe }) {
  const c = it.conteudo?.caso;
  const hist = it.conteudo?.historico ?? [];
  return (
    <div className="space-y-4">
      {c && (
        <div className="rounded-lg border bg-background p-3 text-sm space-y-1">
          <div className="font-medium">{rotuloTipo(c.tipo)}{c.pedido_loja ? ` · ${c.pedido_loja}` : ""}</div>
          <div className="text-muted-foreground">
            Aberto {horaBR(c.aberto_em)}{c.encerrado_em ? ` · encerrado ${horaBR(c.encerrado_em)}` : ""}
            {c.desfecho ? ` · ${humano(c.desfecho)}` : ""}
          </div>
        </div>
      )}
      <ol className="space-y-2">
        {hist.map((h, i) => (
          <li key={i} className="rounded-lg border bg-background p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">{ACAO_CASO[h.acao] ?? humano(h.acao)}</span>
              <span className="text-xs text-muted-foreground">{h.por_nome ?? "Sistema"} · {horaBR(h.em)}</span>
            </div>
            {h.passo && (
              <div className="text-muted-foreground">
                {(h.tipo || c?.tipo) ? (passoDe(h.tipo ?? c!.tipo, h.passo)?.titulo ?? humano(h.passo)) : humano(h.passo)}
                {h.opcao ? ` → ${humano(h.opcao)}` : ""}
              </div>
            )}
            {h.nota && <div className="mt-1 whitespace-pre-wrap">{h.nota}</div>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Avaliacao({ it, onFechar }: { it: MonitoriaDetalhe; onFechar: () => void }) {
  const [resposta, setResposta] = useState("");
  const [contestando, setContestando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const ciencia = useDarCiencia();
  const contestar = useContestar();
  const aberta = (it.contestacoes ?? []).some((c) => !c.respondida_em);
  const pode = podeContestar(it);
  const dar = () => ciencia.mutate({ id: it.id, resposta }, {
    onSuccess: () => { toast.success("Ciência registrada."); onFechar(); },
    onError: (e) => toast.error(erroDe(e)),
  });
  const enviarContestacao = () => contestar.mutate({ id: it.id, motivo: motivo.trim() }, {
    onSuccess: () => { toast.success("Contestação enviada à gestão."); onFechar(); },
    onError: (e) => toast.error(erroDe(e)),
  });
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs text-muted-foreground">Nota</div>
          <Nota nota={it.nota} falha={it.falha_critica} grande />
          {it.falha_critica && <div className="text-xs text-destructive">Falha em critério crítico</div>}
        </div>
        <div className="text-right text-xs text-muted-foreground">
          {it.avaliador_nome}<br />{it.avaliada_em ? horaBR(it.avaliada_em) : ""}
        </div>
      </div>

      <ol className="space-y-2">
        {it.criterios.map((c) => (
          <li key={c.criterio_id} className="flex items-start gap-2 text-sm">
            <span className={`mt-0.5 shrink-0 rounded px-1.5 text-xs font-semibold ${
              c.resposta === "sim" ? "bg-success/10 text-success" : c.resposta === "nao" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"}`}>
              {c.resposta === "sim" ? "Sim" : c.resposta === "nao" ? "Não" : "N/A"}
            </span>
            <div className="min-w-0">
              <div>{c.titulo}{c.critico && <span className="ml-1 text-xs text-destructive">(crítico)</span>}</div>
              {c.obs && <div className="text-xs text-muted-foreground">{c.obs}</div>}
            </div>
          </li>
        ))}
      </ol>

      {it.comentario && (
        <div className="rounded-lg border p-3 text-sm">
          <div className="text-xs font-medium text-muted-foreground">Comentário</div>
          <div className="whitespace-pre-wrap">{it.comentario}</div>
        </div>
      )}

      {(it.contestacoes ?? []).map((c) => <ContestacaoFeita key={c.id} c={c} />)}

      {contestando ? (
        <div className="space-y-2 border-t pt-3">
          <Label htmlFor="monit-contestar">Por que você discorda?</Label>
          <Textarea id="monit-contestar" rows={4} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setContestando(false)}>Cancelar</Button>
            <Button onClick={enviarContestacao} disabled={motivo.trim().length < 5 || contestar.isPending}>Enviar contestação</Button>
          </div>
        </div>
      ) : it.ciente_em ? (
        <div className="space-y-2 border-t pt-3 text-sm">
          {!aberta && (
            <CarboBadge variant="completed" className="gap-1"><CheckCircle2 className="h-3 w-3" />Ciente {horaBR(it.ciente_em)}</CarboBadge>
          )}
          {it.resposta_atendente && <div className="whitespace-pre-wrap text-muted-foreground">{it.resposta_atendente}</div>}
          {pode && (
            <div className="flex justify-end">
              <Button variant="outline" className="gap-1.5" onClick={() => setContestando(true)}>
                <Hand className="h-4 w-4" /><span>Contestar</span>
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2 border-t pt-3">
          <Label htmlFor="monit-resposta">Sua resposta (opcional)</Label>
          <Textarea id="monit-resposta" rows={3} maxLength={2000} value={resposta} onChange={(e) => setResposta(e.target.value)} />
          <div className="flex justify-end gap-2">
            {pode && (
              <Button variant="outline" className="gap-1.5" onClick={() => setContestando(true)}>
                <Hand className="h-4 w-4" /><span>Contestar</span>
              </Button>
            )}
            <Button onClick={dar} disabled={ciencia.isPending}>Dar ciência</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ContestacaoFeita({ c }: { c: Contestacao }) {
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">Sua contestação · {horaBR(c.aberta_em)}</span>
        {!c.respondida_em ? <CarboBadge variant="info">Esperando a gestão</CarboBadge>
          : c.desfecho === "revisada" ? <CarboBadge variant="completed">Nota revista</CarboBadge>
          : <CarboBadge variant="draft">Nota mantida</CarboBadge>}
      </div>
      <div className="whitespace-pre-wrap">{c.motivo}</div>
      {c.respondida_em && (
        <div className="rounded-md bg-muted/50 p-2">
          <div className="text-xs font-medium text-muted-foreground">
            {c.respondida_por_nome ?? "Gestão"} · {horaBR(c.respondida_em)}
            {c.desfecho === "revisada" && c.nota_antes != null && c.nota_depois != null
              ? ` · ${c.nota_antes.toLocaleString("pt-BR")} → ${c.nota_depois.toLocaleString("pt-BR")}` : ""}
          </div>
          {c.resposta && <div className="whitespace-pre-wrap">{c.resposta}</div>}
        </div>
      )}
    </div>
  );
}
