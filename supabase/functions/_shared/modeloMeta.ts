// Regras PURAS para criar um modelo de mensagem na Meta. Sem imports, de
// propósito: este arquivo é IDÊNTICO em `supabase/functions/_shared/` (o
// servidor valida e monta o pedido) e em `apps/admin/src/lib/` (a tela mostra
// os erros antes de enviar). Mudou um, copie o outro — o teste
// `src/test/disparos/modeloMeta.test.ts` compara os dois byte a byte.

export type TipoBotao = "QUICK_REPLY" | "URL" | "PHONE_NUMBER";
export interface BotaoModelo { tipo: TipoBotao; texto: string; destino?: string }
export interface NovoModelo {
  nome: string; categoria: string; idioma?: string;
  cabecalho?: string | null; corpo: string; exemplos: string[]; rodape?: string | null;
  botoes?: BotaoModelo[];
}

export const LIMITES = { cabecalho: 60, corpo: 1024, rodape: 60, botao: 25, url: 2000, respostas: 3, links: 2, telefones: 1 };

/** "Última chamada Noronha!" → "ultima_chamada_noronha" (o nome técnico que a Meta aceita). */
export function nomeDeModelo(texto: string | null | undefined): string {
  return String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 100);
}

/** As variáveis `{{1}}`, `{{2}}`… do texto, na ordem do número, sem repetir. */
export function variaveisNumeradas(texto: string | null | undefined): string[] {
  const v = new Set<string>();
  for (const m of String(texto ?? "").matchAll(/\{\{\s*(\d+)\s*\}\}/g)) v.add(m[1]);
  return [...v].sort((a, b) => Number(a) - Number(b));
}

const limpo = (t: string | null | undefined) => String(t ?? "").replace(/\r\n/g, "\n").trim();

