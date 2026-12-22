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

// ── Criar modelo pela tela (envio para análise da Meta) ─────────────────────

/** "Última chamada Noronha!" → "ultima_chamada_noronha" (o nome técnico que a Meta aceita). */
export function nomeDeModelo(texto: string | null | undefined): string {
  return String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 100);
}

export interface NovoModelo {
  nome: string; categoria: string; idioma?: string; corpo: string; exemplos: string[]; rodape?: string | null;
}

/**
 * Confere o modelo ANTES de mandar à Meta e monta o corpo do pedido. As regras
 * são as que ela recusa na hora: variável só `{{1}}`, `{{2}}`… em sequência,
 * nunca no começo nem no fim do texto, um exemplo para cada uma, sem três
 * quebras de linha seguidas, tab ou quatro espaços.
 */
export function validarModelo(m: NovoModelo): { erro: string | null; pedido: Record<string, unknown> | null } {
  const falha = (erro: string) => ({ erro, pedido: null });
  const nome = nomeDeModelo(m.nome);
  if (!nome) return falha("Dê um nome ao modelo.");
  const categoria = String(m.categoria ?? "").toUpperCase();
  if (categoria !== "MARKETING" && categoria !== "UTILITY") return falha("Escolha a categoria.");
  const corpo = String(m.corpo ?? "").replace(/\r\n/g, "\n").trim();
  if (!corpo) return falha("Escreva a mensagem.");
  if (corpo.length > 1024) return falha(`A mensagem tem ${corpo.length} caracteres; o limite é 1.024.`);
  if (/\n{3,}/.test(corpo)) return falha("A mensagem não pode ter mais de uma linha em branco seguida.");
  if (/\t| {4,}/.test(corpo)) return falha("A mensagem não pode ter tabulação nem quatro espaços seguidos.");

  const vars = variaveisDoCorpo(corpo);
  if (vars.some((v) => !/^\d+$/.test(v))) return falha("Use variáveis numeradas: {{1}}, {{2}}…");
  const esperadas = vars.map((_, i) => String(i + 1));
  if ([...vars].sort((a, b) => Number(a) - Number(b)).join(",") !== esperadas.join(",")) {
    return falha(`As variáveis têm de ser ${esperadas.map((n) => `{{${n}}}`).join(", ") || "{{1}}"} — sem pular número.`);
  }
  if (/^\{\{\s*\d+\s*\}\}/.test(corpo) || /\{\{\s*\d+\s*\}\}$/.test(corpo)) {
    return falha("A mensagem não pode começar nem terminar com uma variável.");
  }
  if (/\}\}\s*\{\{/.test(corpo)) return falha("Duas variáveis não podem ficar coladas uma na outra.");
  const exemplos = esperadas.map((_, i) => String(m.exemplos?.[i] ?? "").trim());
  if (exemplos.some((e) => !e)) return falha("Dê um exemplo para cada variável (a Meta exige para analisar).");
  const rodape = String(m.rodape ?? "").trim();
  if (rodape.length > 60) return falha("O rodapé tem no máximo 60 caracteres.");
  if (/\{\{/.test(rodape)) return falha("O rodapé não aceita variável.");

  const componentes: Record<string, unknown>[] = [
    { type: "BODY", text: corpo, ...(exemplos.length ? { example: { body_text: [exemplos] } } : {}) },
  ];
  if (rodape) componentes.push({ type: "FOOTER", text: rodape });
  return { erro: null, pedido: { name: nome, language: m.idioma || "pt_BR", category: categoria, components: componentes } };
}
