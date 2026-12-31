// ─────────────────────────────────────────────────────────────────────────────
// whatsapp-disparo — os Disparos do Admin (campanha para um público)
//
// Três trabalhos, todos sobre as tabelas `carbo_campanha*` (20261299):
//
//   modelos   (tela)  lê da Meta os modelos APROVADOS da conta do número,
//                     atualiza o catálogo e diz quais a tela consegue enviar
//   testar    (tela)  manda o modelo para UM número, pelo mesmo caminho do
//                     disparo, e grava o balão na conversa
//   drenar    (cron)  pega a próxima leva de cada disparo enviando, envia e
//                     registra o desfecho pessoa a pessoa
//
// Quem cria, inicia, pausa e cancela é a tela, direto nas funções do banco.
// Esta função NÃO decide público nem começa disparo: só envia o que já está
// na lista de um disparo que alguém iniciou.
//
// ── Portaria ────────────────────────────────────────────────────────────────
// `drenar` só com o X-Cron-Secret (ausente FECHA: 500; errado: 401). As ações
// da tela só com o JWT de quem tem o Admin (`carbo_campanha_pode`, perguntado
// como o próprio usuário).
//
// ── O que ela herda do envio da esteira ─────────────────────────────────────
// `montarPayload` (o mesmo de `whatsapp-meta`), a pausa do comercial pela nota
// do número (`comercialPausado`) e a regra de modelo por conta (`modeloCabe`).
// O balão da conversa é gravado em `carbo_wa_mensagens` como aviso automático
// (template, sem autor): não conta como resposta de gente.
// ─────────────────────────────────────────────────────────────────────────────
// deno-lint-ignore-file no-explicit-any

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  normalizarBR, montarPayload, ehTransitorio, detalheDoErro,
  type VarTemplate,
} from "../_shared/metaTemplate.ts";
import {
  modeloCabe, modeloDaMeta, ehFaltaDePermissao, COMO_DAR_A_CONTA,
  type ModeloDaMeta,
} from "../_shared/waModelos.ts";
import { comercialPausado } from "../_shared/metaQualidade.ts";
import {
  classificarEnvio, comCabecalhoDeImagem, imagemDoCabecalho, primeiroNome, renderizar, suporteDoModelo, variaveisDoCorpo,
} from "../_shared/disparoRegra.ts";
import { validarModelo, variaveisNumeradas } from "../_shared/modeloMeta.ts";

const URL_SB  = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON    = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SEGREDO = Deno.env.get("CRON_SECRET") ?? "";
const TOKEN   = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const VERSAO  = Deno.env.get("WHATSAPP_API_VERSION") ?? "v25.0";
const WABA_ID = Deno.env.get("WHATSAPP_WABA_ID") ?? "1777955220017913";

const supabase = createClient(URL_SB, SERVICE);

/** Quanto tempo uma rodada do cron pode gastar enviando (o cron espera 58 s). */
const ORCAMENTO_MS = 40_000;
/** Quantas pessoas, no máximo, uma rodada pega (somando os disparos). */
const LEVA = 600;

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

function cors(req: Request) {
  const origin = req.headers.get("origin") || "";
  let ok = false;
  try {
    const u = new URL(origin);
    ok = (u.protocol === "https:" && u.hostname.endsWith(".carbohub.com.br")) ||
      (u.protocol === "http:" && u.hostname === "localhost");
  } catch { ok = false; }
  return {
    "Access-Control-Allow-Origin": ok ? origin : "https://admin.carbohub.com.br",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
}

async function enviar(body: Record<string, unknown>, phoneId: string) {
  const url = `https://graph.facebook.com/${VERSAO}/${phoneId}/messages`;
  let ultima: { status: number; json: any } = { status: 0, json: null };
  for (let tentativa = 0; tentativa <= 2; tentativa++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const corpo = await res.json().catch(() => ({}));
      ultima = { status: res.status, json: corpo };
      if (res.ok) return ultima;
      const codigo = corpo?.error?.code as number | undefined;
      if (ehTransitorio(res.status, codigo) && tentativa < 2) {
        await dormir(2 ** tentativa * 800 + Math.random() * 400);
        continue;
      }
      return ultima;
    } catch (e) {
      ultima = { status: 0, json: { error: { message: String((e as Error)?.message ?? e) } } };
      if (tentativa < 2) { await dormir(2 ** tentativa * 800); continue; }
    }
  }
  return ultima;
}

