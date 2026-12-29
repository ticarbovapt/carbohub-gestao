import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageCircle, Send } from "lucide-react";
import { toast } from "sonner";
import { confirmar } from "@carbo/shell";
import { Button } from "@/components/ui/button";
import { modeloDoNumero, textoDoModelo, useEnviarModelo, useModelosAtendimento, useNumeros } from "@/hooks/useConversas";
import { useConversasDoFone } from "@/hooks/useConversasDoFone";
import { conversaPreferida, destinoDoFone } from "@/lib/contatoDoCliente";

// ─────────────────────────────────────────────────────────────────────────────
// O contato do cliente a partir do PEDIDO (etapa 3 do pós-venda, 29/12/2026).
//
//   tem conversa         → "Conversa" abre a conversa certa (a do SAC, se houver)
//   nunca conversou      → "Chamar no WhatsApp" envia o modelo aprovado pelo SAC
//   sem a função no banco → o link de antes (busca pelo telefone)
//
// ⚠️ Quem envia é o `whatsapp-responder`, o mesmo do "Retomar atendimento" das
// Conversas: valem as travas dele (uma vez por 24 h, "Não contatar", modelo
// aprovado na conta do número). Nada aqui envia sem o clique e a confirmação.
// ─────────────────────────────────────────────────────────────────────────────

const primeiroNome = (n: string | null) => (n ?? "").trim().split(/\s+/)[0] || null;
const cls = "-my-1 h-7 px-2 text-xs";

export function ContatoDoPedido({ fone, nome }: { fone: string | null; nome: string | null }) {
  const d = (fone ?? "").replace(/\D/g, "");
  const doFone = useConversasDoFone(d);
  const numeros = useNumeros();
  const modelos = useModelosAtendimento();
  const enviar = useEnviarModelo();
  const qc = useQueryClient();

  if (d.length < 8) return null;
  const busca = (
    <Button asChild variant="ghost" size="sm" className={cls}>
      <Link to={`/conversas?busca=${d.slice(-8)}`}><MessageCircle className="mr-1 h-3.5 w-3.5" />Conversa</Link>
    </Button>
  );
  // Sem resposta do banco (carregando, erro, função ausente): o link de antes.
  if (!doFone.data) return busca;

  const sac = (numeros.data ?? []).find((n) => n.funcao === "sac") ?? null;
  const conversa = conversaPreferida(doFone.data.conversas, sac?.phone_number_id);
  if (conversa) {
    return (
      <Button asChild variant="ghost" size="sm" className={cls} data-conversa-do-pedido>
        <Link to={`/conversas?numero=${conversa.numero_id}&de=${conversa.wa_id}`}>
          <MessageCircle className="mr-1 h-3.5 w-3.5" />Conversa
        </Link>
      </Button>
    );
  }

  if (doFone.data.nao_contatar) {
    return <span className="text-xs text-muted-foreground" data-nao-contatar>Não contatar</span>;
  }
  const destino = destinoDoFone(d);
  const modelo = sac ? (modelos.data ?? []).find((m) => modeloDoNumero(m, sac.phone_number_id)) ?? null : null;
  if (!sac || !modelo || !destino) return null;

  const chamar = async () => {
    const texto = textoDoModelo(modelo, primeiroNome(nome));
    if (!(await confirmar({
      titulo: `Chamar ${primeiroNome(nome) ?? "o cliente"} no WhatsApp?`,
      mensagem: `${texto}\n\nSai pelo ${sac.rotulo}.`,
      confirmar: "Enviar",
    }))) return;
    enviar.mutate(
      { wa_id: destino, numero_id: sac.phone_number_id, modelo: modelo.codigo, nome },
      {
        onSuccess: () => {
          toast.success("Mensagem enviada");
          qc.invalidateQueries({ queryKey: ["wa-conversas-do-fone"] });
        },
        onError: (e) => toast.error((e as Error).message),
      },
    );
  };
  return (
    <Button variant="outline" size="sm" className={cls} disabled={enviar.isPending} onClick={chamar} data-chamar-no-whatsapp>
      {enviar.isPending ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1 h-3.5 w-3.5" />}
      Chamar no WhatsApp
    </Button>
  );
}
