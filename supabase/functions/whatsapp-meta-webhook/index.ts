// ─────────────────────────────────────────────────────────────────────────────
// whatsapp-meta-webhook — o que acontece DEPOIS do envio
//
// Três coisas chegam por aqui, e é o que transforma "a Meta aceitou" em prova:
//
//   statuses[]                        sent → delivered → read → failed
//   messages[]                        o cliente respondeu (abre a janela de 24h)
//   message_template_status_update    template aprovado / recusado / pausado
//
// ── ⚠️ Quem autentica é a ASSINATURA, não um segredo na URL ─────────────────
//
// Esta função é a única do projeto chamada por um TERCEIRO, e o painel da Meta
// não deixa mandar header. Então o padrão do `CRON_SECRET` não serve: a prova
// é o `X-Hub-Signature-256`, um HMAC-SHA256 do corpo CRU com o app secret.
//
// O princípio, esse é o mesmo: FECHA quando o segredo não existe. Sem
// `WHATSAPP_APP_SECRET` configurado, tudo é recusado — nunca "aceita porque
// não dá para conferir".
//
// ⚠️ E o HMAC é sobre os BYTES do corpo, exatamente como vieram. Fazer
// `JSON.parse` e re-serializar muda espaço e ordem de chave, e a assinatura
// deixa de bater — com o sintoma de "a Meta está mandando assinatura errada",
// que é o diagnóstico errado mais caro deste caminho.
//
// ── Sobre responder rápido ───────────────────────────────────────────────────
//
// A Meta reentrega quando o 200 demora. O processamento aqui é curto (uma
// chamada de banco por evento) e, mais importante, é IDEMPOTENTE: a
// `carbo_wa_eventos` recusa a segunda vez pela chave primária. Preferi
// processar antes de responder e deixar a reentrega ser inofensiva, em vez de
// responder cedo e depender de o processo sobreviver ao fim da requisição.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  interpretar, assinaturaConfere, statusDeTemplate,
} from "../_shared/metaWebhook.ts";
import { buscarEGuardar } from "../_shared/waMidiaCofre.ts";
import { ehEngano } from "../_shared/zeMensagem.ts";

// deno-lint-ignore-file no-explicit-any

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const APP_SECRET   = Deno.env.get("WHATSAPP_APP_SECRET") ?? "";
const VERIFY_TOKEN = Deno.env.get("WHATSAPP_WEBHOOK_VERIFY_TOKEN") ?? "";
const TOKEN        = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const VERSAO       = Deno.env.get("WHATSAPP_API_VERSION") ?? "v25.0";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status, headers: { "Content-Type": "application/json" },
  });
}

