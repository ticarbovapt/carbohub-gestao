// ─────────────────────────────────────────────────────────────────────────────
// zeChat — as regras do que o Zé (o assistente do CarboZé) manda ao sistema
//
// O Zé roda no navegador de quem visita a página (repo `landing-grupocarbo`).
// Hoje só um caminho chega aqui: "Quero ser parceiro", que vira card no Carbo
// Sales (/assistente/parceiros, 20261322). Caminho novo entra em `limparEnvio`,
// no CHECK de `carbo_assistente_envios` e com a função de destino dele.
//
// ⚠️ QUEM CHAMA É O NAVEGADOR DE UM DESCONHECIDO. Não existe segredo que caiba
// numa página pública: só passam os campos conhecidos, cada um com teto, e o
// freio de volume mora no banco (`carbo_assistente_parceiro`).
//
// Regras puras, sem Deno e sem rede, para o vitest alcançar (`src/test/ze-chat/`).
// ─────────────────────────────────────────────────────────────────────────────
import { ipDaChamada } from "./vaptChat.ts";

/** Os endereços do Zé. As duas grafias, porque o domínio ainda não foi apontado. */
export const ORIGENS_DO_ZE = [
  "https://assistente.grupocarbo.com.br",
  "https://asistente.grupocarbo.com.br",
] as const;

/**
 * Os endereços que a Vercel dá ao projeto (`landing-grupocarbo.vercel.app`, o da
 * branch e o de cada deploy). Servem para testar antes do domínio.
 */
const VERCEL_DO_ZE = /^https:\/\/landing-grupocarbo(-[a-z0-9-]{1,80})?\.vercel\.app$/;

/** Devolve a origem se ela é do Zé; senão `null`. Filtro de navegador, não autenticação. */
export function origemDoZe(origin: string | null | undefined): string | null {
  if (!origin) return null;
  return (ORIGENS_DO_ZE as readonly string[]).includes(origin) || VERCEL_DO_ZE.test(origin) ? origin : null;
}

/** Corpo maior que isto é recusado. */
export const TETO_DO_CORPO = 4 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UFS = new Set(["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR",
  "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"]);

/** O perfil que a pessoa escolheu, e o SEGMENTO do card. Só o PDV é certo; o resto o vendedor define. */
export const PERFIS: Record<string, { rotulo: string; segmento: string }> = {
  est: { rotulo: "Tenho estabelecimento comercial", segmento: "pdv_carboze" },
  cart: { rotulo: "Tenho carteira de clientes", segmento: "a_definir" },
  ini: { rotulo: "Estou iniciando na revenda", segmento: "a_definir" },
};

/** Texto de gente: sem caractere de controle, numa linha só, com teto. Vazio vira `null`. */
function texto(v: unknown, teto: number): string | null {
  if (typeof v !== "string") return null;
  // deno-lint-ignore no-control-regex
  const t = v.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, teto) : null;
}

/** "Natal/RN", "natal - rn" e "Natal RN" → cidade e UF. Sem UF reconhecida, fica tudo na cidade. */
export function separarCidade(bruto: string): { cidade: string; uf: string | null } {
  const m = bruto.match(/^(.+?)[\s,/\-–]+([A-Za-z]{2})\.?$/);
  const uf = m ? m[2].toUpperCase() : "";
  // Sem separador, "Santo Se" ou "Belo Ma" poderiam virar UF: só vale com / , - ou em maiúsculas.
  if (m && UFS.has(uf) && (/[,/\-–]\s*[A-Za-z]{2}\.?$/.test(bruto) || m[2] === uf || m[2] === m[2].toLowerCase())) {
    return { cidade: m[1].trim(), uf };
  }
  return { cidade: bruto, uf: null };
}

