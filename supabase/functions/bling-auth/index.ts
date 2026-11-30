import { createClient } from "npm:@supabase/supabase-js@2.39.3";
import { consumirState, criarState, exigirApp } from "../_shared/oauthPortao.ts";

// ⚠️ QUEM PODE MEXER (auditoria de 30/11/2026). O login é um só para o
// ecossistema — lojista e licenciado são `authenticated` como qualquer
// funcionário. Antes, qualquer logado desconectava o Bling (parava a emissão de
// NF da matriz), queimava o refresh_token, ou completava o OAuth com a conta
// Bling DELE (o sistema passaria a emitir NF na conta alheia). Hoje conectar,
// renovar e desconectar exigem o app do Finanças (ou o Admin); `status` segue
// para qualquer logado, porque só lê e não devolve token.
const FLAGS_QUE_MEXEM = ["carbo_financas", "carbo_admin"];

const ALLOWED_ORIGINS = [
  "https://controle.carbohub.com.br",  // app principal de gestão
  "https://carbohub.com.br",
  "https://www.carbohub.com.br",
  "https://admin.carbohub.com.br",
  "https://sales.carbohub.com.br",
  "https://ops.carbohub.com.br",
  "https://financas.carbohub.com.br",  // Carbo Finanças (subdomínio)
  "https://carbohub-fin.vercel.app",   // Carbo Finanças (deploy Vercel)
  "http://localhost:8080",
  "http://localhost:8082",
  "http://localhost:5173",
  "http://localhost:3000",
];

// Aceita a lista fixa OU qualquer subdomínio carbohub.com.br / *.vercel.app
// (cobre previews da Vercel e novos apps sem precisar redeploy a cada domínio).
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

// URL de retorno do OAuth — FIXA no Finanças (o Controle está aposentado).
// TEM que estar cadastrada, idêntica a esta, nas URLs de redirecionamento do
// app no painel do Bling — senão o Bling recusa com redirect_uri_mismatch.
const REDIRECT_URI = "https://finance.carbohub.com.br/integracoes/bling/callback";

// deno-lint-ignore no-explicit-any
type Admin = any;

