import { useMemo } from "react";
import { AlertTriangle, Clock, Hourglass, Inbox, Loader2, MessageCircleReply, UserCheck, UserX, CheckCheck, Timer, Users, BarChart3 } from "lucide-react";
import { useParamUrl, intervaloDoAtalho } from "@carbo/shell";
import { cn } from "@/lib/utils";
import { CarboCard } from "@/components/ui/carbo-card";
import { lerErroDoPainel, usePainelAtendimento } from "@/hooks/usePainelAtendimento";
import { useProducaoConversas } from "@/hooks/useProducaoConversas";
import { fmtMin } from "@/lib/painelAtendimento";
import type { Conversa } from "@/lib/conversas";

// ─────────────────────────────────────────────────────────────────────────────
// O RESUMO que ocupa o lugar da conversa quando nenhuma está aberta
// (05/12/2026, pedido do dono do processo: "um dash de atendimentos abertos,
// aguardando, resolvidos… pra fazer o cara perceber que ele tá sendo visto nos
// números dele").
//
// ⚠️ Duas fontes, cada uma para a sua pergunta:
//   AGORA        a própria lista da tela (mesma régua das abas e do chip) —
//                os números batem com o que a pessoa vê ao lado.
//   NO PERÍODO   `carbo_atendimento_painel` (o mesmo do Painel do atendimento),
//                filtrado pelo número aberto. A tela não calcula métrica.
//   POR ATENDENTE  `carbo_atendimento_producao` (20261287): o que cada pessoa
//                FEZ no período — a resposta conta no dia em que foi dada. É a
//                conta do Admin → Ao vivo → Produção. ⚠️ Os cartões "No
//                período" são a PROCURA (o que houve com quem escreveu nesses
//                dias): a soma da tabela pode diferir do cartão "Respondidas".
// ─────────────────────────────────────────────────────────────────────────────

type PeriodoResumo = "hoje" | "ontem" | "semana" | "mes";
const PERIODOS: { id: PeriodoResumo; rotulo: string }[] = [
  { id: "hoje", rotulo: "Hoje" },
  { id: "ontem", rotulo: "Ontem" },
  { id: "semana", rotulo: "Esta semana" },
  { id: "mes", rotulo: "Este mês" },
];

/** Datas de Brasília (as do `intervaloDoAtalho`); a semana começa no DOMINGO, como a da célula. */
function intervalo(p: PeriodoResumo): { de: string; ate: string } {
  if (p === "ontem") { const r = intervaloDoAtalho("yesterday"); return { de: r.from, ate: r.to }; }
  if (p === "mes") { const r = intervaloDoAtalho("month"); return { de: r.from, ate: r.to }; }
  const hoje = intervaloDoAtalho("today").from;
  if (p === "hoje") return { de: hoje, ate: hoje };
  const d = new Date(`${hoje}T12:00:00`);
  d.setDate(d.getDate() - d.getDay());
  const dom = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { de: dom, ate: hoje };
}

type Filtro = { aba?: string; status?: string };

