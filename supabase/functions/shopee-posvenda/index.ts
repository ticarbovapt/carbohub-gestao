/**
 * shopee-posvenda — Etapa 6 da célula de atendimento (docs/atendimento-celula/PLANO.md).
 *
 * {"sonda": true}   (6a) responde se a autorização da loja Shopee LÊ o pós-venda
 *                   — devoluções/reembolsos (`/returns`), pedidos com cancelamento
 *                   pedido pelo comprador (`IN_CANCEL`) e o chat do vendedor
 *                   (`/sellerchat`, API restrita a parceiros liberados) — e em que
 *                   formato. Não grava nada e não escreve na Shopee.
 *
 * ⚠️ NUNCA RENOVA o token. O refresh da Shopee é ROTATIVO (cada renovação
 *    invalida o anterior) e quem renova é o `ecommerce-sync` (cron 5 min); duas
 *    funções renovando derrubam a conexão de vez — só reconectando pelo OAuth.
 *    Token vencido ou a menos de 3 min de vencer ⇒ a sonda NÃO chama e diz
 *    "tente de novo em alguns minutos".
 * ⚠️ A Shopee responde 200 com `error` no corpo: o resultado olha o CORPO.
 * ⚠️ A resposta não leva texto de mensagem nem nome/telefone/endereço de
 *    comprador: só código HTTP, o `error` da Shopee, totais, NOMES dos campos e
 *    alguns ids. É o que basta para desenhar a ingestão sem trazer dado pessoal
 *    para o log do pg_net.
 * ⚠️ Portaria = CRON_SECRET (FECHA sem ele: 500 ausente no servidor, 401 errado).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hostShopee, ID_TOKEN_SHOPEE } from "../_shared/shopee.ts";
import { urlAssinada } from "../_shared/shopeeAssina.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

type Obj = Record<string, unknown>;

interface Resultado {
  caminho: string;
  status: number | null;
  ok: boolean;
  erro_shopee?: string;
  mensagem?: string;
  total?: number | null;
  chaves?: string[];
  chaves_item?: string[];
  chaves_sub?: Record<string, string[]>;
  ids?: unknown[];
}

interface Creds { accessToken: string; shopId: string; partnerId: string; partnerKey: string }

const curto = (s: unknown, n = 300) => String(s ?? "").slice(0, n);
const agora = () => Math.floor(Date.now() / 1000);

/** Credenciais SEM renovar (ver o cabeçalho). */
async function credsSemRenovar(): Promise<{ c: Creds | null; motivo?: string }> {
  const partnerId = (Deno.env.get("SHOPEE_PARTNER_ID") ?? "").trim();
  const partnerKey = (Deno.env.get("SHOPEE_PARTNER_KEY") ?? "").trim();
  if (!partnerId || !partnerKey) return { c: null, motivo: "SHOPEE_PARTNER_ID/KEY ausentes no servidor" };
  const { data, error } = await supabase.from("system_tokens")
    .select("access_token, expires_at, seller_id")
    .eq("id", ID_TOKEN_SHOPEE).maybeSingle();
  if (error) return { c: null, motivo: `não li system_tokens: ${error.message}` };
  if (!data?.access_token || !data?.seller_id) return { c: null, motivo: "a loja Shopee não está conectada" };
  const vence = data.expires_at ? new Date(data.expires_at).getTime() : 0;
  if (vence - Date.now() < 3 * 60_000) {
    return { c: null, motivo: "token vencido ou perto de vencer: o ecommerce-sync renova em até 5 min, rode de novo depois" };
  }
  return { c: { accessToken: String(data.access_token), shopId: String(data.seller_id), partnerId, partnerKey } };
}

/** O primeiro array de objetos dentro de `response`. */
function lista(resp: unknown): { nome: string | null; itens: Obj[] } {
  if (Array.isArray(resp)) return { nome: null, itens: resp as Obj[] };
  if (resp && typeof resp === "object") {
    for (const [k, v] of Object.entries(resp as Obj)) {
      if (Array.isArray(v) && (v.length === 0 || typeof v[0] === "object")) return { nome: k, itens: v as Obj[] };
    }
  }
  return { nome: null, itens: [] };
}

/** Nomes dos campos dos objetos/arrays de objetos de 1º nível de um item. */
function subChaves(item: Obj | undefined): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!item) return out;
  for (const [k, v] of Object.entries(item)) {
    if (Array.isArray(v) && v.length && v[0] && typeof v[0] === "object") out[k] = Object.keys(v[0] as Obj).sort();
    else if (v && typeof v === "object" && !Array.isArray(v)) out[k] = Object.keys(v as Obj).sort();
  }
  return out;
}

