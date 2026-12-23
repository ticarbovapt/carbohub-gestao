// ─────────────────────────────────────────────────────────────────────────────
// vapt-chat-cobranca — o pagamento do assistente do site (carbovapt.com) no Asaas
//
//   POST {conversa, forma}            Cartão: abre o checkout do Asaas e devolve o link
//   POST {conversa, forma, documento} Pix dentro da conversa: devolve o copia e cola e o QR Code
//   POST {conversa, forma, cartao}    Cartão dentro da conversa: cobra na hora e diz se foi aprovado
//   GET  ?conversa=&cobranca=         diz em que pé está: aguardando | pago | …
//
// verify_jwt = false — quem chama é o navegador do visitante, sem login e sem
// segredo. A guarda (toda em `_shared/vaptPagamento.ts`): só as origens do
// site; o navegador manda só a conversa e a forma, e o VALOR sai do banco
// (20261315); "pago" só com o que o Asaas disse.
//
// ⚠️ Sem `ASAAS_API_KEY` (ou com uma chave que não é do Asaas) responde 503 e
//    o chat segue pelo consultor. Publicar esta função não liga nada.
// ⚠️ O ambiente vem da própria chave: `$aact_prod_` é produção, `$aact_hmlg_`
//    é o ambiente de testes. Nunca do pedido.
// ─────────────────────────────────────────────────────────────────────────────
import { createClient } from "npm:@supabase/supabase-js@2.39.3";
import {
  atenderCobranca, baseDoAsaas, clienteDoCartao, clienteDoPix, cobrancaDoCartao, cobrancaDoPix, ehCobrancaDireta, estadoDoPagamento,
  type Estado, type ResultadoDaReserva,
} from "../_shared/vaptPagamento.ts";
import { IMAGEM_DO_ITEM } from "../_shared/vaptPagamentoImagem.ts";

const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ASAAS_API_KEY = (Deno.env.get("ASAAS_API_KEY") ?? "").trim();
const BASE = baseDoAsaas(ASAAS_API_KEY);

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function rpc<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(nome, args);
  if (error) throw new Error(`${nome}: ${error.message}`);
  return data as T;
}

