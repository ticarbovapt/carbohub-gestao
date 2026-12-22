// ─────────────────────────────────────────────────────────────────────────────
// Admin → E-commerce → Disparos (`/ecommerce/disparos`). Campanha de WhatsApp:
// um modelo aprovado na Meta para um público (migração 20261299, função
// `whatsapp-disparo`). O que sai aparece nas Conversas do Atendimento.
//
// Estado na URL: ?novo=1 (formulário) · ?disparo=<id> (um disparo aberto, com
// ?situacao= e ?pagina= das pessoas).
// ⚠️ A tela não decide público nem trava: quem decide é o banco. Criar grava o
// RASCUNHO com a foto do público; só o "Iniciar" (com confirmação) envia.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, FileSpreadsheet, Loader2, Pause, Play, Plus, RefreshCw, RotateCcw, Search, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { CaixaTabela, ErroDeLeitura, confirmar, numero as fmtNumero, useParamUrl } from "@carbo/shell";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  ORIGENS, PUBLICOS, RITMO_MAXIMO, RITMO_PADRAO, SITUACOES, STATUS, faltaNasVariaveis, limiteDoNumero, motivoLegivel, paramsDoPublico,
  csvDasPessoas, duracao, motivoDaRecusa, nomeTecnico, podeReenviarDepois, statusDoModelo, variaveisNumeradas, previaDoTexto, previsao, progresso, ritmoValido, rotuloDaSituacao, rotuloDoPublico, variaveisIniciais,
  type OrigemVar, type Publico, type StatusDisparo, type VarDisparo,
} from "@/lib/disparos";
import {
  PESSOAS_POR_PAGINA, lerTodasAsPessoas, useAcaoDisparo, useCriarDisparo, useCriarModelo, useModelosDaConta, useDisparo, useDisparos, useModelos, useNumerosWa, usePessoas,
  usePrevia, useTestarDisparo, type DisparoDetalhe, type NumeroWa,
} from "@/hooks/useDisparos";

const ATENDIMENTO = "https://atendimento.carbohub.com.br";
const NUMERO_PADRAO = "1255756280958635";   // CarboZé (o número dos avisos e das ofertas)

const dataHora = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : "—");

