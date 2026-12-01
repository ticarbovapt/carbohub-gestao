/**
 * ml-posvenda — Etapa 5 da célula de atendimento (docs/atendimento-celula/PLANO.md).
 *
 * {"sonda": true}        (5a) responde se a autorização de cada conta do ML LÊ
 *                        reclamações e mensagens pós-venda, e em que formato.
 *                        Não grava nada.
 * {"sincronizar": true}  (5b) o ESPELHO: grava reclamações, o detalhe delas, as
 *                        mensagens de dentro delas e as conversas pós-venda nas
 *                        tabelas `ml_posvenda_*` (migração 20261219). Cron
 *                        `ml-posvenda-15min`. Só LÊ do ML — nunca escreve lá.
 *
 * ⚠️ `mark_as_read=false` SEMPRE: ler a conversa não pode marcar como lida no
 *    ML, senão o vendedor perde o "não lida" no painel de lá.
 * ⚠️ Orçamento de tempo POR REQUISIÇÃO (100 s; o cron espera 150). O que não
 *    coube volta no topo da próxima rodada: a fila do detalhe e a das conversas
 *    vêm do BANCO (`ml_posvenda_claims_a_detalhar`, `_packs_a_verificar`).
 * ⚠️ As duas contas ficam 8 s afastadas: o 429 do ML é por aplicação.
 * {"acao": "responder", …}  (5c) chamada pela TELA, com o JWT de quem clicou
 *                        (sem X-Cron-Secret): manda UMA mensagem ao comprador
 *                        (conversa do pedido) ou na reclamação. Quem pode e o
 *                        que mandar a função pergunta ao banco COM o JWT
 *                        (`carbo_ml_posvenda_preparar_resposta`: app Atendimento
 *                        + `ml_posvenda_config.responder_ativo`).
 *                        ⚠️ O POST vai UMA vez só (sem repetir em 5xx: a
 *                        mensagem pode ter saído); só o 401 é repetido, depois
 *                        de renovar o token (401 = não saiu).
 *
 * ⚠️ A resposta não leva texto de mensagem nem nome/telefone de comprador: só
 *    o código HTTP, o total, os NOMES dos campos e alguns ids. É o que basta
 *    para desenhar a ingestão sem trazer dado pessoal para o log do pg_net.
 * ⚠️ Portaria = CRON_SECRET (FECHA sem ele: 500 ausente no servidor, 401 errado).
 * ⚠️ O token vem do `_shared/ml.ts` (renovação condicional, nunca em dobro).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { contasAtivas, getMlToken, mlFetch, type ContaML } from "../_shared/ml.ts";
import { cors } from "../_shared/cors.ts";
import { destinosDaReclamacao, ehAcaoInvalida, recusaDeDestino } from "../_shared/mlReclamacao.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

type Obj = Record<string, unknown>;

interface Resultado {
  caminho: string;
  status: number | null;
  ok: boolean;
  total?: number | null;
  chaves?: string[];
  chaves_item?: string[];
  ids?: unknown[];
  erro?: string;
}

const curto = (s: unknown, n = 300) => String(s ?? "").slice(0, n);

/** O primeiro array de objetos do corpo (data, results, messages…). */
function itens(j: unknown): Obj[] {
  if (Array.isArray(j)) return j as Obj[];
  if (j && typeof j === "object") {
    for (const k of ["data", "results", "messages", "elements", "claims"]) {
      const v = (j as Obj)[k];
      if (Array.isArray(v)) return v as Obj[];
    }
  }
  return [];
}

