import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lerSemTeto } from "@carbo/shell";
import { toast } from "sonner";

// ─────────────────────────────────────────────────────────────────────────────
// Meta Ads — o gasto e a conversão que a Meta reporta.
//
// ⚠️ A REGRA QUE MAIS SE ERRA AQUI: métrica derivada NÃO se soma nem se tira
// média. ROAS do mês não é a média dos ROAS diários — é `soma(valor) /
// soma(gasto)`. Um dia com R$ 2 de gasto e uma venda de R$ 200 tem ROAS 100, e
// entrar na média com o mesmo peso de um dia de R$ 5.000 dá um número que não
// existe. Por isso TODA agregação aqui soma os brutos primeiro e só então
// divide — a função `derivar()` é o único lugar que faz essa conta.
//
// A view `meta_ads_diario` já entrega as derivadas por LINHA (dia × anúncio),
// e essas servem só para a linha; qualquer total é recalculado no cliente.
// ─────────────────────────────────────────────────────────────────────────────

const db = supabase as unknown as {
  from: (t: string) => any;
};

/**
 * O período, em YYYY-MM-DD, as duas pontas INCLUSIVAS. Quem escolhe é o
 * seletor da tela (`PeriodoFiltro`, conta de data em `@carbo/shell`); aqui ele
 * só vira `de`/`ate` da consulta.
 */
export interface MetaRange { from: string; to: string }

// ── Linha crua da view ───────────────────────────────────────────────────────

export interface MetaAdRow {
  dia: string;
  act_id: string;
  conta: string;
  campaign_id: string | null;
  campaign_name: string | null;
  adset_id: string | null;
  adset_name: string | null;
  ad_id: string;
  ad_name: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  link_clicks: number;
  reach: number;
  meta_compras: number;
  meta_valor_compras: number;
  moeda: string | null;
  sincronizado_em: string;
}

/** Os brutos que se somam. Tudo o mais é conta. */
export interface Brutos {
  spend: number;
  impressions: number;
  link_clicks: number;
  compras: number;
  valor: number;
}

export interface MetaDerivadas extends Brutos {
  /** `null` = denominador zero. NUNCA 0: "sem impressão" não é "CPM de zero". */
  cpm: number | null;
  cpc: number | null;
  ctr: number | null;
  cpa: number | null;
  roas: number | null;
}

const ZERO: Brutos = { spend: 0, impressions: 0, link_clicks: 0, compras: 0, valor: 0 };

function somar(a: Brutos, r: MetaAdRow): Brutos {
  return {
    spend:       a.spend + Number(r.spend ?? 0),
    impressions: a.impressions + Number(r.impressions ?? 0),
    link_clicks: a.link_clicks + Number(r.link_clicks ?? 0),
    compras:     a.compras + Number(r.meta_compras ?? 0),
    valor:       a.valor + Number(r.meta_valor_compras ?? 0),
  };
}

/**
 * A ÚNICA conta de métrica derivada do módulo.
 *
 * ⚠️ Divisor zero devolve `null`, não `0` nem `Infinity`. A tela mostra "—" e
 * quem lê entende "não dá para calcular"; um `0` no CPA seria lido como
 * "aquisição de graça", que é o oposto do que aconteceu.
 */
export function derivar(b: Brutos): MetaDerivadas {
  const div = (n: number, d: number) => (d > 0 ? n / d : null);
  return {
    ...b,
    cpm:  div(b.spend * 1000, b.impressions),
    cpc:  div(b.spend, b.link_clicks),
    ctr:  div(b.link_clicks * 100, b.impressions),
    cpa:  div(b.spend, b.compras),
    roas: div(b.valor, b.spend),
  };
}

// ── A árvore campanha → conjunto → anúncio ───────────────────────────────────

export interface MetaNo extends MetaDerivadas {
  id: string;
  nome: string;
  filhos?: MetaNo[];
}