function Selo({ status }: { status: StatusDisparo }) {
  const s = STATUS[status] ?? STATUS.rascunho;
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${s.classe}`}>{s.rotulo}</span>;
}

function Balao({ texto }: { texto: string }) {
  return (
    <div className="rounded-xl bg-muted/40 p-4">
      <div className="ml-auto max-w-sm whitespace-pre-wrap break-words rounded-lg rounded-tr-sm bg-emerald-100 px-3 py-2 text-sm text-emerald-950 shadow-sm dark:bg-emerald-900/60 dark:text-emerald-50">
        {texto || "—"}
      </div>
    </div>
  );
}

export default function Disparos() {
  const [novo, setNovo] = useParamUrl("novo", "");
  const [aberto, setAberto] = useParamUrl("disparo", "");
  if (aberto) return <UmDisparo id={aberto} voltar={() => setAberto(null)} />;
  if (novo) return <NovoDisparo cancelar={() => setNovo(null)} criado={(id) => { setNovo(null); setAberto(id); }} />;
  return <Lista />;
}

// ── A lista ─────────────────────────────────────────────────────────────────
function Lista() {
  const q = useDisparos();
  const [abaUrl, setAba] = useParamUrl("aba", "");
  const aba = abaUrl === "modelos" ? "modelos" : "disparos";
  const [novoModelo, setNovoModelo] = useState(false);
  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-4 md:p-6">
      <CarboPageHeader
        title="Disparos" icon={Send}
        actions={aba === "modelos"
          ? <Button onClick={() => setNovoModelo(true)}><Plus className="mr-1.5 h-4 w-4" />Novo modelo</Button>
          : <Button asChild><Link to="?novo=1"><Plus className="mr-1.5 h-4 w-4" />Novo disparo</Link></Button>}
      />
      <div className="flex w-fit gap-1 rounded-lg border p-1">
        {([["disparos", "Disparos"], ["modelos", "Modelos"]] as const).map(([id, rotulo]) => (
          <button
            key={id} type="button" onClick={() => setAba(id === "disparos" ? null : id)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${aba === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >{rotulo}</button>
        ))}
      </div>
      {aba === "modelos" ? <Modelos novo={novoModelo} fecharNovo={() => setNovoModelo(false)} />
        : q.error ? <ErroDeLeitura erro={q.error} tentar={() => q.refetch()} o="os disparos" />
        : q.isLoading ? <Skeleton className="h-40 w-full" />
        : !q.data?.length ? (
          <div className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">Nenhum disparo ainda.</div>
        ) : (
          <div className="rounded-xl border bg-card">
            <CaixaTabela className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Disparo</th>
                    <th className="px-4 py-2.5 font-medium">Público</th>
                    <th className="px-4 py-2.5 font-medium">Situação</th>
                    <th className="px-4 py-2.5 text-right font-medium">Enviados</th>
                    <th className="px-4 py-2.5 text-right font-medium">Falharam</th>
                    <th className="px-4 py-2.5 font-medium">Criado</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {q.data.map((d) => (
                    <tr key={d.id} className="hover:bg-muted/40">
                      <td className="px-4 py-3">
                        <Link to={`?disparo=${d.id}`} className="font-medium hover:underline">{d.nome}</Link>
                        <span className="block text-xs text-muted-foreground">{d.modelo_nome} · {d.numero ?? d.numero_id}</span>
                      </td>
                      <td className="px-4 py-3">{rotuloDoPublico(d.publico, d.publico_params)}</td>
                      <td className="px-4 py-3"><Selo status={d.status} /></td>
                      <td className="px-4 py-3 text-right tabular-nums">{fmtNumero(d.enviados)} de {fmtNumero(d.total)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{fmtNumero(d.falharam)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{dataHora(d.criado_em)}{d.criado_por_nome ? ` · ${d.criado_por_nome}` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CaixaTabela>
          </div>
        )}
    </div>
  );
}

// ── Os modelos da conta e o envio de um novo para a Meta analisar ───────────
function Modelos({ novo, fecharNovo }: { novo: boolean; fecharNovo: () => void }) {
  const numeros = useNumerosWa();
  const [numeroUrl, setNumero] = useParamUrl("numero", "");
  const numeroId = numeroUrl || (numeros.data?.find((n) => n.phone_number_id === NUMERO_PADRAO) ?? numeros.data?.[0])?.phone_number_id || "";
  const q = useModelosDaConta(numeroId);
  const [aberto, setAberto] = useState<string | null>(null);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={numeroId} onValueChange={(v) => setNumero(v === NUMERO_PADRAO ? null : v)}>
          <SelectTrigger className="w-72" aria-label="Número"><SelectValue placeholder="Número" /></SelectTrigger>
          <SelectContent>
            {(numeros.data ?? []).map((n) => <SelectItem key={n.phone_number_id} value={n.phone_number_id}>{rotuloNumero(n)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="ghost" size="sm" onClick={() => q.refetch()} disabled={q.isFetching || !numeroId}>
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${q.isFetching ? "animate-spin" : ""}`} />Atualizar
        </Button>
      </div>
      {q.error ? <ErroDeLeitura erro={q.error} tentar={() => q.refetch()} o="os modelos da Meta" />
        : q.isLoading || !q.data ? <Skeleton className="h-40 w-full" />
        : q.data.length === 0 ? <div className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">Nenhum modelo nesta conta.</div>
        : (
          <div className="rounded-xl border bg-card">
            <CaixaTabela className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Modelo</th>
                    <th className="px-4 py-2.5 font-medium">Categoria</th>
                    <th className="px-4 py-2.5 font-medium">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {q.data.map((m) => {
                    const chave = `${m.nome}|${m.idioma}`;
                    const st = statusDoModelo(m.status);
                    return (
                      <tr key={chave} className="align-top">
                        <td className="px-4 py-3">
                          <button type="button" className="font-medium hover:underline" onClick={() => setAberto(aberto === chave ? null : chave)} aria-expanded={aberto === chave}>
                            {m.nome}
                          </button>
                          {m.idioma !== "pt_BR" && <span className="ml-2 text-xs text-muted-foreground">{m.idioma}</span>}
                          {aberto === chave && <div className="mt-2 max-w-xl"><Balao texto={m.texto ?? ""} /></div>}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{m.categoria === "MARKETING" ? "Marketing" : m.categoria === "UTILITY" ? "Utilidade" : m.categoria ?? "—"}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${st.classe}`}>{st.rotulo}</span>
                          {motivoDaRecusa(m.motivo_recusa) && <span className="mt-1 block text-xs text-muted-foreground">{motivoDaRecusa(m.motivo_recusa)}</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CaixaTabela>
          </div>
        )}
      {novo && <NovoModelo numeroId={numeroId} fechar={fecharNovo} />}
    </>
  );
}

function NovoModelo({ numeroId, fechar }: { numeroId: string; fechar: () => void }) {
  const [nome, setNome] = useState("");
  const [categoria, setCategoria] = useState<"MARKETING" | "UTILITY">("MARKETING");
  const [corpo, setCorpo] = useState("");
  const [rodape, setRodape] = useState("");
  const [exemplos, setExemplos] = useState<Record<string, string>>({});
  const vars = variaveisNumeradas(corpo);
  const criar = useCriarModelo();
  const enviar = async () => {
    try {
      const r = await criar.mutateAsync({ numero_id: numeroId, nome, categoria, corpo, rodape, exemplos: vars.map((v) => exemplos[v] ?? "") });
      toast.success(`Modelo ${r.nome} enviado para a análise da Meta.`);
      fechar();
    } catch (e) { toast.error((e as Error).message); }
  };
  const previa = corpo.replace(/\{\{\s*(\d+)\s*\}\}/g, (inteiro, n) => exemplos[n]?.trim() || inteiro);
  return (
    <Dialog open onOpenChange={(v) => { if (!v) fechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>Novo modelo</DialogTitle></DialogHeader>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="modelo-nome">Nome</Label>
              <Input id="modelo-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} />
              {nomeTecnico(nome) && <p className="font-mono text-xs text-muted-foreground">{nomeTecnico(nome)}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Categoria</Label>
              <Select value={categoria} onValueChange={(v) => setCategoria(v as "MARKETING" | "UTILITY")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="MARKETING">Marketing</SelectItem>
                  <SelectItem value="UTILITY">Utilidade</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="modelo-corpo">Mensagem</Label>
              <Textarea id="modelo-corpo" rows={9} value={corpo} onChange={(e) => setCorpo(e.target.value)} maxLength={1024} placeholder="Oi, {{1}}! …" />
              <p className="text-right text-xs tabular-nums text-muted-foreground">{corpo.length} de 1.024</p>
            </div>
            {vars.map((v) => (
              <div key={v} className="space-y-1.5">
                <Label htmlFor={`modelo-ex-${v}`}>Exemplo de {`{{${v}}}`}</Label>
                <Input id={`modelo-ex-${v}`} value={exemplos[v] ?? ""} onChange={(e) => setExemplos((x) => ({ ...x, [v]: e.target.value }))} />
              </div>
            ))}
            <div className="space-y-1.5">
              <Label htmlFor="modelo-rodape">Rodapé (opcional)</Label>
              <Input id="modelo-rodape" value={rodape} onChange={(e) => setRodape(e.target.value)} maxLength={60} />
            </div>
          </div>
          <div className="space-y-2">
            <Balao texto={previa} />
            {rodape.trim() && <p className="text-right text-xs text-muted-foreground">{rodape.trim()}</p>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={fechar}>Cancelar</Button>
          <Button onClick={() => void enviar()} disabled={criar.isPending || !nomeTecnico(nome) || !corpo.trim() || !numeroId}>
            {criar.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Enviar para análise
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── O teste no próprio celular ──────────────────────────────────────────────
function Teste({ numeroId, modelo, idioma, variaveis, bloqueio }: {
  numeroId: string; modelo: string; idioma: string; variaveis: VarDisparo[]; bloqueio: string | null;
}) {
  const [para, setPara] = useState("");
  const [nome, setNome] = useState("");
  const [feito, setFeito] = useState<string | null>(null);
  const testar = useTestarDisparo();
  const enviar = async () => {
    try {
      const r = await testar.mutateAsync({ numero_id: numeroId, modelo_nome: modelo, modelo_idioma: idioma, variaveis, para, nome });
      setFeito(`Teste enviado para ${r.para} às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`);
      if (r.aviso) toast.warning(r.aviso); else toast.success("Teste enviado.");
    } catch (e) {
      setFeito(null);
      toast.error((e as Error).message);
    }
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="teste-para">Celular do teste</Label>
          <Input id="teste-para" inputMode="tel" placeholder="DDD + número" value={para} onChange={(e) => setPara(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="teste-nome">Nome no teste</Label>
          <Input id="teste-nome" value={nome} onChange={(e) => setNome(e.target.value)} />
        </div>
        <Button variant="outline" onClick={() => void enviar()} disabled={testar.isPending || !!bloqueio || para.replace(/\D/g, "").length < 10}>
          {testar.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
          Enviar teste
        </Button>
      </div>
      {bloqueio ? <p className="text-xs text-amber-600 dark:text-amber-400">{bloqueio}</p>
        : feito ? <p className="text-xs text-emerald-600 dark:text-emerald-400">{feito}</p> : null}
    </div>
  );
}

const rotuloNumero = (n: NumeroWa) => `${n.rotulo}${n.numero_exibicao ? ` · ${n.numero_exibicao}` : ""}`;

function Bloco({ titulo, children, acao }: { titulo: string; children: React.ReactNode; acao?: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{titulo}</h2>
        {acao}
      </div>
      {children}
    </section>
  );
}

// ── Novo disparo ────────────────────────────────────────────────────────────
function NovoDisparo({ cancelar, criado }: { cancelar: () => void; criado: (id: string) => void }) {
  const numeros = useNumerosWa();
  const [nome, setNome] = useState("");
  const [numeroId, setNumeroId] = useState("");
  const [modeloChave, setModeloChave] = useState("");
  const [vars, setVars] = useState<VarDisparo[]>([]);
  const [publico, setPublico] = useState<Publico | "">("");
  const [dias, setDias] = useState("");
  const [semComprar, setSemComprar] = useState("30");
  const [pular, setPular] = useState("");
  const [porMinuto, setPorMinuto] = useState(String(RITMO_PADRAO));

  useEffect(() => {
    if (numeroId || !numeros.data?.length) return;
    setNumeroId((numeros.data.find((n) => n.phone_number_id === NUMERO_PADRAO) ?? numeros.data[0]).phone_number_id);
  }, [numeros.data, numeroId]);

  const modelos = useModelos(numeroId);
  const modelo = useMemo(
    () => (modelos.data ?? []).find((m) => `${m.nome}|${m.idioma}` === modeloChave) ?? null,
    [modelos.data, modeloChave],
  );
  const escolherModelo = (chave: string) => {
    setModeloChave(chave);
    const m = (modelos.data ?? []).find((x) => `${x.nome}|${x.idioma}` === chave);
    setVars(variaveisIniciais(m?.variaveis ?? []));
  };
  const mudarVar = (nomeVar: string, troca: Partial<VarDisparo>) =>
    setVars((atual) => atual.map((v) => (v.nome === nomeVar ? { ...v, ...troca } : v)));

  const params = useMemo(() => (publico ? paramsDoPublico(publico, { dias, semComprar, pular }) : {}), [publico, dias, semComprar, pular]);
  const previa = usePrevia(publico, params);
  const numeroSel = (numeros.data ?? []).find((n) => n.phone_number_id === numeroId) ?? null;
  const limite = limiteDoNumero(numeroSel?.qualidade_limite);
  const faltaVar = faltaNasVariaveis(vars);
  const criar = useCriarDisparo();

  const falta = !nome.trim() ? "Dê um nome ao disparo."
    : !modelo ? "Escolha o modelo."
    : faltaVar ? faltaVar
    : !publico ? "Escolha o público."
    : previa.data && previa.data.total === 0 ? "Este público está vazio."
    : null;

  const salvar = async () => {
    if (falta || !modelo || !publico) return;
    try {
      const r = await criar.mutateAsync({
        nome: nome.trim(), numero_id: numeroId, modelo_nome: modelo.nome, modelo_idioma: modelo.idioma,
        variaveis: vars, publico, params, por_minuto: ritmoValido(porMinuto),
      });
      toast.success(`Rascunho salvo com ${fmtNumero(r.total)} pessoas. Nada foi enviado ainda.`);
      criado(r.id);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-4 md:p-6">
      <CarboPageHeader
        title="Novo disparo" icon={Send}
        actions={<Button variant="ghost" onClick={cancelar}><ArrowLeft className="mr-1.5 h-4 w-4" />Voltar</Button>}
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Bloco titulo="Disparo">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="disparo-nome">Nome</Label>
                <Input id="disparo-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} />
              </div>
              <div className="space-y-1.5">
                <Label>Sai pelo número</Label>
                {numeros.error ? <ErroDeLeitura compacto erro={numeros.error} tentar={() => numeros.refetch()} o="os números" /> : (
                  <Select value={numeroId} onValueChange={(v) => { setNumeroId(v); setModeloChave(""); setVars([]); }}>
                    <SelectTrigger><SelectValue placeholder="Número" /></SelectTrigger>
                    <SelectContent>
                      {(numeros.data ?? []).map((n) => <SelectItem key={n.phone_number_id} value={n.phone_number_id}>{rotuloNumero(n)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>
          </Bloco>

          <Bloco
            titulo="Modelo"
            acao={(
              <Button variant="ghost" size="sm" onClick={() => modelos.refetch()} disabled={modelos.isFetching || !numeroId}>
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${modelos.isFetching ? "animate-spin" : ""}`} />Atualizar
              </Button>
            )}
          >
            {modelos.error ? <ErroDeLeitura erro={modelos.error} tentar={() => modelos.refetch()} o="os modelos da Meta" />
              : modelos.isLoading ? <Skeleton className="h-10 w-full" /> : (
                <Select value={modeloChave} onValueChange={escolherModelo}>
                  <SelectTrigger><SelectValue placeholder="Modelo aprovado na Meta" /></SelectTrigger>
                  <SelectContent>
                    {(modelos.data ?? []).map((m) => (
                      <SelectItem key={`${m.nome}|${m.idioma}`} value={`${m.nome}|${m.idioma}`} disabled={!m.enviavel}>
                        {m.nome}{m.idioma !== "pt_BR" ? ` (${m.idioma})` : ""}{m.enviavel ? "" : ` · ${m.motivo}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            {vars.length > 0 && (
              <div className="mt-4 space-y-3">
                {vars.map((v) => (
                  <div key={v.nome} className="grid gap-2 sm:grid-cols-[5rem_minmax(0,11rem)_minmax(0,1fr)] sm:items-center">
                    <span className="font-mono text-sm text-muted-foreground">{`{{${v.nome}}}`}</span>
                    <Select value={v.de} onValueChange={(de) => mudarVar(v.nome, { de: de as OrigemVar })}>
                      <SelectTrigger aria-label={`Origem da variável ${v.nome}`}><SelectValue /></SelectTrigger>
                      <SelectContent>{ORIGENS.map((o) => <SelectItem key={o.id} value={o.id}>{o.rotulo}</SelectItem>)}</SelectContent>
                    </Select>
                    <Input
                      aria-label={v.de === "fixo" ? `Texto da variável ${v.nome}` : `Reserva da variável ${v.nome}`}
                      placeholder={v.de === "fixo" ? "Texto" : "Se não tiver nome"}
                      value={v.fallback ?? ""} onChange={(e) => mudarVar(v.nome, { fallback: e.target.value })}
                    />
                  </div>
                ))}
              </div>
            )}
          </Bloco>

          <Bloco titulo="Público">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className={`space-y-1.5 ${publico === "recompra" ? "" : "sm:col-span-2"}`}>
                <Label>Quem recebe</Label>
                <Select value={publico} onValueChange={(v) => setPublico(v as Publico)}>
                  <SelectTrigger><SelectValue placeholder="Público" /></SelectTrigger>
                  <SelectContent>{PUBLICOS.map((p) => <SelectItem key={p.id} value={p.id}>{p.rotulo}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              {publico === "recompra" && (
                <div className="space-y-1.5">
                  <Label htmlFor="pub-sem">Sem comprar há (dias)</Label>
                  <Input id="pub-sem" inputMode="numeric" value={semComprar} onChange={(e) => setSemComprar(e.target.value.replace(/\D/g, ""))} />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="pub-dias">Só dos últimos (dias)</Label>
                <Input id="pub-dias" inputMode="numeric" placeholder="Todos" value={dias} onChange={(e) => setDias(e.target.value.replace(/\D/g, ""))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pub-pular">Pular quem recebeu disparo há menos de (dias)</Label>
                <Input id="pub-pular" inputMode="numeric" placeholder="Não pular" value={pular} onChange={(e) => setPular(e.target.value.replace(/\D/g, ""))} />
              </div>
            </div>
            {publico && (
              <div className="mt-4">
                {previa.error ? <ErroDeLeitura erro={previa.error} tentar={() => previa.refetch()} o="o público" />
                  : !previa.data ? <Skeleton className="h-16 w-full" /> : (
                    <>
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="text-3xl font-semibold tabular-nums">{fmtNumero(previa.data.total)}</span>
                        <span className="text-sm text-muted-foreground">{previa.data.total === 1 ? "pessoa" : "pessoas"}</span>
                        {previa.isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {[
                          publico === "todos" ? `${fmtNumero(previa.data.clientes)} clientes · ${fmtNumero(previa.data.carrinhos)} carrinhos` : null,
                          previa.data.nao_contatar ? `${fmtNumero(previa.data.nao_contatar)} em "não contatar"` : null,
                          previa.data.recebeu_recente ? `${fmtNumero(previa.data.recebeu_recente)} já receberam` : null,
                          previa.data.sem_nome ? `${fmtNumero(previa.data.sem_nome)} sem nome` : null,
                        ].filter(Boolean).join(" · ")}
                      </p>
                      {limite != null && previa.data.total > limite && (
                        <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                          Passa do limite diário deste número na Meta ({fmtNumero(limite)}).
                        </p>
                      )}
                      {previa.data.amostra.length > 0 && (
                        <ul className="mt-3 grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2">
                          {previa.data.amostra.map((a) => (
                            <li key={a.telefone} className="flex justify-between gap-3">
                              <span className="truncate">{a.nome ?? "Sem nome"}</span>
                              <span className="shrink-0 tabular-nums">{a.telefone}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
              </div>
            )}
          </Bloco>
        </div>

        <div className="space-y-5 lg:sticky lg:top-4 lg:self-start">
          <Bloco titulo="Mensagem">
            <Balao texto={modelo ? previaDoTexto(modelo.texto, vars, previa.data?.amostra.find((a) => a.nome)?.nome ?? "Maria Souza") : ""} />
          </Bloco>
          <Bloco titulo="Teste">
            <Teste
              numeroId={numeroId} modelo={modelo?.nome ?? ""} idioma={modelo?.idioma ?? "pt_BR"} variaveis={vars}
              bloqueio={!modelo ? "Escolha o modelo." : faltaVar}
            />
          </Bloco>
          <Bloco titulo="Envio">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="por-minuto">Mensagens por minuto (até {RITMO_MAXIMO})</Label>
                <Input id="por-minuto" className="w-28" inputMode="numeric" value={porMinuto} onChange={(e) => setPorMinuto(e.target.value.replace(/\D/g, ""))} />
              </div>
              <Button onClick={() => void salvar()} disabled={!!falta || criar.isPending}>
                {criar.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Salvar rascunho
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {falta ?? (previa.data ? `${previsao(previa.data.total, ritmoValido(porMinuto))} para enviar a todos. Salvar não envia: o envio começa no Iniciar.` : "Salvar não envia: o envio começa no Iniciar.")}
            </p>
          </Bloco>
        </div>
      </div>
    </div>
  );
}

// ── Um disparo aberto ───────────────────────────────────────────────────────
function Cartao({ titulo, valor, tom, detalhe }: { titulo: string; valor: number; tom?: "bom" | "ruim"; detalhe?: string }) {
  const cor = tom === "bom" ? "text-emerald-600 dark:text-emerald-400" : tom === "ruim" && valor > 0 ? "text-destructive" : "";
  return (
    <div className="rounded-xl border bg-card p-4">
      <span className="text-xs font-medium text-muted-foreground">{titulo}</span>
      <span className="mt-1 flex items-baseline gap-2">
        <span className={`text-2xl font-semibold tabular-nums ${cor}`}>{fmtNumero(valor)}</span>
        {detalhe && <span className="text-xs tabular-nums text-muted-foreground">{detalhe}</span>}
      </span>
    </div>
  );
}

const reenviaveisDe = (d: DisparoDetalhe) => d.contagem.reenviaveis ?? 0;

function Acoes({ d }: { d: DisparoDetalhe }) {
  const acao = useAcaoDisparo();
  const [, setAberto] = useParamUrl("disparo", "");
  const rodar = async (qual: "iniciar" | "pausar" | "cancelar" | "excluir" | "reenviar", total?: number) => {
    try {
      const r = await acao.mutateAsync({ id: d.id, acao: qual, total });
      if (qual === "excluir") { toast.success("Rascunho excluído."); setAberto(null); }
      if (qual === "reenviar") toast.success(`${fmtNumero(r?.reenviados ?? 0)} de volta à fila.`);
    } catch (e) { toast.error((e as Error).message); }
  };
  const reenviaveis = d.contagem.reenviaveis ?? 0;
  const reenviar = async () => {
    const ok = await confirmar({
      titulo: `Reenviar para ${fmtNumero(reenviaveis)} ${reenviaveis === 1 ? "pessoa" : "pessoas"}?`,
      mensagem: "São as que a Meta segurou pelo limite de marketing por pessoa. Cada uma recebe no máximo dois reenvios.",
      confirmar: "Reenviar",
    });
    if (ok) await rodar("reenviar");
  };
  const iniciar = async () => {
    const ok = await confirmar({
      titulo: `Enviar para ${fmtNumero(d.contagem.na_fila)} ${d.contagem.na_fila === 1 ? "pessoa" : "pessoas"}?`,
      mensagem: `Modelo ${d.modelo_nome}, pelo número ${d.numero ?? d.numero_id}. O que já saiu não volta.`,
      confirmar: d.status === "pausado" ? "Retomar disparo" : "Iniciar disparo",
    });
    if (ok) await rodar("iniciar", d.total);
  };
  const cancelar = async () => {
    const ok = await confirmar({
      titulo: "Cancelar este disparo?",
      mensagem: `${fmtNumero(d.contagem.na_fila)} ${d.contagem.na_fila === 1 ? "pessoa ainda na fila não recebe" : "pessoas ainda na fila não recebem"}.`,
      confirmar: "Cancelar disparo", perigo: true,
    });
    if (ok) await rodar("cancelar");
  };
  const excluir = async () => {
    if (await confirmar({ titulo: "Excluir este rascunho?", confirmar: "Excluir", perigo: true })) await rodar("excluir");
  };
  const ocupado = acao.isPending;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {(d.status === "rascunho" || d.status === "pausado") && (
        <Button onClick={() => void iniciar()} disabled={ocupado || d.contagem.na_fila === 0}>
          <Play className="mr-1.5 h-4 w-4" />{d.status === "pausado" ? "Retomar" : "Iniciar disparo"}
        </Button>
      )}
      {d.status === "enviando" && (
        <Button variant="outline" onClick={() => void rodar("pausar")} disabled={ocupado}><Pause className="mr-1.5 h-4 w-4" />Pausar</Button>
      )}
      {(d.status === "enviando" || d.status === "pausado") && (
        <Button variant="ghost" onClick={() => void cancelar()} disabled={ocupado}><X className="mr-1.5 h-4 w-4" />Cancelar</Button>
      )}
      {d.status !== "rascunho" && d.status !== "cancelado" && reenviaveis > 0 && (
        <Button variant="outline" onClick={() => void reenviar()} disabled={ocupado}>
          <RotateCcw className="mr-1.5 h-4 w-4" />Reenviar {fmtNumero(reenviaveis)}
        </Button>
      )}
      {d.status === "rascunho" && (
        <Button variant="ghost" onClick={() => void excluir()} disabled={ocupado}><Trash2 className="mr-1.5 h-4 w-4" />Excluir</Button>
      )}
    </div>
  );
}

function Mensagem({ texto }: { texto: string }) {
  const [aberta, setAberta] = useState(false);
  const longa = texto.length > 320 || texto.split("\n").length > 7;
  return (
    <div>
      <div className={`relative ${longa && !aberta ? "max-h-44 overflow-hidden" : ""}`}>
        <Balao texto={texto} />
        {longa && !aberta && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 rounded-b-xl bg-gradient-to-t from-card to-transparent" />}
      </div>
      {longa && (
        <Button variant="ghost" size="sm" className="mt-1" onClick={() => setAberta((v) => !v)}>
          {aberta ? "Recolher" : "Ver a mensagem inteira"}
        </Button>
      )}
    </div>
  );
}

function Resumo({ d }: { d: DisparoDetalhe }) {
  const linhas: [string, string][] = [
    ["Número", `${d.numero ?? d.numero_id}${d.numero_exibicao ? ` · ${d.numero_exibicao}` : ""}`],
    ["Modelo", d.modelo_nome],
    ["Público", rotuloDoPublico(d.publico, d.publico_params)],
    ["Ritmo", `${fmtNumero(d.por_minuto)} por minuto · das ${d.hora_inicio}h às ${d.hora_fim}h`],
    ["Criado", `${dataHora(d.criado_em)}${d.criado_por_nome ? ` · ${d.criado_por_nome}` : ""}`],
  ];
  if (d.iniciado_em) linhas.push(["Iniciado", dataHora(d.iniciado_em)]);
  if (d.concluido_em) linhas.push([d.status === "cancelado" ? "Cancelado" : "Concluído", `${dataHora(d.concluido_em)}${duracao(d.iniciado_em, d.concluido_em) ? ` · levou ${duracao(d.iniciado_em, d.concluido_em)}` : ""}`]);
  return (
    <dl className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-[7rem_minmax(0,1fr)]">
      {linhas.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Pessoas({ d }: { d: DisparoDetalhe }) {
  const [situacao, setSituacao] = useParamUrl("situacao", "");
  const [buscaUrl, setBuscaUrl] = useParamUrl("busca", "", { replace: true });
  const [paginaUrl, setPagina] = useParamUrl("pagina", "1");
  const [busca, setBusca] = useState(buscaUrl);
  const [baixando, setBaixando] = useState(false);
  useEffect(() => {
    if (busca.trim() === buscaUrl) return;
    const t = setTimeout(() => { setBuscaUrl(busca.trim() || null); setPagina(null); }, 350);
    return () => clearTimeout(t);
  }, [busca, buscaUrl, setBuscaUrl, setPagina]);

  const aberto = !!situacao || !!buscaUrl;
  const filtro = situacao || "todos";
  const pagina = Math.max(1, Number(paginaUrl) || 1);
  const pessoas = usePessoas(d.id, filtro, pagina, buscaUrl, aberto, d.status === "enviando");
  const paginas = Math.max(1, Math.ceil((pessoas.data?.total ?? 0) / PESSOAS_POR_PAGINA));
  const c = d.contagem;
  const qtd: Record<string, number> = {
    todos: d.total, pendente: c.na_fila, enviado: c.enviado, entregue: c.entregue, lido: c.lido,
    respondeu: c.respondeu, falhou: c.falhou, pulado: c.pulado,
  };
  const escolher = (id: string) => { setSituacao(situacao === id ? null : id); setPagina(null); };
  const planilha = async () => {
    setBaixando(true);
    try {
      const linhas = await lerTodasAsPessoas(d.id, filtro, buscaUrl);
      const url = URL.createObjectURL(new Blob([csvDasPessoas(linhas)], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url; a.download = `disparo-${d.nome.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}-${filtro}.csv`;
      a.click(); URL.revokeObjectURL(url);
    } catch (e) { toast.error((e as Error).message); } finally { setBaixando(false); }
  };

  return (
    <section className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-2 p-3 sm:p-4">
        <h2 className="mr-1 text-sm font-semibold">Pessoas</h2>
        {SITUACOES.filter((s) => s.id === "todos" || (qtd[s.id] ?? 0) > 0).map((s) => (
          <button
            key={s.id} type="button" onClick={() => escolher(s.id)} aria-pressed={situacao === s.id}
            className={`rounded-full px-2.5 py-1 text-xs font-medium tabular-nums ${situacao === s.id ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:text-foreground"}`}
          >{s.rotulo} {fmtNumero(qtd[s.id] ?? 0)}</button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input className="h-9 w-52 pl-8" placeholder="Nome ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar pessoa" />
          </div>
          <Button variant="outline" size="sm" onClick={() => void planilha()} disabled={baixando}>
            {baixando ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />}Planilha
          </Button>
        </div>
      </div>
      {aberto && (
        <div className="border-t">
          {pessoas.error ? <div className="p-4"><ErroDeLeitura erro={pessoas.error} tentar={() => pessoas.refetch()} o="as pessoas" /></div>
            : !pessoas.data ? <Skeleton className="m-4 h-40" />
            : pessoas.data.linhas.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">Ninguém encontrado.</p>
            : (
              <CaixaTabela className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">Pessoa</th>
                      <th className="px-4 py-2 font-medium">Telefone</th>
                      <th className="px-4 py-2 font-medium">Situação</th>
                      <th className="px-4 py-2 font-medium">Enviado</th>
                      <th className="px-4 py-2 font-medium">Conversa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {pessoas.data.linhas.map((p) => (
                      <tr key={p.chave}>
                        <td className="px-4 py-2 font-medium">{p.nome ?? "Sem nome"}</td>
                        <td className="px-4 py-2 tabular-nums text-muted-foreground">{p.telefone}</td>
                        <td className="px-4 py-2">
                          {p.respondeu ? "Respondeu" : rotuloDaSituacao(p.situacao)}
                          {(p.situacao === "falhou" || p.situacao === "pulado") && (
                            <span className="ml-2 text-xs text-muted-foreground">{motivoLegivel(p.motivo, p.codigo)}</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-muted-foreground">{dataHora(p.enviado_em)}</td>
                        <td className="px-4 py-2">
                          {p.wa_id ? (
                            <a className="text-primary hover:underline" target="_blank" rel="noreferrer"
                              href={`${ATENDIMENTO}/conversas?numero=${d.numero_id}&de=${p.wa_id}`}>Abrir</a>
                          ) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CaixaTabela>
            )}
          {(pessoas.data?.total ?? 0) > PESSOAS_POR_PAGINA && (
            <div className="flex items-center justify-between gap-3 border-t p-3 text-xs text-muted-foreground">
              <span>Página {pagina} de {paginas} · {fmtNumero(pessoas.data?.total ?? 0)} pessoas</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1 <= 1 ? null : String(pagina - 1))}>Anterior</Button>
                <Button variant="outline" size="sm" disabled={pagina >= paginas} onClick={() => setPagina(String(pagina + 1))}>Próxima</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function UmDisparo({ id, voltar }: { id: string; voltar: () => void }) {
  const q = useDisparo(id);
  const d = q.data;
  const pc = (parte: number, todo: number) => (todo > 0 ? `${Math.round((parte / todo) * 100)}%` : undefined);

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-4 md:p-6">
      <CarboPageHeader
        title={d?.nome ?? "Disparo"} icon={Send}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {d && <Acoes d={d} />}
            <Button variant="ghost" onClick={voltar}><ArrowLeft className="mr-1.5 h-4 w-4" />Disparos</Button>
          </div>
        )}
      />
      {q.error ? <ErroDeLeitura erro={q.error} tentar={() => q.refetch()} o="o disparo" />
        : q.isLoading ? <Skeleton className="h-48 w-full" />
        : !d ? <div className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">Disparo não encontrado.</div>
        : (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <Selo status={d.status} />
              <span>{fmtNumero(d.total)} {d.total === 1 ? "pessoa" : "pessoas"}</span>
              {d.status === "rascunho" && (
                <><span>·</span><span className="font-medium text-foreground">Nada foi enviado ainda</span>
                  <span>·</span><span>{previsao(d.total, d.por_minuto)} para enviar a todos</span></>
              )}
              {d.status === "enviando" && !d.espera_motivo && previsao(d.contagem.na_fila, d.por_minuto) && (
                <><span>·</span><span>{previsao(d.contagem.na_fila, d.por_minuto)} para terminar</span></>
              )}
            </div>
            {(d.pausa_motivo && d.status !== "enviando") || d.espera_motivo ? (
              <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
                {d.status === "enviando" ? `Aguardando: ${d.espera_motivo}` : d.pausa_motivo}
              </p>
            ) : null}

            {d.status !== "rascunho" && (
              <>
                <div className="flex items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${progresso(d.total, d.contagem.na_fila)}%` }} />
                  </div>
                  <span className="text-sm tabular-nums text-muted-foreground">{progresso(d.total, d.contagem.na_fila)}%</span>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                  <Cartao titulo="Na fila" valor={d.contagem.na_fila} />
                  <Cartao titulo="Enviados" valor={d.contagem.aceitos} detalhe={pc(d.contagem.aceitos, d.total)} />
                  <Cartao titulo="Entregues" valor={d.contagem.entregue} detalhe={pc(d.contagem.entregue, d.contagem.aceitos)} />
                  <Cartao titulo="Lidos" valor={d.contagem.lido} detalhe={pc(d.contagem.lido, d.contagem.entregue)} />
                  <Cartao titulo="Responderam" valor={d.contagem.respondeu} detalhe={pc(d.contagem.respondeu, d.contagem.entregue)} tom="bom" />
                  <Cartao titulo="Não receberam" valor={d.contagem.falhou + d.contagem.pulado} detalhe={pc(d.contagem.falhou + d.contagem.pulado, d.total)} tom="ruim" />
                </div>
              </>
            )}

            <div className="grid gap-5 lg:grid-cols-2">
              <div className="space-y-5">
                <Bloco titulo="Resumo"><Resumo d={d} /></Bloco>
                {d.status === "rascunho" && (
                  <Bloco titulo="Teste">
                    <Teste numeroId={d.numero_id} modelo={d.modelo_nome} idioma={d.modelo_idioma} variaveis={d.variaveis} bloqueio={null} />
                  </Bloco>
                )}
                {d.falhas.length > 0 && (
                  <Bloco titulo="Por que não receberam">
                    <ul className="space-y-2 text-sm">
                      {d.falhas.map((f) => (
                        <li key={`${f.motivo}|${f.codigo}`} className="flex justify-between gap-3">
                          <span className="min-w-0 break-words">
                            {motivoLegivel(f.motivo, f.codigo)}
                            {podeReenviarDepois(f.codigo) && (
                              <span className="block text-xs text-muted-foreground">
                                {reenviaveisDe(d) > 0 ? `${fmtNumero(reenviaveisDe(d))} já podem ser reenviadas` : "Dá para reenviar a partir de amanhã"}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 tabular-nums text-muted-foreground">{fmtNumero(f.qtd)}</span>
                        </li>
                      ))}
                    </ul>
                  </Bloco>
                )}
              </div>
              <Bloco titulo="Mensagem"><Mensagem texto={previaDoTexto(d.modelo_texto, d.variaveis, "Maria Souza")} /></Bloco>
            </div>

            <Pessoas d={d} />
          </>
        )}
    </div>
  );
}