async function sondar(conta: ContaML, caminho: string): Promise<{ r: Resultado; j: unknown }> {
  try {
    const res = await mlFetch(supabase as never, conta, caminho, {}, 2);
    if (!res) return { r: { caminho, status: null, ok: false, erro: "sem token" }, j: null };
    const texto = await res.text();
    let j: unknown = null;
    try { j = JSON.parse(texto); } catch { /* corpo não é JSON */ }
    const r: Resultado = { caminho, status: res.status, ok: res.ok };
    if (!res.ok) {
      const o = (j ?? {}) as Obj;
      r.erro = curto(o.message ?? o.error ?? o.cause ?? texto);
      return { r, j };
    }
    const o = (j && typeof j === "object" && !Array.isArray(j)) ? (j as Obj) : {};
    const paging = (o.paging ?? {}) as Obj;
    const lista = itens(j);
    r.total = typeof paging.total === "number" ? paging.total
      : typeof o.total === "number" ? (o.total as number)
      : Array.isArray(j) ? (j as unknown[]).length : lista.length || null;
    r.chaves = Array.isArray(j) ? ["(lista)"] : Object.keys(o).slice(0, 40);
    if (lista.length) {
      r.chaves_item = Object.keys(lista[0]).slice(0, 60);
      r.ids = lista.slice(0, 5).map((x) => x.id ?? x.resource_id ?? x.pack_id ?? x.order_id ?? null);
    }
    return { r, j };
  } catch (e) {
    return { r: { caminho, status: null, ok: false, erro: curto((e as Error).message) }, j: null };
  }
}

async function sondaDaConta(conta: ContaML) {
  const sid = conta.seller_id;
  const out: Resultado[] = [];
  const add = async (c: string) => { const x = await sondar(conta, c); out.push(x.r); return x; };

  const me = await add("/users/me");
  const meId = (me.j as Obj | null)?.id ?? null;

  // Reclamações: o formato com o vendedor como "respondent" (o documentado) e
  // o sem filtro de papel, abertas e de qualquer situação.
  const cl1 = await add(`/post-purchase/v1/claims/search?player_role=respondent&player_user_id=${sid}&status=opened&limit=5`);
  await add(`/post-purchase/v1/claims/search?status=opened&limit=5`);
  const cl3 = await add(`/post-purchase/v1/claims/search?player_role=respondent&player_user_id=${sid}&limit=5&sort=last_updated:desc`);

  // Detalhe de UMA reclamação (aberta, senão a mais recente): o corpo, as
  // mensagens dela e as ações possíveis.
  const umaClaim = itens(cl1.j)[0] ?? itens(cl3.j)[0];
  if (umaClaim?.id != null) {
    await add(`/post-purchase/v1/claims/${umaClaim.id}`);
    await add(`/post-purchase/v1/claims/${umaClaim.id}/messages`);
    await add(`/post-purchase/v1/claims/${umaClaim.id}/detail`);
  }

  // Mensagens pós-venda: as não lidas, e a conversa de um pedido recente.
  await add(`/messages/unread?role=seller&tag=post_sale`);
  const ped = await add(`/orders/search?seller=${sid}&sort=date_desc&limit=3`);
  const umPedido = itens(ped.j)[0];
  const pack = (umPedido?.pack_id ?? umPedido?.id) as unknown;
  if (pack != null) {
    await add(`/messages/packs/${pack}/sellers/${sid}?tag=post_sale&mark_as_read=false&limit=5`);
  }

  return {
    conta: conta.platform_key,
    seller_id: sid,
    users_me_confere: meId == null ? null : String(meId) === String(sid),
    status_conta: conta.status,
    chamadas: out,
  };
}

//////////////////////////////////////////////////////////////////////////////
// 5b — o ESPELHO
//////////////////////////////////////////////////////////////////////////////

const ORCAMENTO_MS = 100_000;
const ESPACO_CONTAS_MS = 8_000;
const DIAS_PRIMEIRA_LEITURA = 90;
const PAGINAS_CLAIMS = 10;
const POR_PAGINA = 50;
const DETALHES_POR_CONTA = 25;
const PACKS_POR_CONTA = 40;

const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));
const txt = (v: unknown): string | null => (v == null || v === "" ? null : String(v));
const data = (v: unknown): string | null => {
  if (v == null || v === "") return null;
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString();
};

