// Análise por Canal do Dashboard Comercial (elementos 12–14 do controle),
// recriado sem legado. Lê carboze_orders (segmento) e agrega no cliente.
// Fonte de verdade única = carboze_orders. Canal vem da coluna `segmento`.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { lerTudo } from "@/lib/lerTudo";
import { valorDaVenda } from "@/hooks/useDashComercial";

const db = supabase as unknown as { from: (t: string) => any };

export type CanalKey = "consumo" | "revenda" | "online";

interface OrderRow {
  total: number | null;
  valor_venda: number | null;
  status: string | null;
  created_at: string | null;
  sale_date: string | null;
  data_efetiva: string | null;
  customer_name: string | null;
  cnpj: string | null;
  segmento: string | null;
  vendedor_id: string | null;
  excluir_metricas: boolean | null;
  conta_metrica: boolean | null;
}

interface PdvSerieRow {
  mes: string;          // 'YYYY-MM-01'
  base: number;         // PDVs abertos até o mês
  novos: number;        // abriram no mês
  ativos: number;       // compraram no mês
}

/** Identidade do cliente = DOCUMENTO, nunca o nome.
 *  Contar por nome inflava a base: "Emmily Pereira da Silva Moreira" e
 *  "Emmily Moreira" são o mesmo CPF e contavam como duas clientes. Sem
 *  documento cai no nome, que é o melhor disponível. */
const chaveCliente = (o: OrderRow) => {
  const doc = (o.cnpj ?? "").replace(/\D/g, "");
  if (doc.length === 11 || doc.length === 14) return doc;
  return "nome:" + (o.customer_name ?? "").trim().toLowerCase();
};

/** Dia da venda = `data_efetiva` da view, a MESMA data do resto do Painel.
 *  (Antes era `sale_date ?? created_at` recortado aqui — uma segunda cópia da
 *  regra, que divergia da view em pedido sem `sale_date`.) */
const diaDaVenda = (o: OrderRow) => (o.data_efetiva ?? o.sale_date ?? o.created_at ?? "").slice(0, 10);
const mesDaVenda = (o: OrderRow) => diaDaVenda(o).slice(0, 7);

export interface CanaisFilters {
  vendedorId?: string | null; from?: string; to?: string;
  /** O filtro de Canal do topo (`all` | consumo | revenda | online | none). */
  segmento?: string;
  /** Ano das metas por canal (o do fim do período). Padrão: o ano corrente. */
  ano?: number;
}

// Ativo = não cancelado (unifica os dois vocabulários; corrige o bug do legado
// que só olhava 'cancelled').
const isActive = (s: string | null) => s !== "cancelled" && s !== "cancelado";
const mesLbl = (y: number, m: number) => format(new Date(y, m - 1, 1), "MMM/yy", { locale: ptBR });

export interface SegmentoBucket { qtd: number; brl: number }
export interface Segmentacao {
  consumo: SegmentoBucket; revenda: SegmentoBucket; online: SegmentoBucket; naoClassificado: SegmentoBucket;
  totalBRL: number;
  pct: (v: number) => number;
}

export interface ClientesRow {
  mes: string;
  // ⚠️ YYYY-MM, a chave de junção com a NFS-e. Casar pelo rótulo "set/26" é
  // frágil de um jeito mudo: bastaria mudar a abreviação para os dois lados
  // deixarem de se encontrar, e a linha de descarbonização sumiria sem erro.
  mesIso: string;
  consumo_ativos: number; consumo_novos: number; consumo_acum: number;
  revenda_ativos: number; revenda_novos: number; revenda_acum: number;
  online_ativos: number;  online_novos: number;  online_acum: number;
}

export interface ComercialCanaisData {
  segmentacao: Segmentacao;
  clientes: ClientesRow[];
  // real[canal][mes 1..12] do ano corrente (para cruzar com metas no componente).
  realByCanal: Record<CanalKey, number[]>;
  year: number;
}

