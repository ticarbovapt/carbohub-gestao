import { useState } from "react";
import { LABEL_COLORS, tintedLabelStyle } from "@/lib/mktTheme";
import type { CustomField } from "@/hooks/useCustomFields";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { DecimalInput } from "@/components/ui/decimal-input";

// Input de um Campo Personalizado, renderizado conforme o tipo. Reusado no
// CardModal e na view de Tabela (D3). `onSave` recebe o valor no formato jsonb.
export function CustomFieldInput({ field, value, onSave }: { field: CustomField; value: unknown; onSave: (v: unknown) => void }) {
  const [local, setLocal] = useState<string>(value == null ? "" : String(value));
  const [numLocal, setNumLocal] = useState<number>(Number(value) || 0);
  const commonInput = "mkt-field text-sm w-full";

  if (field.type === "checkbox") {
    return (
      <input
        type="checkbox"
        checked={value === true}
        onChange={(e) => onSave(e.target.checked)}
        className="h-4 w-4 rounded-[4px] border-border text-primary accent-[hsl(var(--primary))] focus-visible:ring-2 focus-visible:ring-primary/40"
      />
    );
  }
  if (field.type === "select") {
    return (
      <select value={(value as string) ?? ""} onChange={(e) => onSave(e.target.value || null)} className={commonInput}>
        <option value="">—</option>
        {field.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    );
  }
  if (field.type === "multiselect") {
    // Valor solto (campo que era "Seleção única") vale como lista de um — senão
    // a opção marcada sumiria da tela e o próximo clique a apagaria.
    const arr = Array.isArray(value) ? (value as string[]) : value ? [String(value)] : [];
    return (
      <div className="flex flex-wrap gap-1.5">
        {field.options.map((o) => {
          const on = arr.includes(o.id);
          return (
            <button key={o.id} onClick={() => onSave(on ? arr.filter((x) => x !== o.id) : [...arr, o.id])}
              className={`inline-flex items-center h-6 px-2 rounded-md border text-xs font-medium transition ${on ? "" : "text-muted-foreground bg-muted border-transparent hover:bg-muted/70 hover:text-foreground"}`}
              style={on ? tintedLabelStyle(LABEL_COLORS[o.color ?? "blue"]) : undefined}>{o.label}</button>
          );
        })}
        {field.options.length === 0 && <span className="text-xs text-muted-foreground">Sem opções.</span>}
      </div>
    );
  }
  if (field.type === "date") {
    return <DatePickerInput value={(value as string) ?? ""} onChange={(v) => onSave(v || null)} className="w-full" />;
  }
  if (field.type === "number") {
    return (
      <DecimalInput value={numLocal} onValueChange={setNumLocal}
        onBlur={() => onSave(numLocal || null)}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        className={commonInput} />
    );
  }
  // text / url
  return (
    <div className="flex items-center gap-2">
      <input type="text" value={local} onChange={(e) => setLocal(e.target.value)}
        onBlur={() => onSave(local || null)}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        placeholder={field.type === "url" ? "https://…" : ""} className={commonInput} />
      {field.type === "url" && value ? <a href={String(value)} target="_blank" rel="noreferrer" className="text-accent hover:underline text-xs font-medium shrink-0">abrir</a> : null}
    </div>
  );
}