async function graphGet(caminho: string): Promise<{ ok: boolean; status: number; json: any }> {
  try {
    const res = await fetch(`https://graph.facebook.com/${VERSAO}/${caminho}`, {
      headers: { "Authorization": `Bearer ${TOKEN}` },
    });
    const corpo = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, json: corpo };
  } catch (e) {
    return { ok: false, status: 0, json: { error: { message: String((e as Error)?.message ?? e) } } };
  }
}

/** Todos os modelos de uma conta, seguindo a paginação da Meta. */
async function lerModelosDaConta(waba: string): Promise<{ ok: boolean; modelos: ModeloDaMeta[]; erro?: string; permissao?: boolean }> {
  const campos = "fields=id,name,status,language,category,components&limit=100";
  const modelos: ModeloDaMeta[] = [];
  let caminho: string | null = `${waba}/message_templates?${campos}`;
  for (let pagina = 0; caminho && pagina < 50; pagina++) {
    const r = await graphGet(caminho);
    if (!r.ok) {
      return {
        ok: false, modelos: [],
        erro: `meta ${r.json?.error?.code ?? r.status}: ${r.json?.error?.message ?? "sem resposta"}`,
        permissao: ehFaltaDePermissao(r.json?.error?.code, r.json?.error?.message),
      };
    }
    for (const m of r.json?.data ?? []) { const x = modeloDaMeta(m); if (x) modelos.push(x); }
    const depois = r.json?.paging?.cursors?.after;
    caminho = r.json?.paging?.next && depois
      ? `${waba}/message_templates?${campos}&after=${encodeURIComponent(depois)}`
      : null;
  }
  if (caminho) return { ok: false, modelos: [], erro: "mais de 50 páginas de modelos — leitura interrompida", permissao: false };
  return { ok: true, modelos };
}

interface Numero { phone_number_id: string; rotulo: string; ativo: boolean; waba_id: string | null }

async function numeroDoCadastro(id: string): Promise<Numero | null> {
  const { data, error } = await supabase.from("carbo_wa_numeros")
    .select("phone_number_id, rotulo, ativo, waba_id").eq("phone_number_id", id).maybeSingle();
  if (error) throw new Error(`cadastro de números: ${error.message}`);
  return (data as Numero | null) ?? null;
}

