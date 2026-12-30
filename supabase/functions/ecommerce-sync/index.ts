import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { contasAtivas, getMlToken, marcarSync, type ContaML as ContaMLRow } from "../_shared/ml.ts";
import {
  getNuvemshopCreds, fetchNuvemshopOrdersSince, mapNuvemshopOrder, enrichUnitsReal,
} from "../_shared/nuvemshop.ts";
import {
  gravarRastreio, type EventoRastreio, type StatusRastreio,
} from "../_shared/rastreio.ts";
import { getShopeeCreds, chamarShopee } from "../_shared/shopee.ts";
import { mapearPedido, lerRastreio } from "../_shared/shopeePedido.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

// ⚠️ DUAS contas de Mercado Livre desde 21/09/2026, e o nome da plataforma e
// tambem a CHAVE em system_tokens — e por isso que `mercadolivre_full` serve
// para as duas coisas sem mapa intermediario.
//
// No `mercadolivre` (LogHouse) o despacho e nosso e a venda deduz estoque; no
// `mercadolivre_full` a mercadoria ja esta no galpao do ML e a venda NAO tira
// nada daqui — quem tira e a remessa de reposicao. Ver a migracao 20260985.
type Platform =
  | "mercadolivre" | "mercadolivre_full"
  | "amazon" | "tiktok" | "shopee" | "nuvemshop";

// Contas de Mercado Livre. A chave e o `platform` gravado em
// ecommerce_orders — e, na tabela `ml_accounts`, o `platform_key`.
type ContaML = "mercadolivre" | "mercadolivre_full";

// ─── Token helper ─────────────────────────────────────────────────────────────

async function getMercadoLivreToken(conta: ContaML = "mercadolivre"): Promise<{ accessToken: string; sellerId: string; lastSyncedAt: Date } | null> {
  // ⚠️ `ml_accounts` primeiro, `system_tokens` como RESERVA.
  //
  // A reserva nao e zelo excessivo: enquanto a migracao 20260986 nao rodar, a
  // tabela nova nao existe — e sem ela esta funcao devolveria null e o ML
  // pararia de sincronizar no instante do deploy. Com a reserva, a ordem entre
  // migracao e push deixa de importar.
  //
  // ⚠️ E a renovacao NAO mora mais aqui. Ela esta em `_shared/ml.ts`, porque o
  // refresh_token do ML e de USO UNICO: duas implementacoes do mesmo refresh
  // queimam o token uma da outra. Era exatamente o que acontecia entre esta
  // funcao e a `ml-auth`.
  const contas = await contasAtivas(supabase as never);
  const encontrada = (contas as ContaMLRow[]).find((c) => c.platform_key === conta);

  if (encontrada) {
    const token = await getMlToken(supabase as never, encontrada);
    if (!token) {
      console.warn(`[${conta}] sem token valido (status=${encontrada.status}) — pulando`);
      return null;
    }
    return {
      accessToken: token,
      sellerId: String(encontrada.seller_id),
      lastSyncedAt: encontrada.last_synced_at
        ? new Date(encontrada.last_synced_at)
        : new Date(Date.now() - 48 * 60 * 60 * 1000),
    };
  }

  // ── RESERVA: o mundo antes da 20260986 ──────────────────────────────────
  const { data, error } = await supabase
    .from("system_tokens")
    .select("access_token,refresh_token,expires_at,seller_id,last_synced_at")
    .eq("id", conta)
    .maybeSingle();

  if (error || !data) {
    // ⚠️ Conta nao conectada NAO e erro: ate a segunda passar pelo OAuth, ela
    // simplesmente nao sincroniza. Falhar aqui derrubaria a rodada inteira e
    // levaria junto a conta que FUNCIONA.
    console.warn(`[${conta}] sem conta em ml_accounts nem em system_tokens — pulando`);
    return null;
  }

  // ⚠️ Na reserva NAO renovamos: renovar aqui seria a segunda implementacao do
  // refresh, que e o defeito que estamos corrigindo. Token vencido nesta janela
  // significa que a migracao precisa rodar — e o log diz isso.
  const expiraEm = data.expires_at ? new Date(data.expires_at).getTime() : 0;
  if (Date.now() >= expiraEm) {
    console.warn(`[${conta}] token de system_tokens vencido. Rode a migracao 20260986 para a renovacao voltar a funcionar.`);
    return null;
  }

  return {
    accessToken: data.access_token as string,
    sellerId: String(data.seller_id),
    lastSyncedAt: data.last_synced_at
      ? new Date(data.last_synced_at as string)
      : new Date(Date.now() - 48 * 60 * 60 * 1000),
  };
}

// ─── Platform pullers ─────────────────────────────────────────────────────────

