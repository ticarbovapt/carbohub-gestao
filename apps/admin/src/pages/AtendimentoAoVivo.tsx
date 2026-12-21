// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Ao vivo (`/atendimento/ao-vivo`, migração 20261236).
// O que espera resposta AGORA (WhatsApp dos números da célula, Mercado Livre e
// Shopee), quem está com o quê, e os ALERTAS do gestor (sininho e celular).
// E a PRODUÇÃO do dia por pessoa (`ProducaoDoDia`, migração 20261285).
// Estado na URL: ?pessoa=<id>|sem &item=<origem:ref> (o item que o alerta abriu)
// &producao=ontem
// ⚠️ "Esperando" é a régua da Minha fila — ela mora no banco
// (`carbo_atend_esperando`), a tela só desenha.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useMemo, useState } from "react";
import { intervaloDoAtalho, useParamUrl } from "@carbo/shell";
import { Bell, BellOff, ExternalLink, Loader2, Radio, ShieldAlert, UserX, X } from "lucide-react";
import { toast } from "sonner";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ProducaoDoDia } from "@/components/atendimento/ProducaoDoDia";
import { SerieEsperando } from "@/components/atendimento/SerieEsperando";
import { linkDoItem } from "@/hooks/useEscalados";
import {
  useAoVivo, useDefinirAlertas, useTransferirAoVivo,
  type AoVivo, type AtendenteAoVivo, type ConfigAlertas, type ItemAoVivo,
} from "@/hooks/useAoVivo";
import { useDistribuicao } from "@/hooks/useAtendimentoEquipe";
import { usePresencaEquipe } from "@/hooks/usePresencaEquipe";
import { rotuloPresenca, type RotuloPresenca } from "@/lib/presencaAtendimento";
import { JornadaDaEquipe } from "@/components/atendimento/JornadaDaEquipe";
import { useJornadaEquipe } from "@/hooks/useJornadaEquipe";
import { jornadaDeHoje, type JornadaLinha } from "@/lib/jornadaAtendimento";
import { fmtMinutos } from "@/lib/producaoAtendimento";

