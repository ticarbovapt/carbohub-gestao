// Admin → E-commerce → Disparos → aba Modelos. Os modelos de mensagem da conta
// do número: situação na Meta, prévia, teste no celular, duplicar e o envio de
// um modelo novo para análise (`whatsapp-disparo`: `modelos`, `criar_modelo`,
// `testar`). As regras do formulário moram em `lib/modeloMeta.ts`, IDÊNTICO ao
// do servidor.
// Estado na URL: ?numero= ?busca= ?situacao= ?categoria=
import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Loader2, Plus, RefreshCw, Search, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CaixaTabela, ErroDeLeitura, useParamUrl } from "@carbo/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ORIGENS, motivoDaRecusa, statusDoModelo, type OrigemVar } from "@/lib/disparos";
import {
  LIMITES, errosDoModelo, modeloDosComponentes, nomeDeModelo, variaveisNumeradas, type BotaoModelo, type TipoBotao,
} from "@/lib/modeloMeta";
import {
  useCriarModelo, useModelosDaConta, useNumerosWa, useTestarDisparo, type ModeloDaConta, type NumeroWa,
} from "@/hooks/useDisparos";

const NUMERO_PADRAO = "1255756280958635";
const rotuloNumero = (n: NumeroWa) => `${n.rotulo}${n.numero_exibicao ? ` · ${n.numero_exibicao}` : ""}`;
const CATEGORIA: Record<string, string> = { MARKETING: "Marketing", UTILITY: "Utilidade", AUTHENTICATION: "Autenticação" };
const QUALIDADE: Record<string, { rotulo: string; classe: string }> = {
  GREEN: { rotulo: "Alta", classe: "text-emerald-600 dark:text-emerald-400" },
  YELLOW: { rotulo: "Média", classe: "text-amber-600 dark:text-amber-400" },
  RED: { rotulo: "Baixa", classe: "text-destructive" },
};
const TIPO_BOTAO: Record<TipoBotao, string> = { QUICK_REPLY: "Resposta rápida", URL: "Link", PHONE_NUMBER: "Telefone" };

