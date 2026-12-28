// ─────────────────────────────────────────────────────────────────────────────
// rastreio-transportadora — os eventos REAIS da transportadora (28/12/2026)
//
// O `rastreio-sync` lê do Melhor Envio só os marcos (gerada, postada,
// entregue). O que acontece no meio — coletado, parado, avariado, "será
// devolvido" — só existe no Melhor Rastreio, o rastreador público do Melhor
// Envio. Sem isso o Pós-venda dizia "Nunca postado" para pacote já coletado e
// "Entregue" para pacote que a transportadora marcou como avariado.
//
// Este robô consulta UM código por vez, devagar, e grava o resumo em
// `carbo_rastreio_transp`. Quem escolhe a fila é o banco
// (`carbo_rastreio_transp_fila`): nunca consultado primeiro, depois o mais
// antigo; entregue há pouco entra até a transportadora confirmar.
//
// ⚠️ NÃO move card da Esteira e NÃO dispara mensagem: a tabela é lida só pelo
// Pós-venda. Ligar isto à Esteira é outra decisão (cada card que anda avisa o
// cliente no WhatsApp).
// ⚠️ A API é pública e sem contrato: 429/403 PARA a rodada (não insiste), e a
// resposta que não é a esperada vira `erro` na linha, nunca "sem eventos".
// ⚠️ Só vão o código de rastreio e o tipo da transportadora. Nada de cliente.
//
// Modos (todos com X-Cron-Secret ou ?secret=):
//   (rotina)               a fila do banco, até acabar o tempo
//   ?diagnostico=<codigo>  resposta crua + a leitura, sem gravar (&tipo=jet)
//   ?codigos=a,b           consulta estes agora e grava
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  CONSULTA_MR, dataPrevista, interpretar, tipoDoCodigo, type TipoTransp,
} from "../_shared/rastreioTransportadora.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const API = "https://melhor-rastreio-api.melhorrastreio.com.br/graphql";
const ORCAMENTO_MS = 80_000;
const PAUSA_MS = Math.min(Math.max(Number(Deno.env.get("RASTREIO_TRANSP_PAUSA_MS") ?? "1300") || 1300, 500), 10_000);
const LOTE = 25;
const FALHAS_SEGUIDAS = 5;

interface ItemFila { codigo: string; bling_id: number | null; transportadora: string | null; tipo?: string | null }

type Consulta =
  | { tipo: "ok"; parcel: Record<string, unknown> | null }
  | { tipo: "freio"; status: number }
  | { tipo: "falhou"; motivo: string };

async function consultar(codigo: string, tipo: TipoTransp): Promise<Consulta> {
  try {
    const res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ query: CONSULTA_MR, variables: { tracker: { trackingCode: codigo, type: tipo } } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 429 || res.status === 403) return { tipo: "freio", status: res.status };
    const texto = await res.text();
    if (!res.ok) return { tipo: "falhou", motivo: `HTTP ${res.status}: ${texto.slice(0, 160)}` };
    let j: any;
    try { j = JSON.parse(texto); } catch { return { tipo: "falhou", motivo: `resposta não é JSON: ${texto.slice(0, 120)}` }; }
    if (Array.isArray(j?.errors) && j.errors.length) {
      return { tipo: "falhou", motivo: `API: ${String(j.errors[0]?.message ?? "erro").slice(0, 200)}` };
    }
    if (!j || typeof j !== "object" || !("data" in j)) return { tipo: "falhou", motivo: "resposta sem `data`" };
    return { tipo: "ok", parcel: j.data?.result ?? null };
  } catch (e) {
    return { tipo: "falhou", motivo: `rede: ${String((e as Error)?.message ?? e).slice(0, 160)}` };
  }
}

/** A linha gravada. Falha de consulta NÃO apaga o que já se sabia. */
async function gravar(item: ItemFila, tipo: TipoTransp | null, c: Consulta | null) {
  const agora = new Date().toISOString();
  const base = { codigo: item.codigo, bling_id: item.bling_id, tipo, consultado_em: agora };
  if (!tipo) {
    return await supabase.from("carbo_rastreio_transp")
      .upsert({ ...base, erro: "tipo desconhecido: não sei a transportadora deste código" }, { onConflict: "codigo" });
  }
  if (!c || c.tipo !== "ok") {
    return await supabase.from("carbo_rastreio_transp")
      .upsert({ ...base, erro: c?.tipo === "falhou" ? c.motivo : "sem resposta" }, { onConflict: "codigo" });
  }
  const p = c.parcel as any;
  const r = interpretar(p?.trackingEvents ?? []);
  return await supabase.from("carbo_rastreio_transp").upsert({
    ...base,
    situacao: r.situacao, problema: r.problema, problema_titulo: r.problema_titulo, problema_em: r.problema_em,
    coletado_em: r.coletado_em, entregue_em: r.entregue_em,
    ultimo_em: r.ultimo_em, ultimo_titulo: r.ultimo_titulo, ultimo_local: r.ultimo_local,
    previsao: dataPrevista(p?.estimatedDelivery), tentativas: r.tentativas,
    n_eventos: r.n_eventos, eventos: r.eventos, status_mr: p?.lastStatus ?? null,
    erro: p ? null : "o Melhor Rastreio não conhece este código",
  }, { onConflict: "codigo" });
}

