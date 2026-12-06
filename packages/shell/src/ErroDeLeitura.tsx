import { AlertTriangle, RotateCw } from "lucide-react";
import { cn } from "./cn";

// ─────────────────────────────────────────────────────────────────────────────
// ErroDeLeitura — o que a tela mostra quando a CONSULTA falha (06/12/2026).
//
// ⚠️ Leitura que falha NUNCA vira "vazio": "Nada na fila", "R$ 0" ou "Todos já
// têm NF" no lugar de um erro diz "tudo em dia" quando ninguém sabe. A regra
// nas telas: `error` é testado ANTES do estado vazio, e a tela mostra isto.
//
//   if (q.error) return <ErroDeLeitura erro={q.error} tentar={q.refetch} />;
//
// `o` diz o que não leu ("os pedidos"); sem ele, "os dados".
// `compacto` = uma linha, para cartão/célula pequena.
// ─────────────────────────────────────────────────────────────────────────────

export function mensagemDoErro(erro: unknown): string {
  if (!erro) return "erro desconhecido";
  if (erro instanceof Error) return erro.message;
  if (typeof erro === "object" && erro && "message" in erro) return String((erro as { message: unknown }).message);
  return String(erro);
}

export function ErroDeLeitura({ erro, tentar, o = "os dados", compacto = false, className }: {
  erro: unknown;
  tentar?: () => unknown;
  o?: string;
  compacto?: boolean;
  className?: string;
}) {
  const texto = mensagemDoErro(erro);
  if (compacto) {
    return (
      <span role="alert" className={cn("inline-flex items-center gap-1.5 text-xs text-destructive", className)}>
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 break-words">Não foi possível ler {o}: {texto}</span>
        {tentar && (
          <button type="button" onClick={() => void tentar()} aria-label="Tentar de novo"
                  className="rounded p-0.5 hover:bg-destructive/10">
            <RotateCw className="h-3 w-3" />
          </button>
        )}
      </span>
    );
  }
  return (
    <div role="alert"
         className={cn("flex flex-col items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-6 text-center", className)}>
      <AlertTriangle className="h-5 w-5 text-destructive" />
      <p className="text-sm font-medium text-destructive">Não foi possível ler {o}</p>
      <p className="max-w-md break-words text-xs text-muted-foreground">{texto}</p>
      {tentar && (
        <button type="button" onClick={() => void tentar()}
                className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted">
          <RotateCw className="h-3.5 w-3.5" /> Tentar de novo
        </button>
      )}
    </div>
  );
}
