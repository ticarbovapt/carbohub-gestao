// ─────────────────────────────────────────────────────────────────────────────
// As metas da semana — da EQUIPE (userId nulo) ou de UMA pessoa (migração 20261237).
// Na pessoa, campo vazio = vale o da equipe (o valor dela aparece no campo, apagado).
// Vale a partir desta semana ou da próxima; o passado é julgado pela meta de então.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDefinirMeta, useMetaLida, type LinhaMeta } from "@/hooks/useMetasAtendente";
import { CAMPOS_META, fmtMeta, lerNumero, type CampoMeta, type ValoresMeta } from "@/lib/metaAtendente";

const diaMes = (iso: string) => { const [, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}`; };
const texto = (v: number | null | undefined) => (v == null ? "" : String(v).replace(".", ","));

export function DialogoMetas({ userId, nome, onFechar }: { userId: string | null; nome?: string; onFechar: () => void }) {
  const q = useMetaLida(userId);
  const definir = useDefinirMeta();
  const d = q.data;
  const [desde, setDesde] = useState<"atual" | "proxima">("atual");
  const [valores, setValores] = useState<Record<CampoMeta, string> | null>(null);

  // A linha que vale na semana escolhida (a da pessoa ou a da equipe) preenche o formulário.
  const base: LinhaMeta | null = d
    ? (desde === "proxima" ? (userId ? d.propria_proxima : d.equipe_proxima) : (userId ? d.propria : d.equipe))
    : null;
  const equipe: LinhaMeta | null = d ? (desde === "proxima" ? d.equipe_proxima : d.equipe) : null;
  useEffect(() => {
    if (!d) return;
    const v = {} as Record<CampoMeta, string>;
    for (const c of CAMPOS_META) v[c.campo] = texto(base?.[c.campo]);
    setValores(v);
  }, [d, desde]); // eslint-disable-line react-hooks/exhaustive-deps

  const lidos = useMemo(() => {
    if (!valores) return null;
    const out: ValoresMeta = {};
    for (const c of CAMPOS_META) {
      const n = lerNumero(valores[c.campo]);
      if (n === "invalido") return null;
      out[c.campo] = n;
    }
    return out;
  }, [valores]);

  const salvar = () => {
    if (!d || !lidos) return;
    definir.mutate({ userId, desde: desde === "proxima" ? d.proxima_semana : d.semana_atual, valores: lidos }, {
      onSuccess: () => { toast.success("Metas salvas."); onFechar(); },
      onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
    });
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>{userId ? `Metas de ${nome ?? "atendente"}` : "Metas da equipe"}</DialogTitle></DialogHeader>
        {q.error ? (
          <div className="text-sm text-destructive">Não foi possível ler as metas: {q.error instanceof Error ? q.error.message : String(q.error)}</div>
        ) : !d || !valores ? (
          <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="meta-desde">A partir de</Label>
              <Select value={desde} onValueChange={(v) => setDesde(v as "atual" | "proxima")}>
                <SelectTrigger id="meta-desde" className="w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="atual">Esta semana ({diaMes(d.semana_atual)})</SelectItem>
                  <SelectItem value="proxima">Próxima semana ({diaMes(d.proxima_semana)})</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="divide-y rounded-lg border">
              {CAMPOS_META.map((c) => {
                const n = lerNumero(valores[c.campo]);
                return (
                  <div key={c.campo} className="flex items-center justify-between gap-3 px-3 py-2">
                    <Label htmlFor={`meta-${c.campo}`} className="font-normal">{c.rotulo}</Label>
                    <Input id={`meta-${c.campo}`} inputMode="decimal" className={`h-8 w-28 text-right tabular-nums ${n === "invalido" ? "border-destructive" : ""}`}
                      value={valores[c.campo]}
                      placeholder={userId && equipe?.[c.campo] != null ? fmtMeta(c.campo, equipe[c.campo]) : "—"}
                      onChange={(e) => setValores({ ...valores, [c.campo]: e.target.value })} />
                  </div>
                );
              })}
            </div>
            {d.historico.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">Vigências ({d.historico.length})</summary>
                <ul className="mt-2 space-y-1.5">
                  {d.historico.map((h) => (
                    <li key={h.vigente_desde} className="text-xs">
                      <span className="font-medium tabular-nums">desde {diaMes(h.vigente_desde)}</span>
                      <span className="text-muted-foreground">
                        {" · "}
                        {CAMPOS_META.filter((c) => h.valores[c.campo] != null)
                          .map((c) => `${c.curto} ${fmtMeta(c.campo, h.valores[c.campo])}`).join(" · ") || (userId ? "a da equipe" : "sem metas")}
                        {h.por_nome ? ` · ${h.por_nome}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={salvar} disabled={!lidos || definir.isPending}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