// ── modelos ─────────────────────────────────────────────────────────────────
async function acaoModelos(body: any) {
  const num = await numeroDoCadastro(String(body?.numero_id ?? ""));
  if (!num) return { status: 400, corpo: { error: "Número de WhatsApp desconhecido." } };
  const waba = String(num.waba_id || WABA_ID);
  const lido = await lerModelosDaConta(waba);
  if (!lido.ok) {
    return { status: 502, corpo: { error: `Não consegui ler os modelos na Meta (${lido.erro}).`,
      ...(lido.permissao ? { como_resolver: COMO_DAR_A_CONTA } : {}) } };
  }
  // O catálogo é o que `carbo_campanha_criar` e `carbo_wa_modelo_cabe` leem:
  // modelo aprovado agora há pouco só existe para eles depois disto.
  const { error: eGrav } = await supabase.rpc("carbo_wa_modelos_meta_gravar", {
    p_waba: waba, p_modelos: lido.modelos,
  });
  // Todos os modelos da conta, com a situação — é a aba "Modelos" da tela.
  // O motivo da recusa vem numa leitura À PARTE: se ela falhar, a lista sai sem ele.
  const motivos = new Map<string, string>();
  const qualidades = new Map<string, string>();
  const rec = await graphGet(`${waba}/message_templates?fields=name,language,rejected_reason,quality_score&limit=250`);
  if (rec.ok) {
    for (const x of rec.json?.data ?? []) {
      motivos.set(`${x?.name}|${x?.language}`, String(x?.rejected_reason ?? ""));
      if (x?.quality_score?.score) qualidades.set(`${x?.name}|${x?.language}`, String(x.quality_score.score));
    }
  }
  // O que é cada variável (guardado por nós na criação). Coluna ausente ⇒ sem origem.
  const origens = new Map<string, unknown>();
  const { data: cat } = await supabase.from("carbo_wa_modelos_meta").select("nome, idioma, variaveis").eq("waba_id", waba);
  for (const c of cat ?? []) if (c.variaveis) origens.set(`${c.nome}|${c.idioma}`, c.variaveis);
  const todos = lido.modelos
    .map((m) => ({
      nome: m.nome, idioma: m.idioma, categoria: m.categoria, status: m.status, texto: m.texto,
      motivo_recusa: motivos.get(`${m.nome}|${m.idioma}`) || null,
      qualidade: qualidades.get(`${m.nome}|${m.idioma}`) || null,
      componentes: m.componentes, enviavel: suporteDoModelo(m.componentes).ok,
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
  const modelos = lido.modelos
    .filter((m) => m.status === "APPROVED")
    .map((m) => {
      const s = suporteDoModelo(m.componentes);
      return {
        nome: m.nome, idioma: m.idioma, categoria: m.categoria, texto: m.texto,
        variaveis: variaveisDoCorpo(m.texto), enviavel: s.ok, motivo: s.motivo,
        origens: origens.get(`${m.nome}|${m.idioma}`) ?? null,
      };
    })
    .sort((a, b) => a.nome.localeCompare(b.nome));
  return { status: 200, corpo: { ok: true, numero: num.rotulo, modelos, todos,
    ...(eGrav ? { aviso: `catálogo não atualizado: ${eGrav.message}` } : {}) } };
}

// ── criar_modelo ────────────────────────────────────────────────────────────
// Manda um modelo NOVO para a análise da Meta (corpo de texto, com rodapé
// opcional). Ele só pode ser usado num disparo depois de APROVADO.
async function acaoCriarModelo(body: any) {
  const num = await numeroDoCadastro(String(body?.numero_id ?? ""));
  if (!num) return { status: 400, corpo: { error: "Número de WhatsApp desconhecido." } };
  const waba = String(num.waba_id || WABA_ID);
  const v = validarModelo({
    nome: String(body?.nome ?? ""), categoria: String(body?.categoria ?? ""), idioma: "pt_BR",
    cabecalho: body?.cabecalho ? String(body.cabecalho) : null,
    corpo: String(body?.corpo ?? ""), exemplos: Array.isArray(body?.exemplos) ? body.exemplos.map(String) : [],
    rodape: body?.rodape ? String(body.rodape) : null,
    botoes: Array.isArray(body?.botoes) ? body.botoes : [],
  });
  if (v.erro || !v.pedido) return { status: 400, corpo: { error: v.erro, erros: v.erros } };
  let r: { ok: boolean; status: number; json: any };
  try {
    const res = await fetch(`https://graph.facebook.com/${VERSAO}/${waba}/message_templates`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(v.pedido),
    });
    r = { ok: res.ok, status: res.status, json: await res.json().catch(() => ({})) };
  } catch (e) {
    return { status: 502, corpo: { error: `Não consegui falar com a Meta: ${String((e as Error)?.message ?? e)}` } };
  }
  if (!r.ok) {
    const e = r.json?.error ?? {};
    return { status: 502, corpo: {
      error: `A Meta não aceitou o modelo (${e.code ?? r.status}): ${e.error_user_msg ?? e.error_user_title ?? e.message ?? "sem detalhe"}`,
      ...(ehFaltaDePermissao(e.code, e.message) ? { como_resolver: COMO_DAR_A_CONTA } : {}),
    } };
  }
  // Guarda o que é cada variável (a Meta não guarda). Falhou ⇒ o modelo foi
  // criado do mesmo jeito; o disparo só não chega com a origem preenchida.
  const pedido = v.pedido as any;
  const corpoTexto = String(pedido.components.find((c: any) => c.type === "BODY")?.text ?? "");
  const dadas = Array.isArray(body?.origens) ? body.origens : [];
  const variaveis = variaveisNumeradas(corpoTexto).map((nome, i) => ({
    nome, de: ["primeiro_nome", "nome", "fixo"].includes(dadas[i]?.de) ? dadas[i].de : "fixo",
    rotulo: String(dadas[i]?.rotulo ?? "").slice(0, 80) || null,
  }));
  const { error: eCat } = await supabase.from("carbo_wa_modelos_meta").upsert({
    waba_id: waba, nome: pedido.name, idioma: pedido.language, categoria: pedido.category,
    status: String(r.json?.status ?? "PENDING").toUpperCase(), meta_template_id: r.json?.id ? String(r.json.id) : null,
    texto: corpoTexto, tem_variaveis: variaveis.length > 0, componentes: pedido.components, origem: "meta", variaveis,
  }, { onConflict: "waba_id,nome,idioma" });
  return { status: 200, corpo: { ok: true, nome: pedido.name, id: r.json?.id ?? null, status: r.json?.status ?? "PENDING",
    ...(eCat ? { aviso: `Modelo criado; não guardei o que é cada variável: ${eCat.message}` } : {}) } };
}

/** O modelo aprovado, do catálogo da conta do número. */
async function modeloDoCatalogo(num: Numero, nome: string, idioma: string) {
  const waba = String(num.waba_id || WABA_ID);
  const { data, error } = await supabase.from("carbo_wa_modelos_meta")
    .select("nome, idioma, status, texto, componentes")
    .eq("waba_id", waba).eq("nome", nome).eq("idioma", idioma).maybeSingle();
  if (error) throw new Error(`catálogo de modelos: ${error.message}`);
  return data as { nome: string; idioma: string; status: string | null; texto: string | null; componentes: any[] | null } | null;
}

// ── imagem do cabeçalho ───────────────────────────────────────────────
type Imagem = { id: string } | { link: string };

/** Só busca a imagem em endereço da própria Meta (o que o Graph devolve). */
function ehEnderecoDaMeta(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /(^|\.)(whatsapp\.net|fbcdn\.net|fbsbx\.com|facebook\.com)$/i.test(u.hostname);
  } catch { return false; }
}

/**
 * A imagem que acompanha um modelo com cabeçalho de imagem: a MESMA que foi
 * aprovada com ele (a de exemplo). `nao_tem` = o modelo não tem cabeçalho de
 * imagem. O endereço do exemplo vence, então o modelo é relido na Meta agora;
 * a imagem é enviada ao número (vira um id, que vale 30 dias) e, se isso
 * falhar, vai o próprio endereço para a Meta buscar.
 */
async function imagemDoModelo(num: Numero, nome: string, idioma: string):
  Promise<{ nao_tem: true } | { imagem: Imagem } | { erro: string }> {
  const waba = String(num.waba_id || WABA_ID);
  const { data: cat, error: eCat } = await supabase.from("carbo_wa_modelos_meta")
    .select("componentes").eq("waba_id", waba).eq("nome", nome).eq("idioma", idioma).maybeSingle();
  if (eCat) return { erro: `catálogo de modelos: ${eCat.message}` };
  const cabecalho = (Array.isArray((cat as any)?.componentes) ? (cat as any).componentes : [])
    .find((c: any) => String(c?.type ?? "").toUpperCase() === "HEADER");
  if (!cabecalho || String(cabecalho?.format ?? "TEXT").toUpperCase() !== "IMAGE") return { nao_tem: true };

  const r = await graphGet(`${waba}/message_templates?name=${encodeURIComponent(nome)}&fields=name,language,components&limit=50`);
  const lido = r.ok
    ? ((r.json?.data ?? []) as any[]).find((m) => String(m?.name) === nome && String(m?.language) === idioma)
    : null;
  const url = imagemDoCabecalho(lido?.components) ?? imagemDoCabecalho((cat as any)?.componentes);
  if (!url) return { erro: `o modelo ${nome} tem imagem no cabeçalho e a Meta não devolveu a imagem aprovada` };
  if (!ehEnderecoDaMeta(url)) return { imagem: { link: url } };

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} ao baixar a imagem`);
    const tipo = String(res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const mime = tipo === "image/png" ? "image/png" : "image/jpeg";
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new Error(`imagem com ${bytes.length} bytes`);
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", mime);
    form.append("file", new Blob([bytes], { type: mime }), mime === "image/png" ? "cabecalho.png" : "cabecalho.jpg");
    const up = await fetch(`https://graph.facebook.com/${VERSAO}/${num.phone_number_id}/media`, {
      method: "POST", headers: { "Authorization": `Bearer ${TOKEN}` }, body: form,
    });
    const corpo = await up.json().catch(() => ({}));
    if (!up.ok || !corpo?.id) throw new Error(detalheDoErro(corpo) || `HTTP ${up.status} ao enviar a imagem`);
    return { imagem: { id: String(corpo.id) } };
  } catch (e) {
    console.error("[whatsapp-disparo] imagem do cabeçalho por endereço:", String((e as Error)?.message ?? e));
    return { imagem: { link: url } };
  }
}

