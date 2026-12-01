/**
 * ml-posvenda — Etapa 5 da célula de atendimento (docs/atendimento-celula/PLANO.md).
 *
 * FASE 5a = a SONDA: responde se a autorização atual de cada conta do Mercado
 * Livre consegue LER reclamações (claims) e mensagens pós-venda, e em que
 * formato o ML devolve. Só LÊ do ML e NÃO grava nada, nem aqui nem lá.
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
    return new Response(JSON.stringify({ ok: false, erro: 'Só a sonda existe por enquanto: envie {"sonda": true}.' }),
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
