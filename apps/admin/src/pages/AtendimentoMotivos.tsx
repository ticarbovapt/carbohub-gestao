// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Motivos (`/atendimento/motivos`). Do que os clientes
// trataram e como terminou, a partir da classificação feita ao resolver a
// conversa (migração 20261244, Etapa 9.3 de docs/atendimento-celula/PLANO.md).
// Estado na URL: ?de=&ate= ?atendente=<uuid> ?lista=1 (o diálogo da lista)
// ⚠️ Ligar a classificação e editar a lista é da gestão (as funções recusam o resto).
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { useParamUrl, confirmar, intervaloDoAtalho } from "@carbo/shell";
import { ListChecks, Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PeriodoFiltro, type Periodo } from "@/components/ui/PeriodoFiltro";
import { cn } from "@/lib/utils";
import {
  useResumoMotivos, useDefinirConfigMotivos, useSalvarItemMotivo,
  type ItemLista, type ResumoMotivos,
} from "@/hooks/useMotivos";

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

function Cartao({ titulo, valor, sub }: { titulo: string; valor: string; sub?: string }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-xs text-muted-foreground">{titulo}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{valor}</p>
      {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Barra({ rotulo, total, maior, detalhe }: { rotulo: string; total: number; maior: number; detalhe?: string }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate">{rotulo}</span>
        <span className="shrink-0 tabular-nums font-medium">{total}</span>
      </div>
      <div className="h-2 rounded-full bg-muted">
        <div className="h-2 rounded-full bg-primary" style={{ width: `${maior > 0 ? (total / maior) * 100 : 0}%` }} />
      </div>
      {detalhe && <p className="text-xs text-muted-foreground">{detalhe}</p>}
    </div>
  );
}

export default function AtendimentoMotivos() {
  const padrao = intervaloDoAtalho("30d");
  const [deUrl, setDe] = useParamUrl("de", padrao.from);
  const [ateUrl, setAte] = useParamUrl("ate", padrao.to);
  const [de, ate] = DIA.test(deUrl) && DIA.test(ateUrl)
    ? (deUrl <= ateUrl ? [deUrl, ateUrl] : [ateUrl, deUrl])
    : [padrao.from, padrao.to];
  const [atendente, setAtendente] = useParamUrl("atendente", "");
  const [listaUrl, setLista] = useParamUrl("lista", "");

  const q = useResumoMotivos(de, ate, atendente || null);
  const d = q.data;
  const config = useDefinirConfigMotivos();

  const ligar = async (v: boolean) => {
    if (v && !(await confirmar({
      titulo: "Pedir motivo e desfecho ao resolver?",
      mensagem: "Ao marcar uma conversa como resolvida, quem atende escolhe do que o cliente tratou e como terminou.",
      confirmar: "Ligar",
    }))) return;
    config.mutate({ ativo: v }, {
      onSuccess: () => toast.success(v ? "Classificação ligada." : "Classificação desligada."),
      onError: (e) => toast.error(erroDe(e)),
    });
  };

  const maiorMotivo = Math.max(0, ...(d?.motivos ?? []).map((m) => m.total));
  const maiorDesfecho = Math.max(0, ...(d?.desfechos ?? []).map((m) => m.total));
  const semClassificar = d ? d.resolvidas - d.classificadas : 0;

  return (
    <div className="p-4 md:p-6">
      <div className="mx-auto max-w-[1400px] space-y-4">
        <CarboPageHeader
          title="Motivos"
          icon={ListChecks}
          actions={d ? (
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm">
                <Switch checked={d.config.ativo} disabled={config.isPending} onCheckedChange={(v) => void ligar(v)} />
                {d.config.ativo ? "Pedindo ao resolver" : "Desligado"}
              </label>
              {d.config.ativo && (
                <label className="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm">
                  <Switch checked={d.config.obrigatoria} disabled={config.isPending}
                    onCheckedChange={(v) => config.mutate({ obrigatoria: v }, { onError: (e) => toast.error(erroDe(e)) })} />
                  Obrigatório
                </label>
              )}
              <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => setLista("1")}>
                <Pencil className="h-3.5 w-3.5" /><span>Editar lista</span>
              </Button>
            </div>
          ) : undefined}
        />

        <div className="flex flex-wrap items-center gap-2">
          <PeriodoFiltro value={{ from: de, to: ate }} onChange={(p: Periodo) => { setDe(p.from); setAte(p.to); }}
            longos disableFuture className="w-full sm:w-auto" />
          {d && (
            <Select value={atendente || "todos"} onValueChange={(v) => setAtendente(v === "todos" ? "" : v)}>
              <SelectTrigger className="h-9 w-full text-sm sm:w-56" aria-label="Atendente"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Toda a célula</SelectItem>
                {d.por_atendente.map((p) => <SelectItem key={p.id} value={p.id}>{p.nome ?? "Sem nome"}</SelectItem>)}
                {atendente && !d.por_atendente.some((p) => p.id === atendente) && <SelectItem value={atendente}>Atendente</SelectItem>}
              </SelectContent>
            </Select>
          )}
        </div>

        {q.error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            Não foi possível ler: {erroDe(q.error)}
          </div>
        ) : !d ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Cartao titulo="Resolvidas" valor={String(d.resolvidas)} />
              <Cartao titulo="Classificadas" valor={pct(d.classificadas, d.resolvidas)} sub={`${d.classificadas} de ${d.resolvidas}`} />
              <Cartao titulo="Sem classificar" valor={String(Math.max(0, semClassificar))} />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="rounded-lg border p-4">
                <h2 className="mb-3 text-sm font-semibold">Do que o cliente tratou</h2>
                {d.motivos.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhum atendimento classificado no período.</p>
                ) : (
                  <div className="space-y-3">
                    {d.motivos.map((m) => (
                      <Barra key={m.id} rotulo={m.rotulo} total={m.total} maior={maiorMotivo}
                        detalhe={(m.desfechos ?? []).map((x) => `${x.rotulo} ${x.total}`).join(" · ")} />
                    ))}
                  </div>
                )}
              </section>
              <section className="rounded-lg border p-4">
                <h2 className="mb-3 text-sm font-semibold">Como terminou</h2>
                {d.desfechos.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhum atendimento classificado no período.</p>
                ) : (
                  <div className="space-y-3">
                    {d.desfechos.map((m) => <Barra key={m.id} rotulo={m.rotulo} total={m.total} maior={maiorDesfecho} />)}
                  </div>
                )}
              </section>
            </div>

            <section className="rounded-lg border">
              <h2 className="border-b px-4 py-3 text-sm font-semibold">Por atendente</h2>
              {d.por_atendente.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">Ninguém resolveu conversa no período.</p>
              ) : (
                <ul className="divide-y">
                  {d.por_atendente.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => setAtendente(p.id)}
                        className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-left text-sm hover:bg-muted/50">
                        <span className="min-w-0 flex-1 truncate font-medium">{p.nome ?? "Sem nome"}</span>
                        <span className="tabular-nums text-muted-foreground">{p.resolvidas} resolvidas</span>
                        <span className={cn("whitespace-nowrap text-right tabular-nums",
                          p.resolvidas - p.classificadas > 0 ? "text-amber-600" : "text-muted-foreground")}>
                          {pct(p.classificadas, p.resolvidas)} classificadas
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      <EditarLista aberta={listaUrl === "1"} resumo={d ?? null} onFechar={() => setLista(null)} />
    </div>
  );
}

