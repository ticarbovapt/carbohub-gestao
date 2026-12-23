// ─────────────────────────────────────────────────────────────────────────────
// vaptPagamento — o pagamento do assistente do site pelo Asaas (20261315)
//
// Duas portas, com guardas diferentes:
//   · `vapt-chat-cobranca`  quem chama é o navegador do visitante (sem segredo):
//                           abre o checkout e responde "já pagou?".
//   · `asaas-webhook`       quem chama é o Asaas, com o token que nós demos a
//                           ele (`asaas-access-token`): avisa pago ou recusado.
//
// ⚠️ O navegador só manda a CONVERSA e a FORMA. O valor, o nome e o telefone
//    saem do banco (`carbo_vapt_chat_cobranca_reservar`).
// ⚠️ "Pago" só nasce de duas fontes: o aviso do Asaas, ou a nossa pergunta ao
//    Asaas (`conferir`). Nunca do que o navegador disse.
// ⚠️ As URLs de retorno do checkout só levam o pagador de volta. Elas NÃO
//    confirmam pagamento (a documentação do Asaas diz o mesmo).
//
// Regras puras e as respostas HTTP, sem Deno e sem rede, para o vitest
// (`src/test/vapt-chat/vaptPagamento.test.ts`).
// ─────────────────────────────────────────────────────────────────────────────
import { ipDaChamada, origemDoSite } from "./vaptChat.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Produção ou testes, pela cara da chave. Chave de outro formato: não chama ninguém. */
export function baseDoAsaas(chave: string | null | undefined): string | null {
  const c = (chave ?? "").trim();
  if (c.startsWith("$aact_prod_")) return "https://api.asaas.com/v3";
  if (c.startsWith("$aact_hmlg_")) return "https://api-sandbox.asaas.com/v3";
  return null;
}

/** Para onde o Asaas devolve o pagador. Páginas do site que só dizem "volte à conversa". */
export const RETORNO = {
  successUrl: "https://carbovapt.com/pagamento/concluido",
  cancelUrl: "https://carbovapt.com/pagamento/cancelado",
  expiredUrl: "https://carbovapt.com/pagamento/cancelado",
} as const;

/** Quanto tempo o checkout fica aberto. O Asaas aceita de 10 a 1440 minutos. */
export const MINUTOS_DO_CHECKOUT = 60;
/** "Até 6x sem juros no cartão", como o chat promete. */
export const PARCELAS_NO_CARTAO = 6;

export interface Reserva {
  id: string;
  valor: number;
  categoria: string;
  nome: string | null;
  telefone: string | null;
}

/** O corpo do `POST /v3/checkouts`. `imagem` é o PNG do item em base64 (o Asaas exige). */
export function corpoDoCheckout(conversa: string, forma: "Pix" | "Cartão", r: Reserva, imagem: string): Record<string, unknown> {
  const cartao = forma === "Cartão";
  const fone = (r.telefone ?? "").replace(/\D/g, "");
  const cliente: Record<string, string> = {};
  if (r.nome) cliente.name = r.nome.slice(0, 100);
  if (fone.length === 10 || fone.length === 11) cliente.phone = fone;
  return {
    billingTypes: [cartao ? "CREDIT_CARD" : "PIX"],
    chargeTypes: cartao ? ["DETACHED", "INSTALLMENT"] : ["DETACHED"],
    ...(cartao ? { installment: { maxInstallmentCount: PARCELAS_NO_CARTAO } } : {}),
    minutesToExpire: MINUTOS_DO_CHECKOUT,
    externalReference: conversa,
    callback: { ...RETORNO },
    items: [{
      name: "Descarbonização CarboVapt",
      description: `Descarbonização de motor · veículo ${r.categoria.toLowerCase()}`.slice(0, 150),
      quantity: 1,
      value: r.valor,
      imageBase64: imagem,
    }],
    // Só o que a conversa já sabe; CPF, e-mail e endereço a pessoa preenche no checkout.
    ...(Object.keys(cliente).length ? { customerData: cliente } : {}),
  };
}

export type Estado = "pago" | "recusado" | "cancelado" | "expirado";

