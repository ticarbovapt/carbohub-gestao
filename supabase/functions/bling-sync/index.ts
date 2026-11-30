// bling-sync v3 — Phase 2: stock + vendedores
import { telefoneParaBling } from "../_shared/telefoneBling.ts";
import { totalDaVenda, repartirParcelas, somaParcelas, descontoSemBonificacao } from "../_shared/blingParcelas.ts";
import { createClient } from "npm:@supabase/supabase-js@2.39.3";
import { ehTimeInterno } from "../_shared/interfacesInternas.ts";
import { lerSemTeto } from "../_shared/lerTudo.ts";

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

const BLING_API_BASE = "https://api.bling.com.br/Api/v3";
const BLING_TOKEN_URL = "https://www.bling.com.br/Api/v3/oauth/token";

interface BlingIntegration {
  id: string;
  access_token: string;
  refresh_token: string;
  expires_at: string;
}

// Refresh buffer: refresh proactively if token expires within 5 minutes
const REFRESH_BUFFER_MS = 5 * 60 * 1000;

// ─────────────────────────────────────────────────────────────────────────────
// As DUAS contas Bling.
//
// Bling 1 = MATRIZ, Bling 2 = FILIAL SP. Cada uma tem token, catálogo de
// produtos, cadastro de contatos e naturezas de operação PRÓPRIOS — e as duas
// numeram do zero, então `bling_id` de uma não significa nada na outra. A
// chave portável entre contas é o `codigo` do produto e o CNPJ do contato.
//
// ⚠️ Um mapa, e não `if (conta === 2)` espalhado: cada tabela esquecida seria
// uma consulta feita no catálogo errado, e o sintoma é uma NF com o produto
// (ou o cliente) de outra empresa.
//
// ⚠️ `refPrefix` é o que impede duplicata. A ponte do Bling 2 pula o que já
// tem `external_ref = 'bling2-<id>'`; gravar `'bling-'` num pedido faturado em
// SP o faria voltar como pedido NOVO, dobrando faturamento.
// ─────────────────────────────────────────────────────────────────────────────
type ContaBling = 1 | 2;

const CONTAS: Record<ContaBling, {
  nome: string; integration: string; envId: string; envSecret: string;
  tbOrders: string; tbContacts: string; tbProducts: string;
  refPrefix: string; naturezaKey: string;
  colPedidoBonificacao: string; colNf: string; colChave: string; colNumero: string;
}> = {
  1: {
    nome: "Matriz", integration: "bling_integration",
    envId: "BLING_CLIENT_ID", envSecret: "BLING_CLIENT_SECRET",
    tbOrders: "bling_orders", tbContacts: "bling_contacts", tbProducts: "bling_products",
    refPrefix: "bling-", naturezaKey: "bling1_natureza_bonificacao_id",
    colPedidoBonificacao: "bling_pedido_bonificacao_id",
    colNf: "bling_nf_id", colChave: "nf_access_key", colNumero: "invoice_number",
  },
  2: {
    nome: "Filial SP", integration: "bling2_integration",
    envId: "BLING2_CLIENT_ID", envSecret: "BLING2_CLIENT_SECRET",
    tbOrders: "bling2_orders", tbContacts: "bling2_contacts", tbProducts: "bling2_products",
    refPrefix: "bling2-", naturezaKey: "bling2_natureza_bonificacao_id",
    colPedidoBonificacao: "bling2_pedido_bonificacao_id",
    colNf: "bling2_nf_id", colChave: "nf2_access_key", colNumero: "invoice2_number",
  },
};

