// ─────────────────────────────────────────────────────────────────────────────
// Atendimento → `/assistente-do-site`: as conversas do Roberto, o chat de
// carbovapt.com (migrações 20261311 e 20261312). Uma coluna por ponto em que a
// pessoa parou; o time chama quem deixou o contato e não terminou, e marca
// como atendida.
// Estado na URL: ?periodo=7|30|90 &situacao=abertas|atendidas|todas &busca=
//   &testes=1 (só o cliente de teste) &ver=<cartões por coluna> &conversa=<id>
// ⚠️ A etapa vem do chat e só anda para a frente; aqui ninguém arrasta cartão.
// ⚠️ "Pago" só aparece quando o provedor de pagamento confirmou. "Diz que pagou"
//    é o que o chat informou, e não vale como confirmação.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { QuadroRolavel, ErroDeLeitura, brl, cn, useParamUrl } from "@carbo/shell";
import { Bot, Search } from "lucide-react";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConversaAberta } from "@/components/assistente/ConversaAberta";
import { useQuadroAssistente, type CartaoAssistente } from "@/hooks/useAssistenteSite";
import { COLUNAS, PASSO, PERIODOS, SITUACOES, TETO, foneBr, type Situacao } from "@/lib/assistenteSite";

function haQuanto(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}

function Cartao({ c, abrir }: { c: CartaoAssistente; abrir: () => void }) {
  const terminou = c.etapa === "resumo_pronto" || c.etapa === "ficha" || c.etapa === "duvida";
  const dizQuePagou = !c.pago && (c.etapa === "pagamento_informado" || c.etapa === "nota_fiscal");
  const linha = c.tipo === "licenciamento"
    ? [c.empresa, c.cidade].filter(Boolean).join(" · ")
    : [c.veiculo, c.centro ?? c.cidade].filter(Boolean).join(" · ");
  return (
    <article role="button" tabIndex={0} onClick={abrir}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); abrir(); } }}
      className="shrink-0 cursor-pointer space-y-1.5 rounded-lg border bg-card p-3 shadow-sm transition-colors hover:border-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-medium">{c.nome ?? "Sem nome"}</span>
        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{haQuanto(c.atualizado_em)}</span>
      </div>
      <p className="text-xs tabular-nums text-muted-foreground">{foneBr(c.telefone)}</p>
      {linha && <p className="truncate text-xs">{linha}</p>}
      {c.duvida && <p className="line-clamp-2 break-words text-xs text-muted-foreground">{c.duvida}</p>}
      <div className="flex flex-wrap items-center gap-1">
        {c.valor != null && c.tipo !== "licenciamento" && <span className="mr-auto text-xs font-medium tabular-nums">{brl(Number(c.valor))}</span>}
        {c.pago && <CarboBadge variant="success" size="sm">Pago</CarboBadge>}
        {dizQuePagou && <CarboBadge variant="warning" size="sm">Diz que pagou</CarboBadge>}
        {c.etapa === "pagamento_falhou" && <CarboBadge variant="destructive" size="sm">Link falhou</CarboBadge>}
        {c.etapa === "ficha_iniciada" && <CarboBadge variant="warning" size="sm">Ficha incompleta</CarboBadge>}
        {c.abriu_whatsapp
          ? <CarboBadge variant="success" size="sm">Abriu o WhatsApp</CarboBadge>
          : terminou && <CarboBadge variant="warning" size="sm">Não abriu o WhatsApp</CarboBadge>}
        {c.atendida_em && <CarboBadge variant="secondary" size="sm">Atendida</CarboBadge>}
        {c.teste && <CarboBadge variant="outline" size="sm">Teste</CarboBadge>}
      </div>
    </article>
  );
}