/** O status de uma cobrança do Asaas, visto pelo chat. `null` = ainda esperando. */
export function estadoDoPagamento(status: string | null | undefined): Estado | null {
  switch (status) {
    case "RECEIVED": case "CONFIRMED": case "RECEIVED_IN_CASH": return "pago";
    default: return null;
  }
}

export interface AvisoDoAsaas {
  id: string;
  evento: string;
  estado: Estado | null;
  checkoutId: string | null;
  conversa: string | null;
  pagamentoId: string | null;
}

/** Lê o aviso do Asaas. Evento que não interessa volta com `estado: null`. */
export function lerAvisoDoAsaas(bruto: unknown): AvisoDoAsaas | null {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  const b = bruto as Record<string, unknown>;
  const id = typeof b.id === "string" ? b.id.slice(0, 200) : "";
  const evento = typeof b.event === "string" ? b.event.slice(0, 80) : "";
  if (!id || !evento) return null;
  const txt = (v: unknown) => (typeof v === "string" && v ? v.slice(0, 200) : null);
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const checkout = obj(b.checkout), pagamento = obj(b.payment);

  let estado: Estado | null = null;
  if (evento === "CHECKOUT_PAID" || evento === "PAYMENT_CONFIRMED" || evento === "PAYMENT_RECEIVED") estado = "pago";
  else if (evento === "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED" || evento === "PAYMENT_REPROVED_BY_RISK_ANALYSIS") estado = "recusado";
  else if (evento === "CHECKOUT_CANCELED") estado = "cancelado";
  else if (evento === "CHECKOUT_EXPIRED") estado = "expirado";

  const ref = txt(pagamento.externalReference) ?? txt(checkout.externalReference);
  return {
    id, evento, estado,
    checkoutId: txt(checkout.id) ?? txt(pagamento.checkoutSession),
    conversa: ref && UUID.test(ref) ? ref.toLowerCase() : null,
    pagamentoId: txt(pagamento.id),
  };
}

/**
 * A página do checkout aceita abrir dentro da conversa (num quadro)? Lê os
 * cabeçalhos que proíbem isso. Na dúvida, não: o chat abre em outra aba.
 */
export function podeEmbutir(h: { get(nome: string): string | null }): boolean {
  if ((h.get("x-frame-options") ?? "").trim()) return false;
  const csp = (h.get("content-security-policy") ?? "").toLowerCase();
  const m = csp.match(/frame-ancestors([^;]*)/);
  if (!m) return true;
  const fontes = m[1].trim().split(/\s+/).filter(Boolean);
  return fontes.includes("*") || fontes.includes("https:") || fontes.includes("https://carbovapt.com");
}

/**
 * O motivo que o Asaas deu, para ir na resposta: sem nada que pareça chave e
 * curto. É a mensagem de validação dele ("o domínio não está cadastrado…"),
 * e é o que deixa descobrir por que um checkout não saiu sem abrir o banco.
 */
