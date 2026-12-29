// O quadro de REENVIOS da Esteira do On-line (`?quadro=reenvios`).
// IDÊNTICO em admin · mkt · atendimento (junto com `hooks/useReenvios.ts` e
// `lib/reenvios.ts`). Fonte da verdade = `apps/admin`.
//
// O reenvio nasce do caso de pós-venda (ou da tratativa "Reenviado", ou de uma
// segunda etiqueta do mesmo pedido no Melhor Envio) e o banco casa a etiqueta
// comprada no Melhor Envio com ele. A coluna é decidida no banco pelos carimbos
// do Melhor Envio e pelo que a transportadora diz; aqui só se desenha e se
// corrige o casamento (vincular, desfazer, não enviar).
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, Link2, Loader2, PackagePlus, Plus, Search, Tag, Truck, Unlink } from "lucide-react";
import { toast } from "sonner";
import { ErroDeLeitura, QuadroRolavel, confirmar, pedirTexto } from "@carbo/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAcaoReenvio, useCandidatas, useReenvios } from "@/hooks/useReenvios";
import {
  COLUNAS_REENVIO, COLUNA_NAO_ENVIAR, ROTULO_ORIGEM, ROTULO_VINCULO, diasDesde, porColunaDeReenvio, reenvioCasaBusca,
  resumoDosReenvios, rotuloDoAlerta, rotuloDoMotivo, type ColunaReenvio, type Reenvio, rotuloDaEtiqueta, semPostagem,
} from "@/lib/reenvios";

// O Pós-venda e as Conversas moram SÓ no Atendimento: link absoluto, porque a
// Esteira também existe no Admin e no Marketing.
const ATENDIMENTO = "https://atendimento.carbohub.com.br";
const MAX_POR_COLUNA = 60;

const diaMes = (iso: string | null | undefined) => {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) { const [, m, d] = iso.split("-"); return `${d}/${m}`; }
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
};
const diaHora = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : "");
const ha = (iso: string | null | undefined) => {
  const d = diasDesde(iso);
  return d == null ? "" : d === 0 ? "hoje" : d === 1 ? "há 1 dia" : `há ${d} dias`;
};
const copiar = (texto: string, oQue: string) => {
  void navigator.clipboard.writeText(texto).then(() => toast.success(`${oQue} copiado`), () => toast.error("Não consegui copiar"));
};

/** A situação da etiqueta no Melhor Envio (`melhorenvio_situacao`), por extenso. */
const SITUACAO_DA_ETIQUETA: Record<string, string> = {
  rascunho: "não paga", pago: "paga", gerado: "gerada", postado: "postada", entregue: "entregue", cancelado: "cancelada", vencido: "vencida",
};

const chip = "inline-flex max-w-full items-center gap-1 truncate rounded-full px-1.5 py-0.5 text-[10px] font-medium leading-4";

/** Os números do topo (vão no cabeçalho da Esteira). */
export function IndicadoresReenvios() {
  const q = useReenvios();
  const r = resumoDosReenvios(q.data?.itens ?? []);
  const v = (n: number) => (q.error || !q.data ? "—" : String(n));
  const Item = ({ icon: Icon, cor, rotulo, valor }: { icon: React.ElementType; cor: string; rotulo: string; valor: string }) => (
    <div className="flex shrink-0 items-center gap-1.5" title={rotulo}>
      <Icon className={`h-3.5 w-3.5 shrink-0 ${cor}`} />
      <span className="text-sm font-semibold leading-none tabular-nums">{valor}</span>
      <span className="text-[11px] leading-none text-muted-foreground">{rotulo}</span>
    </div>
  );
  return (
    <>
      <Item icon={Truck} cor="text-blue-500" rotulo="em andamento" valor={v(r.abertos)} />
      <Item icon={Tag} cor="text-amber-500" rotulo="sem etiqueta" valor={v(r.semEtiqueta)} />
      <Item icon={AlertTriangle} cor="text-red-500" rotulo="com problema" valor={v(r.comProblema)} />
      <Item icon={CheckCircle2} cor="text-emerald-500" rotulo="entregues" valor={v(r.entregues)} />
    </>
  );
}