/** TODOS os problemas do modelo, em português — o que a Meta recusaria na hora. */
export function errosDoModelo(m: NovoModelo): string[] {
  const erros: string[] = [];
  if (!nomeDeModelo(m.nome)) erros.push("Dê um nome ao modelo.");
  const categoria = String(m.categoria ?? "").toUpperCase();
  if (categoria !== "MARKETING" && categoria !== "UTILITY") erros.push("Escolha a categoria.");

  const cab = limpo(m.cabecalho);
  if (cab.length > LIMITES.cabecalho) erros.push(`O cabeçalho tem ${cab.length} caracteres; o limite é ${LIMITES.cabecalho}.`);
  if (/\{\{/.test(cab)) erros.push("O cabeçalho não aceita variável por aqui.");
  if (/[\n*]/.test(cab)) erros.push("O cabeçalho não aceita quebra de linha nem asterisco.");

  const corpo = limpo(m.corpo);
  if (!corpo) erros.push("Escreva a mensagem.");
  if (corpo.length > LIMITES.corpo) erros.push(`A mensagem tem ${corpo.length} caracteres; o limite é 1.024.`);
  if (/\n{3,}/.test(corpo)) erros.push("A mensagem não pode ter mais de uma linha em branco seguida.");
  if (/\t| {4,}/.test(corpo)) erros.push("A mensagem não pode ter tabulação nem quatro espaços seguidos.");
  if (/\{\{\s*[^\d\s}][^}]*\}\}/.test(corpo)) erros.push("Use variáveis numeradas: {{1}}, {{2}}…");
  const vars = variaveisNumeradas(corpo);
  const esperadas = vars.map((_, i) => String(i + 1));
  if (vars.join(",") !== esperadas.join(",")) {
    erros.push(`As variáveis têm de ser ${esperadas.map((n) => `{{${n}}}`).join(", ")}, sem pular número.`);
  }
  if (/^\{\{\s*\d+\s*\}\}/.test(corpo) || /\{\{\s*\d+\s*\}\}$/.test(corpo)) {
    erros.push("A mensagem não pode começar nem terminar com uma variável.");
  }
  if (/\}\}\s*\{\{/.test(corpo)) erros.push("Duas variáveis não podem ficar coladas uma na outra.");
  if (vars.some((_, i) => !String(m.exemplos?.[i] ?? "").trim())) {
    erros.push("Dê um exemplo para cada variável (a Meta exige para analisar).");
  }

  const rodape = limpo(m.rodape);
  if (rodape.length > LIMITES.rodape) erros.push(`O rodapé tem ${rodape.length} caracteres; o limite é ${LIMITES.rodape}.`);
  if (/\{\{/.test(rodape)) erros.push("O rodapé não aceita variável.");

  const botoes = m.botoes ?? [];
  const conta = (t: TipoBotao) => botoes.filter((b) => b.tipo === t).length;
  if (conta("QUICK_REPLY") > LIMITES.respostas) erros.push(`No máximo ${LIMITES.respostas} botões de resposta rápida.`);
  if (conta("URL") > LIMITES.links) erros.push(`No máximo ${LIMITES.links} botões de link.`);
  if (conta("PHONE_NUMBER") > LIMITES.telefones) erros.push("No máximo um botão de telefone.");
  botoes.forEach((b, i) => {
    const n = i + 1;
    const texto = limpo(b.texto);
    if (!texto) erros.push(`Escreva o texto do botão ${n}.`);
    if (texto.length > LIMITES.botao) erros.push(`O texto do botão ${n} passa de ${LIMITES.botao} caracteres.`);
    if (/\{\{/.test(texto)) erros.push(`O texto do botão ${n} não aceita variável.`);
    const destino = limpo(b.destino);
    if (b.tipo === "URL") {
      if (!/^https:\/\/\S+$/.test(destino)) erros.push(`O link do botão ${n} precisa começar com https://.`);
      if (/\{\{/.test(destino)) erros.push(`O link do botão ${n} não aceita variável por aqui.`);
      if (destino.length > LIMITES.url) erros.push(`O link do botão ${n} é longo demais.`);
      if (/^https:\/\/(bit\.ly|tinyurl\.com|encurtador\.com\.br|cutt\.ly|t\.co)\//i.test(destino)) {
        erros.push(`Use o link completo no botão ${n}: link encurtado costuma ser recusado.`);
      }
    }
    if (b.tipo === "PHONE_NUMBER" && !/^\+?\d{12,13}$/.test(destino.replace(/[\s()-]/g, ""))) {
      erros.push(`O telefone do botão ${n} vai com 55 + DDD + número.`);
    }
  });
  return erros;
}

/** O corpo do pedido à Meta. ⚠️ `example.body_text` é lista de LISTAS; resposta rápida vem antes de link e telefone. */
export function pedidoDoModelo(m: NovoModelo): Record<string, unknown> {
  const corpo = limpo(m.corpo);
  const exemplos = variaveisNumeradas(corpo).map((_, i) => String(m.exemplos?.[i] ?? "").trim());
  const componentes: Record<string, unknown>[] = [];
  const cab = limpo(m.cabecalho);
  if (cab) componentes.push({ type: "HEADER", format: "TEXT", text: cab });
  componentes.push({ type: "BODY", text: corpo, ...(exemplos.length ? { example: { body_text: [exemplos] } } : {}) });
  const rodape = limpo(m.rodape);
  if (rodape) componentes.push({ type: "FOOTER", text: rodape });
  const botoes = [...(m.botoes ?? [])].sort((a, b) => Number(a.tipo !== "QUICK_REPLY") - Number(b.tipo !== "QUICK_REPLY"));
  if (botoes.length) {
    componentes.push({
      type: "BUTTONS",
      buttons: botoes.map((b) => {
        const text = limpo(b.texto);
        if (b.tipo === "URL") return { type: "URL", text, url: limpo(b.destino) };
        if (b.tipo === "PHONE_NUMBER") return { type: "PHONE_NUMBER", text, phone_number: `+${limpo(b.destino).replace(/\D/g, "")}` };
        return { type: "QUICK_REPLY", text };
      }),
    });
  }
  return {
    name: nomeDeModelo(m.nome), language: m.idioma || "pt_BR", category: String(m.categoria).toUpperCase(),
    allow_category_change: false, components: componentes,
  };
}

export function validarModelo(m: NovoModelo): { erro: string | null; erros: string[]; pedido: Record<string, unknown> | null } {
  const erros = errosDoModelo(m);
  return { erro: erros[0] ?? null, erros, pedido: erros.length ? null : pedidoDoModelo(m) };
}

/** Os componentes de um modelo da Meta de volta ao formulário (para duplicar e para a prévia). */
// deno-lint-ignore no-explicit-any
export function modeloDosComponentes(componentes: any[] | null | undefined): {
  cabecalho: string; corpo: string; rodape: string; botoes: BotaoModelo[]; exemplos: string[]; midia: string | null;
} {
  const comps = Array.isArray(componentes) ? componentes : [];
  // deno-lint-ignore no-explicit-any
  const de = (t: string) => comps.find((c: any) => String(c?.type ?? "").toUpperCase() === t);
  const cab = de("HEADER");
  const formato = String(cab?.format ?? "TEXT").toUpperCase();
  const corpo = de("BODY");
  // deno-lint-ignore no-explicit-any
  const botoes: BotaoModelo[] = (Array.isArray(de("BUTTONS")?.buttons) ? de("BUTTONS").buttons : []).map((b: any) => {
    const tipo = String(b?.type ?? "").toUpperCase();
    return {
      tipo: (tipo === "URL" || tipo === "PHONE_NUMBER" ? tipo : "QUICK_REPLY") as TipoBotao,
      texto: String(b?.text ?? ""), destino: String(b?.url ?? b?.phone_number ?? ""),
    };
  });
  return {
    cabecalho: cab && formato === "TEXT" ? String(cab.text ?? "") : "",
    midia: cab && formato !== "TEXT" ? formato : null,
    corpo: String(corpo?.text ?? ""), rodape: String(de("FOOTER")?.text ?? ""), botoes,
    exemplos: Array.isArray(corpo?.example?.body_text?.[0]) ? corpo.example.body_text[0].map(String) : [],
  };
}
