/**
 * amazon-auth — Amazon SP-API OAuth callback handler
 *
 * GET /amazon-auth?spapi_oauth_code=...&selling_partner_id=...&state=...
 *   → exchanges spapi_oauth_code for access_token + refresh_token via LWA
 *   → saves to system_tokens table (id='amazon')
 *   → returns HTML success page
 *
 * GET|POST /amazon-auth?generate_auth_url=true
 *   (com `Authorization: Bearer <JWT>` de quem tem o app Admin)
 *   → grava um `state` (carbo_oauth_states) e devolve a URL de autorização
 *
 * GET /amazon-auth  (no code)
 *   → returns JSON with connection status { connected, seller_id? } — só LÊ
 *
 * OPTIONS → CORS preflight
 *
 * ⚠️ AUDITORIA DE 30/11/2026: o `state` era a constante "carbohub-amazon-auth"
 * e o retorno não o conferia — qualquer Seller que autorizasse o app trocava
 * `system_tokens.amazon` pelo dele; o status público renovava o token e o
 * APAGAVA se a renovação falhasse; e `selling_partner_id` ia cru para o HTML.
 * Hoje: início só por gente logada com o app Admin, retorno só com o state que
 * gravamos, status não renova nem apaga (quem renova é o `ecommerce-sync`), e
 * todo valor da URL é escapado.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { consumirState, corsCarbohub, criarState, escaparHtml, exigirApp } from "../_shared/oauthPortao.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const LWA_TOKEN_URL   = "https://api.amazon.com/auth/o2/token";
const REDIRECT_URI    = "https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/amazon-auth";
const APPLICATION_ID  = "amzn1.sp.solution.f89aef60-dc76-4d2b-9ed0-f7230b5c9d37";
// ⚠️ `version=beta` = app em rascunho. Ao publicar o app na Amazon, tirar.
const authUrl = (state: string) =>
  `https://sellercentral.amazon.com.br/apps/authorize/consent?application_id=${APPLICATION_ID}`
  + `&state=${encodeURIComponent(state)}&version=beta`;

function htmlRecusa(motivo: string): Response {
  return new Response(`
<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>Amazon — não conectada</title>
<style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f5f5f5;}
.card{background:#fff;border-radius:12px;padding:40px;text-align:center;box-shadow:0 4px 24px rgba(0,0,0,.08);max-width:440px;}
h2{color:#b42318;margin-bottom:8px;}p{color:#555;}</style></head>
<body><div class="card">
  <h2>Amazon não conectada</h2>
  <p>${escaparHtml(motivo)}</p>
  <p style="margin-top:24px;font-size:13px;color:#888">A integração que estava ligada continua como estava.</p>
</div></body></html>`, { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

// ─── Exchange authorization code for tokens ───────────────────────────────────

async function exchangeCode(code: string): Promise<{
  access_token: string;
  refresh_token: string;
  expires_in: number;
}> {
  const clientId     = Deno.env.get("AMAZON_CLIENT_ID")!;
  const clientSecret = Deno.env.get("AMAZON_CLIENT_SECRET")!;

  const res = await fetch(LWA_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type:    "authorization_code",
      code,
      redirect_uri:  REDIRECT_URI,
      client_id:     clientId,
      client_secret: clientSecret,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Amazon LWA token exchange failed (${res.status}): ${err}`);
  }

  return res.json();
}

// ─── Main handler ─────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsCarbohub(req) });
  }

  const url              = new URL(req.url);
  const oauthCode        = url.searchParams.get("spapi_oauth_code");
  const sellingPartnerId = url.searchParams.get("selling_partner_id");
  const generateAuthUrl  = url.searchParams.get("generate_auth_url");

  // ── Generate authorization URL ──────────────────────────────────────────────
  if (generateAuthUrl === "true" || url.searchParams.get("action") === "start") {
    const cors = corsCarbohub(req);
    const resp = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), {
      status, headers: { "Content-Type": "application/json", ...cors },
    });
    const portao = await exigirApp(req, ["carbo_admin"]);
    if (!portao.ok) return resp({ ok: false, error: portao.erro }, portao.status);
    try {
      const state = await criarState(supabase, "amazon", portao.userId);
      console.log(`[amazon-auth] inicio por=${portao.userId}`);
      return resp({ ok: true, auth_url: authUrl(state) });
    } catch (e) {
      return resp({ ok: false, error: (e as Error).message }, 500);
    }
  }

  // ── OAuth callback — exchange code for tokens ───────────────────────────────
  if (oauthCode) {
    const conferido = await consumirState(supabase, "amazon", url.searchParams.get("state"));
    if (!conferido.ok) return htmlRecusa(conferido.motivo);
    try {
      const tokens = await exchangeCode(oauthCode);
      const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();

      const { error } = await supabase
        .from("system_tokens")
        .upsert({
          id:            "amazon",
          access_token:  tokens.access_token,
          refresh_token: tokens.refresh_token,
          expires_at:    expiresAt,
          seller_id:     sellingPartnerId ? sellingPartnerId.slice(0, 64) : null,
          updated_at:    new Date().toISOString(),
        }, { onConflict: "id" });

      if (error) throw new Error(`DB save failed: ${error.message}`);

      console.log(`[amazon-auth] Connected seller_id=${(sellingPartnerId ?? "").slice(0, 64)}`);

      return new Response(`
<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>Amazon — Conectada</title>
<style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f5f5f5;}
.card{background:#fff;border-radius:12px;padding:40px;text-align:center;box-shadow:0 4px 24px rgba(0,0,0,.08);max-width:400px;}
h2{color:#FF9900;margin-bottom:8px;}p{color:#555;}</style></head>
<body><div class="card">
  <div style="font-size:48px">✅</div>
  <h2>Amazon conectada com sucesso!</h2>
  <p>Seller ID: <strong>${escaparHtml(sellingPartnerId ?? "—")}</strong></p>
  <p>Os pedidos já começarão a aparecer no dashboard assim que chegarem.</p>
  <p style="margin-top:24px;font-size:13px;color:#888">Você pode fechar esta janela.</p>
</div></body></html>
      `, { headers: { "Content-Type": "text/html; charset=utf-8" } });

    } catch (err) {
      console.error("[amazon-auth] OAuth callback error:", err);
      return htmlRecusa(String((err as Error)?.message ?? err));
    }
  }

  // ── Connection status check (no code) ──────────────────────────────────────
  const { data } = await supabase
    .from("system_tokens")
    .select("access_token,refresh_token,expires_at,seller_id,updated_at")
    .eq("id", "amazon")
    .maybeSingle();

  // Sem nenhum token — verdadeiramente desconectado
  if (!data?.access_token && !data?.refresh_token) {
    return new Response(JSON.stringify({ ok: true, connected: false }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // ⚠️ O status NÃO renova nem apaga. Era público e, se a renovação falhasse,
  // APAGAVA o token — qualquer um derrubava a integração. Quem renova é o
  // `ecommerce-sync`; aqui só se diz se o access token está vencido.
  const expiresAt = data.expires_at ? new Date(data.expires_at).getTime() : 0;
  const accessVencido = !data.access_token || Date.now() >= expiresAt;

  return new Response(JSON.stringify({
    ok:         true,
    connected:  true,
    seller_id:  data.seller_id,
    updated_at: data.updated_at,
    access_token_expirado: accessVencido,
  }), { headers: { "Content-Type": "application/json" } });
});
