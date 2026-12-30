// ─────────────────────────────────────────────────────────────────────────────
// whatsapp-meta — a esteira fala pela API OFICIAL
//
// Lê `carbo_msg_fila` só onde `canal_envio = 'meta'` (as seis etapas da compra
// à entrega) e envia DIRETO para o Graph API. Recompra e carrinho continuam no
// `kanban-n8n`, pela Evolution.
//
// ── Por que direto, e não pelo n8n ───────────────────────────────────────────
//
// O ganho inteiro da API oficial é o `wamid` e o webhook que reporta
// sent → delivered → read → failed. Passando pelo n8n, o wamid fica lá e
// "enviado" continua significando "o POST foi aceito" — o mesmo sinal fraco do
// `pg_cron` marcando `succeeded` por ter postado, que já custou 25 h de
// sincronismo morto neste projeto.
//
// E separa os destinos de falha: n8n fora do ar deixa de parar a esteira.
//
// ── Divisão de trabalho ──────────────────────────────────────────────────────
//
//   banco            decide QUE houve movimentação (a PK (bling_id, etapa))
//   metaTemplate.ts  decide SE dá para montar a mensagem (regra pura, testada)
//   aqui             conversa com a Meta e registra o que aconteceu
//
// ── ⚠️ As travas ─────────────────────────────────────────────────────────────
//
// 1. A fila não entrega etapa `meta` sem `meta_status = 'APPROVED'`. Ligar o
//    `ativo` antes da aprovação produz NADA, em vez de uma rajada de 132001.
// 2. `ativo = false` em cada template: a chave geral continua sendo por etapa.
// 3. Variável obrigatória sem valor SEGURA o envio (linha `pendente`, que a
//    fila devolve na rodada seguinte). A Meta recusa parâmetro vazio, então a
//    alternativa não é "mandar torto" — é não mandar.
// 4. O registro é gravado ANTES da chamada. API que cai no meio deixa a linha
//    como erro e não volta para a fila: perder um aviso é ruim, mandar o mesmo
//    aviso duas vezes é pior.
// 5. TETO por rodada.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  normalizarBR, montarPayload, ehTransitorio, detalheDoErro, chaveDoFone,
  type VarTemplate,
} from "../_shared/metaTemplate.ts";
import { lerPorIdsSemTeto } from "../_shared/lerTudo.ts";
import {
  cacheDeModelos, modeloCabe, modeloDaMeta, ehFaltaDePermissao, COMO_DAR_A_CONTA,
  type ModeloDaMeta,
} from "../_shared/waModelos.ts";
import {
  comercialPausado, conferirTemplate, lerQualidade,
  type TemplateMeta, type TemplateNosso,
} from "../_shared/metaQualidade.ts";

// deno-lint-ignore-file no-explicit-any

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const SEGREDO  = Deno.env.get("CRON_SECRET") ?? "";
const TOKEN    = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
// ⚠️ O número NÃO é mais constante: desde 02/10/2026 o WABA tem TRÊS (serviço,
// CarboZé Clube/recompra e carrinho) e QUEM DECIDE É A ETAPA, pelo cadastro em
// `carbo_wa_numeros` — a `carbo_msg_fila` já traz o `numero_id` resolvido.
//
// Este valor fica só como RESERVA do modo de teste e de linha antiga sem
// número. Ele estava escrito em QUATRO edge functions com o mesmo literal:
// quatro cópias de um cadastro, que é exatamente o que a `carbo_wa_numeros`
// existe para acabar.
const PHONE_ID_SERVICO = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "1255756280958635";
const VERSAO   = Deno.env.get("WHATSAPP_API_VERSION") ?? "v25.0";
// A conta (WABA) dos números SEM conta no cadastro. Desde 29/11/2026 cada
// número tem a sua (`carbo_wa_numeros.waba_id`): CarboZé e Carboflix.
const WABA_ID  = Deno.env.get("WHATSAPP_WABA_ID") ?? "1777955220017913";

/** A conta de cada número do cadastro. Falhou ⇒ mapa vazio (vale a reserva). */
async function contasDosNumeros(): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  const { data, error } = await supabase.from("carbo_wa_numeros").select("phone_number_id, waba_id");
  if (error) { console.error("[whatsapp-meta] contas dos números ilegíveis:", error.message); return m; }
  for (const n of data ?? []) if (n.waba_id) m.set(String(n.phone_number_id), String(n.waba_id));
  return m;
}

/** Todos os modelos de uma conta, seguindo a paginação da Meta. */
async function lerModelosDaConta(waba: string): Promise<{ ok: true; modelos: ModeloDaMeta[] } | { ok: false; erro: string; codigo: unknown; mensagem: unknown }> {
  const modelos: ModeloDaMeta[] = [];
  let caminho: string | null = `${waba}/message_templates?fields=id,name,status,language,category,components&limit=100`;
  for (let pagina = 0; caminho && pagina < 50; pagina++) {
    const r = await graphGet(caminho);
    if (!r.ok) {
      return { ok: false, erro: `meta ${r.json?.error?.code ?? r.status}: ${r.json?.error?.message ?? "sem resposta"}`,
               codigo: r.json?.error?.code, mensagem: r.json?.error?.message };
    }
    for (const m of r.json?.data ?? []) { const x = modeloDaMeta(m); if (x) modelos.push(x); }
    const depois = r.json?.paging?.cursors?.after;
    caminho = r.json?.paging?.next && depois
      ? `${waba}/message_templates?fields=id,name,status,language,category,components&limit=100&after=${encodeURIComponent(depois)}`
      : null;
  }
  if (caminho) return { ok: false, erro: "mais de 50 páginas de modelos — leitura interrompida", codigo: null, mensagem: null };
  return { ok: true, modelos };
}
/** De quanto em quanto tempo se relê a nota de cada número na Meta. */
const QUALIDADE_MIN = 15;

// Teto por rodada. O cron é de 1 minuto; 20 por rodada é muito acima do que a
// operação gera num dia e segura qualquer surpresa — mesmo teto do kanban-n8n.
const TETO = 20;
/**
 * ⚠️ Quantas linhas se LÊ da fila por rodada — separado do TETO de envios.
 *
 * Eram o mesmo número, e isso travou a recompra inteira no dia em que ela foi
 * ligada (05/10/2026): 28 avisos de `etiqueta` esperando um dado que ainda não
 * existia (linha `pendente`, que a fila devolve de propósito a cada rodada)
 * ocupavam as 20 vagas de TODA rodada, porque a esteira vem antes do comercial
 * na `prioridade`. A função lia os mesmos 20, segurava os 20, e as 321 ofertas
 * nunca chegavam à vez — com o cron marcando `succeeded` de minuto em minuto.
 *
 * Linha segurada não custa envio (não chama a Meta), então ela não pode gastar
 * vaga do teto. Lê-se fundo; o TETO conta só o que vai à Meta.
 *
 * ⚠️ 150, não "tudo": os telefones lidos vão numa consulta `.in(...)` que vira
 * URL, e 300 números já passam de 4 KB. 150 cobre com folga os travados de hoje
 * mais as 20 vagas — se um dia houver mais de 130 linhas seguradas ao mesmo
 * tempo, o defeito volta, e a resposta certa é olhar por que tanto está preso.
 */
const LEITURA = 150;
const PAUSA_MS = 250;

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status, headers: { "Content-Type": "application/json" },
  });
}

interface LinhaFila {
  bling_id: number; etapa: string; titulo: string; atraso_min: number;
  telefone: string | null; nome: string | null;
  canal_envio: string; meta_template_nome: string | null;
  meta_idioma: string | null; meta_variaveis: VarTemplate[] | null;
  meta_botao_url_de: string | null; meta_status: string | null;
  [k: string]: unknown;
}

