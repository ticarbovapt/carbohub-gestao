// ─────────────────────────────────────────────────────────────────────────────
// whatsapp-transcrever — o texto do que foi falado no áudio (29/12/2026)
//
// Dois jeitos de chamar:
//   · o cron `whatsapp-transcrever-1min` (X-Cron-Secret): transcreve os áudios
//     que CHEGARAM depois de a transcrição ser ligada;
//   · a tela de Conversas (JWT de quem clicou, `{ wamid }`): transcreve UM
//     áudio, de qualquer data, enviado ou recebido.
//
// O arquivo sai do nosso cofre (`wa-midia`) ou, se ainda não estava lá, da
// Meta. O texto fica em `carbo_wa_transcricoes`; a regra de quem entra na fila
// mora no banco (20261337) e a leitura da resposta em `_shared/transcricao.ts`.
//
// ⚠️ O áudio do cliente vai para um serviço de fora. Sem a chave
//    (`OPENAI_API_KEY`) ou com a transcrição desligada no banco, nada sai.
// ⚠️ Nunca muda a conversa: não é mensagem, não responde ninguém.
// ⚠️ Sobe com --no-verify-jwt (o cron não tem JWT); o JWT da tela é conferido
//    aqui dentro.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { ehTimeInterno } from "../_shared/interfacesInternas.ts";
import { cors } from "../_shared/cors.ts";
import { baixarDaMeta, guardarNoCofre, lerDoCofre } from "../_shared/waMidiaCofre.ts";
import {
  arquivoDoAudio, desfechoSemResposta, lerResposta, LIMITE_BYTES, mimeLimpo,
  MOTIVOS, servicoEscolhido, type Desfecho,
} from "../_shared/transcricao.ts";
// deno-lint-ignore-file no-explicit-any

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

// O serviço e a chave (OpenAI ou Groq): ver `SERVICOS` em `_shared/transcricao.ts`.
const ESCOLHA = servicoEscolhido((n) => Deno.env.get(n));
const CHAVE  = ESCOLHA?.chave ?? "";
const MODELO = Deno.env.get("TRANSCRICAO_MODELO") || ESCOLHA?.servico.modelo || "";
const TOKEN  = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const VERSAO = Deno.env.get("WHATSAPP_API_VERSION") ?? "v25.0";

const ORCAMENTO_MS = 70_000;
const POR_RODADA = 6;

/** Busca o arquivo (cofre primeiro, Meta depois) e pede a transcrição. */
async function transcrever(mediaId: string, mimeDaMensagem: string | null): Promise<Desfecho> {
  let arq = await lerDoCofre(supabase, mediaId);
  if (!arq) {
    if (!TOKEN) return { tipo: "tentar", erro: "WHATSAPP_ACCESS_TOKEN ausente no servidor." };
    const b = await baixarDaMeta(mediaId, TOKEN, VERSAO);
    if (!b.ok) {
      return b.expirada ? { tipo: "falhou", erro: b.detalhe } : { tipo: "tentar", erro: b.detalhe };
    }
    await guardarNoCofre(supabase, mediaId, b.bytes, b.mime);
    arq = { bytes: b.bytes, mime: b.mime };
  }
  const mime = mimeDaMensagem || arq.mime;
  const nome = arquivoDoAudio(mime);
  if (!nome) return { tipo: "falhou", erro: `${MOTIVOS.formato} (${mime})` };
  if (arq.bytes.byteLength > LIMITE_BYTES) return { tipo: "falhou", erro: MOTIVOS.grande };
  if (arq.bytes.byteLength === 0) return { tipo: "falhou", erro: "O arquivo do áudio está vazio." };

  const corpo = new FormData();
  corpo.append("file", new Blob([arq.bytes], { type: mimeLimpo(mime) }), nome);
  corpo.append("model", MODELO);
  for (const [k, v] of Object.entries(ESCOLHA?.servico.extras ?? {})) corpo.append(k, v);
  try {
    const r = await fetch(ESCOLHA!.servico.url, {
      method: "POST",
      headers: { "Authorization": `Bearer ${CHAVE}` },
      body: corpo,
      signal: AbortSignal.timeout(60_000),
    });
    const json = await r.json().catch(() => null);
    return lerResposta(r.status, json);
  } catch (e) {
    return desfechoSemResposta(e);
  }
}

async function gravar(wamid: string, d: Desfecho) {
  // "parar" = o problema é a nossa conta no serviço: o áudio volta à fila sem gastar tentativa.
  const status = d.tipo === "parar" ? "devolver" : d.tipo;
  const { error } = await supabase.rpc("carbo_wa_transcricao_gravar", {
    p_wamid: wamid,
    p_status: status,
    p_texto: d.tipo === "feito" ? d.texto : null,
    p_erro: "erro" in d ? d.erro : null,
    p_modelo: MODELO,
    p_idioma: d.tipo === "feito" ? d.idioma : null,
  });
  if (error) console.error("[transcrever] gravar", wamid, error.message);
  return !error;
}