async function pullMercadoLivre(conta: ContaML = "mercadolivre"): Promise<Record<string, unknown>[]> {
  const creds = await getMercadoLivreToken(conta);
  if (!creds) return [];
  const { accessToken, sellerId, lastSyncedAt } = creds;

  // Always sync from last checkpoint — covers gaps of any length (weekend, vacation, etc.)
  // Cap at 30 days to avoid hitting ML API limits
  const maxLookback = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const since = lastSyncedAt < maxLookback ? maxLookback : lastSyncedAt;

  console.log(`[${conta}] Syncing from ${since.toISOString()}`);
  // ⚠️ Filtra por ATUALIZAÇÃO, não por criação.
  //
  // Era `date_created.from`. Com ele, o pedido só é buscado na janela em que
  // nasceu: despachado ou entregue depois, nunca mais volta — e o status dele
  // congela para sempre no nosso espelho. Foi assim que 25 pedidos do ML já
  // entregues ficaram parados em "pago" e a esteira nunca os moveu.
  //
  // `order.date_last_updated.from` traz de volta todo pedido que MUDOU desde o
  // checkpoint, que é exatamente quando há algo novo para gravar.
  const base = `https://api.mercadolibre.com/orders/search?seller=${sellerId}`
    + `&sort=date_desc&order.date_last_updated.from=${since.toISOString()}`;
  // ⚠️ PAGINADO (escala de 100×, 16/11/2026). Era UMA chamada sem `offset`:
  // o teto de 50 do ML cortava o excedente em silêncio, e como o checkpoint
  // avançava, a janela perdida não era relida. Agora lê `paging.total` páginas
  // de 50 (teto de 60 páginas = 3.000 pedidos por rodada). Estourou o teto ⇒
  // NÃO avança o checkpoint (a próxima rodada relê a mesma janela; o upsert é
  // idempotente) e o erro fica escrito na conta — "cortou" não pode parecer
  // "leu tudo".
  const POR_PAGINA = 50, MAX_PAGINAS = 60;
  const resultados: Record<string, unknown>[] = [];
  let total = 0;
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const res = await fetch(`${base}&limit=${POR_PAGINA}&offset=${pagina * POR_PAGINA}`,
      { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) {
      // ⚠️ Registra o erro NA CONTA, não só no console. Antes daqui saía um
      // `return []` mudo — "nunca tentou" e "tentou e a API recusou" tinham a
      // MESMA cara (quase custou um diagnóstico errado em 21/09/2026).
      // `p_fatal: false`: 429, 500 e blip de rede não pedem OAuth manual. Só
      // `invalid_grant` pede, e quem decide isso é o getMlToken.
      // Falhou no MEIO da paginação: o que veio fica sem gravar e o checkpoint
      // não anda — a rodada seguinte relê tudo.
      const corpo = await res.text().catch(() => "");
      console.error(`[${conta}] API error`, res.status, corpo.slice(0, 200));
      await supabase.rpc("ml_conta_marcar_erro", {
        p_seller_id: Number(sellerId),
        p_erro: `orders/search ${res.status} (página ${pagina + 1}): ${corpo.slice(0, 300)}`,
        p_fatal: false,
      });
      return [];
    }
    const j = await res.json() as { results: Record<string, unknown>[]; paging?: { total?: number } };
    resultados.push(...(j.results ?? []));
    total = Number(j.paging?.total ?? resultados.length);
    if (!(j.results ?? []).length || resultados.length >= total) break;
  }
  if (resultados.length < total) {
    console.error(`[${conta}] ⚠️ ${total} pedidos na janela, lidos ${resultados.length} (teto de páginas)`);
    await supabase.rpc("ml_conta_marcar_erro", {
      p_seller_id: Number(sellerId),
      p_erro: `orders/search: ${total} pedidos na janela e o teto de ${MAX_PAGINAS} páginas leu ${resultados.length}`,
      p_fatal: false,
    });
  }
  const json = { results: resultados };
  const lidoInteiro = resultados.length >= total;

  // Status do envio, um por pedido (não por item: o envio é do pedido inteiro).
  // Três por vez e com respiro: o limite do ML é POR APLICAÇÃO (as duas contas
  // dividem), e rajada aqui é o que dá 429 `local_rate_limited` na outra.
  const envioPorPedido = new Map<string, string | null>();
  // Cidade/UF do destinatário, que vem na MESMA resposta do /shipments — vai
  // para `raw._entrega` (Mapa ao vivo). O /orders/search não traz endereço.
  const entregaPorPedido = new Map<string, { cidade: string | null; uf: string | null }>();
  const fila = [...(json.results ?? [])];
  const operario = async () => {
    for (let order = fila.shift(); order; order = fila.shift()) {
      const shippingId = (order.shipping as Record<string, unknown>)?.id;
      const envio = await fetchMLShipmentStatus(accessToken, shippingId);
      envioPorPedido.set(String(order.id), envio.status);
      if (envio.entrega) entregaPorPedido.set(String(order.id), envio.entrega);
      await new Promise((r) => setTimeout(r, 150));
    }
  };
  await Promise.all([operario(), operario(), operario()]);

  const rows = (json.results ?? []).flatMap((order) => {
    const items = order.order_items as Record<string, unknown>[] ?? [];
    // O envio manda quando existe; senão vale o status do pagamento.
    const statusFinal = envioPorPedido.get(String(order.id))
      ?? normalizeMLStatus(String(order.status ?? ""));
    // ⚠️ Quando a compra é um PACK (o cliente levou mais de um anúncio de uma
    // vez), o ML cria um `pack_id` e é ELE que o Bling registra como número da
    // loja — não o id do pedido. Compra de anúncio único não tem pack, e aí os
    // dois números coincidem, que é por isso que parte casava e parte não.
    //
    // Sem isto, todo pedido de carrinho fica órfão: existe dos dois lados e
    // nunca se encontra, e o card não avança na esteira.
    const numeroDaLoja = String((order as any).pack_id ?? order.id);
    return items.map((item) => ({
      platform:     conta,
      order_id:     `${order.id}-${(item.item as Record<string, unknown>)?.id}`,
      product_sku:  (item.item as Record<string, unknown>)?.seller_sku ?? null,
      product_name: (item.item as Record<string, unknown>)?.title ?? null,
      quantity:     Number(item.quantity ?? 1),
      units_real:   Number(item.quantity ?? 1),
      unit_price:   Number(item.unit_price ?? 0),
      total:        Number(item.unit_price ?? 0) * Number(item.quantity ?? 1),
      status:       statusFinal,
      platform_order_number: numeroDaLoja,
      ordered_at:   String(order.date_created ?? new Date().toISOString()),
      sync_source:  "cron",
      raw:          entregaPorPedido.has(String(order.id))
        ? { ...order, _entrega: entregaPorPedido.get(String(order.id)) }
        : order,
    }));
  });

  // ── O envio anda sem o pedido "mudar" (30/12/2026, 20261348) ─────────────
  //
  // Medido: 52 pedidos do Full de até 35 dias com o nosso status em `paid`.
  // Despachar e entregar NÃO mexem no `date_last_updated` do pedido, então a
  // busca acima nunca os traz de volta. Aqui o banco entrega os pedidos em
  // `paid`/`shipped` conferidos há mais tempo, o envio de cada um é
  // perguntado ao ML e o status volta para o banco (só avança ou cancela).
  // ⚠️ Nunca derruba a rodada: é conferência, não a leitura dos pedidos.
  try {
    const jaLidos = new Set(resultados.map((o) => String(o.id)));
    const { data: aConferir, error: errFila } = await supabase.rpc("ecommerce_envios_a_conferir", {
      p_platform: conta, p_limite: 25,
    });
    if (errFila) {
      if (errFila.code !== "PGRST202") console.error(`[${conta}] conferência de envios:`, errFila.message);
    } else {
      const pendentes = ((aConferir ?? []) as Array<{ pedido_id: string; shipping_id: string | null }>)
        .filter((x) => x.shipping_id && !jaLidos.has(String(x.pedido_id)));
      const achados: Array<{ pedido_id: string; status: string }> = [];
      const trabalhador = async () => {
        for (let x = pendentes.shift(); x; x = pendentes.shift()) {
          const envio = await fetchMLShipmentStatus(accessToken, x.shipping_id);
          if (envio.status) achados.push({ pedido_id: String(x.pedido_id), status: envio.status });
          await new Promise((r) => setTimeout(r, 150));
        }
      };
      await Promise.all([trabalhador(), trabalhador(), trabalhador()]);
      if (achados.length) {
        const { data: ret, error: errAplica } = await supabase.rpc("ecommerce_envio_aplicar", {
          p_platform: conta, p_itens: achados,
        });
        if (errAplica) console.error(`[${conta}] conferência de envios não gravou:`, errAplica.message);
        else console.log(`[${conta}] envios reconferidos: ${achados.length}`, JSON.stringify(ret));
      }
    }
  } catch (e) {
    console.error(`[${conta}] conferência de envios falhou:`, (e as Error).message);
  }

  // Update checkpoint so next run starts from now (no gaps, no double-fetching unnecessarily)
  // ⚠️ Checkpoint POR CONTA. Um checkpoint compartilhado faria a conta que
  // sincroniza primeiro avancar o relogio da outra, e a segunda perderia a
  // janela — pedido nunca buscado, sem erro nenhum.
  //
  // Gravado nos DOIS lugares enquanto a reserva existir: se alguem voltar para
  // system_tokens, o checkpoint nao anda para tras e a rodada seguinte nao
  // rele 48 h de pedidos.
  if (lidoInteiro) {
    await marcarSync(supabase as never, Number(creds.sellerId));
    await supabase.from("system_tokens")
      .update({ last_synced_at: new Date().toISOString() })
      .eq("id", conta);
  }

  return rows;
}

