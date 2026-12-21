// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Painel da célula (`/atendimento/painel`).
// Plano: docs/atendimento-celula/PLANO.md (Etapa 4).
//
// Estado na URL: ?semanas=8 ?numero= ?semana=<domingo> ?indicador= ?resumo=1
// ⚠️ Tudo vem agregado do banco (20261218), com as MESMAS definições do Painel
//    do atendimento (rodadas, horário útil, FCR maduro). Aqui só divide e formata.
// ⚠️ "Dentro da meta": da PESSOA ÷ as respondidas dela; do TIME ÷ a base do SLA.
// ⚠️ METAS (20261237): vêm numa leitura À PARTE (`useMetasPainel`); falhou ⇒ o
//    painel segue sem elas. A comparação é `lib/metaAtendente.ts`. Semana em
//    andamento mostra a meta sem julgar (verde/vermelho só na semana fechada).
// ⚠️ EXPORTAR: a planilha sai dos MESMOS dados já na tela (`lib/relatorioCelula.ts`):
//    a semana escolhida ou todas as do período, com o filtro de número.
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo, useState } from "react";
import { useParamUrl, ErroDeLeitura } from "@carbo/shell";
import { BarChart3, ChevronLeft, ChevronRight, Loader2, ArrowDown, ArrowUp, Settings2, Target, Download, Newspaper } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { ProfileAvatar } from "@/components/ui/profile-avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePainelCelula, type LinhaCelula, type PessoaCelula } from "@/hooks/usePainelCelula";
import { corDaNota } from "@/lib/monitoriaNota";
import { ConfigDialog, useConfigAtendimento } from "@/components/atendimento/ConfigDialog";
import { DialogoMetas } from "@/components/atendimento/DialogoMetas";
import { ResumoSemanalDialog } from "@/components/atendimento/ResumoSemanal";
import { useMetasPainel } from "@/hooks/useMetasAtendente";
import {
  alvo, avaliar, respondidasTotal, fmtMeta, metaDoTime, placar, realizado,
  type CampoMeta, type MetaSemana, type Resultado,
} from "@/lib/metaAtendente";
import { montarRelatorio, nomeArquivo, paraCsv } from "@/lib/relatorioCelula";

const COR_RESULTADO: Record<Exclude<Resultado, null>, string> = { atingiu: "text-success", faltou: "text-destructive" };
type MetaDaLinha = Pick<MetaSemana, "meta" | "fator"> | null;

