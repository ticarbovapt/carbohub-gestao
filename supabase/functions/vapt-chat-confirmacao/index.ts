/**
 * vapt-chat-confirmacao — a mensagem da CarboVapt no WhatsApp quando a conversa
 * do site termina (20261316) ou fica parada no meio (a retomada, 20261317).
 *
 * Cron `vapt-chat-confirmacao-1min`: pede ao banco quem recebe
 * (`carbo_vapt_chat_confirmacao_reservar` — conversa do site terminada há
 * menos de 30 minutos, uma por conversa, uma por telefone a cada 12 h, fora de
 * teste e de "não contatar") e manda o MODELO aprovado pelo número do
 * CarboVapt. O modelo pergunta e tem botões; a resposta chega pelo
 * `whatsapp-meta-webhook` e abre a conversa na caixa do Atendimento.
 *
 * ⚠️ Só sai com o modelo APROVADO na conta do número: é o banco que confere.
 * ⚠️ Envia UMA vez: o que fica sem confirmação vira falha no banco, nunca é
 *    reenviado (pode ter saído).
 * ⚠️ Portaria = CRON_SECRET (FECHA sem ele: 500 ausente no servidor, 401 errado).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { detalheDoErro } from "../_shared/metaTemplate.ts";
import {
  linhaDoCatalogo, pedidoDaConfirmacao, TEXTO_DE_RESERVA, textoDaConfirmacao, type ItemDaConfirmacao,
} from "../_shared/vaptConfirmacao.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
const TOKEN  = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const VERSAO = Deno.env.get("WHATSAPP_API_VERSION") ?? "v25.0";

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

async function lerModelosNaMeta(): Promise<Record<string, unknown>> {
  const { data: cfg, error } = await supabase.from("carbo_vapt_chat_confirmacao_config")
    .select("numero_id, modelo_agenda, modelo_consultor, modelo_retomada").maybeSingle();
  if (error || !cfg) return { ok: false, erro: error?.message ?? "sem configuração" };
  const { data: num } = await supabase.from("carbo_wa_numeros").select("waba_id").eq("phone_number_id", cfg.numero_id).maybeSingle();
  const waba = num?.waba_id as string | undefined;
  if (!waba) return { ok: false, erro: `o número ${cfg.numero_id} não tem conta (waba_id) no cadastro` };

  const situacao: Record<string, string> = {};
  for (const nome of [cfg.modelo_agenda, cfg.modelo_consultor, cfg.modelo_retomada] as string[]) {
    try {
      const res = await fetch(`https://graph.facebook.com/${VERSAO}/${waba}/message_templates?name=${encodeURIComponent(nome)}`
        + "&fields=id,name,status,language,category,components&limit=50",
        { headers: { "Authorization": `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(20_000) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { situacao[nome] = `erro: ${detalheDoErro(j) || `HTTP ${res.status}`}`; continue; }
      const linhas = ((j?.data ?? []) as unknown[]).map((m) => linhaDoCatalogo(waba, nome, m)).filter((l): l is Record<string, unknown> => !!l);
      if (!linhas.length) { situacao[nome] = "não existe na conta"; continue; }
      const { error: eG } = await supabase.from("carbo_wa_modelos_meta").upsert(linhas, { onConflict: "waba_id,nome,idioma" });
      situacao[nome] = eG ? `erro ao gravar: ${eG.message}` : linhas.map((l) => `${l.idioma}=${l.status}`).join(", ");
    } catch (e) {
      situacao[nome] = `erro: ${String((e as Error)?.message ?? e)}`;
    }
  }
  console.log("[vapt-chat-confirmacao] modelos na Meta:", JSON.stringify(situacao));
  return { ok: true, modelos: situacao };
}

Deno.serve(async (req: Request) => {
  const segredo = Deno.env.get("CRON_SECRET");
  if (!segredo) return json({ ok: false, erro: "CRON_SECRET ausente no servidor" }, 500);
  const informado = req.headers.get("x-cron-secret") ?? new URL(req.url).searchParams.get("secret");
  if (informado !== segredo) return json({ ok: false, erro: "não autorizado" }, 401);
  if (!TOKEN) return json({ ok: false, erro: "WHATSAPP_ACCESS_TOKEN ausente no servidor" }, 500);

  // `?modelos=1` (cron `vapt-chat-modelos-5min`, 20261318): lê na Meta a situação dos três modelos do
  // assistente e grava no catálogo. É o que faz a aprovação de um modelo criado direto na Meta ser vista.
  if (new URL(req.url).searchParams.get("modelos") === "1") return json(await lerModelosNaMeta());

  const { data, error } = await supabase.rpc("carbo_vapt_chat_confirmacao_reservar", { p_limite: 20 });
  if (error) {
    // Sem a função (código antes do SQL): nada a fazer.
    if (error.code === "PGRST202") return json({ ok: true, enviados: 0, aviso: "função ausente" });
    return json({ ok: false, erro: error.message }, 500);
  }
  const r = (data ?? {}) as { itens?: ItemDaConfirmacao[]; numero_id?: string; idioma?: string; motivo?: string };
  const itens = r.itens ?? [];
  if (!itens.length || !r.numero_id) return json({ ok: true, enviados: 0, ...(r.motivo ? { motivo: r.motivo } : {}) });
  const idioma = r.idioma ?? "pt_BR";

  // O corpo aprovado de cada modelo, para o balão na caixa do Atendimento.
  const corpos = new Map<string, string>();
  const { data: cat } = await supabase.from("carbo_wa_modelos_meta").select("nome, texto")
    .in("nome", [...new Set(itens.map((i) => i.modelo))]).eq("idioma", idioma);
  for (const c of (cat ?? []) as { nome: string; texto: string | null }[]) if (c.texto) corpos.set(c.nome, c.texto);

  let enviados = 0;
  const falhas: string[] = [];
  for (const it of itens) {
    let wamid: string | null = null, waId: string | null = null, erro: string | null = null;
    const p = pedidoDaConfirmacao(it, idioma);
    if (!p.body) erro = `não montou: ${p.faltando.join(", ")}`;
    else {
      try {
        const res = await fetch(`https://graph.facebook.com/${VERSAO}/${r.numero_id}/messages`, {
          method: "POST",
          headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
          body: JSON.stringify(p.body),
          signal: AbortSignal.timeout(20_000),
        });
        const j = await res.json().catch(() => ({}));
        wamid = res.ok ? (j?.messages?.[0]?.id ?? null) : null;
        // O `wa_id` que a Meta devolve é o real (com ou sem o 9º dígito): é ele que casa com a resposta.
        waId = j?.contacts?.[0]?.wa_id ?? p.para;
        if (!wamid) erro = res.ok ? "a Meta não devolveu o id da mensagem" : detalheDoErro(j) || `HTTP ${res.status}`;
      } catch (e) {
        erro = String((e as Error)?.message ?? e);
      }
    }
    if (wamid) {
      enviados++;
      const { error: eG } = await supabase.from("carbo_wa_mensagens").upsert({
        wamid, wa_id: waId, numero_id: r.numero_id, direcao: "saida", tipo: "template",
        texto: textoDaConfirmacao(corpos.get(it.modelo) ?? TEXTO_DE_RESERVA[it.tipo], p.valores), status: "enviado",
        ocorrido_em: new Date().toISOString(),
        payload: { ...p.body, automatico: "assistente_do_site", conversa_do_site: it.conversa },
      }, { onConflict: "wamid" });
      if (eG) console.error("[vapt-chat-confirmacao] enviou mas não gravou", wamid, eG.message);
    } else {
      falhas.push(`${it.conversa} (${it.tipo}): ${erro}`);
    }
    const { error: eC } = await supabase.rpc("carbo_vapt_chat_confirmacao_concluir", {
      p_conversa: it.conversa, p_tipo: it.tipo, p_wamid: wamid, p_wa_id: waId, p_erro: erro,
    });
    if (eC) console.error("[vapt-chat-confirmacao] concluir", it.conversa, eC.message);
  }

  const resumo = { ok: falhas.length === 0, reservados: itens.length, enviados, ...(falhas.length ? { falhas } : {}) };
  console.log("[vapt-chat-confirmacao]", JSON.stringify(resumo));
  return json(resumo);
});
