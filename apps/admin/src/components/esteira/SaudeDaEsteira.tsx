import { Fragment } from "react";
import { Activity, Bot, MessageSquare, PackageX, ShoppingCart, Tag } from "lucide-react";
import { ErroDeLeitura, useParamUrl } from "@carbo/shell";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useSaudeEsteira } from "@/hooks/useSaudeEsteira";
import { rotuloDoProblema } from "@/lib/problemaTransp";
import {
  GRUPOS_AVISO, LIMITE_LEITURA_MIN, PAGO_PARADO_MIN, esperasAntigas, grupoDaEtapa, haQuanto, minutosDesde,
  nivelDaTransp, nivelDoGrupo, nivelDoPago, nivelDosAvisos, nivelDosCards, nivelDosRobos, nomeDoAlarme,
  ordenarEtapas, pctFalha, resumirAvisos, resumirPago,
  type Nivel, type SaudeEsteira,
} from "@/lib/saudeEsteira";

// A SAÚDE da Esteira na própria tela (29/12/2026, dono do processo: "quero que
// fique claro na tela para ver se está com problema"). Uma faixa de cinco
// sinais (verde, laranja, vermelho) e, no clique, o detalhe.
// Só leitura. IDÊNTICO em admin · mkt · atendimento.

const COR: Record<Nivel, string> = {
  ok: "bg-emerald-500", atencao: "bg-amber-500", problema: "bg-red-500", sem_dado: "bg-muted-foreground/40",
};
const TOM: Record<Nivel, string> = {
  ok: "text-foreground", atencao: "text-amber-600 dark:text-amber-500", problema: "text-red-500", sem_dado: "text-muted-foreground",
};
const BORDA: Record<Nivel, string> = {
  ok: "", atencao: "border-amber-500/40", problema: "border-red-500/50", sem_dado: "",
};

// No celular a faixa é uma linha que rola de lado: o que está com problema vem primeiro.
const NO_CELULAR: Record<Nivel, string> = {
  problema: "max-lg:order-1", atencao: "max-lg:order-2", ok: "max-lg:order-3", sem_dado: "max-lg:order-4",
};

