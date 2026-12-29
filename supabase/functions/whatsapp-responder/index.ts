// ─────────────────────────────────────────────────────────────────────────────
// whatsapp-responder — o atendimento responde o cliente, em texto livre
//
// A outra metade da conversa. O `whatsapp-meta` manda TEMPLATE, sozinho, por
// cron; esta função manda TEXTO LIVRE, por um clique de gente.
//
// ── ⚠️ Por que ela não pode existir sem a janela de 24 h ────────────────────
//
// Texto livre só é aceito enquanto a janela estiver aberta — ela abre quando o
// CLIENTE escreve e dura 24 h. Fora dela a Meta recusa com 131047, e nenhum
// dos seis templates da esteira serve para responder dúvida: eles avisam sobre
// o pedido, não conversam.
//
// Então a janela é conferida ANTES de chamar a Meta, e a recusa é explícita
// (409 com a hora em que fechou). Um 500 genérico faria a pessoa reescrever a
// mensagem várias vezes achando que é falha do sistema — quando o que houve é
// que não há mais como falar com aquele cliente por aqui.
//
// ── Quem pode chamar ────────────────────────────────────────────────────────
//
// Gente logada, do TIME INTERNO. Não é `CRON_SECRET`: máquina nenhuma responde
// cliente. E não basta estar autenticado — o portal de lojas e o de licenciados
// usam a mesma tabela `profiles`, e sem a checagem de interface um lojista
// logado poderia escrever pelo número da CarboZé.
//
// Por isso ela sobe SEM `--no-verify-jwt`, como a `evolution-instancia`.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { detalheDoErro, ehTransitorio, montarPayload, chaveDoFone, type VarTemplate } from "../_shared/metaTemplate.ts";