export function motivoSemChave(erro: string): string {
  return erro.replace(/\$aact_[^\s"'|]*/g, "[chave]").slice(0, 240);
}

/** Comparação em tempo constante (o token do aviso). */
export function iguais(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ── As respostas HTTP ────────────────────────────────────────────────────────

function cabecalhos(origem: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origem,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };
}
function json(status: number, corpo: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json", ...extra } });
}

export interface ResultadoDaReserva {
  ok: boolean; motivo?: string; teste?: boolean; reuso?: boolean;
  id?: string; link?: string; embutir?: boolean; valor?: number; categoria?: string;
  nome?: string | null; telefone?: string | null;
}

export interface PortaDaCobranca {
  /** `false` quando falta a chave do Asaas no servidor (ou ela não é uma chave do Asaas). */
  ligado: boolean;
  resumirOrigem(ip: string): Promise<string>;
  reservar(conversa: string, forma: "Pix" | "Cartão", origem: string): Promise<ResultadoDaReserva>;
  /** Cria o checkout no Asaas. Devolve o id e o link, ou lança. */
  criarCheckout(corpo: Record<string, unknown>): Promise<{ id: string; link: string }>;
  verEmbutir(link: string): Promise<boolean>;
  concluir(id: string, r: { checkoutId?: string; link?: string; expiraEm?: string; embutir?: boolean; erro?: string }): Promise<void>;
  estado(conversa: string, cobranca: string, conferir: boolean): Promise<{ status: string; checkout_id?: string | null; conferir?: boolean }>;
  /** Pergunta ao Asaas se o checkout já tem pagamento confirmado. */
  conferirNoAsaas(checkoutId: string): Promise<{ estado: Estado | null; pagamentoId: string | null }>;
  marcar(checkoutId: string | null, conversa: string | null, estado: Estado, pagamentoId: string | null): Promise<void>;
  imagem: string;
}

/** `vapt-chat-cobranca`: POST abre o checkout; GET diz em que pé está. */
export async function atenderCobranca(req: Request, dep: PortaDaCobranca): Promise<Response> {
  const origem = origemDoSite(req.headers.get("origin"));
  if (!origem) return json(403, { erro: "origem não permitida" }, { "Vary": "Origin" });
  const cors = cabecalhos(origem);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const conversa = (q.get("conversa") ?? "").toLowerCase(), cobranca = (q.get("cobranca") ?? "").toLowerCase();
    if (!UUID.test(conversa) || !UUID.test(cobranca)) return json(400, { erro: "pedido inválido" }, cors);
    try {
      let e = await dep.estado(conversa, cobranca, dep.ligado);
      if (e.conferir && e.checkout_id) {
        // O aviso do Asaas pode atrasar (ou nem estar cadastrado): perguntamos nós.
        try {
          const r = await dep.conferirNoAsaas(e.checkout_id);
          if (r.estado) {
            await dep.marcar(e.checkout_id, conversa, r.estado, r.pagamentoId);
            e = { status: r.estado };
          }
        } catch (x) {
          console.warn("[vapt-chat-cobranca] conferência no Asaas falhou:", (x as Error)?.message ?? x);
        }
      }
      return json(200, { status: e.status }, cors);
    } catch (x) {
      console.error("[vapt-chat-cobranca] falha ao ler o estado:", (x as Error)?.message ?? x);
      return json(500, { erro: "não foi possível consultar" }, cors);
    }
  }

  if (req.method !== "POST") return json(405, { erro: "método não permitido" }, cors);

  let b: Record<string, unknown>;
  try {
    const corpo = await req.text();
    if (corpo.length > 2000) return json(413, { erro: "corpo grande demais" }, cors);
    const lido = JSON.parse(corpo);
    if (!lido || typeof lido !== "object" || Array.isArray(lido)) throw new Error("corpo");
    b = lido as Record<string, unknown>;
  } catch {
    return json(400, { erro: "pedido inválido" }, cors);
  }
  const conversa = typeof b.conversa === "string" ? b.conversa.trim().toLowerCase() : "";
  const forma = b.forma === "Pix" || b.forma === "Cartão" ? b.forma : null;
  if (!UUID.test(conversa) || !forma) return json(400, { erro: "pedido inválido" }, cors);

  // Sem a chave no servidor o chat segue pelo consultor: 503 é o sinal.
  if (!dep.ligado) return json(503, { erro: "pagamento indisponível" }, cors);

  let reserva: ResultadoDaReserva;
  try {
    reserva = await dep.reservar(conversa, forma, await dep.resumirOrigem(ipDaChamada(req)));
  } catch (x) {
    console.error("[vapt-chat-cobranca] falha ao reservar:", (x as Error)?.message ?? x);
    return json(500, { erro: "não foi possível abrir o pagamento" }, cors);
  }
  if (!reserva.ok) return json(reserva.motivo === "ja_pago" ? 200 : 409, { erro: "pagamento indisponível", motivo: reserva.motivo ?? null, status: reserva.motivo === "ja_pago" ? "pago" : undefined }, cors);
  if (reserva.teste) return json(200, { teste: true }, cors);
  if (reserva.reuso) return json(200, { cobranca: reserva.id, link: reserva.link, embutir: !!reserva.embutir, valor: reserva.valor }, cors);

  const id = reserva.id as string;
  try {
    const corpo = corpoDoCheckout(conversa, forma, {
      id, valor: Number(reserva.valor), categoria: String(reserva.categoria ?? ""), nome: reserva.nome ?? null, telefone: reserva.telefone ?? null,
    }, dep.imagem);
    let c: { id: string; link: string };
    try {
      c = await dep.criarCheckout(corpo);
    } catch (x) {
      // O Asaas valida os dados do cliente (um telefone digitado errado basta
      // para recusar). Dado ruim não pode impedir o pagamento: tenta sem eles,
      // e a pessoa preenche tudo no checkout.
      if (!("customerData" in corpo) || !/^Asaas 400 /.test(String((x as Error)?.message ?? ""))) throw x;
      console.warn("[vapt-chat-cobranca] recusado com os dados do cliente; tentando sem:", (x as Error).message);
      const { customerData: _fora, ...semCliente } = corpo;
      c = await dep.criarCheckout(semCliente);
    }
    if (!/^https:\/\//.test(c.link)) throw new Error("o Asaas não devolveu o link do checkout");
    let embutir = false;
    try { embutir = await dep.verEmbutir(c.link); } catch { /* na dúvida, outra aba */ }
    const expiraEm = new Date(Date.now() + MINUTOS_DO_CHECKOUT * 60_000).toISOString();
    await dep.concluir(id, { checkoutId: c.id, link: c.link, expiraEm, embutir });
    return json(200, { cobranca: id, link: c.link, embutir, valor: Number(reserva.valor) }, cors);
  } catch (x) {
    const erro = String((x as Error)?.message ?? x).slice(0, 400);
    console.error("[vapt-chat-cobranca] o checkout não saiu:", erro);
    try { await dep.concluir(id, { erro }); } catch { /* o erro já foi dito acima */ }
    return json(502, { erro: "pagamento indisponível", detalhe: motivoSemChave(erro) }, cors);
  }
}

export interface PortaDoAviso {
  /** O token que cadastramos no Asaas (`ASAAS_WEBHOOK_TOKEN`). Vazio = segredo ausente no servidor. */
  token: string;
  /** Guarda o aviso. `true` se é novo; `false` se o Asaas repetiu. */
  registrar(a: AvisoDoAsaas, bruto: unknown): Promise<boolean>;
  marcar(checkoutId: string | null, conversa: string | null, estado: Estado, pagamentoId: string | null): Promise<void>;
}

/**
 * `asaas-webhook`. ⚠️ O Asaas só aceita **200** como "recebi": qualquer outro
 * código conta como falha, e 15 falhas seguidas PAUSAM a fila dele. Por isso
 * aviso lido e que não interessa também volta 200.
 */
export async function atenderAviso(req: Request, dep: PortaDoAviso): Promise<Response> {
  if (req.method !== "POST") return json(405, { erro: "método não permitido" });
  // Segredo: FECHA quando ele não existe (500, problema nosso); errado é 401.
  if (!dep.token) {
    console.error("[asaas-webhook] ASAAS_WEBHOOK_TOKEN ausente no servidor — recusando tudo");
    return json(500, { erro: "ASAAS_WEBHOOK_TOKEN ausente no servidor." });
  }
  if (!iguais(req.headers.get("asaas-access-token") ?? "", dep.token)) {
    console.warn("[asaas-webhook] chamada sem o token do aviso — recusada");
    return json(401, { erro: "não autorizado" });
  }

  let bruto: unknown;
  try { bruto = JSON.parse(await req.text()); } catch { return json(200, { ok: true, ignorado: "corpo ilegível" }); }
  const a = lerAvisoDoAsaas(bruto);
  if (!a) return json(200, { ok: true, ignorado: "sem id ou evento" });

  try {
    const novo = await dep.registrar(a, bruto);
    if (novo && a.estado && (a.checkoutId || a.conversa)) {
      await dep.marcar(a.checkoutId, a.conversa, a.estado, a.pagamentoId);
    }
    return json(200, { ok: true, repetido: !novo });
  } catch (x) {
    // Aqui sim devolvemos erro: o Asaas tenta de novo, e é o que queremos.
    console.error(`[asaas-webhook] falha ao tratar ${a.evento}:`, (x as Error)?.message ?? x);
    return json(500, { erro: "não foi possível registrar" });
  }
}