const diaMes = (iso: string) => { const [, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}`; };
const somaDias = (iso: string, n: number) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};
const erroDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
const num = (n: number | null | undefined, casas = 0) =>
  n == null ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const pct = (a: number, b: number) => (b > 0 ? (100 * a) / b : null);
const fmtPct = (v: number | null) => (v == null ? "—" : `${Math.round(v)}%`);
function fmtMin(m: number | null | undefined) {
  if (m == null) return "—";
  if (m < 60) return `${Math.round(m)} min`;
  if (m < 1440) { const h = Math.floor(m / 60); const r = Math.round(m % 60); return r ? `${h} h ${String(r).padStart(2, "0")}` : `${h} h`; }
  return `${(m / 1440).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} d`;
}
const fmtHoras = (h: number | null | undefined) => (h == null ? "—" : fmtMin(h * 60));
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const VAZIA: Omit<LinhaCelula, "semana" | "chave"> = {
  respondidas: 0, primeiras: 0, dentro_meta: 0, tmr_util_mediana: null, tmr_util_p90: null, tmr_mediana: null,
  pedem: 0, pedem_encerradas: 0, sla_base: 0, perdidas: 0, fechadas_sem_resposta: 0, fcr: 0, fcr_base: 0,
  mensagens: 0, falharam: 0, resolvidas: 0, resolvidas_maduras: 0, reabertas_maduras: 0,
  casos_abertos: 0, casos_encerrados: 0, caso_horas_mediana: null, reembolsos: 0, reembolsos_valor: 0,
  monit_avaliadas: 0, monit_media: null, monit_falhas: 0,
  mkt_respondidas: 0, mkt_ml: 0, mkt_shopee: 0, mkt_tmr_util_mediana: null,
};

/** Os indicadores da visão "semana a semana". `menor` = quanto menor, melhor. */
const INDICADORES: { valor: string; rotulo: string; menor?: boolean; campo?: CampoMeta;
  calc: (l: LinhaCelula, time: boolean) => number | null; fmt: (v: number | null) => string }[] = [
  { valor: "respondidas", rotulo: "Respondidas", campo: "respondidas", calc: (l) => respondidasTotal(l), fmt: (v) => num(v) },
  { valor: "marketplace", rotulo: "Respondidas no marketplace", calc: (l) => l.mkt_respondidas, fmt: (v) => num(v) },
  { valor: "tempo", rotulo: "Tempo de resposta", menor: true, campo: "tmr_util_max", calc: (l) => l.tmr_util_mediana, fmt: fmtMin },
  { valor: "tempo_mkt", rotulo: "Tempo de resposta no marketplace", menor: true, calc: (l) => l.mkt_tmr_util_mediana, fmt: fmtMin },
  { valor: "meta", rotulo: "Dentro da meta", campo: "dentro_meta_pct", calc: (l, t) => pct(l.dentro_meta, t ? l.sla_base : l.respondidas), fmt: fmtPct },
  { valor: "fcr", rotulo: "Resolvidas no 1º contato", campo: "fcr_pct", calc: (l) => pct(l.fcr, l.fcr_base), fmt: fmtPct },
  { valor: "sem_resposta", rotulo: "Fechadas sem resposta", menor: true, campo: "sem_resposta_max", calc: (l) => l.fechadas_sem_resposta, fmt: (v) => num(v) },
  { valor: "resolvidas", rotulo: "Conversas resolvidas", calc: (l) => l.resolvidas, fmt: (v) => num(v) },
  { valor: "reabertas", rotulo: "Reabertas", menor: true, calc: (l) => pct(l.reabertas_maduras, l.resolvidas_maduras), fmt: fmtPct },
  { valor: "casos", rotulo: "Casos encerrados", campo: "casos_encerrados", calc: (l) => l.casos_encerrados, fmt: (v) => num(v) },
  { valor: "caso_tempo", rotulo: "Tempo do caso", menor: true, calc: (l) => l.caso_horas_mediana, fmt: fmtHoras },
  { valor: "reembolsos", rotulo: "Reembolsos pedidos", calc: (l) => l.reembolsos, fmt: (v) => num(v) },
  { valor: "monitoria", rotulo: "Nota da monitoria", campo: "monit_nota", calc: (l) => l.monit_media, fmt: (v) => num(v, 1) },
  { valor: "mensagens", rotulo: "Mensagens enviadas", calc: (l) => l.mensagens, fmt: (v) => num(v) },
];

export default function AtendimentoPainel() {
  const [semanasUrl, setSemanas] = useParamUrl("semanas", "8");
  const [numero, setNumero] = useParamUrl("numero", "");
  const [semanaUrl, setSemana] = useParamUrl("semana", "");
  const [indicador, setIndicador] = useParamUrl("indicador", "respondidas");
  const [resumo, setResumo] = useParamUrl("resumo", "");
  const semanas = [4, 8, 12, 26].includes(Number(semanasUrl)) ? Number(semanasUrl) : 8;

  const q = usePainelCelula({ semanas, numero });
  const d = q.data;
  const qm = useMetasPainel(semanas);
  const metas = qm.data?.metas ?? [];
  const idxMeta = useMemo(() => {
    const m = new Map<string, MetaSemana>();
    for (const x of qm.data?.metas ?? []) m.set(`${x.semana}|${x.chave}`, x);
    return m;
  }, [qm.data]);
  const metaDe = (semana: string, chave: string): MetaDaLinha =>
    chave === "*" ? metaDoTime(semana, metas) : idxMeta.get(`${semana}|${chave}`) ?? null;
  const [metasAbertas, setMetasAbertas] = useState(false);

  const idx = useMemo(() => {
    const m = new Map<string, LinhaCelula>();
    for (const l of d?.linhas ?? []) m.set(`${l.semana}|${l.chave}`, l);
    return m;
  }, [d]);
  const linha = (semana: string, chave: string): LinhaCelula => idx.get(`${semana}|${chave}`) ?? { semana, chave, ...VAZIA };

  // A semana escolhida: a da URL, ou a última COMPLETA (a atual ainda está correndo).
  const lista = d?.semanas ?? [];
  const semana = lista.includes(semanaUrl) ? semanaUrl : (lista.length > 1 ? lista[lista.length - 2] : lista[0] ?? "");
  const pos = lista.indexOf(semana);
  const anterior = pos > 0 ? lista[pos - 1] : null;
  const emAndamento = semana === lista[lista.length - 1];

  const ind = INDICADORES.find((i) => i.valor === indicador) ?? INDICADORES[0];
  const pessoas = d?.pessoas ?? [];
  // Horário e metas do time (saiu do app Atendimento: só a gestão altera).
  const [configAberta, setConfigAberta] = useState(false);
  const cfg = useConfigAtendimento();

  const exportar = (quais: string[]) => {
    if (!d) return;
    const csv = paraCsv(montarRelatorio(d, linha, metaDe, quais));
    const rotulo = numero ? d.numeros.find((n) => n.id === numero)?.rotulo ?? numero : null;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = nomeArquivo(quais, rotulo);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <main className="mx-auto max-w-7xl px-4 sm:px-6 py-6 space-y-5">
      {cfg.data && <ConfigDialog aberto={configAberta} onAberto={setConfigAberta} config={cfg.data} />}
      {metasAbertas && <DialogoMetas userId={null} onFechar={() => setMetasAbertas(false)} />}
      {resumo === "1" && <ResumoSemanalDialog onFechar={() => setResumo(null)} />}
      <CarboPageHeader
        icon={BarChart3}
        title="Painel da célula"
        actions={
          <div className="flex flex-wrap gap-2">
            {d && d.numeros.length > 1 && (
              <Select value={numero || "todos"} onValueChange={(v) => setNumero(v === "todos" ? null : v)}>
                <SelectTrigger className="w-48" aria-label="Número"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os números da célula</SelectItem>
                  {d.numeros.map((n) => <SelectItem key={n.id} value={n.id}>{n.rotulo}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Select value={String(semanas)} onValueChange={(v) => { setSemanas(v === "8" ? null : v); setSemana(null); }}>
              <SelectTrigger className="w-52" aria-label="Período"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[4, 8, 12, 26].map((n) => <SelectItem key={n} value={String(n)}>Últimas {n} semanas</SelectItem>)}
              </SelectContent>
            </Select>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={!d}>
                  <Download className="mr-1.5 h-4 w-4" /><span>Exportar</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {semana && (
                  <DropdownMenuItem onSelect={() => exportar([semana])}>
                    Semana de {diaMes(semana)} a {diaMes(somaDias(semana, 6))}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => exportar(lista)}>Todas as {lista.length} semanas</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" onClick={() => setResumo("1")}>
              <Newspaper className="mr-1.5 h-4 w-4" /><span>Resumo semanal</span>
            </Button>
            <Button variant="outline" onClick={() => setMetasAbertas(true)}>
              <Target className="mr-1.5 h-4 w-4" /><span>Metas</span>
            </Button>
            {cfg.data && (
              <Button variant="outline" onClick={() => setConfigAberta(true)}>
                <Settings2 className="mr-1.5 h-4 w-4" /><span>Horário e metas</span>
              </Button>
            )}
          </div>
        }
      />

      {qm.error && <ErroDeLeitura compacto erro={qm.error} tentar={qm.refetch} o="as metas" />}

      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler o painel: {erroDe(q.error)}
        </div>
      ) : q.isLoading || !d ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : (
        <>
          {/* Semana escolhida */}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="icon" className="h-9 w-9" disabled={pos <= 0}
              onClick={() => setSemana(lista[pos - 1])} aria-label="Semana anterior"><ChevronLeft className="h-4 w-4" /></Button>
            <div className="min-w-[9rem] text-center font-medium tabular-nums">{diaMes(semana)} a {diaMes(somaDias(semana, 6))}</div>
            <Button variant="outline" size="icon" className="h-9 w-9" disabled={pos >= lista.length - 1}
              onClick={() => setSemana(lista[pos + 1])} aria-label="Próxima semana"><ChevronRight className="h-4 w-4" /></Button>
            {emAndamento && <CarboBadge variant="outline">em andamento</CarboBadge>}
            <span className="ml-auto text-xs text-muted-foreground">
              Meta de resposta {d.config.meta_resposta_min} min · {d.config.hora_inicio} às {d.config.hora_fim}
            </span>
          </div>

          <Cartoes atual={linha(semana, "*")} ant={anterior ? linha(anterior, "*") : null} />

          {/* Por atendente na semana */}
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Por atendente</h2>
            {pessoas.length === 0 ? (
              <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
                Ninguém na equipe. Monte a equipe em Atendimento → Equipe.
              </div>
            ) : (
              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Atendente</TableHead>
                      <TableHead className="text-right">Metas</TableHead>
                      <TableHead className="text-right">Respondidas</TableHead>
                      <TableHead className="text-right">Tempo de resposta</TableHead>
                      <TableHead className="text-right">Dentro da meta</TableHead>
                      <TableHead className="text-right">1º contato</TableHead>
                      <TableHead className="text-right">Fechadas sem resposta</TableHead>
                      <TableHead className="text-right">Reabertas</TableHead>
                      <TableHead className="text-right">Casos encerrados</TableHead>
                      <TableHead className="text-right">Reembolsos</TableHead>
                      <TableHead className="text-right">Monitoria</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pessoas.map((p) => (
                      <LinhaPessoa key={p.user_id} p={p} l={linha(semana, p.user_id)}
                        meta={p.na_equipe && p.papel === "atendente" ? metaDe(semana, p.user_id) : null} andamento={emAndamento} />
                    ))}
                    <LinhaPessoa time l={linha(semana, "*")} meta={metaDe(semana, "*")} andamento={emAndamento} />
                  </TableBody>
                </Table>
              </div>
            )}
          </section>

          {/* Semana a semana */}
          <section className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">Semana a semana</h2>
              <Select value={ind.valor} onValueChange={(v) => setIndicador(v === "respondidas" ? null : v)}>
                <SelectTrigger className="w-60 ml-auto" aria-label="Indicador"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {INDICADORES.map((i) => <SelectItem key={i.valor} value={i.valor}>{i.rotulo}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Atendente</TableHead>
                    {lista.map((s) => (
                      <TableHead key={s} className={`text-right tabular-nums ${s === semana ? "text-foreground" : ""}`}>
                        <button type="button" onClick={() => setSemana(s)} className="hover:underline">{diaMes(s)}</button>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...pessoas.map((p) => ({ chave: p.user_id, nome: p.nome, time: false })), { chave: "*", nome: "Time", time: true }].map((r) => (
                    <TableRow key={r.chave} className={r.time ? "bg-muted/40 font-medium" : ""}>
                      <TableCell className="whitespace-nowrap">{r.nome}</TableCell>
                      {lista.map((s) => {
                        const v = ind.calc(linha(s, r.chave), r.time);
                        const fechada = s !== lista[lista.length - 1];
                        const m = ind.campo ? alvo(ind.campo, metaDe(s, r.chave)) : null;
                        const res = ind.campo && fechada ? avaliar(ind.campo, v, m) : null;
                        return (
                          <TableCell key={s} className={`text-right tabular-nums ${s === semana ? "bg-carbo-green/5" : ""} ${
                            res ? COR_RESULTADO[res] : ind.valor === "monitoria" ? corDaNota(v) : ""}`}>
                            {ind.fmt(v)}
                            {m != null && <div className="whitespace-nowrap text-[11px] font-normal text-muted-foreground">meta {fmtMeta(ind.campo!, m)}</div>}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}

function Cartoes({ atual, ant }: { atual: LinhaCelula; ant: LinhaCelula | null }) {
  const c: { rotulo: string; valor: string; delta: number | null; menor?: boolean; detalhe?: string; sufixo?: string }[] = [
    { rotulo: "Respondidas", valor: num(respondidasTotal(atual)),
      delta: ant ? respondidasTotal(atual) - respondidasTotal(ant) : null,
      detalhe: atual.mkt_respondidas > 0
        ? `${num(atual.respondidas)} no WhatsApp · ${num(atual.mkt_respondidas)} no marketplace`
        : `${num(atual.pedem)} pediram resposta` },
    { rotulo: "Tempo de resposta", valor: fmtMin(atual.tmr_util_mediana), menor: true, sufixo: " min",
      delta: ant && atual.tmr_util_mediana != null && ant.tmr_util_mediana != null ? atual.tmr_util_mediana - ant.tmr_util_mediana : null,
      detalhe: [atual.tmr_util_p90 != null ? `90% em até ${fmtMin(atual.tmr_util_p90)}` : null,
                atual.mkt_tmr_util_mediana != null ? `marketplace ${fmtMin(atual.mkt_tmr_util_mediana)}` : null]
        .filter(Boolean).join(" · ") || undefined },
    { rotulo: "Dentro da meta", valor: fmtPct(pct(atual.dentro_meta, atual.sla_base)), sufixo: " p.p.",
      delta: ant ? diff(pct(atual.dentro_meta, atual.sla_base), pct(ant.dentro_meta, ant.sla_base)) : null },
    { rotulo: "Sem resposta", valor: num(atual.perdidas + atual.fechadas_sem_resposta), menor: true,
      delta: ant ? (atual.perdidas + atual.fechadas_sem_resposta) - (ant.perdidas + ant.fechadas_sem_resposta) : null,
      detalhe: `${num(atual.perdidas)} perdidas · ${num(atual.fechadas_sem_resposta)} fechadas` },
    { rotulo: "Resolvidas no 1º contato", valor: fmtPct(pct(atual.fcr, atual.fcr_base)), sufixo: " p.p.",
      delta: ant ? diff(pct(atual.fcr, atual.fcr_base), pct(ant.fcr, ant.fcr_base)) : null,
      detalhe: atual.fcr_base === 0 && atual.respondidas > 0 ? "ainda dentro dos 7 dias" : undefined },
    { rotulo: "Casos encerrados", valor: num(atual.casos_encerrados), delta: ant ? atual.casos_encerrados - ant.casos_encerrados : null,
      detalhe: atual.caso_horas_mediana != null ? `metade em até ${fmtHoras(atual.caso_horas_mediana)}` : undefined },
    { rotulo: "Nota da monitoria", valor: num(atual.monit_media, 1),
      delta: ant && atual.monit_media != null && ant.monit_media != null ? atual.monit_media - ant.monit_media : null,
      detalhe: `${num(atual.monit_avaliadas)} avaliadas` },
  ];
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
      {c.map((k) => (
        <div key={k.rotulo} className="rounded-lg border p-3 space-y-1">
          <div className="text-xs text-muted-foreground">{k.rotulo}</div>
          <div className="text-xl font-semibold tabular-nums">{k.valor}</div>
          {k.delta != null && Math.abs(k.delta) >= 0.05 && (
            <div title="Em relação à semana anterior"
              className={`flex items-center gap-0.5 whitespace-nowrap text-xs tabular-nums ${(k.delta < 0) === !!k.menor ? "text-success" : "text-destructive"}`}>
              {k.delta > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
              <span>{Math.abs(k.delta).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}{k.sufixo ?? ""}</span>
            </div>
          )}
          {k.detalhe && <div className="text-xs text-muted-foreground">{k.detalhe}</div>}
        </div>
      ))}
    </div>
  );
}
const diff = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);

/** O valor da célula com a meta embaixo (verde/vermelho só na semana fechada). */
function ComMeta({ campo, l, time, meta, andamento, children, classe = "" }: {
  campo: CampoMeta; l: LinhaCelula; time?: boolean; meta: MetaDaLinha; andamento: boolean;
  children: React.ReactNode; classe?: string;
}) {
  const m = alvo(campo, meta);
  const res = andamento ? null : avaliar(campo, realizado(campo, l, !!time), m);
  return (
    <TableCell className={`text-right tabular-nums ${res ? COR_RESULTADO[res] : classe}`}>
      {children}
      {m != null && <div className="whitespace-nowrap text-[11px] font-normal text-muted-foreground">meta {fmtMeta(campo, m)}</div>}
    </TableCell>
  );
}

function LinhaPessoa({ p, l, time, meta, andamento }: {
  p?: PessoaCelula; l: LinhaCelula; time?: boolean; meta: MetaDaLinha; andamento: boolean;
}) {
  const pl = placar(l, meta, !!time);
  return (
    <TableRow className={time ? "bg-muted/40 font-medium" : ""}>
      <TableCell>
        {time ? "Time" : p && (
          <div className="flex items-center gap-3 min-w-0">
            <ProfileAvatar avatarUrl={p.avatar_url} fullName={p.nome} userId={p.user_id} size={28} />
            <div className="min-w-0">
              <div className="font-medium truncate">{p.nome}</div>
              {!p.na_equipe ? <div className="text-xs text-warning-foreground">não está na equipe</div>
                : p.ativo === false ? <div className="text-xs text-muted-foreground">fora da equipe</div>
                : p.papel === "lider" ? <div className="text-xs text-muted-foreground">Líder</div> : null}
            </div>
          </div>
        )}
      </TableCell>
      <TableCell className={`text-right tabular-nums whitespace-nowrap ${
        !pl || andamento ? "text-muted-foreground" : pl.atingiu === pl.total ? "text-success" : "text-destructive"}`}>
        {pl ? `${pl.atingiu} de ${pl.total}` : "—"}
      </TableCell>
      <ComMeta campo="respondidas" l={l} time={time} meta={meta} andamento={andamento}>
        {num(respondidasTotal(l))}
        {l.mkt_respondidas > 0 && (
          <div className="whitespace-nowrap text-xs font-normal text-muted-foreground">
            {[l.mkt_ml > 0 ? `${num(l.mkt_ml)} ML` : null, l.mkt_shopee > 0 ? `${num(l.mkt_shopee)} Shopee` : null]
              .filter(Boolean).join(" · ")}
          </div>
        )}
      </ComMeta>
      <ComMeta campo="tmr_util_max" l={l} time={time} meta={meta} andamento={andamento}>
        {fmtMin(l.tmr_util_mediana)}
        {l.mkt_tmr_util_mediana != null && (
          <div className="whitespace-nowrap text-xs font-normal text-muted-foreground">marketplace {fmtMin(l.mkt_tmr_util_mediana)}</div>
        )}
      </ComMeta>
      <ComMeta campo="dentro_meta_pct" l={l} time={time} meta={meta} andamento={andamento}>
        {fmtPct(pct(l.dentro_meta, time ? l.sla_base : l.respondidas))}
      </ComMeta>
      <ComMeta campo="fcr_pct" l={l} time={time} meta={meta} andamento={andamento}>{fmtPct(pct(l.fcr, l.fcr_base))}</ComMeta>
      <ComMeta campo="sem_resposta_max" l={l} time={time} meta={meta} andamento={andamento}
        classe={l.fechadas_sem_resposta > 0 ? "text-destructive" : ""}>{num(l.fechadas_sem_resposta)}</ComMeta>
      <TableCell className="text-right tabular-nums">{fmtPct(pct(l.reabertas_maduras, l.resolvidas_maduras))}</TableCell>
      <ComMeta campo="casos_encerrados" l={l} time={time} meta={meta} andamento={andamento}>
        {num(l.casos_encerrados)}
        {l.caso_horas_mediana != null && <div className="text-xs text-muted-foreground">{fmtHoras(l.caso_horas_mediana)}</div>}
      </ComMeta>
      <TableCell className="text-right tabular-nums">
        {num(l.reembolsos)}
        {l.reembolsos > 0 && <div className="text-xs text-muted-foreground">{brl(l.reembolsos_valor)}</div>}
      </TableCell>
      <ComMeta campo="monit_nota" l={l} time={time} meta={meta} andamento={andamento} classe={corDaNota(l.monit_media)}>
        {num(l.monit_media, 1)}
        {l.monit_avaliadas > 0 && <div className="text-xs text-muted-foreground">{l.monit_avaliadas} aval.</div>}
      </ComMeta>
    </TableRow>
  );
}
