/**
 * shopee-posvenda — Etapa 6 da célula de atendimento (docs/atendimento-celula/PLANO.md).
 *
 * {"sonda": true}   (6a) responde se a autorização da loja Shopee LÊ o pós-venda
 *                   — devoluções/reembolsos (`/returns`), pedidos com cancelamento
 *                   pedido pelo comprador (`IN_CANCEL`) e o chat do vendedor
 *                   (`/sellerchat`, API restrita a parceiros liberados) — e em que
 *                   formato. Não grava nada e não escreve na Shopee.
 * {"sincronizar": true}  (6b) o ESPELHO: devoluções (`get_return_list`) e o chat
 *                   (`get_conversation_list` + `get_message` das conversas que
 *                   mudaram) nas tabelas `shopee_posvenda_*` (migração 20261221).
 *                   Cron `shopee-posvenda-15min`. Só LÊ — nunca escreve na Shopee
 *                   (ler mensagem pela API não marca a conversa como lida lá).
 *                   Orçamento de 100 s por requisição (o cron espera 150); o que
 *                   não coube volta na próxima rodada (a fila de conversas a ler
 *                   vem do BANCO: `shopee_posvenda_conversas_a_ler`).
 *
 * {"acao": "responder", "conversation_id", "texto"}  (6c) chamada pela TELA, com
 *                   o JWT de quem clicou (sem X-Cron-Secret): manda UMA mensagem
 *                   de texto ao comprador pelo chat (`/sellerchat/send_message`).
 *                   Quem pode e para quem o banco responde COM o JWT
 *                   (`carbo_shopee_posvenda_preparar_resposta`: app Atendimento +
 *                   `shopee_posvenda_config.responder_ativo`). O POST vai UMA vez
 *                   (sem repetir: a mensagem pode ter saído). Devolução (aceitar,
 *                   contestar) NÃO passa por aqui: mexe no reembolso.
 * {"acao": "devolucao", "return_sn", "operacao", …}  chamada pela TELA, SÓ
 *                   GESTOR (`carbo_shopee_posvenda_preparar_acao` com o JWT):
 *                   opcoes (lê soluções e motivos de contestação) · aceitar
 *                   (`/returns/confirm` = REEMBOLSO) · propor (`/returns/offer`) ·
 *                   aceitar_proposta (`/returns/accept_offer`) · contestar
 *                   (`/returns/dispute`). Cada escrita vai UMA vez, fica em
 *                   `shopee_posvenda_acoes` e a devolução é relida na hora.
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
import { cors } from "../_shared/cors.ts";
import { hostShopee, ID_TOKEN_SHOPEE } from "../_shared/shopee.ts";
import { urlAssinada } from "../_shared/shopeeAssina.ts";
import { corpoMarcarLida, erroDaShopee, MAX_TEXTO, protegerIdsGrandes, soDigitos } from "../_shared/shopeeChat.ts";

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

// ═══════════════════════════════════════════════════════════════════════════
// 6b — o espelho
// ═══════════════════════════════════════════════════════════════════════════
const ORCAMENTO_MS = 100_000;
const JANELA_S = 15 * 86400 - 60;  // a Shopee recusa intervalo de tempo maior que 15 dias

async function chamar(c: Creds, caminho: string, params: Record<string, string>): Promise<Obj> {
  const url = await urlAssinada(hostShopee(), caminho, c.partnerId, c.partnerKey,
    { ...params, access_token: c.accessToken, shop_id: c.shopId }, c.accessToken, c.shopId);
  const res = await fetch(url, { headers: { "Content-Type": "application/json" } });
  const texto = await res.text();
  let j: Obj = {};
  try { j = JSON.parse(texto); } catch { throw new Error(`${caminho}: HTTP ${res.status} ${curto(texto, 120)}`); }
  if (j.error) throw new Error(`${caminho}: ${j.error} — ${curto(j.message, 200)}`);
  if (!res.ok) throw new Error(`${caminho}: HTTP ${res.status}`);
  return (j.response ?? {}) as Obj;
}

async function rpc(nome: string, args: Obj): Promise<unknown> {
  const { data, error } = await supabase.rpc(nome, args);
  if (error) throw new Error(`${nome}: ${error.message}`);
  return data;
}

async function sincronizar() {
  const inicio = Date.now();
  const sobra = () => ORCAMENTO_MS - (Date.now() - inicio);
  const resumo: Obj = {};
  const erros: string[] = [];

  const { c, motivo } = await credsSemRenovar();
  if (!c) {
    await supabase.from("shopee_posvenda_sync_log").insert({ ok: true, resumo: { pulou: motivo } });
    return { pulou: motivo };
  }
  const { data: est } = await supabase.from("shopee_posvenda_estado")
    .select("devolucoes_ate, conversas_ate").eq("id", true).maybeSingle();

  // ── Devoluções: a 1ª vez sem filtro (o histórico inteiro); depois, o que
  //    MUDOU desde a última leitura (− 2 h), em fatias de 15 dias.
  try {
    const agoraS = Math.floor(Date.now() / 1000);
    const marca = new Date().toISOString();
    const janelas: [number, number][] = [];
    if (est?.devolucoes_ate) {
      let ini = Math.floor(new Date(est.devolucoes_ate).getTime() / 1000) - 7200;
      ini = Math.max(ini, agoraS - 90 * 86400);
      while (ini < agoraS) { const fim = Math.min(ini + JANELA_S, agoraS); janelas.push([ini, fim]); ini = fim; }
    }
    let lidas = 0, gravadas = 0, completo = true;
    for (const jan of (janelas.length ? janelas : [null])) {
      for (let pag = 0; pag < 20; pag++) {
        if (sobra() < 20_000) { completo = false; break; }
        const params: Record<string, string> = { page_no: String(pag), page_size: "50" };
        if (jan) { params.update_time_from = String(jan[0]); params.update_time_to = String(jan[1]); }
        const r = await chamar(c, "/api/v2/returns/get_return_list", params);
        const lista = Array.isArray(r.return) ? r.return as Obj[] : [];
        lidas += lista.length;
        if (lista.length) gravadas += Number(await rpc("shopee_posvenda_devolucoes_gravar", { p: lista }) ?? 0);
        if (!r.more || !lista.length) break;
        if (pag === 19) completo = false;
      }
      if (!completo) break;
    }
    resumo.devolucoes = { lidas, gravadas, completo };
    if (completo) {
      await supabase.from("shopee_posvenda_estado")
        .update({ devolucoes_ate: marca, atualizado_em: new Date().toISOString() }).eq("id", true);
    }
  } catch (e) {
    erros.push(`devoluções: ${curto((e as Error).message, 300)}`);
  }

  // ── Conversas: as mais recentes até passar do que já foi visto (− 2 h);
  //    a 1ª vez, 30 dias. Depois as mensagens das que mudaram.
  try {
    const marca = new Date().toISOString();
    const corte = est?.conversas_ate
      ? new Date(est.conversas_ate).getTime() - 7200_000
      : Date.now() - 30 * 86400_000;
    let lidas = 0, paginas = 0, completo = true;
    let cursor: string | null = null;
    while (true) {
      if (sobra() < 30_000 || paginas >= 10) { completo = false; break; }
      const params: Record<string, string> = { type: "all", page_size: "50",
        direction: cursor ? "older" : "latest" };
      if (cursor) params.next_timestamp_nano = cursor;
      let r: Obj;
      try { r = await chamar(c, "/api/v2/sellerchat/get_conversation_list", params); }
      catch (e) {
        // A 1ª página falhar é erro; a paginação falhar só encurta a rodada.
        if (!cursor) throw e;
        erros.push(`conversas (página ${paginas + 1}): ${curto((e as Error).message, 200)}`);
        completo = false;
        break;
      }
      paginas++;
      const lista = Array.isArray(r.conversations) ? r.conversations as Obj[] : [];
      lidas += lista.length;
      if (lista.length) await rpc("shopee_posvenda_conversas_gravar", { p: lista });
      const ultima = lista[lista.length - 1];
      const tsUltima = Number(ultima?.last_message_timestamp ?? 0);
      const msUltima = tsUltima > 1e17 ? tsUltima / 1e6 : tsUltima > 1e14 ? tsUltima / 1e3 : tsUltima > 1e11 ? tsUltima : tsUltima * 1000;
      const pr = (r.page_result ?? {}) as Obj;
      const prox = (pr.next_cursor ?? {}) as Obj;
      cursor = prox.next_message_time_nano != null && String(prox.next_message_time_nano) !== "0"
        ? String(prox.next_message_time_nano) : null;
      if (!lista.length || !cursor || pr.more === false || (msUltima > 0 && msUltima < corte)) break;
    }
    if (completo) {
      await supabase.from("shopee_posvenda_estado")
        .update({ conversas_ate: marca, atualizado_em: new Date().toISOString() }).eq("id", true);
    }

    let lidasMsgs = 0, conversasLidas = 0;
    const fila = (await rpc("shopee_posvenda_conversas_a_ler", { p_limite: 60 }) ?? []) as
      { conversation_id: string; ultima_em: string | null }[];
    for (const cv of fila) {
      if (sobra() < 8_000) break;
      const msgs: Obj[] = [];
      let offset = "";
      for (let pag = 0; pag < 3; pag++) {
        const params: Record<string, string> = { conversation_id: cv.conversation_id, page_size: "50" };
        if (offset) params.offset = offset;
        const r = await chamar(c, "/api/v2/sellerchat/get_message", params);
        const lista = Array.isArray(r.messages) ? r.messages as Obj[] : [];
        msgs.push(...lista);
        const pr = (r.page_result ?? {}) as Obj;
        offset = pr.next_offset != null ? String(pr.next_offset) : "";
        if (!lista.length || !offset || offset === "0" || lista.length < 50) break;
      }
      await rpc("shopee_posvenda_msgs_gravar", { p_conversa: cv.conversation_id, p: msgs, p_ate: cv.ultima_em });
      lidasMsgs += msgs.length;
      conversasLidas++;
    }
    resumo.conversas = { lidas, paginas, completo, na_fila: fila.length, mensagens_lidas: conversasLidas, mensagens: lidasMsgs };
  } catch (e) {
    erros.push(`conversas: ${curto((e as Error).message, 300)}`);
  }

  resumo.ms = Date.now() - inicio;
  await supabase.from("shopee_posvenda_sync_log").insert({
    ok: erros.length === 0, resumo, erro: erros.length ? erros.join(" | ") : null,
  });
  await supabase.from("shopee_posvenda_sync_log").delete()
    .lt("em", new Date(Date.now() - 14 * 86400_000).toISOString());
  return { ...resumo, erros };
}

// ═══════════════════════════════════════════════════════════════════════════
// 6c — responder pela tela
// ═══════════════════════════════════════════════════════════════════════════
function json(corpo: unknown, h: Record<string, string>, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: h });
}

async function postarShopee(c: Creds, caminho: string, corpo: Obj | string) {
  let status: number | null = null;
  let j: Obj | null = null;
  let erro: string | null = null;
  try {
    const url = await urlAssinada(hostShopee(), caminho, c.partnerId, c.partnerKey,
      { access_token: c.accessToken, shop_id: c.shopId }, c.accessToken, c.shopId);
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
      body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) });
    status = res.status;
    const t = await res.text();
    try { j = JSON.parse(protegerIdsGrandes(t)); } catch { erro = `HTTP ${res.status}: ${curto(t, 200)}`; }
    if (j && j.error) erro = `${j.error} — ${curto(j.message, 200)}`;
    else if (!res.ok && !erro) erro = `HTTP ${res.status}`;
  } catch (e) {
    erro = curto((e as Error).message, 300);
  }
  return { status, j, erro };
}

// ═══════════════════════════════════════════════════════════════════════════
// A tela pede: ler AGORA, marcar como lida, tirar da fila (22/12/2026)
// ═══════════════════════════════════════════════════════════════════════════
function comoQuemClicou(jwt: string) {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false },
  });
}

/** As mensagens mais recentes de UMA conversa (e a linha dela na lista), direto da Shopee. */
async function relerConversa(c: Creds, conversa: string): Promise<{ mensagens: number; ultima: string | null }> {
  // A linha da conversa (não lidas, última mensagem). Falhou: seguem as mensagens.
  try {
    const um = await chamar(c, "/api/v2/sellerchat/get_one_conversation", { conversation_id: conversa });
    if (um && um.conversation_id != null) await rpc("shopee_posvenda_conversas_gravar", { p: [um] });
  } catch { /* o robô atualiza a linha na rodada dele */ }
  const r = await chamar(c, "/api/v2/sellerchat/get_message", { conversation_id: conversa, page_size: "50" });
  const msgs = Array.isArray(r.messages) ? r.messages as Obj[] : [];
  await rpc("shopee_posvenda_msgs_gravar", { p_conversa: conversa, p: msgs, p_ate: new Date().toISOString() });
  let ultima: string | null = null;
  let ts = -1;
  for (const m of msgs) {
    const t = Number(m.created_timestamp ?? 0);
    if (m.message_id != null && t >= ts) { ts = t; ultima = String(m.message_id); }
  }
  return { mensagens: msgs.length, ultima };
}

