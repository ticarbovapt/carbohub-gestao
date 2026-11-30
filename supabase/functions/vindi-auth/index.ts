// ─────────────────────────────────────────────────────────────────────────────
// vindi-auth — chave de API da Vindi
//
//   GET  /vindi-auth              → status (gente logada)
//   POST /vindi-auth?action=save  → valida e grava a chave (app Finanças ou Admin)
//
// ⚠️ AUDITORIA DE 30/11/2026: as duas rotas eram públicas (`verify_jwt = false`,
// nenhuma conferência) e `?action=save` trocava a chave da Vindi da empresa por
// QUALQUER chave válida — a de outra conta Vindi, inclusive. Hoje gravar exige
// gente logada com o app do Finanças (ou o Admin); o status exige login.
//
// ⚠️ Esta função NÃO está na lista `dep` do deploy: o push em `main` não a sobe.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsCarbohub, exigirApp } from "../_shared/oauthPortao.ts";

const VINDI_BASE = "https://app.vindi.com.br/api/v1";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

function vindiAuth(apiKey: string): string {
  return `Basic ${btoa(apiKey + ":")}`;
}

Deno.serve(async (req) => {
  const cors = corsCarbohub(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  const url    = new URL(req.url);
  const action = url.searchParams.get("action") ?? "status";

  // ── POST /vindi-auth?action=save  →  armazena API Key ──────────────────────
  if (req.method === "POST" && action === "save") {
    const portao = await exigirApp(req, ["carbo_financas", "carbo_admin"]);
    if (!portao.ok) return json({ error: portao.erro }, portao.status);

    let api_key = "";
    try { ({ api_key } = await req.json()); } catch { /* empty body */ }

    if (typeof api_key !== "string" || !api_key.trim() || api_key.length > 200) {
      return json({ error: "api_key obrigatória" }, 400);
    }

    // Valida a key chamando /merchant
    const test = await fetch(`${VINDI_BASE}/merchant`, {
      headers: { "Authorization": vindiAuth(api_key.trim()), "Content-Type": "application/json" },
    });

    if (!test.ok) {
      return json({ error: "API Key inválida ou sem permissão" }, 400);
    }

    const { error } = await supabase.from("system_tokens").upsert({
      id:           "vindi",
      access_token: api_key.trim(),
      updated_at:   new Date().toISOString(),
    }, { onConflict: "id" });
    if (error) return json({ error: `Falha ao salvar a chave: ${error.message}` }, 500);

    console.log(`[vindi-auth] chave gravada por=${portao.userId}`);
    return json({ connected: true });
  }

  // ── GET /vindi-auth  →  verifica status de conexão ─────────────────────────
  // Login exigido (qualquer app): o status consulta a Vindi com a chave da
  // empresa a cada chamada, e aberto ao mundo isso era cota gasta por terceiros.
  const auth = req.headers.get("authorization") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!auth.toLowerCase().startsWith("bearer ")) return json({ error: "Sessão ausente." }, 401);
  const quem = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
    headers: { Authorization: auth, apikey: anon },
  }).catch(() => null);
  if (!quem?.ok) return json({ error: "Sessão inválida." }, 401);

  const { data } = await supabase
    .from("system_tokens")
    .select("access_token, updated_at, last_synced_at")
    .eq("id", "vindi")
    .maybeSingle();

  if (!data?.access_token) {
    return json({ connected: false });
  }

  // Verifica se a key ainda é válida
  const test = await fetch(`${VINDI_BASE}/merchant`, {
    headers: { "Authorization": vindiAuth(data.access_token), "Content-Type": "application/json" },
  });

  return json({
    connected:      test.ok,
    last_synced_at: data.last_synced_at ?? null,
  });
});
