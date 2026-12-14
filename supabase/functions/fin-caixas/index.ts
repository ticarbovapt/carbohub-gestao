// ─────────────────────────────────────────────────────────────────────────────
// fin-caixas — Finanças → Caixas e Bancos, ao vivo no Bling (20261274).
//
//   Gente (JWT + app Finanças):
//   acao "contas"       as contas financeiras (caixas e bancos) da empresa
//   acao "sincronizar"  relê NO BLING o período e a conta que a tela mostra e
//                       grava no espelho (é o "ao vivo")
//   acao "cadastros"    as categorias de receita e despesa
//   acao "contatos"     cliente/fornecedor no cadastro de contatos daquela conta
//   acao "incluir"      lançamento novo NO BLING, e no espelho na hora
//   acao "editar"       PUT no Bling (só lançamento manual), e no espelho na hora
//   acao "transferir"   transferência entre contas: saída na origem + entrada no
//                       destino, os dois ou nenhum (20261276). Destino na MESMA
//                       empresa ou na outra (matriz ↔ filial, `contaDestino`,
//                       20261277): a saída vai a um Bling e a entrada ao outro.
//   acao "excluir"      só lançamento manual (origem caixa), nunca o que veio de
//                       conta a pagar/receber, borderô ou transferência
//   Máquina (X-Cron-Secret):
//   acao "espelho"      o histórico (de trás para a frente) e a categoria
//   { ensaio: true }    só LÊ: o cru do Bling, para medir antes de confiar
//
// ⚠️ O BLING PRIMEIRO: lançamento só existe aqui depois de o Bling aceitar, com
// o id dele. A escrita é ligada por empresa (`fin_caixas_config`, ligada nas
// duas pela 20261275 a pedido do dono do processo).
// ⚠️ NUNCA renova token (a regra de `fin-contas-pagar`): matriz perto de vencer
// pede ao `bling-sync`; filial pede para tentar em 1 minuto.
// ⚠️ A API não tem saldo: o saldo é a soma do espelho (ver a migração).
// ─────────────────────────────────────────────────────────────────────────────
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { bling, BlingRecusou, dormir } from "../_shared/blingApi.ts";
import {
  corpoLancamento, errosDoLancamento, janelas, lancamentoDoBling, lancamentosDaTransferencia,
  type LancamentoCaixa, type LancamentoNovo, type TransferenciaNova,
} from "../_shared/blingCaixas.ts";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET");
const MARGEM_TOKEN_MS = 90 * 1000;
const PAUSA_MS = 350;
const ORCAMENTO_MS = 100_000;
const MAX_PAGINAS = 60;          // 6.000 lançamentos numa janela; passou disso, a leitura é incompleta
const RECENTES_DIAS = 35;
const JANELA_PASSADO_DIAS = 60;
const DETALHES_POR_RODADA = 200;
const PISO_HISTORICO = "2018-01-01";
const VAZIOS_PARA_TERMINAR = 6;  // ~1 ano sem lançamento nenhum antes do que já foi lido

type Conta = 1 | 2;
type Db = ReturnType<typeof createClient>;
const INTEGRACAO: Record<Conta, string> = { 1: "bling_integration", 2: "bling2_integration" };
const CONTATOS: Record<Conta, string> = { 1: "bling_contacts", 2: "bling2_contacts" };
const NOME_EMPRESA: Record<Conta, string> = { 1: "matriz", 2: "filial" };
const ROTULO_EMPRESA: Record<Conta, string> = { 1: "Matriz", 2: "Filial SP" };