function Card({ r, cor, abrir }: { r: Reenvio; cor: string; abrir: () => void }) {
  const motivo = rotuloDoMotivo(r.motivo ?? r.caso?.tipo);
  const referencia = r.coluna === "entregue" ? r.entregue_em : r.coluna === "em_transito" || r.coluna === "problema" ? r.postado_em ?? r.criado_em : r.criado_em;
  return (
    <button type="button" onClick={abrir} data-reenvio={r.id}
      className="block w-full rounded-lg border bg-card p-2.5 text-left shadow-sm transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ borderLeft: `3px solid ${cor}` }}>
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 truncate text-xs font-semibold">{r.cliente ?? "Sem nome"}</span>
        <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">{r.coluna === "entregue" ? diaMes(referencia) : ha(referencia)}</span>
      </div>
      <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
        <span className="font-mono">{r.pedido ?? `#${Math.abs(r.bling_id)}`}</span>
        {r.canal ? ` · ${r.canal}` : ""}{r.cidade ? ` · ${r.cidade}${r.uf ? `/${r.uf}` : ""}` : ""}
      </div>
      {(motivo || r.alerta || r.reembolso) && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {r.alerta && <span className={`${chip} bg-red-500/15 text-red-700 dark:text-red-400`}>{rotuloDoAlerta(r.alerta)}</span>}
          {r.reembolso && r.coluna !== "entregue" && r.coluna !== "nao_enviar" && (
            <span className={`${chip} bg-red-500/15 text-red-700 dark:text-red-400`}><AlertTriangle className="h-3 w-3 shrink-0" />Pedido com reembolso</span>
          )}
          {motivo && <span className={`${chip} bg-muted text-muted-foreground`}>{motivo}</span>}
        </div>
      )}
      {r.codigo ? (
        <div className="mt-1.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground">
          <Truck className="h-3 w-3 shrink-0" />
          <span className="truncate">{r.transportadora ? `${r.transportadora} · ` : ""}<span className="font-mono">{r.codigo}</span></span>
        </div>
      ) : r.coluna === "aguardando" && r.rastreio_digitado ? (
        <div className="mt-1.5 truncate text-[11px] text-muted-foreground">{r.rastreio_digitado}</div>
      ) : null}
      {semPostagem(r) && (
        <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
          Melhor Envio: {(rotuloDaEtiqueta(r.etiqueta_situacao) ?? "etiqueta").toLowerCase()}{r.gerado_em ? ` ${diaMes(r.gerado_em)}` : ""}, sem postagem
        </div>
      )}
      {(r.alerta_titulo || r.ultimo_titulo) && r.coluna !== "aguardando" && (
        <div className={`mt-0.5 truncate text-[11px] ${r.alerta_titulo ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}`}>
          {r.alerta_titulo ?? r.ultimo_titulo}{r.ultimo_em ? ` · ${diaMes(r.ultimo_em)}` : ""}
        </div>
      )}
      {r.previsao && (r.coluna === "em_transito" || r.alerta === "atrasado") && (
        <div className="mt-0.5 text-[11px] text-muted-foreground">Previsão {diaMes(r.previsao)}</div>
      )}
      {r.coluna === "nao_enviar" && r.nao_enviar_motivo && (
        <div className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{r.nao_enviar_motivo}</div>
      )}
    </button>
  );
}

function Coluna({ titulo, cor, itens, abrir }: { titulo: string; cor: string; itens: Reenvio[]; abrir: (r: Reenvio) => void }) {
  const [mostrando, setMostrando] = useState(MAX_POR_COLUNA);
  const vistos = itens.slice(0, mostrando);
  const resto = itens.length - vistos.length;
  return (
    <div className={`flex max-h-full min-w-[86vw] max-w-[92vw] shrink-0 snap-start flex-col overflow-hidden rounded-xl border bg-muted/20 ${
      itens.length === 0 ? "sm:min-w-[156px] sm:max-w-[156px]" : "grow basis-0 sm:min-w-[240px] sm:max-w-[400px]"}`}>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: cor }} />
          <span className="truncate text-xs font-semibold">{titulo}</span>
        </span>
        <span className="shrink-0 rounded bg-background px-1.5 text-[11px] font-medium tabular-nums">{itens.length}</span>
      </div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-2">
        {vistos.map((r) => <Card key={r.id} r={r} cor={cor} abrir={() => abrir(r)} />)}
        {resto > 0 && (
          <button type="button" onClick={() => setMostrando((n) => n + MAX_POR_COLUNA)}
            className="w-full rounded-md border border-dashed px-2 py-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground">
            Mostrar mais {Math.min(resto, MAX_POR_COLUNA)} · faltam {resto}
          </button>
        )}
        {itens.length === 0 && <p className="px-2 py-4 text-center text-[11px] text-muted-foreground/60">ninguém aqui</p>}
      </div>
    </div>
  );
}