/** Marca a conversa como lida NA SHOPEE (e no espelho). Devolve o erro em português, ou null. */
async function marcarLida(c: Creds, conversa: string, ultimaMensagem: unknown, por: string | null): Promise<string | null> {
  const corpo = corpoMarcarLida(conversa, ultimaMensagem);
  if (!corpo) return "Ainda não há mensagem lida desta conversa para marcar.";
  const r = await postarShopee(c, "/api/v2/sellerchat/read_conversation", corpo);
  if (r.erro) return erroDaShopee(r.j?.error, r.j?.message ?? r.erro).texto;
  await supabase.rpc("shopee_posvenda_conversa_marcar", { p_conversa: conversa, p_bloqueada: null, p_lida: true, p_por: por });
  return null;
}

async function atualizar(h: Record<string, string>, corpo: Obj, jwt: string) {
  const conversa = corpo.conversation_id == null || corpo.conversation_id === "" ? null : soDigitos(corpo.conversation_id);
  if (corpo.conversation_id != null && corpo.conversation_id !== "" && !conversa) {
    return json({ ok: false, erro: "conversa inválida" }, h, 400);
  }
  // Quem pode: o banco, com o JWT de quem clicou.
  const { error: ep } = await comoQuemClicou(jwt).rpc("carbo_shopee_posvenda_preparar_leitura", { p_conversa: conversa });
  if (ep) return json({ ok: false, erro: ep.message }, h);
  // O freio: várias abas e atendentes pedem ao mesmo tempo; uma leitura serve a todos.
  const { data: pode } = await supabase.rpc("shopee_posvenda_tela_marca", { p_conversa: conversa, p_min: conversa ? 8 : 25 });
  if (pode !== true) return json({ ok: true, pulou: true }, h);

  const { c, motivo } = await credsSemRenovar();
  if (!c) return json({ ok: true, pulou: true, motivo }, h);

  if (conversa) {
    const r = await relerConversa(c, conversa);
    return json({ ok: true, mensagens: r.mensagens }, h);
  }

  // A lista: a página mais recente e as mensagens de quem mudou (até ~12 s).
  const inicio = Date.now();
  const r = await chamar(c, "/api/v2/sellerchat/get_conversation_list",
    { type: "all", page_size: "50", direction: "latest" });
  const lista = Array.isArray(r.conversations) ? r.conversations as Obj[] : [];
  if (lista.length) await rpc("shopee_posvenda_conversas_gravar", { p: lista });
  const fila = (await rpc("shopee_posvenda_conversas_a_ler", { p_limite: 12 }) ?? []) as { conversation_id: string }[];
  let lidas = 0;
  for (const cv of fila) {
    if (Date.now() - inicio > 12_000) break;
    try { await relerConversa(c, cv.conversation_id); lidas++; } catch { /* a próxima rodada relê */ }
  }
  return json({ ok: true, conversas: lista.length, relidas: lidas }, h);
}

