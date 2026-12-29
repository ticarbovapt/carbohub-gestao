// ─────────────────────────────────────────────────────────────────────────────
// ze-chat-lead — recebe os contatos do Zé, o assistente do CarboZé
//
// 1. grava: comercial → card no Carbo Sales (`carbo_assistente_lead`, 20261328);
//    SAC → quadro do Atendimento (`carbo_assistente_sac`, 20261329);
// 2. o número do SAC manda a primeira mensagem no WhatsApp, com o modelo
//    aprovado. Sem modelo aprovado não manda, e o chat mostra o botão de sempre.
// As regras estão em `_shared/zeChat.ts` e `_shared/zeMensagem.ts`.
//
// verify_jwt = false — quem chama é o navegador de um visitante, sem login, e
// por isso não há segredo aqui. A guarda: só as origens do Zé, corpo com teto,
// campos conhecidos e os freios no banco (gravação e envio).
// ⚠️ Envia UMA vez: o que a Meta não confirmou vira falha, nunca é reenviado.
// ─────────────────────────────────────────────────────────────────────────────
import { createClient } from "npm:@supabase/supabase-js@2.39.3";
import { detalheDoErro } from "../_shared/metaTemplate.ts";
import { linhaDoCatalogo } from "../_shared/vaptConfirmacao.ts";
import { atender, type Envio, type Mensagem } from "../_shared/zeChat.ts";
import { pedidoDaMensagem, type Reserva } from "../_shared/zeMensagem.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const GRAPH = `https://graph.facebook.com/${Deno.env.get("WHATSAPP_API_VERSION") ?? "v25.0"}`;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** O freio só precisa saber que é o mesmo: guarda um resumo do IP, nunca o IP. */
async function resumirOrigem(ip: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${ip}|${SERVICE_ROLE_KEY}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

async function rpc<T>(nome: string, args: Record<string, unknown> = {}): Promise<T | null> {
  const { data, error } = await supabase.rpc(nome, args);
  if (error) throw new Error(`${nome}: ${error.message}`);
  return data as T | null;
}

async function registrar(e: Envio, origem: string): Promise<{ ok: boolean; motivo?: string }> {
  const r = e.caminho === "sac"
    ? await rpc<{ ok?: boolean; motivo?: string }>("carbo_assistente_sac", {
      p_conversa: e.conversa, p_assunto: e.assunto, p_nome: e.nome, p_telefone: e.telefone,
      p_dados: e.dados, p_pagina: e.pagina, p_origem: origem,
    })
    : await rpc<{ ok?: boolean; motivo?: string }>("carbo_assistente_lead", {
      p_caminho: e.caminho, p_conversa: e.conversa, p_nome: e.nome, p_cidade: e.cidade, p_uf: e.uf,
      p_telefone: e.telefone, p_interesse: e.interesse, p_perfil: e.perfil, p_segmento: e.segmento,
      p_dados: e.dados, p_pagina: e.pagina, p_origem: origem,
    });
  return { ok: r?.ok === true, motivo: r?.motivo };
}

/** Relê na Meta os modelos que faltam aprovar (o banco deixa uma vez a cada 5 minutos). `true` = leu. */
async function lerModelos(): Promise<boolean> {
  const p = await rpc<{ waba: string; nomes: string[] }>("carbo_assistente_modelos_ler");
  if (!p) return false;
  await Promise.all(p.nomes.map(async (nome) => {
    const res = await fetch(`${GRAPH}/${p.waba}/message_templates?name=${encodeURIComponent(nome)}`
      + "&fields=id,name,status,language,category,components&limit=50",
      { headers: { "Authorization": `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(4_000) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`modelo ${nome}: ${detalheDoErro(j) || `HTTP ${res.status}`}`);
    const linhas = ((j?.data ?? []) as unknown[]).map((m) => linhaDoCatalogo(p.waba, nome, m)).filter((l) => !!l);
    if (!linhas.length) return;
    const { error } = await supabase.from("carbo_wa_modelos_meta").upsert(linhas, { onConflict: "waba_id,nome,idioma" });
    if (error) throw new Error(`modelo ${nome}: ${error.message}`);
  }));
  return true;
}

async function mensagem(e: Envio): Promise<Mensagem> {
  if (!TOKEN) return "nao_enviada";
  const chave = { p_conversa: e.conversa, p_caminho: e.caminho };
  let r = await rpc<Reserva>("carbo_assistente_mensagem_reservar", chave);
  if (r?.motivo === "modelo_nao_aprovado") {
    try {
      if (await lerModelos()) r = await rpc<Reserva>("carbo_assistente_mensagem_reservar", chave);
    } catch (erro) {
      console.error("[ze-chat-lead] ler modelos:", (erro as Error)?.message ?? erro);
    }
  }
  if (!r?.enviar) return r?.motivo === "ja_enviada" ? "ja_enviada" : "nao_enviada";

  const p = pedidoDaMensagem(r);
  let wamid: string | null = null, waId: string | null = null, erro: string | null = null;
  if (!p.body) erro = `não montou: ${p.faltando.join(", ")}`;
  else {
    try {
      const res = await fetch(`${GRAPH}/${r.numero_id}/messages`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(p.body), signal: AbortSignal.timeout(8_000),
      });
      const j = await res.json().catch(() => ({}));
      wamid = res.ok ? (j?.messages?.[0]?.id ?? null) : null;
      // O `wa_id` que a Meta devolve é o real (com ou sem o 9º dígito): é ele que casa com a resposta.
      waId = j?.contacts?.[0]?.wa_id ?? p.para;
      if (!wamid) erro = res.ok ? "a Meta não devolveu o id da mensagem" : detalheDoErro(j) || `HTTP ${res.status}`;
    } catch (e2) {
      erro = String((e2 as Error)?.message ?? e2);
    }
  }
  if (erro) console.error("[ze-chat-lead] mensagem não saiu:", erro);
  try {
    await rpc("carbo_assistente_mensagem_concluir", {
      ...chave, p_wamid: wamid, p_wa_id: waId, p_texto: p.texto, p_payload: p.body ?? {}, p_erro: erro,
    });
  } catch (e2) {
    // Saiu e não foi anotado: para a pessoa, a mensagem chegou.
    console.error("[ze-chat-lead] concluir", wamid, (e2 as Error)?.message ?? e2);
  }
  return wamid ? "enviada" : "nao_enviada";
}

Deno.serve((req) => atender(req, { registrar, mensagem, resumirOrigem }));