function Dado({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-sm">
      <dt className="shrink-0 text-muted-foreground">{rotulo}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

/** Escolher (ou digitar) a etiqueta do Melhor Envio deste reenvio. */
function Vincular({ r, feito }: { r: Reenvio; feito: () => void }) {
  const q = useCandidatas(r.id);
  const acao = useAcaoReenvio();
  const [codigo, setCodigo] = useState(r.rastreio_digitado ?? "");
  const ligar = async (alvo: { me_id?: string; codigo?: string }) => {
    try {
      const res = await acao.mutateAsync({ acao: "vincular", id: r.id, ...alvo });
      toast.success(res.etiqueta ? "Etiqueta vinculada" : "Código guardado. Ele não é de uma etiqueta do Melhor Envio.");
      feito();
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="space-y-1.5">
        <Label htmlFor="reenvio-codigo">Código de rastreio</Label>
        <div className="flex gap-2">
          <Input id="reenvio-codigo" value={codigo} onChange={(e) => setCodigo(e.target.value)} className="min-w-0 flex-1 font-mono" />
          <Button onClick={() => void ligar({ codigo })} disabled={acao.isPending || codigo.trim().length < 6}>
            {acao.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Link2 className="mr-1.5 h-4 w-4" />}Vincular
          </Button>
        </div>
      </div>
      {q.error ? <ErroDeLeitura compacto erro={q.error} tentar={() => q.refetch()} o="as etiquetas" />
        : q.isLoading ? <Skeleton className="h-12 w-full" />
        : (q.data ?? []).length > 0 && (
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">Etiquetas do Melhor Envio para este cliente</span>
            <ul className="divide-y rounded-md border">
              {(q.data ?? []).map((c) => (
                <li key={c.me_id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 text-xs">
                    <span className="block truncate font-medium">
                      {c.transportadora ?? "Etiqueta"} · <span className="font-mono">{c.codigo ?? c.protocolo ?? c.me_id.slice(0, 8)}</span>
                    </span>
                    <span className="block truncate text-muted-foreground">
                      {c.destinatario ?? "Sem nome"} · {diaMes(c.criado_em)} · {SITUACAO_DA_ETIQUETA[c.situacao] ?? c.situacao} · {c.porque}
                    </span>
                  </span>
                  <Button size="sm" variant="outline" disabled={acao.isPending} onClick={() => void ligar({ me_id: c.me_id })}>É esta</Button>
                </li>
              ))}
            </ul>
          </div>
        )}
    </div>
  );
}

function Detalhe({ r, fechar }: { r: Reenvio; fechar: () => void }) {
  const acao = useAcaoReenvio();
  const [vinculando, setVinculando] = useState(false);
  const motivo = rotuloDoMotivo(r.motivo ?? r.caso?.tipo);
  const rodar = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); fechar(); } catch (e) { toast.error((e as Error).message); }
  };
  const naoEnviar = async () => {
    const texto = await pedirTexto({ titulo: "Não enviar este reenvio", rotulo: "Motivo", confirmar: "Não enviar", obrigatorio: true, perigo: true });
    if (texto) await rodar(() => acao.mutateAsync({ acao: "nao_enviar", id: r.id, motivo: texto }), "Reenvio marcado como não enviar");
  };
  const desfazer = async () => {
    if (await confirmar({ titulo: "Desfazer o vínculo com esta etiqueta?", mensagem: "O reenvio volta a esperar etiqueta, e esta etiqueta não é ligada a ele de novo sozinha.", confirmar: "Desfazer", perigo: true })) {
      await rodar(() => acao.mutateAsync({ acao: "desvincular", id: r.id }), "Vínculo desfeito");
    }
  };
  const fone = (r.cliente_fone ?? "").replace(/\D/g, "");
  return (
    <DialogContent className="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>
          {r.cliente ?? "Sem nome"}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            <span className="font-mono">{r.pedido ?? `#${Math.abs(r.bling_id)}`}</span>{r.canal ? ` · ${r.canal}` : ""}
          </span>
        </DialogTitle>
      </DialogHeader>

      {r.reembolso && r.coluna !== "entregue" && (
        <p className="flex items-start gap-1.5 rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Este pedido já tem reembolso registrado.
        </p>
      )}
      {r.alerta && (
        <p className="flex items-start gap-1.5 rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{rotuloDoAlerta(r.alerta)}{r.alerta_titulo ? `: ${r.alerta_titulo}` : ""}
        </p>
      )}

      <dl className="divide-y">
        <Dado rotulo="Reenvio">{ROTULO_ORIGEM[r.origem]} · {diaHora(r.criado_em)}</Dado>
        {motivo && <Dado rotulo="Motivo">{motivo}</Dado>}
        {(r.cidade || r.uf) && <Dado rotulo="Destino">{[r.cidade, r.uf].filter(Boolean).join("/")}</Dado>}
        <Dado rotulo="Etiqueta">
          {r.codigo ? (
            <span className="inline-flex items-center gap-1.5">
              {r.transportadora ? `${r.transportadora} · ` : ""}<span className="font-mono">{r.codigo}</span>
              <button type="button" aria-label="Copiar rastreio" onClick={() => copiar(r.codigo!, "Rastreio")} className="rounded p-0.5 hover:bg-muted"><Copy className="h-3.5 w-3.5" /></button>
              {r.url_rastreio && <a href={r.url_rastreio} target="_blank" rel="noreferrer" aria-label="Abrir rastreio" className="rounded p-0.5 hover:bg-muted"><ExternalLink className="h-3.5 w-3.5" /></a>}
            </span>
          ) : "ainda sem etiqueta"}
        </Dado>
        {r.me_id && (rotuloDaEtiqueta(r.etiqueta_situacao) || r.protocolo) && (
          <Dado rotulo="Melhor Envio">
            <span className="inline-flex flex-wrap items-center gap-x-1.5">
              {rotuloDaEtiqueta(r.etiqueta_situacao)}{r.gerado_em ? ` em ${diaMes(r.gerado_em)}` : ""}
              {r.protocolo && (
                <>
                  <span className="font-mono">{r.protocolo}</span>
                  <button type="button" aria-label="Copiar protocolo" onClick={() => copiar(r.protocolo!, "Protocolo")} className="rounded p-0.5 hover:bg-muted"><Copy className="h-3.5 w-3.5" /></button>
                </>
              )}
              {r.conferido_me_em && <span className="text-muted-foreground">conferido {diaHora(r.conferido_me_em)}</span>}
            </span>
          </Dado>
        )}
        {r.me_id && r.vinculo && <Dado rotulo="Casada">{ROTULO_VINCULO[r.vinculo]}</Dado>}
        {!r.me_id && r.codigo && <Dado rotulo="Casada">código digitado, sem etiqueta no Melhor Envio</Dado>}
        {r.postado_em && <Dado rotulo="Postado">{diaHora(r.postado_em)}</Dado>}
        {r.ultimo_titulo && <Dado rotulo="Último evento">{r.ultimo_titulo}{r.ultimo_local ? ` · ${r.ultimo_local}` : ""} · {diaHora(r.ultimo_em)}</Dado>}
        {r.previsao && !r.entregue_em && <Dado rotulo="Previsão">{diaMes(r.previsao)}</Dado>}
        {r.entregue_em && <Dado rotulo="Entregue">{diaHora(r.entregue_em)}</Dado>}
        {r.nao_enviar_em && <Dado rotulo="Não enviar">{r.nao_enviar_motivo ?? ""} · {diaHora(r.nao_enviar_em)}</Dado>}
        {r.observacao && <Dado rotulo="Anotação"><span className="whitespace-pre-wrap">{r.observacao}</span></Dado>}
      </dl>

      {vinculando && <Vincular r={r} feito={fechar} />}

      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        {!r.nao_enviar_em && !r.me_id && !vinculando && (
          <Button onClick={() => setVinculando(true)}><Link2 className="mr-1.5 h-4 w-4" />Vincular etiqueta</Button>
        )}
        {r.nao_enviar_em && (
          <Button onClick={() => void rodar(() => acao.mutateAsync({ acao: "reativar", id: r.id }), "Reenvio de volta ao quadro")} disabled={acao.isPending}>Voltar ao quadro</Button>
        )}
        <Button asChild variant="outline"><a href={`${ATENDIMENTO}/pos-venda?pedido=${r.bling_id}`}>Abrir no pós-venda</a></Button>
        {fone.length >= 10 && <Button asChild variant="outline"><a href={`${ATENDIMENTO}/conversas?busca=${fone}`}>Conversa</a></Button>}
        <span className="ml-auto flex gap-2">
          {r.me_id && <Button variant="ghost" onClick={() => void desfazer()} disabled={acao.isPending}><Unlink className="mr-1.5 h-4 w-4" />Desfazer vínculo</Button>}
          {!r.nao_enviar_em && r.coluna !== "entregue" && !r.postado_em && (
            <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => void naoEnviar()} disabled={acao.isPending}>Não enviar</Button>
          )}
        </span>
      </div>
    </DialogContent>
  );
}

