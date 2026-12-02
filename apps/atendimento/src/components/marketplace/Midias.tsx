// ─────────────────────────────────────────────────────────────────────────────
// As fotos, vídeos e arquivos de uma mensagem (ou de uma devolução) do Mercado
// Livre e da Shopee, em miniatura. Clicar abre o arquivo em outra guia.
// O do ML pede a URL ao `ml-posvenda` (cofre, 1 h); o da Shopee já vem pronto.
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { FileText, ImageOff, Loader2, Play } from "lucide-react";
import { useUrlAnexoMl, type MidiaMkt } from "@/hooks/useMidiasMarketplace";

export interface OrigemMl { tipo: "reclamacao" | "conversa"; ref: string; seller: number }

const tamanhoTexto = (n: number | null) =>
  n == null ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;

function Caixa({ href, children, titulo }: { href: string | null; children: React.ReactNode; titulo: string }) {
  const cls = "relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted/60";
  return href
    ? <a href={href} target="_blank" rel="noreferrer" title={titulo} className={`${cls} hover:opacity-90`}>{children}</a>
    : <div title={titulo} className={cls}>{children}</div>;
}

function Imagem({ src, href, nome, video }: { src: string | null; href: string | null; nome: string; video?: boolean }) {
  const [falhou, setFalhou] = useState(false);
  return (
    <Caixa href={href} titulo={nome}>
      {src && !falhou
        ? <img src={src} alt={nome} loading="lazy" className="h-full w-full object-cover" onError={() => setFalhou(true)} />
        : <ImageOff className="h-5 w-5 text-muted-foreground" />}
      {video && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="rounded-full bg-black/55 p-1.5"><Play className="h-4 w-4 text-white" /></span>
        </span>
      )}
    </Caixa>
  );
}

function ArquivoChip({ nome, tamanho, href, carregando, onClick, erro }: {
  nome: string; tamanho: number | null; href: string | null; carregando?: boolean; onClick?: () => void; erro?: string | null;
}) {
  const corpo = (
    <>
      {carregando ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <FileText className="h-4 w-4 shrink-0" />}
      <span className="min-w-0 truncate">{nome}</span>
      {tamanho != null && <span className="shrink-0 text-muted-foreground">{tamanhoTexto(tamanho)}</span>}
    </>
  );
  const cls = "flex max-w-[260px] items-center gap-1.5 rounded-lg border bg-background px-2.5 py-1.5 text-xs text-foreground";
  return (
    <div className="space-y-0.5">
      {href
        ? <a href={href} target="_blank" rel="noreferrer" className={`${cls} hover:bg-muted/60`}>{corpo}</a>
        : <button type="button" onClick={onClick} className={`${cls} hover:bg-muted/60`}>{corpo}</button>}
      {erro && <p className="text-[11px] text-destructive">{erro}</p>}
    </div>
  );
}

/** Um anexo do ML: a imagem carrega sozinha; arquivo só ao clicar. */
function AnexoMl({ m, origem }: { m: MidiaMkt; origem: OrigemMl }) {
  const [pedir, setPedir] = useState(m.tipo !== "arquivo");
  const q = useUrlAnexoMl(pedir && m.arquivo ? { ...origem, arquivo: m.arquivo } : null);
  const nome = m.nome ?? m.arquivo ?? "Arquivo";
  if (m.tipo === "arquivo") {
    return (
      <ArquivoChip nome={nome} tamanho={m.tamanho} href={q.data?.url ?? null} carregando={q.isFetching}
        erro={q.error ? (q.error as Error).message : null}
        onClick={() => setPedir(true)} />
    );
  }
  if (q.isLoading) {
    return <Caixa href={null} titulo={nome}><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></Caixa>;
  }
  if (q.error) {
    return (
      <Caixa href={null} titulo={(q.error as Error).message}>
        <button type="button" className="flex flex-col items-center gap-1 px-1 text-center text-[10px] text-muted-foreground"
          onClick={() => void q.refetch()}>
          <ImageOff className="h-5 w-5" />Tentar de novo
        </button>
      </Caixa>
    );
  }
  const url = q.data?.url ?? null;
  if (m.tipo === "video") {
    return (
      <Caixa href={url} titulo={nome}>
        <Play className="h-6 w-6 text-muted-foreground" />
      </Caixa>
    );
  }
  return <Imagem src={url} href={url} nome={nome} />;
}

export function Midias({ midias, origemMl }: { midias: MidiaMkt[]; origemMl?: OrigemMl }) {
  if (!midias.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {midias.map((m, i) => {
        const chave = `${m.arquivo ?? m.url ?? ""}:${i}`;
        if (origemMl) return <AnexoMl key={chave} m={m} origem={origemMl} />;
        const nome = m.nome ?? "Arquivo";
        if (m.tipo === "arquivo") return <ArquivoChip key={chave} nome={nome} tamanho={m.tamanho} href={m.url} />;
        return <Imagem key={chave} src={m.miniatura ?? (m.tipo === "imagem" ? m.url : null)} href={m.url} nome={nome} video={m.tipo === "video"} />;
      })}
    </div>
  );
}
