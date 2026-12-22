// ─────────────────────────────────────────────────────────────────────────────
// bling-contas-espelho — contas a RECEBER e a PAGAR do Bling 1 (matriz),
// espelhadas a cada 10 min em `bling_contas_receber` / `bling_contas_pagar`.
//
// É ACRÉSCIMO, de propósito (decisão do dono do processo, 21/10/2026: "não é
// para quebrar nada que funciona"):
//   • NÃO toca o `bling-sync` (a emissão de NF mora lá) nem as tabelas que as
//     telas já usam (`receivables`, `purchase_payables`). Grava só nas DUAS
//     tabelas espelho, que são dela.
//   • ⚠️ NUNCA RENOVA o token do Bling. O `refresh_token` é trocado a cada
//     renovação, e o `bling-sync` DESATIVA a integração quando a renovação
//     falha — duas funções renovando ao mesmo tempo seria a corrida que
//     derrubou o ML (`20260986`), e aqui ela derrubaria a EMISSÃO DE NF. Token
//     perto de vencer ⇒ esta rodada PULA (e diz isso no log); quem renova é o
//     `bling-sync`, como sempre foi. 401 do Bling ⇒ para, sem tentar renovar.
//   • Só LÊ do Bling. Quem escreve lá (a baixa) é a `bling-contas-baixar`.
//
// A listagem do Bling é magra (id, valor, contato, situação, vencimento). Saldo
// (baixa parcial), número do documento, histórico, conta financeira e os
// borderôs (a data de cada baixa) vêm do DETALHE (`/contas/<tipo>/<id>`).
//
// ⚠️ IGUAL AO BLING (22/12/2026, dono do processo: "o Bling é nossa fonte"). O
// detalhe era lido UMA vez (título novo ou que mudou de situação) e três coisas
// ficavam velhas para sempre:
//   • título EXCLUÍDO no Bling continuava no espelho — a listagem só acrescenta;
//   • segunda baixa parcial (a situação continua 3) não mudava o saldo daqui;
//   • título editado ou com a baixa refeita no Bling ficava com o dado antigo.
// Hoje cada rodada tem uma FILA DE RELEITURA (`planejarReleitura`): novo/mudou,
// nunca detalhado, fora da listagem completa (404 ⇒ `situacao = 'excluido'`),
// quitado sem data, e o resto em rodízio — em aberto a cada 30 min, histórico a
// cada 12 h. O custo por rodada é limitado (`DETALHES_POR_RODADA` e o tempo).
//
// Chamada pelo pg_cron com `X-Cron-Secret`. Ausência do segredo FECHA (500).
// ─────────────────────────────────────────────────────────────────────────────
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { baixaDoBordero, planejarReleitura, ultimoBordero, SITUACAO_EXCLUIDO, type LinhaEspelho } from "../_shared/blingContasRegra.ts";

const CRON_SECRET = Deno.env.get("CRON_SECRET");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BLING_API = "https://api.bling.com.br/Api/v3";

const MARGEM_TOKEN_MS = 10 * 60 * 1000;   // menos que isso para vencer: não usa
const DETALHES_POR_RODADA = 80;
const PAUSA_MS = 350;                     // o Bling aceita ~3 req/s
// ⚠️ ORÇAMENTO DE TEMPO. A função é morta em 150 s, e morta ela não grava o
// log — falharia CALADA. A 1ª rodada de verdade (21/10/2026) levou 128 s: 35
// páginas de listagem + 120 detalhes. Passou de 100 s, o detalhe para e o que
// faltou fica para a próxima rodada (é só uma fila que drena). O de RECEBER
// para mais cedo para sobrar tempo para a LISTAGEM do de pagar, que vem depois
// e não pode ser pulada (é ela que deixa o espelho em dia).
// (22/12/2026) Com a fila de releitura a rodada usa o tempo que tem: 50 s e
// 110 s para o detalhe, 62 s e 125 s para o borderô — o log sai antes dos 150 s.
const ORCAMENTO_MS: Record<"receber" | "pagar", number> = { receber: 50_000, pagar: 110_000 };
// A DATA DE PAGAMENTO mora no BORDERÔ da baixa (`GET /borderos/{id}`), não no
// título. Fase própria, depois do detalhe, com orçamento próprio: é uma fila
// que drena (~2.600 títulos quitados na 1ª vez) e não pode atrasar a listagem.
const ORCAMENTO_BORDERO_MS: Record<"receber" | "pagar", number> = { receber: 62_000, pagar: 125_000 };
const BORDEROS_POR_RODADA = 40;