async function lerJson(conta: ContaML, caminho: string): Promise<{ status: number | null; j: unknown; erro?: string }> {
  try {
    const res = await mlFetch(supabase as never, conta, caminho, {}, 3);
    if (!res) return { status: null, j: null, erro: "sem token" };
    const t = await res.text();
    let j: unknown = null;
    try { j = JSON.parse(t); } catch { /* não é JSON */ }
    if (!res.ok) {
      const o = (j ?? {}) as Obj;
      return { status: res.status, j, erro: curto(o.message ?? o.error ?? t, 200) };
    }
    return { status: res.status, j };
  } catch (e) {
    return { status: null, j: null, erro: curto((e as Error).message, 200) };
  }
}

/** Roda `fn` sobre os itens, `n` por vez, enquanto houver tempo. */
async function emLotes<T>(itens: T[], n: number, sobra: () => number, fn: (x: T) => Promise<void>) {
  let i = 0;
  let feitos = 0;
  const trab = async () => {
    while (i < itens.length && sobra() > 8_000) {
      const x = itens[i++];
      await fn(x);
      feitos++;
    }
  };
  await Promise.all(Array.from({ length: n }, trab));
  return feitos;
}

function linhaDaClaim(c: Obj, conta: ContaML) {
  return {
    claim_id: Number(c.id),
    platform_key: conta.platform_key,
    seller_id: conta.seller_id,
    resource: txt(c.resource),
    resource_id: txt(c.resource_id),
    parent_id: txt(c.parent_id),
    status: txt(c.status),
    type: txt(c.type),
    stage: txt(c.stage),
    reason_id: txt(c.reason_id),
    fulfilled: typeof c.fulfilled === "boolean" ? c.fulfilled : null,
    quantity_type: txt(c.quantity_type),
    date_created: data(c.date_created),
    last_updated: data(c.last_updated),
    raw: c,
    sincronizado_em: new Date().toISOString(),
  };
}

function chaveDaMsgClaim(m: Obj): string {
  const h = txt(m.hash);
  if (h) return h;
  return `${data(m.date_created) ?? data(m.message_date) ?? ""}|${txt(m.sender_role) ?? ""}|${curto(m.message, 60)}`;
}

function linhaDaMsgPack(m: Obj, pack: string, sid: number) {
  const de = (m.from as Obj | undefined)?.user_id ?? m.from_user_id ?? null;
  const md = (m.message_date ?? {}) as Obj;
  const tx = typeof m.text === "string" ? m.text
    : (m.text && typeof m.text === "object") ? ((m.text as Obj).plain ?? null)
    : (m.message ?? null);
  const em = data(md.created ?? md.received ?? md.available ?? m.date_created ?? m.date);
  const id = txt(m.id ?? m.message_id) ?? `${pack}|${em ?? ""}|${curto(tx, 60)}`;
  return {
    msg_id: id,
    pack_id: pack,
    seller_id: sid,
    de_vendedor: de == null ? null : String(de) === String(sid),
    texto: tx == null ? null : String(tx),
    enviada_em: em,
    lida_em: data(md.read ?? m.date_read),
    anexos: m.message_attachments ?? m.attachments ?? null,
    raw: m,
  };
}

