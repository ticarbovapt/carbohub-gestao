// Fotos FICTÍCIAS (desenho) das reclamações e conversas do ML e da Shopee
// (carbo_mkt_midias, migração 20261248) — usadas pelas áreas mercadolivre e shopee.
const svg = (fundo: string, tampa: string, extra: string) => "data:image/svg+xml;utf8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">
  <rect width="320" height="320" fill="${fundo}"/>
  <rect x="0" y="230" width="320" height="90" fill="#c9a77c"/>
  <rect x="120" y="90" width="80" height="150" rx="14" fill="#e8f4ff" stroke="#7aa7c7" stroke-width="4"/>
  <rect x="135" y="60" width="50" height="34" rx="6" fill="${tampa}"/>
  <rect x="130" y="140" width="60" height="44" rx="4" fill="#1f8a70"/>
  ${extra}
</svg>`);

export const FOTO_VAZOU = svg("#e9e4dc", "#333", `<path d="M150 62 l12 14 l-6 6 l14 12" stroke="#b00" stroke-width="4" fill="none"/>
  <ellipse cx="170" cy="252" rx="70" ry="14" fill="#6aa0c8" opacity=".7"/>`);
export const FOTO_CAIXA = svg("#dfe6ea", "#333", `<rect x="40" y="200" width="240" height="60" fill="#b98e5a"/>
  <path d="M60 205 l40 30 l30 -25" stroke="#7a5530" stroke-width="5" fill="none"/>`);

export const EM_FOTO_ML = new Date(Date.now() - 30 * 3600_000).toISOString();
export const EM_FOTO_SHOPEE = new Date(Date.now() - 4.9 * 3600_000).toISOString();

const ml = (nome: string, arquivo: string) => ({ msg: EM_FOTO_ML, de: "complainant", em: EM_FOTO_ML, arquivo, nome,
  mime: "image/jpeg", tamanho: 412_000, tipo: "imagem", url: null, miniatura: null });
const sh = (nome: string, url: string, msg: string | null) => ({ msg, de: "comprador", em: EM_FOTO_SHOPEE, arquivo: null, nome,
  mime: null, tamanho: null, tipo: "imagem", url, miniatura: url });

export const RPC_FX: Record<string, unknown> = {
  carbo_mkt_midias: (a: { p_canal?: string; p_tipo?: string }) => {
    if (a?.p_canal === "ml" && a?.p_tipo === "reclamacao") return [ml("IMG_0412.jpg", "a1"), ml("IMG_0413.jpg", "a2")];
    if (a?.p_canal === "shopee" && a?.p_tipo === "devolucao") return [sh("Foto 1", FOTO_VAZOU, null), sh("Foto 2", FOTO_CAIXA, null)];
    if (a?.p_canal === "shopee" && a?.p_tipo === "conversa") return [sh("Foto", FOTO_VAZOU, "s2f")];
    return [];
  },
  // O `ml-posvenda` (acao "anexo") devolve a URL assinada do cofre.
  "fn:ml-posvenda": (b: { acao?: string; arquivo?: string }) =>
    b?.acao === "anexo" ? { ok: true, url: b.arquivo === "a2" ? FOTO_CAIXA : FOTO_VAZOU, mime: "image/jpeg" } : { ok: true },
};