const hex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function assinar(corpo: Uint8Array, segredo: string): Promise<string> {
  const chave = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(segredo),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return "sha256=" + hex(await crypto.subtle.sign("HMAC", chave, corpo));
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  // ── Verificação (GET), feita uma vez pela Meta ao salvar a URL ────────────
  if (req.method === "GET") {
    if (!VERIFY_TOKEN) {
      console.error("[portaria] WHATSAPP_WEBHOOK_VERIFY_TOKEN não configurado.");
      return json({ error: "WHATSAPP_WEBHOOK_VERIFY_TOKEN não está configurado." }, 500);
    }
    const modo = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const desafio = url.searchParams.get("hub.challenge") ?? "";
    if (modo === "subscribe" && assinaturaConfere(VERIFY_TOKEN, token ?? "")) {
      // ⚠️ Texto puro, sem aspas. A Meta compara o corpo com o challenge que
      // mandou; devolver JSON ("123") faz a verificação falhar com a mensagem
      // genérica "não foi possível validar a URL de callback".
      return new Response(desafio, {
        status: 200, headers: { "Content-Type": "text/plain" },
      });
    }
    return json({ error: "verificação recusada" }, 403);
  }

  if (req.method !== "POST") return json({ error: "método não suportado" }, 405);

  // FECHA quando o segredo não existe.
  if (!APP_SECRET) {
    console.error("[portaria] WHATSAPP_APP_SECRET não configurado — recusando tudo.");
    return json({ error: "WHATSAPP_APP_SECRET não está configurado." }, 500);
  }

  const cru = new Uint8Array(await req.arrayBuffer());
  const recebida = req.headers.get("X-Hub-Signature-256") ?? "";
  const esperada = await assinar(cru, APP_SECRET);
  if (!assinaturaConfere(esperada, recebida)) {
    console.error("[webhook] assinatura inválida — descartando.");
    return json({ error: "assinatura inválida" }, 401);
  }

  let payload: any = null;
  try {
    payload = JSON.parse(new TextDecoder().decode(cru));
  } catch {
    // Assinatura válida e corpo ilegível é problema nosso de leitura, não da
    // Meta. 200 para ela não reentregar algo que vai falhar de novo.
    console.error("[webhook] corpo não é JSON.");
    return json({ ok: true, nota: "corpo ilegível, descartado" });
  }

  let status = 0, inbound = 0, templates = 0, repetidos = 0;
  // Mídia que o cliente mandou: guardada no NOSSO storage depois de responder.
  const midiasAGuardar: string[] = [];
  // "Não fui eu", respondido à mensagem do Zé (20261329): encerra e não saúda.
  const enganos: { numeroId: string; waId: string; wamid: string }[] = [];
  // Mensagens que podem receber o aviso "fale com o SAC" (20261214).
  const paraRedirecionar: { numeroId: string; waId: string; wamid: string }[] = [];
  const paraAgradecer: { numeroId: string; waId: string; texto: string; csatId: string; nota: number }[] = [];
  const falhas: Array<{ chave: string; motivo: string }> = [];

  for (const entry of payload?.entry ?? []) {
    // A CONTA (WABA) do evento: o modelo pertence a ela, e o mesmo nome
    // (`hello_world`) existe nas duas contas desde 29/11/2026.
    const wabaDoEvento: string | null = entry?.id ? String(entry.id) : null;
    for (const change of entry?.changes ?? []) {
      // ── POR QUAL NÚMERO NOSSO isto chegou ──────────────────────────────
      //
      // ⚠️ O `metadata` fica no nível do `change.value`, NÃO dentro da
      // mensagem — e por isso ele nunca foi gravado: medido em 02/10/2026,
      // `payload -> 'metadata'` é NULO nas 456 linhas da tabela, e as chaves
      // que estão lá são as da mensagem (`type`, `text`, `id`, `from`).
      //
      // ⚠️ Desde que o WABA tem TRÊS números (serviço, Clube/recompra e
      // carrinho), isto deixou de ser informação e virou IDENTIDADE: a janela
      // de 24 h da Meta é por PAR (nosso número ↔ cliente). Sem ele, o cliente
      // que responde à OFERTA abriria no nosso banco a janela do número de
      // SERVIÇO, e a tela ofereceria texto livre que a Meta recusa com 131047
      // — depois de a pessoa ter escrito a resposta inteira.
      //
      // ⚠️ A reserva é o número de SERVIÇO porque era o único que existia até
      // 02/10/2026, e é com ele que as 456 linhas foram remarcadas. Deixar
      // `null` faria a linha cair fora da PK composta e sumir da tela — e
      // ausência disfarçada de resposta é a doença conhecida deste repo.
      const numeroId: string =
        change?.value?.metadata?.phone_number_id ?? "1255756280958635";

      for (const acao of interpretar(change)) {
        // ── A trava da reentrega ────────────────────────────────────────────
        // Grava a chave PRIMEIRO. Se já existe, este evento já foi tratado e
        // não se faz nada — nem se olha o que ele dizia.
        const { error: erroChave } = await supabase
          .from("carbo_wa_eventos").insert({ chave: acao.chave });
        if (erroChave) {
          // ⚠️ SÓ 23505 (chave duplicada) significa "já tratei". Tratar
          // qualquer erro como repetição faria uma queda de conexão descartar
          // eventos em silêncio, e o painel diria "entregue" para mensagens
          // cujo status nunca chegou.
          if (erroChave.code === "23505") { repetidos++; continue; }
          console.error("[webhook] não consegui registrar a chave", acao.chave, erroChave);
          falhas.push({ chave: acao.chave, motivo: `chave: ${erroChave.message}` });
          continue;
        }

        try {
          // ⚠️ TODA escrita daqui tem o erro conferido.
          //
          // O supabase-js NÃO lança: ele devolve `{ error }`. Um `await` sem
          // conferir o retorno engole a falha inteira — e como a chave do
          // evento já foi gravada, o evento fica marcado como tratado sem ter
          // sido, sem uma linha de log em lugar nenhum.
          //
          // No caminho do inbound isso seria a janela de 24 h nunca abrir: o
          // cliente responde, o registro diz que foi processado, e o
          // atendimento leva 131047 ao responder em texto livre sem nada
          // explicando por quê.
          if (acao.tipo === "status") {
            // A regra do "só anda para a frente" mora no BANCO, não aqui: ela
            // precisa valer para qualquer caminho que venha a escrever status,
            // e uma regra de ordenação no front é uma regra que o próximo
            // caminho esquece de copiar.
            const { error: e1 } = await supabase.rpc("carbo_msg_status_meta", {
              p_wamid: acao.wamid, p_status: acao.status, p_quando: acao.quando,
              p_erro_codigo: acao.codigo, p_erro_detalhe: acao.detalhe,
            });
            if (e1) throw new Error(`status: ${e1.message}`);
            status++;
          } else if (acao.tipo === "inbound") {
            // ⚠️ O alvo do conflito é o PAR, não a pessoa. `carbo_wa_contatos`
            // é onde mora `last_inbound_at`, ou seja, a janela de 24 h — e ela
            // é por par. Com `onConflict: "wa_id"`, a mesma pessoa escrevendo
            // para o Clube sobrescreveria a janela do número de serviço.
            const { error: e2 } = await supabase.from("carbo_wa_contatos").upsert({
              numero_id: numeroId,
              wa_id: acao.waId, nome: acao.nome, last_inbound_at: acao.quando,
            }, { onConflict: "numero_id,wa_id" });
            if (e2) throw new Error(`contato ${acao.waId}: ${e2.message}`);

            // ⚠️ (01/12/2026) A NOTA da pesquisa de satisfação (`csat:<id>:<nota>`,
            // 20261228) vai à pesquisa e NÃO vira mensagem da conversa: senão o
            // toque reabriria a conversa resolvida e contaria como "pede
            // resposta". O agradecimento (com a nota) é o que aparece nela.
            // Pesquisa que o banco não aceita (vencida, sem a função): segue
            // como mensagem comum — nunca some.
            const csat = respostaDoCsat(acao.payload);
            if (csat) {
              const { data: rc, error: eCs } = await supabase.rpc("carbo_atend_csat_responder", {
                p_id: csat.id, p_nota: csat.nota, p_numero_id: numeroId, p_wa_id: acao.waId,
                p_wamid: acao.wamid, p_quando: acao.quando,
              });
              const r = rc as { ok?: boolean; agradecimento?: string | null } | null;
              if (!eCs && r?.ok) {
                inbound++;
                if (r.agradecimento) paraAgradecer.push({ numeroId, waId: acao.waId, texto: r.agradecimento, csatId: csat.id, nota: csat.nota });
                continue;
              }
              if (eCs && eCs.code !== "PGRST202") console.error("[webhook] csat", eCs.message);
            }

            // ⚠️ A CONVERSA. Número da Cloud API não aparece na Caixa de
            // Entrada do Business Suite, e a Cloud API não tem endpoint de
            // histórico: o que não for gravado aqui existe só no celular do
            // cliente. Três dos seis templates pedem resposta em texto.
            //
            // Grava DEPOIS do contato porque a janela de 24 h é a parte
            // urgente: se esta escrita falhar, o atendimento ainda sabe que
            // pode responder, e a falha aparece no corpo da resposta.
            const { error: e2b } = await supabase.from("carbo_wa_mensagens").upsert({
              wamid: acao.wamid, wa_id: acao.waId, numero_id: numeroId,
              direcao: "entrada",
              tipo: acao.formato, texto: acao.texto,
              midia_id: acao.midiaId, midia_mime: acao.midiaMime,
              responde_a: acao.respondeA, ocorrido_em: acao.quando,
              payload: acao.payload,
            }, { onConflict: "wamid" });
            if (e2b) throw new Error(`mensagem ${acao.wamid}: ${e2b.message}`);
            inbound++;
            if (acao.midiaId) midiasAGuardar.push(acao.midiaId);
            if (ehEngano(acao.formato, acao.texto)) enganos.push({ numeroId, waId: acao.waId, wamid: acao.wamid });
            else if (acao.formato !== "reaction") paraRedirecionar.push({ numeroId, waId: acao.waId, wamid: acao.wamid });
          } else if (acao.tipo === "template") {
            const novo = statusDeTemplate(acao.evento);
            // Evento desconhecido não vira status inventado: o CHECK recusaria
            // e a rodada falharia por causa de um nome novo da Meta.
            if (novo) {
              // ⚠️ Pela CONTA do evento (20261207): atualizar só pelo nome
              // mudaria o modelo homônimo da outra conta. Sem a função (front
              // antes do SQL) ou sem a conta no evento, o caminho antigo.
              let feito = false;
              if (wabaDoEvento) {
                const { error: eR } = await supabase.rpc("carbo_wa_modelo_status", {
                  p_waba: wabaDoEvento, p_nome: acao.nome, p_status: novo, p_motivo: acao.motivo,
                });
                if (!eR) feito = true;
                else if (eR.code !== "PGRST202" && eR.code !== "42883") throw new Error(`template ${acao.nome}: ${eR.message}`);
              }
              if (!feito) {
                const { error: e3 } = await supabase.from("carbo_msg_templates").update({
                  meta_status: novo, meta_status_em: new Date().toISOString(),
                  meta_motivo_recusa: acao.motivo,
                }).eq("meta_template_nome", acao.nome);
                if (e3) throw new Error(`template ${acao.nome}: ${e3.message}`);
              }
              templates++;
              console.log(`[webhook] template ${acao.nome} → ${novo}`);
            }
          }
        } catch (e) {
          // ⚠️ A chave já foi gravada, então este evento não volta. É o mesmo
          // trade do envio: perder um aviso é melhor que aplicá-lo duas vezes.
          //
          // Por isso a falha NÃO fica só no log: ela volta no corpo da
          // resposta. A Meta ignora o corpo, mas quem estiver testando pelo
          // painel dela — ou pelo `net.http_post` — lê o motivo na hora, em vez
          // de precisar abrir o painel de logs para descobrir que houve falha.
          const motivo = String((e as Error)?.message ?? e).slice(0, 300);
          console.error("[webhook] falha ao aplicar", acao.chave, motivo);
          falhas.push({ chave: acao.chave, motivo });
        }
      }
    }
  }

  const resumo = {
    ok: falhas.length === 0,
    status, inbound, templates, repetidos,
    ...(falhas.length ? { falhas } : {}),
  };
  if (status || inbound || templates) console.log("[webhook]", JSON.stringify(resumo));

  // ⚠️ (23/11/2026) A mídia do cliente vai para o cofre (`wa-midia`) DEPOIS de
  // responder: a Meta espera um 200 rápido, e baixar um vídeo antes dele faria
  // o aviso ser reentregue. Falhar aqui não muda nada no que já foi gravado —
  // o `whatsapp-midia-baixar` guarda na primeira abertura, como reserva.
  if (midiasAGuardar.length && TOKEN) {
    const guardar = Promise.all(midiasAGuardar.map((id) => buscarEGuardar(supabase, id, TOKEN, VERSAO)));
    const rt = (globalThis as any).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(guardar); else await guardar;
  }
  // O banco confere se a resposta é mesmo a uma mensagem do Zé. Se não for (ou se
  // a função ainda não existe), a mensagem fica como qualquer outra.
  for (const it of enganos) {
    const { data, error } = await supabase.rpc("carbo_assistente_engano", {
      p_numero_id: it.numeroId, p_wa_id: it.waId, p_wamid: it.wamid,
    });
    if (error && error.code !== "PGRST202") console.error("[ze] engano", error.message);
    if (data !== true) paraRedirecionar.push(it);
  }
  // ⚠️ (30/11/2026) O número dos DISPAROS manda o cliente para o SAC. Quem
  // decide é o banco (`carbo_wa_redirecionar_decidir`: ligado, 1x/24 h, não
  // responde a oferta, não interrompe alguém do time) — aqui só se envia.
  // Depois de responder à Meta, como a mídia: falhar aqui não mexe no que foi
  // gravado, e o registro do envio diz o erro.
  if (paraRedirecionar.length && TOKEN) {
    const rt = (globalThis as any).EdgeRuntime;
    const tarefa = redirecionar(paraRedirecionar);
    if (rt?.waitUntil) rt.waitUntil(tarefa); else await tarefa;
  }
  // ⚠️ (05/12/2026) A saudação do SAC: mesma lista, outra decisão
  // (`carbo_wa_saudacao_decidir`: ligada, 1x/24 h, só o que pede resposta, não
  // interrompe alguém do time). Só se envia aqui.
  if (paraRedirecionar.length && TOKEN) {
    const rt = (globalThis as any).EdgeRuntime;
    const tarefa = saudar(paraRedirecionar);
    if (rt?.waitUntil) rt.waitUntil(tarefa); else await tarefa;
  }
  if (paraAgradecer.length && TOKEN) {
    const rt = (globalThis as any).EdgeRuntime;
    const tarefa = agradecer(paraAgradecer);
    if (rt?.waitUntil) rt.waitUntil(tarefa); else await tarefa;
  }
  return json(resumo);
});