/** Lê o /detail e as mensagens de UMA reclamação e grava no espelho. */
async function detalharClaim(conta: ContaML, id: number): Promise<{ msgs: number; erroGravar?: string }> {
  let msgsGravadas = 0;
  let erroGravar: string | undefined;
  const det = await lerJson(conta, `/post-purchase/v1/claims/${id}/detail`);
  const d = (det.j && typeof det.j === "object" ? det.j : {}) as Obj;
  const upd: Obj = { detalhe_em: new Date().toISOString(), detalhe_erro: det.erro ?? null };
  if (!det.erro) {
    Object.assign(upd, {
      acao_responsavel: txt(d.action_responsible),
      prazo: data(d.due_date),
      titulo: txt(d.title),
      descricao: txt(d.description),
      problema: txt(d.problem),
      detalhe: d,
    });
  }
  // O corpo da reclamação (players, available_actions, status) também muda:
  // relido aqui para "quem pode receber mensagem" não ficar velho.
  const cl = await lerJson(conta, `/post-purchase/v1/claims/${id}`);
  if (!cl.erro && cl.j && typeof cl.j === "object" && (cl.j as Obj).id != null) {
    const c = cl.j as Obj;
    Object.assign(upd, {
      status: txt(c.status), stage: txt(c.stage), type: txt(c.type),
      last_updated: data(c.last_updated), raw: c,
    });
  }
  // O ML não tem /detail para reclamação de CANCELAMENTO: responde 500 em
  // todas (medido em 01/12/2026, 13 de 13). Isso não é erro — é a falta do
  // detalhe —, e a tela mostra a resolução do corpo da reclamação no lugar.
  const tipo = txt((cl.j as Obj | null)?.type) ?? null;
  if (det.erro && (det.status ?? 0) >= 500 && (tipo === "cancel_purchase" || tipo === "cancel_sale")) {
    upd.detalhe_erro = null;
  }
  const msgs = await lerJson(conta, `/post-purchase/v1/claims/${id}/messages`);
  if (msgs.erro) {
    upd.detalhe_erro = [upd.detalhe_erro, `mensagens: ${msgs.erro}`].filter(Boolean).join(" · ");
  } else {
    const lista = itens(msgs.j);
    if (lista.length) {
      const vistas = new Set<string>();
      const linhas = lista.map((m) => ({
        claim_id: id,
        chave: chaveDaMsgClaim(m),
        sender_role: txt(m.sender_role),
        receiver_role: txt(m.receiver_role),
        mensagem: txt(m.message),
        enviada_em: data(m.message_date ?? m.date_created),
        anexos: m.attachments ?? null,
        raw: m,
      })).filter((l) => !vistas.has(l.chave) && vistas.add(l.chave));
      const { error } = await supabase.from("ml_posvenda_claim_msgs").upsert(linhas, { onConflict: "claim_id,chave" });
      if (error) erroGravar = `gravar msgs ${id}: ${error.message}`;
      else msgsGravadas = linhas.length;
    }
  }
  const { error } = await supabase.from("ml_posvenda_claims").update(upd).eq("claim_id", id);
  if (error) erroGravar = `detalhe ${id}: ${error.message}`;
  return { msgs: msgsGravadas, erroGravar };
}

/** Lê UMA conversa pós-venda (sem marcar como lida) e grava no espelho. */
async function sincPack(conta: ContaML, pack: string): Promise<{ msgs: number; erro: string | null; erroGravar?: string }> {
  const sid = conta.seller_id;
  const linhas: ReturnType<typeof linhaDaMsgPack>[] = [];
  let erro: string | null = null;
  let statusConversa: Obj | null = null;
  let maxCar: number | null = null;
  let comprador: number | null = null;
  for (let off = 0; off < 250; off += 50) {
    const res = await lerJson(conta,
      `/messages/packs/${pack}/sellers/${sid}?tag=post_sale&mark_as_read=false&limit=50&offset=${off}`);
    if (res.erro) { if (res.status !== 404) erro = res.erro; break; }
    const o = (res.j ?? {}) as Obj;
    if (o.conversation_status && typeof o.conversation_status === "object") statusConversa = o.conversation_status as Obj;
    if (typeof o.seller_max_message_length === "number") maxCar = o.seller_max_message_length;
    const lista = itens(res.j);
    for (const m of lista) {
      linhas.push(linhaDaMsgPack(m, pack, sid));
      // O comprador é o OUTRO lado: quem escreveu e não é o vendedor, ou o
      // destinatário do que o vendedor escreveu.
      if (comprador == null) {
        const de = Number((m.from as Obj | undefined)?.user_id ?? NaN);
        const para = Number((m.to as Obj | undefined)?.user_id ?? NaN);
        if (Number.isFinite(de) && de !== sid) comprador = de;
        else if (Number.isFinite(para) && para !== sid) comprador = para;
      }
    }
    const total = Number((o.paging as Obj | undefined)?.total ?? lista.length);
    if (lista.length < 50 || off + 50 >= total) break;
  }
  const linhaPack: Obj = {
    pack_id: pack, seller_id: sid, platform_key: conta.platform_key,
    verificado_em: new Date().toISOString(), erro,
    status_conversa: txt(statusConversa?.status),
  };
  if (statusConversa) linhaPack.conversa_status = statusConversa;
  if (maxCar != null) linhaPack.max_caracteres = maxCar;
  if (comprador != null) linhaPack.comprador_id = comprador;
  await supabase.from("ml_posvenda_packs").upsert(linhaPack, { onConflict: "pack_id,seller_id" });
  let msgs = 0;
  let erroGravar: string | undefined;
  if (linhas.length) {
    const vistas = new Set<string>();
    const unicas = linhas.filter((l) => !vistas.has(l.msg_id) && vistas.add(l.msg_id));
    const { error } = await supabase.from("ml_posvenda_pack_msgs").upsert(unicas, { onConflict: "msg_id" });
    if (error) erroGravar = `gravar conversa ${pack}: ${error.message}`;
    else msgs = unicas.length;
  }
  await supabase.rpc("ml_posvenda_pack_resumir", { p_pack: pack, p_seller: sid });
  return { msgs, erro, erroGravar };
}

