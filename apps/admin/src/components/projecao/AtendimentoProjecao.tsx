import { useEffect, useMemo, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Clock, Minus } from "lucide-react";
import { ErroDeLeitura, numero } from "@carbo/shell";
import { ProfileAvatar } from "@/components/ui/profile-avatar";
import { useProjecaoAtendimento } from "@/hooks/useProjecaoAtendimento";
import { csatPct, respostaPct, type CsatKpis } from "@/hooks/useCsat";
import type { AtendenteAoVivo } from "@/hooks/useAoVivo";
import { fmtMinutos } from "@/lib/producaoAtendimento";
import {
  CANAIS_ATD, csatDeAntes, esperaCurta, esperandoPorCanal, fraseDeEstado, horasDoDia, maisProcurados, pctNoPrazo,
  prazosDoMarketplace, reclamacoesComVariacao, rotuloDoDiaAntes, rotuloDoPrazo, saldoDoDia, situacaoDaMeta,
  type EstadoDaFila, type SituacaoDaMeta,
} from "@/lib/projecaoAtendimento";

// Atendimento para a TV. Quem olha por alguns segundos tem de saber: tem cliente
// esperando além do combinado? o dia está ganhando ou perdendo da fila? do que
// os clientes estão reclamando?
// ⚠️ Só leitura, e nada por PESSOA: da equipe aparece só a situação de cada um.
//    Nenhum nome de cliente, nunca o texto da mensagem.

const ALT_REC = 50;   // uma linha de reclamação (42 em tela baixa)
const VAO = 6;
const MAX_FOTOS = 6;  // acima disso a equipe vira contagem por situação
const COR_CHEGARAM = "#94a3b8";
const COR_RESPONDIDAS = "#34d399";

const SITUACAO: Record<AtendenteAoVivo["situacao"], { rotulo: string; varios: string; cor: string; ordem: number }> = {
  disponivel: { rotulo: "Disponível", varios: "disponíveis", cor: "bg-emerald-400", ordem: 0 },
  pausado: { rotulo: "Em pausa", varios: "em pausa", cor: "bg-amber-400", ordem: 1 },
  fora_horario: { rotulo: "Fora do horário", varios: "fora do horário", cor: "bg-slate-500", ordem: 2 },
  ausente: { rotulo: "Ausente", varios: "ausentes", cor: "bg-slate-500", ordem: 3 },
};
const TOM: Record<EstadoDaFila, { caixa: string; texto: string }> = {
  vazia: { caixa: "border-emerald-400/30 bg-emerald-400/10", texto: "text-emerald-400" },
  em_dia: { caixa: "border-emerald-400/30 bg-emerald-400/10", texto: "text-emerald-400" },
  atrasada: { caixa: "border-amber-400/40 bg-amber-400/10", texto: "text-amber-400" },
  risco: { caixa: "border-red-400/40 bg-red-400/10", texto: "text-red-400" },
};
const COR_DA_FILA: Record<EstadoDaFila, string> = { vazia: "text-emerald-400", em_dia: "text-foreground", atrasada: "text-amber-400", risco: "text-red-400" };
const COR_DA_META: Record<SituacaoDaMeta, string> = { ok: "text-emerald-400", perto: "text-amber-400", abaixo: "text-red-400" };

// letras para ler de longe: o rótulo nunca abaixo de 14 px, 16 px na TV
const ROT = "text-sm text-muted-foreground min-[1500px]:text-base";
const CAIXA = "rounded-xl border border-border bg-card p-4 lg:p-5";

function useAltura<T extends HTMLElement>(dep?: unknown) {
  const ref = useRef<T>(null);
  const [altura, setAltura] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setAltura(el.clientHeight);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [dep]);
  return [ref, altura] as const;
}

function useMedia(consulta: string) {
  const [vale, setVale] = useState(() => typeof window !== "undefined" && window.matchMedia(consulta).matches);
  useEffect(() => {
    const mq = window.matchMedia(consulta);
    const ouvir = () => setVale(mq.matches);
    ouvir();
    mq.addEventListener("change", ouvir);
    return () => mq.removeEventListener("change", ouvir);
  }, [consulta]);
  return vale;
}

