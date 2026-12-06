import { useEffect, useState } from "react";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ErroDeLeitura } from "@carbo/shell";

// /cartao/:cardId — o endereço que o SININHO usa. A notificação conhece o
// cartão, não o quadro; aqui se descobre o quadro e se abre o cartão nele.
// ⚠️ Existe porque o sininho mora nos oito apps e só sabe o id do cartão — um
// link montado com o quadro pararia de funcionar se o cartão mudasse de quadro.
export default function AbrirCartao() {
  const { cardId } = useParams();
  // `?comentario=` (link de um comentário) atravessa até o quadro.
  const [params] = useSearchParams();
  const comentario = params.get("comentario");
  const [destino, setDestino] = useState<string | null>(null);
  const [erro, setErro] = useState(false);
  const [falha, setFalha] = useState<unknown>(null);
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    if (!cardId) return;
    setFalha(null);
    (supabase as any).from("mkt_cards").select("board_id").eq("id", cardId).maybeSingle()
      .then((r: { data: { board_id: string } | null; error: unknown }) => {
        if (r.error) setFalha(r.error);
        else if (r.data?.board_id) setDestino(`/quadros/${r.data.board_id}?cartao=${cardId}${comentario ? `&comentario=${encodeURIComponent(comentario)}` : ""}`);
        else setErro(true);
      });
  }, [cardId, tentativa]);
  if (destino) return <Navigate to={destino} replace />;
  if (falha) return <div className="p-6"><ErroDeLeitura erro={falha} tentar={() => setTentativa((t) => t + 1)} o="o cartão" /></div>;
  if (erro) return (
    <div className="p-10 text-center text-sm text-muted-foreground">Cartão não encontrado.</div>
  );
  return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
}
