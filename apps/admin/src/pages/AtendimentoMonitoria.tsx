// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Monitoria (`/atendimento/monitoria`).
// Plano: docs/atendimento-celula/PLANO.md (Etapa 3).
//
// Estado na URL: ?semana=<domingo> ?pessoa= ?status= ?pagina= ?item=<id> ?painel=checklist|pedir|contestacoes
// ⚠️ Contestação (20261240): o atendente discorda; aqui se MANTÉM (com resposta) ou
//    REVISA (salvar a nova avaliação fecha a contestação como revisada).
// ⚠️ "Pedir" (20261229): o gestor monta o sorteio (resolvidas, em atendimento,
//    nota do CSAT) e escolhe de quem; o sorteio semanal automático continua.
// ⚠️ Lista, contagens, médias e a NOTA vêm do banco (20261217). A prévia da nota
//    na avaliação usa lib/monitoriaNota.ts, espelho da regra do banco.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useMemo, useState } from "react";
import { useParamUrl, confirmar, pedirTexto } from "@carbo/shell";
import { toast } from "sonner";
import {
  ClipboardCheck, Shuffle, ListChecks, ChevronLeft, ChevronRight, Loader2, MessageCircle, PackageX,
  ExternalLink, ArrowUp, ArrowDown, Pencil, Plus, AlertTriangle, CheckCircle2, Trash2, Send, Hand,
} from "lucide-react";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { ProfileAvatar } from "@/components/ui/profile-avatar";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  usePainelMonitoria, useItemMonitoria, useCriterios, useSortear, useAvaliar, useDescartar,
  useSalvarCriterio, useOrdenarCriterios, useSalvarConfigMonitoria, usePedirMonitorias,
  useContestacoes, useResponderContestacao, type Contestacao,
  type ItemMonitoria, type CriterioCadastro, type StatusMonitoria, type LinhaMonitoria, type RegraPedido,
  type PainelMonitoria,
} from "@/hooks/useMonitoria";
import { notaDaMonitoria, corDaNota, type RespostaCriterio } from "@/lib/monitoriaNota";

const POR_PAGINA = 50;
const ATENDIMENTO = "https://atendimento.carbohub.com.br";

const ABAS: { valor: StatusMonitoria | "todas"; rotulo: string }[] = [
  { valor: "pendente", rotulo: "A avaliar" },
  { valor: "avaliada", rotulo: "Avaliadas" },
  { valor: "descartada", rotulo: "Descartadas" },
  { valor: "todas", rotulo: "Todas" },
];

const dataBR = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${a.slice(2)}`; };
const diaMes = (iso: string) => { const [, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}`; };
const horaBR = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const somaDias = (iso: string, n: number) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
const humano = (s: string | null | undefined) => (s ? s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "");

function Nota({ nota, falha, grande }: { nota: number | null; falha?: boolean; grande?: boolean }) {
  if (nota == null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className={`tabular-nums font-semibold ${grande ? "text-2xl" : ""} ${corDaNota(nota)}`}>
      {nota.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}
      {falha && <AlertTriangle className="inline h-3.5 w-3.5 ml-1 -mt-0.5" aria-label="Falha crítica" />}
    </span>
  );
}