/** Uma chamada ao Graph, com repetição só no que é transitório. */
async function enviar(body: Record<string, unknown>, phoneId?: string | null) {
  // ⚠️ A reserva é o número de SERVIÇO, não um erro: linha de fila antiga pode
  // chegar sem `numero_id`, e recusar ali pararia o aviso de entrega por causa
  // de uma coluna nova. Quem FECHA sem número é o cadastro (`n.ativo` no WHERE
  // da view), que é onde a decisão cabe.
  const url = `https://graph.facebook.com/${VERSAO}/${phoneId || PHONE_ID_SERVICO}/messages`;
  let ultima: { status: number; json: any } = { status: 0, json: null };

  for (let tentativa = 0; tentativa <= 2; tentativa++) {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const corpo = await res.json().catch(() => ({}));
    ultima = { status: res.status, json: corpo };
    if (res.ok) return ultima;

    const codigo = corpo?.error?.code as number | undefined;
    if (ehTransitorio(res.status, codigo) && tentativa < 2) {
      // Espera crescente com ruído: duas mensagens que baterem no mesmo rate
      // limit não devem voltar juntas e bater de novo.
      await dormir(2 ** tentativa * 1000 + Math.random() * 500);
      continue;
    }
    return ultima;
  }
  return ultima;
}

/** GET na API de gestão da Meta. Nunca lança: devolve o erro. */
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

interface EstadoNumero {
  rotulo: string; qualidade: string | null; limite: string | null; erro: string | null;
  pausado: boolean; motivo: string | null; lida_em: string | null;
}