// ── Status do ENVIO no Mercado Livre ──────────────────────────────────────
//
// ⚠️ `order.status` do ML é o status do PAGAMENTO — ele chega em `paid` e
// para ali para sempre. O andamento do envio mora noutro recurso, apontado por
// `order.shipping.id`, e é preciso buscá-lo: GET /shipments/{id}.
//
// Sem isto, todo pedido do ML fica eternamente em "paid" no nosso espelho e a
// esteira do on-line nunca move o card para "em trânsito"/"entregue" — foi
// exatamente o que aconteceu: 25 pedidos do ML empilhados na etiqueta, todos
// já entregues na vida real.
//
// Uma chamada por pedido, dentro da integração que já existe. Falha em
// consultar NÃO derruba o pedido: devolve null e o status do pagamento vale,
// que é o comportamento antigo.
async function fetchMLShipmentStatus(
  accessToken: string, shippingId: unknown
): Promise<{ status: string | null; entrega: { cidade: string | null; uf: string | null } | null }> {
  const nada = { status: null, entrega: null };
  const id = shippingId != null ? String(shippingId) : "";
  if (!id) return nada;
  try {
    const res = await fetch(`https://api.mercadolibre.com/shipments/${id}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) { console.error("[mercadolivre] shipment", id, res.status); return nada; }
    const s = await res.json() as MLShipment;

    // A mesma resposta que já pagávamos traz o rastreio: número e as datas de
    // cada etapa. Antes só o `status` era aproveitado e o resto ia para o lixo.
    await gravarRastreioML(accessToken, s);

    return { status: normalizeMLShipmentStatus(String(s?.status ?? "")), entrega: entregaDoEnvioML(s) };
  } catch (e) {
    console.error("[mercadolivre] shipment", id, "falhou:", e);
    return nada;
  }
}

/** Cidade e UF do destinatário (`receiver_address`). O ML manda a UF como
 *  `BR-RN` no `state.id`; o banco normaliza (carbo_uf_sigla). */
function entregaDoEnvioML(s: MLShipment): { cidade: string | null; uf: string | null } | null {
  const ra = s?.receiver_address;
  const txt = (v: unknown): string | null => {
    const t = v == null ? "" : String(v).trim();
    return t === "" ? null : t;
  };
  const cidade = txt(ra?.city?.name);
  const uf = txt(ra?.state?.id) ?? txt(ra?.state?.name);
  return cidade || uf ? { cidade, uf } : null;
}

interface MLShipment {
  id?: number | string;
  status?: string;
  substatus?: string;
  tracking_number?: string | null;
  tracking_method?: string | null;
  estimated_delivery_time?: { date?: string | null } | null;
  status_history?: Record<string, string | null> | null;
  receiver_address?: {
    city?: { name?: string | null } | null;
    state?: { id?: string | null; name?: string | null } | null;
  } | null;
}

/**
 * Mercado Envios → `rastreio_envios` / `rastreio_eventos`.
 *
 * O ML não expõe o trajeto do transportador (as bipagens de centro de
 * distribuição). O que ele dá é o `status_history`: a data em que o envio
 * entrou em cada etapa. É menos granular que os Correios, mas é o caminho
 * real, com carimbo de tempo — e é o que dá para prometer ao cliente.
 *
 * Sem `tracking_number` não há o que gravar: a chave das nossas tabelas é o
 * código, e envio Flex/retirada não tem um.
 */
async function gravarRastreioML(accessToken: string, s: MLShipment): Promise<void> {
  const codigo = (s.tracking_number ?? "").trim();
  if (!codigo) return;

  // ⚠️ A previsão de entrega NÃO vem no /shipments/{id} — a primeira carga
  // trouxe 24 envios e 101 movimentações com `com_previsao = 0`. Ela mora num
  // recurso à parte, /shipments/{id}/lead_time.
  //
  // Só busco para quem ainda não chegou: em envio entregue a previsão não
  // interessa (o card mostra a data real), e são justamente eles a maioria do
  // acervo — pedir para todos seria dobrar as chamadas para preencher coluna
  // que ninguém lê.
  const jaEntregue = Boolean(s.status_history?.date_delivered);
  const previsao = jaEntregue ? null : await buscarPrevisaoML(accessToken, s.id);

  const h = s.status_history ?? {};
  // Ordem do fluxo, não do objeto: o JSON não garante ordem de chave, e um
  // trajeto fora de ordem no card parece dado corrompido.
  const marcos: Array<[keyof typeof h, string, StatusRastreio]> = [
    ["date_handling",      "Pedido em preparação",           "postado"],
    ["date_ready_to_ship", "Pronto para envio",              "postado"],
    ["date_shipped",       "Coletado pela transportadora",   "em_transito"],
    ["date_first_visit",   "Saiu para entrega",              "saiu_entrega"],
    ["date_delivered",     "Entregue",                       "entregue"],
    ["date_not_delivered", "Tentativa de entrega sem sucesso", "problema"],
    ["date_cancelled",     "Envio cancelado",                "cancelado"],
  ];

  const eventos: EventoRastreio[] = [];
  for (const [chave, descricao, status] of marcos) {
    const quando = h[chave];
    if (quando) eventos.push({ ocorrido_em: new Date(quando).toISOString(), descricao, status });
  }

  const entregue = h["date_delivered"] ?? null;
  await gravarRastreio(supabase, {
    codigo,
    fonte: "mercadolivre",
    // O id do envio no ML. Guardado porque o Bling nem sempre registra o
    // `tracking_number` como código: em parte dos pedidos ele grava um código
    // próprio, e o id é o que permite reencontrar o envio nesses casos.
    fonte_id: s.id != null ? String(s.id) : null,
    transportadora: s.tracking_method ?? "Mercado Envios",
    status: mapaStatusRastreioML(String(s.status ?? "")),
    status_descricao: [s.status, s.substatus].filter(Boolean).join(" / ") || null,
    // O campo do próprio shipment ganha, quando existe; o lead_time é o
    // fallback que na prática é quem responde.
    previsao_entrega: s.estimated_delivery_time?.date
      ? new Date(s.estimated_delivery_time.date).toISOString().slice(0, 10)
      : previsao,
    postado_em: h["date_shipped"] ? new Date(h["date_shipped"]).toISOString() : null,
    entregue_em: entregue ? new Date(entregue).toISOString() : null,
    // Sem link público: o comprador do ML rastreia dentro do próprio app.
    url_rastreio: null,
    raw: s,
  }, eventos);
}

/**
 * Previsão de entrega do Mercado Envios — `/shipments/{id}/lead_time`.
 *
 * Devolve YYYY-MM-DD ou null. Falhar aqui NÃO pode derrubar a gravação do
 * trajeto: previsão é enfeite perto de saber onde o pacote está, e o pedido
 * inteiro sumir do card por causa dela seria trocar o principal pelo acessório.
 * Por isso o catch devolve null em vez de propagar — mas registra no console,
 * porque falha silenciosa foi o que nos custou dias nesta mesma integração.
 */
async function buscarPrevisaoML(
  accessToken: string, shipmentId: number | string | undefined,
): Promise<string | null> {
  if (!shipmentId) return null;
  try {
    const res = await fetch(
      `https://api.mercadolibre.com/shipments/${shipmentId}/lead_time`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!res.ok) { console.warn("[mercadolivre] lead_time", shipmentId, res.status); return null; }
    const lt = await res.json() as {
      estimated_delivery_time?:  { date?: string | null } | null;
      estimated_delivery_limit?: { date?: string | null } | null;
      estimated_delivery_final?: { date?: string | null } | null;
    };
    // `time` é a estimativa; `limit` é o prazo máximo prometido ao comprador.
    // Prefiro a estimativa e caio no limite — é o que o cliente vê no anúncio.
    const d = lt?.estimated_delivery_time?.date
      ?? lt?.estimated_delivery_final?.date
      ?? lt?.estimated_delivery_limit?.date;
    return d ? new Date(d).toISOString().slice(0, 10) : null;
  } catch (e) {
    console.warn("[mercadolivre] lead_time", shipmentId, "falhou:", e);
    return null;
  }
}

/** Status do envio → nossa lista branca. Diferente do `normalizeMLShipmentStatus`
 *  logo abaixo, que responde outra pergunta: aquele decide o status do PEDIDO
 *  (e devolve null antes da coleta, para o pagamento prevalecer); este descreve
 *  onde a CAIXA está. Juntar os dois já quebrou coisa em outros lugares deste
 *  repositório — são vocabulários diferentes com nomes parecidos. */
function mapaStatusRastreioML(s: string): StatusRastreio | null {
  switch (s) {
    case "handling":
    case "ready_to_ship": return "postado";
    case "shipped":       return "em_transito";
    case "delivered":     return "entregue";
    case "not_delivered": return "problema";
    case "cancelled":     return "cancelado";
    default:              return null;
  }
}

// Vocabulário do recurso /shipments. `pending`, `handling` e `ready_to_ship`
// são antes da coleta — continuam valendo como "pago, a enviar", e por isso
// devolvem null (o status do pagamento prevalece).
function normalizeMLShipmentStatus(s: string): string | null {
  const map: Record<string, string> = {
    shipped:       "shipped",
    delivered:     "delivered",
    not_delivered: "shipped",   // tentativa falhou: ainda está em trânsito
    cancelled:     "cancelled",
  };
  return map[s] ?? null;
}

function normalizeMLStatus(s: string): string {
  const map: Record<string, string> = {
    confirmed: "pending", payment_required: "pending",
    partially_paid: "pending", payment_in_process: "pending",
    paid: "paid",                 // pago, aguardando despacho → consome (card "A enviar")
    shipped: "shipped", partially_delivered: "shipped",
    delivered: "delivered", cancelled: "cancelled",
  };
  return map[s] ?? "pending";
}

const LWA_TOKEN_URL = "https://api.amazon.com/auth/o2/token";
const SP_API_BASE   = "https://sellingpartnerapi-na.amazon.com";
const BRAZIL_MKT_ID = "A2Q3Y263D00KWC";

async function getAmazonToken(): Promise<{ accessToken: string; sellerId: string; lastSyncedAt: Date } | null> {
  const { data, error } = await supabase
    .from("system_tokens")
    .select("access_token,refresh_token,expires_at,seller_id,last_synced_at")
    .eq("id", "amazon")
    .maybeSingle();

  if (error || !data) {
    console.warn("[amazon] Token not found in system_tokens — skipping sync");
    return null;
  }

  // Refresh if expired (or within 5 min of expiry)
  const expiresAt = data.expires_at ? new Date(data.expires_at).getTime() : 0;
  if (Date.now() >= expiresAt - 5 * 60 * 1000) {
    try {
      const res = await fetch(LWA_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type:    "refresh_token",
          refresh_token: data.refresh_token,
          client_id:     Deno.env.get("AMAZON_CLIENT_ID")!,
          client_secret: Deno.env.get("AMAZON_CLIENT_SECRET")!,
        }),
      });
      if (res.ok) {
        const t = await res.json() as { access_token: string; refresh_token: string; expires_in: number };
        await supabase.from("system_tokens").upsert({
          id:            "amazon",
          access_token:  t.access_token,
          refresh_token: t.refresh_token,
          expires_at:    new Date(Date.now() + t.expires_in * 1000).toISOString(),
          seller_id:     data.seller_id,
          updated_at:    new Date().toISOString(),
        }, { onConflict: "id" });
        return {
          accessToken:  t.access_token,
          sellerId:     data.seller_id,
          lastSyncedAt: data.last_synced_at ? new Date(data.last_synced_at) : new Date(Date.now() - 48 * 60 * 60 * 1000),
        };
      } else {
        console.error("[amazon] Token refresh failed:", res.status, await res.text());
      }
    } catch (e) {
      console.error("[amazon] Token refresh error:", e);
    }
    return null;
  }

  return {
    accessToken:  data.access_token,
    sellerId:     data.seller_id,
    lastSyncedAt: data.last_synced_at ? new Date(data.last_synced_at) : new Date(Date.now() - 48 * 60 * 60 * 1000),
  };
}

