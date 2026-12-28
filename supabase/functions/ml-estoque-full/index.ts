/**
 * ml-estoque-full — espelha o estoque do Fulfillment do Mercado Livre
 *
 * Só LÊ do ML e grava em `ml_estoque_full`. Não escreve nada no ML, não mexe
 * em `warehouse_stock`, não deduz nada.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * ⚠️ O QUE É CERTO E O QUE É TENTATIVA
 *
 * Os dois endpoints do caminho principal são estáveis e bem conhecidos:
 *
 *   GET /users/{seller}/items/search?search_type=scan   os ids dos anúncios
 *   GET /items?ids=a,b,c                                até 20 por chamada
 *
 * `available_quantity` do anúncio É o saldo disponível para venda no ML, e é
 * ele que a tela mostra.
 *
 * ⚠️ O detalhe por inventário (`/inventories/{id}/stock/fulfillment`) NÃO foi
 * confirmado. Ele entra como enriquecimento OPCIONAL: se responder, grava
 * `nao_disponivel` e `detalhe_full`; se não, deixa NULO e segue.
 *
 * Nulo ali significa "não perguntei ou não respondeu" — NUNCA zero. Zero é um
 * saldo válido, e confundir os dois é a doença do `Math.round` inventando o
 * `×1`: ausência disfarçada de resposta some da lista de trabalho.
 *
 * ⚠️ `search_type=scan` e não offset: o modo offset PARA em 1000 anúncios, sem
 * erro — devolve menos e parece completo. Mesma família do teto de 1.000 do
 * PostgREST que escondeu metade do Dashboard Comercial.
 * ═══════════════════════════════════════════════════════════════════════════
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { contasAtivas, mlFetch, type ContaML } from "../_shared/ml.ts";
import { desfechoDoItem, resumoDoQueFaltou, rodadaCompleta } from "../_shared/mlEstoqueFull.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const LOTE_ITENS = 20;   // teto do /items?ids=
const TETO_ANUNCIOS = 5000;

interface LinhaEspelho {
  item_id: string;
  variation_id: string;
  seller_id: number;
  title: string | null;
  seller_sku: string | null;
  status: string | null;
  logistic_type: string | null;
  inventory_id: string | null;
  disponivel: number | null;
  nao_disponivel: number | null;
  detalhe_full: unknown | null;
  raw: unknown;
  sincronizado_em: string;
}

/** SKU do anúncio: `seller_custom_field` ou o atributo SELLER_SKU. */
function skuDoAnuncio(x: Record<string, unknown>): string | null {
  const direto = x.seller_custom_field as string | null;
  if (direto && String(direto).trim() !== "") return String(direto).trim();

  const attrs = (x.attributes ?? []) as Record<string, unknown>[];
  const a = attrs.find((t) => t.id === "SELLER_SKU");
  const v = (a?.value_name ?? null) as string | null;
  return v && v.trim() !== "" ? v.trim() : null;
}

/** Detalhe do fulfillment. Devolve null em QUALQUER problema — é opcional. */
async function detalheFull(
  conta: ContaML, inventoryId: string,
): Promise<{ nao_disponivel: number | null; detalhe: unknown } | null> {
  try {
    const res = await mlFetch(supabase as never, conta,
      `/inventories/${inventoryId}/stock/fulfillment`, {}, 2);
    if (!res || !res.ok) return null;
    const j = await res.json() as Record<string, unknown>;
    // ⚠️ Não invento o formato: guardo o corpo inteiro em `detalhe_full` e só
    // extraio o campo se ele estiver onde se espera. Se o formato for outro,
    // `nao_disponivel` fica nulo e o dado cru continua disponível para eu
    // olhar depois — em vez de um número inventado na tela.
    const naoDisp = typeof j.not_available_quantity === "number"
      ? j.not_available_quantity as number
      : null;
    return { nao_disponivel: naoDisp, detalhe: j };
  } catch {
    return null;
  }
}

