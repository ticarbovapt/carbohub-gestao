// ─────────────────────────────────────────────────────────────────────────────
// zeChat — as regras do que o Zé (o assistente do CarboZé) manda ao sistema
//
// O Zé roda no navegador de quem visita a página (repo `landing-grupocarbo`). Os
// caminhos que chegam aqui:
//   parceiro   "Quero ser parceiro"       → card no Carbo Sales (20261328)
//   litragem   compra de 500 mL ou 1 L    → card no Carbo Sales (20261328)
//   sac        dúvida, FDS, pedido, troca, suporte a parceiro → Atendimento (20261329)
// Depois de gravar, o número do SAC manda a primeira mensagem no WhatsApp
// (`zeMensagem.ts`). Caminho novo entra em `limparEnvio`, no CHECK de
// `carbo_assistente_envios` e com a função de destino dele.
//
// ⚠️ QUEM CHAMA É O NAVEGADOR DE UM DESCONHECIDO. Não existe segredo que caiba
// numa página pública: só passam os campos conhecidos, cada um com teto, e o
// freio de volume mora no banco.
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
  const t = v.replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim();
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

/** O que se quer comprar por fora do site. */
export const VERSOES: Record<string, string> = { "500": "500 mL", "1l": "1 L" };

/** Os assuntos do SAC: o texto que vai na mensagem e no recado. Lista fechada (CHECK da 20261329). */
export const ASSUNTOS: Record<string, string> = {
  duvida: "Dúvida sobre o CarboZé",
  fds: "Ficha com Dados de Segurança (FDS)",
  pedido: "Onde está meu pedido",
  produto: "Problema com o produto",
  troca: "Troca ou devolução",
  outro: "Atendimento do CarboZé",
  carga_onde: "Parceiro: onde está minha carga",
  carga_quando: "Parceiro: quando minha carga chega",
  parceiro_produto: "Parceiro: problema com o produto",
};

/** CPF com os dígitos certos, formatado. Errado ou ausente, `null`: não impede o atendimento. */
export function cpfValido(v: unknown): string | null {
  const c = typeof v === "string" && v.length <= 40 ? v.replace(/\D/g, "") : "";
  if (!/^\d{11}$/.test(c) || /^(\d)\1+$/.test(c)) return null;
  const digito = (k: number) => {
    let t = 0;
    for (let i = 0; i < k; i++) t += Number(c[i]) * (k + 1 - i);
    return (t * 10) % 11 % 10;
  };
  return digito(9) === Number(c[9]) && digito(10) === Number(c[10])
    ? c.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : null;
}

export interface EnvioComercial {
  caminho: "parceiro" | "litragem";
  conversa: string;
  nome: string;
  cidade: string;
  uf: string | null;
  telefone: string;
  /** "Quer ser parceiro", "Quer comprar o CarboZé de 1 L": abre a anotação do card. */
  interesse: string;
  perfil: string | null;
  segmento: string;
  pagina: string | null;
  dados: Record<string, unknown>;
}
export interface EnvioSac {
  caminho: "sac";
  conversa: string;
  assunto: string;
  nome: string;
  telefone: string;
  pagina: string | null;
  dados: Record<string, unknown>;
}
export type Envio = EnvioComercial | EnvioSac;
type Resultado = { ok: true; envio: Envio } | { ok: false; erro: string };