function normalizeAmazonStatus(s: string): string {
  const map: Record<string, string> = {
    Pending:            "pending",  // aguardando pagamento → não consome
    Unshipped:          "paid",     // pago, aguardando despacho → consome (card "A enviar")
    PartiallyShipped:   "shipped",  // parte já despachada → Em Transporte
    Shipped:            "shipped",  // despachado → Em Transporte
    Delivered:          "delivered",
    Canceled:           "cancelled",
  };
  return map[s] ?? "pending";
}

async function fetchAmazonOrders(accessToken: string, since: Date): Promise<Record<string, unknown>[]> {
  const orders: Record<string, unknown>[] = [];
  let nextToken: string | undefined;

  do {
    const params = new URLSearchParams({
      MarketplaceIds: BRAZIL_MKT_ID,
      // ⚠️ LastUpdatedAfter, não CreatedAfter.
      //
      // Com `CreatedAfter` o pedido só é visto na janela em que nasceu: se for
      // despachado ou entregue depois, nunca mais volta, e o status congela no
      // espelho para sempre. É o mesmo defeito que deixou 25 pedidos do
      // Mercado Livre parados em "pago" — aqui ele foi corrigido antes de
      // aparecer, porque o volume da Amazon é baixo e esconderia o sintoma.
      //
      // A SP-API não aceita os dois filtros juntos: é um ou outro.
      LastUpdatedAfter: since.toISOString(),
      OrderStatuses:  "Unshipped,PartiallyShipped,Shipped,Canceled,Pending",
    });
    if (nextToken) params.set("NextToken", nextToken);

    const res = await fetch(`${SP_API_BASE}/orders/v0/orders?${params}`, {
      headers: {
        "Authorization":       `Bearer ${accessToken}`,
        "x-amz-access-token":  accessToken,
        "Content-Type":        "application/json",
      },
    });

    if (!res.ok) {
      console.error("[amazon] Orders API error:", res.status, await res.text());
      break;
    }

    const json = await res.json() as {
      payload?: {
        Orders?: Record<string, unknown>[];
        NextToken?: string;
      };
    };

    const batch = json.payload?.Orders ?? [];
    orders.push(...batch);
    nextToken = json.payload?.NextToken;

    // Cap at 50 orders per sync to avoid rate limits
    if (orders.length >= 50) break;
  } while (nextToken);

  return orders.slice(0, 50);
}

