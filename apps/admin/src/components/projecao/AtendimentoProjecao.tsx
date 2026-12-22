import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { ErroDeLeitura, numero } from "@carbo/shell";
import { ProfileAvatar } from "@/components/ui/profile-avatar";
import { useProjecaoAtendimento } from "@/hooks/useProjecaoAtendimento";
import { csatPct, type CsatKpis } from "@/hooks/useCsat";
import type { AtendenteAoVivo } from "@/hooks/useAoVivo";
import { quantosCabem } from "@/lib/projecao";
import {
  esperaCurta, estadoDaFila, filaPorEspera, hojeNoAtendimento, minutosDeEspera, primeiroNome, rotuloDoPrazo,
} from "@/lib/projecaoAtendimento";

// Atendimento para a TV: quem espera resposta AGORA, o dia e a satisfação.
// Os números são os do Admin → Atendimento (Ao vivo, Produção do dia e CSAT).
// ⚠️ Só leitura. Do cliente aparece só o primeiro nome, nunca a mensagem.

const ALTURA_LINHA = 46;
const VAO = 6;

const SITUACAO: Record<AtendenteAoVivo["situacao"], { rotulo: string; cor: string }> = {
  disponivel: { rotulo: "Disponível", cor: "bg-emerald-400" },
  pausado: { rotulo: "Em pausa", cor: "bg-amber-400" },
  ausente: { rotulo: "Ausente", cor: "bg-slate-500" },
  fora_horario: { rotulo: "Fora do horário", cor: "bg-slate-500" },
};
const COR_DA_FILA = { vazia: "text-emerald-400", em_dia: "text-foreground", atrasada: "text-amber-400", risco: "text-red-400" } as const;