async function sincConta(conta: ContaML, sobra: () => number) {
  const sid = conta.seller_id;
  const r: Obj = { reclamacoes: 0, paginas: 0, detalhadas: 0, msgs_reclamacao: 0, conversas: 0,
    msgs_conversa: 0, nao_lidas: 0, erros: [] as string[] };
  const erros = r.erros as string[];

  // 1) Reclamações — da mais atualizada para trás, até o checkpoint.
  const { data: ult } = await supabase.from("ml_posvenda_claims")
    .select("last_updated").eq("seller_id", sid)
    .order("last_updated", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
  const limite = ult?.last_updated
    ? new Date(new Date(ult.last_updated).getTime() - 2 * 3600_000)
    : new Date(Date.now() - DIAS_PRIMEIRA_LEITURA * 86400_000);

  for (let pag = 0; pag < PAGINAS_CLAIMS && sobra() > 20_000; pag++) {
    const { j, erro } = await lerJson(conta,
      `/post-purchase/v1/claims/search?player_role=respondent&player_user_id=${sid}` +
      `&sort=last_updated:desc&limit=${POR_PAGINA}&offset=${pag * POR_PAGINA}`);
    if (erro) { erros.push(`claims: ${erro}`); break; }
    const lista = itens(j).filter((c) => c.id != null);
    r.paginas = (r.paginas as number) + 1;
    if (!lista.length) break;
    const { error } = await supabase.from("ml_posvenda_claims")
      .upsert(lista.map((c) => linhaDaClaim(c, conta)), { onConflict: "claim_id" });
    if (error) { erros.push(`gravar claims: ${error.message}`); break; }
    r.reclamacoes = (r.reclamacoes as number) + lista.length;
    const algumaNova = lista.some((c) => {
      const d = data(c.last_updated);
      return d == null || new Date(d) >= limite;
    });
    if (lista.length < POR_PAGINA || !algumaNova) break;
  }

  // 2) O detalhe e as mensagens das que mudaram (fila no banco).
  const { data: aDetalhar } = await supabase.rpc("ml_posvenda_claims_a_detalhar",
    { p_seller: sid, p_limite: DETALHES_POR_CONTA });
  await emLotes((aDetalhar ?? []) as number[], 3, sobra, async (id) => {
    const x = await detalharClaim(conta, id);
    if (x.erroGravar) erros.push(x.erroGravar);
    else r.detalhadas = (r.detalhadas as number) + 1;
    r.msgs_reclamacao = (r.msgs_reclamacao as number) + x.msgs;
  });

  // 3) Não lidas (o contador do ML; ler aqui não marca nada como lido).
  const naoLidas = new Map<string, number>();
  const un = await lerJson(conta, `/messages/unread?role=seller&tag=post_sale`);
  if (un.erro) erros.push(`não lidas: ${un.erro}`);
  else {
    for (const x of itens(un.j)) {
      const m = String(x.resource ?? "").match(/packs\/(\d+)/);
      if (m) naoLidas.set(m[1], Number(x.count ?? 0));
    }
    r.nao_lidas = naoLidas.size;
    if (naoLidas.size) {
      await supabase.from("ml_posvenda_packs").upsert(
        [...naoLidas].map(([pack_id, n]) => ({ pack_id, seller_id: sid, platform_key: conta.platform_key, nao_lidas: n })),
        { onConflict: "pack_id,seller_id" });
    }
    // Quem saiu da lista de não lidas do ML foi lido lá: zera aqui.
    let q = supabase.from("ml_posvenda_packs").update({ nao_lidas: 0 }).eq("seller_id", sid).gt("nao_lidas", 0);
    if (naoLidas.size) q = q.not("pack_id", "in", `(${[...naoLidas.keys()].join(",")})`);
    await q;
  }

  // 4) As conversas: as não lidas sempre, mais as da fila do banco.
  const { data: fila } = await supabase.rpc("ml_posvenda_packs_a_verificar",
    { p_seller: sid, p_platform: conta.platform_key, p_limite: PACKS_POR_CONTA });
  const packs = [...new Set([...naoLidas.keys(), ...((fila ?? []) as string[])])];
  await emLotes(packs, 3, sobra, async (pack) => {
    const x = await sincPack(conta, pack);
    if (x.erroGravar) erros.push(x.erroGravar);
    if (x.erro) erros.push(`conversa ${pack}: ${x.erro}`);
    r.msgs_conversa = (r.msgs_conversa as number) + x.msgs;
    r.conversas = (r.conversas as number) + 1;
  });

  r.erros = erros.slice(0, 20);
  return r;
}

/** As contas ativas que o espelho lê (`ml_posvenda_config.contas`; a LogHouse saiu em 01/12/2026). */
async function contasDoEspelho(): Promise<ContaML[]> {
  const todas = await contasAtivas(supabase as never);
  const { data: lista, error } = await supabase.rpc("ml_posvenda_contas");
  // ⚠️ Sem a configuração (front antes do SQL), só o Full — nunca todas.
  const permitidas = new Set<string>(error || !Array.isArray(lista) ? ["mercadolivre_full"] : lista as string[]);
  return todas.filter((c) => permitidas.has(c.platform_key));
}

async function sincronizar() {
  const inicio = Date.now();
  const sobra = () => ORCAMENTO_MS - (Date.now() - inicio);
  const contas = await contasDoEspelho();
  const resumo: Obj[] = [];
  for (let i = 0; i < contas.length; i++) {
    const c = contas[i];
    if (i > 0) await dorme(ESPACO_CONTAS_MS);
    if (sobra() < 25_000) {
      resumo.push({ conta: c.platform_key, pulada: "sem tempo nesta rodada" });
      await supabase.from("ml_posvenda_sync_log").insert({ conta: c.platform_key, ok: false, erro: "sem tempo nesta rodada" });
      continue;
    }
    try {
      const r = await sincConta(c, sobra);
      const erros = (r.erros as string[]) ?? [];
      resumo.push({ conta: c.platform_key, ...r });
      await supabase.from("ml_posvenda_sync_log").insert({
        conta: c.platform_key, ok: erros.length === 0, resumo: r, erro: erros[0] ?? null,
      });
    } catch (e) {
      const msg = curto((e as Error).message, 300);
      resumo.push({ conta: c.platform_key, erro: msg });
      await supabase.from("ml_posvenda_sync_log").insert({ conta: c.platform_key, ok: false, erro: msg });
    }
  }
  if (!contas.length) {
    await supabase.from("ml_posvenda_sync_log").insert({ conta: null, ok: false, erro: "nenhuma conta do ML ativa" });
  }
  await supabase.from("ml_posvenda_sync_log").delete().lt("em", new Date(Date.now() - 14 * 86400_000).toISOString());
  return { contas: contas.length, segundos: Math.round((Date.now() - inicio) / 1000), resumo };
}

//////////////////////////////////////////////////////////////////////////////
// 5c — RESPONDER pela tela
//////////////////////////////////////////////////////////////////////////////

function json(corpo: unknown, h: Record<string, string>, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: h });
}