async function fetchOrderItems(accessToken: string, orderId: string): Promise<Record<string, unknown>[]> {
  const res = await fetch(`${SP_API_BASE}/orders/v0/orders/${orderId}/orderItems`, {
    headers: {
      "Authorization":      `Bearer ${accessToken}`,
      "x-amz-access-token": accessToken,
      "Content-Type":       "application/json",
    },
  });

  if (!res.ok) {
    console.warn("[amazon] OrderItems API error for", orderId, res.status);
    return [];
  }

  const json = await res.json() as { payload?: { OrderItems?: Record<string, unknown>[] } };
  return json.payload?.OrderItems ?? [];
}

async function pullAmazon(since: Date): Promise<Record<string, unknown>[]> {
  const creds = await getAmazonToken();
  if (!creds) { console.warn("[amazon] No valid token — skipping sync"); return []; }
  const { accessToken, sellerId, lastSyncedAt } = creds;

  // Always sync from last checkpoint — covers gaps of any length
  const maxLookback = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const syncSince = lastSyncedAt < maxLookback ? maxLookback : lastSyncedAt;

  console.log(`[amazon] Syncing from ${syncSince.toISOString()}`);

  const orders = await fetchAmazonOrders(accessToken, syncSince);
  if (orders.length === 0) {
    console.log("[amazon] No new orders");
    await supabase.from("system_tokens")
      .update({ last_synced_at: new Date().toISOString() })
      .eq("id", "amazon");
    return [];
  }

  // Batch fetch order items for each order
  const rows: Record<string, unknown>[] = [];
  for (const order of orders) {
    const orderId = String(order.AmazonOrderId ?? "");
    const items   = await fetchOrderItems(accessToken, orderId);

    if (items.length === 0) {
      // Fallback: create one row from the order-level data
      rows.push({
        platform:     "amazon",
        order_id:     orderId,
        product_sku:  null,
        product_name: null,
        quantity:     1,
        units_real:   1,
        unit_price:   Number((order.OrderTotal as Record<string, unknown>)?.Amount ?? 0),
        total:        Number((order.OrderTotal as Record<string, unknown>)?.Amount ?? 0),
        status:       normalizeAmazonStatus(String(order.OrderStatus ?? "")),
        ordered_at:   String(order.PurchaseDate ?? new Date().toISOString()),
        sync_source:  "cron",
        raw:          order,
      });
    } else {
      for (const item of items) {
        const qty       = Number(item.QuantityOrdered ?? 1);
        const unitPrice = Number((item.ItemPrice as Record<string, unknown>)?.Amount ?? 0) / (qty || 1);
        rows.push({
          platform:     "amazon",
          order_id:     `${orderId}-${item.OrderItemId}`,
          product_sku:  (item.SellerSKU as string) ?? null,
          product_name: (item.Title as string) ?? null,
          quantity:     qty,
          units_real:   qty,
          unit_price:   unitPrice,
          total:        Number((item.ItemPrice as Record<string, unknown>)?.Amount ?? 0),
          status:       normalizeAmazonStatus(String(order.OrderStatus ?? "")),
          ordered_at:   String(order.PurchaseDate ?? new Date().toISOString()),
          sync_source:  "cron",
          raw:          { ...order, _item: item },
        });
      }
    }
  }

  // Update checkpoint so next run starts from now
  await supabase.from("system_tokens")
    .update({ last_synced_at: new Date().toISOString() })
    .eq("id", "amazon");

  return rows;
}