export default function AssistenteSite() {
  const [periodoUrl, setPeriodo] = useParamUrl("periodo", "30");
  const [situacaoUrl, setSituacao] = useParamUrl("situacao", "abertas");
  const [buscaUrl, setBusca] = useParamUrl("busca", "", { replace: true });
  const [testesUrl, setTestes] = useParamUrl("testes", "");
  const [verUrl, setVer] = useParamUrl("ver", String(PASSO), { replace: true });
  const [aberta, setAberta] = useParamUrl("conversa", "");

  const dias = PERIODOS.some((p) => String(p.dias) === periodoUrl) ? Number(periodoUrl) : 30;
  const situacao: Situacao = SITUACOES.some((s) => s.id === situacaoUrl) ? (situacaoUrl as Situacao) : "abertas";
  const teste = testesUrl === "1";
  const ver = Math.max(PASSO, Math.min(TETO, Number(verUrl) || PASSO));

  // A busca vai para a URL depois que a pessoa para de digitar.
  const [digitado, setDigitado] = useState(buscaUrl);
  useEffect(() => { setDigitado(buscaUrl); }, [buscaUrl]);
  useEffect(() => {
    if (digitado.trim() === buscaUrl) return;
    const t = window.setTimeout(() => { setBusca(digitado.trim() || null); setVer(null); }, 350);
    return () => window.clearTimeout(t);
  }, [digitado, buscaUrl, setBusca, setVer]);

  const q = useQuadroAssistente({ dias, busca: buscaUrl, situacao, teste, ver });
  const d = q.data;
  const numeros: Record<Situacao, number | undefined> = {
    abertas: d?.abertas, atendidas: d?.atendidas, todas: d ? d.abertas + d.atendidas : undefined,
  };

  return (
    <div className="p-4 md:p-6">
      <div className="mx-auto max-w-[1800px] space-y-4">
        <CarboPageHeader icon={Bot} title="Assistente do site" />

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 rounded-lg border p-1">
            {SITUACOES.map((s) => (
              <button key={s.id} type="button" onClick={() => { setSituacao(s.id === "abertas" ? null : s.id); setVer(null); }}
                className={cn("flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm", situacao === s.id ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                <span>{s.rotulo}</span>
                {numeros[s.id] != null && <span className="text-xs tabular-nums opacity-80">{numeros[s.id]}</span>}
              </button>
            ))}
          </div>
          <div className="flex gap-1 rounded-lg border p-1">
            {PERIODOS.map((p) => (
              <button key={p.dias} type="button" onClick={() => { setPeriodo(p.dias === 30 ? null : String(p.dias)); setVer(null); }}
                className={cn("rounded-md px-3 py-1.5 text-sm", dias === p.dias ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                <span>{p.rotulo}</span>
              </button>
            ))}
          </div>
          <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Buscar por nome ou telefone" placeholder="Nome ou telefone" className="h-9 pl-8"
              value={digitado} onChange={(e) => setDigitado(e.target.value)} />
          </div>
          <button type="button" aria-pressed={teste} onClick={() => { setTestes(teste ? null : "1"); setVer(null); }}
            className={cn("rounded-lg border px-3 py-2 text-sm", teste ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
            <span>Testes</span>
          </button>
        </div>

        {q.error ? (
          <ErroDeLeitura erro={q.error} tentar={() => void q.refetch()} o="as conversas" />
        ) : q.isLoading || !d ? (
          <div className="flex gap-3 overflow-hidden">
            {COLUNAS.slice(0, 5).map((c) => <div key={c.id} className="h-80 w-72 shrink-0 animate-pulse rounded-xl bg-muted/50" />)}
          </div>
        ) : (
          <QuadroRolavel envolve="relative" className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 md:snap-none">
            {COLUNAS.map((col) => {
              const dados = d.colunas.find((x) => x.id === col.id);
              const itens = dados?.itens ?? [];
              const total = dados?.total ?? 0;
              return (
                <section key={col.id} aria-label={col.rotulo}
                  className="flex h-[70dvh] w-[86vw] shrink-0 snap-start flex-col rounded-xl border bg-muted/30 md:h-[max(440px,calc(100dvh-17rem))] md:w-72">
                  <header className="flex items-center gap-2 px-3.5 py-3">
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", col.ponto)} />
                    <h3 className="text-sm font-semibold tracking-tight">{col.rotulo}</h3>
                    <span className="ml-auto rounded-full border bg-background px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">{total}</span>
                  </header>
                  <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2.5 pb-2.5 [scrollbar-width:thin]">
                    {itens.length === 0 ? (
                      <div className="rounded-lg border border-dashed py-6 text-center text-xs text-muted-foreground">Nenhuma conversa</div>
                    ) : itens.map((c) => <Cartao key={c.id} c={c} abrir={() => setAberta(c.id)} />)}
                    {total > itens.length && (
                      <div className="shrink-0 space-y-1.5 pt-1 text-center">
                        <p className="text-[11px] tabular-nums text-muted-foreground">{itens.length} de {total}</p>
                        {ver < TETO && (
                          <Button size="sm" variant="outline" className="h-8 w-full" disabled={q.isFetching}
                            onClick={() => setVer(String(Math.min(TETO, ver + PASSO)))}>
                            <span>Mostrar mais</span>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </section>
              );
            })}
          </QuadroRolavel>
        )}
      </div>

      {aberta && <ConversaAberta id={aberta} onFechar={() => setAberta(null)} />}
    </div>
  );
}