/** "há 3 h" na hora; de dois dias em diante, só os dias ("26 dias"). */
function haQuanto(iso: string | null | undefined, agora: number): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "—";
  const dias = Math.floor((agora - t) / 86400_000);
  return dias >= 2 ? `${dias} dias` : esperaCurta(iso, agora);
}

const Titulo = ({ children, lado }: { children: React.ReactNode; lado?: React.ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3">
    <p className="truncate text-sm font-semibold uppercase tracking-wider text-muted-foreground">{children}</p>
    {lado != null && <p className="shrink-0 text-sm tabular-nums text-muted-foreground min-[1500px]:text-base">{lado}</p>}
  </div>
);

/** Um número do bloco "agora": valor, o que é, e uma linha de apoio. */
function Tile({ valor, rotulo, cor = "text-foreground" }: { valor: string; rotulo: string; cor?: string }) {
  return (
    <div className="min-w-0">
      <p className={`truncate text-2xl font-bold tabular-nums min-[1500px]:text-3xl ${cor}`}>{valor}</p>
      <p className={`truncate ${ROT}`}>{rotulo}</p>
    </div>
  );
}

/** Um número do dia: grande, com o que é embaixo e a referência (ontem ou a meta). */
function Numero({ valor, rotulo, apoio, cor = "text-foreground" }: { valor: string; rotulo: string; apoio?: string | null; cor?: string }) {
  return (
    <div className="min-w-0 text-center" data-atd-numero>
      <p className={`text-4xl font-bold leading-none tabular-nums min-[1500px]:text-6xl ${cor}`}>{valor}</p>
      <p className={`mt-1.5 leading-tight ${ROT}`}>{rotulo}</p>
      <p className="mt-0.5 text-sm leading-tight tabular-nums text-muted-foreground/80">{apoio ?? ""}</p>
    </div>
  );
}

/** Um número do pós-venda: o tamanho cede em tela baixa. */
function Caso({ valor, rotulo, apoio, cor = "text-foreground", alta }: { valor: string; rotulo: string; apoio?: string | null; cor?: string; alta: boolean }) {
  return (
    <div className="min-w-0 text-center">
      <p className={`font-bold leading-none tabular-nums ${alta ? "text-4xl min-[1500px]:text-5xl" : "text-3xl"} ${cor}`}>{valor}</p>
      <p className={`leading-tight ${alta ? `mt-1.5 ${ROT}` : "mt-1 text-sm text-muted-foreground"}`}>{rotulo}</p>
      {(alta || apoio) && <p className="mt-0.5 truncate text-sm text-muted-foreground/80">{apoio ?? "\u00a0"}</p>}
    </div>
  );
}

function Notas({ dist }: { dist: { nota: number; n: number }[] }) {
  const maior = Math.max(1, ...dist.map((d) => d.n));
  return (
    <div className="mt-3 space-y-1.5">
      {[5, 4, 3, 2, 1].map((nota) => {
        const n = dist.find((d) => d.nota === nota)?.n ?? 0;
        const cor = nota >= 4 ? "bg-emerald-400" : nota === 3 ? "bg-slate-400" : "bg-red-400";
        return (
          <div key={nota} className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="w-3 text-right tabular-nums">{nota}</span>
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
              <div className={`h-full rounded-full ${cor}`} style={{ width: `${(n / maior) * 100}%` }} />
            </div>
            <span className="w-8 text-right tabular-nums text-foreground">{n}</span>
          </div>
        );
      })}
    </div>
  );
}

/** A variação contra o período anterior. Reclamação que sobe é ruim: vermelho. */
function Variacao({ agora, antes }: { agora: number; antes: number | null }) {
  if (antes == null) return null;
  const d = agora - antes;
  if (d === 0) return <span className="flex w-14 items-center justify-end gap-0.5 text-sm tabular-nums text-muted-foreground"><Minus className="h-3.5 w-3.5" aria-hidden />0</span>;
  const sobe = d > 0;
  const Seta = sobe ? ArrowUp : ArrowDown;
  return (
    <span className={`flex w-14 items-center justify-end gap-0.5 text-sm font-semibold tabular-nums ${sobe ? "text-red-400" : "text-emerald-400"}`}
          aria-label={`${sobe ? "subiu" : "caiu"} ${Math.abs(d)} contra os 7 dias anteriores`}>
      <Seta className="h-3.5 w-3.5" aria-hidden />{numero(Math.abs(d))}
    </span>
  );
}

export function AtendimentoProjecao({ ativa }: { ativa: boolean }) {
  const { aoVivo, dia, posvenda, posvendaAntes, csat, motivos } = useProjecaoAtendimento(ativa);

  const [agora, setAgora] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => { if (ativa) setAgora(Date.now()); }, [ativa, aoVivo.dataUpdatedAt]);

  // ── agora ──
  const d = aoVivo.data;
  const r = d?.resumo;
  const prazo = d?.config.espera_min ?? 0;
  const frase = r ? fraseDeEstado(r, prazo) : null;
  const estado: EstadoDaFila = frase?.estado ?? "em_dia";
  const porCanal = useMemo(() => esperandoPorCanal(d?.fila ?? [], d?.fila_total ?? 0), [d?.fila, d?.fila_total]);
  const filaInteira = (d?.fila.length ?? 0) >= (d?.fila_total ?? 0);
  const mkt = useMemo(() => prazosDoMarketplace(d?.fila ?? [], agora), [d?.fila, agora]);

  const equipe = useMemo(() => [...(d?.atendentes ?? [])].sort((a, b) =>
    (SITUACAO[a.situacao]?.ordem ?? 9) - (SITUACAO[b.situacao]?.ordem ?? 9) || (a.nome ?? "").localeCompare(b.nome ?? "")), [d?.atendentes]);
  const emAtendimento = equipe.reduce((s, a) => s + a.em_atendimento, 0);
  const disponiveis = equipe.filter((a) => a.situacao === "disponivel").length;
  const porSituacao = useMemo(() => (Object.keys(SITUACAO) as AtendenteAoVivo["situacao"][])
    .map((k) => ({ k, n: equipe.filter((a) => a.situacao === k).length })).filter((x) => x.n > 0), [equipe]);

  // ── o dia ──
  const dd = dia.data;
  const h = dd?.hoje ?? null;
  const a = dd?.antes ?? null;
  const erroDoDia = dia.error ?? (dd?.erros?.dia ? new Error(dd.erros.dia) : null);
  const diaAntes = dd ? rotuloDoDiaAntes(dd.dia, dd.antes_dia) : "ontem";
  const noPrazo = pctNoPrazo(h?.dentro_meta, h?.sla_base);
  const noPrazoAntes = pctNoPrazo(a?.dentro_meta, a?.sla_base);
  const metaPct = dd?.config.meta_sla_pct ?? 90;
  const metaMin = dd?.config.meta_resposta_min ?? null;
  const naMeta = situacaoDaMeta(noPrazo, metaPct);
  // a hora de agora é a do SERVIDOR (o relógio da TV pode estar errado)
  const horaAgora = new Date((dd?.agora ? Date.parse(dd.agora) : agora) - 3 * 3600_000).getUTCHours();
  const horas = useMemo(() => horasDoDia(dd, horaAgora), [dd, horaAgora]);
  const saldo = saldoDoDia(h);
  const escalados = dd?.escalados?.abertos ?? r?.escalados ?? null;

  // ── pós-venda e reclamações ──
  const pv = posvenda.data;
  const linhas = useMemo(() => reclamacoesComVariacao(pv?.reclamacoes, posvendaAntes.data?.reclamacoes), [pv?.reclamacoes, posvendaAntes.data?.reclamacoes]);
  const maiorLinha = Math.max(1, ...linhas.map((l) => Math.max(l.clientes, l.antes ?? 0)));
  const procuram = useMemo(() => (motivos.data?.config.ativo ? maisProcurados(motivos.data.motivos, 2) : []), [motivos.data]);

  // ── satisfação ──
  const k: CsatKpis | undefined = csat.data?.kpis?.atual;
  const satisfacao = csatPct(k);
  const satisfacaoAntes = csatDeAntes(csat.data?.kpis?.anterior);
  const responderam = respostaPct(k);

  // o que cabe na lista (na TV nada rola)
  const larga = useMedia("(min-width: 1024px)");
  // tela baixa (notebook): a equipe vai só no topo e as notas de 1 a 5 saem
  const alta = useMedia("(min-height: 1000px)") || !larga;
  const altRec = alta ? ALT_REC : 42;
  const [recRef, recH] = useAltura<HTMLDivElement>(linhas.length > 0);
  const cabemRec = larga ? Math.max(1, Math.floor((recH + VAO) / (altRec + VAO))) : 8;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4 lg:overflow-hidden lg:p-5" data-atendimento-tv>
      {/* a frase: o que quem passa lê em três segundos */}
      <section className={`flex flex-wrap items-center justify-between gap-x-8 gap-y-2 rounded-xl border px-5 ${alta ? "py-3" : "py-2"} ${TOM[estado].caixa}`} data-atd-estado data-estado={estado}>
        <div className="flex min-w-0 items-center gap-4">
          {estado === "risco" || estado === "atrasada"
            ? <AlertTriangle className={`h-10 w-10 shrink-0 ${TOM[estado].texto}`} aria-hidden />
            : <CheckCircle2 className={`h-10 w-10 shrink-0 ${TOM[estado].texto}`} aria-hidden />}
          <div className="min-w-0">
            <h1 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Atendimento</h1>
            <p className={`truncate text-3xl font-bold leading-tight tracking-tight min-[1500px]:text-4xl ${TOM[estado].texto}`}>{frase?.titulo ?? "…"}</p>
            <p className="text-base text-foreground/80 lg:truncate min-[1500px]:text-lg">{frase?.detalhe ?? ""}</p>
          </div>
        </div>
        {r && (
          <div className="flex flex-wrap gap-x-8 gap-y-2 lg:shrink-0 lg:flex-nowrap lg:text-right" data-atd-abertos>
            {equipe.length > 0 && (
              <div data-atd-disponiveis>
                <p className="text-3xl font-bold leading-none tabular-nums text-foreground">{numero(disponiveis)}<span className="text-xl font-semibold text-muted-foreground"> de {numero(equipe.length)}</span></p>
                <p className={`mt-1 ${ROT}`}>{disponiveis === 1 ? "disponível" : "disponíveis"}</p>
              </div>
            )}
            <div>
              <p className="text-3xl font-bold leading-none tabular-nums text-foreground">{numero(emAtendimento)}</p>
              <p className={`mt-1 ${ROT}`}>em atendimento</p>
            </div>
            <div>
              <p className={`text-3xl font-bold leading-none tabular-nums ${escalados ? "text-violet-400" : "text-foreground"}`}>{escalados != null ? numero(escalados) : "—"}</p>
              <p className={`mt-1 ${ROT}`}>
                {escalados && dd?.escalados?.mais_antigo ? `escalados · há ${esperaCurta(dd.escalados.mais_antigo, agora)}` : "escalados ao gestor"}
              </p>
            </div>
          </div>
        )}
      </section>

      {aoVivo.error ? (
        <ErroDeLeitura erro={aoVivo.error} tentar={() => void aoVivo.refetch()} o="o atendimento" />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,4fr)_minmax(0,5fr)_minmax(0,4fr)] lg:grid-rows-[auto_minmax(0,1fr)]">
          {/* ── esperando resposta ── */}
          <section className={`${CAIXA} lg:col-start-1 lg:row-start-1`} data-atd-esperando>
            <Titulo>Esperando resposta</Titulo>
            <div className="mt-1 flex items-baseline gap-4">
              <p className={`text-7xl font-bold leading-none tracking-tight tabular-nums min-[1500px]:text-8xl ${COR_DA_FILA[estado]}`}>
                {r ? numero(r.esperando) : "…"}
              </p>
              {r && r.risco > 0 && (
                <p className="flex items-center gap-2 text-xl font-semibold text-red-400">
                  <AlertTriangle className="h-6 w-6" aria-hidden />{numero(r.risco)} com risco
                </p>
              )}
            </div>
            {r && r.esperando > 0 && porCanal.completo && (
              <div className="mt-3" data-atd-canais>
                <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
                  {CANAIS_ATD.filter((c) => porCanal.canais[c.key] > 0).map((c) => (
                    <div key={c.key} className="h-full" style={{ flexGrow: porCanal.canais[c.key], flexBasis: 0, background: c.cor }} />
                  ))}
                </div>
                <p className={`mt-2 flex flex-wrap gap-x-5 gap-y-0.5 ${ROT}`}>
                  {CANAIS_ATD.map((c) => (
                    <span key={c.key} className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.cor }} aria-hidden />
                      {c.label} <b className="font-semibold tabular-nums text-foreground">{numero(porCanal.canais[c.key])}</b>
                    </span>
                  ))}
                </p>
              </div>
            )}
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
              <Tile valor={r ? numero(r.acima) : "…"} rotulo={`além de ${rotuloDoPrazo(prazo)}`} cor={r && r.acima > 0 ? "text-amber-400" : undefined} />
              <Tile valor={r ? numero(r.sem_dono) : "…"} rotulo="sem responsável" cor={r && r.sem_dono > 0 ? "text-violet-400" : undefined} />
              <Tile valor={r?.mais_antiga ? esperaCurta(r.mais_antiga, agora) : "—"} rotulo="a mais antiga" cor={r && r.acima > 0 ? "text-amber-400" : undefined} />
            </div>
            {filaInteira && (mkt.vencidos > 0 || mkt.vencemHoje > 0) && (
              <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3 text-base" data-atd-prazos>
                <Clock className="h-5 w-5 text-muted-foreground" aria-hidden />
                <span className="text-muted-foreground">Mercado Livre e Shopee</span>
                {mkt.vencidos > 0 && <span className="font-semibold text-red-400">{numero(mkt.vencidos)} com o prazo vencido</span>}
                {mkt.vencemHoje > 0 && <span className="font-semibold text-amber-400">{numero(mkt.vencemHoje)} {mkt.vencemHoje === 1 ? "vence" : "vencem"} hoje</span>}
              </p>
            )}
          </section>

          <div className="flex flex-col gap-3 lg:col-start-1 lg:row-start-2 lg:min-h-0">
            {/* ── pós-venda agora ── */}
            <section className={`${CAIXA} flex flex-col lg:min-h-0 lg:flex-1`} data-atd-posvenda>
              <Titulo>Pós-venda agora</Titulo>
              {posvenda.error ? (
                <div className="mt-2"><ErroDeLeitura erro={posvenda.error} tentar={() => void posvenda.refetch()} o="o pós-venda" compacto /></div>
              ) : (
                <div className={`grid flex-1 grid-cols-2 content-around gap-x-3 ${alta ? "mt-3 gap-y-4" : "mt-2 gap-y-2"}`}>
                  <Caso alta={alta} valor={pv ? numero(pv.agora.abertos) : "…"} rotulo="casos abertos"
                        apoio={pv?.agora.mais_antigo && pv.agora.abertos > 0 ? `o mais antigo há ${haQuanto(pv.agora.mais_antigo, agora)}` : null} />
                  <Caso alta={alta} valor={pv ? numero(pv.agora.vencidos) : "…"} rotulo="fora do prazo de 30 dias"
                        cor={pv && pv.agora.vencidos > 0 ? "text-red-400" : undefined} />
                  <Caso alta={alta} valor={pv ? numero(pv.reclamacoes.sem_caso_total) : "…"} rotulo="reclamações sem caso"
                        cor={pv && pv.reclamacoes.sem_caso_total > 0 ? "text-amber-400" : undefined} apoio={alta ? "nos últimos 7 dias" : null} />
                  <Caso alta={alta} valor={dd?.reembolsos ? numero(dd.reembolsos.esperando) : dd ? "—" : "…"} rotulo="reembolsos no Financeiro"
                        apoio={dd?.reembolsos?.esperando && dd.reembolsos.mais_antigo ? `o mais antigo há ${haQuanto(dd.reembolsos.mais_antigo, agora)}` : null} />
                </div>
              )}
            </section>

            {/* ── a equipe: só a situação de cada um ── */}
            {alta && (
            <section className={CAIXA} data-atd-equipe>
              <Titulo lado={equipe.length > 0 ? `${numero(disponiveis)} de ${numero(equipe.length)} ${disponiveis === 1 ? "disponível" : "disponíveis"}` : undefined}>Equipe</Titulo>
              {equipe.length > MAX_FOTOS ? (
                <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-lg">
                  {porSituacao.map((s) => (
                    <span key={s.k} className="flex items-center gap-2 text-muted-foreground">
                      <span className={`h-2.5 w-2.5 rounded-full ${SITUACAO[s.k].cor}`} aria-hidden />
                      <b className="font-bold tabular-nums text-foreground">{numero(s.n)}</b>{s.n === 1 ? SITUACAO[s.k].rotulo.toLowerCase() : SITUACAO[s.k].varios}
                    </span>
                  ))}
                </p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {equipe.map((p) => {
                    const s = SITUACAO[p.situacao] ?? SITUACAO.disponivel;
                    return (
                      <div key={p.user_id} className="flex items-center gap-2.5 rounded-full border border-border bg-muted/30 py-1.5 pl-1.5 pr-4" data-atd-pessoa>
                        <ProfileAvatar avatarUrl={p.avatar_url} fullName={p.nome} userId={p.user_id} size={34} />
                        <div className="min-w-0 leading-tight">
                          <p className="truncate text-base font-semibold text-foreground">{p.nome?.split(" ")[0] || "—"}</p>
                          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <span className={`h-2 w-2 rounded-full ${s.cor}`} aria-hidden />{s.rotulo}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  {d && equipe.length === 0 && <p className={ROT}>—</p>}
                </div>
              )}
            </section>
            )}
          </div>

          {/* ── o dia ── */}
          <section className={`${CAIXA} lg:col-start-2 lg:row-start-1`} data-atd-hoje>
            <Titulo lado={metaMin != null ? `meta: responder em até ${rotuloDoPrazo(metaMin)}` : undefined}>Hoje · WhatsApp</Titulo>
            {erroDoDia ? (
              <div className="mt-2"><ErroDeLeitura erro={erroDoDia} tentar={() => void dia.refetch()} o="o dia" compacto /></div>
            ) : (
              <>
                <div className="mt-3 grid grid-cols-4 gap-x-2">
                  <Numero valor={h ? numero(h.pediram) : "…"} rotulo="pediram resposta"
                          apoio={a ? `${diaAntes} até agora ${numero(a.pediram)}` : null} />
                  <Numero valor={h ? numero(h.respostas) : "…"} rotulo="respondidas"
                          apoio={a ? `${diaAntes} até agora ${numero(a.respostas)}` : null} />
                  <Numero valor={h ? numero(h.aguardando) : "…"} rotulo="ainda esperando"
                          apoio={h && h.sem_resposta > 0 ? `${numero(h.sem_resposta)} sem resposta` : null} />
                  <Numero valor={noPrazo != null ? `${noPrazo}%` : "—"} rotulo="no prazo" cor={naMeta ? COR_DA_META[naMeta] : undefined}
                          apoio={`meta ${metaPct}%${noPrazoAntes != null ? ` · ${diaAntes} ${noPrazoAntes}%` : ""}`} />
                </div>
                {h && (
                  <p className={`mt-3 flex flex-wrap justify-center gap-x-6 gap-y-1 border-t border-border pt-3 ${ROT}`} data-atd-hoje-extra>
                    <span>Resolvidas <b className="font-semibold tabular-nums text-foreground">{numero(h.resolvidas)}</b>{a ? ` · ${diaAntes} ${numero(a.resolvidas)}` : ""}</span>
                    <span>Tempo de resposta <b className="font-semibold tabular-nums text-foreground">{h.tempo_mediana != null ? fmtMinutos(h.tempo_mediana) : "—"}</b></span>
                    <span>Mercado Livre e Shopee <b className="font-semibold tabular-nums text-foreground">{numero(h.marketplace)}</b> {h.marketplace === 1 ? "resposta" : "respostas"}</span>
                  </p>
                )}
              </>
            )}
          </section>

          {/* ── a fila enche ou esvazia? ── */}
          <section className={`${CAIXA} flex h-72 flex-col lg:col-start-2 lg:row-start-2 lg:h-auto lg:min-h-0`} data-atd-horas>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Chegaram × respondidas por hora</p>
              <p className={`flex items-center gap-5 ${ROT}`}>
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: COR_CHEGARAM }} aria-hidden />chegaram</span>
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: COR_RESPONDIDAS }} aria-hidden />respondidas</span>
              </p>
            </div>
            {saldo != null && (
              <p className="mt-1 text-lg font-semibold" data-atd-saldo>
                {saldo > 0
                  ? <span className="text-amber-400">Chegaram {numero(saldo)} a mais do que foram respondidas</span>
                  : saldo < 0
                    ? <span className="text-emerald-400">Respondidas {numero(-saldo)} a mais do que chegaram</span>
                    : <span className="text-emerald-400">Tudo o que chegou foi respondido</span>}
              </p>
            )}
            <div className="mt-2 min-h-0 flex-1" role="img"
                 aria-label={`Conversas que chegaram e que foram respondidas em cada hora de hoje: ${horas.filter((x) => x.chegaram != null).map((x) => `${x.rotulo} chegaram ${x.chegaram}, respondidas ${x.respondidas}`).join("; ")}`}>
              {!erroDoDia && horas.length > 0 && (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={horas} margin={{ top: 22, right: 8, bottom: 0, left: 0 }} barCategoryGap="20%" barGap={3}>
                    <CartesianGrid stroke="hsl(var(--border))" strokeOpacity={0.6} vertical={false} />
                    <XAxis dataKey="rotulo" tick={{ fontSize: 15, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} dy={4} interval={0} />
                    <YAxis tick={{ fontSize: 14, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={36} allowDecimals={false} />
                    <Bar dataKey="chegaram" fill={COR_CHEGARAM} radius={[4, 4, 0, 0]} isAnimationActive={false} maxBarSize={38}>
                      <LabelList dataKey="chegaram" position="top" fontSize={14} fill="hsl(var(--muted-foreground))" formatter={(v: number) => (v > 0 ? v : "")} />
                    </Bar>
                    <Bar dataKey="respondidas" fill={COR_RESPONDIDAS} radius={[4, 4, 0, 0]} isAnimationActive={false} maxBarSize={38}>
                      <LabelList dataKey="respondidas" position="top" fontSize={14} fill="hsl(var(--foreground))" formatter={(v: number) => (v > 0 ? v : "")} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>

          {/* ── satisfação ── */}
          <section className={`${CAIXA} lg:col-start-3 lg:row-start-1`} data-atd-csat>
            <Titulo>Satisfação · 30 dias</Titulo>
            {csat.error ? (
              <div className="mt-2"><ErroDeLeitura erro={csat.error} tentar={() => void csat.refetch()} o="a pesquisa de satisfação" compacto /></div>
            ) : (
              <>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-6 gap-y-1">
                  <p className="text-5xl font-bold leading-none tabular-nums text-foreground min-[1500px]:text-6xl">{satisfacao != null ? `${satisfacao}%` : "—"}</p>
                  {k && k.respondidos > 0 ? (
                    <p className="text-lg text-muted-foreground">
                      nota média <b className="text-3xl font-bold tabular-nums text-foreground">{k.media != null ? k.media.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"}</b>
                    </p>
                  ) : (
                    <p className="text-lg text-muted-foreground">{csat.data && !csat.data.config.ativo ? "pesquisa desligada" : "sem respostas"}</p>
                  )}
                </div>
                {k && k.respondidos > 0 && (
                  <p className={`mt-2 flex flex-wrap gap-x-5 ${ROT}`} data-atd-csat-extra>
                    <span><b className="font-semibold tabular-nums text-foreground">{numero(k.respondidos)}</b> {k.respondidos === 1 ? "resposta" : "respostas"}</span>
                    {satisfacaoAntes != null && <span>30 dias antes <b className="font-semibold tabular-nums text-foreground">{satisfacaoAntes}%</b></span>}
                    {responderam != null && <span>responderam <b className="font-semibold tabular-nums text-foreground">{responderam}%</b></span>}
                  </p>
                )}
                {alta && k && k.respondidos > 0 && <Notas dist={csat.data?.distribuicao ?? []} />}
              </>
            )}
          </section>

          {/* ── do que os clientes reclamam ── */}
          <section className={`${CAIXA} flex flex-col lg:col-start-3 lg:row-start-2 lg:min-h-0`} data-atd-reclamacoes>
            <Titulo lado={posvendaAntes.data ? `7 dias antes: ${numero(posvendaAntes.data.reclamacoes.clientes)}` : undefined}>Reclamações · 7 dias</Titulo>
            {posvenda.error ? (
              <div className="mt-2"><ErroDeLeitura erro={posvenda.error} tentar={() => void posvenda.refetch()} o="as reclamações" compacto /></div>
            ) : (
              <>
                <p className="mt-1 flex items-baseline gap-3">
                  <span className={`font-bold leading-none tabular-nums text-foreground ${alta ? "text-5xl min-[1500px]:text-6xl" : "text-4xl"}`}>{pv ? numero(pv.reclamacoes.clientes) : "…"}</span>
                  <span className="min-w-0 truncate text-lg text-muted-foreground">{pv?.reclamacoes.clientes === 1 ? "cliente reclamou" : "clientes reclamaram"}</span>
                  {pv && pv.reclamacoes.ameacas > 0 && (
                    <span className="ml-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap text-base font-semibold text-red-400">
                      <AlertTriangle className="h-5 w-5" aria-hidden />{numero(pv.reclamacoes.ameacas)} com ameaça
                    </span>
                  )}
                </p>
                <div ref={recRef} className="mt-3 min-h-0 flex-1 overflow-hidden">
                  <div className="flex flex-col" style={{ gap: VAO }}>
                    {linhas.slice(0, cabemRec).map((l) => (
                      <div key={l.codigo} className="flex flex-col justify-center" style={{ height: altRec }} data-atd-reclamacao>
                        <div className="flex items-center gap-3">
                          <p className={`min-w-0 flex-1 truncate text-foreground ${alta ? "text-lg" : "text-base"}`}>{l.rotulo}</p>
                          {l.semCaso > 0 && <span className="hidden shrink-0 text-sm font-medium text-amber-400 min-[1500px]:inline">{numero(l.semCaso)} sem caso</span>}
                          <span className="w-10 shrink-0 text-right text-2xl font-bold tabular-nums text-foreground">{numero(l.clientes)}</span>
                          <Variacao agora={l.clientes} antes={l.antes} />
                        </div>
                        <div className={`h-2 overflow-hidden rounded-full bg-muted ${alta ? "mt-1.5" : "mt-1"}`}>
                          <div className="h-full rounded-full bg-red-400/80" style={{ width: `${(l.clientes / maiorLinha) * 100}%` }} />
                        </div>
                      </div>
                    ))}
                    {pv && linhas.length === 0 && <p className={`py-2 text-center ${ROT}`}>Nenhuma reclamação nos últimos 7 dias</p>}
                  </div>
                </div>
                {procuram.length > 0 && (
                  <p className={`mt-2 line-clamp-2 border-t border-border pt-2 ${ROT}`} data-atd-procuram>
                    Também procuram:{" "}
                    {procuram.map((m, i) => (
                      <span key={m.rotulo}>{i > 0 ? " · " : ""}{m.rotulo} <b className="font-semibold tabular-nums text-foreground">{numero(m.total)}</b></span>
                    ))}
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