async function pullTikTok(since: Date): Promise<Record<string, unknown>[]> {
  // TODO: implement TikTok Shop API GET /order/list with HMAC-SHA256 signing
  // Requires: app_key, app_secret, access_token, shop_id
  const appKey = Deno.env.get("TIKTOK_APP_KEY");
  if (!appKey) { console.warn("[tiktok] Credentials not configured — skipping sync"); return []; }
  console.warn("[tiktok] TikTok Shop API integration pending — add implementation when credentials are ready");
  return [];
}

/**
 * Shopee — pedidos e rastreio.
 *
 * ⚠️ A JANELA DA SHOPEE É DE 15 DIAS, no máximo, por chamada. As outras
 * plataformas aceitam "desde o checkpoint" e pronto; aqui, pedir 30 dias de uma
 * vez devolve erro de parâmetro, não uma lista menor. Por isso o laço fatia a
 * janela — e por isso o teto de recuperação é 30 dias em duas fatias, não uma.
 *
 * ⚠️ E o filtro é por `update_time`, não `create_time`. É o que transforma esta
 * função em rede de segurança do webhook: pedido que MUDOU de estado volta na
 * varredura, mesmo tendo sido criado semanas atrás. Filtrando por criação, um
 * webhook perdido congela o pedido para sempre — foi a lição do `bling-sync`.
 */
const SHOPEE_JANELA_DIAS = 15;
const SHOPEE_MAX_DETALHE = 50;   // teto do get_order_detail por chamada

