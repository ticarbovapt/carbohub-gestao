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

  const [editando, setEditando] = useState(false);
  const [dia, setDia] = useState("");
  const [obs, setObs] = useState("");

  const abrir = () => {
    setDia(pendente ? r!.dia : maisDias(hoje, 1));
    setObs(pendente ? r!.obs ?? "" : "");
    setEditando(true);
  };

  const salvar = (d: string | null) => {
    if (!c.numero_id) return;
    definir.mutate({ numero_id: c.numero_id, wa_id: c.wa_id, dia: d, obs: d ? obs : null }, {
      onSuccess: () => {
        setEditando(false);
        toast.success(d ? `Retomar contato ${rotuloDoDiaRetomar(d, hoje)}` : "Lembrete retirado");
      },
      onError: (e) => toast.error((e as Error).message),
    });
  };

  if (!c.numero_id) return null;

  if (editando) {
    return (
      <div className={`space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 ${
        lugar === "topo" ? "mt-1.5 max-w-sm" : ""}`}>
        <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
          <CalendarClock className="h-3.5 w-3.5" /> Retomar contato em
        </p>
        <div className="flex flex-wrap gap-1">
          {RAPIDOS.map((q) => {
            const d = maisDias(hoje, q.dias);
            return (
              <button key={q.dias} type="button" onClick={() => setDia(d)}
                      className={`rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
                        dia === d ? "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                  : "border-border text-muted-foreground hover:text-foreground"}`}>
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

  if (pendente) {
    const rot = rotuloDoDiaRetomar(r!.dia, hoje);
    const quando = rot.includes("/") ? `em ${rot}` : rot;
    return (
      <div className={`rounded-lg border px-3 py-2 ${
        vencida ? "border-amber-500/50 bg-amber-500/10" : "border-amber-500/25 bg-amber-500/5"} ${
        lugar === "topo" ? "mt-1.5 max-w-sm" : ""}`}>
        <div className="flex items-center gap-1.5">
          {vencida
            ? <Pin className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            : <CalendarClock className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />}
          <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-amber-700 dark:text-amber-300">
            {vencida && r!.dia < hoje ? `Retomar · desde ${rot}` : `Retomar ${quando}`}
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
        {r!.obs && <p className="mt-1 text-[11px] leading-snug text-foreground/80">{r!.obs}</p>}
        <p className="mt-0.5 text-[10px] text-muted-foreground">
          {r!.definido_por_nome ? `${r!.definido_por_nome.split(" ")[0]} · ` : ""}
          {new Date(r!.definido_em).toLocaleDateString("pt-BR")}
        </p>
      </div>
    );
  }

  return (
    <button type="button" onClick={abrir}
            className={`flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground ${
              lugar === "topo" ? "mt-1.5" : "w-full"}`}>
      <CalendarClock className="h-3.5 w-3.5 shrink-0" />
      {r && feito
        ? <span className="truncate">Contato retomado ({rotuloDoDiaRetomar(r.dia, hoje)}) · marcar outro dia</span>
        : "Retomar contato em…"}
    </button>
  );
}
