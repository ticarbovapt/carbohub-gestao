import { Fragment, useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowRightLeft, Landmark, Loader2, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { confirmar, useParamUrl } from "@carbo/shell";
import { cn } from "@/lib/utils";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CampoBusca, FiltroPeriodo, MenuAcoes, Paginacao, brl } from "@/components/financeiro/ContasUI";
import { SeletorEmpresa, useEmpresaUrl } from "@/components/financeiro/FilialBling2";
import { dataBR, hojeISO, limitesDoMes, mesAtualISO, somarDias } from "@/lib/datas";
import {
  buscarContatos, useCaixasConfig, useCategoriasCaixa, useContasFinanceiras, useEditarLancamento, useExcluirLancamento,
  useIncluirLancamento, useListaCaixas, useSaldoDaConta, useSincronizarCaixas, useTransferir,
  type ContaBling, type ContaFinanceira, type ContatoBling, type Lancamento, type TipoMov,
} from "@/hooks/useCaixas";

// ─────────────────────────────────────────────────────────────────────────────
// /caixas-e-bancos — a tela "Caixas e Bancos" do Bling, ao vivo (20261274).
// Movimentações · Entradas · Saídas de UMA conta financeira, no período, com o
// saldo de cada dia; à direita, os números do período e o saldo atual.
// ⚠️ "Incluir lançamento", "Editar" e "Excluir" vão PRIMEIRO ao Bling (fin-caixas)
// e só aparecem com a escrita ligada para a empresa (`fin_caixas_config`, ligada
// nas duas pela 20261275). Editar/Excluir só em lançamento manual (origem caixa).
// ⚠️ Transferência entre contas (20261276): a API do Bling não a tem, então são
// DOIS lançamentos (saída na origem, entrada no destino), e o par mora em
// fin_caixas_transferencias — excluir um lado exclui os dois. O destino pode ser
// a OUTRA empresa (matriz ↔ filial, 20261277): a saída vai a um Bling e a
// entrada ao outro, juntas; "Lançar separado" abre só a saída daqui.
// Ajustar saldo e conciliação NÃO existem na API: ficam no Bling.
// Estado na URL: ?empresa= · ?conta= · ?mes= · ?de= · ?ate= · ?aba= · ?busca= · ?pagina=
// ─────────────────────────────────────────────────────────────────────────────

const ABAS: { id: TipoMov; rotulo: string }[] = [
  { id: "todos", rotulo: "Movimentações" },
  { id: "entradas", rotulo: "Entradas" },
  { id: "saidas", rotulo: "Saídas" },
];

const valorComSinal = (l: Lancamento) => (l.deb_cred === "C" ? Number(l.valor) : -Number(l.valor));
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

