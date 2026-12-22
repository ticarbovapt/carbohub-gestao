import { useEffect, useMemo, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { AlertTriangle, Star } from "lucide-react";
import { ErroDeLeitura, numero } from "@carbo/shell";
import { ProfileAvatar } from "@/components/ui/profile-avatar";
import { useProjecaoAtendimento } from "@/hooks/useProjecaoAtendimento";
import { csatPct, respostaPct, type CsatKpis } from "@/hooks/useCsat";
import type { AtendenteAoVivo } from "@/hooks/useAoVivo";
import { fmtMinutos } from "@/lib/producaoAtendimento";
import { quantosCabem } from "@/lib/projecao";
import {
  CANAIS_ATD, csatDeAntes, esperaCurta, esperandoPorCanal, estadoDaFila, hojeNoAtendimento, mensagensPorHora,
  minutosDeEspera, primeiroNome, rotuloDoPrazo,
} from "@/lib/projecaoAtendimento";

// Atendimento para a TV: quem espera resposta AGORA, o dia, a equipe e a
// satisfação. Os números são os do Admin → Atendimento (Ao vivo, Produção do
// dia, CSAT, a série do "esperando" e os Motivos).
// ⚠️ Só leitura. Do cliente aparece só o primeiro nome, nunca a mensagem.

const ALT_PESSOA = 92;
const ALT_LINHA = 34; // a equipe em linhas, quando os cartões não cabem
const DIAS_NA_SERIE = 14;
const ALT_NOTA = 38;
const ALT_MOTIVO = 30;
const VAO = 6;
const SERIE_MIN = 150;
const COR_HOJE = "#3b82f6";
const COR_ANTES = "#475569"; // o dia de comparação: apagado, é só referência

const SITUACAO: Record<AtendenteAoVivo["situacao"], { rotulo: string; cor: string; ordem: number }> = {
  disponivel: { rotulo: "Disponível", cor: "bg-emerald-400", ordem: 0 },
  pausado: { rotulo: "Em pausa", cor: "bg-amber-400", ordem: 1 },
  fora_horario: { rotulo: "Fora do horário", cor: "bg-slate-500", ordem: 2 },
  ausente: { rotulo: "Ausente", cor: "bg-slate-500", ordem: 3 },
};
const COR_DA_FILA = { vazia: "text-emerald-400", em_dia: "text-foreground", atrasada: "text-amber-400", risco: "text-red-400" } as const;
const diaCurto = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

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

function useTelaLarga() {
  const [larga, setLarga] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const ouvir = () => setLarga(mq.matches);
    mq.addEventListener("change", ouvir);
    return () => mq.removeEventListener("change", ouvir);
  }, []);
  return larga;
}

