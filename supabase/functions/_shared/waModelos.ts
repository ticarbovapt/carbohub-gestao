// Modelo (template) pertence à CONTA (WABA) — e só sai por número dela.
//
// Desde 29/11/2026 há duas contas: CarboZé (1777955220017913, três números) e
// Carboflix (865968932866347, o "Grupo Carbo"). Mandar um modelo pela conta
// errada a Meta recusa com "template não encontrado" — e na fila isso viraria
// `falhou` para sempre. Quem responde "pode?" é o BANCO
// (`carbo_wa_modelo_cabe`, migração 20261207); aqui moram a chamada com cache
// e a leitura do catálogo da Meta (pura, testada).

// deno-lint-ignore no-explicit-any
type Cliente = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: any }> };

/** Nulo = pode sair por este número. Texto = por que não.
 *  ⚠️ Função ausente (front antes do SQL) NÃO trava o envio: é o comportamento
 *  de antes da conta existir. Qualquer outro erro também não, mas é logado. */
export async function modeloCabe(sb: Cliente, numeroId: string, nome: string): Promise<string | null> {
  const { data, error } = await sb.rpc("carbo_wa_modelo_cabe", { p_numero_id: numeroId, p_nome: nome });
  if (error) {
    if (error.code !== "PGRST202" && error.code !== "42883") {
      console.error("[waModelos] não consegui conferir o modelo", numeroId, nome, error.message);
    }
    return null;
  }
  return (data as string | null) ?? null;
}

/** A mesma pergunta para muitas linhas da fila: uma chamada por par. */
export function cacheDeModelos(sb: Cliente) {
  const vistos = new Map<string, Promise<string | null>>();
  return (numeroId: string, nome: string) => {
    const k = `${numeroId}|${nome}`;
    if (!vistos.has(k)) vistos.set(k, modeloCabe(sb, numeroId, nome));
    return vistos.get(k)!;
  };
}

export interface ModeloDaMeta {
  nome: string; idioma: string; categoria: string | null; status: string | null;
  id: string | null; texto: string | null; tem_variaveis: boolean;
  // deno-lint-ignore no-explicit-any
  componentes: any[];
}

/** Um item de `/{waba}/message_templates` → a linha do catálogo. */
// deno-lint-ignore no-explicit-any
export function modeloDaMeta(m: any): ModeloDaMeta | null {
  const nome = String(m?.name ?? "").trim();
  if (!nome) return null;
  // deno-lint-ignore no-explicit-any
  const comps: any[] = Array.isArray(m?.components) ? m.components : [];
  const corpo = comps.find((c) => String(c?.type ?? "").toUpperCase() === "BODY");
  // Variável = `{{1}}` ou `{{nome}}` em qualquer texto, ou botão de URL dinâmica.
  const textos = comps.map((c) => String(c?.text ?? "")).join("\n")
    + comps.flatMap((c) => (Array.isArray(c?.buttons) ? c.buttons : []).map((b: any) => String(b?.url ?? ""))).join("\n");
  return {
    nome,
    idioma: String(m?.language ?? "pt_BR"),
    categoria: m?.category ? String(m.category) : null,
    status: m?.status ? String(m.status).toUpperCase() : null,
    id: m?.id ? String(m.id) : null,
    texto: corpo?.text ? String(corpo.text) : null,
    tem_variaveis: /\{\{\s*[\w.]+\s*\}\}/.test(textos),
    componentes: comps,
  };
}

/** O erro de permissão do token na conta tem cara própria, e um remédio só. */
export function ehFaltaDePermissao(codigo: unknown, mensagem: unknown): boolean {
  const c = Number(codigo);
  const msg = String(mensagem ?? "").toLowerCase();
  // ⚠️ `0` + "Authorization Error" é o que a Meta devolve ao ENVIAR por número
  // de uma conta que o token não alcança (medido no Grupo Carbo, 30/11/2026).
  return c === 200 || c === 10 || c === 0 || msg.includes("does not have permission")
    || msg.includes("authorization error") || msg.includes("authentication error")
    || (c === 100 && msg.includes("does not exist"));
}

export const COMO_DAR_A_CONTA =
  "O token do sistema não alcança esta conta (WABA). No portfólio Carbozé: Configurações do negócio → Usuários do sistema → (o usuário do token) → Adicionar ativos → Contas do WhatsApp → marque a conta e dê controle total. Não é preciso gerar token novo.";

/**
 * O `detalhe` que a TELA mostra quando a Meta recusa um envio. Falta de
 * permissão vem com o que fazer — "Authorization Error" sozinho manda procurar
 * defeito na nossa tela, e a correção é no Gerenciador de Negócios.
 */
// deno-lint-ignore no-explicit-any
export function detalheDoEnvio(base: string, json: any): string {
  const e = json?.error;
  return ehFaltaDePermissao(e?.code, e?.message)
    ? `A Meta recusou o envio por este número (${base}). ${COMO_DAR_A_CONTA}`
    : base;
}