async function lida(h: Record<string, string>, corpo: Obj, jwt: string, userId: string) {
  const conversa = soDigitos(corpo.conversation_id);
  if (!conversa) return json({ ok: false, erro: "pedido incompleto" }, h, 400);
  const { data: prep, error: ep } = await comoQuemClicou(jwt).rpc("carbo_shopee_posvenda_preparar_leitura", { p_conversa: conversa });
  if (ep || !prep) return json({ ok: false, erro: ep?.message ?? "não foi possível ler a conversa" }, h);
  const { c, motivo } = await credsSemRenovar();
  if (!c) return json({ ok: false, erro: `Shopee indisponível agora: ${motivo}. Tente de novo em alguns minutos.` }, h);
  const erro = await marcarLida(c, conversa, (prep as Obj).ultima_msg_id, userId);
  return json(erro ? { ok: false, erro } : { ok: true }, h);
}

async function tratar(h: Record<string, string>, corpo: Obj, jwt: string, userId: string) {
  const conversa = soDigitos(corpo.conversation_id);
  if (!conversa) return json({ ok: false, erro: "pedido incompleto" }, h, 400);
  const como = comoQuemClicou(jwt);
  const desfazer = corpo.desfazer === true;
  const { data, error } = await como.rpc("carbo_shopee_posvenda_conversa_tratar",
    { p_conversa: conversa, p_motivo: corpo.motivo == null ? null : String(corpo.motivo), p_desfazer: desfazer });
  if (error) return json({ ok: false, erro: error.message }, h);
  // Tratada = lida: tira o "não lida" do painel da Shopee também. Se a Shopee
  // recusar, a conversa continua tratada aqui e a resposta diz que não marcou.
  let lidaNaShopee: boolean | null = null;
  if (!desfazer) {
    try {
      const { data: prep } = await como.rpc("carbo_shopee_posvenda_preparar_leitura", { p_conversa: conversa });
      const { c } = await credsSemRenovar();
      if (c && prep && Number((prep as Obj).nao_lidas ?? 0) > 0) {
        lidaNaShopee = (await marcarLida(c, conversa, (prep as Obj).ultima_msg_id, userId)) == null;
      }
    } catch { lidaNaShopee = false; }
  }
  return json({ ok: true, situacao: (data as Obj | null)?.situacao ?? null, lida_na_shopee: lidaNaShopee }, h);
}

