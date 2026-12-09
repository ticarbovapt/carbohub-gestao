// ─────────────────────────────────────────────────────────────────────────────
// Atendimento → `/escalados`: MEUS escalados — o que eu escalei para o gestor e
// o RETORNO dele (chamado do TI, 09/12/2026, migração 20261270). A gestão de
// todos continua no Admin (01/12/2026, "só eu ver"); aqui cada um vê só o seu,
// gestor inclusive.
// Estado na URL: ?aba=abertos|retorno &pagina= &escalado=<id>
//   ?escalado=<id>  o aviso "escalado resolvido" abre aqui, com ele em destaque.
//                   Escalado que não é meu: gestor → Admin; o resto → a lista.
// Escalado de CONVERSA também vira recado interno na própria conversa.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useParamUrl, confirmar } from "@carbo/shell";
import {
  ArrowUpCircle, CheckCircle2, ChevronLeft, ChevronRight, ExternalLink, Loader2, MessageCircle, ShoppingBag, Store, Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import {
  useMeusEscalados, useCancelarEscalado, linkDoItem, type MeuEscalado, type OrigemEscalado,
} from "@/hooks/useEscalados";

const ADMIN = "https://admin.carbohub.com.br/atendimento/escalados";

const ORIGEM: Record<OrigemEscalado, { rotulo: string; Icone: typeof Store }> = {
  whatsapp: { rotulo: "WhatsApp", Icone: MessageCircle },
  ml_reclamacao: { rotulo: "Mercado Livre · reclamação", Icone: Store },
  ml_conversa: { rotulo: "Mercado Livre · mensagem", Icone: Store },
  shopee_devolucao: { rotulo: "Shopee · devolução", Icone: ShoppingBag },
  shopee_conversa: { rotulo: "Shopee · chat", Icone: ShoppingBag },
};

const quando = (iso: string | null) => iso
  ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : "—";
function haQuanto(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}
const erro = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

export default function Escalados() {
  const { user, isGestor, acessoPronto } = useAuth();
  const [abaUrl, setAba] = useParamUrl("aba", "abertos");
  const [paginaUrl, setPagina] = useParamUrl("pagina", "1");
  const [destaque, setDestaque] = useParamUrl("escalado", "");
  const aba = abaUrl === "retorno" ? "retorno" : "abertos";
  const pagina = Math.max(1, Number(paginaUrl) || 1);

  const q = useMeusEscalados(aba === "abertos" ? "aberto" : "fechado", pagina, destaque || null, user?.id ?? null);
  const d = q.data;
  const item = destaque && d && !q.isPlaceholderData ? d.item : null;
  const cancelar = useCancelarEscalado();

  // O aviso traz um escalado: se é meu e já tem retorno, a aba é a do retorno.
  // Se não é meu (o gestor clicou num aviso antigo), ele mora no Admin.
  useEffect(() => {
    if (!destaque || !d || q.isPlaceholderData || q.isFetching || !acessoPronto) return;
    if (d.item) {
      if (d.item.status !== "aberto" && aba !== "retorno") { setAba("retorno"); setPagina(null); }
      if (d.item.status === "aberto" && aba !== "abertos") { setAba(null); setPagina(null); }
    } else if (isGestor) {
      window.location.replace(`${ADMIN}?escalado=${encodeURIComponent(destaque)}`);
    } else {
      setDestaque(null);
    }
  }, [destaque, d, q.isPlaceholderData, q.isFetching, acessoPronto, aba, isGestor, setAba, setPagina, setDestaque]);

  const desfazer = async (e: MeuEscalado) => {
    if (!(await confirmar({ titulo: "Desfazer o escalado?", mensagem: "O atendimento volta para você.", confirmar: "Desfazer" }))) return;
    cancelar.mutate({ id: e.id }, { onSuccess: () => toast.success("Desfeito."), onError: erro });
  };

  const paginas = d ? Math.max(1, Math.ceil(d.total / d.por_pagina)) : 1;
  const abas = [
    { id: "abertos", rotulo: "Aguardando o gestor", n: d?.abertos },
    { id: "retorno", rotulo: "Com retorno", n: undefined },
  ] as const;
  // O destacado aparece no topo; na lista da página ele não se repete.
  const itens = (d?.itens ?? []).filter((e) => e.id !== item?.id);

  const linha = (e: MeuEscalado, emDestaque: boolean) => {
    const o = ORIGEM[e.origem];
    return (
      <li key={e.id} className={`flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start ${emDestaque ? "bg-violet-500/5" : ""}`}>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-500/10 text-violet-600 dark:text-violet-300">
          <o.Icone className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium">{e.titulo ?? "Atendimento"}</span>
            <span className="text-xs text-muted-foreground">{e.detalhe ?? o.rotulo}</span>
            {e.status === "cancelado" && <CarboBadge variant="draft" size="sm">Desfeito</CarboBadge>}
          </div>
          <p className="whitespace-pre-wrap break-words text-sm">
            <span className="text-muted-foreground">Motivo: </span>{e.motivo}
          </p>
          <p className="text-xs text-muted-foreground">
            Escalado {e.status === "aberto" ? haQuanto(e.escalado_em) : `em ${quando(e.escalado_em)}`}
          </p>
          {e.status === "resolvido" && (
            <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm">
              <div className="mb-0.5 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Retorno de {e.fechado_por_nome ?? "gestor"} · {quando(e.fechado_em)}</span>
              </div>
              <p className="whitespace-pre-wrap break-words">{e.nota ?? "Resolvido, sem comentário."}</p>
            </div>
          )}
          {e.status === "cancelado" && (
            <p className="text-xs text-muted-foreground">Desfeito por {e.fechado_por_nome ?? "—"} em {quando(e.fechado_em)}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
          <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
            <Link to={linkDoItem(e.origem, e.ref)}><ExternalLink className="h-3.5 w-3.5" /><span>Abrir atendimento</span></Link>
          </Button>
          {e.status === "aberto" && (
            <Button size="sm" variant="ghost" className="h-8 gap-1.5" disabled={cancelar.isPending} onClick={() => void desfazer(e)}>
              <Undo2 className="h-3.5 w-3.5" /><span>Desfazer</span>
            </Button>
          )}
        </div>
      </li>
    );
  };

  return (
    <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-4">
      <CarboPageHeader icon={ArrowUpCircle} title="Meus escalados" />

      <div className="flex flex-wrap gap-1 rounded-lg border p-1 w-fit">
        {abas.map((a) => (
          <button key={a.id} type="button"
            onClick={() => { setAba(a.id === "abertos" ? null : a.id); setPagina(null); setDestaque(null); }}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${aba === a.id ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
            <span>{a.rotulo}</span>
            {!!a.n && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-500 px-1.5 text-[10px] font-semibold text-white tabular-nums">{a.n}</span>
            )}
          </button>
        ))}
      </div>

      {q.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível ler: {q.error instanceof Error ? q.error.message : String(q.error)}
        </div>
      ) : q.isLoading || !d ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
      ) : itens.length === 0 && !item ? (
        <div className="rounded-lg border p-6 text-sm text-muted-foreground">
          {aba === "abertos" ? "Nada esperando o gestor." : "Nenhum retorno ainda."}
        </div>
      ) : (
        <section className="rounded-lg border">
          <ul className="divide-y">
            {item && linha(item, true)}
            {itens.map((e) => linha(e, false))}
          </ul>
          {paginas > 1 && (
            <footer className="flex items-center justify-between border-t px-4 py-2 text-sm">
              <span className="text-muted-foreground tabular-nums">Página {pagina} de {paginas} · {d.total}</span>
              <div className="flex gap-1">
                <Button aria-label="Página anterior" variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1 <= 1 ? null : String(pagina - 1))}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button aria-label="Próxima página" variant="outline" size="sm" disabled={pagina >= paginas} onClick={() => setPagina(String(pagina + 1))}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </footer>
          )}
        </section>
      )}
    </main>
  );
}
