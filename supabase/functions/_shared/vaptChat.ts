// ─────────────────────────────────────────────────────────────────────────────
// vaptChat — as regras do assistente do site (o Roberto, em carbovapt.com)
//
// O chat roda no navegador de quem visita a landing page e manda um EVENTO por
// etapa da conversa (contato informado, orçamento apresentado, …). A função
// `vapt-chat-eventos` recebe e grava em `carbo_vapt_chat_*` (20261311), de onde
// o quadro do sistema lê quem parou em que ponto.
//
// ⚠️ QUEM CHAMA É O NAVEGADOR DE UM DESCONHECIDO. Não existe segredo que caiba
// numa página pública, então nada aqui confia no que chega:
//   · só os campos conhecidos passam, cada um com teto de tamanho;
//   · a ETAPA é decidida aqui, pelo tipo do evento, nunca pelo que o corpo diz;
//   · "pago" NUNCA vem do chat. O evento `pagamento_aprovado` do navegador vira
//     a etapa `pagamento_informado` (o chat disse que pagou). Quem marca pago é
//     o aviso do provedor de pagamento, no servidor;
//   · o freio de volume mora no banco (`carbo_vapt_chat_registrar`).
//
// Regras puras, sem Deno e sem rede, para o vitest alcançar
// (`src/test/vapt-chat/`).
// ─────────────────────────────────────────────────────────────────────────────

/** De onde o chat pode chamar. Exato, sem curinga: o `.com.br` redireciona para o `.com`. */
export const ORIGENS_DO_SITE = [
  "https://carbovapt.com",
  "https://www.carbovapt.com",
  "https://carbovapt.com.br",
  "https://www.carbovapt.com.br",
] as const;

/** Devolve a origem se ela é do site; senão `null`. Filtro de navegador, não autenticação. */
export function origemDoSite(origin: string | null | undefined): string | null {
  if (!origin) return null;
  return (ORIGENS_DO_SITE as readonly string[]).includes(origin) ? origin : null;
}

/** Corpo maior que isto é recusado antes de qualquer leitura de JSON. */
export const TETO_DO_CORPO = 16 * 1024;

/**
 * As etapas, na ordem em que a conversa avança. A conversa só ANDA PARA A
 * FRENTE: evento atrasado ou repetido não devolve o cartão para uma coluna
 * anterior. Etapa nova entra aqui E no CHECK de `carbo_vapt_chat_conversas`.
 */
export const ETAPAS: Record<string, number> = {
  inicio: 0,
  contato: 10,              // informou nome e WhatsApp
  sem_centro: 20,           // não há Centro Autorizado para ele
  orcamento: 30,            // viu o Centro e o preço
  duvida: 35,               // pediu o consultor com uma dúvida
  quer_agendar: 40,         // tocou em "Quero agendar"
  pagamento_escolhido: 45,  // escolheu Pix ou cartão (pagamento com o consultor)
  pagamento_aberto: 50,     // o chat mostrou o link de pagamento
  pagamento_falhou: 55,     // o link não pôde ser gerado
  pagamento_informado: 60,  // o CHAT disse que pagou (não é a confirmação do provedor)
  pago: 65,                 // o ASAAS confirmou o pagamento (só o servidor põe; nenhum evento do chat chega aqui)
  nota_fiscal: 70,          // passou os dados da nota
  resumo_pronto: 80,        // terminou a conversa; falta levar a mensagem ao WhatsApp
  ficha_iniciada: 85,       // começou a ficha de licenciamento e já deixou o WhatsApp
  confirmacao: 90,          // terminou a conversa; a confirmação sai pelo sistema
  ficha: 90,                // ficha de licenciamento preenchida
};

const ETAPA_DO_EVENTO: Record<string, string> = {
  contato_informado: "contato",
  sem_centro: "sem_centro",
  orcamento_apresentado: "orcamento",
  quer_agendar: "quer_agendar",
  pagamento_escolhido: "pagamento_escolhido",
  checkout_aberto: "pagamento_aberto",
  checkout_falhou: "pagamento_falhou",
  pagamento_aprovado: "pagamento_informado",
  nota_fiscal: "nota_fiscal",
  resumo_pronto: "resumo_pronto",
  confirmacao_whatsapp: "confirmacao",
  ficha_iniciada: "ficha_iniciada",
  ficha_licenciamento: "ficha",
  whatsapp_botao: "inicio", // não muda a etapa: só marca que abriu o WhatsApp
};