const OPERACOES: Record<string, string> = {
  aceitar: "/api/v2/returns/confirm",
  propor: "/api/v2/returns/offer",
  aceitar_proposta: "/api/v2/returns/accept_offer",
  contestar: "/api/v2/returns/dispute",
};

async function devolucao(req: Request, h: Record<string, string>, corpo: Obj, jwt: string, userId: string) {
  const sn = String(corpo.return_sn ?? "");
  const op = String(corpo.operacao ?? "");
  if (!sn || (op !== "opcoes" && !OPERACOES[op])) return json({ ok: false, erro: "pedido incompleto" }, h, 400);

  const comoUsuario = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false },
  });
  const { error: ep } = await comoUsuario.rpc("carbo_shopee_posvenda_preparar_acao", { p_return_sn: sn });
  if (ep) return json({ ok: false, erro: ep.message }, h);

  const { c, motivo } = await credsSemRenovar();
  if (!c) return json({ ok: false, erro: `Shopee indisponível agora: ${motivo}. Tente de novo em alguns minutos.` }, h);

  if (op === "opcoes") {
    // Só leitura: o que a Shopee deixa fazer com esta devolução agora.
    const ler = async (caminho: string) => {
      try { return { ok: true, r: await chamar(c, caminho, { return_sn: sn }) }; }
      catch (e) { return { ok: false, erro: curto((e as Error).message, 300) }; }
    };
    const [sol, mot] = await Promise.all([
      ler("/api/v2/returns/get_available_solutions"),
      ler("/api/v2/returns/get_return_dispute_reason"),
    ]);
    return json({ ok: true, solucoes: sol, motivos: mot }, h);
  }

  let body: Obj = { return_sn: sn };
  if (op === "propor") {
    const solucao = Number(corpo.solucao);
    const valor = Number(corpo.valor);
    if (![0, 1].includes(solucao) || !Number.isFinite(valor) || valor < 0) {
      return json({ ok: false, erro: "Escolha a solução e o valor do reembolso." }, h);
    }
    body = { return_sn: sn, proposed_solution: solucao, proposed_adjusted_refund_amount: valor };
  } else if (op === "contestar") {
    const motivoId = Number(corpo.motivo_id);
    const texto = String(corpo.texto ?? "").trim();
    const email = String(corpo.email ?? "").trim();
    if (!Number.isFinite(motivoId) || !texto || !email) {
      return json({ ok: false, erro: "Escolha o motivo, escreva a explicação e o e-mail de contato." }, h);
    }
    const imagens = Array.isArray(corpo.imagens) ? (corpo.imagens as unknown[]).map(String).filter(Boolean) : [];
    body = { return_sn: sn, email, dispute_reason: motivoId, dispute_text_reason: texto, images: imagens };
  }

  // A escrita, UMA vez (pode ter saído mesmo com erro de rede: não repete).
  const envio = await postarShopee(c, OPERACOES[op], body);
  const ok = envio.erro == null;
  await supabase.rpc("shopee_posvenda_acao_registrar", {
    p_return_sn: sn, p_acao: op, p_por: userId, p_corpo: body, p_ok: ok, p_http: envio.status,
    p_resposta: envio.j ?? (envio.erro ? { erro: envio.erro } : null),
  });
  if (!ok) return json({ ok: false, erro: envio.erro, http: envio.status }, h);

  // Relê a devolução: a tela mostra o estado que a Shopee guardou.
  try {
    const r = await chamar(c, "/api/v2/returns/get_return_detail", { return_sn: sn });
    await rpc("shopee_posvenda_devolucoes_gravar", { p: [r] });
  } catch { /* o robô relê em até 15 min */ }
  return json({ ok: true }, h);
}