const Titulo = ({ children, lado }: { children: React.ReactNode; lado?: React.ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3">
    <p className="truncate text-xs font-medium uppercase tracking-wider text-muted-foreground">{children}</p>
    {lado != null && <p className="shrink-0 text-xs tabular-nums text-muted-foreground">{lado}</p>}
  </div>
);

function Tile({ valor, rotulo, cor = "text-foreground" }: { valor: string; rotulo: string; cor?: string }) {
  return (
    <div className="min-w-0">
      <p className={`truncate text-lg font-bold tabular-nums min-[1500px]:text-xl ${cor}`}>{valor}</p>
      <p className="truncate text-[11px] text-muted-foreground">{rotulo}</p>
    </div>
  );
}

function Numero({ valor, rotulo, antes, rotuloAntes }: { valor: string; rotulo: string; antes?: string | null; rotuloAntes?: string }) {
  return (
    <div className="min-w-0 text-center" data-atd-numero>
      <p className="text-3xl font-bold leading-none tabular-nums text-foreground min-[1500px]:text-4xl">{valor}</p>
      <p className="mt-1 truncate text-[11px] text-muted-foreground">{rotulo}</p>
      <p className="h-4 truncate text-[11px] tabular-nums text-muted-foreground/70">{antes != null ? `${rotuloAntes} ${antes}` : ""}</p>
    </div>
  );
}

function Metrica({ valor, rotulo, cor = "text-foreground" }: { valor: string; rotulo: string; cor?: string }) {
  return (
    <div className="min-w-0 text-center">
      <p className={`truncate text-base font-bold leading-tight tabular-nums ${cor}`}>{valor}</p>
      <p className="truncate text-[10px] leading-tight text-muted-foreground">{rotulo}</p>
    </div>
  );
}

function Notas({ dist }: { dist: { nota: number; n: number }[] }) {
  const maior = Math.max(1, ...dist.map((d) => d.n));
  return (
    <div className="mt-3 space-y-1">
      {[5, 4, 3, 2, 1].map((nota) => {
        const n = dist.find((d) => d.nota === nota)?.n ?? 0;
        const cor = nota >= 4 ? "bg-emerald-400" : nota === 3 ? "bg-slate-400" : "bg-red-400";
        return (
          <div key={nota} className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="w-3 text-right tabular-nums">{nota}</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
              <div className={`h-full rounded-full ${cor}`} style={{ width: `${(n / maior) * 100}%` }} />
            </div>
            <span className="w-7 text-right tabular-nums text-foreground">{n}</span>
          </div>
        );
      })}
    </div>
  );
}

export function AtendimentoProjecao({ ativa }: { ativa: boolean }) {
  const { comparar, aoVivo, producao, antes, csat, serie, motivos } = useProjecaoAtendimento(ativa);
  // relê quando a tela entra em cena (uma vez por volta)
  useEffect(() => {
    if (!ativa) return;
    void aoVivo.refetch(); void producao.refetch();
  }, [ativa]); // eslint-disable-line react-hooks/exhaustive-deps

  const [agora, setAgora] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => { if (ativa) setAgora(Date.now()); }, [ativa, aoVivo.dataUpdatedAt]);

  const d = aoVivo.data;
  const r = d?.resumo;
  const prazo = d?.config.espera_min ?? 0;
  const estado = r ? estadoDaFila(r) : "em_dia";
  const porCanal = useMemo(() => esperandoPorCanal(d?.fila ?? [], d?.fila_total ?? 0), [d?.fila, d?.fila_total]);
  const hoje = useMemo(() => hojeNoAtendimento(producao.data), [producao.data]);
  const ontem = useMemo(() => (antes.data ? hojeNoAtendimento(antes.data) : null), [antes.data]);
  const horas = useMemo(() => mensagensPorHora(producao.data, antes.data), [producao.data, antes.data]);
  const temAntes = horas.some((h) => (h.antes ?? 0) > 0);

  const k: CsatKpis | undefined = csat.data?.kpis?.atual;
  const satisfacao = csatPct(k);
  const satisfacaoAntes = csatDeAntes(csat.data?.kpis?.anterior);
  const responderam = respostaPct(k);
  const csatDe = useMemo(() => new Map((csat.data?.por_atendente ?? []).map((p) => [p.id, csatPct(p)])), [csat.data?.por_atendente]);

  const equipe = useMemo(() => [...(d?.atendentes ?? [])].sort((a, b) =>
    (SITUACAO[a.situacao]?.ordem ?? 9) - (SITUACAO[b.situacao]?.ordem ?? 9) || b.esperando - a.esperando || (a.nome ?? "").localeCompare(b.nome ?? "")), [d?.atendentes]);
  const emAtendimento = equipe.reduce((s, a) => s + a.em_atendimento, 0);
  const casos = equipe.reduce((s, a) => s + a.casos, 0);
  const disponiveis = equipe.filter((a) => a.situacao === "disponivel").length;

  const dias = serie.data?.dias ?? [];
  const temSerie = dias.length > 0;
  const topMotivos = motivos.data?.config.ativo ? (motivos.data.motivos ?? []).filter((m) => m.total > 0) : [];
  const temMotivos = topMotivos.length > 0;
  const ultimas = csat.data?.ultimas ?? [];

  // o que cabe em cada lista (na TV nada rola)
  const larga = useTelaLarga();
  const [colRef, colH] = useAltura<HTMLDivElement>(!!d);
  const [notasRef, notasH] = useAltura<HTMLDivElement>(!!csat.data);
  const [motivosRef, motivosH] = useAltura<HTMLDivElement>(temMotivos);
  // a equipe fica com o que sobra da coluna depois do gráfico dos dias
  const paraEquipe = colH - 60 - (temSerie ? SERIE_MIN + 12 : 0);
  // cabem todos em cartão? senão a equipe vira linhas finas, que mostram mais gente
  const emCartoes = !larga || quantosCabem(paraEquipe, ALT_PESSOA, VAO, equipe.length) >= equipe.length;
  const cabemPessoas = !larga ? Math.min(equipe.length, 6)
    : Math.max(Math.min(1, equipe.length), emCartoes ? equipe.length : quantosCabem(paraEquipe - 22, ALT_LINHA, 4, equipe.length));
  const cabemNotas = larga ? Math.max(0, Math.floor((notasH + VAO) / (ALT_NOTA + VAO))) : 5;
  const cabemMotivos = larga ? Math.max(0, Math.floor((motivosH + VAO) / (ALT_MOTIVO + VAO))) : 5;
  const maiorMotivo = Math.max(1, ...topMotivos.map((m) => m.total));
  const maiorDia = Math.max(1, ...dias.map((x) => x.fechou));

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4 lg:overflow-hidden lg:p-5" data-atendimento-tv>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="flex items-baseline gap-4">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Atendimento</h1>
          <p className="text-sm text-muted-foreground">Agora</p>
        </div>
        {r && (
          <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground" data-atd-abertos>
            <span>Em atendimento <b className="font-semibold tabular-nums text-foreground">{numero(emAtendimento)}</b></span>
            <span>Casos abertos <b className="font-semibold tabular-nums text-foreground">{numero(casos)}</b></span>
            <span>Escalados <b className="font-semibold tabular-nums text-foreground">{numero(r.escalados)}</b></span>
          </p>
        )}
      </div>

      {aoVivo.error ? (
        <ErroDeLeitura erro={aoVivo.error} tentar={() => void aoVivo.refetch()} o="o atendimento" />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,4fr)_minmax(0,5fr)_minmax(0,4fr)] lg:grid-rows-[auto_minmax(0,1fr)]">
            {/* agora */}
            <section className="rounded-xl border border-border bg-card p-4 lg:col-start-1 lg:row-start-1 lg:p-5" data-atd-esperando>
              <Titulo>Esperando resposta</Titulo>
              <div className="mt-1 flex items-baseline gap-3">
                <p className={`text-6xl font-bold leading-none tracking-tight tabular-nums min-[1500px]:text-7xl ${COR_DA_FILA[estado]}`}>
                  {r ? numero(r.esperando) : "…"}
                </p>
                {r && r.risco > 0 && (
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-red-400">
                    <AlertTriangle className="h-4 w-4" aria-hidden />{numero(r.risco)} com risco
                  </p>
                )}
              </div>
              {r && r.esperando > 0 && porCanal.completo && (
                <div className="mt-3" data-atd-canais>
                  <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
                    {CANAIS_ATD.filter((c) => porCanal.canais[c.key] > 0).map((c) => (
                      <div key={c.key} className="h-full" style={{ flexGrow: porCanal.canais[c.key], flexBasis: 0, background: c.cor }} />
                    ))}
                  </div>
                  <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                    {CANAIS_ATD.map((c) => (
                      <span key={c.key} className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-sm" style={{ background: c.cor }} aria-hidden />
                        {c.label} <b className="font-semibold tabular-nums text-foreground">{numero(porCanal.canais[c.key])}</b>
                      </span>
                    ))}
                  </p>
                </div>
              )}
              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
                <Tile valor={r ? numero(r.acima) : "…"} rotulo={`há mais de ${rotuloDoPrazo(prazo)}`} cor={r && r.acima > 0 ? "text-amber-400" : undefined} />
                <Tile valor={r ? numero(r.sem_dono) : "…"} rotulo="sem responsável" cor={r && r.sem_dono > 0 ? "text-violet-400" : undefined} />
                <Tile valor={r?.mais_antiga ? esperaCurta(r.mais_antiga, agora) : "—"} rotulo="a mais antiga"
                      cor={r?.mais_antiga && minutosDeEspera(r.mais_antiga, agora) > prazo ? "text-amber-400" : undefined} />
              </div>
            </section>

          <div ref={colRef} className="flex flex-col gap-3 lg:col-start-1 lg:row-start-2 lg:min-h-0">
            <section className={`rounded-xl border border-border bg-card p-4 ${temSerie ? "" : "lg:min-h-0 lg:flex-1"}`} data-atd-equipe>
              <Titulo lado={equipe.length > 0 ? `${numero(disponiveis)} de ${numero(equipe.length)} ${disponiveis === 1 ? "disponível" : "disponíveis"}` : undefined}>Equipe</Titulo>
              {!emCartoes && (
                <div className="mt-2 grid grid-cols-[minmax(0,1fr)_repeat(4,3.4rem)] gap-x-1 px-2 text-right text-[10px] text-muted-foreground" style={{ height: 16 }}>
                  <span /><span>esperando</span><span>em atend.</span><span>respostas</span><span>tempo</span>
                </div>
              )}
              <div className={`flex flex-col ${emCartoes ? "mt-3" : "mt-1.5"}`} style={{ gap: emCartoes ? VAO : 4 }}>
                {equipe.slice(0, cabemPessoas).map((a) => {
                  const s = SITUACAO[a.situacao] ?? SITUACAO.disponivel;
                  const p = hoje.porPessoa[a.user_id];
                  const nota = csatDe.get(a.user_id);
                  const corEspera = a.risco > 0 ? "text-red-400" : a.acima > 0 ? "text-amber-400" : "text-foreground";
                  if (!emCartoes) {
                    return (
                      <div key={a.user_id} data-atd-pessoa data-dica={s.rotulo}
                           className="grid grid-cols-[minmax(0,1fr)_repeat(4,3.4rem)] items-center gap-x-1 rounded-md bg-muted/30 px-2 text-right text-sm tabular-nums" style={{ height: ALT_LINHA }}>
                        <p className="flex min-w-0 items-center gap-2 text-left font-medium text-foreground">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${s.cor}`} aria-label={s.rotulo} />
                          <span className="truncate">{a.nome?.split(" ")[0] || "—"}</span>
                        </p>
                        <span className={`font-bold ${corEspera}`}>{numero(a.esperando)}</span>
                        <span className="text-foreground">{numero(a.em_atendimento)}</span>
                        <span className="text-foreground">{producao.data ? numero(p?.respondidas ?? 0) : "—"}</span>
                        <span className="text-muted-foreground">{p?.tempo != null ? fmtMinutos(p.tempo) : "—"}</span>
                      </div>
                    );
                  }
                  return (
                    <div key={a.user_id} className="rounded-lg border border-border bg-muted/30 px-3 py-2" style={{ height: ALT_PESSOA }} data-atd-pessoa>
                      <div className="flex items-center gap-2.5">
                        <ProfileAvatar avatarUrl={a.avatar_url} fullName={a.nome} userId={a.user_id} size={30} />
                        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{a.nome?.split(" ")[0] || "—"}</p>
                        <p className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                          <span className={`h-2 w-2 rounded-full ${s.cor}`} aria-hidden />{s.rotulo}
                          {a.ultima_resposta && <span className="hidden min-[1500px]:inline">· respondeu há {esperaCurta(a.ultima_resposta, agora)}</span>}
                        </p>
                      </div>
                      <div className="mt-2 grid grid-cols-6 gap-1">
                        <Metrica valor={numero(a.esperando)} rotulo="esperando" cor={corEspera} />
                        <Metrica valor={numero(a.em_atendimento)} rotulo="em atend." />
                        <Metrica valor={numero(a.casos)} rotulo="casos" />
                        <Metrica valor={producao.data ? numero(p?.respondidas ?? 0) : "—"} rotulo="respostas" />
                        <Metrica valor={p?.tempo != null ? fmtMinutos(p.tempo) : "—"} rotulo="tempo" />
                        <Metrica valor={nota != null ? `${nota}%` : "—"} rotulo="satisfação" />
                      </div>
                    </div>
                  );
                })}
                {equipe.length > cabemPessoas && (
                  <p className="text-center text-xs font-semibold tabular-nums text-muted-foreground">+ {numero(equipe.length - cabemPessoas)}</p>
                )}
                {d && equipe.length === 0 && <p className="py-2 text-center text-sm text-muted-foreground">—</p>}
              </div>
            </section>

            {temSerie && (
              <section className="flex h-56 flex-col rounded-xl border border-border bg-card p-4 lg:h-auto lg:min-h-0 lg:flex-1" data-atd-serie>
                <Titulo lado={`${dias.length} ${dias.length === 1 ? "dia" : "dias"}`}>Esperando ao fim do dia</Titulo>
                <div className="mt-3 flex min-h-0 flex-1 items-end gap-1.5" role="img"
                     aria-label={`Clientes esperando ao fim de cada dia: ${dias.map((x) => `${diaCurto(x.dia)} ${x.fechou}`).join(", ")}`}>
                  {Array.from({ length: Math.max(0, DIAS_NA_SERIE - dias.length) }, (_, i) => (
                    <div key={`vaga-${i}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" aria-hidden>
                      <div className="h-px w-full bg-border" />
                      <span className="text-[10px] text-transparent">–</span>
                    </div>
                  ))}
                  {dias.slice(-DIAS_NA_SERIE).map((x) => {
                    const alto = Math.round((x.fechou / maiorDia) * 100);
                    const acima = x.fechou > 0 ? Math.round((Math.min(x.fechou_acima, x.fechou) / x.fechou) * 100) : 0;
                    return (
                      <div key={x.dia} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                        <span className="text-[11px] font-semibold tabular-nums text-foreground">{x.fechou}</span>
                        <div className="flex w-full flex-col justify-end overflow-hidden rounded-sm" style={{ height: `${Math.max(3, alto * 0.8)}%` }}>
                          <div className="w-full bg-amber-400/85" style={{ height: `${acima}%` }} />
                          <div className="w-full flex-1 bg-slate-500/70" />
                        </div>
                        <span className={`text-[10px] tabular-nums ${x.dia === serie.data?.hoje ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                          {x.dia === serie.data?.hoje ? "hoje" : x.dia.slice(8, 10)}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-2 flex gap-4 text-[11px] text-muted-foreground">
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-amber-400/85" aria-hidden />há mais de {rotuloDoPrazo(prazo)}</span>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-slate-500/70" aria-hidden />dentro do prazo</span>
                </p>
              </section>
            )}
          </div>

            {/* hoje */}
            <section className="rounded-xl border border-border bg-card p-4 lg:col-start-2 lg:row-start-1 lg:p-5" data-atd-hoje>
              <Titulo>Hoje</Titulo>
              {producao.error ? (
                <div className="mt-2"><ErroDeLeitura erro={producao.error} tentar={() => void producao.refetch()} o="o dia" compacto /></div>
              ) : (
                <div className="mt-3 grid grid-cols-3 gap-x-2 gap-y-4">
                  <Numero valor={producao.data ? (hoje.pediram != null ? numero(hoje.pediram) : "—") : "…"} rotulo="pediram resposta"
                          antes={ontem?.pediram != null ? numero(ontem.pediram) : null} rotuloAntes={comparar.rotulo} />
                  <Numero valor={producao.data ? numero(hoje.respondidas) : "…"} rotulo="respondidas"
                          antes={ontem ? numero(ontem.respondidas) : null} rotuloAntes={comparar.rotulo} />
                  <Numero valor={hoje.noPrazo != null ? `${hoje.noPrazo}%` : "—"} rotulo={hoje.metaMin != null ? `em até ${rotuloDoPrazo(hoje.metaMin)}` : "no prazo"}
                          antes={ontem?.noPrazo != null ? `${ontem.noPrazo}%` : null} rotuloAntes={comparar.rotulo} />
                  <Numero valor={producao.data ? numero(hoje.resolvidas) : "…"} rotulo="resolvidas"
                          antes={ontem ? numero(ontem.resolvidas) : null} rotuloAntes={comparar.rotulo} />
                  <Numero valor={producao.data ? numero(hoje.mensagens) : "…"} rotulo="mensagens enviadas"
                          antes={ontem ? numero(ontem.mensagens) : null} rotuloAntes={comparar.rotulo} />
                  <Numero valor={producao.data ? numero(hoje.marketplace) : "…"} rotulo="no Mercado Livre e Shopee"
                          antes={ontem ? numero(ontem.marketplace) : null} rotuloAntes={comparar.rotulo} />
                </div>
              )}
            </section>

            <section className="flex h-72 flex-col rounded-xl border border-border bg-card p-4 lg:col-start-2 lg:row-start-2 lg:h-auto lg:min-h-0 lg:p-5" data-atd-horas>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Mensagens enviadas por hora</p>
                <p className="flex gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COR_HOJE }} aria-hidden />hoje</span>
                  {temAntes && (
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COR_ANTES }} aria-hidden />{comparar.rotulo}</span>
                  )}
                </p>
              </div>
              <div className="mt-3 min-h-0 flex-1" role="img"
                   aria-label={`Mensagens enviadas por hora hoje: ${horas.map((h) => `${h.rotulo} ${h.hoje}`).join(", ")}`}>
                {horas.length > 0 && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={horas} margin={{ top: 18, right: 8, bottom: 0, left: 0 }} barCategoryGap="18%" barGap={2}>
                      <CartesianGrid stroke="hsl(var(--border))" strokeOpacity={0.6} vertical={false} />
                      <XAxis dataKey="rotulo" tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} dy={4} interval={0} />
                      <YAxis tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={34} allowDecimals={false} />
                      {temAntes && <Bar dataKey="antes" fill={COR_ANTES} radius={[3, 3, 0, 0]} isAnimationActive={false} maxBarSize={22} />}
                      <Bar dataKey="hoje" fill={COR_HOJE} radius={[4, 4, 0, 0]} isAnimationActive={false} maxBarSize={48}>
                        <LabelList dataKey="hoje" position="top" fontSize={11} fill="hsl(var(--foreground))"
                                   formatter={(v: number) => (v > 0 ? v : "")} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </section>

            {/* os clientes */}
            <section className="rounded-xl border border-border bg-card p-4 lg:col-start-3 lg:row-start-1 lg:p-5" data-atd-csat>
              <Titulo>Satisfação · 30 dias</Titulo>
              {csat.error ? (
                <div className="mt-2"><ErroDeLeitura erro={csat.error} tentar={() => void csat.refetch()} o="a pesquisa de satisfação" compacto /></div>
              ) : (
                <>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
                    <p className="text-4xl font-bold leading-none tabular-nums text-foreground min-[1500px]:text-5xl">{satisfacao != null ? `${satisfacao}%` : "—"}</p>
                    <p className="text-sm text-muted-foreground">
                      {k && k.respondidos > 0
                        ? <>nota média <b className="font-semibold tabular-nums text-foreground">{k.media != null ? k.media.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"}</b> · {numero(k.respondidos)} {k.respondidos === 1 ? "resposta" : "respostas"}</>
                        : csat.data && !csat.data.config.ativo ? "pesquisa desligada" : "sem respostas"}
                    </p>
                  </div>
                  {k && k.respondidos > 0 && (
                    <p className="mt-1.5 flex flex-wrap gap-x-4 text-xs text-muted-foreground" data-atd-csat-extra>
                      {satisfacaoAntes != null && <span>30 dias antes <b className="font-semibold tabular-nums text-foreground">{satisfacaoAntes}%</b></span>}
                      {responderam != null && <span>responderam à pesquisa <b className="font-semibold tabular-nums text-foreground">{responderam}%</b></span>}
                    </p>
                  )}
                  {k && k.respondidos > 0 && <Notas dist={csat.data?.distribuicao ?? []} />}
                </>
              )}
            </section>

          <div className="flex flex-col gap-3 lg:col-start-3 lg:row-start-2 lg:min-h-0">
            <section className="flex flex-col rounded-xl border border-border bg-card p-4 lg:min-h-0 lg:flex-1" data-atd-notas>
              <Titulo>Últimas notas</Titulo>
              <div ref={notasRef} className="mt-3 min-h-0 flex-1 overflow-hidden">
                <div className="flex flex-col" style={{ gap: VAO }}>
                  {ultimas.slice(0, cabemNotas).map((u) => (
                    <div key={u.id} className="flex items-center gap-2.5 rounded-lg border border-border bg-muted/30 px-2.5" style={{ height: ALT_NOTA }} data-atd-nota>
                      <span className={`flex h-6 w-11 shrink-0 items-center justify-center gap-0.5 rounded-md text-xs font-bold tabular-nums ${
                        u.nota >= 4 ? "bg-emerald-400/15 text-emerald-400" : u.nota === 3 ? "bg-slate-400/15 text-slate-300" : "bg-red-400/15 text-red-400"}`}>
                        {u.nota}<Star className="h-3 w-3 fill-current" aria-hidden />
                      </span>
                      <p className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{primeiroNome(u.cliente)}</p>
                      {u.atendente_nome && <p className="hidden shrink-0 truncate text-xs text-muted-foreground min-[1500px]:block">com {u.atendente_nome.split(" ")[0]}</p>}
                      <p className="w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground">há {esperaCurta(u.respondido_em, agora)}</p>
                    </div>
                  ))}
                  {csat.data && ultimas.length === 0 && <p className="py-2 text-center text-sm text-muted-foreground">—</p>}
                </div>
              </div>
            </section>

            {temMotivos && (
              <section className="flex flex-col rounded-xl border border-border bg-card p-4 lg:min-h-0 lg:flex-1" data-atd-motivos>
                <Titulo lado={`${numero(motivos.data?.classificadas ?? 0)} de ${numero(motivos.data?.resolvidas ?? 0)} classificadas`}>Motivos · 7 dias</Titulo>
                <div ref={motivosRef} className="mt-3 min-h-0 flex-1 overflow-hidden">
                  <div className="flex flex-col" style={{ gap: VAO }}>
                    {topMotivos.slice(0, cabemMotivos).map((m) => (
                      <div key={m.id} className="flex flex-col justify-center" style={{ height: ALT_MOTIVO }} data-atd-motivo>
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <p className="min-w-0 truncate text-foreground">{m.rotulo}</p>
                          <p className="shrink-0 font-semibold tabular-nums text-foreground">{numero(m.total)}</p>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-slate-400" style={{ width: `${(m.total / maiorMotivo) * 100}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