export default function AtendimentoMonitoria() {
  const [semanaUrl, setSemana] = useParamUrl("semana", "");
  const [pessoa, setPessoa] = useParamUrl("pessoa", "");
  const [status, setStatus] = useParamUrl("status", "pendente");
  const [paginaUrl, setPagina] = useParamUrl("pagina", "1");
  const [item, setItem] = useParamUrl("item", "");
  const [painel, setPainel] = useParamUrl("painel", "");
  const pagina = Math.max(1, Number(paginaUrl) || 1);

  const q = usePainelMonitoria({ semana: semanaUrl, pessoa, status, pagina, porPagina: POR_PAGINA });
  const d = q.data;
  const sortear = useSortear();
  const contest = useContestacoes("abertas", 1);
  const abertas = contest.data?.contagens.abertas ?? 0;
  const paginas = d ? Math.max(1, Math.ceil(d.total / d.por_pagina)) : 1;
  const semanaAtual = d ? d.semana : null;
  const ehEstaSemana = d ? d.semana > somaDias(d.hoje, -7) : true;

  const irSemana = (n: number) => {
    if (!semanaAtual) return;
    setSemana(somaDias(semanaAtual, n));
    setPagina(null);
  };

  const fazerSorteio = async () => {
    if (!d) return;
    const ok = await confirmar({
      titulo: `Sortear a semana de ${diaMes(d.semana)} a ${diaMes(d.semana_fim)}?`,
      mensagem: `Completa até ${d.config.por_semana} atendimentos encerrados por atendente. O que já foi sorteado continua.`,
      confirmar: "Sortear",
    });
    if (!ok) return;
    sortear.mutate({ semana: d.semana }, {
      onSuccess: (r) => r.sorteadas > 0
        ? toast.success(`${r.sorteadas} sorteado${r.sorteadas > 1 ? "s" : ""}.`)
        : toast.info("Nada novo para sortear."),
      onError: (e) => toast.error(erroDe(e)),
    });
  };

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 space-y-5">
      <CarboPageHeader
        icon={ClipboardCheck}
        title="Monitoria"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setPainel("contestacoes")} className="gap-2">
              <Hand className="h-4 w-4" /><span>Contestações</span>
              {abertas > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-[11px] font-semibold text-white tabular-nums">{abertas}</span>}
            </Button>
            <Button variant="outline" onClick={() => setPainel("checklist")} className="gap-2">
              <ListChecks className="h-4 w-4" /><span>Checklist</span>
            </Button>
            <Button variant="outline" onClick={() => setPainel("pedir")} disabled={!d} className="gap-2">
              <Send className="h-4 w-4" /><span>Pedir</span>
            </Button>
            <Button onClick={fazerSorteio} disabled={!d || sortear.isPending} className="gap-2">
              <Shuffle className="h-4 w-4" /><span>Sortear</span>
            </Button>
          </div>
        }
      />

      {/* Semana */}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => irSemana(-7)} aria-label="Semana anterior">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-[10rem] text-center font-medium tabular-nums">
          {d ? `${dataBR(d.semana)} a ${dataBR(d.semana_fim)}` : "…"}
        </div>
        <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => irSemana(7)} disabled={ehEstaSemana} aria-label="Próxima semana">
          <ChevronRight className="h-4 w-4" />
        </Button>
        {d && !ehEstaSemana && (
          <Button variant="ghost" size="sm" onClick={() => { setSemana(null); setPagina(null); }}>Esta semana</Button>
        )}
        {d && (
          <span className="ml-auto text-xs text-muted-foreground">
            {d.config.por_semana} por atendente · {d.config.sorteio_automatico ? "sorteio toda segunda" : "sorteio automático desligado"}
          </span>
        )}
      </div>

      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler a monitoria: {erroDe(q.error)}
        </div>
      ) : q.isLoading || !d ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : (
        <>
          {/* Por atendente */}
          {d.pessoas.length === 0 ? (
            <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
              Nenhum atendente na equipe. Monte a equipe em Atendimento → Equipe.
            </div>
          ) : (
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Atendente</TableHead>
                    <TableHead className="text-right">Avaliadas</TableHead>
                    <TableHead className="text-right">Média</TableHead>
                    <TableHead className="text-right">Ciência</TableHead>
                    <TableHead className="text-right">Ainda dá para sortear</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.pessoas.map((p) => (
                    <TableRow key={p.user_id} data-state={pessoa === p.user_id ? "selected" : undefined}
                      className="cursor-pointer"
                      onClick={() => { setPessoa(pessoa === p.user_id ? null : p.user_id); setPagina(null); }}>
                      <TableCell>
                        <div className="flex items-center gap-3 min-w-0">
                          <ProfileAvatar avatarUrl={p.avatar_url} fullName={p.nome} userId={p.user_id} size={28} />
                          <span className="font-medium truncate">{p.nome}</span>
                          {!p.ativo && <CarboBadge variant="draft">fora da equipe</CarboBadge>}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {p.avaliadas}<span className="text-muted-foreground"> de {p.sorteadas}</span>
                      </TableCell>
                      <TableCell className="text-right"><Nota nota={p.media} /></TableCell>
                      <TableCell className="text-right tabular-nums">
                        {p.avaliadas === 0 ? <span className="text-muted-foreground">—</span>
                          : <>{p.cientes}<span className="text-muted-foreground"> de {p.avaliadas}</span></>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{p.disponiveis}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Abas */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap gap-1 rounded-lg border p-1 w-fit" role="tablist">
              {ABAS.map((a) => (
                <button key={a.valor} role="tab" aria-selected={status === a.valor}
                  onClick={() => { setStatus(a.valor === "pendente" ? null : a.valor); setPagina(null); }}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    status === a.valor ? "bg-carbo-green/10 text-carbo-green" : "text-muted-foreground hover:bg-muted"}`}>
                  <span>{a.rotulo}</span>
                  <span className="tabular-nums opacity-70">{d.contagens[a.valor] ?? 0}</span>
                </button>
              ))}
            </div>
            {pessoa && (
              <CarboBadge variant="info" className="gap-1 cursor-pointer" onClick={() => { setPessoa(null); setPagina(null); }}>
                {d.pessoas.find((p) => p.user_id === pessoa)?.nome ?? "Pessoa"} ✕
              </CarboBadge>
            )}
          </div>

          {d.linhas.length === 0 ? (
            <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
              {d.contagens.todas === 0 ? "Nada sorteado nesta semana." : "Nada aqui."}
            </div>
          ) : (
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Atendente</TableHead>
                    <TableHead>Atendimento</TableHead>
                    <TableHead>Encerrado</TableHead>
                    <TableHead className="text-right">Nota</TableHead>
                    <TableHead>Ciência</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.linhas.map((l) => <LinhaItem key={l.id} l={l} onAbrir={() => setItem(l.id)} />)}
                </TableBody>
              </Table>
            </div>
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

      {item && <DialogoAvaliar id={item} onFechar={() => setItem(null)} />}
      {painel === "checklist" && <DialogoChecklist onFechar={() => setPainel(null)} />}
      {painel === "pedir" && d && <DialogoPedir d={d} onFechar={() => setPainel(null)} />}
      {painel === "contestacoes" && (
        <DialogoContestacoes onFechar={() => setPainel(null)} onAbrir={(id) => { setPainel(null); setItem(id); }} />
      )}
    </main>
  );
}

function LinhaItem({ l, onAbrir }: { l: LinhaMonitoria; onAbrir: () => void }) {
  return (
    <TableRow className="cursor-pointer" onClick={onAbrir}>
      <TableCell className="font-medium">{l.nome}</TableCell>
      <TableCell>
        <div className="flex items-center gap-2 min-w-0">
          {l.item_tipo === "conversa"
            ? <MessageCircle className="h-4 w-4 shrink-0 text-muted-foreground" aria-label="Conversa" />
            : <PackageX className="h-4 w-4 shrink-0 text-muted-foreground" aria-label="Caso de pós-venda" />}
          <span className="truncate">{l.cliente ?? "Cliente"}</span>
          <ChipPedido pedido={l.pedido} />
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{horaBR(l.encerrado_em)}</TableCell>
      <TableCell className="text-right">
        {l.status === "pendente" ? <CarboBadge variant="warning">A avaliar</CarboBadge>
          : l.status === "descartada" ? <CarboBadge variant="draft">Descartada</CarboBadge>
          : <Nota nota={l.nota} falha={l.falha_critica} />}
      </TableCell>
      <TableCell>
        {l.status !== "avaliada" ? null
          : l.contestacao === "aberta" ? <CarboBadge variant="warning" className="gap-1"><Hand className="h-3 w-3" />Contestada</CarboBadge>
          : l.ciente_em ? <CarboBadge variant="completed">Ciente{l.tem_resposta ? " · respondeu" : ""}</CarboBadge>
          : <CarboBadge variant="outline">Aguardando</CarboBadge>}
      </TableCell>
    </TableRow>
  );
}

// ── Avaliar um atendimento ──────────────────────────────────────────────────
function DialogoAvaliar({ id, onFechar }: { id: string; onFechar: () => void }) {
  const q = useItemMonitoria(id);
  const it = q.data;
  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-6xl max-h-[92vh] overflow-hidden flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-3 border-b">
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {it?.item_tipo === "caso" ? <PackageX className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
            <span>{it ? `${it.cliente ?? "Cliente"} · ${it.nome ?? ""}` : "Carregando…"}</span>
          </DialogTitle>
          {it && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span>{it.item_tipo === "caso" ? "Caso de pós-venda" : `Conversa${it.numero_rotulo ? ` · ${it.numero_rotulo}` : ""}`}</span>
              <ChipPedido pedido={it.pedido} />
              <span>{it.pedido === "em_atendimento" ? "até" : "encerrado"} {horaBR(it.encerrado_em)}</span>
              <a className="inline-flex items-center gap-1 text-carbo-blue hover:underline" target="_blank" rel="noreferrer"
                href={it.item_tipo === "caso"
                  ? `${ATENDIMENTO}/pos-venda?pedido=${it.conteudo?.caso?.bling_id ?? ""}`
                  : `${ATENDIMENTO}/conversas?numero=${it.numero_id}&de=${it.wa_id}`}>
                <ExternalLink className="h-3 w-3" />Abrir no Atendimento
              </a>
            </div>
          )}
        </DialogHeader>
        {q.error ? (
          <div className="m-6 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{erroDe(q.error)}</div>
        ) : !it ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] min-h-0 flex-1 overflow-auto lg:overflow-hidden">
            <div className="min-h-0 lg:overflow-auto border-b lg:border-b-0 lg:border-r bg-muted/30 p-4">
              {it.item_tipo === "conversa" ? <ConteudoConversa it={it} /> : <ConteudoCaso it={it} />}
            </div>
            <div className="min-h-0 lg:overflow-auto p-4">
              <FormAvaliacao it={it} onFechar={onFechar} />
            </div>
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

function ConteudoConversa({ it }: { it: ItemMonitoria }) {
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
              {m.tipo !== "text" && TIPO_MSG[m.tipo] && (
                <div className="text-xs font-medium text-muted-foreground">[{TIPO_MSG[m.tipo]}]</div>
              )}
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

function ConteudoCaso({ it }: { it: ItemMonitoria }) {
  const c = it.conteudo?.caso;
  const hist = it.conteudo?.historico ?? [];
  return (
    <div className="space-y-4">
      {c && (
        <div className="rounded-lg border bg-background p-3 text-sm space-y-1">
          <div className="font-medium">{humano(c.tipo)}{c.pedido_loja ? ` · ${c.pedido_loja}` : ""}</div>
          <div className="text-muted-foreground">
            Aberto {horaBR(c.aberto_em)}{c.encerrado_em ? ` · encerrado ${horaBR(c.encerrado_em)}` : ""}
            {c.desfecho ? ` · ${humano(c.desfecho)}` : ""}
            {c.valor != null ? ` · R$ ${Number(c.valor).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : ""}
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
            {(h.passo || h.opcao) && (
              <div className="text-muted-foreground">{[humano(h.passo), humano(h.opcao), h.desfecho ? humano(h.desfecho) : null].filter(Boolean).join(" → ")}</div>
            )}
            {h.campos && Object.keys(h.campos).length > 0 && (
              <div className="mt-1 text-xs text-muted-foreground">
                {Object.entries(h.campos).map(([k, v]) => <div key={k}><span className="font-medium">{humano(k)}:</span> {String(v)}</div>)}
              </div>
            )}
            {h.nota && <div className="mt-1 whitespace-pre-wrap">{h.nota}</div>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function FormAvaliacao({ it, onFechar }: { it: ItemMonitoria; onFechar: () => void }) {
  const [resp, setResp] = useState<Record<string, RespostaCriterio | undefined>>(() =>
    Object.fromEntries(it.criterios.map((c) => [c.criterio_id, c.resposta])));
  const [obs, setObs] = useState<Record<string, string>>(() =>
    Object.fromEntries(it.criterios.map((c) => [c.criterio_id, c.obs ?? ""])));
  const [comentario, setComentario] = useState(it.comentario ?? "");
  const avaliar = useAvaliar();
  const descartar = useDescartar();
  const responder = useResponderContestacao();
  const contestacoes = it.contestacoes ?? [];
  const aberta = contestacoes.find((c) => !c.respondida_em) ?? null;
  const [respostaContest, setRespostaContest] = useState("");

  const previa = useMemo(() => notaDaMonitoria(it.criterios.map((c) => ({ ...c, resposta: resp[c.criterio_id] }))), [it.criterios, resp]);
  const faltam = it.criterios.filter((c) => !resp[c.criterio_id]).length;

  if (it.status === "descartada") {
    return (
      <div className="space-y-2 text-sm">
        <CarboBadge variant="draft">Descartada</CarboBadge>
        <p className="text-muted-foreground">{it.descarte_motivo}</p>
        <p className="text-xs text-muted-foreground">{it.avaliador_nome}</p>
      </div>
    );
  }

  const salvar = () => {
    avaliar.mutate({
      id: it.id, comentario,
      respostas: it.criterios.map((c) => ({ criterio_id: c.criterio_id, resposta: resp[c.criterio_id]!, obs: obs[c.criterio_id] || null })),
    }, {
      onSuccess: (r) => {
        if (!aberta) { toast.success(`Avaliado: ${r.nota.toLocaleString("pt-BR")}.`); onFechar(); return; }
        // Revisou durante a contestação: fecha como revisada.
        responder.mutate({ id: it.id, desfecho: "revisada", resposta: respostaContest }, {
          onSuccess: () => { toast.success(`Nota revista: ${r.nota.toLocaleString("pt-BR")}.`); onFechar(); },
          onError: (e) => toast.error(`Avaliação salva, mas a contestação não fechou: ${erroDe(e)}`),
        });
      },
      onError: (e) => toast.error(erroDe(e)),
    });
  };
  const manter = () => responder.mutate({ id: it.id, desfecho: "mantida", resposta: respostaContest }, {
    onSuccess: () => { toast.success("Nota mantida. O atendente foi avisado."); onFechar(); },
    onError: (e) => toast.error(erroDe(e)),
  });
  const fazerDescarte = async () => {
    const motivo = await pedirTexto({ titulo: "Descartar este atendimento?", rotulo: "Motivo", confirmar: "Descartar", obrigatorio: true });
    if (!motivo) return;
    descartar.mutate({ id: it.id, motivo }, {
      onSuccess: (r) => { toast.success(r.nova > 0 ? "Descartado. Outro foi sorteado no lugar." : "Descartado."); onFechar(); },
      onError: (e) => toast.error(erroDe(e)),
    });
  };

  return (
    <div className="space-y-4">
      {it.status === "avaliada" && (
        <div className="rounded-lg border p-3 text-sm space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Avaliado por {it.avaliador_nome} · {it.avaliada_em ? horaBR(it.avaliada_em) : ""}</span>
            {it.ciente_em
              ? <CarboBadge variant="completed" className="gap-1"><CheckCircle2 className="h-3 w-3" />Ciente {horaBR(it.ciente_em)}</CarboBadge>
              : <CarboBadge variant="outline">Aguardando ciência</CarboBadge>}
          </div>
          {it.resposta_atendente && (
            <div className="rounded-md bg-muted/50 p-2">
              <div className="text-xs font-medium text-muted-foreground">{it.nome} respondeu</div>
              <div className="whitespace-pre-wrap">{it.resposta_atendente}</div>
            </div>
          )}
        </div>
      )}

      {contestacoes.filter((c) => c.respondida_em).map((c) => <ContestacaoRespondida key={c.id} c={c} nome={it.nome} />)}

      {aberta && (
        <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium"><Hand className="h-4 w-4 text-amber-600" />{it.nome} contestou</span>
            <span className="text-xs text-muted-foreground">{horaBR(aberta.aberta_em)}</span>
          </div>
          <div className="whitespace-pre-wrap">{aberta.motivo}</div>
          <Label htmlFor="monit-resposta-contest" className="text-xs">Resposta</Label>
          <Textarea id="monit-resposta-contest" rows={3} maxLength={2000} value={respostaContest}
            onChange={(e) => setRespostaContest(e.target.value)} />
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={manter}
              disabled={respostaContest.trim().length < 2 || responder.isPending}>Manter a nota</Button>
          </div>
        </div>
      )}

      {it.criterios.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum critério ativo no checklist.</p>
      ) : (
        <ol className="space-y-3">
          {it.criterios.map((c, i) => (
            <li key={c.criterio_id} className="space-y-1.5">
              <div className="flex items-start gap-2">
                <span className="text-xs text-muted-foreground tabular-nums mt-0.5">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">
                    {c.titulo}
                    {c.critico && <CarboBadge variant="destructive" className="ml-2 align-middle">crítico</CarboBadge>}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">peso {c.peso}</span>
                  </div>
                  {c.descricao && <div className="text-xs text-muted-foreground">{c.descricao}</div>}
                </div>
              </div>
              <div className="ml-5 flex gap-1" role="radiogroup" aria-label={c.titulo}>
                {(["sim", "nao", "na"] as RespostaCriterio[]).map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={resp[c.criterio_id] === v}
                    onClick={() => setResp((r) => ({ ...r, [c.criterio_id]: v }))}
                    className={`rounded-md border px-3 py-1 text-xs font-medium transition-colors ${
                      resp[c.criterio_id] === v
                        ? v === "sim" ? "border-success bg-success/10 text-success"
                          : v === "nao" ? "border-destructive bg-destructive/10 text-destructive"
                          : "border-foreground/30 bg-muted text-foreground"
                        : "text-muted-foreground hover:bg-muted"}`}>
                    {v === "sim" ? "Sim" : v === "nao" ? "Não" : "Não se aplica"}
                  </button>
                ))}
              </div>
              {resp[c.criterio_id] === "nao" && (
                <Input className="ml-5 w-[calc(100%-1.25rem)] h-8 text-sm" placeholder="O que faltou"
                  value={obs[c.criterio_id] ?? ""} onChange={(e) => setObs((o) => ({ ...o, [c.criterio_id]: e.target.value }))} />
              )}
            </li>
          ))}
        </ol>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="monit-comentario">Comentário para o atendente</Label>
        <Textarea id="monit-comentario" rows={3} value={comentario} onChange={(e) => setComentario(e.target.value)} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <div className="text-sm">
          Nota <Nota nota={previa.nota} falha={previa.falhaCritica} grande />
          {previa.falhaCritica && <div className="text-xs text-destructive">Falha em critério crítico</div>}
        </div>
        <div className="flex gap-2">
          {it.status === "pendente" && (
            <Button variant="ghost" onClick={fazerDescarte} disabled={descartar.isPending}>Descartar</Button>
          )}
          <Button onClick={salvar} disabled={faltam > 0 || previa.nota == null || avaliar.isPending || responder.isPending}>
            {faltam > 0 ? `Faltam ${faltam}` : aberta ? "Revisar a nota" : it.status === "avaliada" ? "Salvar nova avaliação" : "Salvar avaliação"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Checklist e configuração ────────────────────────────────────────────────
function DialogoChecklist({ onFechar }: { onFechar: () => void }) {
  const q = useCriterios(true);
  const ordenar = useOrdenarCriterios();
  const salvarConfig = useSalvarConfigMonitoria();
  const [editando, setEditando] = useState<CriterioCadastro | "novo" | null>(null);
  const [porSemana, setPorSemana] = useState("");
  const [automatico, setAutomatico] = useState(true);
  useEffect(() => {
    if (q.data) { setPorSemana(String(q.data.config.por_semana)); setAutomatico(q.data.config.sorteio_automatico); }
  }, [q.data]);

  const ativos = (q.data?.criterios ?? []).filter((c) => c.ativo);
  const inativos = (q.data?.criterios ?? []).filter((c) => !c.ativo);
  const mover = (i: number, dir: -1 | 1) => {
    const ids = ativos.map((c) => c.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    ordenar.mutate({ ids: [...ids, ...inativos.map((c) => c.id)] }, { onError: (e) => toast.error(erroDe(e)) });
  };
  const mudouConfig = q.data && (Number(porSemana) !== q.data.config.por_semana || automatico !== q.data.config.sorteio_automatico);
  const n = Number(porSemana);

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-auto">
        <DialogHeader><DialogTitle>Checklist da monitoria</DialogTitle></DialogHeader>
        {q.error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{erroDe(q.error)}</div>
        ) : !q.data ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end gap-4 rounded-lg border p-3">
              <div className="space-y-1.5">
                <Label htmlFor="monit-por-semana">Por atendente, por semana</Label>
                <Input id="monit-por-semana" type="number" min={1} max={50} className="w-24"
                  value={porSemana} onChange={(e) => setPorSemana(e.target.value)} />
              </div>
              <label className="flex items-center gap-2 text-sm pb-2">
                <Switch checked={automatico} onCheckedChange={setAutomatico} />
                <span>Sortear toda segunda</span>
              </label>
              {mudouConfig && (
                <Button size="sm" className="mb-1" disabled={!(n >= 1 && n <= 50) || salvarConfig.isPending}
                  onClick={() => salvarConfig.mutate({ porSemana: n, automatico }, {
                    onSuccess: () => toast.success("Salvo."), onError: (e) => toast.error(erroDe(e)) })}>
                  Salvar
                </Button>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Critérios</h3>
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setEditando("novo")}>
                  <Plus className="h-3.5 w-3.5" /><span>Novo critério</span>
                </Button>
              </div>
              <ul className="divide-y rounded-lg border">
                {ativos.map((c, i) => (
                  <li key={c.id} className="flex items-center gap-2 px-3 py-2">
                    <div className="flex flex-col">
                      <button className="text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i === 0 || ordenar.isPending}
                        onClick={() => mover(i, -1)} aria-label="Subir"><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button className="text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i === ativos.length - 1 || ordenar.isPending}
                        onClick={() => mover(i, 1)} aria-label="Descer"><ArrowDown className="h-3.5 w-3.5" /></button>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">
                        {c.titulo}
                        {c.critico && <CarboBadge variant="destructive" className="ml-2 align-middle">crítico</CarboBadge>}
                      </div>
                      {c.descricao && <div className="text-xs text-muted-foreground line-clamp-1">{c.descricao}</div>}
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">peso {c.peso}</span>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditando(c)} aria-label="Editar">
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
              {inativos.length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-medium text-muted-foreground">Desativados</div>
                  <ul className="divide-y rounded-lg border">
                    {inativos.map((c) => (
                      <li key={c.id} className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
                        <span className="min-w-0 flex-1 truncate">{c.titulo}</span>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditando(c)} aria-label="Editar">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
        {editando && <DialogoCriterio criterio={editando === "novo" ? null : editando} onFechar={() => setEditando(null)} />}
      </DialogContent>
    </Dialog>
  );
}

function DialogoCriterio({ criterio, onFechar }: { criterio: CriterioCadastro | null; onFechar: () => void }) {
  const [titulo, setTitulo] = useState(criterio?.titulo ?? "");
  const [descricao, setDescricao] = useState(criterio?.descricao ?? "");
  const [peso, setPeso] = useState(String(criterio?.peso ?? 1));
  const [critico, setCritico] = useState(criterio?.critico ?? false);
  const [ativo, setAtivo] = useState(criterio?.ativo ?? true);
  const salvar = useSalvarCriterio();
  const p = Number(peso);
  const valido = titulo.trim().length >= 2 && p >= 1 && p <= 10;

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{criterio ? "Editar critério" : "Novo critério"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="crit-titulo">Critério</Label>
            <Input id="crit-titulo" value={titulo} maxLength={120} onChange={(e) => setTitulo(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="crit-desc">O que observar</Label>
            <Textarea id="crit-desc" rows={3} maxLength={1000} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="crit-peso">Peso (1 a 10)</Label>
              <Input id="crit-peso" type="number" min={1} max={10} className="w-24" value={peso} onChange={(e) => setPeso(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm pb-2">
              <Switch checked={critico} onCheckedChange={setCritico} /><span>Crítico (“Não” zera a nota)</span>
            </label>
          </div>
          {criterio && (
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={ativo} onCheckedChange={setAtivo} /><span>Ativo</span>
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onFechar}>Cancelar</Button>
          <Button disabled={!valido || salvar.isPending}
            onClick={() => salvar.mutate({ id: criterio?.id ?? null, titulo: titulo.trim(), descricao, peso: p, critico, ativo }, {
              onSuccess: () => { toast.success("Critério salvo."); onFechar(); },
              onError: (e) => toast.error(erroDe(e)),
            })}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Como a monitoria entrou (20261229) ───────────────────────────────────────
function ChipPedido({ pedido }: { pedido?: string | null }) {
  if (!pedido || pedido === "resolvida") return null;
  if (pedido === "em_atendimento") return <CarboBadge variant="info" size="sm">Em atendimento</CarboBadge>;
  const m = pedido.match(/^csat:(\d)$/);
  if (m) return <CarboBadge variant="warning" size="sm">CSAT {m[1]}</CarboBadge>;
  return null;
}

// ── Pedir monitorias: o gestor monta o sorteio ──────────────────────────────
const TIPOS_PEDIDO: { valor: string; rotulo: string }[] = [
  { valor: "resolvidas", rotulo: "Resolvidas na semana" },
  { valor: "em_atendimento", rotulo: "Em atendimento agora" },
  { valor: "csat:1", rotulo: "Nota 1 no CSAT" },
  { valor: "csat:2", rotulo: "Nota 2 no CSAT" },
  { valor: "csat:3", rotulo: "Nota 3 no CSAT" },
  { valor: "csat:4", rotulo: "Nota 4 no CSAT" },
  { valor: "csat:5", rotulo: "Nota 5 no CSAT" },
];

function DialogoPedir({ d, onFechar }: { d: PainelMonitoria; onFechar: () => void }) {
  const pedir = usePedirMonitorias();
  const ativos = d.pessoas.filter((p) => p.ativo);
  const [linhas, setLinhas] = useState<{ tipo: string; qtd: string }[]>([{ tipo: "resolvidas", qtd: "5" }]);
  const [quem, setQuem] = useState<string[]>([]);
  const inteiro = (s: string) => (/^\d{1,2}$/.test(s.trim()) ? Number(s) : NaN);
  const erro = linhas.some((l) => !(inteiro(l.qtd) >= 1 && inteiro(l.qtd) <= 50)) ? "A quantidade vai de 1 a 50." : null;
  const alternar = (id: string) => setQuem((q) => (q.includes(id) ? q.filter((x) => x !== id) : [...q, id]));

  const enviar = () => {
    if (erro) return;
    const regras: RegraPedido[] = linhas.map((l) => {
      const [tipo, nota] = l.tipo.split(":");
      return { tipo: tipo as RegraPedido["tipo"], ...(nota ? { nota: Number(nota) } : {}), quantidade: inteiro(l.qtd) };
    });
    pedir.mutate({ semana: d.semana, regras, atendentes: quem }, {
      onSuccess: (r) => {
        const faltou = r.detalhe.filter((x) => x.sorteadas < x.pedidas).length;
        if (r.sorteadas > 0) toast.success(`${r.sorteadas} monitoria${r.sorteadas > 1 ? "s" : ""} na fila${faltou ? " · nem todos tinham o suficiente" : ""}.`);
        else toast.info("Nada encontrado para esse pedido.");
        onFechar();
      },
      onError: (e) => toast.error(erroDe(e)),
    });
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Pedir monitorias</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label className="text-xs">O que, e quantas por atendente</Label>
            {linhas.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <select aria-label="Tipo" value={l.tipo}
                  onChange={(e) => setLinhas((x) => x.map((y, j) => (j === i ? { ...y, tipo: e.target.value } : y)))}
                  className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm">
                  {TIPOS_PEDIDO.map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
                </select>
                <Input aria-label="Quantidade" type="number" inputMode="numeric" min={1} max={50} value={l.qtd}
                  onChange={(e) => setLinhas((x) => x.map((y, j) => (j === i ? { ...y, qtd: e.target.value } : y)))}
                  className="h-9 w-20 tabular-nums" />
                <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Tirar linha" disabled={linhas.length === 1}
                  onClick={() => setLinhas((x) => x.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button variant="outline" size="sm" className="gap-1.5" disabled={linhas.length >= 12}
              onClick={() => setLinhas((x) => [...x, { tipo: "csat:1", qtd: "2" }])}>
              <Plus className="h-3.5 w-3.5" /><span>Adicionar linha</span>
            </Button>
          </div>
          <div className="space-y-2">
            <Label className="text-xs">De quem</Label>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={quem.length === 0} onClick={() => setQuem([])}
                className={`rounded-full border px-3 py-1 text-sm ${quem.length === 0 ? "bg-foreground text-background" : "hover:bg-muted"}`}>
                Toda a equipe
              </button>
              {ativos.map((p) => (
                <button key={p.user_id} type="button" aria-pressed={quem.includes(p.user_id)} onClick={() => alternar(p.user_id)}
                  className={`rounded-full border px-3 py-1 text-sm ${quem.includes(p.user_id) ? "bg-foreground text-background" : "hover:bg-muted"}`}>
                  {p.nome}
                </button>
              ))}
            </div>
          </div>
          {erro && <p className="text-sm text-red-600 dark:text-red-400">{erro}</p>}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={enviar} disabled={!!erro || pedir.isPending} className="gap-2">
            {pedir.isPending && <Loader2 className="h-4 w-4 animate-spin" />}<span>Pedir</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Contestações (20261240) ─────────────────────────────────────────────────
function ContestacaoRespondida({ c, nome }: { c: Contestacao; nome: string | null }) {
  return (
    <div className="space-y-1.5 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{nome ?? "Atendente"} contestou · {horaBR(c.aberta_em)}</span>
        {c.desfecho === "revisada" ? <CarboBadge variant="completed">Nota revista</CarboBadge> : <CarboBadge variant="draft">Nota mantida</CarboBadge>}
      </div>
      <div className="whitespace-pre-wrap">{c.motivo}</div>
      <div className="rounded-md bg-muted/50 p-2">
        <div className="text-xs font-medium text-muted-foreground">
          {c.respondida_por_nome ?? "Gestão"}{c.respondida_em ? ` · ${horaBR(c.respondida_em)}` : ""}
          {c.desfecho === "revisada" && c.nota_antes != null && c.nota_depois != null
            ? ` · ${c.nota_antes.toLocaleString("pt-BR")} → ${c.nota_depois.toLocaleString("pt-BR")}` : ""}
        </div>
        {c.resposta && <div className="whitespace-pre-wrap">{c.resposta}</div>}
      </div>
    </div>
  );
}

const ABAS_CONTEST = [
  { valor: "abertas", rotulo: "Abertas" },
  { valor: "respondidas", rotulo: "Respondidas" },
  { valor: "todas", rotulo: "Todas" },
] as const;

function DialogoContestacoes({ onFechar, onAbrir }: { onFechar: () => void; onAbrir: (monitoriaId: string) => void }) {
  const [aba, setAba] = useState<(typeof ABAS_CONTEST)[number]["valor"]>("abertas");
  const [pagina, setPagina] = useState(1);
  const q = useContestacoes(aba, pagina);
  const d = q.data;
  const paginas = d ? Math.max(1, Math.ceil(d.total / d.por_pagina)) : 1;
  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-auto">
        <DialogHeader><DialogTitle>Contestações</DialogTitle></DialogHeader>
        <div className="flex flex-wrap gap-1 rounded-lg border p-1 w-fit" role="tablist">
          {ABAS_CONTEST.map((a) => (
            <button key={a.valor} role="tab" aria-selected={aba === a.valor} onClick={() => { setAba(a.valor); setPagina(1); }}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                aba === a.valor ? "bg-carbo-green/10 text-carbo-green" : "text-muted-foreground hover:bg-muted"}`}>
              <span>{a.rotulo}</span>
              <span className="tabular-nums opacity-70">{d?.contagens[a.valor] ?? 0}</span>
            </button>
          ))}
        </div>
        {q.error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{erroDe(q.error)}</div>
        ) : !d ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : d.linhas.length === 0 ? (
          <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">Nenhuma contestação.</div>
        ) : (
          <ul className="divide-y rounded-lg border">
            {d.linhas.map((l) => (
              <li key={l.id}>
                <button type="button" onClick={() => onAbrir(l.monitoria_id)}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/50">
                  {l.item_tipo === "conversa"
                    ? <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="Conversa" />
                    : <PackageX className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="Caso de pós-venda" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium">{l.nome}</span>
                      <span className="truncate text-sm text-muted-foreground">{l.cliente ?? "Cliente"}</span>
                    </div>
                    <div className="line-clamp-2 text-sm">{l.motivo}</div>
                    <div className="text-xs text-muted-foreground">
                      {horaBR(l.aberta_em)}{l.respondida_em ? ` · ${l.respondida_por_nome ?? "Gestão"}` : ""}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Nota nota={l.nota_atual} falha={l.falha_critica} />
                    {!l.respondida_em ? <CarboBadge variant="warning">Aberta</CarboBadge>
                      : l.desfecho === "revisada" ? <CarboBadge variant="completed">Revista</CarboBadge>
                      : <CarboBadge variant="draft">Mantida</CarboBadge>}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
        {paginas > 1 && (
          <div className="flex items-center justify-end gap-2 text-sm">
            <Button aria-label="Página anterior" variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}><ChevronLeft className="h-4 w-4" /></Button>
            <span className="tabular-nums text-muted-foreground">{pagina} de {paginas}</span>
            <Button aria-label="Próxima página" variant="outline" size="sm" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
