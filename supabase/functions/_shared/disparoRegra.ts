// Regras PURAS dos Disparos (whatsapp-disparo). Sem rede e sem banco: é o que
// o teste `src/test/disparos/regra.test.ts` exercita.
// deno-lint-ignore-file no-explicit-any
import { ehTransitorio } from "./metaTemplate.ts";
import { ehFaltaDePermissao } from "./waModelos.ts";

/** As variáveis do corpo, na ordem em que aparecem e sem repetir: `{{1}}`, `{{nome}}`. */
export function variaveisDoCorpo(texto: string | null | undefined): string[] {
  const vistas: string[] = [];
  for (const m of String(texto ?? "").matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) {
    if (!vistas.includes(m[1])) vistas.push(m[1]);
  }
  return vistas;
}

/** O corpo aprovado com os valores no lugar — o que o cliente leu. */
export function renderizar(texto: string | null | undefined, valores: Record<string, string>): string {
  return String(texto ?? "").replace(/\{\{\s*([\w.]+)\s*\}\}/g, (inteiro, nome) =>
    Object.prototype.hasOwnProperty.call(valores, nome) ? valores[nome] : inteiro);
}

/**
 * A tela consegue enviar este modelo? Hoje só o que pede parâmetro no CORPO:
 * cabeçalho com mídia ou variável e botão com link variável exigem parâmetros
 * que o disparo não monta — e a Meta recusaria a lista inteira (132000/132012).
 * Botão fixo (resposta rápida, link fixo, telefone) não pede nada.
 */
export function suporteDoModelo(componentes: any[] | null | undefined): { ok: boolean; motivo: string | null } {
  const comps = Array.isArray(componentes) ? componentes : [];
  const tipo = (c: any) => String(c?.type ?? "").toUpperCase();
  if (!comps.some((c) => tipo(c) === "BODY" && String(c?.text ?? "").trim())) {
    return { ok: false, motivo: "o modelo não tem corpo de texto" };
  }
  for (const c of comps) {
    const t = tipo(c);
    if (t === "BODY" || t === "FOOTER") continue;
    if (t === "HEADER") {
      const formato = String(c?.format ?? "TEXT").toUpperCase();
      // Imagem no topo: o disparo manda a MESMA imagem aprovada com o modelo (a
      // de exemplo, que a Meta guarda). Sem ela não há o que mandar.
      if (formato === "IMAGE") {
        if (imagemDoCabecalho(comps)) continue;
        return { ok: false, motivo: "o cabeçalho é imagem" };
      }
      if (formato !== "TEXT") return { ok: false, motivo: `o cabeçalho é ${formato === "IMAGE" ? "imagem" : formato === "VIDEO" ? "vídeo" : formato === "DOCUMENT" ? "documento" : formato.toLowerCase()}` };
      if (/\{\{/.test(String(c?.text ?? ""))) return { ok: false, motivo: "o cabeçalho tem variável" };
      continue;
    }
    if (t === "BUTTONS") {
      for (const b of Array.isArray(c?.buttons) ? c.buttons : []) {
        const tb = String(b?.type ?? "").toUpperCase();
        if (tb === "QUICK_REPLY" || tb === "PHONE_NUMBER") continue;
        if (tb === "URL") {
          if (/\{\{/.test(String(b?.url ?? ""))) return { ok: false, motivo: "tem botão com link variável" };
          continue;
        }
        return { ok: false, motivo: `tem botão do tipo ${tb.toLowerCase() || "desconhecido"}` };
      }
      continue;
    }
    return { ok: false, motivo: `tem um bloco ${t.toLowerCase() || "desconhecido"}` };
  }
  return { ok: true, motivo: null };
}

/**
 * O que fazer com uma recusa da Meta no envio:
 *   repetir  soluço (rede, 5xx, limite de vazão): a pessoa volta à fila
 *   disparo  o erro é do DISPARO (modelo, token, conta, limite): pausa tudo
 *   pessoa   o erro é daquela pessoa (número sem WhatsApp…): marca e segue
 */
const DO_DISPARO = new Set([
  132000, 132001, 132005, 132007, 132012, 132015, 132016,   // o modelo ou os parâmetros dele
  190, 3, 10, 200, 131005,                                  // token e permissão
  131031, 131042, 131045, 131057, 133010, 368,              // a conta ou o número
  131048, 80007,                                            // a Meta freando a conta
]);

export function classificarEnvio(status: number, codigo: number | null | undefined, mensagem?: unknown): "repetir" | "disparo" | "pessoa" {
  if (status === 0 || ehTransitorio(status, codigo ?? undefined)) return "repetir";
  if (status === 401 || status === 403) return "disparo";
  if (codigo != null && DO_DISPARO.has(Number(codigo))) return "disparo";
  if (ehFaltaDePermissao(codigo, mensagem)) return "disparo";
  // `100` é "parâmetro inválido": pode ser o telefone daquela pessoa ou o
  // modelo. Só é do disparo quando a mensagem fala do modelo.
  if (Number(codigo) === 100 && /template|language|component/i.test(String(mensagem ?? ""))) return "disparo";
  return "pessoa";
}

/** "MARIA DA SILVA" → "Maria". */
export function primeiroNome(nome: string | null | undefined): string {
  const p = String(nome ?? "").trim().split(/\s+/)[0] ?? "";
  return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : "";
}

/**
 * A imagem do cabeçalho de um modelo com HEADER de imagem: o endereço da
 * imagem de exemplo aprovada (`example.header_handle[0]`). `null` quando o
 * modelo não tem cabeçalho de imagem ou a Meta não mandou o exemplo.
 * ⚠️ O endereço é assinado e vence: quem envia relê o modelo na Meta antes.
 */
export function imagemDoCabecalho(componentes: any[] | null | undefined): string | null {
  for (const c of Array.isArray(componentes) ? componentes : []) {
    if (String(c?.type ?? "").toUpperCase() !== "HEADER") continue;
    if (String(c?.format ?? "").toUpperCase() !== "IMAGE") return null;
    const lista = c?.example?.header_handle;
    const url = Array.isArray(lista) ? String(lista[0] ?? "").trim() : "";
    return /^https:\/\//.test(url) ? url : null;
  }
  return null;
}

/**
 * O corpo do envio com a imagem do cabeçalho. A Meta recusa (132012) o modelo
 * de cabeçalho com imagem enviado sem ela. `id` = mídia já enviada à Meta;
 * `link` = endereço que a Meta busca.
 */
export function comCabecalhoDeImagem<T extends Record<string, any>>(body: T, imagem: { id: string } | { link: string }): T {
  const outros = (Array.isArray(body?.template?.components) ? body.template.components : [])
    .filter((c: any) => String(c?.type ?? "").toLowerCase() !== "header");
  return {
    ...body,
    template: {
      ...body.template,
      components: [{ type: "header", parameters: [{ type: "image", image: imagem }] }, ...outros],
    },
  };
}
