/**
 * RETOMAR CONTATO — o dia em que alguém precisa voltar a falar com o cliente
 * (20261263, chamado do Atendimento de 08/12/2026).
 *
 * A partir do dia marcado a conversa fica FIXA no topo da lista até alguém do
 * time escrever para a pessoa (`fixarRetomadas`, em `lib/conversas.ts`). Com a
 * janela de 24 h fechada, o botão "Retomar atendimento" do campo de resposta
 * manda o modelo aprovado — e ele conta como contato (tem autor).
 *
 * ⚠️ O lembrete é da CONVERSA (número + cliente), para o time todo: quem marca
 * pode não ser quem retoma.
 * ⚠️ "Feito" não se grava: é a resposta de gente a partir do dia. Mensagem de
 * ANTES do dia não tira o lembrete.
 */
import { useState } from "react";
import { CalendarClock, Pin, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { useDefinirRetomada, useRetomadas } from "@/hooks/useConversas";
import {
  hojeBr, inicioDoDiaBr, retomadaFeita, retomadaVencida, rotuloDoDiaRetomar,
  type Conversa,
} from "@/lib/conversas";

const maisDias = (dia: string, n: number) =>
  new Date(inicioDoDiaBr(dia) + n * 86_400_000 + 12 * 3_600_000)
    .toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

const RAPIDOS = [
  { rotulo: "Amanhã", dias: 1 },
  { rotulo: "Em 3 dias", dias: 3 },
  { rotulo: "Em 7 dias", dias: 7 },
];

export function RetomarContato({ c, lugar = "painel" }: {
  c: Pick<Conversa, "numero_id" | "wa_id" | "ultima_resposta_em">;
  lugar?: "painel" | "topo";
}) {
  const { data } = useRetomadas(c.numero_id ?? null);
  const definir = useDefinirRetomada();
  const r = data?.porWa[c.wa_id] ?? null;
  const hoje = hojeBr();
  const feito = r ? retomadaFeita(r, c.ultima_resposta_em) : false;
  const vencida = r ? retomadaVencida(r, c.ultima_resposta_em, hoje) : false;
  const pendente = !!r && !feito;
  const topo = lugar === "topo";

  const [editando, setEditando] = useState(false);
  const [dia, setDia] = useState("");
  const [obs, setObs] = useState("");

  const abrir = () => {
    setDia(pendente ? r!.dia : maisDias(hoje, 1));
    setObs(pendente ? r!.obs ?? "" : "");
    setEditando(true);
  };

  const salvar = (d: string | null, motivo: string | null = d ? obs : null) => {
    if (!c.numero_id) return;
    definir.mutate({ numero_id: c.numero_id, wa_id: c.wa_id, dia: d, obs: d ? motivo : null }, {
      onSuccess: () => {
        setEditando(false);
        toast.success(d ? `Retomar contato ${rotuloDoDiaRetomar(d, hoje)}` : "Lembrete retirado");
      },
      onError: (e) => toast.error((e as Error).message),
    });
  };

  if (!c.numero_id) return null;

  const cabecalho = (
    <div className="flex items-center gap-1.5">
      {vencida
        ? <Pin className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        : <CalendarClock className={`h-3.5 w-3.5 shrink-0 ${
            pendente || editando ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`} />}
      <span className="text-[12px] font-medium">Retomar contato</span>
    </div>
  );

  // ── Escolher o dia (e o motivo) ───────────────────────────────────────────
  if (editando) {
    return (
      <div className={`space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5 ${
        topo ? "mt-1.5 max-w-sm" : ""}`} data-retomar>
        {cabecalho}
        <div className="grid grid-cols-3 gap-1.5">
          {RAPIDOS.map((q) => {
            const d = maisDias(hoje, q.dias);
            return (
              <button key={q.dias} type="button" onClick={() => setDia(d)}
                      className={`h-8 rounded-md border text-[11px] font-medium transition-colors ${
                        dia === d ? "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                  : "border-border bg-background text-foreground hover:bg-muted"}`}>
                {q.rotulo}
              </button>
            );
          })}
        </div>
        <DatePickerInput value={dia} onChange={setDia} disablePast clearable={false} className="w-full" />
        <Input value={obs} onChange={(e) => setObs(e.target.value)} maxLength={500}
               placeholder="Motivo (opcional)" aria-label="Motivo do retorno"
               className="h-8 text-xs" />
        <div className="grid grid-cols-2 gap-1.5">
          <Button size="sm" variant="outline" className="h-8 text-[11px]"
                  onClick={() => setEditando(false)}>
            Cancelar
          </Button>
          <Button size="sm" className="h-8 text-[11px]" disabled={!dia || definir.isPending}
                  onClick={() => salvar(dia)}>
            Salvar
          </Button>
        </div>
      </div>
    );
  }

  // ── Marcado e ainda não feito ─────────────────────────────────────────────
  if (pendente) {
    const rot = rotuloDoDiaRetomar(r!.dia, hoje);
    const data_ = new Date(inicioDoDiaBr(r!.dia) + 12 * 3_600_000)
      .toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit" });
    const titulo = vencida
      ? (r!.dia < hoje ? `Atrasado · desde ${rot}` : "Hoje")
      : rot.includes("/") ? data_ : `${rot.charAt(0).toUpperCase()}${rot.slice(1)} · ${data_}`;

    if (topo) {
      return (
        <div className={`mt-1.5 flex max-w-sm items-center gap-1.5 rounded-md border px-2 py-1 ${
          vencida ? "border-amber-500/50 bg-amber-500/10" : "border-amber-500/30 bg-amber-500/5"}`}>
          {vencida
            ? <Pin className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            : <CalendarClock className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />}
          <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-amber-700 dark:text-amber-300">
            Retomar: {titulo}{r!.obs ? ` · ${r!.obs}` : ""}
          </span>
          <button type="button" onClick={abrir}
                  className="shrink-0 text-[11px] text-muted-foreground hover:text-foreground hover:underline">
            Alterar
          </button>
          <button type="button" onClick={() => salvar(null)} disabled={definir.isPending}
                  aria-label="Tirar o lembrete"
                  className="shrink-0 rounded-sm p-0.5 text-muted-foreground hover:text-foreground">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      );
    }

    return (
      <div className={`space-y-2 rounded-lg border p-2.5 ${
        vencida ? "border-amber-500/60 bg-amber-500/10" : "border-amber-500/40 bg-amber-500/5"}`} data-retomar>
        {cabecalho}
        <div>
          <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">{titulo}</p>
          {r!.obs && <p className="mt-0.5 text-[12px] leading-snug text-foreground/90">{r!.obs}</p>}
          <p className="mt-0.5 text-[10px] text-muted-foreground">
            {r!.definido_por_nome ? `${r!.definido_por_nome.split(" ")[0]} · ` : ""}
            {new Date(r!.definido_em).toLocaleDateString("pt-BR")}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <Button size="sm" variant="outline" className="h-8 text-[11px]" onClick={abrir}>
            Alterar
          </Button>
          <Button size="sm" variant="outline" className="h-8 text-[11px]"
                  disabled={definir.isPending} onClick={() => salvar(null)}>
            Tirar lembrete
          </Button>
        </div>
      </div>
    );
  }

  // ── Sem lembrete: um clique marca ─────────────────────────────────────────
  if (topo) {
    return (
      <Button size="sm" variant="outline" onClick={abrir} className="mt-1.5 h-7 gap-1.5 text-[11px]">
        <CalendarClock className="h-3.5 w-3.5" /> Retomar contato
      </Button>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-border p-2.5" data-retomar>
      {cabecalho}
      {r && feito && (
        <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
          Contato retomado ({rotuloDoDiaRetomar(r.dia, hoje)})
        </p>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        {RAPIDOS.map((q) => (
          <Button key={q.dias} size="sm" variant="outline" className="h-8 text-[11px]"
                  disabled={definir.isPending}
                  onClick={() => salvar(maisDias(hoje, q.dias), null)}>
            {q.rotulo}
          </Button>
        ))}
        <Button size="sm" variant="outline" className="h-8 text-[11px]" onClick={abrir}>
          Outro dia…
        </Button>
      </div>
    </div>
  );
}
