// ─────────────────────────────────────────────────────────────────────────────
// whatsapp-midia — foto, documento e áudio no atendimento
//
// Dois passos, e é a Meta que os separa:
//
//   1. POST /{PHONE_ID}/media      o arquivo sobe e vira um `media_id`
//   2. POST /{PHONE_ID}/messages   a mensagem é enviada com esse id
//
// ⚠️ Não dá para pular o passo 1 mandando uma URL. Existe a forma com `link`,
// mas ela exige que o arquivo esteja num endereço público — o que significaria
// publicar a foto que o atendimento acabou de tirar num lugar sem
// autenticação. O upload é mais trabalho e não expõe nada.
//
// ── Quem pode chamar ────────────────────────────────────────────────────────
//
// Gente logada, do time interno — igual ao `whatsapp-responder`, e pela mesma
// razão: escrever pelo número da CarboZé não pode depender de um segredo que
// anda na URL. Sobe SEM `--no-verify-jwt`.
//
// ── ⚠️ A janela vale aqui também ────────────────────────────────────────────
//
// Mídia é mensagem de texto livre para efeito da Meta: fora da janela de 24 h
// ela recusa com 131047, exatamente como recusaria um texto.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { detalheDoErro } from "../_shared/metaTemplate.ts";
import { conferirMidia, corpoDaMidia, mimeBase } from "../_shared/metaMidia.ts";
import { webmParaOgg } from "../_shared/webmParaOgg.ts";
import { guardarNoCofre } from "../_shared/waMidiaCofre.ts";

import { ehTimeInterno } from "../_shared/interfacesInternas.ts";
import { alvoDaConversa, comCitacao } from "../_shared/waCitacao.ts";
import { cors } from "../_shared/cors.ts";
import { detalheDoEnvio } from "../_shared/waModelos.ts";
// deno-lint-ignore-file no-explicit-any



const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const TOKEN    = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
// ⚠️ O número NÃO é mais constante: desde 02/10/2026 o WABA tem TRÊS. Este
// valor fica como RESERVA — o número de SERVIÇO, que era o único que existia —
// e quem manda é quem CHAMA, porque a tela sabe em qual caixa a pessoa está.
// Reserva FECHANDO (recusar sem número) pararia a resposta a cliente por causa
// de um campo novo do front; reserva ABRINDO manda pelo número de serviço, que
// é o comportamento de ontem.
const PHONE_ID_SERVICO = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "1255756280958635";
const VERSAO   = Deno.env.get("WHATSAPP_API_VERSION") ?? "v25.0";


