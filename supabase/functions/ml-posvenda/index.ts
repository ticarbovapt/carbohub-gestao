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
 *
 * ⚠️ A resposta não leva texto de mensagem nem nome/telefone de comprador: só
 *    o código HTTP, o total, os NOMES dos campos e alguns ids. É o que basta
 *    para desenhar a ingestão sem trazer dado pessoal para o log do pg_net.
 * ⚠️ Portaria = CRON_SECRET (FECHA sem ele: 500 ausente no servidor, 401 errado).
 * ⚠️ O token vem do `_shared/ml.ts` (renovação condicional, nunca em dobro).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { contasAtivas, mlFetch, type ContaML } from "../_shared/ml.ts";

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
        if (error) erros.push(`gravar msgs ${id}: ${error.message}`);
        else r.msgs_reclamacao = (r.msgs_reclamacao as number) + linhas.length;
      }
    }
    const { error } = await supabase.from("ml_posvenda_claims").update(upd).eq("claim_id", id);
    if (error) erros.push(`detalhe ${id}: ${error.message}`);
    else r.detalhadas = (r.detalhadas as number) + 1;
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
    const linhas: ReturnType<typeof linhaDaMsgPack>[] = [];
    let erro: string | null = null;
    let statusConversa: string | null = null;
    for (let off = 0; off < 250; off += 50) {
      const res = await lerJson(conta,
        `/messages/packs/${pack}/sellers/${sid}?tag=post_sale&mark_as_read=false&limit=50&offset=${off}`);
      if (res.erro) { if (res.status !== 404) erro = res.erro; break; }
      const o = (res.j ?? {}) as Obj;
      statusConversa = txt((o.conversation_status as Obj | undefined)?.status) ?? statusConversa;
      const lista = itens(res.j);
      for (const m of lista) linhas.push(linhaDaMsgPack(m, pack, sid));
      const total = Number((o.paging as Obj | undefined)?.total ?? lista.length);
      if (lista.length < 50 || off + 50 >= total) break;
    }
    await supabase.from("ml_posvenda_packs").upsert({
      pack_id: pack, seller_id: sid, platform_key: conta.platform_key,
      verificado_em: new Date().toISOString(), status_conversa: statusConversa, erro,
    }, { onConflict: "pack_id,seller_id" });
    if (linhas.length) {
      const vistas = new Set<string>();
      const unicas = linhas.filter((l) => !vistas.has(l.msg_id) && vistas.add(l.msg_id));
      const { error } = await supabase.from("ml_posvenda_pack_msgs").upsert(unicas, { onConflict: "msg_id" });
      if (error) erros.push(`gravar conversa ${pack}: ${error.message}`);
      else r.msgs_conversa = (r.msgs_conversa as number) + unicas.length;
    }
    await supabase.rpc("ml_posvenda_pack_resumir", { p_pack: pack, p_seller: sid });
    if (erro) erros.push(`conversa ${pack}: ${erro}`);
    r.conversas = (r.conversas as number) + 1;
  });

  r.erros = erros.slice(0, 20);
  return r;
}

async function sincronizar() {
  const inicio = Date.now();
  const sobra = () => ORCAMENTO_MS - (Date.now() - inicio);
  const contas = await contasAtivas(supabase as never);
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