// ── testar ──────────────────────────────────────────────────────────────────
async function acaoTestar(body: any, quem: { id: string; nome: string | null }) {
  const para = normalizarBR(String(body?.para ?? ""));
  if (!para) return { status: 400, corpo: { error: "Número de teste inválido. Use DDD + número." } };
  const num = await numeroDoCadastro(String(body?.numero_id ?? ""));
  if (!num) return { status: 400, corpo: { error: "Número de WhatsApp desconhecido." } };
  if (!num.ativo) return { status: 400, corpo: { error: `O número ${num.rotulo} está desligado.` } };

  const nomeModelo = String(body?.modelo_nome ?? "").trim();
  const idioma = String(body?.modelo_idioma ?? "pt_BR").trim() || "pt_BR";
  const mod = await modeloDoCatalogo(num, nomeModelo, idioma);
  if (!mod || mod.status !== "APPROVED" || !mod.texto) {
    return { status: 400, corpo: { error: `O modelo ${nomeModelo} (${idioma}) não está aprovado nesta conta. Atualize a lista de modelos.` } };
  }
  const s = suporteDoModelo(mod.componentes ?? []);
  if (!s.ok) return { status: 400, corpo: { error: `Este modelo ainda não pode sair por aqui: ${s.motivo}.` } };
  const fora = await modeloCabe(supabase, num.phone_number_id, nomeModelo);
  if (fora) return { status: 400, corpo: { error: fora } };

  const nome = String(body?.nome ?? "").trim();
  const linha = { nome, primeiro_nome: primeiroNome(nome) };
  const vars = (Array.isArray(body?.variaveis) ? body.variaveis : []) as VarTemplate[];
  const m = montarPayload(para, nomeModelo, idioma, vars, linha, null);
  if (m.faltando.length) {
    return { status: 400, corpo: { error: `Falta valor para a variável ${m.faltando.join(", ")}.` } };
  }

  const img = await imagemDoModelo(num, nomeModelo, idioma);
  if ("erro" in img) return { status: 502, corpo: { error: img.erro } };
  const corpoEnvio = "imagem" in img ? comCabecalhoDeImagem(m.body!, img.imagem) : m.body!;

  const r = await enviar(corpoEnvio, num.phone_number_id);
  const ok = r.status >= 200 && r.status < 300;
  if (!ok) {
    const cod = r.json?.error?.code;
    return { status: 502, corpo: {
      error: `A Meta recusou o teste (${cod ?? r.status}): ${detalheDoErro(r.json) || "sem detalhe"}`,
      ...(ehFaltaDePermissao(cod, r.json?.error?.message) ? { como_resolver: COMO_DAR_A_CONTA } : {}),
    } };
  }
  const wamid = r.json?.messages?.[0]?.id ?? null;
  const waId = r.json?.contacts?.[0]?.wa_id ?? para;
  let naConversa = false;
  let avisoConversa: string | null = null;
  if (wamid) {
    const { error } = await supabase.from("carbo_wa_mensagens").upsert({
      wamid, wa_id: waId, numero_id: num.phone_number_id, direcao: "saida", tipo: "template",
      texto: renderizar(mod.texto, m.valores ?? {}), status: "enviado",
      ocorrido_em: new Date().toISOString(),
      payload: { ...corpoEnvio, automatico: "campanha_teste", testado_por: quem.nome ?? quem.id },
    }, { onConflict: "wamid" });
    naConversa = !error;
    if (error) avisoConversa = `A mensagem saiu, mas não foi gravada na conversa: ${error.message}`;
  }
  return { status: 200, corpo: { ok: true, para, wa_id: waId, wamid, numero: num.rotulo, na_conversa: naConversa,
    ...(avisoConversa ? { aviso: avisoConversa } : {}) } };
}

