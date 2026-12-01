// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → CSAT (`/atendimento/csat`). A pesquisa de satisfação
// depois do atendimento (migração 20261228, docs/atendimento-celula/PLANO.md,
// Etapa 7b). O painel é o MESMO componente da aba CSAT do Atendimento.
//
// Estado na URL: ?de=&ate= ?atendente=<uuid> ?numero= ?ver=notas (Notas baixas,
// `components/csat/NotasBaixas.tsx`, com ?situacao= ?pagina= ?nota=<id>).
// ⚠️ Ligar/desligar a pesquisa é da gestão (`carbo_atend_csat_config_definir`).
// ─────────────────────────────────────────────────────────────────────────────
import { useParamUrl, confirmar, intervaloDoAtalho } from "@carbo/shell";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PeriodoFiltro, type Periodo } from "@/components/ui/PeriodoFiltro";
import { CsatResumoPainel } from "@/components/csat/CsatResumo";
import { NotasBaixas } from "@/components/csat/NotasBaixas";
import { useCsatResumo, useLigarCsat } from "@/hooks/useCsat";
import { useNotasBaixasATratar } from "@/hooks/useCsatNotasBaixas";

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const ATENDIMENTO = "https://atendimento.carbohub.com.br";
const erroDe = (e: unknown) => (e instanceof Error ? e.message : (e as { message?: string })?.message ?? String(e));

export default function AtendimentoCsat() {
  const padrao = intervaloDoAtalho("30d");
  const [deUrl, setDe] = useParamUrl("de", padrao.from);
  const [ateUrl, setAte] = useParamUrl("ate", padrao.to);
  const [de, ate] = DIA.test(deUrl) && DIA.test(ateUrl)
    ? (deUrl <= ateUrl ? [deUrl, ateUrl] : [ateUrl, deUrl])
    : [padrao.from, padrao.to];
  const [atendente, setAtendente] = useParamUrl("atendente", "");
  const [numero] = useParamUrl("numero", "");
  const [verUrl, setVer] = useParamUrl("ver", "");
  const ver = verUrl === "notas" ? "notas" : "resumo";
  const [, setNota] = useParamUrl("nota", "");
  const aTratar = useNotasBaixasATratar();

  // A mesma consulta do painel (o cache é compartilhado): daqui saem a equipe e o interruptor.
  const q = useCsatResumo(de, ate, atendente || null, numero || null);
  const ligar = useLigarCsat();
  const ativo = q.data?.config.ativo ?? false;

  const trocar = async (v: boolean) => {
    if (v) {
      const nums = (q.data?.config.numeros ?? []).map((n) => n.rotulo).join(", ") || "o número da pesquisa";
      const ok = await confirmar({
        titulo: "Ligar a pesquisa de satisfação?",
        mensagem: `Quem for atendido em ${nums} recebe a pergunta depois que a conversa for marcada como resolvida.`,
        confirmar: "Ligar",
      });
      if (!ok) return;
    }
    ligar.mutate(v, {
      onSuccess: () => toast.success(v ? "Pesquisa ligada." : "Pesquisa desligada."),
      onError: (e) => toast.error(erroDe(e)),
    });
  };

  return (
    <div className="p-4 md:p-6">
      <div className="mx-auto max-w-[1400px] space-y-4">
        <CarboPageHeader
          title="CSAT"
          icon={Star}
          actions={q.data?.gestor ? (
            <label className="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm">
              <Switch checked={ativo} disabled={ligar.isPending || !q.data} onCheckedChange={(v) => void trocar(v)} />
              Pesquisa {ativo ? "ligada" : "desligada"}
            </label>
          ) : undefined}
        />
        {(q.data?.gestor || aTratar.data != null) && (
          <div className="flex flex-wrap gap-1 rounded-lg border p-1 w-fit">
            {([["resumo", "Resumo"], ["notas", "Notas baixas"]] as const).map(([id, rotulo]) => (
              <button key={id} type="button"
                onClick={() => { setVer(id === "resumo" ? null : id); setNota(null); }}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${ver === id ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
                <span>{rotulo}</span>
                {id === "notas" && !!aTratar.data && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[10px] font-semibold text-white tabular-nums">{aTratar.data}</span>
                )}
              </button>
            ))}
          </div>
        )}
        {ver === "notas" ? <NotasBaixas /> : (<>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodoFiltro value={{ from: de, to: ate }} onChange={(p: Periodo) => { setDe(p.from); setAte(p.to); }}
            longos disableFuture className="w-full sm:w-auto" />
          {q.data?.gestor && (
            <Select value={atendente || "todos"} onValueChange={(v) => setAtendente(v === "todos" ? "" : v)}>
              <SelectTrigger className="h-9 w-full text-sm sm:w-56" aria-label="Atendente"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Toda a célula</SelectItem>
                {q.data.equipe.map((m) => <SelectItem key={m.id} value={m.id}>{m.nome ?? "Sem nome"}</SelectItem>)}
                {atendente && !q.data.equipe.some((m) => m.id === atendente) && <SelectItem value={atendente}>Fora da equipe</SelectItem>}
              </SelectContent>
            </Select>
          )}
        </div>
        <CsatResumoPainel de={de} ate={ate} atendente={atendente || null} numero={numero || null}
          linkConversa={(n, w) => `${ATENDIMENTO}/conversas?${new URLSearchParams({ numero: n, de: w }).toString()}`}
          onAtendente={(id) => setAtendente(id)} />
        </>)}
      </div>
    </div>
  );
}
