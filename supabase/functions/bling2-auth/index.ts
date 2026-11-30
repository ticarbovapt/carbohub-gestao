// ═══════════════════════════════════════════════════════════════════════════
// bling2-auth — OAuth da SEGUNDA conta Bling
//
// Cópia funcional de `bling-auth`, mas apontando para:
//   • credenciais próprias  → BLING2_CLIENT_ID / BLING2_CLIENT_SECRET
//   • tabela própria        → bling2_integration
//   • callback próprio      → /integracoes/bling2/callback
//
// Por que não reaproveitar `bling-auth` com um parâmetro `conta`: os dois
// tokens têm ciclo de vida independente e o refresh do Bling INVALIDA o
// refresh_token anterior. Uma função só, escrevendo na tabela errada por um
// parâmetro esquecido, derrubaria a conexão da conta que está no ar hoje.
// Função separada não tem como errar de tabela.
// ═══════════════════════════════════════════════════════════════════════════

import { createClient } from "npm:@supabase/supabase-js@2.39.3";
import { consumirState, criarState, exigirApp } from "../_shared/oauthPortao.ts";

// ⚠️ QUEM PODE MEXER (auditoria de 30/11/2026) — a mesma regra do bling-auth.
// Antes qualquer logado (lojista, licenciado: o login é um só) desconectava a
// filial, queimava o refresh_token ou completava o OAuth com a conta Bling DELE.
// Hoje conectar, renovar e desconectar exigem o app do Finanças (ou o Admin).
const FLAGS_QUE_MEXEM = ["carbo_financas", "carbo_admin"];

// deno-lint-ignore no-explicit-any
type Admin = any;

/**
 * Depois de uma renovação recusada: outra rodada (o `bling2-sync` de 1 min, ou
 * o `bling-sync` ao emitir) renovou com o MESMO refresh no mesmo instante?
 * Espera o vencedor gravar e relê — cópia da lógica do `bling2-sync`.
 */
async function tokenDeQuemRenovou(
  admin: Admin, tabela: string, integration: { id: string; refresh_token: string },
): Promise<{ access_token: string; expires_at: string } | null> {
  for (const espera of [1500, 3000]) {
    await new Promise((ok) => setTimeout(ok, espera));
    const { data } = await admin.from(tabela).select("access_token, refresh_token, expires_at, is_active")
      .eq("id", integration.id).maybeSingle();
    if (data && data.is_active && data.refresh_token !== integration.refresh_token
        && new Date(data.expires_at as string).getTime() > Date.now() + 60_000) {
      return { access_token: data.access_token as string, expires_at: data.expires_at as string };
    }
  }
  return null;
}

const ALLOWED_ORIGINS = [
  "https://controle.carbohub.com.br",
  "https://carbohub.com.br",
  "https://www.carbohub.com.br",
  "https://admin.carbohub.com.br",
  "https://sales.carbohub.com.br",
  "https://ops.carbohub.com.br",
  "https://financas.carbohub.com.br",
  "https://finance.carbohub.com.br",
  "https://carbohub-fin.vercel.app",
  "http://localhost:8080",
  "http://localhost:8082",
  "http://localhost:5173",
  "http://localhost:3000",
];

function isAllowedOrigin(origin: string): boolean {
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const { protocol, hostname } = new URL(origin);
    if (protocol !== "https:") return false;
    return hostname.endsWith(".carbohub.com.br") || hostname.endsWith(".vercel.app");
  } catch {
    return false;
  }
}

