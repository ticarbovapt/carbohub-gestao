// Botão "Planilha" do Contas a pagar e do Contas a receber (matriz e filial),
// o mesmo das NFs do mês. Baixa o que os filtros da tela estiverem mostrando:
// quem monta as linhas é `gerar`, que relê a consulta da própria lista até o
// fim (`lib/planilhaContas.ts`).
// ⚠️ Erro de leitura APARECE (aviso), nunca vira arquivo vazio.
// ⚠️ O botão mora no CABEÇALHO da página (ao lado do "Nova conta", como nas NFs
// do mês), mas quem sabe os filtros é a lista lá embaixo: o cabeçalho deixa um
// `<SlotPlanilha />` e a lista desenha o botão DENTRO dele (portal). Sem o
// slot na tela, o botão aparece onde a lista o pôs.
import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { baixarArquivo, csv, type Tabela } from "@/lib/planilhaContas";

const ID_DO_SLOT = "slot-planilha-contas";

/** O lugar do botão no cabeçalho da página. */
export function SlotPlanilha() {
  return <span id={ID_DO_SLOT} className="contents" />;
}

export function BotaoPlanilha({ total, nome, gerar }: {
  /** Quantas linhas o filtro tem (a contagem da lista). Zero desliga o botão. */
  total: number;
  nome: string;
  gerar: () => Promise<Tabela>;
}) {
  const [lendo, setLendo] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // Antes da primeira pintura: o botão não pisca na barra de filtros.
  useLayoutEffect(() => { setSlot(document.getElementById(ID_DO_SLOT)); }, []);
  const baixar = async () => {
    setLendo(true);
    try {
      const tabela = await gerar();
      baixarArquivo(nome, csv(tabela));
    } catch (e) {
      toast({ title: "Não foi possível gerar a planilha", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setLendo(false);
    }
  };
  const botao = (
    <Button type="button" variant="outline" className="gap-1.5"
      disabled={lendo || total === 0} onClick={baixar} data-planilha>
      {lendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
      <span>Planilha</span>
    </Button>
  );
  return slot ? createPortal(botao, slot) : botao;
}