async function refreshBlingToken(
  supabaseAdmin: ReturnType<typeof createClient>,
  integration: any,
  blingClientId: string,
  blingClientSecret: string,
  conta: ContaBling = 1,
): Promise<{ token: string; error?: string }> {
  console.log("[bling-sync] Refreshing token for integration:", integration.id);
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

  const refreshData = await refreshResponse.json();

  if (!refreshResponse.ok || refreshData.error) {
    console.error("[bling-sync] Token refresh FAILED:", JSON.stringify(refreshData));
    // ⚠️ O `refresh_token` do Bling é de USO ÚNICO: com duas funções renovando
    // ao mesmo tempo, quem perde recebe invalid_grant — e desativar aqui
    // derrubava a conexão que o vencedor ACABARA de renovar (Bling 2, 21/10/2026).
    // Quem perdeu espera o vencedor gravar e usa o token dele; só desativa se a
    // linha AINDA tem o refresh que falhou.
    for (const espera of [1500, 3000]) {
      await new Promise((ok) => setTimeout(ok, espera));
      const { data: atual } = await supabaseAdmin.from(CONTAS[conta].integration)
        .select("access_token, refresh_token, expires_at").eq("id", integration.id).maybeSingle();
      if (atual && atual.refresh_token !== integration.refresh_token
          && new Date(atual.expires_at as string).getTime() > Date.now() + 60_000) {
        console.log("[bling-sync] outra função renovou o token no mesmo instante — usando o dela");
        return { token: atual.access_token as string };
      }
    }
    await supabaseAdmin
      .from(CONTAS[conta].integration)
      .update({ is_active: false })
      .eq("id", integration.id)
      .eq("refresh_token", integration.refresh_token);
    return { token: "", error: `Token refresh failed: ${refreshData.error_description || refreshData.error || "unknown"}. Please reconnect to Bling.` };
  }

  const expiresAt = new Date(Date.now() + (refreshData.expires_in || 21600) * 1000);

  await supabaseAdmin
    .from(CONTAS[conta].integration)
    .update({
      access_token: refreshData.access_token,
      refresh_token: refreshData.refresh_token,
      expires_at: expiresAt.toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", integration.id);

  console.log("[bling-sync] Token refreshed successfully, new expiry:", expiresAt.toISOString());
  return { token: refreshData.access_token };
}

async function getValidToken(
  supabaseAdmin: ReturnType<typeof createClient>,
  blingClientId: string,
  blingClientSecret: string,
  forceRefresh = false,
  conta: ContaBling = 1,
): Promise<{ token: string; error?: string }> {
  const { data: integration, error } = await supabaseAdmin
    .from(CONTAS[conta].integration)
    .select("*")
    .eq("is_active", true)
    .single();

  if (error || !integration) {
    return { token: "", error: `Sem integração ativa com o Bling (${CONTAS[conta].nome}). Conecte a conta primeiro.` };
  }

  const expiresAt = new Date(integration.expires_at);
  const now = new Date();
  const isExpired = expiresAt < now;
  const isExpiringSoon = expiresAt.getTime() - now.getTime() < REFRESH_BUFFER_MS;

  // Refresh if: forced, expired, or expiring within 5 minutes
  if (forceRefresh || isExpired || isExpiringSoon) {
    const reason = forceRefresh ? "forced (401 retry)" : isExpired ? "expired" : "expiring soon";
    console.log(`[bling-sync] Token needs refresh: ${reason}. Expires at: ${integration.expires_at}`);
    return refreshBlingToken(supabaseAdmin, integration, blingClientId, blingClientSecret, conta);
  }

  console.log("[bling-sync] Using existing token, expires at:", integration.expires_at);
  return { token: integration.access_token };
}

// ── blingPost: faz POST na API do Bling com retry em 429 ────────────────────
async function blingPost(token: string, endpoint: string, body: unknown, _retries = 0): Promise<any> {
  const MAX_RETRIES = 3;
  const url = `${BLING_API_BASE}${endpoint}`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (response.status === 429) {
    if (_retries >= MAX_RETRIES) throw new Error("Bling API rate limit exceeded");
    const wait = Math.pow(2, _retries) * 1000;
    await new Promise(r => setTimeout(r, wait));
    return blingPost(token, endpoint, body, _retries + 1);
  }

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Bling API error ${response.status}: ${errText}`);
  }

  return response.json();
}

// ── Pagamento: traduz o texto da venda (payment_terms) para o Bling ──────────
// A /vender grava a forma escolhida como rótulo ("PIX", "Boleto à vista",
// "Boleto faturado (30/60/90)", "Cartão de crédito 3x", "Cartão de débito").
// Aqui devolvemos a forma canônica + o cronograma de parcelas (offsets em dias).
const normDiacritics = (s: string) =>
  (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function parsePaymentTerms(termsRaw: string): { forma: string | null; schedule: number[] } {
  const t = normDiacritics(termsRaw).trim();
  if (!t) return { forma: null, schedule: [] };
  if (t.includes("pix")) return { forma: "pix", schedule: [0] };
  if (t.includes("boleto")) {
    const m = t.match(/\d{1,3}(?:\s*\/\s*\d{1,3})*/);
    if (t.includes("faturado") && m) {
      const days = m[0].split("/").map((x) => parseInt(x.trim(), 10)).filter((n) => !isNaN(n));
      if (days.length) return { forma: "boleto", schedule: days };
    }
    return { forma: "boleto", schedule: [0] }; // à vista
  }
  if (t.includes("credito")) {
    const m = t.match(/(\d{1,2})\s*x/);
    const n = m ? Math.max(1, Math.min(12, parseInt(m[1], 10))) : 1;
    return { forma: "credito", schedule: Array.from({ length: n }, (_, i) => (i + 1) * 30) };
  }
  if (t.includes("debito")) return { forma: "debito", schedule: [0] };
  return { forma: null, schedule: [] };
}

// Resolve a forma canônica → id da forma de pagamento cadastrada no Bling
// (cada conta tem os seus). Casa por nome; prefere ativa. null = não achou.
async function resolveBlingFormaPagamento(
  token: string,
  forma: string,
): Promise<{ id: number; descricao: string } | null> {
  let list: any[] = [];
  try {
    const res = await blingFetch(token, "/formas-pagamentos", 1, 100);
    list = res?.data || [];
  } catch (_e) {
    return null;
  }
  const preds: Record<string, (d: string) => boolean> = {
    pix: (d) => d.includes("pix"),
    boleto: (d) => d.includes("boleto"),
    credito: (d) => d.includes("credito"),
    debito: (d) => d.includes("debito"),
  };
  const pred = preds[forma];
  if (!pred) return null;
  const cands = list.filter((f) => pred(normDiacritics(f.descricao || "")));
  if (cands.length === 0) return null;
  const active = cands.filter((f) => f.situacao === undefined || f.situacao === 1);
  const pick = active[0] || cands[0];
  return { id: pick.id, descricao: pick.descricao || "" };
}

// Soma N dias corridos a uma data 'YYYY-MM-DD' e devolve 'YYYY-MM-DD'.
function addCalendarDays(dateStr: string, n: number): string {
  const d = new Date((dateStr || "").substring(0, 10) + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().substring(0, 10);
}

// ── buildContactPayload: monta o cadastro de cliente (POST /contatos, API v3)
// a partir dos dados do próprio pedido. NÃO cria nada — só monta o corpo, que é
// mostrado na tela de confirmação e só enviado ao Bling quando um humano confirma.
// Schema v3: tipo 'F'|'J'|'E', indicadorIe 1|2|9, situacao 'A', endereco.geral{...}.
function onlyDigits(s: unknown): string {
  return String(s ?? "").replace(/\D/g, "");
}

// ── extractOrderAddress: devolve o endereço em CAMPOS SEPARADOS (logradouro,
// número, bairro, cidade, uf, cep) a partir do pedido. Prioriza o endereço de
// faturamento estruturado (billing_address jsonb); senão, reverte a NOSSA própria
// concatenação da entrega ("logradouro, numero - bairro") de volta em campos —
// assim o Bling recebe organizado em vez de tudo grudado numa linha.
function extractOrderAddress(order: any): {
  endereco: string; numero: string; complemento: string;
  bairro: string; municipio: string; uf: string; cep: string;
} {
  const b = order.billing_address;
  const bObj = b && typeof b === "object" ? b : null;
  if (bObj && (bObj.logradouro || bObj.endereco || bObj.cidade || bObj.municipio)) {
    return {
      endereco: bObj.logradouro || bObj.endereco || "",
      numero: String(bObj.numero ?? "").trim(),
      complemento: bObj.complemento || "",
      bairro: bObj.bairro || "",
      municipio: bObj.cidade || bObj.municipio || "",
      uf: String(bObj.uf || bObj.estado || "").toUpperCase().slice(0, 2),
      cep: onlyDigits(bObj.cep || ""),
    };
  }

  // Entrega concatenada: "logradouro, numero - bairro". Reverte com segurança.
  let endereco = String((typeof b === "string" ? b : "") || order.delivery_address || "").trim();
  let bairro = String(order.delivery_neighborhood || "").trim();
  let numero = "";
  if (!bairro) {
    const dash = endereco.lastIndexOf(" - ");
    if (dash >= 0) { bairro = endereco.slice(dash + 3).trim(); endereco = endereco.slice(0, dash).trim(); }
  }
  // Número = último trecho após ", " SÓ se parecer número (145, 145A, S/N) —
  // evita fatiar o logradouro por engano (ex.: "EDIF 145/147" não vira número).
  const comma = endereco.lastIndexOf(", ");
  if (comma >= 0) {
    const tail = endereco.slice(comma + 2).trim();
    if (/^(s\/?n|\d{1,6}[a-z]?)$/i.test(tail)) { numero = tail; endereco = endereco.slice(0, comma).trim(); }
  }

  return {
    endereco, numero, complemento: "",
    bairro,
    municipio: String(order.billing_city || order.delivery_city || "").trim(),
    uf: String(order.billing_state || order.delivery_state || "").toUpperCase().slice(0, 2),
    cep: onlyDigits(order.billing_zip || order.delivery_zip || ""),
  };
}

function buildContactPayload(order: any): { payload: Record<string, any> | null; error?: string; aviso?: string } {
  const doc = onlyDigits(order.cnpj);
  if (doc.length !== 11 && doc.length !== 14) {
    return {
      payload: null,
      error:
        `Pedido sem CNPJ/CPF válido — preencha o documento do cliente no pedido ` +
        `para poder cadastrá-lo no Bling.`,
    };
  }
  const tipo = doc.length === 14 ? "J" : "F";

  // IE / contribuinte: COM IE → contribuinte (1). SEM IE → empresa (PJ) vira
  // ISENTO (indicadorIe 2, ie="ISENTO"); pessoa física/consumidor vira não
  // contribuinte (9). Assim não precisa pedir a IE quando não existe — já vai isento.
  const ieRaw = String(order.customer_ie ?? "").trim();
  let ie = ieRaw;
  let indicadorIe: 1 | 2 | 9;
  if (ieRaw) { indicadorIe = 1; }
  else if (tipo === "J") { ie = "ISENTO"; indicadorIe = 2; }
  else { ie = ""; indicadorIe = 9; }

  // E-mail: usa o do cliente e cai no e-mail do contato de faturamento.
  const email = String(order.customer_email || order.billing_contact_email || "").trim();

  // Endereço em campos separados (faturamento estruturado ou entrega revertida).
  const endereco = extractOrderAddress(order);
  const fone = telefoneParaBling(order.customer_phone);

  // Nome = RAZÃO SOCIAL (é o destinatário da NF); o fantasia vai no campo
  // "Fantasia" do contato (20261206). Antes só existia um nome no pedido, e a
  // busca do CNPJ no /vender o enchia com o fantasia.
  const fantasia = String(order.customer_trade_name ?? "").trim();
  const payload: Record<string, any> = {
    nome: order.customer_name || "",
    ...(fantasia ? { fantasia } : {}),
    tipo,
    numeroDocumento: doc,
    situacao: "A",
    indicadorIe,
    ...(ie ? { ie } : {}),
    ...(email ? { email } : {}),
    // ⚠️ NORMALIZADO, nunca cru. Telefone inválido faz o Bling recusar o
    // CONTATO INTEIRO — e sem contato não há pedido. Um campo sem efeito
    // fiscal nenhum travava o faturamento de R$ 15.200 (BILL AUTOPECAS,
    // 25/08/2026, telefone "0843215585"). Impossível de consertar é omitido e
    // vira aviso na tela; o Bling aceita contato sem telefone.
    ...(fone.valor ? { telefone: fone.valor } : {}),
  };

  // Só inclui endereço se houver algo útil (evita objeto vazio).
  if (endereco.endereco || endereco.municipio || endereco.uf || endereco.cep) {
    const geral: Record<string, any> = {};
    if (endereco.endereco) geral.endereco = endereco.endereco;
    if (endereco.numero) geral.numero = endereco.numero;
    if (endereco.complemento) geral.complemento = endereco.complemento;
    if (endereco.bairro) geral.bairro = endereco.bairro;
    if (endereco.cep) geral.cep = endereco.cep;
    if (endereco.municipio) geral.municipio = endereco.municipio;
    if (endereco.uf) geral.uf = endereco.uf;
    payload.endereco = { geral };
  }

  return { payload, aviso: fone.aviso ?? undefined };
}

// ── sanitizeContactPayload: valida/normaliza o contato EDITADO na tela antes de
// mandar ao Bling. Whitelist de campos + coerção de tipos (nunca confia no que
// chega do cliente). Retorna erro se o documento for inválido.
function sanitizeContactPayload(input: any): { payload: Record<string, any> | null; error?: string; aviso?: string } {
  if (!input || typeof input !== "object") return { payload: null, error: "Dados do cliente ausentes." };
  const doc = onlyDigits(input.numeroDocumento);
  if (doc.length !== 11 && doc.length !== 14) {
    return { payload: null, error: "CNPJ/CPF do cliente inválido — confira o documento antes de criar." };
  }
  const tipo = doc.length === 14 ? "J" : "F";
  const ie = String(input.ie ?? "").trim();
  const indRaw = Number(input.indicadorIe);
  const indicadorIe = [1, 2, 9].includes(indRaw) ? indRaw : (ie ? 1 : 9);
  const fone = telefoneParaBling(input.telefone);

  const payload: Record<string, any> = {
    nome: String(input.nome ?? "").trim(),
    ...(String(input.fantasia ?? "").trim() ? { fantasia: String(input.fantasia).trim() } : {}),
    tipo,
    numeroDocumento: doc,
    situacao: "A",
    indicadorIe,
    ...(ie ? { ie } : {}),
    ...(input.email ? { email: String(input.email).trim() } : {}),
    // Mesma normalização do caminho automático — ver a nota lá. A tela deixa
    // editar o telefone, e o que a pessoa digita passa pelo mesmo crivo.
    ...(fone.valor ? { telefone: fone.valor } : {}),
  };

  const g = input?.endereco?.geral;
  if (g && typeof g === "object") {
    const geral: Record<string, any> = {};
    if (g.endereco) geral.endereco = String(g.endereco).trim();
    if (g.numero) geral.numero = String(g.numero).trim();
    if (g.complemento) geral.complemento = String(g.complemento).trim();
    if (g.bairro) geral.bairro = String(g.bairro).trim();
    if (g.cep) geral.cep = onlyDigits(g.cep);
    if (g.municipio) geral.municipio = String(g.municipio).trim();
    if (g.uf) geral.uf = String(g.uf).toUpperCase().slice(0, 2);
    if (Object.keys(geral).length) payload.endereco = { geral };
  }

  if (!payload.nome) return { payload: null, error: "Nome do cliente é obrigatório." };
  return { payload, aviso: fone.aviso ?? undefined };
}

// ── createBlingPedido: cria um pedido de venda no Bling a partir de um carboze_order
// O financeiro converte o pedido em NF no Bling. A NF será vinculada automaticamente
// quando o sync detectar o número do pedido (PED-XXXX) na observação.
//
// dryRun=true: monta o payload e resolve contato/produtos, mas NÃO faz o POST.
//   Retorna { dry_run, payload, warnings, contact_found, items_summary } para
//   pré-visualização no front, sem nenhum efeito colateral.
async function createBlingPedido(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  orderId: string,
  dryRun = false,
  contactOverride: Record<string, any> | null = null,
  conta: ContaBling = 1,
): Promise<any> {
  // ⚠️ TODA consulta de apoio abaixo é da CONTA escolhida. Produto e contato
  // têm id próprio em cada Bling; consultar o catálogo errado emitiria a nota
  // com o produto — ou o cliente — de outra empresa.
  const C = CONTAS[conta];
  const warnings: string[] = [];

  // 1. Busca o pedido
  const { data: order, error: orderErr } = await supabaseAdmin
    .from("carboze_orders")
    .select("*")
    .eq("id", orderId)
    .single();

  if (orderErr || !order) throw new Error("Pedido não encontrado: " + orderId);

  // 2. Encontrar contato no Bling
  // Prioridade A: pedido veio do Bling — busca contato_id no bling_orders
  let blingContactId: number | null = null;
  let contactSource = "";

  if (order.external_ref?.startsWith("bling-")) {
    const blingOrderId = order.external_ref.replace("bling-", "");
    const { data: blingOrder } = await supabaseAdmin
      .from(C.tbOrders)
      .select("contato_id")
      .eq("bling_id", Number(blingOrderId))
      .maybeSingle();
    blingContactId = blingOrder?.contato_id || null;
    if (blingContactId) contactSource = "pedido original do Bling";
  }

  // Prioridade B: casa pelo DOCUMENTO (CNPJ/CPF) — é o mais confiável e evita
  // pegar o contato errado. Tenta o valor como está e só os dígitos (o Bling
  // pode ter salvo formatado ou não).
  if (!blingContactId && order.cnpj) {
    const docDigits = String(order.cnpj).replace(/\D/g, "");
    if (docDigits.length >= 11) {
      const { data: byDoc } = await supabaseAdmin
        .from(C.tbContacts)
        .select("bling_id, nome, cpf_cnpj")
        .in("cpf_cnpj", [order.cnpj, docDigits])
        .limit(1);
      blingContactId = byDoc?.[0]?.bling_id || null;
      if (blingContactId) contactSource = `CNPJ/CPF ${order.cnpj}`;

      // ── ⚠️ Mesmo documento, OUTRO nome ──────────────────────────────────
      //
      // Caso real (27/08/2026): uma venda em nome de "Miramon" foi enviada com
      // o CPF 12041277432, que no Bling pertence a "Lucas Padilha Barbosa". O
      // Bling casa o contato pelo DOCUMENTO e RENOMEIA o cadastro — Lucas virou
      // Miramon, e todos os pedidos antigos dele passaram a exibir o nome novo,
      // inclusive uma compra da Shopee de duas semanas antes.
      //
      // Não é só o card: é o cadastro de onde sai a NF. Nota com o CPF de um e
      // o nome de outro é problema fiscal.
      //
      // Aqui não dá para decidir sozinho qual dos dois nomes é o certo — pode
      // ser correção legítima de cadastro (casamento, razão social nova) ou
      // pode ser documento digitado errado. Quem sabe é quem está na tela. Por
      // isso AVISA, e avisa antes do clique.
      const nomeCadastro = String(byDoc?.[0]?.nome || "").trim();
      const nomePedido = String(order.customer_name || "").trim();
      // Reusa o normalizador que já existe no arquivo — comparar nome sem
      // tirar acento e caixa acusaria "José" contra "Jose" como pessoas
      // diferentes, e o aviso viraria ruído no primeiro dia.
      // E sem PONTUAÇÃO: "CASSIO R FLORENTINO" contra "CASSIO R. FLORENTINO"
      // é o mesmo nome, e o aviso de "renomear o cadastro" disparava por um
      // ponto (V2026110041, 27/11/2026).
      const chave = (s: string) =>
        normDiacritics(s).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
      if (blingContactId && nomeCadastro && nomePedido &&
          chave(nomeCadastro) !== chave(nomePedido)) {
        warnings.push(
          `⚠️ O documento ${order.cnpj} já está no ${C.nome} em nome de ` +
          `"${nomeCadastro}", e este pedido é de "${nomePedido}". O Bling casa o ` +
          `contato pelo DOCUMENTO: seguir assim RENOMEIA o cadastro de ` +
          `"${nomeCadastro}" para "${nomePedido}", e todos os pedidos antigos dele ` +
          `passam a exibir o nome novo. Se o documento estiver errado, corrija ` +
          `ANTES de confirmar.`,
        );
      }
    }
  }

  // Prioridade C: busca por NOME, ignorando sufixos entre parênteses/colchetes
  // (ex.: "A G AUTO PECAS (Eletro peças)" → casa com "A G AUTO PECAS" no Bling).
  if (!blingContactId && order.customer_name) {
    const baseName = String(order.customer_name)
      .replace(/\s*[([][^)\]]*[)\]]\s*/g, " ") // remove "(...)" e "[...]"
      .replace(/\s+/g, " ")
      .trim();
    const term = baseName || order.customer_name;
    const { data: contacts } = await supabaseAdmin
      .from(C.tbContacts)
      .select("bling_id, nome")
      .ilike("nome", `%${term}%`)
      .limit(1);
    blingContactId = contacts?.[0]?.bling_id || null;
    if (blingContactId) contactSource = `nome "${contacts?.[0]?.nome}"`;
  }

  // Cliente não existe no Bling → monta o cadastro pré-preenchido a partir do
  // pedido. Aqui NÃO cria — só prepara. A criação real acontece só depois que o
  // humano confere na tela e confirma (logo antes de criar o pedido, mais abaixo).
  let contactToCreate: Record<string, any> | null = null;
  if (!blingContactId) {
    // Se o financeiro editou o cadastro na tela de confirmação, usa o que ele
    // conferiu/ajustou (sanitizado); senão monta a partir do pedido.
    const { payload: cPayload, error: cErr, aviso: cAviso } = contactOverride
      ? sanitizeContactPayload(contactOverride)
      : buildContactPayload(order);
    // ⚠️ Telefone descartado vira AVISO, nunca silêncio. Sumir com o dado
    // calado é como o cadastro do Bling fica errado sem ninguém saber — e o
    // aviso aparece ANTES do clique, junto com os outros dois que a tela já
    // mostra (cliente novo, forma de pagamento).
    if (cAviso) warnings.push(cAviso);
    if (cErr) {
      // Sem documento válido não dá para cadastrar — erro claro.
      if (!dryRun) throw new Error(cErr);
      warnings.push(cErr);
    } else {
      contactToCreate = cPayload;

      // ── ⚠️ O e-mail é chave NO BLING, e não é nossa ──────────────────────
      //
      // Caso real (27/08/2026): uma venda foi criada com o e-mail de outra
      // pessoa — de propósito, porque era ela quem precisava receber a nota. O
      // Bling não criou contato novo: reaproveitou o contato que já tinha
      // aquele e-mail e o RENOMEOU. O resultado foi um pedido antigo da Shopee,
      // de "Lucas Padilha Barbosa", passando a exibir "Miramon" no card.
      //
      // E o estrago não é o nome na tela: os dois pedidos passam a apontar para
      // UM contato só. Nome, documento, endereço e telefone daquele cadastro
      // viram os do último — e é desse cadastro que sai a NF. Nota fiscal com
      // destinatário trocado é problema fiscal, não de interface.
      //
      // Não dá para mudar a regra do Bling. Dá para não pisar nela: se o
      // e-mail já pertence a um contato de OUTRO documento, ele não vai no
      // cadastro. O documento é a chave — o e-mail é um campo de contato, e
      // tratá-lo como identidade é a mesma confusão do "nome não é chave" dos
      // PDVs e do CPF que servia a vários destinatários no Melhor Envio.
      const emailNovo = String(contactToCreate.email || "").trim().toLowerCase();
      const docNovo = String(contactToCreate.numeroDocumento || "").replace(/\D/g, "");
      if (emailNovo) {
        const { data: donos } = await supabaseAdmin
          .from(C.tbContacts)
          .select("bling_id, nome, cpf_cnpj, email")
          .ilike("email", emailNovo)
          .limit(5);
        const conflito = (donos ?? []).find(
          (d: any) => String(d.cpf_cnpj || "").replace(/\D/g, "") !== docNovo,
        );
        if (conflito) {
          delete contactToCreate.email;
          warnings.push(
            `⚠️ O e-mail "${emailNovo}" já está no cadastro de "${conflito.nome}" ` +
            `(documento ${conflito.cpf_cnpj || "sem documento"}) no ${C.nome}. ` +
            `Mandá-lo aqui faria o Bling REAPROVEITAR aquele contato e renomeá-lo — ` +
            `os dois clientes passariam a dividir um cadastro só, e a NF sairia com o ` +
            `destinatário trocado. O cliente será cadastrado SEM e-mail; ajuste no ` +
            `painel do Bling depois, se precisar.`,
          );
        }
      }

      warnings.push(
        `Cliente "${order.customer_name}" não encontrado no Bling — será CADASTRADO ` +
        `com os dados${contactOverride ? " conferidos" : " do pedido"} ao confirmar.`,
      );
    }
  }

  // 3. Montar itens — tenta encontrar o produto no Bling pelo código
  const rawItems: any[] = Array.isArray(order.items) ? order.items : [];
  let blingItems: any[] = [];
  // ⚠️ O desconto das linhas de BONIFICAÇÃO, somado à parte.
  //
  // `order.discount` é o agregado dos descontos de TODAS as linhas (o
  // `/vender` grava `desconto_valor = descontoTotal + servDesconto`), e a
  // linha de bonificação carrega 100% do próprio valor como desconto. Só que
  // ela NÃO vai neste pedido — vai na remessa. Mandar o desconto inteiro sobre
  // os itens pagos subtrai um desconto cuja mercadoria não está ali.
  //
  // Medido em 25/09/2026 no V2026090081: itens pagos R$ 1.040,00, desconto do
  // pedido R$ 1.668,00 (o brinde), total enviado R$ −628,00 e o Bling recusa a
  // venda inteira:
  //     VALIDATION_ERROR — code 59
  //     "Não é possível salvar uma venda com o valor total negativo"
  // Só aparece em pedido com bonificação, que é o caso das duas notas.
  let descontoDaBonificacao = 0;
  const itemsSummary: Array<{ name: string; matched: boolean; codigo: string }> = [];

  // Fallback por LINHA: a venda pode ter sido digitada com o nome livre
  // ("CarboPRO 100ml") sem código que bata com o `codigo` do Bling. Aqui
  // pré-carrego os produtos OFICIAIS (LINHA_TO_BLING_CODIGO) para casar o item
  // pelo nome quando o código falhar — enviando o produto certo, com o nome
  // exato do Bling na NF, sem o vendedor precisar mudar nada.
  const officialCodigos = Object.values(LINHA_TO_BLING_CODIGO);
  const { data: officialProducts } = await supabaseAdmin
    .from(C.tbProducts)
    .select("bling_id, nome, codigo")
    .in("codigo", officialCodigos);
  const codigoToProduct = new Map<string, { bling_id: number; nome: string }>();
  for (const p of (officialProducts || []) as any[]) {
    codigoToProduct.set(String(p.codigo), { bling_id: p.bling_id, nome: p.nome || "" });
  }
  // Resolve a linha → produto oficial do Bling (determinístico, via mapa fixo).
  const resolveByLinha = (linha: string): { bling_id: number; nome: string } | null => {
    const cod = LINHA_TO_BLING_CODIGO[linha];
    if (!cod) return null;
    return codigoToProduct.get(cod) || null;
  };

  for (const item of rawItems) {
    const codigo: string = item.product_code || item.sku_code || "";
    let blingProductId: number | null = null;
    let blingProductName = "";

    if (codigo) {
      const { data: prod } = await supabaseAdmin
        .from(C.tbProducts)
        .select("bling_id, nome")
        .eq("codigo", codigo)
        .maybeSingle();
      blingProductId = prod?.bling_id || null;
      blingProductName = (prod as any)?.nome || "";
    }

    // Sem código casado → tenta pela linha (nome livre reconhecido como Carbo).
    if (!blingProductId) {
      const linha = carboLinhaStrict(codigo, item.name || "");
      if (linha) {
        const hit = resolveByLinha(linha);
        if (hit) { blingProductId = hit.bling_id; blingProductName = hit.nome; }
      }
    }

    if (!blingProductId) {
      warnings.push(`Produto "${item.name || codigo}" não casou com o catálogo do Bling — será enviado como descrição livre.`);
    }

    // Quando casou, mostra o nome OFICIAL do Bling (o que vai na NF).
    itemsSummary.push({
      name: (blingProductId && blingProductName) || item.name || codigo || "Produto",
      matched: !!blingProductId,
      codigo,
    });

    // ⚠️ Linha de BONIFICAÇÃO vai a ZERO, não pelo unit_price.
    //
    // O gêmeo de bonificação espelha o preço do PAI (para o orçamento mostrar
    // ao cliente o tamanho do brinde), e o desconto de 100% mora na LINHA. Mas
    // este payload só envia o desconto do PEDIDO (`pedidoPayload.desconto`) —
    // desconto de linha não é enviado. Sem este zero explícito, a bonificação
    // ia ao Bling a preço cheio e o cliente seria COBRADO pelo brinde.
    const ehBonificacao = item.is_bonificacao === true;
    if (ehBonificacao) descontoDaBonificacao += Number(item.discount_amount) || 0;

    blingItems.push({
      ...(blingProductId
        ? { produto: { id: blingProductId } }
        : { descricao: item.name || "Produto" }
      ),
      quantidade: Number(item.quantity) || 1,
      valor: ehBonificacao ? 0 : (Number(item.unit_price) || 0),
      // Marca interna, removida antes do POST — só serve para separar os dois
      // pedidos logo abaixo.
      __bonificacao: ehBonificacao,
    });

    // Modelo ANTIGO: unidades bonificadas na própria linha do produto pago.
    // Continua aqui porque pedido do histórico pode ser reenviado ao Bling.
    const bonusQty = Number(item.bonus_quantity) || 0;
    if (bonusQty > 0) {
      blingItems.push({
        ...(blingProductId
          ? { produto: { id: blingProductId } }
          : { descricao: `${item.name || "Produto"} (bonificação)` }
        ),
        quantidade: bonusQty,
        valor: 0,
      });
    }
  }

  // ⚠️ As linhas de bonificação NÃO vão no pedido pago.
  //
  // A natureza de operação é propriedade do PEDIDO no Bling, não da nota. A
  // bonificação precisa da natureza "Remessa em bonificação, doação ou brinde",
  // que não gera imposto; na natureza normal, desconto de 100% AINDA gera. Por
  // isso são dois pedidos e duas notas — misturar sai caro, literalmente.
  const itensBonificacao = blingItems.filter((i: any) => i.__bonificacao);
  blingItems = blingItems.filter((i: any) => !i.__bonificacao);
  for (const i of [...blingItems, ...itensBonificacao]) delete (i as any).__bonificacao;

  if (blingItems.length === 0 && itensBonificacao.length === 0) {
    const msg = "O pedido não possui itens para enviar ao Bling.";
    if (!dryRun) throw new Error(msg);
    warnings.push(msg);
  }

  // 4. Montar payload do pedido de venda
  const pedidoPayload: Record<string, any> = {
    contato: { id: blingContactId },
    itens: blingItems,
    data: order.sale_date || order.created_at.substring(0, 10),
    // Número do pedido (PED-XXXX / V…) na observação = chave do vínculo automático com a NF.
    // NÃO confundir com numeroPedidoCompra abaixo (que é o PO do cliente).
    // Vendedor vai junto: (a) cruzamento observação-da-NF ↔ pedido+vendedor e
    // (b) fallback de rastreio caso o banco se perca (fica gravado na própria NF).
    observacoes: [
      order.order_number,
      order.vendedor_name ? `Vendedor: ${order.vendedor_name}` : "",
      order.buyer_notes || "",
      order.general_notes || "",
    ].filter(Boolean).join(" — "),
  };

  // Nº do Pedido de Compra do CLIENTE (PO) — campo nativo do Bling, opcional.
  // É o número que o cliente gerou no sistema dele; independente do nosso order_number.
  if (order.po_number) {
    pedidoPayload.numeroPedidoCompra = String(order.po_number);
  }

  // Transporte: frete + endereço de entrega (etiqueta), em campos separados
  // (logradouro/número/bairro), revertendo a concatenação do nosso banco.
  const ship = extractOrderAddress(order);
  const hasDelivery = ship.endereco || ship.municipio || ship.cep;
  if (order.freight_type || hasDelivery) {
    pedidoPayload.transporte = {
      ...(order.freight_type ? { fretePorConta: order.freight_type === "CIF" ? 0 : 1 } : {}),
      ...(order.shipping_cost ? { frete: Number(order.shipping_cost) } : {}),
      ...(hasDelivery
        ? {
            etiqueta: {
              nome: order.customer_name || "",
              endereco: ship.endereco,
              numero: ship.numero,
              complemento: ship.complemento,
              bairro: ship.bairro,
              municipio: ship.municipio,
              uf: ship.uf,
              cep: ship.cep,
            },
          }
        : {}),
    };
  }

  // ⚠️ O desconto enviado é o do PEDIDO MENOS o que pertence às linhas de
  // bonificação, porque elas saíram deste payload. `Math.max(0, …)` porque
  // desconto negativo viraria acréscimo silencioso — e um pedido cujo desconto
  // é SÓ o do brinde fica corretamente com desconto zero.
  const descontoDoPedido = descontoSemBonificacao(order.discount, rawItems);
  if (descontoDoPedido > 0) {
    pedidoPayload.desconto = { tipo: 1, valor: descontoDoPedido };
  }

  // Pagamento: envia a forma escolhida + parcelas pro Bling (preenche a
  // "Condição de pagamento" e o campo "Forma" da parcela). Best-effort: se a
  // forma não existir no Bling, o pedido segue sem parcela (com aviso).
  const pagInfo = parsePaymentTerms(order.payment_terms || "");
  const paymentSummary: {
    escolhido: string | null; forma_bling: string | null; parcelas: number;
    // ⚠️ O total que as parcelas somam. Vai para a pré-visualização porque é
    // exatamente o número que o Bling confere — vê-lo antes de clicar é o que
    // transforma o erro 400 numa conferência.
    total_da_venda?: number;
  } = {
    escolhido: order.payment_terms || null,
    forma_bling: null,
    parcelas: 0,
  };
  // ⚠️ O total das parcelas sai do PAYLOAD, não de `order.total`.
  //
  // O Bling recusa a venda inteira quando os dois não batem:
  //
  //     VALIDATION_ERROR — code 22
  //     "O somatório do valor das parcelas difere do total da venda"
  //
  // E eles NÃO são a mesma conta. O total da venda no Bling é
  // `totalProdutos − desconto + frete` (é a forma da resposta dele, visível na
  // importação lá embaixo), enquanto `order.total` é o total do PEDIDO no nosso
  // banco. Três coisas fazem os dois divergirem:
  //
  //   1. o frete vai no payload (`transporte.frete`) e entra no total do Bling;
  //   2. o desconto do pedido idem;
  //   3. ⚠️ e principalmente: quando há BONIFICAÇÃO, as linhas do brinde saem
  //      deste pedido e vão para o segundo (a remessa) — mas `order.total`
  //      continua sendo o do pedido inteiro. Foi assim que o erro apareceu:
  //      só nos pedidos que geram duas notas.
  //
  // Derivar do que estamos mandando torna a divergência impossível por
  // construção, em vez de depender de as duas contas coincidirem.
  const totalVenda = totalDaVenda(
    blingItems, pedidoPayload.desconto?.valor, pedidoPayload.transporte?.frete);

  // ⚠️ A divergência vira AVISO, não silêncio. Se ela aparecer sem bonificação
  // no pedido, é sinal de que `order.total` está errado no nosso banco — e isso
  // é problema maior que o pagamento, porque é o número que a operação lê.
  if (Math.abs(totalVenda - Number(order.total || 0)) >= 0.01) {
    warnings.push(
      `Total do pedido no sistema (R$ ${Number(order.total || 0).toFixed(2)}) difere do ` +
      `total desta nota (R$ ${totalVenda.toFixed(2)})` +
      (itensBonificacao.length > 0
        ? " — esperado, porque a bonificação vai numa remessa separada."
        : " — CONFIRA: sem bonificação os dois deveriam bater."),
    );
  }

  // ⚠️ Total negativo FALHA AQUI, com o motivo, em vez de virar um 400 do
  // Bling. A mensagem dele ("Não é possível salvar uma venda com o valor total
  // negativo", code 59) diz o sintoma e não a causa — e a causa é sempre a
  // mesma conta, que nós temos na mão e ele não.
  if (totalVenda < 0) {
    const msg =
      `O total desta nota ficaria NEGATIVO (R$ ${totalVenda.toFixed(2)}): ` +
      `itens pagos somam R$ ${totalDaVenda(blingItems).toFixed(2)} e o desconto aplicado é ` +
      `R$ ${(pedidoPayload.desconto?.valor ?? 0).toFixed(2)}` +
      (descontoDaBonificacao > 0
        ? ` (o desconto do pedido é R$ ${Number(order.discount || 0).toFixed(2)}, dos quais ` +
          `R$ ${descontoDaBonificacao.toFixed(2)} pertencem às linhas de bonificação e saem daqui)`
        : "") +
      ". Confira o desconto do pedido antes de enviar.";
    if (!dryRun) throw new Error(msg);
    warnings.push(msg);
  }

  if (pagInfo.forma && totalVenda > 0) {
    const formaBling = await resolveBlingFormaPagamento(token, pagInfo.forma);
    if (formaBling) {
      const base = order.sale_date || (order.created_at || "").substring(0, 10);
      const sched = pagInfo.schedule.length ? pagInfo.schedule : [0];
      const total = totalVenda;
      const n = sched.length;
      pedidoPayload.parcelas = repartirParcelas(
        total, sched.map((days) => addCalendarDays(base, days)), formaBling.id);

      // ⚠️ Cinto: confere ANTES de mandar. A aritmética é testada, mas um total
      // que não fecha aqui vira um 400 do Bling que trava o faturamento — e a
      // mensagem dele não diz qual pedido nem por quê.
      const soma = somaParcelas(pedidoPayload.parcelas);
      if (Math.abs(soma - total) >= 0.01) {
        throw new Error(
          `Erro interno nas parcelas: elas somam R$ ${soma.toFixed(2)} e a venda ` +
          `é R$ ${total.toFixed(2)}. O Bling recusaria o pedido inteiro (code 22).`,
        );
      }
      paymentSummary.forma_bling = formaBling.descricao;
      paymentSummary.parcelas = n;
      paymentSummary.total_da_venda = total;
    } else {
      warnings.push(`Forma de pagamento "${order.payment_terms}" não encontrada no catálogo de formas do Bling — o pedido irá sem parcela definida.`);
    }
  }

  // ── DRY-RUN: devolve a pré-visualização sem enviar nada ──────────────────
  if (dryRun) {
    return {
      dry_run: true,
      order_number: order.order_number,
      customer_name: order.customer_name,
      contact_found: !!blingContactId,
      contact_id: blingContactId,
      contact_source: contactSource,
      // Quando o cliente não existe, devolve o cadastro que SERÁ criado ao
      // confirmar — a tela mostra tudo para o humano conferir antes.
      will_create_contact: !!contactToCreate,
      contact_to_create: contactToCreate,
      items_summary: itemsSummary,
      payment_summary: paymentSummary,
      warnings,
      payload: pedidoPayload,
    };
  }

  // ── Cliente novo: humano já confirmou na tela → cadastra no Bling agora ───
  // Feito só aqui (após todas as validações) para não deixar contato órfão se
  // algo acima falhar. O pedido logo abaixo passa a apontar para este contato.
  if (!blingContactId && contactToCreate) {
    console.log(`[bling-sync] Creating Bling contact for order ${order.order_number}`);
    const createdContact = await blingPost(token, "/contatos", contactToCreate);
    blingContactId = createdContact?.data?.id || null;
    if (!blingContactId) throw new Error("Falha ao cadastrar o cliente no Bling (sem id de retorno).");
    contactSource = "cadastrado agora a partir do sistema";
    pedidoPayload.contato = { id: blingContactId };
    // Cache local (best-effort) para casar próximos pedidos sem recriar.
    try {
      await supabaseAdmin.from(C.tbContacts).upsert({
        bling_id: blingContactId,
        nome: contactToCreate.nome || order.customer_name || "",
        tipo_pessoa: contactToCreate.tipo || null,
        cpf_cnpj: contactToCreate.numeroDocumento || null,
        ie: contactToCreate.ie || null,
        email: contactToCreate.email || null,
        telefone: contactToCreate.telefone || null,
        is_client: true,
        raw_data: createdContact?.data || null,
        synced_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: "bling_id" });
    } catch (e) {
      console.error("[bling-sync] contact cache upsert failed:", e);
    }
  }

  // 5. POST /pedidos/vendas no Bling
  console.log(`[bling-sync] Creating Bling pedido for order ${order.order_number} (contact ${blingContactId})`);
  const result = await blingPost(token, "/pedidos/vendas", pedidoPayload);

  // 6. Atualiza external_ref apenas se ainda não veio do Bling
  // ⚠️ O prefixo é o da CONTA. A ponte do Bling 2 pula o que já tem
  // `external_ref = 'bling2-<id>'`; gravar 'bling-' aqui faria o pedido voltar
  // como pedido NOVO (BLING2-…, valor cheio) e dobrar o faturamento.
  //
  // E grava `bling_conta` junto: sem ela, nada depois sabe onde consultar ou
  // cancelar a nota — o external_ref sozinho é indistinguível entre as contas
  // para o histórico já gravado.
  if (result?.data?.id) {
    await supabaseAdmin.from("carboze_orders").update({
      external_ref: `${C.refPrefix}${result.data.id}`,
      bling_conta: conta,
      updated_at: new Date().toISOString(),
    }).eq("id", orderId);
  }

  // ── 7. O SEGUNDO pedido: a remessa de bonificação ────────────────────────
  //
  // Mesmo contato, mesmo endereço, MESMO ENVIO. O que muda é a natureza da
  // operação — e é ela que faz a nota sair sem imposto sobre o brinde.
  //
  // ⚠️ Sem frete e sem desconto neste pedido. É um envio só: repetir o frete
  // aqui cobraria o transporte duas vezes, e desconto sobre valor zero não
  // significa nada.
  if (itensBonificacao.length > 0) {
    // ⚠️ FECHA quando a natureza não está configurada. Criar a remessa com a
    // natureza padrão emitiria a nota COM imposto — exatamente o que este
    // fluxo existe para evitar, e de forma silenciosa: a nota sai, ninguém
    // olha o campo, e a conta aparece no fim do mês.
    const { data: cfg } = await supabaseAdmin
      .from("carbo_config_fiscal")
      .select("valor")
      .eq("chave", C.naturezaKey)
      .maybeSingle();

    const naturezaId = Number(cfg?.valor);
    if (!cfg?.valor || !Number.isFinite(naturezaId) || naturezaId <= 0) {
      throw new Error(
        "Pedido tem bonificação, mas a natureza de operação de bonificação não está " +
        `configurada para ${C.nome}. Preencha \`${C.naturezaKey}\` em carbo_config_fiscal ` +
        "com o ID da natureza \"Remessa em bonificação, doação ou brinde\" dessa conta. " +
        "O pedido PAGO já foi criado; só a remessa de bonificação faltou.",
      );
    }

    // ⚠️ O sufixo -BON na observação faz três coisas de uma vez:
    //   1. o regex do casamento de NF acha `V2026070015` DENTRO dele sem
    //      alteração nenhuma — o vínculo existente continua funcionando;
    //   2. diz qual das duas notas é qual, na hora de gravar nas colunas;
    //   3. é a marca que o gatilho do banco usa para NÃO reimportar este
    //      pedido como um pedido novo de R$ 0,00 na esteira.
    const obsBonificacao = [
      `${order.order_number}-BON`,
      "REMESSA EM BONIFICACAO — nao cobrar",
      order.vendedor_name ? `Vendedor: ${order.vendedor_name}` : "",
    ].filter(Boolean).join(" — ");

    const payloadBonificacao: Record<string, any> = {
      contato: { id: blingContactId },
      itens: itensBonificacao,
      data: order.sale_date || order.created_at.substring(0, 10),
      naturezaOperacao: { id: naturezaId },
      observacoes: obsBonificacao,
    };

    // Endereço de entrega vai junto (é o mesmo destino), mas SEM valor de
    // frete: o transporte já foi cobrado no pedido pago.
    if (hasDelivery) {
      payloadBonificacao.transporte = {
        etiqueta: {
          nome: order.customer_name || "",
          endereco: ship.endereco,
          numero: ship.numero,
          complemento: ship.complemento,
          bairro: ship.bairro,
          municipio: ship.municipio,
          uf: ship.uf,
          cep: ship.cep,
        },
      };
    }

    if (dryRun) {
      return { ...result, bonificacao_preview: payloadBonificacao };
    }

    console.log(`[bling-sync] Creating BONIFICACAO pedido for ${order.order_number}`);
    const resultBon = await blingPost(token, "/pedidos/vendas", payloadBonificacao);

    if (resultBon?.data?.id) {
      await supabaseAdmin.from("carboze_orders").update({
        [C.colPedidoBonificacao]: resultBon.data.id,
        updated_at: new Date().toISOString(),
      }).eq("id", orderId);
    }
  }

  return result;
}