function Tile({ valor, rotulo, cor = "text-foreground" }: { valor: string; rotulo: string; cor?: string }) {
  return (
    <div>
      <p className={`text-lg font-bold tabular-nums min-[1500px]:text-xl ${cor}`}>{valor}</p>
      <p className="text-[11px] text-muted-foreground">{rotulo}</p>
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
  const { aoVivo, producao, csat } = useProjecaoAtendimento(ativa);
  // relê quando a tela entra em cena (uma vez por volta)
  useEffect(() => {
    if (!ativa) return;
    void aoVivo.refetch(); void producao.refetch();
  }, [ativa]); // eslint-disable-line react-hooks/exhaustive-deps

  const [agora, setAgora] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => { if (ativa) setAgora(Date.now()); }, [ativa, aoVivo.dataUpdatedAt]);

  const d = aoVivo.data;
  const fila = useMemo(() => filaPorEspera(d?.fila ?? []), [d?.fila]);
  const hoje = useMemo(() => hojeNoAtendimento(producao.data), [producao.data]);
  const k: CsatKpis | undefined = csat.data?.kpis?.atual;
  const satisfacao = csatPct(k);

  // quantas linhas da fila cabem na altura
  const corpoRef = useRef<HTMLDivElement>(null);
  const [altura, setAltura] = useState(0);
  useEffect(() => {
    const el = corpoRef.current;
    if (!el) return;
    const medir = () => setAltura(el.clientHeight);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!d]); // eslint-disable-line react-hooks/exhaustive-deps

  const r = d?.resumo;
  const prazo = d?.config.espera_min ?? 0;
  const estado = r ? estadoDaFila(r) : "em_dia";
  const total = d?.fila_total ?? fila.length;
  const cabem = quantosCabem(altura, ALTURA_LINHA, VAO, fila.length);
  // o "+ N" conta todos os que não estão na tela, inclusive os que a leitura não trouxe
  const sobra = Math.max(0, total - cabem);
  const emAtendimento = d?.atendentes.reduce((s, a) => s + a.em_atendimento, 0) ?? 0;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4 lg:overflow-hidden lg:p-5" data-atendimento-tv>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="flex items-baseline gap-4">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Atendimento</h1>
          <p className="text-sm text-muted-foreground">Agora</p>
        </div>
        {r && (
          <p className="flex gap-4 text-sm text-muted-foreground">
            <span>Em atendimento <b className="font-semibold tabular-nums text-foreground">{numero(emAtendimento)}</b></span>
            <span>Escalados <b className="font-semibold tabular-nums text-foreground">{numero(r.escalados)}</b></span>
          </p>
        )}
      </div>

      {aoVivo.error ? (
        <ErroDeLeitura erro={aoVivo.error} tentar={() => void aoVivo.refetch()} o="o atendimento" />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
          <div className="flex flex-col gap-3 lg:min-h-0">
            <section className="rounded-xl border border-border bg-card p-4 lg:p-5" data-atd-esperando>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Esperando resposta</p>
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
              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
                <Tile valor={r ? numero(r.acima) : "…"} rotulo={`há mais de ${rotuloDoPrazo(prazo)}`} cor={r && r.acima > 0 ? "text-amber-400" : undefined} />
                <Tile valor={r ? numero(r.sem_dono) : "…"} rotulo="sem responsável" cor={r && r.sem_dono > 0 ? "text-violet-400" : undefined} />
                <Tile valor={r?.mais_antiga ? esperaCurta(r.mais_antiga, agora) : "—"} rotulo="a mais antiga"
                      cor={r?.mais_antiga && minutosDeEspera(r.mais_antiga, agora) > prazo ? "text-amber-400" : undefined} />
              </div>
            </section>

            <section className="rounded-xl border border-border bg-card p-4 lg:p-5" data-atd-hoje>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Hoje</p>
              {producao.error ? (
                <div className="mt-2"><ErroDeLeitura erro={producao.error} tentar={() => void producao.refetch()} o="o dia" compacto /></div>
              ) : (
                <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="text-3xl font-bold tabular-nums text-foreground min-[1500px]:text-4xl">{producao.data ? numero(hoje.respondidas) : "…"}</p>
                    <p className="text-[11px] text-muted-foreground">respondidas</p>
                  </div>
                  <div>
                    <p className="text-3xl font-bold tabular-nums text-foreground min-[1500px]:text-4xl">{hoje.noPrazo != null ? `${hoje.noPrazo}%` : "—"}</p>
                    <p className="text-[11px] text-muted-foreground">{hoje.metaMin != null ? `em até ${rotuloDoPrazo(hoje.metaMin)}` : "no prazo"}</p>
                  </div>
                  <div>
                    <p className="text-3xl font-bold tabular-nums text-foreground min-[1500px]:text-4xl">{producao.data ? numero(hoje.resolvidas) : "…"}</p>
                    <p className="text-[11px] text-muted-foreground">resolvidas</p>
                  </div>
                </div>
              )}
            </section>

            <section className="flex flex-col rounded-xl border border-border bg-card p-4 lg:min-h-0 lg:flex-1 lg:p-5" data-atd-csat>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Satisfação · 30 dias</p>
              {csat.error ? (
                <div className="mt-2"><ErroDeLeitura erro={csat.error} tentar={() => void csat.refetch()} o="a pesquisa de satisfação" compacto /></div>
              ) : (
                <>
                  <div className="mt-1 flex items-baseline gap-3">
                    <p className="text-4xl font-bold leading-none tabular-nums text-foreground min-[1500px]:text-5xl">{satisfacao != null ? `${satisfacao}%` : "—"}</p>
                    <p className="text-sm text-muted-foreground">
                      {k && k.respondidos > 0
                        ? <>nota média <b className="font-semibold tabular-nums text-foreground">{k.media != null ? k.media.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"}</b> · {numero(k.respondidos)} {k.respondidos === 1 ? "resposta" : "respostas"}</>
                        : csat.data && !csat.data.config.ativo ? "pesquisa desligada" : "sem respostas"}
                    </p>
                  </div>
                  {k && k.respondidos > 0 && <Notas dist={csat.data?.distribuicao ?? []} />}
                </>
              )}
            </section>
          </div>

          <div className="flex flex-col gap-3 lg:min-h-0">
            <section className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(15rem,1fr))]" data-atd-equipe>
              {(d?.atendentes ?? []).map((a) => {
                const s = SITUACAO[a.situacao] ?? SITUACAO.disponivel;
                return (
                  <div key={a.user_id} className="rounded-xl border border-border bg-card p-3" data-atd-pessoa>
                    <div className="flex items-center gap-2.5">
                      <ProfileAvatar avatarUrl={a.avatar_url} fullName={a.nome} userId={a.user_id} size={36} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">{a.nome?.split(" ")[0] || "—"}</p>
                        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          <span className={`h-2 w-2 rounded-full ${s.cor}`} aria-hidden />{s.rotulo}
                        </p>
                      </div>
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-1 text-center">
                      <Tile valor={numero(a.esperando)} rotulo="esperando" cor={a.risco > 0 ? "text-red-400" : a.acima > 0 ? "text-amber-400" : undefined} />
                      <Tile valor={numero(a.em_atendimento)} rotulo="em atendimento" />
                      <Tile valor={producao.data ? numero(hoje.porPessoa[a.user_id] ?? 0) : "—"} rotulo="respondidas hoje" />
                    </div>
                  </div>
                );
              })}
            </section>

            <section className="flex h-96 flex-col rounded-xl border border-border bg-card p-4 lg:h-auto lg:min-h-0 lg:flex-1 lg:p-5" data-atd-fila>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Quem espera há mais tempo</p>
              <div ref={corpoRef} className="mt-3 min-h-0 flex-1 overflow-hidden">
                <div className="flex flex-col" style={{ gap: VAO }}>
                  {fila.slice(0, cabem).map((i) => {
                    const acima = minutosDeEspera(i.espera_desde, agora) > prazo;
                    return (
                      <div key={`${i.origem}:${i.ref}`} data-atd-linha
                           className="flex items-center gap-3 rounded-lg border border-border bg-muted/30 px-3" style={{ height: ALTURA_LINHA }}>
                        <p className="flex min-w-0 flex-1 items-center gap-2 truncate text-sm font-semibold text-foreground">
                          {i.risco && <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" aria-label="Com risco" />}
                          <span className="truncate">{primeiroNome(i.nome)}</span>
                        </p>
                        <p className="hidden w-40 shrink-0 truncate text-xs text-muted-foreground sm:block">{i.onde || "—"}</p>
                        <p className={`hidden w-36 shrink-0 truncate text-xs sm:block ${i.responsavel_nome ? "text-muted-foreground" : "font-medium text-violet-400"}`}>
                          {i.responsavel_nome?.split(" ")[0] || "sem responsável"}
                        </p>
                        <p className={`w-24 shrink-0 text-right text-sm font-semibold tabular-nums ${acima ? "text-amber-400" : "text-foreground"}`}>
                          {esperaCurta(i.espera_desde, agora)}
                        </p>
                      </div>
                    );
                  })}
                  {sobra > 0 && cabem > 0 && (
                    <p className="flex items-center justify-center rounded-lg border border-dashed border-border text-sm font-semibold tabular-nums text-muted-foreground"
                       style={{ height: ALTURA_LINHA }}>
                      + {numero(sobra)}
                    </p>
                  )}
                  {d && total === 0 && (
                    <p className="py-6 text-center text-sm font-medium text-emerald-400">Ninguém esperando</p>
                  )}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
