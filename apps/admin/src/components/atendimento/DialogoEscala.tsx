// ─────────────────────────────────────────────────────────────────────────────
// A escala (jornada) de UM atendente (migração 20261238). Dias + horário, a
// partir de hoje ou de um dia futuro; nenhum dia marcado = sem escala.
// Fora da escala a pessoa não recebe nada novo e fica com o que tem.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { confirmar } from "@carbo/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApagarEscala, useDefinirEscala, useEscala } from "@/hooks/useAtendimentoEquipe";
import { DIAS_SEMANA, textoEscala } from "@/lib/escalaAtendente";

const dataBR = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${a.slice(2)}`; };
const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function DialogoEscala({ userId, nome, onFechar }: { userId: string; nome: string; onFechar: () => void }) {
  const q = useEscala(userId);
  const definir = useDefinirEscala();
  const apagar = useApagarEscala();
  const d = q.data;

  const [desde, setDesde] = useState("");
  const [dias, setDias] = useState<number[]>([]);
  const [diaTodo, setDiaTodo] = useState(false);
  const [inicio, setInicio] = useState("08:00");
  const [fim, setFim] = useState("17:00");
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    if (!d || pronto) return;
    const a = d.escala?.atual;
    setDesde(d.hoje);
    setDias(a?.dias ?? []);
    setDiaTodo(!!a && !a.hora_inicio);
    if (a?.hora_inicio) setInicio(a.hora_inicio);
    if (a?.hora_fim) setFim(a.hora_fim);
    setPronto(true);
  }, [d, pronto]);

  const semDias = dias.length === 0;
  const horaOk = semDias || diaTodo || (inicio && fim && inicio < fim);
  const valido = !!desde && (!d || desde >= d.hoje) && horaOk;

  const alternar = (dia: number) =>
    setDias((xs) => (xs.includes(dia) ? xs.filter((x) => x !== dia) : [...xs, dia].sort((a, b) => a - b)));

  const salvar = () => definir.mutate({
    userId, desde,
    dias: semDias ? null : dias,
    inicio: semDias || diaTodo ? null : inicio,
    fim: semDias || diaTodo ? null : fim,
  }, {
    onSuccess: () => { toast.success("Escala salva."); onFechar(); },
    onError: (e) => toast.error(erroDe(e)),
  });

  const desfazer = async (vigente: string, texto: string) => {
    if (!(await confirmar({ titulo: "Desfazer esta escala?", mensagem: `${texto}, a partir de ${dataBR(vigente)}`, confirmar: "Desfazer", perigo: true }))) return;
    apagar.mutate({ userId, desde: vigente }, { onError: (e) => toast.error(erroDe(e)) });
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Escala · {nome}</DialogTitle></DialogHeader>
        {q.error ? (
          <p className="text-sm text-destructive">Não foi possível ler a escala: {erroDe(q.error)}</p>
        ) : !d || !pronto ? (
          <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-muted/50 px-3 py-2 text-sm">
              <span className="font-medium">{textoEscala(d.escala?.atual)}</span>
              {d.escala?.atual && (
                <span className={d.no_horario ? "text-success" : "text-muted-foreground"}>
                  {d.no_horario ? "no horário agora" : "fora do horário agora"}
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Dias</Label>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dias da escala">
                {DIAS_SEMANA.map((x) => {
                  const on = dias.includes(x.dia);
                  return (
                    <button key={x.dia} type="button" aria-pressed={on} onClick={() => alternar(x.dia)}
                      className={`h-9 w-12 rounded-md border text-sm transition-colors ${on ? "border-carbo-green bg-carbo-green/10 font-medium text-carbo-green" : "text-muted-foreground hover:bg-muted"}`}>
                      {x.curto}
                    </button>
                  );
                })}
              </div>
              {semDias && <p className="text-xs text-muted-foreground">Sem escala</p>}
            </div>

            {!semDias && (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={diaTodo} onCheckedChange={setDiaTodo} aria-label="O dia todo" />
                  <span>O dia todo</span>
                </label>
                {!diaTodo && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="escala-inicio">Início</Label>
                      <Input id="escala-inicio" type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="escala-fim">Fim</Label>
                      <Input id="escala-fim" type="time" value={fim} onChange={(e) => setFim(e.target.value)}
                        className={inicio && fim && inicio >= fim ? "border-destructive" : ""} />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <Label>A partir de</Label>
              <DatePickerInput className="w-full" value={desde} onChange={setDesde} disablePast clearable={false} />
            </div>

            {d.historico.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">Vigências ({d.historico.length})</summary>
                <ul className="mt-2 space-y-1.5">
                  {d.historico.map((h) => (
                    <li key={h.vigente_desde} className="flex items-center gap-2 text-xs">
                      <span className="font-medium tabular-nums">desde {dataBR(h.vigente_desde)}</span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        {textoEscala(h)}{h.por_nome ? ` · ${h.por_nome}` : ""}
                      </span>
                      {h.vigente_desde > d.hoje && (
                        <Button variant="ghost" size="sm" className="h-7 text-destructive" disabled={apagar.isPending}
                          onClick={() => desfazer(h.vigente_desde, textoEscala(h))}>Desfazer</Button>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={salvar} disabled={!pronto || !valido || definir.isPending}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