Deno.serve(async (req: Request) => {
  const h = { "Content-Type": "application/json", ...cors(req) };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const json = (b: unknown, s = 200) =>
    new Response(JSON.stringify(b, null, 2), { status: s, headers: h });

  if (req.method !== "POST") return json({ error: "método não suportado" }, 405);

  // ── 1. Quem está falando ────────────────────────────────────────────────
  const auth = req.headers.get("authorization") ?? "";
  if (!auth) return json({ error: "sessão ausente" }, 401);
  const { data: { user }, error: erroUser } =
    await supabase.auth.getUser(auth.replace("Bearer ", ""));
  if (erroUser || !user) return json({ error: "sessão inválida" }, 401);

  const { data: perfil } = await supabase
    .from("profiles").select("allowed_interfaces, full_name").eq("id", user.id).maybeSingle();
  // ⚠️ Pergunta ao BANCO (`carbo_interface_e_interna`), que e a fonte unica desde
  // a 20260927. Antes esta lista estava copiada AQUI, e ela nao aprendeu o
  // `carbo_atendimento` quando o app novo nasceu — quem so tivesse Atendimento
  // veria o campo na tela e levaria 403 no clique.
  const interno = await ehTimeInterno(supabase, perfil?.allowed_interfaces ?? []);
  if (!interno) return json({ error: "sem acesso ao atendimento" }, 403);

  if (!TOKEN) return json({ error: "WHATSAPP_ACCESS_TOKEN não está configurado." }, 500);

  // ── 2. O arquivo ────────────────────────────────────────────────────────
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "envie o arquivo como multipart/form-data" }, 400);
  }

  const arquivo = form.get("arquivo");
  const waId = String(form.get("wa_id") ?? "").replace(/\D/g, "");
  // ⚠️ O upload do arquivo e o envio da mensagem vão para o MESMO número: um
  // `media_id` é do número que o subiu, e cruzá-los devolve erro genérico.
  const numeroId: string = String(form.get("numero_id") ?? "") || PHONE_ID_SERVICO;
  const legenda = String(form.get("legenda") ?? "").trim();

  if (!waId) return json({ error: "wa_id ausente" }, 400);
  if (!(arquivo instanceof File)) return json({ error: "arquivo ausente" }, 400);

  // Responder CITANDO (26/11/2026): a foto/áudio sai com a mensagem citada em
  // cima, no celular do cliente. Tem de ser desta conversa (ver waCitacao.ts).
  const respondeA = String(form.get("responde_a") ?? "").trim();
  if (respondeA) {
    const alvo = await alvoDaConversa(supabase, numeroId, waId, respondeA);
    if (!alvo.ok) return json({ error: "mensagem_fora_da_conversa", detalhe: alvo.erro }, 400);
  }

  // ⚠️ Recusa AQUI, com frase, em vez de deixar a Meta recusar com código. O
  // webm do Chrome é o caso mais provável e tem explicação própria.
  const veredito = conferirMidia(arquivo.type, arquivo.size, arquivo.name);
  if (!veredito.ok) return json({ error: veredito.erro }, 400);

  // ── 3. A janela ─────────────────────────────────────────────────────────
  // ⚠️ Do PAR, nunca só do `wa_id` — ver o mesmo trecho no `whatsapp-responder`.
  // Sem o número, quem falou com dois números nossos tinha duas linhas, o
  // `maybeSingle()` errava calado e a foto era recusada como "nunca escreveu".
  const { data: contato, error: erroContato } = await supabase
    .from("carbo_wa_contatos").select("last_inbound_at")
    .eq("numero_id", numeroId).eq("wa_id", waId).maybeSingle();
  if (erroContato) {
    return json({ error: "Não consegui conferir a janela de 24 h.", detalhe: erroContato.message }, 500);
  }
  const ultima = contato?.last_inbound_at ? new Date(contato.last_inbound_at).getTime() : 0;
  const fecha = ultima + 24 * 60 * 60 * 1000;
  if (!ultima || Date.now() >= fecha) {
    return json({
      error: "janela_fechada",
      detalhe: ultima
        ? `A janela de 24h fechou em ${new Date(fecha).toISOString()}. Só template aprovado alcança este cliente agora, e template não carrega arquivo sem header aprovado.`
        : "Este cliente nunca escreveu para o número.",
    }, 409);
  }

  // ── 4. Troca a embalagem, quando é preciso ──────────────────────────────
  //
  // ⚠️ O Chrome não grava ogg. Grava webm/opus (mesmo codec, outro contêiner) ou
  // mp4 — e o mp4 dele a Meta recusa com 131053: "uploaded with mimetype as
  // audio/mp4, however on processing it is of type application/octet-stream".
  // Medido em produção, duas vezes, com o balão parecendo enviado nas duas.
  //
  // O remux tira os pacotes Opus do webm e os põe num Ogg, byte a byte iguais.
  // Não é conversão: não há ffmpeg aqui, e não há perda.
  let corpoArquivo: Blob = arquivo;
  let nomeUpload = arquivo.name || "arquivo";

  if (veredito.remuxar) {
    const bruto = new Uint8Array(await arquivo.arrayBuffer());
    const r = webmParaOgg(bruto);
    if (!r.ok || !r.ogg) {
      return json({ error: "falha_no_audio", detalhe: r.erro ?? "não consegui reempacotar o áudio." }, 400);
    }
    // Duração zero seria arquivo montado sem áudio dentro — o defeito que passa
    // por sucesso. Melhor recusar aqui que mandar silêncio ao cliente.
    if (!r.duracao || r.duracao < 0.1) {
      return json({ error: "falha_no_audio",
                    detalhe: "a gravação saiu vazia — tente segurar o botão um instante a mais." }, 400);
    }
    corpoArquivo = new Blob([r.ogg], { type: "audio/ogg" });
    nomeUpload = (arquivo.name || "audio").replace(/\.[^.]+$/, "") + ".ogg";
    console.log("[midia] remux webm→ogg", { pacotes: r.pacotes, duracao: r.duracao,
                                            de: arquivo.size, para: r.ogg.length });
  }
  // ⚠️ O tipo DECLARADO do pedaço tem de ser o mesmo do `type` (23/11/2026):
  // foto que chega como `image/jpg` ou sem tipo seguia com o tipo errado dentro
  // do multipart, e a Meta a recusava mesmo aceita aqui.
  else if (mimeBase(arquivo.type) !== veredito.mime) {
    corpoArquivo = new Blob([await arquivo.arrayBuffer()], { type: veredito.mime });
  }

  // ── 5. Sobe o arquivo ───────────────────────────────────────────────────
  const upload = new FormData();
  upload.append("messaging_product", "whatsapp");
  upload.append("type", veredito.mime!);
  upload.append("file", corpoArquivo, nomeUpload);

  let mediaId: string | null = null;
  try {
    const res = await fetch(`https://graph.facebook.com/${VERSAO}/${numeroId}/media`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${TOKEN}` },
      body: upload,
    });
    const corpo = await res.json().catch(() => ({}));
    if (!res.ok || !corpo?.id) {
      return json({
        error: "falha_no_upload",
        // O detalhe da Meta é o que diz se foi tipo, tamanho ou token — e é
        // ele que vai responder a pergunta do áudio em webm.
        detalhe: detalheDoEnvio(detalheDoErro(corpo) || `HTTP ${res.status}`, corpo),
        codigo: corpo?.error?.code ?? null,
        enviei_como: veredito.mime,
      }, 502);
    }
    mediaId = String(corpo.id);
  } catch (e) {
    return json({ error: "falha_no_upload", detalhe: String((e as Error)?.message ?? e) }, 502);
  }

  // ⚠️ (23/11/2026) O arquivo que MANDAMOS fica no nosso cofre (`wa-midia`):
  // é o mesmo que acabou de subir, então guardar custa um upload e nunca mais
  // depende da Meta para aparecer na conversa. Era o "aviso amarelo" nos
  // áudios do atendimento. Falhar aqui não impede o envio.
  await guardarNoCofre(supabase, mediaId, corpoArquivo, veredito.mime!);

  // ── 6. Manda ────────────────────────────────────────────────────────────
  const payload = comCitacao(corpoDaMidia(waId, veredito.tipo!, mediaId, legenda, nomeUpload), respondeA);

  let resposta: any = null, status = 0;
  try {
    const res = await fetch(`https://graph.facebook.com/${VERSAO}/${numeroId}/messages`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    resposta = await res.json().catch(() => ({}));
    status = res.status;
  } catch (e) {
    return json({ error: "falha_no_envio", detalhe: String((e as Error)?.message ?? e) }, 502);
  }

  const ok = status >= 200 && status < 300;
  const wamid = resposta?.messages?.[0]?.id ?? null;

  if (ok && wamid) {
    // ⚠️ Só grava o que SAIU, e guarda o `media_id` — o arquivo em si fica na
    // Meta e o link dela expira. Guardar o id é o que permite buscá-lo depois;
    // baixar e armazenar é outra decisão (storage, custo, LGPD).
    const { error: erroGrava } = await supabase.from("carbo_wa_mensagens").upsert({
      wamid, wa_id: waId, numero_id: numeroId, direcao: "saida", tipo: veredito.tipo,
      // ⚠️ Áudio sem legenda grava NULO, não o nome do arquivo. O nome é nosso
      // (`audio-1787495498124.ogg`) e apareceria na conversa como se alguém o
      // tivesse escrito. Documento é o contrário: ali o nome é o conteúdo.
      // ⚠️ Só DOCUMENTO guarda o nome como texto da mensagem: ali o nome é o
      // conteúdo ("NF-000515.pdf"). Em foto e áudio o nome é nosso
      // (`print-1787…png`) e apareceria na conversa como se alguém o tivesse
      // escrito — ruído embaixo da própria imagem.
      texto: legenda || (veredito.tipo === "document" ? nomeUpload : null) || null,
      midia_id: mediaId, midia_mime: veredito.mime,
      responde_a: respondeA || null,
      ocorrido_em: new Date().toISOString(),
      // ⚠️ AUTORIA EM COLUNA, não só no payload. O `payload.por` continua
      // (histórico já gravado depende dele), mas quem a tela lê é a coluna:
      // dado dentro de JSONB não aparece em lugar nenhum e não dá para filtrar.
      // O id é a chave estável; o nome vai CONGELADO, porque nome muda e perfil
      // é excluído — sem ele o histórico antigo viraria "—".
      enviado_por: user.id,
      enviado_por_nome: perfil?.full_name ?? user.email ?? null,
      payload: { por: perfil?.full_name ?? user.email ?? user.id, ...payload },
    }, { onConflict: "wamid" });
    if (erroGrava) console.error("[midia] enviou mas não gravou", wamid, erroGrava);
    // ⚠️ (23/11/2026) Quem responde conversa SEM dono vira o responsável —
    // duas atendentes na mesma fila não respondem o mesmo cliente. Só preenche
    // o vazio (20261186); falhar aqui não desfaz o envio.
    {
      const { error: erroDono } = await supabase.rpc("carbo_wa_assumir_ao_responder", {
        p_numero_id: numeroId, p_wa_id: waId, p_pessoa: user.id,
        p_nome: perfil?.full_name ?? user.email ?? null,
      });
      if (erroDono) console.error("[atendimento] assumir ao responder", erroDono.message);
    }
    return json({ ok: true, wamid, media_id: mediaId, tipo: veredito.tipo,
                  gravado: !erroGrava });
  }

  return json({
    error: "falha_no_envio",
    codigo: resposta?.error?.code ?? null,
    detalhe: detalheDoEnvio(detalheDoErro(resposta) || `HTTP ${status}`, resposta),
  }, 502);
});
