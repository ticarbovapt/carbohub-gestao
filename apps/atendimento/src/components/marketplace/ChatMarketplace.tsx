// ─────────────────────────────────────────────────────────────────────────────
// A conversa de marketplace (Mercado Livre e Shopee) como CHAT: mensagens à
// esquerda com a caixa de resposta embaixo, e o que é do pedido numa coluna à
// direita (responsável, pedido, reclamações/devoluções). Usado pelas duas telas
// para elas não divergirem.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, Paperclip, Send, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Midias, type OrigemMl } from "@/components/marketplace/Midias";
import type { MidiaMkt } from "@/hooks/useMidiasMarketplace";

export interface MsgChat {
  id: string;
  /** comprador = esquerda · loja = direita · sistema = centro (aviso da plataforma, mediador) */
  lado: "comprador" | "loja" | "sistema";
  autor: string;
  texto: string | null;
  em: string | null;
  /** mensagem que não é texto (pedido, produto, imagem…) */
  especial?: boolean;
  anexos?: number;
  /** as fotos e arquivos desta mensagem (migração 20261248) */
  midias?: MidiaMkt[];
}

const hora = (iso: string | null) => iso
  ? new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })
  : "";
const dia = (iso: string | null) => iso
  ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" })
  : "";

const iniciais = (nome: string | null) =>
  (nome ?? "?").replace(/[^A-Za-zÀ-ÿ0-9 ]/g, " ").trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "?";