function cors(req: Request) {
  const o = req.headers.get("origin") ?? "";
  const ok = /^https:\/\/([a-z0-9-]+\.)*carbohub\.com\.br$/.test(o) || /^http:\/\/localhost:\d+$/.test(o);
  return {
    "Access-Control-Allow-Origin": ok ? o : "https://finance.carbohub.com.br",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

const motivo = (e: unknown) => (e instanceof Error ? e.message : String(e));
const hojeBr = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const menosDias = (dia: string, n: number) =>
  new Date(new Date(`${dia}T12:00:00Z`).getTime() - n * 86_400_000).toISOString().slice(0, 10);
const DIA = /^\d{4}-\d{2}-\d{2}$/;

async function lerToken(db: Db, conta: Conta) {
  const { data } = await db.from(INTEGRACAO[conta]).select("access_token, expires_at")
    .eq("is_active", true).order("connected_at", { ascending: false }).limit(1).maybeSingle();
  return data as { access_token: string; expires_at: string } | null;
}

/** O token, SÓ LIDO. Matriz perto de vencer: pede ao bling-sync (o único que renova a conta 1). */
async function tokenValido(db: Db, conta: Conta, auth: string | null): Promise<string> {
  let integ = await lerToken(db, conta);
  const perto = (i: typeof integ) => !!i && new Date(i.expires_at).getTime() - Date.now() < MARGEM_TOKEN_MS;
  if (perto(integ) && conta === 1 && auth) {
    await fetch(`${URL_SB}/functions/v1/bling-sync`, {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ entity: "naturezas" }),
    }).catch(() => null);
    integ = await lerToken(db, conta);
  }
  if (!integ?.access_token) throw new Error(`Sem integração ativa com o Bling da ${NOME_EMPRESA[conta]}.`);
  if (perto(integ)) throw new Error(`O token do Bling da ${NOME_EMPRESA[conta]} está sendo renovado — tente de novo em 1 minuto.`);
  return integ.access_token;
}

/**
 * Lê `/caixas` numa janela (e, se dada, numa conta financeira), página a página.
 * `completa` = leu até a última página; só então o que sumiu conta como excluído.
 */
async function lerJanela(token: string, de: string, ate: string, cf: number | null, prazo: number) {
  const linhas: LancamentoCaixa[] = [];
  const crus: any[] = [];
  let completa = false;
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    if (Date.now() > prazo) break;
    const q = new URLSearchParams({ pagina: String(pagina), limite: "100", dataInicial: de, dataFinal: ate });
    if (cf) q.set("idContaFinanceira", String(cf));
    const r = (await bling(token, "GET", `/caixas?${q}`))?.data ?? [];
    for (const it of r) {
      crus.push(it);
      const l = lancamentoDoBling(it);
      if (l) linhas.push(l);
    }
    if (r.length < 100) { completa = true; break; }
    await dormir(PAUSA_MS);
  }
  return { linhas, completa, lidos: crus.length, ignorados: crus.length - linhas.length, exemplo: crus[0] ?? null };
}

async function gravar(db: Db, conta: Conta, linhas: (LancamentoCaixa & { com_detalhe?: boolean })[],
  janela?: { de: string; ate: string; cf: number | null; completa: boolean }) {
  const { data, error } = await db.rpc("fin_caixas_gravar", {
    p_conta: conta, p_linhas: linhas,
    p_de: janela?.de ?? null, p_ate: janela?.ate ?? null, p_cf: janela?.cf ?? null, p_completa: janela?.completa ?? false,
  });
  if (error) throw new Error(`gravar no espelho: ${error.message}`);
  return data as { gravados: number; excluidos: number };
}