// ── A nota de cada número na Meta, e se o COMERCIAL dele está pausado ────────
//
// Pedido do dono do processo em 20/11/2026: "garantir a qualidade do número".
// A Meta dá a cada número uma nota (verde/amarela/vermelha) a partir de
// bloqueios e denúncias, e é a mensagem de MARKETING que mais pesa. Nota
// caindo ⇒ limite diário menor ⇒ número bloqueado. A régua para no amarelo
// (cadastro `pausa_qualidade`), e o aviso ao TI sai da função do banco.
//
// ⚠️ Relê a cada 15 min, não a cada rodada (que é de minuto). E leitura que
// FALHA não pausa nada: só fica registrada (`qualidade_erro`) — ver o
// comentário de `comercialPausado`. ⚠️ Sem a migração 20261179 a leitura do
// cadastro falha e o mapa sai vazio: nada pausa, como antes.
async function estadoDosNumeros(forcar: boolean): Promise<Map<string, EstadoNumero>> {
  const mapa = new Map<string, EstadoNumero>();
  const { data: nums, error } = await supabase.from("carbo_wa_numeros")
    .select("phone_number_id, rotulo, ativo, qualidade, qualidade_limite, qualidade_erro, qualidade_lida_em, pausa_qualidade, comercial_pausado")
    .eq("ativo", true);
  if (error) {
    console.error("[whatsapp-meta] qualidade: cadastro ilegível (a 20261179 está aplicada?):", error.message);
    return mapa;
  }
  for (const n of nums ?? []) {
    let qualidade = n.qualidade as string | null, limite = n.qualidade_limite as string | null;
    let erro = n.qualidade_erro as string | null, lidaEm = n.qualidade_lida_em as string | null;
    const velha = !lidaEm || Date.now() - new Date(lidaEm).getTime() > QUALIDADE_MIN * 60_000;
    if ((forcar || velha) && TOKEN) {
      const r = await graphGet(`${n.phone_number_id}?fields=quality_rating,messaging_limit_tier,status`);
      qualidade = r.ok ? (lerQualidade(r.json?.quality_rating) ?? (String(r.json?.quality_rating ?? "") || null)) : qualidade;
      limite = r.ok ? (r.json?.messaging_limit_tier ?? null) : limite;
      erro = r.ok ? null : `meta ${r.json?.error?.code ?? r.status}: ${r.json?.error?.message ?? "sem resposta"}`;
      lidaEm = new Date().toISOString();
      const { error: e2 } = await supabase.rpc("carbo_wa_qualidade_registrar", {
        p_numero_id: n.phone_number_id, p_qualidade: r.ok ? qualidade : null,
        p_limite: r.ok ? limite : null, p_erro: erro,
      });
      if (e2) console.error("[whatsapp-meta] qualidade: não registrei", n.phone_number_id, e2.message);
    }
    const p = comercialPausado(qualidade, n.pausa_qualidade, !!n.comercial_pausado);
    mapa.set(String(n.phone_number_id), {
      rotulo: String(n.rotulo ?? n.phone_number_id), qualidade, limite, erro,
      pausado: p.pausado, motivo: p.motivo, lida_em: lidaEm,
    });
  }
  return mapa;
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const informado = req.headers.get("X-Cron-Secret") ?? url.searchParams.get("secret");

  // FECHA quando o segredo não existe. Aqui vale dobrado: a forma errada
  // abriria uma função que manda WhatsApp para a base de clientes.
  if (!SEGREDO) {
    console.error("[portaria] CRON_SECRET não configurado — recusando por precaução.");
    return json({ error: "CRON_SECRET não está configurado neste projeto." }, 500);
  }
  if (informado !== SEGREDO) return json({ error: "segredo inválido ou ausente" }, 401);

  // Ensaio: monta o payload EXATO e devolve, sem enviar e sem gravar. É com ele
  // que se compara o que sai daqui com os exemplos aprovados na Meta.
  const ensaio = url.searchParams.get("ensaio") === "1";

  // ── Teste de fumaça ─────────────────────────────────────────────────────
  //
  // ⚠️ O ensaio para ANTES de falar com a Meta — de propósito, para não gastar
  // mensagem nem depender do token. O efeito colateral é que ele não prova o
  // token, e um token errado só apareceria no primeiro envio a um cliente.
  //
  // Este modo manda `hello_world` (o template que a Meta já entrega aprovado em
  // toda conta) para um número escolhido, sem tocar na fila nem no log. É a
  // única coisa aqui que envia sem passar pela `carbo_msg_fila`, e por isso é
  // limitada a ESSE template: mesmo com o segredo em mãos, o mais que se
  // consegue é um "Hello World".
  // ── `?conferir=1` — os modelos e os números, sem mandar nada ─────────────
  //
  // Pedido do dono do processo em 20/11/2026: "ver os modelos certinho para
  // sair corretamente". Para cada etapa ligada à Meta (ou só as que começam
  // com `&etapa=`), lê o modelo APROVADO na Meta e compara com o que o envio
  // vai mandar: status, idioma, variáveis, cabeçalho, botão, rodapé e o texto
  // do espelho. E relê a nota de cada número. Não envia e não grava nada além
  // da nota dos números.
  if (url.searchParams.get("conferir") === "1") {
    if (!TOKEN) return json({ error: "Falta o secret WHATSAPP_ACCESS_TOKEN." }, 500);
    const prefixo = url.searchParams.get("etapa") ?? "";
    const { data: tpls, error: eTpl } = await supabase.from("carbo_msg_templates")
      .select("etapa, ativo, texto, meta_template_nome, meta_idioma, meta_variaveis, meta_status, meta_botao_url_de, numero_id")
      .eq("canal_envio", "meta").like("etapa", `${prefixo}%`).order("etapa");
    if (eTpl) return json({ error: `templates: ${eTpl.message}` }, 500);

    const modelos = [];
    const contas = await contasDosNumeros();
    for (const t of tpls ?? []) {
      let meta: TemplateMeta | null = null;
      let erroMeta: string | null = null;
      // ⚠️ O modelo é procurado na conta do NÚMERO da etapa — com duas contas,
      // procurar sempre na CarboZé diria "não existe" para modelo da Carboflix.
      const waba = contas.get(String(t.numero_id || PHONE_ID_SERVICO)) ?? WABA_ID;
      if (t.meta_template_nome) {
        const r = await graphGet(`${waba}/message_templates?name=${encodeURIComponent(t.meta_template_nome)}`
          + "&fields=name,status,language,category,parameter_format,quality_score,components&limit=50");
        if (!r.ok) erroMeta = `meta ${r.json?.error?.code ?? r.status}: ${r.json?.error?.message ?? "sem resposta"}`;
        meta = ((r.json?.data ?? []) as TemplateMeta[]).find((m) =>
          m.name === t.meta_template_nome && (!t.meta_idioma || m.language === t.meta_idioma)) ?? null;
      }
      const c = conferirTemplate(t as TemplateNosso, meta);
      if (erroMeta) { c.problemas.unshift(`não consegui ler o modelo na Meta (${erroMeta})`); c.ok = false; }
      if (t.meta_template_nome) {
        const fora = await modeloCabe(supabase, String(t.numero_id || PHONE_ID_SERVICO), t.meta_template_nome);
        if (fora) { c.problemas.unshift(fora); c.ok = false; }
      }
      // A régua de recompra precisa do link: sem ele a fila SEGURA (nunca sai
      // sem link), e isso tem de aparecer aqui, não no dia do envio.
      if (t.etapa.startsWith("recompra_")) {
        const m = montarPayload("5500900000001", String(t.meta_template_nome ?? ""), t.meta_idioma ?? "pt_BR",
          (t.meta_variaveis ?? []) as VarTemplate[], { primeiro_nome: "Ana" }, t.meta_botao_url_de);
        if (m.faltando.length) { c.problemas.push(`sem valor para ${m.faltando.join(", ")} (cadastre o link)`); c.ok = false; }
        else c.avisos.push(`sai com o link ${m.valores.link_checkout}`);
      }
      modelos.push({ ativo: t.ativo, numero_id: t.numero_id, conta: waba, ...c });
    }
    const numeros = await estadoDosNumeros(true);
    return json({
      ok: modelos.every((m) => m.ok),
      modelos_com_problema: modelos.filter((m) => !m.ok).length,
      modelos: modelos.length,
      numeros: Object.fromEntries(numeros),
      detalhe: modelos,
    });
  }

  // ── `?modelos=1` — relê da Meta os modelos de CADA conta do cadastro ────
  //
  // É o que mantém `carbo_wa_modelos_meta` (que modelo existe em que conta)
  // em dia: modelo novo criado na Meta só pode sair depois desta leitura. A
  // conta só é regravada se foi lida INTEIRA — leitura pela metade apagaria do
  // catálogo modelo que existe. Não envia nada.
  if (url.searchParams.get("modelos") === "1") {
    if (!TOKEN) return json({ error: "Falta o secret WHATSAPP_ACCESS_TOKEN." }, 500);
    const contas = [...new Set([...(await contasDosNumeros()).values()])];
    if (!contas.length) contas.push(WABA_ID);
    const resultado: Record<string, unknown> = {};
    let tudoOk = true;
    for (const waba of contas) {
      const lido = await lerModelosDaConta(waba);
      if (!lido.ok) {
        tudoOk = false;
        resultado[waba] = { ok: false, erro: lido.erro,
          ...(ehFaltaDePermissao(lido.codigo, lido.mensagem) ? { como_resolver: COMO_DAR_A_CONTA } : {}) };
        continue;
      }
      const { data, error } = await supabase.rpc("carbo_wa_modelos_meta_gravar", {
        p_waba: waba,
        p_modelos: lido.modelos.map((m) => ({ ...m, componentes: m.componentes })),
      });
      if (error) { tudoOk = false; resultado[waba] = { ok: false, erro: `gravar: ${error.message}` }; continue; }
      resultado[waba] = { ok: true, ...data,
        modelos: lido.modelos.map((m) => `${m.nome} (${m.idioma}, ${m.categoria ?? "?"}, ${m.status ?? "?"})`) };
    }
    return json({ ok: tudoOk, contas: resultado }, tudoOk ? 200 : 502);
  }

  const teste = url.searchParams.get("teste");
  if (teste) {
    const numero = normalizarBR(teste);
    if (!numero) return json({ error: `número inválido: ${teste}` }, 400);
    if (!TOKEN) {
      return json({
        error: "Falta o secret WHATSAPP_ACCESS_TOKEN.",
        como_resolver: "Supabase > Edge Functions > Secrets > WHATSAPP_ACCESS_TOKEN.",
      }, 500);
    }
    // ⚠️ `&numero_id=` existe para PROVAR que um número novo fala ANTES de
    // ligar a etapa dele. Sem isso, a primeira mensagem pelo CarboZé Clube
    // seria uma oferta real para um cliente real — e descobrir ali que o
    // número não está registrado é descobrir tarde.
    const phoneTeste = url.searchParams.get("numero_id") || PHONE_ID_SERVICO;

    // ── `&etapa=` — a mensagem DE VERDADE, para UM número ────────────────
    //
    // Pedido do dono do processo em 02/10/2026: *"quero enviar a primeira
    // mensagem para meu número pessoal para a tela desbloquear aqui para eu
    // dar o treinamento ao time de atendimento"*.
    //
    // ⚠️ `hello_world` NÃO serve para isso: o time precisa ver o que o CLIENTE
    // vê, e precisa de uma conversa de verdade na caixa do Clube para treinar
    // a resposta com o link. Um teste que não parece com o real treina para o
    // que não vai acontecer.
    //
    // ⚠️ E ele passa pelo `montarPayload` REAL, não por um corpo montado à
    // mão: é assim que este modo também testa as variáveis nomeadas, o
    // `fallback` e o idioma. Teste que usa outro caminho que o da produção
    // prova o caminho errado.
    //
    // ⚠️ A TRAVA CONTINUA SENDO FORTE: só template que existe em
    // `carbo_msg_templates` E está `APPROVED`. Mesmo com o segredo em mãos, o
    // mais que se consegue é mandar uma mensagem NOSSA, já aprovada, para um
    // número por vez — nunca texto livre, nunca template arbitrário.
    // ── `&modelo=<nome>` — um modelo da CONTA do número, por nome ────────
    //
    // Para número que não tem etapa nenhuma (o Grupo Carbo, 29/11/2026): manda
    // o modelo `<nome>` pelo `&numero_id=` (obrigatório) para UM celular, e a
    // resposta de quem recebe cai na caixa daquele número em Conversas.
    //
    // ⚠️ O modelo é LIDO da Meta na conta do número antes de sair — é isso que
    // prova que o token alcança a conta (erro de permissão volta com o
    // remédio) e que dá o texto do balão. E passa pela MESMA regra do envio de
    // verdade (`carbo_wa_modelo_cabe`): modelo de outra conta é recusado.
    // ⚠️ Só modelo SEM variável: o teste não inventa valor para o cliente ler.
    const modeloTeste = url.searchParams.get("modelo");
    if (modeloTeste) {
      const numeroId = url.searchParams.get("numero_id");
      if (!numeroId) return json({ error: "&modelo= exige &numero_id= (por qual número sai)" }, 400);
      const { data: cad, error: eCad } = await supabase.from("carbo_wa_numeros")
        .select("phone_number_id, rotulo, ativo, waba_id").eq("phone_number_id", numeroId).maybeSingle();
      if (eCad) return json({ error: `cadastro de números: ${eCad.message}` }, 500);
      if (!cad) return json({ error: `o número ${numeroId} não está em carbo_wa_numeros` }, 400);
      const waba = String(cad.waba_id || WABA_ID);

      const r = await graphGet(`${waba}/message_templates?name=${encodeURIComponent(modeloTeste)}`
        + "&fields=id,name,status,language,category,components&limit=50");
      if (!r.ok) {
        return json({
          error: `não consegui ler o modelo na conta ${waba}`,
          meta: `${r.json?.error?.code ?? r.status}: ${r.json?.error?.message ?? "sem resposta"}`,
          ...(ehFaltaDePermissao(r.json?.error?.code, r.json?.error?.message) ? { como_resolver: COMO_DAR_A_CONTA } : {}),
        }, 502);
      }
      const achados = ((r.json?.data ?? []) as unknown[]).map(modeloDaMeta)
        .filter((x): x is ModeloDaMeta => !!x && x.nome === modeloTeste);
      const idiomaPedido = url.searchParams.get("idioma");
      const mod = achados.find((x) => !idiomaPedido || x.idioma === idiomaPedido) ?? null;
      if (!mod) {
        const fora = await modeloCabe(supabase, numeroId, modeloTeste);
        return json({ error: `o modelo ${modeloTeste} não existe na conta ${waba} (${cad.rotulo})`, detalhe: fora }, 400);
      }
      // O catálogo aprende o que acabou de ler (status e texto atuais).
      const { error: eCat } = await supabase.from("carbo_wa_modelos_meta").upsert({
        waba_id: waba, nome: mod.nome, idioma: mod.idioma, categoria: mod.categoria, status: mod.status,
        meta_template_id: mod.id, texto: mod.texto, tem_variaveis: mod.tem_variaveis,
        componentes: mod.componentes, origem: "meta", lido_em: new Date().toISOString(),
      }, { onConflict: "waba_id,nome,idioma" });
      if (eCat) console.error("[whatsapp-meta] catálogo não atualizado:", eCat.message);

      if (mod.status !== "APPROVED") return json({ error: `o modelo ${mod.nome} está ${mod.status ?? "sem status"} na Meta` }, 400);
      if (mod.tem_variaveis) return json({ error: `o modelo ${mod.nome} tem variáveis — o teste por nome só manda modelo sem variável` }, 400);
      const fora = await modeloCabe(supabase, numeroId, mod.nome);
      if (fora) return json({ error: "modelo de outra conta", detalhe: fora }, 400);

      const corpo = {
        messaging_product: "whatsapp", recipient_type: "individual",
        to: numero, type: "template",
        template: { name: mod.nome, language: { code: mod.idioma } },
      };
      const rr = await enviar(corpo, numeroId);
      const okk = rr.status >= 200 && rr.status < 300;
      const wamid = rr.json?.messages?.[0]?.id ?? null;
      const waId = rr.json?.contacts?.[0]?.wa_id ?? numero;
      let gravado: string | null = null;
      if (okk && wamid) {
        const { error: erroMsg } = await supabase.from("carbo_wa_mensagens").upsert({
          wamid, wa_id: waId, numero_id: numeroId, direcao: "saida", tipo: "template",
          texto: mod.texto || `[modelo ${mod.nome}]`,
          ocorrido_em: new Date().toISOString(), payload: corpo,
        }, { onConflict: "wamid" });
        if (erroMsg) gravado = `a mensagem FOI enviada, mas não entrou na conversa: ${erroMsg.message}`;
      }
      return json({
        ok: okk && !gravado, modo: "modelo por nome, para um número",
        numero: `${cad.rotulo} (${numeroId})`, conta: waba, modelo: mod.nome, idioma: mod.idioma,
        para: numero, status: rr.status, wamid, wa_id: rr.json?.contacts?.[0]?.wa_id ?? null,
        erro: okk ? gravado : detalheDoErro(rr.json),
        ...(!okk && ehFaltaDePermissao(rr.json?.error?.code, rr.json?.error?.message) ? { como_resolver: COMO_DAR_A_CONTA } : {}),
        nota: okk ? `A conversa já aparece na caixa ${cad.rotulo}. Responda do celular: a resposta entra lá e abre a janela de 24 h.` : null,
      }, okk ? 200 : 502);
    }

    const etapaTeste = url.searchParams.get("etapa");
    if (etapaTeste) {
      const { data: tpl } = await supabase.from("carbo_msg_templates")
        // ⚠️ `texto` ESTAVA FALTANDO AQUI, e o balão foi gravado VAZIO — "aviso
        // automático" sem uma linha de mensagem. Campo que a função passou a
        // LER tem de atravessar o `select`; é a mesma família do `map` do
        // `Vendas.tsx` que descartava `discount_amount`.
        .select("etapa, texto, meta_template_nome, meta_idioma, meta_variaveis, meta_status, meta_botao_url_de, numero_id")
        .eq("etapa", etapaTeste).maybeSingle();

      if (!tpl) return json({ error: `etapa desconhecida: ${etapaTeste}` }, 400);
      if (tpl.meta_status !== "APPROVED" || !tpl.meta_template_nome) {
        return json({
          error: `a etapa ${etapaTeste} não tem template aprovado na Meta`,
          meta_status: tpl.meta_status, meta_template_nome: tpl.meta_template_nome,
        }, 400);
      }

      // O nome de quem recebe vem do `&nome=`, porque não há pedido nenhum por
      // trás de um teste — e `primeiro_nome` é a variável do `recompra_lembrete`.
      const nomeTeste = url.searchParams.get("nome") || "Lucas Padilha";
      const linhaFalsa: Record<string, unknown> = {
        nome: nomeTeste,
        primeiro_nome: String(nomeTeste).trim().split(" ")[0],
      };
      // ⚠️ O CARRINHO pede três variáveis que não existem sem um checkout por
      // trás — e sem elas o teste seria recusado com "faltam variáveis", que
      // está certo para a fila e errado para treinar. Os exemplos são COERENTES
      // entre si (o kit, o preço e o link do MESMO kit a preço cheio), para o
      // clique levar ao que a mensagem diz. `&produtos=`, `&valor=` e `&link=`
      // trocam qualquer um. Valor de exemplo aqui é seguro: este modo nunca
      // grava em `carbo_msg_envios`, então não ocupa a vaga de carrinho nenhum.
      // A régua de 7 dias pede o link do checkout. Ele mora na reserva da
      // variável (`carbo_recompra_definir_link`); `&link=` permite treinar
      // antes de o link estar cadastrado.
      if (etapaTeste.startsWith("recompra_") && url.searchParams.get("link")) {
        linhaFalsa.link_checkout = url.searchParams.get("link");
      }
      if (etapaTeste.startsWith("carrinho_")) {
        linhaFalsa.produtos = url.searchParams.get("produtos") || "CarboZé Kit 5 Frascos 100ml";
        linhaFalsa.valor = url.searchParams.get("valor") || "149";
        linhaFalsa.link_carrinho = url.searchParams.get("link") || "https://payt.site/gGCmnnL";
      }
      // Qualquer variável pode ser dada pelo próprio nome da coluna
      // (`&link_rastreio=…`) — é assim que se treina o disparo pontual, cujas
      // variáveis não existem sem um pedido por trás.
      for (const v of (tpl.meta_variaveis ?? []) as VarTemplate[]) {
        const dado = url.searchParams.get(v.de);
        if (dado) linhaFalsa[v.de] = dado;
      }
      const m = montarPayload(
        numero, tpl.meta_template_nome, tpl.meta_idioma ?? "pt_BR",
        (tpl.meta_variaveis ?? []) as any, linhaFalsa, tpl.meta_botao_url_de,
      );
      // ⚠️ Variável obrigatória faltando SEGURA, e diz qual. É a mesma regra da
      // fila — a Meta recusa parâmetro vazio com 132000, e mandar assim seria
      // treinar o time com um erro.
      if (m.faltando.length) {
        return json({ error: "faltam variáveis", faltando: m.faltando }, 400);
      }
      // ⚠️ O número sai do CADASTRO da etapa, não do `&numero_id=`: a mensagem
      // de teste tem de chegar pelo MESMO número por onde a de verdade vai
      // chegar, senão o treinamento acontece numa caixa e a operação em outra.
      const fora = await modeloCabe(supabase, String(tpl.numero_id || phoneTeste), tpl.meta_template_nome);
      if (fora) return json({ error: "modelo de outra conta", detalhe: fora }, 400);
      const rr = await enviar(m.body, tpl.numero_id || phoneTeste);
      const okk = rr.status >= 200 && rr.status < 300;
      const wamidTeste = rr.json?.messages?.[0]?.id ?? null;
      const waIdTeste  = rr.json?.contacts?.[0]?.wa_id ?? numero;

      // ── A mensagem enviada PRECISA aparecer na conversa ──────────────────
      //
      // ⚠️ Sem isto a tela mostrava a conversa com a RESPOSTA do cliente e sem
      // a oferta que a provocou — e treinar o time numa conversa a que falta o
      // que NÓS dissemos é treinar para ler pela metade. O dono do processo
      // apontou no primeiro teste: *"ao enviar já tem que gerar a conversa aqui
      // dos clientes, já com a mensagem que foi enviada que é o template"*.
      //
      // ⚠️ VAI PARA `carbo_wa_mensagens`, NUNCA para `carbo_msg_envios`. A PK
      // daquela é `(bling_id, etapa)` — "uma mensagem por etapa por pedido,
      // PARA SEMPRE" —, então um teste precisaria inventar um `bling_id`, e o
      // inventado BLOQUEARIA o envio real daquele pedido mais tarde. Teste que
      // consome a vaga do que ele está testando é pior que teste nenhum.
      //
      // No envio de VERDADE o balão vem do outro ramo da `carbo_wa_conversas`
      // (`carbo_msg_envios`), que o laço da fila grava com wamid, wa_id e
      // `numero_id`. São duas origens para a mesma linha do tempo, e isso já
      // era assim antes desta mudança.
      if (okk && wamidTeste) {
        // O texto renderizado sai do MESMO `valores` que montou o envio — e
        // não de uma segunda substituição aqui, que divergiria no dia em que
        // alguém mudasse o formato de uma variável.
        let textoRenderizado = String(tpl.texto ?? "");
        for (const [chave, valor] of Object.entries(m.valores ?? {})) {
          textoRenderizado = textoRenderizado.split(`{{${chave}}}`).join(valor);
        }
        // ⚠️ TEXTO VAZIO NÃO VIRA BALÃO MUDO. `carbo_msg_templates.texto` é o
        // espelho de conferência do que a Meta aprovou; se ele estiver em
        // branco, gravar assim produz exatamente o defeito que isto conserta —
        // um balão sem mensagem, que se lê como "o sistema perdeu o conteúdo".
        // Melhor dizer o que falta.
        if (!textoRenderizado.trim()) {
          return json({
            ok: false, etapa: etapaTeste, wamid: wamidTeste,
            erro: "A mensagem FOI enviada ao cliente, mas `carbo_msg_templates.texto` está vazio para esta etapa — o balão ficaria sem conteúdo na tela.",
            como_resolver: "Preencha o `texto` da etapa com o corpo aprovado na Meta (ele é espelho de conferência, não é o que sai) e dispare de novo.",
          }, 500);
        }
        const { error: erroMsg } = await supabase.from("carbo_wa_mensagens").upsert({
          wamid: wamidTeste,
          wa_id: waIdTeste,
          numero_id: tpl.numero_id || phoneTeste,
          direcao: "saida",
          tipo: "template",
          texto: textoRenderizado,
          // ⚠️ `sobre_a_etapa` NÃO EXISTE em `carbo_wa_mensagens` — ela é
          // DERIVADA na `carbo_wa_conversas`, a partir de `carbo_msg_envios`
          // pelos `lateral`. Eu a escrevi aqui achando que era coluna, e o
          // `42703` não apareceria na tela: o insert falhava, o `console.error`
          // engolia, e o balão simplesmente não era gravado. Coluna suposta é
          // a mesma doença de perguntar à migração em vez de ao banco.
          //
          // Consequência aceita: no TESTE o rótulo fica "aviso automático", sem
          // o nome da etapa. No envio REAL o balão vem do outro ramo da view
          // (`carbo_msg_envios`, que TEM `etapa`) e sai "automático · recompra".
          ocorrido_em: new Date().toISOString(),
          payload: m.body,
        }, { onConflict: "wamid" });
        // ⚠️ Falha aqui NÃO é silenciosa: a mensagem foi para o cliente e a
        // tela ficaria sem ela, que é exatamente o defeito que isto conserta.
        // ⚠️ E a falha passa a APARECER na resposta, não só no console. Foi o
        // `console.error` que escondeu o `42703` acima: a chamada devolvia
        // `ok: true` e a conversa ficava sem o balão, com tudo parecendo certo.
        if (erroMsg) {
          return json({
            ok: false, etapa: etapaTeste, wamid: wamidTeste,
            erro: "A mensagem FOI enviada ao cliente, mas não consegui gravá-la na conversa.",
            detalhe: erroMsg.message,
          }, 500);
        }
      }

      return json({
        ok: okk, modo: "mensagem REAL para um número", etapa: etapaTeste,
        template: tpl.meta_template_nome, numero_id: tpl.numero_id,
        para: numero, status: rr.status,
        wamid: wamidTeste,
        wa_id: rr.json?.contacts?.[0]?.wa_id ?? null,
        erro: okk ? null : detalheDoErro(rr.json),
        // ⚠️ A conversa JÁ aparece (o balão do template foi gravado), mas o
        // CAMPO DE RESPOSTA só libera quando o cliente escrever: a janela de
        // 24 h da Meta abre com a mensagem DELE, não com a nossa. São duas
        // coisas diferentes, e confundi-las faz alguém achar que a tela quebrou.
        nota: okk
          ? "O balão do template já está na conversa. O campo de resposta só libera quando o cliente RESPONDER — a janela de 24 h abre com a mensagem dele, não com a nossa."
          : null,
      }, 200);
    }

    const r = await enviar({
      messaging_product: "whatsapp", recipient_type: "individual",
      to: numero, type: "template",
      template: { name: "hello_world", language: { code: "en_US" } },
    }, phoneTeste);
    const ok = r.status >= 200 && r.status < 300;
    return json({
      ok, teste: numero, status: r.status,
      wamid: r.json?.messages?.[0]?.id ?? null,
      // O wa_id é a informação que interessa aqui: se ele voltar diferente do
      // que mandamos, é o 9º dígito, e é ELE que vale nos próximos envios.
      wa_id: r.json?.contacts?.[0]?.wa_id ?? null,
      ...(ok ? {} : { erro: detalheDoErro(r.json), codigo: r.json?.error?.code ?? null }),
    }, ok ? 200 : 502);
  }

  // ⚠️ A fila vem ANTES da checagem do token, de propósito. Sem nada a enviar,
  // não há configuração faltando: há nada a fazer. Ao contrário, isto devolveria
  // 500 a cada minuto por falta de um secret que ainda não é necessário — 1440
  // falhas por dia num lugar que ninguém abre.
  // ── O código do pedido (CZ…) nasce ANTES de a fila ser lida ─────────────
  //
  // ⚠️ Medido em 19/10/2026: 116 avisos de "confirmado" nunca saíram, e nos 116
  // o código chegou em ATÉ 5 MIN. O código vem de um cron de 2 min; o card fica
  // em "confirmado" só até a NF, que às vezes sai antes disso. Esta rodada
  // segurava ("esperando: pedido"), o código chegava, e na rodada seguinte o
  // card já estava em "NF emitida" — a etapa não é mais oferecida e o cliente
  // nunca recebia a confirmação.
  //
  // A função é idempotente e trava a sequência por advisory lock, então rodar
  // aqui e no cron não duplica número. Falhar aqui não impede o envio: o pior
  // caso é o de antes (espera o cron).
  const { error: errCodigo } = await supabase.rpc("carbo_gerar_codigos_pedido");
  if (errCodigo) console.error("[whatsapp-meta] código do pedido não gerado:", errCodigo.message);

  // A nota dos números (relida a cada 15 min). Nunca derruba a rodada.
  let numerosEstado = new Map<string, EstadoNumero>();
  try { numerosEstado = await estadoDosNumeros(false); }
  catch (e) { console.error("[whatsapp-meta] qualidade:", (e as Error).message); }

  const { data: filaEsteira, error } = await supabase
    .from("carbo_msg_fila").select("*")
    .eq("canal_envio", "meta")
    .order("prioridade", { ascending: true })
    .limit(LEITURA);
  if (error) return json({ error: `fila: ${error.message}` }, 500);
  let fila = (filaEsteira ?? []) as LinhaFila[];

  // ── Disparo PONTUAL para uma lista escolhida (20261194) ─────────────────
  //
  // Mensagem que não nasce de etapa nenhuma (o aviso aos pedidos atrasados):
  // a lista mora em `carbo_msg_disparo`, e a view devolve só o que ainda não
  // saiu, com o template ligado e aprovado. Entra DEPOIS da fila, então os
  // avisos do pedido nunca esperam por ela, e passa pelo MESMO laço abaixo —
  // registro antes da chamada, `pendente` no que é transitório, o `wa_id`
  // conhecido, o TETO e a pausa. `dados` vira coluna da linha (o rastreio, o
  // link), e nunca pisa nas colunas da view.
  //
  // ⚠️ Falha aqui NÃO derruba a fila da esteira: o aviso do pedido vale mais
  // que o disparo. Tabela ausente (front antes do SQL) nem vira log.
  const { data: disparo, error: errDisparo } = await supabase
    .from("carbo_msg_disparo_fila").select("*").limit(LEITURA);
  if (errDisparo) {
    if (errDisparo.code !== "PGRST205" && errDisparo.code !== "42P01") {
      console.error("[whatsapp-meta] disparo pontual ilegível:", errDisparo.message);
    }
  } else if (disparo?.length) {
    fila = fila.concat(disparo.map((r: any) => ({ ...(r.dados ?? {}), ...r }) as LinhaFila));
  }

  if (!fila.length) return json({ ok: true, fila: 0, nota: "nada a avisar pela Meta" });
  // ── O código CZ que acabou de nascer ainda não está no cartão (30/12/2026) ──
  //
  // Medido: 194 de 1.200 "Pedido confirmado" em 7 dias ficaram em "esperando:
  // pedido". Desde que a Esteira virou tabela (20261157), o código gerado acima
  // só chega ao cartão quando o robô o recalcula, um minuto depois; se nesse
  // minuto a nota sai, o card muda de etapa e a confirmação nunca mais é
  // oferecida. Aqui o código é lido direto de onde nasce, na mesma rodada.
  // ⚠️ Só as etapas do pedido: no carrinho e no aviso de pagamento o `bling_id`
  // é outro id. Falhar aqui não impede nada: o aviso espera, como esperava.
  {
    const DO_PEDIDO = new Set(["confirmado", "nf_emitida", "etiqueta", "em_transito", "saiu_entrega", "entregue"]);
    const semCodigo = fila.filter((l) => DO_PEDIDO.has(l.etapa) && !String(l.pedido_codigo ?? "").trim());
    if (semCodigo.length) {
      const ids = [...new Set(semCodigo.map((l) => l.bling_id))];
      const { data: cods, error: errCods } = await supabase
        .from("carbo_pedido_codigo").select("bling_id, codigo").in("bling_id", ids);
      if (errCods) console.error("[whatsapp-meta] código do pedido ilegível:", errCods.message);
      const porId = new Map<number, string>();
      for (const c of (cods ?? []) as Array<{ bling_id: number; codigo: string | null }>) {
        if (c.codigo) porId.set(Number(c.bling_id), c.codigo);
      }
      for (const l of semCodigo) {
        const codigo = porId.get(Number(l.bling_id));
        if (codigo) { l.pedido_codigo = codigo; l.pedido = codigo; }
      }
    }
  }


  if (!TOKEN) {
    return json({
      error: "Há mensagens na fila da Meta, mas falta o secret WHATSAPP_ACCESS_TOKEN.",
      fila: fila.length,
      como_resolver: "Supabase > Edge Functions > Secrets > WHATSAPP_ACCESS_TOKEN = token permanente do usuário do sistema.",
    }, 500);
  }

  const agora = Date.now();
  const resultados: unknown[] = [];
  let enviados = 0, falhas = 0, adiados = 0, semFone = 0, segurados = 0;
  // Quantas chegaram à Meta (ou chegariam, no ensaio). É ISTO que o TETO mede.
  let tentativas = 0;

  // ── O número que o WhatsApp usa, não o que está no cadastro ─────────────
  //
  // ⚠️ Medido no primeiro teste: mandamos 5584987346304 e a Meta respondeu
  // `wa_id: 558487346304` — o mesmo assinante, sem o 9. No Brasil o 9º dígito
  // varia por DDD e por idade do cadastro, e a Meta normalmente resolve — mas
  // quando não resolve o retorno é 131026 ("número não tem WhatsApp") para um
  // número que tem, e a mensagem se perde com cara de cadastro errado.
  //
  // Então: se já falamos com esta pessoa antes, usamos o número que a PLATAFORMA
  // confirmou. Uma consulta para a rodada inteira, não uma por mensagem.
  const numeros = (fila as LinhaFila[])
    .map((l) => normalizarBR(l.telefone)).filter((n): n is string => !!n);
  const conhecidos = new Map<string, string>();
  if (numeros.length) {
    // ⚠️ Paginado: cada número tem uma linha por etapa por pedido, e 150
    // números passam das 1.000 linhas que o PostgREST devolve sem avisar.
    // Leitura que falha continua deixando o mapa vazio (manda o número do
    // cadastro, como sempre) — nunca derruba a rodada.
    let antigos: any[] = [];
    try {
      antigos = await lerPorIdsSemTeto<any, string>(numeros, (lote) => supabase
        .from("carbo_msg_envios").select("telefone,wa_id")
        .in("telefone", lote).not("wa_id", "is", null)
        .order("bling_id").order("etapa"));
    } catch (e) {
      console.error("[whatsapp-meta] wa_id conhecidos ilegível — segue com o número do cadastro:", (e as Error).message);
    }
    for (const a of antigos) {
      if (a.telefone && a.wa_id) conhecidos.set(String(a.telefone), String(a.wa_id));
    }
  }

  // ── A oferta é para a PESSOA, não para o pedido ─────────────────────────
  //
  // ⚠️ A régua de recompra tem uma linha por PEDIDO entregue, e a fila herda
  // isso. Medido em 05/10/2026, ao ligar: 321 ofertas para 296 pessoas — 25
  // receberiam a MESMA mensagem duas vezes, provavelmente no mesmo minuto, o
  // que lê como robô desgovernado e queima o número do Clube.
  //
  // A trava mora aqui, no ENVIO, e não na view: é o único lugar que sabe o que
  // JÁ SAIU nesta rodada (as duas linhas da mesma pessoa podem vir no mesmo
  // lote) e o que saiu em rodadas anteriores. A segunda vira `ignorado` com o
  // motivo escrito — fica auditável e o card dela anda para "Ofertado", que é
  // verdade: a pessoa foi ofertada, pelo outro pedido.
  //
  // ⚠️ Guarda o PEDIDO de cada oferta, não só o telefone, por causa do
  // `pendente`: oferta que a Meta devolveu com instabilidade volta à fila e é
  // tentada de novo. Ela tem de BLOQUEAR o outro pedido da mesma pessoa (senão
  // sai a do outro agora e a pendente depois — duas), e não pode bloquear a si
  // mesma (senão a nova tentativa vira "mesma pessoa" e nunca sai).
  const ofertadosRecompra = new Map<string, Set<number>>();
  /** A etapa que COMEÇA uma régua de recompra: a oferta antiga ou um Dia 1. */
  const iniciaRegua = (etapa: string) => etapa === "recompra" || /^recompra_[a-z]+_d1$/.test(etapa);
  const marcarOfertado = (fone: string, bling: number) => {
    const s = ofertadosRecompra.get(fone) ?? new Set<number>();
    s.add(bling);
    ofertadosRecompra.set(fone, s);
  };
  // ⚠️ Desde a régua de 7 dias (20261177) a trava vale para o que COMEÇA uma
  // régua — a oferta antiga (`recompra`) e o Dia 1 de cada fluxo —, e só
  // olha os últimos 10 dias (a régua dura 7). Antes ela olhava a vida
  // inteira, e quem recebeu uma oferta em outubro nunca mais entrava, nem
  // depois de comprar de novo: o PDF manda "comprou: reinicia o gatilho".
  // Os Dias 2 a 7 não passam por aqui: eles só existem depois do Dia 1 do
  // MESMO pedido.
  if (numeros.length && (fila as LinhaFila[]).some((l) => iniciaRegua(l.etapa))) {
    const limite = Date.now() - 10 * 86_400_000;
    const { data: jaRecompra } = await supabase
      .from("carbo_msg_envios").select("telefone, bling_id, status, enviado_em, etapa")
      .or("etapa.eq.recompra,etapa.like.recompra_*_d1").in("telefone", numeros)
      .in("status", ["enviado", "entregue", "lido", "erro", "pendente"]);
    for (const r of jaRecompra ?? []) {
      if (!r.telefone || !iniciaRegua(String(r.etapa))) continue;
      const recente = r.status === "pendente"
        || (r.enviado_em && new Date(r.enviado_em).getTime() >= limite);
      if (recente) marcarOfertado(String(r.telefone), Number(r.bling_id));
    }
  }
  const outroPedidoJaOfertado = (fone: string, bling: number) =>
    [...(ofertadosRecompra.get(fone) ?? [])].some((b) => b !== bling);

  // ── Linha já segurada pelo MESMO motivo não é regravada ─────────────────
  //
  // ⚠️ Medido em 19/10/2026: a fila tinha 34 linhas, TODAS seguradas, e cada
  // rodada as regravava com o mesmo valor — 34 UPDATEs por minuto em
  // `carbo_msg_envios`. Update idêntico continua sendo evento de Realtime, e
  // cada evento fazia toda aba aberta de Conversas e da Esteira recarregar.
  // Numa segunda de manhã isso somou com a consulta de 49 s da tela antiga e a
  // própria fila passou a estourar o timeout: com a fila em timeout NENHUM
  // aviso sai.
  //
  // Se esta leitura falhar o mapa fica vazio e a linha é regravada como antes —
  // o pior caso é o comportamento antigo, nunca uma linha deixar de ser segurada.
  const jaSeguradas = new Map<string, string>();
  const idsDaFila = [...new Set((fila as LinhaFila[]).map((l) => l.bling_id))];
  if (idsDaFila.length) {
    const { data: pend } = await supabase
      .from("carbo_msg_envios").select("bling_id, etapa, motivo")
      .eq("status", "pendente").in("bling_id", idsDaFila);
    for (const p of pend ?? []) jaSeguradas.set(`${p.bling_id}:${p.etapa}`, String(p.motivo ?? ""));
  }

  // ── "Não contatar": quem pediu para parar sai de TODA mensagem COMERCIAL ──
  //
  // ⚠️ Só o comercial (recompra e carrinho). Os avisos do pedido — NF, saiu
  // para entrega — são serviço que a pessoa comprou, e seguem.
  //
  // ⚠️ Se a lista NÃO puder ser lida, o comercial desta rodada é SEGURADO
  // (fica na fila, tenta no próximo minuto), nunca enviado sem a checagem: é
  // um pedido de privacidade, e "não consegui conferir" não autoriza mandar.
  // Inclui o intervalo entre o deploy e a migração 20261053, em que a tabela
  // ainda não existe.
  const ehComercial = (etapa: string) =>
    etapa === "recompra" || etapa.startsWith("recompra_") || etapa.startsWith("carrinho_");
  const naoContatar = new Set<string>();
  let listaNaoContatarOk = true;
  if ((fila as LinhaFila[]).some((l) => ehComercial(l.etapa))) {
    const { data: bloqueados, error: errBloq } = await supabase
      .from("carbo_wa_nao_contatar").select("chave").is("removido_em", null);
    if (errBloq) {
      listaNaoContatarOk = false;
      console.error("[whatsapp-meta] lista não contatar ilegível — comercial segurado:", errBloq.message);
    }
    for (const b of bloqueados ?? []) if (b.chave) naoContatar.add(String(b.chave));
  }
  let naoContatados = 0;
  let pausadosQualidade = 0;
  // Uma pergunta ao banco por par (número, modelo), não por linha.
  // ⚠️ Modelo que o catálogo AINDA não conhece (criado na Meta depois da
  // última leitura) é procurado na conta do número UMA vez e entra no
  // catálogo; só então a pergunta é refeita. Sem isto, todo modelo novo
  // ficaria preso até alguém rodar `?modelos=1`.
  const perguntar = cacheDeModelos(supabase);
  const contasDaRodada = await contasDosNumeros();
  const procurados = new Map<string, Promise<string | null>>();
  const cabeNoNumero = (numeroId: string, nome: string): Promise<string | null> => {
    const k = `${numeroId}|${nome}`;
    if (!procurados.has(k)) procurados.set(k, (async () => {
      const fora = await perguntar(numeroId, nome);
      if (!fora || !fora.includes("não está no catálogo")) return fora;
      const waba = contasDaRodada.get(numeroId);
      if (!waba || !TOKEN) return fora;
      const r = await graphGet(`${waba}/message_templates?name=${encodeURIComponent(nome)}`
        + "&fields=id,name,status,language,category,components&limit=50");
      const achados = r.ok ? ((r.json?.data ?? []) as unknown[]).map(modeloDaMeta)
        .filter((x): x is ModeloDaMeta => !!x && x.nome === nome) : [];
      if (!achados.length) return fora;
      const { error } = await supabase.from("carbo_wa_modelos_meta").upsert(achados.map((m) => ({
        waba_id: waba, nome: m.nome, idioma: m.idioma, categoria: m.categoria, status: m.status,
        meta_template_id: m.id, texto: m.texto, tem_variaveis: m.tem_variaveis,
        componentes: m.componentes, origem: "meta", lido_em: new Date().toISOString(),
      })), { onConflict: "waba_id,nome,idioma" });
      if (error) { console.error("[whatsapp-meta] catálogo não atualizado:", error.message); return fora; }
      return await modeloCabe(supabase, numeroId, nome);
    })());
    return procurados.get(k)!;
  };

  // ── A transportadora registrou avaria? Então NÃO diz "foi entregue" (20261344) ──
  //
  // A transportadora marca avaria e, no mesmo rastreio, "entregue": o cliente
  // recebia o aviso de entrega, abria o rastreio e lia "produto avariado".
  // Antes de "saiu para entrega" e "entregue" o banco diz quem fica:
  //   segurar → `ignorado` com o motivo (uma pessoa trata; pode liberar na tela)
  //   esperar → `pendente`: a transportadora ainda não foi lida depois da entrega
  // ⚠️ Pergunta que falha deixa o aviso sair, como sempre saiu.
  const naoSaem = new Map<string, { acao: string; motivo: string }>();
  {
    const itens = (fila as LinhaFila[])
      .filter((l) => l.etapa === "saiu_entrega" || l.etapa === "entregue")
      .map((l) => ({ bling_id: l.bling_id, etapa: l.etapa }));
    if (itens.length) {
      const { data: ret, error: errConf } = await supabase.rpc("carbo_aviso_entrega_conferir", { p_itens: itens });
      if (errConf) console.error("[whatsapp-meta] conferência da transportadora falhou — avisos seguem:", errConf.message);
      for (const x of (Array.isArray(ret) ? ret : []) as Array<Record<string, unknown>>) {
        if (x?.acao === "segurar" || x?.acao === "esperar") {
          naoSaem.set(`${x.bling_id}:${x.etapa}`, { acao: String(x.acao), motivo: String(x.motivo ?? "") });
        }
      }
    }
  }
  let seguradosPelaTransp = 0;

  for (const l of fila as LinhaFila[]) {
    if (tentativas >= TETO) break;
    const normalizado = normalizarBR(l.telefone);
    const numero = normalizado ? (conhecidos.get(normalizado) ?? normalizado) : null;

    if (ehComercial(l.etapa)) {
      if (!listaNaoContatarOk) { segurados++; continue; }
      // ⚠️ Número com a nota caindo: o comercial ESPERA (não grava nada — a
      // linha volta na próxima rodada e sai quando a nota voltar). Dia 1 a 5
      // escorregam; Dia 6 e 7 têm dia FIXO e o que não couber não sai.
      const est = numerosEstado.get(String((l as any).numero_id ?? ""));
      if (est?.pausado) {
        pausadosQualidade++;
        resultados.push({ bling_id: l.bling_id, etapa: l.etapa, decisao: `pausada — ${est.motivo}` });
        continue;
      }
      const chave = chaveDoFone(numero ?? l.telefone);
      if (chave && naoContatar.has(chave)) {
        naoContatados++;
        if (!ensaio) {
          // ⚠️ O prefixo `não contatar:` é CONTRATO com a Esteira, que separa
          // estes cards dos sem telefone pelo início do motivo.
          await supabase.from("carbo_msg_envios").upsert({
            bling_id: l.bling_id, etapa: l.etapa, status: "ignorado", canal: "meta",
            numero_id: (l as any).numero_id ?? null,
            motivo: "não contatar: o cliente pediu para não receber mais mensagens",
            telefone: normalizado ?? l.telefone, enviado_em: new Date().toISOString(),
          });
        }
        resultados.push({ bling_id: l.bling_id, etapa: l.etapa, decisao: "ignorada — não contatar" });
        continue;
      }
    }

    if (!numero) {
      semFone++;
      if (!ensaio) {
        await supabase.from("carbo_msg_envios").upsert({
          bling_id: l.bling_id, etapa: l.etapa, status: "ignorado", canal: "meta",
          numero_id: (l as any).numero_id ?? null,
          motivo: `telefone inválido: ${l.telefone ?? "vazio"}`,
          telefone: l.telefone, enviado_em: new Date().toISOString(),
        });
      } else {
        resultados.push({ bling_id: l.bling_id, etapa: l.etapa,
                          decisao: "ignoraria — telefone inválido", telefone: l.telefone });
      }
      continue;
    }

    const fica = naoSaem.get(`${l.bling_id}:${l.etapa}`);
    if (fica) {
      const definitivo = fica.acao === "segurar";
      if (definitivo) seguradosPelaTransp++; else segurados++;
      if (!ensaio && (definitivo || jaSeguradas.get(`${l.bling_id}:${l.etapa}`) !== fica.motivo)) {
        await supabase.from("carbo_msg_envios").upsert({
          bling_id: l.bling_id, etapa: l.etapa, status: definitivo ? "ignorado" : "pendente", canal: "meta",
          numero_id: (l as any).numero_id ?? null,
          motivo: fica.motivo,
          telefone: normalizado,
        });
      }
      resultados.push({ bling_id: l.bling_id, etapa: l.etapa,
                        decisao: definitivo ? "seguraria" : "esperaria", motivo: fica.motivo });
      continue;
    }

    const montado = montarPayload(
      numero,
      String(l.meta_template_nome ?? ""),
      String(l.meta_idioma ?? "pt_BR"),
      (l.meta_variaveis ?? []) as VarTemplate[],
      l as unknown as Record<string, unknown>,
      l.meta_botao_url_de,
    );

    // ── Falta variável obrigatória: SEGURA, não manda torto ─────────────────
    //
    // ⚠️ `pendente` de propósito. A fila devolve a linha `pendente` na rodada
    // seguinte — é o mesmo mecanismo que faz o `atraso_min` funcionar. Gravar
    // 'erro' aqui tiraria o pedido da fila para sempre por causa de um dado que
    // chega dez minutos depois.
    if (!montado.body) {
      segurados++;
      const motivo = `esperando: ${montado.faltando.join(", ")}`;
      if (!ensaio && jaSeguradas.get(`${l.bling_id}:${l.etapa}`) !== motivo) {
        await supabase.from("carbo_msg_envios").upsert({
          bling_id: l.bling_id, etapa: l.etapa, status: "pendente", canal: "meta",
          numero_id: (l as any).numero_id ?? null,
          motivo,
          telefone: normalizado,
        });
      }
      resultados.push({ bling_id: l.bling_id, etapa: l.etapa,
                        decisao: "esperaria", faltando: montado.faltando });
      continue;
    }

    // ── O modelo é da CONTA do número? (20261207) ───────────────────────────
    //
    // ⚠️ Modelo pertence à conta (WABA). Etapa apontando para número de outra
    // conta a Meta recusaria com "template não encontrado", e `falhou` tiraria
    // a linha da fila para sempre. Aqui ela ESPERA (`pendente`), com o motivo
    // dito: corrigir o cadastro da etapa a solta na rodada seguinte.
    {
      const fora = await cabeNoNumero(String((l as any).numero_id || PHONE_ID_SERVICO), String(l.meta_template_nome ?? ""));
      if (fora) {
        segurados++;
        const motivo = `modelo de outra conta: ${fora}`.slice(0, 500);
        if (!ensaio && jaSeguradas.get(`${l.bling_id}:${l.etapa}`) !== motivo) {
          await supabase.from("carbo_msg_envios").upsert({
            bling_id: l.bling_id, etapa: l.etapa, status: "pendente", canal: "meta",
            numero_id: (l as any).numero_id ?? null, motivo, telefone: normalizado,
          });
        }
        resultados.push({ bling_id: l.bling_id, etapa: l.etapa, decisao: "esperaria — " + motivo });
        continue;
      }
    }

    // ── O atraso do template (pós-entrega são 180 min) ──────────────────────
    if (l.atraso_min > 0 && !ensaio) {
      const { data: ja } = await supabase.from("carbo_msg_envios")
        .select("detectado_em").eq("bling_id", l.bling_id).eq("etapa", l.etapa).maybeSingle();
      if (!ja) {
        adiados++;
        await supabase.from("carbo_msg_envios").upsert({
          bling_id: l.bling_id, etapa: l.etapa, status: "pendente", canal: "meta",
          numero_id: (l as any).numero_id ?? null,
          motivo: `aguardando ${l.atraso_min} min do template`, telefone: normalizado,
        });
        continue;
      }
      if (agora < new Date(ja.detectado_em).getTime() + l.atraso_min * 60_000) {
        adiados++; continue;
      }
    }

    if (iniciaRegua(l.etapa) && normalizado
        && outroPedidoJaOfertado(normalizado, Number(l.bling_id))) {
      if (!ensaio) {
        await supabase.from("carbo_msg_envios").upsert({
          bling_id: l.bling_id, etapa: l.etapa, status: "ignorado", canal: "meta",
          numero_id: (l as any).numero_id ?? null,
          motivo: "mesma pessoa já recebeu a oferta de recompra por outro pedido",
          telefone: normalizado, enviado_em: new Date().toISOString(),
        });
      }
      resultados.push({ bling_id: l.bling_id, etapa: l.etapa,
                        decisao: "ignorada — a pessoa já recebeu a oferta" });
      continue;
    }
    if (iniciaRegua(l.etapa) && normalizado) marcarOfertado(normalizado, Number(l.bling_id));

    tentativas++;
    if (ensaio) {
      resultados.push({
        bling_id: l.bling_id, etapa: l.etapa, template: l.meta_template_nome,
        para: numero, valores: montado.valores, payload: montado.body,
      });
      continue;
    }

    // ── Grava a intenção ANTES de chamar ────────────────────────────────────
    await supabase.from("carbo_msg_envios").upsert({
      bling_id: l.bling_id, etapa: l.etapa, status: "erro", canal: "meta",
      numero_id: (l as any).numero_id ?? null,
      motivo: "envio iniciado", telefone: normalizado, payload: montado.body,
    });

    try {
      // ⚠️ O número vem da FILA, que o resolve pelo cadastro da etapa. Decidir
      // aqui seria a quinta cópia da mesma pergunta.
      const { status, json: resposta } = await enviar(
        montado.body, (l as any).numero_id as string | null,
      );
      const ok = status >= 200 && status < 300;
      const wamid = resposta?.messages?.[0]?.id ?? null;
      // ⚠️ O `wa_id` é o número REAL na base do WhatsApp, e pode ser diferente
      // do que mandamos: no Brasil o 9º dígito varia por DDD e por idade do
      // cadastro. Guardar só o que enviamos é guardar o endereço que digitamos
      // em vez do que o carteiro usou.
      const waId = resposta?.contacts?.[0]?.wa_id ?? null;
      const codigo = resposta?.error?.code ?? null;
      // ⚠️ Temporário que sobreviveu às novas tentativas DENTRO da chamada
      // não é definitivo. `falhou` tira a linha da fila para sempre; `pendente`
      // a devolve na próxima rodada. Sem isto, um minuto ruim da Meta virava
      // "esta pessoa nunca recebe" (15 ofertas da recompra, 05/10/2026).
      const temporario = !ok && ehTransitorio(status, codigo);

      await supabase.from("carbo_msg_envios").upsert({
        bling_id: l.bling_id, etapa: l.etapa, canal: "meta",
        // ⚠️ POR QUAL NÚMERO saiu. Sem isto a `carbo_wa_conversas` não consegue
        // pôr a mensagem na caixa certa — e a resposta do cliente cairia na
        // conversa do outro número.
        numero_id: (l as any).numero_id ?? null,
        // `falhou` e não `erro`: a Meta respondeu, e o que ela disse está no
        // código. `erro` fica para o que nem chegou lá.
        status: ok ? "enviado" : temporario ? "pendente" : "falhou",
        motivo: ok ? null
          : temporario ? `meta ${codigo ?? status} — instabilidade da Meta, tenta de novo na próxima rodada`
          : `meta ${codigo ?? status}`,
        telefone: normalizado, wamid, wa_id: waId,
        erro_codigo: ok ? null : codigo,
        erro_detalhe: ok ? null : detalheDoErro(resposta),
        payload: montado.body, resposta,
        enviado_em: new Date().toISOString(),
      });

      if (ok) enviados++; else falhas++;
      resultados.push({ bling_id: l.bling_id, etapa: l.etapa, status, wamid,
                        ...(ok ? {} : { erro: detalheDoErro(resposta) }) });
    } catch (e) {
      falhas++;
      await supabase.from("carbo_msg_envios").upsert({
        bling_id: l.bling_id, etapa: l.etapa, status: "erro", canal: "meta",
        numero_id: (l as any).numero_id ?? null,
        motivo: String((e as Error)?.message ?? e).slice(0, 300),
        telefone: normalizado, payload: montado.body,
        enviado_em: new Date().toISOString(),
      });
    }

    await dormir(PAUSA_MS);
  }

  const resumo = {
    ok: true, ensaio, fila: fila.length,
    enviados, falhas, adiados, segurados, segurados_transportadora: seguradosPelaTransp, sem_telefone: semFone, nao_contatar: naoContatados,
    pausado_por_qualidade: pausadosQualidade,
    ...(ensaio ? { faria: resultados } : { resultados }),
  };
  console.log("[whatsapp-meta]", JSON.stringify({ ...resumo, faria: undefined }));
  return json(resumo);
});
