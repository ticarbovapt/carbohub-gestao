/**
 * O texto do que foi falado, embaixo do player do áudio (20261337).
 *
 * `TranscricoesDaConversa` lê de uma vez as transcrições dos áudios da linha do
 * tempo; `TranscricaoDoAudio` mostra a de cada balão. Áudio antigo (de antes de
 * a transcrição ser ligada) tem o botão "Transcrever".
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useTranscrever, useTranscricaoLigada, useTranscricoes, type Transcricao } from "@/hooks/useTranscricoes";
import { audiosDaConversa, ehAudio, esperandoTranscricao, visaoDaTranscricao } from "@/lib/transcricao";

interface MensagemDaTela {
  wamid: string; tipo: string; direcao: string; midia_id: string | null; ocorrido_em: string;
}

const Ctx = createContext<{ mapa: Map<string, Transcricao> | undefined; ligada: boolean } | null>(null);

export function TranscricoesDaConversa({ mensagens, children }: { mensagens: MensagemDaTela[]; children: ReactNode }) {
  const wamids = useMemo(() => audiosDaConversa(mensagens), [mensagens]);
  const ligada = useTranscricaoLigada().data ?? false;
  // Primeiro sem releitura; a leitura diz se há áudio recente esperando.
  const base = useTranscricoes(wamids, false);
  const esperando = ligada && esperandoTranscricao(mensagens, base.data);
  useTranscricoes(wamids, esperando);
  const valor = useMemo(() => ({ mapa: base.data, ligada }), [base.data, ligada]);
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function TranscricaoDoAudio({ m }: { m: MensagemDaTela }) {
  const ctx = useContext(Ctx);
  const pedir = useTranscrever();
  if (!ctx || !ehAudio(m.tipo) || !m.midia_id) return null;
  const visao = pedir.isPending
    ? { tipo: "transcrevendo" as const }
    : visaoDaTranscricao(ctx.mapa?.get(m.wamid), ctx.ligada, m);
  if (visao.tipo === "nada") return null;

  const aoPedir = () => pedir.mutate(m.wamid, {
    onError: (e) => toast.error((e as Error).message),
  });

  if (visao.tipo === "texto") {
    return (
      <p data-transcricao={m.wamid}
         className="mb-1 max-w-[28rem] whitespace-pre-wrap break-words border-l-2 border-current/20 pl-2
                    text-[12.5px] italic leading-relaxed opacity-90">
        {visao.texto}
      </p>
    );
  }
  if (visao.tipo === "sem_fala") {
    return <p data-transcricao={m.wamid} className="mb-1 text-[11px] italic opacity-70">Áudio sem fala</p>;
  }
  if (visao.tipo === "transcrevendo") {
    return (
      <p data-transcrevendo className="mb-1 flex items-center gap-1 text-[11px] opacity-70">
        <Loader2 className="h-3 w-3 animate-spin" /> Transcrevendo
      </p>
    );
  }
  return (
    <p className="mb-1 flex flex-wrap items-center gap-x-2 text-[11px]">
      {visao.tipo === "falhou" && (
        <span className="opacity-70" data-dica={visao.erro ?? undefined}>Não foi possível transcrever</span>
      )}
      <button type="button" onClick={aoPedir} data-transcrever
              className="font-semibold underline underline-offset-2 opacity-80 hover:opacity-100">
        {visao.tipo === "falhou" ? "Tentar de novo" : "Transcrever"}
      </button>
    </p>
  );
}