const json = (status: number, obj: unknown) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Tipo = "receber" | "pagar";
const TABELA: Record<Tipo, string> = { receber: "bling_contas_receber", pagar: "bling_contas_pagar" };

class BlingRecusou extends Error { constructor(public status: number, msg: string) { super(msg); } }

async function blingGet(token: string, caminho: string, tentativa = 0): Promise<any> {
  const r = await fetch(`${BLING_API}${caminho}`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 429 && tentativa < 4) {
    await dormir(1000 * 2 ** tentativa);
    return blingGet(token, caminho, tentativa + 1);
  }
  if (!r.ok) {
    const corpo = await r.text().catch(() => "");
    throw new BlingRecusou(r.status, `Bling ${r.status} em ${caminho}: ${corpo.slice(0, 300)}`);
  }
  return r.json();
}

const dataOuNull = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && s !== "0000-00-00" ? s : null;
};
const numOuNull = (v: unknown): number | null => (v == null || v === "" || isNaN(Number(v)) ? null : Number(v));

// ⚠️ As colunas `bordero`/`bordero_em` nascem na 20261295. A função sobe pelo
// push e a migração pela integração, em instantes diferentes: sem as colunas a
// gravação inteira seria recusada e o espelho PARARIA. Recusou por causa delas
// ⇒ grava sem elas (a data de pagamento vai do mesmo jeito) e segue.
let guardaBordero = true;
async function gravarTitulo(db: any, tabela: string, id: number, campos: Record<string, unknown>, baixa: Record<string, unknown>) {
  const { bordero, bordero_em, ...resto } = baixa as { bordero?: unknown; bordero_em?: unknown } & Record<string, unknown>;
  if (guardaBordero && bordero !== undefined) {
    const { error } = await db.from(tabela).update({ ...campos, ...resto, bordero, bordero_em }).eq("bling_id", id);
    if (!error) return;
    if (!/bordero/i.test(error.message ?? "")) throw new Error(`gravar ${tabela} ${id}: ${error.message}`);
    guardaBordero = false;
  }
  const tudo = { ...campos, ...resto };
  if (!Object.keys(tudo).length) return;
  const { error } = await db.from(tabela).update(tudo).eq("bling_id", id);
  if (error) throw new Error(`gravar ${tabela} ${id}: ${error.message}`);
}

type Antes = { numero: string | null; contato_id: number | null; data_pagamento: string | null; bordero: number | null };
type Relido = { detalhados: number; excluidos_no_bling: number; borderos_lidos: number; erros: number; primeiro_erro: string | null; parou_por_tempo: boolean };

/**
 * Relê UM título no Bling (detalhe e, se a baixa é outra, o borderô) e grava.
 * A MESMA função serve à rodada de 10 min e ao mutirão — duas cópias da regra
 * fariam o mutirão gravar diferente do que a rodada grava depois.
 */
