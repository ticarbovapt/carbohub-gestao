import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { passoDe, type TipoCaso } from "@/lib/posvendaCasos";
import {
  MOTIVOS_DA_ESCOLHA, bloqueioDaOferta, destinoDaEscolha, motivoSugerido, rotuloDoEnvio, type Escolha,
} from "@/lib/posvendaEscolha";
import { mensagemDoErro, useClienteEscolheu, type PedidoDoCliente } from "@/hooks/usePosVendaCasos";
import { ChipTipo } from "@/components/posvenda/CasoPosVenda";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// ─────────────────────────────────────────────────────────────────────
// "O cliente escolheu" (etapa 4 do documento de 28/12/2026): na conversa, um
// clique registra o motivo e a escolha (novo envio ou reembolso), e o caso
// nasce ou avança até o passo certo. Novo envio entra no quadro de Reenvios;
// reembolso fica no passo de pedir ao Financeiro, onde se informa o valor.
//
// ⚠️ A oferta por ATRASO tem regra (`bloqueioDaOferta`): dentro do prazo do CD
// ou com o pacote andando, só o gestor registra.
// ─────────────────────────────────────────────────────────────────────

const opcao = (ativo: boolean) => cn(
  "rounded-md border px-2.5 py-1.5 text-left text-xs font-medium transition-colors",
  ativo ? "border-primary bg-primary/15 text-primary ring-1 ring-primary/40" : "border-border hover:bg-muted",
);

export function EscolhaDoCliente({ p, numero, fechar }: { p: PedidoDoCliente; numero: string; fechar: () => void }) {
  const { isGestor } = useAuth();
  const navigate = useNavigate();
  const registrar = useClienteEscolheu(p.bling_id);
  const [tipo, setTipo] = useState<TipoCaso>(() => motivoSugerido(p));
  const [escolha, setEscolha] = useState<Escolha | null>(null);
  const [endereco, setEndereco] = useState("");
  const bloqueio = bloqueioDaOferta(p, tipo);
  const destino = escolha ? destinoDaEscolha(tipo, escolha) : null;
  const casoAberto = p.caso?.status === "aberto" ? p.caso : null;

  const salvar = () => {
    if (!escolha || !destino) return;
    registrar.mutate({ tipo: destino.tipo, passo: destino.passo, escolha, endereco: escolha === "reenvio" ? endereco : null }, {
      onSuccess: (r) => {
        fechar();
        if (escolha === "reenvio") {
          toast.success(r.como === "ja_estava" ? "O caso já estava no passo de envio" : "Reenvio na fila", {
            action: { label: "Ver reenvios", onClick: () => navigate("/ecommerce/esteira?quadro=reenvios") },
          });
        } else {
          toast.success(r.como === "ja_estava" ? "O caso já estava no passo do reembolso" : "Caso no passo do reembolso", {
            action: { label: "Informar o valor", onClick: () => navigate(`/pos-venda?pedido=${p.bling_id}`) },
          });
        }
      },
      onError: (e) => toast.error("Não foi possível registrar", { description: mensagemDoErro(e) }),
    });
  };

  return (
    <DialogContent className="sm:max-w-md" data-escolha-do-cliente>
      <DialogHeader>
        <DialogTitle>
          O cliente escolheu
          <span className="ml-2 font-mono text-sm font-normal text-muted-foreground">{numero}</span>
        </DialogTitle>
      </DialogHeader>

      <div className="space-y-1.5">
        <Label>Motivo</Label>
        <div role="radiogroup" aria-label="Motivo" className="grid grid-cols-2 gap-1.5">
          {MOTIVOS_DA_ESCOLHA.map((m) => (
            <button key={m.tipo} type="button" role="radio" aria-checked={tipo === m.tipo}
              onClick={() => setTipo(m.tipo)} className={opcao(tipo === m.tipo)}>
              {m.rotulo}
            </button>
          ))}
        </div>
      </div>

      {bloqueio && (
        <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{bloqueio}{!isGestor && " Só o gestor registra esta escolha."}</span>
        </p>
      )}

      <div className="space-y-1.5">
        <Label>Escolha</Label>
        <div role="radiogroup" aria-label="Escolha" className="grid grid-cols-2 gap-1.5">
          {(["reenvio", "reembolso"] as const).map((e) => (
            <button key={e} type="button" role="radio" aria-checked={escolha === e} onClick={() => setEscolha(e)}
              className={cn(opcao(escolha === e), "py-2.5 text-center text-sm")}>
              {e === "reenvio" ? rotuloDoEnvio(tipo) : "Reembolso"}
            </button>
          ))}
        </div>
      </div>

      {escolha === "reenvio" && (
        <div className="space-y-1.5">
          <Label htmlFor="escolha-endereco">Endereço novo</Label>
          <Textarea id="escolha-endereco" value={endereco} onChange={(e) => setEndereco(e.target.value)} rows={2} maxLength={500}
            placeholder="Só se o cliente informou outro endereço" className="min-h-[56px] resize-y" />
        </div>
      )}

      {casoAberto && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          Caso aberto <ChipTipo tipo={casoAberto.tipo} className="text-[11px]" />
          <span className="truncate">{passoDe(casoAberto.tipo, casoAberto.passo)?.titulo ?? casoAberto.passo}</span>
        </p>
      )}

      <div className="flex justify-end gap-2 border-t pt-3">
        <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
        <Button type="button" onClick={salvar} disabled={!destino || registrar.isPending || (!!bloqueio && !isGestor)}>
          {registrar.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Registrar
        </Button>
      </div>
    </DialogContent>
  );
}
