import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  Truck, Package, FileText, CheckCircle2, ShoppingCart, Copy, XCircle, Loader2, MapPin, Phone,
  CalendarClock, ExternalLink, MessageSquare, AlertTriangle, Clock, Box, User, Hash, Search,
  Settings2, Link2, BellRing, BellOff, ShoppingBag, Mail, Timer, ChevronsLeftRight, ChevronsRightLeft,
  PhoneOff, ClipboardCheck, CheckCheck, PackageX, MessageCircleWarning, MessageCircle, Store,
} from "lucide-react";
import { toast } from "sonner";
import { QuadroRolavel, useParamUrl, intervaloDoAtalho, ErroDeLeitura, confirmar, pedirTexto, type AtalhoPeriodo } from "@carbo/shell";
import { IndicadoresReenvios, QuadroReenvios } from "@/components/esteira/QuadroReenvios";
import { SaudeDaEsteira } from "@/components/esteira/SaudeDaEsteira";
import { useAtencaoEsteira } from "@/hooks/useAtencaoEsteira";
import { useCanaisDaPlataforma } from "@/hooks/useCanaisDaPlataforma";
import { DIAS_SEM_DESFECHO, canaisDaLista, semDesfecho } from "@/lib/canalDaPlataforma";
import {
  alertasDoJulgamento, contarPorMotivo, motivoDaFila, naFila, pesoDoMotivo,
  type JulgamentoDoPedido, type MotivoDaFila,
} from "@/lib/atencaoEsteira";
import { PAGO_PARADO_MIN } from "@/lib/saudeEsteira";
import { usePagoNoBling, useResolverPago, useReabrirPago } from "@/hooks/usePagoNoBling";
import { useAvisosDePagamento } from "@/hooks/useAvisoDePagamento";
import {
  chaveDoAvisoDePagamento, etiquetaDoAviso, pedidosParaPerguntar, type AvisoDePagamento,
} from "@/lib/avisoDePagamento";
import { useLiberarAviso } from "@/hooks/useAvisoSegurado";
import { esperandoATransp, motivoDoSegurado, seguradoPelaTransp } from "@/lib/avisoSegurado";
import {
  chaveDoPago, linhaDoCandidato, linhaDoResolvido, melhorCandidato, provaLiga,
  type CandidatoDoPago, type PagoResolvido,
} from "@/lib/pagoNoBling";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { juntarPorPessoa } from "@/lib/carrinhoPessoa";
import {
  alertaDoProblema, contarPendentes, pesoDoProblema, problemaPendente, rotuloDoProblema, porqueDoProblema,
  type ProblemaTransp,
} from "@/lib/problemaTransp";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  useEsteiraOnline, useEsteiraBusca, BUSCA_MINIMA,
  useEsteiraParados, useRastreios, useEcommerceAguardando, useFontesSaude, useProblemasTransp,
  useAvisosDoPedido, useRecompraPipeline, useRecompraConfig, useRecompraFluxos, FLUXO_RECOMPRA, useEnviosRecompra, colunaRecompraNaTela, useEnviosCarrinho, colunaCarrinhoNaTela, useCarrinhoRespostas, type RespostaCarrinho, useNaoContatarLista, useEsteiraTravadosAntigos, useEsteiraPorIds, useEsteiraPedido, useTratadosNaPendencia,
  useCarrinhoPipeline, useCarrinhoConfig,
  ETAPAS, COLUNAS_RECOMPRA, COLUNAS_RECOMPRA_RECOLHIDAS, COLUNAS_CARRINHO, COLUNAS_CARRINHO_RECOLHIDAS,
  type EsteiraRow, type EtapaEsteira, type RastreioCard, type AguardandoRow,
  type ParadoRow,
  type RecompraRow, type ColunaRecompra,
  type CarrinhoRow, type ColunaCarrinho, chaveDoFone,
} from "@/hooks/useEsteiraOnline";
import { useTemplatesMsg, ORDEM_ETAPAS, type EnvioMsg, type EtapaMsg } from "@/hooks/useMensagensCliente";
import { contarNaColuna, idsComProblema, motivoNaColuna, ordenarColuna } from "@/lib/colunaProblema";
import { useAtendimentosDosPedidos } from "@/hooks/useAtendimentosDosPedidos";
import { linkDaConversa, resumoDoAtendimento, type AtendimentoDoPedido, type ResumoDoAtendimento } from "@/lib/atendimentoDoPedido";
import { PeriodoFiltro, type Periodo } from "@/components/ui/PeriodoFiltro";

/**
 * Esteira do On-line — quadro de acompanhamento da entrega.
 *
 * A tela NÃO decide etapa: quem decide é a view `bling2_esteira`. Aqui só se
 * desenha. Este arquivo é apresentação pura, e é assim que ele deve continuar.
 *
 * ── O que a hierarquia visual está tentando responder ─────────────────────
 *
 * Quem abre esta tela tem uma pergunta na cabeça, quase sempre a mesma: "onde
 * está o pedido do fulano, e quando chega?". A versão anterior tratava tudo
 * com o mesmo peso — o código de rastreio, em verde forte, era o elemento mais
 * chamativo do card, e é justamente o dado que ninguém LÊ (só copia).
 *
 * A ordem agora é: cliente → onde está → quando chega → o resto. Código de
 * rastreio virou rodapé discreto com botão de copiar, porque a função dele é
 * ser copiado, não lido.
 *
 * ── O que ganha destaque de cor ───────────────────────────────────────────
 *
 * Só exceção: atraso (vermelho) e pedido que não anda sozinho (âmbar). Cor em
 * tudo é cor em nada — se o normal também é colorido, o olho para de encontrar
 * o problema, que é exatamente o que a tela precisa entregar num relance.
 */

const brl = (v: number) => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** "do dia seguinte" / "de 2 dias depois" — a régua do carrinho por hora do dia. */
const diasDepois = (d?: number | null) =>
  !d || d === 1 ? "do dia seguinte ao" : `de ${d} dias depois`;
const dia = (s: string | null) => (s ? new Date(s + "T12:00:00").toLocaleDateString("pt-BR") : "—");

const fmtDoc = (v: string | null) => {
  const d = (v ?? "").replace(/\D/g, "");
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return v?.trim() || "—";
};
/** Telefone legível: (84) 99123-1007. Tira o 55 do país quando vem junto. */
const fmtFone = (v: string | null) => {
  const bruto = (v ?? "").replace(/\D/g, "");
  const d = (bruto.length === 12 || bruto.length === 13) && bruto.startsWith("55") ? bruto.slice(2) : bruto;
  if (d.length === 11) return d.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");
  if (d.length === 10) return d.replace(/^(\d{2})(\d{4})(\d{4})$/, "($1) $2-$3");
  return v?.trim() || "—";
};

const copiar = (texto: string, oque: string) => {
  navigator.clipboard.writeText(texto)
    .then(() => toast.success(`${oque} copiado`))
    .catch(() => toast.error("Não consegui copiar"));
};

const paraData = (s: string | null) =>
  s ? new Date(s.length <= 10 ? `${s}T12:00:00` : s) : null;

/** Data curta com dia da semana — "qui, 14/08". Numa previsão o dia da semana
 *  é metade da informação: "chega quinta" é o que se fala com o cliente. */
const diaCurto = (s: string | null) => {
  const d = paraData(s);
  return d ? d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }) : "—";
};

const dataHora = (s: string | null) => {
  const d = s ? new Date(s) : null;
  return d ? d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
};

/**
 * Dias desde o pedido. Número cru, para as contas — o `idade()` abaixo é para
 * a tela.
 */
const diasDe = (s: string | null): number | null => {
  const d = paraData(s);
  if (!d) return null;
  const dias = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  return dias < 0 ? null : dias;
};

/**
 * Quantos dias uma etapa intermediária pode durar antes de virar caso de gente.
 *
 * ⚠️ Medido, não chutado. A distribuição real da coluna "NF emitida" era
 * 43 pedidos com 0-3 dias, 33 com 4-7, 13 com 8-14 e 7 com 15+. A forma decai,
 * ou seja: a esteira ANDA, e o que existe é uma cauda. O corte em 7 separa o
 * fluxo normal (76 pedidos) da cauda que ninguém estava vendo (20).
 */
const DIAS_EMPACADO = 7;

/**
 * Parado tempo demais na MESMA etapa.
 *
 * ⚠️ Existe porque a tela media atraso de TRANSPORTADORA e nunca mediu tempo
 * parado. Um pedido com a nota emitida há 29 dias e nenhuma etiqueta não
 * disparava nada: sem rastreio, não há previsão para estourar; com status da
 * plataforma, o outro sinal também não acende. Ele ficava no meio da coluna,
 * indistinguível de um pedido de ontem.
 *
 * As etapas terminais ficam de fora: "entregue" acabou, e "em trânsito" já tem
 * o atraso da transportadora, que é uma medida melhor do que a idade do pedido.
 *
 * ⚠️ Conta a partir da data do PEDIDO, não da entrada na etapa — a esteira é
 * uma view calculada e não guarda histórico de transição. É aproximação, e por
 * isso o corte é generoso: serve para achar a cauda, não para cobrar SLA.
 */
const empacado = (r: EsteiraRow): boolean => {
  if (r.etapa === "cancelado" || r.etapa === "entregue" || r.etapa === "em_transito") return false;
  const d = diasDe(r.data_pedido);
  return d != null && d > DIAS_EMPACADO;
};

/** "há 3d" — idade do pedido. Para logística, tempo parado é o sintoma; um
 *  pedido de ontem e um de três semanas na mesma coluna não são o mesmo caso. */
const idade = (s: string | null): string | null => {
  const d = paraData(s);
  if (!d) return null;
  const dias = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (dias < 0) return null;
  if (dias === 0) return "hoje";
  if (dias === 1) return "ontem";
  return `há ${dias}d`;
};

/** Mensagem pronta para o cliente. O time copia e manda pelo canal dele —
 *  o disparo é manual até haver um canal oficial. */
function mensagemCliente(row: EsteiraRow, r?: RastreioCard): string {
  const nome = (row.cliente ?? "").split(" ")[0] || "Olá";
  const linhas = [
    `Oi, ${nome}! Aqui é da Carbo 👋`,
    ``,
    `Seu pedido${row.pedido_loja ? ` ${row.pedido_loja}` : ""} já está a caminho.`,
  ];
  if (row.transportadora) linhas.push(`Transportadora: ${row.transportadora}${row.servico ? ` (${row.servico})` : ""}`);
  if (row.rastreio) linhas.push(`Código de rastreio: ${row.rastreio}`);
  if (r?.url_rastreio) linhas.push(`Acompanhe aqui: ${r.url_rastreio}`);
  if (r?.previsao_entrega && !r.entregue_em) linhas.push(`Previsão de entrega: ${diaCurto(r.previsao_entrega)}`);
  linhas.push(``, `Qualquer dúvida é só chamar por aqui.`);
  return linhas.join("\n");
}

// ── Peças pequenas ──────────────────────────────────────────────────────────

/** Botão que não propaga o clique para o card. Existe para copiar o código sem
 *  precisar abrir o detalhe — atendimento faz isso o dia inteiro. */
function BotaoCopiar({ texto, oque, className = "", truncar = false }: {
  texto: string; oque: string; className?: string; truncar?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); copiar(texto, oque); }}
      title={`Copiar ${oque.toLowerCase()}`}
      className={`inline-flex max-w-full items-center gap-1 rounded px-1 py-0.5 text-left transition-colors hover:bg-muted hover:text-foreground ${className}`}
    >
      {/* Dois comportamentos, e a escolha errada quebra a tela.
          `break-all` no DIÁLOGO: a chave da NF tem 44 caracteres sem espaço e
          precisa aparecer inteira, senão vira palavra indivisível que estica o
          contêiner. `truncate` no CARD: em coluna de 243px (1366px de tela) um
          código de 26 caracteres quebrava em QUATRO linhas e dobrava a altura
          do card — medido no navegador, não suposto. */}
      <span className={`min-w-0 ${truncar ? "truncate" : "break-all"}`}>{texto}</span>
      <Copy className="h-3 w-3 shrink-0 opacity-60" />
    </button>
  );
}

/**
 * De onde veio o rastreio — só quando NÃO é o Bling. O Bling é a origem
 * esperada; o que precisa de nome é a exceção (a etiqueta que nasceu no painel
 * do Melhor Envio). Mora na linha da transportadora, que é metadado: na linha
 * do canal ele cortava o nome da loja ("N…").
 */
const origemDoRastreio = (origem: EsteiraRow["rastreio_origem"]): string | null =>
  !origem || origem === "bling" ? null : origem === "melhorenvio" ? "via Melhor Envio" : "via plataforma";

/**
 * O canal num chip curto, com a cor dele. O nome inteiro ("Mercado Livre ·
 * Nuvemshop · Ara…") era cortado pela cidade e pelos chips ao lado; o chip tem
 * largura fixa e a cidade é que encolhe. A cor é só a bolinha: categoria, não
 * alerta.
 */
const CANAIS: Array<[RegExp, string, string]> = [
  [/full/i,              "ML Full",   "#8b5cf6"],
  [/mercado\s*livre|^ml\b/i, "ML",  "#eab308"],
  [/nuvem/i,             "Nuvemshop", "#3b82f6"],
  [/payt/i,              "PayT",      "#14b8a6"],
  [/amazon/i,            "Amazon",    "#f97316"],
  [/shopee/i,            "Shopee",    "#ef4444"],
];
function ChipCanal({ canal }: { canal: string | null }) {
  if (!canal) return null;
  const achado = CANAIS.find(([re]) => re.test(canal));
  const [rotulo, cor] = achado ? [achado[1], achado[2]] : [canal, "#64748b"];
  return (
    <span title={canal}
          className="inline-flex max-w-[9rem] min-w-0 shrink items-center gap-1 rounded bg-muted px-1.5 text-[10px] font-medium leading-4 text-foreground/80">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: cor }} />
      <span className="truncate">{rotulo}</span>
    </span>
  );
}

/**
 * Os ALERTAS do card, do mais grave para o menos grave.
 *
 * ⚠️ O card mostra SÓ O PRIMEIRO (e "+N"); o diálogo mostra todos. Antes um
 * card de Etiqueta trazia três linhas vermelhas ("previa … atrasado", "parado
 * há 28d", "etiqueta vencida") com o mesmo peso — e o olho não sabia qual era
 * o problema. As regras são as mesmas de antes, só a apresentação mudou:
 *
 *   erro   problema que a transportadora registrou e ninguém pegou (avaria,
 *          extravio, devolução: vem PRIMEIRO, vale também no card entregue),
 *          etiqueta morta (vencida, cancelada, sem ativa), atraso da
 *          transportadora, parado além do limite da etapa (view
 *          `carbo_esteira_parados`)
 *   aviso  sem status da plataforma (não anda sozinho), etiqueta perto de
 *          vencer, problema da transportadora que já está em tratamento
 *
 * ⚠️ Etiqueta "em preparação" NÃO é alerta: é o pedido de hoje com o envio
 * montado no Melhor Envio. Fica como informação, em azul.
 */
type Alerta = { nivel: "erro" | "aviso"; texto: string; Icon: typeof AlertTriangle; dica?: string };

/** Referência ESTÁVEL do "sem problemas": mapa novo a cada render refaria os memos. */
const SEM_PROBLEMAS = new Map<number, ProblemaTransp>();
const SEM_LINHAS: EsteiraRow[] = [];

/**
 * O julgamento do Pós-venda para um card. `undefined` = a função não existe no
 * banco: valem as regras antigas da tela. Objeto = o Pós-venda julgou; `item`
 * ausente quer dizer "não pede nada".
 * ⚠️ `aguardando` = a leitura ainda não chegou (ou falhou): o card NÃO recebe as
 * regras antigas ("parado há Nd", "não anda sozinho", "atrasado"). Elas
 * acusavam o que o Pós-venda não acusa, e apareciam toda vez que a tela abria
 * (30/12/2026). Só o que a transportadora registrou aparece enquanto isso.
 */
type Julgado = { item?: JulgamentoDoPedido; aguardando?: boolean } | undefined;

function alertasDoCard(row: EsteiraRow, r?: RastreioCard, p?: ParadoRow, t?: ProblemaTransp, jg?: Julgado): Alerta[] {
  // ⚠️ Com o julgamento do Pós-venda carregado, o alerta do card é o DELE: a
  // mesma régua das duas telas (29/12/2026: a Esteira dizia 727 e o Pós-venda,
  // 470). As regras daqui ("atrasado" pela previsão do Melhor Envio, "parado há
  // Nd" na etapa, "não anda sozinho") ficam só para quando ele não veio.
  if (jg?.aguardando) {
    const a: Alerta[] = [];
    const at = row.etapa === "cancelado" ? null : alertaDoProblema(t);
    if (at) a.push({ nivel: at.nivel, texto: at.texto, Icon: PackageX, dica: at.dica });
    return a;
  }
  if (jg) {
    const a: Alerta[] = [];
    if (row.etapa !== "cancelado") {
      const nome = t ? alertaDoProblema({ ...t, estado: "pendente" })?.texto ?? null : null;
      for (const x of alertasDoJulgamento(jg.item, nome)) {
        a.push({ nivel: x.nivel, texto: x.texto, dica: x.dica,
                 Icon: x.tipo === "cliente" ? MessageCircleWarning : x.tipo === "espera" ? Clock
                     : jg.item?.problema === "transportadora" ? PackageX : AlertTriangle });
      }
      // Problema da transportadora que já tem caso aberto ou reenvio não entra
      // na lista do Pós-venda (ninguém precisa agir): o card diz com quem está.
      if (!a.length && t?.estado === "em_tratamento") {
        const em = alertaDoProblema(t);
        if (em) a.push({ nivel: "aviso", texto: em.texto, dica: em.dica, Icon: PackageX });
      }
    }
    if (row.me_situacao === "gerado" && row.me_expirado_em && row.etapa !== "entregue" && row.etapa !== "cancelado") {
      const dias = Math.floor((new Date(row.me_expirado_em).getTime() - Date.now()) / 86_400_000);
      if (dias <= 3) a.push({ nivel: "aviso", texto: dias <= 0 ? "etiqueta vence hoje" : `etiqueta vence em ${dias}d`, Icon: Clock });
    }
    return a;
  }
  const a: Alerta[] = [];
  const at = row.etapa === "cancelado" ? null : alertaDoProblema(t);
  if (at?.nivel === "erro") a.push({ nivel: "erro", texto: at.texto, Icon: PackageX, dica: at.dica });
  if (row.me_situacao === "vencido") a.push({ nivel: "erro", texto: "etiqueta vencida", Icon: AlertTriangle });
  else if (row.me_situacao === "cancelado") a.push({ nivel: "erro", texto: "etiqueta cancelada", Icon: AlertTriangle });
  else if (row.me_tem_ativo === false) a.push({ nivel: "erro", texto: "sem etiqueta ativa", Icon: AlertTriangle });
  if (r?.atrasado && !r.entregue_em)
    a.push({ nivel: "erro", texto: r.previsao_entrega ? `atrasado · previa ${diaCurto(r.previsao_entrega)}` : "atrasado",
             Icon: CalendarClock });
  if (p) a.push({ nivel: "erro", texto: `parado há ${p.dias_parado}d`, Icon: AlertTriangle, dica: p.diagnostico ?? undefined });
  if (!row.tem_status_da_plataforma && row.etapa !== "entregue" && row.etapa !== "cancelado")
    a.push({ nivel: "aviso", texto: "não anda sozinho", Icon: AlertTriangle,
             dica: "Sem status da plataforma: o card não avança sozinho" });
  if (row.me_situacao === "gerado" && row.me_expirado_em) {
    const dias = Math.floor((new Date(row.me_expirado_em).getTime() - Date.now()) / 86_400_000);
    if (dias <= 3) a.push({ nivel: "aviso", texto: dias <= 0 ? "etiqueta vence hoje" : `etiqueta vence em ${dias}d`, Icon: Clock });
  }
  if (at?.nivel === "aviso") a.push({ nivel: "aviso", texto: at.texto, Icon: PackageX, dica: at.dica });
  return a;
}

function ChipAlerta({ a }: { a: Alerta }) {
  const { Icon } = a;
  return (
    <span title={a.dica}
          className={`inline-flex min-w-0 items-center gap-1 text-[11px] font-medium leading-4 ${
            a.nivel === "erro" ? "text-red-500" : "text-amber-500"}`}>
      <Icon className="h-3 w-3 shrink-0" />
      <span className="truncate">{a.texto}</span>
    </span>
  );
}