function agrupar(
  linhas: MetaAdRow[],
  chave: (r: MetaAdRow) => { id: string; nome: string },
  filhosDe?: (linhasDoGrupo: MetaAdRow[]) => MetaNo[],
): MetaNo[] {
  const mapa = new Map<string, { nome: string; linhas: MetaAdRow[] }>();
  for (const r of linhas) {
    const { id, nome } = chave(r);
    const atual = mapa.get(id);
    if (atual) atual.linhas.push(r);
    else mapa.set(id, { nome, linhas: [r] });
  }
  return [...mapa.entries()]
    .map(([id, g]) => ({
      id,
      nome: g.nome,
      ...derivar(g.linhas.reduce(somar, ZERO)),
      filhos: filhosDe ? filhosDe(g.linhas) : undefined,
    }))
    // Maior gasto primeiro: é onde o dinheiro está e onde a decisão acontece.
    .sort((a, b) => b.spend - a.spend);
}

export interface MetaAdsResumo {
  total: MetaDerivadas;
  /** Série diária, em ordem cronológica, para o gráfico. */
  serie: Array<{ dia: string } & MetaDerivadas>;
  /** Campanha → conjunto → anúncio. */
  arvore: MetaNo[];
  moeda: string;
  /** Quando o sync tocou estes dados pela última vez. */
  atualizadoEm: string | null;
  linhas: number;
}

function resumir(linhas: MetaAdRow[]): MetaAdsResumo {
  const serie = agrupar(linhas, (r) => ({ id: r.dia, nome: r.dia }))
    .map((n) => ({ dia: n.id, ...n }))
    .sort((a, b) => a.dia.localeCompare(b.dia));

  const arvore = agrupar(
    linhas,
    (r) => ({ id: r.campaign_id ?? "sem-campanha", nome: r.campaign_name ?? "(sem campanha)" }),
    (daCampanha) => agrupar(
      daCampanha,
      (r) => ({ id: r.adset_id ?? "sem-conjunto", nome: r.adset_name ?? "(sem conjunto)" }),
      (doConjunto) => agrupar(doConjunto, (r) => ({ id: r.ad_id, nome: r.ad_name ?? r.ad_id })),
    ),
  );

  const atualizadoEm = linhas.length
    ? linhas.reduce((max, r) => (r.sincronizado_em > max ? r.sincronizado_em : max), linhas[0].sincronizado_em)
    : null;

  return {
    total: derivar(linhas.reduce(somar, ZERO)),
    serie,
    arvore,
    moeda: linhas.find((r) => r.moeda)?.moeda ?? "BRL",
    atualizadoEm,
    linhas: linhas.length,
  };
}

// ── Queries ──────────────────────────────────────────────────────────────────

export function useMetaAdsContas() {
  return useQuery({
    queryKey: ["meta-ads", "contas"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await db
        .from("meta_ads_accounts")
        .select("act_id, apelido, moeda, ativo")
        .eq("ativo", true)
        .order("apelido", { ascending: true });
      if (error) throw error;
      return (data ?? []) as Array<{ act_id: string; apelido: string; moeda: string | null; ativo: boolean }>;
    },
  });
}

export function useMetaAds({ from, to }: MetaRange, actId?: string) {

  return useQuery({
    queryKey: ["meta-ads", "insights", from, to, actId ?? "todas"],
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<MetaAdsResumo> => {
      // A consulta nasce de novo a cada página: o builder do PostgREST é
      // mutável, e reaproveitá-lo acumularia o `.order()` de uma página na outra.
      const consulta = () => {
        let q = db
          .from("meta_ads_diario")
          .select("*")
          .gte("dia", from)
          .lte("dia", to);
        if (actId) q = q.eq("act_id", actId);
        return q;
      };

      // ⚠️ O PostgREST corta em 1.000 e devolve a página SEM avisar — o
      // dashboard mostraria um total silenciosamente menor que o real. E o
      // `.limit(50000)` que havia aqui NÃO furava o teto: virava 1.000 do mesmo
      // jeito. Por isso páginas, com (dia, ad_id) — a chave da tabela — como
      // ordem estável. Se um dia ficar pesado, o certo é agregar em SQL.
      const data = await lerSemTeto<MetaAdRow>(() => consulta().order("dia", { ascending: true }).order("ad_id", { ascending: true }));

      return resumir(data);
    },
  });
}

