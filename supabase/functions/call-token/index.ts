// ─────────────────────────────────────────────────────────────────────────────
// Carbo Call — Edge Function que emite o access token do LiveKit.
//
// Recebe { room } de um usuário AUTENTICADO e do TIME INTERNO (ehTimeInterno) e
// devolve { url, token } com permissões MÍNIMAS: entrar naquela sala e
// publicar/assinar ÁUDIO. Expiração curta. O segredo do LiveKit fica só aqui
// (Supabase secrets), nunca no front. A identidade é sempre o user.id do JWT
// (não confia no body).
//
// ⚠️ Auditoria de 30/11/2026: a regra era `is_employee` ("tem linha em
// profiles" — o licenciado tem) e QUALQUER sala pedida ganhava token: dava para
// escutar chamada interna sabendo o nome da sala. Hoje:
//   1. time interno (`ehTimeInterno`, a mesma régua do resto do ecossistema);
//   2. a sala é `call_<session_id>` (é o nome que `call_start`, `call_answer`
//      e `call_group_join` devolvem), a sessão está VIVA (ringing/ongoing) e a
//      pessoa é MEMBRO do canal dela (`chat_channel_members`, a mesma tabela de
//      `chat_is_member`);
//   3. a sala de teste do Admin (`/teste-chamada`) só para quem tem Admin ou TI.
// ─────────────────────────────────────────────────────────────────────────────
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.39.3";
import { AccessToken } from "npm:livekit-server-sdk@2.9.7";
import { ehTimeInterno } from "../_shared/interfacesInternas.ts";

/** Sala de uma sessão do chat: `call_<uuid>`. */
const SALA_DE_SESSAO = /^call_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
/** A sala fixa da tela de teste do Admin (`apps/admin/src/pages/CallTest.tsx`). */
const SALA_DE_TESTE = "test-room";

const ALLOWED_ORIGINS = [
  "https://controle.carbohub.com.br",
  "https://carbohub.com.br",
  "https://www.carbohub.com.br",
  "https://admin.carbohub.com.br",
  "https://sales.carbohub.com.br",
  "https://ops.carbohub.com.br",
  "https://financas.carbohub.com.br",
  "http://localhost:8080",
  "http://localhost:8082",
  "http://localhost:5173",
  "http://localhost:3000",
];

// ⚠️ Lista + qualquer subdomínio HTTPS de carbohub.com.br. A lista sozinha
// ficou para trás a cada app novo: TI, Marketing, Atendimento e Pré-Vendas
// nunca entraram, e o navegador recusava a chamada ANTES de ela chegar aqui —
// `Failed to fetch`, sem linha nenhuma no log. A fronteira é a mesma do SSO
// (cookie em `.carbohub.com.br`): app que roda ali já é do ecossistema. Quem
// protege o dado continua sendo o JWT + a checagem de funcionário abaixo.
function origemPermitida(origin: string): boolean {
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === "https:" && hostname.endsWith(".carbohub.com.br");
  } catch {
    return false;
  }
}

function getCorsHeaders(req: Request) {
  const origin = req.headers.get("origin") || "";
  const allowed = origemPermitida(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
}

function json(cors: Record<string, string>, status: number, obj: unknown) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(cors, 405, { error: "method not allowed" });

  const LIVEKIT_URL = Deno.env.get("LIVEKIT_URL") ?? "";
  const API_KEY = Deno.env.get("LIVEKIT_API_KEY") ?? "";
  const API_SECRET = Deno.env.get("LIVEKIT_API_SECRET") ?? "";
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
  const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!LIVEKIT_URL || !API_KEY || !API_SECRET) return json(cors, 500, { error: "LiveKit não configurado" });

  // 1) Sessão do usuário (JWT do Supabase no header).
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json(cors, 401, { error: "sem sessão" });
  // ⚠️ `jwt`, não `token`: o nome `token` é o do LiveKit, lá embaixo. Os dois
  // chegaram a se chamar `token` no mesmo escopo, e esse arquivo NÃO compilava
  // (`The symbol "token" has already been declared`) — ele estava fora da
  // lista de deploy, então ninguém via.
  const jwt = authHeader.replace("Bearer ", "");
  const supa = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  // Passa o token EXPLÍCITO (na Edge Function não há sessão local; getUser() sem
  // argumento retornaria "sessão ausente" → 401).
  const { data: userData, error: userErr } = await supa.auth.getUser(jwt);
  const user = userData?.user;
  if (userErr || !user) return json(cors, 401, { error: "não autenticado" });

  // 2) É do time interno? (mesma régua do resto do ecossistema; fecha em falha)
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!SERVICE_KEY) return json(cors, 500, { error: "SUPABASE_SERVICE_ROLE_KEY ausente no servidor" });
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const { data: perfil, error: perfilErr } = await admin
    .from("profiles").select("allowed_interfaces").eq("id", user.id).maybeSingle();
  if (perfilErr) return json(cors, 500, { error: "falha ao validar usuário" });
  // deno-lint-ignore no-explicit-any
  if (!(await ehTimeInterno(admin as any, perfil?.allowed_interfaces))) {
    return json(cors, 403, { error: "acesso restrito a colaboradores" });
  }

  // 3) Sala pedida — e a pessoa pode entrar NELA?
  const body = await req.json().catch(() => ({}));
  const room = String((body as { room?: unknown }).room ?? "").trim();
  if (!room) return json(cors, 400, { error: "sala obrigatória" });

  if (room === SALA_DE_TESTE) {
    const { data: pode, error: podeErr } = await supa.rpc("carbo_tem_app", { p_flags: ["carbo_admin", "carbo_ti"] });
    if (podeErr || pode !== true) return json(cors, 403, { error: "sala de teste só para Admin ou TI" });
  } else {
    const m = SALA_DE_SESSAO.exec(room);
    if (!m) return json(cors, 403, { error: "sala desconhecida" });
    const { data: sessao, error: sessaoErr } = await admin
      .from("call_sessions").select("channel_id, status, ended_at").eq("id", m[1]).maybeSingle();
    if (sessaoErr) return json(cors, 500, { error: "falha ao conferir a chamada" });
    if (!sessao || sessao.ended_at || !["ringing", "ongoing"].includes(String(sessao.status))) {
      return json(cors, 403, { error: "chamada inexistente ou encerrada" });
    }
    const { data: membro, error: membroErr } = await admin
      .from("chat_channel_members").select("user_id")
      .eq("channel_id", sessao.channel_id).eq("user_id", user.id).limit(1).maybeSingle();
    if (membroErr) return json(cors, 500, { error: "falha ao conferir o canal" });
    if (!membro) return json(cors, 403, { error: "você não é membro deste canal" });
  }

  // 4) Token com permissões mínimas (só esta sala, áudio) e TTL curto.
  const at = new AccessToken(API_KEY, API_SECRET, { identity: user.id, ttl: "2m" });
  at.addGrant({
    roomJoin: true,
    room,
    canPublish: true,
    canSubscribe: true,
    canPublishData: false,
  });
  const token = await at.toJwt();

  return json(cors, 200, { url: LIVEKIT_URL, token, identity: user.id });
});