/** Chip da previsão. Vermelho só quando atrasado — cor reservada ao problema. */
function ChipPrevisao({ r }: { r?: RastreioCard }) {
  if (!r) return null;
  if (r.entregue_em) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium leading-4 text-emerald-500">
        <CheckCircle2 className="h-3 w-3 shrink-0" />
        entregue {diaCurto(r.entregue_em)}
      </span>
    );
  }
  if (!r.previsao_entrega) return null;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium leading-4 ${
      r.atrasado ? "text-red-500" : "text-foreground"
    }`}>
      <CalendarClock className="h-3 w-3 shrink-0" />
      {r.atrasado ? "previa " : "chega "}{diaCurto(r.previsao_entrega)}
      {r.atrasado && " · atrasado"}
    </span>
  );
}

/**
 * ⚠️ O STATUS ANDA, e quem lê precisa andar junto.
 *
 * `pendente → enviado → entregue → lido`, com `falhou` ao lado (a escada é a
 * `carbo_msg_status_rank`, e o webhook da Meta empurra o status para a frente
 * sozinho). O tipo `EnvioMsg` já listava os sete valores; os TRÊS lugares desta
 * tela que o leem conheciam só quatro — e o resultado é a doença conhecida
 * deste repo ao contrário: **quanto MELHOR foi a entrega, pior a tela leu.**
 *
 * Medido em 05/10/2026 num pedido cuja mensagem está visível no chat, lida pelo
 * cliente:
 *
 * ```
 * status      card            lista de avisos        filtro
 * entregue    chip NENHUM     "não enviado"          em nenhum dos três
 * lido        chip NENHUM     "não enviado"          em nenhum dos três
 * falhou      chip NENHUM     "não enviado"          em nenhum dos três
 * ```
 *
 * ⚠️ A linha do `falhou` é a cara: uma mensagem que a Meta RECUSOU ficava
 * idêntica a uma que nunca foi mandada, e sumia de "Aviso com erro" — que é o
 * único lugar onde alguém iria procurar número com problema de recebimento.
 *
 * Estas duas listas existem para a resposta ser UMA só nos três lugares. Status
 * novo entra aqui, nunca num `if` de tela.
 */
const CHEGOU_AO_CLIENTE = new Set(["enviado", "entregue", "lido"]);
const NAO_CHEGOU_POR_FALHA = new Set(["erro", "falhou"]);

/**
 * O telefone PARECE errado? — um aviso no card, nunca uma trava.
 *
 * Pedido do dono do processo em 05/10/2026, depois de medir as falhas da Meta:
 * todas eram `131026` (o número não recebe WhatsApp), e a maior parte tinha
 * cara de erro de DIGITAÇÃO — principalmente o 9 que se esquece depois do DDD
 * (`84 87346304` em vez de `84 9 87346304`).
 *
 * ⚠️ AVISA, NÃO IMPEDE. O card anda na esteira normalmente: a regra é do
 * pedido, não da mensagem, e travar a entrega por causa do telefone seria
 * trocar um cliente sem aviso por um cliente sem produto.
 *
 * ⚠️ É PALPITE, e a tela diz que é ("parece"). Quem afirma é a Meta: quando há
 * um `131026` registrado para o pedido, o texto deixa de ser palpite e passa a
 * dizer que a entrega FOI recusada — fato vence regra.
 *
 * As regras são as do plano de numeração brasileiro, não chute:
 *  - celular tem 9 dígitos depois do DDD e começa com 9 (desde 2016 em todo
 *    o país);
 *  - 8 dígitos começando com 6–9 é celular no formato ANTIGO, sem o 9;
 *  - 8 dígitos começando com 2–5 é telefone FIXO, que não tem WhatsApp.
 *
 * ⚠️ Número estrangeiro ou de tamanho que não se reconhece NÃO gera aviso:
 * acusar o que não se sabe ler seria o `Math.round` inventando `×1` — resposta
 * no lugar de ausência.
 */
function avisoDoTelefone(fone: string | null): { titulo: string; detalhe: string } | null {
  // `+` seguido de outro país: estrangeiro, e as regras abaixo não se aplicam.
  // Sem esta guarda, `+1 415 555 0100` vira 11 dígitos e é lido como (14),
  // um DDD brasileiro de verdade — e o aviso acusaria um número correto.
  if (/^\s*\+(?!\s*55)/.test(fone ?? "")) return null;
  let d = (fone ?? "").replace(/\D/g, "");
  if (!d) return null;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return null;

  const ddd = d.slice(0, 2);
  const resto = d.slice(2);
  /* ⚠️ Espaço e hífen INQUEBRÁVEIS dentro do número: renderizado, a sugestão
     saía "(84) 9 8734-" numa linha e "6304" na outra — e número partido é
     número que alguém copia pela metade. */
  const fmt = (n: string, com9 = false) =>
    `(${ddd})\u00a0${com9 ? "9\u00a0" : ""}${n.slice(0, 4)}\u2011${n.slice(4)}`;

  // Preenchimento: o checkout exige telefone e o cliente digita qualquer coisa.
  if (/^(\d)\1+$/.test(resto)) {
    return {
      titulo: "Telefone parece de preenchimento",
      detalhe: `(${ddd}) ${resto} — o mesmo dígito repetido. Confirme o contato por e-mail.`,
    };
  }

  if (resto.length === 8 && /^[6-9]/.test(resto)) {
    return {
      titulo: "Possível celular sem o 9 depois do DDD",
      detalhe: `Cadastrado como ${fmt(resto)}. Provavelmente é ${fmt(resto, true)}.`,
    };
  }

  if (resto.length === 8 && /^[2-5]/.test(resto)) {
    return {
      titulo: "Telefone parece FIXO",
      detalhe: `${fmt(resto)} — telefone fixo não tem ` +
               `WhatsApp, então os avisos não chegam. Peça um celular ao cliente.`,
    };
  }

  if (resto.length === 9 && !resto.startsWith("9")) {
    return {
      titulo: "Telefone com formato incomum",
      detalhe: `(${ddd}) ${resto} — celular com 9 dígitos começa com 9.`,
    };
  }

  return null;
}

/* ── O aviso ao cliente, como sinal visual ─────────────────────────────────
 *
 * A pergunta que isto responde é "o cliente foi avisado desta etapa?", e ela
 * tem MAIS de duas respostas. Reduzir tudo a um ✓/✗ esconderia justamente os
 * casos que importam: a linha que ficou em `erro` porque o n8n caiu no meio do
 * envio, e a que virou `ignorado` porque o pedido não tinha telefone. Os dois
 * são "não recebeu", e cada um se resolve de um jeito diferente.
 *
 * ⚠️ A ausência de registro só vira alerta quando o template da etapa está
 * ATIVO. Com o aviso desligado não se espera envio nenhum, e pintar o quadro
 * inteiro de âmbar por causa de uma função que ninguém ligou é o tipo de ruído
 * que ensina a equipe a ignorar a cor — aí ela não serve no dia em que estiver
 * certa.
 */
// `soIcone`: "sem telefone" aparecia em âmbar em quase todo card do ML e da
// PayT (no ML a ausência é permanente) — alerta que aparece em tudo deixa de
// ser lido. Vira um ícone discreto com a explicação no `title`; continua
// VISÍVEL, só sem gritar. "na fila" também sai do âmbar: é o normal de passagem.
type Sinal = { tom: string; rotulo: string; Icon: typeof BellRing; soIcone?: boolean } | null;

function sinalDoAviso(e: EnvioMsg | undefined, esperado: boolean, temFone: boolean): Sinal {
  // ⚠️ "sem telefone" vem ANTES de "sem aviso", e a ordem é a informação.
  //
  // Pedido sem telefone não entra na `carbo_msg_fila` — ela exige
  // `cliente_fone is not null`. Por não entrar, não gera linha em
  // `carbo_msg_envios`: não fica erro, não fica ignorado, fica INVISÍVEL. Sem
  // esta distinção o card diria "sem aviso", que manda investigar o disparo
  // quando o problema é o cadastro.
  //
  // No Mercado Livre isso é permanente: a plataforma não expõe o telefone do
  // comprador, nem para nós nem para o Bling. Dizer o motivo aqui é o que
  // impede a pergunta "por que o cliente do ML nunca recebe?" ficar sem
  // resposta dentro do sistema.
  if (!temFone && !e) {
    return esperado
      ? { tom: "text-muted-foreground/70", rotulo: "sem telefone", Icon: PhoneOff, soIcone: true }
      : null;
  }
  if (e) {
    // ⚠️ `enviado`, `entregue` e `lido` dão o MESMO chip, de propósito. A
    // diferença entre eles é informação de diagnóstico e mora na lista de
    // avisos, em texto; no card ela viraria uma terceira cor num quadro que já
    // tem cinco, e cor demais é como se aprende a não olhar nenhuma.
    if (CHEGOU_AO_CLIENTE.has(e.status))
      return { tom: "text-emerald-500", rotulo: "avisado", Icon: BellRing };
    // ⚠️ `falhou` vem do webhook da Meta e é o caso que NÃO tinha chip nenhum:
    // a Meta recusou a entrega e o card ficava idêntico a um pedido sem aviso
    // esperado. É exatamente o "número com problema de recebimento".
    if (NAO_CHEGOU_POR_FALHA.has(e.status))
      return { tom: "text-red-500", rotulo: "falhou", Icon: BellOff };
    if (e.status === "pendente") return { tom: "text-muted-foreground", rotulo: "na fila",  Icon: Clock    };
    // A transportadora registrou avaria (ou extravio, devolução…): o aviso de
    // entrega foi SEGURADO de propósito, e uma pessoa precisa olhar.
    if (seguradoPelaTransp(e)) return { tom: "text-amber-500", rotulo: "aviso segurado", Icon: BellOff };
    // `ignorado` é duas coisas. Sem telefone é problema e aparece; marco zero
    // (pedido que já existia quando o aviso foi ligado) é decisão nossa e some.
    if ((e.motivo ?? "").startsWith("telefone"))
      return { tom: "text-muted-foreground/70", rotulo: "sem telefone", Icon: PhoneOff, soIcone: true };
    return null;
  }
  return esperado ? { tom: "text-amber-500", rotulo: "sem aviso", Icon: BellOff } : null;
}

const TOM_DO_ATENDIMENTO: Record<ResumoDoAtendimento["nivel"], string> = {
  espera: "text-red-500",
  andando: "text-sky-600 dark:text-sky-400",
  passado: "text-muted-foreground",
  nenhum: "text-muted-foreground/70",
};

/** O cliente foi avisado do problema que a transportadora registrou? (20261345) */
function sinalDoAvisoDoProblema(aviso: EnvioMsg | undefined, sac: EnvioMsg | undefined): Sinal {
  // Duas mensagens (20261346): o aviso pelo CarboZé e a do SAC, que abre o atendimento.
  const chegou = (e?: EnvioMsg) => !!e && CHEGOU_AO_CLIENTE.has(e.status);
  const falhou = (e?: EnvioMsg) => !!e && NAO_CHEGOU_POR_FALHA.has(e.status);
  if (chegou(aviso) || chegou(sac))
    return { tom: "text-emerald-500", rotulo: "cliente avisado do problema", Icon: BellRing };
  if (falhou(aviso) || falhou(sac))
    return { tom: "text-red-500", rotulo: "aviso do problema não chegou", Icon: BellOff };
  return null;
}

function ChipAviso({ sinal }: { sinal: Sinal }) {
  if (!sinal) return null;
  const { tom, rotulo, Icon, soIcone } = sinal;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 text-[10px] font-medium leading-4 ${tom}`}
          title={soIcone ? "Sem telefone — o cliente não recebe aviso" : `Aviso ao cliente: ${rotulo}`}
          aria-label={rotulo}>
      <Icon className="h-3 w-3 shrink-0" />
      {!soIcone && rotulo}
    </span>
  );
}