function NovoReenvio({ fechar }: { fechar: () => void }) {
  const acao = useAcaoReenvio();
  const [pedido, setPedido] = useState("");
  const [motivo, setMotivo] = useState("");
  const [codigo, setCodigo] = useState("");
  const criar = async () => {
    try {
      await acao.mutateAsync({ acao: "criar", pedido: pedido.trim(), motivo: motivo.trim() || undefined, codigo: codigo.trim() || undefined });
      toast.success("Reenvio lançado");
      fechar();
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>Novo reenvio</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="novo-reenvio-pedido">Pedido</Label>
          <Input id="novo-reenvio-pedido" value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="CZ2026…" className="font-mono" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="novo-reenvio-motivo">Motivo</Label>
          <Input id="novo-reenvio-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={200} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="novo-reenvio-codigo">Código de rastreio</Label>
          <Input id="novo-reenvio-codigo" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Se a etiqueta já existe" className="font-mono" />
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t pt-3">
        <Button variant="ghost" onClick={fechar}>Cancelar</Button>
        <Button onClick={() => void criar()} disabled={acao.isPending || pedido.trim().length < 2}>
          {acao.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Lançar reenvio
        </Button>
      </div>
    </DialogContent>
  );
}

export function QuadroReenvios() {
  const q = useReenvios();
  const [busca, setBusca] = useState("");
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [novo, setNovo] = useState(false);
  const [verNaoEnviar, setVerNaoEnviar] = useState(false);

  const itens = useMemo(() => (q.data?.itens ?? []).filter((r) => reenvioCasaBusca(r, busca)), [q.data, busca]);
  const porColuna = useMemo(() => porColunaDeReenvio(itens), [itens]);
  const aberto = (q.data?.itens ?? []).find((r) => r.id === abertoId) ?? null;
  const naoEnviar = porColuna.get("nao_enviar") ?? [];
  const comReembolso = resumoDosReenvios(q.data?.itens ?? []).comReembolso;
  const colunas: { key: ColunaReenvio; label: string; color: string }[] = verNaoEnviar ? [...COLUNAS_REENVIO, COLUNA_NAO_ENVIAR] : COLUNAS_REENVIO;

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="relative max-w-xs flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Cliente, pedido, rastreio, telefone…" className="h-9 pl-8" aria-label="Buscar reenvio" />
        </div>
        {(naoEnviar.length > 0 || verNaoEnviar) && (
          <Button size="sm" variant={verNaoEnviar ? "default" : "outline"} className="h-9 gap-1.5" onClick={() => setVerNaoEnviar((v) => !v)}>
            Não enviar
            <span className="rounded bg-background/20 px-1 tabular-nums">{naoEnviar.length}</span>
          </Button>
        )}
        <Button size="sm" variant="outline" className="h-9 gap-1.5 sm:ml-auto" onClick={() => setNovo(true)}>
          <Plus className="h-3.5 w-3.5" />Novo reenvio
        </Button>
      </div>

      {comReembolso > 0 && (
        <div className="flex shrink-0 items-start gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400">
          <AlertTriangle className="mt-px h-4 w-4 shrink-0" />
          {comReembolso === 1 ? "1 reenvio ainda vai sair e o pedido já tem reembolso." : `${comReembolso} reenvios ainda vão sair e os pedidos já têm reembolso.`}
        </div>
      )}

      {q.error ? <ErroDeLeitura erro={q.error} tentar={() => q.refetch()} o="os reenvios" />
        : !q.data ? <Skeleton className="h-64 w-full" />
        : q.data.itens.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-10 text-center">
            <PackagePlus className="h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">Nenhum reenvio nos últimos meses.</p>
          </div>
        ) : (
          <QuadroRolavel className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto overscroll-x-contain pb-2 snap-x snap-mandatory sm:snap-none">
            {colunas.map((c) => (
              <Coluna key={c.key} titulo={c.label} cor={c.color} itens={porColuna.get(c.key) ?? []} abrir={(r) => setAbertoId(r.id)} />
            ))}
          </QuadroRolavel>
        )}

      <Dialog open={!!aberto} onOpenChange={(o) => !o && setAbertoId(null)}>
        {aberto && <Detalhe key={aberto.id} r={aberto} fechar={() => setAbertoId(null)} />}
      </Dialog>
      <Dialog open={novo} onOpenChange={setNovo}>
        {novo && <NovoReenvio fechar={() => setNovo(false)} />}
      </Dialog>
    </>
  );
}
