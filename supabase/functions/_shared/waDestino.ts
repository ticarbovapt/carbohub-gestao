// O mesmo celular brasileiro aparece de dois jeitos: com o nono dígito (como o
// cliente digita e como está no pedido) e sem ele (como a Meta devolve o
// `wa_id` de parte dos números). Quem compara telefone com `wa_id` olha os dois.

/** Só os dígitos. */
export const soDigitos = (s: unknown): string => String(s ?? "").replace(/\D/g, "");

/** O `wa_id` e a outra forma dele (com ou sem o nono dígito), sem repetir. */
export function variantesDoWaId(waId: string): string[] {
  const d = soDigitos(waId);
  if (!d.startsWith("55")) return d ? [d] : [];
  if (d.length === 13 && d[4] === "9") return [d, d.slice(0, 4) + d.slice(5)];
  if (d.length === 12) return [d, d.slice(0, 4) + "9" + d.slice(4)];
  return [d];
}

/** O `wa_id` que a Meta devolveu no envio; sem ele, o que foi mandado. */
export function waIdDoEnvio(resposta: unknown, enviado: string): string {
  const r = resposta as { contacts?: { wa_id?: unknown }[] } | null;
  return soDigitos(r?.contacts?.[0]?.wa_id) || soDigitos(enviado);
}
