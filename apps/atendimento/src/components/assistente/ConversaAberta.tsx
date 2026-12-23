// ─────────────────────────────────────────────────────────────────────────────
// Assistente do site → a conversa aberta (`?conversa=<id>`): o que a pessoa
// contou ao chat, a linha do tempo e "marcar como atendida" (20261312).
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { brl, ErroDeLeitura } from "@carbo/shell";
import { CheckCircle2, Copy, Loader2, MessageCircle, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { useConversaAssistente, useMarcarAtendida, type ConversaAssistente } from "@/hooks/useAssistenteSite";
import { ROTULO_ETAPA, ROTULO_EVENTO, documentoBr, foneBr, linkDasConversas } from "@/lib/assistenteSite";

const quando = (iso: string | null | undefined) => iso
  ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  : "—";
const erro = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-2 py-1 text-sm">
      <dt className="text-muted-foreground">{rotulo}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
      <dl className="divide-y rounded-lg border px-3">{children}</dl>
    </section>
  );
}

function Corpo({ c, eventos }: { c: ConversaAssistente; eventos: { id: number; tipo: string; recebido_em: string }[] }) {
  const cli = c.dados?.cliente;
  const nf = cli?.notaFiscal;
  const ficha = c.dados?.ficha;
  const preferencia = [cli?.semana, cli?.periodo].filter(Boolean).join(", ");
  return (
    <div className="mt-4 space-y-4">
      <Bloco titulo="Conversa">
        <Linha rotulo="Etapa">{ROTULO_ETAPA[c.etapa] ?? c.etapa}</Linha>
        <Linha rotulo="Começou">{quando(c.criado_em)}</Linha>
        <Linha rotulo="Última atividade">{quando(c.atualizado_em)}</Linha>
        <Linha rotulo="WhatsApp">{c.abriu_whatsapp ? "Abriu com a mensagem pronta" : "Não abriu"}</Linha>
        <Linha rotulo="Dúvida">{c.duvida}</Linha>
      </Bloco>

      {c.tipo !== "licenciamento" && (cli || c.centro) && (
        <Bloco titulo="Veículo e agendamento">
          <Linha rotulo="Veículo">{[cli?.modelo, cli?.ano].filter(Boolean).join(" ") || null}</Linha>
          <Linha rotulo="Tipo">{cli?.tipoVeiculo}</Linha>
          <Linha rotulo="Combustível">{cli?.combustivel}</Linha>
          <Linha rotulo="Categoria">{cli?.categoria}</Linha>
          <Linha rotulo="Centro">{c.centro}</Linha>
          <Linha rotulo="Cidade">{c.cidade}</Linha>
          <Linha rotulo="Valor mostrado">{c.valor != null ? brl(Number(c.valor)) : null}</Linha>
          <Linha rotulo="Pagamento">{c.forma_pagamento}</Linha>
          <Linha rotulo="Preferência">{preferencia || null}</Linha>
        </Bloco>
      )}

      {nf && (
        <Bloco titulo="Nota fiscal">
          <Linha rotulo={nf.tipo === "CNPJ" ? "CNPJ" : "CPF"}>{documentoBr(nf.doc)}</Linha>
          <Linha rotulo={nf.tipo === "CNPJ" ? "Razão social" : "Nome"}>{nf.nome}</Linha>
          <Linha rotulo="E-mail">{nf.email}</Linha>
          <Linha rotulo="Endereço">{nf.endereco}</Linha>
        </Bloco>
      )}

      {ficha && (
        <Bloco titulo="Ficha de licenciamento">
          <Linha rotulo="Empresa">{ficha.empresa}</Linha>
          <Linha rotulo="Cidade">{ficha.cidade}</Linha>
          <Linha rotulo="E-mail">{ficha.email}</Linha>
          <Linha rotulo="Instagram">{ficha.instagram}</Linha>
          <Linha rotulo="Tempo de mercado">{ficha.tempoDeMercado}</Linha>
          <Linha rotulo="Veículos por dia">{ficha.veiculosPorDia}</Linha>
          <Linha rotulo="Tipos de veículo">{[...(ficha.tiposDeVeiculo ?? []), ficha.outrosTipos].filter(Boolean).join(", ") || null}</Linha>
          <Linha rotulo="Equipe">{ficha.equipe}</Linha>
          <Linha rotulo="Já descarboniza">{[ficha.jaFazDescarbonizacao, ficha.tecnicaAtual].filter(Boolean).join(" · ") || null}</Linha>
          <Linha rotulo="Trabalha mais com">{ficha.trabalhaMaisCom}</Linha>
          <Linha rotulo="Maior desafio">{ficha.maiorDesafio}</Linha>
        </Bloco>
      )}

      {c.dados?.mensagemDoWhatsapp && (
        <section className="space-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Mensagem que levou ao WhatsApp</h3>
          <p className="whitespace-pre-wrap break-words rounded-lg border bg-muted/30 p-3 text-sm">{c.dados.mensagemDoWhatsapp}</p>
        </section>
      )}

      <section className="space-y-1">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Linha do tempo</h3>
        <ol className="divide-y rounded-lg border px-3">
          {eventos.map((e) => (
            <li key={e.id} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
              <span className="min-w-0 break-words">{ROTULO_EVENTO[e.tipo] ?? e.tipo}</span>
              <time className="shrink-0 text-xs tabular-nums text-muted-foreground">{quando(e.recebido_em)}</time>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

export function ConversaAberta({ id, onFechar }: { id: string; onFechar: () => void }) {
  const q = useConversaAssistente(id);
  const marcar = useMarcarAtendida();
  const [nota, setNota] = useState("");
  const c = q.data?.conversa ?? null;
  const link = linkDasConversas(c?.telefone);

  useEffect(() => { setNota(""); }, [id]);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(foneBr(c?.telefone));
      toast.success("Telefone copiado.");
    } catch (e) { erro(e); }
  };
  const atender = (atendida: boolean) => marcar.mutate(
    { id, atendida, nota: atendida ? nota.trim() : undefined },
    { onSuccess: () => { toast.success(atendida ? "Marcada como atendida." : "Voltou para A atender."); if (atendida) setNota(""); }, onError: erro },
  );

  return (
    <Sheet open onOpenChange={(o) => { if (!o) onFechar(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader className="pr-8 text-left">
          <SheetTitle className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 break-words">{c?.nome ?? (q.isLoading ? "…" : "Conversa")}</span>
            {c?.teste && <CarboBadge variant="outline" size="sm">Teste</CarboBadge>}
            {c?.pago && <CarboBadge variant="success" size="sm">Pago</CarboBadge>}
          </SheetTitle>
          {c?.telefone && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm tabular-nums">{foneBr(c.telefone)}</span>
              <Button aria-label="Copiar telefone" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => void copiar()}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
              {link && (
                <Button asChild size="sm" variant="outline" className="h-7 gap-1.5">
                  <Link to={link}><MessageCircle className="h-3.5 w-3.5" /><span>Conversas</span></Link>
                </Button>
              )}
            </div>
          )}
        </SheetHeader>

        {q.error ? (
          <div className="mt-4"><ErroDeLeitura erro={q.error} tentar={() => void q.refetch()} o="a conversa" /></div>
        ) : q.isLoading ? (
          <div className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
        ) : !c ? (
          <p className="mt-6 rounded-lg border p-4 text-sm text-muted-foreground">Conversa não encontrada.</p>
        ) : (
          <>
            <Corpo c={c} eventos={q.data?.eventos ?? []} />

            <section className="mt-4 space-y-2 rounded-lg border p-3">
              {c.atendida_em ? (
                <>
                  <div className="flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Atendida por {c.atendida_por_nome ?? "—"} · {quando(c.atendida_em)}</span>
                  </div>
                  {c.atendida_nota && <p className="whitespace-pre-wrap break-words text-sm">{c.atendida_nota}</p>}
                  <Button size="sm" variant="ghost" className="h-8 gap-1.5" disabled={marcar.isPending} onClick={() => atender(false)}>
                    <Undo2 className="h-3.5 w-3.5" /><span>Desfazer</span>
                  </Button>
                </>
              ) : (
                <>
                  <Textarea aria-label="Anotação" placeholder="Anotação" value={nota} maxLength={1000} rows={2}
                    onChange={(e) => setNota(e.target.value)} />
                  <Button size="sm" className="h-8 gap-1.5" disabled={marcar.isPending} onClick={() => atender(true)}>
                    <CheckCircle2 className="h-3.5 w-3.5" /><span>Marcar como atendida</span>
                  </Button>
                </>
              )}
            </section>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