export function ResumoConversas({ lista, numeroId, numeroRotulo, meuId, carregandoLista, onFiltrar, className }: {
  lista: Conversa[];
  numeroId: string | null;
  numeroRotulo: string | null;
  meuId: string | null;
  carregandoLista: boolean;
  /** Recorta a lista ao lado (aba ou situação). */
  onFiltrar: (f: Filtro) => void;
  className?: string;
}) {
  const [pUrl, setP] = useParamUrl("resumo", "hoje", { replace: true });
  const periodo: PeriodoResumo = PERIODOS.some((x) => x.id === pUrl) ? (pUrl as PeriodoResumo) : "hoje";
  const { de, ate } = intervalo(periodo);
  const q = usePainelAtendimento(de, ate, numeroId, !!numeroId);
  const qp = useProducaoConversas(de, ate, numeroId);

  const agora = useMemo(() => {
    let esperando = 0, emAtendimento = 0, aguardando = 0, semDono = 0, comigo = 0;
    for (const c of lista) {
      if (c.status === "aberto") esperando++;
      if (c.status === "em_atendimento") emAtendimento++;
      if (c.status === "aguardando") aguardando++;
      if (!c.responsavel && c.status !== null && c.status !== "resolvido") semDono++;
      if (meuId && c.responsavel === meuId && c.status !== null && c.status !== "resolvido") comigo++;
    }
    return { esperando, emAtendimento, aguardando, semDono, comigo };
  }, [lista, meuId]);

  const k = q.data?.kpis?.atual;
  const ativ = q.data?.atividade;
  const taxa = k && k.pedem_encerradas > 0 ? Math.round((k.respondidas / k.pedem_encerradas) * 100) : null;
  const semResposta = k ? k.perdidas + k.fechadas_sem_resposta : null;

  /* Por atendente: todos os que trabalharam no período. ⚠️ Quem está olhando
     aparece SEMPRE, mesmo com zero — é o "você está sendo visto". */
  const atendentes = useMemo(() => {
    // A produção (20261287) quando existe; sem a função, a lista do painel.
    const fonte: Array<{ chave: string; nome: string | null; respondidas: number; resolvidas: number;
      mensagens?: number; tmr_util_mediana: number | null; tmr_mediana: number | null }> =
      qp.data ?? q.data?.atendentes ?? [];
    const base = [...fonte]
      .filter((a) => a.respondidas > 0 || a.resolvidas > 0 || (a.mensagens ?? 0) > 0 || a.chave === meuId)
      .sort((a, b) => b.respondidas - a.respondidas || (b.mensagens ?? 0) - (a.mensagens ?? 0) || b.resolvidas - a.resolvidas);
    return base;
  }, [qp.data, q.data?.atendentes, meuId]);
  const euNaLista = !!meuId && atendentes.some((a) => a.chave === meuId);
  const erro = q.error ? lerErroDoPainel(q.error) : null;

  return (
    <CarboCard className={cn("h-full min-h-0 min-w-0 flex-col overflow-y-auto p-4 sm:p-5", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <BarChart3 className="h-4 w-4 text-carbo-green" />
        <h2 className="text-base font-semibold">Resumo{numeroRotulo ? ` · ${numeroRotulo}` : ""}</h2>
      </div>

      {/* ── Agora ───────────────────────────────────────────────────────── */}
      <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Agora</p>
      <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-2">
        <Bloco icone={Inbox} rotulo="Esperando resposta" valor={agora.esperando} tom="amber" carregando={carregandoLista}
               nota={q.data?.agora?.mais_antiga_min != null && agora.esperando > 0
                 ? `mais antiga há ${fmtMin(q.data.agora.mais_antiga_min)}` : undefined}
               onClick={() => onFiltrar({ aba: "pendentes" })} />
        <Bloco icone={MessageCircleReply} rotulo="Em atendimento" valor={agora.emAtendimento} tom="sky" carregando={carregandoLista}
               onClick={() => onFiltrar({ status: "em_atendimento" })} />
        <Bloco icone={Hourglass} rotulo="Aguardando cliente" valor={agora.aguardando} tom="violet" carregando={carregandoLista}
               onClick={() => onFiltrar({ status: "aguardando" })} />
        <Bloco icone={UserX} rotulo="Sem dono" valor={agora.semDono} tom={agora.semDono > 0 ? "red" : "neutro"} carregando={carregandoLista}
               onClick={() => onFiltrar({ aba: "sem_dono" })} />
        <Bloco icone={UserCheck} rotulo="Comigo" valor={agora.comigo} tom="green" carregando={carregandoLista}
               onClick={() => onFiltrar({ aba: "minhas" })} />
      </div>

      {/* ── No período ──────────────────────────────────────────────────── */}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">No período</p>
        <div className="ml-auto flex flex-wrap gap-1 rounded-lg border border-border bg-muted/30 p-0.5">
          {PERIODOS.map((x) => (
            <button key={x.id} type="button" onClick={() => setP(x.id)}
                    className={cn("rounded-md px-2.5 py-1 text-xs transition-colors",
                      periodo === x.id ? "bg-background font-medium text-foreground shadow-sm"
                                       : "text-muted-foreground hover:text-foreground")}>
              {x.rotulo}
            </button>
          ))}
        </div>
      </div>

      {erro ? (
        <p className="mt-3 flex items-start gap-1.5 rounded-lg border border-red-500/40 bg-red-500/[0.06] p-3 text-xs text-red-500">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
          {erro.tipo === "sem_permissao" ? "Sem acesso aos números do período." : `Não consegui ler os números: ${erro.mensagem}`}
        </p>
      ) : (
        <>
          <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-2">
            <Bloco icone={Inbox} rotulo="Pediram resposta" valor={k?.pedem} carregando={q.isLoading}
                   nota={k ? `${k.clientes} cliente${k.clientes === 1 ? "" : "s"}` : undefined} />
            <Bloco icone={MessageCircleReply} rotulo="Respondidas" valor={k?.respondidas} tom="green" carregando={q.isLoading}
                   nota={taxa != null ? `${taxa}% das que pediram` : undefined} />
            <Bloco icone={Timer} rotulo="Tempo de resposta" texto={k ? fmtMin(k.tmr_util_mediana ?? k.tmr_mediana) : undefined}
                   carregando={q.isLoading} nota="mediana, no horário" />
            <Bloco icone={CheckCheck} rotulo="Resolvidas" valor={ativ?.resolvidas} tom="green" carregando={q.isLoading} />
            <Bloco icone={Clock} rotulo="Sem resposta" valor={semResposta ?? undefined}
                   tom={semResposta ? "red" : "neutro"} carregando={q.isLoading}
                   nota={k && k.aguardando > 0 ? `+${k.aguardando} ainda esperando` : undefined} />
          </div>

          <div className="mt-5 flex items-center gap-2">
            <Users className="h-3.5 w-3.5 text-muted-foreground" />
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Por atendente</p>
          </div>
          <div className="mt-2 overflow-hidden rounded-lg border border-border">
            <div className="grid grid-cols-[minmax(0,1fr)_repeat(4,minmax(0,5rem))] gap-2 border-b border-border bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
              <span>Atendente</span>
              <span className="text-right">Respondidas</span>
              <span className="text-right">Enviadas</span>
              <span className="text-right">Resolvidas</span>
              <span className="text-right">Tempo</span>
            </div>
            {q.isLoading ? (
              <p className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando…
              </p>
            ) : (
              <>
                {atendentes.map((a) => {
                  const eu = a.chave === meuId;
                  return (
                    <div key={a.chave}
                         className={cn("grid grid-cols-[minmax(0,1fr)_repeat(4,minmax(0,5rem))] gap-2 border-b border-border/60 px-3 py-2 text-sm last:border-b-0",
                           eu && "bg-carbo-green/[0.08]")}>
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate">{a.nome ?? "—"}</span>
                        {eu && <span className="shrink-0 rounded-full bg-carbo-green/15 px-1.5 text-[10px] font-medium text-carbo-green">você</span>}
                      </span>
                      <span className="text-right tabular-nums">{a.respondidas}</span>
                      <span className="text-right tabular-nums">{a.mensagens ?? 0}</span>
                      <span className="text-right tabular-nums">{a.resolvidas}</span>
                      <span className="text-right tabular-nums text-muted-foreground">{fmtMin(a.tmr_util_mediana ?? a.tmr_mediana)}</span>
                    </div>
                  );
                })}
                {!euNaLista && meuId && (
                  <div className="grid grid-cols-[minmax(0,1fr)_repeat(4,minmax(0,5rem))] gap-2 bg-carbo-green/[0.08] px-3 py-2 text-sm">
                    <span className="flex items-center gap-1.5">
                      <span className="font-medium text-carbo-green">Você</span>
                    </span>
                    <span className="text-right tabular-nums">0</span>
                    <span className="text-right tabular-nums">0</span>
                    <span className="text-right tabular-nums">0</span>
                    <span className="text-right tabular-nums text-muted-foreground">—</span>
                  </div>
                )}
                {atendentes.length === 0 && !meuId && (
                  <p className="px-3 py-3 text-xs text-muted-foreground">Ninguém respondeu neste período.</p>
                )}
              </>
            )}
          </div>
        </>
      )}
    </CarboCard>
  );
}

const TONS = {
  neutro: "text-foreground",
  amber: "text-amber-500",
  sky: "text-sky-500",
  violet: "text-violet-500",
  red: "text-red-500",
  green: "text-carbo-green",
} as const;

function Bloco({ icone: Icone, rotulo, valor, texto, nota, tom = "neutro", carregando, onClick }: {
  icone: typeof Inbox; rotulo: string; valor?: number; texto?: string; nota?: string;
  tom?: keyof typeof TONS; carregando?: boolean; onClick?: () => void;
}) {
  const conteudo = (
    <>
      <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Icone className="h-3.5 w-3.5" /> {rotulo}
      </span>
      <span className={cn("mt-1 block text-2xl font-semibold tabular-nums leading-none", TONS[tom])}>
        {carregando ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : (texto ?? (valor ?? "—"))}
      </span>
      {nota && <span className="mt-1 block truncate text-[11px] text-muted-foreground">{nota}</span>}
    </>
  );
  const classe = "min-w-0 rounded-xl border border-border bg-background/50 p-3 text-left";
  return onClick
    ? <button type="button" onClick={onClick} className={cn(classe, "transition-colors hover:border-carbo-green/50 hover:bg-muted/30")}>{conteudo}</button>
    : <div className={classe}>{conteudo}</div>;
}