async function espelharConta(conta: ContaML): Promise<Record<string, unknown>> {
  const ids: string[] = [];
  let scroll: string | null = null;

  // ── 1. Todos os ids, por scan ────────────────────────────────────────────
  for (;;) {
    const caminho = `/users/${conta.seller_id}/items/search?search_type=scan&limit=100`
      + (scroll ? `&scroll_id=${encodeURIComponent(scroll)}` : "");
    const res = await mlFetch(supabase as never, conta, caminho);
    if (!res) return { erro: "sem token" };
    if (!res.ok) {
      const corpo = await res.text().catch(() => "");
      await supabase.rpc("ml_conta_marcar_erro", {
        p_seller_id: conta.seller_id,
        p_erro: `items/search ${res.status}: ${corpo.slice(0, 300)}`,
        p_fatal: false,
      });
      return { erro: `items/search ${res.status}` };
    }
    const j = await res.json() as { results?: string[]; scroll_id?: string };
    const lote = j.results ?? [];
    ids.push(...lote);
    scroll = j.scroll_id ?? null;
    // Fim: sem scroll ou lote vazio. ⚠️ O teto existe para um scroll que não
    // termina não virar laço infinito consumindo cota.
    if (!scroll || lote.length === 0 || ids.length >= TETO_ANUNCIOS) break;
  }

  if (ids.length === 0) return { anuncios: 0 };
  const cortado = ids.length >= TETO_ANUNCIOS;

  // ── 2. Detalhes, 20 por chamada ──────────────────────────────────────────
  const agora = new Date().toISOString();
  const linhas: LinhaEspelho[] = [];
  // ⚠️ O que NÃO respondeu é contado: é o que decide, lá embaixo, se dá para
  // tirar da cópia o anúncio que não veio. Lote pulado em silêncio fazia a
  // rodada parecer inteira.
  let recusados = 0;
  let amostra: string | null = null;

  const lerLote = async (bloco: string[]): Promise<boolean> => {
    const res = await mlFetch(supabase as never, conta, `/items?ids=${bloco.join(",")}`);
    if (!res || !res.ok) {
      if (!amostra) {
        const corpo = res ? await res.text().catch(() => "") : "";
        amostra = res ? `items ${res.status}: ${corpo.slice(0, 200)}` : "items: sem token";
      }
      return false;
    }

    const arr = await res.json().catch(() => null) as
      | { code?: number; body?: Record<string, unknown> }[] | null;
    if (!Array.isArray(arr)) {
      if (!amostra) amostra = "items: resposta fora do formato";
      return false;
    }
    for (const entrada of arr) {
      const desfecho = desfechoDoItem(entrada.code, !!entrada.body);
      if (desfecho === "sumiu") continue;
      if (desfecho === "recusado") {
        recusados++;
        if (!amostra) {
          const b = (entrada.body ?? {}) as Record<string, unknown>;
          amostra = `item ${entrada.code ?? "?"}: ${String(b.message ?? b.error ?? "").slice(0, 200)}`;
        }
        continue;
      }
      const it = entrada.body!;
      const logistica = ((it.shipping ?? {}) as Record<string, unknown>).logistic_type as string | null;

      const base = {
        item_id: String(it.id),
        seller_id: conta.seller_id,
        title: (it.title as string) ?? null,
        status: (it.status as string) ?? null,
        logistic_type: logistica ?? null,
        raw: it,
        sincronizado_em: agora,
      };

      const variacoes = (it.variations ?? []) as Record<string, unknown>[];

      if (variacoes.length === 0) {
        linhas.push({
          ...base,
          variation_id: "",
          seller_sku: skuDoAnuncio(it),
          inventory_id: (it.inventory_id as string) ?? null,
          disponivel: typeof it.available_quantity === "number"
            ? it.available_quantity as number : null,
          nao_disponivel: null,
          detalhe_full: null,
        });
      } else {
        // ⚠️ Uma linha por VARIAÇÃO. Somar cedo esconderia qual cor/tamanho
        // zerou — e é justamente essa a informação que faz alguém repor.
        for (const v of variacoes) {
          linhas.push({
            ...base,
            variation_id: String(v.id ?? ""),
            seller_sku: (v.seller_sku as string) ?? skuDoAnuncio(it),
            inventory_id: (v.inventory_id as string) ?? null,
            disponivel: typeof v.available_quantity === "number"
              ? v.available_quantity as number : null,
            nao_disponivel: null,
            detalhe_full: null,
          });
        }
      }
    }
    return true;
  };

  let pendentes: string[][] = [];
  for (let i = 0; i < ids.length; i += LOTE_ITENS) {
    const bloco = ids.slice(i, i + LOTE_ITENS);
    if (!(await lerLote(bloco))) pendentes.push(bloco);
  }
  // Segunda chance para o lote que não respondeu (o `mlFetch` já insistiu 3
  // vezes em 429 e 5xx; aqui é a pausa mais longa).
  if (pendentes.length > 0) {
    await new Promise((r) => setTimeout(r, 4000));
    const ainda: string[][] = [];
    for (const bloco of pendentes) {
      if (!(await lerLote(bloco))) ainda.push(bloco);
    }
    pendentes = ainda;
  }

  // ── 3. Enriquecimento OPCIONAL, só para o que é fulfillment ──────────────
  let comDetalhe = 0;
  for (const l of linhas) {
    if (l.logistic_type !== "fulfillment" || !l.inventory_id) continue;
    const d = await detalheFull(conta, l.inventory_id);
    if (d) {
      l.nao_disponivel = d.nao_disponivel;
      l.detalhe_full = d.detalhe;
      comDetalhe++;
    }
  }

  // ── 4. Grava ─────────────────────────────────────────────────────────────
  if (linhas.length > 0) {
    const { error } = await supabase.from("ml_estoque_full")
      .upsert(linhas, { onConflict: "item_id,variation_id" });
    if (error) return { erro: `gravacao: ${error.message}` };
  }

  // ⚠️ Anúncio que SUMIU do ML (encerrado) ficaria aqui para sempre, mostrando
  // um saldo que não existe mais. Some o que não veio nesta rodada — MAS só se
  // a rodada leu tudo. Leitura pela metade não prova que anúncio nenhum sumiu:
  // em 28/12/2026 os detalhes não responderam e este passo apagou a cópia
  // inteira (a tela do Full ficou vazia, "nunca sincronizado").
  const leitura = {
    anuncios: ids.length, cortado, lotesFalhos: pendentes.length, recusados, linhas: linhas.length,
  };
  const completa = rodadaCompleta(leitura);

  if (completa) {
    const { error } = await supabase.from("ml_estoque_full")
      .delete()
      .eq("seller_id", conta.seller_id)
      .lt("sincronizado_em", agora);
    if (error) return { erro: `limpeza: ${error.message}` };
  } else {
    // A cópia de antes FICA, com a hora antiga: a tela mostra a idade e acusa
    // quando passa do limite. E o motivo fica na conta, para não ser mudo.
    const falta = resumoDoQueFaltou(leitura, amostra);
    console.error(`[ml-estoque-full] ${conta.platform_key} ${falta}`);
    await supabase.rpc("ml_conta_marcar_erro", {
      p_seller_id: conta.seller_id, p_erro: falta, p_fatal: false,
    });
  }

  return {
    anuncios: ids.length,
    linhas: linhas.length,
    fulfillment: linhas.filter((l) => l.logistic_type === "fulfillment").length,
    com_detalhe: comDetalhe,
    completa,
    ...(completa ? {} : {
      lotes_sem_resposta: pendentes.length,
      recusados,
      amostra,
      aviso: "leitura pela metade: a cópia anterior foi mantida",
    }),
  };
}