/** POST no ML UMA vez; só repete o 401 (token recusado = nada saiu). */
async function postarNoMl(conta: ContaML, caminho: string, corpo: unknown) {
  let token = await getMlToken(supabase as never, conta);
  if (!token) return { status: null as number | null, j: null as unknown, erro: "sem token do Mercado Livre" };
  for (let i = 0; i < 2; i++) {
    const res = await fetch(`https://api.mercadolibre.com${caminho}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    const t = await res.text();
    let j: unknown = null;
    try { j = JSON.parse(t); } catch { /* corpo não é JSON */ }
    if (res.status === 401 && i === 0) {
      token = await getMlToken(supabase as never, { ...conta, expires_at: new Date(0).toISOString() });
      if (!token) return { status: 401, j, erro: "o Mercado Livre recusou o token" };
      continue;
    }
    if (!res.ok) {
      const o = (j ?? {}) as Obj;
      const causa = Array.isArray(o.cause) ? (o.cause as Obj[]).map((c) => c?.message ?? c?.code).filter(Boolean).join(" · ") : "";
      return { status: res.status, j, erro: curto(causa || o.message || o.error || t, 300) };
    }
    return { status: res.status, j, erro: null as string | null };
  }
  return { status: null, j: null, erro: "não foi possível enviar" };
}

async function responder(req: Request, h: Record<string, string>) {
  const auth = req.headers.get("Authorization") ?? "";
  const jwt = auth.replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ ok: false, erro: "não autenticado" }, h, 401);
  const { data: u, error: eu } = await supabase.auth.getUser(jwt);
  if (eu || !u?.user) return json({ ok: false, erro: "sessão inválida" }, h, 401);

  let corpo: Obj = {};
  try { corpo = await req.json(); } catch { /* sem corpo */ }
  if (corpo.acao !== "responder") return json({ ok: false, erro: "ação desconhecida" }, h, 400);
  const tipo = String(corpo.tipo ?? "");
  const ref = String(corpo.ref ?? "");
  const seller = Number(corpo.seller_id);
  const texto = String(corpo.texto ?? "").trim();
  const destino = corpo.destino == null ? null : String(corpo.destino);
  if (!["reclamacao", "conversa"].includes(tipo) || !ref || !Number.isFinite(seller)) {
    return json({ ok: false, erro: "pedido incompleto" }, h, 400);
  }
  if (!texto) return json({ ok: false, erro: "Escreva a mensagem." }, h);

  // Quem pode e para quem: o banco responde, COM o JWT de quem clicou.
  const comoUsuario = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false },
  });
  const { data: prep, error: ep } = await comoUsuario.rpc("carbo_ml_posvenda_preparar_resposta",
    { p_tipo: tipo, p_ref: ref, p_seller: seller });
  if (ep || !prep) return json({ ok: false, erro: ep?.message ?? "não foi possível preparar a resposta" }, h);
  const p = prep as Obj;

  const conta = (await contasDoEspelho()).find((c) => c.seller_id === seller && c.platform_key === p.platform_key);
  if (!conta) return json({ ok: false, erro: "a conta do Mercado Livre desta conversa não está ativa" }, h);

  let envio: { status: number | null; j: unknown; erro: string | null };
  if (tipo === "conversa") {
    const max = Number(p.max_caracteres ?? 350);
    if (texto.length > max) return json({ ok: false, erro: `A mensagem passa de ${max} caracteres.` }, h);
    envio = await postarNoMl(conta, `/messages/packs/${ref}/sellers/${seller}?tag=post_sale`, {
      from: { user_id: String(seller) },
      to: { user_id: String(p.comprador_id) },
      text: texto,
    });
  } else {
    if (texto.length > 2000) return json({ ok: false, erro: "A mensagem passa de 2.000 caracteres." }, h);
    // ⚠️ O espelho tem até 15 min: a etapa da reclamação muda (o ML decide,
    // abre mediação) e o comprador deixa de aceitar mensagem. Quem diz para
    // quem dá é o ML AGORA — relê o corpo antes de enviar.
    let destinos = Array.isArray(p.destinos) ? (p.destinos as string[]) : [];
    const vivo = await lerJson(conta, `/post-purchase/v1/claims/${ref}`);
    if (!vivo.erro && vivo.j && typeof vivo.j === "object" && (vivo.j as Obj).id != null) {
      destinos = destinosDaReclamacao(vivo.j, txt((vivo.j as Obj).status));
    }
    const para = destino ?? destinos[0];
    if (!para || !destinos.includes(para)) {
      await detalharClaim(conta, Number(ref));          // a tela relê com os destinos de agora
      return json({ ok: false, erro: recusaDeDestino(para ?? "complainant", destinos), destinos }, h);
    }
    envio = await postarNoMl(conta, `/post-purchase/v1/claims/${ref}/actions/send-message`, {
      receiver_role: para,
      message: texto,
    });
    if (envio.erro && ehAcaoInvalida(envio.erro)) {
      const depois = await lerJson(conta, `/post-purchase/v1/claims/${ref}`);
      const agora = !depois.erro && depois.j && typeof depois.j === "object"
        ? destinosDaReclamacao(depois.j, txt((depois.j as Obj).status)) : destinos.filter((d) => d !== para);
      envio = { ...envio, erro: recusaDeDestino(para, agora.filter((d) => d !== para)) };
    }
  }

  const ok = envio.erro == null;
  await supabase.rpc("ml_posvenda_resposta_registrar", {
    p_tipo: tipo, p_ref: ref, p_seller: seller, p_por: u.user.id,
    p_destino: tipo === "reclamacao" ? (destino ?? null) : null, p_texto: texto,
    p_ok: ok, p_http: envio.status, p_resposta: envio.j ?? (envio.erro ? { erro: envio.erro } : null),
  });
  if (!ok) {
    if (tipo === "reclamacao") await detalharClaim(conta, Number(ref));
    return json({ ok: false, erro: envio.erro, http: envio.status }, h);
  }

  // Relê do ML: a mensagem aparece na tela como o ML a guardou (sem cópia nossa).
  if (tipo === "conversa") await sincPack(conta, ref);
  else await detalharClaim(conta, Number(ref));
  return json({ ok: true }, h);
}

Deno.serve(async (req: Request) => {
  // A TELA (sem segredo de cron): só o "responder", com o JWT de quem clicou.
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
    return new Response(JSON.stringify({ ok: true, marca: "ml-posvenda-sync", em: new Date().toISOString(), ...r }),
      { headers: { "Content-Type": "application/json" } });
  }
  if (!corpo.sonda) {
    return new Response(JSON.stringify({ ok: false, erro: 'Envie {"sincronizar": true} ou {"sonda": true}.' }),
      { status: 400, headers: { "Content-Type": "application/json" } });
  }

  const contas = await contasAtivas(supabase as never);
  const resultado = [];
  for (const c of contas) resultado.push(await sondaDaConta(c));

  return new Response(JSON.stringify({
    ok: true, marca: "ml-posvenda-sonda", em: new Date().toISOString(),
    contas: resultado.length, resultado,
  }), { headers: { "Content-Type": "application/json" } });
});