// ── O painel: funil, período anterior, loja real e anúncios (20261113) ──────

export interface MetaAnuncio {
  ad_id: string;
  nome: string | null;
  campanha: string | null;
  conjunto: string | null;
  /** OUTCOME_SALES, OUTCOME_ENGAGEMENT… — nulo nas linhas anteriores ao campo existir. */
  objetivo: string | null;
  spend: number;
  impressions: number;
  link_clicks: number;
  compras: number;
  valor: number;
  carrinho: number;
  dias: number;
  ultimo_dia: string;
}

export interface MetaPainel {
  periodo: { de: string; ate: string; ant_de: string; ant_ate: string };
  atual: Brutos;
  anterior: Brutos & { linhas: number };
  funil: {
    impressoes: number; cliques: number; pagina: number; produto: number;
    carrinho: number; checkout: number; compras: number;
    /** add_payment_info — `undefined` antes da 20261114. */
    pagamento?: number;
  };
  loja: {
    faturamento: number;
    pedidos: number;
    faturamento_anterior: number;
    serie: Array<{ dia: string; faturamento: number }>;
  };
  anuncios: MetaAnuncio[];
}

/**
 * O que a tabela de campanhas não diz: comparação, funil, a loja de verdade e
 * o destaque por anúncio. Tudo AGREGADO no banco (`carbo_meta_ads_painel`).
 *
 * ⚠️ `null` quando a função ainda não existe (front antes do SQL): as seções
 * novas somem e o resto da tela segue igual — ausência não derruba a página.
 */
export function useMetaAdsPainel({ from, to }: MetaRange, actId?: string) {
  return useQuery({
    queryKey: ["meta-ads", "painel", from, to, actId ?? "todas"],
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<MetaPainel | null> => {
      const { data, error } = await supabase.rpc("carbo_meta_ads_painel" as never,
        { p_de: from, p_ate: to, p_act: actId ?? null } as never);
      if (error) {
        if ((error as { code?: string }).code === "PGRST202") {
          console.warn("[meta-ads] carbo_meta_ads_painel ainda não existe — rode a 20261113.");
          return null;
        }
        throw error;
      }
      const p = data as unknown as MetaPainel;
      const n = (v: unknown) => Number(v ?? 0) || 0;
      // O jsonb devolve numeric como número, mas soma de bigint vem como texto
      // em alguns drivers — normaliza num lugar só.
      const brutos = (b: Record<string, unknown>): Brutos => ({
        spend: n(b.spend), impressions: n(b.impressions), link_clicks: n(b.link_clicks),
        compras: n(b.compras), valor: n(b.valor),
      });
      return {
        ...p,
        atual: brutos(p.atual as unknown as Record<string, unknown>),
        anterior: { ...brutos(p.anterior as unknown as Record<string, unknown>), linhas: n(p.anterior?.linhas) },
        funil: Object.fromEntries(Object.entries(p.funil).map(([k, v]) => [k, n(v)])) as MetaPainel["funil"],
        loja: {
          faturamento: n(p.loja.faturamento), pedidos: n(p.loja.pedidos),
          faturamento_anterior: n(p.loja.faturamento_anterior),
          serie: (p.loja.serie ?? []).map((s) => ({ dia: s.dia, faturamento: n(s.faturamento) })),
        },
        anuncios: (p.anuncios ?? []).map((a) => ({
          ...a, spend: n(a.spend), impressions: n(a.impressions), link_clicks: n(a.link_clicks),
          compras: n(a.compras), valor: n(a.valor), carrinho: n(a.carrinho), dias: n(a.dias),
        })),
      };
    },
  });
}

/** O que UM canal do e-commerce vendeu no período e no anterior. */
export interface MetaCanal {
  platform: string;
  faturamento: number;
  pedidos: number;
  faturamento_anterior: number;
  pedidos_anterior: number;
}