function LinhaItem({ item }: { item: ItemLista }) {
  const salvar = useSalvarItemMotivo();
  const [editando, setEditando] = useState(false);
  const [rotulo, setRotulo] = useState(item.rotulo);
  const gravar = () => salvar.mutate({ id: item.id, tipo: item.tipo, rotulo }, {
    onSuccess: () => setEditando(false),
    onError: (e) => toast.error(erroDe(e)),
  });
  return (
    <li className="flex items-center gap-2 py-1.5">
      {editando ? (
        <>
          <Input value={rotulo} maxLength={80} onChange={(e) => setRotulo(e.target.value)} className="h-8 flex-1"
            onKeyDown={(e) => { if (e.key === "Enter") gravar(); if (e.key === "Escape") setEditando(false); }} autoFocus />
          <Button size="sm" className="h-8" disabled={salvar.isPending || !rotulo.trim()} onClick={gravar}>Salvar</Button>
        </>
      ) : (
        <>
          <span className={cn("min-w-0 flex-1 truncate text-sm", !item.ativo && "text-muted-foreground line-through")}>{item.rotulo}</span>
          <button type="button" className="text-xs text-muted-foreground hover:text-foreground"
            onClick={() => { setRotulo(item.rotulo); setEditando(true); }}>Renomear</button>
          <Switch checked={item.ativo} disabled={salvar.isPending} aria-label={`${item.rotulo} na lista`}
            onCheckedChange={(v) => salvar.mutate({ id: item.id, tipo: item.tipo, rotulo: item.rotulo, ativo: v },
              { onError: (e) => toast.error(erroDe(e)) })} />
        </>
      )}
    </li>
  );
}

function NovoItem({ tipo }: { tipo: "motivo" | "desfecho" }) {
  const salvar = useSalvarItemMotivo();
  const [rotulo, setRotulo] = useState("");
  const criar = () => salvar.mutate({ id: null, tipo, rotulo }, {
    onSuccess: () => setRotulo(""),
    onError: (e) => toast.error(erroDe(e)),
  });
  return (
    <div className="flex items-center gap-2 pt-2">
      <Input value={rotulo} maxLength={80} placeholder={tipo === "motivo" ? "Novo motivo" : "Novo desfecho"}
        onChange={(e) => setRotulo(e.target.value)} className="h-8 flex-1"
        onKeyDown={(e) => { if (e.key === "Enter" && rotulo.trim()) criar(); }} />
      <Button size="sm" variant="outline" className="h-8 gap-1" disabled={salvar.isPending || !rotulo.trim()} onClick={criar}>
        <Plus className="h-3.5 w-3.5" /><span>Adicionar</span>
      </Button>
    </div>
  );
}

function EditarLista({ aberta, resumo, onFechar }: { aberta: boolean; resumo: ResumoMotivos | null; onFechar: () => void }) {
  const itens = resumo?.itens ?? [];
  return (
    <Dialog open={aberta} onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Lista de motivos e desfechos</DialogTitle></DialogHeader>
        <div className="grid min-w-0 grid-cols-1 gap-6 md:grid-cols-2">
          {(["motivo", "desfecho"] as const).map((tipo) => (
            <section key={tipo} className="min-w-0">
              <h3 className="mb-1 text-sm font-semibold">{tipo === "motivo" ? "Motivos" : "Desfechos"}</h3>
              <ul className="divide-y">
                {itens.filter((i) => i.tipo === tipo).map((i) => <LinhaItem key={i.id} item={i} />)}
              </ul>
              <NovoItem tipo={tipo} />
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
