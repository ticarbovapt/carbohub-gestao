// ─────────────────────────────────────────────────────────────────────────────
// Portaria de função chamada pelo NAVEGADOR — quem é a pessoa, e se ela pode.
//
// ⚠️ POR QUE ESTE ARQUIVO EXISTE
//
// O login é UM para o ecossistema: lojista, frentista, microdistribuidor e
// licenciado são `authenticated` como qualquer funcionário. E a anon key vai
// dentro do bundle de todo app — então `verify_jwt` sozinho não protege nada
// (a anon key É um JWT válido). A porta de verdade é:
//
//   1. `auth.getUser(jwt)` — existe uma PESSOA (a anon key não tem `sub`);
//   2. `ehTimeInterno` — ela é do time (fecha quando o banco não responde);
//   3. opcional: `carbo_tem_app(flags)` — ela tem o APP dono da operação
//      (admin passa). Chamado com o cliente DO USUÁRIO: a função lê
//      `auth.uid()`, e com service role ela responderia "não" para todo mundo.
//
// Cada passo FECHA: segredo/variável ausente no servidor é 500 com mensagem
// explícita (problema nosso), sessão ausente ou inválida é 401, logado sem
// permissão é 403. Nunca devolve "pode" por falha de leitura.
//
// O chamador monta a resposta (cada função tem o seu CORS e o seu formato de
// corpo); daqui sai só o veredito.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { ehTimeInterno } from "./interfacesInternas.ts";

export type Portaria =
  | {
      ok: true;
      userId: string;
      email: string | null;
      jwt: string;
      /** Cliente com o JWT da pessoa (RLS valendo). */
      comoUsuario: SupabaseClient;
    }
  | { ok: false; status: 401 | 403 | 500; mensagem: string };

export interface OpcoesPortaria {
  /** Flags de app aceitas (qualquer uma; admin passa). Ausente = só time interno. */
  apps?: string[];
  /** Texto do 403 quando falta o app. */
  semApp?: string;
}

export type Usuario =
  | {
      ok: true;
      userId: string;
      email: string | null;
      jwt: string;
      /** Cliente com o JWT da pessoa (RLS valendo). */
      comoUsuario: SupabaseClient;
      /** Cliente service role — só para conferências da portaria. */
      admin: SupabaseClient;
    }
  | { ok: false; status: 401 | 500; mensagem: string };

/** Só o passo 1: existe uma PESSOA logada (a anon key não passa). */
export async function exigirUsuario(req: Request): Promise<Usuario> {
  const URL_SB = Deno.env.get("SUPABASE_URL") ?? "";
  const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!URL_SB || !ANON || !SERVICE) {
    return { ok: false, status: 500, mensagem: "Servidor sem SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY." };
  }

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return { ok: false, status: 401, mensagem: "Faça login." };
  const jwt = auth.slice(7).trim();
  if (!jwt) return { ok: false, status: 401, mensagem: "Faça login." };

  const comoUsuario = createClient(URL_SB, ANON, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false },
  });
  // Token EXPLÍCITO: na edge function não há sessão local. A anon key cai aqui
  // (não é usuário) e volta erro.
  const { data: u, error: eU } = await comoUsuario.auth.getUser(jwt);
  if (eU || !u?.user) return { ok: false, status: 401, mensagem: "Sessão inválida. Entre de novo." };

  const admin = createClient(URL_SB, SERVICE, { auth: { persistSession: false } });
  return { ok: true, userId: u.user.id, email: u.user.email ?? null, jwt, comoUsuario, admin };
}

/** A pessoa é do time interno? (fecha em falha de leitura) */
export async function usuarioEhInterno(admin: SupabaseClient, userId: string): Promise<boolean | "erro"> {
  const { data: perfil, error: eP } = await admin
    .from("profiles").select("allowed_interfaces, status").eq("id", userId).maybeSingle();
  if (eP) return "erro";
  const status = String((perfil as { status?: unknown } | null)?.status ?? "");
  if (status === "deleted" || status === "rejected") return false;
  // deno-lint-ignore no-explicit-any
  return await ehTimeInterno(admin as any, (perfil as any)?.allowed_interfaces);
}

export async function exigirTimeInterno(req: Request, op: OpcoesPortaria = {}): Promise<Portaria> {
  const u = await exigirUsuario(req);
  if (!u.ok) return u;

  const interno = await usuarioEhInterno(u.admin, u.userId);
  if (interno === "erro") return { ok: false, status: 500, mensagem: "Não foi possível conferir o seu perfil." };
  if (!interno) return { ok: false, status: 403, mensagem: "Acesso restrito ao time interno." };

  if (op.apps && op.apps.length > 0) {
    const { data: pode, error: ePode } = await u.comoUsuario.rpc("carbo_tem_app", { p_flags: op.apps });
    if (ePode || pode !== true) {
      return { ok: false, status: 403, mensagem: op.semApp ?? "Você não tem o app necessário para esta operação." };
    }
  }

  return { ok: true, userId: u.userId, email: u.email, jwt: u.jwt, comoUsuario: u.comoUsuario };
}

/**
 * CORS para função chamada só pelo navegador do ecossistema: qualquer
 * `https://*.carbohub.com.br` (a fronteira do SSO) e localhost em dev. Origem
 * de fora recebe o domínio raiz — o navegador recusa a resposta.
 */
export function corsCarbohub(req: Request, metodos = "POST, OPTIONS"): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  let permitida = false;
  try {
    const { protocol, hostname } = new URL(origin);
    permitida =
      (protocol === "https:" && (hostname === "carbohub.com.br" || hostname.endsWith(".carbohub.com.br"))) ||
      (protocol === "http:" && hostname === "localhost");
  } catch { permitida = false; }
  return {
    "Access-Control-Allow-Origin": permitida ? origin : "https://carbohub.com.br",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": metodos,
    "Vary": "Origin",
  };
}
