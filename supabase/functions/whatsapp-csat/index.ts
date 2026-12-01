/**
 * whatsapp-csat — a pesquisa de satisfação depois do atendimento
 * (docs/atendimento-celula/PLANO.md, Etapa 7b; migração 20261228).
 *
 * Cron `whatsapp-csat-2min`: pede ao banco quem pesquisar
 * (`carbo_atend_csat_reservar` — conversa RESOLVIDA por alguém do time, com
 * resposta de gente, janela de 24 h aberta, uma por cliente a cada N dias) e
 * manda a pergunta como mensagem de LISTA (notas 1 a 5). Dentro da janela não
 * precisa de modelo aprovado.
 *
 * A resposta (o toque numa nota) chega pelo `whatsapp-meta-webhook`, que a
 * entrega a `carbo_atend_csat_responder` pelo id `csat:<uuid>:<nota>`.
 *
 * ⚠️ Nasce DESLIGADO (`carbo_atend_csat_config.ativo`): sem ele, o banco
 *    devolve lista vazia e nada sai.
 * ⚠️ Envia UMA vez: o que fica sem confirmação vira falha no banco, nunca é
 *    reenviado (pode ter saído).
 * ⚠️ Portaria = CRON_SECRET (FECHA sem ele: 500 ausente no servidor, 401 errado).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
const TOKEN  = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const VERSAO = Deno.env.get("WHATSAPP_API_VERSION") ?? "v25.0";

/** As opções da lista. O id leva a pesquisa e a nota: é ele que o webhook lê. */
const NOTAS: { nota: number; titulo: string }[] = [
  { nota: 5, titulo: "5 · Excelente" },
  { nota: 4, titulo: "4 · Bom" },
  { nota: 3, titulo: "3 · Regular" },
  { nota: 2, titulo: "2 · Ruim" },
  { nota: 1, titulo: "1 · Péssimo" },
];

export function corpoDaPesquisa(id: string, waId: string, pergunta: string) {
  return {
    messaging_product: "whatsapp", recipient_type: "individual", to: waId,
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: pergunta.slice(0, 1024) },
      action: {
        button: "Avaliar",
        sections: [{
          title: "Sua nota",
          rows: NOTAS.map((n) => ({ id: `csat:${id}:${n.nota}`, title: n.titulo })),
        }],
      },
    },
  };
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  const segredo = Deno.env.get("CRON_SECRET");
  if (!segredo) return json({ ok: false, erro: "CRON_SECRET ausente no servidor" }, 500);
  const informado = req.headers.get("x-cron-secret") ?? new URL(req.url).searchParams.get("secret");
  if (informado !== segredo) return json({ ok: false, erro: "não autorizado" }, 401);
  if (!TOKEN) return json({ ok: false, erro: "WHATSAPP_ACCESS_TOKEN ausente no servidor" }, 500);

  const { data, error } = await supabase.rpc("carbo_atend_csat_reservar", { p_limite: 20 });
  if (error) {
    // Sem a função (código antes do SQL): nada a fazer.
    if (error.code === "PGRST202") return json({ ok: true, enviados: 0, aviso: "função ausente" });
    return json({ ok: false, erro: error.message }, 500);
  }
  const r = (data ?? {}) as { pergunta?: string; itens?: { id: string; numero_id: string; wa_id: string }[] };
  const itens = r.itens ?? [];
  let enviados = 0;
  const falhas: string[] = [];

  for (const it of itens) {
    let wamid: string | null = null;
    let erro: string | null = null;
    const corpo = corpoDaPesquisa(it.id, it.wa_id, r.pergunta ?? "Como você avalia o atendimento que recebeu?");
    try {
      const res = await fetch(`https://graph.facebook.com/${VERSAO}/${it.numero_id}/messages`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
      const j = await res.json().catch(() => ({}));
      wamid = res.ok ? (j?.messages?.[0]?.id ?? null) : null;
      if (!wamid) erro = String(j?.error?.message ?? `HTTP ${res.status}`);
    } catch (e) {
      erro = String((e as Error)?.message ?? e);
    }
    if (wamid) {
      enviados++;
      // A pergunta aparece na conversa como mensagem nossa, sem autor (não é de gente).
      const texto = `${corpo.interactive.body.text}\n[Avaliar: 5 · Excelente … 1 · Péssimo]`;
      const { error: eG } = await supabase.from("carbo_wa_mensagens").upsert({
        wamid, wa_id: it.wa_id, numero_id: it.numero_id, direcao: "saida", tipo: "interactive", texto,
        ocorrido_em: new Date().toISOString(),
        payload: { ...corpo, automatico: "csat", csat_id: it.id },
      }, { onConflict: "wamid" });
      if (eG) console.error("[csat] enviou mas não gravou", wamid, eG.message);
    } else {
      falhas.push(`${it.id}: ${erro}`);
    }
    const { error: eC } = await supabase.rpc("carbo_atend_csat_concluir", { p_id: it.id, p_wamid: wamid, p_erro: erro });
    if (eC) console.error("[csat] concluir", it.id, eC.message);
  }

  const resumo = { ok: falhas.length === 0, reservados: itens.length, enviados, ...(falhas.length ? { falhas } : {}) };
  if (itens.length) console.log("[csat]", JSON.stringify(resumo));
  return json(resumo);
});