/** O balão como o cliente vê: cabeçalho, texto, rodapé e botões. */
export function BalaoModelo({ cabecalho, corpo, rodape, botoes, midia }: {
  cabecalho?: string; corpo: string; rodape?: string; botoes?: BotaoModelo[]; midia?: string | null;
}) {
  return (
    <div className="rounded-xl bg-muted/40 p-4">
      <div className="ml-auto max-w-sm overflow-hidden rounded-lg rounded-tr-sm bg-emerald-100 text-sm text-emerald-950 shadow-sm dark:bg-emerald-900/60 dark:text-emerald-50">
        {midia && <div className="bg-black/10 px-3 py-6 text-center text-xs">{midia === "IMAGE" ? "Imagem" : midia === "VIDEO" ? "Vídeo" : "Documento"}</div>}
        <div className="space-y-1.5 px-3 py-2">
          {cabecalho?.trim() && <p className="font-semibold">{cabecalho.trim()}</p>}
          <p className="whitespace-pre-wrap break-words">{corpo || "—"}</p>
          {rodape?.trim() && <p className="text-xs opacity-70">{rodape.trim()}</p>}
        </div>
        {(botoes?.length ?? 0) > 0 && (
          <ul className="divide-y divide-black/10 border-t border-black/10 dark:divide-white/10 dark:border-white/10">
            {botoes!.map((b, i) => <li key={i} className="px-3 py-2 text-center text-sm font-medium">{b.texto || TIPO_BOTAO[b.tipo]}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

function Contador({ atual, limite }: { atual: number; limite: number }) {
  return <span className={`text-xs tabular-nums ${atual > limite ? "text-destructive" : "text-muted-foreground"}`}>{atual} de {limite.toLocaleString("pt-BR")}</span>;
}

export function ModelosDaMeta({ novo, fecharNovo }: { novo: boolean; fecharNovo: () => void }) {
  const numeros = useNumerosWa();
  const [numeroUrl, setNumero] = useParamUrl("numero", "");
  const numeroId = numeroUrl || (numeros.data?.find((n) => n.phone_number_id === NUMERO_PADRAO) ?? numeros.data?.[0])?.phone_number_id || "";
  const q = useModelosDaConta(numeroId);
  const [busca, setBusca] = useParamUrl("busca", "", { replace: true });
  const [situacao, setSituacao] = useParamUrl("situacao", "todas");
  const [categoria, setCategoria] = useParamUrl("categoria", "todas");
  const [aberto, setAberto] = useState<string | null>(null);
  const [duplicar, setDuplicar] = useState<ModeloDaConta | null>(null);
  const [testar, setTestar] = useState<ModeloDaConta | null>(null);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (q.data ?? []).filter((m) =>
      (!termo || m.nome.includes(termo) || (m.texto ?? "").toLowerCase().includes(termo))
      && (situacao === "todas" || String(m.status ?? "").toUpperCase() === situacao)
      && (categoria === "todas" || m.categoria === categoria));
  }, [q.data, busca, situacao, categoria]);
  const situacoes = useMemo(() => [...new Set((q.data ?? []).map((m) => String(m.status ?? "").toUpperCase()).filter(Boolean))], [q.data]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={numeroId} onValueChange={(v) => setNumero(v === NUMERO_PADRAO ? null : v)}>
          <SelectTrigger className="w-64" aria-label="Número"><SelectValue placeholder="Número" /></SelectTrigger>
          <SelectContent>{(numeros.data ?? []).map((n) => <SelectItem key={n.phone_number_id} value={n.phone_number_id}>{rotuloNumero(n)}</SelectItem>)}</SelectContent>
        </Select>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input className="w-56 pl-8" placeholder="Buscar modelo" value={busca} onChange={(e) => setBusca(e.target.value || null)} aria-label="Buscar modelo" />
        </div>
        <Select value={situacao} onValueChange={(v) => setSituacao(v === "todas" ? null : v)}>
          <SelectTrigger className="w-44" aria-label="Situação"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as situações</SelectItem>
            {situacoes.map((s) => <SelectItem key={s} value={s}>{statusDoModelo(s).rotulo}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={categoria} onValueChange={(v) => setCategoria(v === "todas" ? null : v)}>
          <SelectTrigger className="w-44" aria-label="Categoria"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as categorias</SelectItem>
            <SelectItem value="MARKETING">Marketing</SelectItem>
            <SelectItem value="UTILITY">Utilidade</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="ghost" size="sm" onClick={() => q.refetch()} disabled={q.isFetching || !numeroId}>
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${q.isFetching ? "animate-spin" : ""}`} />Sincronizar
        </Button>
      </div>

      {q.error ? <ErroDeLeitura erro={q.error} tentar={() => q.refetch()} o="os modelos da Meta" />
        : q.isLoading || !q.data ? <Skeleton className="h-40 w-full" />
        : lista.length === 0 ? <div className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">Nenhum modelo encontrado.</div>
        : (
          <div className="rounded-xl border bg-card">
            <CaixaTabela className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Modelo</th>
                    <th className="px-4 py-2.5 font-medium">Categoria</th>
                    <th className="px-4 py-2.5 font-medium">Situação</th>
                    <th className="px-4 py-2.5 font-medium">Qualidade</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {lista.map((m) => {
                    const chave = `${m.nome}|${m.idioma}`;
                    const st = statusDoModelo(m.status);
                    const partes = modeloDosComponentes(m.componentes);
                    const aprovado = String(m.status ?? "").toUpperCase() === "APPROVED";
                    const ql = QUALIDADE[String(m.qualidade ?? "").toUpperCase()];
                    return (
                      <tr key={chave} className="align-top">
                        <td className="px-4 py-3">
                          <button type="button" className="text-left font-medium hover:underline" onClick={() => setAberto(aberto === chave ? null : chave)} aria-expanded={aberto === chave}>
                            {m.nome}
                          </button>
                          {m.idioma !== "pt_BR" && <span className="ml-2 text-xs text-muted-foreground">{m.idioma}</span>}
                          {aberto === chave && (
                            <div className="mt-2 max-w-xl">
                              <BalaoModelo cabecalho={partes.cabecalho} corpo={partes.corpo || (m.texto ?? "")} rodape={partes.rodape} botoes={partes.botoes} midia={partes.midia} />
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{CATEGORIA[m.categoria ?? ""] ?? m.categoria ?? "—"}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${st.classe}`}>{st.rotulo}</span>
                          {motivoDaRecusa(m.motivo_recusa) && <span className="mt-1 block text-xs text-muted-foreground">{motivoDaRecusa(m.motivo_recusa)}</span>}
                        </td>
                        <td className={`px-4 py-3 ${ql?.classe ?? "text-muted-foreground"}`}>{ql?.rotulo ?? "—"}</td>
                        <td className="px-4 py-2">
                          <div className="flex justify-end gap-1">
                            {aprovado && m.enviavel !== false && (
                              <Button variant="ghost" size="sm" onClick={() => setTestar(m)}><Send className="mr-1.5 h-3.5 w-3.5" />Testar</Button>
                            )}
                            {!partes.midia && (
                              <Button variant="ghost" size="sm" onClick={() => setDuplicar(m)}><Copy className="mr-1.5 h-3.5 w-3.5" />Duplicar</Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CaixaTabela>
          </div>
        )}
      {(novo || duplicar) && <NovoModelo numeroId={numeroId} inicial={duplicar} fechar={() => { fecharNovo(); setDuplicar(null); }} />}
      {testar && <TestarModelo numeroId={numeroId} modelo={testar} fechar={() => setTestar(null)} />}
    </>
  );
}

function NovoModelo({ numeroId, inicial, fechar }: { numeroId: string; inicial: ModeloDaConta | null; fechar: () => void }) {
  const de = useMemo(() => (inicial ? modeloDosComponentes(inicial.componentes) : null), [inicial]);
  const [nome, setNome] = useState(inicial ? `${inicial.nome}_v2` : "");
  const [categoria, setCategoria] = useState<"MARKETING" | "UTILITY">(inicial?.categoria === "UTILITY" ? "UTILITY" : "MARKETING");
  const [cabecalho, setCabecalho] = useState(de?.cabecalho ?? "");
  const [corpo, setCorpo] = useState(de?.corpo ?? "");
  const [rodape, setRodape] = useState(de?.rodape ?? "");
  const [botoes, setBotoes] = useState<BotaoModelo[]>(de?.botoes ?? []);
  const [exemplos, setExemplos] = useState<Record<string, string>>(Object.fromEntries((de?.exemplos ?? []).map((e, i) => [String(i + 1), e])));
  const [origens, setOrigens] = useState<Record<string, OrigemVar>>({});
  const [tentou, setTentou] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const vars = variaveisNumeradas(corpo);
  const origemDe = (v: string): OrigemVar => origens[v] ?? (v === "1" ? "primeiro_nome" : "fixo");
  const modelo = { nome, categoria, cabecalho, corpo, rodape, botoes, exemplos: vars.map((v) => exemplos[v] ?? "") };
  const erros = errosDoModelo(modelo);
  const criar = useCriarModelo();

  const inserirVariavel = () => {
    const n = (vars.length ? Math.max(...vars.map(Number)) : 0) + 1;
    const el = area.current;
    const pos = el ? el.selectionStart : corpo.length;
    setCorpo(`${corpo.slice(0, pos)}{{${n}}}${corpo.slice(el ? el.selectionEnd : pos)}`);
    requestAnimationFrame(() => { el?.focus(); const p = pos + `{{${n}}}`.length; el?.setSelectionRange(p, p); });
  };
  const mudarBotao = (i: number, troca: Partial<BotaoModelo>) => setBotoes((b) => b.map((x, j) => (j === i ? { ...x, ...troca } : x)));
  const enviar = async () => {
    setTentou(true);
    if (erros.length) return;
    try {
      const r = await criar.mutateAsync({
        numero_id: numeroId, ...modelo,
        origens: vars.map((v) => ({ nome: v, de: origemDe(v) })),
      });
      if (r.aviso) toast.warning(r.aviso); else toast.success(`Modelo ${r.nome} enviado para a análise da Meta.`);
      fechar();
    } catch (e) { toast.error((e as Error).message); }
  };
  const previa = corpo.replace(/\{\{\s*(\d+)\s*\}\}/g, (inteiro, n) => exemplos[n]?.trim() || inteiro);
  const borda = (estourou: boolean) => (estourou ? "border-destructive focus-visible:ring-destructive" : "");

  return (
    <Dialog open onOpenChange={(v) => { if (!v) fechar(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader><DialogTitle>{inicial ? "Duplicar modelo" : "Novo modelo"}</DialogTitle></DialogHeader>
        <div className="grid gap-6 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
              <div className="space-y-1.5">
                <Label htmlFor="modelo-nome">Nome</Label>
                <Input id="modelo-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} />
                {nomeDeModelo(nome) && <p className="font-mono text-xs text-muted-foreground">{nomeDeModelo(nome)} · pt_BR</p>}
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
            </div>
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between"><Label htmlFor="modelo-cab">Cabeçalho (opcional)</Label><Contador atual={cabecalho.trim().length} limite={LIMITES.cabecalho} /></div>
              <Input id="modelo-cab" className={borda(cabecalho.trim().length > LIMITES.cabecalho)} value={cabecalho} onChange={(e) => setCabecalho(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between">
                <Label htmlFor="modelo-corpo">Mensagem</Label>
                <Button type="button" variant="ghost" size="sm" className="h-7" onClick={inserirVariavel}><Plus className="mr-1 h-3.5 w-3.5" />Inserir variável</Button>
              </div>
              <Textarea id="modelo-corpo" ref={area} rows={9} className={borda(corpo.trim().length > LIMITES.corpo)} value={corpo} onChange={(e) => setCorpo(e.target.value)} placeholder="Oi, {{1}}! …" />
              <div className="text-right"><Contador atual={corpo.trim().length} limite={LIMITES.corpo} /></div>
            </div>
            {vars.map((v) => (
              <div key={v} className="grid gap-2 sm:grid-cols-[4rem_minmax(0,11rem)_minmax(0,1fr)] sm:items-end">
                <span className="pb-2.5 font-mono text-sm text-muted-foreground">{`{{${v}}}`}</span>
                <div className="space-y-1.5">
                  <Label>O que é</Label>
                  <Select value={origemDe(v)} onValueChange={(o) => setOrigens((x) => ({ ...x, [v]: o as OrigemVar }))}>
                    <SelectTrigger aria-label={`O que é a variável ${v}`}><SelectValue /></SelectTrigger>
                    <SelectContent>{ORIGENS.map((o) => <SelectItem key={o.id} value={o.id}>{o.rotulo}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`modelo-ex-${v}`}>Exemplo</Label>
                  <Input id={`modelo-ex-${v}`} value={exemplos[v] ?? ""} onChange={(e) => setExemplos((x) => ({ ...x, [v]: e.target.value }))} />
                </div>
              </div>
            ))}
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between"><Label htmlFor="modelo-rodape">Rodapé (opcional)</Label><Contador atual={rodape.trim().length} limite={LIMITES.rodape} /></div>
              <Input id="modelo-rodape" className={borda(rodape.trim().length > LIMITES.rodape)} value={rodape} onChange={(e) => setRodape(e.target.value)} />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Botões (opcional)</Label>
                <Button type="button" variant="ghost" size="sm" className="h-7" disabled={botoes.length >= 6}
                  onClick={() => setBotoes((b) => [...b, { tipo: "QUICK_REPLY", texto: "", destino: "" }])}><Plus className="mr-1 h-3.5 w-3.5" />Adicionar botão</Button>
              </div>
              {botoes.map((b, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[9.5rem_minmax(0,1fr)_minmax(0,1.3fr)_auto] sm:items-center">
                  <Select value={b.tipo} onValueChange={(t) => mudarBotao(i, { tipo: t as TipoBotao })}>
                    <SelectTrigger aria-label={`Tipo do botão ${i + 1}`}><SelectValue /></SelectTrigger>
                    <SelectContent>{(Object.keys(TIPO_BOTAO) as TipoBotao[]).map((t) => <SelectItem key={t} value={t}>{TIPO_BOTAO[t]}</SelectItem>)}</SelectContent>
                  </Select>
                  <Input aria-label={`Texto do botão ${i + 1}`} placeholder="Texto do botão" className={`${borda(b.texto.trim().length > LIMITES.botao)} ${b.tipo === "QUICK_REPLY" ? "sm:col-span-2" : ""}`} value={b.texto} onChange={(e) => mudarBotao(i, { texto: e.target.value })} />
                  {b.tipo === "QUICK_REPLY" ? null : (
                    <Input aria-label={`Destino do botão ${i + 1}`} placeholder={b.tipo === "URL" ? "https://…" : "55 + DDD + número"} value={b.destino ?? ""} onChange={(e) => mudarBotao(i, { destino: e.target.value })} />
                  )}
                  <Button type="button" variant="ghost" size="icon" aria-label="Remover botão" onClick={() => setBotoes((x) => x.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-3 md:sticky md:top-0 md:self-start">
            <BalaoModelo cabecalho={cabecalho} corpo={previa} rodape={rodape} botoes={botoes} />
            {tentou && erros.length > 0 && (
              <ul role="alert" className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {erros.map((e) => <li key={e}>{e}</li>)}
              </ul>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={fechar}>Cancelar</Button>
          <Button onClick={() => void enviar()} disabled={criar.isPending || !numeroId}>
            {criar.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Enviar para análise
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TestarModelo({ numeroId, modelo, fechar }: { numeroId: string; modelo: ModeloDaConta; fechar: () => void }) {
  const partes = useMemo(() => modeloDosComponentes(modelo.componentes), [modelo]);
  const vars = variaveisNumeradas(partes.corpo || modelo.texto || "");
  const [para, setPara] = useState("");
  const [valores, setValores] = useState<Record<string, string>>({});
  const testar = useTestarDisparo();
  useEffect(() => { setValores(Object.fromEntries(vars.map((v, i) => [v, partes.exemplos[i] ?? ""]))); }, [modelo]);   // eslint-disable-line react-hooks/exhaustive-deps
  const falta = para.replace(/\D/g, "").length < 10 || vars.some((v) => !(valores[v] ?? "").trim());
  const enviar = async () => {
    try {
      const r = await testar.mutateAsync({
        numero_id: numeroId, modelo_nome: modelo.nome, modelo_idioma: modelo.idioma, para, nome: "",
        variaveis: vars.map((v) => ({ nome: v, de: "fixo" as const, fallback: valores[v] })),
      });
      if (r.aviso) toast.warning(r.aviso); else toast.success(`Teste enviado para ${r.para}.`);
      fechar();
    } catch (e) { toast.error((e as Error).message); }
  };
  const previa = (partes.corpo || modelo.texto || "").replace(/\{\{\s*(\d+)\s*\}\}/g, (inteiro, n) => valores[n]?.trim() || inteiro);
  return (
    <Dialog open onOpenChange={(v) => { if (!v) fechar(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Testar {modelo.nome}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <BalaoModelo cabecalho={partes.cabecalho} corpo={previa} rodape={partes.rodape} botoes={partes.botoes} />
          <div className="space-y-1.5">
            <Label htmlFor="teste-modelo-para">Celular do teste</Label>
            <Input id="teste-modelo-para" inputMode="tel" placeholder="DDD + número" value={para} onChange={(e) => setPara(e.target.value)} />
          </div>
          {vars.map((v) => (
            <div key={v} className="space-y-1.5">
              <Label htmlFor={`teste-modelo-${v}`}>Valor de {`{{${v}}}`}</Label>
              <Input id={`teste-modelo-${v}`} value={valores[v] ?? ""} onChange={(e) => setValores((x) => ({ ...x, [v]: e.target.value }))} />
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={fechar}>Cancelar</Button>
          <Button onClick={() => void enviar()} disabled={testar.isPending || falta}>
            {testar.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}Enviar teste
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