Deno.serve(async (req: Request) => {
  const inicio = Date.now();
  const url = new URL(req.url);

  // ⚠️ FECHA quando o segredo não existe (ver `rastreio-sync`).
  const segredo = Deno.env.get("CRON_SECRET") ?? "";
  const informado = req.headers.get("X-Cron-Secret") ?? url.searchParams.get("secret");
  if (!segredo) return json({ error: "CRON_SECRET não está configurado neste projeto." }, 500);
  if (informado !== segredo) return json({ error: "Segredo inválido ou ausente." }, 401);

  try {
    const diag = url.searchParams.get("diagnostico");
    if (diag) {
      const tipo = (url.searchParams.get("tipo") as TipoTransp | null) ?? tipoDoCodigo(diag, url.searchParams.get("transportadora"));
      if (!tipo) return json({ codigo: diag, erro: "não sei a transportadora deste código; passe &tipo=jet|correios|jadlog|…" });
      const c = await consultar(diag.trim(), tipo);
      return json({
        codigo: diag, tipo, consulta: c.tipo,
        leitura: c.tipo === "ok" ? interpretar((c.parcel as any)?.trackingEvents ?? []) : null,
        previsao: c.tipo === "ok" ? dataPrevista((c.parcel as any)?.estimatedDelivery) : null,
        resposta_crua: c,
      });
    }

    const alvos = (url.searchParams.get("codigos") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    const tot = { consultados: 0, com_eventos: 0, sem_eventos: 0, desconhecidos: 0, tipo_desconhecido: 0, erros: 0, rodadas: 0 };
    let parou: string | null = null;
    let amostraDeErro: string | null = null;
    let stats: unknown = null;
    const vistos = new Set<string>();
    let seguidas = 0;

    rodadas:
    for (;;) {
      let fila: ItemFila[];
      if (alvos.length) {
        if (tot.rodadas > 0) break;
        const { data, error } = await supabase.from("carbo_rastreio_transp").select("codigo,bling_id").in("codigo", alvos);
        if (error) throw new Error(`alvos: ${error.message}`);
        const conhecidos = new Map((data ?? []).map((r: any) => [String(r.codigo), r.bling_id as number | null]));
        fila = alvos.map((codigo) => ({ codigo, bling_id: (conhecidos.get(codigo) ?? null) as number | null, transportadora: url.searchParams.get("transportadora") }));
      } else {
        const { data, error } = await supabase.rpc("carbo_rastreio_transp_fila", {
          p_limite: LOTE, p_excluir: [...vistos], p_stats: tot.rodadas === 0,
        });
        if (error) throw new Error(`fila: ${error.message}`);
        if (data?.stats) stats = data.stats;
        fila = (data?.fila ?? []) as ItemFila[];
      }
      if (!fila.length) break;
      tot.rodadas++;

      for (const item of fila) {
        if (Date.now() - inicio > ORCAMENTO_MS) { parou = "tempo"; break rodadas; }
        vistos.add(item.codigo);
        const tipo = tipoDoCodigo(item.codigo, item.transportadora);
        if (!tipo) {
          tot.tipo_desconhecido++;
          await gravar(item, null, null);
          continue;
        }
        const c = await consultar(item.codigo, tipo);
        if (c.tipo === "freio") {
          // Não grava nada: quem não foi julgado volta no topo da próxima rodada.
          parou = `o Melhor Rastreio pediu para parar (HTTP ${c.status})`;
          break rodadas;
        }
        tot.consultados++;
        const { error } = await gravar(item, tipo, c);
        if (error) { tot.erros++; amostraDeErro ??= `gravar ${item.codigo}: ${error.message}`; }
        if (c.tipo === "falhou") {
          tot.erros++; seguidas++;
          amostraDeErro ??= `${item.codigo}: ${c.motivo}`;
          if (seguidas >= FALHAS_SEGUIDAS) { parou = `${FALHAS_SEGUIDAS} falhas seguidas`; break rodadas; }
        } else {
          seguidas = 0;
          const n = Array.isArray((c.parcel as any)?.trackingEvents) ? (c.parcel as any).trackingEvents.length : 0;
          if (!c.parcel) tot.desconhecidos++;
          else if (n) tot.com_eventos++;
          else tot.sem_eventos++;
        }
        await new Promise((r) => setTimeout(r, PAUSA_MS));
      }
    }

    return json({
      ok: true, marca: "rastreio-transportadora", ...tot,
      parou_por: parou, amostra_de_erro: amostraDeErro, fila_aberta: stats,
    });
  } catch (e) {
    console.error("[rastreio-transportadora]", e);
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json" } });
}