function getCorsHeaders(req: Request) {
  const origin = req.headers.get("origin") || "";
  const allowedOrigin = isAllowedOrigin(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-region",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

const BLING_AUTH_URL = "https://www.bling.com.br/Api/v3/oauth/authorize";
const BLING_TOKEN_URL = "https://www.bling.com.br/Api/v3/oauth/token";

// ⚠️ TEM que estar cadastrada, IDÊNTICA a esta, nas URLs de redirecionamento
// do app da SEGUNDA conta no painel do Bling — senão o Bling recusa com
// redirect_uri_mismatch. É um app diferente do da primeira conta.
const REDIRECT_URI = "https://finance.carbohub.com.br/integracoes/bling2/callback";

Deno.serve(async (req: Request): Promise<Response> => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const clientId = Deno.env.get("BLING2_CLIENT_ID")!;
    const clientSecret = Deno.env.get("BLING2_CLIENT_SECRET")!;

    if (!clientId || !clientSecret) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Credenciais do Bling 2 não configuradas (BLING2_CLIENT_ID / BLING2_CLIENT_SECRET).",
        }),
        { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    const authHeader = req.headers.get("authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing authorization" }),
        { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: userError } = await supabaseAdmin.auth.getUser(token);
    if (userError || !user) {
      return new Response(
        JSON.stringify({ success: false, error: "Unauthorized" }),
        { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const action = body.action;

    console.log("[bling2-auth] action:", action, "user:", user.id);

    if (["authorize", "callback", "refresh", "disconnect"].includes(action)) {
      const portao = await exigirApp(req, FLAGS_QUE_MEXEM);
      if (!portao.ok) {
        return new Response(
          JSON.stringify({ success: false, error: portao.erro }),
          { status: portao.status, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
    }

    // ── authorize: devolve a URL para onde mandar o usuário ─────────────────
    if (action === "authorize") {
      // ⚠️ State GRAVADO e amarrado a quem iniciou; o retorno só vale com ele.
      const state = await criarState(supabaseAdmin, "bling2", user.id);
      const authUrl =
        `${BLING_AUTH_URL}?response_type=code&client_id=${encodeURIComponent(clientId)}` +
        `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&state=${state}`;
      return new Response(
        JSON.stringify({ success: true, data: { authUrl, state } }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // ── callback: troca o code pelos tokens ─────────────────────────────────
    if (action === "callback") {
      const code = body.code;
      if (!code) {
        return new Response(
          JSON.stringify({ success: false, error: "Missing authorization code" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      // ⚠️ State NOSSO, do Bling 2, iniciado pela MESMA pessoa, não usado.
      const conferido = await consumirState(supabaseAdmin, "bling2", body.state, user.id);
      if (!conferido.ok) {
        return new Response(
          JSON.stringify({ success: false, error: conferido.motivo }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      const basicAuth = btoa(`${clientId}:${clientSecret}`);
      const tokenResponse = await fetch(BLING_TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Authorization": `Basic ${basicAuth}`,
        },
        body: new URLSearchParams({ grant_type: "authorization_code", code }),
      });

      const tokenData = await tokenResponse.json();

      if (!tokenResponse.ok || tokenData.error) {
        console.error("[bling2-auth] Token exchange FAILED:", JSON.stringify(tokenData));
        return new Response(
          JSON.stringify({
            success: false,
            error: tokenData.error_description || tokenData.error || "Token exchange failed",
          }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      // Token do Bling dura 6h.
      const expiresAt = new Date(Date.now() + (tokenData.expires_in || 21600) * 1000);

      // Desativa conexões anteriores DESTA integração — bling_integration não
      // é tocada em momento nenhum.
      await supabaseAdmin
        .from("bling2_integration")
        .update({ is_active: false })
        .eq("is_active", true);

      const { error: insertError } = await supabaseAdmin
        .from("bling2_integration")
        .insert({
          apelido: typeof body.apelido === "string" ? body.apelido.slice(0, 80) : null,
          access_token: tokenData.access_token,
          refresh_token: tokenData.refresh_token,
          token_type: tokenData.token_type || "Bearer",
          expires_at: expiresAt.toISOString(),
          scope: tokenData.scope || "",
          connected_by: user.id,
          is_active: true,
        });

      if (insertError) {
        console.error("[bling2-auth] Failed to store tokens:", insertError);
        return new Response(
          JSON.stringify({ success: false, error: "Failed to store tokens" }),
          { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      console.log("[bling2-auth] Conectado. Token expira em:", expiresAt.toISOString());
      return new Response(
        JSON.stringify({ success: true, data: { connected: true, expires_at: expiresAt } }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // ── refresh ─────────────────────────────────────────────────────────────
    if (action === "refresh") {
      const { data: integration } = await supabaseAdmin
        .from("bling2_integration")
        .select("*")
        .eq("is_active", true)
        .order("connected_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!integration) {
        return new Response(
          JSON.stringify({ success: false, error: "Nenhuma conexão ativa no Bling 2" }),
          { status: 404, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      const basicAuth = btoa(`${clientId}:${clientSecret}`);
      const refreshResponse = await fetch(BLING_TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Authorization": `Basic ${basicAuth}`,
        },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: integration.refresh_token,
        }),
      });

      const refreshData = await refreshResponse.json().catch(() => ({}));

      if (!refreshResponse.ok || refreshData.error) {
        console.error("[bling2-auth] refresh FALHOU:", refreshData?.error ?? refreshResponse.status);
        // ⚠️ refresh_token de USO ÚNICO + o incremental de 1 min renovando a
        // mesma linha: o clique em "Renovar" pode perder a corrida. Quem perdeu
        // relê; só desativa se a linha AINDA tem o refresh que falhou.
        const ganhou = await tokenDeQuemRenovou(supabaseAdmin, "bling2_integration", integration);
        if (ganhou) {
          return new Response(
            JSON.stringify({ success: true, data: { refreshed: true, expires_at: ganhou.expires_at, por_outra_rodada: true } }),
            { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
          );
        }
        await supabaseAdmin
          .from("bling2_integration")
          .update({ is_active: false })
          .eq("id", integration.id)
          .eq("refresh_token", integration.refresh_token);

        return new Response(
          JSON.stringify({ success: false, error: "Refresh falhou. Reconecte o Bling 2." }),
          { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      const expiresAt = new Date(Date.now() + (refreshData.expires_in || 21600) * 1000);

      await supabaseAdmin
        .from("bling2_integration")
        .update({
          access_token: refreshData.access_token,
          refresh_token: refreshData.refresh_token,
          expires_at: expiresAt.toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", integration.id);

      return new Response(
        JSON.stringify({ success: true, data: { refreshed: true, expires_at: expiresAt } }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // ── status ──────────────────────────────────────────────────────────────
    if (action === "status") {
      const { data: integration } = await supabaseAdmin
        .from("bling2_integration")
        .select("id, apelido, expires_at, connected_at, is_active, scope")
        .eq("is_active", true)
        .order("connected_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const isConnected = !!integration;
      const isExpired = integration ? new Date(integration.expires_at) < new Date() : false;

      return new Response(
        JSON.stringify({
          success: true,
          data: {
            connected: isConnected,
            expired: isExpired,
            needsRefresh: isExpired,
            ...(integration || {}),
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // ── disconnect ──────────────────────────────────────────────────────────
    if (action === "disconnect") {
      await supabaseAdmin
        .from("bling2_integration")
        .update({ is_active: false })
        .eq("is_active", true);

      return new Response(
        JSON.stringify({ success: true, data: { disconnected: true } }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    return new Response(
      JSON.stringify({
        success: false,
        error: "Ação inválida. Use: authorize, callback, refresh, status, disconnect",
      }),
      { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  } catch (error: unknown) {
    console.error("[bling2-auth] erro:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ success: false, error: errorMessage }),
      { status: 500, headers: { "Content-Type": "application/json", ...getCorsHeaders(req) } }
    );
  }
});