async function contasFinanceiras(token: string) {
  const out: { id: number; nome: string; tipo: string | null }[] = [];
  for (let pagina = 1; pagina <= 5; pagina++) {
    const r = (await bling(token, "GET", `/contas-contabeis?pagina=${pagina}&limite=100`))?.data ?? [];
    for (const c of r) {
      const id = Number(c?.id);
      if (id > 0) out.push({ id, nome: String(c?.descricao ?? `Conta ${id}`), tipo: c?.tipo == null ? null : String(c.tipo) });
    }
    if (r.length < 100) break;
    await dormir(PAUSA_MS);
  }
  return out.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

async function categorias(token: string) {
  const todas: any[] = [];
  for (let pagina = 1; pagina <= 10; pagina++) {
    const r = (await bling(token, "GET", `/categorias/receitas-despesas?pagina=${pagina}&limite=100`))?.data ?? [];
    todas.push(...r);
    if (r.length < 100) break;
    await dormir(PAUSA_MS);
  }
  const nomes = new Map<number, string>(todas.map((c) => [Number(c.id), String(c.descricao ?? "")]));
  return todas
    .filter((c) => Number(c?.id) > 0 && (c?.situacao === undefined || Number(c.situacao) !== 0))
    .map((c) => {
      const pai = Number(c.idCategoriaPai) > 0 ? nomes.get(Number(c.idCategoriaPai)) : null;
      return { id: Number(c.id), nome: pai ? `${pai} › ${c.descricao}` : String(c.descricao ?? `Categoria ${c.id}`),
               tipo: c.tipo == null ? null : Number(c.tipo) };
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

async function buscarContatos(db: Db, conta: Conta, q: string) {
  const termo = q.replace(/[,()*%\\]/g, " ").trim();
  if (termo.length < 2) return [];
  const digitos = termo.replace(/\D/g, "");
  const colunas = "bling_id, nome, fantasia, cpf_cnpj";
  if (digitos.length >= 5 && digitos.length === termo.replace(/[\s./-]/g, "").length) {
    const { data, error } = await db.from(CONTATOS[conta]).select(colunas)
      .ilike("cpf_cnpj", `%${digitos.split("").join("%")}%`).limit(200);
    if (error) throw new Error(`buscar contato: ${error.message}`);
    return ((data ?? []) as any[]).filter((c) => String(c.cpf_cnpj ?? "").replace(/\D/g, "").includes(digitos)).slice(0, 20);
  }
  const { data, error } = await db.from(CONTATOS[conta]).select(colunas)
    .or(`nome.ilike.%${termo}%,fantasia.ilike.%${termo}%`).order("nome").limit(20);
  if (error) throw new Error(`buscar contato: ${error.message}`);
  return (data ?? []) as any[];
}

/** Detalhe de um lançamento (traz a categoria, que a lista não traz). */
async function detalhe(token: string, id: number) {
  const r = await bling(token, "GET", `/caixas/${id}`);
  return r?.data ?? r ?? null;
}

// ── A rodada da máquina: recentes, passado e categoria ──────────────────────
async function rodadaEspelho(db: Db, conta: Conta, prazo: number) {
  const token = await tokenValido(db, conta, null);
  const hoje = hojeBr();
  const res: Record<string, unknown> = {};

  // 1. Os últimos dias, inteiros (o que mudou ou foi excluído lá).
  const ini = menosDias(hoje, RECENTES_DIAS - 1);
  const r = await lerJanela(token, ini, hoje, null, prazo);
  res.recentes = { de: ini, ate: hoje, lidos: r.lidos, completa: r.completa,
    ...(await gravar(db, conta, r.linhas, { de: ini, ate: hoje, cf: null, completa: r.completa })) };

  // 2. O passado, de trás para a frente, uma janela por rodada.
  const { data: est } = await db.from("fin_caixas_estado").select("*").eq("conta", conta).maybeSingle();
  let recuado = (est?.recuado_ate as string | null) ?? ini;
  let vazios = Number(est?.vazios ?? 0);
  let terminou = !!est?.terminou;
  // Quantas janelas couberem no tempo: o saldo só vale com o histórico inteiro.
  const passado: unknown[] = [];
  while (!terminou && Date.now() < prazo - 15_000) {
    const ate = menosDias(recuado, 1);
    const de = menosDias(ate, JANELA_PASSADO_DIAS - 1);
    const p = await lerJanela(token, de, ate, null, prazo);
    passado.push({ de, ate, lidos: p.lidos, completa: p.completa });
    if (!p.completa) break;
    await gravar(db, conta, p.linhas, { de, ate, cf: null, completa: true });
    recuado = de;
    vazios = p.linhas.length === 0 ? vazios + 1 : 0;
    if (vazios >= VAZIOS_PARA_TERMINAR || de <= PISO_HISTORICO) terminou = true;
    // O estado anda a cada janela: rodada cortada no meio não relê o que já leu.
    await db.from("fin_caixas_estado").update({ recuado_ate: recuado, vazios, terminou }).eq("conta", conta);
    await dormir(PAUSA_MS);
  }
  res.passado = { janelas: passado, recuado_ate: recuado, vazios, terminou };

  // 3. A categoria (só o detalhe a traz), os mais recentes primeiro.
  let detalhados = 0;
  const { data: sem } = await db.from("fin_caixas_lancamentos").select("bling_id")
    .eq("conta", conta).is("detalhe_em", null).is("excluido_em", null).order("data", { ascending: false }).limit(DETALHES_POR_RODADA);
  for (const s of (sem ?? []) as any[]) {
    if (Date.now() > prazo) break;
    try {
      const d = await detalhe(token, Number(s.bling_id));
      const l = lancamentoDoBling({ id: s.bling_id }, d);
      if (l) { await gravar(db, conta, [{ ...l, com_detalhe: true }]); detalhados++; }
    } catch (e) {
      if (e instanceof BlingRecusou && e.status === 404) {
        await db.from("fin_caixas_lancamentos").update({ excluido_em: new Date().toISOString() })
          .eq("conta", conta).eq("bling_id", s.bling_id);
      } else throw e;
    }
    await dormir(PAUSA_MS);
  }
  res.detalhados = detalhados;

  await db.from("fin_caixas_estado").update({
    recuado_ate: recuado, vazios, terminou, ultima_rodada: new Date().toISOString(),
    ultima_ok: new Date().toISOString(), ultimo_erro: null,
  }).eq("conta", conta);
  return res;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const h = { "Content-Type": "application/json", ...cors(req) };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: h });
  if (req.method !== "POST") return json({ ok: false, mensagem: "Use POST" }, 405);
  const db = createClient(URL_SB, SERVICE, { auth: { persistSession: false } });
  const inicio = Date.now();
  const prazo = inicio + ORCAMENTO_MS;

  // ── Máquina (X-Cron-Secret) ───────────────────────────────────────────────
  const segredo = req.headers.get("x-cron-secret");
  if (segredo != null) {
    if (!CRON_SECRET) return json({ ok: false, mensagem: "CRON_SECRET ausente no servidor." }, 500);
    if (segredo !== CRON_SECRET) return json({ ok: false, mensagem: "não autorizado" }, 401);
    const b = await req.json().catch(() => ({})) as Record<string, unknown>;

    if (b.ensaio === true) {
      // Só LÊ. O cru de cada empresa: as contas, a 1ª página dos últimos 30 dias,
      // um detalhe e o detalhe de uma conta financeira (há saldo ali?).
      const saida: Record<string, unknown> = { marcador: "fin-caixas-ensaio", escreveu: false };
      for (const conta of [1, 2] as Conta[]) {
        try {
          const token = await tokenValido(db, conta, null);
          const contas = await contasFinanceiras(token);
          await dormir(PAUSA_MS);
          const hoje = hojeBr();
          const pag = (await bling(token, "GET", `/caixas?pagina=1&limite=100&dataInicial=${menosDias(hoje, 29)}&dataFinal=${hoje}`))?.data ?? [];
          await dormir(PAUSA_MS);
          const umId = Number(pag[0]?.id);
          const det = umId > 0 ? await detalhe(token, umId).catch((e) => ({ erro: motivo(e) })) : null;
          await dormir(PAUSA_MS);
          const cf = contas[0]?.id;
          const cfDet = cf ? await bling(token, "GET", `/contas-contabeis/${cf}`).catch((e) => ({ erro: motivo(e) })) : null;
          const { data: soma } = await db.rpc("fin_caixas_lista", {
            p_conta: conta, p_cf: null, p_de: hoje, p_ate: hoje, p_tipo: "todos", p_busca: null, p_limite: 1, p_offset: 0,
          }).then((x: any) => x, () => ({ data: null }));
          saida[NOME_EMPRESA[conta]] = {
            contas, pagina1: { quantos: pag.length, chaves: pag[0] ? Object.keys(pag[0]) : [], exemplos: pag.slice(0, 3) },
            detalhe: det, detalhe_conta_financeira: cfDet, espelho: soma,
          };
        } catch (e) {
          saida[NOME_EMPRESA[conta]] = { erro: motivo(e) };
        }
      }
      return json({ ...saida, ok: true });
    }

    if (b.acao === "espelho") {
      const saida: Record<string, unknown> = { marcador: "fin-caixas-espelho" };
      for (const conta of [1, 2] as Conta[]) {
        // Metade do tempo para cada empresa: a matriz não come a rodada da filial.
        const prazoConta = conta === 1 ? Math.min(prazo, inicio + ORCAMENTO_MS / 2) : prazo;
        try {
          saida[NOME_EMPRESA[conta]] = await rodadaEspelho(db, conta, prazoConta);
        } catch (e) {
          saida[NOME_EMPRESA[conta]] = { erro: motivo(e) };
          await db.from("fin_caixas_estado").update({ ultima_rodada: new Date().toISOString(), ultimo_erro: motivo(e).slice(0, 500) })
            .eq("conta", conta);
        }
      }
      return json({ ok: true, ms: Date.now() - inicio, ...saida });
    }
    return json({ ok: false, mensagem: "Ação de máquina desconhecida." }, 400);
  }

  // ── Gente ─────────────────────────────────────────────────────────────────
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ ok: false, mensagem: "Faça login." }, 401);
  const comoUsuario = createClient(URL_SB, ANON, { global: { headers: { Authorization: auth } } });
  const { data: u } = await comoUsuario.auth.getUser(auth.slice(7));
  if (!u?.user) return json({ ok: false, mensagem: "Sessão inválida." }, 401);
  const { data: pode, error: ePode } = await comoUsuario.rpc("carbo_tem_app", { p_flags: ["carbo_financas"] });
  if (ePode || pode !== true) return json({ ok: false, mensagem: "Caixas e Bancos são do Finanças: você não tem o app." }, 403);

  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  const acao = String(b.acao ?? "");
  const conta = Number(b.conta) as Conta;
  if (![1, 2].includes(conta)) return json({ ok: false, mensagem: "Diga a empresa (conta 1 = matriz, 2 = filial)." }, 400);

  try {
    if (acao === "contas") {
      return json({ ok: true, contas: await contasFinanceiras(await tokenValido(db, conta, auth)) });
    }
    if (acao === "cadastros") {
      return json({ ok: true, categorias: await categorias(await tokenValido(db, conta, auth)) });
    }
    if (acao === "contatos") {
      return json({ ok: true, contatos: await buscarContatos(db, conta, String(b.q ?? "")) });
    }
    if (acao === "sincronizar") {
      const de = String(b.de ?? ""), ate = String(b.ate ?? "");
      const cf = Number(b.contaFinanceiraId) > 0 ? Number(b.contaFinanceiraId) : null;
      if (!DIA.test(de) || !DIA.test(ate) || de > ate) return json({ ok: false, mensagem: "Período inválido." }, 400);
      const token = await tokenValido(db, conta, auth);
      let lidos = 0, completa = true, excluidos = 0;
      // Janelas de 62 dias: o período inteiro, sem estourar o Bling numa chamada só.
      for (const [d, a] of janelas(de, ate > hojeBr() ? hojeBr() : ate, 62).slice(0, 7)) {
        const r = await lerJanela(token, d, a, cf, prazo);
        const g = await gravar(db, conta, r.linhas, { de: d, ate: a, cf, completa: r.completa });
        lidos += r.lidos; excluidos += g.excluidos;
        if (!r.completa) { completa = false; break; }
      }
      return json({ ok: true, lidos, completa, excluidos, em: new Date().toISOString() });
    }

    if (acao === "incluir" || acao === "editar" || acao === "excluir" || acao === "transferir") {
      const { data: cfg, error: eCfg } = await db.from("fin_caixas_config").select("escrita_ativa").eq("conta", conta).maybeSingle();
      if (eCfg) return json({ ok: false, mensagem: `Configuração ilegível: ${eCfg.message}` }, 500);
      if (!cfg?.escrita_ativa) {
        return json({ ok: false, pulado: "desligado", mensagem: `Lançar no Caixas e Bancos do Bling da ${NOME_EMPRESA[conta]} ainda está desligado.` }, 409);
      }
      const { data: perfil } = await db.from("profiles").select("full_name").eq("id", u.user.id).maybeSingle();
      const quem = (perfil?.full_name as string | null)?.trim() || null;
      const log = (l: Record<string, unknown>) => db.from("fin_caixas_log").insert({ conta, user_id: u.user.id, user_nome: quem, ...l });
      const token = await tokenValido(db, conta, auth);

      if (acao === "incluir") {
        const n = b.lancamento as LancamentoNovo;
        const erros = errosDoLancamento(n ?? ({} as LancamentoNovo), hojeBr());
        if (erros.length) return json({ ok: false, mensagem: erros.join(" ") }, 400);
        const corpo = corpoLancamento(n);
        let id = 0;
        try {
          const r = await bling(token, "POST", "/caixas", corpo);
          id = Number(r?.data?.id ?? r?.id);
        } catch (e) {
          await log({ acao, ok: false, corpo, resposta: motivo(e).slice(0, 1000) });
          return json({ ok: false, mensagem: motivo(e) });
        }
        await log({ acao, ok: true, bling_id: id || null, corpo });
        // Relê o que o Bling guardou: é ISSO que vai para o espelho, nunca o que mandamos.
        let gravado = false;
        if (id > 0) {
          try {
            const d = await detalhe(token, id);
            const l = lancamentoDoBling({ id }, d);
            if (l) { await gravar(db, conta, [{ ...l, com_detalhe: true }]); gravado = true; }
          } catch { /* o sincronizar seguinte o traz */ }
        }
        return json({ ok: true, bling_id: id || null, gravado });
      }

      // Relê do Bling e põe no espelho (o que o Bling guardou, não o que mandamos).
      const relerEm = async (c: Conta, tk: string, id: number) => {
        try {
          const d2 = await detalhe(tk, id);
          const l = lancamentoDoBling({ id }, d2);
          if (l) { await gravar(db, c, [{ ...l, com_detalhe: true }]); return true; }
        } catch { /* o sincronizar seguinte o traz */ }
        return false;
      };
      const reler = (id: number) => relerEm(conta, token, id);
      const tokens: Partial<Record<Conta, string>> = { [conta]: token };
      const tokenDe = async (c: Conta) => (tokens[c] ??= await tokenValido(db, c, auth));

      if (acao === "transferir") {
        const t = (b.transferencia ?? {}) as TransferenciaNova & { contaDestino?: number };
        const contaDest = (Number(t.contaDestino) === 1 || Number(t.contaDestino) === 2 ? Number(t.contaDestino) : conta) as Conta;
        const entreEmpresas = contaDest !== conta;
        if (entreEmpresas) {
          const { data: cfgD } = await db.from("fin_caixas_config").select("escrita_ativa").eq("conta", contaDest).maybeSingle();
          if (!cfgD?.escrita_ativa) {
            return json({ ok: false, pulado: "desligado", mensagem: `Lançar no Caixas e Bancos do Bling da ${NOME_EMPRESA[contaDest]} ainda está desligado.` }, 409);
          }
        }
        const tokenDest = await tokenDe(contaDest);
        // Cada conta é conferida na lista DO BLING DELA: id de conta é cadastro de cada Bling.
        const contas = await contasFinanceiras(token);
        const contasDest = entreEmpresas ? await contasFinanceiras(tokenDest) : contas;
        const origem = contas.find((c) => c.id === Number(t.origemId));
        const destino = contasDest.find((c) => c.id === Number(t.destinoId));
        if (!origem) return json({ ok: false, mensagem: `A conta de origem tem de ser do Bling da ${NOME_EMPRESA[conta]}.` }, 400);
        if (!destino) return json({ ok: false, mensagem: `A conta de destino tem de ser do Bling da ${NOME_EMPRESA[contaDest]}.` }, 400);
        const nome = (c: Conta, n: string) => (entreEmpresas ? `${ROTULO_EMPRESA[c]} · ${n}` : n);
        const plano = lancamentosDaTransferencia({
          ...t, origemNome: nome(conta, origem.nome), destinoNome: nome(contaDest, destino.nome), mesmaEmpresa: !entreEmpresas,
        }, hojeBr());
        if (plano.erros.length) return json({ ok: false, mensagem: plano.erros.join(" ") }, 400);
        const corpoSaida = corpoLancamento(plano.saida!);
        const corpoEntrada = corpoLancamento(plano.entrada!);
        let saidaId = 0, entradaId = 0;
        try {
          const r = await bling(token, "POST", "/caixas", corpoSaida);
          saidaId = Number(r?.data?.id ?? r?.id);
          if (!(saidaId > 0)) throw new Error("O Bling não devolveu o id da saída.");
        } catch (e) {
          await log({ acao, ok: false, corpo: { saida: corpoSaida }, resposta: motivo(e).slice(0, 1000) });
          return json({ ok: false, mensagem: motivo(e) });
        }
        await dormir(PAUSA_MS);
        try {
          const r = await bling(tokenDest, "POST", "/caixas", corpoEntrada);
          entradaId = Number(r?.data?.id ?? r?.id);
          if (!(entradaId > 0)) throw new Error("O Bling não devolveu o id da entrada.");
        } catch (e) {
          // Os dois ou nenhum: a saída já criada é desfeita.
          let desfeito = false;
          try { await bling(token, "DELETE", `/caixas/${saidaId}`); desfeito = true; } catch { /* fica no log */ }
          await log({ acao, ok: false, bling_id: saidaId, corpo: { saida: corpoSaida, entrada: corpoEntrada, saida_desfeita: desfeito },
                      resposta: motivo(e).slice(0, 1000) });
          return json({ ok: false, mensagem: desfeito
            ? `O Bling recusou a entrada no destino, e a saída foi desfeita: ${motivo(e)}`
            : `O Bling recusou a entrada no destino e a saída (${saidaId}) NÃO pôde ser desfeita — exclua-a no Bling: ${motivo(e)}` });
        }
        const { error: eT } = await db.from("fin_caixas_transferencias").insert({
          conta, saida_id: saidaId, entrada_id: entradaId, cf_origem: origem.id, cf_destino: destino.id,
          ...(entreEmpresas ? { conta_entrada: contaDest } : {}),
          valor: plano.saida!.valor, data: plano.saida!.data, data_entrada: plano.dataEntrada,
          criado_por: u.user.id, criado_por_nome: quem,
        });
        await log({ acao, ok: true, bling_id: saidaId, corpo: { saida: corpoSaida, entrada: corpoEntrada, entrada_id: entradaId,
                    conta_entrada: contaDest, par_gravado: !eT, erro_par: eT?.message ?? null } });
        await reler(saidaId);
        await dormir(PAUSA_MS);
        await relerEm(contaDest, tokenDest, entradaId);
        return json({ ok: true, saida_id: saidaId, entrada_id: entradaId });
      }

      const id = Number(b.bling_id);
      if (!(id > 0)) return json({ ok: false, mensagem: "Diga qual lançamento." }, 400);
      // O par de uma transferência: a saída mora em `conta`, a entrada em `conta_entrada`
      // (nula = a mesma empresa). Entre matriz e filial, cada lado é de um Bling.
      const { data: par } = await db.from("fin_caixas_transferencias")
        .select("id, conta, conta_entrada, saida_id, entrada_id").is("excluido_em", null)
        .or(`and(conta.eq.${conta},saida_id.eq.${id}),and(conta_entrada.eq.${conta},entrada_id.eq.${id}),` +
            `and(conta_entrada.is.null,conta.eq.${conta},entrada_id.eq.${id})`)
        .maybeSingle();
      let d: any;
      try { d = await detalhe(token, id); }
      catch (e) {
        if (e instanceof BlingRecusou && e.status === 404) {
          await db.from("fin_caixas_lancamentos").update({ excluido_em: new Date().toISOString() }).eq("conta", conta).eq("bling_id", id);
          return json({ ok: true, ja_excluido: true });
        }
        throw e;
      }
      const tipoOrigem = String(d?.origem?.tipo ?? "").toLowerCase();
      if ((tipoOrigem && tipoOrigem !== "caixa") || String(d?.transferencia ?? "").toUpperCase() === "S") {
        return json({ ok: false, mensagem: "Este lançamento veio de uma conta, borderô ou transferência: mude pela origem, no Bling." }, 409);
      }

      if (acao === "editar") {
        if (par) return json({ ok: false, mensagem: "É metade de uma transferência: exclua a transferência e faça de novo." }, 409);
        const n = b.lancamento as LancamentoNovo;
        const erros = errosDoLancamento(n ?? ({} as LancamentoNovo), hojeBr());
        if (erros.length) return json({ ok: false, mensagem: erros.join(" ") }, 400);
        const corpo = corpoLancamento(n);
        try { await bling(token, "PUT", `/caixas/${id}`, corpo); }
        catch (e) {
          await log({ acao, ok: false, bling_id: id, corpo, resposta: motivo(e).slice(0, 1000) });
          return json({ ok: false, mensagem: motivo(e) });
        }
        await log({ acao, ok: true, bling_id: id, corpo });
        return json({ ok: true, bling_id: id, gravado: await reler(id) });
      }

      // Metade de uma transferência: os dois lados saem juntos, cada um no Bling dele.
      const alvos: { c: Conta; id: number }[] = par
        ? [{ c: Number(par.conta) as Conta, id: Number(par.saida_id) },
           { c: Number(par.conta_entrada ?? par.conta) as Conta, id: Number(par.entrada_id) }]
        : [{ c: conta, id }];
      for (const [i, alvo] of alvos.entries()) {
        try { await bling(await tokenDe(alvo.c), "DELETE", `/caixas/${alvo.id}`); }
        catch (e) {
          if (!(e instanceof BlingRecusou && e.status === 404)) {
            await db.from("fin_caixas_log").insert({ conta: alvo.c, user_id: u.user.id, user_nome: quem, acao, ok: false,
              bling_id: alvo.id, resposta: motivo(e).slice(0, 1000) });
            const resto = i > 0 ? ` A saída já foi excluída; exclua a entrada (${ROTULO_EMPRESA[alvo.c]}) no Bling.` : "";
            return json({ ok: false, mensagem: motivo(e) + resto });
          }
        }
        await db.from("fin_caixas_lancamentos").update({ excluido_em: new Date().toISOString() }).eq("conta", alvo.c).eq("bling_id", alvo.id);
        await db.from("fin_caixas_log").insert({ conta: alvo.c, user_id: u.user.id, user_nome: quem, acao, ok: true,
          bling_id: alvo.id, corpo: par ? { transferencia: par.id } : null });
        if (alvos.length > 1) await dormir(PAUSA_MS);
      }
      if (par) await db.from("fin_caixas_transferencias").update({ excluido_em: new Date().toISOString() }).eq("id", par.id);
      return json({ ok: true, excluidos: alvos.map((a) => a.id) });
    }

    return json({ ok: false, mensagem: "Ação desconhecida." }, 400);
  } catch (e) {
    return json({ ok: false, mensagem: motivo(e) });
  }
});