/**
 * Depois de uma renovação recusada: outra rodada renovou com o MESMO refresh no
 * mesmo instante? Espera o vencedor gravar e relê (cópia da lógica do
 * `bling2-sync`). Devolve a linha nova, ou null se ela continua com o refresh
 * que falhou.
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

Deno.serve(async (req: Request): Promise<Response> => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const blingClientId = Deno.env.get("BLING_CLIENT_ID")!;
    const blingClientSecret = Deno.env.get("BLING_CLIENT_SECRET")!;

    if (!blingClientId || !blingClientSecret) {
      return new Response(
        JSON.stringify({ success: false, error: "Bling credentials not configured" }),
        { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // Verify caller is authenticated admin/CEO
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

    // Read body ONCE and reuse — req.json() consumes the stream
    const body = await req.json().catch(() => ({}));
    const action = body.action;

    console.log("[bling-auth] action:", action, "user:", user.id);

    if (["authorize", "callback", "refresh", "disconnect"].includes(action)) {
      const portao = await exigirApp(req, FLAGS_QUE_MEXEM);
      if (!portao.ok) {
        return new Response(
          JSON.stringify({ success: false, error: portao.erro }),
          { status: portao.status, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
    }

    // ACTION: Get authorization URL
    if (action === "authorize") {
      // ⚠️ O state é GRAVADO (carbo_oauth_states) e amarrado a quem iniciou:
      // o retorno só vale com ele. Antes era um uuid que ninguém conferia.
      const state = await criarState(supabaseAdmin, "bling", user.id);
      const authUrl = `${BLING_AUTH_URL}?response_type=code&client_id=${encodeURIComponent(blingClientId)}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&state=${state}`;
      console.log("[bling-auth] Generated auth URL, redirecting user to Bling");
      return new Response(
        JSON.stringify({ success: true, data: { authUrl, state } }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // ACTION: Exchange authorization code for tokens
    if (action === "callback") {
      const code = body.code;
      if (!code) {
        return new Response(
          JSON.stringify({ success: false, error: "Missing authorization code" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      // ⚠️ O state tem de ser um que NÓS gravamos, do Bling 1, iniciado pela
      // MESMA pessoa que está nesta tela, e ainda não usado. Sem isto, um link
      // de autorização montado por outra pessoa (com a conta Bling dela)
      // trocaria a integração da empresa.
      const conferido = await consumirState(supabaseAdmin, "bling", body.state, user.id);
      if (!conferido.ok) {
        return new Response(
          JSON.stringify({ success: false, error: conferido.motivo }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      console.log("[bling-auth] Exchanging code for token, code length:", code?.length);

      const basicAuth = btoa(`${blingClientId}:${blingClientSecret}`);
      const tokenResponse = await fetch(BLING_TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Authorization": `Basic ${basicAuth}`,
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
        }),
      });

      const tokenData = await tokenResponse.json();

      if (!tokenResponse.ok || tokenData.error) {
        console.error("[bling-auth] Token exchange FAILED:", JSON.stringify(tokenData));
        return new Response(
          JSON.stringify({ success: false, error: tokenData.error_description || tokenData.error || "Token exchange failed" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      // Calculate expiration (Bling tokens expire in 6 hours = 21600s)
      const expiresAt = new Date(Date.now() + (tokenData.expires_in || 21600) * 1000);

      // Deactivate existing integrations
      await supabaseAdmin
        .from("bling_integration")
        .update({ is_active: false })
        .eq("is_active", true);

      // Store new tokens
      const { error: insertError } = await supabaseAdmin
        .from("bling_integration")
        .insert({
          access_token: tokenData.access_token,
          refresh_token: tokenData.refresh_token,
          token_type: tokenData.token_type || "Bearer",
          expires_at: expiresAt.toISOString(),
          scope: tokenData.scope || "",
          connected_by: user.id,
          is_active: true,
        });

      if (insertError) {
        console.error("[bling-auth] Failed to store tokens:", insertError);
        return new Response(
          JSON.stringify({ success: false, error: "Failed to store tokens" }),
          { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      console.log("[bling-auth] Successfully connected! Token expires at:", expiresAt.toISOString());
      return new Response(
        JSON.stringify({ success: true, data: { connected: true, expires_at: expiresAt } }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // ACTION: Refresh token
    if (action === "refresh") {
      const { data: integration } = await supabaseAdmin
        .from("bling_integration")
        .select("*")
        .eq("is_active", true)
        .order("connected_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!integration) {
        return new Response(
          JSON.stringify({ success: false, error: "No active Bling integration" }),
          { status: 404, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      const basicAuth = btoa(`${blingClientId}:${blingClientSecret}`);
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
        console.error("[bling-auth] refresh FALHOU:", refreshData?.error ?? refreshResponse.status);
        // ⚠️ O `refresh_token` do Bling é de USO ÚNICO, e o `bling-sync` (cron e
        // emissão) renova a mesma linha. Clique em "Renovar" no mesmo instante de
        // uma renovação automática ⇒ uma ganha, a outra leva invalid_grant.
        // Desativar aqui derrubava a conexão que ACABARA de ser renovada (a
        // corrida já paga no bling2-sync em 22/10/2026). Quem perdeu relê; só
        // desativa se a linha AINDA tem o refresh que falhou.
        const ganhou = await tokenDeQuemRenovou(supabaseAdmin, "bling_integration", integration);
        if (ganhou) {
          return new Response(
            JSON.stringify({ success: true, data: { refreshed: true, expires_at: ganhou.expires_at, por_outra_rodada: true } }),
            { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
          );
        }
        await supabaseAdmin
          .from("bling_integration")
          .update({ is_active: false })
          .eq("id", integration.id)
          .eq("refresh_token", integration.refresh_token);

        return new Response(
          JSON.stringify({ success: false, error: "Token refresh failed. Please reconnect." }),
          { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      const expiresAt = new Date(Date.now() + (refreshData.expires_in || 21600) * 1000);

      await supabaseAdmin
        .from("bling_integration")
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

    // ACTION: Check status
    if (action === "status") {
      const { data: integration } = await supabaseAdmin
        .from("bling_integration")
        .select("id, expires_at, connected_at, is_active, scope")
        .eq("is_active", true)
        .single();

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

    // ACTION: Disconnect
    if (action === "disconnect") {
      await supabaseAdmin
        .from("bling_integration")
        .update({ is_active: false })
        .eq("is_active", true);

      return new Response(
        JSON.stringify({ success: true, data: { disconnected: true } }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: "Invalid action. Use: authorize, callback, refresh, status, disconnect" }),
      { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  } catch (error: unknown) {
    console.error("Error in bling-auth:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ success: false, error: errorMessage }),
      { status: 500, headers: { "Content-Type": "application/json", ...getCorsHeaders(req) } }
    );
  }
});