/** Chamada ao Asaas. O erro leva o código e a descrição dele, nunca a chave. */
async function asaas(metodo: string, caminho: string, corpo?: unknown, espera = 15_000): Promise<Record<string, unknown>> {
  const r = await fetch(`${BASE}${caminho}`, {
    method: metodo,
    headers: { "access_token": ASAAS_API_KEY, "Content-Type": "application/json", "User-Agent": "carbohub-assistente-do-site" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(espera),
  });
  const texto = await r.text();
  let lido: Record<string, unknown> = {};
  try { lido = JSON.parse(texto); } catch { /* resposta que não é JSON */ }
  if (!r.ok) {
    const erros = Array.isArray(lido.errors) ? (lido.errors as { code?: string; description?: string }[]) : [];
    const motivo = erros.map((e) => `${e.code ?? "?"}: ${e.description ?? ""}`).join(" | ") || texto.slice(0, 200);
    throw new Error(`Asaas ${r.status} em ${metodo} ${caminho.split("?")[0]} — ${motivo}`);
  }
  return lido;
}

async function resumirOrigem(ip: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${ip}|${SERVICE_ROLE_KEY}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

Deno.serve((req) => atenderCobranca(req, {
  ligado: !!BASE,
  imagem: IMAGEM_DO_ITEM,
  resumirOrigem,
  reservar: (conversa, forma, origem) =>
    rpc<ResultadoDaReserva>("carbo_vapt_chat_cobranca_reservar", { p_conversa: conversa, p_forma: forma, p_origem: origem }),
  criarCheckout: async (corpo) => {
    const c = await asaas("POST", "/checkouts", corpo);
    return { id: String(c.id ?? ""), link: String(c.link ?? "") };
  },
  // Pix dentro da conversa: cliente (achado pelo documento, ou criado), cobrança Pix e o QR Code.
  criarPix: async (conversa, r, documento) => {
    const achados = await asaas("GET", `/customers?cpfCnpj=${encodeURIComponent(documento)}&limit=1`);
    const lista = Array.isArray(achados.data) ? (achados.data as { id?: string }[]) : [];
    const cliente = lista[0]?.id ?? String((await asaas("POST", "/customers", clienteDoPix(conversa, r, documento))).id ?? "");
    if (!cliente) throw new Error("o Asaas não devolveu o cliente");
    // O vencimento é hoje, no fuso da operação (Natal/Fortaleza).
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(new Date());
    const p = await asaas("POST", "/payments", cobrancaDoPix(conversa, r, cliente, hoje));
    const id = String(p.id ?? "");
    if (!id) throw new Error("o Asaas não devolveu a cobrança");
    const q = await asaas("GET", `/payments/${encodeURIComponent(id)}/pixQrCode`);
    return { id, link: String(p.invoiceUrl ?? ""), codigo: String(q.payload ?? ""), qr: String(q.encodedImage ?? "") };
  },
  // Cartão dentro da conversa. ⚠️ Nada do cartão é guardado nem escrito em log; o Asaas pede 60 s de espera.
  cobrarCartao: async (conversa, r, c, ip) => {
    const achados = await asaas("GET", `/customers?cpfCnpj=${encodeURIComponent(c.documento)}&limit=1`);
    const lista = Array.isArray(achados.data) ? (achados.data as { id?: string }[]) : [];
    const cliente = lista[0]?.id ?? String((await asaas("POST", "/customers", clienteDoCartao(conversa, r, c))).id ?? "");
    if (!cliente) throw new Error("Asaas 502 — o Asaas não devolveu o cliente");
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(new Date());
    const p = await asaas("POST", "/payments", cobrancaDoCartao(conversa, r, c, cliente, hoje, ip), 75_000);
    return { id: String(p.id ?? ""), status: String(p.status ?? ""), link: String(p.invoiceUrl ?? "") };
  },
  verPix: async (pagamentoId) => {
    const q = await asaas("GET", `/payments/${encodeURIComponent(pagamentoId)}/pixQrCode`);
    return { codigo: String(q.payload ?? ""), qr: String(q.encodedImage ?? "") };
  },
  concluir: async (id, r) => {
    await rpc("carbo_vapt_chat_cobranca_concluir", {
      p_id: id, p_checkout_id: r.checkoutId ?? null, p_link: r.link ?? null,
      p_expira_em: r.expiraEm ?? null, p_embutir: r.embutir ?? false, p_erro: r.erro ?? null,
    });
  },
  estado: (conversa, cobranca, conferir) =>
    rpc("carbo_vapt_chat_cobranca_estado", { p_conversa: conversa, p_id: cobranca, p_conferir: conferir }),
  conferirNoAsaas: async (checkoutId) => {
    if (ehCobrancaDireta(checkoutId)) {
      const p = await asaas("GET", `/payments/${encodeURIComponent(checkoutId)}`);
      return { estado: estadoDoPagamento(p.status as string), pagamentoId: checkoutId };
    }
    const l = await asaas("GET", `/payments?checkoutSession=${encodeURIComponent(checkoutId)}&limit=20`);
    const itens = Array.isArray(l.data) ? (l.data as { id?: string; status?: string }[]) : [];
    for (const p of itens) {
      const e: Estado | null = estadoDoPagamento(p.status);
      if (e) return { estado: e, pagamentoId: p.id ?? null };
    }
    return { estado: null, pagamentoId: null };
  },
  marcar: async (checkoutId, conversa, estado, pagamentoId) => {
    await rpc("carbo_vapt_chat_pagamento_marcar", {
      p_checkout_id: checkoutId, p_conversa: conversa, p_estado: estado, p_pagamento_id: pagamentoId,
    });
  },
}));