export function ChatMarketplace({ aberto, fechar, titulo, subtitulo, etiquetas, mensagens, carregando, erro, lateral, resposta, origemMl }: {
  aberto: boolean;
  fechar: () => void;
  titulo: string;
  subtitulo?: string | null;
  etiquetas?: ReactNode;
  mensagens: MsgChat[];
  carregando: boolean;
  erro?: string | null;
  lateral?: ReactNode;
  /** a caixa de resposta (ou nada, quando não dá para responder daqui) */
  resposta?: ReactNode;
  /** no ML o arquivo é pedido à função com o item de onde ele veio */
  origemMl?: OrigemMl;
}) {
  const fim = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (aberto && !carregando) fim.current?.scrollIntoView({ block: "end" });
  }, [aberto, carregando, mensagens.length]);

  return (
    <Dialog open={aberto} onOpenChange={(o) => { if (!o) fechar(); }}>
      <DialogContent className="sm:max-w-5xl gap-0 overflow-hidden p-0">
        <div className="grid max-h-[88vh] min-h-0 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="flex min-h-0 flex-col">
            <header className="flex items-center gap-3 border-b px-5 py-3 pr-12">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
                {iniciais(titulo)}
              </div>
              <div className="min-w-0 flex-1">
                <DialogTitle className="truncate text-base">{titulo}</DialogTitle>
                {subtitulo && <p className="truncate text-xs text-muted-foreground">{subtitulo}</p>}
              </div>
              {etiquetas && <div className="hidden shrink-0 flex-wrap justify-end gap-1.5 sm:flex">{etiquetas}</div>}
            </header>

            <div className="min-h-[240px] flex-1 overflow-y-auto bg-muted/30 px-4 py-4 lg:h-[60vh]">
              {erro ? (
                <p className="text-sm text-destructive">{erro}</p>
              ) : carregando ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
              ) : mensagens.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">Nenhuma mensagem.</p>
              ) : (
                <div className="space-y-1.5">
                  {mensagens.map((m, i) => {
                    const novoDia = i === 0 || dia(m.em) !== dia(mensagens[i - 1].em);
                    const mesmoAutor = !novoDia && i > 0 && mensagens[i - 1].lado === m.lado;
                    return (
                      <div key={m.id}>
                        {novoDia && (
                          <div className="my-3 flex justify-center">
                            <span className="rounded-full bg-background px-2.5 py-0.5 text-[11px] text-muted-foreground shadow-sm">{dia(m.em)}</span>
                          </div>
                        )}
                        {m.lado === "sistema" ? (
                          <div className="my-2 flex justify-center">
                            <div className="max-w-[80%] rounded-lg bg-amber-500/10 px-3 py-1.5 text-center text-xs text-muted-foreground">
                              <span className="font-medium">{m.autor}</span> · {hora(m.em)}
                              {m.texto && <p className="mt-0.5 whitespace-pre-wrap text-sm text-foreground">{m.texto}</p>}
                            </div>
                          </div>
                        ) : (
                          <div className={`flex ${m.lado === "loja" ? "justify-end" : "justify-start"} ${mesmoAutor ? "" : "pt-2"}`}>
                            <div className={`max-w-[78%] rounded-2xl px-3.5 py-2 shadow-sm ${
                              m.lado === "loja" ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md border bg-background"}`}>
                              {!mesmoAutor && (
                                <div className={`mb-0.5 text-[11px] font-medium ${m.lado === "loja" ? "text-primary-foreground/80" : "text-muted-foreground"}`}>{m.autor}</div>
                              )}
                              {(!m.midias?.length || (m.texto && !m.especial)) && (
                                <p className={`whitespace-pre-wrap break-words text-sm ${m.especial ? "italic opacity-80" : ""}`}>{m.texto ?? ""}</p>
                              )}
                              {!!m.midias?.length && <Midias midias={m.midias} origemMl={origemMl} />}
                              <div className={`mt-0.5 flex items-center justify-end gap-1.5 text-[10px] ${m.lado === "loja" ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                                {!!m.anexos && !m.midias?.length && <span className="inline-flex items-center gap-0.5"><Paperclip className="h-3 w-3" />{m.anexos}</span>}
                                <span>{hora(m.em)}</span>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div ref={fim} />
                </div>
              )}
            </div>

            {resposta && <div className="border-t bg-background px-4 py-3">{resposta}</div>}
          </div>

          {lateral && (
            <aside className="min-h-0 space-y-4 overflow-y-auto border-t bg-background p-4 lg:border-l lg:border-t-0">
              {etiquetas && <div className="flex flex-wrap gap-1.5 sm:hidden">{etiquetas}</div>}
              {lateral}
            </aside>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Um bloco da coluna da direita. */
export function BlocoLateral({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
      <div className="text-sm">{children}</div>
    </section>
  );
}

/** Responsável + "Assumir" (a trava é o dono que a tela mostrava). */
export function ResponsavelLateral({ responsavel, nome, eu, pendente, assumir }: {
  responsavel: string | null; nome: string | null; eu: string | null; pendente: boolean; assumir: () => void;
}) {
  const meu = responsavel != null && responsavel === eu;
  return (
    <BlocoLateral titulo="Responsável">
      <div className="flex items-center justify-between gap-2">
        <span className={meu ? "font-medium text-primary" : nome ? "font-medium" : "text-muted-foreground"}>
          {meu ? "Você" : nome ?? "Ninguém"}
        </span>
        {!meu && (
          <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={pendente} onClick={assumir}>
            {pendente ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserCheck className="h-3.5 w-3.5" />}
            <span>Assumir</span>
          </Button>
        )}
      </div>
    </BlocoLateral>
  );
}

/** A caixa de resposta: Ctrl+Enter envia; o contador mostra quanto cabe. */
export function CaixaResposta({ chave, max, placeholder, pendente, enviar, acima }: {
  chave: string; max: number; placeholder: string; pendente: boolean;
  enviar: (texto: string) => Promise<void>;
  acima?: ReactNode;
}) {
  const [texto, setTexto] = useState("");
  // O erro do envio FICA na tela até a pessoa mexer no texto: aviso que some
  // em segundos se lê como "o botão não fez nada".
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => { setTexto(""); setErro(null); }, [chave]);
  const passou = texto.length > max;
  const pode = texto.trim().length > 0 && !passou && !pendente;
  const mandar = async () => {
    if (!pode) return;
    setErro(null);
    try { await enviar(texto.trim()); setTexto(""); }
    catch (e) { setErro(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <div className="space-y-2">
      {acima}
      {erro && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          Não foi enviada. {erro}
        </p>
      )}
      <div className="flex items-end gap-2">
        <Textarea value={texto} onChange={(e) => { setTexto(e.target.value); if (erro) setErro(null); }} rows={2} placeholder={placeholder}
          className="min-h-[44px] resize-none"
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void mandar(); } }} />
        <Button size="icon" className="h-11 w-11 shrink-0" disabled={!pode} onClick={() => void mandar()} aria-label="Enviar">
          {pendente ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </div>
      <div className={`text-right text-[11px] tabular-nums ${passou ? "text-destructive" : "text-muted-foreground"}`}>{texto.length}/{max}</div>
    </div>
  );
}