/** Os tipos de evento aceitos. Fora daqui, 400. */
export const TIPOS_DE_EVENTO = Object.keys(ETAPA_DO_EVENTO);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Texto de gente: sem caractere de controle, aparado e com teto. Vazio vira `null`. */
function texto(v: unknown, teto: number): string | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  // deno-lint-ignore no-control-regex
  const t = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  return t ? t.slice(0, teto) : null;
}
function digitos(v: unknown, teto: number): string | null {
  const t = texto(v, 64);
  if (!t) return null;
  const d = t.replace(/\D/g, "").slice(0, teto);
  return d || null;
}
function numero(v: unknown, max: number): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}
function objeto(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function lista(v: unknown, itens: number, teto: number): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    const t = texto(x, teto);
    if (t) out.push(t);
    if (out.length >= itens) break;
  }
  return out;
}
/** Tira as chaves vazias, para o `||` do banco não apagar o que já estava guardado. */
function semVazios(o: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === null || v === undefined) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0) continue;
    out[k] = v;
  }
  return out;
}

/** O cliente como o chat o descreve (`dadosCliente` do assistente). Só os campos conhecidos. */
export function limparCliente(bruto: unknown): Record<string, unknown> {
  const c = objeto(bruto) ?? {};
  const centro = objeto(c.centro);
  const nf = objeto(c.notaFiscal);
  return semVazios({
    nomeCompleto: texto(c.nomeCompleto, 120),
    nome: texto(c.nome, 60),
    whatsapp: texto(c.whatsapp, 24),
    tipoVeiculo: texto(c.tipoVeiculo, 40),
    modelo: texto(c.modelo, 80),
    ano: texto(c.ano, 4),
    categoria: texto(c.categoria, 20),
    valor: numero(c.valor, 100000),
    combustivel: texto(c.combustivel, 20),
    centro: centro
      ? semVazios({ nome: texto(centro.nome, 80), cidade: texto(centro.cidade, 80), uf: texto(centro.uf, 2) })
      : null,
    cidade: texto(c.cidade, 80),
    pagamento: texto(c.pagamento, 20),
    semana: texto(c.semana, 30),
    periodo: texto(c.periodo, 20),
    notaFiscal: nf
      ? semVazios({
          tipo: nf.tipo === "CNPJ" ? "CNPJ" : nf.tipo === "CPF" ? "CPF" : null,
          nome: texto(nf.nome, 160),
          doc: digitos(nf.doc, 14),
          email: texto(nf.email, 160),
          endereco: texto(nf.endereco, 300),
          contato: texto(nf.contato, 24),
        })
      : null,
  });
}

/** A ficha de quem quer ser licenciado (as 13 perguntas do chat). */
export function limparFicha(bruto: unknown): Record<string, unknown> {
  const f = objeto(bruto) ?? {};
  return semVazios({
    nome: texto(f.nome, 60),
    empresa: texto(f.emp, 160),
    cidade: texto(f.cid, 80),
    whatsapp: texto(f.tel, 24),
    email: texto(f.mail, 160),
    tempoDeMercado: texto(f.tempo, 40),
    instagram: texto(f.ig, 80),
    veiculosPorDia: texto(f.dia, 40),
    tiposDeVeiculo: lista(f.tipos, 8, 40),
    outrosTipos: texto(f.outros, 160),
    equipe: texto(f.equipe, 40),
    jaFazDescarbonizacao: texto(f.desc, 10),
    tecnicaAtual: texto(f.tec, 300),
    trabalhaMaisCom: texto(f.tipo, 40),
    maiorDesafio: texto(f.desafio, 300),
  });
}

export interface EventoLimpo {
  conversa: string;
  tipo: string;
  teste: boolean;
  quando: string | null;
  pagina: string | null;
  /** O que fica guardado no evento. */
  dados: Record<string, unknown>;
  /** O retrato da conversa que este evento atualiza. */
  retrato: Retrato;
}

export interface Retrato {
  tipo_conversa: "cliente" | "licenciamento" | "outro" | null;
  etapa: string;
  ordem: number;
  nome: string | null;
  telefone: string | null;
  email: string | null;
  centro: string | null;
  cidade: string | null;
  valor: number | null;
  forma_pagamento: string | null;
  duvida: string | null;
  abriu_whatsapp: boolean;
  /** Vai por cima do `dados` guardado na conversa (as chaves novas vencem). */
  dados: Record<string, unknown>;
}

type Resultado = { ok: true; evento: EventoLimpo } | { ok: false; erro: string };

/**
 * Confere e LIMPA o que o navegador mandou. Devolve só o que é conhecido; o
 * resto é descartado sem erro (o chat pode ganhar campo antes desta função).
 */
