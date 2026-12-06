// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Equipe (`/atendimento/equipe`).
// Plano: docs/atendimento-celula/PLANO.md (Etapa 1).
//
// Estado na URL: ?busca= ?fila= ?situacao= ?pagina= e o painel aberto
// (?pessoa=<id>&painel=editar|ausencias|escala|historico|metas, ou ?painel=novo|metas).
// ⚠️ Lista e contagens vêm PAGINADAS do banco — nunca filtre aqui.
// ─────────────────────────────────────────────────────────────────────────────
import { Link } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { useParamUrl, confirmar } from "@carbo/shell";
import { toast } from "sonner";
import {
  Headset, UserPlus, Search, MoreHorizontal, Pause, Play, CalendarOff, History, Handshake,
  Pencil, UserMinus, UserCheck, ChevronLeft, ChevronRight, AlertTriangle, Loader2, Shuffle, Target, Clock,
} from "lucide-react";
import { DialogoEscala } from "@/components/atendimento/DialogoEscala";
import { textoEscala } from "@/lib/escalaAtendente";
import { DialogoMetas } from "@/components/atendimento/DialogoMetas";
import { useQueryClient } from "@tanstack/react-query";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { ProfileAvatar } from "@/components/ui/profile-avatar";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  useEquipe, useCandidatos, useAusenciasDoMembro, useHistoricoDoMembro,
  useSalvarMembro, usePausarMembro, useRemoverMembro, useRegistrarAusencia, useCancelarAusencia,
  useDistribuicao, useConfigurarFila, redistribuir,
  MOTIVO_AUSENCIA, PAPEL, MODO_FILA,
  type Membro, type Fila, type MotivoAusencia, type PapelMembro, type HistItem, type ModoFila,
} from "@/hooks/useAtendimentoEquipe";

const POR_PAGINA = 50;

const SITUACOES: { valor: string; rotulo: string }[] = [
  { valor: "ativos", rotulo: "Na equipe" },
  { valor: "disponivel", rotulo: "Disponíveis" },
  { valor: "pausado", rotulo: "Pausados" },
  { valor: "ausente", rotulo: "Ausentes" },
  { valor: "fora_horario", rotulo: "Fora do horário" },
  { valor: "fora", rotulo: "Fora da equipe" },
];