async function relerUm(db: any, token: string, tipo: Tipo, id: number, a: Antes | undefined,
                       podeTerSidoExcluido: boolean, rel: Relido, pausa: number) {
  const tabela = TABELA[tipo];
    await dormir(pausa);
    let d: any;
    try {
      d = (await blingGet(token, `/contas/${tipo}/${id}`))?.data ?? {};
    } catch (e) {
      if (e instanceof BlingRecusou && e.status === 401) throw e;   // token morto: a rodada para
      // ⚠️ 404 em quem a listagem COMPLETA não trouxe = excluído no Bling.
      // Marcar é o que o tira do "em aberto" daqui; só pular o deixaria para sempre.
      if (e instanceof BlingRecusou && e.status === 404 && podeTerSidoExcluido) {
        const { error } = await db.from(tabela)
          .update({ situacao: SITUACAO_EXCLUIDO, detalhe_em: new Date().toISOString() }).eq("bling_id", id);
        if (error) throw new Error(`marcar excluído ${tabela} ${id}: ${error.message}`);
        rel.excluidos_no_bling++;
        return;
      }
      rel.erros++;
      if (!rel.primeiro_erro) rel.primeiro_erro = e instanceof Error ? e.message : String(e);
      return;
    }
    const situacao = d.situacao != null ? String(d.situacao) : null;
    const numero = d.numeroDocumento ?? d.numero ?? null;
    const contatoId = numOuNull(d.contato?.id);

    // A data (e os valores) da baixa: o borderô mais recente. Só é buscado
    // quando é OUTRO borderô ou a data ainda falta — borderô igual não muda.
    let baixa: Record<string, unknown> = {};
    const quitado = situacao === "2" || situacao === "3";
    const idBordero = ultimoBordero(d.borderos);
    if (quitado && idBordero && (idBordero !== a?.bordero || !a?.data_pagamento)) {
      try {
        await dormir(pausa);
        const bo = (await blingGet(token, `/borderos/${idBordero}`))?.data ?? {};
        const lida = baixaDoBordero(bo, { numero, contato_id: contatoId });
        rel.borderos_lidos++;
        if (lida.data) baixa = { data_pagamento: lida.data, bordero: bo, bordero_em: new Date().toISOString() };
      } catch (e) {
        if (e instanceof BlingRecusou && e.status === 401) throw e;
        rel.erros++;
        if (!rel.primeiro_erro) rel.primeiro_erro = e instanceof Error ? e.message : String(e);
      }
    }
    const campos: Record<string, unknown> = {
      ...(situacao ? { situacao } : {}),
      ...(numOuNull(d.valor) != null ? { valor: numOuNull(d.valor) } : {}),
      ...(dataOuNull(d.vencimento) ? { vencimento: dataOuNull(d.vencimento) } : {}),
      ...(contatoId ? { contato_id: contatoId } : {}),
      numero,
      contato_nome: d.contato?.nome ?? null,
      contato_documento: d.contato?.numeroDocumento ? String(d.contato.numeroDocumento).replace(/\D/g, "") : null,
      saldo: numOuNull(d.saldo),
      data_emissao: dataOuNull(d.dataEmissao),
      // Título que voltou a aberto (baixa estornada no Bling) perde a data;
      // quitado sem borderô legível mantém a que já tinha.
      ...(quitado ? {} : { data_pagamento: null }),
      origem_id: numOuNull(d.origem?.id),
      origem_tipo: d.origem?.tipoOrigem ?? null,
      origem_numero: d.origem?.numero != null ? String(d.origem.numero) : null,
      historico: d.historico ?? null,
      detalhe: d,
      detalhe_em: new Date().toISOString(),
    };
    await gravarTitulo(db, tabela, id, campos, baixa);
    rel.detalhados++;
}