async function blingFetch(token: string, endpoint: string, page = 1, limit = 100, _retries = 0): Promise<any> {
  const MAX_RETRIES = 5;
  const separator = endpoint.includes("?") ? "&" : "?";
  const url = `${BLING_API_BASE}${endpoint}${separator}pagina=${page}&limite=${limit}`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (response.status === 429) {
    if (_retries >= MAX_RETRIES) {
      throw new Error(`Bling API rate limit exceeded after ${MAX_RETRIES} retries for ${endpoint}`);
    }
    const waitMs = Math.min(1000 * Math.pow(2, _retries), 10000);
    console.log(`[bling-sync] Rate limited (429), retry ${_retries + 1}/${MAX_RETRIES} after ${waitMs}ms`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return blingFetch(token, endpoint, page, limit, _retries + 1);
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(`Bling API error ${response.status}: ${JSON.stringify(errorData)}`);
  }

  return response.json();
}

async function syncProducts(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  let page = 1;
  let totalSynced = 0;
  let totalFailed = 0;
  let hasMore = true;

  while (hasMore) {
    const data = await blingFetch(token, "/produtos", page, 100);
    const products = data.data || [];

    if (products.length === 0) {
      hasMore = false;
      break;
    }

    for (const product of products) {
      try {
        await supabaseAdmin.from("bling_products").upsert(
          {
            bling_id: product.id,
            nome: product.nome || "",
            codigo: product.codigo || null,
            preco: product.preco || 0,
            tipo: product.tipo || null,
            situacao: product.situacao || null,
            formato: product.formato || null,
            unidade: product.unidade || null,
            peso_liquido: product.pesoLiquido || null,
            peso_bruto: product.pesoBruto || null,
            gtin: product.gtin || null,
            gtin_embalagem: product.gtinEmbalagem || null,
            raw_data: product,
            synced_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "bling_id" }
        );
        totalSynced++;
      } catch (e) {
        console.error("Failed to upsert product:", e);
        totalFailed++;
      }
    }

    // Rate limiting: max 3 req/s
    await new Promise((resolve) => setTimeout(resolve, 350));
    page++;

    if (products.length < 100) hasMore = false;
  }

  // Update log
  await supabaseAdmin
    .from("bling_sync_log")
    .update({ records_synced: totalSynced, records_failed: totalFailed })
    .eq("id", logId);

  return { synced: totalSynced, failed: totalFailed };
}

async function syncVariacoes(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  // Buscar apenas produtos com formato "V" (com variações) na tabela bling_products
  const { data: varProducts, error: varErr } = await supabaseAdmin
    .from("bling_products")
    .select("bling_id, nome")
    .eq("formato", "V");

  if (varErr || !varProducts?.length) {
    console.log("[bling-sync:variacoes] No variable products found or error:", varErr?.message);
    await supabaseAdmin.from("bling_sync_log")
      .update({ records_synced: 0, records_failed: 0 }).eq("id", logId);
    return { synced: 0, failed: 0 };
  }

  console.log(`[bling-sync:variacoes] Syncing variations for ${varProducts.length} variable products`);
  let totalSynced = 0, totalFailed = 0;

  for (const prod of varProducts) {
    try {
      // GET /produtos/{id}/variacoes — returns all variations for this product
      const data = await blingFetch(token, `/produtos/${prod.bling_id}/variacoes`, 1, 100);
      const variacoes: any[] = data.data || [];

      for (const v of variacoes) {
        await supabaseAdmin.from("bling_product_variations").upsert(
          {
            bling_product_id: prod.bling_id,
            bling_variacao_id: v.id,
            nome: v.nome || null,
            codigo: v.codigo || null,
            preco: v.preco != null ? Number(v.preco) : null,
            estoque_atual: v.estoque?.saldoVirtualTotal != null
              ? Number(v.estoque.saldoVirtualTotal) : 0,
            raw_data: v,
            synced_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "bling_product_id,bling_variacao_id" }
        );
        totalSynced++;
      }

      // Rate limit: 3 req/s
      await new Promise((resolve) => setTimeout(resolve, 350));
    } catch (e) {
      console.error(`[bling-sync:variacoes] Failed for product ${prod.bling_id}:`, e);
      totalFailed++;
    }
  }

  await supabaseAdmin.from("bling_sync_log")
    .update({ records_synced: totalSynced, records_failed: totalFailed }).eq("id", logId);

  console.log(`[bling-sync:variacoes] Done. Synced: ${totalSynced}, Failed: ${totalFailed}`);
  return { synced: totalSynced, failed: totalFailed };
}

async function syncContacts(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  let page = 1;
  let totalSynced = 0;
  let totalFailed = 0;
  let hasMore = true;

  // Step 1: Sync all contacts (general pass)
  while (hasMore) {
    const data = await blingFetch(token, "/contatos", page, 100);
    const contacts = data.data || [];

    if (contacts.length === 0) {
      hasMore = false;
      break;
    }

    for (const contact of contacts) {
      try {
        await supabaseAdmin.from("bling_contacts").upsert(
          {
            bling_id: contact.id,
            nome: contact.nome || "",
            fantasia: contact.fantasia || null,
            tipo_pessoa: contact.tipoPessoa || null,
            cpf_cnpj: contact.numeroDocumento || null,
            ie: contact.ie || null,
            email: contact.email || null,
            telefone: contact.telefone || null,
            celular: contact.celular || null,
            tipo_contato: "",
            situacao: contact.situacao || null,
            is_supplier: false,
            is_client: false,
            raw_data: contact,
            synced_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "bling_id" }
        );
        totalSynced++;
      } catch (e) {
        console.error("Failed to upsert contact:", e);
        totalFailed++;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 350));
    page++;
    if (contacts.length < 100) hasMore = false;
  }

  // Step 2: Mark suppliers — tipoContato=F (Fornecedor)
  console.log("[bling-sync] Identifying suppliers via tipoContato=F...");
  const supplierIds: number[] = [];
  let sPage = 1, sHasMore = true;
  while (sHasMore) {
    try {
      const data = await blingFetch(token, "/contatos?tipoContato=F", sPage, 100);
      const contacts = data.data || [];
      if (!contacts.length) { sHasMore = false; break; }
      for (const c of contacts) supplierIds.push(Number(c.id));
      sPage++;
      if (contacts.length < 100) sHasMore = false;
      await new Promise((r) => setTimeout(r, 300));
    } catch (e) {
      console.error("[bling-sync] Failed to fetch supplier contacts:", e);
      sHasMore = false;
    }
  }
  if (supplierIds.length > 0) {
    for (let i = 0; i < supplierIds.length; i += 100) {
      const batch = supplierIds.slice(i, i + 100);
      await supabaseAdmin.from("bling_contacts")
        .update({ is_supplier: true, tipo_contato: "Fornecedor", updated_at: new Date().toISOString() })
        .in("bling_id", batch);
    }
    console.log(`[bling-sync] Marked ${supplierIds.length} contacts as suppliers.`);
  }

  // Step 3: Mark clients — tipoContato=C (Cliente)
  console.log("[bling-sync] Identifying clients via tipoContato=C...");
  const clientIds: number[] = [];
  let cPage = 1, cHasMore = true;
  while (cHasMore) {
    try {
      const data = await blingFetch(token, "/contatos?tipoContato=C", cPage, 100);
      const contacts = data.data || [];
      if (!contacts.length) { cHasMore = false; break; }
      for (const c of contacts) clientIds.push(Number(c.id));
      cPage++;
      if (contacts.length < 100) cHasMore = false;
      await new Promise((r) => setTimeout(r, 300));
    } catch (e) {
      console.error("[bling-sync] Failed to fetch client contacts:", e);
      cHasMore = false;
    }
  }
  if (clientIds.length > 0) {
    for (let i = 0; i < clientIds.length; i += 100) {
      const batch = clientIds.slice(i, i + 100);
      await supabaseAdmin.from("bling_contacts")
        .update({ is_client: true, updated_at: new Date().toISOString() })
        .in("bling_id", batch);
    }
    console.log(`[bling-sync] Marked ${clientIds.length} contacts as clients.`);
  }

  await supabaseAdmin
    .from("bling_sync_log")
    .update({ records_synced: totalSynced, records_failed: totalFailed })
    .eq("id", logId);

  return { synced: totalSynced, failed: totalFailed };
}

// ── SKU code / product name → CarboHub linha mapping ───────────────────────
const SKU_TO_LINHA: Record<string, string> = {
  "SKU-CZ100": "carboze_100ml",
  "CZ100": "carboze_100ml",
  "SKU-CZ1L": "carboze_1l",
  "CZ1L": "carboze_1l",
  "SKU-CZSC10": "carboze_sache_10ml",
  "CZSC10": "carboze_sache_10ml",
  "SKU-CP100": "carbopro",
  "CP100": "carbopro",
  "SKU-VAPT70": "carbovapt",
  "VAPT70": "carbovapt",
};

function detectLinhaFromName(name: string): string {
  const n = (name || "").toLowerCase();
  if (n.includes("sach") || (n.includes("10ml") && !n.includes("100ml"))) return "carboze_sache_10ml";
  if (n.includes(" 1l") || n.includes("1 l") || n.includes("1l ")) return "carboze_1l";
  if (n.includes("carbopro") || n.includes("pro ") || n.includes("pro-")) return "carbopro";
  if (n.includes("vapt") || n.includes("servi")) return "carbovapt";
  return "carboze_100ml";
}

// ── Linha do produto Carbo → código OFICIAL do produto no catálogo do Bling ────
// O catálogo do Bling é bagunçado (nomes duplicados, rótulos, kits, códigos
// nulos), então NÃO dá pra casar por nome com segurança. Este mapa fixa qual é
// o produto correto por linha — o mesmo que sai nas NFs (nome fiscal formal).
// Ajustar aqui se o produto oficial de alguma linha mudar no Bling.
const LINHA_TO_BLING_CODIGO: Record<string, string> = {
  "carbopro":           "072", // CARBOPRO ESTABILIZADOR E OTIMIZADOR 100ML
  "carboze_100ml":      "035", // CARBOZÉ ESTABILIZADOR E OTIMIZADOR 100ML
  "carboze_1l":         "034", // CARBOZÉ ESTABILIZADOR E OTIMIZADOR 1 L
  "carboze_sache_10ml": "084", // CARBOZÉ SACHÊ 10ML
  // carbovapt: sem produto formal cadastrado no catálogo ainda → descrição livre.
};

// Detecção ESTRITA de linha (código OU nome) — só retorna linha quando o item é
// reconhecidamente um produto Carbo. Para o resto retorna null (evita bucketar
// item qualquer no default "carboze_100ml"). Usada para casar item de venda ↔
// catálogo do Bling sem chutar produto errado.
function carboLinhaStrict(codigo: string, name: string): string | null {
  const byCode = SKU_TO_LINHA[(codigo || "").toUpperCase().trim()];
  if (byCode) return byCode;
  const n = (name || "").toLowerCase();
  // Precisa parecer um produto Carbo (marca/linha) para entrar no casamento.
  if (!/\bcarbo/.test(n) && !n.includes("carboz") && !n.includes("vapt")) return null;
  return detectLinhaFromName(name);
}

// Bling situacao → CarboHub status
function mapBlingStatus(situacaoId: number | null, situacaoValor: string | null): string {
  const valor = (situacaoValor || "").toLowerCase();
  if (situacaoId === 9 || valor.includes("atendido")) return "delivered";
  if (situacaoId === 12 || valor.includes("cancelado")) return "cancelled";
  if (valor.includes("enviado") || valor.includes("expedido") || valor.includes("transporte")) return "shipped";
  if (situacaoId === 17 || valor.includes("verificado") || valor.includes("faturado")) return "invoiced";
  if (situacaoId === 15 || valor.includes("andamento") || valor.includes("confirmado")) return "confirmed";
  return "pending";
}

// Etapa do Rastreio coerente com o status. Pedido NASCIDO no Bling nunca passa
// pelo kanban do Ops — ninguém arrasta o card —, então sem isto ele fica preso
// no padrão 'nova_venda' da coluna para sempre, inclusive já entregue.
//
// ⚠️ Só vale para pedido BLING-*. Venda manual ('V…') que ganhou external_ref ao
// ir pro Bling emitir NF TEM etapa de verdade, tocada pelo Ops — sobrescrever
// ali apagaria o trabalho de quem arrastou o card.
//
// Mesmo mapa do backfill de 20260630120000_carboze_orders_fulfillment_stage.
function estagioDoStatus(status: string): string {
  switch (status) {
    case "delivered": return "entregue";
    case "shipped":   return "em_transporte";
    case "invoiced":  return "separado";
    case "confirmed": return "separacao_pendente";
    case "cancelled": return "cancelado";
    default:          return "nova_venda";
  }
}

// ── syncStock: busca saldo de estoque por produto (lotes de 40) ────────────
async function syncStock(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  const { data: products } = await supabaseAdmin.from("bling_products").select("bling_id");
  if (!products?.length) {
    console.log("[bling-sync] No products to sync stock for. Run products sync first.");
    return { synced: 0, failed: 0 };
  }
  const blingIds = products.map((p: any) => p.bling_id);
  const BATCH_SIZE = 40;
  let totalSynced = 0, totalFailed = 0;

  for (let i = 0; i < blingIds.length; i += BATCH_SIZE) {
    const batch = blingIds.slice(i, i + BATCH_SIZE);
    try {
      const data = await blingFetch(token, `/estoques?idsProdutos=${batch.join(",")}`, 1, 100);
      for (const est of (data.data || [])) {
        const produtoId = est.produto?.id;
        if (!produtoId) continue;
        try {
          await supabaseAdmin.from("bling_products").update({
            estoque_atual: Number(est.saldoFisico) || 0,
            estoque_reservado: Number(est.saldoVirtualReservado) || 0,
            estoque_synced_at: new Date().toISOString(),
          }).eq("bling_id", produtoId);
          totalSynced++;
        } catch (e) {
          console.error("[bling-sync] stock update failed for product", produtoId, ":", e);
          totalFailed++;
        }
      }
    } catch (e) {
      console.error("[bling-sync] stock batch fetch failed:", e);
      totalFailed += batch.length;
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  await supabaseAdmin.from("bling_sync_log")
    .update({ records_synced: totalSynced, records_failed: totalFailed }).eq("id", logId);
  return { synced: totalSynced, failed: totalFailed };
}

// Situação da NF-e no Bling v3 (código numérico → rótulo legível)
const NFE_SITUACAO_LABELS: Record<string, string> = {
  "1": "Pendente",
  "2": "Cancelada",
  "3": "Aguardando recibo",
  "4": "Rejeitada",
  "5": "Autorizada",
  "6": "Emitida DANFE",
  "7": "Registrada",
  "8": "Aguardando protocolo",
  "9": "Denegada",
  "10": "Consulta situação",
  "11": "Bloqueada",
};

function nfeSituacaoLabel(situacao: unknown): string | null {
  if (situacao == null) return null;
  // pode vir como número (6), string ("6") ou objeto ({ valor: 6 } / { valor: "Autorizada" })
  const raw = typeof situacao === "object"
    ? (situacao as any).valor ?? (situacao as any).id
    : situacao;
  if (raw == null) return null;
  const key = String(raw);
  // se já vier um texto (não-numérico), mantém
  if (!/^\d+$/.test(key)) return key;
  return NFE_SITUACAO_LABELS[key] || `Situação ${key}`;
}

// Extrai o CNPJ/CPF do contato da NF, tentando os vários nomes de campo do Bling
function extractContatoDoc(contato: any): string | null {
  if (!contato) return null;
  return contato.numeroDocumento || contato.cpfCnpj || contato.cnpj || contato.cpf || null;
}

// Extrai o valor total da NF, tentando os vários nomes de campo do Bling
function extractValorNota(d: any): number | null {
  const v = d?.valorNota ?? d?.valorTotal ?? d?.valor ?? d?.total;
  return v != null ? Number(v) : null;
}

// ── Resolução da observação (nº do pedido V… / PED-…) ──────────────────────
// O código do pedido fica em "Dados adicionais / Observações" do DANFE. O JSON
// do detalhe do Bling NEM SEMPRE traz esse texto (ou traz com outro nome), mas
// o XML SEMPRE traz — é dele que o DANFE é renderizado, na tag <infAdic><infCpl>.
// Por isso a resolução tenta, em ordem: (1) campos diretos do JSON, (2) varredura
// profunda do JSON, (3) o XML (fonte de verdade). Assim o casamento automático
// funciona para 100% das NFs autorizadas, sem depender do formato do JSON.
const OBS_CODE_REGEX = /(V\d{10}|PED-\d{4}-\d{5})/i;

// Decodifica as entidades XML básicas que aparecem em <infCpl> (&amp; etc.).
function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

// Varre qualquer valor string na árvore do objeto procurando o código do pedido.
function deepFindCode(obj: any, depth = 0): string | null {
  if (obj == null || depth > 6) return null;
  if (typeof obj === "string") return OBS_CODE_REGEX.test(obj) ? obj : null;
  if (typeof obj !== "object") return null;
  for (const v of Object.values(obj)) {
    const found = deepFindCode(v, depth + 1);
    if (found) return found;
  }
  return null;
}

// Baixa o XML da NF e extrai as informações complementares (<infCpl>) e de fisco
// (<infAdFisco>) — onde mora a observação com o nº do pedido e o vendedor.
async function extractObsFromXml(xmlUrl: string): Promise<string | null> {
  try {
    const res = await fetch(xmlUrl);
    if (!res.ok) return null;
    const xml = await res.text();
    const parts: string[] = [];
    const cpl   = xml.match(/<infCpl>([\s\S]*?)<\/infCpl>/i);
    const fisco = xml.match(/<infAdFisco>([\s\S]*?)<\/infAdFisco>/i);
    if (cpl?.[1])   parts.push(decodeXmlEntities(cpl[1].trim()));
    if (fisco?.[1]) parts.push(decodeXmlEntities(fisco[1].trim()));
    const joined = parts.join(" ").trim();
    return joined || null;
  } catch (e) {
    console.error("[bling-sync] extractObsFromXml failed:", e);
    return null;
  }
}

// Resolve a observação da NF a partir do detalhe do Bling (+ XML como fallback).
async function resolveNfeObs(d: any, xmlUrl?: string | null): Promise<string | null> {
  // 1. Campos diretos do JSON (às vezes string, às vezes objeto aninhado).
  let obs: any = d?.informacoesAdicionais ?? d?.observacoes ?? null;
  if (obs && typeof obs === "object") {
    obs = obs.informacoesAdicionaisContribuinte
      || obs.informacoesComplementares
      || obs.informacoesAdicionaisContribuente
      || null;
  }
  if (typeof obs === "string" && OBS_CODE_REGEX.test(obs)) return obs;

  // 2. Varredura profunda do JSON (campo pode ter outro nome/aninhamento).
  const deep = deepFindCode(d);
  if (deep) return deep;

  // 3. XML — fonte de verdade do DANFE; SEMPRE tem <infCpl> quando emitido pelo sistema.
  const link = xmlUrl || d?.xml || d?.linkXml || d?.linkXML || null;
  if (link) {
    const fromXml = await extractObsFromXml(link);
    if (fromXml) return fromXml;
  }

  // 4. Fallback: qualquer texto de observação do JSON, mesmo sem código.
  return typeof obs === "string" ? obs : null;
}

// ── syncNFe: busca notas fiscais emitidas do Bling ─────────────────────────
// Passo 1: lista + upsert básico
// Passo 2: busca detalhe (observação + valor + CNPJ + situação) para NFs sem detalhe
// Passo 3: cruzamento automático por código PED-AAAA-NNNNN na observação
async function syncNFe(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  let page = 1, totalSynced = 0, totalFailed = 0, hasMore = true;
  // Marca o início: tudo que a LISTA tocar nesta rodada fica com synced_at
  // maior que isto. O que sobrar para trás é justamente o que sumiu da lista.
  const inicioDaRodada = new Date().toISOString();

  // ── Passo 1: lista ────────────────────────────────────────────────────────
  while (hasMore) {
    const data = await blingFetch(token, "/nfe", page, 100);
    const nfes = data.data || [];
    if (!nfes.length) { hasMore = false; break; }
    for (const nf of nfes) {
      try {
        const contato = nf.contato || {};
        // IMPORTANTE: a lista do Bling NÃO traz valor_total nem contato_cnpj.
        // Esses dois campos são preenchidos SÓ no Passo 2 (detalhe) e por isso são
        // omitidos aqui — senão o upsert os sobrescreveria com null a cada sync,
        // apagando o que o detalhe já preencheu.
        await supabaseAdmin.from("bling_nfe").upsert({
          bling_id:     nf.id,
          numero:       nf.numero ? String(nf.numero) : null,
          serie:        nf.serie  ? String(nf.serie)  : null,
          chave_acesso: nf.chaveAcesso || null,
          data_emissao: nf.dataEmissao || null,
          contato_nome: contato.nome || null,
          situacao:     nfeSituacaoLabel(nf.situacao),
          xml_url:      nf.xml  || null,
          pdf_url:      nf.pdf  || null,
          raw_data:     nf,
          synced_at:    new Date().toISOString(),
          updated_at:   new Date().toISOString(),
        }, { onConflict: "bling_id" });
        totalSynced++;
      } catch (e) {
        console.error("[bling-sync] NFe upsert error:", e);
        totalFailed++;
      }
    }
    await new Promise((r) => setTimeout(r, 350));
    page++;
    if (nfes.length < 100) hasMore = false;
  }

  // ── Passo 1b: as que SUMIRAM da lista ─────────────────────────────────────
  //
  // ⚠️ O endpoint /nfe NÃO devolve nota cancelada. Quando o Bling cancela, a
  // nota simplesmente desaparece da listagem — e o sync interpretava esse
  // sumiço como "nada mudou", deixando a situação congelada em "Emitida
  // DANFE" para sempre. Foi assim que uma nota cancelada continuou contando
  // como faturamento: a última vez que o sistema a viu, ela ainda era válida.
  //
  // O detalhe (/nfe/{id}) FUNCIONA para nota cancelada. Então: quem ficou
  // para trás nesta rodada é reconsultado um a um.
  //
  // O filtro de situação é o que faz isto convergir: nota já sabidamente
  // inválida não precisa ser reconsultada nunca mais. Sem ele, toda nota
  // cancelada voltaria a ser buscada de hora em hora, para sempre.
  try {
    const { data: sumidas } = await supabaseAdmin
      .from("bling_nfe")
      .select("id, bling_id, numero, situacao")
      .lt("synced_at", inicioDaRodada)
      .not("situacao", "in", '("Cancelada","Denegada","Rejeitada","Bloqueada")')
      .order("synced_at", { ascending: false })
      .limit(40);   // teto de tempo: 40 × 350ms ≈ 14s

    for (const nf of (sumidas || [])) {
      try {
        const detail = await blingFetch(token, `/nfe/${nf.bling_id}`, 1, 1);
        const d = detail.data || {};
        const situ = nfeSituacaoLabel(d.situacao);
        if (situ && situ !== nf.situacao) {
          console.log(`[bling-sync] NF ${nf.numero}: ${nf.situacao} → ${situ} (sumiu da lista)`);
        }
        await supabaseAdmin.from("bling_nfe").update({
          situacao:   situ ?? nf.situacao,
          raw_data:   d,
          synced_at:  new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }).eq("id", nf.id);
        totalSynced++;
      } catch (e) {
        // Nota que o Bling não devolve nem por id: pode ter sido excluída de
        // vez. Não é falha do sync — registra e segue.
        console.error(`[bling-sync] detalhe da NF sumida ${nf.numero} falhou:`, e);
      }
      await new Promise((r) => setTimeout(r, 350));
    }
  } catch (e) {
    // Reconsulta é complemento: se ela falhar, o sync da lista continua valendo.
    console.error("[bling-sync] etapa de NFs sumidas falhou:", e);
  }

  // ── Passo 2: enriquecer com detalhe (observação + valor + CNPJ + situação) ─
  // A lista do Bling NÃO traz valor nem CNPJ — só o detalhe (GET /nfe/{id}) traz.
  // Cap: 150 NFs por execução para não estourar o timeout de 150s do edge function.
  // O cron chama sync periodicamente, então o histórico é enriquecido em rodadas.
  const { data: needsDetail } = await supabaseAdmin
    .from("bling_nfe")
    .select("id, bling_id, xml_url")
    .is("informacoes_adicionais", null)
    .in("match_status", ["pending"])
    .limit(150);

  let enriched = 0;
  for (const nf of (needsDetail || [])) {
    try {
      const detail = await blingFetch(token, `/nfe/${nf.bling_id}`, 1, 1);
      const d = detail.data || {};
      // Observação (nº do pedido V…) do JSON ou, se faltar, do XML (fonte de verdade).
      const obs = await resolveNfeObs(d, d.xml || nf.xml_url);

      const update: Record<string, any> = {
        informacoes_adicionais: obs,
        // match_status só avança depois do matching (passo 3); se obs for null → no_code
        match_status: obs === null ? "no_code" : "pending",
        raw_data: d,  // detalhe é mais rico que a lista — guarda para uso futuro
        updated_at: new Date().toISOString(),
      };
      // Backfill dos campos que só existem no detalhe
      const valor = extractValorNota(d);
      const cnpj  = extractContatoDoc(d.contato);
      const situ  = nfeSituacaoLabel(d.situacao);
      if (valor != null) update.valor_total  = valor;
      if (cnpj)          update.contato_cnpj  = cnpj;
      if (situ)          update.situacao      = situ;
      if (d.contato?.nome) update.contato_nome = d.contato.nome;
      if (d.chaveAcesso)   update.chave_acesso = d.chaveAcesso;

      await supabaseAdmin.from("bling_nfe").update(update).eq("id", nf.id);
      enriched++;
    } catch (e) {
      console.error(`[bling-sync] NFe detail fetch failed for bling_id ${nf.bling_id}:`, e);
      totalFailed++;
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  console.log(`[bling-sync] NFe detail enrichment: ${enriched} processed`);

  // ── Passo 2b: re-checar NFs "no_code" recentes (N1) ───────────────────────
  // NF emitida SEM o nº do pedido vira "no_code". Se o financeiro adicionar o
  // PED na NF dentro do Bling DEPOIS, a observação no nosso banco fica velha e
  // a NF nunca re-vinculava sozinha. Aqui re-buscamos o detalhe de um lote
  // pequeno e RECENTE (rotativo, mais antigas primeiro) e devolvemos para
  // "pending" quando há observação — o Passo 3 reavalia. Filtro por data + cap
  // mantêm o custo de API baixo (não varre todo o histórico a cada execução).
  const noCodeCutoff = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000)
    .toISOString().split("T")[0];
  const { data: recheckNoCode } = await supabaseAdmin
    .from("bling_nfe")
    .select("id, bling_id, xml_url")
    .eq("match_status", "no_code")
    .gte("data_emissao", noCodeCutoff)
    .order("updated_at", { ascending: true })
    .limit(30);

  let rechecked = 0;
  for (const nf of (recheckNoCode || [])) {
    try {
      const detail = await blingFetch(token, `/nfe/${nf.bling_id}`, 1, 1);
      const d = detail.data || {};
      const obs = await resolveNfeObs(d, d.xml || nf.xml_url);
      await supabaseAdmin.from("bling_nfe").update({
        informacoes_adicionais: obs,
        // volta para "pending" só se há observação para reavaliar; senão segue no_code
        match_status: obs ? "pending" : "no_code",
        updated_at: new Date().toISOString(),
      }).eq("id", nf.id);
      rechecked++;
    } catch (e) {
      console.error(`[bling-sync] no_code recheck failed for bling_id ${nf.bling_id}:`, e);
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  if (rechecked > 0) console.log(`[bling-sync] NFe no_code recheck: ${rechecked} reprocessed`);

  // ── Passo 2c: backfill de observação de TODAS as NFs (inclusive manual/matched) ─
  // Passo 2/2b só leem o detalhe de NFs pending/no_code. As já vinculadas à mão
  // (manual) ou casadas ficavam com informacoes_adicionais VAZIO, mesmo o XML
  // tendo o texto — por isso a observação só existia no banco para uma NF.
  // Aqui lemos o detalhe + XML de QUALQUER NF que ainda esteja sem observação e
  // preenchemos, SEM tocar em match_status nem order_id (não desfaz vínculo
  // manual). Garante que a leitura funciona para o histórico inteiro e deixa a
  // observação disponível em todo o sistema. Guardamos '' quando o XML não tem
  // observação, pra a NF não ser re-buscada infinitamente.
  const { data: needsObsBackfill } = await supabaseAdmin
    .from("bling_nfe")
    .select("id, bling_id, xml_url")
    .is("informacoes_adicionais", null)
    .not("match_status", "in", "(pending,no_code)")
    .order("data_emissao", { ascending: false })
    .limit(40);   // lote pequeno no cron (não estourar 150s); o grosso vai no entity nfe_backfill

  let backfilled = 0;
  for (const nf of (needsObsBackfill || [])) {
    try {
      const detail = await blingFetch(token, `/nfe/${nf.bling_id}`, 1, 1);
      const d = detail.data || {};
      const obs = await resolveNfeObs(d, d.xml || nf.xml_url);
      const pdfLink = d.pdf || d.linkPDF || d.linkPdf || d.linkDanfe || d.danfe || d.link || null;
      const upd: Record<string, any> = {
        informacoes_adicionais: obs ?? "",   // '' = lida, sem observação
        raw_data: d,
        updated_at: new Date().toISOString(),
      };
      if (d.xml)  upd.xml_url = d.xml;
      if (pdfLink) upd.pdf_url = pdfLink;
      const valor = extractValorNota(d);
      if (valor != null) upd.valor_total = valor;
      // ⚠️ A SITUAÇÃO TEM DE VIR JUNTO. Este bloco grava o `raw_data` fresco
      // do detalhe e, sem esta linha, deixava a coluna `situacao` com o valor
      // ANTIGO — o JSON dizia "2" (Cancelada) e a coluna seguia "Emitida
      // DANFE". Tudo que lê situação (métrica, fila de faturamento, aviso)
      // acreditava numa nota cancelada como se fosse válida.
      const situBackfill = nfeSituacaoLabel(d.situacao);
      if (situBackfill) upd.situacao = situBackfill;
      // NÃO mexe em match_status/order_id — preserva o vínculo manual.
      await supabaseAdmin.from("bling_nfe").update(upd).eq("id", nf.id);
      backfilled++;
    } catch (e) {
      console.error(`[bling-sync] NFe obs backfill failed for bling_id ${nf.bling_id}:`, e);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  if (backfilled > 0) console.log(`[bling-sync] NFe obs backfill: ${backfilled} processed`);

  // ── Passo 3: cruzamento automático ────────────────────────────────────────
  const matched = await matchNFesToOrders(supabaseAdmin);
  console.log(`[bling-sync] NFe matching: ${matched.matched} matched, ${matched.invalid} invalid`);

  await supabaseAdmin.from("bling_sync_log")
    .update({ records_synced: totalSynced, records_failed: totalFailed }).eq("id", logId);
  return { synced: totalSynced, failed: totalFailed };
}

// ── matchNFesToOrders: cruzamento por PED-AAAA-NNNNN na observação ──────────
// Lê todas as NFs com status pending (têm informacoes_adicionais mas não foram cruzadas)
// e tenta vincular ao pedido. Também re-tenta invalid_code (caso pedido seja cadastrado
// depois da NF).
async function matchNFesToOrders(
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<{ matched: number; invalid: number }> {
  const { data: nfes } = await supabaseAdmin
    .from("bling_nfe")
    .select("id, bling_id, chave_acesso, numero, informacoes_adicionais, raw_data")
    .in("match_status", ["pending", "invalid_code"])
    .not("informacoes_adicionais", "is", null);

  // ── Quais naturezas são de bonificação ────────────────────────────────────
  //
  // ⚠️ Casa por PADRÃO de chave (`%natureza_bonificacao%`), nunca por lista de
  // nomes: já são duas contas (`bling1_`, `bling2_`) e a terceira entraria com
  // nome novo. Lista escrita no código é mais uma cópia de cadastro, e divergir
  // dela não dá erro — dá nota caindo na coluna errada. É a mesma régua que o
  // `carbo_natureza_e_bonificacao` usa para o faturamento: UM sinal para as
  // duas decisões, em vez de dois que podem discordar.
  const { data: cfgBon } = await supabaseAdmin
    .from("carbo_config_fiscal")
    .select("valor")
    .like("chave", "%natureza_bonificacao%");
  const NATUREZAS_BONIFICACAO = new Set(
    (cfgBon ?? []).map((c: { valor: string }) => String(c.valor).trim()).filter(Boolean),
  );
  if (NATUREZAS_BONIFICACAO.size === 0) {
    // ⚠️ Não aborta. Sem natureza configurada a detecção volta a ser só o
    // sufixo — o comportamento de antes, que é ruim mas conhecido. Falhar aqui
    // pararia o casamento de TODAS as notas por causa de um cadastro faltando.
    console.warn("[bling-sync] nenhuma natureza de bonificacao configurada — detecção cai no sufixo -BON");
  }

  let matched = 0, invalid = 0;
  // Regex tolerante (case-insensitive), em qualquer posição da observação:
  //  • V AAAA MM XXXX  (novo formato nativo, ex.: V2026070001)
  //  • PED-AAAA-NNNNN  (formato legado — mantido para casar NFs antigas)
  const PED_REGEX = /(V\d{6}\d{4}|PED-\d{4}-\d{5})/i;

  for (const nf of (nfes || [])) {
    const obs = nf.informacoes_adicionais || "";
    const codeMatch = obs.match(PED_REGEX);

    if (!codeMatch) {
      await supabaseAdmin.from("bling_nfe").update({
        match_status: "no_code",
        match_error: null,
        updated_at: new Date().toISOString(),
      }).eq("id", nf.id);
      continue;
    }

    const orderNumber = codeMatch[0].toUpperCase();
    const { data: order } = await supabaseAdmin
      .from("carboze_orders")
      .select("id, order_number")
      .eq("order_number", orderNumber)
      .maybeSingle();

    if (!order) {
      await supabaseAdmin.from("bling_nfe").update({
        match_status: "invalid_code",
        match_error: `Pedido ${orderNumber} não encontrado no sistema`,
        updated_at: new Date().toISOString(),
      }).eq("id", nf.id);
      invalid++;
      continue;
    }

    // Vínculo encontrado — atualiza bling_nfe
    await supabaseAdmin.from("bling_nfe").update({
      order_id: order.id,
      matched_order_number: order.order_number,
      match_status: "matched",
      match_error: null,
      updated_at: new Date().toISOString(),
    }).eq("id", nf.id);

    // ⚠️ Qual das duas notas é esta? A NATUREZA responde — não a observação.
    //
    // ── Por que o sufixo `-BON` foi abandonado (medido em 22/09/2026) ───────
    //
    // O desenho original mandava `<numero>-BON` na observação do pedido de
    // remessa e esperava que a NF herdasse o texto. **Ele não herda.** O Bling
    // substitui a observação pelo texto fiscal padrão da natureza e o número do
    // pedido reaparece no fim, em formatos variados, sem o sufixo:
    //
    //   REMESSA DE MERCADORIA EM BONIFICACAO,CONCEDIDA…COBRANCA.V2026090052 -
    //   …COBRANCA. V2026090044 Vendedor: Weider Moura
    //   …COBRANCA. <br />V2026080089-Vendedor: Weider Moura
    //
    // Resultado medido: em 14 pedidos com remessa criada, `-BON` apareceu em
    // ZERO notas. A detecção nunca disparou, `bling_nf_bonificacao_id` ficou
    // nulo em 100% dos casos — e, pior, quando as duas notas casavam com o
    // mesmo pedido, **qual delas ficava em `bling_nf_id` virava sorteio**,
    // decidido pela ordem em que o sync as encontrava. Sete pedidos deram
    // sorte; no `V2026090052` a nota de bonificação (R$ 208,80) substituiu a
    // de venda (R$ 2.088,00) — e o pedido inteiro caiu do faturamento, porque
    // a régua da natureza, corretamente, exclui nota de bonificação.
    //
    // O próprio comentário anterior previa esse modo de falha. O que faltava
    // era um sinal que não dependesse de o Bling repassar texto nosso.
    //
    // ⚠️ A natureza é esse sinal: vem em 100% das notas (medido: 828/828 e
    // 369/369), é cadastro do Bling e já está configurada nas duas contas.
    // O sufixo fica como REDE — se um dia voltar a chegar, continua valendo.
    const naturezaId = String(
      (nf.raw_data as Record<string, any> | null)?.naturezaOperacao?.id ?? "",
    ).trim();
    const ehNotaBonificacao =
      (naturezaId !== "" && NATUREZAS_BONIFICACAO.has(naturezaId)) ||
      new RegExp(`${orderNumber}-BON`, "i").test(obs);

    // A regra de qual coluna preencher mora no BANCO (carbo_vincula_nf), perto
    // das colunas que ela governa.
    await supabaseAdmin.rpc("carbo_vincula_nf", {
      p_order_id: order.id,
      p_nf_id: nf.bling_id,
      p_chave: nf.chave_acesso || null,
      p_numero: nf.numero || null,
      p_eh_bonificacao: ehNotaBonificacao,
    });

    matched++;
  }
  return { matched, invalid };
}

// ── syncVendedores: busca equipe de vendedores do Bling ────────────────────
async function syncVendedores(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  let page = 1, totalSynced = 0, totalFailed = 0, hasMore = true;
  while (hasMore) {
    const data = await blingFetch(token, "/vendedores", page, 100);
    const vendedores = data.data || [];
    if (!vendedores.length) { hasMore = false; break; }
    for (const v of vendedores) {
      try {
        await supabaseAdmin.from("bling_vendedores").upsert({
          bling_id: v.id,
          nome: v.nome || "",
          email: v.email || null,
          comissao_percentual: v.comissao != null ? Number(v.comissao) : null,
          situacao: v.situacao || null,
          raw_data: v,
          synced_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: "bling_id" });
        totalSynced++;
      } catch (e) {
        console.error("[bling-sync] vendedor upsert failed:", e);
        totalFailed++;
      }
    }
    await new Promise((r) => setTimeout(r, 350));
    page++;
    if (vendedores.length < 100) hasMore = false;
  }
  await supabaseAdmin.from("bling_sync_log")
    .update({ records_synced: totalSynced, records_failed: totalFailed }).eq("id", logId);
  return { synced: totalSynced, failed: totalFailed };
}

// ── syncOrderDetails: busca itens por pedido via endpoint de detalhe ────────
async function syncOrderDetails(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  // Only fetch details for orders that have no items yet
  const { data: orders } = await supabaseAdmin
    .from("bling_orders")
    .select("bling_id")
    .is("items", null);

  if (!orders?.length) {
    console.log("[bling-sync] No orders missing items.");
    await supabaseAdmin.from("bling_sync_log")
      .update({ records_synced: 0, records_failed: 0 }).eq("id", logId);
    return { synced: 0, failed: 0 };
  }

  let totalSynced = 0, totalFailed = 0;
  console.log(`[bling-sync] Fetching details for ${orders.length} orders...`);

  for (const order of orders) {
    try {
      const detail = await blingFetch(token, `/pedidos/vendas/${order.bling_id}`, 1, 1);
      const detailData = detail.data || {};
      const itens = detailData.itens || [];

      await supabaseAdmin.from("bling_orders")
        .update({
          items: itens,
          observacoes: detailData.observacoes || null,
          updated_at: new Date().toISOString(),
        })
        .eq("bling_id", order.bling_id);

      totalSynced++;
    } catch (e) {
      console.error(`[bling-sync] Detail fetch failed for order ${order.bling_id}:`, e);
      totalFailed++;
    }
    // 350ms between requests to stay under 3 req/s Bling rate limit
    await new Promise((r) => setTimeout(r, 350));
  }

  await supabaseAdmin.from("bling_sync_log")
    .update({ records_synced: totalSynced, records_failed: totalFailed }).eq("id", logId);

  console.log(`[bling-sync] Order details done. Synced: ${totalSynced}, Failed: ${totalFailed}`);
  return { synced: totalSynced, failed: totalFailed };
}

// ── Bridge: bling_orders → carboze_orders ──────────────────────────────────
async function bridgeOrdersToCarbohub(
  supabaseAdmin: ReturnType<typeof createClient>,
  logId: string
): Promise<{ synced: number; failed: number }> {
  // Load reference data
  //
  // ⚠️ `bling_orders` e `bling_contacts` crescem sem parar e o PostgREST corta
  // em 1.000 linhas calado: sem paginar, o contato do pedido novo ficava fora
  // do `contatoMap` e o pedido nascia sem documento, telefone e endereço.
  const [blingOrders, { data: skus }, { data: licensees }, contacts, { data: lojas }] = await Promise.all([
    lerSemTeto<any>(() => supabaseAdmin.from("bling_orders").select("*")
      .order("data", { ascending: false }).order("id")),
    supabaseAdmin.from("sku").select("id, code, name"),
    supabaseAdmin.from("licensees").select("id, name, trade_name, cnpj"),
    lerSemTeto<any>(() => supabaseAdmin.from("bling_contacts")
      .select("bling_id, cpf_cnpj, ie, email, telefone, celular, raw_data").order("id")),
    supabaseAdmin.from("bling_lojas").select("bling_id, e_online, ignorar"),
  ]);

  // ── Canal de venda: a LOJA do Bling decide ────────────────────────────────
  //
  // Desde 28/08/2026 a matriz vende no Mercado Livre, e este insert nunca
  // gravou `segmento` — nem errado: o campo não existia. Canal nulo é
  // invisível para o FILTRO_VENDA_DO_TIME do Sales (que só tira `segmento =
  // 'online'` sem vendedor), então venda de marketplace aparecia no /vendas do
  // vendedor e somava no faturamento do time.
  //
  // ⚠️ A regra do Bling 2 (`loja ≠ 0 → online`) NÃO serve aqui, e isso foi
  // medido: a conta 1 tem a loja 206071309 com 145 pedidos e R$ 398.081,88 de
  // venda da EQUIPE (clientes PJ, numeroLoja nulo). "≠ 0" marcaria R$ 441 mil
  // como on-line e sumiria com eles da tela de quem vendeu.
  //
  // Por isso o canal é DECLARADO em `bling_lojas` (migração 20260983), não
  // derivado do id. Loja desconhecida ou ainda não classificada NÃO vira
  // on-line: fica como está hoje e aparece em `bling_lojas_pendentes`.
  const lojasOnline = new Set(
    (lojas || [])
      .filter((l: any) => l.e_online === true && l.ignorar !== true)
      .map((l: any) => String(l.bling_id)),
  );
  // `raw_data` guarda o payload inteiro da listagem, então o id da loja já está
  // gravado em todo pedido — inclusive nos antigos. Não precisa re-sincronizar.
  const canalDoPedido = (bo: any): string | null => {
    const lojaId = bo?.raw_data?.loja?.id;
    if (lojaId === undefined || lojaId === null) return null;
    return lojasOnline.has(String(lojaId)) ? "online" : null;
  };
  // ── Loja que FATURA NA PLATAFORMA (ML Full, 20261091) ─────────────────────
  // O ML emite a nota do Full dentro do ML; no Bling 1 o pedido fica em "Em
  // andamento" para sempre. Quem diz o status desses pedidos é a PLATAFORMA,
  // pela `carbo_status_pela_plataforma()` (cron 10 min) — e esta ponte NÃO
  // regrava status nem etapa deles. ⚠️ Sem isso as duas brigariam a cada
  // rodada, e cada volta a 'confirmed' dispara os gatilhos de OP e de estoque
  // de PDV (`generate_op_from_rv`, `update_pdv_stock_on_order_confirm`).
  // Consulta SEPARADA: coluna ausente (deploy antes da migração) não pode
  // derrubar a leitura das lojas acima.
  const { data: lojasPlataforma } = await supabaseAdmin
    .from("bling_lojas").select("bling_id").not("plataforma_fatura", "is", null);
  const lojasQueFaturamNaPlataforma = new Set(
    (lojasPlataforma || []).map((l: any) => String(l.bling_id)),
  );
  const faturaNaPlataforma = (bo: any): boolean => {
    const lojaId = bo?.raw_data?.loja?.id;
    return lojaId !== undefined && lojaId !== null && lojasQueFaturamNaPlataforma.has(String(lojaId));
  };
  // Contato completo por bling_id → enriquece o pedido (doc, IE, contato, endereço).
  const contatoMap = new Map((contacts || []).map((c: any) => [c.bling_id, c]));
  // Extrai o endereço do contato (Bling v3: raw_data.endereco.geral) → campos de entrega.
  const enderecoContato = (c: any) => {
    const g = c?.raw_data?.endereco?.geral ?? c?.raw_data?.endereco ?? {};
    const logr = [g.endereco || g.logradouro || "", g.numero ? `, ${g.numero}` : ""].join("").trim();
    return {
      delivery_address: logr || null,
      delivery_neighborhood: g.bairro || null,
      delivery_city: g.municipio || g.cidade || null,
      delivery_state: (g.uf || "").toUpperCase() || null,
      delivery_zip: (g.cep ? String(g.cep).replace(/\D/g, "") : null),
    };
  };

  if (!blingOrders?.length) {
    console.log("[bling-bridge] No bling_orders to bridge. Run orders sync first.");
    await supabaseAdmin.from("bling_sync_log")
      .update({ records_synced: 0, records_failed: 0 }).eq("id", logId);
    return { synced: 0, failed: 0 };
  }

  const skuMap = new Map((skus || []).map((s: any) => [s.code, s]));
  let totalSynced = 0, totalFailed = 0;

  // ── Pedido de REMESSA DE BONIFICAÇÃO que NÓS criamos no Bling ─────────────
  // A emissão cria dois pedidos na matriz — o da venda e o do brinde — e grava
  // o id do segundo em `bling_pedido_bonificacao_id` da venda V…. Esta ponte
  // não sabia disso e importava o do brinde como venda NOVA (`BLING-966`,
  // R$ 130, "entregue"), que contava no faturamento sem nota de venda.
  // Medido em 29/10/2026: BLING-966 e BLING-977, brindes de V2026100041 e
  // V2026100076. O brinde é parte da venda V…, não pedido próprio.
  // ⚠️ Consulta SEPARADA e tolerante: se falhar, a ponte segue como era.
  const pedidosDeBrinde = new Set<string>();
  try {
    const rows = await lerSemTeto<any>(() => supabaseAdmin.from("carboze_orders")
      .select("id, bling_pedido_bonificacao_id").not("bling_pedido_bonificacao_id", "is", null).order("id"));
    for (const r of rows ?? []) pedidosDeBrinde.add(String(r.bling_pedido_bonificacao_id));
  } catch (e) {
    console.warn("[bling-bridge] não li os pedidos de bonificação:", (e as Error)?.message ?? e);
  }

  for (const bo of blingOrders) {
    try {
      const externalRef = `bling-${bo.bling_id}`;
      if (pedidosDeBrinde.has(String(bo.bling_id))) continue;
      const items: any[] = Array.isArray(bo.items) ? bo.items : [];

      // Detect primary linha and sku_id from first product item
      let detectedLinha = "carboze_100ml";
      let skuId: string | null = null;
      const carboItems = items.map((item: any) => {
        const codigo: string = item.codigo || item.produto?.codigo || "";
        const nome: string = item.descricao || item.produto?.nome || "";
        const linha = SKU_TO_LINHA[codigo] || detectLinhaFromName(nome);
        if (!skuId) {
          const matched = skuMap.get(codigo);
          if (matched) { skuId = matched.id; detectedLinha = linha; }
          else { detectedLinha = linha; }
        }
        const qty = Number(item.quantidade) || 1;
        const price = Number(item.valor) || 0;
        return {
          name: nome || codigo || "Produto",  // campo correto para OrderItem
          product_code: codigo,               // SKU para referência
          quantity: qty,
          unit_price: price,
          total: qty * price,
        };
      });

      // Fuzzy match licensee by name
      const normalizeStr = (s: string) => (s || "").toLowerCase().trim();
      const contato = normalizeStr(bo.contato_nome);
      const licenseeId = (licensees || []).find(
        (l: any) => normalizeStr(l.name) === contato || normalizeStr(l.trade_name) === contato
      )?.id || null;

      const status = mapBlingStatus(bo.situacao_id, bo.situacao_valor);

      // Check if exists by external_ref
      const { data: existing } = await supabaseAdmin
        .from("carboze_orders")
        .select("id, order_number, status, fulfillment_stage, items, cnpj, customer_ie, customer_email, customer_phone, delivery_address")
        .eq("external_ref", externalRef)
        .single();
      const contatoInfo: any = contatoMap.get(bo.contato_id) || null;
      const docCliente = (contatoInfo?.cpf_cnpj as string | null) || null;
      const end = enderecoContato(contatoInfo);
      const fone = contatoInfo?.telefone || contatoInfo?.celular || null;

      if (existing) {
        // Atualiza status/itens quando mudam; e PREENCHE os campos do cliente que
        // estiverem vazios (doc, IE, contato, endereço) — sem sobrescrever o que já tem.
        const setIfEmpty = (payload: Record<string, any>, col: string, cur: any, val: any) => {
          if (val && (cur == null || cur === "")) payload[col] = val;
        };
        const updatePayload: Record<string, any> = {};
        // ⚠️ O status do PEDIDO no Bling não é o status da NOTA.
        //
        // Cancelar a NF no Bling não cancela o pedido lá — ele segue "Atendido".
        // Como esta linha reescrevia o status sem guarda nenhuma, toda venda
        // cancelada AQUI voltava a aparecer como venda viva na rodada seguinte
        // do sync. O vendedor cancelava, sincronizava, e ela ressuscitava.
        // Aconteceu com V2026070049 (R$ 19.468) e V2026070050 (R$ 18.220).
        //
        // Duas regras, na mesma linha de raciocínio que já protegia o
        // fulfillment_stage logo abaixo:
        const nascidoNoBling = String(existing.order_number || "").startsWith("BLING-");
        // 1) Venda nativa (V-…) tem o status decidido AQUI. O Bling espelha a
        //    nota, não manda no ciclo de vida da venda.
        // 2) Cancelamento é decisão de gente e não se desfaz sozinho — nem em
        //    pedido nascido no Bling. Reabrir é ação explícita no Rastreio.
        // 3) Loja que fatura na plataforma (ML Full): o status é da PLATAFORMA.
        const statusDaPlataforma = faturaNaPlataforma(bo);
        const podeMexerNoStatus = nascidoNoBling && existing.status !== "cancelled" && !statusDaPlataforma;
        if (podeMexerNoStatus && existing.status !== status) updatePayload.status = status;
        // Etapa acompanha o status — só em pedido nascido no Bling (ver
        // `estagioDoStatus`). Recalcula toda rodada, não só quando o status
        // muda: é o que conserta o pedido que já entrou torto.
        if (nascidoNoBling && existing.status !== "cancelled" && !statusDaPlataforma) {
          const etapa = estagioDoStatus(status);
          if (existing.fulfillment_stage !== etapa) updatePayload.fulfillment_stage = etapa;
        }
        if (carboItems.length > 0 && (!existing.items || (existing.items as any[]).length === 0)) updatePayload.items = carboItems;
        setIfEmpty(updatePayload, "cnpj", existing.cnpj, docCliente);
        setIfEmpty(updatePayload, "customer_ie", existing.customer_ie, contatoInfo?.ie);
        setIfEmpty(updatePayload, "customer_email", existing.customer_email, contatoInfo?.email);
        setIfEmpty(updatePayload, "customer_phone", existing.customer_phone, fone);
        setIfEmpty(updatePayload, "delivery_address", existing.delivery_address, end.delivery_address);
        // Endereço: só completa cidade/uf/cep/bairro quando o logradouro estava vazio.
        if (updatePayload.delivery_address) {
          if (end.delivery_neighborhood) updatePayload.delivery_neighborhood = end.delivery_neighborhood;
          if (end.delivery_city) updatePayload.delivery_city = end.delivery_city;
          if (end.delivery_state) updatePayload.delivery_state = end.delivery_state;
          if (end.delivery_zip) updatePayload.delivery_zip = end.delivery_zip;
        }
        if (Object.keys(updatePayload).length > 0) {
          updatePayload.updated_at = new Date().toISOString();
          await supabaseAdmin.from("carboze_orders").update(updatePayload).eq("id", existing.id);
        }
      } else {
        const orderDate = bo.data ? new Date(bo.data).toISOString() : new Date().toISOString();
        // Pedidos nascidos no Bling usam namespace próprio (BLING-{nº do Bling}),
        // NÃO consomem a sequência PED reservada para vendas nativas do sistema.
        const blingOrderNumber = `BLING-${bo.numero || bo.bling_id}`;
        const { error: insertErr } = await supabaseAdmin.from("carboze_orders").insert({
          order_number: blingOrderNumber,
          customer_name: bo.contato_nome || "Cliente Bling",
          cnpj: docCliente,
          customer_ie: contatoInfo?.ie || null,
          customer_email: contatoInfo?.email || null,
          customer_phone: fone,
          delivery_address: end.delivery_address,
          delivery_neighborhood: end.delivery_neighborhood,
          delivery_city: end.delivery_city,
          delivery_state: end.delivery_state,
          delivery_zip: end.delivery_zip,
          items: carboItems,
          subtotal: Number(bo.total_produtos) || 0,
          shipping_cost: Number(bo.total_frete) || 0,
          discount: Number(bo.total_desconto) || 0,
          total: Number(bo.total) || 0,
          status,
          fulfillment_stage: estagioDoStatus(status),
          licensee_id: licenseeId,
          external_ref: externalRef,
          // ⚠️ Só no INSERT, nunca no update acima: regravar canal a cada
          // rodada atropelaria classificação feita à mão. E `null` aqui não é
          // "não sei ainda" para o banco — é o valor que deixa o gatilho
          // `carbo_set_segmento_pdv` (BEFORE INSERT, só preenche quando está
          // nulo) continuar inferindo revenda pelo CNPJ, como sempre fez.
          segmento: canalDoPedido(bo),
          notes: bo.observacoes || null,
          source_file: "bling_sync",
          created_at: orderDate,
        });
        if (insertErr) throw insertErr;
      }
      totalSynced++;
    } catch (e) {
      console.error("[bling-bridge] Failed for bling_id:", bo.bling_id, e);
      totalFailed++;
    }
  }

  await supabaseAdmin.from("bling_sync_log")
    .update({ records_synced: totalSynced, records_failed: totalFailed }).eq("id", logId);

  console.log(`[bling-bridge] Done. Bridged: ${totalSynced}, Failed: ${totalFailed}`);
  return { synced: totalSynced, failed: totalFailed };
}

// ── runTreatment: valida dados sincronizados antes do bridge ────────────────
async function runTreatment(
  supabaseAdmin: ReturnType<typeof createClient>,
  _token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  const runId = crypto.randomUUID();
  let totalOk = 0, totalWarning = 0, totalError = 0, totalSkipped = 0;
  const logs: any[] = [];

  // Load reference data
  // ⚠️ Sem paginar, o PostgREST devolve 1.000 linhas e cala: `carboze_orders`
  // já passou disso, e o conjunto de "já importado" saía incompleto.
  const [blingOrders, existingOrders, { data: licensees }, contacts] = await Promise.all([
    lerSemTeto<any>(() => supabaseAdmin.from("bling_orders")
      .select("bling_id, contato_nome, total, items").order("id")),
    lerSemTeto<any>(() => supabaseAdmin.from("carboze_orders").select("external_ref").order("id")),
    supabaseAdmin.from("licensees").select("id, name, trade_name"),
    lerSemTeto<any>(() => supabaseAdmin.from("bling_contacts")
      .select("bling_id, is_supplier, is_client").order("id")),
  ]);

  const existingRefs = new Set((existingOrders || []).map((o: any) => o.external_ref));
  const normalizeStr = (s: string) => (s || "").toLowerCase().trim();
  const licenseeNames = new Set((licensees || []).flatMap((l: any) => [
    normalizeStr(l.name), normalizeStr(l.trade_name)
  ].filter(Boolean)));

  // Validate orders
  for (const bo of (blingOrders || [])) {
    const externalRef = `bling-${bo.bling_id}`;

    if (existingRefs.has(externalRef)) {
      logs.push({ run_id: runId, entity_type: "order", bling_id: bo.bling_id, status: "skipped",
        issue_type: "duplicate", issue_detail: "Pedido já importado em carboze_orders" });
      totalSkipped++; continue;
    }
    if (Number(bo.total) === 0) {
      logs.push({ run_id: runId, entity_type: "order", bling_id: bo.bling_id, status: "error",
        issue_type: "zero_total", issue_detail: "Pedido com valor total zero" });
      totalError++; continue;
    }

    const items: any[] = Array.isArray(bo.items) ? bo.items : [];
    const hasLicensee = licenseeNames.has(normalizeStr(bo.contato_nome));
    let hasUnknownSku = false;
    if (items.length > 0) {
      hasUnknownSku = items.some((item: any) => {
        const code = item.codigo || item.produto?.codigo || "";
        return !SKU_TO_LINHA[code];
      });
    }

    if (items.length === 0) {
      logs.push({ run_id: runId, entity_type: "order", bling_id: bo.bling_id, status: "warning",
        issue_type: "missing_items", issue_detail: "Pedido sem itens (detalhes não sincronizados ainda)" });
      totalWarning++;
    } else if (!hasLicensee) {
      logs.push({ run_id: runId, entity_type: "order", bling_id: bo.bling_id, status: "warning",
        issue_type: "unknown_licensee", issue_detail: `Cliente "${bo.contato_nome}" não encontrado nos licenciados` });
      totalWarning++;
    } else if (hasUnknownSku) {
      logs.push({ run_id: runId, entity_type: "order", bling_id: bo.bling_id, status: "warning",
        issue_type: "unknown_sku", issue_detail: "Código de produto não mapeado para linha CarboHub" });
      totalWarning++;
    } else {
      logs.push({ run_id: runId, entity_type: "order", bling_id: bo.bling_id, status: "ok",
        issue_type: null, issue_detail: null });
      totalOk++;
    }
  }

  // Validate contacts
  for (const c of (contacts || [])) {
    if (!c.is_supplier && !c.is_client) {
      logs.push({ run_id: runId, entity_type: "contact", bling_id: c.bling_id, status: "warning",
        issue_type: "unclassified", issue_detail: "Contato sem classificação (não é cliente nem fornecedor)" });
      totalWarning++;
    } else {
      logs.push({ run_id: runId, entity_type: "contact", bling_id: c.bling_id, status: "ok",
        issue_type: null, issue_detail: null });
      totalOk++;
    }
  }

  // Insert all logs in batches of 200
  for (let i = 0; i < logs.length; i += 200) {
    await supabaseAdmin.from("bling_treatment_log").insert(logs.slice(i, i + 200));
  }

  const totalRecords = totalOk + totalWarning + totalError + totalSkipped;
  console.log(`[bling-treatment] Done. OK: ${totalOk}, Warnings: ${totalWarning}, Errors: ${totalError}, Skipped: ${totalSkipped}`);

  await supabaseAdmin.from("bling_sync_log")
    .update({ records_synced: totalOk + totalWarning + totalSkipped, records_failed: totalError })
    .eq("id", logId);

  return { synced: totalOk + totalWarning + totalSkipped, failed: totalError };
}

async function syncOrders(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  let page = 1;
  let totalSynced = 0;
  let totalFailed = 0;
  let hasMore = true;

  while (hasMore) {
    const data = await blingFetch(token, "/pedidos/vendas", page, 100);
    const orders = data.data || [];

    if (orders.length === 0) {
      hasMore = false;
      break;
    }

    for (const order of orders) {
      try {
        // Use list data only — skip per-order detail fetch to avoid timeout
        // (109 orders × 350ms delay = ~38s just in delays; detail fetch pushes past edge fn limit)
        const contato = order.contato || {};
        const situacao = order.situacao || {};

        const { error: upsertErr } = await supabaseAdmin.from("bling_orders").upsert(
          {
            bling_id: order.id,
            numero: order.numero?.toString() || null,
            numero_loja: order.numeroLoja || null,
            data: order.data || null,
            data_saida: order.dataSaida || null,
            data_prevista: order.dataPrevista || null,
            total_produtos: Number(order.totalProdutos) || 0,
            total_desconto: Number(order.totalDesconto) || 0,
            total_frete: Number(order.totalFrete) || 0,
            total: Number(order.total) || 0,
            situacao_id: situacao.id || null,
            situacao_valor: situacao.valor || null,
            contato_id: contato.id || null,
            contato_nome: contato.nome || null,
            observacoes: null,
            items: null,
            raw_data: order,
            synced_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "bling_id" }
        );
        if (upsertErr) {
          console.error("[bling-sync] upsert error for order", order.id, ":", JSON.stringify(upsertErr));
          throw upsertErr;
        }
        totalSynced++;
      } catch (e) {
        console.error("Failed to upsert order:", e);
        totalFailed++;
      }
    }

    page++;

    if (orders.length < 100) hasMore = false;
  }

  await supabaseAdmin
    .from("bling_sync_log")
    .update({ records_synced: totalSynced, records_failed: totalFailed })
    .eq("id", logId);

  return { synced: totalSynced, failed: totalFailed };
}

// ── FASE 1: Contas a Pagar (Bling → Sistema) ───────────────────────────────
// Espelha /contas/pagar do Bling em purchase_payables (source='bling').
// O dashboard financeiro lê dessa tabela, então passa a refletir o Bling.
function mapContaPagarStatus(situacao: unknown, vencimento: string | null): string {
  // Bling v3 contas/pagar: 1=em aberto, 2=pago/baixado, 3=parcial, 4/5=cancelado
  const s = Number(situacao);
  if (s === 2) return "pago";
  if (s === 4 || s === 5) return "cancelado";
  // Em aberto ou parcial: se já venceu, marca como atrasado
  if (vencimento) {
    const today = new Date().toISOString().split("T")[0];
    if (vencimento < today) return "atrasado";
  }
  return "programado";
}

async function syncContasPagar(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  let page = 1;
  let totalSynced = 0;
  let totalFailed = 0;
  let hasMore = true;

  // O endpoint /contas/pagar costuma trazer o contato só com id (sem nome).
  // Resolvemos o nome do fornecedor pelo id via bling_contacts (já sincronizado
  // com tipoContato=F). Cache pra não repetir a consulta.
  const contactNameCache = new Map<number, string | null>();
  const resolveSupplierName = async (conta: any): Promise<string> => {
    const direto = conta.contato?.nome || conta.fornecedor?.nome || conta.contato?.fantasia;
    if (direto) return String(direto);
    const contatoId = Number(conta.contato?.id ?? conta.fornecedor?.id ?? 0) || null;
    if (contatoId) {
      if (!contactNameCache.has(contatoId)) {
        const { data: c } = await supabaseAdmin
          .from("bling_contacts").select("nome, fantasia").eq("bling_id", contatoId).maybeSingle();
        contactNameCache.set(contatoId, (c?.nome as string) || (c?.fantasia as string) || null);
      }
      const nome = contactNameCache.get(contatoId);
      if (nome) return nome;
    }
    return "Fornecedor não identificado";
  };

  while (hasMore) {
    const data = await blingFetch(token, "/contas/pagar", page, 100);
    const contas = data.data || [];

    if (contas.length === 0) {
      hasMore = false;
      break;
    }

    for (const conta of contas) {
      try {
        const vencimento: string | null = conta.vencimento || conta.dataVencimento || null;
        const fornecedor = await resolveSupplierName(conta);
        const valor = Number(conta.valor ?? conta.valorTotal ?? conta.saldo ?? 0);
        const numero = conta.numeroDocumento || conta.numero || String(conta.id);

        // Preserva baixa/cancelamento local (não deixa o Bling reverter pra aberto).
        const { data: existingPay } = await supabaseAdmin.from("purchase_payables").select("status").eq("bling_id", conta.id).maybeSingle();
        const payTerminal = existingPay && (existingPay.status === "pago" || existingPay.status === "cancelado");
        const payStatus = payTerminal ? existingPay.status : mapContaPagarStatus(conta.situacao, vencimento);
        await supabaseAdmin.from("purchase_payables").upsert(
          {
            bling_id: conta.id,
            bling_numero: numero ? String(numero) : null,
            source: "bling",
            supplier_name: fornecedor,
            amount: valor,
            due_date: vencimento || new Date().toISOString().split("T")[0],
            status: payStatus,
            notes: conta.historico || conta.observacoes || null,
            bling_raw: conta,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "bling_id" }
        );
        totalSynced++;
      } catch (e) {
        console.error("[bling-sync] Failed to upsert conta a pagar:", e);
        totalFailed++;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 350));
    page++;
    if (contas.length < 100) hasMore = false;
  }

  await supabaseAdmin
    .from("bling_sync_log")
    .update({ records_synced: totalSynced, records_failed: totalFailed })
    .eq("id", logId);

  return { synced: totalSynced, failed: totalFailed };
}

// Espelha /contas/receber do Bling em receivables (source='bling'). Alimenta o
// Contas a Receber e o fluxo de caixa consolidado.
function mapContaReceberStatus(situacao: unknown): string {
  const s = Number(situacao);
  if (s === 2) return "recebido";           // baixado/recebido
  if (s === 4 || s === 5) return "cancelado";
  return "programado";                       // em aberto / parcial
}

async function syncContasReceber(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  let page = 1, totalSynced = 0, totalFailed = 0, hasMore = true;
  const contactNameCache = new Map<number, string | null>();
  const resolveName = async (conta: any): Promise<string> => {
    const direto = conta.contato?.nome || conta.cliente?.nome || conta.contato?.fantasia;
    if (direto) return String(direto);
    const contatoId = Number(conta.contato?.id ?? conta.cliente?.id ?? 0) || null;
    if (contatoId) {
      if (!contactNameCache.has(contatoId)) {
        const { data: c } = await supabaseAdmin.from("bling_contacts").select("nome, fantasia").eq("bling_id", contatoId).maybeSingle();
        contactNameCache.set(contatoId, (c?.nome as string) || (c?.fantasia as string) || null);
      }
      const nome = contactNameCache.get(contatoId);
      if (nome) return nome;
    }
    return "Cliente não identificado";
  };

  while (hasMore) {
    const data = await blingFetch(token, "/contas/receber", page, 100);
    const contas = data.data || [];
    if (contas.length === 0) { hasMore = false; break; }
    for (const conta of contas) {
      try {
        const vencimento: string | null = conta.vencimento || conta.dataVencimento || null;
        const cliente = await resolveName(conta);
        const valor = Number(conta.valor ?? conta.valorTotal ?? conta.saldo ?? 0);
        const numero = conta.numeroDocumento || conta.numero || String(conta.id);
        const status = mapContaReceberStatus(conta.situacao);
        // Não deixa o Bling reverter uma baixa/cancelamento feito no sistema:
        // se localmente já está recebido/cancelado, preserva status e data.
        const { data: existing } = await supabaseAdmin.from("receivables").select("status, received_at").eq("bling_id", conta.id).maybeSingle();
        const localTerminal = existing && (existing.status === "recebido" || existing.status === "cancelado");
        const finalStatus = localTerminal ? existing.status : status;
        const finalReceivedAt = localTerminal ? existing.received_at : (status === "recebido" ? (conta.dataPagamento || conta.dataBaixa || null) : null);
        await supabaseAdmin.from("receivables").upsert(
          {
            bling_id: conta.id,
            bling_numero: numero ? String(numero) : null,
            source: "bling",
            customer_name: cliente,
            amount: valor,
            due_date: vencimento || new Date().toISOString().split("T")[0],
            status: finalStatus,
            received_at: finalReceivedAt,
            notes: conta.historico || conta.observacoes || null,
            bling_raw: conta,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "bling_id" }
        );
        totalSynced++;
      } catch (e) {
        console.error("[bling-sync] Failed to upsert conta a receber:", e);
        totalFailed++;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
    page++;
    if (contas.length < 100) hasMore = false;
  }

  await supabaseAdmin.from("bling_sync_log").update({ records_synced: totalSynced, records_failed: totalFailed }).eq("id", logId);
  return { synced: totalSynced, failed: totalFailed };
}

// ── FASE 1: Pedidos de Compra (Bling → Sistema) ────────────────────────────
// Espelha /pedidos/compras do Bling em purchase_orders (source='bling').
// Alimenta o gráfico "Custo por Fornecedor (Top 8)".
function mapPedidoCompraStatus(situacao: unknown): string {
  // Tenta extrair um rótulo textual; em caso de dúvida, mantém 'gerada'.
  const valor = (typeof situacao === "object" && situacao !== null
    ? (situacao as any).valor ?? (situacao as any).nome
    : situacao);
  const label = String(valor ?? "").toLowerCase();
  if (label.includes("cancel")) return "cancelada";
  if (label.includes("receb")) return "recebida";
  if (label.includes("atend")) return "recebida";
  return "gerada";
}

async function syncPedidosCompra(
  supabaseAdmin: ReturnType<typeof createClient>,
  token: string,
  logId: string
): Promise<{ synced: number; failed: number }> {
  let page = 1;
  let totalSynced = 0;
  let totalFailed = 0;
  let hasMore = true;

  while (hasMore) {
    const data = await blingFetch(token, "/pedidos/compras", page, 100);
    const pedidos = data.data || [];

    if (pedidos.length === 0) {
      hasMore = false;
      break;
    }

    for (const pedido of pedidos) {
      try {
        const fornecedor = pedido.fornecedor?.nome || pedido.contato?.nome || pedido.fornecedor?.fantasia || "Fornecedor não identificado";
        const total = Number(pedido.total ?? pedido.totalProdutos ?? 0);
        const numero = pedido.numero != null ? String(pedido.numero) : String(pedido.id);
        const dataPrev: string | null = pedido.dataPrevista || pedido.data || null;

        await supabaseAdmin.from("purchase_orders").upsert(
          {
            bling_id: pedido.id,
            bling_numero: numero,
            // oc_number é NOT NULL; usamos o número do Bling (o trigger preserva)
            oc_number: `BLING-${numero}`,
            source: "bling",
            supplier_name: fornecedor,
            supplier_document: pedido.fornecedor?.numeroDocumento || pedido.contato?.numeroDocumento || null,
            total_value: total,
            expected_delivery: dataPrev,
            status: mapPedidoCompraStatus(pedido.situacao),
            items: pedido.itens || pedido.items || [],
            bling_raw: pedido,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "bling_id" }
        );
        totalSynced++;
      } catch (e) {
        console.error("[bling-sync] Failed to upsert pedido de compra:", e);
        totalFailed++;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 350));
    page++;
    if (pedidos.length < 100) hasMore = false;
  }

  await supabaseAdmin
    .from("bling_sync_log")
    .update({ records_synced: totalSynced, records_failed: totalFailed })
    .eq("id", logId);

  return { synced: totalSynced, failed: totalFailed };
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

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // Allow cron bypass: if X-Cron-Secret matches, skip user JWT validation
    const cronSecretHeader = req.headers.get("X-Cron-Secret");
    const expectedCronSecret = Deno.env.get("CRON_SECRET");
    const isCronCall = !!(cronSecretHeader && expectedCronSecret && cronSecretHeader === expectedCronSecret);

    let user: any = null;
    if (!isCronCall) {
      // Verify caller via JWT
      const authHeader = req.headers.get("authorization");
      if (!authHeader) {
        return new Response(
          JSON.stringify({ success: false, error: "Missing authorization" }),
          { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      const userToken = authHeader.replace("Bearer ", "");
      const { data: { user: u }, error: userError } = await supabaseAdmin.auth.getUser(userToken);
      if (userError || !u) {
        return new Response(
          JSON.stringify({ success: false, error: "Unauthorized" }),
          { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      // ⚠️ Logado NÃO basta: esta função EMITE nota fiscal, e lojista e
      // licenciado logam pelo mesmo Auth e têm a MESMA `profiles`. Só o time
      // interno passa (medido em 10/10/2026: nenhum funcionário fora da regra).
      const { data: perfil } = await supabaseAdmin.from("profiles").select("allowed_interfaces").eq("id", u.id).maybeSingle();
      if (!(await ehTimeInterno(supabaseAdmin as any, perfil?.allowed_interfaces))) {
        return new Response(
          JSON.stringify({ success: false, error: "Apenas o time interno usa a integração com o Bling" }),
          { status: 403, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      user = u;
    } else {
      console.log("[bling-sync] Cron call authenticated via X-Cron-Secret");
    }

    const body = await req.json().catch(() => ({}));
    const entity = body.entity; // "products", "contacts", "orders", "all"

    if (!entity) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing entity. Use: products, contacts, orders, all" }),
        { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // Get valid token (auto-refreshes if expired or expiring soon)
    let { token, error: tokenError } = await getValidToken(
      supabaseAdmin,
      blingClientId,
      blingClientSecret
    );

    if (tokenError || !token) {
      return new Response(
        JSON.stringify({ success: false, error: tokenError || "No valid token" }),
        { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // ── Ação pontual: criar pedido no Bling (não é sync em loop) ─────────────
    // ── Listar naturezas de operação ────────────────────────────────────────
    //
    // Existe para ninguém ter de caçar um id no painel do Bling. A natureza de
    // bonificação precisa ser configurada uma vez, e o número dela não está em
    // lugar óbvio — o caminho manual é abrir o cadastro e ler a URL.
    //
    // ⚠️ Só LISTA. A escolha é de gente: casar por nome ("contém bonificação")
    // seria adivinhar qual natureza fiscal usar, e errar aqui emite nota errada
    // em silêncio. Listar e deixar a pessoa apontar custa um clique e não tem
    // esse risco.
    if (entity === "naturezas") {
      try {
        // ⚠️ Token da conta pedida. Listar as naturezas da matriz e salvar como
        // se fossem da filial gravaria um id que não existe lá — e o erro só
        // apareceria na primeira emissão com brinde, já com o pedido pago
        // criado.
        const contaNat: ContaBling = body.conta === 2 ? 2 : 1;
        let tokenNat = token;
        if (contaNat !== 1) {
          const idEnv = Deno.env.get(CONTAS[contaNat].envId) ?? "";
          const secretEnv = Deno.env.get(CONTAS[contaNat].envSecret) ?? "";
          if (!idEnv || !secretEnv) {
            throw new Error(
              `As credenciais do Bling ${CONTAS[contaNat].nome} não estão configuradas no servidor.`,
            );
          }
          const t2 = await getValidToken(supabaseAdmin, idEnv, secretEnv, false, contaNat);
          if (!t2.token) throw new Error(t2.error || `Sem token válido para ${CONTAS[contaNat].nome}.`);
          tokenNat = t2.token;
        }
        const r = await blingFetch(tokenNat, "/naturezas-operacoes", 1, 100);
        const lista = (r?.data || []).map((n: any) => ({
          id: n.id,
          descricao: n.descricao || n.nome || "(sem descrição)",
          padrao: n.padrao ?? null,
          situacao: n.situacao ?? null,
        }));
        return new Response(
          JSON.stringify({ success: true, naturezas: lista }),
          { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } },
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("[bling-sync] naturezas error:", msg);
        return new Response(
          JSON.stringify({ success: false, error: msg }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } },
        );
      }
    }

    if (entity === "create_order") {
      // ⚠️ Auditoria de 30/11/2026: criar pedido no Bling é o passo que EMITE
      // a nota, e bastava ser do time interno — Marketing, Atendimento e
      // Pré-Vendas emitiam. Hoje só quem tem o Finanças (a tela é
      // `finance…/faturamento`) ou o Admin; vale também para o `dry_run` (a
      // prévia da mesma tela). Cron não emite: sem usuário, recusa.
      // ⚠️ `carbo_tem_app` lê `auth.uid()`: tem de ser o cliente DA PESSOA.
      if (!user) {
        return new Response(
          JSON.stringify({ success: false, error: "Criar pedido no Bling exige uma pessoa logada." }),
          { status: 403, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      {
        const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
        if (!anonKey) {
          return new Response(
            JSON.stringify({ success: false, error: "SUPABASE_ANON_KEY ausente no servidor." }),
            { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
          );
        }
        const authPessoa = req.headers.get("authorization") ?? "";
        const comoUsuario = createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: authPessoa } },
          auth: { persistSession: false },
        });
        const { data: pode, error: ePode } = await comoUsuario.rpc("carbo_tem_app", {
          p_flags: ["carbo_financas", "carbo_admin"],
        });
        if (ePode || pode !== true) {
          return new Response(
            JSON.stringify({ success: false, error: "Criar pedido e emitir NF no Bling é do Finanças: você não tem o app." }),
            { status: 403, headers: { "Content-Type": "application/json", ...corsHeaders } }
          );
        }
      }

      const orderId = body.order_id as string | undefined;
      // ⚠️ Conta explícita, com default 1. Nunca inferir: errar aqui emite a
      // nota no CNPJ da empresa errada, e não há como desfazer sem carta de
      // correção — ou cancelamento, se já circulou.
      const conta: ContaBling = body.conta === 2 ? 2 : 1;
      if (!orderId) {
        return new Response(
          JSON.stringify({ success: false, error: "Missing order_id" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      const dryRun = body.dry_run === true;
      // Contato conferido/editado na tela (opcional) — sanitizado dentro do createBlingPedido.
      const contactOverride = (body.contact && typeof body.contact === "object") ? body.contact : null;
      try {
        // Token da conta escolhida. O `token` do escopo externo é sempre o da
        // matriz — usá-lo para faturar em SP autenticaria na empresa errada.
        let tokenConta = token;
        if (conta !== 1) {
          const idEnv = Deno.env.get(CONTAS[conta].envId) ?? "";
          const secretEnv = Deno.env.get(CONTAS[conta].envSecret) ?? "";
          if (!idEnv || !secretEnv) {
            throw new Error(
              `As credenciais do Bling ${CONTAS[conta].nome} não estão configuradas no servidor ` +
              `(${CONTAS[conta].envId} / ${CONTAS[conta].envSecret}).`,
            );
          }
          const t2 = await getValidToken(supabaseAdmin, idEnv, secretEnv, false, conta);
          if (!t2.token) throw new Error(t2.error || `Sem token válido para ${CONTAS[conta].nome}.`);
          tokenConta = t2.token;
        }
        const result = await createBlingPedido(supabaseAdmin, tokenConta, orderId, dryRun, contactOverride, conta);
        return new Response(
          JSON.stringify(dryRun ? { success: true, ...result } : { success: true, data: result?.data || result }),
          { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("[bling-sync] create_order error:", msg);
        return new Response(
          JSON.stringify({ success: false, error: msg }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
    }

    // ── Ação: backfill da observação de TODAS as NFs (lote grande, dedicado) ──
    // Lê o detalhe + XML e preenche informacoes_adicionais de qualquer NF que
    // ainda esteja sem observação — INCLUSIVE manual/matched (o sync normal só
    // lê pending/no_code). Não desfaz vínculo manual: só reabre p/ casamento as
    // que ainda NÃO estão vinculadas e cujo XML tem o código do pedido. Enxuto
    // (sem list/2b/matcher pesados), então cabe no tempo — dispare até zerar.
    if (entity === "nfe_backfill") {
      const { data: rows } = await supabaseAdmin
        .from("bling_nfe")
        .select("id, bling_id, xml_url, match_status, order_id")
        .is("informacoes_adicionais", null)
        .order("data_emissao", { ascending: false })
        .limit(120);

      let done = 0, reopened = 0;
      for (const nf of (rows || [])) {
        try {
          const detail = await blingFetch(token, `/nfe/${nf.bling_id}`, 1, 1);
          const d = detail.data || {};
          const obs = await resolveNfeObs(d, d.xml || nf.xml_url);
          const hasCode = !!(obs && OBS_CODE_REGEX.test(obs));
          const pdfLink = d.pdf || d.linkPDF || d.linkPdf || d.linkDanfe || d.danfe || d.link || null;
          const upd: Record<string, any> = {
            informacoes_adicionais: obs ?? "",   // '' = lida, sem observação
            raw_data: d,
            updated_at: new Date().toISOString(),
          };
          if (d.xml)   upd.xml_url = d.xml;
          if (pdfLink) upd.pdf_url = pdfLink;
          const valor = extractValorNota(d);
          if (valor != null) upd.valor_total = valor;
          // Mesma armadilha do outro backfill: grava raw_data novo e deixava
          // a coluna `situacao` velha. Ver a nota completa em nfeObsBackfill.
          const situBf = nfeSituacaoLabel(d.situacao);
          if (situBf) upd.situacao = situBf;
          // Só reabre p/ casamento as NÃO vinculadas ainda (preserva manual/matched).
          if (hasCode && !nf.order_id && nf.match_status !== "manual" && nf.match_status !== "matched") {
            upd.match_status = "pending";
            reopened++;
          }
          await supabaseAdmin.from("bling_nfe").update(upd).eq("id", nf.id);
          done++;
        } catch (e) {
          console.error(`[bling-sync] nfe_backfill failed for bling_id ${nf.bling_id}:`, e);
        }
        await new Promise((r) => setTimeout(r, 350));
      }
      // Se alguma virou "pending" com código, tenta casar agora (só-DB, rápido).
      if (reopened > 0) { try { await matchNFesToOrders(supabaseAdmin); } catch (_) { /* best-effort */ } }

      const { count: remaining } = await supabaseAdmin
        .from("bling_nfe")
        .select("id", { count: "exact", head: true })
        .is("informacoes_adicionais", null);

      return new Response(
        JSON.stringify({ success: true, processed: done, reopened_for_match: reopened, remaining_null: remaining ?? null }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // ── Ação pontual: buscar o link do DANFE/XML de uma NF (sob demanda) ──────
    // A lista do Bling não traz o PDF; o detalhe (GET /nfe/{id}) traz. Busca,
    // salva em bling_nfe (cache) e devolve os links. Aceita bling_nf_id (number).
    if (entity === "nfe_links") {
      const blingNfId = body.bling_nf_id as number | string | undefined;
      if (!blingNfId) {
        return new Response(
          JSON.stringify({ success: false, error: "Missing bling_nf_id" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      try {
        let detail = await blingFetch(token, `/nfe/${blingNfId}`, 1, 1);
        // retry 401 (token expirado) uma vez
        if (detail?.error) throw new Error(JSON.stringify(detail.error));
        const d = detail.data || {};
        // Tenta vários nomes de campo possíveis para o link do DANFE/XML
        const pdf =
          d.pdf || d.linkPDF || d.linkPdf || d.linkDanfe || d.danfe || d.link || null;
        const xml = d.xml || d.linkXml || d.linkXML || null;

        // Auto-cura: ao baixar a NF, também resolve a observação (nº do pedido)
        // — do JSON ou do XML — e persiste. Se ela tiver o código e a NF ainda
        // não estiver vinculada, dispara o casamento na hora. Assim o simples ato
        // de baixar a NF já vincula o pedido, sem esperar o cron.
        const obs = await resolveNfeObs(d, xml);
        const hasCode = !!(obs && OBS_CODE_REGEX.test(obs));

        // Cacheia links + observação + o DETALHE completo (raw_data) — o detalhe
        // é bem mais rico que o item de lista e serve de fonte para diagnóstico
        // e reprocessamento futuro.
        await supabaseAdmin.from("bling_nfe").update({
          ...(pdf ? { pdf_url: pdf } : {}),
          ...(xml ? { xml_url: xml } : {}),
          ...(obs ? { informacoes_adicionais: obs } : {}),
          ...(hasCode ? { match_status: "pending" } : {}),
          raw_data: d,
          updated_at: new Date().toISOString(),
        }).eq("bling_id", Number(blingNfId));

        // Tenta vincular imediatamente (operação só-DB, rápida).
        if (hasCode) {
          try { await matchNFesToOrders(supabaseAdmin); } catch (_) { /* best-effort */ }
        }

        return new Response(
          JSON.stringify({ success: true, pdf, xml, obs, matched: hasCode, situacao: d.situacao ?? null, keys: Object.keys(d) }),
          { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("[bling-sync] nfe_links error:", msg);
        return new Response(
          JSON.stringify({ success: false, error: msg }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
    }

    const results: Record<string, any> = {};

    // Etapas de BUSCA no Bling (chamadas externas, lentas). NÃO inclui treatment/bridge.
    const FETCH_ENTITIES = ["products", "variacoes", "stock", "contacts", "orders", "order_details", "vendedores", "nfe", "contas_pagar", "contas_receber", "pedidos_compra"];

    // "all"  = pipeline completo numa só invocação (legado — pode estourar o tempo antes do bridge)
    // "fetch" = apenas busca no Bling (sem treatment/bridge) — usado em pipeline por fases
    // O frontend e o cron rodam fetch → treatment → bridge em invocações SEPARADAS,
    // garantindo que o bridge (DB→DB, rápido) sempre execute com orçamento de tempo próprio.
    const entitiesToSync =
        entity === "all"   ? [...FETCH_ENTITIES, "treatment", "bridge"]
      : entity === "fetch" ? FETCH_ENTITIES
      : [entity];

    // Helper to run a sync function with automatic 401 retry
    async function syncWithRetry(
      entityType: string,
      syncFn: (admin: any, tkn: string, logId: string) => Promise<{ synced: number; failed: number }>,
      logId: string
    ): Promise<{ synced: number; failed: number }> {
      try {
        return await syncFn(supabaseAdmin, token, logId);
      } catch (e) {
        const errMsg = e instanceof Error ? e.message : "";
        // If Bling returned 401, force-refresh token and retry ONCE
        if (errMsg.includes("error 401") || errMsg.includes("API error 401") || errMsg.includes("invalid_token")) {
          console.log(`[bling-sync] Got 401 for ${entityType}, force-refreshing token and retrying...`);
          const refreshed = await getValidToken(supabaseAdmin, blingClientId, blingClientSecret, true);
          if (refreshed.error || !refreshed.token) {
            throw new Error(refreshed.error || "Token refresh failed on 401 retry");
          }
          token = refreshed.token; // Update token for subsequent entities too
          return await syncFn(supabaseAdmin, refreshed.token, logId);
        }
        throw e; // Non-401 error, rethrow
      }
    }

    for (const entityType of entitiesToSync) {
      // Create sync log entry
      const { data: logEntry } = await supabaseAdmin
        .from("bling_sync_log")
        .insert({
          entity_type: entityType,
          status: "running",
          triggered_by: user?.id || null,
        })
        .select("id")
        .single();

      const logId = logEntry?.id || "";

      try {
        let result;
        switch (entityType) {
          case "products":
            result = await syncWithRetry(entityType, syncProducts, logId);
            break;
          case "variacoes":
            result = await syncWithRetry(entityType, syncVariacoes, logId);
            break;
          case "stock":
            result = await syncWithRetry(entityType, syncStock, logId);
            break;
          case "contacts":
            result = await syncWithRetry(entityType, syncContacts, logId);
            break;
          case "orders":
            result = await syncWithRetry(entityType, syncOrders, logId);
            break;
          case "order_details":
            result = await syncWithRetry(entityType, syncOrderDetails, logId);
            break;
          case "treatment":
            result = await syncWithRetry(entityType, runTreatment, logId);
            break;
          case "vendedores":
            result = await syncWithRetry(entityType, syncVendedores, logId);
            break;
          case "nfe":
            result = await syncWithRetry(entityType, syncNFe, logId);
            break;
          case "contas_pagar":
            result = await syncWithRetry(entityType, syncContasPagar, logId);
            break;
          case "contas_receber":
            result = await syncWithRetry(entityType, syncContasReceber, logId);
            break;
          case "pedidos_compra":
            result = await syncWithRetry(entityType, syncPedidosCompra, logId);
            break;
          case "bridge":
            result = await bridgeOrdersToCarbohub(supabaseAdmin, logId);
            break;
          default:
            throw new Error(`Unknown entity: ${entityType}`);
        }

        await supabaseAdmin
          .from("bling_sync_log")
          .update({
            status: "completed",
            records_synced: result.synced,
            records_failed: result.failed,
            finished_at: new Date().toISOString(),
          })
          .eq("id", logId);

        results[entityType] = result;
      } catch (e) {
        const errMsg = e instanceof Error ? e.message : "Unknown error";
        console.error(`[bling-sync] Sync FAILED for ${entityType}:`, errMsg);

        await supabaseAdmin
          .from("bling_sync_log")
          .update({
            status: "failed",
            error_message: errMsg,
            finished_at: new Date().toISOString(),
          })
          .eq("id", logId);

        results[entityType] = { error: errMsg };
      }
    }

    return new Response(
      JSON.stringify({ success: true, data: results }),
      { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  } catch (error: unknown) {
    console.error("Error in bling-sync:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ success: false, error: errorMessage }),
      { status: 500, headers: { "Content-Type": "application/json", ...getCorsHeaders(req) } }
    );
  }
});
