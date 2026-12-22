// Disparo aberto → "Custo e resultado": quem recebeu e comprou depois, quanto
// faturou e quanto as mensagens custaram. Dados de `carbo_campanha_resultado`
// (20261306); a janela mora na URL (?janela=).
import { useEffect, useState } from "react";
import { ErroDeLeitura, brl, numero, pct, useParamUrl } from "@carbo/shell";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { JANELAS, JANELA_PADRAO, contaDoDisparo, janelaValida, tempoAteComprar } from "@/lib/disparoResultado";
import { useDefinirCusto, useResultadoDoDisparo } from "@/hooks/useDisparos";

const PLATAFORMA: Record<string, string> = { nuvemshop: "Nuvemshop", payt: "PayT" };
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const fone = (t: string | null) => {
  const d = (t ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}` : t ?? "—";
};

function Numero({ titulo, valor, detalhe, tom }: { titulo: string; valor: string; detalhe?: string; tom?: "bom" | "ruim" }) {
  const cor = tom === "bom" ? "text-emerald-600 dark:text-emerald-400" : tom === "ruim" ? "text-destructive" : "";
  return (
    <div className="rounded-lg border bg-background/40 p-3">
      <span className="text-xs font-medium text-muted-foreground">{titulo}</span>
      <span className={`mt-0.5 block text-xl font-semibold tabular-nums ${cor}`}>{valor}</span>
      {detalhe && <span className="block text-xs tabular-nums text-muted-foreground">{detalhe}</span>}
    </div>
  );
}

export function ResultadoDoDisparo({ id }: { id: string }) {
  const [janelaUrl, setJanela] = useParamUrl("janela", String(JANELA_PADRAO));
  const janela = janelaValida(janelaUrl);
  const q = useResultadoDoDisparo(id, janela);
  const definir = useDefinirCusto(id);
  const r = q.data;
  const [custo, setCusto] = useState(0.4);
  const [todas, setTodas] = useState(false);
  useEffect(() => { if (r) setCusto(Number(r.custo_msg)); }, [r?.custo_msg]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Front no ar antes da migração: a função não existe e o bloco não aparece.
  if (q.data === null && !q.isLoading && !q.error) return null;

  const conta = r ? contaDoDisparo(r, custo) : null;
  const mudou = !!r && Math.abs(custo - Number(r.custo_msg)) > 0.00001;
  const salvar = async () => {
    try { await definir.mutateAsync(custo); toast.success("Custo por mensagem salvo."); }
    catch (e) { toast.error((e as Error).message); }
  };
  const maiorDia = Math.max(1, ...(r?.dias ?? []).map((d) => d.valor));
  const compras = r ? (todas ? r.compras : r.compras.slice(0, 8)) : [];

  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-sm font-semibold">Custo e resultado</h2>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="disparo-custo" className="text-xs text-muted-foreground">Custo por mensagem (R$)</Label>
            <div className="flex gap-1.5">
              <DecimalInput id="disparo-custo" className="h-9 w-24" value={custo} min={0} max={100} onValueChange={setCusto} />
              {mudou && <Button size="sm" className="h-9" onClick={() => void salvar()} disabled={definir.isPending}>Salvar</Button>}
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Compras em até</Label>
            <Select value={String(janela)} onValueChange={(v) => setJanela(Number(v) === JANELA_PADRAO ? null : v)}>
              <SelectTrigger className="h-9 w-32" aria-label="Janela das compras"><SelectValue /></SelectTrigger>
              <SelectContent>{JANELAS.map((j) => <SelectItem key={j} value={String(j)}>{j === 1 ? "1 dia" : `${j} dias`}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {q.error ? <div className="mt-4"><ErroDeLeitura erro={q.error} tentar={() => q.refetch()} o="o resultado" compacto /></div>
        : !r || !conta ? <Skeleton className="mt-4 h-32 w-full" />
        : (
          <div className="mt-4 space-y-5">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <Numero titulo="Compraram" valor={numero(r.compradores)}
                      detalhe={conta.conversao === null ? undefined : `${pct(conta.conversao)} de quem recebeu`} tom={r.compradores > 0 ? "bom" : undefined} />
              <Numero titulo="Pedidos pagos" valor={numero(r.pedidos)} detalhe={conta.ticket === null ? undefined : `ticket ${brl(conta.ticket)}`} />
              <Numero titulo="Faturado" valor={brl(r.valor)} tom={r.valor > 0 ? "bom" : undefined} />
              <Numero titulo="Custo das mensagens" valor={brl(conta.custo)} detalhe={`${numero(r.entregues)} entregues`} />
              <Numero titulo="Retorno" valor={conta.retorno === null ? "—" : `${conta.retorno.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}x`}
                      detalhe={conta.retorno === null ? undefined : `${brl(conta.retorno)} por R$ 1`}
                      tom={conta.retorno === null ? undefined : conta.retorno >= 1 ? "bom" : "ruim"} />
              <Numero titulo="Saldo" valor={brl(conta.saldo)} detalhe={conta.custoPorPedido === null ? undefined : `${brl(conta.custoPorPedido)} por pedido`}
                      tom={conta.saldo > 0 ? "bom" : conta.saldo < 0 ? "ruim" : undefined} />
            </div>

            <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <div><dt className="inline text-muted-foreground">Entre quem leu: </dt>
                <dd className="inline font-medium tabular-nums">{conta.conversaoDeQuemLeu === null ? "—" : `${pct(conta.conversaoDeQuemLeu)} compraram`}</dd></div>
              <div><dt className="inline text-muted-foreground">Aguardando pagamento: </dt>
                <dd className="inline font-medium tabular-nums">{numero(r.pendentes.pedidos)}{r.pendentes.pedidos > 0 ? ` · ${brl(r.pendentes.valor)}` : ""}</dd></div>
              <div><dt className="inline text-muted-foreground">Abriram carrinho e não concluíram: </dt>
                <dd className="inline font-medium tabular-nums">{numero(r.carrinhos)}</dd></div>
              {conta.pedidosParaPagar !== null && (
                <div><dt className="inline text-muted-foreground">Pedidos para pagar as mensagens: </dt>
                  <dd className="inline font-medium tabular-nums">{numero(conta.pedidosParaPagar)}</dd></div>
              )}
              <div><dt className="inline text-muted-foreground">Janela: </dt>
                <dd className="inline font-medium">{r.encerrada ? "encerrada" : "em andamento"}</dd></div>
            </dl>

            {r.pedidos > 0 && (
              <div className="grid gap-5 lg:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-xs font-medium text-muted-foreground">Por produto</h3>
                  <ul className="space-y-1.5 text-sm">
                    {r.produtos.map((p) => (
                      <li key={p.nome} className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate">{p.nome}</span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">{numero(p.qtd)} un · <span className="font-medium text-foreground">{brl(p.valor)}</span></span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="mb-2 text-xs font-medium text-muted-foreground">Por dia</h3>
                  <ul className="space-y-1.5 text-sm">
                    {r.dias.map((d) => (
                      <li key={d.dia} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3">
                        <span className="tabular-nums text-muted-foreground">{diaCurto(d.dia)}</span>
                        <span className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${Math.max(2, (d.valor / maiorDia) * 100)}%` }} /></span>
                        <span className="tabular-nums">{numero(d.pedidos)} · <span className="font-medium">{brl(d.valor)}</span></span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {r.compras.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-medium text-muted-foreground">Quem comprou</h3>
                <ul className="divide-y text-sm">
                  {compras.map((c, i) => (
                    <li key={`${c.quando}|${i}`} className="grid gap-x-4 gap-y-0.5 py-2 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.6fr)_auto]">
                      <span className="min-w-0"><span className="block truncate font-medium">{c.nome || "Sem nome"}</span>
                        <span className="block text-xs tabular-nums text-muted-foreground">{fone(c.telefone)}</span></span>
                      <span className="min-w-0"><span className="block truncate">{c.produtos ?? "—"}</span>
                        <span className="block text-xs text-muted-foreground">{PLATAFORMA[c.plataforma] ?? c.plataforma} · {quando(c.quando)} · {tempoAteComprar(c.horas)}</span></span>
                      <span className="font-medium tabular-nums sm:text-right">{brl(c.valor)}</span>
                    </li>
                  ))}
                </ul>
                {r.compras.length > 8 && (
                  <Button variant="ghost" size="sm" className="mt-1" onClick={() => setTodas((v) => !v)}>
                    {todas ? "Mostrar menos" : `Mostrar ${numero(Math.min(r.pedidos, r.compras.length) - 8)} mais`}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
    </section>
  );
}