// ── MUTIRÃO: relê tudo o que ainda não foi relido desde o `marco` ───────────
// A rodada de 10 min relê ~100 títulos; o histórico inteiro levaria ~12 h. O
// mutirão é chamado por um cron TEMPORÁRIO (20261296, a cada 2 min, que se
// apaga sozinho quando a fila zera): não lista, só relê — em aberto primeiro,
// depois o resto do mais novo para o mais antigo — até 100 s por chamada.
// ⚠️ Mesmo token só LIDO, mesma regra (`relerUm`). 404 marca excluído: aqui o
// GET pelo id é a pergunta inteira ("este título existe no Bling?").
// (22/12, 11h) A 1ª versão dava 50 s a cada tipo: com o de pagar da filial já
// zerado, metade de cada chamada ficava parada. Hoje o tempo é dividido pelo
// que FALTA de cada tipo (quem zerou cede tudo ao outro), a chamada usa 108 s
// (o cron é de 2 em 2 min; a função morre aos 150) e a pausa caiu para 100 ms
// (~2 chamadas/s, abaixo das 3/s do Bling).
const PAUSA_MUTIRAO_MS = 100;
const TEMPO_MUTIRAO_MS = 108_000;
/** Até quando cada tipo pode ir, pela parte que falta de cada um (mínimo de 20% para quem ainda tem). */
function prazosDoMutirao(faltaReceber: number, faltaPagar: number): Record<Tipo, number> {
  if (faltaReceber <= 0) return { receber: 0, pagar: TEMPO_MUTIRAO_MS };
  if (faltaPagar <= 0) return { receber: TEMPO_MUTIRAO_MS, pagar: TEMPO_MUTIRAO_MS };
  const parte = Math.min(0.8, Math.max(0.2, faltaReceber / (faltaReceber + faltaPagar)));
  return { receber: Math.round(TEMPO_MUTIRAO_MS * parte), pagar: TEMPO_MUTIRAO_MS };
}
async function mutirao(db: any, token: string, marco: string, inicio: number) {
  const saida: Record<string, unknown> = {};
  const contar = async (tipo: Tipo) => {
    const { count, error } = await db.from(TABELA[tipo]).select("bling_id", { count: "exact", head: true })
      .neq("situacao", SITUACAO_EXCLUIDO).or(`detalhe_em.is.null,detalhe_em.lt.${marco}`);
    if (error) throw new Error(`contar pendentes (${TABELA[tipo]}): ${error.message}`);
    return count ?? 0;
  };
  const prazo = prazosDoMutirao(await contar("receber"), await contar("pagar"));
  for (const tipo of ["receber", "pagar"] as Tipo[]) {
    const tabela = TABELA[tipo];
    const rel: Relido = { detalhados: 0, excluidos_no_bling: 0, borderos_lidos: 0, erros: 0, primeiro_erro: null, parou_por_tempo: false };
    const cols = "bling_id, situacao, numero, contato_id, data_pagamento, borderos:detalhe->borderos";
    // ⚠️ Filtro ANTES de ordenar e limitar (depois do `.limit()` não há mais `.in()`).
    const pendentes = (soAbertos: boolean) => {
      let q = db.from(tabela).select(cols).neq("situacao", SITUACAO_EXCLUIDO).or(`detalhe_em.is.null,detalhe_em.lt.${marco}`);
      if (soAbertos) q = q.in("situacao", ["1", "3"]);
      return q.order("bling_id", { ascending: false }).limit(300);
    };
    const { data: abertos, error: e1 } = await pendentes(true);
    if (e1) throw new Error(`fila do mutirão (${tabela}): ${e1.message}`);
    let fila: any[] = abertos ?? [];
    if (fila.length < 300) {
      const { data: resto, error: e2 } = await pendentes(false);
      if (e2) throw new Error(`fila do mutirão (${tabela}): ${e2.message}`);
      const ja = new Set(fila.map((r) => Number(r.bling_id)));
      fila = fila.concat((resto ?? []).filter((r: any) => !ja.has(Number(r.bling_id))));
    }
    for (const r of fila) {
      if (Date.now() - inicio > prazo[tipo]) { rel.parou_por_tempo = true; break; }
      await relerUm(db, token, tipo, Number(r.bling_id), {
        numero: r.numero ?? null, contato_id: numOuNull(r.contato_id),
        data_pagamento: r.data_pagamento ?? null, bordero: ultimoBordero(r.borderos),
      }, true, rel, PAUSA_MUTIRAO_MS);
    }
    saida[tipo] = { fila: fila.length, ...rel, faltam: await contar(tipo) };
  }
  return saida;
}