export function limparEvento(bruto: unknown): Resultado {
  const b = objeto(bruto);
  if (!b) return { ok: false, erro: "corpo inválido" };

  const conversa = typeof b.conversa === "string" ? b.conversa.trim().toLowerCase() : "";
  if (!UUID.test(conversa)) return { ok: false, erro: "conversa inválida" };

  const tipo = typeof b.tipo === "string" ? b.tipo : "";
  // `hasOwnProperty`, e não só o índice: "__proto__" e "constructor" existem em todo objeto.
  const etapa = Object.prototype.hasOwnProperty.call(ETAPA_DO_EVENTO, tipo) ? ETAPA_DO_EVENTO[tipo] : "";
  if (!etapa) return { ok: false, erro: "tipo de evento desconhecido" };

  const d = objeto(b.dados) ?? {};
  const teste = b.teste === true;

  let quando: string | null = null;
  if (typeof b.quando === "string" && b.quando.length <= 40) {
    const t = Date.parse(b.quando);
    if (Number.isFinite(t)) quando = new Date(t).toISOString();
  }
  // Só o caminho da página: a query string pode trazer identificador de anúncio.
  let pagina: string | null = null;
  if (typeof b.pagina === "string" && b.pagina.length <= 2000) {
    try {
      const u = new URL(b.pagina);
      pagina = (u.origin + u.pathname).slice(0, 200);
    } catch { /* página ilegível: fica sem */ }
  }

  const retrato: Retrato = {
    tipo_conversa: null, etapa, ordem: ETAPAS[etapa], nome: null, telefone: null, email: null,
    centro: null, cidade: null, valor: null, forma_pagamento: null, duvida: null,
    abriu_whatsapp: false, dados: {},
  };
  let dados: Record<string, unknown> = {};

  // `ficha_iniciada` é a mesma ficha, com o que já foi respondido até o WhatsApp.
  if (tipo === "ficha_licenciamento" || tipo === "ficha_iniciada") {
    const ficha = limparFicha(d);
    dados = ficha;
    retrato.tipo_conversa = "licenciamento";
    retrato.nome = (ficha.nome as string) ?? null;
    retrato.telefone = (ficha.whatsapp as string) ?? null;
    retrato.email = (ficha.email as string) ?? null;
    retrato.cidade = (ficha.cidade as string) ?? null;
    retrato.dados = { ficha };
  } else if (tipo === "whatsapp_botao") {
    // O texto é a mensagem pronta que a pessoa leva ao WhatsApp.
    dados = semVazios({ numero: digitos(d.numero, 15), texto: texto(d.texto, 2000) });
    retrato.abriu_whatsapp = true;
    retrato.dados = dados.texto ? { mensagemDoWhatsapp: dados.texto } : {};
  } else {
    // Os eventos do cliente. `resumo_pronto` e `confirmacao_whatsapp` trazem o
    // cliente dentro de `cliente`, mais o tipo (agenda ou dúvida) e as linhas.
    const embrulhado = tipo === "resumo_pronto" || tipo === "confirmacao_whatsapp";
    const cliente = limparCliente(embrulhado ? d.cliente : d);
    const linhas = embrulhado ? lista(d.linhas, 16, 300) : [];
    const ehDuvida = embrulhado && d.tipo === "duvida";
    dados = semVazios({
      ...cliente,
      forma: texto(d.forma, 20),
      link: tipo === "checkout_aberto" && typeof d.link === "string" && /^https:\/\//.test(d.link)
        ? d.link.slice(0, 300) : null,
      encerramento: embrulhado ? (ehDuvida ? "duvida" : "agenda") : null,
      linhas,
    });
    retrato.tipo_conversa = "cliente";
    retrato.nome = (cliente.nomeCompleto as string) ?? (cliente.nome as string) ?? null;
    retrato.telefone = (cliente.whatsapp as string) ?? null;
    const nf = objeto(cliente.notaFiscal);
    retrato.email = nf ? ((nf.email as string) ?? null) : null;
    const centro = objeto(cliente.centro);
    retrato.centro = centro ? ((centro.nome as string) ?? null) : null;
    retrato.cidade = (cliente.cidade as string) ?? null;
    retrato.valor = (cliente.valor as number) ?? null;
    retrato.forma_pagamento = (cliente.pagamento as string) ?? texto(d.forma, 20);
    if (ehDuvida) {
      retrato.etapa = "duvida";
      retrato.ordem = ETAPAS.duvida;
      const linha = linhas.find((l) => l.startsWith("Dúvida: "));
      retrato.duvida = linha ? linha.slice("Dúvida: ".length) : null;
    }
    retrato.dados = semVazios({ cliente, linhas });
  }

  return { ok: true, evento: { conversa, tipo, teste, quando, pagina, dados, retrato } };
}

