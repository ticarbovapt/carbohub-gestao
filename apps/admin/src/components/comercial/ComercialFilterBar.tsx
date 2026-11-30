import { CalendarDays, User, Tag, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PeriodoFiltro } from "@/components/ui/PeriodoFiltro";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useVendedoresDir } from "@/hooks/useVendedoresDir";

export interface DashFilters { from: string; to: string; vendedor: string; segmento: string }
export const EMPTY_FILTERS: DashFilters = { from: "", to: "", vendedor: "all", segmento: "all" };

// Barra de filtros do Dashboard Comercial (Período · Vendedor · Canal), fiel ao
// controle. Controlada — o estado vive na página.
// `canais`: quais opções do Canal valem (o setor do Painel restringe); `null`
// esconde o filtro. Ausente = todas, como sempre foi.
const CANAIS: { v: string; rotulo: string }[] = [
  { v: "consumo", rotulo: "Consumo (B2B)" },
  { v: "revenda", rotulo: "Revenda (PDV)" },
  { v: "online", rotulo: "On-line" },
  { v: "none", rotulo: "Não classificado" },
];

export function ComercialFilterBar({ filters, onChange, className = "", canais }: {
  filters: DashFilters; onChange: (f: DashFilters) => void; className?: string;
  canais?: string[] | null;
}) {
  const { data: vendedores = [] } = useVendedoresDir();
  const set = (patch: Partial<DashFilters>) => onChange({ ...filters, ...patch });
  const active = filters.from || filters.to || filters.vendedor !== "all" || filters.segmento !== "all";

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {/* No celular cada filtro ocupa a própria linha (rótulo + campo esticado);
          a partir de `sm` volta a ser a barra corrida de sempre. */}
      <div className="flex flex-wrap sm:flex-nowrap w-full sm:w-auto items-center gap-x-2 gap-y-1">
        <div className="flex w-full sm:w-auto shrink-0 items-center gap-1 text-xs text-muted-foreground font-medium"><CalendarDays className="h-3.5 w-3.5" /> Período:</div>
        {/* Atalhos (Hoje · 7 dias · Mês fechado…) no lugar dos dois campos de
            data crus. ⚠️ O que sai daqui continua sendo o PAR `de`/`ate`: a
            URL, os "Ver pedidos →" e a tela de Dados Comerciais não mudam. */}
        <PeriodoFiltro
          comTodo
          className="w-full sm:w-auto"
          value={{ from: filters.from, to: filters.to }}
          onChange={(p) => set({ from: p.from, to: p.to })}
        />
      </div>

      <div className="flex w-full sm:w-auto items-center gap-2 sm:ml-2">
        <div className="flex w-20 sm:w-auto shrink-0 items-center gap-1 text-xs text-muted-foreground font-medium"><User className="h-3.5 w-3.5" /> Vendedor:</div>
        <Select value={filters.vendedor} onValueChange={(v) => set({ vendedor: v })}>
          <SelectTrigger className="h-9 sm:h-8 min-w-0 flex-1 sm:flex-none sm:w-44 text-xs"><SelectValue placeholder="Todos vendedores" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos vendedores</SelectItem>
            {vendedores.map((v) => <SelectItem key={v.id} value={v.id}>{v.full_name || "—"}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {canais !== null && (
      <div className="flex w-full sm:w-auto items-center gap-2">
        <div className="flex w-20 sm:w-auto shrink-0 items-center gap-1 text-xs text-muted-foreground font-medium"><Tag className="h-3.5 w-3.5" /> Canal:</div>
        <Select value={filters.segmento} onValueChange={(v) => set({ segmento: v })}>
          <SelectTrigger className="h-9 sm:h-8 min-w-0 flex-1 sm:flex-none sm:w-44 text-xs"><SelectValue placeholder="Toda segmentação" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toda segmentação</SelectItem>
            {CANAIS.filter((c) => !canais || canais.includes(c.v)).map((c) => (
              <SelectItem key={c.v} value={c.v}>{c.rotulo}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      )}

      {active && (
        <Button variant="ghost" size="sm" className="h-8 text-xs text-muted-foreground" onClick={() => onChange(EMPTY_FILTERS)}>
          <X className="h-3 w-3 mr-1" /> Limpar
        </Button>
      )}
    </div>
  );
}
