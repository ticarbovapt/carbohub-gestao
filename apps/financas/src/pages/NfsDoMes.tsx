import { Fragment, useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, FileText, ChevronRight } from "lucide-react";
import { useParamUrl, ErroDeLeitura } from "@carbo/shell";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { Button } from "@/components/ui/button";
import {
  CarboTable, CarboTableHeader, CarboTableBody, CarboTableRow, CarboTableHead, CarboTableCell,
} from "@/components/ui/carbo-table";
import { BarraFiltros, CampoBusca, FiltroPeriodo, FiltroSelect, LimparFiltros, LinhaEstado, Paginacao } from "@/components/financeiro/ContasUI";
import { BaixarNFButton } from "@/components/faturamento/BaixarNFButton";
import { BaixarNfseButton } from "@/components/faturamento/BaixarNfseButton";
import { DetalheDoPedido, rotuloNota } from "@/components/faturamento/DetalheDoPedido";
import { usePersistedState } from "@/hooks/usePersistedState";
import { useNfsDoMes } from "@/hooks/useNfsDoMes";
import { useNfseDoMes } from "@/hooks/useNfseDoMes";
import {
  agruparPorPedido, casaBusca, chaveDaNota, daAba, liquidoDaLinha, origemDaLinha, resumir, ROTULO_MOTIVO, ROTULO_ORIGEM,
  type AbaDoMes, type LinhaDoMes,
} from "@/lib/nfsDoMes";
import { dataBR, limitesDoMes, mesAtualISO } from "@/lib/datas";
import { cn } from "@/lib/utils";