/**
 * `?diag=1` — o que o ML responde, endpoint por endpoint.
 *
 * ⚠️ Existe porque `PA_UNAUTHORIZED_RESULT_FROM_POLICIES` não diz QUAL política
 * recusou, e as causas plausíveis pedem ações opostas:
 *
 *   token de outro vendedor   → reconectar a conta certa (o `state` do OAuth)
 *   escopo `read` não dado    → reautorizar o app com a permissão
 *   `search_type=scan` vetado → trocar de endpoint no código
 *   conta sem anúncio nenhum  → não há nada a espelhar, e nada a corrigir
 *
 * Cada linha da resposta separa uma dessas. NÃO escreve nada: é leitura pura.
 */
async function diagnosticar(conta: ContaML): Promise<Record<string, unknown>> {
  const passo = async (nome: string, caminho: string) => {
    const res = await mlFetch(supabase as never, conta, caminho, {}, 1);
    if (!res) return [nome, { erro: "sem token" }] as const;
    const corpo = await res.text().catch(() => "");
    return [nome, { status: res.status, corpo: corpo.slice(0, 400) }] as const;
  };

  const s = conta.seller_id;
  const passos = [
    // Quem é o dono do token? ⚠️ Se `id` ≠ `seller_id`, a política recusa por
    // estar pedindo os anúncios de OUTRO vendedor — e aí o defeito é a conta
    // conectada, não o escopo.
    await passo("users_me", "/users/me"),
    // O mesmo endpoint, sem `scan`. Passar aqui e falhar lá isola o modo scan.
    await passo("items_offset", `/users/${s}/items/search?limit=1`),
    await passo("items_scan", `/users/${s}/items/search?search_type=scan&limit=1`),
  ];

  // ⚠️ Público, SEM token: quantos anúncios o vendedor tem visíveis. É o único
  // passo que responde "existe o que espelhar?" sem depender de permissão —
  // zero aqui transformaria todo o resto numa discussão sobre nada.
  let publico: unknown;
  try {
    const r = await fetch(`https://api.mercadolibre.com/sites/MLB/search?seller_id=${s}&limit=1`);
    const j = await r.json().catch(() => ({}));
    publico = { status: r.status, total: (j as { paging?: { total?: number } }).paging?.total ?? null };
  } catch (e) {
    publico = { erro: (e as Error).message };
  }

  return {
    seller_id: s,
    platform_key: conta.platform_key,
    ...Object.fromEntries(passos),
    anuncios_publicos: publico,
  };
}

