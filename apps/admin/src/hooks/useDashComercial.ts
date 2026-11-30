// ─────────────────────────────────────────────────────────────────────────────
// Dashboard ESPELHADO — Comercial (Admin, visão de gestor "todos vendedores").
//
// Porta FIEL de apps/crm/src/pages/DashboardComercial.tsx (+ hooks useVendas /
// useMetas). Lê `carboze_orders` (schema public, mesmo schema do client do Admin)
// e agrega no cliente EXATAMENTE como o CRM. A linha de meta vem das metas REAIS
// configuradas (RPC crm_metas_resolvidas_ano), somadas por mês sobre TODOS os
// vendedores — o Admin é uma visão-gestor de todos, sem filtro de vendedor.
//
// Status: "pedido" = carboze_orders com status NOT IN ('quote','cancelled')
//   (mapeamento do CRM: quote↔orcamento, cancelled↔cancelado, demais→pedido).
// ─────────────────────────────────────────────────────────────────────────────
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lerTudo } from "@/lib/lerTudo";

const MES_ABBR = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const monthLabel = (d: Date) => `${MES_ABBR[d.getMonth()]}/${String(d.getFullYear()).slice(2)}`;
const pct = (cur: number, prev: number) => (prev > 0 ? ((cur - prev) / prev) * 100 : null);

export interface MonthRow {
  mes: string;
  // ⚠️ `YYYY-MM`, e é por ELE que a série do Bling se junta com a da NFS-e.
  // Casar pelo rótulo (`set/26`) seria frágil: basta alguém mudar a abreviação
  // para os dois lados deixarem de se encontrar — e o gráfico mostraria a
  // descarbonização zerada, sem erro nenhum.
  mesIso: string;
  faturado: number;
  pedidos: number;
  ticketMedio: number;
  faturadoOnline: number;
  pedidosOnline: number;
  faturadoEquipe: number;
  pedidosEquipe: number;
}

/** Ponto do Crescimento Anual — real (faturado do mês) vs meta configurada. */
export interface AnnualGrowthPoint {
  label: string;
  meta: number | null;
  real: number | null;
}

/** KPIs agregados sobre o conjunto de pedidos filtrado. */
export interface ComercialKpis {
  totalVendas: number;
  totalBRL: number;
  maiorVenda: number;
  maiorCliente: string;
  topCliente: string;
  topQtd: number;
  ticketMedio: number;
}

/** Crescimento M/M e vs Janeiro — porta FIEL do CRM (growth useMemo). */
export interface ComercialGrowth {
  mom: {
    brl: number | null; qty: number | null;
    curLabel: string; prevLabel: string;
    cur: MonthRow; prev: MonthRow;
  };
  vsJan: {
    brl: number | null; qty: number | null;
    curLabel: string; janLabel: string;
    cur: MonthRow; jan: MonthRow;
  };
}

/** Um pedido que conta, por dia — SEM o recorte de período (vendedor e canal
 *  aplicados). É a base do "mês a mês", que compara o mês do fim do período
 *  com o anterior mesmo quando o anterior está fora do filtro. */
export interface PedidoDia { dia: string; total: number; online: boolean }