function duracao(iso: string | null, agora: number) {
  if (!iso) return "—";
  const min = Math.max(0, Math.round((agora - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h${min % 60 ? ` ${min % 60}` : ""}`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}
const minutos = (iso: string | null, agora: number) =>
  iso ? (agora - new Date(iso).getTime()) / 60000 : 0;
const rotuloMin = (m: number) => (m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`);
const erro = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

const SITUACAO: Record<AtendenteAoVivo["situacao"], { rotulo: string; cor: string }> = {
  disponivel: { rotulo: "Disponível", cor: "bg-emerald-500" },
  pausado: { rotulo: "Em pausa", cor: "bg-amber-500" },
  ausente: { rotulo: "Ausente", cor: "bg-slate-400" },
  fora_horario: { rotulo: "Fora do horário", cor: "bg-slate-300" },
};
const AUSENCIA: Record<string, string> = { folga: "Folga", ferias: "Férias", atestado: "Atestado", outro: "Ausente" };

export default function AtendimentoAoVivo() {
  const q = useAoVivo();
  // A carga é a MESMA conta da coluna "Abertos" da Equipe, que é a que a
  // distribuição usa para parar de mandar. Sem ela, o limite não é julgado.
  const dist = useDistribuicao();
  // Quem está com o app Atendimento aberto agora (20261290). Leitura auxiliar.
  const presenca = usePresencaEquipe(intervaloDoAtalho("today").from, true).data ?? null;
  // A jornada de HOJE de cada um (20261291), para o cartão. Leitura auxiliar.
  const hojeBr = intervaloDoAtalho("today").from;
  const jornadaHoje = useJornadaEquipe(hojeBr, hojeBr).data ?? null;
  const d = q.data;
  const [pessoa, setPessoa] = useParamUrl("pessoa", "");
  const [item, setItem] = useParamUrl("item", "");
  const [configAberta, setConfigAberta] = useState(false);
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => { if (d) setAgora(Date.now()); }, [d]);

  // O alerta abre com ?item=<origem>:<ref>; leva a lista até ele.
  useEffect(() => {
    if (!item || !d) return;
    const el = document.querySelector(`[data-item="${CSS.escape(item)}"]`);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [item, d]);

  const fila = useMemo(() => {
    if (!d) return [];
    if (pessoa === "sem") return d.fila.filter((i) => !i.responsavel);
    if (pessoa) return d.fila.filter((i) => i.responsavel === pessoa);
    return d.fila;
  }, [d, pessoa]);

  const nomePessoa = pessoa === "sem" ? "Sem dono"
    : d?.atendentes.find((a) => a.user_id === pessoa)?.nome
      ?? d?.fora_da_equipe.find((a) => a.user_id === pessoa)?.nome ?? null;

  return (
    <div className="p-4 md:p-6">
      <div className="mx-auto max-w-[1400px] space-y-5">
        <CarboPageHeader
          title="Ao vivo"
          icon={Radio}
          actions={d ? (
            <Button variant="outline" size="sm" className="h-9 gap-2" onClick={() => setConfigAberta(true)}>
              {d.config.ativo ? <Bell className="h-4 w-4 text-emerald-600" /> : <BellOff className="h-4 w-4 text-muted-foreground" />}
              <span>Alertas {d.config.ativo ? "ligados" : "desligados"}</span>
            </Button>
          ) : undefined}
        />

        {q.error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            Não foi possível ler: {q.error instanceof Error ? q.error.message : String(q.error)}
          </div>
        ) : q.isLoading || !d ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <>
            <Resumo d={d} agora={agora} onSemDono={() => setPessoa(pessoa === "sem" ? null : "sem")} semDonoAtivo={pessoa === "sem"} />

            <section className="space-y-2">
              <h2 className="text-sm font-semibold text-muted-foreground">Equipe agora</h2>
              {d.atendentes.length === 0 && d.fora_da_equipe.length === 0 ? (
                <div className="rounded-lg border p-4 text-sm text-muted-foreground">Ninguém na equipe da célula.</div>
              ) : (
                <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,15rem),1fr))]">
                  {d.atendentes.map((a) => (
                    <CartaoAtendente key={a.user_id} a={a} agora={agora} meta={d.config.espera_min}
                      carga={dist.data ? (dist.data.cargas[a.user_id] ?? 0) : null} cargaFalhou={!!dist.error}
                      presenca={rotuloPresenca(presenca, a.user_id, agora)}
                      jornada={jornadaDeHoje(jornadaHoje, a.user_id)}
                      ativo={pessoa === a.user_id} onClick={() => setPessoa(pessoa === a.user_id ? null : a.user_id)} />
                  ))}
                  {d.fora_da_equipe.map((f) => (
                    <button key={f.user_id} type="button" onClick={() => setPessoa(pessoa === f.user_id ? null : f.user_id)}
                      className={`rounded-lg border border-dashed p-3 text-left text-sm transition-colors hover:bg-muted/50 ${pessoa === f.user_id ? "ring-2 ring-primary" : ""}`}>
                      <p className="font-medium">{f.nome ?? "Sem nome"}</p>
                      <p className="text-xs text-muted-foreground">Fora da equipe</p>
                      <p className="mt-2 tabular-nums"><strong>{f.esperando}</strong> esperando · há {duracao(f.mais_antiga, agora)}</p>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <ProducaoDoDia />

            <JornadaDaEquipe pessoa={pessoa} onPessoa={setPessoa} />

            <SerieEsperando />

            <section className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-muted-foreground">
                  Esperando resposta <span className="tabular-nums">({pessoa ? fila.length : d.fila_total})</span>
                </h2>
                {nomePessoa && (
                  <button type="button" onClick={() => setPessoa(null)}
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs text-primary hover:bg-primary/20">
                    {nomePessoa}<X className="h-3 w-3" />
                  </button>
                )}
              </div>
              {fila.length === 0 ? (
                <div className="rounded-lg border p-6 text-sm text-muted-foreground">Ninguém esperando.</div>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {fila.map((i) => (
                    <LinhaFila key={`${i.origem}:${i.ref}`} i={i} d={d} agora={agora}
                      destaque={item === `${i.origem}:${i.ref}`} onVisto={() => setItem(null)} />
                  ))}
                </ul>
              )}
              {!pessoa && d.fila_total > d.fila.length && (
                <p className="text-xs text-muted-foreground tabular-nums">Mostrando {d.fila.length} de {d.fila_total}.</p>
              )}
            </section>
          </>
        )}
      </div>

      {d && configAberta && (
        <ConfigDialog config={d.config} destinatarios={d.destinatarios} onClose={() => setConfigAberta(false)} />
      )}
    </div>
  );
}

function Resumo({ d, agora, onSemDono, semDonoAtivo }: { d: AoVivo; agora: number; onSemDono: () => void; semDonoAtivo: boolean }) {
  const r = d.resumo;
  const cartao = "rounded-lg border p-3";
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <div className={cartao}>
        <p className="text-xs text-muted-foreground">Esperando</p>
        <p className="text-2xl font-semibold tabular-nums">{r.esperando}</p>
      </div>
      <div className={`${cartao} ${r.acima > 0 ? "border-amber-500/40 bg-amber-500/5" : ""}`}>
        <p className="text-xs text-muted-foreground">Há mais de {rotuloMin(d.config.espera_min)}</p>
        <p className={`text-2xl font-semibold tabular-nums ${r.acima > 0 ? "text-amber-600" : ""}`}>{r.acima}</p>
      </div>
      <button type="button" onClick={onSemDono}
        className={`${cartao} text-left transition-colors hover:bg-muted/50 ${r.sem_dono > 0 ? "border-violet-500/40" : ""} ${semDonoAtivo ? "ring-2 ring-primary" : ""}`}>
        <p className="text-xs text-muted-foreground">Sem dono</p>
        <p className="text-2xl font-semibold tabular-nums">{r.sem_dono}</p>
      </button>
      <div className={`${cartao} ${r.risco > 0 ? "border-red-500/40 bg-red-500/5" : ""}`}>
        <p className="text-xs text-muted-foreground">Com risco</p>
        <p className={`text-2xl font-semibold tabular-nums ${r.risco > 0 ? "text-red-600" : ""}`}>{r.risco}</p>
      </div>
      <div className={`${cartao} col-span-2 lg:col-span-1`}>
        <p className="text-xs text-muted-foreground">Mais antiga</p>
        <p className="text-2xl font-semibold tabular-nums">{r.mais_antiga ? duracao(r.mais_antiga, agora) : "—"}</p>
      </div>
    </div>
  );
}

function CartaoAtendente({ a, agora, meta, carga, cargaFalhou, presenca, jornada, ativo, onClick }: {
  a: AtendenteAoVivo; agora: number; meta: number; carga: number | null; cargaFalhou: boolean;
  presenca: RotuloPresenca | null; jornada: JornadaLinha | null; ativo: boolean; onClick: () => void;
}) {
  const s = SITUACAO[a.situacao];
  const atrasado = a.acima > 0;
  const cheio = a.capacidade != null && carga != null && carga >= a.capacidade;
  return (
    <button type="button" onClick={onClick}
      className={`rounded-lg border p-3 text-left transition-colors hover:bg-muted/50 ${atrasado ? "border-amber-500/40" : ""} ${ativo ? "ring-2 ring-primary" : ""}`}>
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-semibold">
          {a.avatar_url ? <img src={a.avatar_url} alt="" className="h-full w-full object-cover" /> : (a.nome ?? "?").slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{a.nome ?? "Sem nome"}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className={`h-2 w-2 rounded-full ${s.cor}`} />
            {a.situacao === "ausente" && a.ausencia ? AUSENCIA[a.ausencia] ?? s.rotulo
              : a.situacao === "pausado" && a.pausado_desde ? `${s.rotulo} há ${duracao(a.pausado_desde, agora)}` : s.rotulo}
          </p>
          {presenca && (
            <p data-presenca={presenca.online ? "online" : "fora"}
               className={`truncate text-xs ${!presenca.online && a.situacao === "disponivel" ? "text-amber-600" : "text-muted-foreground"}`}>
              {presenca.texto}
            </p>
          )}
        </div>
        {a.risco > 0 && <ShieldAlert className="h-4 w-4 shrink-0 text-red-600" aria-label="Com risco" />}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div>
          <p className={`text-lg font-semibold tabular-nums ${atrasado ? "text-amber-600" : ""}`}>{a.esperando}</p>
          <p className="text-[11px] text-muted-foreground">esperando</p>
        </div>
        <div>
          <p className="text-lg font-semibold tabular-nums">{a.em_atendimento}</p>
          <p className="text-[11px] text-muted-foreground">em atend.</p>
        </div>
        <div>
          <p className="text-lg font-semibold tabular-nums">{a.casos}</p>
          <p className="text-[11px] text-muted-foreground">casos abertos</p>
        </div>
      </div>
      <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
        {a.mais_antiga && (
          <p className={minutos(a.mais_antiga, agora) > meta ? "text-amber-600" : ""}>Espera mais antiga: {duracao(a.mais_antiga, agora)}</p>
        )}
        <p>Última resposta: {a.ultima_resposta ? `há ${duracao(a.ultima_resposta, agora)}` : "—"}</p>
        {jornada?.prevista_min != null && jornada.medida && (jornada.decorrida_min ?? 0) > 0 && (
          <p data-jornada-hoje>
            Jornada {jornada.escala_inicio}–{jornada.escala_fim}: app {(jornada.online_min ?? 0) > 0 ? fmtMinutos(jornada.online_min) : "0 min"} de {fmtMinutos(jornada.decorrida_min)}
          </p>
        )}
        {a.capacidade != null && (carga != null || cargaFalhou) && (
          <p className={cheio ? "text-violet-600" : ""}>{cheio ? "No limite" : "Abertos"}: {carga ?? "—"} de {a.capacidade}</p>
        )}
      </div>
    </button>
  );
}

function LinhaFila({ i, d, agora, destaque, onVisto }: {
  i: ItemAoVivo; d: AoVivo; agora: number; destaque: boolean; onVisto: () => void;
}) {
  const transferir = useTransferirAoVivo();
  const espera = minutos(i.espera_desde, agora);
  const acima = espera > d.config.espera_min;
  const disponiveis = d.atendentes;

  const trocar = (valor: string) => {
    const para = valor === "sem" ? null : valor;
    if (para === i.responsavel) return;
    transferir.mutate({ origem: i.origem, ref: i.ref, para, esperado: i.responsavel }, {
      onSuccess: (r) => {
        if (r.ok) toast.success(para ? `Passado para ${r.responsavel_nome ?? "a pessoa"}.` : "Ficou sem dono.");
        else toast.error(`Mudou enquanto você olhava: agora está com ${r.responsavel_nome ?? "ninguém"}.`);
        if (destaque) onVisto();
      },
      onError: erro,
    });
  };

  return (
    <li data-item={`${i.origem}:${i.ref}`}
      className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center ${destaque ? "bg-primary/5 ring-2 ring-inset ring-primary/40" : ""}`}>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {i.risco && (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-600">
              <ShieldAlert className="h-3 w-3" />Risco
            </span>
          )}
          <span className="font-medium">{i.nome ?? "Sem nome"}</span>
          <span className="text-xs text-muted-foreground">{i.onde}</span>
        </div>
        {i.texto && <p className="line-clamp-2 break-words text-sm text-muted-foreground">{i.texto}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <span className={`w-24 text-sm tabular-nums ${acima ? "font-medium text-amber-600" : "text-muted-foreground"}`}>
          {duracao(i.espera_desde, agora)}
        </span>
        <Select value={i.responsavel ?? "sem"} onValueChange={trocar} disabled={transferir.isPending}>
          <SelectTrigger className="h-8 w-44 text-sm" aria-label="Responsável">
            {i.responsavel ? <SelectValue /> : <span className="flex items-center gap-1.5 text-violet-600"><UserX className="h-3.5 w-3.5" />Sem dono</span>}
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="sem">Sem dono</SelectItem>
            {i.responsavel && !disponiveis.some((a) => a.user_id === i.responsavel) && (
              <SelectItem value={i.responsavel}>{i.responsavel_nome ?? "Fora da equipe"}</SelectItem>
            )}
            {disponiveis.map((a) => (
              <SelectItem key={a.user_id} value={a.user_id}>
                {a.nome ?? "Sem nome"}{a.situacao !== "disponivel" ? ` · ${SITUACAO[a.situacao].rotulo.toLowerCase()}` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
          <a href={linkDoItem(i.origem, i.ref)}><ExternalLink className="h-3.5 w-3.5" /><span>Abrir</span></a>
        </Button>
      </div>
    </li>
  );
}

const ESPERA_OPCOES = [15, 30, 60, 120, 240];
const REPETIR_OPCOES = [30, 60, 120, 240, 480];

function ConfigDialog({ config, destinatarios, onClose }: {
  config: ConfigAlertas; destinatarios: AoVivo["destinatarios"]; onClose: () => void;
}) {
  const definir = useDefinirAlertas();
  const [c, setC] = useState({
    ativo: config.ativo, espera_min: config.espera_min, repetir_min: config.repetir_min,
    risco: config.risco, so_no_horario: config.so_no_horario,
  });
  const linha = "flex items-center justify-between gap-4 py-2";
  const salvar = () => definir.mutate(c, {
    onSuccess: () => { toast.success(c.ativo ? "Alertas ligados." : "Alertas desligados."); onClose(); },
    onError: erro,
  });
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Alertas</DialogTitle></DialogHeader>
        <div className="divide-y text-sm">
          <label className={linha}>
            <span className="font-medium">Alertas ligados</span>
            <Switch checked={c.ativo} onCheckedChange={(v) => setC({ ...c, ativo: v })} />
          </label>
          <div className={linha}>
            <span>Cliente esperando há mais de</span>
            <Select value={String(c.espera_min)} onValueChange={(v) => setC({ ...c, espera_min: Number(v) })}>
              <SelectTrigger className="h-8 w-28"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Array.from(new Set([...ESPERA_OPCOES, c.espera_min])).sort((a, b) => a - b)
                  .map((m) => <SelectItem key={m} value={String(m)}>{rotuloMin(m)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className={linha}>
            <span>Repetir o resumo a cada</span>
            <Select value={String(c.repetir_min)} onValueChange={(v) => setC({ ...c, repetir_min: Number(v) })}>
              <SelectTrigger className="h-8 w-28"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Array.from(new Set([...REPETIR_OPCOES, c.repetir_min])).sort((a, b) => a - b)
                  .map((m) => <SelectItem key={m} value={String(m)}>{rotuloMin(m)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <label className={linha}>
            <span>Avisar mensagem de risco (Procon, Reclame Aqui, golpe…)</span>
            <Switch checked={c.risco} onCheckedChange={(v) => setC({ ...c, risco: v })} />
          </label>
          <label className={linha}>
            <span>Só no horário de atendimento</span>
            <Switch checked={c.so_no_horario} onCheckedChange={(v) => setC({ ...c, so_no_horario: v })} />
          </label>
          <div className="py-2">
            <p className="text-muted-foreground">Recebem</p>
            <p>{destinatarios.length ? destinatarios.map((p) => p.nome ?? "Sem nome").join(", ") : "Ninguém"}</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={salvar} disabled={definir.isPending}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
