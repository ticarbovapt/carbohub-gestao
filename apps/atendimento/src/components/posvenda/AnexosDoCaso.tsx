import { useState } from "react";
import { Check, Download, FileText, Loader2, Paperclip, Play, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErroDeLeitura } from "@carbo/shell";
import { cn } from "@/lib/utils";
import { useGaleriaDaConversa, useMidia } from "@/hooks/useConversas";
import {
  anexavel, useAnexarAoCaso, useAnexosDoCaso, useRemoverAnexoDoCaso, type AnexoDoCaso,
} from "@/hooks/useAnexosDoCaso";

// Fotos, vídeos e arquivos da conversa no caso de pós-venda (etapa 6, 20261335).
// O arquivo vem pelo MESMO caminho do balão da conversa (`useMidia`).

const dia = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : "";

/** A miniatura: foto carrega sozinha; vídeo e documento, no clique. */
function Miniatura({ midiaId, tipo, nome, grande, parado }: {
  midiaId: string; tipo: string | null; nome: string | null; grande?: boolean;
  /** Na escolha do que anexar: o clique é do quadro (marcar), nunca abre vídeo nem baixa arquivo. */
  parado?: boolean;
}) {
  const foto = tipo === "image" || tipo === "sticker";
  const video = tipo === "video";
  const [abrir, setAbrir] = useState(foto);
  const { data, isFetching, error } = useMidia(midiaId, abrir);
  const caixa = cn("flex items-center justify-center overflow-hidden rounded-md border bg-muted/40",
    grande ? "max-h-[70vh] w-full" : "h-24 w-full");

  if (error) {
    return <div className={cn(caixa, "px-2 text-center text-[11px] text-red-500")}>{(error as Error).message}</div>;
  }
  if (isFetching && !data) {
    return <div className={caixa}><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>;
  }
  if (data && foto) {
    return <img src={data.url} alt={nome ?? "Foto"} className={cn(caixa, grande ? "object-contain" : "object-cover")} />;
  }
  if (data && video) {
    return <video src={data.url} controls playsInline preload="metadata" className={cn(caixa, "bg-black")} />;
  }
  if (data) {
    return (
      <a href={data.url} download={nome ?? "arquivo"} className={cn(caixa, "gap-1.5 text-xs font-medium hover:bg-muted")}>
        <Download className="h-4 w-4" />Baixar
      </a>
    );
  }
  if (parado) {
    return (
      <div className={cn(caixa, "gap-1.5 text-xs text-muted-foreground")}>
        {video ? <Play className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
        <span className="max-w-[80%] truncate">{video ? "Vídeo" : nome ?? "Arquivo"}</span>
      </div>
    );
  }
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); setAbrir(true); }}
      className={cn(caixa, "gap-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground")}>
      {video ? <Play className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
      <span className="max-w-[80%] truncate">{video ? "Vídeo" : nome ?? "Arquivo"}</span>
    </button>
  );
}