async function pullShopee(_since: Date): Promise<Record<string, unknown>[]> {
  const creds = await getShopeeCreds(supabase);
  if (!creds) return [];

  const maxLookback = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const desde = creds.lastSyncedAt < maxLookback ? maxLookback : creds.lastSyncedAt;
  console.log(`[shopee] Sincronizando desde ${desde.toISOString()}`);

  // ── 1. Lista de order_sn, em fatias de 15 dias ────────────────────────────
  const sns: string[] = [];
  let inicio = Math.floor(desde.getTime() / 1000);
  const fim = Math.floor(Date.now() / 1000);

  while (inicio < fim) {
    const ate = Math.min(inicio + SHOPEE_JANELA_DIAS * 86400, fim);
    let cursor = "";
    do {
      const r = await chamarShopee(creds, "/api/v2/order/get_order_list", {
        time_range_field: "update_time",
        time_from: String(inicio),
        time_to: String(ate),
        page_size: "100",
        ...(cursor ? { cursor } : {}),
      });
      const resp = (r.response ?? {}) as Record<string, unknown>;
      const lista = Array.isArray(resp.order_list) ? resp.order_list as Record<string, unknown>[] : [];
      for (const o of lista) if (o.order_sn) sns.push(String(o.order_sn));
      cursor = resp.more ? String(resp.next_cursor ?? "") : "";
    } while (cursor);
    inicio = ate;
  }

  if (sns.length === 0) {
    console.log("[shopee] Nenhum pedido novo.");
    await supabase.from("system_tokens")
      .update({ last_synced_at: new Date().toISOString() }).eq("id", "shopee");
    return [];
  }
  console.log(`[shopee] ${sns.length} pedido(s) na janela.`);

  // ── 2. Detalhe, em lotes de 50 ────────────────────────────────────────────
  const linhas: Record<string, unknown>[] = [];
  const avisos: string[] = [];
  const pedidos: Record<string, unknown>[] = [];

  for (let i = 0; i < sns.length; i += SHOPEE_MAX_DETALHE) {
    const lote = sns.slice(i, i + SHOPEE_MAX_DETALHE);
    const r = await chamarShopee(creds, "/api/v2/order/get_order_detail", {
      order_sn_list: lote.join(","),
      response_optional_fields: "item_list,total_amount,order_status,create_time,update_time,recipient_address,package_list",
    });
    const resp = (r.response ?? {}) as Record<string, unknown>;
    const lista = Array.isArray(resp.order_list) ? resp.order_list as Record<string, unknown>[] : [];
    for (const p of lista) {
      pedidos.push(p);
      const { linhas: ls, avisos: as } = mapearPedido(p, "cron");
      linhas.push(...ls);
      avisos.push(...as);
    }
  }

  // ⚠️ Os avisos são LOGADOS, não engolidos. Campo com nome errado devolve
  // undefined, vira 0, e o pedido entra com valor zero sem erro nenhum. Na
  // primeira venda real, é este log que diz se o mapeamento está certo.
  if (avisos.length) console.warn(`[shopee] ${avisos.length} aviso(s):`, avisos.slice(0, 20));

  // ── 3. Rastreio (escopo logistics) ────────────────────────────────────────
  // ⚠️ Só para pedido que JÁ saiu. Pedir tracking de pedido não enviado devolve
  // erro por pedido e gastaria uma chamada de API por rodada, para sempre.
  await gravarRastreioShopee(creds, pedidos);

  await supabase.from("system_tokens")
    .update({ last_synced_at: new Date().toISOString() }).eq("id", "shopee");

  return linhas as unknown as Record<string, unknown>[];
}

/**
 * Rastreio da Shopee → `rastreio_envios` / `rastreio_eventos`.
 *
 * ⚠️ A Shopee usa logística PRÓPRIA (SPX) e não passa pelo Melhor Envio. O
 * `rastreio-sync` corta este canal na `montarFila()` de propósito — sem o
 * corte, o código entra na fila, não é encontrado e grava um erro no card de
 * hora em hora, para sempre. Esse corte CONTINUA valendo: quem traz o rastreio
 * da Shopee é esta função, direto da API dela.
 */
async function gravarRastreioShopee(
  creds: Awaited<ReturnType<typeof getShopeeCreds>>,
  pedidos: Record<string, unknown>[],
): Promise<void> {
  if (!creds) return;
  const enviados = pedidos.filter((p) => {
    const s = String(p.order_status ?? "").toUpperCase();
    return s === "SHIPPED" || s === "COMPLETED" || s === "TO_CONFIRM_RECEIVE" || s === "TO_RETURN";
  });
  if (enviados.length === 0) return;

  for (const p of enviados) {
    const sn = String(p.order_sn ?? "");
    if (!sn) continue;
    try {
      const t = await chamarShopee(creds, "/api/v2/logistics/get_tracking_number", { order_sn: sn });
      const codigo = ((t.response ?? {}) as Record<string, unknown>).tracking_number;

      let info: Record<string, unknown> | null = null;
      if (codigo) {
        const i = await chamarShopee(creds, "/api/v2/logistics/get_tracking_info", { order_sn: sn });
        info = (i.response ?? null) as Record<string, unknown> | null;
      }

      const r = lerRastreio(codigo as string | null, info);
      // Sem código não há chave: gravar linha vazia criaria envio fantasma.
      if (!r) continue;

      await gravarRastreio(supabase, {
        codigo: r.codigo,
        // ⚠️ 'shopee' precisou entrar no CHECK de `rastreio_envios.fonte`
        // (migração 20260943). Valor novo num CHECK é INSERT falhando — mesma
        // armadilha do `segmento = 'online'` na ponte do Bling 2.
        fonte: "shopee",
        fonte_id: sn,
        transportadora: String((p.shipping_carrier as string) ?? "Shopee SPX"),
        status: r.status,
        raw: { order_sn: sn, tracking: info },
      }, r.eventos);
    } catch (e) {
      // Falha de um pedido não derruba a rodada dos outros.
      console.warn(`[shopee] rastreio de ${sn} falhou:`, (e as Error).message);
    }
  }
}