// ── Card ────────────────────────────────────────────────────────────────────
//
// ⚠️ ALTURA é o orçamento deste componente. A versão anterior tinha ~170px:
// numa coluna de 700px cabiam 3,5 cards, e era ISSO que fazia a tela parecer
// esticada e vazia — não a largura, não a fonte. O alvo aqui é ~100px, ou seis
// cards por coluna. Antes de acrescentar qualquer linha, pergunte de onde ela
// tira o espaço.
//
// Quatro linhas, sempre na mesma ordem (04/11/2026, pedido do dono do
// processo: "parece confuso"): quem e quanto · canal, cidade e idade · UM
// alerta e onde está · conferência (transportadora, NF, rastreio) em cinza. O
// canal voltou a ser chip — curto e na linha que já existia, sem custar altura.
function Card({ row, rastreio, cor, sinal, parada, problema, julgado, onClick, tratado, etapaDeOrigem, avisoDoProblema, atendimento }: {
  row: EsteiraRow; rastreio?: RastreioCard; cor: string; sinal: Sinal;
  // Na coluna "Com problema": a etapa em que o pedido estava.
  etapaDeOrigem?: string;
  // O cliente foi avisado do problema da transportadora? (20261345)
  avisoDoProblema?: Sinal;
  // Na coluna "Com problema": o pedido já tem (ou teve) atendimento? (20261347)
  atendimento?: ResumoDoAtendimento;
  // O que a transportadora registrou (avaria, extravio, devolução…).
  problema?: ProblemaTransp;
  // O que o Pós-venda julga deste pedido (ver `Julgado`).
  julgado?: Julgado;
  // Encerrado na Pendências — só chega aqui com o botão "Tratados" ligado.
  tratado?: boolean;
  // ⚠️ Vem da view `carbo_esteira_parados`, não de conta feita aqui. A mesma
  // linha alimenta o alerta do sininho — recalcular no navegador criaria duas
  // verdades sobre o mesmo pedido, e a que o time veria não seria a que
  // dispara o aviso.
  parada?: ParadoRow;
  onClick: () => void;
}) {
  const alertas = alertasDoCard(row, rastreio, parada, problema, julgado);
  const principal = alertas[0];
  // Com o julgamento do Pós-venda, "parado" é o que ELE diz (já está nos alertas).
  const parado = julgado ? false : empacado(row);
  const quando = idade(row.data_pedido);
  const cidade = row.entrega_cidade ? `${row.entrega_cidade}/${row.entrega_uf}` : null;
  const emPreparacao = row.me_situacao === "rascunho" || row.me_situacao === "pago";
  const atrasado = rastreio?.atrasado && !rastreio?.entregue_em;
  const evento = rastreio?.eventos?.[0]?.descricao;
  const origem = origemDoRastreio(row.rastreio_origem);
  const transporte = [row.transportadora, row.servico].filter(Boolean).join(" · ");

  /* A BORDA é o sinal de "precisa de atenção" — vermelha para erro, âmbar para
     aviso. A faixa da esquerda fica SEMPRE na cor da etapa: antes ela virava
     vermelha no atraso, e o vermelho competia com o das três linhas de alerta. */
  const borda = principal?.nivel === "erro" ? "border-red-500/50"
              : principal?.nivel === "aviso" || parado ? "border-amber-500/40" : "";

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } }}
      data-problema-transp={problema?.estado}
      data-na-fila={julgado ? (naFila(julgado.item) ? motivoDaFila(julgado.item) : undefined) : undefined}
      className={`group relative cursor-pointer rounded-lg border bg-card px-3 py-2.5 pl-3.5 transition-all
        hover:border-carbo-green/50 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-carbo-green/40 ${borda}`}
    >
      <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full" style={{ background: cor }} />

      {/* 1. Quem e quanto. */}
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-tight">
          {row.cliente ?? "—"}
        </span>
        <span className="shrink-0 text-[13px] font-semibold tabular-nums">
          {brl(row.total)}
        </span>
      </div>

      {/* 2. Canal, aviso ao cliente e há quanto tempo. A idade só ganha cor
          quando o pedido está empacado — o resto do tempo é cinza, como dado.
          A cidade desceu para a linha de conferência: aqui ela era cortada
          até sobrar uma letra ("N.", "C…"). */}
      <div className="mt-1 flex items-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
        <ChipCanal canal={row.canal} />
        <span className="flex-1" />
        <ChipAviso sinal={sinal} />
        {quando && (
          <span className={`shrink-0 tabular-nums ${parado ? "font-semibold text-amber-500" : ""}`}>
            {quando}
          </span>
        )}
      </div>

      {etapaDeOrigem && (
        <div className="mt-1 flex items-center gap-1 text-[10px] font-medium leading-4 text-muted-foreground" data-etapa-de-origem>
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: cor }} />
          <span className="truncate">{etapaDeOrigem}</span>
        </div>
      )}

      {/* Linha própria: na linha do canal ele empurrava a idade para fora do card. */}
      {tratado && (
        <div className="mt-1.5 text-[10px] leading-4">
          <span className="rounded bg-emerald-500/10 px-1 font-medium text-emerald-500">tratado na Pendências</span>
        </div>
      )}

      {/* 3. UM alerta (o mais grave) e onde a encomenda está. */}
      {(principal || avisoDoProblema || atendimento || evento || emPreparacao || (rastreio && !atrasado)) && (
        <div className="mt-2 space-y-1 border-t border-border/50 pt-2">
          {principal && (
            <div className="flex items-center gap-1.5">
              <ChipAlerta a={principal} />
              {alertas.length > 1 && (
                <span className="shrink-0 rounded bg-muted px-1 text-[10px] font-medium tabular-nums text-muted-foreground"
                      title={alertas.slice(1).map((x) => x.texto).join(" · ")}>
                  +{alertas.length - 1}
                </span>
              )}
            </div>
          )}
          {avisoDoProblema && (
            <div className={`flex min-w-0 items-center gap-1 text-[11px] font-medium leading-4 ${avisoDoProblema.tom}`} data-aviso-do-problema>
              <avisoDoProblema.Icon className="h-3 w-3 shrink-0" />
              <span className="truncate">{avisoDoProblema.rotulo}</span>
            </div>
          )}
          {atendimento && (
            <div className={`flex min-w-0 items-center gap-1 text-[11px] font-medium leading-4 ${TOM_DO_ATENDIMENTO[atendimento.nivel]}`}
                 data-atendimento={atendimento.nivel} title={atendimento.texto}>
              <MessageCircle className="h-3 w-3 shrink-0" />
              <span className="truncate">{atendimento.texto}</span>
            </div>
          )}
          {(emPreparacao || (!atrasado && (rastreio?.entregue_em || rastreio?.previsao_entrega)) || evento) && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-4">
              {emPreparacao && (
                <span className="shrink-0 rounded bg-sky-500/10 px-1 text-[10px] text-sky-500">etiqueta em preparação</span>
              )}
              {!atrasado && <ChipPrevisao r={rastreio} />}
              {evento && (
                <span className="flex min-w-0 max-w-full items-center gap-1 text-muted-foreground">
                  <MapPin className="h-3 w-3 shrink-0" />
                  <span className="truncate">{evento}</span>
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* 4. Conferência: cidade, transportadora, NF e rastreio — tudo em cinza. O
          rastreio TRUNCA em vez de quebrar em três linhas; o botão copia ele
          inteiro. */}
      {(cidade || transporte || origem) && (
        <div className="mt-1.5 flex min-w-0 items-center gap-1 text-[10px] leading-4 text-muted-foreground/70">
          {transporte && <Truck className="h-3 w-3 shrink-0" />}
          <span className="truncate">{[cidade, transporte, origem].filter(Boolean).join(" · ")}</span>
        </div>
      )}
      <div className="mt-1 flex items-center justify-between gap-2 text-[10px] leading-4 text-muted-foreground/70">
        <span className="shrink-0">
          {row.nf_numero ? `NF ${row.nf_numero}` : "sem NF"} · {dia(row.data_pedido)}
        </span>
        {row.rastreio && (
          <BotaoCopiar texto={row.rastreio} oque="Rastreio" truncar className="min-w-0 font-mono" />
        )}
      </div>
    </div>
  );
}

// ── Trajeto ─────────────────────────────────────────────────────────────────
//
// O caminho do volume, do mais recente para o mais antigo. Quem preenche são o
// `ecommerce-sync` (Mercado Envios) e o `rastreio-sync` (Melhor Envio). A tela
// só desenha: nenhuma etapa é deduzida aqui.
// ⚠️ Duas fontes contam a mesma história, e elas discordam.
//
// A COLUNA vem da plataforma (a Nuvemshop/ML avisa que entregou). O TRAJETO vem
// da transportadora, via Melhor Envio — que não expõe lista de eventos, só
// marcos, e às vezes fica dias atrás do que o site da transportadora já mostra.
//
// Um pedido apareceu na coluna "Entregue" com o trajeto parado em "Postado —
// coletado pela transportadora", em verde, como se fosse o estado atual. O
// pacote estava entregue desde a véspera. Quem abriu o card não teve como
// saber qual das duas acreditar, e essa dúvida é pior que informação faltando.
//
// A regra passa a ser explícita: a plataforma manda. Quando ela está à frente,
// o trajeto perde o destaque de "estado atual" e ganha um aviso dizendo que é
// leitura velha da transportadora — em vez de competir em silêncio.
function Trajeto({ r, etapa }: { r?: RastreioCard; etapa?: EtapaEsteira }) {
  const plataformaEntregou = etapa === "entregue";
  const rastreioAtrasado = plataformaEntregou && !r?.entregue_em;

  if (!r) {
    return (
      <p className="text-[11px] text-muted-foreground">Ainda não consultado.</p>
    );
  }

  return (
    <div className="space-y-2">
      {rastreioAtrasado && (
        <div className="flex items-start gap-1.5 rounded bg-carbo-green/10 px-2 py-1.5 text-[11px] text-carbo-green">
          <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>
            <strong>A plataforma já confirmou a entrega.</strong> O histórico da
            transportadora ainda não foi atualizado.
          </span>
        </div>
      )}

      {r.erro && (
        <div className="flex items-start gap-1.5 rounded bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-600 dark:text-amber-500">
          <AlertTriangle className="h-3.5 w-3.5 mt-px shrink-0" />
          <span>Não consegui ler o histórico desta transportadora: {r.erro}</span>
        </div>
      )}

      {r.eventos.length === 0 && !r.erro && (
        <p className="text-[11px] text-muted-foreground">
          A transportadora ainda não registrou movimentação neste código.
        </p>
      )}

      {r.eventos.length > 0 && (
        <ol className="relative">
          {r.eventos.map((e, i) => {
            // O ponto verde diz "é aqui que o pedido está". Quando a
            // plataforma já entregou, nenhum evento da transportadora tem esse
            // direito — era exatamente o "Postado" em verde num pacote já
            // entregue que causava a confusão.
            const atual = i === 0 && !rastreioAtrasado;
            return (
              <li key={`${e.ocorrido_em}-${i}`} className="flex gap-3">
                <div className="flex flex-col items-center pt-1">
                  <span className={`shrink-0 rounded-full ring-2 ring-background ${
                    atual ? "h-2.5 w-2.5 bg-carbo-green" : "h-2 w-2 bg-muted-foreground/40"
                  }`} />
                  {i < r.eventos.length - 1 && <span className="w-px flex-1 bg-border" />}
                </div>
                <div className="min-w-0 pb-3">
                  <div className={`text-xs leading-snug ${atual ? "font-semibold" : "text-muted-foreground"}`}>
                    {e.descricao}
                  </div>
                  <div className="text-[10px] text-muted-foreground tabular-nums">
                    {dataHora(e.ocorrido_em)}
                    {(e.cidade || e.uf) && ` · ${[e.cidade, e.uf].filter(Boolean).join("/")}`}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <p className="text-[10px] text-muted-foreground">
        Consultado {dataHora(r.consultado_em)}
      </p>
    </div>
  );
}

/* ── Histórico de avisos, dentro do card ──────────────────────────────────
 *
 * Fora do card cabe UM sinal: o da etapa atual. Aqui cabe a série inteira, e
 * ela é outra pergunta — "o cliente acompanhou o pedido, ou só soube no fim?".
 * Quem vai falar com um cliente irritado precisa saber o que ele já recebeu
 * antes de abrir a boca.
 *
 * `saiu_entrega` aparece na lista mesmo não sendo coluna da esteira: ela É uma
 * mensagem, vem do rastreio, e omiti-la aqui faria a série parecer completa
 * quando não está.
 */
/**
 * A faixa de "possível número com erro" no topo do card.
 *
 * ⚠️ Duas fontes, e a ordem entre elas é a regra: a RECUSA da Meta (`131026`
 * registrado em qualquer aviso do pedido) é fato e vence; o formato do número
 * é palpite e só aparece sozinho. Quando os dois existem, o palpite vira a
 * EXPLICAÇÃO do fato ("a Meta recusou — e o número parece sem o 9").
 *
 * Sem nenhum dos dois, não renderiza nada: faixa permanente em todo card é a
 * doença do sininho com 70 itens.
 */
function AvisoDoTelefone({ row, avisos }: {
  row: EsteiraRow; avisos?: Map<string, EnvioMsg>;
}) {
  let recusado = false;
  let chegou = false;
  if (avisos) {
    const prefixo = `${row.bling_id}:`;
    for (const [chave, e] of avisos) {
      if (!chave.startsWith(prefixo)) continue;
      if (e.status === "falhou" && e.erro_codigo === 131026) recusado = true;
      if (e.status === "entregue" || e.status === "lido") chegou = true;
    }
  }

  /* ⚠️ ENTREGA PROVADA CALA O PALPITE — e isto não é detalhe, é a regra.
     Na Meta, muita conta brasileira antiga existe SEM o 9 (o `wa_id` volta com
     12 dígitos) e recebe normalmente. Testado contra o pedido do João Luis, que
     recebeu e reagiu à mensagem: sem esta linha, o card dele acusaria
     "possível celular sem o 9" — um alarme sobre o número que FUNCIONA, no
     exemplo que motivou o aviso. Fato vence regra nos dois sentidos: a recusa
     confirma a suspeita, a entrega a desmente.
     `enviado` NÃO conta como prova: é só a Meta aceitando o pedido de envio. */
  const palpite = chegou ? null : avisoDoTelefone(row.cliente_fone);
  /* E a entrega também vence a RECUSA antiga: o telefone do pedido pode ter
     sido corrigido entre uma etapa e outra (medido: o pedido 26713027295 tem
     dois números diferentes no histórico de falhas). Mensagem entregue depois
     prova que o contato ATUAL funciona. */
  if (chegou) recusado = false;

  if (!palpite && !recusado) return null;

  return (
    <div className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
      recusado ? "border-red-500/40 bg-red-500/10" : "border-amber-500/40 bg-amber-500/10"}`}>
      <AlertTriangle className={`mt-px h-3.5 w-3.5 shrink-0 ${
        recusado ? "text-red-500" : "text-amber-500"}`} />
      <div className="min-w-0 space-y-0.5">
        <p className={`font-medium ${recusado ? "text-red-500" : "text-amber-500"}`}>
          {recusado
            ? "A Meta não conseguiu entregar: este número não recebe WhatsApp"
            : palpite!.titulo}
        </p>
        {palpite && (
          <p className="leading-snug text-muted-foreground">
            {recusado ? `${palpite.titulo}. ${palpite.detalhe}` : palpite.detalhe}
          </p>
        )}
        {/* Dizer que o card NÃO para é parte do aviso: sem isso a pessoa
            procura o pedido travado que não existe. */}
        {/* ⚠️ "Não chegam" só com a recusa da Meta na mão. Sem ela é palpite,
            e afirmar a consequência de um palpite é inventar o fato. */}
        <p className="text-[11px] text-muted-foreground/70">
          {recusado
            ? "O pedido segue na esteira normalmente — só os avisos por WhatsApp não chegam."
            : "O pedido segue na esteira normalmente — os avisos por WhatsApp podem não chegar."}
        </p>
      </div>
    </div>
  );
}

function AvisosDoCliente({ row, avisos, templates }: {
  row: EsteiraRow;
  avisos?: Map<string, EnvioMsg>;
  templates?: Array<{ etapa: EtapaMsg; ativo: boolean; titulo: string }>;
}) {
  const liberar = useLiberarAviso();
  const liberarAviso = async (etapa: EtapaMsg, titulo: string) => {
    const ok = await confirmar({
      titulo: `Enviar "${titulo}" ao cliente?`,
      mensagem: "A transportadora registrou um problema neste envio.",
      confirmar: "Enviar aviso",
    });
    if (!ok) return;
    liberar.mutate({ blingId: row.bling_id, etapa },
      { onSuccess: () => toast.success("Aviso liberado"),
        onError: (e) => toast.error(`Não liberou: ${(e as Error).message}`) });
  };
  return (
    <ul className="space-y-1.5">
      {ORDEM_ETAPAS.map((etapa) => {
        const e = avisos?.get(`${row.bling_id}:${etapa}`);
        const t = templates?.find((x) => x.etapa === etapa);
        const segurado = seguradoPelaTransp(e);
        const marcoZero = e?.status === "ignorado" && !segurado && !(e.motivo ?? "").startsWith("telefone")
          // ⚠️ A recompra ignora o 2º pedido da MESMA pessoa (o envio dedupe por
          // telefone). Isso não é marco zero, e o motivo escrito é a explicação.
          && !(e.motivo ?? "").startsWith("mesma pessoa");

        /* ⚠️ As etapas do CARRINHO não são do pedido.
           Elas são chaveadas pelo id do CHECKOUT, nunca pelo `bling_id` de um
           pedido, então aqui nunca vão ter linha — e, com o template ligado,
           três linhas fixas diziam "sem registro de envio" para avisos que não
           têm como existir neste card. Aparecem só se houver registro, que é o
           cuidado seguro: esconder nunca esconde dado. */
        if (etapa.startsWith("carrinho_") && !e) return null;

        /* ⚠️ "A etapa ainda não aconteceu" ≠ "o aviso não saiu", e as duas
           pediam coisas opostas. Um pedido em separação mostrava CINCO linhas
           em âmbar por avisos cujo FATO ainda não existe (a NF não foi
           emitida, a etiqueta não foi gerada) — alarme permanente em cima do
           funcionamento normal, que é como se ensina alguém a parar de ler
           esta lista. */
        const ondeEsta = ORDEM_ETAPAS.indexOf(row.etapa as EtapaMsg);
        const aindaNao = !e && ondeEsta >= 0 && ORDEM_ETAPAS.indexOf(etapa) > ondeEsta;

        // ⚠️ A ESCADA: `lido` vence `entregue`, que vence `enviado`. Os três
        // são sucesso e saem em verde; o que muda é até onde a mensagem foi, e
        // é esse detalhe que diz se um número está recebendo ou não.
        const { tom, texto } =
          e?.status === "lido"     ? { tom: "text-emerald-500", texto: `lido ${dataHora(e.lido_em ?? e.entregue_em ?? e.enviado_em)}` }
        : e?.status === "entregue" ? { tom: "text-emerald-500", texto: `entregue ${dataHora(e.entregue_em ?? e.enviado_em)}` }
        : e?.status === "enviado"  ? { tom: "text-emerald-500", texto: `enviado ${dataHora(e.enviado_em)}` }
          // ⚠️ `falhou` é do webhook da Meta e NÃO trazia `motivo` — caía em
          // "não enviado", em âmbar, igualzinho a nunca ter saído. O código da
          // Meta (`131047`, `132000`…) é o que diz o que fazer, então ele é o
          // texto quando não há motivo escrito.
        : e && NAO_CHEGOU_POR_FALHA.has(e.status)
                                   ? { tom: "text-red-500",     texto: e.motivo ?? (e.erro_codigo ? `meta ${e.erro_codigo}` : "falhou") }
        : segurado                 ? { tom: "text-amber-500",   texto: `segurado: ${motivoDoSegurado(e)}` }
        : esperandoATransp(e)      ? { tom: "text-muted-foreground", texto: "conferindo o rastreio" }
        : e?.status === "pendente" ? { tom: "text-amber-500",   texto: e.motivo ?? "na fila" }
        : marcoZero                ? { tom: "text-muted-foreground/60", texto: "antes do aviso existir" }
        : e                        ? { tom: "text-amber-500",   texto: e.motivo ?? "não enviado" }
        : aindaNao                 ? { tom: "text-muted-foreground/60", texto: "ainda não" }
        : t?.ativo                 ? { tom: "text-amber-500",   texto: "sem registro de envio" }
        :                            { tom: "text-muted-foreground/60", texto: "aviso desligado" };

        return (
          <li key={etapa} className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {t?.titulo ?? etapa}
            </span>
            <span className={`shrink-0 ${tom}`} data-aviso-estado={segurado ? "segurado" : undefined}>{texto}</span>
            {segurado && (
              <button type="button" data-aviso-liberar disabled={liberar.isPending}
                      onClick={() => liberarAviso(etapa, t?.titulo ?? etapa)}
                      className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted disabled:opacity-50">
                Enviar mesmo assim
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ── Detalhe ─────────────────────────────────────────────────────────────────

/**
 * ⚠️ Quem encolhe é o RÓTULO, não o valor.
 *
 * A primeira versão tinha `shrink-0` no rótulo. Com um item chamado
 * "Descarbonizante Carbozé Moto 10ml - Tratamento De Combustível E Proteção do
 * Motor", ele se recusava a encolher, esticava a linha, e a largura vazava para
 * o diálogo inteiro — que saía da tela pela esquerda com o valor espremido em
 * uma letra por linha.
 *
 * Valor é curto e previsível (moeda, data, número); rótulo é texto de terceiro
 * e pode ter qualquer tamanho. Então o valor fica firme e o rótulo cede.
 */
function Linha({ label, valor }: { label: React.ReactNode; valor: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="min-w-0 flex-1 break-words text-[11px] leading-snug text-muted-foreground">
        {label}
      </span>
      <span className="max-w-[60%] shrink-0 break-words text-right text-xs">{valor}</span>
    </div>
  );
}

function Bloco({ titulo, icon: Icon, children }: {
  titulo: string; icon: React.ElementType; children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-lg border bg-muted/20 p-3">
      <h4 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        <Icon className="h-3.5 w-3.5" /> {titulo}
      </h4>
      {children}
    </section>
  );
}

/**
 * ⚠️ EXPORTADO, e não só usado aqui: a tela de Conversas abre ESTE MESMO card
 * para o pedido de que a conversa trata, em vez de mandar a pessoa para a
 * Esteira e fazê-la procurar. Duas cópias do card divergiriam em silêncio — é
 * a doença que o `quotePdf.ts` do `mkt` já pagou, e ninguém percebe porque
 * divergir aqui não dá erro, dá dois cards diferentes sobre o mesmo pedido.
 *
 * ⚠️ Por isso as props de contexto são OPCIONAIS. A Esteira tem os mapas de
 * rastreio e de avisos da página inteira; quem abre um pedido só passa o que
 * conseguiu para aquele. Faltar qualquer um deles esconde a seção, nunca
 * quebra o card.
 */
/**
 * O que a transportadora registrou neste pedido (avaria, extravio, devolução…).
 * Vermelho enquanto ninguém pegou; âmbar em tratamento; cinza resolvido.
 * O tratamento mora no Pós-venda do Atendimento: daqui só se chega lá.
 */
function ProblemaDaTransportadora({ row, problema, aviso, avisoSac, atendimento }: {
  row: EsteiraRow; problema?: ProblemaTransp;
  // A conversa e o caso deste pedido (20261347). `undefined` = não se sabe.
  atendimento?: AtendimentoDoPedido | null;
  // As duas mensagens do problema (20261346): o aviso pelo CarboZé e a do SAC.
  aviso?: EnvioMsg;
  avisoSac?: EnvioMsg;
}) {
  if (!problema) return null;
  const comoFoi = (e?: EnvioMsg) =>
    e && CHEGOU_AO_CLIENTE.has(e.status)
      ? `${e.status === "lido" ? "leu" : "enviado"} em ${dataHora(e.lido_em ?? e.entregue_em ?? e.enviado_em)}`
      : e && NAO_CHEGOU_POR_FALHA.has(e.status)
        ? `não chegou${e.erro_codigo ? ` (meta ${e.erro_codigo})` : ""}`
        : e?.status === "pendente" ? "na fila" : null;
  const avisado = comoFoi(aviso);
  const chamado = comoFoi(avisoSac);
  const cor = problema.estado === "pendente" ? "border-red-500/40 bg-red-500/5"
            : problema.estado === "em_tratamento" ? "border-amber-500/40 bg-amber-500/5"
            : "border-border bg-muted/30";
  const tom = problema.estado === "pendente" ? "text-red-500"
            : problema.estado === "em_tratamento" ? "text-amber-600 dark:text-amber-500"
            : "text-muted-foreground";
  const estado = problema.estado === "pendente" ? "Sem tratamento"
               : problema.estado === "em_tratamento" ? (porqueDoProblema(problema.porque) ?? "Em tratamento")
               : (porqueDoProblema(problema.porque) ?? "Resolvido");
  return (
    <div data-problema-detalhe={problema.estado}
         className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border px-3 py-2.5 ${cor}`}>
      <div className="min-w-0 flex-1">
        <div className={`flex items-center gap-1.5 text-sm font-semibold ${tom}`}>
          <PackageX className="h-4 w-4 shrink-0" />
          <span className="truncate">{rotuloDoProblema(problema.problema)}</span>
          {problema.em && <span className="shrink-0 font-normal">· {diaCurto(problema.em)}</span>}
        </div>
        {problema.titulo && (
          <div className="mt-0.5 truncate text-xs text-muted-foreground">Transportadora: {problema.titulo}</div>
        )}
        <div className="mt-0.5 text-xs">
          <span className="text-muted-foreground">Situação: </span>
          <span className="font-medium first-letter:uppercase">{estado}</span>
        </div>
        {atendimento !== undefined && (
          <div className="mt-0.5 text-xs" data-problema-atendimento>
            <span className="text-muted-foreground">Atendimento: </span>
            <span className="font-medium first-letter:uppercase">{resumoDoAtendimento(atendimento).texto}</span>
          </div>
        )}
        {(avisado || chamado) && (
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs" data-problema-aviso>
            {avisado && (
              <span><span className="text-muted-foreground">Aviso pelo CarboZé: </span><span className="font-medium">{avisado}</span></span>
            )}
            {chamado && (
              <span><span className="text-muted-foreground">Mensagem do SAC: </span><span className="font-medium">{chamado}</span></span>
            )}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {atendimento?.conversa && (
          <Button size="sm" variant="outline" className="h-8 gap-1.5" asChild>
            <a href={linkDaConversa(atendimento.conversa)} data-problema-conversa>
              <MessageCircle className="h-3.5 w-3.5" /> Abrir conversa
            </a>
          </Button>
        )}
        <Button size="sm" variant="outline" className="h-8 gap-1.5" asChild>
          <a href={`https://atendimento.carbohub.com.br/pos-venda?pedido=${row.bling_id}`}>
            <ExternalLink className="h-3.5 w-3.5" /> Abrir no Pós-venda
          </a>
        </Button>
      </div>
    </div>
  );
}

export function Detalhe({ row, rastreio, parada, problema, julgado, avisos, templates, atendimento, onClose }: {
  row: EsteiraRow; rastreio?: RastreioCard; parada?: ParadoRow;
  problema?: ProblemaTransp;
  // A conversa e o caso do pedido; `undefined` = não foi lido.
  atendimento?: AtendimentoDoPedido | null;
  julgado?: Julgado;
  avisos?: Map<string, EnvioMsg>;
  templates?: Array<{ etapa: EtapaMsg; ativo: boolean; titulo: string }>;
  onClose: () => void;
}) {
  const itens = Array.isArray(row.items) ? (row.items as any[]) : [];
  const endereco = [row.entrega_endereco, row.entrega_bairro].filter(Boolean).join(" — ");
  const cidade = [row.entrega_cidade, row.entrega_uf].filter(Boolean).join("/");
  const etapa = ETAPAS.find((e) => e.key === row.etapa);
  // Todos os alertas do card — no card só aparece o mais grave.
  const alertas = alertasDoCard(row, rastreio, parada, problema, julgado);
  const atrasado = rastreio?.atrasado && !rastreio?.entregue_em;
  // Está na fila do Pós-venda ou aguardando algo: o tratamento é lá.
  const noPosVenda = !!julgado?.item && !problema;

  return (
    <Dialog open onOpenChange={onClose}>
      {/* Largura amarrada à janela: `max-w` sozinho não impede um filho de
          esticar o contêiner, e foi assim que o diálogo saiu da tela. */}
      <DialogContent className="w-[min(48rem,calc(100vw-2rem))] max-w-none grid-cols-[minmax(0,1fr)] max-h-[88vh] overflow-y-auto overflow-x-hidden p-0">
        {/* Cabeçalho fixo: quem é, em que etapa está e quanto vale. É o que a
            pessoa confere antes de falar com o cliente. */}
        <DialogHeader className="sticky top-0 z-10 border-b bg-background/95 px-5 py-4 backdrop-blur">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <DialogTitle className="truncate text-base">{row.cliente ?? "Cliente"}</DialogTitle>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <CarboBadge variant="secondary">{row.canal ?? "—"}</CarboBadge>
                {etapa && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium">
                    <span className="h-2 w-2 rounded-full" style={{ background: etapa.color }} />
                    {etapa.label}
                  </span>
                )}
                {alertas.map((a) => (
                  <span key={a.texto} title={a.dica}
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${
                          a.nivel === "erro" ? "bg-red-500/10 text-red-500" : "bg-amber-500/10 text-amber-600 dark:text-amber-500"}`}>
                    <a.Icon className="h-3 w-3" /> {a.texto}
                  </span>
                ))}
              </div>
            </div>
            <div className="text-right">
              <div className="text-lg font-bold tabular-nums">{brl(row.total)}</div>
              <div className="text-[11px] text-muted-foreground">{dia(row.data_pedido)}</div>
            </div>
          </div>

          {/* Ações no topo: são o motivo de a maioria abrir este detalhe. */}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" className="h-8 gap-1.5"
                    onClick={() => copiar(mensagemCliente(row, rastreio), "Mensagem")}>
              <MessageSquare className="h-3.5 w-3.5" /> Copiar mensagem ao cliente
            </Button>
            {rastreio?.url_rastreio && (
              <Button size="sm" variant="outline" className="h-8 gap-1.5" asChild>
                <a href={rastreio.url_rastreio} target="_blank" rel="noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" /> Rastrear
                </a>
              </Button>
            )}
            {row.nf_pdf && (
              <Button size="sm" variant="outline" className="h-8 gap-1.5" asChild>
                <a href={row.nf_pdf} target="_blank" rel="noreferrer">
                  <FileText className="h-3.5 w-3.5" /> DANFE
                </a>
              </Button>
            )}
            {/* O link é montado da barra de endereço, não de uma constante:
                este arquivo é idêntico no admin e no Ops, e o caminho da tela
                difere entre os dois (/ecommerce/esteira × /logistica/esteira).
                Uma constante aqui mandaria metade do time para uma rota que não
                existe no app dela. */}
            <Button size="sm" variant="outline" className="h-8 gap-1.5"
                    onClick={() => copiar(
                      `${window.location.origin}${window.location.pathname}?pedido=${row.bling_id}`,
                      "Link do pedido",
                    )}>
              <Link2 className="h-3.5 w-3.5" /> Copiar link
            </Button>
            {noPosVenda && (
              <Button size="sm" variant="outline" className="h-8 gap-1.5" asChild>
                <a href={`https://atendimento.carbohub.com.br/pos-venda?pedido=${row.bling_id}`} data-abrir-posvenda>
                  <ExternalLink className="h-3.5 w-3.5" /> Abrir no Pós-venda
                </a>
              </Button>
            )}
          </div>
        </DialogHeader>

        <div className="space-y-3 px-5 pb-5">
          {/* ⚠️ O telefone vem ANTES do trajeto quando há suspeita: é a única
              coisa do card que pede uma ação de quem abriu — pedir outro
              contato — e embaixo de seis blocos ela não seria lida. */}
          <AvisoDoTelefone row={row} avisos={avisos} />

          <ProblemaDaTransportadora row={row} problema={problema}
                                    aviso={avisos?.get(`${row.bling_id}:problema_transporte`)}
                                    avisoSac={avisos?.get(`${row.bling_id}:problema_transporte_sac`)}
                                    atendimento={atendimento} />

          {/* Trajeto primeiro: é a pergunta mais frequente. Antes ele ficava
              no fim, depois de seis blocos de cadastro. */}
          {row.rastreio && (
            <Bloco titulo="Trajeto" icon={Truck}>
              <div className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Mini rotulo="Transportadora" valor={row.transportadora ?? "—"} />
                <Mini rotulo="Serviço" valor={row.servico ?? "—"} />
                <Mini
                  rotulo={rastreio?.entregue_em ? "Entregue em" : "Previsão"}
                  valor={diaCurto(rastreio?.entregue_em ?? rastreio?.previsao_entrega ?? null)}
                  destaque={atrasado ? "text-red-500" : rastreio?.entregue_em ? "text-emerald-500" : undefined}
                />
                <Mini rotulo="Volumes / peso"
                      valor={`${row.volumes ?? "—"}${row.peso_kg != null ? ` · ${row.peso_kg} kg` : ""}`} />
              </div>
              <div className="mb-3 flex items-center gap-1.5 text-xs">
                <span className="text-[11px] text-muted-foreground">Código</span>
                <BotaoCopiar texto={row.rastreio} oque="Rastreio" className="font-mono text-carbo-green" />
              </div>
              <Trajeto r={rastreio} etapa={row.etapa} />
            </Bloco>
          )}

          {/* Logo depois do trajeto, e antes dos blocos de cadastro: quem abre
              este diálogo para falar com um cliente precisa saber o que ele já
              recebeu ANTES de escrever a mensagem. */}
          <Bloco titulo="Avisos ao cliente" icon={MessageSquare}>
            <AvisosDoCliente row={row} avisos={avisos} templates={templates} />
          </Bloco>

          {!row.tem_status_da_plataforma && row.etapa !== "cancelado" && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-600 dark:text-amber-500">
              <AlertTriangle className="h-4 w-4 mt-px shrink-0" />
              <span>
                Plataforma não vinculada — o pedido não avança sozinho para “em trânsito” e “entregue”.
              </span>
            </div>
          )}

          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Bloco titulo="Pedido" icon={Hash}>
              {/* Primeiro o do CLIENTE: é este que vai na mensagem e é por ele
                  que a pessoa vai perguntar no atendimento. Os outros dois
                  continuam porque a operação fala com o Bling e com a loja por
                  eles — três números para três interlocutores. */}
              {row.pedido_codigo && (
                <Linha label="Nº do cliente"
                       valor={<BotaoCopiar texto={row.pedido_codigo} oque="Nº do cliente"
                                           className="font-mono text-carbo-green" />} />
              )}
              <Linha label="Nº no Bling" valor={row.pedido_numero ?? "—"} />
              <Linha label="Nº na loja" valor={row.pedido_loja ?? "—"} />
              {row.carboze_order_number && (
                <Linha label="No sistema" valor={row.carboze_order_number} />
              )}
            </Bloco>

            <Bloco titulo="Nota fiscal" icon={FileText}>
              <Linha label="Número" valor={row.nf_numero ?? <span className="text-muted-foreground">não emitida</span>} />
              <Linha label="Situação" valor={row.nf_situacao ?? "—"} />
              <Linha label="Emissão" valor={dia(row.nf_data)} />
              {row.nf_chave && (
                <Linha label="Chave" valor={
                  <BotaoCopiar texto={row.nf_chave} oque="Chave" className="font-mono text-[10px]" />
                } />
              )}
            </Bloco>

            <Bloco titulo="Cliente" icon={User}>
              <Linha label="Documento" valor={fmtDoc(row.cliente_doc)} />
              <Linha label="Telefone" valor={row.cliente_fone ? (
                <BotaoCopiar texto={fmtFone(row.cliente_fone)} oque="Telefone" />
              ) : <span className="text-muted-foreground">não informado</span>} />
            </Bloco>

            <Bloco titulo="Entrega" icon={MapPin}>
              <Linha label="Endereço" valor={endereco || <span className="text-muted-foreground">não informado</span>} />
              <Linha label="Cidade" valor={cidade || "—"} />
              <Linha label="CEP" valor={row.entrega_cep ?? "—"} />
            </Bloco>
          </div>

          {itens.length > 0 && (
            <Bloco titulo="Itens" icon={Box}>
              {/* Nome do produto em cima, valor embaixo à direita. Em duas
                  colunas, um nome de 80 caracteres não cabe em largura
                  nenhuma — e era ele que estourava o diálogo. */}
              <ul className="space-y-1.5">
                {itens.map((it, i) => (
                  <li key={i} className="min-w-0 border-b border-border/40 pb-1.5 last:border-0 last:pb-0">
                    <div className="break-words text-xs leading-snug">
                      <span className="text-muted-foreground">
                        {it?.quantidade ?? it?.quantity ?? 1}×
                      </span>{" "}
                      {it?.descricao ?? it?.name ?? "Produto"}
                    </div>
                    <div className="mt-0.5 text-right text-xs font-medium tabular-nums">
                      {brl(Number(it?.valor ?? it?.unit_price ?? 0))}
                    </div>
                  </li>
                ))}
              </ul>
            </Bloco>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Mini({ rotulo, valor, destaque }: {
  rotulo: string; valor: React.ReactNode; destaque?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{rotulo}</div>
      <div className={`truncate text-xs font-medium ${destaque ?? ""}`}>{valor}</div>
    </div>
  );
}

// ── Página ──────────────────────────────────────────────────────────────────

/**
 * Indicador inline, na barra de filtros.
 *
 * ⚠️ Já foi de dois jeitos errados: quatro cartões (110px de altura para quatro
 * números) e uma faixa de largura total (os quatro itens espalhados por 1850px,
 * cada um colado à esquerda da sua fatia, com um vão enorme no meio — "esticado
 * e pouco natural", e com razão).
 *
 * O certo é não ocupar largura que não precisa: os números entram na linha que
 * já existe, encostados à direita. A linha fica equilibrada (controles à
 * esquerda, leitura à direita), some um bloco inteiro de altura, e o quadro
 * ganha o espaço — que é o conteúdo desta tela.
 */
function Indicador({ icon: Icon, cor, rotulo, valor }: {
  icon: React.ElementType; cor: string; rotulo: string; valor: string;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1.5" title={rotulo}>
      <Icon className={`h-3.5 w-3.5 shrink-0 ${cor}`} />
      <span className="text-sm font-semibold leading-none tabular-nums">{valor}</span>
      <span className="text-[11px] leading-none text-muted-foreground">{rotulo}</span>
    </div>
  );
}

// Card da coluna "Pago" — deliberadamente mais magro que o outro.
//
// Aqui não existe NF, etiqueta, transportadora nem previsão: o pedido acabou de
// ser pago e o Bling ainda não o faturou. Repetir a estrutura do card normal
// com quatro campos vazios daria a impressão de dado faltando, quando é dado
// que ainda não nasceu.
//
// O que importa nesta coluna é uma coisa só: há quanto tempo está parado. Pago
// há 20 minutos é o fluxo normal; pago há 6 horas é alguém para cutucar — e é
// por isso que o tempo é o único elemento com cor.
//
// 29/12/2026: pedido que já estava no Bling (com nota) ficava aqui por dias,
// porque a coluna só o solta pelo código exato da transação. O banco passou a
// procurar o pedido no Bling por mais provas (`carbo_pago_situacao`): o card diz
// o que o Bling tem dele, e "Tirar do Pago" o tira na hora.
//
// 30/12/2026: o card diz se o aviso "recebemos o seu pagamento" saiu
// (`carbo_pagamento_aviso_situacao`). Só PayT e Nuvemshop recebem esse aviso.
function CardPago({ row, candidatos, resolvido, buscou, aviso }: {
  row: AguardandoRow;
  /** O aviso de pagamento deste pedido (só lojas próprias; ausente = nada a dizer). */
  aviso?: AvisoDePagamento;
  /** O que o Bling tem deste pedido (só vem para quem está parado há 2 h ou mais). */
  candidatos?: CandidatoDoPago[];
  /** Já saiu do Pago (o card só aparece com os tratados à vista). */
  resolvido?: PagoResolvido;
  /** A busca no Bling respondeu: sem candidato é "não achei", e não "não olhei". */
  buscou: boolean;
}) {
  const resolver = useResolverPago();
  const reabrir = useReabrirPago();
  const melhor = melhorCandidato(candidatos);
  const linha = melhor ? linhaDoCandidato(melhor) : null;
  const parado = row.minutos_parado > PAGO_PARADO_MIN;
  const etiqueta = etiquetaDoAviso(aviso);

  const tirar = async () => {
    if (melhor && provaLiga(melhor)) {
      const ok = await confirmar({
        titulo: "Tirar do Pago?",
        mensagem: `${row.cliente ?? `Pedido ${row.pedido_loja}`} é o pedido ${melhor.numero ?? "?"} do Bling${melhor.nf_numero ? `, NF ${melhor.nf_numero}` : ""}.`,
        confirmar: "Tirar do Pago",
      });
      if (!ok) return;
      resolver.mutate({ platform: row.platform, pedido: row.pedido_loja, conta: melhor.conta, blingId: melhor.bling_id },
        { onError: (e) => toast.error(`Não gravou: ${(e as Error).message}`) });
      return;
    }
    const motivo = await pedirTexto({
      titulo: "Tirar do Pago", rotulo: "Motivo", obrigatorio: true, confirmar: "Tirar do Pago",
    });
    if (!motivo) return;
    resolver.mutate({ platform: row.platform, pedido: row.pedido_loja, motivo },
      { onError: (e) => toast.error(`Não gravou: ${(e as Error).message}`) });
  };

  const horas = row.minutos_parado / 60;
  // A PayT leva até ~8 h para mandar ao Bling, e o tempo dela conta do
  // PAGAMENTO (`comRelogioDoPagamento`): vermelho só depois do prazo dela.
  const [ambar, vermelho] = row.platform === "payt" ? [4, 8] : [2, 6];
  const tom = horas >= vermelho ? "text-red-500" : horas >= ambar ? "text-amber-500" : "text-muted-foreground";
  const tempo = row.minutos_parado < 60
    ? `${Math.max(1, Math.round(row.minutos_parado))} min`
    : `${Math.floor(horas)}h`;

  return (
    <div className={`relative rounded-lg border bg-card px-3 py-2.5 pl-3.5 ${resolvido ? "opacity-70" : ""}`}
         data-pago={row.pedido_loja} data-pago-resolvido={resolvido ? "1" : undefined}>
      <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[#f59e0b]" />

      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-tight"
              title={row.cliente ?? undefined}>
          {row.cliente ?? `Pedido ${row.pedido_loja}`}
        </span>
        <span className="shrink-0 text-[13px] font-semibold tabular-nums">{brl(row.total)}</span>
      </div>

      <div className="mt-1 flex items-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
        <ChipCanal canal={row.canal} />
        {/* O número da loja (na PayT, o código do carrinho) se copia daqui: é o
            que se cola no painel da PayT para achar a venda. */}
        <BotaoCopiar texto={`#${row.pedido_loja}`} oque="Pedido" truncar className="-ml-1 min-w-0 flex-1" />
        {/* O telefone é a diferença entre poder e não poder avisar o cliente
            agora. Ausente, vira um ícone discreto (ML quase nunca manda) —
            dito, mas sem uma linha inteira em cada card. */}
        {!row.cliente_fone && (
          <span title="sem telefone na plataforma" aria-label="sem telefone na plataforma" className="shrink-0">
            <PhoneOff className="h-3 w-3 text-muted-foreground/70" />
          </span>
        )}
        <span className={`shrink-0 font-medium tabular-nums ${tom}`}>{tempo}</span>
      </div>

      {row.produtos && (
        <div className="mt-1 flex items-center gap-1 text-[10px] leading-4 text-muted-foreground"
             title={row.produtos}>
          <Package className="h-3 w-3 shrink-0" />
          <span className="truncate">{row.produtos}</span>
        </div>
      )}

      {/* Contato de quem comprou: telefone e e-mail, cada um copiável. A PayT
          passou a gravá-los em 09/12/2026 (`clienteDaPayt`, 20261269). */}
      {(row.cliente_fone || row.cliente_email) && (
        <div className="mt-0.5 flex min-w-0 flex-col text-[10px] leading-4 text-muted-foreground/80">
          {row.cliente_fone && (
            <span className="flex min-w-0 items-center gap-0.5">
              <Phone className="h-3 w-3 shrink-0" />
              <BotaoCopiar texto={row.cliente_fone} oque="Telefone" truncar className="min-w-0" />
            </span>
          )}
          {row.cliente_email && (
            <span className="flex min-w-0 items-center gap-0.5">
              <Mail className="h-3 w-3 shrink-0" />
              <BotaoCopiar texto={row.cliente_email} oque="E-mail" truncar className="min-w-0" />
            </span>
          )}
        </div>
      )}

      {etiqueta && (
        <div className={`mt-1 flex items-center gap-1 text-[10px] font-medium leading-4 ${
               etiqueta.tom === "ok" ? "text-emerald-600 dark:text-emerald-400"
               : etiqueta.tom === "erro" ? "text-red-500"
               : etiqueta.tom === "espera" ? "text-amber-600 dark:text-amber-400"
               : "text-muted-foreground/80"}`}
             data-pago-aviso={aviso?.situacao} title={etiqueta.dica}>
          {etiqueta.tom === "ok" ? <CheckCheck className="h-3 w-3 shrink-0" />
            : etiqueta.tom === "erro" ? <AlertTriangle className="h-3 w-3 shrink-0" />
            : etiqueta.tom === "espera" ? <Clock className="h-3 w-3 shrink-0" />
            : <BellOff className="h-3 w-3 shrink-0" />}
          <span className="truncate">{etiqueta.texto}</span>
        </div>
      )}

      {/* O que o Bling tem deste pedido, e a saída da coluna. */}
      {resolvido ? (
        <div className="mt-1.5 flex items-start justify-between gap-2 border-t pt-1.5 text-[11px] leading-4">
          <span className="min-w-0 text-muted-foreground" data-pago-linha>{linhaDoResolvido(resolvido)}</span>
          <button type="button" disabled={reabrir.isPending}
                  className="shrink-0 font-medium text-primary hover:underline disabled:opacity-50"
                  onClick={() => reabrir.mutate({ platform: row.platform, pedido: row.pedido_loja },
                    { onError: (e) => toast.error(`Não gravou: ${(e as Error).message}`) })}>
            Voltar ao Pago
          </button>
        </div>
      ) : (linha || (buscou && parado)) && (
        <div className="mt-1.5 flex items-start justify-between gap-2 border-t pt-1.5 text-[11px] leading-4">
          <span data-pago-linha
                className={`min-w-0 ${!linha ? "font-medium text-red-500"
                  : linha.tom === "ok" ? "font-medium text-emerald-600 dark:text-emerald-400"
                  : linha.tom === "atencao" ? "font-medium text-amber-600 dark:text-amber-400"
                  : "text-muted-foreground"}`}>
            {linha ? linha.texto : "Não achei no Bling"}
          </span>
          <button type="button" disabled={resolver.isPending} data-pago-tirar
                  className="shrink-0 font-medium text-primary hover:underline disabled:opacity-50"
                  onClick={tirar}>
            Tirar do Pago
          </button>
        </div>
      )}
    </div>
  );
}

// ── Card da régua de recompra ───────────────────────────────────────────────
//
// Deliberadamente diferente do card de entrega: aqui não há NF, transportadora
// nem previsão — o pedido acabou. O que importa é quem é a pessoa, quanto tempo
// faz que ela recebeu, e se dá para falar com ela.
function CardRecompra({ row, cor, erro }: { row: RecompraRow; cor: string; erro?: EnvioMsg }) {
  const dias = row.dias_desde_entrega;
  return (
    <div className="relative rounded-lg border bg-card px-3 py-2.5 pl-3.5">
      <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full" style={{ background: cor }} />

      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-tight">
          {row.cliente ?? `Pedido ${row.pedido_loja}`}
        </span>
        <span className="shrink-0 text-[13px] font-semibold tabular-nums">{brl(row.total)}</span>
      </div>

      <div className="mt-1 flex items-baseline gap-2 text-[11px] leading-4 text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">
          {[row.canal, row.entrega_cidade ? `${row.entrega_cidade}/${row.entrega_uf}` : null]
            .filter(Boolean).join(" · ")}
        </span>
        <span className="shrink-0 tabular-nums">
          {dias === 0 ? "hoje" : `há ${dias}d`}
        </span>
      </div>

      {/* O fluxo (Sachês/Frascos) decide qual mensagem sai, e o dia da régua
          diz quanto falta para o desconto acabar. */}
      {row.fluxo && (
        <div className="mt-1 flex items-center gap-1.5 text-[10px] leading-4">
          <span className="rounded bg-muted px-1.5 py-px font-medium text-muted-foreground">
            {FLUXO_RECOMPRA[row.fluxo] ?? row.fluxo}
          </span>
          {row.dia_da_regua != null && row.dia_da_regua >= 1 && row.dia_da_regua <= 7 && (
            <span className="tabular-nums text-muted-foreground">dia {row.dia_da_regua} de 7</span>
          )}
        </div>
      )}

      <div className="mt-1 flex items-center gap-2 text-[10px] leading-4 text-muted-foreground/70">
        <Phone className="h-3 w-3 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{row.cliente_fone ?? "sem telefone"}</span>
        {/* ⚠️ A origem da data aparece porque "estimada" e "confirmada" não
            podem ter a mesma cara. Um card cujo relógio é chute não pode
            parecer tão firme quanto um que veio da transportadora. */}
        {row.origem_da_data === "historico" && (
          <span className="shrink-0 text-amber-500">data estimada</span>
        )}
      </div>

      {row.respondeu_em && row.respondeu_wa_id && (
        <LinhaDeResposta resposta={{ respondeu_em: row.respondeu_em, wa_id: row.respondeu_wa_id, numero_id: row.respondeu_numero_id ?? null }} />
      )}
      {erro && <LinhaDeErro erro={erro} />}
    </div>
  );
}

// ── Card da recuperação de carrinho ─────────────────────────────────────────
//
// Diferente dos outros dois de novo, porque aqui não existe pedido: não há NF,
// nem rastreio, nem número que a pessoa reconheça. O que existe é o que ela
// escolheu, quanto tempo faz, e por onde dá para falar com ela.
//
// ⚠️ O produto aparece no card, e não só na mensagem. Sem ele o quadro vira uma
// lista de valores anônimos — e a primeira pergunta de quem olha ("o que essa
// gente estava comprando?") exigiria abrir a loja para responder.
function CardCarrinho({ row, cor, erro, resposta, tentativas = 1 }: { row: CarrinhoRow; cor: string; erro?: EnvioMsg; resposta?: RespostaCarrinho; tentativas?: number }) {
  const min = row.minutos_parado;
  const idade = min < 60 ? `há ${Math.max(1, Math.round(min))} min`
              : min < 60 * 48 ? `há ${Math.floor(min / 60)}h`
              : `há ${Math.floor(min / 1440)}d`;

  // Quanto falta para a próxima mensagem. Negativo = já venceu e está na fila
  // esperando a próxima rodada do envio.
  const faltam = row.proxima_em
    ? Math.round((new Date(row.proxima_em).getTime() - Date.now()) / 60000)
    : null;
  const proxima = faltam === null ? null
    : faltam <= 0 ? "na fila"
    : faltam < 60 ? `em ${faltam} min`
    : `em ${Math.round(faltam / 60)}h`;

  return (
    <div className="relative rounded-lg border bg-card px-3 py-2.5 pl-3.5">
      <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full" style={{ background: cor }} />

      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-tight">
          {row.cliente ?? row.email ?? "sem identificação"}
        </span>
        <span className="shrink-0 text-[13px] font-semibold tabular-nums">{brl(row.total)}</span>
      </div>

      {row.produtos && (
        <p className="mt-1 truncate text-[11px] leading-4 text-muted-foreground">{row.produtos}</p>
      )}

      <div className="mt-1 flex items-baseline gap-2 text-[11px] leading-4 text-muted-foreground">
        {/* ⚠️ A loja sai do SINAL do id: carrinho da PayT entra com
            `checkout_id` negativo (migração 20261052), o da Nuvemshop é
            positivo. O link "abrir o carrinho" leva a lojas diferentes, e
            quem atende precisa saber em qual o cliente estava. */}
        <span className="min-w-0 flex-1 truncate">
          {row.checkout_id < 0 ? "PayT" : "Nuvemshop"} · {idade}{tentativas > 1 ? ` · ${tentativas} tentativas` : ""}
        </span>
        {/* Quem respondeu não tem "próxima": a sequência parou. */}
        {proxima && !resposta && (
          <span className="flex shrink-0 items-center gap-1 tabular-nums">
            <Timer className="h-3 w-3" />{proxima}
          </span>
        )}
      </div>

      {/* ⚠️ Telefone e e-mail juntos, e o telefone SEMPRE primeiro, mesmo
          ausente. É ele que decide se este card é trabalho ou só estatística —
          a pipeline inteira depende de haver um número, e omitir a ausência
          faria a coluna "sem telefone" parecer arbitrária. */}
      <div className="mt-1 flex items-center gap-2 text-[10px] leading-4 text-muted-foreground/70">
        <Phone className="h-3 w-3 shrink-0" />
        <span className="min-w-0 shrink truncate">
          {row.telefone ? fmtFone(row.telefone) : <span className="text-rose-500">sem telefone</span>}
        </span>
        {row.email && (
          <>
            <Mail className="h-3 w-3 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{row.email}</span>
          </>
        )}
      </div>

      {row.link && (
        <a href={row.link} target="_blank" rel="noreferrer"
           className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-sky-500 hover:underline">
          <ExternalLink className="h-3 w-3" />abrir o carrinho
        </a>
      )}
      {erro && <LinhaDeErro erro={erro} />}
      {resposta && <LinhaDeResposta resposta={resposta} />}
    </div>
  );
}

// ⚠️ A conversa mora SÓ no app de Atendimento (`/conversas`), então o link é
// absoluto: a Esteira também existe no Admin e no Ops, onde um caminho
// relativo cairia no catch-all e abriria a home. O número vai junto porque a
// mesma pessoa em dois números nossos são duas conversas.
function LinhaDeResposta({ resposta }: { resposta: Pick<RespostaCarrinho, "wa_id" | "numero_id" | "respondeu_em"> }) {
  const min = Math.max(0, (Date.now() - new Date(resposta.respondeu_em).getTime()) / 60000);
  const ha = min < 60 ? `há ${Math.max(1, Math.round(min))} min`
           : min < 60 * 48 ? `há ${Math.floor(min / 60)}h`
           : `há ${Math.floor(min / 1440)}d`;
  const p = new URLSearchParams({ de: resposta.wa_id });
  if (resposta.numero_id) p.set("numero", resposta.numero_id);
  return (
    <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] leading-4">
      <span className="flex items-center gap-1 text-teal-600 dark:text-teal-400">
        <MessageSquare className="h-3 w-3" />respondeu {ha}
      </span>
      <a href={`https://atendimento.carbohub.com.br/conversas?${p.toString()}`}
         className="font-medium text-teal-600 hover:underline dark:text-teal-400">
        abrir conversa
      </a>
    </div>
  );
}

// O PORQUÊ do erro vem no card: "não chegou" sem motivo manda a pessoa abrir o
// WhatsApp Manager para descobrir o que já sabemos.
function LinhaDeErro({ erro }: { erro: EnvioMsg }) {
  return (
    <p className="mt-1 line-clamp-2 text-[10px] leading-4 text-red-500">
      {[erro.erro_codigo ? `Meta ${erro.erro_codigo}` : null, erro.motivo].filter(Boolean).join(" · ") || "a Meta recusou o envio"}
    </p>
  );
}

// ── Colunas recolhidas (régua de recompra e carrinho) ───────────────────────
//
// Abertas viram coluna normal; FECHADAS dividem UM trilho estreito, uma sobre a
// outra — duas faixas lado a lado empurravam a segunda para fora da tela em
// monitor de 1366/1440. ⚠️ A contagem fica sempre à vista no trilho: esconder
// quem não pode ser avisado faria a régua parecer melhor do que é.
type ColDef = { key: string; label: string; descricao: string; color: string };
/* ⚠️ Cada coluna desenha no máximo `PASSO_COLUNA` cards e oferece "Mostrar mais".
   A contagem e o valor do cabeçalho seguem somando TODOS (vêm do array inteiro): só o
   DESENHO é cortado. A 100× do volume uma coluna passa de milhares de cards, e o
   navegador gastaria segundos para desenhar o que ninguém rola. Cada coluna monta a
   sua instância, então o "quanto já mostrei" é por coluna. */
const PASSO_COLUNA = 60;
function Cortada<T>({ itens, render }: { itens: T[]; render: (r: T) => React.ReactNode }) {
  const [mostrando, setMostrando] = useState(PASSO_COLUNA);
  const vistos = itens.length > mostrando ? itens.slice(0, mostrando) : itens;
  const resto = itens.length - vistos.length;
  return (
    <>
      {vistos.map((r) => render(r))}
      {resto > 0 && (
        <button type="button"
                className="w-full rounded-md border border-dashed py-1.5 text-[11px] font-medium text-muted-foreground hover:bg-muted/50"
                onClick={() => setMostrando((n) => n + PASSO_COLUNA)}>
          Mostrar mais {Math.min(resto, PASSO_COLUNA)} · faltam {resto}
        </button>
      )}
    </>
  );
}

function ColunasRecolhidas<T extends { total: number }>({ cols, porColuna, abertas, alternar, chave, card }: {
  cols: ColDef[];
  porColuna: Map<any, T[]>;
  abertas: Set<string>;
  alternar: (k: string) => void;
  chave: (r: T) => number;
  card: (r: T, col: ColDef) => React.ReactNode;
}) {
  const fechadas = cols.filter((c) => !abertas.has(c.key));
  return (
    <>
      {cols.filter((c) => abertas.has(c.key)).map((col) => {
        const cards = porColuna.get(col.key) ?? [];
        const valor = cards.reduce((s, r) => s + (r.total || 0), 0);
        return (
          <div key={col.key}
               className="flex max-h-full min-w-[86vw] max-w-[92vw] snap-start shrink-0 grow basis-0 sm:min-w-[240px] sm:max-w-[400px] flex-col overflow-hidden rounded-xl border border-dashed bg-muted/10">
            <div className="shrink-0 border-b bg-muted/30 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: col.color }} />
                  <span className="truncate text-xs font-semibold">{col.label}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <span className="rounded bg-background px-1.5 text-[11px] font-medium tabular-nums">{cards.length}</span>
                  <button type="button" onClick={() => alternar(col.key)} aria-label={`Recolher ${col.label}`}
                          className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground">
                    <ChevronsRightLeft className="h-3.5 w-3.5" />
                  </button>
                </span>
              </div>
              {cards.length > 0 && (
                <div className="mt-0.5 text-right text-[10px] font-medium tabular-nums text-muted-foreground">{brl(valor)}</div>
              )}
            </div>
            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-2">
              <Cortada itens={cards} render={(r) => <Fragment key={chave(r)}>{card(r, col)}</Fragment>} />
              {cards.length === 0 && (
                <p className="px-2 py-4 text-center text-[11px] text-muted-foreground/60">ninguém aqui</p>
              )}
            </div>
          </div>
        );
      })}
      {fechadas.length > 0 && (
        <div className="flex max-h-full w-11 shrink-0 snap-start flex-col gap-2 self-stretch">
          {fechadas.map((col) => (
            <button key={col.key} type="button" onClick={() => alternar(col.key)}
                    title={col.label}
                    className="flex min-h-0 flex-1 flex-col items-center gap-2 rounded-xl border border-dashed bg-muted/10 py-3 text-muted-foreground transition-colors hover:bg-muted/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <ChevronsLeftRight className="h-3.5 w-3.5 shrink-0" />
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: col.color }} />
              <span className="rounded bg-background px-1 text-[11px] font-semibold tabular-nums text-foreground">
                {(porColuna.get(col.key) ?? []).length}
              </span>
              <span className="whitespace-nowrap text-xs font-semibold [writing-mode:vertical-rl] rotate-180">
                {col.label}
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/* ── Busca por TELEFONE ───────────────────────────────────────────────
 * Colar "(84) 99999-1234" ou "+55 84 9 9999-1234" não achava nada: a busca
 * não olhava o telefone, e o texto formatado não casa com nenhum campo.
 * Compara só DÍGITOS. Com 8 ou mais, casa pelos últimos 8 — o 9º dígito e o
 * 55 variam entre o que o cliente cola e o que a plataforma gravou (a mesma
 * frouxidão de `carbo_fone_chave`). Menos de 4 dígitos não é telefone. */
function casaFone(busca: string, fone: string | null | undefined): boolean {
  const q = busca.replace(/\D/g, "");
  if (q.length < 4 || !fone) return false;
  const f = fone.replace(/\D/g, "");
  if (!f) return false;
  return q.length >= 8 ? f.includes(q.slice(-8)) : f.includes(q);
}

/* ── O campo de busca escreve na URL DEPOIS de parar de digitar ─────────
 * Antes, cada tecla regravava `?busca=` e refiltrava o quadro inteiro — a
 * URL andava e a tela vinha atrás. O texto fica no campo (estado próprio,
 * só ele redesenha) e vai à URL 300 ms depois da última tecla; colar é uma
 * troca só. Voltar/link que mude a URL por fora atualiza o campo. */
function BuscaAdiada({ valor, onChange, placeholder }: {
  valor: string; onChange: (v: string) => void; placeholder: string;
}) {
  const [txt, setTxt] = useState(valor);
  const enviado = useRef(valor);
  useEffect(() => {
    if (valor !== enviado.current) { enviado.current = valor; setTxt(valor); }
  }, [valor]);
  useEffect(() => {
    if (txt === enviado.current) return;
    const t = setTimeout(() => { enviado.current = txt; onChange(txt); }, 300);
    return () => clearTimeout(t);
  }, [txt, onChange]);
  return (
    <Input value={txt} onChange={(e) => setTxt(e.target.value)}
           placeholder={placeholder} className="h-9 pl-8" />
  );
}

export default function EsteiraOnline() {
  /* ── Período: o seletor ÚNICO do sistema (`PeriodoFiltro`) ─────────────
   *
   * O período é o PAR de datas que vai à consulta (`?de=&ate=`). Sem nada na
   * URL, os últimos 30 dias, como sempre foi. ⚠️ Os links antigos continuam
   * valendo: `?periodo=7|30|90|180|365` vira o intervalo daquele atalho e
   * `?periodo=intervalo&de=&ate=` vira as datas. */
  /* Três pipelines na mesma tela, e a ordem no seletor é a do tempo do cliente
   * ao contrário — de propósito, porque é a ordem de importância operacional.
   *
   *   entrega    o quadro de sempre: da venda à entrega. Anda em minutos.
   *   recompra   o que vem DEPOIS: recebeu, descansa, é ofertado, volta ou não.
   *              Anda em dias.
   *   carrinho   o que vem ANTES: encheu o carrinho e não terminou. Anda em
   *              horas, e só existe na loja própria — ML e Amazon fazem a
   *              própria recuperação e não entregam o contato de quem abandonou.
   *
   * São quadros de naturezas diferentes e por isso não cabem lado a lado:
   * dividir a largura faria os três ficarem apertados para servir a perguntas
   * que ninguém faz ao mesmo tempo. */
  type Pipeline = "entrega" | "recompra" | "carrinho" | "reenvios";
  /* ── O estado da tela mora na URL ──────────────────────────────────────
   *
   *   ?quadro=recompra|carrinho        o quadro (ausente = da venda à entrega)
   *   ?pedido=<bling_id>               o pedido aberto
   *   ?busca= &canal= &aviso= &atencao=1
   *   ?de= &ate=                       o período (ausente = 30 dias; ?periodo= antigo ainda é lido)
   *
   * F5 e link mandado no chat abrem a MESMA tela — antes busca, canal, período
   * e filtros eram `useState` e o F5 devolvia tudo ao padrão. O padrão de cada
   * um NÃO vai para a URL: o endereço limpo continua sendo o da esteira de
   * sempre. Valor desconhecido cai no padrão: link velho ou digitado errado
   * abre a tela, não uma tela em branco.
   *
   * ⚠️ Os nomes antigos continuam sendo LIDOS: `?card=` (o pedido) e
   * `?pipeline=` (o quadro) estão em links já mandados, no "Copiar link" de
   * ontem e no chip de Movimentações do Ops. Quem grava escreve o nome novo e
   * apaga o velho, para os dois nunca discordarem no mesmo endereço.
   */
  const [params, setParams] = useSearchParams();
  const gravar = (mexe: (n: URLSearchParams) => void, replace = false) => {
    // Parte da URL ATUAL do navegador (não do `prev` do roteador, que é o do
    // último render) — ver `useParamUrl` no shell.
    const n = new URLSearchParams(window.location.search);
    mexe(n);
    setParams(n, { replace });
  };
  const PERIODO_ANTIGO: Record<string, AtalhoPeriodo> = { "7": "7d", "30": "30d", "90": "90d", "180": "180d", "365": "365d" };
  const DIA = /^\d{4}-\d{2}-\d{2}$/;
  const deUrl = params.get("de") ?? "", ateUrl = params.get("ate") ?? "";
  const { from: de, to: ate } = DIA.test(deUrl) && DIA.test(ateUrl)
    ? (deUrl <= ateUrl ? { from: deUrl, to: ateUrl } : { from: ateUrl, to: deUrl })
    : intervaloDoAtalho(PERIODO_ANTIGO[params.get("periodo") ?? ""] ?? "30d");
  const trocarPeriodo = (p: Periodo) => gravar((n) => {
    n.delete("periodo");
    const padrao = intervaloDoAtalho("30d");
    if (p.from === padrao.from && p.to === padrao.to) { n.delete("de"); n.delete("ate"); }
    else { n.set("de", p.from); n.set("ate", p.to); }
  }, true);
  // ⚠️ Tudo com `replace`, como o quadro e o pedido aberto: o Voltar sai da
  // tela em vez de desfazer filtro por filtro (decisão desta tela, a mesma das
  // Vendas Online).
  const [busca, setBusca] = useParamUrl("busca", "", { replace: true });
  const [canal, setCanal] = useParamUrl("canal", "all", { replace: true });
  const [filtroAviso, setFiltroAviso] = useParamUrl("aviso", "all", { replace: true });
  /* ── O card tem endereço ──────────────────────────────────────────────
   *
   * Antes, o detalhe era estado da memória: quem abria um pedido e queria
   * mostrar para outra pessoa tinha de explicar o caminho ("abre a esteira,
   * filtra por fulano, clica no card"). Não dava para colar num chat.
   *
   * Agora o pedido aberto mora na URL (`?pedido=<bling_id>`), então a barra de
   * endereço já É o link — e o botão "Copiar link" existe só para poupar o
   * Ctrl+L. Abrir e fechar usam `replace`, senão cada card visitado vira uma
   * parada no botão "voltar" do navegador.
   *
   * ⚠️ O parâmetro é acrescentado ao que já existe, nunca substitui: a tela
   * de mensagens manda `?voltar=` e apagá-lo quebraria a volta.
   */
  const cardParam = params.get("pedido") ?? params.get("card");

  /* ⚠️ O quadro mora na URL (`?quadro=recompra`), não num `useState`: com
   * estado, todo F5 devolvia "Da venda à entrega" e não dava para mandar o link
   * da régua de recompra para ninguém. "entrega" é o padrão e por isso NÃO vai
   * para a URL — o endereço de sempre continua sendo o da esteira de entrega. */
  const PIPELINES: Pipeline[] = ["entrega", "recompra", "carrinho", "reenvios"];
  const pipelineDaUrl = (params.get("quadro") ?? params.get("pipeline")) as Pipeline | null;
  const pipeline: Pipeline = pipelineDaUrl && PIPELINES.includes(pipelineDaUrl) ? pipelineDaUrl : "entrega";
  const setPipeline = (v: Pipeline) =>
    gravar((n) => {
      n.delete("pipeline");
      if (v === "entrega") n.delete("quadro"); else n.set("quadro", v);
      // O card aberto é da esteira de entrega; trocar de quadro o fecha.
      n.delete("pedido"); n.delete("card");
    }, true);
  // `?atencao=1` tudo o que precisa de gente · `?atencao=transp` só o problema
  // que a transportadora registrou · `?atencao=transp:avaria` um tipo dele.
  const [atencaoUrl, setAtencaoUrl] = useParamUrl("atencao", "", { replace: true });
  const soProblemas = atencaoUrl === "1";
  const setSoProblemas = (f: (v: boolean) => boolean) => setAtencaoUrl(f(soProblemas) ? "1" : null);
  const soTransp = atencaoUrl === "transp" || atencaoUrl.startsWith("transp:");
  const tipoTransp = atencaoUrl.startsWith("transp:") ? atencaoUrl.slice(7) : "";
  // Com "só os que precisam de atenção": um motivo de cada vez (`?motivo=parado`,
  // `?motivo=pago` para a coluna Pago acima de 8 horas).
  const [motivoUrl, setMotivoUrl] = useParamUrl("motivo", "", { replace: true });
  const motivoFila = soProblemas ? motivoUrl : "";
  // ⚠️ O caminho da Esteira difere entre os apps (/ecommerce/esteira no admin,
  // /logistica/esteira no Ops) e este arquivo é byte a byte idêntico nos dois.
  // Mandar o caminho ATUAL na URL faz o botão "voltar" da outra tela acertar
  // sozinho, sem o arquivo precisar saber em qual app está rodando.
  const { pathname } = useLocation();
  const janela = useEsteiraOnline(de, ate);
  // Com 3+ caracteres a busca é do BANCO, em todos os pedidos e sem o período
  // (ver useEsteiraBusca). `null` = função ainda não existe: volta à janela.
  const buscaGeral = busca.trim().length >= BUSCA_MINIMA;
  const buscaQ = useEsteiraBusca(buscaGeral ? busca : "");
  const buscaNoBanco = buscaGeral && buscaQ.data !== null;
  const { data, isLoading, error, refetch } = buscaNoBanco
    ? { data: buscaQ.data ?? undefined, isLoading: buscaQ.isLoading, error: buscaQ.error, refetch: buscaQ.refetch }
    : janela;
  /** Celular: busca e filtros abertos (nasce aberto quando o link já traz uma busca). */
  const [filtrosAbertos, setFiltrosAbertos] = useState(() => !!busca.trim());
  const { data: aguardandoTodos, error: erroAguardando, refetch: refetchAguardando } = useEcommerceAguardando();
  // Quem já saiu do Pago (o Bling tem o pedido, ou alguém tirou) e o que o Bling
  // tem de cada parado. `null`/erro = a coluna fica como era.
  const { data: pagoNoBling, error: erroPagoNoBling, refetch: refetchPagoNoBling } = usePagoNoBling();
  const pagoResolvido = (r: AguardandoRow) => pagoNoBling?.resolvidos.get(chaveDoPago(r.platform, r.pedido_loja));
  // O aviso de pagamento de cada pedido da coluna (só lojas próprias).
  const pedidosDoAviso = useMemo(() => pedidosParaPerguntar(aguardandoTodos ?? []), [aguardandoTodos]);
  const { data: avisosDePagamento, error: erroAvisosDePagamento, refetch: refetchAvisosDePagamento } = useAvisosDePagamento(pedidosDoAviso);
  /** O Pago SEM quem já saiu dele: é o que conta (atenção, saúde, cabeçalho). */
  const aguardando = useMemo(
    () => aguardandoTodos?.filter((r) => !pagoNoBling?.resolvidos.has(chaveDoPago(r.platform, r.pedido_loja))),
    [aguardandoTodos, pagoNoBling],
  );
  const { data: parados = new Map<number, ParadoRow>(), error: erroParados, refetch: refetchParados } = useEsteiraParados();
  // O que a transportadora registrou (avaria, extravio, devolução…), por pedido.
  const { data: problemasTransp = SEM_PROBLEMAS, error: erroProblemas, refetch: refetchProblemas } = useProblemasTransp();
  // O julgamento do Pós-venda. `null` = a função não existe (valem as regras da
  // tela); `undefined` = ainda não chegou ou falhou (o card espera, sem acusar).
  const { data: julgamentos, error: erroJulgamentos, refetch: refetchJulgamentos } = useAtencaoEsteira();
  const julgadoDe = (id: number): Julgado =>
    (julgamentos ? { item: julgamentos.get(id) } : julgamentos === undefined ? { aguardando: true } : undefined);
  // Canais em que a plataforma cuida da entrega e do atendimento (Mercado Livre,
  // Amazon, ML Full). O pedido deles sem desfecho há mais de 30 dias sai das
  // colunas e fica recolhido no rodapé. Quem BUSCA acha o pedido no lugar dele.
  const { data: canaisPlataforma, error: erroCanais, refetch: refetchCanais } = useCanaisDaPlataforma();
  const ficaComAPlataforma = (r: EsteiraRow) => !buscaGeral && semDesfecho(r, canaisPlataforma);
  // Pedido travado ANTES do período escolhido. Ver useEsteiraTravadosAntigos.
  const { data: travadosTodos = [], error: erroTravados, refetch: refetchTravados } = useEsteiraTravadosAntigos(de);
  // Tratado na Pendências sai do quadro (ver useTratadosNaPendencia); `?tratados=1`
  // os mostra de volta.
  const { data: tratados } = useTratadosNaPendencia();
  const [tratadosUrl, setTratadosUrl] = useParamUrl("tratados", "", { replace: true });
  const mostrarTratados = tratadosUrl === "1";
  // Quem BUSCA quer achar o pedido, inclusive o já tratado.
  const verTratados = mostrarTratados || buscaGeral;
  const ehTratado = (r: EsteiraRow) => r.etapa !== "entregue" && !!tratados?.has(r.bling_id);
  const travadosAntigos = useMemo(
    () => {
      if (buscaNoBanco) return [];
      const base = (verTratados ? travadosTodos : travadosTodos.filter((r) => !ehTratado(r)))
        .filter((r) => !ficaComAPlataforma(r));
      // Com o filtro de problema da transportadora, só os que têm um pendente.
      if (soTransp) {
        return base.filter((r) => {
          const pt = problemasTransp.get(r.bling_id);
          const pendente = julgamentos ? motivoDaFila(julgamentos.get(r.bling_id)) === "transportadora" : pt?.estado === "pendente";
          return pendente && (!tipoTransp || pt?.problema === tipoTransp);
        });
      }
      // Com o julgamento do Pós-venda, o filtro de atenção vale aqui também.
      if (soProblemas && julgamentos) {
        return base.filter((r) => {
          const j = julgamentos.get(r.bling_id);
          return naFila(j) && (!motivoFila || motivoDaFila(j) === motivoFila);
        });
      }
      return base;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [travadosTodos, tratados, verTratados, buscaNoBanco, soTransp, tipoTransp, problemasTransp, julgamentos, soProblemas, motivoFila, canaisPlataforma, buscaGeral],
  );
  const { data: recompra = [], error: erroRecompra, refetch: refetchRecompra } = useRecompraPipeline();
  const { data: enviosRecompra } = useEnviosRecompra();
  // Recolhidas por padrão — elas existem para TIRAR ruído do quadro.
  const { data: enviosCarrinho } = useEnviosCarrinho();
  const { data: respostasCarrinho } = useCarrinhoRespostas();
  const { data: naoContatar } = useNaoContatarLista();
  const [abertas, setAbertas] = useState<Set<string>>(() => new Set());
  const alternarColuna = (k: string) =>
    setAbertas((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const { data: cfgRecompra } = useRecompraConfig();
  const { data: fluxosRecompra = [] } = useRecompraFluxos();
  const { data: carrinhos = [], error: erroCarrinhos, refetch: refetchCarrinhos } = useCarrinhoPipeline();
  const { data: cfgCarrinho } = useCarrinhoConfig();
  const { data: fontes, error: erroFontes, refetch: refetchFontes } = useFontesSaude();
  const paradas = (fontes ?? []).filter((f) => f.atrasada);

  // Avisos ao cliente. Os ids saem de `data` inteiro, não do filtrado: filtrar
  // por "sem aviso" precisa do estado de TODOS para decidir quem entra.
  const idsPedidos = useMemo(() => (data ?? []).map((r) => r.bling_id), [data]);
  const { data: avisos } = useAvisosDoPedido(idsPedidos);
  const { data: templates } = useTemplatesMsg();
  // Nome de cada etapa de mensagem, para a saúde da Esteira.
  const titulosDasEtapas = useMemo(
    () => Object.fromEntries((templates ?? []).map((t) => [t.etapa, t.titulo])) as Record<string, string>,
    [templates],
  );

  // Etapa da esteira → etapa da mensagem. São quase o mesmo conjunto, menos
  // `cancelado` (não existe aviso de cancelamento) e `saiu_entrega`, que não é
  // coluna da esteira — ela vem do rastreio.
  /** O aviso "a transportadora registrou um problema" (20261345) deste pedido. */
  const avisoDoProblemaDe = (r: EsteiraRow): Sinal =>
    sinalDoAvisoDoProblema(avisos?.get(`${r.bling_id}:problema_transporte`),
                           avisos?.get(`${r.bling_id}:problema_transporte_sac`));
  const sinalDe = (r: EsteiraRow): Sinal => {
    if (r.etapa === "cancelado") return null;
    const etapa = r.etapa as unknown as EtapaMsg;
    const ativo = (templates ?? []).find((t) => t.etapa === etapa)?.ativo ?? false;
    const temFone = Boolean((r.cliente_fone ?? "").trim());
    return sinalDoAviso(avisos?.get(`${r.bling_id}:${etapa}`), ativo, temFone);
  };

  const abrirCard = (r: EsteiraRow | null) =>
    gravar((n) => {
      n.delete("card");
      if (r) n.set("pedido", String(r.bling_id));
      else n.delete("pedido");
    }, true);

  // O card aberto sai dos dados, não de um estado paralelo — assim o link
  // colado por outra pessoa abre o mesmo card, e o refetch de 2 min não
  // congela uma cópia velha da linha dentro do diálogo.
  const abertoNaLista = useMemo(
    () => (data ?? []).find((r) => String(r.bling_id) === cardParam) ?? null,
    [data, cardParam],
  );
  // Pedido de fora do período (a coluna "Com problema" e os travados antigos
  // mostram esses): é lido pelo id, senão o clique não abria nada.
  const idDoLink = cardParam && /^-?\d+$/.test(cardParam) ? Number(cardParam) : null;
  const { data: abertoPorId, isLoading: buscandoAberto } = useEsteiraPedido(abertoNaLista ? null : idDoLink);
  const aberto = abertoNaLista ?? (abertoPorId && abertoPorId.e_online !== false ? abertoPorId : null);

  const canais = useMemo(
    () => Array.from(new Set((data ?? []).map((r) => r.canal).filter(Boolean))) as string[],
    [data],
  );

  const filtradas = useMemo(() => {
    let r = data ?? [];
    if (canal !== "all") r = r.filter((x) => x.canal === canal);
    const t = busca.trim().toLowerCase();
    // Busca no banco já escolheu as linhas (por e-mail e PayT inclusive, que
    // não estão no cartão): filtrar de novo aqui as esconderia.
    if (t && !buscaNoBanco) {
      r = r.filter((x) =>
        casaFone(t, x.cliente_fone) ||
        (x.cliente ?? "").toLowerCase().includes(t) ||
        (x.rastreio ?? "").toLowerCase().includes(t) ||
        (x.nf_numero ?? "").toLowerCase().includes(t) ||
        (x.pedido_loja ?? "").toLowerCase().includes(t) ||
        // O "Nº do cliente" (CZ2026080285) — é o código que o cliente cita no
        // WhatsApp e o que aparece no rastreio público, então é por ele que se
        // procura quando alguém liga. Estava só no detalhe do card: dava para
        // LER depois de achar o pedido, e não para achar o pedido.
        (x.pedido_codigo ?? "").toLowerCase().includes(t) ||
        (x.entrega_cidade ?? "").toLowerCase().includes(t));
    }
    if (filtroAviso !== "all") {
      r = r.filter((x) => {
        if (x.etapa === "cancelado") return false;
        const e = avisos?.get(`${x.bling_id}:${x.etapa}`);
        // ⚠️ As MESMAS listas do chip. Antes era `status === "enviado"` aqui e
        // `=== "erro"` abaixo: pedido entregue/lido não entrava em "Aviso
        // enviado", e mensagem `falhou` não entrava em "Aviso com erro" — ou
        // seja, nenhum dos três filtros mostrava os três status do webhook, e
        // a falha era invisível justamente no lugar de procurar por ela.
        if (filtroAviso === "enviado") return !!e && CHEGOU_AO_CLIENTE.has(e.status);
        if (filtroAviso === "erro")    return !!e && NAO_CHEGOU_POR_FALHA.has(e.status);
        // "sem aviso" inclui a fila e o telefone inválido — as três formas de
        // o cliente NÃO ter recebido. Marco zero fica de fora: aquilo foi
        // decisão nossa, não falha.
        return !e || e.status === "pendente"
          || (e.status === "ignorado" && (e.motivo ?? "").startsWith("telefone"));
      });
    }
    return r;
  }, [data, canal, busca, buscaNoBanco, filtroAviso, avisos]);

  // Contado com os OUTROS filtros aplicados: o número do botão é o que ele
  // devolveria ao quadro.
  const tratadosOcultos = useMemo(
    // + quem saiu do Pago e a plataforma ainda mostra como pago
    () => filtradas.filter(ehTratado).length + ((aguardandoTodos?.length ?? 0) - (aguardando?.length ?? 0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtradas, tratados, aguardandoTodos, aguardando],
  );
  const linhas = useMemo(
    () => (verTratados ? filtradas : filtradas.filter((r) => !ehTratado(r))).filter((r) => !ficaComAPlataforma(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtradas, tratados, verTratados, canaisPlataforma, buscaGeral],
  );
  // Os que ficaram com a plataforma: do período e os de antes dele, sem repetir.
  const comAPlataforma = useMemo(() => {
    if (buscaGeral) return [];
    const m = new Map<number, EsteiraRow>();
    for (const r of filtradas) if (ficaComAPlataforma(r)) m.set(r.bling_id, r);
    for (const r of travadosTodos) {
      if (canal !== "all" && r.canal !== canal) continue;
      if (ficaComAPlataforma(r)) m.set(r.bling_id, r);
    }
    return [...m.values()].sort((a, b) => (a.data_pedido ?? "").localeCompare(b.data_pedido ?? ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtradas, travadosTodos, canaisPlataforma, buscaGeral, canal]);

  // Os mesmos filtros da tela valem para a coluna "Pago" — uma busca que
  // esconde o pedido em cinco colunas e o deixa visível na sexta seria só
  // confusão.
  // Quem não tem como ser avisado. Conta sobre o que está VISÍVEL (respeita os
  // filtros) e ignora cancelado, que não recebe aviso de nenhum jeito.
  const semTelefone = useMemo(
    () => linhas.filter((r) => r.etapa !== "cancelado"
                            && !(r.cliente_fone ?? "").trim()).length,
    [linhas],
  );

  // Régua: agrupa por coluna. `historico` fica FORA do quadro — ele não é
  // etapa da régua, é a base que existia antes dela, com data estimada.
  const porColunaRecompra = useMemo(() => {
    const m = new Map<ColunaRecompra, RecompraRow[]>();
    for (const c of [...COLUNAS_RECOMPRA, ...COLUNAS_RECOMPRA_RECOLHIDAS]) m.set(c.key, []);
    for (const r of recompra) {
      if (r.coluna === "historico") continue;
      m.get(colunaRecompraNaTela(r, enviosRecompra?.get(r.bling_id), naoContatar))?.push(r);
    }
    return m;
  }, [recompra, enviosRecompra, naoContatar]);

  const historico = useMemo(
    () => recompra.filter((r) => r.coluna === "historico"),
    [recompra],
  );

  // Carrinho: `historico`, `ignorado` e `duplicado` caem em "Perdido"
  // (`colunaCarrinhoNaTela`) — nenhum recebe mensagem.
  const { porColunaCarrinho, tentativas } = useMemo(() => {
    const m = new Map<ColunaCarrinho, CarrinhoRow[]>();
    const tentativas = new Map<number, number>();
    for (const c of [...COLUNAS_CARRINHO, ...COLUNAS_CARRINHO_RECOLHIDAS]) m.set(c.key, []);
    // Uma pessoa, um cartão: as tentativas antigas se juntam ao carrinho mais
    // novo dela (`lib/carrinhoPessoa.ts`); o cartão diz quantas foram.
    const linhas = carrinhos.map((r) => ({
      row: r,
      coluna: colunaCarrinhoNaTela(r, enviosCarrinho?.get(r.checkout_id), respostasCarrinho?.get(r.checkout_id), naoContatar),
    }));
    for (const l of juntarPorPessoa(linhas, (r) => chaveDoFone(r.telefone))) {
      m.get(l.coluna as ColunaCarrinho)?.push(l.row);
      if (l.tentativas > 1) tentativas.set(l.row.checkout_id, l.tentativas);
    }
    return { porColunaCarrinho: m, tentativas };
  }, [carrinhos, enviosCarrinho, respostasCarrinho, naoContatar]);

  /* Os números do topo, quando o quadro é o do carrinho.
   *
   * ⚠️ Trocados junto com o quadro, e não deixados como estavam. "247 em
   * andamento · R$ 33.649 em trânsito" sobre uma tela de carrinhos abandonados
   * é a mesma armadilha do dashboard de vendas: o número está certo, é de outra
   * coisa, e quem bate o olho não tem como saber disso.
   *
   * "Em perseguição" é a soma do que ainda pode virar venda (aberto + as três
   * mensagens). Recuperado e perdido ficam fora: um já virou, o outro não vira
   * mais. */
  const carrinhoResumo = useMemo(() => {
    // Das colunas DA TELA: quem respondeu saiu da perseguição, e contá-lo aqui
    // diria que o sistema ainda vai mandar mensagem para ele.
    const ativos = (["aberto", "msg1", "msg2", "msg3"] as const)
      .flatMap((k) => porColunaCarrinho.get(k) ?? []);
    return {
      ativos: ativos.length,
      valor: ativos.reduce((s, r) => s + (r.total || 0), 0),
      // Pessoas, como no quadro (as tentativas repetidas já foram juntadas).
      recuperados: (porColunaCarrinho.get("recuperado") ?? []).length,
      pessoas: [...porColunaCarrinho.values()].reduce((s, v) => s + v.length, 0),
      semFone: (porColunaCarrinho.get("sem_telefone") ?? []).length,
    };
  }, [carrinhos, porColunaCarrinho]);

  const pagos = useMemo(() => {
    // Quem pediu "problema na transportadora" não quer ver o que nem saiu.
    if (soTransp) return [];
    // Com os tratados à vista, quem saiu do Pago volta a aparecer (apagado).
    let r = (verTratados ? aguardandoTodos : aguardando) ?? [];
    // "Só os que precisam de atenção": no Pago, quem passou de 8 horas (o
    // cliente pagou e o pedido ainda não chegou ao Bling).
    if (soProblemas) {
      r = motivoFila && motivoFila !== "pago" ? []
        : r.filter((x) => x.minutos_parado > PAGO_PARADO_MIN && !pagoNoBling?.resolvidos.has(chaveDoPago(x.platform, x.pedido_loja)));
    }
    if (canal !== "all") r = r.filter((x) => x.canal === canal);
    const t = busca.trim().toLowerCase();
    if (t) {
      r = r.filter((x) =>
        casaFone(t, x.cliente_fone) ||
        (x.cliente ?? "").toLowerCase().includes(t) ||
        (x.cliente_email ?? "").toLowerCase().includes(t) ||
        (x.pedido_loja ?? "").toLowerCase().includes(t));
    }
    return r;
  }, [aguardando, aguardandoTodos, pagoNoBling, verTratados, canal, busca, soTransp, soProblemas, motivoFila]);
  /** No Pago há mais de 8 horas, com os filtros de canal e busca (entra em "precisam de atenção"). */
  const pagosAtrasados = useMemo(() => {
    let r = (aguardando ?? []).filter((x) => x.minutos_parado > PAGO_PARADO_MIN);
    if (canal !== "all") r = r.filter((x) => x.canal === canal);
    return r.length;
  }, [aguardando, canal]);

  // Os códigos visíveis, e só eles: quem some no filtro não precisa de trajeto.
  const codigos = useMemo(
    () => linhas.map((x) => x.rastreio).filter(Boolean) as string[],
    [linhas],
  );
  const { data: mapaRastreio } = useRastreios(codigos);
  const rastreioDe = (c: string | null) => (c ? mapaRastreio?.get(c) : undefined);

  /** Problema = atrasado, parado por falta de vínculo, ou EMPACADO na etapa.
   *  É a fila que precisa de gente, não de paciência — por isso ganha um
   *  filtro próprio. */
  /** Problema da transportadora que ninguém pegou: vale também no entregue
   *  (a avaria registrada num pacote "entregue" é o caso que motivou isto). */
  const pendenteNaTransp = (r: EsteiraRow) =>
    r.etapa !== "cancelado" && (julgamentos
      ? motivoDaFila(julgamentos.get(r.bling_id)) === "transportadora"
      : problemaPendente(problemasTransp.get(r.bling_id)));
  const ehProblema = (r: EsteiraRow) => {
    // ⚠️ Com o julgamento do Pós-venda, "precisa de atenção" é a fila DELE
    // (a mesma conta da tela Pós-venda › Para tratar). O resto desta função é
    // a régua antiga, que só vale enquanto ele não veio.
    if (julgamentos) return r.etapa !== "cancelado" && naFila(julgamentos.get(r.bling_id));
    if (pendenteNaTransp(r)) return true;
    // O julgamento ainda não chegou (ou falhou): só o que a transportadora
    // registrou conta. As regras antigas abaixo são para o banco SEM a função.
    if (julgamentos === undefined) return false;
    if (r.etapa === "cancelado" || r.etapa === "entregue") return false;
    const t = rastreioDe(r.rastreio);
    // ⚠️ Etiqueta vencida é problema mesmo com o pedido "andando": o frete foi
    // pago e perdido, e ninguém descobre isso olhando a coluna.
    // ⚠️ `me_tem_ativo === false` cobre vencida E cancelada de uma vez, e é a
    // única leitura que não depende de adivinhar a palavra: quando a etiqueta
    // morta tem carimbo de postagem, `me_situacao` devolve "postado" e a
    // vencida se disfarça de envio normal.
    const validade = r.me_tem_ativo === false
      || r.me_situacao === "vencido"
      || r.me_situacao === "cancelado"
      || (r.me_situacao === "gerado" && r.me_expirado_em
          && new Date(r.me_expirado_em).getTime() - Date.now() < 3 * 86_400_000);
    return Boolean(t?.atrasado && !t?.entregue_em)
      || !r.tem_status_da_plataforma
      || Boolean(validade)
      || empacado(r);
  };

  const visiveis = useMemo(
    () => (soTransp
      ? linhas.filter((r) => pendenteNaTransp(r)
          && (!tipoTransp || problemasTransp.get(r.bling_id)?.problema === tipoTransp))
      : soProblemas
        ? linhas.filter((r) => ehProblema(r)
            && (!motivoFila || !julgamentos || motivoDaFila(julgamentos.get(r.bling_id)) === motivoFila))
        : linhas),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linhas, soProblemas, soTransp, tipoTransp, mapaRastreio, problemasTransp, julgamentos, motivoFila],
  );
  /** A fila do Pós-venda no período, por motivo (os botões com o filtro ligado). */
  const filaPorMotivo = useMemo(() => {
    if (!julgamentos) return [];
    const js: JulgamentoDoPedido[] = [];
    for (const r of linhas) {
      const j = julgamentos.get(r.bling_id);
      if (j && r.etapa !== "cancelado") js.push(j);
    }
    return contarPorMotivo(js);
  }, [linhas, julgamentos]);
  /** Os pendentes do período, por tipo (os botões da barra). */
  const pendentesTransp = useMemo(() => {
    const ps: ProblemaTransp[] = [];
    let total = 0;
    for (const r of linhas) {
      if (r.etapa === "cancelado") continue;
      const p = problemasTransp.get(r.bling_id);
      const pendente = julgamentos
        ? motivoDaFila(julgamentos.get(r.bling_id)) === "transportadora"
        : p?.estado === "pendente";
      if (!pendente) continue;
      total++;
      // O tipo vem do que a transportadora registrou; sem registro dela
      // (problema informado só pelo Melhor Envio), não entra nos botões por tipo.
      if (p) ps.push({ ...p, estado: "pendente" });
    }
    return { total, porTipo: contarPendentes(ps) };
  }, [linhas, problemasTransp, julgamentos]);

  /**
   * Ordem dentro da coluna: URGÊNCIA primeiro, data como desempate — e o mais
   * ANTIGO no topo.
   *
   * ⚠️ Era o inverso: data do pedido decrescente, o mais novo em cima. Numa
   * coluna com 48 cards isso empurra o pedido mais velho — justamente o
   * problemático — para a posição 48, alcançável só com rolagem. Numa esteira,
   * o topo tem que ser o que está parado há mais tempo.
   */
  const urgencia = (r: EsteiraRow) => {
    // Com o julgamento do Pós-venda: a fila dele primeiro, na ordem dos motivos
    // (cliente esperando resposta, transportadora, parado…); depois quem aguarda.
    if (julgamentos) {
      const j = julgamentos.get(r.bling_id);
      if (naFila(j)) {
        const m = motivoDaFila(j);
        return -40 + pesoDoMotivo(m) * 2
          + (m === "transportadora" ? Math.min(pesoDoProblema(problemasTransp.get(r.bling_id)?.problema), 9) / 10 : 0);
      }
      return j?.aguardando ? 1 : 2;
    }
    // Problema registrado pela transportadora vem antes de tudo, o mais grave em cima.
    if (pendenteNaTransp(r)) return -20 + pesoDoProblema(problemasTransp.get(r.bling_id)?.problema);
    const t = rastreioDe(r.rastreio);
    if (t?.atrasado && !t?.entregue_em) return 0;   // atrasado
    if (!r.tem_status_da_plataforma) return 1;      // não anda sozinho
    return 2;
  };

  /* ── A coluna "Com problema" ─────────────────────────────────────────────
     O que a transportadora registrou e ninguém pegou, e a etiqueta vencida ou
     cancelada sem outra no lugar. O card SAI da coluna da etapa e fica aqui até
     alguém tratar. ⚠️ Vale para qualquer data: o problema de antes do período
     é lido à parte (`useEsteiraPorIds`), menos com busca ou filtro ligado. */
  const idsDoProblema = useMemo(() => idsComProblema(problemasTransp, julgamentos), [problemasTransp, julgamentos]);
  const idsCarregados = useMemo(() => new Set((data ?? []).map((r) => r.bling_id)), [data]);
  const semFiltroDeLista = !soProblemas && !soTransp && !buscaGeral && filtroAviso === "all";
  const idsDeFora = useMemo(
    () => (semFiltroDeLista ? idsDoProblema.filter((id) => !idsCarregados.has(id)) : []),
    [semFiltroDeLista, idsDoProblema, idsCarregados],
  );
  const { data: problemasDeFora = SEM_LINHAS, error: erroDeFora } = useEsteiraPorIds(idsDeFora);
  const comProblema = useMemo(() => {
    const m = new Map<number, EsteiraRow>();
    const serve = (r: EsteiraRow) =>
      motivoNaColuna(r.etapa, problemasTransp.get(r.bling_id), julgamentos?.get(r.bling_id)) !== null;
    for (const r of visiveis) if (serve(r)) m.set(r.bling_id, r);
    if (semFiltroDeLista) {
      for (const r of problemasDeFora) {
        if (canal !== "all" && r.canal !== canal) continue;
        if (!m.has(r.bling_id) && serve(r)) m.set(r.bling_id, r);
      }
    }
    return ordenarColuna([...m.values()], problemasTransp, julgamentos);
  }, [visiveis, problemasDeFora, semFiltroDeLista, canal, problemasTransp, julgamentos]);
  const naColunaProblema = useMemo(() => new Set(comProblema.map((r) => r.bling_id)), [comProblema]);
  const tiposNaColuna = useMemo(
    () => contarNaColuna(comProblema, problemasTransp, julgamentos),
    [comProblema, problemasTransp, julgamentos],
  );
  // Já tem atendimento? Lido para os da coluna e para o pedido aberto.
  const idsParaAtendimento = useMemo(() => {
    const ids = comProblema.map((r) => r.bling_id);
    if (aberto && problemasTransp.has(aberto.bling_id)) ids.push(aberto.bling_id);
    return ids;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comProblema, aberto?.bling_id, problemasTransp]);
  const { data: atendimentos } = useAtendimentosDosPedidos(idsParaAtendimento);
  const atendimentoDe = (id: number): AtendimentoDoPedido | null | undefined =>
    (atendimentos ? atendimentos.get(id) ?? null : undefined);

  const travadosForaDaColuna = useMemo(
    () => travadosAntigos.filter((r) => !naColunaProblema.has(r.bling_id)),
    [travadosAntigos, naColunaProblema],
  );

  const porEtapa = useMemo(() => {
    const m = new Map<EtapaEsteira, EsteiraRow[]>();
    for (const e of ETAPAS) m.set(e.key, []);
    for (const r of visiveis) {
      if (r.etapa === "cancelado") continue;
      // Quem está em "Com problema" não aparece duas vezes.
      if (naColunaProblema.has(r.bling_id)) continue;
      m.get(r.etapa)?.push(r);
    }
    for (const [etapa, lista] of m.entries()) {
      // "Entregue" é registro, não fila: a entrega mais recente no topo.
      // Nas filas ativas, o topo é quem está parado há mais tempo.
      // ⚠️ Menos o entregue com problema registrado (avaria): esse sobe.
      if (etapa === "entregue") {
        lista.sort((a, b) => {
          const u = Math.min(urgencia(a), 0) - Math.min(urgencia(b), 0);
          if (u !== 0) return u;
          return (b.data_pedido ?? "").localeCompare(a.data_pedido ?? "");
        });
        continue;
      }
      lista.sort((a, b) => {
        const u = urgencia(a) - urgencia(b);
        if (u !== 0) return u;
        return (a.data_pedido ?? "").localeCompare(b.data_pedido ?? "");
      });
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visiveis, mapaRastreio, problemasTransp, julgamentos, naColunaProblema]);

  const cancelados = visiveis.filter((r) => r.etapa === "cancelado");
  const aEntregar = visiveis.filter((r) => r.etapa !== "cancelado" && r.etapa !== "entregue");
  // "Precisam de atenção": a fila do Pós-venda no período + o Pago acima de 8 horas.
  const problemas = linhas.filter(ehProblema).length + pagosAtrasados;

  /** Há filtro ligado no quadro de entrega (no celular, some a coluna vazia). */
  const comFiltro = soProblemas || soTransp || !!busca.trim() || canal !== "all" || filtroAviso !== "all";
  /** No celular o quadro de entrega recolhe busca, filtros e números atrás de "Filtros". */
  const noCelularRecolhe = pipeline === "entrega";
  const filtrosAtivos = (busca.trim() ? 1 : 0) + (canal !== "all" ? 1 : 0) + (filtroAviso !== "all" ? 1 : 0);
  /** O atalho das mensagens e os números do topo (no celular aparecem dentro de "Filtros"). */
  const resumo = (
    <>
      {/* A configuração das mensagens automáticas mora aqui dentro, não
          num item de menu próprio: quem cuida da esteira é quem escreve
          o que o cliente lê a cada etapa dela. A rota continua valendo
          para quem tiver o link. */}
      <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
        <Link to={`/ecommerce/mensagens?voltar=${encodeURIComponent(pathname)}`}>
          <Settings2 className="h-3.5 w-3.5" /> Mensagens ao cliente
        </Link>
      </Button>
      {pipeline === "reenvios" ? <IndicadoresReenvios /> : pipeline === "carrinho" ? (
        <>
          <Indicador icon={ShoppingBag} cor="text-amber-500"
                     rotulo="em perseguição" valor={erroCarrinhos ? "—" : String(carrinhoResumo.ativos)} />
          <Indicador icon={Package} cor="text-carbo-green"
                     rotulo="parados no carrinho" valor={erroCarrinhos ? "—" : brl(carrinhoResumo.valor)} />
          <Indicador icon={CheckCircle2} cor="text-emerald-500"
                     rotulo="recuperados" valor={erroCarrinhos ? "—"
                       : `${carrinhoResumo.recuperados}${carrinhoResumo.pessoas ? ` · ${Math.round((carrinhoResumo.recuperados / carrinhoResumo.pessoas) * 100)}%` : ""}`} />
          {/* Aqui a ausência de telefone não é detalhe: é a taxa de perda
              da pipeline inteira. Cada um destes é um carrinho que nunca
              vai avançar, e o número mede o custo de a loja não pedir o
              telefone antes do fim do checkout. */}
          <Indicador icon={Phone} cor="text-rose-500"
                     rotulo="sem telefone" valor={erroCarrinhos ? "—" : String(carrinhoResumo.semFone)} />
        </>
      ) : (
        <>
          {/* ⚠️ "Em andamento" é o que AINDA NÃO foi entregue. Antes a
              contagem incluía os entregues (2.396 "em andamento" ao lado
              de 1.469 "entregues", somando-os duas vezes) e o valor se
              chamava "em trânsito" sem ser só o trânsito. */}
          <Indicador icon={ShoppingCart} cor="text-blue-500"
                     rotulo="em andamento" valor={error ? "—" : String(aEntregar.length)} />
          <Indicador icon={Package} cor="text-carbo-green"
                     rotulo="a entregar"
                     valor={error ? "—" : brl(aEntregar.reduce((s, r) => s + (r.total || 0), 0))} />
          <Indicador icon={CheckCircle2} cor="text-emerald-500"
                     rotulo="entregues" valor={error ? "—" : String(visiveis.filter((r) => r.etapa === "entregue").length)} />
          <Indicador icon={AlertTriangle} cor="text-amber-500"
                     rotulo="precisam de atenção" valor={error ? "—" : String(problemas)} />
          {/* ⚠️ Contador informativo, não alarme — por isso fica em cinza.
              Pedido sem telefone não entra na fila de avisos e não deixa
              registro: some, em vez de falhar. No Mercado Livre a ausência é
              permanente (a plataforma não expõe o número do comprador), então
              este número nunca vai a zero — e é justamente por isso que ele
              precisa estar escrito em algum lugar. Sem ele, "o cliente do ML
              nunca recebe mensagem" é uma pergunta sem resposta. */}
          <Indicador icon={Phone} cor="text-muted-foreground"
                     rotulo="sem telefone" valor={error ? "—" : String(semTelefone)} />
        </>
      )}
    </>
  );

  return (
    /* `h-full min-h-0 flex-col`: a altura vem do <main>, que já é
       `flex-1 overflow-y-auto` dentro de um `h-screen overflow-hidden`.
       O `calc(100vh - 19rem)` anterior presumia a altura exata do cabeçalho,
       dos indicadores e dos filtros — e quebrava assim que os filtros
       passavam para duas linhas. ⚠️ TODO ancestral do scroller precisa de
       `min-h-0`, senão o `flex-1` para de encolher e o quadro estoura. */
    <div className="flex h-full min-h-0 flex-col gap-2.5 p-3 lg:gap-4 lg:p-6">
      {/* Os números vão no slot `actions` do cabeçalho: aquela faixa à direita
          do título já existia e estava vazia. Ficavam antes na linha dos
          filtros, que já tinha quatro controles — e o último item saía cortado
          na borda, porque a página também não tinha margem lateral. */}
      <CarboPageHeader
        icon={Truck}
        title="Esteira do On-line"
        // No celular, no quadro de entrega, os números moram dentro de "Filtros":
        // o topo fica com título, saúde e os atalhos, e o quadro ganha a tela.
        className={noCelularRecolhe ? "max-lg:gap-0" : undefined}
        actions={
          <div className={`flex-wrap items-center gap-x-5 gap-y-2 ${noCelularRecolhe ? "hidden lg:flex" : "flex"}`}>
            {resumo}
          </div>
        }
      />

      {/* O seletor de pipeline vem ANTES da busca e fica sozinho na sua linha:
          ele troca o quadro inteiro, e um controle desse peso misturado aos
          filtros pareceria mais um filtro. */}
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Select value={pipeline} onValueChange={(v) => setPipeline(v as Pipeline)}>
          <SelectTrigger className="h-9 w-56 max-lg:w-auto max-lg:min-w-0 max-lg:flex-1"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="entrega">Da venda à entrega</SelectItem>
            <SelectItem value="recompra">Régua de recompra</SelectItem>
            <SelectItem value="carrinho">Recuperação de carrinho</SelectItem>
            <SelectItem value="reenvios">Reenvios</SelectItem>
          </SelectContent>
        </Select>
        {noCelularRecolhe && (
          <Button size="sm" variant={filtrosAbertos ? "default" : "outline"} className="h-9 shrink-0 gap-1.5 lg:hidden"
                  aria-expanded={filtrosAbertos} onClick={() => setFiltrosAbertos((v) => !v)} data-filtros-celular>
            <Search className="h-3.5 w-3.5" />
            <span>Buscar e filtrar</span>
            {filtrosAtivos > 0 && (
              <span className="ml-0.5 rounded bg-background/20 px-1 tabular-nums">{filtrosAtivos}</span>
            )}
          </Button>
        )}
        {pipeline === "recompra" && fluxosRecompra.length > 0 && (
          <span className="text-[11px] text-muted-foreground">
            {fluxosRecompra.map((f) => `${f.rotulo} ${f.dias_apos_entrega} dias`).join(" · ")} após a entrega · 7 dias
          </span>
        )}
        {pipeline === "recompra" && fluxosRecompra.length === 0 && cfgRecompra && (
          <span className="text-[11px] text-muted-foreground">
            oferta {cfgRecompra.dias_para_ofertar} dias após a entrega ·
            {" "}desiste {cfgRecompra.dias_para_desistir} dias após a oferta
          </span>
        )}
        {/* ⚠️ As três janelas escritas na tela, com o "após" de cada uma. O
            encadeamento (a 2ª conta da 1ª, não do abandono) é justamente o que
            impede um carrinho velho de receber três mensagens seguidas — e é
            invisível se a régua não estiver dita em algum lugar. */}
        {pipeline === "carrinho" && cfgCarrinho && (
          <span className="text-[11px] text-muted-foreground">
            1ª {cfgCarrinho.minutos_1} min após o abandono ·
            {" "}2ª {cfgCarrinho.hora_2 != null
              ? `${cfgCarrinho.hora_2}h ${diasDepois(cfgCarrinho.dias_2)} da 1ª`
              : `${cfgCarrinho.horas_2}h após a 1ª`} ·
            {" "}3ª {cfgCarrinho.hora_3 != null
              ? `${cfgCarrinho.hora_3}h ${diasDepois(cfgCarrinho.dias_3)} da 2ª`
              : `${cfgCarrinho.horas_3}h após a 2ª`}
            {cfgCarrinho.valor_minimo > 0 && ` · mínimo ${brl(cfgCarrinho.valor_minimo)}`}
          </span>
        )}
      </div>

      {/* No celular: busca, canal, período e aviso ficam atrás de "Buscar e
          filtrar" (fechado), e os atalhos (atenção, transportadora, tratados)
          numa faixa de uma linha que rola de lado. De `lg` para cima os dois
          grupos são `contents`: a linha é a de sempre. */}
      <div className={`flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center ${pipeline !== "entrega" ? "hidden" : "flex"}`}>
        <div className={`${filtrosAbertos ? "grid" : "hidden"} grid-cols-2 gap-2 lg:contents`} data-filtros-painel>
        <div className="relative max-w-xs flex-1 max-lg:col-span-2 max-lg:max-w-none">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <BuscaAdiada valor={busca} onChange={setBusca}
                       placeholder="Cliente, e-mail, telefone, pedido, CZ, rastreio, NF…" />
        </div>
        <Select value={canal} onValueChange={setCanal}>
          <SelectTrigger className="h-9 w-44 max-lg:w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os canais</SelectItem>
            {canais.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        {/* Buscando, o período não vale (a busca olha todos os pedidos). */}
        <div className={buscaNoBanco ? "pointer-events-none opacity-40" : undefined}
             aria-disabled={buscaNoBanco || undefined}
             data-dica={buscaNoBanco ? "A busca olha todo o período" : undefined}>
          <PeriodoFiltro value={{ from: de, to: ate }} onChange={trocarPeriodo} longos disableFuture />
        </div>
        {/* Filtro de aviso. Fica ao lado do de atraso porque responde a mesma
            pergunta — "o que está fora do trilho?" — só que do lado do cliente
            em vez do lado da entrega. */}
        <Select value={filtroAviso} onValueChange={setFiltroAviso}>
          <SelectTrigger className="h-9 w-48 max-lg:w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Aviso: todos</SelectItem>
            <SelectItem value="sem">Sem aviso enviado</SelectItem>
            <SelectItem value="erro">Aviso com erro</SelectItem>
            <SelectItem value="enviado">Aviso enviado</SelectItem>
          </SelectContent>
        </Select>
        <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2 pt-0.5 lg:hidden">{resumo}</div>
        </div>
        <div className="-mx-3 flex items-center gap-2 overflow-x-auto px-3 [scrollbar-width:none] lg:contents" data-atalhos-celular>
        <Button size="sm" variant={soProblemas ? "default" : "outline"}
                className="h-9 shrink-0 gap-1.5" onClick={() => setSoProblemas((v) => !v)}>
          <AlertTriangle className="h-3.5 w-3.5" />
          <span className="lg:hidden">Precisam de atenção</span>
          <span className="max-lg:hidden">Só os que precisam de atenção</span>
          {problemas > 0 && (
            <span className="ml-0.5 rounded bg-background/20 px-1 tabular-nums">{problemas}</span>
          )}
        </Button>
        {pipeline === "entrega" && (pendentesTransp.total > 0 || soTransp) && (
          <div className="flex shrink-0 items-center gap-1.5 lg:flex-wrap" data-filtro-transp>
            <Button size="sm" variant={soTransp && !tipoTransp ? "default" : "outline"}
                    className={`h-9 gap-1.5 ${soTransp && !tipoTransp ? "" : "border-red-500/40 text-red-500 hover:text-red-500"}`}
                    onClick={() => setAtencaoUrl(soTransp && !tipoTransp ? null : "transp")}>
              <PackageX className="h-3.5 w-3.5" />
              <span className="lg:hidden">Transportadora</span>
              <span className="max-lg:hidden">Problema na transportadora</span>
              <span className="ml-0.5 rounded bg-background/20 px-1 tabular-nums">{pendentesTransp.total}</span>
            </Button>
            {soTransp && pendentesTransp.porTipo.length > 1 && pendentesTransp.porTipo.map((t) => (
              <Button key={t.problema} size="sm" variant={tipoTransp === t.problema ? "default" : "outline"}
                      className="h-9 gap-1.5"
                      onClick={() => setAtencaoUrl(tipoTransp === t.problema ? "transp" : `transp:${t.problema}`)}>
                {rotuloDoProblema(t.problema)}
                <span className="ml-0.5 rounded bg-background/20 px-1 tabular-nums">{t.n}</span>
              </Button>
            ))}
          </div>
        )}
        {!buscaGeral && (tratadosOcultos > 0 || mostrarTratados) && (
          <Button size="sm" variant={mostrarTratados ? "default" : "outline"}
                  className="h-9 shrink-0 gap-1.5" onClick={() => setTratadosUrl(mostrarTratados ? null : "1")}>
            <ClipboardCheck className="h-3.5 w-3.5" />
            Tratados
            {tratadosOcultos > 0 && (
              <span className="ml-0.5 rounded bg-background/20 px-1 tabular-nums">{tratadosOcultos}</span>
            )}
          </Button>
        )}
        </div>
        {pipeline === "entrega" && soProblemas && (filaPorMotivo.length > 0 || pagosAtrasados > 0) && (
          <div className="order-last flex w-full items-center gap-1.5 max-lg:-mx-3 max-lg:w-auto max-lg:overflow-x-auto max-lg:px-3 max-lg:[scrollbar-width:none] lg:flex-wrap" data-filtro-motivos>
            {[...filaPorMotivo.map((m) => ({ id: m.motivo as MotivoDaFila | "pago", rotulo: m.rotulo, n: m.n })),
              ...(pagosAtrasados > 0 ? [{ id: "pago" as const, rotulo: "Pago há mais de 8 h", n: pagosAtrasados }] : []),
            ].map((m) => (
              <Button key={m.id} size="sm" variant={motivoFila === m.id ? "default" : "outline"} className="h-9 shrink-0 gap-1.5"
                      onClick={() => setMotivoUrl(motivoFila === m.id ? null : m.id)}>
                {m.rotulo}
                <span className="ml-0.5 rounded bg-background/20 px-1 tabular-nums">{m.n}</span>
              </Button>
            ))}
          </div>
        )}
      </div>

      {/* ⚠️ Fonte parada vem ANTES de tudo, inclusive do quadro.
          A esteira continua desenhando cards com o que tem em mãos — e foi
          justamente isso que escondeu 25 horas de silêncio: a tela parecia
          perfeita, só estava contando uma história velha. Um quadro que não
          avisa que os dados pararam é pior que um quadro em branco, porque
          o segundo pelo menos levanta a dúvida. */}
      {/* A saúde num relance: robôs, avisos, Pago, transportadora e etiquetas.
          Verde, laranja ou vermelho; o clique abre o detalhe (`?saude=`). */}
      {pipeline === "entrega" && (
        <SaudeDaEsteira
          pagos={aguardando} fontesParadas={paradas.length} titulos={titulosDasEtapas}
          aoVerTransp={(tipo) => gravar((n) => {
            n.delete("saude"); n.set("atencao", tipo ? `transp:${tipo}` : "transp");
            // O número da saúde é de TODAS as datas: abrir a lista com o período
            // de 30 dias mostrava menos pedidos do que o sinal dizia.
            const ano = intervaloDoAtalho("365d");
            n.delete("periodo"); n.set("de", ano.from); n.set("ate", ano.to);
          }, true)}
          aoAbrirPedido={(id) => gravar((n) => { n.delete("saude"); n.delete("card"); n.set("pedido", String(id)); }, true)}
        />
      )}

      {paradas.length > 0 && (
        <div className="shrink-0 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2">
          <div className="flex items-start gap-1.5 text-xs font-semibold text-red-500">
            <AlertTriangle className="mt-px h-4 w-4 shrink-0" />
            <span>
              {paradas.length === 1 ? "Uma fonte parou de atualizar" : `${paradas.length} fontes pararam de atualizar`}
              {" "}— o que está no quadro pode estar velho, e as mensagens ao cliente não estão saindo.
            </span>
          </div>
          <ul className="mt-1.5 space-y-0.5 pl-5">
            {paradas.map((f) => (
              <li key={f.fonte} className="text-[11px] leading-tight text-red-500/90">
                <strong>{f.fonte}</strong>
                {" — "}
                {f.minutos == null
                  ? "nunca rodou"
                  : f.minutos >= 120
                    ? `parada há ${Math.floor(f.minutos / 60)}h`
                    : `parada há ${f.minutos} min`}
                {" "}(limite: {f.limite_min >= 120 ? `${Math.floor(f.limite_min / 60)}h` : `${f.limite_min} min`})
              </li>
            ))}
          </ul>
        </div>
      )}

      {erroFontes && <ErroDeLeitura compacto erro={erroFontes} tentar={refetchFontes} o="a saúde das fontes" />}
      {pipeline === "entrega" && erroAguardando && <ErroDeLeitura compacto erro={erroAguardando} tentar={refetchAguardando} o="os pedidos pagos (coluna Pago)" />}
      {pipeline === "entrega" && (erroPagoNoBling || pagoNoBling?.erro) && (
        <ErroDeLeitura compacto erro={erroPagoNoBling ?? new Error(pagoNoBling?.erro ?? "")} tentar={refetchPagoNoBling}
                       o="o que o Bling tem dos pedidos do Pago" />
      )}
      {pipeline === "entrega" && erroAvisosDePagamento && (
        <ErroDeLeitura compacto erro={erroAvisosDePagamento} tentar={refetchAvisosDePagamento} o="os avisos de pagamento" />
      )}
      {pipeline === "entrega" && erroParados && <ErroDeLeitura compacto erro={erroParados} tentar={refetchParados} o="os pedidos parados" />}
      {pipeline === "entrega" && erroProblemas && <ErroDeLeitura compacto erro={erroProblemas} tentar={refetchProblemas} o="os problemas registrados pela transportadora" />}
      {pipeline === "entrega" && erroJulgamentos && <ErroDeLeitura compacto erro={erroJulgamentos} tentar={refetchJulgamentos} o="o que o Pós-venda julga de cada pedido" />}
      {pipeline === "entrega" && erroTravados && <ErroDeLeitura compacto erro={erroTravados} tentar={refetchTravados} o="os travados de antes do período" />}
      {pipeline === "entrega" && erroCanais && <ErroDeLeitura compacto erro={erroCanais} tentar={refetchCanais} o="os canais que ficam com a plataforma" />}

      {/* Link recebido apontando para fora da janela de tempo. Sem este aviso o
          link "não faz nada" — o pior resultado possível para quem colou um
          endereço que outra pessoa mandou. */}
      {cardParam && !isLoading && !error && !aberto && !buscandoAberto && (
        <div className="flex shrink-0 items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-600 dark:text-amber-500">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>O pedido do link está fora do período selecionado.</span>
        </div>
      )}

      {/* ── Quadro da régua de recompra ─────────────────────────────────── */}
      {/* ── Quadro da recuperação de carrinho ───────────────────────────── */}
      {/* Reenvios (20261327): quadro próprio, com leitura e ações próprias. */}
      {pipeline === "reenvios" ? <QuadroReenvios /> : pipeline === "carrinho" ? (
        <>
          {erroCarrinhos ? (
            <ErroDeLeitura erro={erroCarrinhos} tentar={refetchCarrinhos} o="os carrinhos" />
          ) : (
          <QuadroRolavel className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto overscroll-x-contain pb-2 snap-x snap-mandatory sm:snap-none">
            {COLUNAS_CARRINHO.map((col) => {
              const cards = porColunaCarrinho.get(col.key) ?? [];
              const valor = cards.reduce((s, r) => s + (r.total || 0), 0);
              return (
                <div key={col.key}
                     className={`flex max-h-full min-w-[86vw] max-w-[92vw] snap-start shrink-0 flex-col overflow-hidden rounded-xl border bg-muted/20 ${
                       // Coluna sem ninguém fica estreita: o espaço vai para onde há gente.
                       cards.length === 0 ? "sm:min-w-[156px] sm:max-w-[156px]" : "grow basis-0 sm:min-w-[240px] sm:max-w-[400px]"}`}>
                  <div className="shrink-0 border-b bg-muted/40 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: col.color }} />
                        <span className="truncate text-xs font-semibold">{col.label}</span>
                      </span>
                      <span className="shrink-0 rounded bg-background px-1.5 text-[11px] font-medium tabular-nums">
                        {cards.length}
                      </span>
                    </div>
                    {cards.length > 0 && (
                      <div className="mt-0.5 text-right text-[10px] font-medium tabular-nums text-muted-foreground">
                        {brl(valor)}
                      </div>
                    )}
                  </div>
                  <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-2">
                    <Cortada itens={cards} render={(r) => (
                      <CardCarrinho key={r.checkout_id} row={r} cor={col.color} tentativas={tentativas.get(r.checkout_id)}
                                    resposta={col.key === "respondeu" ? respostasCarrinho?.get(r.checkout_id) : undefined} />
                    )} />
                    {cards.length === 0 && (
                      <p className="px-2 py-4 text-center text-[11px] text-muted-foreground/60">ninguém aqui</p>
                    )}
                  </div>
                </div>
              );
            })}
            <ColunasRecolhidas cols={COLUNAS_CARRINHO_RECOLHIDAS} porColuna={porColunaCarrinho}
              abertas={abertas} alternar={alternarColuna}
              chave={(r) => r.checkout_id}
              card={(r, col) => (
                <CardCarrinho row={r} cor={col.color} tentativas={tentativas.get(r.checkout_id)}
                              erro={col.key === "erro_envio" ? enviosCarrinho?.get(r.checkout_id) : undefined} />
              )} />
          </QuadroRolavel>
          )}

        </>
      ) : pipeline === "recompra" ? (
        erroRecompra ? (
          <ErroDeLeitura erro={erroRecompra} tentar={refetchRecompra} o="a régua de recompra" />
        ) : (
        <>
          <QuadroRolavel className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto overscroll-x-contain pb-2 snap-x snap-mandatory sm:snap-none">
            {COLUNAS_RECOMPRA.map((col) => {
              const cards = porColunaRecompra.get(col.key) ?? [];
              const valor = cards.reduce((s, r) => s + (r.total || 0), 0);
              return (
                <div key={col.key}
                     className="flex max-h-full min-w-[86vw] max-w-[92vw] snap-start shrink-0 grow basis-0 sm:min-w-[240px] sm:max-w-[400px] flex-col overflow-hidden rounded-xl border bg-muted/20">
                  <div className="shrink-0 border-b bg-muted/40 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: col.color }} />
                        <span className="truncate text-xs font-semibold">{col.label}</span>
                      </span>
                      <span className="shrink-0 rounded bg-background px-1.5 text-[11px] font-medium tabular-nums">
                        {cards.length}
                      </span>
                    </div>
                    {cards.length > 0 && (
                      <div className="mt-0.5 text-right text-[10px] font-medium tabular-nums text-muted-foreground">
                        {brl(valor)}
                      </div>
                    )}
                  </div>
                  <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-2">
                    <Cortada itens={cards} render={(r) => (
                      <CardRecompra key={r.bling_id} row={r} cor={col.color} />
                    )} />
                    {cards.length === 0 && (
                      <p className="px-2 py-4 text-center text-[11px] text-muted-foreground/60">ninguém aqui</p>
                    )}
                  </div>
                </div>
              );
            })}

            {/* ── Recolhidas: sem telefone e erro ao enviar ──────────────
                ⚠️ Fechadas por padrão, numa faixa estreita com a contagem à
                vista: o número continua visível (esconder quem não pode ser
                avisado faria a régua parecer melhor do que é), mas os cards
                não disputam espaço com quem dá para ofertar. */}
            <ColunasRecolhidas cols={COLUNAS_RECOMPRA_RECOLHIDAS} porColuna={porColunaRecompra}
              abertas={abertas} alternar={alternarColuna}
              chave={(r) => r.bling_id}
              card={(r, col) => (
                <CardRecompra row={r} cor={col.color}
                              erro={col.key === "erro_envio" ? enviosRecompra?.get(r.bling_id) : undefined} />
              )} />
          </QuadroRolavel>

          {/* ⚠️ O histórico fica fechado e fora do quadro de propósito. São
              pedidos entregues ANTES da régua existir, com data ESTIMADA — e
              eram todos eles que receberiam a oferta no mesmo segundo se
              entrassem no fluxo automático. Ofertar a essa base tem de ser uma
              decisão, não um efeito colateral de ligar uma função. */}
          {historico.length > 0 && (
            <details className="shrink-0 rounded-xl border p-3">
              <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-medium">
                <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                {historico.length} entregues antes da régua —{" "}
                {brl(historico.reduce((s, r) => s + (r.total || 0), 0))}
              </summary>
              <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-3 xl:grid-cols-5">
                {historico.slice(0, 30).map((r) => (
                  <CardRecompra key={r.bling_id} row={r} cor="#64748b" />
                ))}
              </div>
              {historico.length > 30 && (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  mostrando 30 de {historico.length}
                </p>
              )}
            </details>
          )}

        </>
        )
      ) : error ? (
        <ErroDeLeitura erro={error} tentar={refetch} o="a esteira" />
      ) : isLoading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Carregando a esteira…
        </div>
      ) : (
        /* LARGURA que se adapta, e um quadro que NUNCA corta.

           ⚠️ O `justify-center` de antes tinha um furo medido em 03/09: ele não
           agia "só quando o teto morde". Quando as colunas ESTOURAM a largura
           (laptop com a sidebar aberta, ou seis colunas em 1366), centralizar
           empurra a PRIMEIRA coluna para fora da borda esquerda — e não há como
           rolar de volta até ela. Era isso que fatiava o card "Pago" e fazia a
           tela parecer quebrada. Centralizar conteúdo que rola é a armadilha
           clássica do `overflow-x` com `justify-content: center`.

           A regra agora, sem centralizar:
             • `grow basis-0` continua dividindo o espaço — em telas que cabem,
               as colunas preenchem de ponta a ponta (lê como cheio, não como
               "sobra à direita"); o `max` só segura o card oco no ultrawide.
             • quando ESTOURA, `justify-start` (o padrão) rola a partir da
               PRIMEIRA coluna, que fica sempre visível. Sem corte, em qualquer
               monitor.

           No CELULAR a coluna passa a ocupar ~86vw e o quadro ganha
           `snap-mandatory`: cada arraste encaixa UMA coluna cheia na tela, com
           uma fresta da próxima para dizer que há mais. Antes eram seis colunas
           de 240px espremidas, com meia coluna aparecendo e nenhum encaixe — o
           que tornava difícil achar a informação. Acima de `sm` o snap sai e
           volta o comportamento medido de 240–400px.

           `items-start` + `max-h-full`: a coluna ABRAÇA o conteúdo e só cresce
           até o limite da tela — "Confirmado" com um card não vira uma caixa
           de 700px quase vazia. */
        <QuadroRolavel className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto overscroll-x-contain pb-2 snap-x snap-mandatory sm:snap-none">
          {/* "Pago" só existe quando tem alguém dentro.
              As cinco colunas seguintes têm largura MEDIDA (240–400px) para
              caber sem rolagem de 1366 a 2560. Uma sexta fixa quebraria essa
              conta em telas de 1366/1440 — e a regra aqui é servir todos os
              monitores, não o maior. Como a fila normal é curta (o pedido fica
              aqui minutos, não dias), na maior parte do tempo o quadro volta
              exatamente ao que já estava medido; quando uma venda cai, a coluna
              aparece e ela é justamente a novidade que se quer ver. */}
          {/* "Com problema" vem PRIMEIRO e existe sempre: vazia, ela é a resposta
              ("nenhum problema registrado"). O card mostra a etapa em que estava. */}
          <div data-coluna-problema
               className={`flex max-h-full min-w-[86vw] max-w-[92vw] snap-start shrink-0 flex-col overflow-hidden rounded-xl border ${
                 comProblema.length > 0
                   ? "grow basis-0 sm:min-w-[220px] sm:max-w-[400px] border-red-500/40 bg-red-500/[0.04]"
                   : "sm:w-[170px] sm:min-w-[170px] bg-muted/20"} ${
                 comProblema.length === 0 ? "max-sm:hidden" : ""}`}>
            <div className="shrink-0 border-b bg-muted/40 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <PackageX className={`h-3.5 w-3.5 shrink-0 ${comProblema.length > 0 ? "text-red-500" : "text-muted-foreground"}`} />
                  <span className="truncate text-xs font-semibold">Com problema</span>
                </span>
                <span className={`shrink-0 rounded px-1.5 text-[11px] font-medium tabular-nums ${
                  comProblema.length > 0 ? "bg-red-500 text-white" : "bg-background"}`}>
                  {comProblema.length}
                </span>
              </div>
              {comProblema.length > 0 && (
                <div className="mt-0.5 truncate text-[10px] font-medium text-muted-foreground" data-coluna-problema-tipos>
                  {[tiposNaColuna.transportadora > 0 ? `${tiposNaColuna.transportadora} na transportadora` : null,
                    tiposNaColuna.etiqueta > 0 ? `${tiposNaColuna.etiqueta} com etiqueta vencida ou cancelada` : null]
                    .filter(Boolean).join(" · ")}
                </div>
              )}
            </div>
            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-2">
              {erroDeFora && (
                <ErroDeLeitura compacto erro={erroDeFora} o="os problemas de antes do período" />
              )}
              <Cortada itens={comProblema} render={(r) => (
                <Card key={r.bling_id} row={r} rastreio={rastreioDe(r.rastreio)} parada={parados.get(r.bling_id)} problema={problemasTransp.get(r.bling_id)} julgado={julgadoDe(r.bling_id)} avisoDoProblema={avisoDoProblemaDe(r)}
                      etapaDeOrigem={ETAPAS.find((e) => e.key === r.etapa)?.label}
                      atendimento={atendimentos ? resumoDoAtendimento(atendimentos.get(r.bling_id)) : undefined}
                      cor={ETAPAS.find((e) => e.key === r.etapa)?.color ?? "#64748b"} sinal={sinalDe(r)} onClick={() => abrirCard(r)} />
              )} />
              {comProblema.length === 0 && (
                <p className="px-2 py-4 text-center text-[11px] text-muted-foreground/60">nenhum problema registrado</p>
              )}
            </div>
          </div>

          {pagos.length > 0 && (
            <div className="flex max-h-full min-w-[86vw] max-w-[92vw] snap-start shrink-0 grow basis-0 sm:min-w-[220px] sm:max-w-[400px] flex-col overflow-hidden rounded-xl border border-amber-500/30 bg-amber-500/[0.04]">
              <div className="shrink-0 border-b bg-muted/40 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#f59e0b]" />
                    <span className="truncate text-xs font-semibold">Pago</span>
                  </span>
                  <span className="shrink-0 rounded bg-background px-1.5 text-[11px] font-medium tabular-nums">
                    {pagos.length}
                  </span>
                </div>
                <div className="mt-0.5 text-right text-[10px] font-medium tabular-nums text-muted-foreground">
                  {brl(pagos.reduce((s, r) => s + (r.total || 0), 0))}
                </div>
              </div>
              <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-2">
                {pagos.map((r) => (
                  <CardPago key={`${r.platform}-${r.pedido_loja}`} row={r}
                            candidatos={pagoNoBling?.candidatos.get(chaveDoPago(r.platform, r.pedido_loja))}
                            resolvido={pagoResolvido(r)}
                            aviso={avisosDePagamento?.get(chaveDoAvisoDePagamento(r.platform, r.pedido_loja))}
                            buscou={!!pagoNoBling && !pagoNoBling.erro} />
                ))}
              </div>
            </div>
          )}

          {ETAPAS.map((etapa) => {
            const cards = porEtapa.get(etapa.key) ?? [];
            const valor = cards.reduce((s, r) => s + (r.total || 0), 0);
            return (
              <div key={etapa.key}
                   // No celular cada coluna é uma tela: com filtro ligado, a vazia não ocupa um arraste.
                   className={`flex max-h-full min-w-[86vw] max-w-[92vw] snap-start shrink-0 grow basis-0 sm:min-w-[220px] sm:max-w-[400px] flex-col overflow-hidden rounded-xl border bg-muted/20 ${
                     cards.length === 0 && comFiltro ? "max-sm:hidden" : ""}`}>
                <div className="shrink-0 border-b bg-muted/40 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: etapa.color }} />
                      <span className="truncate text-xs font-semibold">{etapa.label}</span>
                    </span>
                    <span className="shrink-0 rounded bg-background px-1.5 text-[11px] font-medium tabular-nums">
                      {cards.length}
                    </span>
                  </div>
                  {cards.length > 0 && (
                    <div className="mt-0.5 text-right text-[10px] font-medium tabular-nums text-muted-foreground">
                      {brl(valor)}
                    </div>
                  )}
                </div>

                <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-2">
                  <Cortada itens={cards} render={(r) => (
                    <Card key={r.bling_id} row={r} rastreio={rastreioDe(r.rastreio)} parada={parados.get(r.bling_id)} problema={problemasTransp.get(r.bling_id)} julgado={julgadoDe(r.bling_id)} avisoDoProblema={avisoDoProblemaDe(r)} tratado={verTratados && ehTratado(r)}
                          cor={etapa.color} sinal={sinalDe(r)} onClick={() => abrirCard(r)} />
                  )} />
                  {cards.length === 0 && (
                    <p className="px-2 py-4 text-center text-[11px] text-muted-foreground/60">sem pedidos</p>
                  )}
                </div>
              </div>
            );
          })}
        </QuadroRolavel>
      )}

      {/* ⚠️ Estes dois blocos são da esteira de ENTREGA. Ficavam fora do
          ternário e vazavam para a régua de recompra — um bloco de cancelados
          e um rodapé sobre a coluna "Pago" numa tela que não tem nem uma coisa
          nem outra. */}
      {/* ⚠️ O que ficou FORA da janela e continua travado.
          O pedido do Edmilson (18/07, etiqueta expirada) sumiu da tela quando
          passou dos 30 dias — e um pedido travado não fica menos travado por
          envelhecer. Fechado por padrão para não competir com o quadro, mas
          com a contagem sempre visível. */}
      {/* ⚠️ UMA FITA, não três blocos empilhados.
          Antes eram três elementos `shrink-0` em sequência — travados,
          cancelados e o rodapé explicativo — e o container tem `gap-4`. Só de
          espaçamento iam 48px, e com as caixas o conjunto comia ~190px de
          altura ANTES de qualquer card aparecer. Numa tela de notebook isso é o
          quadro inteiro encolhendo por causa de informação que quase ninguém
          abre; no celular, o quadro sumia.
          Agora são chips numa linha só, que embrulham quando não cabem. E o que
          for ABERTO vira largura total (`[&[open]]:w-full`), porque aí os cards
          de dentro precisam de espaço — fechado é atalho, aberto é conteúdo. */}
      {pipeline === "entrega" && (
        <div className="flex shrink-0 flex-wrap items-start gap-2">
      {travadosForaDaColuna.length > 0 && (
        <details className="[&[open]]:w-full rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-1.5">
          <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-medium">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            {travadosForaDaColuna.length} {travadosForaDaColuna.length === 1 ? "travado" : "travados"} de antes do período
            {/* O valor some no celular: a contagem é o que faz alguém abrir. */}
            <span className="hidden sm:inline">
              {" "}· {brl(travadosForaDaColuna.reduce((s, r) => s + (r.total || 0), 0))}
            </span>
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-3 xl:grid-cols-4">
            {travadosForaDaColuna.slice(0, 40).map((r) => (
              <Card key={r.bling_id} row={r} rastreio={rastreioDe(r.rastreio)} parada={parados.get(r.bling_id)} problema={problemasTransp.get(r.bling_id)} julgado={julgadoDe(r.bling_id)} avisoDoProblema={avisoDoProblemaDe(r)} tratado={verTratados && ehTratado(r)}
                    cor={ETAPAS.find((e) => e.key === r.etapa)?.color ?? "#64748b"}
                    sinal={null} onClick={() => abrirCard(r)} />
            ))}
          </div>
          {travadosForaDaColuna.length > 40 && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              mostrando 40 de {travadosForaDaColuna.length}
            </p>
          )}
        </details>
      )}

      {cancelados.length > 0 && (
        <details className="[&[open]]:w-full rounded-xl border px-3 py-1.5">
          <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-medium">
            <XCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
            {cancelados.length} {cancelados.length === 1 ? "cancelado" : "cancelados"}
            <span className="hidden sm:inline">
              {" "}· {brl(cancelados.reduce((s, r) => s + (r.total || 0), 0))}
            </span>
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-3 xl:grid-cols-5">
            {cancelados.map((r) => (
              <Card key={r.bling_id} row={r} rastreio={rastreioDe(r.rastreio)} parada={parados.get(r.bling_id)} problema={problemasTransp.get(r.bling_id)} julgado={julgadoDe(r.bling_id)} avisoDoProblema={avisoDoProblemaDe(r)} tratado={verTratados && ehTratado(r)}
                    cor="#ef4444" sinal={null} onClick={() => abrirCard(r)} />
            ))}
          </div>
        </details>
      )}

      {comAPlataforma.length > 0 && (
        <details data-com-a-plataforma className="[&[open]]:w-full rounded-xl border px-3 py-1.5">
          <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-medium"
                   title={`Compra há mais de ${DIAS_SEM_DESFECHO} dias, sem entrega nem cancelamento`}>
            <Store className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            {comAPlataforma.length} sem desfecho
            <span className="font-normal text-muted-foreground">· {canaisDaLista(comAPlataforma)}</span>
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-3 xl:grid-cols-5">
            {comAPlataforma.slice(0, 60).map((r) => (
              <Card key={r.bling_id} row={r} rastreio={rastreioDe(r.rastreio)} julgado={{}}
                    cor="#94a3b8" sinal={null} onClick={() => abrirCard(r)} />
            ))}
          </div>
          {comAPlataforma.length > 60 && (
            <p className="mt-2 text-xs text-muted-foreground">+ {comAPlataforma.length - 60}</p>
          )}
        </details>
      )}

        </div>
      )}

      {aberto && (
        <Detalhe row={aberto} rastreio={rastreioDe(aberto.rastreio)} parada={parados.get(aberto.bling_id)}
                 problema={problemasTransp.get(aberto.bling_id)} julgado={julgadoDe(aberto.bling_id)}
                 avisos={avisos} templates={templates}
                 atendimento={problemasTransp.has(aberto.bling_id) ? atendimentoDe(aberto.bling_id) : undefined}
                 onClose={() => abrirCard(null)} />
      )}
    </div>
  );
}
