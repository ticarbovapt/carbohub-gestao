// ─────────────────────────────────────────────────────────────────────────────
// A PORTA das integrações por OAuth / chave de API — num lugar só.
//
// ⚠️ POR QUE ESTE ARQUIVO EXISTE (auditoria de 30/11/2026)
//
// O login é UM para o ecossistema: lojista, frentista, microdistribuidor e
// licenciado são `authenticated` como qualquer funcionário, e a chave anon vai
// dentro de todo bundle. `verify_jwt` sozinho não protege nada. E as funções
// `*-auth` tinham três furos da mesma família:
//
//   1. INÍCIO sem dono: qualquer um gerava o link de autorização (ou nem
//      precisava: o callback aceitava qualquer `code`).
//   2. CALLBACK sem `state` conferido: quem autorizasse o app com a conta DELE
//      (loja Nuvemshop, loja Shopee, Seller Amazon, conta do Melhor Envio, conta
//      Bling) substituía a integração da EMPRESA pela dele — pedido falso
//      entrando, NF emitida na conta alheia, etiqueta e rastreio mentindo.
//   3. STATUS público que APAGAVA o token quando a verificação falhava.
//
// O desenho é o do `ml-auth` (que já tinha o state validado), generalizado:
//
//   início   → exige JWT de gente logada + a flag do app (`carbo_tem_app`),
//              grava um `state` aleatório em `carbo_oauth_states` (15 min, uso
//              único, amarrado a QUEM iniciou e ao PROVEDOR) e devolve a URL.
//   retorno  → só aceita um `state` que NÓS gravamos, do mesmo provedor, ainda
//              válido e não usado. Consumir é UM `update ... where usado_em is
//              null` — duas abas com o mesmo state não passam as duas.
//
// ⚠️ O `state` é ALEATÓRIO e mora no banco, não é assinado. Assinar com a
// service role funcionaria, mas não dá uso único — e a Shopee nem devolve
// `state` (ver `consumirPendente`), o que obriga a guardar o início de qualquer
// jeito. Um mecanismo só.
// ─────────────────────────────────────────────────────────────────────────────

/** Provedores que usam esta porta. Valor gravado em `carbo_oauth_states.provedor`. */
export type ProvedorOAuth =
  | "bling" | "bling2" | "nuvemshop" | "shopee" | "melhorenvio" | "amazon";

/** Quanto tempo o link de autorização vale. Login no Bling/Amazon + 2FA leva minutos. */
export const VALIDADE_STATE_MIN = 15;

// deno-lint-ignore no-explicit-any
type Db = { from(tabela: string): any };

export type Portao =
  | { ok: true; userId: string }
  | { ok: false; status: number; erro: string };

/**
 * Quem chama é gente logada E tem uma das flags (ou é admin)?
 *
 * Lê o usuário pelo Auth (`/auth/v1/user`) e pergunta ao BANCO
 * (`carbo_tem_app`, com o JWT da pessoa) — a mesma régua das telas e da RLS.
 * Feito com `fetch` cru de propósito: as funções importam supabase-js de
 * lugares diferentes (esm.sh, npm:), e o tipo nominal não casaria.
 *
 * ⚠️ FECHA em qualquer dúvida: RPC que erra, resposta que não é `true`, chave
 * anon ausente. Porta que abre por falha de rede é porta destrancada.
 */