export function useComercialCanais(filters: CanaisFilters = {}) {
  const { vendedorId, from, to, segmento, ano } = filters;
  return useQuery({
    queryKey: ["comercial-canais", vendedorId ?? "all", from ?? "", to ?? "", segmento ?? "all", ano ?? 0],
    queryFn: async (): Promise<ComercialCanaisData> => {
      const year = ano ?? new Date().getFullYear();
      // ⚠️ `lerTudo` (páginas), NUNCA a consulta solta. Sem `.range()` o
      // PostgREST corta em 1.000 linhas e não avisa — e aqui a ordem é
      // ASCENDENTE, então o que vinha eram as 1.000 mais ANTIGAS: esta tela
      // perdia justamente os meses recentes, o oposto do Dashboard Comercial,
      // que perdia os antigos. Mesma causa, sintomas invertidos, nenhum erro.
      //
      // ⚠️ Segundo critério (`id`) porque paginar sobre ordem não-determinística
      // repete linha numa página e perde outra.
      const data = await lerTudo<any>((de, ate) =>
        db
          .from("carbo_vendas_metrica")
          .select("total, valor_venda, status, created_at, sale_date, data_efetiva, customer_name, cnpj, segmento, vendedor_id, excluir_metricas, conta_metrica")
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(de, ate),
      );

      // A linha PDV do gráfico NÃO sai de pedido: sai da tabela `pdvs`, com a
      // data de abertura real. Contar "cliente com pedido revenda" dava 110
      // onde existem 73 pontos — o backfill de canal etiqueta revendedor que
      // nunca foi cadastrado como PDV.
      const { data: pdvSerie, error: errPdv } = await db
        .from("carbo_pdvs_serie_mensal")
        .select("mes, base, novos, ativos")
        .order("mes", { ascending: true });
      if (errPdv) throw errPdv;
      const porMesPdv = new Map<string, PdvSerieRow>();
      for (const r of (pdvSerie ?? []) as PdvSerieRow[]) {
        porMesPdv.set(String(r.mes).slice(0, 7), r);
      }
      // `base` = a regra + vendedor + canal, SEM o período. É dela que saem o
      // "primeiro mês de cada cliente" e o realizado do ANO — calculados dentro
      // do recorte, todo cliente antigo virava "novo" no 1º mês escolhido e o
      // gráfico anual de metas mostrava só os meses filtrados.
      const base = ((data ?? []) as OrderRow[]).filter((o) => {
        // Mesma regra dos KPIs do topo: a view (`conta_metrica`) E o
        // `excluir_metricas`, que a view não olha (20261138).
        if (o.conta_metrica !== true) return false;
        if (o.excluir_metricas === true) return false;
        if (!isActive(o.status)) return false;
        if (vendedorId && o.vendedor_id !== vendedorId) return false;
        if (segmento && segmento !== "all") {
          if (segmento === "none" ? o.segmento != null : o.segmento !== segmento) return false;
        }
        return true;
      });
      const noPeriodo = (dia: string) => (!from || dia >= from) && (!to || dia <= to);
      const active = base.filter((o) => noPeriodo(diaDaVenda(o)));

      // ── 12) Segmentação (Consumo/Revenda/Online/Não classificado) ──
      const seg = {
        consumo: { qtd: 0, brl: 0 }, revenda: { qtd: 0, brl: 0 },
        online: { qtd: 0, brl: 0 }, naoClassificado: { qtd: 0, brl: 0 },
      };
      for (const o of active) {
        const b = o.segmento === "consumo" ? seg.consumo
          : o.segmento === "revenda" ? seg.revenda
          : o.segmento === "online" ? seg.online
          : seg.naoClassificado;
        b.qtd++; b.brl += valorDaVenda(o);
      }
      const totalBRL = seg.consumo.brl + seg.revenda.brl + seg.online.brl + seg.naoClassificado.brl;
      const segmentacao: Segmentacao = { ...seg, totalBRL, pct: (v) => (totalBRL > 0 ? (v / totalBRL) * 100 : 0) };

      // ── 14) real por canal (ano corrente, índice = mês 1..12) ──
      const realByCanal: Record<CanalKey, number[]> = {
        consumo: Array(13).fill(0), revenda: Array(13).fill(0), online: Array(13).fill(0),
      };
      for (const o of base) {
        const ym = mesDaVenda(o);
        if (!ym) continue;
        const [y, m] = ym.split("-").map(Number);
        if (y !== year || !m) continue;
        if (o.segmento === "consumo" || o.segmento === "revenda" || o.segmento === "online") {
          realByCanal[o.segmento][m] += valorDaVenda(o);
        }
      }

      // ── 13) Clientes por canal (ativos/novos/acumulado), últimos 12 meses ──
      //
      // Consumo e On-line saem do pedido, agregados por DOCUMENTO. Revenda
      // NÃO: sai da view carbo_pdvs_serie_mensal, porque a pergunta ali é
      // "quantos pontos de venda temos", e ponto de venda é uma coisa que se
      // cadastra — não se deduz de um pedido etiquetado.
      const channels: CanalKey[] = ["consumo", "online"];
      const activeSet: Record<string, Record<string, Set<string>>> = { consumo: {}, online: {} };
      const firstMonth: Record<string, Record<string, string>> = { consumo: {}, online: {} };
      for (const o of base) {
        const ch = o.segmento as CanalKey;
        if (!o.segmento || !channels.includes(ch)) continue;
        const key = mesDaVenda(o);
        if (!key) continue;
        const id = chaveCliente(o);
        if (id === "nome:") continue;
        if (noPeriodo(diaDaVenda(o))) (activeSet[ch][key] ??= new Set()).add(id);
        const fm = firstMonth[ch][id];
        if (!fm || key < fm) firstMonth[ch][id] = key;
      }
      const novos: Record<string, Record<string, number>> = { consumo: {}, online: {} };
      for (const ch of channels) for (const fm of Object.values(firstMonth[ch])) novos[ch][fm] = (novos[ch][fm] ?? 0) + 1;

      // Os meses vêm da união dos dois lados: um mês em que só houve abertura
      // de PDV (sem venda nenhuma) tem de aparecer no gráfico do mesmo jeito.
      // ⚠️ O acumulado conta os novos de TODA a base, então ele soma também os
      // meses ANTES do período — só o desenho é recortado.
      const todasAsChaves = Array.from(new Set([
        ...channels.flatMap((ch) => [...Object.keys(activeSet[ch]), ...Object.values(firstMonth[ch])]),
        ...porMesPdv.keys(),
      ])).sort();
      const mesIni = from ? from.slice(0, 7) : null;
      const mesFim = to ? to.slice(0, 7) : null;
      const cumul: Record<string, number> = { consumo: 0, online: 0 };
      const clientes: ClientesRow[] = todasAsChaves.map((key) => {
        const [y, m] = key.split("-").map(Number);
        const row: any = { mes: mesLbl(y, m), mesIso: key };
        for (const ch of channels) {
          cumul[ch] += novos[ch][key] ?? 0;
          row[`${ch}_ativos`] = activeSet[ch][key]?.size ?? 0;
          row[`${ch}_novos`] = novos[ch][key] ?? 0;
          row[`${ch}_acum`] = cumul[ch];
        }
        // `base` já é acumulado no banco — não somar aqui.
        const p = porMesPdv.get(key);
        row.revenda_ativos = p?.ativos ?? 0;
        row.revenda_novos = p?.novos ?? 0;
        row.revenda_acum = p?.base ?? 0;
        return row as ClientesRow;
      }).filter((r) => (!mesIni || r.mesIso >= mesIni) && (!mesFim || r.mesIso <= mesFim));

      return { segmentacao, clientes, realByCanal, year };
    },
  });
}