async function responder(req: Request, h: Record<string, string>) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ ok: false, erro: "não autenticado" }, h, 401);
  const { data: u, error: eu } = await supabase.auth.getUser(jwt);
  if (eu || !u?.user) return json({ ok: false, erro: "sessão inválida" }, h, 401);

  let corpo: Obj = {};
  try { corpo = await req.json(); } catch { /* sem corpo */ }
  if (corpo.acao === "devolucao") return await devolucao(req, h, corpo, jwt, u.user.id);
  if (corpo.acao === "atualizar") return await atualizar(h, corpo, jwt);
  if (corpo.acao === "lida") return await lida(h, corpo, jwt, u.user.id);
  if (corpo.acao === "tratar") return await tratar(h, corpo, jwt, u.user.id);
  if (corpo.acao !== "responder") return json({ ok: false, erro: "ação desconhecida" }, h, 400);
  const conversa = String(corpo.conversation_id ?? "");
  const texto = String(corpo.texto ?? "").trim();
  if (!conversa) return json({ ok: false, erro: "pedido incompleto" }, h, 400);
  if (!texto) return json({ ok: false, erro: "Escreva a mensagem." }, h);

  // Quem pode e para quem: o banco responde, COM o JWT de quem clicou.
  const comoUsuario = comoQuemClicou(jwt);
  const { data: prep, error: ep } = await comoUsuario.rpc("carbo_shopee_posvenda_preparar_resposta",
    { p_conversa: conversa });
  if (ep || !prep) return json({ ok: false, erro: ep?.message ?? "não foi possível preparar a resposta" }, h);
  const p = prep as Obj;
  const max = Math.min(Number(p.max_caracteres ?? MAX_TEXTO), MAX_TEXTO);
  if (texto.length > max) return json({ ok: false, erro: `A mensagem passa de ${max} caracteres.` }, h);

  const { c, motivo } = await credsSemRenovar();
  if (!c) return json({ ok: false, erro: `Shopee indisponível agora: ${motivo}. Tente de novo em alguns minutos.` }, h);

  // O POST, UMA vez.
  let status: number | null = null;
  let j: Obj | null = null;
  let erro: string | null = null;
  try {
    const url = await urlAssinada(hostShopee(), "/api/v2/sellerchat/send_message", c.partnerId, c.partnerKey,
      { access_token: c.accessToken, shop_id: c.shopId }, c.accessToken, c.shopId);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to_id: Number(p.comprador_id), message_type: "text", content: { text: texto } }),
    });
    status = res.status;
    const t = await res.text();
    try { j = JSON.parse(t); } catch { erro = `HTTP ${res.status}: ${curto(t, 200)}`; }
    if (j && j.error) erro = `${j.error} — ${curto(j.message, 200)}`;
    else if (!res.ok && !erro) erro = `HTTP ${res.status}`;
  } catch (e) {
    erro = curto((e as Error).message, 300);
  }

  const ok = erro == null;
  await supabase.rpc("shopee_posvenda_resposta_registrar", {
    p_conversa: conversa, p_por: u.user.id, p_texto: texto, p_ok: ok, p_http: status,
    p_resposta: j ?? (erro ? { erro } : null),
  });
  if (!ok) {
    // A recusa em português; comprador que bloqueou a loja sai da fila.
    const e = erroDaShopee(j?.error, j?.message ?? erro);
    if (e.bloqueado) {
      await supabase.rpc("shopee_posvenda_conversa_marcar",
        { p_conversa: conversa, p_bloqueada: true, p_lida: null, p_por: u.user.id });
    }
    return json({ ok: false, erro: e.texto, codigo: j?.error ?? null, bloqueado: e.bloqueado, http: status }, h);
  }

  // Relê a conversa (a enviada aparece como a Shopee a guardou) e marca como
  // lida na Shopee: quem respondeu leu.
  try {
    const r = await relerConversa(c, conversa);
    if (r.ultima) await marcarLida(c, conversa, r.ultima, u.user.id);
  } catch { /* o robô relê na rodada dele */ }
  return json({ ok: true }, h);
}

Deno.serve(async (req: Request) => {
  // A TELA (sem segredo de cron): responder, ler agora, marcar como lida e tratar, com o JWT de quem clicou.
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (!req.headers.get("x-cron-secret") && !new URL(req.url).searchParams.get("secret")) {
    const h = { "Content-Type": "application/json", ...cors(req) };
    try { return await responder(req, h); }
    catch (e) { return json({ ok: false, erro: curto((e as Error).message, 300) }, h, 500); }
  }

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
  if (corpo.sincronizar) {
    const r = await sincronizar();
    return new Response(JSON.stringify({ ok: true, marca: "shopee-posvenda-sync", em: new Date().toISOString(), ...r }),
      { headers: { "Content-Type": "application/json" } });
  }
  if (!corpo.sonda) {
    return new Response(JSON.stringify({ ok: false, erro: 'Envie {"sincronizar": true} ou {"sonda": true}.' }),
      { status: 400, headers: { "Content-Type": "application/json" } });
  }

  const r = await sonda();
  return new Response(JSON.stringify({ marca: "shopee-posvenda-sonda", em: new Date().toISOString(), ...r }),
    { headers: { "Content-Type": "application/json" } });
});