const dataBR = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${a.slice(2)}`; };
const horaBR = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const periodo = (de: string, ate: string) => (de === ate ? dataBR(de) : `${dataBR(de)} a ${dataBR(ate)}`);
const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function AtendimentoEquipe() {
  const [busca, setBusca] = useParamUrl("busca", "", { replace: true });
  const [fila, setFila] = useParamUrl("fila", "");
  const [situacao, setSituacao] = useParamUrl("situacao", "ativos");
  const [paginaUrl, setPagina] = useParamUrl("pagina", "1");
  const [pessoa, setPessoa] = useParamUrl("pessoa", "");
  const [painel, setPainel] = useParamUrl("painel", "");
  const pagina = Math.max(1, Number(paginaUrl) || 1);

  const [texto, setTexto] = useState(busca);
  useEffect(() => { setTexto(busca); }, [busca]);
  useEffect(() => {
    const t = setTimeout(() => { if (texto !== busca) { setBusca(texto); setPagina(null); } }, 300);
    return () => clearTimeout(t);
  }, [texto, busca, setBusca, setPagina]);

  const q = useEquipe({ busca, fila, situacao, pagina, porPagina: POR_PAGINA });
  const d = q.data;
  const filas = d?.filas ?? [];
  const rotuloFila = useMemo(() => new Map(filas.map((f) => [f.codigo, f.rotulo])), [filas]);
  const paginas = d ? Math.max(1, Math.ceil(d.total / d.por_pagina)) : 1;

  const abrir = (p: string | null, qual: string) => { setPessoa(p); setPainel(qual); };
  const fechar = () => { setPessoa(null); setPainel(null); };
  const membroAberto = d?.linhas.find((m) => m.user_id === pessoa) ?? null;

  const pausar = usePausarMembro();
  const remover = useRemoverMembro();
  const dist = useDistribuicao();
  const configurar = useConfigurarFila();
  const qc = useQueryClient();

  const ligarFila = async (f: Fila, ativa: boolean) => {
    if (ativa) {
      const ok = await confirmar({
        titulo: `Ligar a distribuição de ${f.rotulo}?`,
        mensagem: "O que chegar a partir de agora ganha dono pelo rodízio entre quem está disponível.",
        confirmar: "Ligar",
      });
      if (!ok) return;
    }
    configurar.mutate({ fila: f.codigo, ativa }, {
      onSuccess: () => toast.success(ativa ? "Distribuição ligada." : "Distribuição desligada."),
      onError: (e) => toast.error(erroDe(e)),
    });
  };
  const mudarModo = (f: Fila, modo: ModoFila) =>
    configurar.mutate({ fila: f.codigo, ativa: f.distribuicao_ativa, modo }, { onError: (e) => toast.error(erroDe(e)) });

  const redistribuirDe = async (m: Membro) => {
    try {
      const e = await redistribuir(m.user_id, true);
      const ml = e.mercado_livre ?? 0;
      const sh = e.shopee ?? 0;
      const total = e.conversas + e.casos + ml + sh;
      if (total === 0) { toast.info(`${m.nome} não tem nada aberto.`); return; }
      const partes = [e.conversas ? `${e.conversas} conversa${e.conversas > 1 ? "s" : ""}` : null,
        e.casos ? `${e.casos} caso${e.casos > 1 ? "s" : ""}` : null,
        ml ? `${ml} do Mercado Livre` : null,
        sh ? `${sh} da Shopee` : null].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " e $1");
      const ok = await confirmar({
        titulo: `Redistribuir ${partes} de ${m.nome}?`,
        mensagem: e.sem_ninguem > 0
          ? `${e.sem_ninguem} ficam sem dono: não há ninguém disponível para receber.`
          : "Vão para quem está disponível, pelo rodízio.",
        confirmar: "Redistribuir",
      });
      if (!ok) return;
      const r = await redistribuir(m.user_id, false);
      qc.invalidateQueries({ queryKey: ["atend-equipe"] });
      const n = r.conversas + r.casos + (r.mercado_livre ?? 0) + (r.shopee ?? 0);
      toast.success(`${n} redistribuído${n > 1 ? "s" : ""}.`);
    } catch (e) {
      toast.error(erroDe(e));
    }
  };

  const alternarPausa = (m: Membro) =>
    pausar.mutate({ userId: m.user_id, pausar: !m.pausado }, {
      onSuccess: () => toast.success(m.pausado ? `${m.nome} voltou a receber.` : `${m.nome} pausado.`),
      onError: (e) => toast.error(erroDe(e)),
    });

  const tirar = async (m: Membro) => {
    const ok = await confirmar({
      titulo: `Tirar ${m.nome} da equipe?`,
      mensagem: "Deixa de receber atendimentos. O histórico continua.",
      confirmar: "Tirar da equipe",
      perigo: true,
    });
    if (!ok) return;
    remover.mutate({ userId: m.user_id }, {
      onSuccess: () => toast.success(`${m.nome} saiu da equipe.`),
      onError: (e) => toast.error(erroDe(e)),
    });
  };

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 space-y-5">
      <CarboPageHeader
        icon={Headset}
        title="Equipe do atendimento"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => abrir(null, "metas")} className="gap-2">
              <Target className="h-4 w-4" /><span>Metas da equipe</span>
            </Button>
            <Button onClick={() => abrir(null, "novo")} className="gap-2">
              <UserPlus className="h-4 w-4" /><span>Adicionar à equipe</span>
            </Button>
          </div>
        }
      />

      {/* Filas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {filas.map((f) => (
          <CartaoFila key={f.codigo} fila={f} ativo={fila === f.codigo}
            modo={dist.data?.filas[f.codigo]?.modo ?? "rodizio"}
            desde={dist.data?.filas[f.codigo]?.distribuir_desde ?? null}
            ocupado={configurar.isPending}
            onClick={() => { setFila(fila === f.codigo ? null : f.codigo); setPagina(null); }}
            onLigar={(v) => ligarFila(f, v)} onModo={(v) => mudarModo(f, v)} />
        ))}
      </div>

      {/* Barra */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="flex flex-wrap gap-1 rounded-lg border p-1 w-fit" role="tablist">
          {SITUACOES.map((s) => (
            <button key={s.valor} role="tab" aria-selected={situacao === s.valor}
              onClick={() => { setSituacao(s.valor); setPagina(null); }}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                situacao === s.valor ? "bg-carbo-green/10 text-carbo-green" : "text-muted-foreground hover:bg-muted"}`}>
              <span>{s.rotulo}</span>
              {d && <span className="tabular-nums opacity-70">{d.contagens[s.valor as keyof typeof d.contagens] ?? 0}</span>}
            </button>
          ))}
        </div>
        <div className="relative lg:ml-auto lg:w-72">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar pessoa" className="pl-8" />
        </div>
      </div>

      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler a equipe: {erroDe(q.error)}
        </div>
      ) : q.isLoading ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : d && d.linhas.length === 0 ? (
        <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          {d.contagens.ativos === 0 && d.contagens.fora === 0 && !busca && !fila ? "Ninguém na equipe ainda." : "Ninguém com esse filtro."}
        </div>
      ) : d ? (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Pessoa</TableHead>
                <TableHead>Filas</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead className="text-right">Abertos</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.linhas.map((m) => (
                <TableRow key={m.user_id}>
                  <TableCell>
                    <div className="flex items-center gap-3 min-w-0">
                      <ProfileAvatar avatarUrl={m.avatar_url} fullName={m.nome} userId={m.user_id} size={32} />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{m.nome}</div>
                        <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                          <span>{PAPEL[m.papel]}</span>
                          {!m.tem_app && m.ativo && (
                            <span className="inline-flex items-center gap-1 text-warning-foreground">
                              <AlertTriangle className="h-3 w-3" />sem o app Atendimento
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {m.filas.length === 0
                        ? <span className="text-xs text-muted-foreground">—</span>
                        : m.filas.map((c) => <CarboBadge key={c} variant="outline">{rotuloFila.get(c) ?? c}</CarboBadge>)}
                    </div>
                  </TableCell>
                  <TableCell><Situacao m={m} /></TableCell>
                  <TableCell className="text-right tabular-nums whitespace-nowrap">
                    {m.ativo ? (
                      <>
                        <span className={m.capacidade != null && (dist.data?.cargas[m.user_id] ?? 0) >= m.capacidade ? "text-destructive font-semibold" : ""}>
                          {dist.data ? (dist.data.cargas[m.user_id] ?? 0) : "…"}
                        </span>
                        {m.capacidade != null && <span className="text-muted-foreground"> / {m.capacidade}</span>}
                      </>
                    ) : "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      {m.ativo && m.situacao !== "ausente" && (
                        <Button variant="outline" size="sm" className="gap-1.5" disabled={pausar.isPending}
                          onClick={() => alternarPausa(m)} title={m.pausado ? "Retomar" : "Pausar"}>
                          {m.pausado ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                          <span className="hidden min-[1800px]:inline">{m.pausado ? "Retomar" : "Pausar"}</span>
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Mais ações">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {m.ativo ? (
                            <>
                              <DropdownMenuItem onSelect={() => setTimeout(() => abrir(m.user_id, "editar"))}>
                                <Pencil className="h-4 w-4 mr-2" />Editar
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => setTimeout(() => abrir(m.user_id, "ausencias"))}>
                                <CalendarOff className="h-4 w-4 mr-2" />Ausências
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => setTimeout(() => abrir(m.user_id, "escala"))}>
                                <Clock className="h-4 w-4 mr-2" />Escala
                              </DropdownMenuItem>
                              {m.papel === "atendente" && (
                                <DropdownMenuItem onSelect={() => setTimeout(() => abrir(m.user_id, "metas"))}>
                                  <Target className="h-4 w-4 mr-2" />Metas
                                </DropdownMenuItem>
                              )}
                            </>
                          ) : (
                            <DropdownMenuItem onSelect={() => setTimeout(() => abrir(m.user_id, "editar"))}>
                              <UserCheck className="h-4 w-4 mr-2" />Voltar à equipe
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onSelect={() => setTimeout(() => abrir(m.user_id, "historico"))}>
                            <History className="h-4 w-4 mr-2" />Histórico
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild>
                            <Link to={`/atendimento/feedbacks?pessoa=${m.user_id}`}>
                              <Handshake className="h-4 w-4 mr-2" />Feedback 1:1
                            </Link>
                          </DropdownMenuItem>
                          {m.ativo && (
                            <DropdownMenuItem onSelect={() => setTimeout(() => redistribuirDe(m))}>
                              <Shuffle className="h-4 w-4 mr-2" />Redistribuir abertos
                            </DropdownMenuItem>
                          )}
                          {m.ativo && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem className="text-destructive" onSelect={() => setTimeout(() => tirar(m))}>
                                <UserMinus className="h-4 w-4 mr-2" />Tirar da equipe
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}

      {d && paginas > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button aria-label="Página anterior" variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(String(pagina - 1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="tabular-nums text-muted-foreground">{pagina} de {paginas}</span>
          <Button aria-label="Próxima página" variant="outline" size="sm" disabled={pagina >= paginas} onClick={() => setPagina(String(pagina + 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      {painel === "novo" && <DialogoMembro filas={filas} membro={null} onFechar={fechar} />}
      {painel === "editar" && membroAberto && <DialogoMembro filas={filas} membro={membroAberto} onFechar={fechar} />}
      {painel === "ausencias" && membroAberto && <DialogoAusencias membro={membroAberto} onFechar={fechar} />}
      {painel === "escala" && membroAberto && <DialogoEscala userId={membroAberto.user_id} nome={membroAberto.nome} onFechar={fechar} />}
      {painel === "metas" && !pessoa && <DialogoMetas userId={null} onFechar={fechar} />}
      {painel === "metas" && pessoa && membroAberto && <DialogoMetas userId={pessoa} nome={membroAberto.nome} onFechar={fechar} />}
      {painel === "historico" && pessoa && (
        <DialogoHistorico userId={pessoa} nome={membroAberto?.nome ?? ""} filas={rotuloFila} onFechar={fechar} />
      )}
    </main>
  );
}

function CartaoFila({ fila, ativo, modo, desde, ocupado, onClick, onLigar, onModo }: {
  fila: Fila; ativo: boolean; modo: ModoFila; desde: string | null; ocupado: boolean;
  onClick: () => void; onLigar: (v: boolean) => void; onModo: (v: ModoFila) => void;
}) {
  return (
    <div className={`rounded-lg border transition-colors ${ativo ? "border-carbo-green bg-carbo-green/5" : ""}`}>
      <button onClick={onClick} aria-pressed={ativo} className="w-full text-left p-4 pb-3 rounded-t-lg hover:bg-muted/50">
        <div className="font-medium">{fila.rotulo}</div>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span><span className="tabular-nums font-semibold text-foreground">{fila.membros}</span> na fila</span>
          <span><span className={`tabular-nums font-semibold ${fila.disponiveis === 0 && fila.membros > 0 ? "text-destructive" : "text-foreground"}`}>{fila.disponiveis}</span> disponíveis</span>
        </div>
      </button>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-2.5">
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={fila.distribuicao_ativa} disabled={ocupado} onCheckedChange={onLigar} aria-label="Distribuição automática" />
          <span>Distribuição automática</span>
        </label>
        <Select value={modo} onValueChange={(v) => onModo(v as ModoFila)} disabled={ocupado}>
          <SelectTrigger className="h-8 w-auto min-w-[9rem] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(Object.keys(MODO_FILA) as ModoFila[]).map((k) => <SelectItem key={k} value={k}>{MODO_FILA[k]}</SelectItem>)}
          </SelectContent>
        </Select>
        {fila.distribuicao_ativa && desde && (
          <span className="text-xs text-muted-foreground">desde {horaBR(desde)}</span>
        )}
      </div>
    </div>
  );
}

function Situacao({ m }: { m: Membro }) {
  const prox = m.proximas_ausencias[0];
  let selo: JSX.Element;
  let sub: string | null = null;
  if (m.situacao === "fora") {
    selo = <CarboBadge variant="draft">Fora da equipe</CarboBadge>;
    sub = m.saiu_em ? `desde ${dataBR(m.saiu_em)}` : null;
  } else if (m.situacao === "ausente" && m.ausencia_atual) {
    selo = <CarboBadge variant="cancelled">{MOTIVO_AUSENCIA[m.ausencia_atual.motivo]}</CarboBadge>;
    sub = `até ${dataBR(m.ausencia_atual.ate)}`;
  } else if (m.situacao === "pausado") {
    selo = <CarboBadge variant="paused">Pausado</CarboBadge>;
    sub = m.pausado_desde ? `desde ${horaBR(m.pausado_desde)}` : null;
  } else if (m.situacao === "fora_horario") {
    selo = <CarboBadge variant="draft">Fora do horário</CarboBadge>;
  } else {
    selo = <CarboBadge variant="completed">Disponível</CarboBadge>;
  }
  return (
    <div className="space-y-0.5">
      <div className="flex flex-wrap items-center gap-1.5">{selo}{sub && <span className="text-xs text-muted-foreground">{sub}</span>}</div>
      {m.situacao !== "fora" && m.escala?.atual && (
        <div className="flex items-center gap-1 text-xs text-muted-foreground"><Clock className="h-3 w-3" />{textoEscala(m.escala.atual)}</div>
      )}
      {m.situacao !== "fora" && m.escala?.proxima && (
        <div className="text-xs text-muted-foreground">De {dataBR(m.escala.proxima.vigente_desde)}: {textoEscala(m.escala.proxima)}</div>
      )}
      {prox && m.situacao !== "fora" && (
        <div className="text-xs text-muted-foreground">{MOTIVO_AUSENCIA[prox.motivo]} {periodo(prox.de, prox.ate)}</div>
      )}
    </div>
  );
}

// ── Adicionar / editar ──────────────────────────────────────────────────────
function DialogoMembro({ filas, membro, onFechar }: { filas: Fila[]; membro: Membro | null; onFechar: () => void }) {
  const novo = membro === null;
  const [buscaPessoa, setBuscaPessoa] = useState("");
  const [buscaDeb, setBuscaDeb] = useState("");
  useEffect(() => { const t = setTimeout(() => setBuscaDeb(buscaPessoa), 250); return () => clearTimeout(t); }, [buscaPessoa]);
  const cand = useCandidatos(buscaDeb, novo);
  const [escolhido, setEscolhido] = useState<{ user_id: string; nome: string; avatar_url: string | null } | null>(
    membro ? { user_id: membro.user_id, nome: membro.nome, avatar_url: membro.avatar_url } : null);
  const [papel, setPapel] = useState<PapelMembro>(membro?.papel ?? "atendente");
  // Pessoa nova nasce em todas as filas ativas; a lista de filas pode chegar
  // depois do diálogo abrir (link com ?painel=novo), por isso o nulo.
  const [escolhidas, setMarcadas] = useState<string[] | null>(membro?.filas ?? null);
  const marcadas = escolhidas ?? filas.filter((f) => f.ativa).map((f) => f.codigo);
  const [limite, setLimite] = useState(membro?.capacidade ? String(membro.capacidade) : "");
  const salvar = useSalvarMembro();

  const limiteNum = limite.trim() === "" ? null : Number(limite);
  const limiteOk = limiteNum === null || (Number.isInteger(limiteNum) && limiteNum >= 1 && limiteNum <= 1000);

  const enviar = () => {
    if (!escolhido) return;
    salvar.mutate({ userId: escolhido.user_id, papel, filas: marcadas, capacidade: limiteNum }, {
      onSuccess: () => { toast.success(novo || !membro?.ativo ? `${escolhido.nome} está na equipe.` : "Salvo."); onFechar(); },
      onError: (e) => toast.error(erroDe(e)),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onFechar(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{novo ? "Adicionar à equipe" : membro?.ativo ? `Editar ${membro.nome}` : `Voltar ${membro?.nome} à equipe`}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {novo && (
            <div className="space-y-2">
              <Label>Pessoa</Label>
              {escolhido ? (
                <div className="flex items-center gap-3 rounded-md border p-2">
                  <ProfileAvatar avatarUrl={escolhido.avatar_url} fullName={escolhido.nome} userId={escolhido.user_id} size={28} />
                  <span className="flex-1 truncate font-medium">{escolhido.nome}</span>
                  <Button variant="ghost" size="sm" onClick={() => setEscolhido(null)}>Trocar</Button>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input autoFocus value={buscaPessoa} onChange={(e) => setBuscaPessoa(e.target.value)} placeholder="Nome de quem tem o app Atendimento" className="pl-8" />
                  </div>
                  <div className="max-h-56 overflow-y-auto rounded-md border divide-y">
                    {cand.error ? (
                      <div className="p-3 text-sm text-destructive">{erroDe(cand.error)}</div>
                    ) : cand.isLoading ? (
                      <div className="p-3 text-sm text-muted-foreground">Buscando…</div>
                    ) : (cand.data ?? []).length === 0 ? (
                      <div className="p-3 text-sm text-muted-foreground">Ninguém com o app Atendimento com esse nome.</div>
                    ) : (cand.data ?? []).map((c) => (
                      <button key={c.user_id} onClick={() => setEscolhido(c)}
                        className="flex w-full items-center gap-3 p-2 text-left hover:bg-muted/50">
                        <ProfileAvatar avatarUrl={c.avatar_url} fullName={c.nome} userId={c.user_id} size={28} />
                        <span className="flex-1 truncate">{c.nome}</span>
                        {c.saiu_da_equipe && <span className="text-xs text-muted-foreground">já foi da equipe</span>}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label>Papel</Label>
            <Select value={papel} onValueChange={(v) => setPapel(v as PapelMembro)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="atendente">Atendente</SelectItem>
                <SelectItem value="lider">Líder</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Filas</Label>
            <div className="space-y-2">
              {filas.map((f) => (
                <label key={f.codigo} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={marcadas.includes(f.codigo)}
                    onCheckedChange={(v) => setMarcadas(v ? [...new Set([...marcadas, f.codigo])] : marcadas.filter((x) => x !== f.codigo))} />
                  <span>{f.rotulo}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="limite">Limite de abertos</Label>
            <Input id="limite" inputMode="numeric" value={limite} placeholder="Sem limite"
              onChange={(e) => setLimite(e.target.value.replace(/\D/g, ""))} className="w-40" />
            {!limiteOk && <p className="text-xs text-destructive">De 1 a 1000, ou vazio.</p>}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={enviar} disabled={!escolhido || !limiteOk || salvar.isPending}>
            {salvar.isPending ? "Salvando…" : novo || !membro?.ativo ? "Adicionar" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Ausências ───────────────────────────────────────────────────────────────
function DialogoAusencias({ membro, onFechar }: { membro: Membro; onFechar: () => void }) {
  const lista = useAusenciasDoMembro(membro.user_id);
  const registrar = useRegistrarAusencia();
  const cancelar = useCancelarAusencia();
  const [motivo, setMotivo] = useState<MotivoAusencia>("folga");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [obs, setObs] = useState("");
  const valido = de && ate && ate >= de;

  const enviar = () => registrar.mutate({ userId: membro.user_id, motivo, de, ate, observacao: obs }, {
    onSuccess: () => { toast.success("Ausência registrada."); setDe(""); setAte(""); setObs(""); },
    onError: (e) => toast.error(erroDe(e)),
  });

  const desfazer = async (id: string, texto: string) => {
    if (!(await confirmar({ titulo: "Cancelar esta ausência?", mensagem: texto, confirmar: "Cancelar ausência", perigo: true }))) return;
    cancelar.mutate({ id }, { onError: (e) => toast.error(erroDe(e)) });
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onFechar(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Ausências · {membro.nome}</DialogTitle></DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            {lista.error ? <p className="text-sm text-destructive">{erroDe(lista.error)}</p>
              : lista.isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p>
              : (lista.data?.vigentes ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma ausência marcada.</p>
              : lista.data!.vigentes.map((a) => (
                <div key={a.id} className="flex items-center gap-2 rounded-md border p-2 text-sm">
                  <CarboBadge variant="outline">{MOTIVO_AUSENCIA[a.motivo]}</CarboBadge>
                  <span className="tabular-nums">{periodo(a.de, a.ate)}</span>
                  {a.observacao && <span className="truncate text-muted-foreground">{a.observacao}</span>}
                  <Button variant="ghost" size="sm" className="ml-auto text-destructive"
                    onClick={() => desfazer(a.id, `${MOTIVO_AUSENCIA[a.motivo]} ${periodo(a.de, a.ate)}`)}>Cancelar</Button>
                </div>
              ))}
            {(lista.data?.passadas ?? []).length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">Anteriores</summary>
                <div className="mt-2 space-y-1">
                  {lista.data!.passadas.map((a) => (
                    <div key={a.id} className="flex gap-2 text-muted-foreground">
                      <span>{MOTIVO_AUSENCIA[a.motivo]}</span><span className="tabular-nums">{periodo(a.de, a.ate)}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>

          <div className="space-y-3 rounded-md border p-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label>Motivo</Label>
                <Select value={motivo} onValueChange={(v) => setMotivo(v as MotivoAusencia)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(MOTIVO_AUSENCIA) as MotivoAusencia[]).map((k) => (
                      <SelectItem key={k} value={k}>{MOTIVO_AUSENCIA[k]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5"><Label>De</Label><DatePickerInput className="w-full" value={de} onChange={(v) => { setDe(v); if (!ate || v > ate) setAte(v); }} /></div>
              <div className="flex flex-col gap-1.5"><Label>Até</Label><DatePickerInput className="w-full" value={ate} onChange={setAte} /></div>
            </div>
            <Textarea value={obs} onChange={(e) => setObs(e.target.value.slice(0, 500))} placeholder="Observação" rows={2} />
            <div className="flex justify-end">
              <Button onClick={enviar} disabled={!valido || registrar.isPending}>
                {registrar.isPending ? "Registrando…" : "Registrar ausência"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── Histórico ───────────────────────────────────────────────────────────────
const ACAO: Record<string, string> = {
  entrou: "Entrou na equipe", voltou: "Voltou à equipe", editado: "Cadastro alterado", saiu: "Saiu da equipe",
  pausado: "Pausado", retomado: "Retomou", ausencia: "Ausência registrada", ausencia_cancelada: "Ausência cancelada",
  redistribuido: "Abertos redistribuídos",
};

function descreverHist(h: HistItem, filas: Map<string, string>): string | null {
  const det = h.detalhe ?? {};
  if (h.acao === "ausencia") {
    const a = det as { motivo?: MotivoAusencia; de?: string; ate?: string };
    return a.motivo && a.de && a.ate ? `${MOTIVO_AUSENCIA[a.motivo]} ${periodo(a.de, a.ate)}` : null;
  }
  if (h.acao === "redistribuido") {
    const r = det as { conversas?: number; casos?: number; mercado_livre?: number; shopee?: number; sem_ninguem?: number };
    return [r.conversas ? `${r.conversas} conversa(s)` : null, r.casos ? `${r.casos} caso(s)` : null,
      r.mercado_livre ? `${r.mercado_livre} do Mercado Livre` : null,
      r.shopee ? `${r.shopee} da Shopee` : null,
      r.sem_ninguem ? `${r.sem_ninguem} sem dono` : null].filter(Boolean).join(" · ") || null;
  }
  if (h.acao === "entrou" || h.acao === "voltou" || h.acao === "editado") {
    const dep = (det as { depois?: { papel?: PapelMembro; capacidade?: number | null; filas?: string[] } }).depois;
    if (!dep) return null;
    const partes = [dep.papel ? PAPEL[dep.papel] : null,
      dep.filas?.length ? dep.filas.map((c) => filas.get(c) ?? c).join(", ") : "sem fila",
      dep.capacidade ? `limite ${dep.capacidade}` : null];
    return partes.filter(Boolean).join(" · ");
  }
  return null;
}

function DialogoHistorico({ userId, nome, filas, onFechar }: { userId: string; nome: string; filas: Map<string, string>; onFechar: () => void }) {
  const [paginas, setPaginas] = useState<(number | null)[]>([null]);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onFechar(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Histórico{nome ? ` · ${nome}` : ""}</DialogTitle></DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto space-y-2">
          {paginas.map((antes, i) => (
            <PaginaHist key={String(antes)} userId={userId} antes={antes} filas={filas}
              ultima={i === paginas.length - 1} onMais={(p) => setPaginas((xs) => [...xs, p])} />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PaginaHist({ userId, antes, filas, ultima, onMais }: {
  userId: string; antes: number | null; filas: Map<string, string>; ultima: boolean; onMais: (p: number) => void;
}) {
  const q = useHistoricoDoMembro(userId, antes);
  if (q.error) return <p className="text-sm text-destructive">{erroDe(q.error)}</p>;
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  const linhas = q.data?.linhas ?? [];
  if (linhas.length === 0 && antes === null) return <p className="text-sm text-muted-foreground">Sem registros.</p>;
  return (
    <>
      {linhas.map((h) => {
        const det = descreverHist(h, filas);
        return (
          <div key={h.id} className="rounded-md border p-2 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">{ACAO[h.acao] ?? h.acao}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{horaBR(h.em)}</span>
            </div>
            {det && <div className="text-muted-foreground">{det}</div>}
            {h.por_nome && <div className="text-xs text-muted-foreground">por {h.por_nome}</div>}
          </div>
        );
      })}
      {ultima && q.data?.proximo != null && (
        <Button variant="ghost" size="sm" className="w-full" onClick={() => onMais(q.data!.proximo!)}>Carregar mais</Button>
      )}
    </>
  );
}