// ── drenar ──────────────────────────────────────────────────────────────────
interface Pego {
  disparo_id: string; disparo: string; numero_id: string;
  modelo_nome: string; modelo_idioma: string; modelo_texto: string;
  variaveis: VarTemplate[]; chave: string; telefone: string; nome: string | null;
}

/** {"<numero_id>": "motivo"} dos números cujo comercial está pausado agora. */
async function numerosPausados(): Promise<Record<string, string>> {
  const { data, error } = await supabase.from("carbo_wa_numeros")
    .select("phone_number_id, qualidade, pausa_qualidade, comercial_pausado");
  // ⚠️ Leitura que FALHA não pausa (a mesma decisão da fila): fechar aqui
  // pararia todo disparo toda vez que o cadastro não respondesse.
  if (error) { console.error("[whatsapp-disparo] números ilegíveis:", error.message); return {}; }
  const fora: Record<string, string> = {};
  for (const n of data ?? []) {
    const p = comercialPausado(n.qualidade, n.pausa_qualidade, !!n.comercial_pausado);
    if (p.pausado) fora[String(n.phone_number_id)] = p.motivo ?? "comercial pausado neste número";
  }
  return fora;
}

async function registrar(l: Pego, resultado: "enviado" | "falhou" | "pulado" | "repetir", extra: {
  wamid?: string | null; wa_id?: string | null; codigo?: number | null; motivo?: string | null;
  texto?: string | null; payload?: unknown;
} = {}) {
  const { error } = await supabase.rpc("carbo_campanha_registrar", {
    p_id: l.disparo_id, p_chave: l.chave, p_resultado: resultado,
    p_wamid: extra.wamid ?? null, p_wa_id: extra.wa_id ?? null,
    p_erro_codigo: extra.codigo ?? null, p_motivo: extra.motivo ?? null,
    p_texto: extra.texto ?? null, p_payload: extra.payload ?? null,
  });
  // A linha fica `enviando` e vira "indeterminado" em 10 min: nunca reenvia.
  if (error) console.error("[whatsapp-disparo] não registrei", l.disparo_id, l.chave, resultado, error.message);
  return !error;
}