async function pullNuvemshop(): Promise<Record<string, unknown>[]> {
  const creds = await getNuvemshopCreds(supabase);
  if (!creds) { console.warn("[nuvemshop] Sem token — pulando sync"); return []; }
  const { accessToken, storeId, lastSyncedAt } = creds;

  // Sincroniza desde o último checkpoint, com teto de 30 dias.
  //
  // ⚠️ O checkpoint agora vale sobre a data de ATUALIZAÇÃO do pedido, não a de
  // criação. É o que transforma esta função em rede de segurança do webhook:
  // pedido que mudou de estado volta na varredura, mesmo tendo sido criado
  // semanas atrás. Antes, webhook perdido = pedido congelado para sempre.
  //
  // Para forçar uma varredura ampla (recuperar o que ficou para trás), recue o
  // checkpoint no banco e chame a função:
  //
  //   update public.system_tokens set last_synced_at = now() - interval '30 days'
  //   where id = 'nuvemshop';
  const maxLookback = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const since = lastSyncedAt < maxLookback ? maxLookback : lastSyncedAt;

  console.log(`[nuvemshop] Sincronizando desde ${since.toISOString()}`);
  const orders = await fetchNuvemshopOrdersSince(accessToken, storeId, since);

  // Mesma função de mapeamento do webhook → order_id idêntico, upsert idempotente.
  //
  // ⚠️ O número do pedido (#276) é gravado AQUI, e não só dentro do
  // normalizador, de propósito: o painel do Supabase publica uma função por
  // vez, substituindo o index.ts — o arquivo `_shared` fica para trás. Com a
  // atribuição aqui, publicar só esta função já faz o vínculo funcionar.
  //
  // É o número que o Bling guarda em `numero_loja`, e sem ele a esteira do
  // on-line não consegue mover o card para "em trânsito"/"entregue", que é
  // justamente o que a plataforma sabe e o Bling não.
  const mapped = orders.flatMap((o) => {
    const num = (o as any)?.number != null ? String((o as any).number) : null;
    return mapNuvemshopOrder(o, "cron")
      .map((r) => ({ ...r, platform_order_number: num })) as any[];
  });
  const rows = await enrichUnitsReal(supabase, mapped);

  // Atualiza o checkpoint para a próxima execução.
  await supabase.from("system_tokens")
    .update({ last_synced_at: new Date().toISOString() })
    .eq("id", "nuvemshop");

  return rows as unknown as Record<string, unknown>[];
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const SEGREDO = Deno.env.get("CRON_SECRET") ?? "";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok");

  // ── Portaria ──────────────────────────────────────────────────────────────
  //
  // ⚠️ Esta função subia SEM nenhuma verificação (`verify_jwt = false` no
  // config.toml e `--no-verify-jwt` no deploy, e nada lendo segredo aqui
  // dentro). Qualquer um na internet podia chamá-la em laço.
  //
  // O estrago não é vazamento — é DESLIGAR as integrações: cada rodada gasta
  // cota de API do Mercado Livre, da Amazon e da Shopee, e na Shopee o
  // `renovar()` roda com REFRESH TOKEN ROTATIVO. Duas renovações concorrentes
  // invalidam a conexão, e o conserto é refazer o OAuth à mão.
  //
  // ⚠️ Ausência de segredo FECHA. A forma errada (`if (SEGREDO && ...)`) abre a
  // porta justamente quando o secret some — e este projeto já perdeu o
  // CRON_SECRET uma vez, com 25 h de sincronismo morto e `pg_cron` marcando
  // `succeeded` o tempo todo.
  //
  // 401 e 500 são separados de propósito: 401 é problema de quem chama, 500 é
  // problema nosso. Um 401 para os dois faz falha de configuração se disfarçar
  // de chamada indevida — foi esse disfarce que já custou um dia de diagnóstico.
  const url = new URL(req.url);
  const informado = req.headers.get("X-Cron-Secret") ?? url.searchParams.get("secret");
  if (!SEGREDO) {
    console.error("[ecommerce-sync] CRON_SECRET não configurado — recusando por precaução.");
    return new Response(JSON.stringify({
      error: "CRON_SECRET não está configurado neste projeto.",
      como_resolver: "Supabase > Edge Functions > Secrets: criar CRON_SECRET.",
    }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
  if (informado !== SEGREDO) {
    return new Response(JSON.stringify({ error: "segredo inválido ou ausente" }),
      { status: 401, headers: { "Content-Type": "application/json" } });
  }

  // since is now managed per-platform inside each puller via last_synced_at
  const since = new Date(Date.now() - 2 * 60 * 60 * 1000); // kept for Amazon/TikTok/Shopee stubs

  const pullers: Record<Platform, (d: Date) => Promise<Record<string, unknown>[]>> = {
    mercadolivre:      () => pullMercadoLivre("mercadolivre"),
    mercadolivre_full: () => pullMercadoLivre("mercadolivre_full"),
    amazon:       pullAmazon,
    tiktok:       pullTikTok,
    shopee:       pullShopee,
    nuvemshop:    () => pullNuvemshop(),
  };

  const results: Record<string, number | string> = {};

  for (const [platform, pull] of Object.entries(pullers)) {
    // ⚠️ ESPAÇA as duas contas do ML: o `local_rate_limited` (429) é limite por
    // APLICAÇÃO, e a segunda conta batia ~1 s depois da primeira, em cima das
    // chamadas de envio dela. Espaçar, nunca insistir com retry.
    if (platform === "mercadolivre_full") await new Promise((r) => setTimeout(r, 8000));
    try {
      const orders = await pull(since);
      if (orders.length === 0) { results[platform] = 0; continue; }
      const { error } = await supabase
        .from("ecommerce_orders")
        .upsert(orders, { onConflict: "platform,order_id" });
      if (error) { results[platform] = `error: ${error.message}`; }
      else        { results[platform] = orders.length; }
    } catch (e) {
      results[platform] = `error: ${(e as Error).message}`;
    }
  }

  console.log("[ecommerce-sync]", JSON.stringify(results));
  return new Response(JSON.stringify({ ok: true, synced: results }), {
    headers: { "Content-Type": "application/json" },
  });
});