/**
 * Todos os canais do e-commerce no período (`carbo_meta_ads_todos_canais`,
 * 20261260) — a régua da tela Vendas Online, agregada no banco, por canal.
 *
 * ⚠️ Só lê com `ativo` (a seção ABERTA): fechada, a tela não paga a consulta.
 * ⚠️ `null` quando a função ainda não existe (front antes do SQL).
 */
export function useMetaTodosCanais({ from, to }: MetaRange, ativo: boolean) {
  return useQuery({
    queryKey: ["meta-ads", "todos-canais", from, to],
    enabled: ativo,
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<MetaCanal[] | null> => {
      const { data, error } = await supabase.rpc("carbo_meta_ads_todos_canais" as never,
        { p_de: from, p_ate: to } as never);
      if (error) {
        if ((error as { code?: string }).code === "PGRST202") return null;
        throw error;
      }
      const n = (v: unknown) => Number(v ?? 0) || 0;
      const canais = ((data as { canais?: Array<Record<string, unknown>> } | null)?.canais ?? []);
      return canais.map((c) => ({
        platform: String(c.platform ?? ""),
        faturamento: n(c.faturamento), pedidos: n(c.pedidos),
        faturamento_anterior: n(c.faturamento_anterior), pedidos_anterior: n(c.pedidos_anterior),
      }));
    },
  });
}

// ── Criativo e segmentos (20261115) ─────────────────────────────────────────

export interface MetaCriativo {
  ad_id: string;
  status: string | null;
  thumbnail_url: string | null;
  image_url: string | null;
  tipo: string | null;
  titulo: string | null;
  texto: string | null;
}

/** Tabela ausente (front antes do SQL) não é erro de tela: volta vazio. */
const tabelaAusente = (e: unknown) => {
  const c = (e as { code?: string })?.code;
  return c === "42P01" || c === "PGRST205" || c === "PGRST202";
};

/** O criativo de cada anúncio, por `ad_id`. */
export function useMetaCriativos() {
  return useQuery({
    queryKey: ["meta-ads", "criativos"],
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<Map<string, MetaCriativo>> => {
      try {
        const linhas = await lerSemTeto<MetaCriativo>(() => db
          .from("meta_ads_criativos")
          .select("ad_id, status, thumbnail_url, image_url, tipo, titulo, texto")
          .order("ad_id", { ascending: true }));
        return new Map(linhas.map((c) => [c.ad_id, c]));
      } catch (e) {
        if (tabelaAusente(e)) return new Map();
        throw e;
      }
    },
  });
}

export interface MetaSegmento extends Brutos { chave1: string; chave2: string }
export type MetaSegmentos = Partial<Record<"idade_genero" | "posicionamento" | "regiao", MetaSegmento[]>>;

/** Idade × gênero, posicionamento e região — agregados no banco. */
export function useMetaSegmentos({ from, to }: MetaRange, actId?: string) {
  return useQuery({
    queryKey: ["meta-ads", "segmentos", from, to, actId ?? "todas"],
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<MetaSegmentos | null> => {
      const { data, error } = await supabase.rpc("carbo_meta_ads_segmentos" as never,
        { p_de: from, p_ate: to, p_act: actId ?? null } as never);
      if (error) {
        if (tabelaAusente(error)) return null;
        throw error;
      }
      const n = (v: unknown) => Number(v ?? 0) || 0;
      const bruto = (data ?? {}) as Record<string, Array<Record<string, unknown>>>;
      const out: MetaSegmentos = {};
      for (const [dim, linhas] of Object.entries(bruto)) {
        out[dim as keyof MetaSegmentos] = (linhas ?? []).map((l) => ({
          chave1: String(l.chave1 ?? ""), chave2: String(l.chave2 ?? ""),
          spend: n(l.spend), impressions: n(l.impressions), link_clicks: n(l.link_clicks),
          compras: n(l.compras), valor: n(l.valor),
        }));
      }
      return out;
    },
  });
}

export interface MetaSyncLog {
  id: number;
  rodou_em: string;
  origem: string;
  act_id: string | null;
  linhas: number;
  ok: boolean;
  erro: string | null;
  duracao_ms: number | null;
}