/** Os anexos do caso, na tela do caso. Sem anexo, não desenha nada. */
export function AnexosDoCaso({ casoId, somenteLeitura }: { casoId: string; somenteLeitura?: boolean }) {
  const q = useAnexosDoCaso(casoId);
  const remover = useRemoverAnexoDoCaso();
  const [amplo, setAmplo] = useState<AnexoDoCaso | null>(null);

  if (q.error) return <ErroDeLeitura erro={q.error} tentar={() => q.refetch()} o="os anexos" compacto />;
  const lista = q.data ?? [];
  if (lista.length === 0) return null;

  return (
    <section data-anexos-do-caso className="space-y-2">
      <h4 className="flex items-center gap-1.5 text-sm font-semibold">
        <Paperclip className="h-4 w-4 text-muted-foreground" />Anexos
        <span className="text-xs font-normal text-muted-foreground">{lista.length}</span>
      </h4>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {lista.map((a) => (
          <li key={a.id} className="group relative">
            <div role={a.tipo === "image" ? "button" : undefined} tabIndex={a.tipo === "image" ? 0 : undefined}
                 className={a.tipo === "image" ? "cursor-zoom-in" : undefined}
                 onClick={() => a.tipo === "image" && setAmplo(a)}
                 onKeyDown={(e) => { if (a.tipo === "image" && e.key === "Enter") setAmplo(a); }}>
              <Miniatura midiaId={a.midia_id} tipo={a.tipo} nome={a.nome} />
            </div>
            <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
              {a.direcao === "saida" ? "nós" : "cliente"} · {dia(a.ocorrido_em)}
            </p>
            {!somenteLeitura && (
              <button type="button" aria-label="Tirar do caso" disabled={remover.isPending}
                onClick={() => remover.mutate({ id: a.id, caso: casoId }, { onError: (e) => toast.error((e as Error).message) })}
                className="absolute right-1 top-1 rounded-full bg-background/90 p-0.5 text-muted-foreground opacity-0 shadow transition-opacity hover:text-red-500 focus:opacity-100 group-hover:opacity-100">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {amplo && (
        <Dialog open onOpenChange={(o) => !o && setAmplo(null)}>
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader><DialogTitle className="text-sm">{dia(amplo.ocorrido_em)}</DialogTitle></DialogHeader>
            <Miniatura midiaId={amplo.midia_id} tipo={amplo.tipo} nome={amplo.nome} grande />
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}

/** Escolher, na conversa, o que vai para o caso. */
export function AnexarDaConversa({ casoId, waId, numeroId, titulo, fechar }: {
  casoId: string; waId: string; numeroId?: string | null; titulo: string; fechar: () => void;
}) {
  const galeria = useGaleriaDaConversa(waId, true, numeroId);
  const jaNoCaso = useAnexosDoCaso(casoId);
  const anexar = useAnexarAoCaso();
  const [marcados, setMarcados] = useState<Set<string>>(new Set());

  const itens = (galeria.data ?? []).filter((i) => anexavel(i.tipo));
  const noCaso = new Set((jaNoCaso.data ?? []).map((a) => a.wamid));
  const alternar = (wamid: string) => setMarcados((m) => {
    const n = new Set(m);
    if (n.has(wamid)) n.delete(wamid); else n.add(wamid);
    return n;
  });
  const salvar = () => {
    anexar.mutate({ caso: casoId, wamids: [...marcados] }, {
      onSuccess: (r) => {
        toast.success(r.anexados === 1 ? "1 arquivo anexado ao caso" : `${r.anexados} arquivos anexados ao caso`);
        fechar();
      },
      onError: (e) => toast.error((e as Error).message),
    });
  };

  return (
    <DialogContent data-anexar-da-conversa className="sm:max-w-2xl">
      <DialogHeader><DialogTitle>Anexar ao caso · {titulo}</DialogTitle></DialogHeader>
      {galeria.error ? (
        <ErroDeLeitura erro={galeria.error} tentar={() => galeria.refetch()} o="os arquivos da conversa" compacto />
      ) : galeria.isLoading ? (
        <div className="grid place-items-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : itens.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma foto, vídeo ou documento nesta conversa.</p>
      ) : (
        <ul className="grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-4">
          {itens.map((i) => {
            const ja = noCaso.has(i.wamid);
            const marcado = ja || marcados.has(i.wamid);
            return (
              <li key={i.wamid}>
                <div role="checkbox" aria-checked={marcado} aria-disabled={ja} tabIndex={ja ? -1 : 0}
                  aria-label={`${i.direcao === "saida" ? "Nosso" : "Do cliente"}, ${dia(i.ocorrido_em)}`}
                  onClick={() => !ja && alternar(i.wamid)}
                  onKeyDown={(e) => { if (!ja && (e.key === " " || e.key === "Enter")) { e.preventDefault(); alternar(i.wamid); } }}
                  className={cn("relative cursor-pointer rounded-lg border p-1 transition-colors",
                    marcado ? "border-carbo-green bg-carbo-green/10" : "hover:bg-muted/50", ja && "cursor-default opacity-70")}>
                  <Miniatura midiaId={i.midia_id} tipo={i.tipo} nome={i.texto} parado />
                  <span className={cn("absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-full border bg-background",
                    marcado && "border-carbo-green bg-carbo-green text-white")}>
                    {marcado && <Check className="h-3 w-3" />}
                  </span>
                  <p className="mt-1 truncate px-0.5 text-[10px] text-muted-foreground">
                    {ja ? "já no caso" : i.direcao === "saida" ? "nós" : "cliente"} · {dia(i.ocorrido_em)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
        <Button type="button" disabled={marcados.size === 0 || anexar.isPending} onClick={salvar}>
          {anexar.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          {marcados.size > 1 ? `Anexar ${marcados.size}` : "Anexar"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