interface Pago { minutos_parado: number; total: number; cliente: string | null; canal: string | null; pedido_loja: string }

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const diaHora = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString("pt-BR", {
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
};
const tempoParado = (min: number) => (min >= 2880 ? `${Math.floor(min / 1440)} dias` : `${Math.round(min / 60)} h`);
const nomeDaEtapa = (etapa: string, titulos?: Record<string, string>) =>
  titulos?.[etapa] ?? etapa.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const ETAPA_DO_CARD: Record<string, string> = {
  confirmado: "Confirmado", nf_emitida: "Sem etiqueta", etiqueta: "Etiqueta", em_transito: "Em trânsito",
  entregue: "Entregue", cancelado: "Cancelado",
};

function Sinal({ id, nivel, Icon, rotulo, valor, onClick }: {
  id: string; nivel: Nivel; Icon: typeof Bot; rotulo: string; valor: string; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} data-saude={id} data-nivel={nivel}
            className={`flex min-w-0 items-center gap-2 rounded-lg border bg-card px-3 py-1.5 text-left transition-colors hover:border-carbo-green/50 max-lg:shrink-0 ${BORDA[nivel]} ${NO_CELULAR[nivel]}`}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${COR[nivel]}`} />
      <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <span className="text-xs text-muted-foreground">{rotulo}</span>
      <span className={`truncate text-xs font-semibold ${TOM[nivel]}`}>{valor}</span>
    </button>
  );
}

function Secao({ id, titulo, nivel, erro, children }: {
  id: string; titulo: string; nivel: Nivel; erro?: string; children: React.ReactNode;
}) {
  return (
    <section data-saude-secao={id} className="rounded-lg border px-4 py-3">
      <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <span className={`h-2 w-2 rounded-full ${COR[nivel]}`} />{titulo}
      </h4>
      {erro ? <p className="text-xs text-red-500">Não foi possível ler: {erro}</p> : children}
    </section>
  );
}

const Num = ({ rotulo, valor, tom }: { rotulo: string; valor: string; tom?: string }) => (
  <div className="rounded-md bg-muted/40 px-3 py-2">
    <div className="text-[11px] text-muted-foreground">{rotulo}</div>
    <div className={`text-sm font-semibold tabular-nums ${tom ?? ""}`}>{valor}</div>
  </div>
);

export function SaudeDaEsteira({ pagos, fontesParadas, titulos, aoVerTransp, aoAbrirPedido }: {
  /** A coluna "Pago" que a tela já leu (a saúde não a lê de novo). */
  pagos: Pago[] | null | undefined;
  /** Fontes paradas pelo `fontes_saude` (a tela já mostra a faixa vermelha delas). */
  fontesParadas: number;
  /** Nome de cada etapa de mensagem (dos modelos). */
  titulos?: Record<string, string>;
  /** Os dois FECHAM este diálogo na mesma gravação da URL (tiram `saude`). */
  aoVerTransp: (tipo?: string) => void;
  aoAbrirPedido: (blingId: number) => void;
}) {
  const { data: s, error, refetch } = useSaudeEsteira();
  const [aberta, setAberta] = useParamUrl("saude", "", { replace: true });

  if (error) return <ErroDeLeitura compacto erro={error} tentar={refetch} o="a saúde da Esteira" />;
  if (!s) return null;

  const agora = Date.now();
  const pago = resumirPago(pagos);
  const nRobos = nivelDosRobos(s, fontesParadas, agora);
  const nAvisos = nivelDosAvisos(s, agora);
  const nPago = nivelDoPago(pago);
  const nTransp = nivelDaTransp(s);
  const nCards = nivelDosCards(s);

  const pedido = resumirAvisos(s.avisos.filter((a) => grupoDaEtapa(a.etapa) === "pedido"));
  const antigas = esperasAntigas(s.esperando, agora);
  const nEsperando = antigas.reduce((n, e) => n + e.n, 0);
  const t = s.transportadora;
  const comProblema = s.alarmes.length + fontesParadas;

  const vRobos = nRobos === "sem_dado" ? "—" : comProblema > 0 ? `${comProblema} com problema`
               : nRobos === "ok" ? "em dia" : "leitura atrasada";
  const vAvisos = nAvisos === "sem_dado" ? "—"
                : `${pctFalha(pedido.taxa)} de falha${nEsperando ? ` · ${nEsperando} esperando` : ""}`;
  const vPago = !pago ? "—" : pago.parados > 0 ? `${pago.parados} há mais de 8 h` : "em dia";
  const vTransp = !t ? "—" : t.pendentes > 0
    ? `${t.pendentes} sem tratamento${t.novos_24h ? ` · ${t.novos_24h} hoje` : ""}` : "sem problema";
  const vCards = !s.cards ? "—" : s.cards.etiqueta_morta > 0
    ? `${s.cards.etiqueta_morta} ${s.cards.etiqueta_morta === 1 ? "vencida ou cancelada" : "vencidas ou canceladas"}` : "em dia";

  const parados = (pagos ?? []).filter((p) => p.minutos_parado > PAGO_PARADO_MIN)
    .sort((a, b) => b.minutos_parado - a.minutos_parado);
  const fechar = () => setAberta(null);

  return (
    <>
      <div className="flex shrink-0 items-center gap-2 max-lg:-mx-3 max-lg:overflow-x-auto max-lg:px-3 max-lg:[scrollbar-width:none] lg:flex-wrap" data-saude-faixa>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
          <Activity className="h-3.5 w-3.5" /> <span className="max-lg:sr-only">Saúde</span>
        </span>
        <Sinal id="robos" nivel={nRobos} Icon={Bot} rotulo="Robôs" valor={vRobos} onClick={() => setAberta("robos")} />
        <Sinal id="avisos" nivel={nAvisos} Icon={MessageSquare} rotulo="Avisos" valor={vAvisos} onClick={() => setAberta("avisos")} />
        <Sinal id="pago" nivel={nPago} Icon={ShoppingCart} rotulo="Pago" valor={vPago} onClick={() => setAberta("pago")} />
        <Sinal id="transp" nivel={nTransp} Icon={PackageX} rotulo="Transportadora" valor={vTransp} onClick={() => setAberta("transp")} />
        <Sinal id="cards" nivel={nCards} Icon={Tag} rotulo="Etiquetas" valor={vCards} onClick={() => setAberta("cards")} />
      </div>

      {aberta && (
        <Dialog open onOpenChange={fechar}>
          <DialogContent className="max-h-[88vh] overflow-x-hidden sm:max-w-[60rem]"
                         data-saude-detalhe>
            <DialogHeader>
              <DialogTitle>Saúde da Esteira</DialogTitle>
              <p className="text-xs text-muted-foreground">Lida {haQuanto(s.gerado_em, agora)}</p>
            </DialogHeader>

            <div className="space-y-3">
              {/* ── Transportadora primeiro: é o que pede gente. ── */}
              <Secao id="transp" titulo="Problemas registrados pela transportadora" nivel={nTransp} erro={s.erros.transportadora}>
                {t && (
                  <>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <Num rotulo="Sem tratamento" valor={String(t.pendentes)} tom={t.pendentes ? "text-red-500" : undefined} />
                      <Num rotulo="Novos em 24 h" valor={String(t.novos_24h)} tom={t.novos_24h ? "text-red-500" : undefined} />
                      <Num rotulo="Em tratamento" valor={String(t.em_tratamento)} />
                      <Num rotulo="Resolvidos" valor={String(t.resolvidos)} />
                    </div>
                    {t.pendentes > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Button size="sm" variant="outline" className="h-8" onClick={() => aoVerTransp()}>
                          Ver no quadro
                        </Button>
                        {t.por_tipo.map((p) => (
                          <Button key={p.problema} size="sm" variant="outline" className="h-8 gap-1.5"
                                  onClick={() => aoVerTransp(p.problema)}>
                            {rotuloDoProblema(p.problema)}
                            <span className="tabular-nums text-muted-foreground">{p.n}</span>
                          </Button>
                        ))}
                      </div>
                    )}
                    {t.recentes.length > 0 && (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full text-xs" data-saude-recentes>
                          <thead>
                            <tr className="border-b text-left text-[11px] text-muted-foreground">
                              <th className="py-1.5 pr-3 font-medium">Registrado em</th>
                              <th className="py-1.5 pr-3 font-medium">Problema</th>
                              <th className="py-1.5 pr-3 font-medium">Cliente</th>
                              <th className="py-1.5 pr-3 font-medium">Pedido</th>
                              <th className="py-1.5 pr-3 font-medium">Coluna</th>
                              <th className="py-1.5 font-medium">Situação</th>
                            </tr>
                          </thead>
                          <tbody>
                            {t.recentes.map((r) => (
                              <tr key={r.bling_id} className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                                  onClick={() => aoAbrirPedido(r.bling_id)}>
                                <td className="whitespace-nowrap py-1.5 pr-3 tabular-nums">{diaHora(r.em)}</td>
                                <td className={`py-1.5 pr-3 font-medium ${r.estado === "pendente" ? "text-red-500" : "text-amber-600 dark:text-amber-500"}`}>
                                  {rotuloDoProblema(r.problema)}
                                </td>
                                <td className="max-w-[14rem] truncate py-1.5 pr-3">{r.cliente ?? "—"}</td>
                                <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-[11px]">{r.pedido ?? "—"}</td>
                                <td className="whitespace-nowrap py-1.5 pr-3">{ETAPA_DO_CARD[r.etapa ?? ""] ?? "—"}</td>
                                <td className="whitespace-nowrap py-1.5">{r.estado === "pendente" ? "Sem tratamento" : "Em tratamento"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </Secao>

              <Secao id="avisos" titulo="Avisos do WhatsApp, últimos 7 dias" nivel={nAvisos} erro={s.erros.avisos}>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs" data-saude-avisos>
                    <thead>
                      <tr className="border-b text-left text-[11px] text-muted-foreground">
                        <th className="py-1.5 pr-3 font-medium">Etapa</th>
                        <th className="py-1.5 pr-3 text-right font-medium">Saíram</th>
                        <th className="py-1.5 pr-3 text-right font-medium">Lidos</th>
                        <th className="py-1.5 pr-3 text-right font-medium">Falharam</th>
                        <th className="py-1.5 pr-3 text-right font-medium">Falha</th>
                        <th className="py-1.5 pr-3 text-right font-medium">Esperando</th>
                        <th className="py-1.5 text-right font-medium">Não enviados</th>
                      </tr>
                    </thead>
                    <tbody>
                      {GRUPOS_AVISO.map((g) => {
                        const linhas = ordenarEtapas(s.avisos.filter((a) => grupoDaEtapa(a.etapa) === g.id));
                        if (!linhas.length) return null;
                        const tot = resumirAvisos(linhas);
                        const nv = nivelDoGrupo(g.id, tot);
                        return (
                          <Fragment key={g.id}>
                            <tr className="border-b bg-muted/30 font-semibold">
                              <td className="py-1.5 pr-3">
                                <span className="inline-flex items-center gap-1.5">
                                  <span className={`h-1.5 w-1.5 rounded-full ${COR[nv]}`} />{g.rotulo}
                                </span>
                              </td>
                              <td className="py-1.5 pr-3 text-right tabular-nums">{tot.sairam}</td>
                              <td className="py-1.5 pr-3 text-right tabular-nums">{tot.lidos}</td>
                              <td className="py-1.5 pr-3 text-right tabular-nums">{tot.falhou}</td>
                              <td className={`py-1.5 pr-3 text-right tabular-nums ${TOM[nv === "sem_dado" ? "ok" : nv]}`}>{pctFalha(tot.taxa)}</td>
                              <td className="py-1.5 pr-3 text-right tabular-nums">{tot.esperando}</td>
                              <td className="py-1.5 text-right tabular-nums">{tot.ignorado}</td>
                            </tr>
                            {linhas.map((a) => {
                              const r = resumirAvisos([a]);
                              return (
                                <tr key={a.etapa} className="border-b last:border-0">
                                  <td className="py-1.5 pl-4 pr-3">{nomeDaEtapa(a.etapa, titulos)}</td>
                                  <td className="py-1.5 pr-3 text-right tabular-nums">{r.sairam}</td>
                                  <td className="py-1.5 pr-3 text-right tabular-nums">{r.lidos}</td>
                                  <td className="py-1.5 pr-3 text-right tabular-nums">{r.falhou}</td>
                                  <td className="py-1.5 pr-3 text-right tabular-nums text-muted-foreground">{pctFalha(r.taxa)}</td>
                                  <td className="py-1.5 pr-3 text-right tabular-nums">{r.esperando}</td>
                                  <td className="py-1.5 text-right tabular-nums text-muted-foreground">{r.ignorado}</td>
                                </tr>
                              );
                            })}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {s.esperando.length > 0 && (
                  <div className="mt-3" data-saude-esperando>
                    <div className="mb-1 text-[11px] font-medium text-muted-foreground">Esperando agora</div>
                    <ul className="space-y-0.5 text-xs">
                      {s.esperando.map((e) => {
                        const velho = antigas.includes(e);
                        return (
                          <li key={`${e.etapa}:${e.motivo}`} className="flex flex-wrap items-baseline gap-x-2">
                            <span className={`tabular-nums font-semibold ${velho ? "text-amber-600 dark:text-amber-500" : ""}`}>{e.n}</span>
                            <span>{nomeDaEtapa(e.etapa, titulos)}</span>
                            <span className="text-muted-foreground">{e.motivo || "sem motivo"}</span>
                            <span className="text-muted-foreground">· o mais antigo {haQuanto(e.desde, agora)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </Secao>

              <Secao id="pago" titulo="Pago, esperando o Bling" nivel={nPago}>
                {!pago ? <p className="text-xs text-muted-foreground">—</p> : (
                  <>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <Num rotulo="Na coluna" valor={String(pago.total)} />
                      <Num rotulo="Há mais de 8 horas" valor={String(pago.parados)}
                           tom={pago.parados ? "text-amber-600 dark:text-amber-500" : undefined} />
                      <Num rotulo="Valor parado" valor={brl(pago.valorParados)} />
                      <Num rotulo="O mais antigo" valor={pago.total ? tempoParado(pago.maisAntigoMin) : "—"} />
                    </div>
                    {parados.length > 0 && (
                      <ul className="mt-2 space-y-0.5 text-xs" data-saude-pago>
                        {parados.slice(0, 15).map((p) => (
                          <li key={p.pedido_loja} className="flex flex-wrap items-baseline gap-x-2">
                            <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-500">{tempoParado(p.minutos_parado)}</span>
                            <span>{p.cliente ?? "—"}</span>
                            <span className="text-muted-foreground">{p.canal ?? "—"} · {p.pedido_loja} · {brl(Number(p.total) || 0)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </Secao>

              <Secao id="robos" titulo="Robôs" nivel={nRobos} erro={s.erros.alarmes ?? s.erros.leituras}>
                {s.alarmes.length > 0 && (
                  <ul className="mb-2 space-y-1 text-xs" data-saude-alarmes>
                    {s.alarmes.map((a) => (
                      <li key={a.chave} className="rounded-md border border-red-500/40 bg-red-500/5 px-2.5 py-1.5">
                        <span className="font-semibold text-red-500">{nomeDoAlarme(a.chave)}</span>
                        <span className="text-muted-foreground"> · {haQuanto(a.desde, agora)}</span>
                        {a.motivo && <div className="text-muted-foreground">{a.motivo}</div>}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {([
                    ["Esteira recalculada", s.leituras.esteira, LIMITE_LEITURA_MIN.esteira],
                    ["Transportadora lida", s.leituras.transportadora, LIMITE_LEITURA_MIN.transportadora],
                    ["Último aviso enviado", s.leituras.aviso_enviado, LIMITE_LEITURA_MIN.aviso_enviado],
                  ] as const).map(([rotulo, quando, limite]) => {
                    const m = minutosDesde(quando, agora);
                    return <Num key={rotulo} rotulo={rotulo} valor={haQuanto(quando, agora)}
                                tom={m !== null && m > limite ? "text-red-500" : undefined} />;
                  })}
                </div>
              </Secao>

              <Secao id="cards" titulo="Pedidos em andamento" nivel={nCards} erro={s.erros.cards}>
                {s.cards && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <Num rotulo="Em andamento" valor={String(s.cards.em_andamento)} />
                    <Num rotulo="Etiqueta vencida ou cancelada" valor={String(s.cards.etiqueta_morta)}
                         tom={s.cards.etiqueta_morta ? "text-amber-600 dark:text-amber-500" : undefined} />
                    <Num rotulo="Em trânsito há mais de 30 dias" valor={String(s.cards.em_transito_30d)} />
                  </div>
                )}
              </Secao>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