// ── A resposta HTTP ──────────────────────────────────────────────────────────

/** O que a função precisa do mundo: gravar, e identificar de onde veio a chamada. */
export interface Dependencias {
  /** Grava o evento. Devolve `{ ok: false, motivo }` quando o freio do banco recusa. */
  registrar(evento: EventoLimpo, origem: string): Promise<{ ok: boolean; motivo?: string }>;
  /** Resumo irreversível de quem chamou (para o freio por origem). Nunca o IP em claro. */
  resumirOrigem(ip: string): Promise<string>;
  /**
   * A confirmação automática no WhatsApp (20261316) está valendo? É o que o
   * chat pergunta antes de dizer "vamos te enviar uma mensagem": só diz se o
   * modelo daquele tipo está aprovado e o envio está ligado.
   */
  confirmacao?(): Promise<{ agenda: boolean; consultor: boolean }>;
}

function cabecalhos(origem: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origem,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };
}
function json(status: number, corpo: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), {
    status, headers: { "Content-Type": "application/json", ...extra },
  });
}

/**
 * De quem veio a chamada, para o freio por origem.
 * ⚠️ `cf-connecting-ip` primeiro: é a borda que o põe, e ela não aceita o que o
 * cliente manda. O `x-forwarded-for` fica de reserva — nele a primeira entrada
 * pode ter sido escrita por quem chama, e há relato de ele chegar vazio.
 * ⚠️ Sem nenhum dos dois, TODO MUNDO cai em "desconhecido" e divide o mesmo
 * freio. Por isso os limites do banco (20261313) são de abuso, não de uso:
 * um dia de campanha inteiro num balde só tem de passar.
 */
export function ipDaChamada(req: Request): string {
  const cf = (req.headers.get("cf-connecting-ip") ?? "").trim();
  if (cf) return cf;
  const xff = req.headers.get("x-forwarded-for") ?? "";
  return xff.split(",")[0].trim() || "desconhecido";
}

/**
 * Atende uma chamada do chat. Fica aqui, e não no `index.ts`, para o vitest
 * exercitar as recusas sem subir o Deno.
 */
export async function atender(req: Request, dep: Dependencias): Promise<Response> {
  const origem = origemDoSite(req.headers.get("origin"));
  if (!origem) return json(403, { erro: "origem não permitida" }, { "Vary": "Origin" });
  const cors = cabecalhos(origem);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  // GET: o chat pergunta se a mensagem automática no WhatsApp está valendo. Na dúvida, não está.
  if (req.method === "GET" && dep.confirmacao) {
    try {
      const c = await dep.confirmacao();
      return json(200, { confirmacao: { agenda: c.agenda === true, consultor: c.consultor === true } }, cors);
    } catch (e) {
      console.warn("[vapt-chat-eventos] não consegui ler a confirmação:", (e as Error)?.message ?? e);
      return json(200, { confirmacao: { agenda: false, consultor: false } }, cors);
    }
  }
  if (req.method !== "POST") return json(405, { erro: "método não permitido" }, cors);

  const declarado = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declarado) && declarado > TETO_DO_CORPO) {
    return json(413, { erro: "corpo grande demais" }, cors);
  }
  let corpo: string;
  try {
    corpo = await req.text();
  } catch {
    return json(400, { erro: "corpo ilegível" }, cors);
  }
  // O `content-length` é de quem chama: confere o tamanho de verdade.
  if (new TextEncoder().encode(corpo).length > TETO_DO_CORPO) {
    return json(413, { erro: "corpo grande demais" }, cors);
  }
  let bruto: unknown;
  try {
    bruto = JSON.parse(corpo);
  } catch {
    return json(400, { erro: "JSON inválido" }, cors);
  }

  const limpo = limparEvento(bruto);
  if (!limpo.ok) return json(400, { erro: limpo.erro }, cors);

  let resultado: { ok: boolean; motivo?: string };
  try {
    resultado = await dep.registrar(limpo.evento, await dep.resumirOrigem(ipDaChamada(req)));
  } catch (e) {
    // Sem dado de cliente no log: só o tipo do evento e a mensagem do erro.
    console.error(`[vapt-chat-eventos] falha ao gravar ${limpo.evento.tipo}:`, (e as Error)?.message ?? e);
    return json(500, { erro: "não foi possível registrar" }, cors);
  }
  if (!resultado.ok) return json(429, { erro: "muitas chamadas", motivo: resultado.motivo ?? null }, cors);
  return json(200, { ok: true }, cors);
}