/** A rodada do cron. */
async function rodada() {
  const inicio = Date.now();
  const { data, error } = await supabase.rpc("carbo_wa_transcricao_pegar", { p_limite: POR_RODADA });
  if (error) return { ok: false, erro: `fila: ${error.message}` };
  const fila = (data ?? []) as { wamid: string; midia_id: string; midia_mime: string | null }[];
  const resumo = { ok: true, marca: "whatsapp-transcrever", fila: fila.length, feitos: 0, sem_fala: 0, falharam: 0, tentar: 0, parou: null as string | null };

  for (const item of fila) {
    if (Date.now() - inicio > ORCAMENTO_MS) break;
    const d = await transcrever(item.midia_id, item.midia_mime);
    await gravar(item.wamid, d);
    if (d.tipo === "feito") resumo.feitos++;
    else if (d.tipo === "sem_fala") resumo.sem_fala++;
    else if (d.tipo === "falhou") resumo.falharam++;
    else resumo.tentar++;
    // Chave recusada ou conta sem saldo: os próximos dariam o mesmo erro.
    if (d.tipo === "parar") { resumo.parou = d.erro; console.error("[transcrever] parou:", d.erro); break; }
  }
  return resumo;
}

Deno.serve(async (req: Request) => {
  const base = cors(req, "POST, OPTIONS");
  if (req.method === "OPTIONS") return new Response("ok", { headers: base });
  const json = (b: unknown, s = 200) =>
    new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", ...base } });
  if (req.method !== "POST") return json({ error: "método não suportado" }, 405);

  // ── O cron ───────────────────────────────────────────────────────────────
  const informado = req.headers.get("x-cron-secret");
  if (informado !== null) {
    const segredo = Deno.env.get("CRON_SECRET");
    if (!segredo) return json({ ok: false, erro: "CRON_SECRET ausente no servidor" }, 500);
    if (informado !== segredo) return json({ ok: false, erro: "não autorizado" }, 401);
    // Sem a chave nada é reservado: os áudios ficam na fila para quando ela existir.
    if (!CHAVE) return json({ ok: true, marca: "whatsapp-transcrever", desligado: MOTIVOS.sem_chave });
    return json(await rodada());
  }

  // ── A tela ───────────────────────────────────────────────────────────────
  const auth = req.headers.get("authorization") ?? "";
  if (!auth) return json({ error: "sessão ausente" }, 401);
  const { data: { user }, error: erroUser } = await supabase.auth.getUser(auth.replace("Bearer ", ""));
  if (erroUser || !user) return json({ error: "sessão inválida" }, 401);
  const { data: perfil } = await supabase
    .from("profiles").select("allowed_interfaces").eq("id", user.id).maybeSingle();
  if (!(await ehTimeInterno(supabase, perfil?.allowed_interfaces ?? []))) {
    return json({ error: "sem acesso ao atendimento" }, 403);
  }

  const corpo = await req.json().catch(() => ({}));
  const wamid = String(corpo?.wamid ?? "").trim();
  if (!wamid) return json({ error: "wamid ausente" }, 400);
  if (!CHAVE) return json({ error: "sem_chave", detalhe: MOTIVOS.sem_chave }, 503);

  const { data: reserva, error: erroReserva } =
    await supabase.rpc("carbo_wa_transcricao_reservar", { p_wamid: wamid, p_user: user.id });
  if (erroReserva) return json({ error: "reserva", detalhe: erroReserva.message }, 500);
  const r = reserva as { ok: boolean; motivo?: string; ja?: boolean; midia_id?: string; midia_mime?: string | null };
  if (!r?.ok) {
    const motivo = r?.motivo ?? "recusada";
    return json({ error: motivo, detalhe: MOTIVOS[motivo] ?? "Não foi possível transcrever." }, 409);
  }
  if (r.ja) return json({ ok: true, ja: true });

  const d = await transcrever(String(r.midia_id), r.midia_mime ?? null);
  // Pela tela não há nova tentativa sozinha: o que não deu certo fica como falha
  // e a pessoa clica de novo.
  await gravar(wamid, d.tipo === "tentar" || d.tipo === "parar" ? { tipo: "falhou", erro: d.erro } : d);
  if (d.tipo === "feito") return json({ ok: true, texto: d.texto });
  if (d.tipo === "sem_fala") return json({ ok: true, sem_fala: true });
  return json({ error: "falhou", detalhe: d.erro }, 502);
});