/** A nota tocada na lista da pesquisa (`csat:<uuid>:<1-5>`), ou nulo. */
// deno-lint-ignore no-explicit-any
export function respostaDoCsat(msg: any): { id: string; nota: number } | null {
  const id = String(msg?.interactive?.list_reply?.id ?? msg?.interactive?.button_reply?.id ?? "");
  const m = id.match(/^csat:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([1-5])$/);
  return m ? { id: m[1], nota: Number(m[2]) } : null;
}

/** O agradecimento da pesquisa, depois de responder à Meta (a janela acabou de abrir). */
async function agradecer(lista: { numeroId: string; waId: string; texto: string; csatId: string; nota: number }[]) {
  for (const it of lista) {
    try {
      const payload = {
        messaging_product: "whatsapp", recipient_type: "individual",
        to: it.waId, type: "text", text: { preview_url: false, body: it.texto },
      };
      const res = await fetch(`https://graph.facebook.com/${VERSAO}/${it.numeroId}/messages`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const corpo = await res.json().catch(() => ({}));
      const wamid = res.ok ? (corpo?.messages?.[0]?.id ?? null) : null;
      if (!wamid) { console.error("[csat] agradecimento", it.csatId, corpo?.error?.message ?? res.status); continue; }
      const { error } = await supabase.from("carbo_wa_mensagens").upsert({
        wamid, wa_id: it.waId, numero_id: it.numeroId, direcao: "saida", tipo: "text", texto: it.texto,
        ocorrido_em: new Date().toISOString(),
        payload: { ...payload, automatico: "csat_obrigado", csat_id: it.csatId, nota: it.nota },
      }, { onConflict: "wamid" });
      if (error) console.error("[csat] agradeceu mas não gravou", wamid, error.message);
    } catch (e) {
      console.error("[csat] agradecimento", it.csatId, (e as Error)?.message ?? e);
    }
  }
}

async function redirecionar(lista: { numeroId: string; waId: string; wamid: string }[]) {
  for (const it of lista) {
    try {
      const { data, error } = await supabase.rpc("carbo_wa_redirecionar_decidir", {
        p_numero_id: it.numeroId, p_wa_id: it.waId, p_wamid: it.wamid,
      });
      // Sem a função (código antes do SQL) não faz nada.
      if (error) { if (error.code !== "PGRST202") console.error("[redireciona] decidir", error.message); continue; }
      const texto = (data as { texto?: string } | null)?.texto;
      if (!texto) continue;
      const payload = {
        messaging_product: "whatsapp", recipient_type: "individual",
        to: it.waId, type: "text", text: { preview_url: false, body: texto },
      };
      const res = await fetch(`https://graph.facebook.com/${VERSAO}/${it.numeroId}/messages`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const corpo = await res.json().catch(() => ({}));
      const wamid = res.ok ? (corpo?.messages?.[0]?.id ?? null) : null;
      if (wamid) {
        // Aparece na conversa como mensagem nossa, sem autor (não é de gente).
        const { error: eG } = await supabase.from("carbo_wa_mensagens").upsert({
          wamid, wa_id: it.waId, numero_id: it.numeroId, direcao: "saida", tipo: "text", texto,
          ocorrido_em: new Date().toISOString(),
          payload: { ...payload, automatico: "redireciona_sac", gatilho: it.wamid },
        }, { onConflict: "wamid" });
        if (eG) console.error("[redireciona] enviou mas não gravou", wamid, eG.message);
      }
      const erro = wamid ? null : String(corpo?.error?.message ?? `HTTP ${res.status}`).slice(0, 500);
      const { error: eC } = await supabase.rpc("carbo_wa_redirecionar_concluir", {
        p_wamid_gatilho: it.wamid, p_wamid_resposta: wamid, p_erro: erro,
      });
      if (eC) console.error("[redireciona] concluir", eC.message);
    } catch (e) {
      console.error("[redireciona]", it.wamid, (e as Error)?.message ?? e);
    }
  }
}

/**
 * A saudação de quem chega no SAC (20261259). ⚠️ Gravada como AVISO
 * AUTOMÁTICO (`tipo: "template"`, sem autor): é a marca que as Conversas, o
 * resumo e o Painel já leem como "não é gente". Como texto comum ela contaria
 * como resposta e tiraria o cliente de "Não respondidas".
 */
async function saudar(lista: { numeroId: string; waId: string; wamid: string }[]) {
  for (const it of lista) {
    try {
      const { data, error } = await supabase.rpc("carbo_wa_saudacao_decidir", {
        p_numero_id: it.numeroId, p_wa_id: it.waId, p_wamid: it.wamid,
      });
      // Sem a função (código antes do SQL) não faz nada.
      if (error) { if (error.code !== "PGRST202") console.error("[saudacao] decidir", error.message); continue; }
      const texto = (data as { texto?: string } | null)?.texto;
      if (!texto) continue;
      const payload = {
        messaging_product: "whatsapp", recipient_type: "individual",
        to: it.waId, type: "text", text: { preview_url: false, body: texto },
      };
      const res = await fetch(`https://graph.facebook.com/${VERSAO}/${it.numeroId}/messages`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const corpo = await res.json().catch(() => ({}));
      const wamid = res.ok ? (corpo?.messages?.[0]?.id ?? null) : null;
      if (wamid) {
        const { error: eG } = await supabase.from("carbo_wa_mensagens").upsert({
          wamid, wa_id: it.waId, numero_id: it.numeroId, direcao: "saida", tipo: "template", texto,
          ocorrido_em: new Date().toISOString(),
          payload: { ...payload, automatico: "saudacao", gatilho: it.wamid },
        }, { onConflict: "wamid" });
        if (eG) console.error("[saudacao] enviou mas não gravou", wamid, eG.message);
      }
      const erro = wamid ? null : String(corpo?.error?.message ?? `HTTP ${res.status}`).slice(0, 500);
      const { error: eC } = await supabase.rpc("carbo_wa_saudacao_concluir", {
        p_wamid_gatilho: it.wamid, p_wamid_resposta: wamid, p_erro: erro,
      });
      if (eC) console.error("[saudacao] concluir", eC.message);
    } catch (e) {
      console.error("[saudacao]", it.wamid, (e as Error)?.message ?? e);
    }
  }
}