// ─────────────────────────────────────────────────────────────────────────────
// NFs do mês — o faturamento do mês e as notas que o compõem (16/12/2026).
// O mês é o da EMISSÃO da nota de venda (`carbo_nfs_do_mes`, 20261279); a data
// do pedido fica ao lado, como registro. O total é o da NOTA. Bonificação e
// remessa aparecem e não somam. As regras moram em `lib/nfsDoMes.ts`.
// Aba CarboVAPT (21/12/2026): as NFS-e do Portal Nacional emitidas no período
// (`carbo_nfse_do_mes`, 20261293), com número, série, PDF e XML. É um terceiro
// faturamento, que não se soma ao B2B nem ao On-line. Nota sem pedido no sistema
// SOMA, e a aba separa "no sistema" de "por fora" (cartões, filtro Origem, a
// etiqueta da linha e a coluna da planilha).
// ─────────────────────────────────────────────────────────────────────────────

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);
const isYm = (v: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const isDia = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

const ABAS: { v: AbaDoMes; l: string }[] = [{ v: "b2b", l: "B2B" }, { v: "online", l: "On-line" }, { v: "carbovapt", l: "CarboVAPT" }];

/** B2B | On-line | CarboVAPT: faturamentos separados, nunca somados (o molde do Matriz | Filial SP). */
function SeletorAba({ valor, onChange }: { valor: AbaDoMes; onChange: (a: AbaDoMes) => void }) {
  return (
    <div className="inline-flex rounded-lg bg-muted p-1" role="group" aria-label="Canal">
      {ABAS.map((o) => (
        <button key={o.v} type="button" aria-pressed={valor === o.v}
          onClick={() => valor !== o.v && onChange(o.v)}
          className={cn("min-w-[96px] rounded-md px-4 py-1.5 text-sm font-medium transition-colors",
            valor === o.v ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
          {o.l}
        </button>
      ))}
    </div>
  );
}
const EMPRESAS = [{ v: "todas", l: "Todas" }, { v: "1", l: "Matriz" }, { v: "2", l: "Filial SP" }];
const SITUACOES = [{ v: "todas", l: "Todas" }, { v: "somam", l: "Somam no faturamento" }, { v: "fora", l: "Não somam" }];
const ORIGENS = [{ v: "todas", l: "Todas" }, { v: "sistema", l: ROTULO_ORIGEM.sistema }, { v: "fora", l: ROTULO_ORIGEM.fora }];

function Cartao({ titulo, valor, sub, tom }: { titulo: string; valor: string; sub: string; tom?: "verde" | "ambar" }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <span className={cn("h-1.5 w-1.5 rounded-full", tom === "verde" ? "bg-carbo-green" : tom === "ambar" ? "bg-warning" : "bg-muted-foreground/40")} />
        {titulo}
      </span>
      <span className={cn("mt-1.5 block text-xl font-semibold tabular-nums tracking-tight", tom === "ambar" && "text-amber-600 dark:text-warning")}>{valor}</span>
      <span className="mt-0.5 block text-xs text-muted-foreground">{sub}</span>
    </div>
  );
}

function baixarPlanilha(linhas: LinhaDoMes[], rotuloPeriodo: string, aba: AbaDoMes) {
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const dinheiro = (v: number) => v.toFixed(2).replace(".", ",");
  const nfse = aba === "carbovapt";
  const cab = nfse
    ? ["Origem", "Pedido", "Pedido em", "Faturado em", "Tomador", "CNPJ/CPF", "Nome fantasia", "Vendedor", "NFS-e", "Total (NFS-e)", "Líquido", "Soma no faturamento", "Não soma porque"]
    : ["Pedido", "Pedido em", "Faturado em", "Cliente", "Nome fantasia", "Vendedor", "Canal", "NF de venda", "NF de bonificação", "Total (NF)", "Soma no faturamento", "Não soma porque"];
  const corpo = linhas.map((l) => nfse ? [
    ROTULO_ORIGEM[origemDaLinha(l)], l.pedido ?? "", l.pedidoEm ? dataBR(l.pedidoEm.slice(0, 10)) : "", dataBR(l.faturadoEm), l.cliente,
    l.vendas[0]?.contato_cnpj ?? "", l.fantasia ?? "", l.vendedor ?? "",
    l.vendas.map(rotuloNota).join(" | "), dinheiro(l.total),
    liquidoDaLinha(l) != null ? dinheiro(liquidoDaLinha(l) as number) : "",
    dinheiro(l.soma), l.motivo ? ROTULO_MOTIVO[l.motivo] : "",
  ] : [
    l.pedido ?? "", l.pedidoEm ? dataBR(l.pedidoEm.slice(0, 10)) : "", dataBR(l.faturadoEm), l.cliente, l.fantasia ?? "",
    l.vendedor ?? "", l.online ? "On-line" : "B2B",
    l.vendas.map(rotuloNota).join(" | "), l.bonificacoes.map(rotuloNota).join(" | "),
    dinheiro(l.total), dinheiro(l.soma), l.motivo ? ROTULO_MOTIVO[l.motivo] : "",
  ]);
  const csv = "﻿" + [cab, ...corpo].map((r) => r.map(esc).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = `nfs-do-mes-${rotuloPeriodo}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function NfsDoMes() {
  const [mesUrl, setMesUrl] = useParamUrl("mes", "");
  const [deUrl, setDeUrl] = useParamUrl("de", "");
  const [ateUrl, setAteUrl] = useParamUrl("ate", "");
  const [buscaUrl, setBuscaUrl] = useParamUrl("busca", "", { replace: true });
  const [vendedor, setVendedor] = useParamUrl("vendedor", "");
  const [canalUrl, setCanal] = useParamUrl("canal", "b2b");
  const aba: AbaDoMes = canalUrl === "online" ? "online" : canalUrl === "carbovapt" ? "carbovapt" : "b2b";
  const nfse = aba === "carbovapt";
  const [empresa, setEmpresa] = useParamUrl("empresa", "");
  const [canalOn, setCanalOn] = useParamUrl("loja", "");
  const [situacaoUrl, setSituacao] = useParamUrl("situacao", "");
  const [origemUrl, setOrigem] = useParamUrl("origem", "");
  // `?situacao=sempedido` é o endereço de antes do filtro Origem: continua abrindo.
  const situacao = situacaoUrl === "sempedido" ? "" : situacaoUrl;
  const origem = !nfse ? "" : origemUrl === "sistema" || origemUrl === "fora" ? origemUrl : situacaoUrl === "sempedido" ? "fora" : "";
  const [aberto, setAberto] = useParamUrl("pedido", "");
  const [paginaUrl, setPagina] = useParamUrl("pagina", "1");
  const [pageSize, setPageSize] = usePersistedState<number>("fin.nfsdomes.pageSize", 50);

  const de = isDia(deUrl) ? deUrl : "";
  const ate = isDia(ateUrl) ? ateUrl : "";
  const mes = de || ate ? "" : (isYm(mesUrl) ? mesUrl : mesAtualISO());
  const periodo = mes ? limitesDoMes(mes) : { de: de || ate, ate: ate || de };
  const page = Math.max(0, (Number(paginaUrl) || 1) - 1);

  // Busca digitada aqui, gravada na URL depois de uma pausa.
  const [busca, setBusca] = useState(buscaUrl);
  useEffect(() => { setBusca((b) => (b.trim() === buscaUrl ? b : buscaUrl)); }, [buscaUrl]);
  useEffect(() => {
    if (busca.trim() === buscaUrl) return;
    const t = setTimeout(() => { setBuscaUrl(busca.trim() || null); setPagina(null); }, 300);
    return () => clearTimeout(t);
  }, [busca, buscaUrl, setBuscaUrl, setPagina]);

  // Duas leituras, uma por tipo de nota: só a da aba aberta é pedida.
  const nfe = useNfsDoMes(periodo.de, periodo.ate, !nfse);
  const nfs = useNfseDoMes(periodo.de, periodo.ate, nfse);
  const { data: notas, isLoading, error, refetch } = nfse ? nfs : nfe;
  const linhas = useMemo(() => agruparPorPedido(notas ?? []).filter((l) => daAba(l, aba)), [notas, aba]);

  const vendedores = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of linhas) if (l.vendedor) m.set(l.vendedorId ?? l.vendedor, l.vendedor);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR")).map(([v, l]) => ({ v, l }));
  }, [linhas]);

  // Canal on-line: só na aba On-line, como FILTRO (não vira aba).
  const canais = useMemo(() => [...new Set(linhas.map((l) => l.canal).filter(Boolean) as string[])]
    .sort((a, b) => a.localeCompare(b, "pt-BR")).map((c) => ({ v: c, l: c })), [linhas]);
  const filtradas = useMemo(() => linhas.filter((l) => {
    if (aba === "online" && canalOn) { if (canalOn === "__sem" ? !!l.canal : l.canal !== canalOn) return false; }
    if (vendedor === "sem" ? !!l.vendedor : vendedor && (l.vendedorId ?? l.vendedor) !== vendedor) return false;
    if (!nfse && (empresa === "1" || empresa === "2")) { if (!l.contas.includes(Number(empresa) as 1 | 2)) return false; }
    if (situacao === "somam" && l.soma <= 0) return false;
    if (situacao === "fora" && !l.motivo) return false;
    if (origem && origemDaLinha(l) !== origem) return false;
    return casaBusca(l, buscaUrl);
  }), [linhas, vendedor, empresa, situacao, origem, buscaUrl, aba, canalOn, nfse]);

  const resumo = useMemo(() => resumir(filtradas), [filtradas]);
  const pagina = filtradas.slice(page * pageSize, page * pageSize + pageSize);
  const filtrado = !!(buscaUrl || vendedor || canalOn || empresa || situacao || origem || de || ate || (mesUrl && mesUrl !== mesAtualISO()));
  const limparTudo = () => {
    setBusca(""); setBuscaUrl(null); setVendedor(null); setCanalOn(null); setEmpresa(null); setSituacao(null); setOrigem(null);
    setMesUrl(null); setDeUrl(null); setAteUrl(null); setPagina(null); setAberto(null);
  };
  const comPagina1 = (fn: (v: string | null) => void) => (v: string) => { fn(v || null); setPagina(null); };
  const rotuloPeriodo = `${aba}-${mes || `${periodo.de}_${periodo.ate}`}`;

  return (
    <div className="space-y-5">
      <CarboPageHeader
        title="NFs do mês"
        icon={FileText}
        actions={(
          <Button variant="outline" className="gap-1.5" disabled={!filtradas.length} onClick={() => baixarPlanilha(filtradas, rotuloPeriodo, aba)}>
            <FileSpreadsheet className="h-4 w-4" /> Planilha
          </Button>
        )}
      />

      <SeletorAba valor={aba} onChange={(a) => {
        setCanal(a === "b2b" ? null : a); setVendedor(null); setCanalOn(null); setEmpresa(null); setAberto(null); setPagina(null);
        setOrigem(null); if (situacaoUrl === "sempedido") setSituacao(null);
      }} />

      {error ? (
        <ErroDeLeitura erro={error} tentar={refetch} o="as notas do período" />
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Cartao titulo="Faturamento" tom="verde" valor={isLoading ? "…" : brl(resumo.faturamento)}
            sub={nfse ? `${resumo.notasVenda} NFS-e` : `${resumo.notasVenda} ${resumo.notasVenda === 1 ? "nota de venda" : "notas de venda"}`} />
          {nfse ? (
            <>
              <Cartao titulo={ROTULO_ORIGEM.sistema} valor={isLoading ? "…" : brl(resumo.noSistema)}
                sub={`${resumo.notasNoSistema} NFS-e com pedido`} />
              <Cartao titulo={ROTULO_ORIGEM.fora} tom="ambar" valor={isLoading ? "…" : brl(resumo.porFora)}
                sub={`${resumo.notasPorFora} NFS-e sem pedido`} />
            </>
          ) : (
            <>
              <Cartao titulo="Pedidos faturados" valor={isLoading ? "…" : String(resumo.pedidos)}
                sub={resumo.pedidos ? `ticket médio ${brl(resumo.faturamento / resumo.pedidos)}` : "—"} />
              <Cartao titulo="Bonificação (não soma)" tom="ambar" valor={isLoading ? "…" : brl(resumo.bonificacao)}
                sub={`${resumo.notasBonificacao} ${resumo.notasBonificacao === 1 ? "nota" : "notas"}`} />
            </>
          )}
          <Cartao titulo={nfse ? "NFS-e fora da soma" : "Notas de venda fora da soma"} valor={isLoading ? "…" : String(resumo.foraDaSoma)}
            sub={nfse ? "pedido cancelado ou fora das métricas" : "cancelado, sem pedido ou fora das métricas"} />
        </div>
      )}

      <BarraFiltros>
        <CampoBusca valor={busca} onChange={setBusca} placeholder={nfse ? "Buscar tomador, pedido ou NFS-e" : "Buscar cliente, CNPJ, pedido ou NF"} />
        <FiltroPeriodo
          rotulo="Faturado em"
          mes={mes} de={de} ate={ate}
          onMes={(ym) => { setMesUrl(ym && ym !== mesAtualISO() ? ym : null); setDeUrl(null); setAteUrl(null); setPagina(null); }}
          onIntervalo={(d, a) => { setDeUrl(d || null); setAteUrl(a || null); setMesUrl(null); setPagina(null); }}
          onLimpar={() => { setMesUrl(null); setDeUrl(null); setAteUrl(null); setPagina(null); }}
        />
        <FiltroSelect rotulo="Vendedor" valor={vendedor || "todos"} onChange={(v) => comPagina1(setVendedor)(v === "todos" ? "" : v)}
          opcoes={[{ v: "todos", l: "Todos" }, ...vendedores, { v: "sem", l: "Sem vendedor" }]} />
        {aba === "online" && (
          <FiltroSelect rotulo="Canal" valor={canalOn || "todos"} onChange={(v) => comPagina1(setCanalOn)(v === "todos" ? "" : v)}
            opcoes={[{ v: "todos", l: "Todos" }, ...canais, { v: "__sem", l: "Sem canal" }]} />
        )}
        {!nfse && <FiltroSelect rotulo="Empresa" valor={empresa || "todas"} opcoes={EMPRESAS} onChange={(v) => comPagina1(setEmpresa)(v === "todas" ? "" : v)} />}
        {nfse && (
          <FiltroSelect rotulo="Origem" valor={origem || "todas"} opcoes={ORIGENS}
            onChange={(v) => { setOrigem(v === "todas" ? null : v); if (situacaoUrl === "sempedido") setSituacao(null); setPagina(null); }} />
        )}
        <FiltroSelect rotulo="Situação" valor={situacao || "todas"} opcoes={SITUACOES} onChange={(v) => comPagina1(setSituacao)(v === "todas" ? "" : v)} />
        <LimparFiltros visivel={filtrado} onClick={limparTudo} />
      </BarraFiltros>

      <div className="space-y-3">
        <CarboTable>
          <CarboTableHeader>
            <CarboTableRow>
              <CarboTableHead className="w-8" />
              <CarboTableHead>Pedido</CarboTableHead>
              <CarboTableHead className="whitespace-nowrap">Faturado em</CarboTableHead>
              <CarboTableHead>{nfse ? "Tomador" : "Cliente"}</CarboTableHead>
              <CarboTableHead>Vendedor</CarboTableHead>
              <CarboTableHead>{nfse ? "NFS-e" : "Nota fiscal"}</CarboTableHead>
              <CarboTableHead className="text-right">Total</CarboTableHead>
            </CarboTableRow>
          </CarboTableHeader>
          <CarboTableBody>
            {isLoading ? (
              <LinhaEstado colunas={7} tipo="carregando" texto="Carregando as notas do período…" />
            ) : error ? (
              <LinhaEstado colunas={7} tipo="erro" texto="Não foi possível ler as notas." />
            ) : !pagina.length ? (
              <LinhaEstado colunas={7} tipo="vazio" texto={filtrado ? "Nenhuma nota com esses filtros." : nfse ? "Nenhuma NFS-e emitida no período." : "Nenhuma nota emitida no período."} />
            ) : pagina.map((l) => {
              const abertoAqui = aberto === l.chave;
              const cancelado = l.motivo === "cancelado";
              return (
                <Fragment key={l.chave}>
                  <CarboTableRow
                    className={cn("cursor-pointer hover:bg-muted/30", abertoAqui && "bg-muted/20",
                      cancelado ? "bg-destructive/[0.08] hover:bg-destructive/[0.12] [&>td:first-child]:shadow-[inset_3px_0_0_hsl(var(--destructive))]"
                        : l.motivo && l.soma <= 0 && "opacity-70")}
                    onClick={() => setAberto(abertoAqui ? null : l.chave)}
                  >
                    <CarboTableCell className="py-3">
                      <ChevronRight className={cn("h-4 w-4 text-muted-foreground transition-transform", abertoAqui && "rotate-90")} />
                    </CarboTableCell>
                    <CarboTableCell className="py-3">
                      {nfse && origemDaLinha(l) === "fora" ? (
                        <span data-origem="fora" className="inline-flex whitespace-nowrap rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                          {ROTULO_ORIGEM.fora}
                        </span>
                      ) : (
                        <p className="font-mono text-xs font-semibold">{l.pedido ?? "—"}</p>
                      )}
                      {l.pedidoEm && <p className="text-xs text-muted-foreground">pedido em {dataBR(l.pedidoEm.slice(0, 10))}</p>}
                    </CarboTableCell>
                    <CarboTableCell className="py-3 tabular-nums">{dataBR(l.faturadoEm)}</CarboTableCell>
                    <CarboTableCell className="min-w-[220px] py-3">
                      <p className="font-medium">{l.cliente}</p>
                      {aba === "online" && l.canal && <p className="text-xs text-muted-foreground">{l.canal}</p>}
                      {l.fantasia && l.fantasia !== l.cliente && <p className="text-xs text-muted-foreground">{l.fantasia}</p>}
                    </CarboTableCell>
                    <CarboTableCell className="py-3">{l.vendedor || <span className="text-muted-foreground">—</span>}</CarboTableCell>
                    <CarboTableCell className="py-3">
                      <div className="flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        {l.vendas.map((nt) => nt.nfse ? (
                          <BaixarNfseButton key={chaveDaNota(nt)} nota={nt} label={`NFS-e ${rotuloNota(nt)}`} />
                        ) : (
                          <BaixarNFButton key={`${nt.conta}-${nt.bling_id}`} blingNfId={nt.bling_id} conta={nt.conta}
                            pdfUrl={nt.pdf_url} xmlUrl={nt.xml_url} label={`NF ${rotuloNota(nt)}${nt.conta === 2 ? " · Filial SP" : ""}`} className={nt.conta === 2 ? "border-violet-500/40 text-violet-600 hover:bg-violet-500/10 dark:text-violet-400" : undefined} />
                        ))}
                        {l.bonificacoes.map((nt) => (
                          <BaixarNFButton key={`${nt.conta}-${nt.bling_id}`} blingNfId={nt.bling_id} conta={nt.conta}
                            pdfUrl={nt.pdf_url} xmlUrl={nt.xml_url} label={`Bonif. ${rotuloNota(nt)}${nt.conta === 2 ? " · Filial SP" : ""}`} className={"border-amber-500/40 text-amber-600 hover:bg-amber-500/10 dark:text-amber-500"} />
                        ))}
                        {l.remessas.map((nt) => (
                          <BaixarNFButton key={`${nt.conta}-${nt.bling_id}`} blingNfId={nt.bling_id} conta={nt.conta}
                            pdfUrl={nt.pdf_url} xmlUrl={nt.xml_url} label={`Remessa ${rotuloNota(nt)}${nt.conta === 2 ? " · Filial SP" : ""}`} />
                        ))}
                      </div>
                    </CarboTableCell>
                    <CarboTableCell className="py-3 text-right">
                      <span className={cn("font-semibold tabular-nums", l.soma <= 0 && "text-muted-foreground line-through decoration-muted-foreground/50")}>{brl(l.total)}</span>
                      {l.motivo && <span className={cn("block text-xs", cancelado ? "font-medium text-destructive" : "text-amber-600 dark:text-amber-500")}>não soma: {ROTULO_MOTIVO[l.motivo]}</span>}
                      {liquidoDaLinha(l) != null && <span className="block text-xs text-muted-foreground">líquido {brl(liquidoDaLinha(l) as number)}</span>}
                      {l.pedidoTotalDiferente != null && <span className="block text-xs text-muted-foreground">pedido {brl(l.pedidoTotalDiferente)}</span>}
                    </CarboTableCell>
                  </CarboTableRow>
                  {abertoAqui && (
                    <CarboTableRow className={cancelado ? "bg-destructive/[0.04] hover:bg-destructive/[0.04]" : "bg-muted/10 hover:bg-muted/10"}>
                      <CarboTableCell colSpan={7} className="px-6 py-4">
                        <DetalheDoPedido linha={l} />
                      </CarboTableCell>
                    </CarboTableRow>
                  )}
                </Fragment>
              );
            })}
          </CarboTableBody>
        </CarboTable>
        {filtradas.length > 0 && (
          <Paginacao page={page} pageSize={pageSize} total={filtradas.length}
            onPage={(p) => setPagina(p <= 0 ? null : String(p + 1))}
            onPageSize={(n) => { setPageSize(n); setPagina(null); }} />
        )}
      </div>
    </div>
  );
}