export async function exigirApp(req: Request, flags: string[]): Promise<Portao> {
  const auth = req.headers.get("authorization") ?? req.headers.get("Authorization") ?? "";
  if (!auth.toLowerCase().startsWith("bearer ") || auth.length < 20) {
    return { ok: false, status: 401, erro: "Entre no sistema para conectar esta integração (sessão ausente)." };
  }
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anon) {
    // Problema NOSSO de configuração: 500 explícito, nunca 401 disfarçado.
    return { ok: false, status: 500, erro: "SUPABASE_URL/SUPABASE_ANON_KEY ausentes no servidor." };
  }

  let userId: string | null = null;
  try {
    const r = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: anon } });
    if (r.ok) userId = ((await r.json()) as { id?: string })?.id ?? null;
  } catch { /* cai no 401 abaixo */ }
  if (!userId) return { ok: false, status: 401, erro: "Sessão inválida ou vencida. Entre de novo." };

  let pode = false;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/carbo_tem_app`, {
      method: "POST",
      headers: { Authorization: auth, apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({ p_flags: flags }),
    });
    pode = r.ok && (await r.json()) === true;
  } catch { pode = false; }
  if (!pode) {
    return {
      ok: false, status: 403,
      erro: `Só quem tem o app (${flags.join(" ou ")}) pode conectar ou alterar esta integração.`,
    };
  }
  return { ok: true, userId };
}

/** Grava um `state` novo para `provedor`, amarrado a quem iniciou. */
export async function criarState(
  db: Db, provedor: ProvedorOAuth, userId: string | null, dados: Record<string, unknown> = {},
): Promise<string> {
  // Faxina oportunista: a tabela é minúscula, e isto evita um cron só para ela.
  try {
    await db.from("carbo_oauth_states").delete()
      .lt("expira_em", new Date(Date.now() - 7 * 86_400_000).toISOString());
  } catch { /* faxina nunca impede o início */ }

  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const state = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const { error } = await db.from("carbo_oauth_states").insert({
    state,
    provedor,
    user_id: userId,
    dados,
    expira_em: new Date(Date.now() + VALIDADE_STATE_MIN * 60_000).toISOString(),
  });
  if (error) throw new Error(`não gravou o state da autorização: ${error.message}`);
  return state;
}

export type StateConsumido =
  | { ok: true; userId: string | null; dados: Record<string, unknown> }
  | { ok: false; motivo: string };

/**
 * Consome o `state` recebido: tem de ser NOSSO, do provedor certo, válido e não
 * usado. Com `userId`, tem de ter sido iniciado pela MESMA pessoa (o Bling volta
 * para uma tela nossa, logada — dá para conferir; os callbacks que caem direto
 * na função não têm sessão e passam `null`).
 *
 * ⚠️ Consumir é UM update condicional: o `state` só serve a UMA troca de code.
 */
export async function consumirState(
  db: Db, provedor: ProvedorOAuth, state: string | null | undefined, userId: string | null = null,
): Promise<StateConsumido> {
  if (!state || typeof state !== "string" || state.length > 200) {
    return { ok: false, motivo: "A autorização voltou sem state. Comece de novo pela tela do sistema." };
  }
  const { data: linha, error: eLer } = await db.from("carbo_oauth_states")
    .select("state, provedor, user_id, dados, expira_em, usado_em")
    .eq("state", state).maybeSingle();
  if (eLer) return { ok: false, motivo: `Não consegui conferir a autorização: ${eLer.message}` };
  if (!linha || linha.provedor !== provedor) {
    return { ok: false, motivo: "Esta autorização não foi iniciada pelo sistema. Comece pela tela do sistema." };
  }
  if (linha.usado_em) return { ok: false, motivo: "Este link de autorização já foi usado. Gere um novo." };
  if (new Date(linha.expira_em as string).getTime() < Date.now()) {
    return { ok: false, motivo: `O link valia ${VALIDADE_STATE_MIN} minutos e venceu. Gere um novo.` };
  }
  if (userId && linha.user_id && linha.user_id !== userId) {
    return { ok: false, motivo: "A autorização foi iniciada por outra pessoa. Quem conecta tem de ser quem iniciou." };
  }

  const { data: queimado, error: eQueimar } = await db.from("carbo_oauth_states")
    .update({ usado_em: new Date().toISOString() })
    .eq("state", state).is("usado_em", null)
    .select("state");
  if (eQueimar || !Array.isArray(queimado) || queimado.length !== 1) {
    return { ok: false, motivo: "Este link de autorização já foi usado. Gere um novo." };
  }
  return { ok: true, userId: (linha.user_id as string) ?? null, dados: (linha.dados ?? {}) as Record<string, unknown> };
}

/**
 * Para provedor que NÃO devolve `state` no retorno (Shopee; e a Nuvemshop, se
 * algum dia não devolver): consome o início MAIS RECENTE ainda válido daquele
 * provedor. Sem início pendente, o retorno é recusado.
 *
 * ⚠️ É mais fraco que o `state` de verdade — durante os 15 min depois de um
 * início legítimo, um retorno alheio poderia ocupar a vaga. Por isso quem usa
 * isto confere TAMBÉM a loja (ver `lojaPodeTrocar`).
 */
export async function consumirPendente(db: Db, provedor: ProvedorOAuth): Promise<StateConsumido> {
  const { data: linha, error } = await db.from("carbo_oauth_states")
    .select("state")
    .eq("provedor", provedor).is("usado_em", null)
    .gt("expira_em", new Date().toISOString())
    .order("criado_em", { ascending: false }).limit(1).maybeSingle();
  if (error) return { ok: false, motivo: `Não consegui conferir a autorização: ${error.message}` };
  if (!linha) {
    return {
      ok: false,
      motivo: `Nenhuma conexão foi iniciada pelo sistema nos últimos ${VALIDADE_STATE_MIN} minutos. Comece pela tela do sistema.`,
    };
  }
  return consumirState(db, provedor, linha.state as string, null);
}

/**
 * A loja que voltou do OAuth pode ocupar a integração?
 *
 *  · `esperada` (secret, ex. NUVEMSHOP_STORE_ID) definida ⇒ tem de ser ela.
 *  · já há loja gravada e é OUTRA ⇒ só se o início pediu `trocar_loja`.
 *
 * Devolve null quando pode, ou o motivo da recusa.
 */
export function lojaPodeTrocar(
  nova: string, atual: string | null | undefined, esperada: string | null | undefined,
  dados: Record<string, unknown>,
): string | null {
  const esp = (esperada ?? "").trim();
  if (esp && esp !== nova) {
    return `A loja autorizada (${nova}) não é a loja da empresa (${esp}). Nada foi alterado.`;
  }
  if (atual && atual !== nova && dados.trocar_loja !== true) {
    return `A integração está ligada à loja ${atual}, e a autorização veio da loja ${nova}. `
      + `Para trocar de loja de propósito, inicie de novo pedindo a troca (trocar_loja). Nada foi alterado.`;
  }
  return null;
}

/** Escapa texto para dentro de HTML. Todo valor que veio da URL passa por aqui. */
export function escaparHtml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/**
 * CORS das chamadas de NAVEGADOR que mudam estado: só `*.carbohub.com.br` (a
 * fronteira do SSO) e localhost de desenvolvimento. Origem desconhecida recebe
 * a do Hub, e o navegador dela recusa.
 */
export function corsCarbohub(req: Request): Record<string, string> {
  const origem = req.headers.get("origin") ?? "";
  let ok = false;
  try {
    const u = new URL(origem);
    ok = (u.protocol === "https:" && (u.hostname === "carbohub.com.br" || u.hostname.endsWith(".carbohub.com.br")))
      || (u.protocol === "http:" && u.hostname === "localhost");
  } catch { ok = false; }
  return {
    "Access-Control-Allow-Origin": ok ? origem : "https://carbohub.com.br",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
}