async function sondar(
  c: Creds, caminho: string, params: Record<string, string>, idDe: (o: Obj) => unknown,
): Promise<{ r: Resultado; itens: Obj[] }> {
  const r: Resultado = { caminho, status: null, ok: false };
  try {
    const url = await urlAssinada(hostShopee(), caminho, c.partnerId, c.partnerKey,
      { ...params, access_token: c.accessToken, shop_id: c.shopId }, c.accessToken, c.shopId);
    const res = await fetch(url, { headers: { "Content-Type": "application/json" } });
    r.status = res.status;
    const texto = await res.text();
    let j: Obj = {};
    try { j = JSON.parse(texto); } catch { r.mensagem = curto(texto, 200); return { r, itens: [] }; }
    if (j.error) {
      r.erro_shopee = curto(j.error, 80);
      r.mensagem = curto(j.message, 300);
      return { r, itens: [] };
    }
    r.ok = res.ok;
    const resp = (j.response ?? {}) as Obj;
    r.chaves = Object.keys(resp).sort();
    const { itens } = lista(resp);
    const tot = resp.total ?? resp.total_count ?? resp.total_unread_count ?? resp.unread_count ?? null;
    r.total = typeof tot === "number" ? tot : itens.length;
    if (itens[0]) {
      r.chaves_item = Object.keys(itens[0]).sort();
      r.chaves_sub = subChaves(itens[0]);
    } else if (!Array.isArray(resp)) {
      r.chaves_sub = subChaves(resp);
    }
    r.ids = itens.slice(0, 5).map(idDe);
    return { r, itens };
  } catch (e) {
    r.mensagem = curto((e as Error).message);
    return { r, itens: [] };
  }
}

async function sonda() {
  const { c, motivo } = await credsSemRenovar();
  if (!c) return { ok: false, motivo, chamadas: [] as Resultado[] };
  const out: Resultado[] = [];
  const add = async (caminho: string, params: Record<string, string>, idDe: (o: Obj) => unknown = () => null) => {
    const x = await sondar(c, caminho, params, idDe);
    out.push(x.r);
    return x;
  };
  const fim = agora();
  const ini15 = fim - 15 * 86400 + 60;

  // Controle: o token lê a loja.
  await add("/api/v2/shop/get_shop_info", {});

  // Devoluções/reembolsos: sem filtro e nos últimos 15 dias (a janela máxima da Shopee).
  const dev = await add("/api/v2/returns/get_return_list", { page_no: "0", page_size: "50" },
    (o) => ({ return_sn: o.return_sn, status: o.status, negotiation_status: o.negotiation_status }));
  await add("/api/v2/returns/get_return_list",
    { page_no: "0", page_size: "50", create_time_from: String(ini15), create_time_to: String(fim) },
    (o) => o.return_sn);
  const rsn = dev.itens[0]?.return_sn;
  if (rsn) {
    await add("/api/v2/returns/get_return_detail", { return_sn: String(rsn) }, (o) => o.return_sn);
    await add("/api/v2/returns/get_available_solutions", { return_sn: String(rsn) });
  }

  // Cancelamento pedido pelo comprador: pedidos IN_CANCEL nos últimos 15 dias.
  await add("/api/v2/order/get_order_list", {
    time_range_field: "update_time", time_from: String(ini15), time_to: String(fim),
    page_size: "50", order_status: "IN_CANCEL",
  }, (o) => o.order_sn);

  // Chat do vendedor (API restrita: sem liberação a Shopee devolve erro de permissão).
  await add("/api/v2/sellerchat/get_unread_conversation_count", {});
  const conv = await add("/api/v2/sellerchat/get_conversation_list",
    { direction: "latest", type: "all", page_size: "25" },
    (o) => ({ conversation_id: o.conversation_id, unread: o.unread_count }));
  const cid = conv.itens[0]?.conversation_id;
  if (cid) {
    await add("/api/v2/sellerchat/get_message", { conversation_id: String(cid), page_size: "25" },
      (o) => ({ message_id: o.message_id, message_type: o.message_type, from_shop: o.from_shop_id != null }));
  }

  return { ok: true, shop_id: c.shopId, chamadas: out };
}

Deno.serve(async (req: Request) => {
  const segredo = Deno.env.get("CRON_SECRET");
  if (!segredo) {
    return new Response(JSON.stringify({ ok: false, erro: "CRON_SECRET ausente no servidor" }),
      { status: 500, headers: { "Content-Type": "application/json" } });
  }
  const informado = req.headers.get("x-cron-secret") ?? new URL(req.url).searchParams.get("secret");
  if (informado !== segredo) {
    return new Response(JSON.stringify({ ok: false, erro: "não autorizado" }),
      { status: 401, headers: { "Content-Type": "application/json" } });
  }

  let corpo: Obj = {};
  try { corpo = await req.json(); } catch { /* sem corpo */ }
  if (!corpo.sonda) {
    return new Response(JSON.stringify({ ok: false, erro: 'Envie {"sonda": true}.' }),
      { status: 400, headers: { "Content-Type": "application/json" } });
  }

  const r = await sonda();
  return new Response(JSON.stringify({ marca: "shopee-posvenda-sonda", em: new Date().toISOString(), ...r }),
    { headers: { "Content-Type": "application/json" } });
});