function Dinheiro({ v, forte }: { v: number; forte?: boolean }) {
  return (
    <span className={cn("tabular-nums", forte && "font-semibold", v < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400")}>
      {v < 0 ? `- ${brl(-v)}` : brl(v)}
    </span>
  );
}

function SeletorConta({ contas, valor, onChange, carregando }: {
  contas: ContaFinanceira[]; valor: number | null; onChange: (id: number) => void; carregando: boolean;
}) {
  if (carregando) return <Skeleton className="h-9 w-56" />;
  return (
    <Select value={valor ? String(valor) : undefined} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger className="h-9 w-[min(18rem,80vw)] font-semibold text-carbo-green" aria-label="Conta financeira">
        <SelectValue placeholder="Escolha a conta" />
      </SelectTrigger>
      <SelectContent>
        {contas.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.nome}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

// ── Incluir lançamento (o formulário do Bling) ──────────────────────────────
export interface LancamentoInicial {
  tipo: "entrada" | "saida"; historico: string; valor: number; data: string; contaFinanceiraId: number | null;
}

function NovoLancamento({ conta, contas, contaPadrao, editando, inicial, onFechar }: {
  conta: ContaBling; contas: ContaFinanceira[]; contaPadrao: number | null;
  editando?: Lancamento | null; inicial?: LancamentoInicial | null; onFechar: () => void;
}) {
  const incluir = useIncluirLancamento(conta);
  const editar = useEditarLancamento(conta);
  const salvando = incluir.isPending || editar.isPending;
  const cats = useCategoriasCaixa(conta, true);
  const hoje = hojeISO();
  const e = editando ?? null;
  const [categoria, setCategoria] = useState<string>(e?.categoria_id ? String(e.categoria_id) : "");
  const [data, setData] = useState(e?.data ?? inicial?.data ?? hoje);
  const [competencia, setCompetencia] = useState(e?.competencia ?? e?.data ?? inicial?.data ?? hoje);
  const [valor, setValor] = useState(e ? Number(e.valor) : inicial?.valor ?? 0);
  const [tipo, setTipo] = useState<"entrada" | "saida">(e ? (e.deb_cred === "C" ? "entrada" : "saida") : inicial?.tipo ?? "saida");
  const cfInicial = e?.conta_financeira_id ?? inicial?.contaFinanceiraId ?? contaPadrao;
  const [cf, setCf] = useState<string>(cfInicial ? String(cfInicial) : "");
  const [historico, setHistorico] = useState(e?.historico ?? inicial?.historico ?? "");
  const [busca, setBusca] = useState("");
  const [achados, setAchados] = useState<ContatoBling[]>([]);
  const [contato, setContato] = useState<ContatoBling | null>(
    e?.contato_id ? { bling_id: e.contato_id, nome: e.contato_nome, fantasia: null, cpf_cnpj: e.contato_doc } : null);

  useEffect(() => {
    if (contato || busca.trim().length < 2) { setAchados([]); return; }
    const t = setTimeout(async () => setAchados(await buscarContatos(conta, busca)), 300);
    return () => clearTimeout(t);
  }, [busca, contato, conta]);

  const salvar = () => {
    if (!data || !competencia) { toast.error("Informe a data e a competência"); return; }
    if (!(valor > 0)) { toast.error("Informe o valor"); return; }
    if (!cf) { toast.error("Escolha a conta financeira"); return; }
    if (!historico.trim()) { toast.error("Informe o histórico"); return; }
    const lancamento = {
      data, competencia, valor, tipo, historico: historico.trim(), contaFinanceiraId: Number(cf),
      categoriaId: categoria ? Number(categoria) : null, contatoId: contato?.bling_id ?? null,
    };
    const fim = {
      onSuccess: () => { toast.success(e ? "Lançamento alterado no Bling" : "Lançamento incluído no Bling"); onFechar(); },
      onError: (x: unknown) => toast.error("O Bling recusou", { description: x instanceof Error ? x.message : String(x) }),
    };
    if (e) editar.mutate({ blingId: e.bling_id, lancamento }, fim);
    else incluir.mutate(lancamento, fim);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>{e ? "Editar lançamento" : "Lançamento caixa"}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <span className="block text-sm font-medium">Categoria</span>
            <Select value={categoria || "nenhuma"} onValueChange={(v) => setCategoria(v === "nenhuma" ? "" : v)}>
              <SelectTrigger><SelectValue placeholder={cats.isLoading ? "Carregando…" : "Sem categoria"} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="nenhuma">Sem categoria</SelectItem>
                {(cats.data ?? []).map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.nome}</SelectItem>)}
              </SelectContent>
            </Select>
            {cats.error && <p className="text-xs text-destructive">{(cats.error as Error).message}</p>}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">Data <span className="text-red-600">*</span></span>
              <DatePickerInput value={data} onChange={setData} disableFuture clearable={false} className="w-full" />
            </div>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Valor (R$) <span className="text-red-600">*</span></span>
              <DecimalInput value={valor} onValueChange={setValor} placeholder="0,00" />
            </label>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">Tipo</span>
              <Select value={tipo} onValueChange={(v) => setTipo(v as "entrada" | "saida")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="entrada">Entrada</SelectItem>
                  <SelectItem value="saida">Saída</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">Competência <span className="text-red-600">*</span></span>
              <DatePickerInput value={competencia} onChange={setCompetencia} clearable={false} className="w-full" />
            </div>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">Conta financeira <span className="text-red-600">*</span></span>
              <Select value={cf || undefined} onValueChange={setCf}>
                <SelectTrigger><SelectValue placeholder="Escolha" /></SelectTrigger>
                <SelectContent>
                  {contas.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.nome}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Histórico <span className="text-red-600">*</span></span>
            <Textarea rows={3} maxLength={2000} value={historico} onChange={(e) => setHistorico(e.target.value)} />
          </label>
          <div className="space-y-1.5">
            <span className="block text-sm font-medium">Cliente ou fornecedor <span className="font-normal text-muted-foreground">(opcional)</span></span>
            {contato ? (
              <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                <span className="min-w-0 truncate">{contato.nome ?? contato.fantasia}{contato.cpf_cnpj ? ` · ${contato.cpf_cnpj}` : ""}</span>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => { setContato(null); setBusca(""); }}>Trocar</Button>
              </div>
            ) : (
              <div className="relative">
                <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, fantasia ou CNPJ" />
                {achados.length > 0 && (
                  <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-md border bg-popover shadow-md">
                    {achados.map((c) => (
                      <button key={c.bling_id} type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-muted"
                        onClick={() => { setContato(c); setAchados([]); }}>
                        <span className="block truncate">{c.nome ?? c.fantasia}</span>
                        {c.cpf_cnpj && <span className="block text-xs text-muted-foreground">{c.cpf_cnpj}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onFechar} disabled={salvando}>Cancelar</Button>
          <Button onClick={salvar} disabled={salvando}>
            {salvando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Salvar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── Transferência entre contas (o painel do Bling) ──────────────────────────
function SaldoDe({ conta, cf }: { conta: ContaBling; cf: number | null }) {
  const q = useSaldoDaConta(conta, cf);
  if (!cf) return <p className="text-xs text-muted-foreground">Saldo: —</p>;
  return (
    <p className="text-xs text-muted-foreground">
      Saldo: {q.data ? <span className="font-medium text-foreground">{brl(q.data.saldo)}</span> : "…"}
      {q.data && !q.data.completo && " (parcial)"}
    </p>
  );
}

const ROTULO_EMPRESA: Record<ContaBling, string> = { 1: "Matriz", 2: "Filial SP" };

function Transferencia({ conta, contas, contaPadrao, onFechar, onSeparado }: {
  conta: ContaBling; contas: ContaFinanceira[]; contaPadrao: number | null; onFechar: () => void;
  onSeparado: (l: LancamentoInicial) => void;
}) {
  const transferir = useTransferir(conta);
  const outra: ContaBling = conta === 1 ? 2 : 1;
  const [contaDest, setContaDest] = useState<ContaBling>(conta);
  const entreEmpresas = contaDest !== conta;
  const contasOutra = useContasFinanceiras(outra, entreEmpresas);
  const contasDest = entreEmpresas ? contasOutra.data ?? [] : contas;
  const [origem, setOrigem] = useState<string>(contaPadrao ? String(contaPadrao) : "");
  const [destino, setDestino] = useState<string>("");
  const [valor, setValor] = useState(0);
  const [data, setData] = useState(hojeISO());
  const [floatTxt, setFloatTxt] = useState("0");
  const [historico, setHistorico] = useState("");

  const salvar = () => {
    if (!origem || !destino) { toast.error("Escolha a conta de origem e a de destino"); return; }
    if (!entreEmpresas && origem === destino) { toast.error("Origem e destino são a mesma conta"); return; }
    if (!(valor > 0)) { toast.error("Informe o valor"); return; }
    const floatDias = Number(floatTxt || 0);
    if (!Number.isInteger(floatDias) || floatDias < 0 || floatDias > 30) { toast.error("Float bancário: de 0 a 30 dias"); return; }
    transferir.mutate({ origemId: Number(origem), destinoId: Number(destino), valor, data, floatDias, historico: historico.trim(),
      ...(entreEmpresas ? { contaDestino: contaDest } : {}) }, {
      onSuccess: () => { toast.success("Transferência feita no Bling"); onFechar(); },
      onError: (x) => toast.error("Não foi possível transferir", { description: x instanceof Error ? x.message : String(x) }),
    });
  };

  const opcoesOrigem = entreEmpresas ? contas : contas.filter((c) => String(c.id) !== destino);
  const opcoesDestino = entreEmpresas ? contasDest : contas.filter((c) => String(c.id) !== origem);
  const nomeDestino = contasDest.find((c) => String(c.id) === destino)?.nome ?? "";
  const trocarDestino = (c: ContaBling) => { setContaDest(c); setDestino(""); };
  const separado = () => {
    const nota = historico.trim();
    const para = `Transferência para ${ROTULO_EMPRESA[outra]}${nomeDestino ? ` · ${nomeDestino}` : ""}`;
    onSeparado({ tipo: "saida", valor, data, historico: nota ? `${para} · ${nota}` : para,
      contaFinanceiraId: origem ? Number(origem) : null });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>Transferência entre contas</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <span className="block text-sm font-medium">Empresa de destino</span>
            <div className="inline-flex rounded-lg bg-muted p-1" role="group" aria-label="Empresa de destino">
              {([conta, outra] as ContaBling[]).map((c) => (
                <button key={c} type="button" aria-pressed={contaDest === c} onClick={() => contaDest !== c && trocarDestino(c)}
                  className={cn("rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    contaDest === c ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                  {c === conta ? `${ROTULO_EMPRESA[c]} (a mesma)` : ROTULO_EMPRESA[c]}
                </button>
              ))}
            </div>
            {entreEmpresas && (
              <p className="rounded-md border border-sky-300/60 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                Juntas: saída no Bling da {ROTULO_EMPRESA[conta]} e entrada no Bling da {ROTULO_EMPRESA[outra]}.{" "}
                <button type="button" className="font-medium underline underline-offset-2" onClick={separado}>Lançar separado</button>
              </p>
            )}
          </div>
          <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">
                Conta origem{entreEmpresas ? ` · ${ROTULO_EMPRESA[conta]}` : ""} <span className="text-red-600">*</span>
              </span>
              <Select value={origem || undefined} onValueChange={setOrigem}>
                <SelectTrigger aria-label="Conta origem"><SelectValue placeholder="Escolha" /></SelectTrigger>
                <SelectContent>{opcoesOrigem.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.nome}</SelectItem>)}</SelectContent>
              </Select>
              <SaldoDe conta={conta} cf={origem ? Number(origem) : null} />
            </div>
            <ArrowRight className="mt-9 hidden h-4 w-4 text-muted-foreground sm:block" />
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">
                Conta destino{entreEmpresas ? ` · ${ROTULO_EMPRESA[contaDest]}` : ""} <span className="text-red-600">*</span>
              </span>
              <Select value={destino || undefined} onValueChange={setDestino}>
                <SelectTrigger aria-label="Conta destino">
                  <SelectValue placeholder={entreEmpresas && contasOutra.isLoading ? "Carregando…" : "Escolha"} />
                </SelectTrigger>
                <SelectContent>{opcoesDestino.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.nome}</SelectItem>)}</SelectContent>
              </Select>
              {entreEmpresas && contasOutra.error
                ? <p className="text-xs text-destructive">{(contasOutra.error as Error).message}</p>
                : <SaldoDe conta={contaDest} cf={destino ? Number(destino) : null} />}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Valor (R$) <span className="text-red-600">*</span></span>
              <DecimalInput value={valor} onValueChange={setValor} placeholder="0,00" />
            </label>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">Data da transferência <span className="text-red-600">*</span></span>
              <DatePickerInput value={data} onChange={setData} disableFuture clearable={false} className="w-full" />
            </div>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Float bancário (dias)</span>
              <Input inputMode="numeric" value={floatTxt} onChange={(e) => setFloatTxt(e.target.value.replace(/\D/g, "").slice(0, 2))} />
            </label>
          </div>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Observação <span className="font-normal text-muted-foreground">(opcional)</span></span>
            <Textarea rows={2} maxLength={1800} value={historico} onChange={(e) => setHistorico(e.target.value)} />
          </label>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onFechar} disabled={transferir.isPending}>Cancelar</Button>
          <Button onClick={salvar} disabled={transferir.isPending}>
            {transferir.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Transferir
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── A tela ──────────────────────────────────────────────────────────────────
const GRADE = "grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,2fr)_minmax(0,1.3fr)_8.5rem_2.5rem]";

export default function CaixasBancos() {
  const [empresa, trocarEmpresa] = useEmpresaUrl();
  const conta: ContaBling = empresa === "filial" ? 2 : 1;
  const [contaTxt, setContaTxt] = useParamUrl("conta", "");
  const [mesUrl, setMes] = useParamUrl("mes", "");
  const [deUrl, setDe] = useParamUrl("de", "");
  const [ateUrl, setAte] = useParamUrl("ate", "");
  const [abaTxt, setAba] = useParamUrl("aba", "todos");
  const [busca, setBusca] = useParamUrl("busca", "", { replace: true });
  const [paginaTxt, setPagina] = useParamUrl("pagina", "1");
  const [buscaLocal, setBuscaLocal] = useState(busca);
  const [porPagina, setPorPagina] = useState(100);
  const [novo, setNovo] = useState(false);
  const [editando, setEditando] = useState<Lancamento | null>(null);
  const [transf, setTransf] = useState(false);
  const [inicial, setInicial] = useState<LancamentoInicial | null>(null);

  const aba = (ABAS.some((a) => a.id === abaTxt) ? abaTxt : "todos") as TipoMov;
  const pagina = Math.max(0, (Number(paginaTxt) || 1) - 1);
  // Sem período na URL = o mês corrente (como o Bling abre).
  const mes = !mesUrl && !deUrl && !ateUrl ? mesAtualISO() : mesUrl;
  const { de, ate } = mes ? limitesDoMes(mes) : { de: deUrl || "2018-01-01", ate: ateUrl || hojeISO() };

  const contas = useContasFinanceiras(conta);
  const memoria = `carbo:caixas:conta:${conta}`;
  const cf = useMemo(() => {
    const lista = contas.data ?? [];
    const daUrl = Number(contaTxt);
    if (daUrl > 0) return daUrl;
    let guardada = 0;
    try { guardada = Number(localStorage.getItem(memoria)); } catch { /* sem armazenamento */ }
    if (guardada > 0 && lista.some((c) => c.id === guardada)) return guardada;
    return lista[0]?.id ?? null;
  }, [contaTxt, contas.data, memoria]);
  const escolherConta = (id: number) => {
    try { localStorage.setItem(memoria, String(id)); } catch { /* sem armazenamento */ }
    setContaTxt(String(id)); setPagina("1");
  };

  const sinc = useSincronizarCaixas(conta, cf, de, ate);
  const q = useListaCaixas(conta, cf, de, ate, aba, busca, pagina, porPagina);
  const cfg = useCaixasConfig();
  const excluir = useExcluirLancamento(conta);
  const escrita = !!cfg.data?.[conta];
  const itens = q.data?.itens ?? [];
  const r = q.data?.resumo;
  const hist = q.data?.historico;
  const nomeConta = (contas.data ?? []).find((c) => c.id === cf)?.nome ?? "";

  useEffect(() => { setBuscaLocal(busca); }, [busca]);
  useEffect(() => {
    if (buscaLocal === busca) return;
    const t = setTimeout(() => { setBusca(buscaLocal); setPagina("1"); }, 300);
    return () => clearTimeout(t);
  }, [buscaLocal]); // eslint-disable-line react-hooks/exhaustive-deps

  // O saldo do dia só se mostra na visão inteira (filtro de tipo/busca o falsearia).
  const comSaldoDoDia = aba === "todos" && !busca;

  const fazerExcluir = async (l: Lancamento) => {
    const ok = await confirmar({
      titulo: l.par_transferencia ? "Excluir a transferência no Bling?" : "Excluir lançamento no Bling?",
      mensagem: l.par_transferencia
        ? `${brl(Number(l.valor))} em ${dataBR(l.data)}. Saem a saída da origem e a entrada do destino, aqui e no Bling.`
        : `${l.historico ?? "Sem histórico"} · ${brl(Number(l.valor))} em ${dataBR(l.data)}. Some também do Bling.`,
      confirmar: "Excluir", perigo: true,
    });
    if (!ok) return;
    excluir.mutate(l.bling_id, {
      onSuccess: () => toast.success("Lançamento excluído no Bling"),
      onError: (e) => toast.error("Não foi possível excluir", { description: e instanceof Error ? e.message : String(e) }),
    });
  };

  return (
    <div className="space-y-4">
      <CarboPageHeader title="Caixas e Bancos" icon={Landmark}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <SeletorEmpresa valor={empresa} onChange={trocarEmpresa} />
            {escrita && (
              <>
                <Button variant="outline" onClick={() => setTransf(true)} disabled={(contas.data?.length ?? 0) < 2}>
                  <ArrowRightLeft className="mr-1.5 h-4 w-4" />Transferência entre contas
                </Button>
                <Button onClick={() => setNovo(true)} disabled={!contas.data?.length}>
                  <Plus className="mr-1.5 h-4 w-4" />Incluir lançamento
                </Button>
              </>
            )}
          </div>
        )} />

      {contas.error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{(contas.error as Error).message}</p>
      ) : (
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <SeletorConta contas={contas.data ?? []} valor={cf} onChange={escolherConta} carregando={contas.isLoading} />
          <CampoBusca valor={buscaLocal} onChange={setBuscaLocal} placeholder="Histórico, categoria ou cliente/fornecedor" />
          <FiltroPeriodo rotulo="Data" mes={mes} de={mes ? "" : deUrl} ate={mes ? "" : ateUrl}
            onMes={(m) => { setMes(m); setDe(null); setAte(null); setPagina("1"); }}
            onIntervalo={(d, a) => { setMes(null); setDe(d); setAte(a); setPagina("1"); }}
            onLimpar={() => { setMes(null); setDe(null); setAte(null); setPagina("1"); }} />
          <div className="flex items-center gap-2 text-xs text-muted-foreground lg:ml-auto">
            {sinc.error ? (
              <span className="text-destructive">{(sinc.error as Error).message}</span>
            ) : sinc.data ? (
              <span>Bling · {hora(sinc.data.em)}{sinc.data.completa ? "" : " · leitura parcial"}</span>
            ) : sinc.isFetching ? <span>Lendo o Bling…</span> : null}
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Atualizar do Bling"
              disabled={sinc.isFetching || !cf} onClick={() => sinc.refetch()}>
              <RefreshCw className={cn("h-4 w-4", sinc.isFetching && "animate-spin")} />
            </Button>
          </div>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap gap-1 border-b">
            {ABAS.map((a) => (
              <button key={a.id} type="button" onClick={() => { setAba(a.id); setPagina("1"); }}
                className={cn("-mb-px border-b-2 px-3 py-2 text-sm transition-colors",
                  aba === a.id ? "border-carbo-green font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
                {a.rotulo}
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-xl border bg-card">
            <div className={cn("hidden gap-x-4 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground lg:grid", GRADE)}>
              <span>Data</span><span>Categoria</span><span>Histórico</span><span>Cliente/Fornecedor</span><span className="text-right">Valor</span><span />
            </div>
            {q.isLoading || (!q.data && sinc.isFetching) ? (
              <div className="space-y-2 p-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
            ) : q.error ? (
              <p className="px-4 py-10 text-center text-sm text-destructive">{(q.error as Error).message}</p>
            ) : !cf ? (
              <p className="px-4 py-14 text-center text-sm text-muted-foreground">Escolha a conta.</p>
            ) : itens.length === 0 ? (
              <p className="px-4 py-14 text-center text-sm text-muted-foreground">{busca ? "Nada encontrado." : "Nenhum lançamento no período."}</p>
            ) : (
              <div className="divide-y">
                {comSaldoDoDia && pagina === 0 && r && (
                  <div className="flex justify-end gap-6 bg-muted/30 px-4 py-2 text-sm">
                    <span className="font-medium">Saldo em {dataBR(somarDias(de, -1))}</span>
                    <Dinheiro v={Number(r.saldo_inicial)} forte />
                  </div>
                )}
                {itens.map((l, i) => {
                  const fimDoDia = comSaldoDoDia && (i === itens.length - 1 || itens[i + 1].data !== l.data);
                  const manual = (!l.origem_tipo || l.origem_tipo === "caixa") && !l.transferencia;
                  return (
                    <Fragment key={l.bling_id}>
                      <div className={cn("grid items-center gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm", GRADE)}>
                        <span className="tabular-nums text-muted-foreground lg:text-foreground">
                          {dataBR(l.data)}
                          <span className="block truncate text-xs text-muted-foreground lg:hidden">{l.historico ?? "—"}</span>
                        </span>
                        <span className="hidden min-w-0 break-words text-muted-foreground lg:block">{l.categoria ?? ""}</span>
                        <span className="hidden min-w-0 break-words lg:block">{l.historico ?? "—"}</span>
                        <span className="hidden min-w-0 break-words lg:block">{l.contato_nome ?? ""}</span>
                        <span className="text-right"><Dinheiro v={valorComSinal(l)} /></span>
                        <span className="hidden justify-end lg:flex">
                          {escrita && manual
                            ? <MenuAcoes itens={l.par_transferencia
                                ? [{ l: "Excluir transferência", perigo: true, onClick: () => fazerExcluir(l), disabled: excluir.isPending }]
                                : [
                                  { l: "Editar", onClick: () => setEditando(l) },
                                  { l: "Excluir no Bling", perigo: true, onClick: () => fazerExcluir(l), disabled: excluir.isPending },
                                ]} />
                            : <span className="h-8 w-8" />}
                        </span>
                      </div>
                      {fimDoDia && (
                        <div className="flex justify-end gap-6 bg-muted/30 px-4 py-2 text-sm">
                          <span className="font-medium">Saldo em {dataBR(l.data)}</span>
                          <Dinheiro v={Number(l.saldo_apos)} forte />
                        </div>
                      )}
                    </Fragment>
                  );
                })}
              </div>
            )}
          </div>

          {(q.data?.total ?? 0) > porPagina && (
            <Paginacao page={pagina} pageSize={porPagina} total={q.data?.total ?? 0}
              onPage={(p) => setPagina(String(p + 1))} onPageSize={(n) => { setPorPagina(n); setPagina("1"); }} />
          )}
        </div>

        <aside className="space-y-4 rounded-xl border bg-card p-4 xl:self-start">
          <div>
            <p className="text-sm text-muted-foreground">Quantidade de registros</p>
            <p className="text-xl font-semibold tabular-nums text-carbo-green">{r ? r.quantidade : "—"}</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Saldo atual da conta</p>
            <p className="text-xl font-semibold">{r ? <Dinheiro v={Number(r.saldo_atual)} /> : "—"}</p>
            {hist && !hist.completo && (
              <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                Saldo parcial: histórico lido {hist.lido_desde ? `desde ${dataBR(hist.lido_desde)}` : "só do período"}.
              </p>
            )}
          </div>
          <div className="space-y-2 border-t pt-3">
            <p className="font-semibold">Informações{nomeConta ? ` · ${nomeConta}` : ""}</p>
            {[
              ["Saldo inicial", r?.saldo_inicial],
              ["Entradas", r?.entradas],
              ["Saídas", r == null ? undefined : -Number(r.saidas)],
              ["Saldo final", r?.saldo_final],
            ].map(([rot, v]) => (
              <div key={String(rot)}>
                <p className="text-sm text-muted-foreground">{rot}</p>
                <p className="text-lg font-semibold">{v == null ? "—" : <Dinheiro v={Number(v)} />}</p>
              </div>
            ))}
          </div>
        </aside>
      </div>

      {novo && (
        <NovoLancamento conta={conta} contas={contas.data ?? []} contaPadrao={cf} inicial={inicial}
          onFechar={() => { setNovo(false); setInicial(null); }} />
      )}
      {transf && (
        <Transferencia conta={conta} contas={contas.data ?? []} contaPadrao={cf} onFechar={() => setTransf(false)}
          onSeparado={(l) => { setTransf(false); setInicial(l); setNovo(true); }} />
      )}
      {editando && (
        <NovoLancamento key={editando.bling_id} conta={conta} contas={contas.data ?? []} contaPadrao={cf}
          editando={editando} onFechar={() => setEditando(null)} />
      )}
    </div>
  );
}