export function useMetaAdsUltimoSync() {
  return useQuery({
    queryKey: ["meta-ads", "ultimo-sync"],
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await db
        .from("meta_ads_sync_log")
        .select("*")
        .order("rodou_em", { ascending: false })
        .limit(5);
      if (error) throw error;
      return (data ?? []) as MetaSyncLog[];
    },
  });
}

/**
 * Dispara o sync na hora, com o JWT de quem clicou.
 *
 * ⚠️ 30 dias por padrão, e não "só hoje": a Meta ainda vai atribuir compras aos
 * cliques dos últimos 7 dias, então reler a janela é o que corrige o passado
 * recente. Ver o comentário da migração 20260972.
 */
export interface MetaSyncResultado { linhas?: number; contas?: number; aviso?: string }

/**
 * Chama a `meta-ads-sync` e devolve a MENSAGEM do servidor quando ele recusa.
 *
 * ⚠️ Em resposta não-2xx o `functions.invoke` devolve só "Edge Function returned
 * a non-2xx status code" — e é justamente aí que a função explica o que falta
 * ("META_ADS_ACCESS_TOKEN não configurado"). Sem ler o corpo, a tela diria
 * "erro" sem dizer qual.
 */
async function chamarMeta<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("meta-ads-sync", { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const corpo = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
    throw new Error(corpo?.error ?? error.message);
  }
  if (data && data.success === false) throw new Error(data.error ?? "Falha na Meta");
  return data as T;
}

export interface MetaContaVisivel { act_id: string; nome: string; moeda: string | null; status: number | null }

/** As contas de anúncio que o TOKEN enxerga — para escolher sem procurar o `act_…`. */
export function useMetaContasVisiveis(enabled = true) {
  return useQuery({
    queryKey: ["meta-ads", "visiveis"],
    enabled,
    retry: false,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => (await chamarMeta<{ contas: MetaContaVisivel[] }>({ acao: "descobrir" })).contas ?? [],
  });
}

export function useMetaContaEscolher() {
  const qc = useQueryClient();
  return useMutation<void, Error, { act_id: string; usar: boolean }>({
    mutationFn: async ({ act_id, usar }) => {
      await chamarMeta({ acao: usar ? "usar" : "desligar", act_id });
      // Conta nova já sai lendo 90 dias (o teto da função): os 30 da tela e
      // os 60 de antes, que são o "período anterior" da comparação. O cron
      // relê só 30 — o que é mais velho fica gravado e não muda mais.
      if (usar) await chamarMeta({ dias: 90, source: "manual", act_id });
    },
    onSuccess: (_d, { usar }) => {
      qc.invalidateQueries({ queryKey: ["meta-ads"] });
      toast.success(usar ? "Conta ligada — os últimos 90 dias já foram lidos." : "A conta deixou de ser lida.");
    },
    onError: (e) => toast.error(e.message),
  });
}

export function useMetaAdsSync() {
  const qc = useQueryClient();
  // ⚠️ Genéricos explícitos. Sem eles o TanStack infere `TVariables = void` a
  // partir do parâmetro com default e `mutate(30)` vira erro de tipo — a
  // janela de dias precisa ser dito na chamada, não adivinhada aqui.
  return useMutation<MetaSyncResultado, Error, number>({
    mutationFn: (dias: number) => chamarMeta<MetaSyncResultado>({ dias, source: "manual" }),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["meta-ads"] });
      if (data?.aviso) toast.warning(data.aviso);
      else toast.success(`Meta Ads atualizado — ${data?.linhas ?? 0} linha(s) de ${data?.contas ?? 0} conta(s).`);
    },
    onError: (e: unknown) => {
      toast.error(e instanceof Error ? e.message : "Não foi possível sincronizar com a Meta.");
    },
  });
}

// ── Formatação (a tela inteira usa estas, para não divergir) ─────────────────

export const fmtMoeda = (v: number | null, moeda = "BRL") =>
  v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: moeda });

export const fmtNum = (v: number | null) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });

export const fmtPct = (v: number | null) =>
  v == null ? "—" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

export const fmtRoas = (v: number | null) =>
  v == null ? "—" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}x`;