/** Confere e LIMPA o que o navegador mandou. O que não é conhecido é descartado. */
export function limparEnvio(bruto: unknown): Resultado {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return { ok: false, erro: "corpo inválido" };
  const b = bruto as Record<string, unknown>;

  const caminho = b.caminho;
  if (caminho !== "parceiro" && caminho !== "litragem" && caminho !== "sac") return { ok: false, erro: "caminho desconhecido" };
  const conversa = typeof b.conversa === "string" ? b.conversa.trim().toLowerCase() : "";
  if (!UUID.test(conversa)) return { ok: false, erro: "conversa inválida" };
  const nome = texto(b.nome, 120);
  if (!nome) return { ok: false, erro: "nome vazio" };
  const telefone = telefoneDoBrasil(b.whatsapp);
  if (!telefone) return { ok: false, erro: "whatsapp inválido" };

  // Só o caminho da página: a query string pode trazer identificador de anúncio.
  let pagina: string | null = null;
  if (typeof b.pagina === "string" && b.pagina.length <= 2000) {
    try {
      const u = new URL(b.pagina);
      pagina = (u.origin + u.pathname).slice(0, 200);
    } catch { /* página ilegível: fica sem */ }
  }

  const daLista = (lista: Record<string, unknown>, v: unknown) =>
    typeof v === "string" && Object.prototype.hasOwnProperty.call(lista, v) ? v : null;

  if (caminho === "sac") {
    const assunto = daLista(ASSUNTOS, b.assunto);
    if (!assunto) return { ok: false, erro: "assunto desconhecido" };
    const dados: Record<string, unknown> = {
      nome, whatsapp: telefone, assunto: ASSUNTOS[assunto],
      mensagem: texto(b.mensagem, 1500), cpf: cpfValido(b.cpf), pedido: texto(b.pedido, 80), empresa: texto(b.empresa, 120),
    };
    for (const k of Object.keys(dados)) if (dados[k] === null) delete dados[k];
    return { ok: true, envio: { caminho, conversa, assunto, nome, telefone, pagina, dados } };
  }

  const local = texto(b.cidade, 80);
  if (!local) return { ok: false, erro: "cidade vazia" };
  const base = { conversa, nome, telefone, pagina, ...separarCidade(local) };
  if (caminho === "litragem") {
    const versao = daLista(VERSOES, b.versao);
    if (!versao) return { ok: false, erro: "versão desconhecida" };
    const interesse = `Quer comprar o CarboZé de ${VERSOES[versao]}`;
    return {
      ok: true,
      envio: {
        caminho, ...base, interesse, perfil: null, segmento: "a_definir",
        dados: { nome, cidade: local, whatsapp: telefone, versao: VERSOES[versao], assunto: `Compra do CarboZé de ${VERSOES[versao]}` },
      },
    };
  }
  const chave = daLista(PERFIS, b.perfil);
  if (!chave) return { ok: false, erro: "perfil desconhecido" };
  const perfil = PERFIS[chave];
  return {
    ok: true,
    envio: {
      caminho, ...base, interesse: "Quer ser parceiro", perfil: perfil.rotulo, segmento: perfil.segmento,
      dados: { nome, cidade: local, whatsapp: telefone, perfil: perfil.rotulo, assunto: "Quero ser parceiro" },
    },
  };
}

/** O que o Zé diz no fim: a mensagem do SAC saiu, já tinha saído, ou a pessoa precisa do botão do WhatsApp. */
export type Mensagem = "enviada" | "ja_enviada" | "nao_enviada";

export interface Dependencias {
  /** Grava. Devolve `{ ok: false, motivo }` quando o freio do banco recusa. */
  registrar(envio: Envio, origem: string): Promise<{ ok: boolean; motivo?: string }>;
  /** Manda a primeira mensagem no WhatsApp. Nunca deve derrubar a resposta: o contato já está gravado. */
  mensagem(envio: Envio): Promise<Mensagem>;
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
    let mensagem: Mensagem = "nao_enviada";
    try {
      mensagem = await dep.mensagem(limpo.envio);
    } catch (e) {
      console.error("[ze-chat-lead] falha ao mandar a mensagem:", (e as Error)?.message ?? e);
    }
    return json(200, { ok: true, mensagem }, cors);
  } catch (e) {
    // Sem dado de cliente no log: só a mensagem do erro.
    console.error("[ze-chat-lead] falha ao gravar:", (e as Error)?.message ?? e);
    return json(500, { erro: "não foi possível registrar" }, cors);
  }
}