async function acaoDrenar() {
  const inicio = Date.now();
  const pausados = await numerosPausados();
  const { data, error } = await supabase.rpc("carbo_campanha_pegar", { p_limite: LEVA, p_pausados: pausados });
  if (error) return { status: 500, corpo: { error: `pegar: ${error.message}` } };
  const fila = (Array.isArray(data) ? data : []) as Pego[];
  if (!fila.length) return { status: 200, corpo: { ok: true, disparos: 0, pegos: 0, pausados_por_numero: Object.keys(pausados).length } };

  const resumo = { enviados: 0, falharam: 0, pulados: 0, repetir: 0, devolvidos: 0, nao_registrados: 0 };
  /** Disparos que pararam nesta rodada (erro do disparo, não da pessoa). */
  const parados = new Map<string, string>();
  const sobras = new Map<string, string[]>();
  const sobra = (l: Pego) => { const a = sobras.get(l.disparo_id) ?? []; a.push(l.chave); sobras.set(l.disparo_id, a); };
  const cabe = new Map<string, Promise<string | null>>();
  // A imagem do cabeçalho é resolvida UMA vez por número + modelo na rodada.
  const imagens = new Map<string, Promise<{ nao_tem: true } | { imagem: Imagem } | { erro: string }>>();
  // ⚠️ Recusas SEGUIDAS da Meta com o mesmo código, sem nenhum envio aceito no
  // meio: não é aquela pessoa, é o disparo (limite do número, conta, modelo).
  // Sem isto, um código que `classificarEnvio` não conhece marcaria a lista
  // inteira como "falhou" em dois minutos. Quinze seguidas pausam.
  const seguidas = new Map<string, { n: number; codigo: number | null }>();
  const RECUSAS_SEGUIDAS = 15;
  let proximo = 0;

  const trabalhar = async () => {
    while (true) {
      const i = proximo++;
      if (i >= fila.length) return;
      const l = fila[i];
      if (parados.has(l.disparo_id) || Date.now() - inicio > ORCAMENTO_MS) { sobra(l); continue; }

      const k = `${l.numero_id}|${l.modelo_nome}`;
      if (!cabe.has(k)) cabe.set(k, modeloCabe(supabase, l.numero_id, l.modelo_nome));
      const fora = await cabe.get(k)!;
      if (fora) { parados.set(l.disparo_id, fora); sobra(l); continue; }

      const para = normalizarBR(l.telefone);
      if (!para) { if (await registrar(l, "pulado", { motivo: "telefone inválido" })) resumo.pulados++; else resumo.nao_registrados++; continue; }
      const nome = String(l.nome ?? "").trim();
      // Nome do pedido costuma vir em CAIXA ALTA: "Oi, MARIA!" grita.
      const linha = { nome, primeiro_nome: primeiroNome(nome) };
      const m = montarPayload(para, l.modelo_nome, l.modelo_idioma || "pt_BR", l.variaveis ?? [], linha, null);
      if (m.faltando.length) {
        if (await registrar(l, "pulado", { motivo: "sem nome no cadastro" })) resumo.pulados++; else resumo.nao_registrados++;
        continue;
      }

      const ki = `${l.numero_id}|${l.modelo_nome}|${l.modelo_idioma || "pt_BR"}`;
      if (!imagens.has(ki)) {
        imagens.set(ki, numeroDoCadastro(l.numero_id).then((n) => n
          ? imagemDoModelo(n, l.modelo_nome, l.modelo_idioma || "pt_BR")
          : { erro: "número de WhatsApp desconhecido" as string })
          .catch((e) => ({ erro: String((e as Error)?.message ?? e) })));
      }
      const img = await imagens.get(ki)!;
      // Sem a imagem a Meta recusaria a lista inteira: o disparo para.
      if ("erro" in img) { parados.set(l.disparo_id, img.erro); sobra(l); continue; }
      const corpoEnvio = "imagem" in img ? comCabecalhoDeImagem(m.body!, img.imagem) : m.body!;

      const r = await enviar(corpoEnvio, l.numero_id);
      const ok = r.status >= 200 && r.status < 300;
      if (ok) {
        const wamid = r.json?.messages?.[0]?.id ?? null;
        const waId = r.json?.contacts?.[0]?.wa_id ?? para;
        const gravou = await registrar(l, "enviado", {
          wamid, wa_id: waId, texto: renderizar(l.modelo_texto, m.valores ?? {}), payload: corpoEnvio,
        });
        if (gravou) resumo.enviados++; else resumo.nao_registrados++;
        seguidas.delete(l.disparo_id);
      } else {
        const codigo = Number(r.json?.error?.code) || null;
        const detalhe = detalheDoErro(r.json) || `HTTP ${r.status}`;
        const c = classificarEnvio(r.status, codigo, r.json?.error?.message);
        if (c === "disparo") {
          // O erro é do disparo (modelo, token, conta, limite): parar é o que
          // impede queimar a lista inteira com a mesma recusa.
          parados.set(l.disparo_id, `a Meta recusou o envio (${codigo ?? r.status}): ${detalhe}`);
          sobra(l);
        } else if (c === "repetir") {
          if (await registrar(l, "repetir", { codigo, motivo: detalhe })) resumo.repetir++; else resumo.nao_registrados++;
        } else {
          if (await registrar(l, "falhou", { codigo, motivo: detalhe })) resumo.falharam++; else resumo.nao_registrados++;
          const s0 = seguidas.get(l.disparo_id);
          const s1 = s0 && s0.codigo === codigo ? { n: s0.n + 1, codigo } : { n: 1, codigo };
          seguidas.set(l.disparo_id, s1);
          if (s1.n >= RECUSAS_SEGUIDAS && !parados.has(l.disparo_id)) {
            parados.set(l.disparo_id, `a Meta recusou ${s1.n} envios seguidos (${codigo ?? r.status}): ${detalhe}`);
          }
        }
      }
      await dormir(40);
    }
  };

  // Até 12 envios de cada vez (~20 por segundo; a Cloud API aceita 80). O
  // freio de verdade é o `por_minuto` de cada disparo, aplicado no banco, e a
  // primeira leva de 100 — é ela que dá tempo de a Meta dizer se recusa.
  const operarios = Math.min(12, Math.max(1, Math.ceil(fila.length / 30)));
  await Promise.all(Array.from({ length: operarios }, trabalhar));

  for (const [id, chaves] of sobras) {
    const { error: eDev } = await supabase.rpc("carbo_campanha_devolver", {
      p_id: id, p_chaves: chaves, p_pausar_motivo: parados.get(id) ?? null,
    });
    if (eDev) console.error("[whatsapp-disparo] não devolvi", id, eDev.message);
    else resumo.devolvidos += chaves.length;
  }
  // Disparo que parou sem sobra nenhuma (o erro veio na última pessoa da leva).
  for (const [id, motivo] of parados) {
    if (sobras.has(id)) continue;
    await supabase.rpc("carbo_campanha_devolver", { p_id: id, p_chaves: [], p_pausar_motivo: motivo });
  }

  return { status: 200, corpo: {
    ok: true, disparos: new Set(fila.map((l) => l.disparo_id)).size, pegos: fila.length, ...resumo,
    parados: Object.fromEntries(parados), ms: Date.now() - inicio,
  } };
}

