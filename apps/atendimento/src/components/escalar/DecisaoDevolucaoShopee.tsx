// ─────────────────────────────────────────────────────────────────────────────
// Decisão do GESTOR numa devolução da Shopee: aceitar (= reembolso), propor
// outra solução, aceitar a proposta do comprador, contestar. Só aparece para
// gestor (`carbo_atendimento_gestor()`); a função recusa os outros de novo.
// ⚠️ Cada ação vai UMA vez à Shopee e não tem volta pelo sistema.
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import { Check, Gavel, HandCoins, Loader2, Scale } from "lucide-react";
import { toast } from "sonner";
import { confirmar } from "@carbo/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAcaoDevolucao, useOpcoesDevolucao } from "@/hooks/useShopee";

const brl = (v: number | null | undefined) => v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const erro = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

/** O primeiro array de objetos dentro da resposta da Shopee. */
function lista(r: unknown): Record<string, unknown>[] {
  if (Array.isArray(r)) return r as Record<string, unknown>[];
  if (r && typeof r === "object") for (const v of Object.values(r)) if (Array.isArray(v)) return v as Record<string, unknown>[];
  return [];
}
const num = (v: unknown) => (v == null || v === "" ? null : Number(v));

export function DecisaoDevolucaoShopee({ sn, valor, negociacao }: { sn: string; valor: number | null; negociacao: string | null }) {
  const acao = useAcaoDevolucao();
  const [dialogo, setDialogo] = useState<"propor" | "contestar" | null>(null);
  const opcoes = useOpcoesDevolucao(sn, dialogo != null);

  const aceitar = async () => {
    if (!(await confirmar({
      titulo: "Aceitar a devolução?",
      mensagem: `A Shopee reembolsa ${brl(valor)} ao comprador. Não tem volta.`,
      confirmar: "Aceitar e reembolsar", perigo: true,
    }))) return;
    acao.mutate({ return_sn: sn, operacao: "aceitar" }, { onSuccess: () => toast.success("Devolução aceita na Shopee."), onError: erro });
  };
  const aceitarProposta = async () => {
    if (!(await confirmar({
      titulo: "Aceitar a proposta do comprador?",
      mensagem: "Fecha o acordo com o que o comprador propôs. Não tem volta.",
      confirmar: "Aceitar proposta", perigo: true,
    }))) return;
    acao.mutate({ return_sn: sn, operacao: "aceitar_proposta" }, { onSuccess: () => toast.success("Proposta aceita na Shopee."), onError: erro });
  };

  return (
    <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">Decisão do gestor</div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="gap-1.5" disabled={acao.isPending} onClick={() => void aceitar()}>
          {acao.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          <span>Aceitar devolução</span>
        </Button>
        <Button size="sm" variant="outline" className="gap-1.5" disabled={acao.isPending} onClick={() => setDialogo("propor")}>
          <HandCoins className="h-3.5 w-3.5" /><span>Propor solução</span>
        </Button>
        {negociacao === "PENDING_RESPOND" && (
          <Button size="sm" variant="outline" className="gap-1.5" disabled={acao.isPending} onClick={() => void aceitarProposta()}>
            <Scale className="h-3.5 w-3.5" /><span>Aceitar proposta do comprador</span>
          </Button>
        )}
        <Button size="sm" variant="outline" className="gap-1.5" disabled={acao.isPending} onClick={() => setDialogo("contestar")}>
          <Gavel className="h-3.5 w-3.5" /><span>Contestar</span>
        </Button>
      </div>

      <Propor aberto={dialogo === "propor"} fechar={() => setDialogo(null)} sn={sn} valor={valor}
        solucoes={opcoes.data?.solucoes} carregando={opcoes.isLoading} erroOpcoes={opcoes.error} />
      <Contestar aberto={dialogo === "contestar"} fechar={() => setDialogo(null)} sn={sn}
        motivos={opcoes.data?.motivos} carregando={opcoes.isLoading} erroOpcoes={opcoes.error} />
    </div>
  );
}

type Leitura = { ok: boolean; r?: Record<string, unknown>; erro?: string } | undefined;

function Propor({ aberto, fechar, sn, valor, solucoes, carregando, erroOpcoes }: {
  aberto: boolean; fechar: () => void; sn: string; valor: number | null; solucoes: Leitura; carregando: boolean; erroOpcoes: unknown;
}) {
  const acao = useAcaoDevolucao();
  const [solucao, setSolucao] = useState("1");
  const [texto, setTexto] = useState(valor != null ? String(valor).replace(".", ",") : "");
  const sols = lista(solucoes?.r);
  const teto = num(sols.find((s) => String(s.solution) === solucao)?.max_refund_amount);
  const v = Number(texto.replace(/\./g, "").replace(",", "."));
  const valido = Number.isFinite(v) && v >= 0 && (teto == null || v <= teto);
  return (
    <Dialog open={aberto} onOpenChange={(o) => { if (!o) fechar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Propor outra solução</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {erroOpcoes ? <p className="text-sm text-destructive">{erroOpcoes instanceof Error ? erroOpcoes.message : String(erroOpcoes)}</p> : null}
          {solucoes && !solucoes.ok && <p className="text-sm text-muted-foreground">A Shopee não informou as soluções: {solucoes.erro}</p>}
          <label className="block space-y-1 text-sm">
            <span className="text-muted-foreground">Solução</span>
            <Select value={solucao} onValueChange={setSolucao}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="1">Só reembolso (o comprador fica com o produto)</SelectItem>
                <SelectItem value="0">Devolução e reembolso</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-muted-foreground">Reembolso proposto (R$){teto != null ? ` · até ${brl(teto)}` : ""}</span>
            <Input inputMode="decimal" value={texto} onChange={(e) => setTexto(e.target.value)} />
          </label>
          {carregando && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Lendo as opções da Shopee…</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={fechar}>Cancelar</Button>
          <Button disabled={!valido || acao.isPending}
            onClick={() => acao.mutate({ return_sn: sn, operacao: "propor", solucao: Number(solucao), valor: v }, {
              onSuccess: () => { toast.success("Proposta enviada ao comprador."); fechar(); }, onError: erro,
            })}>
            {acao.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}<span>Enviar proposta</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Contestar({ aberto, fechar, sn, motivos, carregando, erroOpcoes }: {
  aberto: boolean; fechar: () => void; sn: string; motivos: Leitura; carregando: boolean; erroOpcoes: unknown;
}) {
  const acao = useAcaoDevolucao();
  const [motivo, setMotivo] = useState("");
  const [texto, setTexto] = useState("");
  const [email, setEmail] = useState("");
  const opcoes = lista(motivos?.r).map((m) => ({
    id: String(m.reason_id ?? m.dispute_reason_id ?? m.id ?? ""),
    rotulo: String(m.reason_text ?? m.reason ?? m.text ?? m.name ?? m.reason_id ?? ""),
  })).filter((m) => m.id);
  const valido = !!motivo && texto.trim().length > 0 && /.+@.+\..+/.test(email.trim());
  return (
    <Dialog open={aberto} onOpenChange={(o) => { if (!o) fechar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Contestar a devolução</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {erroOpcoes ? <p className="text-sm text-destructive">{erroOpcoes instanceof Error ? erroOpcoes.message : String(erroOpcoes)}</p> : null}
          {motivos && !motivos.ok && <p className="text-sm text-destructive">A Shopee não informou os motivos: {motivos.erro}</p>}
          <label className="block space-y-1 text-sm">
            <span className="text-muted-foreground">Motivo</span>
            <Select value={motivo} onValueChange={setMotivo} disabled={carregando || opcoes.length === 0}>
              <SelectTrigger><SelectValue placeholder={carregando ? "Lendo os motivos da Shopee…" : "Escolha"} /></SelectTrigger>
              <SelectContent>
                {opcoes.map((m) => <SelectItem key={m.id} value={m.id}>{m.rotulo}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-muted-foreground">Explicação para a Shopee</span>
            <Textarea rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-muted-foreground">E-mail de contato</span>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <p className="text-xs text-muted-foreground">As fotos de prova se mandam pelo painel da Shopee.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={fechar}>Cancelar</Button>
          <Button variant="destructive" disabled={!valido || acao.isPending}
            onClick={() => acao.mutate({ return_sn: sn, operacao: "contestar", motivo_id: Number(motivo), texto: texto.trim(), email: email.trim() }, {
              onSuccess: () => { toast.success("Contestação enviada à Shopee."); fechar(); }, onError: erro,
            })}>
            {acao.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}<span>Contestar</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