export interface ComercialData {
  /** Ano do Crescimento Anual e das metas: o do fim do período (ou o atual). */
  ano: number;
  diario: PedidoDia[];
  totalBRL: number;
  // ⚠️ O recorte do CANAL sai daqui, já calculado sobre o MESMO conjunto de
  // pedidos dos outros números. Pedir o split com uma segunda consulta abriria
  // a porta para os dois discordarem — e discordar aqui é o total não fechar.
  totalOnline: number;
  totalNaoOnline: number;
  qtdOnline: number;
  qtdNaoOnline: number;
  ticketOnline: number;
  ticketNaoOnline: number;
  // ── A quebra do bruto: quanto é produto, quanto é frete ───────────────
  // ⚠️ Acréscimo, não substituição. `totalOnline`/`totalNaoOnline`/`totalBRL`
  // continuam sendo o bruto e seguem alimentando metas, Crescimento Anual e
  // Vendas por Canal com os MESMOS números de antes.
  // Invariante: venda + frete = total, em cada canal e no agregado.
  vendaOnline: number;
  freteOnline: number;
  vendaNaoOnline: number;
  freteNaoOnline: number;
  vendaBRL: number;
  freteBRL: number;
  /** Ticket médio sem o frete no numerador. */
  ticketVendaOnline: number;
  ticketVendaNaoOnline: number;
  ticketVenda: number;
  // ⚠️ Chaveado por DOCUMENTO, não por nome. É o que permite juntar a
  // recorrência desta base com a da NFS-e sem misturar empresas diferentes —
  // a mesma lição do cadastro de PDV, onde "Postos RCM (Afogados)" e "Posto RF
  // Afogados" são a mesma loja e nomes parecidos são filiais distintas.
  // Cliente SEM documento entra com a própria chave de nome, prefixada, para
  // nunca se fundir com outro por acaso.
  porCliente: Map<string, { nome: string; qtd: number }>;
  totalVendas: number;
  ticketMedio: number;
  maiorVenda: number;
  maiorCliente: string;
  topCliente: string;
  topQtd: number;
  monthly: MonthRow[];
  annualGrowth: AnnualGrowthPoint[];
  kpis: ComercialKpis;
  growth: ComercialGrowth;
}

interface CarbozeOrderRow {
  id: string;
  total: number | null;
  status: string | null;
  created_at: string | null;
  customer_name: string | null;
  vendedor_id: string | null;
  segmento: string | null;
  conta_metrica: boolean | null;
  excluir_metricas: boolean | null;
  data_efetiva: string | null;
  // ── A quebra venda × frete ────────────────────────────────────────────
  //
  // As duas integrações do Bling gravam `shipping_cost = 0` em TODOS os
  // pedidos on-line: o frete cobrado do cliente fica embutido em `total` e
  // `subtotal` guarda só o produto. Sem separar, o card lê frete como receita
  // — R$ 210k onde a venda de produto é R$ 186k (01→27/10/2026).
  //
  // ⚠️ A conta mora na VIEW (migração 20261135), não aqui. `valor_frete` usa
  // `shipping_cost` quando existe e cai em `total − subtotal + desconto` como
  // fallback; `valor_venda` é `total − valor_frete`. Somam `total` sempre.
  //
  // Houve uma versão disto calculada no TypeScript, enquanto a migração
  // esperava aprovação. Foi removida assim que a view ganhou as colunas: duas
  // cópias da mesma fórmula é como nasce a próxima história de "14 definições
  // de venda que conta em 26 lugares".
  valor_venda: number | null;
  valor_frete: number | null;
}

export interface ComercialFilters { from?: string; to?: string; segmento?: string }

// Mapeamento de status do CRM (useVendas.toCrmStatus): quote→orcamento,
// cancelled→cancelado, demais→pedido. "pedido" ⇔ status NOT IN (quote,cancelled).
const isPedido = (s: string | null) => s !== "quote" && s !== "cancelled";

/** O VALOR que o Painel soma: a VENDA, sem o frete (30/11/2026, decisão do
 *  dono do processo). O total da nota inclui o frete pago pelo cliente — no
 *  on-line de nov/26, R$ 38 mil de R$ 383 mil —, e as telas do e-commerce
 *  (que leem a plataforma) somam só o produto: as duas não fechavam por isso.
 *  ⚠️ Metas, Placar e comissão continuam sobre o total da nota. O frete
 *  aparece à parte nos cartões (`freteOnline`, `freteNaoOnline`).
 *  `valor_venda` nulo (view antiga) cai no total — nunca em zero. */
export const valorDaVenda = (v: { valor_venda?: number | null; total?: number | null }) =>
  Number(v.valor_venda ?? v.total) || 0;

type MetaRow = { vendedor_id: string; mes: number; target_amount: number };