import { ehTimeInterno } from "../_shared/interfacesInternas.ts";
import { alvoDaConversa, comCitacao, corpoDaReacao, emojiValido } from "../_shared/waCitacao.ts";
import { cors } from "../_shared/cors.ts";
import { modeloCabe, detalheDoEnvio } from "../_shared/waModelos.ts";
import { variantesDoWaId, waIdDoEnvio } from "../_shared/waDestino.ts";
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
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b, null, 2), { status: s, headers: h });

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
  if (!interno) {
    // 403 e não 401: a sessão é válida, o acesso é que não existe. Um 401 aqui
    // faria a tela mandar a pessoa fazer login de novo, para o mesmo resultado.
    return json({ error: "sem acesso ao atendimento" }, 403);
  }

  if (!TOKEN) return json({ error: "WHATSAPP_ACCESS_TOKEN não está configurado." }, 500);

  const corpo = await req.json().catch(() => ({}));
  // De qual NÚMERO NOSSO esta resposta sai. A tela manda; a reserva é serviço.
  const numeroId: string = String((corpo as any)?.numero_id || "") || PHONE_ID_SERVICO;
  const waId = String(corpo?.wa_id ?? "").replace(/\D/g, "");
  const texto = String(corpo?.texto ?? "").trim();
  if (!waId) return json({ error: "wa_id ausente" }, 400);

  // ── MENSAGEM-MODELO (23/11/2026) ────────────────────────────────────────
  // Com a janela fechada só template aprovado alcança o cliente. `modelo` é o
  // código de `carbo_wa_modelos_atendimento` (ex.: `retomada`); o resto do
  // caminho — autoria, gravação na conversa — é o mesmo do texto livre.
  const modelo = String((corpo as any)?.modelo ?? "").trim();
  if (modelo) {
    const { data: m, error: erroM } = await supabase.from("carbo_wa_modelos_atendimento")
      // `*`: a coluna `numeros` (20261257) pode ainda não existir quando a
      // função sobe antes do SQL — lista explícita quebraria o botão.
      .select("*")
      .eq("codigo", modelo).eq("ativo", true).maybeSingle();
    if (erroM) return json({ error: "Não consegui ler o modelo.", detalhe: erroM.message }, 500);
    if (!m) return json({ error: "modelo_inexistente", detalhe: `Modelo "${modelo}" não existe ou está desligado.` }, 400);

    // ⚠️ Em que número o modelo vale (20261257): o "Aqui é do CarboZé" só no
    // CarboZé; nos outros, o neutro. Nulo = todos. A tela filtra pela MESMA coluna.
    const numerosDoModelo = Array.isArray(m.numeros) ? (m.numeros as string[]) : null;
    if (numerosDoModelo && !numerosDoModelo.includes(numeroId)) {
      return json({ error: "modelo_de_outro_numero",
                    detalhe: `O modelo "${m.rotulo}" (${m.meta_template_nome}) não é deste número.` }, 409);
    }

    // ⚠️ Modelo pertence à CONTA (WABA) do número (20261207): o "retomar" da
    // CarboZé não sai pelo Grupo Carbo, que é de outra conta. Recusar aqui diz
    // por quê; deixar a Meta recusar devolveria "template não encontrado".
    const fora = await modeloCabe(supabase, numeroId, m.meta_template_nome);
    if (fora) return json({ error: "modelo_de_outra_conta", detalhe: `Este modelo não sai por este número: ${fora}.` }, 409);

    // ⚠️ Comercial (MARKETING na Meta) respeita "Não contatar". A chave é a
    // MESMA do `whatsapp-meta` (DDD + 8 últimos dígitos).
    if (m.comercial) {
      const chave = chaveDoFone(waId);
      const { data: bloqueio } = chave
        ? await supabase.from("carbo_wa_nao_contatar").select("chave")
            .eq("chave", chave).is("removido_em", null).maybeSingle()
        : { data: null };
      if (bloqueio) {
        return json({ error: "nao_contatar",
                      detalhe: "Este cliente está em \"Não contatar\" — desmarque no painel ao lado para enviar." }, 409);
      }
    }

    // ⚠️ UMA vez por dia por conversa: dois cliques (ou duas pessoas) não podem
    // mandar o mesmo modelo duas vezes — é o que denuncia o número como spam.
    const desde = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recente } = await supabase.from("carbo_wa_mensagens")
      // ⚠️ As duas formas do número (com e sem o nono dígito): quem é chamado
      // a partir do PEDIDO vai com o telefone do pedido, e a Meta pode gravar
      // a conversa na outra forma.
      .select("ocorrido_em").eq("numero_id", numeroId).in("wa_id", variantesDoWaId(waId))
      .eq("direcao", "saida").eq("tipo", "template")
      .eq("payload->template->>name", m.meta_template_nome)
      .gte("ocorrido_em", desde).limit(1);
    if (recente?.length) {
      return json({ error: "ja_enviado",
                    detalhe: "Este modelo já foi enviado a este cliente nas últimas 24 h. Aguarde a resposta dele." }, 409);
    }

    // O primeiro nome vem da tela (é o que ela mostra); sem ele, a reserva.
    const nomeTela = String((corpo as any)?.nome ?? "").trim().split(/\s+/)[0] ?? "";
    const primeiro = nomeTela ? nomeTela[0].toUpperCase() + nomeTela.slice(1).toLowerCase() : "";
    const montado = montarPayload(waId, m.meta_template_nome, m.meta_idioma,
                                  (m.meta_variaveis ?? []) as VarTemplate[], { primeiro_nome: primeiro });
    if (!montado.body) {
      return json({ error: "modelo_incompleto", detalhe: `Falta: ${montado.faltando.join(", ")}` }, 400);
    }

    const r = await fetch(`https://graph.facebook.com/${VERSAO}/${numeroId}/messages`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(montado.body),
    });
    const resp = await r.json().catch(() => ({}));
    const wamidM = resp?.messages?.[0]?.id ?? null;
    if (!r.ok || !wamidM) {
      return json({ error: "falha_no_envio", codigo: resp?.error?.code ?? null,
                    detalhe: detalheDoEnvio(detalheDoErro(resp) || `HTTP ${r.status}`, resp) }, 502);
    }
    // ⚠️ A conversa é gravada no `wa_id` que a META devolveu: é nele que a
    // resposta do cliente chega. Para quem já conversou é o mesmo que foi
    // mandado; para quem é chamado pelo telefone do pedido pode ser a outra
    // forma do número (sem o nono dígito), e gravar a mandada partiria a
    // conversa em duas.
    const waGravar = waIdDoEnvio(resp, waId);
    // O balão mostra o ESPELHO com as variáveis preenchidas.
    const textoBalao = String(m.texto).replace(/\{\{\s*(\w+)\s*\}\}/g,
      (_x: string, k: string) => montado.valores[k] ?? "");
    const { error: erroGravaM } = await supabase.from("carbo_wa_mensagens").upsert({
      wamid: wamidM, wa_id: waGravar, numero_id: numeroId, direcao: "saida", tipo: "template",
      texto: textoBalao, ocorrido_em: new Date().toISOString(),
      enviado_por: user.id, enviado_por_nome: perfil?.full_name ?? user.email ?? null,
      payload: { por: perfil?.full_name ?? user.email ?? user.id, modelo: m.codigo, ...montado.body },
    }, { onConflict: "wamid" });
    if (erroGravaM) console.error("[responder] modelo enviado mas não gravado", wamidM, erroGravaM);
    // ⚠️ (23/11/2026) Quem responde conversa SEM dono vira o responsável —
    // duas atendentes na mesma fila não respondem o mesmo cliente. Só preenche
    // o vazio (20261186); falhar aqui não desfaz o envio.
    {
      const { error: erroDono } = await supabase.rpc("carbo_wa_assumir_ao_responder", {
        p_numero_id: numeroId, p_wa_id: waGravar, p_pessoa: user.id,
        p_nome: perfil?.full_name ?? user.email ?? null,
      });
      if (erroDono) console.error("[atendimento] assumir ao responder", erroDono.message);
    }
    return json({ ok: true, wamid: wamidM, wa_id: waGravar, gravado: !erroGravaM });
  }

  // ── REAÇÃO (26/11/2026) ─────────────────────────────────────────────────
  // `reacao: { alvo, emoji }` — emoji vazio TIRA a nossa reação. Só a mensagem
  // do CLIENTE recebe reação nossa: reagir ao próprio aviso não diz nada a ele.
  const reacao = (corpo as any)?.reacao ?? null;
  const ehReacao = reacao != null && typeof reacao === "object";
  const alvoReacao = ehReacao ? String(reacao.alvo ?? "").trim() : "";
  const emoji = ehReacao ? String(reacao.emoji ?? "") : "";
  if (ehReacao) {
    if (!alvoReacao) return json({ error: "reação sem a mensagem alvo" }, 400);
    if (!emojiValido(emoji)) return json({ error: "emoji inválido", detalhe: "Reaja com um emoji só." }, 400);
  } else {
    if (!texto) return json({ error: "mensagem vazia" }, 400);
    // A Cloud API aceita 4096 caracteres em texto livre. Cortar aqui, com aviso,
    // é melhor do que a Meta recusar a mensagem inteira depois de escrita.
    if (texto.length > 4096) return json({ error: "mensagem acima de 4096 caracteres" }, 400);
  }

  // A mensagem CITADA (responder citando) — tem de ser desta conversa.
  const respondeA = ehReacao ? "" : String((corpo as any)?.responde_a ?? "").trim();
  const conferir = respondeA || alvoReacao;
  if (conferir) {
    const alvo = await alvoDaConversa(supabase, numeroId, waId, conferir);
    if (!alvo.ok) return json({ error: "mensagem_fora_da_conversa", detalhe: alvo.erro }, 400);
    if (ehReacao && alvo.direcao !== "entrada") {
      return json({ error: "reacao_so_ao_cliente", detalhe: "Só dá para reagir a mensagem do cliente." }, 400);
    }
    if (ehReacao && alvo.tipo === "reaction") {
      return json({ error: "reacao_a_reacao", detalhe: "Não dá para reagir a uma reação." }, 400);
    }
  }

  // ── 2. A janela ─────────────────────────────────────────────────────────
  //
  // ⚠️ A janela é do PAR (nosso número ↔ cliente), e a consulta tem de dizer o
  // número. Filtrando só por `wa_id`, quem já falou com DOIS números nossos tem
  // duas linhas, o `maybeSingle()` devolve erro, e o erro ignorado virava
  // "este cliente nunca escreveu" — com a janela aberta na tela. Medido em
  // 05/10/2026 no Clube: a resposta recusada com 409 a quem tinha acabado de
  // escrever. É o item 9 da seção "TRÊS números" do CLAUDE.md, esquecido aqui.
  //
  // ⚠️ E o erro da consulta APARECE. Antes ele era descartado, e falha de banco
  // tinha a mesma cara de "cliente nunca escreveu": ausência disfarçada de
  // resposta.
  const { data: contato, error: erroContato } = await supabase
    .from("carbo_wa_contatos").select("nome,last_inbound_at")
    .eq("numero_id", numeroId).eq("wa_id", waId).maybeSingle();
  if (erroContato) {
    return json({ error: "Não consegui conferir a janela de 24 h.", detalhe: erroContato.message }, 500);
  }

  const ultima = contato?.last_inbound_at ? new Date(contato.last_inbound_at).getTime() : 0;
  const fecha = ultima + 24 * 60 * 60 * 1000;
  if (!ultima || Date.now() >= fecha) {
    return json({
      error: "janela_fechada",
      // A mensagem é para ser LIDA por quem está atendendo, não decodificada.
      detalhe: ultima
        ? `A janela de 24h fechou em ${new Date(fecha).toISOString()}. Só template aprovado alcança este cliente agora, e nenhum dos seis da esteira serve para responder dúvida.`
        : "Este cliente nunca escreveu para o número. Só é possível responder depois que ele iniciar a conversa.",
      fechou_em: ultima ? new Date(fecha).toISOString() : null,
    }, 409);
  }

  // ── 3. Manda ────────────────────────────────────────────────────────────
  if (ehReacao) return reagir();

  const payload = comCitacao({
    messaging_product: "whatsapp", recipient_type: "individual",
    to: waId, type: "text",
    // `preview_url: false` de propósito: prévia de link muda a altura da
    // mensagem e vaza o destino de um link interno se alguém colar um por
    // engano.
    text: { preview_url: false, body: texto },
  }, respondeA);

  let resposta: any = null, status = 0;
  for (let tentativa = 0; tentativa <= 2; tentativa++) {
    const res = await fetch(`https://graph.facebook.com/${VERSAO}/${numeroId}/messages`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    resposta = await res.json().catch(() => ({}));
    status = res.status;
    if (res.ok) break;
    if (ehTransitorio(res.status, resposta?.error?.code) && tentativa < 2) {
      await new Promise((r) => setTimeout(r, 2 ** tentativa * 1000));
      continue;
    }
    break;
  }

  const ok = status >= 200 && status < 300;
  const wamid = resposta?.messages?.[0]?.id ?? null;

  // ── 4. Registra ─────────────────────────────────────────────────────────
  //
  // ⚠️ Só grava o que SAIU. Uma tentativa que falhou não é mensagem: gravá-la
  // faria a conversa na tela mostrar um balão que o cliente nunca recebeu — e
  // quem atende responderia como se já tivesse dito aquilo.
  if (ok && wamid) {
    const { error: erroGrava } = await supabase.from("carbo_wa_mensagens").upsert({
      wamid, wa_id: waId, numero_id: numeroId, direcao: "saida", tipo: "text", texto,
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
    // A mensagem JÁ SAIU. Falhar aqui não desfaz nada, então não vira erro para
    // quem atendeu — vira log, e a resposta diz que houve.
    if (erroGrava) console.error("[responder] enviou mas não gravou", wamid, erroGrava);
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
    return json({ ok: true, wamid, gravado: !erroGrava });
  }

  return json({
    error: "falha_no_envio",
    codigo: resposta?.error?.code ?? null,
    detalhe: detalheDoEnvio(detalheDoErro(resposta) || `HTTP ${status}`, resposta),
  }, 502);

  // ── A reação ──────────────────────────────────────────────────────────────
  // ⚠️ NÃO vira linha em `carbo_wa_mensagens`: lá toda SAÍDA de gente conta
  // como resposta (lista, resumo, painel e SLA). Um 👍 não responde pergunta
  // nenhuma — se contasse, reagir "fecharia" a espera do cliente sem ninguém
  // ter respondido. A reação nossa mora em `carbo_wa_reacoes`, uma por
  // mensagem (a última vale, como no WhatsApp).
  // ⚠️ E não assume a conversa sem dono, pelo mesmo motivo.
  async function reagir(): Promise<Response> {
    const corpoR = corpoDaReacao(waId, alvoReacao, emoji);
    let resp: any = null, st = 0;
    for (let tentativa = 0; tentativa <= 2; tentativa++) {
      const res = await fetch(`https://graph.facebook.com/${VERSAO}/${numeroId}/messages`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(corpoR),
      });
      resp = await res.json().catch(() => ({}));
      st = res.status;
      if (res.ok) break;
      if (ehTransitorio(res.status, resp?.error?.code) && tentativa < 2) {
        await new Promise((r) => setTimeout(r, 2 ** tentativa * 1000));
        continue;
      }
      break;
    }
    const wamidR = resp?.messages?.[0]?.id ?? null;
    if (st < 200 || st >= 300 || !wamidR) {
      return json({ error: "falha_no_envio", codigo: resp?.error?.code ?? null,
                    detalhe: detalheDoEnvio(detalheDoErro(resp) || `HTTP ${st}`, resp) }, 502);
    }
    const { error: erroR } = await supabase.from("carbo_wa_reacoes").upsert({
      numero_id: numeroId, wa_id: waId, alvo_wamid: alvoReacao,
      emoji: emoji || null, wamid: wamidR, em: new Date().toISOString(),
      por: user!.id, por_nome: perfil?.full_name ?? user!.email ?? null,
    }, { onConflict: "numero_id,alvo_wamid" });
    if (erroR) console.error("[responder] reagiu mas não gravou", wamidR, erroR);
    return json({ ok: true, wamid: wamidR, gravado: !erroR });
  }
});
