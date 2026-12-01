// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Feedback 1:1 (`/atendimento/feedbacks`). Etapa 9.5 de
// docs/atendimento-celula/PLANO.md, migração 20261246.
// Estado na URL: ?pessoa=<uuid> (o histórico dela) ?item=<id> (um 1:1, vindo do
//   aviso de ciência) ?registrar=1 (o diálogo de um 1:1 novo)
// ⚠️ Os números do diálogo e da pessoa são os do Painel da célula (4 semanas
//    fechadas); o registro guarda a FOTO deles no instante em que é salvo.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { useParamUrl, confirmar } from "@carbo/shell";
import { ArrowLeft, Handshake, Loader2, MoreHorizontal, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ProfileAvatar } from "@/components/ui/profile-avatar";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CartaoFeedback, ListaCombinados, TabelaNumeros, dataBR, hojeBR, type Feedback1a1,
} from "@/components/feedback/Feedback1a1Ui";
import {
  useListaFeedbacks, usePessoaFeedbacks, useSalvarFeedback, useExcluirFeedback, useMarcarAcao,
  type NovoFeedback, type PessoaLista,
} from "@/hooks/useFeedback1a1";

const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
const PAPEL: Record<string, string> = { atendente: "Atendente", lider: "Líder" };

function Proximo({ data }: { data: string | null }) {
  if (!data) return <span className="text-muted-foreground">—</span>;
  const atrasado = data < hojeBR();
  return <span className={atrasado ? "font-medium text-destructive" : ""}>{dataBR(data)}{atrasado ? " · atrasado" : ""}</span>;
}

export default function AtendimentoFeedbacks() {
  const [pessoa, setPessoa] = useParamUrl("pessoa", "");
  const [item, setItem] = useParamUrl("item", "");
  return pessoa || item
    ? <PaginaPessoa pessoa={pessoa || null} item={item || null}
        onPessoa={(p) => setPessoa(p)} onVoltar={() => { setPessoa(null); setItem(null); }} />
    : <Lista onAbrir={(p) => setPessoa(p)} />;
}

function Lista({ onAbrir }: { onAbrir: (id: string) => void }) {
  const q = useListaFeedbacks();
  return (
    <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-5">
      <CarboPageHeader icon={Handshake} title="Feedback 1:1" />
      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler a equipe: {erroDe(q.error)}
        </div>
      ) : !q.data ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : q.data.length === 0 ? (
        <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">Ninguém na equipe da célula.</div>
      ) : (
        <ul className="divide-y rounded-lg border">
          {q.data.map((p) => <LinhaPessoa key={p.user_id} p={p} onAbrir={() => onAbrir(p.user_id)} />)}
        </ul>
      )}
    </main>
  );
}

function LinhaPessoa({ p, onAbrir }: { p: PessoaLista; onAbrir: () => void }) {
  return (
    <li>
      <button type="button" onClick={onAbrir}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 lg:grid-cols-[minmax(0,1fr)_9rem_11rem_9rem]">
        <div className="flex min-w-0 items-center gap-3">
          <ProfileAvatar avatarUrl={p.avatar_url} fullName={p.nome} userId={p.user_id} size={32} />
          <div className="min-w-0">
            <div className="truncate font-medium">{p.nome}</div>
            <div className="text-xs text-muted-foreground">
              {p.papel ? PAPEL[p.papel] ?? p.papel : "Fora da equipe"}{p.ativo === false ? " · inativo" : ""}
            </div>
          </div>
        </div>
        <div className="hidden text-sm lg:block">
          <div className="text-xs text-muted-foreground">Último 1:1</div>
          {dataBR(p.ultimo_em)}
        </div>
        <div className="hidden text-sm lg:block">
          <div className="text-xs text-muted-foreground">Próximo</div>
          <Proximo data={p.proximo_em} />
        </div>
        <div className="flex flex-wrap justify-end gap-1">
          {p.acoes_abertas > 0 && <CarboBadge variant="info">{p.acoes_abertas} {p.acoes_abertas === 1 ? "combinado" : "combinados"}</CarboBadge>}
          {p.sem_ciencia > 0 && <CarboBadge variant="warning">{p.sem_ciencia} sem ciência</CarboBadge>}
          {p.total === 0 && <CarboBadge variant="outline">Nenhum 1:1</CarboBadge>}
        </div>
        <div className="col-span-2 flex gap-4 text-xs text-muted-foreground lg:hidden">
          <span>Último: {dataBR(p.ultimo_em)}</span>
          <span>Próximo: <Proximo data={p.proximo_em} /></span>
        </div>
      </button>
    </li>
  );
}

