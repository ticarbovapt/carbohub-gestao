// ─────────────────────────────────────────────────────────────────────────────
// Atendimento → `/escalados`: a aba SAIU (01/12/2026, decisão do dono do
// processo: "escalados no Admin, para só eu ver"). O endereço continua, porque
// o aviso "escalado resolvido" e links antigos apontam para ele:
//   ?escalado=<id>  abre o PRÓPRIO atendimento (a conversa, a reclamação…)
//   sem id          gestor → Admin → Atendimento → Escalados; o resto → Minha fila
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useParamUrl } from "@carbo/shell";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { linkDoItem, type OrigemEscalado } from "@/hooks/useEscalados";

const ADMIN = "https://admin.carbohub.com.br/atendimento/escalados";

export default function Escalados() {
  const [id] = useParamUrl("escalado", "");
  const navigate = useNavigate();
  const { isGestor } = useAuth();

  useEffect(() => {
    let vivo = true;
    const semItem = () => {
      if (isGestor) window.location.replace(id ? `${ADMIN}?escalado=${encodeURIComponent(id)}` : ADMIN);
      else navigate("/minha-fila", { replace: true });
    };
    if (!id) { semItem(); return; }
    (supabase as any).rpc("carbo_atend_escalado_item", { p_id: id })
      .then(({ data, error }: { data: { origem: OrigemEscalado; ref: string } | null; error: unknown }) => {
        if (!vivo) return;
        if (error || !data?.origem) semItem();
        else navigate(linkDoItem(data.origem, data.ref), { replace: true });
      });
    return () => { vivo = false; };
  }, [id, isGestor, navigate]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />Abrindo…
    </div>
  );
}