Deno.serve(async (req: Request) => {
  // ⚠️ AUSÊNCIA FECHA. Sem o segredo, 500 com mensagem explícita — nunca
  // aceita. E 401 separado para chave errada: um 401 para os dois faz falha de
  // configuração se disfarçar de chamada indevida.
  const segredo = Deno.env.get("CRON_SECRET");
  if (!segredo) {
    console.error("[ml-estoque-full] CRON_SECRET ausente no servidor");
    return new Response(JSON.stringify({ ok: false, erro: "CRON_SECRET ausente no servidor" }),
      { status: 500, headers: { "Content-Type": "application/json" } });
  }
  const informado = req.headers.get("x-cron-secret") ?? new URL(req.url).searchParams.get("secret");
  if (informado !== segredo) {
    return new Response(JSON.stringify({ ok: false, erro: "nao autorizado" }),
      { status: 401, headers: { "Content-Type": "application/json" } });
  }

  const contas = await contasAtivas(supabase as never);
  const resultado: Record<string, unknown> = {};

  // ⚠️ O diagnóstico roda para as DUAS contas, de propósito: o que a LogHouse
  // responde no MESMO endpoint é o controle. Se ela passar e o Full não, a
  // causa é da conta; se as duas falharem, é do app (escopo/endpoint).
  if (new URL(req.url).searchParams.get("diag") === "1") {
    for (const conta of contas as ContaML[]) {
      resultado[conta.platform_key] = await diagnosticar(conta);
    }
    return new Response(JSON.stringify({ ok: true, diag: true, ...resultado }, null, 2),
      { headers: { "Content-Type": "application/json" } });
  }

  for (const conta of contas as ContaML[]) {
    // ⚠️ Só a conta do FULL. A LogHouse despacha daqui e o estoque dela é o
    // `warehouse_stock` do HUB-SP — espelhar os anúncios dela criaria um
    // segundo número para a mesma prateleira, e aí ninguém sabe qual vale.
    if (conta.platform_key !== "mercadolivre_full") continue;
    try {
      resultado[conta.platform_key] = await espelharConta(conta);
    } catch (e) {
      resultado[conta.platform_key] = { erro: (e as Error).message };
    }
  }

  if (Object.keys(resultado).length === 0) {
    resultado["aviso"] = "nenhuma conta mercadolivre_full ativa";
  }

  console.log("[ml-estoque-full]", JSON.stringify(resultado));
  // `marca` identifica a resposta em `net._http_response` (que não guarda a URL).
  return new Response(JSON.stringify({ ok: true, marca: "ml-estoque-full", ...resultado }),
    { headers: { "Content-Type": "application/json" } });
});