function PaginaPessoa({ pessoa, item, onPessoa, onVoltar }: {
  pessoa: string | null; item: string | null; onPessoa: (id: string) => void; onVoltar: () => void;
}) {
  const q = usePessoaFeedbacks(pessoa, item);
  const d = q.data;
  const [registrar, setRegistrar] = useParamUrl("registrar", "");
  const [editando, setEditando] = useState<Feedback1a1 | null>(null);
  const marcar = useMarcarAcao();
  const excluir = useExcluirFeedback();

  // Veio só pelo 1:1 (aviso de ciência): fixa a pessoa no endereço.
  useEffect(() => { if (!pessoa && d?.pessoa.user_id) onPessoa(d.pessoa.user_id); }, [pessoa, d?.pessoa.user_id, onPessoa]);
  // Rola até o 1:1 do aviso.
  useEffect(() => {
    if (item && d) document.getElementById(`fb-${item}`)?.scrollIntoView({ block: "center" });
  }, [item, d]);

  const onMarcar = (id: string, feita: boolean) =>
    marcar.mutate({ id, feita }, { onError: (e) => toast.error(erroDe(e)) });
  const apagar = async (f: Feedback1a1) => {
    if (!(await confirmar({ titulo: "Excluir este 1:1?", mensagem: `O registro de ${dataBR(f.data)} e os combinados dele saem.`, confirmar: "Excluir", perigo: true }))) return;
    excluir.mutate(f.id, { onSuccess: () => toast.success("1:1 excluído."), onError: (e) => toast.error(erroDe(e)) });
  };

  const abertos = (d?.feedbacks ?? []).flatMap((f) => f.acoes.filter((a) => !a.feita_em));

  return (
    <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onVoltar} aria-label="Voltar à equipe"><ArrowLeft className="h-4 w-4" /></Button>
          {d && <ProfileAvatar avatarUrl={d.pessoa.avatar_url} fullName={d.pessoa.nome} userId={d.pessoa.user_id} size={40} />}
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold">{d?.pessoa.nome ?? "Carregando…"}</h1>
            {d && <p className="text-xs text-muted-foreground">Feedback 1:1</p>}
          </div>
        </div>
        <Button onClick={() => setRegistrar("1")} disabled={!d}>
          <Plus className="mr-1.5 h-4 w-4" /><span>Registrar 1:1</span>
        </Button>
      </div>

      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler: {erroDe(q.error)}
        </div>
      ) : !d ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Últimas 4 semanas</h2>
            <TabelaNumeros numeros={d.contexto} />
          </section>

          {abertos.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold">Combinados em aberto</h2>
              <div className="rounded-lg border p-4">
                <ListaCombinados acoes={abertos} onMarcar={onMarcar} desabilitado={marcar.isPending} />
              </div>
            </section>
          )}

          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Histórico</h2>
            {d.feedbacks.length === 0 ? (
              <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">Nenhum 1:1 registrado.</div>
            ) : (
              <div className="space-y-3">
                {d.feedbacks.map((f) => (
                  <CartaoFeedback key={f.id} f={f} destaque={f.id === item}
                    onMarcar={onMarcar} marcando={marcar.isPending}
                    acoes={!f.ciente_em && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Mais ações"><MoreHorizontal className="h-4 w-4" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setEditando(f)}>Editar</DropdownMenuItem>
                          <DropdownMenuItem className="text-destructive" onSelect={() => setTimeout(() => apagar(f), 0)}>Excluir</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )} />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {d && (registrar === "1" || editando) && (
        <DialogoRegistro userId={d.pessoa.user_id} nome={d.pessoa.nome} editar={editando}
          onFechar={() => { setRegistrar(null); setEditando(null); }} />
      )}
    </main>
  );
}

type LinhaAcao = { chave: string; id: string | null; texto: string; prazo: string };
let seq = 0;
const novaLinha = (): LinhaAcao => ({ chave: `n${++seq}`, id: null, texto: "", prazo: "" });

function DialogoRegistro({ userId, nome, editar, onFechar }: {
  userId: string; nome: string; editar: Feedback1a1 | null; onFechar: () => void;
}) {
  const salvar = useSalvarFeedback();
  const [data, setData] = useState(editar?.data ?? hojeBR());
  const [fortes, setFortes] = useState(editar?.pontos_fortes ?? "");
  const [melhorar, setMelhorar] = useState(editar?.a_melhorar ?? "");
  const [privada, setPrivada] = useState(editar?.nota_privada ?? "");
  const [proximo, setProximo] = useState(editar?.proximo_em ?? "");
  const [acoes, setAcoes] = useState<LinhaAcao[]>(() =>
    editar?.acoes.length
      ? editar.acoes.map((a) => ({ chave: a.id, id: a.id, texto: a.texto, prazo: a.prazo ?? "" }))
      : [novaLinha()]);

  const mudar = (chave: string, campo: "texto" | "prazo", v: string) =>
    setAcoes((xs) => xs.map((x) => (x.chave === chave ? { ...x, [campo]: v } : x)));
  const tem = fortes.trim() || melhorar.trim() || acoes.some((a) => a.texto.trim());

  const enviar = () => {
    const f: NovoFeedback = {
      id: editar?.id ?? null, user_id: userId, data, pontos_fortes: fortes, a_melhorar: melhorar,
      nota_privada: privada, proximo_em: proximo, acoes: acoes.map(({ id, texto, prazo }) => ({ id, texto, prazo })),
    };
    salvar.mutate(f, {
      onSuccess: () => { toast.success(editar ? "1:1 atualizado." : "1:1 registrado."); onFechar(); },
      onError: (e) => toast.error(erroDe(e)),
    });
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{editar ? "Editar 1:1" : "Registrar 1:1"} · {nome}</DialogTitle></DialogHeader>
        <div className="min-w-0 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Data do 1:1</Label>
              <DatePickerInput value={data} onChange={(v) => setData(v || hojeBR())} clearable={false} disableFuture />
            </div>
            <div className="grid gap-1.5">
              <Label>Próximo 1:1</Label>
              <DatePickerInput value={proximo} onChange={setProximo} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fb-fortes">O que foi bem</Label>
            <Textarea id="fb-fortes" rows={3} maxLength={4000} value={fortes} onChange={(e) => setFortes(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fb-melhorar">O que melhorar</Label>
            <Textarea id="fb-melhorar" rows={3} maxLength={4000} value={melhorar} onChange={(e) => setMelhorar(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Combinados</Label>
            {acoes.map((a, i) => (
              <div key={a.chave} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_auto]">
                <Input value={a.texto} maxLength={500} placeholder={`Combinado ${i + 1}`} aria-label={`Combinado ${i + 1}`}
                  onChange={(e) => mudar(a.chave, "texto", e.target.value)} />
                <div className="col-span-2 row-start-2 grid sm:col-span-1 sm:row-start-auto">
                  <DatePickerInput value={a.prazo} onChange={(v) => mudar(a.chave, "prazo", v)} placeholder="Prazo" />
                </div>
                <Button variant="ghost" size="icon" aria-label="Tirar combinado"
                  onClick={() => setAcoes((xs) => (xs.length > 1 ? xs.filter((x) => x.chave !== a.chave) : [novaLinha()]))}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => setAcoes((xs) => [...xs, novaLinha()])}>
              <Plus className="mr-1 h-3.5 w-3.5" /><span>Combinado</span>
            </Button>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fb-privada">Nota privada</Label>
            <Textarea id="fb-privada" rows={2} maxLength={4000} value={privada} onChange={(e) => setPrivada(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={enviar} disabled={salvar.isPending || !tem}>
            {salvar.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}<span>Salvar</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