// ── entrada ─────────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  const headers = { ...cors(req), "Content-Type": "application/json" };
  const responder = (r: { status: number; corpo: unknown }) =>
    new Response(JSON.stringify(r.corpo), { status: r.status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return responder({ status: 405, corpo: { error: "use POST" } });

  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const acao = String(body?.acao ?? "");

  try {
    const segredo = req.headers.get("X-Cron-Secret");
    if (acao === "drenar" || segredo != null) {
      if (!SEGREDO) return responder({ status: 500, corpo: { error: "Falta o secret CRON_SECRET no servidor." } });
      if (segredo !== SEGREDO) return responder({ status: 401, corpo: { error: "Unauthorized" } });
      if (acao !== "drenar") return responder({ status: 400, corpo: { error: "com o segredo, só `drenar`" } });
      if (!TOKEN) return responder({ status: 500, corpo: { error: "Falta o secret WHATSAPP_ACCESS_TOKEN." } });
      return responder(await acaoDrenar());
    }

    // Tela: o JWT de quem clicou, e a pergunta "pode?" feita COMO ele.
    const auth = req.headers.get("Authorization") ?? "";
    const jwt = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    const { data: u, error: eU } = await supabase.auth.getUser(jwt);
    if (eU || !u?.user) return responder({ status: 401, corpo: { error: "Entre de novo para usar os disparos." } });
    const comoUsuario = createClient(URL_SB, ANON, { global: { headers: { Authorization: `Bearer ${jwt}` } } });
    const { data: pode, error: ePode } = await comoUsuario.rpc("carbo_campanha_pode");
    if (ePode) return responder({ status: 500, corpo: { error: `Não consegui conferir o acesso: ${ePode.message}` } });
    if (pode !== true) return responder({ status: 403, corpo: { error: "Os disparos são de quem tem o Admin." } });
    if (!TOKEN) return responder({ status: 500, corpo: { error: "Falta o secret WHATSAPP_ACCESS_TOKEN no servidor." } });

    if (acao === "modelos") return responder(await acaoModelos(body));
    if (acao === "criar_modelo") return responder(await acaoCriarModelo(body));
    if (acao === "testar") {
      const { data: perfil } = await supabase.from("profiles").select("full_name").eq("id", u.user.id).maybeSingle();
      return responder(await acaoTestar(body, { id: u.user.id, nome: (perfil as any)?.full_name ?? null }));
    }
    return responder({ status: 400, corpo: { error: `ação desconhecida: ${acao || "(vazia)"}` } });
  } catch (e) {
    console.error("[whatsapp-disparo]", e);
    return responder({ status: 500, corpo: { error: String((e as Error)?.message ?? e) } });
  }
});
