// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Dimensionamento (`/atendimento/dimensionamento`).
// Quantos atendentes cada dia × hora pede, pelo que chegou nas últimas semanas
// (WhatsApp da célula + ML/Shopee), contra a escala cadastrada na Equipe
// (migração 20261247, Etapa 9.6 de docs/atendimento-celula/PLANO.md).
// Estado na URL: ?semanas=N ?ver=chegadas ?parametros=1
// ⚠️ A conta mora no banco (`carbo_atend_dimensionamento`); a tela só desenha.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useParamUrl } from "@carbo/shell";
import { Gauge, Loader2, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  useDimensionamento, useSalvarParametrosDim,
  type CelulaDim, type Dimensionamento, type ParametrosDim,
} from "@/hooks/useDimensionamento";

const DIAS = ["", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const DIAS_LONGOS = ["", "segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
const num = (v: number, casas = 1) => v.toLocaleString("pt-BR", { maximumFractionDigits: casas });
const dataBR = (d: string) => d.split("-").reverse().join("/");
const decimal = (t: string) => Number(t.replace(",", "."));

function Cartao({ titulo, valor, sub, alerta }: { titulo: string; valor: string; sub?: string; alerta?: boolean }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-xs text-muted-foreground">{titulo}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums", alerta && "text-amber-600 dark:text-amber-400")}>{valor}</p>
      {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** As horas que aparecem: do horário de atendimento, mais qualquer hora com chegada ou escala. */
function horasVisiveis(d: Dimensionamento): number[] {
  const usadas = d.grade.filter((c) => c.whats + c.mkt > 0 || c.escalados > 0 || c.no_horario).map((c) => c.hora);
  if (!usadas.length) return Array.from({ length: 11 }, (_, i) => i + 8);
  const ini = Math.min(...usadas), fim = Math.max(...usadas);
  return Array.from({ length: fim - ini + 1 }, (_, i) => i + ini);
}

function Celula({ c, ver }: { c: CelulaDim; ver: "escala" | "chegadas" }) {
  const chegadas = c.whats + c.mkt;
  const titulo =
    `${DIAS_LONGOS[c.dia]} ${String(c.hora).padStart(2, "0")}h · ${num(c.whats)} WhatsApp + ${num(c.mkt)} marketplace por semana` +
    ` · ${num(c.carga_min)} min de trabalho · precisa ${c.precisa} · escala ${num(c.escalados)}`;
  if (ver === "chegadas") {
    return (
      <td title={titulo} className={cn("border px-1 py-1.5 text-center tabular-nums", !c.no_horario && "bg-muted/40 text-muted-foreground")}>
        {chegadas > 0 ? num(chegadas) : ""}
      </td>
    );
  }
  const falta = c.falta > 0;
  const sobra = c.precisa === 0 && c.escalados >= 1;
  return (
    <td title={titulo}
        className={cn("border px-1 py-1.5 text-center tabular-nums",
          falta ? "bg-destructive/15 font-semibold text-destructive"
            : sobra ? "text-muted-foreground"
            : c.precisa > 0 ? "bg-primary/10" : "",
          !c.no_horario && !falta && "bg-muted/40")}>
        {c.precisa > 0 || c.escalados > 0 ? (
          <span>{c.precisa}<span className="text-muted-foreground"> / {num(c.escalados)}</span></span>
        ) : ""}
      </td>
  );
}

function Parametros({ aberto, onFechar, atual }: { aberto: boolean; onFechar: () => void; atual: ParametrosDim }) {
  const salvar = useSalvarParametrosDim();
  const [f, setF] = useState({
    rodada: String(atual.min_por_rodada), mkt: String(atual.min_por_item_mkt),
    ocupacao: String(atual.ocupacao_pct), semanas: String(atual.semanas),
  });
  useEffect(() => {
    if (aberto) setF({
      rodada: String(atual.min_por_rodada).replace(".", ","), mkt: String(atual.min_por_item_mkt).replace(".", ","),
      ocupacao: String(atual.ocupacao_pct), semanas: String(atual.semanas),
    });
  }, [aberto, atual]);
  const enviar = () => {
    salvar.mutate({
      min_por_rodada: decimal(f.rodada), min_por_item_mkt: decimal(f.mkt),
      ocupacao_pct: Math.round(decimal(f.ocupacao)), semanas: Math.round(decimal(f.semanas)),
    }, {
      onSuccess: () => { toast.success("Parâmetros salvos."); onFechar(); },
      onError: (e) => toast.error(erroDe(e)),
    });
  };
  return (
    <Dialog open={aberto} onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Parâmetros</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="dim-rodada">Minutos por atendimento no WhatsApp (estimado)</Label>
            <Input id="dim-rodada" inputMode="decimal" value={f.rodada} onChange={(e) => setF({ ...f, rodada: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="dim-mkt">Minutos por mensagem no Mercado Livre e na Shopee (estimado)</Label>
            <Input id="dim-mkt" inputMode="decimal" value={f.mkt} onChange={(e) => setF({ ...f, mkt: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="dim-ocup">Ocupação (%)</Label>
              <Input id="dim-ocup" inputMode="numeric" value={f.ocupacao} onChange={(e) => setF({ ...f, ocupacao: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="dim-sem">Semanas de base</Label>
              <Input id="dim-sem" inputMode="numeric" value={f.semanas} onChange={(e) => setF({ ...f, semanas: e.target.value })} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={enviar} disabled={salvar.isPending}>
            {salvar.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}<span>Salvar</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function AtendimentoDimensionamento() {
  const [semUrl, setSemanas] = useParamUrl("semanas", "");
  const [ver, setVer] = useParamUrl("ver", "escala");
  const [paramUrl, setParam] = useParamUrl("parametros", "");
  const semanas = /^\d+$/.test(semUrl) ? Math.min(12, Math.max(1, Number(semUrl))) : null;

  const q = useDimensionamento(semanas);
  const d = q.data;
  const horas = useMemo(() => (d ? horasVisiveis(d) : []), [d]);
  const mapa = useMemo(() => {
    const m = new Map<string, CelulaDim>();
    d?.grade.forEach((c) => m.set(`${c.dia}:${c.hora}`, c));
    return m;
  }, [d]);
  const visao: "escala" | "chegadas" = ver === "chegadas" ? "chegadas" : "escala";
  const t = d?.totais;
  const semEscala = d?.pessoas.filter((p) => p.sem_escala) ?? [];

  return (
    <div className="p-4 md:p-6">
      <div className="mx-auto max-w-[1400px] space-y-4">
        <CarboPageHeader
          title="Dimensionamento"
          icon={Gauge}
          actions={d ? (
            <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => setParam("1")}>
              <SlidersHorizontal className="h-3.5 w-3.5" /><span>Parâmetros</span>
            </Button>
          ) : undefined}
        />

        <div className="flex flex-wrap items-center gap-2">
          <Select value={String(semanas ?? d?.parametros.semanas ?? 4)} onValueChange={(v) => setSemanas(v)}>
            <SelectTrigger className="h-9 w-full text-sm sm:w-48" aria-label="Semanas de base"><SelectValue /></SelectTrigger>
            <SelectContent>
              {[1, 2, 4, 6, 8, 12].map((n) => (
                <SelectItem key={n} value={String(n)}>{n === 1 ? "Última semana" : `Últimas ${n} semanas`}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="inline-flex rounded-md border p-0.5" role="tablist" aria-label="O que mostrar">
            {([["escala", "Precisa / escala"], ["chegadas", "Chegadas"]] as const).map(([v, r]) => (
              <button key={v} type="button" role="tab" aria-selected={visao === v}
                      onClick={() => setVer(v === "escala" ? "" : v)}
                      className={cn("rounded px-3 py-1.5 text-sm", visao === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                {r}
              </button>
            ))}
          </div>
          {d && <span className="text-sm text-muted-foreground">{dataBR(d.de)} a {dataBR(d.ate)}</span>}
        </div>

        {q.error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            Não foi possível ler: {erroDe(q.error)}
          </div>
        ) : !d || !t ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Cartao titulo="Chegadas por semana" valor={num(t.chegadas_semana_whats + t.chegadas_semana_mkt, 0)}
                      sub={`${num(t.chegadas_semana_whats, 0)} WhatsApp · ${num(t.chegadas_semana_mkt, 0)} marketplace`} />
              <Cartao titulo="Pico" valor={t.pico && t.pico.precisa > 0 ? `${t.pico.precisa} ${t.pico.precisa === 1 ? "pessoa" : "pessoas"}` : "—"}
                      sub={t.pico && t.pico.precisa > 0 ? `${DIAS_LONGOS[t.pico.dia]}, ${String(t.pico.hora).padStart(2, "0")}h` : undefined} />
              <Cartao titulo="Horas-pessoa por semana" valor={`${num(t.horas_pessoa_precisa, 0)} / ${num(t.horas_pessoa_escala)}`}
                      sub="precisa / escala" />
              <Cartao titulo="Horas sem gente suficiente" valor={String(t.horas_descobertas)} alerta={t.horas_descobertas > 0}
                      sub={`${t.horas_descobertas_no_horario} no horário de atendimento`} />
            </div>

            <section className="rounded-lg border">
              <div className="overflow-x-auto" data-quadro-rolavel>
                <table className="w-full min-w-[560px] border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr>
                      <th className="w-14 border-b px-2 py-2 text-left font-medium text-muted-foreground">Hora</th>
                      {[1, 2, 3, 4, 5, 6, 7].map((dia) => (
                        <th key={dia} className={cn("border-b px-1 py-2 text-center font-medium",
                          !d.horario.dias.includes(dia) && "text-muted-foreground")}>{DIAS[dia]}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {horas.map((h) => (
                      <tr key={h}>
                        <th scope="row" className="border-r px-2 py-1.5 text-left font-normal tabular-nums text-muted-foreground">
                          {String(h).padStart(2, "0")}h
                        </th>
                        {[1, 2, 3, 4, 5, 6, 7].map((dia) => {
                          const c = mapa.get(`${dia}:${h}`);
                          return c ? <Celula key={dia} c={c} ver={visao} /> : <td key={dia} className="border" />;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-3 py-2 text-xs text-muted-foreground">
                {visao === "escala" ? (
                  <>
                    <span>precisa / na escala</span>
                    <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-destructive/30" />falta gente</span>
                    <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-primary/20" />coberto</span>
                    <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-muted" />fora do horário</span>
                  </>
                ) : <span>média por semana</span>}
                <span className="ml-auto">
                  {num(d.parametros.min_por_rodada)} min por atendimento · {num(d.parametros.min_por_item_mkt)} min no marketplace · ocupação {d.parametros.ocupacao_pct}%
                </span>
              </div>
            </section>

            <section className="rounded-lg border p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Escala da equipe</h2>
                <Link to="/atendimento/equipe" className="text-sm text-primary hover:underline">Equipe</Link>
              </div>
              {d.pessoas.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum atendente ativo.</p>
              ) : (
                <ul className="divide-y">
                  {d.pessoas.map((p) => (
                    <li key={p.user_id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
                      <span>{p.nome}</span>
                      {p.sem_escala ? (
                        <span className="text-amber-600 dark:text-amber-400">sem escala · fora da conta</span>
                      ) : (
                        <span className="tabular-nums text-muted-foreground">
                          {(p.dias ?? []).map((x) => DIAS[x]).join(" ")} · {p.hora_inicio ?? d.horario.hora_inicio}–{p.hora_fim ?? d.horario.hora_fim}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {semEscala.length > 0 && (
                <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                  {semEscala.length} {semEscala.length === 1 ? "pessoa sem escala" : "pessoas sem escala"}: cadastre na Equipe para entrar na conta.
                </p>
              )}
            </section>

            <Parametros aberto={paramUrl === "1"} onFechar={() => setParam("")} atual={d.parametros} />
          </>
        )}
      </div>
    </div>
  );
}