Deno.serve(async (req) => {
  if (!CRON_SECRET) return json(500, { erro: "CRON_SECRET ausente no servidor — configure em Edge Functions → Secrets." });
  if (req.headers.get("x-cron-secret") !== CRON_SECRET) return json(401, { erro: "não autorizado" });

  const db = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
  const inicio = Date.now();
  const resumo: Record<string, unknown> = {};
  const log = async (ok: boolean, extra: Record<string, unknown>) => {
    await db.from("bling_contas_espelho_log").insert({ ok, ms: Date.now() - inicio, resumo: { ...resumo, ...extra } });
    // Faxina: o log é para ver as últimas rodadas, não para crescer para sempre.
    await db.from("bling_contas_espelho_log").delete().lt("rodou_em", new Date(Date.now() - 7 * 864e5).toISOString());
  };

  const corpo = await req.json().catch(() => ({})) as Record<string, unknown>;
  const ehMutirao = corpo.acao === "mutirao";
  // ⚠️ O mutirão que PULA diz isso com a chave `mutirao`: sem ela a linha não
  // aparecia no acompanhamento e "pulou" tinha a cara de "parou" (22/12, 10h50).
  const pulou = (motivo: string, extra: Record<string, unknown> = {}) =>
    ehMutirao ? { mutirao: { pulado: motivo, ...extra } } : { pulado: motivo, ...extra };

  // ── O token: SÓ LÊ. ────────────────────────────────────────────────────────
  const { data: integ } = await db.from("bling_integration")
    .select("access_token, expires_at").eq("is_active", true).maybeSingle();
  if (!integ?.access_token) {
    await log(false, pulou("sem integração ativa com o Bling 1"));
    return json(200, { pulado: "sem integração ativa" });
  }
  // O mutirão dura menos de 2 min: 3 min de margem bastam. A rodada mantém os 10.
  if (new Date(integ.expires_at).getTime() - Date.now() < (ehMutirao ? 3 * 60 * 1000 : MARGEM_TOKEN_MS)) {
    await log(true, pulou("token do Bling 1 vencido ou perto de vencer: quem renova é o bling-sync (Finanças → Integrações → Bling → Renovar)",
                          { token_vence_em: integ.expires_at }));
    return json(200, { pulado: "token perto de vencer" });
  }
  const token = integ.access_token as string;

  if (ehMutirao) {
    const marco = typeof corpo.marco === "string" && !isNaN(Date.parse(corpo.marco)) ? new Date(corpo.marco).toISOString() : null;
    if (!marco) return json(400, { erro: "mutirão sem marco" });
    try {
      const m = await mutirao(db, token, marco, inicio);
      await log(true, { mutirao: m });
      return json(200, { mutirao: m });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await log(false, { mutirao: { erro: msg }, status: e instanceof BlingRecusou ? e.status : null });
      return json(500, { erro: msg });
    }
  }

  try {
    for (const tipo of ["receber", "pagar"] as Tipo[]) {
      const tabela = TABELA[tipo];
      // O que já temos: para saber o que é NOVO, o que MUDOU e o que reler.
      const linhas = new Map<number, LinhaEspelho>();
      for (let de = 0; ; de += 1000) {
        const { data, error } = await db.from(tabela)
          .select("bling_id, situacao, detalhe_em, visto_em, data_pagamento").order("bling_id").range(de, de + 999);
        if (error) throw new Error(`ler ${tabela}: ${error.message}`);
        for (const r of data ?? []) {
          linhas.set(Number(r.bling_id), {
            bling_id: Number(r.bling_id), situacao: r.situacao as string | null, detalhe_em: r.detalhe_em as string | null,
            visto_em: r.visto_em as string | null, data_pagamento: r.data_pagamento as string | null,
          });
        }
        if (!data || data.length < 1000) break;
      }

      let lidos = 0;
      const urgentes: number[] = [];
      const agora = new Date().toISOString();
      // ⚠️ "Não veio na listagem" só prova algo se a listagem foi até o FIM.
      let listagemCompleta = false;
      for (let pagina = 1; ; pagina++) {
        const resp = await blingGet(token, `/contas/${tipo}?pagina=${pagina}&limite=100`);
        const contas: any[] = resp?.data ?? [];
        if (!contas.length) { listagemCompleta = true; break; }
        const gravar = contas.map((c) => {
          const situacao = c.situacao != null ? String(c.situacao) : null;
          const id = Number(c.id);
          const antes = linhas.get(id);
          if (!antes || antes.situacao !== situacao) urgentes.push(id);
          linhas.set(id, { bling_id: id, situacao, detalhe_em: antes?.detalhe_em ?? null, visto_em: agora,
                           data_pagamento: antes?.data_pagamento ?? null });
          return {
            bling_id: id,
            situacao,
            valor: numOuNull(c.valor),
            vencimento: dataOuNull(c.vencimento ?? c.dataVencimento),
            contato_id: numOuNull(c.contato?.id),
            listagem: c,
            visto_em: agora,
          };
        });
        const { error } = await db.from(tabela).upsert(gravar, { onConflict: "bling_id" });
        if (error) throw new Error(`gravar ${tabela}: ${error.message}`);
        lidos += contas.length;
        if (contas.length < 100) { listagemCompleta = true; break; }
        await dormir(PAUSA_MS);
      }

      const plano = planejarReleitura({
        linhas: [...linhas.values()], urgentes, listagemCompleta,
        inicioDaListagem: agora, agora: new Date().toISOString(), teto: DETALHES_POR_RODADA,
      });
      const foraDaLista = new Set(plano.naoVistos);

      // O que o espelho já sabe de quem vai ser relido (para não buscar de novo
      // um borderô que não mudou, e para achar a linha do título dentro dele).
      const antes = new Map<number, { numero: string | null; contato_id: number | null; data_pagamento: string | null; bordero: number | null }>();
      for (let i = 0; i < plano.fila.length; i += 100) {
        const { data, error } = await db.from(tabela)
          .select("bling_id, numero, contato_id, data_pagamento, borderos:detalhe->borderos").in("bling_id", plano.fila.slice(i, i + 100));
        if (error) throw new Error(`ler fila de ${tabela}: ${error.message}`);
        for (const r of (data ?? []) as any[]) {
          antes.set(Number(r.bling_id), { numero: r.numero ?? null, contato_id: numOuNull(r.contato_id),
                                          data_pagamento: r.data_pagamento ?? null, bordero: ultimoBordero(r.borderos) });
        }
      }

      const rel: Relido = { detalhados: 0, excluidos_no_bling: 0, borderos_lidos: 0, erros: 0, primeiro_erro: null, parou_por_tempo: false };
      for (const id of plano.fila) {
        if (Date.now() - inicio > ORCAMENTO_MS[tipo]) { rel.parou_por_tempo = true; break; }
        await relerUm(db, token, tipo, id, antes.get(id), foraDaLista.has(id), rel, PAUSA_MS);
      }
      // ── A data de pagamento: o borderô mais recente do título quitado ─────
      // ⚠️ Só lê. Borderô pode cobrir vários títulos; aqui ele só dá a DATA.
      // ⚠️ Esta fase NUNCA derruba a rodada: um borderô recusado pelo Bling
      // (404, 400…) abortaria tudo e o de PAGAR não seria nem listado — o
      // espelho deixaria de andar por causa de uma DATA. Falha vira contagem e
      // o PRIMEIRO erro vai para o log, que é onde se diagnostica.
      const b = { gravados: 0, sem_bordero: 0, sem_data: 0, erros: 0, parou_por_tempo: false,
                  candidatos: 0, primeiro_erro: null as string | null, exemplo_sem_bordero: null as unknown,
                  exemplo_sem_data: null as unknown };
      // Só a lista de borderôs, não o detalhe inteiro: são até 1.000 linhas.
      const { data: semData, error: eSem } = await db.from(tabela).select("bling_id, borderos:detalhe->borderos")
        .in("situacao", ["2", "3"]).is("data_pagamento", null).not("detalhe", "is", null)
        .order("bling_id", { ascending: false }).limit(1000);
      if (eSem) { b.erros++; b.primeiro_erro = `ler pendentes: ${eSem.message}`; }
      b.candidatos = semData?.length ?? 0;
      // ⚠️ SORTEIO, nunca "os 40 mais recentes": título que não dá data (sem
      // borderô, borderô recusado) continua pendente, e numa fila em ordem fixa
      // os mesmos 40 voltariam a cada rodada e a fila nunca andaria.
      const fila = [...(semData ?? [])].sort(() => Math.random() - 0.5).slice(0, BORDEROS_POR_RODADA);
      for (const r of fila) {
        if (Date.now() - inicio > ORCAMENTO_BORDERO_MS[tipo]) { b.parou_por_tempo = true; break; }
        try {
          const lista = (r as any).borderos;
          const ids = (Array.isArray(lista) ? lista : [])
            .map((x: any) => Number(typeof x === "object" ? x?.id : x)).filter((n: number) => n > 0);
          if (!ids.length) {
            b.sem_bordero++;
            if (!b.exemplo_sem_bordero) b.exemplo_sem_bordero = { bling_id: r.bling_id, borderos: lista ?? null };
            continue;
          }
          await dormir(PAUSA_MS);
          const bo = (await blingGet(token, `/borderos/${Math.max(...ids)}`))?.data ?? {};
          const dia = dataOuNull(bo.data ?? bo.dataPagamento);
          if (!dia) {
            b.sem_data++;
            if (!b.exemplo_sem_data) b.exemplo_sem_data = { bling_id: r.bling_id, chaves: Object.keys(bo), data: bo.data ?? null };
            continue;
          }
          await gravarTitulo(db, tabela, Number(r.bling_id), {}, { data_pagamento: dia, bordero: bo, bordero_em: new Date().toISOString() });
          b.gravados++;
        } catch (e) {
          b.erros++;
          if (!b.primeiro_erro) b.primeiro_erro = e instanceof Error ? e.message : String(e);
        }
      }
      resumo[tipo] = {
        lidos, listagem_completa: listagemCompleta, no_espelho: linhas.size,
        fora_da_listagem: plano.naoVistos.length, ...(plano.suspeita ? { listagem_suspeita: true } : {}),
        fila: plano.fila.length, ...rel, bordero: b,
      };
    }
    await log(true, {});
    return json(200, resumo);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // ⚠️ 401 NÃO dispara renovação aqui — só registra. Ver o cabeçalho.
    await log(false, { erro: msg, status: e instanceof BlingRecusou ? e.status : null });
    return json(500, { erro: msg, ...resumo });
  }
});