/** KPIs + séries mensais + crescimento anual (real vs meta), portado do CRM. */
const isoMes = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export function useDashComercial(vendedorId: string | null = null, months = 12, filters: ComercialFilters = {}) {
  const { from, to, segmento } = filters;
  return useQuery({
    queryKey: ["dash-comercial-overview", vendedorId ?? "all", months, from ?? "", to ?? "", segmento ?? "all"],
    queryFn: async (): Promise<ComercialData> => {
      // O ano das metas e do Crescimento Anual é o do FIM do período: olhar
      // agosto de 2025 com a meta de 2026 compararia anos diferentes.
      const year = to ? Number(to.slice(0, 4)) : new Date().getFullYear();

      // ── Pedidos (carboze_orders) — mesma base do CRM (useVendas), todos os vendedores.
          // Data que decide o MÊS da venda. `data_efetiva` vem da view
      // carbo_vendas_metrica (coalesce(sale_date, created_at)) e carrega a
      // competência: pedido fechado em 31/07 e faturado em 03/08 conta em
      // agosto. Este hook buscava o campo e agrupava por created_at assim
      // mesmo — por isso julho continuava mostrando os R$ 8.640 que já tinham
      // saído dele nas outras telas.
      const dataDaVenda = (v: CarbozeOrderRow) =>
        // slice(0,10): data_efetiva é `date` (YYYY-MM-DD) e created_at é
        // timestamp completo — sem cortar, concatenar a hora gera data inválida.
        new Date((v.data_efetiva ?? v.created_at ?? "").slice(0, 10) + "T12:00:00");

  // ⚠️ `lerTudo` (páginas), NUNCA a consulta solta. Sem `.range()` o PostgREST
      // corta em 1.000 linhas e não avisa: em 21/09/2026 esta tela mostrava 865
      // pedidos de 1.170, com out/25 até jun/26 ZERADOS, porque `ascending:
      // false` traz as 1.000 MAIS RECENTES. Nada quebrava — o histórico só
      // deixava de existir.
      //
      // ⚠️ E o defeito dormiu desde 31/08/2026 (quando este hook nasceu, já sem
      // teto): enquanto a tabela teve menos de 1.000 linhas vinha tudo. Os 541
      // pedidos de ago/26 a empurraram para cima do teto, e aí os meses antigos
      // começaram a cair um a um, do mais velho para o mais novo.
      //
      // ⚠️ O segundo `.order("id")` não é enfeite: `data_efetiva` é DATE e tem
      // dezenas de empates por dia. Paginar sobre ordem não-determinística
      // repete linha numa página e perde outra — o erro sairia como número
      // ligeiramente errado, que é pior que tela vazia.
      const rows = await lerTudo<CarbozeOrderRow>((de, ate) =>
        supabase
          .from("carbo_vendas_metrica" as never)
          .select("id, total, status, created_at, customer_name, vendedor_id, segmento, conta_metrica, excluir_metricas, data_efetiva, valor_venda, valor_frete")
          .order("data_efetiva", { ascending: false })
          .order("id", { ascending: false })
          .range(de, ate) as never,
      );

      // ⚠️ O DOCUMENTO vem de `carboze_orders`, não da view — e isso não é
      // preferência: `carbo_vendas_metrica` foi criada com o `o.*` EXPANDIDO,
      // então ela congelou as colunas que existiam no dia e `customer_doc` não
      // está lá. Pedi-lo à view devolvia **400**, e o sintoma na tela era a
      // lista inteira sumir — a consulta falha, não degrada.
      //
      // Republicar a view por causa de um card exigiria DROP + as três
      // dependentes + repetir o `security_invoker`: risco desproporcional ao
      // ganho. Aqui é uma busca por CHAVE PRIMÁRIA, não um segundo agregado —
      // não há como os dois números discordarem, que é o risco que costuma
      // desaconselhar uma segunda consulta.
      const docs = new Map<string, string>();
      try {
        const linhasDoc = await lerTudo<{ id: string; customer_doc: string | null }>((de, ate) =>
          supabase
            .from("carboze_orders" as never)
            .select("id, customer_doc")
            .order("id", { ascending: false })
            .range(de, ate) as never,
        );
        for (const d of linhasDoc) if (d.customer_doc) docs.set(d.id, d.customer_doc);
      } catch {
        // ⚠️ Falhar aqui NÃO derruba o dashboard: sem documento, a recorrência
        // cai para a chave de nome — que agrupa menos, nunca agrupa ERRADO.
        // Perder precisão é aceitável; perder a tela inteira por causa de um
        // card não é.
      }

      // A REGRA vem da view (`conta_metrica`) — e o `excluir_metricas`, que a
      // view NÃO olha (20261138). Sem ele os pedidos marcados à mão e os 20 de
      // brinde somavam aqui e saíam do Sales, do Placar e da comissão.
      const diaIso = (v: CarbozeOrderRow) => (v.data_efetiva ?? v.created_at ?? "").slice(0, 10);
      const semPeriodo = rows.filter((v) => {
        if (!v.conta_metrica || v.excluir_metricas === true) return false;
        if (vendedorId && v.vendedor_id !== vendedorId) return false;
        if (segmento && segmento !== "all") {
          if (segmento === "none" ? v.segmento != null : v.segmento !== segmento) return false;
        }
        return true;
      });
      // `data_efetiva` é DATE (AAAA-MM-DD): o recorte compara texto, sem fuso.
      const pedidos = semPeriodo.filter((v) => {
        const dia = diaIso(v);
        return (!from || dia >= from) && (!to || dia <= to);
      });

      // ── Metas reais configuradas (RPC crm_metas_resolvidas_ano) — soma TODOS os vendedores.
      const { data: metasData, error: metasErr } = await (
        supabase as unknown as {
          rpc: (fn: string, args?: any) => Promise<{ data: any; error: any }>;
        }
      ).rpc("crm_metas_resolvidas_ano", { p_ano: year });
      if (metasErr) throw new Error(metasErr.message);
      const metasAno = ((metasData ?? []) as MetaRow[]).map((r) => ({
        vendedor_id: r.vendedor_id,
        mes: Number(r.mes),
        target_amount: Number(r.target_amount) || 0,
      }));

      // ── monthlyData — os meses do PERÍODO (faturado + pedidos + ticket médio).
      // ⚠️ Antes eram sempre os 12 meses contados de HOJE, enquanto o número
      // grande ao lado ("acumulado") era o do período — ou o histórico inteiro,
      // sem filtro. As barras e o número não fechavam: out/25 e nov/25 entravam
      // na soma sem aparecer. Hoje o desenho é o próprio período (sem filtro:
      // do 1º mês com venda até o mês atual), e o acumulado é a soma das barras.
      const now = new Date();
      type Balde = { faturado: number; pedidos: number; fatOn: number; pedOn: number };
      const buckets = new Map<string, Balde>();
      for (const v of pedidos) {
        const d = dataDaVenda(v);
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        const b = buckets.get(key) ?? { faturado: 0, pedidos: 0, fatOn: 0, pedOn: 0 };
        const t = valorDaVenda(v);
        b.faturado += t;
        b.pedidos += 1;
        // Equipe/balcão é o COMPLEMENTO do on-line, calculado por subtração —
        // assim as duas partes sempre fecham com o total, por construção.
        if (v.segmento === "online") { b.fatOn += t; b.pedOn += 1; }
        buckets.set(key, b);
      }
      const monthly: MonthRow[] = [];
      const mesDeTexto = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, 1);
      const fimSerie = to ? mesDeTexto(to) : new Date(now.getFullYear(), now.getMonth(), 1);
      const primeiroComVenda = pedidos.reduce<string | null>((m, v) => {
        const dia = diaIso(v);
        return dia && (!m || dia < m) ? dia : m;
      }, null);
      const iniSerie = from
        ? mesDeTexto(from)
        : primeiroComVenda && primeiroComVenda.slice(0, 7) < isoMes(fimSerie)
          ? mesDeTexto(primeiroComVenda)
          : new Date(fimSerie.getFullYear(), fimSerie.getMonth() - (months - 1), 1);
      for (let d = new Date(iniSerie); d <= fimSerie; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        const b = buckets.get(`${d.getFullYear()}-${d.getMonth()}`) ?? { faturado: 0, pedidos: 0, fatOn: 0, pedOn: 0 };
        monthly.push({
          mes: monthLabel(d),
          mesIso: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
          faturado: b.faturado,
          pedidos: b.pedidos,
          faturadoOnline: b.fatOn,
          pedidosOnline: b.pedOn,
          faturadoEquipe: b.faturado - b.fatOn,
          pedidosEquipe: b.pedidos - b.pedOn,
          ticketMedio: b.pedidos > 0 ? Math.round(b.faturado / b.pedidos) : 0,
        });
      }

      // Produto do ANO de referência, por mês, SEM o recorte de período: o
      // Crescimento Anual é o ano inteiro, sempre (com "outubro" no filtro ele
      // mostrava um mês só).
      const realDoAno = new Map<number, number>();
      for (const v of semPeriodo) {
        const dia = diaIso(v);
        if (Number(dia.slice(0, 4)) !== year) continue;
        const m = Number(dia.slice(5, 7));
        realDoAno.set(m, (realDoAno.get(m) ?? 0) + valorDaVenda(v));
      }
      const diario: PedidoDia[] = semPeriodo.map((v) => ({
        dia: diaIso(v), total: valorDaVenda(v), online: v.segmento === "online",
      }));

      // ── KPIs (sobre o conjunto de pedidos). Verbatim CRM.
      const totalBRL = pedidos.reduce((s, v) => s + valorDaVenda(v), 0);
      // `segmento = 'online'` é o canal DECLARADO na ponte do Bling. ⚠️ Não é a
      // soma das plataformas de e-commerce: aquelas vêm de `ecommerce_orders` e
      // diferem desta base pelo MÊS (compra × faturamento) e pelo que ainda não
      // virou pedido no Bling. Aqui vale o do Bling, porque é ele que faz o
      // total fechar. O VALOR é o da venda, sem frete (`valorDaVenda`): é o que
      // a plataforma soma (medido em nov/26: R$ 344,3 mil × R$ 346,7 mil).
      const totalOnline = pedidos
        .filter((v) => v.segmento === "online")
        .reduce((s, v) => s + valorDaVenda(v), 0);
      const totalNaoOnline = totalBRL - totalOnline;
      const qtdOnline = pedidos.filter((v) => v.segmento === "online").length;
      const qtdNaoOnline = pedidos.length - qtdOnline;

      // ── Venda × frete, por canal ────────────────────────────────────────
      // Desde 30/11/2026 os totais acima JÁ são a venda (sem frete). O frete
      // fica aqui, à parte, para o cartão mostrar quanto as notas cobraram a
      // mais. `venda` repete a regra do `valorDaVenda` — nunca zero por nulo.
      const onlineRows = pedidos.filter((v) => v.segmento === "online");
      const naoOnlineRows = pedidos.filter((v) => v.segmento !== "online");
      const soma = (lista: CarbozeOrderRow[], f: (r: CarbozeOrderRow) => number) =>
        lista.reduce((s, r) => s + f(r), 0);
      const venda = (r: CarbozeOrderRow) => valorDaVenda(r);
      const frete = (r: CarbozeOrderRow) => Number(r.valor_frete) || 0;

      const vendaOnline = soma(onlineRows, venda);
      const freteOnline = soma(onlineRows, frete);
      const vendaNaoOnline = soma(naoOnlineRows, venda);
      const freteNaoOnline = soma(naoOnlineRows, frete);
      const vendaBRL = vendaOnline + vendaNaoOnline;
      const freteBRL = freteOnline + freteNaoOnline;

      // Ticket de VENDA: o ticket médio de sempre tira o frete do numerador.
      // No on-line de out/2026 dá ~R$ 112,79 contra R$ 127,17 do atual — a
      // diferença é exatamente o frete que o ticket vinha cobrando de receita.
      const ticketVendaOnline = qtdOnline > 0 ? vendaOnline / qtdOnline : 0;
      const ticketVendaNaoOnline = qtdNaoOnline > 0 ? vendaNaoOnline / qtdNaoOnline : 0;
      const ticketVenda = pedidos.length > 0 ? vendaBRL / pedidos.length : 0;
      const totalVendas = pedidos.length;
      let maiorVenda = 0, maiorCliente = "—";
      const byCliente = new Map<string, number>();
      const porCliente = new Map<string, { nome: string; qtd: number }>();
      for (const v of pedidos) {
        const t = valorDaVenda(v);
        if (t > maiorVenda) { maiorVenda = t; maiorCliente = v.customer_name || "—"; }
        const c = v.customer_name || "—";
        byCliente.set(c, (byCliente.get(c) ?? 0) + 1);

        const doc = (docs.get(v.id) ?? "").replace(/\D/g, "");
        const chave = doc ? `doc:${doc}` : `nome:${c.toLocaleLowerCase("pt-BR")}`;
        const atual = porCliente.get(chave) ?? { nome: c, qtd: 0 };
        atual.qtd++;
        porCliente.set(chave, atual);
      }
      let topCliente = "—", topQtd = 0;
      for (const [c, q] of byCliente) if (q > topQtd) { topQtd = q; topCliente = c; }
      const ticketMedio = totalVendas > 0 ? totalBRL / totalVendas : 0;
      const ticketOnline = qtdOnline > 0 ? totalOnline / qtdOnline : 0;
      const ticketNaoOnline = qtdNaoOnline > 0 ? totalNaoOnline / qtdNaoOnline : 0;

      // ── metaPorMes — Admin = gestor: vendedor selecionado → só a meta dele;
      //    "todos" → soma do time (TODOS os vendedores). Mirror do CRM (metaPorMes).
      const metaPorMes = new Map<number, number>();
      for (const r of metasAno) {
        if (vendedorId && r.vendedor_id !== vendedorId) continue;
        metaPorMes.set(r.mes, (metaPorMes.get(r.mes) ?? 0) + Number(r.target_amount || 0));
      }

      // ── annualGrowthData — 12 meses do ano: real (faturado do mês) vs meta configurada. Verbatim CRM.
      const annualGrowth: AnnualGrowthPoint[] = Array.from({ length: 12 }, (_, i) => {
        const d = new Date(year, i, 1);
        const label = monthLabel(d);
        const real = realDoAno.get(i + 1) ?? null;
        const meta = metaPorMes.get(i + 1) ?? 0;
        return { label, meta: meta > 0 ? meta : null, real: real && real > 0 ? real : null };
      });

      // ── growth — Crescimento M/M e vs Janeiro. Verbatim CRM (growth useMemo).
      const mesVazio = (rotulo: string): MonthRow => ({
        mes: rotulo, mesIso: "", faturado: 0, pedidos: 0, ticketMedio: 0,
        faturadoOnline: 0, pedidosOnline: 0, faturadoEquipe: 0, pedidosEquipe: 0,
      });
      const cur = monthly[monthly.length - 1] ?? mesVazio("");
      const prev = monthly[monthly.length - 2] ?? mesVazio("");
      const janLbl = monthLabel(new Date(year, 0, 1));
      const jan = monthly.find((m) => m.mes === janLbl) ?? mesVazio(janLbl);
      const growth: ComercialGrowth = {
        mom: { brl: pct(cur.faturado, prev.faturado), qty: pct(cur.pedidos, prev.pedidos), curLabel: cur.mes, prevLabel: prev.mes, cur, prev },
        vsJan: { brl: pct(cur.faturado, jan.faturado), qty: pct(cur.pedidos, jan.pedidos), curLabel: cur.mes, janLabel: jan.mes, cur, jan },
      };

      const kpis: ComercialKpis = {
        totalVendas, totalBRL, maiorVenda, maiorCliente, topCliente, topQtd, ticketMedio,
      };

      return {
        ano: year, diario,
        totalBRL, totalOnline, totalNaoOnline, qtdOnline, qtdNaoOnline,
        vendaOnline, freteOnline, vendaNaoOnline, freteNaoOnline, vendaBRL, freteBRL,
        ticketVendaOnline, ticketVendaNaoOnline, ticketVenda,
        ticketOnline, ticketNaoOnline, porCliente, totalVendas, ticketMedio, maiorVenda, maiorCliente, topCliente, topQtd,
        monthly, annualGrowth, kpis, growth,
      };
    },
  });
}