/** Só os dígitos, com DDD. Tira o 55 da frente. Fora de 10 ou 11 dígitos, `null`. */
export function telefoneDoBrasil(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 40) return null;
  let d = v.replace(/\D/g, "");
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return null;
  return d.length === 11
    ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    : `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
}

export interface EnvioParceiro {
  conversa: string;
  nome: string;
  cidade: string;
  uf: string | null;
  telefone: string;
  perfil: string;
  segmento: string;
  pagina: string | null;
  dados: Record<string, unknown>;
}
type Resultado = { ok: true; envio: EnvioParceiro } | { ok: false; erro: string };

/** Confere e LIMPA o que o navegador mandou. O que não é conhecido é descartado. */
export function limparEnvio(bruto: unknown): Resultado {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return { ok: false, erro: "corpo inválido" };
  const b = bruto as Record<string, unknown>;

  if (b.caminho !== "parceiro") return { ok: false, erro: "caminho desconhecido" };
  const conversa = typeof b.conversa === "string" ? b.conversa.trim().toLowerCase() : "";
  if (!UUID.test(conversa)) return { ok: false, erro: "conversa inválida" };
  const nome = texto(b.nome, 120);
  if (!nome) return { ok: false, erro: "nome vazio" };
  const local = texto(b.cidade, 80);
  if (!local) return { ok: false, erro: "cidade vazia" };
  const telefone = telefoneDoBrasil(b.whatsapp);
  if (!telefone) return { ok: false, erro: "whatsapp inválido" };
  const chave = typeof b.perfil === "string" ? b.perfil : "";
  if (!Object.prototype.hasOwnProperty.call(PERFIS, chave)) return { ok: false, erro: "perfil desconhecido" };
  const perfil = PERFIS[chave];

  // Só o caminho da página: a query string pode trazer identificador de anúncio.
  let pagina: string | null = null;
  if (typeof b.pagina === "string" && b.pagina.length <= 2000) {
    try {
      const u = new URL(b.pagina);
      pagina = (u.origin + u.pathname).slice(0, 200);
    } catch { /* página ilegível: fica sem */ }
  }

  return {
    ok: true,
    envio: {
      conversa, nome, telefone, pagina, ...separarCidade(local),
      perfil: perfil.rotulo, segmento: perfil.segmento,
      dados: { nome, cidade: local, whatsapp: telefone, perfil: perfil.rotulo },
    },
  };
}

export interface Dependencias {
  /** Grava. Devolve `{ ok: false, motivo }` quando o freio do banco recusa. */
  registrar(envio: EnvioParceiro, origem: string): Promise<{ ok: boolean; motivo?: string }>;
  /** Resumo irreversível de quem chamou (para o freio). Nunca o IP em claro. */
  resumirOrigem(ip: string): Promise<string>;
}

function json(status: number, corpo: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), {
    status, headers: { "Content-Type": "application/json", "Vary": "Origin", "Cache-Control": "no-store", ...extra },
  });
}

/** Atende uma chamada do Zé. Só responde 200 com o contato GRAVADO: é o que o chat usa para dizer "recebemos". */
export async function atender(req: Request, dep: Dependencias): Promise<Response> {
  const origem = origemDoZe(req.headers.get("origin"));
  if (!origem) return json(403, { erro: "origem não permitida" });
  const cors = {
    "Access-Control-Allow-Origin": origem,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "86400",
  };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "Vary": "Origin" } });
  if (req.method !== "POST") return json(405, { erro: "método não permitido" }, cors);
  if (Number(req.headers.get("content-length") ?? "0") > TETO_DO_CORPO) {
    return json(413, { erro: "corpo grande demais" }, cors);
  }

  let bruto: unknown;
  try {
    const corpo = await req.text();
    // O `content-length` é de quem chama: confere o tamanho de verdade.
    if (new TextEncoder().encode(corpo).length > TETO_DO_CORPO) return json(413, { erro: "corpo grande demais" }, cors);
    bruto = JSON.parse(corpo);
  } catch {
    return json(400, { erro: "JSON inválido" }, cors);
  }

  const limpo = limparEnvio(bruto);
  if (!limpo.ok) return json(400, { erro: limpo.erro }, cors);

  try {
    const r = await dep.registrar(limpo.envio, await dep.resumirOrigem(ipDaChamada(req)));
    if (!r.ok) {
      return r.motivo === "invalido"
        ? json(400, { erro: "dados inválidos" }, cors)
        : json(429, { erro: "muitas chamadas", motivo: r.motivo ?? null }, cors);
    }
    return json(200, { ok: true }, cors);
  } catch (e) {
    // Sem dado de cliente no log: só a mensagem do erro.
    console.error("[ze-chat-lead] falha ao gravar:", (e as Error)?.message ?? e);
    return json(500, { erro: "não foi possível registrar" }, cors);
  }
}
