import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { CarboButton } from "@/components/ui/carbo-button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { baixarPdfDaNfse, baixarXmlDaNfse } from "@/hooks/useNfseDoMes";
import type { NotaDoMes } from "@/lib/nfsDoMes";
import { cn } from "@/lib/utils";

// O botão de baixar a NFS-e do Portal Nacional (PDF ou XML), no desenho do
// `BaixarNFButton` das NF-e. O PDF é a representação do CarboHub montada do XML
// oficial; o XML é o próprio documento fiscal.
export function BaixarNfseButton({ nota, label, className }: { nota: NotaDoMes; label: string; className?: string }) {
  const [qual, setQual] = useState<"pdf" | "xml" | null>(null);
  const baixar = async (tipo: "pdf" | "xml") => {
    setQual(tipo);
    try {
      if (tipo === "pdf") await baixarPdfDaNfse(nota);
      else await baixarXmlDaNfse(nota);
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setQual(null); }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <CarboButton variant="outline" size="sm" disabled={qual !== null} data-nfse
          className={cn("border-teal-500/40 text-teal-700 hover:bg-teal-500/10 dark:text-teal-400", className)}>
          {qual !== null
            ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            : <Download className="mr-1 h-3.5 w-3.5" />}
          <span>{label}</span>
        </CarboButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={() => void baixar("pdf")}>PDF</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void baixar("xml")}>XML</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
