// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Ao vivo: a EVOLUÇÃO do "esperando" (20261288). Uma barra
// por dia: com quantos clientes esperando o dia FECHOU (a última foto até o fim
// do horário de atendimento), a parte acima do tempo dos alertas em âmbar, e o
// pico do dia na dica.
// ⚠️ A série começou em 21/12/2026: com menos de dois dias a seção não aparece
// (uma barra só não é evolução).
// ─────────────────────────────────────────────────────────────────────────────
import { ErroDeLeitura } from "@carbo/shell";
import { useSerieEsperando } from "@/hooks/useAoVivo";

const diaCurto = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function SerieEsperando() {
  const q = useSerieEsperando(14);
  if (q.error) return <ErroDeLeitura erro={q.error} tentar={() => q.refetch()} o="a evolução do esperando" compacto />;
  const d = q.data;
  if (!d || d.dias.length < 2) return null;
  const max = Math.max(1, ...d.dias.map((x) => x.fechou));
  return (
    <section className="space-y-2" data-serie-esperando>
      <h2 className="text-sm font-semibold text-muted-foreground">Esperando ao fim do dia</h2>
      <div className="rounded-lg border p-3">
        <div className="flex h-24 items-end gap-1.5" role="img"
          aria-label={`Clientes esperando ao fim de cada dia: ${d.dias.map((x) => `${diaCurto(x.dia)} ${x.fechou}`).join(", ")}`}>
          {d.dias.map((x) => {
            const alto = Math.round((x.fechou / max) * 100);
            const acima = x.fechou > 0 ? Math.round((Math.min(x.fechou_acima, x.fechou) / x.fechou) * 100) : 0;
            return (
              <div key={x.dia} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                data-dica={`${diaCurto(x.dia)}${x.dia === d.hoje ? " (até agora)" : ""} · fechou com ${x.fechou} · ${x.fechou_acima} além do tempo · pico ${x.pico}`}>
                <span className="text-[10px] tabular-nums text-muted-foreground">{x.fechou}</span>
                <div className="flex w-full max-w-10 flex-col justify-end overflow-hidden rounded-sm bg-muted"
                  style={{ height: `${Math.max(4, alto)}%` }}>
                  <div className="w-full bg-amber-500/80" style={{ height: `${acima}%` }} />
                  <div className="w-full flex-1 bg-primary/60" />
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex gap-1.5">
          {d.dias.map((x) => (
            <span key={x.dia} className={`min-w-0 flex-1 truncate text-center text-[10px] tabular-nums ${x.dia === d.hoje ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
              {diaCurto(x.dia)}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
