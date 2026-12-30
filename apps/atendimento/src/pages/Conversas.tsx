import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EscalarParaGestor } from "@/components/escalar/EscalarParaGestor";
import { ResumoConversas } from "@/components/conversas/ResumoConversas";
import { Link, useSearchParams } from "react-router-dom";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { CHAVE_NAO_LIDAS_POR_NUMERO, registrarAvisoCiente, ultimoAvisoParadas, useNaoLidasPorNumero } from "@/hooks/usePendentesPorNumero";
import { useParamUrl, confirmar } from "@carbo/shell";
import {
  MessagesSquare, Send, Loader2, AlertTriangle, ArrowDown, Clock, ArrowLeft, Lock, Paperclip,
  Image as ImageIcon, Video, Mic, FileText, MapPin, User,
  File as FileIcon, HelpCircle,
  Search, SearchX, X, Package, ArrowUpRight, Megaphone,
  BellRing, BellOff, Check, CheckCheck, Inbox, Undo2, Sparkles, UserCheck, Tag as TagIcon, Plus,
  CalendarClock, Trash2, Square, Play, Pause, Download, StickyNote, EyeOff, Copy,
  Maximize2, SlidersHorizontal, ChevronDown, MessageSquarePlus, Link2, Reply, SmilePlus, CornerUpLeft,
  Mail, MailOpen, Pin, PinOff, PenLine,
} from "lucide-react";
import { toast } from "sonner";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboCard, CarboCardContent } from "@/components/ui/carbo-card";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
// ⚠️ O card do pedido é o DA ESTEIRA, importado — nunca uma segunda versão.
import { Detalhe } from "@/pages/EsteiraOnline";
import { useEsteiraPedido, useAvisosDoPedido, useRastreios } from "@/hooks/useEsteiraOnline";
import { useTemplatesMsg } from "@/hooks/useMensagensCliente";
import { CHECKOUTS } from "@/lib/checkouts";
import PosVendaDoCliente from "@/components/posvenda/PosVendaDoCliente";
import { useResolverConversa, DialogoMotivo } from "@/components/conversas/ResolverComMotivo";
import { EtiquetasDaConversa, COR_TAG } from "@/components/conversas/Etiquetas";
import { RetomarContato } from "@/components/conversas/RetomarContato";
import { TranscricaoDoAudio, TranscricoesDaConversa } from "@/components/conversas/TranscricaoDoAudio";
import { useOpcoesTabulacao, useTabulacaoDaConversa } from "@/hooks/useMotivoAoResolver";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/AuthContext";
import {
  useAvisosDaCaixa, useDestacarNota, antesDeEnviar, baterEmAtendimento, soltarEmAtendimento,
} from "@/hooks/useEmAtendimento";
import {
  outroAtendendo, atendendoPorConversa, perguntaAntesDeEnviar, primeiroNomeDe, BATIDA_MS,
} from "@/lib/emAtendimento";
import { useConversasDoFone } from "@/hooks/useConversasDoFone";
import { juntarMensagens, outrasCaixas } from "@/lib/contatoDoCliente";
import {
  useConversas, useConversasAntigas, useConversasAoVivo, useMensagensDaConversa, lerMensagensDaConversa, useResponder, useReagir, janelaAberta, faltaDaJanela,
  useNumeros, useNumerosDaCaixa, type NumeroWa, useBuscaOutrosNumeros,
  // ⚠️ Puras e na `lib`, não aqui: dá para conferir o recorte sem montar tela.
  aplicarFiltrosDaCaixa, quantosFiltrosAtivos, FILTROS_VAZIOS,
  type FiltrosDaCaixa as TipoFiltros,
  nivelDaJanela, fracaoDaJanela, type NivelJanela,
  useNotificaveis, useMarcarNotificado,
  useAgendadas, useAgendar, useCancelarAgendada, useEnviarMidia, useMidia,
  useBuscaNaConversa, useGaleriaDaConversa,
  // A barra `/atalho`: as frases que o time repete todo dia.
  useRespostasRapidas, useSalvarResposta, useApagarResposta,
  termoDaBarra, filtrarRespostas, normalizarAtalho, atalhoValido,
  preencherResposta, primeiroNome,
  type RespostaRapida,
  type AchadoNaConversa, type ItemDaGaleria,
  useNotas, useAnotar, useApagarNota, type Nota, type AnexoRecado, useUrlDoRecado,
  RECADO_MAX_ANEXOS, RECADO_LIMITE_BYTES, tipoAceitoNoRecado,
  useDefinirStatus, useDefinirResponsavel, useAtendentes,
  useLeituras, useMarcarLeitura, useRetomadas,
  useNaoContatar, useMarcarNaoContatar,
  useModelosAtendimento, useEnviarModelo, modeloDoNumero, textoDoModelo,
  type StatusAtendimento, type TagConversa,
  type Conversa, type MensagemConversa, type EstadoConversa,
} from "@/hooks/useConversas";
import {
  conversaAvulsa, reacoesDoCliente, resumoDaCitada, podeCitar, podeReagir, REACOES,
  conversasParadas, conversaNaoLida, contagemDaTelaVale, retomadaVencida, fixarRetomadas, rotuloDoDiaRetomar, hojeBr,
  avisoParadasPodeVoltar, buscaCasaNumero,
} from "@/lib/conversas";
import { prepararImagem, ehImagem } from "@/lib/imagemParaEnvio";

/**
 * Conversas do WhatsApp oficial.
 *
 * ⚠️ Esta tela não é conveniência: é o ÚNICO lugar onde essas mensagens
 * existem. Número da Cloud API não aparece na Caixa de Entrada do Meta Business
 * Suite — aquela tela só aceita número do aplicativo WhatsApp Business — e a
 * Cloud API não tem endpoint de histórico. Sem aqui, a resposta do cliente
 * existe só no celular dele.
 *
 * ── O relógio é a informação principal ─────────────────────────────────────
 *
 * Texto livre só passa enquanto a janela de 24 h estiver aberta, e ela abre
 * quando o CLIENTE escreve. Fechada, a Meta recusa com 131047 e nenhum dos seis
 * templates da esteira serve para responder dúvida. Por isso o tempo restante
 * aparece em cada linha da lista, anda sozinho (sem F5) e muda de cor conforme
 * aperta: uma pergunta que ninguém viu a tempo não tem segunda chance.
 */

const hora = (s: string) =>
  new Date(s).toLocaleString("pt-BR", {
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });

/** Só o relógio. O `hora()` traz dia/mês porque a LISTA da esquerda mostra uma
 *  linha por conversa e lá a data é a única pista; dentro da conversa o dia já
 *  vem no separador, e repeti-lo em cada balão é ruído. */
const soHora = (s: string) =>
  new Date(s).toLocaleString("pt-BR", {
    hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo",
  });

/** Dia e hora, para a busca e a galeria: ali NÃO há separador de dia, e o
 *  achado pode ser de qualquer época — só a hora não localiza nada.
 *  ⚠️ `timeZone` escrito, como em todo o resto do arquivo. */
const fmtDataHora = (s: string) =>
  new Date(s).toLocaleString("pt-BR", {
    day: "2-digit", month: "2-digit", year: "2-digit",
    hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo",
  });

/** O dia em Brasília, não em UTC — mesma armadilha do `ordered_at::date`:
 *  mensagem das 21h cairia no dia seguinte e o separador mentiria. */
const diaCurto = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
const diaEmSP = (s: string) =>
  new Date(s).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/**
 * Força a tela a se redesenhar de tempos em tempos.
 *
 * ⚠️ O relógio da janela ANDA SOZINHO, e depender do `refetchInterval` para
 * isso é frágil: rede lenta ou aba em segundo plano deixariam o contador
 * parado, e um contador parado é pior que nenhum — ele afirma um tempo que não
 * é mais verdade, e alguém decide não responder por causa dele.
 *
 * 30 s porque o menor passo exibido é o minuto: tique de 1 s redesenharia a
 * árvore inteira sessenta vezes para mudar nada na tela.
 */
function useRelogio(ms = 30_000) {
  const [, setTique] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTique((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

/** "Hoje" / "Ontem" / "Seg., 28/09" — e com o ano só quando ele é outro.
 *
 *  ⚠️ "Ontem" sai de subtrair 24 h do agora e comparar o dia resultante em SP —
 *  não de aritmética de calendário.
 *
 *  ⚠️ A primeira letra é posta em maiúscula AQUI, e não com `capitalize` no CSS
 *  do separador: aquela classe capitaliza CADA palavra, e era ela que escrevia
 *  "Segunda-Feira", que não é português. O `capitalize` saiu do
 *  `SeparadorDeDia` junto com esta mudança.
 *
 *  ⚠️ O ano só aparece quando NÃO é o ano corrente. A conversa carrega 30 dias,
 *  então ele é o mesmo em todos os separadores — e repetido é carimbo, não
 *  informação. Mesma razão por que o horário só sai na última do bloco. */
function rotuloDoDia(s: string): string {
  const dia = diaEmSP(s);
  const agora = Date.now();
  const hoje = diaEmSP(new Date(agora).toISOString());
  if (dia === hoje) return "Hoje";
  if (dia === diaEmSP(new Date(agora - 86_400_000).toISOString())) return "Ontem";
  // ⚠️ A comparação de ano é sobre o dia JÁ em Brasília (`dd/mm/aaaa`), nunca
  // `getFullYear()`: aquele é hora local do navegador, e às 21h de 31/12 ele
  // diria um ano que em SP ainda não começou — a armadilha de fuso do
  // `ordered_at::date`.
  const opcoes: Intl.DateTimeFormatOptions = {
    weekday: "short", day: "2-digit", month: "2-digit",
    timeZone: "America/Sao_Paulo",
  };
  if (dia.slice(-4) !== hoje.slice(-4)) opcoes.year = "numeric";
  const r = new Date(s).toLocaleDateString("pt-BR", opcoes);
  return r.charAt(0).toUpperCase() + r.slice(1);
}

const NOME_ETAPA: Record<string, string> = {
  confirmado: "Compra identificada", nf_emitida: "Nota fiscal emitida",
  etiqueta: "Aguardando coleta", em_transito: "A caminho",
  saiu_entrega: "Saiu para entrega", entregue: "Entregue",
  // ⚠️ As do COMERCIAL entraram quando cada uma passou a sair pela Meta. Sem
  // elas o balão dizia "automático · carrinho_1", em linguagem de banco — e o
  // filtro de etapa da coluna nem oferecia a opção, porque ele lê ESTAS chaves.
  recompra: "Hora de repor",
  // A régua de 7 dias (20261177).
  ...Object.fromEntries((["sache", "frasco"] as const).flatMap((f) =>
    [1, 2, 3, 4, 5, 6, 7].map((d) => [`recompra_${f}_d${d}`, `Recompra · ${f === "sache" ? "Sachês" : "Frascos"} · Dia ${d}`]))),
  carrinho_1: "Carrinho · 1º lembrete",
  carrinho_2: "Carrinho · 2º lembrete",
  carrinho_3: "Carrinho · última mensagem",
  // Disparo pontual à lista de pedidos atrasados (20261194).
  aviso_atraso: "Pedido atrasado · já enviado",
  // "Recebemos o seu pagamento", na hora em que o cliente paga (20261341).
  pagamento: "Pagamento confirmado",
  // "A transportadora registrou um problema" (20261345).
  problema_transporte: "Problema no transporte · aviso",
  problema_transporte_sac: "Problema no transporte · SAC",
};

/**
 * O `bling_id` desta conversa é um PEDIDO?
 *
 * ⚠️ No carrinho ele NÃO é: `carbo_msg_envios` guarda ali o id do CHECKOUT
 * (a chave é `(bling_id, etapa)` e as etapas `carrinho_*` são exclusivas, por
 * isso não colide — ver o CLAUDE.md). Tratado como pedido, toda conversa de
 * carrinho abriria com "Este pedido não está na Esteira", em âmbar, sobre um
 * número que nunca foi pedido — e o atendente iria procurar um pedido que não
 * existe. O que a pessoa deixou no carrinho já está no PRÓPRIO balão da
 * mensagem (produtos, valor e link), então esconder o card não tira nada.
 */
// ⚠️ No aviso de pagamento (20261341) também não: o id é da COMPRA (um hash),
// porque o pedido ainda nem existe no Bling.
const pedidoDaConversa = (c: { bling_id: number | null; sobre_a_etapa: string | null }) =>
  c.sobre_a_etapa?.startsWith("carrinho_") || c.sobre_a_etapa === "pagamento" ? null : c.bling_id;

/** Cor por nível, num lugar só: o badge, a barra e a lista têm de contar a
 *  mesma história — badge verde com barra vermelha é pior que nenhum dos dois. */
const TOM_JANELA: Record<NivelJanela, { texto: string; barra: string; borda: string; fundo: string }> = {
  folgada:   { texto: "text-emerald-500",      barra: "bg-emerald-500",          borda: "border-carbo-green/30", fundo: "bg-carbo-green/5" },
  apertando: { texto: "text-amber-500",        barra: "bg-amber-500",            borda: "border-amber-500/40",   fundo: "bg-amber-500/10" },
  urgente:   { texto: "text-red-500",          barra: "bg-red-500",              borda: "border-red-500/40",     fundo: "bg-red-500/10" },
  fechada:   { texto: "text-muted-foreground", barra: "bg-muted-foreground/40",  borda: "border-border",         fundo: "bg-muted/40" },
};

/** Inicial do avatar. A Cloud API não expõe foto de perfil, então a letra é o
 *  que dá rosto à conversa. Cai nos últimos dígitos do número quando não há
 *  nome — distingue duas conversas anônimas melhor que um "#" igual para todas. */
function inicialDe(cliente: string | null, wa_id: string): string {
  const base = (cliente ?? "").trim();
  return base ? base[0].toUpperCase() : wa_id.slice(-2);
}

/** Busca sem acento e sem caixa: quem digita "jose" tem de achar "José". */
const normalizar = (s: string) =>
  s.normalize("NFKC").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Número de WhatsApp se digita como se quer — com DDI, traço, parênteses.
 *  Comparar só os dígitos evita que "(84) 99999" não ache "5584999999999". */

/**
 * As abas da caixa de entrada.
 *
 * ⚠️ FIXAS e visíveis, não escondidas atrás de um menu. Filtro dentro de menu é
 * filtro que ninguém usa e — pior — que fica ligado sem a pessoa perceber, e aí
 * a conversa "sumiu do sistema".
 *
 * As três primeiras são as que abrem o turno de trabalho: o que ninguém
 * respondeu, o que é meu, e o que não é de ninguém. "Todas" significa TODAS,
 * inclusive resolvidas — a queixa clássica dessas ferramentas é a conversa que
 * some até da aba que promete mostrar tudo.
 */
type FiltroConversa = "pendentes" | "minhas" | "sem_dono" | "aberta" | "nao_lidas" | "todas";
// Na URL a aba vai com hífen (`sem-dono`), como as rotas.
const abaNaUrl = (f: FiltroConversa) => f.replace("_", "-");
/** Com busca de 2+ letras a lista procura em TODAS as abas (09/12/2026, dono
 *  do processo: "não acho alguns"): a busca ia ao banco no histórico inteiro e
 *  a aba escolhida escondia o que voltava. A mesma régua do `semBuscaServidor`. */
const BUSCA_MINIMA = 2;
const FILTROS: { id: FiltroConversa; rotulo: string }[] = [
  // "Abertas" desde 21/12/2026 (era "Não respondidas"): é o status ABERTO — o
  // nome antigo se lia como "tudo o que ninguém respondeu", e não é isso
  // (Aguardando e Em atendimento ficam fora). O id não muda (link e URL).
  { id: "pendentes", rotulo: "Abertas" },
  { id: "minhas", rotulo: "Minhas" },
  { id: "sem_dono", rotulo: "Sem responsável" },
  { id: "aberta", rotulo: "Janela aberta" },
  // Lida/não lida do TIME (`conversaNaoLida`, 20261256) — o negrito da lista.
  { id: "nao_lidas", rotulo: "Não lidas" },
  { id: "todas", rotulo: "Todas" },
];

/** Como cada status se mostra. Um lugar só — chip da linha, cabeçalho de grupo
 *  e painel da direita contam a mesma história. */
const STATUS: Record<StatusAtendimento, { rotulo: string; grupo: string; classe: string }> = {
  aberto:         { rotulo: "Aberto",         grupo: "Abertas — ninguém respondeu",
                    classe: "border-amber-500/40 bg-amber-500/10 text-amber-500" },
  em_atendimento: { rotulo: "Em atendimento", grupo: "Em atendimento",
                    classe: "border-sky-500/40 bg-sky-500/10 text-sky-400" },
  aguardando:     { rotulo: "Aguardando",     grupo: "Aguardando o cliente",
                    classe: "border-violet-500/40 bg-violet-500/10 text-violet-400" },
  resolvido:      { rotulo: "Resolvido",      grupo: "Resolvidas",
                    classe: "border-emerald-500/40 bg-emerald-500/10 text-emerald-500" },
};

/** ⚠️ A ordem é a da urgência. "Sem pendência" (status nulo) fica por último:
 *  é histórico, não trabalho. */
const ORDEM_STATUS: (StatusAtendimento | null)[] =
  ["aberto", "em_atendimento", "aguardando", "resolvido", null];


// ─── A linha do tempo da conversa ────────────────────────────────────────────

/** Duas mensagens do mesmo lado em menos disso viram um bloco só. Cinco minutos
 *  é o intervalo em que a pessoa ainda está escrevendo a MESMA ideia em três
 *  mensagens — repetir o horário nas três só polui. */
const JANELA_BLOCO_MS = 5 * 60 * 1000;

const mesmoBloco = (a?: MensagemConversa, b?: MensagemConversa) =>
  !!a && !!b &&
  a.direcao === b.direcao &&
  // ⚠️ Aviso da esteira nunca agrupa com mensagem digitada: são coisas de
  // naturezas diferentes saindo do mesmo lado, e juntá-las faria o template
  // parecer parte do que o atendimento escreveu.
  (a.tipo === "template") === (b.tipo === "template") &&
  diaEmSP(a.ocorrido_em) === diaEmSP(b.ocorrido_em) &&
  new Date(b.ocorrido_em).getTime() - new Date(a.ocorrido_em).getTime() <= JANELA_BLOCO_MS;

type LinhaDaConversa =
  | { kind: "dia"; chave: string; rotulo: string }
  | { kind: "msg"; m: MensagemConversa; primeira: boolean; ultima: boolean }
  | { kind: "nota"; n: Nota };

/**
 * Intercala separadores de dia e marca começo/fim de cada bloco.
 *
 * ⚠️ Puro e sem estado: é a MESMA lista que veio do `agruparConversas` (já
 * ordenada), reescrita para a tela. Nada aqui decide o que é mensagem nova,
 * some com linha ou muda ordem — quem ordena é o `lib/conversas.ts`, e ter duas
 * ordenações seria ter duas verdades sobre a mesma conversa.
 */
function montarLinhaDoTempo(msgs: MensagemConversa[], notas: Nota[] = []): LinhaDaConversa[] {
  const linhas: LinhaDaConversa[] = [];

  /* ⚠️ O recado entra NA HORA em que foi escrito, não no fim da lista. Ele
     quase sempre comenta a mensagem logo acima ("esse já teve dois estornos"),
     e jogado no rodapé perde a única coisa que o torna útil: o lugar. */
  let iNota = 0;
  const notasAte = (quando: string) => {
    while (iNota < notas.length && notas[iNota].criado_em <= quando) {
      linhas.push({ kind: "nota", n: notas[iNota] });
      iNota++;
    }
  };

  msgs.forEach((m, i) => {
    notasAte(m.ocorrido_em);
    const ant = msgs[i - 1];
    const prox = msgs[i + 1];
    if (!ant || diaEmSP(ant.ocorrido_em) !== diaEmSP(m.ocorrido_em)) {
      linhas.push({
        kind: "dia",
        chave: `dia-${diaEmSP(m.ocorrido_em)}-${m.wamid}`,
        rotulo: rotuloDoDia(m.ocorrido_em),
      });
    }
    linhas.push({
      kind: "msg", m,
      primeira: !mesmoBloco(ant, m),
      ultima: !mesmoBloco(m, prox),
    });
  });
  // Os recados escritos depois da última mensagem — o caso comum de quem anota
  // ao terminar o atendimento.
  while (iNota < notas.length) { linhas.push({ kind: "nota", n: notas[iNota] }); iNota++; }
  return linhas;
}

/** O ícone diz o que chegou antes de a pessoa ler o rótulo. `FileIcon` é o
 *  padrão porque tipo novo da Meta não pode virar quadrado vazio.
 *  ⚠️ Importado com apelido: `File` sem apelido sombreia o construtor do
 *  navegador, e a gravação de áudio precisa dele. */
const ICONE_MIDIA: Record<string, typeof Paperclip> = {
  image: ImageIcon, sticker: ImageIcon, video: Video,
  audio: Mic, voice: Mic, ptt: Mic,
  document: FileText, location: MapPin, contacts: User,
};

const NOME_MIDIA: Record<string, string> = {
  image: "Imagem", sticker: "Figurinha", video: "Vídeo",
  audio: "Áudio", voice: "Áudio", ptt: "Áudio",
  document: "Documento", location: "Localização", contacts: "Contato",
};

/**
 * O nome do arquivo que o próprio sistema gerou ao gravar.
 *
 * ⚠️ Ele foi parar no campo de texto da mensagem (é o que sobrou quando não há
 * legenda), e aparecia embaixo do player como se fosse algo que alguém
 * escreveu. `audio-1787495498124.ogg` não diz nada a ninguém.
 */
const ehNomeDeGravacao = (t: string) => /^audio-\d+\.(ogg|m4a|webm|mp4)$/i.test(t.trim());

/**
 * O recado interno.
 *
 * ⚠️ Ele NÃO pode parecer um balão. Balão é o que o cliente vê ou viu; recado é
 * o contrário disso, e a distinção não pode depender de ler o texto. Por isso
 * ele fica no meio, sem lado, com moldura tracejada âmbar e a frase "só o time
 * vê" ACIMA do texto — a mesma lógica do contorno tracejado do aviso
 * automático, que existe para ninguém confundir sistema com gente.
 *
 * ⚠️ O sigilo NUNCA foi a cor nem o ícone: é a tabela separada
 * (`carbo_wa_notas`), que nenhum caminho de envio lê. A tela só precisa dizer o
 * fato uma vez, bem — eram DOIS ícones (bloco de notas + olho cortado) e DOIS
 * rótulos ("recado interno" e "só o time vê") para um único fato, mais uma
 * terceira linha só para autor e hora.
 *
 * ⚠️ `soHora`, não `hora`: o dia já está no separador logo acima, e repeti-lo em
 * cada recado é o mesmo carimbo que o horário dos balões evita.
 */
function Recado({ n, apagar, destacar }: { n: Nota; apagar: () => void; destacar: () => void }) {
  const anexos = n.anexos ?? [];
  return (
    <div className="my-3 flex justify-center">
      <div data-recado-destaque={n.destaque ? "sim" : undefined}
           className={`group w-[92%] rounded-lg border px-3 py-2 sm:w-[80%] ${
             n.destaque
               ? "border-red-500/50 bg-red-500/10"
               : "border-dashed border-amber-500/40 bg-amber-500/5"}`}>
        <p className="flex items-center gap-1.5 text-[10px] leading-none text-amber-500/90">
          <StickyNote className="h-3 w-3 shrink-0" />
          <span className="shrink-0 font-medium">recado interno · só o time vê</span>
          <span className="ml-auto min-w-0 truncate text-muted-foreground/70">
            {n.autor_nome ?? "alguém do time"} · {soHora(n.criado_em)}
          </span>
          <button type="button" onClick={destacar}
                  className={`shrink-0 transition-opacity hover:text-red-500 ${
                    n.destaque ? "text-red-500" : "opacity-0 group-hover:opacity-100"}`}
                  aria-label={n.destaque ? "Tirar destaque" : "Destacar no topo"}>
            {n.destaque ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
          </button>
          <button type="button" onClick={apagar}
                  className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100
                             hover:text-red-500"
                  aria-label="Apagar recado">
            <Trash2 className="h-3 w-3" />
          </button>
        </p>
        {n.texto.trim() && (
          <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed">
            {n.texto}
          </p>
        )}
        {anexos.length > 0 && (
          <div className="mt-2 flex flex-wrap items-start gap-2">
            {anexos.map((a, i) => <AnexoDoRecado key={`${i}-${a.path}`} a={a} />)}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Um arquivo do recado. Imagem aparece em miniatura e abre em tela cheia; PDF
 * é um link. A URL é assinada (bucket privado) e pedida só para quem desenha.
 */
function AnexoDoRecado({ a }: { a: AnexoRecado }) {
  const url = useUrlDoRecado(a.path);
  const [amplo, setAmplo] = useState(false);
  const imagem = a.mime.startsWith("image/");

  if (url.isLoading) {
    return <div className="flex h-24 w-32 items-center justify-center rounded-md border bg-muted/40">
      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
    </div>;
  }
  if (url.isError || !url.data) {
    return (
      <button type="button" onClick={() => url.refetch()}
              className="flex items-center gap-1.5 rounded-md border border-red-500/30 px-2 py-1.5
                         text-[11px] text-red-500 hover:bg-red-500/5">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{a.nome} · tentar de novo</span>
      </button>
    );
  }
  if (!imagem) {
    return (
      <a href={url.data} target="_blank" rel="noreferrer"
         className="flex max-w-full items-center gap-2 rounded-md border bg-background/40 px-2 py-1.5
                    text-[11px] font-medium hover:bg-background/70">
        <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{a.nome}</span>
      </a>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setAmplo(true)} title="Abrir em tela cheia"
              className="overflow-hidden rounded-md border bg-background/40">
        <img src={url.data} alt={a.nome} loading="lazy"
             className="max-h-40 w-auto max-w-[240px] object-contain" />
      </button>
      {amplo && (
        <div role="dialog" aria-modal="true" aria-label={a.nome}
             onClick={() => setAmplo(false)}
             className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
          <button type="button" onClick={() => setAmplo(false)} title="Fechar"
                  className="absolute right-4 top-4 rounded-md bg-white/10 p-2 text-white hover:bg-white/20">
            <X className="h-5 w-5" />
          </button>
          <img src={url.data} alt={a.nome} onClick={(e) => e.stopPropagation()}
               className="max-h-full max-w-full rounded-md object-contain" />
        </div>
      )}
    </>
  );
}

/** mm:ss — e `--:--` enquanto a duração não veio, em vez de "NaN:NaN". */
function relogioDoAudio(s: number): string {
  if (!Number.isFinite(s) || s < 0) return "--:--";
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

/**
 * O reprodutor de áudio.
 *
 * ⚠️ O `<audio controls>` nativo não serve aqui, e não é questão de gosto: ele
 * tem largura mínima própria e o balão se ajusta ao conteúdo — num áudio sem
 * legenda o balão fica estreito, o controle nativo encolhe até virar aquele
 * retângulo com três pontinhos e a barra some. A pessoa via um player que não
 * dava para clicar.
 *
 * Este tem o tamanho que precisa ter: botão grande de tocar, barra que dá para
 * arrastar, e o tempo do lado — a gramática que quem usa WhatsApp já conhece.
 *
 * ⚠️ A duração pode chegar `Infinity` em arquivo gravado ao vivo (o cabeçalho
 * é escrito antes de o áudio terminar). Por isso ela é relida no
 * `durationchange` e no fim, e o relógio mostra `--:--` em vez de `NaN`
 * enquanto não sabe.
 */
/** Velocidades do áudio, na ordem do botão (como no WhatsApp). A escolhida
 *  vale para os próximos áudios e fica guardada neste navegador. */
const VELOCIDADES = [1, 1.5, 2] as const;
const CHAVE_VELOCIDADE = "carbo:conversas:velocidade-audio";
function velocidadeGuardada(): number {
  try {
    const v = Number(localStorage.getItem(CHAVE_VELOCIDADE));
    return (VELOCIDADES as readonly number[]).includes(v) ? v : 1;
  } catch { return 1; }
}
const rotuloVelocidade = (v: number) => `${String(v).replace(".", ",")}x`;

function Reprodutor({ url }: { url: string }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [tocando, setTocando] = useState(false);
  const [velocidade, setVelocidade] = useState(velocidadeGuardada);
  // A velocidade vai para o elemento sempre que muda — e de novo ao carregar,
  // porque trocar o `src` volta o navegador a 1x.
  useEffect(() => {
    const a = ref.current;
    if (a) { a.defaultPlaybackRate = velocidade; a.playbackRate = velocidade; }
  }, [velocidade]);
  const trocarVelocidade = () => {
    const i = VELOCIDADES.indexOf(velocidade as (typeof VELOCIDADES)[number]);
    const v = VELOCIDADES[(i + 1) % VELOCIDADES.length];
    setVelocidade(v);
    try { localStorage.setItem(CHAVE_VELOCIDADE, String(v)); } catch { /* sem armazenamento */ }
  };
  const [agora, setAgora] = useState(0);
  const [total, setTotal] = useState(NaN);
  // ⚠️ O navegador que não toca o formato não diz nada: o player ficava em
  // "0:00 / --:--" parecendo travado. Falhou, diz e oferece o arquivo.
  const [falhou, setFalhou] = useState(false);

  const duracao = (a: HTMLAudioElement) => {
    if (Number.isFinite(a.duration) && a.duration > 0) setTotal(a.duration);
  };

  return (
    <div className="mb-1.5 flex w-[16rem] items-center gap-2 rounded-md border
                    bg-background/40 px-2 py-1.5 sm:w-[18rem]">
      <button type="button" aria-label={tocando ? "Pausar" : "Tocar"}
              onClick={() => {
                const a = ref.current;
                if (!a) return;
                if (a.paused) { void a.play(); } else { a.pause(); }
              }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full
                         bg-carbo-green/20 text-carbo-green hover:bg-carbo-green/30">
        {tocando ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </button>

      <div className="min-w-0 flex-1">
        <input type="range" min={0} max={Number.isFinite(total) ? total : 0} step={0.05}
               value={agora}
               onChange={(e) => {
                 const a = ref.current;
                 if (a) { a.currentTime = Number(e.target.value); setAgora(a.currentTime); }
               }}
               className="h-1 w-full cursor-pointer accent-carbo-green"
               aria-label="Posição do áudio" />
        <p className="mt-0.5 text-[10px] leading-none text-muted-foreground">
          {falhou
            ? <a href={url} download className="text-amber-500 underline-offset-2 hover:underline">
                Este navegador não tocou o áudio · baixar
              </a>
            : <>{relogioDoAudio(agora)} / {relogioDoAudio(total)}</>}
        </p>
      </div>

      <button type="button" onClick={trocarVelocidade}
              aria-label={`Velocidade ${rotuloVelocidade(velocidade)}`}
              title="Velocidade"
              className={`h-6 min-w-[2.5rem] shrink-0 rounded-full px-1.5 text-[11px] font-semibold
                          tabular-nums transition-colors ${
                velocidade === 1
                  ? "bg-muted text-muted-foreground hover:text-foreground"
                  : "bg-carbo-green/20 text-carbo-green hover:bg-carbo-green/30"}`}>
        {rotuloVelocidade(velocidade)}
      </button>

      <audio ref={ref} src={url} preload="metadata"
             onError={() => setFalhou(true)}
             onPlay={() => setTocando(true)}
             onPause={() => setTocando(false)}
             onLoadedMetadata={(e) => {
               duracao(e.currentTarget);
               e.currentTarget.playbackRate = velocidade;
             }}
             onDurationChange={(e) => duracao(e.currentTarget)}
             onTimeUpdate={(e) => setAgora(e.currentTarget.currentTime)}
             onEnded={(e) => {
               duracao(e.currentTarget);
               setTocando(false);
               // Volta ao início: parar no fim faz o próximo clique parecer
               // que não funcionou.
               e.currentTarget.currentTime = 0;
               setAgora(0);
             }} />
    </div>
  );
}

/**
 * O anexo — e agora ele ABRE.
 *
 * ⚠️ Carrega no clique, não sozinho. O arquivo está na Meta e sai de lá em duas
 * chamadas com o nosso token (a ponte é a `whatsapp-midia-baixar`); uma conversa
 * com quinze áudios abriria trinta chamadas ao Graph toda vez que a Realtime
 * reabrisse a lista — e ela reabre o tempo todo.
 *
 * ⚠️ E a falha aparece com a FRASE. O 404 aqui é quase sempre a retenção de ~30
 * dias da Meta, e "não foi possível baixar" faria alguém procurar bug onde não
 * há: o arquivo simplesmente não existe mais lá.
 */
function Anexo({ mediaId, tipo, nome, Icone }: {
  mediaId: string; tipo: string; nome: string | null;
  Icone: typeof Paperclip;
}) {
  const rotulo = NOME_MIDIA[tipo] ?? tipo;
  const imagem = tipo === "image" || tipo === "sticker";
  const video  = tipo === "video";
  const som = tipo === "audio" || tipo === "voice" || tipo === "ptt";
  // Imagem e vídeo são a MESMA coisa para quem atende: conteúdo para OLHAR.
  const visual = imagem || video;
  const [amplo, setAmplo] = useState(false);

  // Esc fecha a tela cheia. ⚠️ Sem isto o overlay só sairia com o clique, e o
  // reflexo de quem usa o computador o dia inteiro é apertar Esc — ficar preso
  // numa foto em tela cheia parece a tela ter travado.
  useEffect(() => {
    if (!amplo) return;
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === "Escape") setAmplo(false); };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [amplo]);

  /**
   * ⚠️ IMAGEM carrega sozinha; áudio e documento esperam o clique.
   *
   * Não é inconsistência — é o que cada um É. Uma foto que exige clique para
   * aparecer não é uma foto: quem atende olha a conversa para VER o que o
   * cliente mandou (o rótulo do produto, o print do erro), e "toque para abrir"
   * esconde justamente o conteúdo. Áudio ninguém escuta de relance, e baixar
   * todos ao abrir a tela gastaria chamadas ao Graph por nada.
   *
   * O custo de carregar sozinha é pago uma vez: a busca é GET com cache de um
   * dia no navegador, então reabrir a conversa e dar F5 não rebaixam.
   */
  // ⚠️ (23/11/2026) Áudio também carrega sozinho: desde o cofre (`wa-midia`)
  // o arquivo sai do NOSSO storage, sem gastar chamada à Meta, e o cartão
  // "toque para ouvir" com clipe parecia arquivo para baixar. Documento
  // continua no clique (abrir = baixar).
  const [abrir, setAbrir] = useState(visual || som);
  const { data, isFetching, error, refetch } = useMidia(mediaId, abrir);

  // Enquanto a foto vem, um retângulo do tamanho dela evita o pulo do layout
  // que joga a conversa para cima no meio da leitura.
  if (visual && !data && isFetching) {
    return (
      <div className="mb-1.5 flex h-32 w-48 items-center justify-center rounded-md
                      border border-dashed bg-background/40">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (data) {
    if (visual) {
      return (
        <>
          <div className="group relative mb-1.5 w-fit">
            {video ? (
              /* ⚠️ Toca AQUI, não baixa. O vídeo caía no ramo de documento e
                 virava um link de download: quem atende precisava salvar no
                 computador e abrir noutro programa para ver o que o cliente
                 filmou — no meio de um atendimento sobre embalagem violada.
                 `controls` nativo já traz play, linha do tempo, volume e o
                 botão de tela cheia do próprio navegador. */
              <video
                src={data.url} controls playsInline preload="metadata"
                className="max-h-64 w-auto rounded-md border bg-black"
              />
            ) : (
              <img src={data.url} alt={rotulo}
                   className="max-h-64 w-auto rounded-md border object-contain" />
            )}
            {/* Expandir para a tela inteira. Fica discreto até o mouse chegar —
                a conversa é o conteúdo principal, o botão não. */}
            <button
              type="button" onClick={() => setAmplo(true)}
              title="Abrir em tela cheia"
              className="absolute right-1.5 top-1.5 rounded-md bg-black/55 p-1.5 text-white
                         opacity-0 transition-opacity hover:bg-black/75
                         focus-visible:opacity-100 group-hover:opacity-100"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {amplo && (
            /* Sem componente de Dialog: este overlay não é um formulário, e
               fechar no clique de fora / no Esc é tudo que ele precisa fazer. */
            <div
              role="dialog" aria-modal="true" aria-label={rotulo}
              onClick={() => setAmplo(false)}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
            >
              <button
                type="button" onClick={() => setAmplo(false)} title="Fechar"
                className="absolute right-4 top-4 rounded-md bg-white/10 p-2 text-white hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
              {/* ⚠️ `stopPropagation` na mídia: sem isso, mexer no volume ou
                  arrastar a linha do tempo do vídeo fecharia o overlay. */}
              {video ? (
                <video
                  src={data.url} controls autoPlay playsInline
                  onClick={(e) => e.stopPropagation()}
                  className="max-h-full max-w-full rounded-md"
                />
              ) : (
                <img
                  src={data.url} alt={rotulo}
                  onClick={(e) => e.stopPropagation()}
                  className="max-h-full max-w-full rounded-md object-contain"
                />
              )}
            </div>
          )}
        </>
      );
    }
    if (som) return <Reprodutor url={data.url} />;
    return (
      <a href={data.url} download={nome || `${rotulo}`} target="_blank" rel="noreferrer"
         className="mb-1.5 flex items-center gap-2 rounded-md border bg-background/40 px-2 py-1.5
                    text-[11px] font-medium hover:bg-background/70">
        <Download className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{nome || rotulo}</span>
      </a>
    );
  }

  return (
    <button type="button" onClick={() => (abrir ? void refetch() : setAbrir(true))} disabled={isFetching}
            className="mb-1.5 flex w-full items-center gap-2 rounded-md border border-dashed
                       bg-background/40 px-2 py-1.5 text-left hover:bg-background/70
                       disabled:opacity-60">
      <Icone className="h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <p className="flex items-center gap-1 text-[11px] font-medium leading-tight">
          {rotulo}
          <Paperclip className="h-2.5 w-2.5 text-muted-foreground" />
        </p>
        <p className={`truncate text-[10px] leading-tight ${
          error ? "text-amber-500" : "text-muted-foreground"}`}>
          {isFetching ? "carregando…"
            : error ? `${(error as Error).message} · toque para tentar de novo`
            : som ? "toque para ouvir" : "toque para abrir"}
        </p>
      </div>
    </button>
  );
}

/** Separador de dia, grudado no topo enquanto se rola aquele dia: numa conversa
 *  longa, quem chega no meio precisa saber "de quando é isto?" sem subir.
 *
 *  ⚠️ SEM `capitalize`. Aquela classe maiusculiza CADA palavra e produzia
 *  "Segunda-Feira"; quem decide a maiúscula é o `rotuloDoDia`, que põe só a
 *  primeira letra. */
function SeparadorDeDia({ rotulo }: { rotulo: string }) {
  return (
    <div className="sticky top-0 z-10 flex justify-center py-1.5">
      {/* ⚠️ Fundo SÓLIDO e sombra (23/11/2026): grudado no topo ele passa por
          cima das mensagens, e o fundo translúcido misturava a data com o texto
          de baixo ("Ficou com dúv[Sex., 20/11] produto?"). */}
      <span className="rounded-full border bg-muted px-2.5 py-0.5 text-[10px]
                       font-medium text-muted-foreground shadow-sm">
        {rotulo}
      </span>
    </div>
  );
}

/**
 * Procurar dentro da conversa.
 *
 * ⚠️ A busca é do SERVIDOR, não do que está na tela — e o rodapé diz isso com
 * todas as letras. A tela carrega 30 dias; quem procura um comprovante de
 * junho e recebe "nada" concluiria que ele não existe.
 */
function BuscaNaConversa({ waId, numeroId, aoFechar, aoAbrir }: {
  waId: string;
  numeroId: string | null;
  aoFechar: () => void;
  aoAbrir: (a: AchadoNaConversa) => void;
}) {
  const [termo, setTermo] = useState("");
  const { data: achados = [], isFetching } = useBuscaNaConversa(waId, termo, numeroId);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => { campo.current?.focus(); }, []);
  const curto = termo.trim().length < 2;

  return (
    <div className="shrink-0 border-b bg-muted/30 px-3 py-2">
      <div className="flex items-center gap-2">
        <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <input
          ref={campo} value={termo} onChange={(e) => setTermo(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") aoFechar(); }}
          placeholder="Procurar nesta conversa…"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        {isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        <button type="button" onClick={aoFechar} aria-label="Fechar a busca"
                className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* ⚠️ O mínimo de dois caracteres é DITO. Campo que não reage sem dizer
          por quê parece quebrado — e com um caractere o `ilike` varreria a
          conversa inteira para devolver quase tudo. */}
      {curto ? (
        termo.length > 0 && (
          <p className="mt-1.5 text-[11px] text-muted-foreground">Digite ao menos 2 letras.</p>
        )
      ) : !isFetching && (
        <div className="mt-2 max-h-52 overflow-y-auto rounded-lg border bg-background">
          {achados.length === 0 ? (
            <p className="px-3 py-3 text-center text-[11px] text-muted-foreground">
              Nada com esse termo.
            </p>
          ) : (
            <>
              {achados.map((a) => (
                <button key={a.wamid} type="button" onClick={() => aoAbrir(a)}
                        className="flex w-full items-start gap-2 border-b px-3 py-2 text-left
                                   last:border-b-0 hover:bg-muted/50">
                  <span className="shrink-0 pt-px text-[10px] uppercase tracking-wide text-muted-foreground">
                    {a.direcao === "saida" ? "nós" : "cliente"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs">{destacar(a.texto, termo)}</span>
                    <span className="mt-0.5 block text-[10px] text-muted-foreground">
                      {fmtDataHora(a.ocorrido_em)}
                    </span>
                  </span>
                </button>
              ))}
              {/* ⚠️ O teto é DITO quando é atingido. Lista cortada em silêncio é
                  a doença do teto de 1.000 do PostgREST: a resposta parece
                  completa e não é. */}
              {achados.length >= 50 && (
                <p className="px-3 py-2 text-center text-[10px] text-muted-foreground">
                  Mostrando as 50 mais recentes. Refine o termo.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** O termo em negrito dentro do trecho: sem isto, numa mensagem longa a pessoa
 *  ainda tem de procurar o que procurou. */
function destacar(texto: string | null, termo: string) {
  const t = termo.trim();
  const txt = texto ?? "";
  if (!t) return txt;
  const i = txt.toLowerCase().indexOf(t.toLowerCase());
  if (i < 0) return txt;
  return (
    <>
      {txt.slice(0, i)}
      <mark className="bg-carbo-green/30 text-foreground">{txt.slice(i, i + t.length)}</mark>
      {txt.slice(i + t.length)}
    </>
  );
}

/**
 * Os arquivos da conversa, num lugar só.
 *
 * ⚠️ É uma LISTA, não uma grade de miniaturas, e isso é decisão. A mídia aqui
 * não é baixada — o webhook guarda só o `midia_id` e o link da Meta expira, e
 * cada arquivo passa pela `whatsapp-midia-baixar` com o nosso token. Uma grade
 * baixaria vinte arquivos no clique de abrir; quem abre a galeria quer UM.
 * Clicar abre pelo mesmo caminho do balão.
 */
function GaleriaDaConversa({ waId, numeroId, aoFechar }: {
  waId: string; numeroId: string | null; aoFechar: () => void;
}) {
  const { data: itens = [], isFetching } = useGaleriaDaConversa(waId, true, numeroId);
  const [aberto, setAberto] = useState<ItemDaGaleria | null>(null);

  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (e.key === "Escape") { if (aberto) setAberto(null); else aoFechar(); } };
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [aoFechar, aberto]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
         onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl border bg-background shadow-lg">
        <div className="flex shrink-0 items-center justify-between border-b px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Arquivos da conversa</p>
            <p className="text-[11px] text-muted-foreground">
              {isFetching ? "Buscando…"
                : `${itens.length} ${itens.length === 1 ? "arquivo" : "arquivos"}, do mais novo para o mais antigo`}
            </p>
          </div>
          <button type="button" onClick={aoFechar} aria-label="Fechar a galeria"
                  className="rounded p-1 text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {isFetching ? (
            <div className="grid place-items-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : itens.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">
              Nenhuma foto, áudio ou arquivo nesta conversa ainda.
            </p>
          ) : (
            <div className="space-y-1">
              {itens.map((i) => {
                const Icone = ICONE_MIDIA[i.tipo] ?? FileIcon;
                return (
                  <button key={i.wamid} type="button" onClick={() => setAberto(i)}
                          className="flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left
                                     transition-colors hover:bg-muted/50">
                    <Icone className="h-4 w-4 shrink-0 text-carbo-green" />
                    <span className="min-w-0 flex-1 truncate text-xs">
                      {i.texto || (NOME_MIDIA[i.tipo] ?? i.tipo)}
                    </span>
                    <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">
                      {i.direcao === "saida" ? "nós" : "cliente"}
                    </span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {fmtDataHora(i.ocorrido_em)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* O item escolhido abre pelo MESMO componente do balão — um caminho só
            para baixar mídia, em vez de dois que divergem. */}
        {aberto && (
          <div className="shrink-0 border-t p-3">
            <Anexo mediaId={aberto.midia_id} tipo={aberto.tipo}
                   nome={aberto.texto ?? null} Icone={ICONE_MIDIA[aberto.tipo] ?? FileIcon} />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Um balão da conversa.
 *
 * Três naturezas, e a tela precisa distingui-las:
 *   template  aviso automático da esteira — saiu por sistema, não por gente
 *   saida     o que o atendimento digitou
 *   entrada   o cliente
 *
 * ⚠️ Mídia NÃO é baixada — o webhook guarda só o `midia_id`, e o link da Meta
 * expira. Por isso o anexo é desenhado como anexo INDISPONÍVEL: a tela precisa
 * dizer que chegou um áudio E que ele não está aqui. Fingir que não chegou nada
 * é o único erro caro; parecer feio, não.
 */
/** O que o balão precisa saber da CONVERSA para citar e reagir (26/11/2026). */
interface ContextoDoBalao {
  /** A mensagem que esta cita, se está carregada na tela. */
  citada?: MensagemConversa | null;
  /** Numa reação do cliente: a mensagem reagida, se está na tela. */
  alvoDaReacao?: MensagemConversa | null;
  /** A reação ATUAL do cliente nesta mensagem. */
  reacaoCliente?: string | null;
  nomeCliente?: string | null;
  irPara?: (wamid: string) => void;
  /** Ausentes = janela fechada: não há como citar nem reagir. */
  aoResponder?: (m: MensagemConversa) => void;
  aoReagir?: (m: MensagemConversa, emoji: string) => void;
}

function Balao({ m, primeira, ultima, mostrarComoReenviar, ctx }: {
  m: MensagemConversa; primeira: boolean; ultima: boolean;
  ctx?: ContextoDoBalao;
  /** ⚠️ Só na mensagem não entregue MAIS RECENTE da conversa. Não dá para usar
   *  `ultima`: ela marca fim de BLOCO, e as sete do mesmo cliente caíram em
   *  dias diferentes — o texto de ação voltaria a aparecer em todas, que é
   *  exatamente o que esta mudança corrige. */
  mostrarComoReenviar?: boolean;
}) {
  const automatica = m.tipo === "template";
  const nossa = m.direcao === "saida";
  const anexo = !!m.midia_id;
  const desconhecida = !m.texto && !anexo && !automatica;
  const IconeAnexo = ICONE_MIDIA[m.tipo] ?? FileIcon;
  // ⚠️ `unsupported` NÃO é "um formato que a tela não conhece" — é a META
  // dizendo que ELA não processou a mensagem. O payload vem com
  // `errors[].code = 131051` e `unsupported: { type: "unknown" }`, e SEM
  // conteúdo nenhum (medido em 30/09/2026: 7 mensagens, texto e mídia nulos
  // nas sete). Não há o que mostrar e não vai haver.
  const naoEntregue = m.tipo === "unsupported";
  // ⚠️ `reaction` chega COM texto (o emoji), então ela caía no ramo de texto e
  // aparecia como se o cliente tivesse ENVIADO a mensagem "👍". Não enviou —
  // reagiu a uma mensagem nossa. Medido: 28 reações de 21 clientes, contra 7
  // `unsupported` de 1. O defeito de maior alcance era este, e ninguém o via
  // porque ele não parece defeito: parece uma resposta curta.
  // ⚠️ Reação TIRADA chega como `reaction` sem emoji — ela é reação também, e
  // não "formato que a tela não conhece".
  const reacao = m.tipo === "reaction";

  // ── Citar e reagir (26/11/2026) ─────────────────────────────────────────
  // ⚠️ As duas vão AO CLIENTE (Cloud API): a citação aparece em cima da nossa
  // resposta no celular dele, e a reação, no balão dele. Por isso só existem
  // com a janela aberta — o `ctx` não traz as ações quando ela fechou.
  const [escolhendo, setEscolhendo] = useState(false);
  const podeResp = !!ctx?.aoResponder && podeCitar(m);
  const podeReag = !!ctx?.aoReagir && podeReagir(m);
  const barraDeAcoes = (podeResp || podeReag) ? (
    // ⚠️ FLUTUA ao lado do balão (absolute), nunca ocupa largura: dentro da
    // linha ele roubava ~50 px do balão, o texto quebrava antes e o player de
    // áudio vazava pela borda.
    <div className={`absolute top-1/2 z-10 flex -translate-y-1/2 items-center gap-0.5 transition-opacity ${
      nossa ? "right-full mr-1" : "left-full ml-1"} ${
      escolhendo ? "opacity-100"
        : "opacity-0 focus-within:opacity-100 group-hover/balao:opacity-100 [@media(hover:none)]:opacity-100"}`}>
      {podeReag && (
        <button type="button" title="Reagir" aria-label="Reagir à mensagem"
                onClick={() => setEscolhendo((o) => !o)}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
          <SmilePlus className="h-3.5 w-3.5" />
        </button>
      )}
      {podeResp && (
        <button type="button" title="Responder citando" aria-label="Responder citando esta mensagem"
                onClick={() => ctx!.aoResponder!(m)}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
          <Reply className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  ) : null;
  // ⚠️ O seletor ancora no BALÃO (a linha inteira), não nos botões: ancorado
  // nos botões, à direita de um balão longo, ele saía para fora da conversa e
  // o último emoji era cortado.
  const seletorDeReacao = escolhendo && podeReag ? (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setEscolhendo(false)} />
          <div className={`absolute bottom-full z-30 mb-1 flex gap-0.5 rounded-full border bg-popover px-1.5 py-1
                           shadow-lg ${nossa ? "right-0" : "left-0"}`}>
            {REACOES.map((e) => (
              <button key={e} type="button"
                      title={e === m.nossa_reacao ? "Tirar a reação" : undefined}
                      onClick={() => { ctx!.aoReagir!(m, e === m.nossa_reacao ? "" : e); setEscolhendo(false); }}
                      className={`rounded-full px-1 text-lg leading-none transition-transform hover:scale-125 ${
                        e === m.nossa_reacao ? "bg-carbo-green/20" : ""}`}>
                {e}
              </button>
            ))}
          </div>
        </>
  ) : null;

  // As reações FICAM no balão reagido, como no WhatsApp: a do cliente e a nossa.
  const reacaoCliente = ctx?.reacaoCliente ?? null;
  const chipsDeReacao = (reacaoCliente || m.nossa_reacao) ? (
    <div className={`mt-0.5 flex gap-1 ${nossa ? "justify-end pr-1" : "justify-start pl-1"}`}>
      {reacaoCliente && (
        <span title={`${ctx?.nomeCliente?.trim() || "Cliente"} reagiu`}
              className="rounded-full border bg-background px-1.5 py-0.5 text-xs leading-none shadow-sm">
          {reacaoCliente}
        </span>
      )}
      {m.nossa_reacao && (
        <button type="button" disabled={!podeReag}
                title={`Reagimos${m.nossa_reacao_por ? ` · ${m.nossa_reacao_por}` : ""}${podeReag ? " — clique para tirar" : ""}`}
                onClick={() => ctx?.aoReagir?.(m, "")}
                className="rounded-full border border-carbo-green/50 bg-carbo-green/10 px-1.5 py-0.5 text-xs
                           leading-none shadow-sm enabled:hover:bg-carbo-green/20">
          {m.nossa_reacao}
        </button>
      )}
    </div>
  ) : null;

  // A citação no topo do balão: quem falou e o começo do que disse. Clicar leva
  // até a mensagem citada.
  const citacao = m.responde_a ? (() => {
    const r = ctx?.citada ? resumoDaCitada(ctx.citada, ctx.nomeCliente) : null;
    return (
      <button type="button" onClick={() => ctx?.irPara?.(m.responde_a!)}
              className={`mb-1.5 block w-full min-w-0 rounded-md border-l-2 px-2 py-1 text-left text-[11px]
                          leading-snug hover:opacity-80 ${nossa
                            ? "border-carbo-green/70 bg-carbo-green/10"
                            : "border-carbo-green bg-background/60"}`}>
        {r ? (
          <>
            <span className="flex items-center gap-1 truncate font-medium text-carbo-green">
              <CornerUpLeft className="h-3 w-3 shrink-0" />{r.autor}
            </span>
            <span className="block truncate text-muted-foreground">{r.trecho}</span>
          </>
        ) : (
          <span className="flex items-center gap-1 italic text-muted-foreground">
            <CornerUpLeft className="h-3 w-3 shrink-0" />respondendo a uma mensagem anterior
          </span>
        )}
      </button>
    );
  })() : null;

  // ⚠️ O aviso mostra a MENSAGEM que o cliente recebeu, não o nome do template.
  // Ela é reconstruída no banco a partir do corpo aprovado + os parâmetros que
  // foram enviados — a mesma substituição que a Meta faz, não uma segunda
  // redação. Quem atende precisa conferir QUAL código de rastreio foi mandado;
  // saber apenas que "houve um aviso" faz perguntar ao cliente uma informação
  // que nós mesmos mandamos.
  //
  // O contorno tracejado e a palavra "automático" CONTINUAM: a pessoa tem de
  // distinguir o que saiu por sistema do que alguém digitou, e essa distinção
  // não é estética — aviso automático NÃO conta como atendimento
  // (`statusEfetivo`, em `lib/conversas.ts`, olha `tipo === "template"`).
  if (automatica) {
    // ⚠️ O código de rastreio vinha DUAS VEZES: no corpo (o template o manda
    // como parâmetro do texto) e no rodapé do botão, em monoespaçado, logo
    // abaixo. O mesmo dado a três centímetros de distância, e o do rodapé
    // chamando mais atenção que a própria mensagem.
    //
    // ⚠️ E a regra NÃO pode ser "esconder o do rodapé": há template com botão
    // cujo corpo não cita o código, e ali o rodapé é a ÚNICA fonte. Quem decide
    // é a comparação com o texto de verdade, mensagem por mensagem — ausência
    // disfarçada de resposta é a doença conhecida deste repo.
    const codigoJaNoTexto = !!m.botao_rastreio && !!m.texto
      && m.texto.includes(m.botao_rastreio);
    // O nome da ETAPA diz QUAL aviso é, em menos espaço do que "aviso
    // automático da esteira" gastava sem informar nada. Cru quando é etapa que
    // o mapa não conhece (recompra, carrinho), e nulo quando o envio não
    // guardou etapa — e aí o rótulo volta a ser "aviso automático".
    const etapa = m.sobre_a_etapa
      ? (NOME_ETAPA[m.sobre_a_etapa] ?? m.sobre_a_etapa)
      : null;
    return (
      <div className={`group/balao flex justify-end ${primeira ? "mt-3 first:mt-0" : "mt-0.5"}`}>
        <div className="relative flex max-w-[85%] flex-col items-end sm:max-w-[70%]">
        {seletorDeReacao}
        <div className="max-w-full rounded-lg border border-dashed bg-muted/30 px-3 py-2">
          {/* ⚠️ O rótulo fica ACIMA do texto: ele responde "isto foi gente ou
              sistema?", e essa pergunta se responde ANTES de ler a mensagem. A
              hora vem na mesma linha porque ela sobrava vazia à direita — e
              assim o balão perde uma linha inteira sem perder nada. */}
          <p className="flex items-center gap-1.5 text-[10px] font-medium leading-none text-muted-foreground">
            <Megaphone className="h-3 w-3 shrink-0" />
            <span className="min-w-0 truncate">
              {etapa ? `automático · ${etapa}` : "aviso automático"}
            </span>
            <span className="ml-auto shrink-0 font-normal text-muted-foreground/70">
              {soHora(m.ocorrido_em)}
            </span>
          </p>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed">
            {m.texto}
          </p>
          {/* O botão não faz parte do corpo, mas faz parte do que o cliente
              recebeu — por isso ele continua dito. O CÓDIGO só aparece aqui
              quando o corpo não o tem. */}
          {m.botao_rastreio && (
            <p className="mt-1.5 flex items-center gap-1 rounded-md border bg-background/40 px-2 py-1
                          text-[10px] text-muted-foreground">
              <ArrowUpRight className="h-3 w-3 shrink-0" />
              <span className="shrink-0">
                botão <strong className="font-medium text-foreground">Acompanhar pedido</strong>
              </span>
              {!codigoJaNoTexto && (
                <span className="min-w-0 truncate font-mono">{m.botao_rastreio}</span>
              )}
            </p>
          )}
        </div>
        {chipsDeReacao}
        {barraDeAcoes}
        </div>
      </div>
    );
  }

  // ── Não entregue pelo WhatsApp ────────────────────────────────────────────
  //
  // ⚠️ DESESCALADO em 30/09/2026, no mesmo dia. A primeira versão era um balão
  // amarelo do tamanho de uma mensagem, com o texto de ação repetido em TODAS
  // as linhas. O dono do processo abriu a tela e leu aquilo como *"segue com
  // erro aqui"* — e estava certo na leitura, ainda que o sistema estivesse
  // certo no conteúdo: quatro tarjas grandes repetindo o mesmo aviso gritam
  // mais que uma mensagem de verdade, e aviso que parece erro faz abrir
  // ticket contra um sistema que está funcionando. É a mesma lição da tarja
  // de status: vermelho sem motivo ensina o time a ignorar o vermelho.
  //
  // O FATO continua dito em toda linha (a mensagem existiu e não chegou), mas
  // pequeno. A AÇÃO — pedir o reenvio — aparece UMA vez, na última do bloco:
  // repetir "peça para reenviar" quatro vezes não faz ninguém pedir quatro
  // vezes, faz parar de ler.
  if (naoEntregue) {
    return (
      <div className={`flex ${nossa ? "justify-end" : "justify-start"} ${primeira ? "mt-3 first:mt-0" : "mt-0.5"}`}>
        <div className="max-w-[85%] sm:max-w-[70%]">
          <div className="flex items-center gap-1.5 rounded-full border border-dashed bg-muted/20 px-2.5 py-1">
            <AlertTriangle className="h-3 w-3 shrink-0 text-muted-foreground" />
            <span className="text-[11px] text-muted-foreground">
              mensagem não entregue pelo WhatsApp · {soHora(m.ocorrido_em)}
            </span>
          </div>
          {mostrarComoReenviar && (
            <p className="mt-1 pl-2.5 text-[10px] leading-snug text-muted-foreground/80">
              Formato não entregue pela API. Peça para reenviar como texto, foto ou áudio.
            </p>
          )}
        </div>
      </div>
    );
  }

  // ── Reação ────────────────────────────────────────────────────────────────
  // Desenhada pequena e sem balão: ela não é uma fala, é um gesto sobre uma
  // fala anterior. Com o balão normal, um 👍 ocupava o mesmo espaço e o mesmo
  // peso de uma pergunta — e quem atende lia como resposta.
  //
  // ⚠️ O emoji fica GRANDE e o "reagiu" pequeno, nessa ordem: o que importa é
  // QUAL foi a reação. Escrever `reagiu com "👍"` entre aspas faria parecer
  // texto digitado, que é justamente a confusão que isto corrige.
  // ⚠️ (26/11/2026) A reação também aparece NO balão reagido (`chipsDeReacao`);
  // esta pílula fica no instante em que ela aconteceu, dizendo A QUAL mensagem —
  // reação a algo de três dias atrás não pode passar sem ninguém ver.
  if (reacao) {
    const alvo = ctx?.alvoDaReacao ? resumoDaCitada(ctx.alvoDaReacao, ctx.nomeCliente) : null;
    return (
      <div className={`flex ${nossa ? "justify-end" : "justify-start"} ${primeira ? "mt-3 first:mt-0" : "mt-0.5"}`}>
        <div className="flex min-w-0 max-w-[85%] items-center gap-1.5 rounded-full border bg-muted/30 px-2.5 py-1 sm:max-w-[70%]">
          {m.texto && <span className="text-base leading-none">{m.texto}</span>}
          <span className="shrink-0 text-[10px] text-muted-foreground">
            {m.texto ? (nossa ? "reagimos" : "reagiu") : "tirou a reação"}
            {m.reage_a ? " a" : ""}
          </span>
          {m.reage_a && (
            <button type="button" onClick={() => ctx?.irPara?.(m.reage_a!)}
                    className="min-w-0 truncate text-[10px] italic text-muted-foreground underline-offset-2
                               hover:text-foreground hover:underline">
              {alvo ? `“${alvo.trecho}”` : "uma mensagem anterior"}
            </button>
          )}
          <span className="shrink-0 text-[10px] text-muted-foreground">· {soHora(m.ocorrido_em)}</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`group/balao flex ${nossa ? "justify-end" : "justify-start"} ${
      /* Bloco novo respira; mensagem colada na anterior quase encosta — é isso
         que faz três mensagens seguidas lerem como uma fala só. */
      primeira ? "mt-3 first:mt-0" : "mt-0.5"}`}>
      <div className={`relative flex max-w-[85%] flex-col sm:max-w-[70%] ${nossa ? "items-end" : "items-start"}`}>
      {seletorDeReacao}
      <div className={`max-w-full rounded-lg px-3 py-2 ${
        nossa
          ? `bg-carbo-green/10 ${ultima ? "rounded-br-sm" : ""}`
          : `border bg-muted/40 ${ultima ? "rounded-bl-sm" : ""}`}`}>

        {citacao}

        {anexo && (
          <Anexo mediaId={m.midia_id!} tipo={m.tipo}
                 nome={m.texto ?? null} Icone={IconeAnexo} />
        )}
        {anexo && <TranscricaoDoAudio m={m} />}

        {m.texto && !ehNomeDeGravacao(m.texto) ? (
          <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed">
            {m.texto}
          </p>
        ) : anexo ? (
          /* ⚠️ Nada aqui. Antes vinha "sem legenda" em itálico — informação que
             não é informação: áudio quase nunca tem legenda, e a linha aparecia
             em todo balão de voz repetindo o óbvio. O player já diz o que é. */
          null
        ) : (
          /* ⚠️ SÃO DUAS PERGUNTAS DIFERENTES e antes as duas caíam na mesma
             frase amarela, que afirmava duas coisas que a tela não sabia:
             "a tela ainda não sabe mostrar este formato" (sugere defeito
             nosso, corrigível) e "O conteúdo está gravado" (o PAYLOAD está;
             o conteúdo não existe).

             Quem lê isso não pede o reenvio — e o reenvio é a única coisa que
             recupera a mensagem. Ausência disfarçada de resposta, de novo. */
          /* ⚠️ Aqui só chega FORMATO QUE A TELA NÃO CONHECE — `unsupported`
             sai antes, no seu próprio ramo. São perguntas diferentes e antes
             caíam na mesma frase amarela, que afirmava duas coisas que a tela
             não sabia: "a tela ainda não sabe mostrar" (sugeria defeito nosso,
             corrigível) e "O conteúdo está gravado" (o PAYLOAD está; o
             conteúdo, não). Aqui as duas são verdade — é formato novo da Meta,
             e o payload cru realmente tem o que mostrar. */
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-500">
            <HelpCircle className="mt-px h-3 w-3 shrink-0" />
            <span>
              Mensagem do tipo <strong>“{m.tipo}”</strong> — a tela ainda não sabe
              mostrar este formato. O conteúdo está gravado.
            </span>
          </p>
        )}

        {/* ⚠️ O fracasso do envio aparece SEMPRE, e não só na última do bloco.
            Aceitar não é entregar: a Meta devolve `wamid`, o balão nasce igual
            ao que deu certo, e o `failed` chega depois pelo webhook. Sem esta
            linha quem atendeu vai embora achando que respondeu. */}
        {nossa && m.status === "falhou" && (
          <p className="mt-1 flex items-start gap-1 text-[10px] leading-tight text-red-500">
            <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
            <span>
              não chegou ao cliente
              {m.erro_codigo ? ` (erro ${m.erro_codigo})` : ""}
              {m.erro_detalhe ? ` — ${m.erro_detalhe}` : ""}
            </span>
          </p>
        )}

        {/* O horário só na ÚLTIMA do bloco: repetido em cada balão ele vira
            carimbo e some da vista justamente quando importa. */}
        {ultima && (
          <p className={`mt-1 text-[10px] leading-none text-muted-foreground/70 ${
            nossa ? "text-right" : ""}`}>
            {/* ⚠️ QUEM ENVIOU, e só na saída de gente. O cliente NÃO vê isto —
                é coluna interna, nenhum caminho de envio a lê. Fica junto do
                horário porque é a mesma pergunta ("quando e por quem"), e na
                ÚLTIMA do bloco pelo mesmo motivo do horário: repetido em cada
                balão vira carimbo e some da vista.
                Aviso automático da esteira não tem autor e não ganha rótulo —
                escrever "sistema" ali seria dizer o óbvio em toda linha. */}
            {nossa && m.enviado_por_nome && (
              <span className="mr-1">{m.enviado_por_nome} ·</span>
            )}
            {soHora(m.ocorrido_em)}
            {/* Um tique para enviado, dois para entregue/lido — a mesma
                gramática do WhatsApp, para não haver um segundo idioma. */}
            {nossa && m.status === "enviado" && <Check className="ml-1 inline h-3 w-3" />}
            {nossa && (m.status === "entregue" || m.status === "lido") && (
              <CheckCheck className={`ml-1 inline h-3 w-3 ${
                m.status === "lido" ? "text-sky-400" : ""}`} />
            )}
          </p>
        )}
        {desconhecida && <span className="sr-only">{hora(m.ocorrido_em)}</span>}
      </div>
      {chipsDeReacao}
      {barraDeAcoes}
      </div>
    </div>
  );
}

/** `datetime-local` fala em hora LOCAL sem fuso, e o banco em ISO com fuso.
 *  ⚠️ Converter na mão com `toISOString()` daria 3 h de diferença: o navegador
 *  está em Brasília e o ISO sai em UTC. `Date` interpreta a string sem fuso
 *  como local, então construir e serializar resolve — mas só se a string vier
 *  no formato exato do input. */
const paraIso = (local: string) => new Date(local).toISOString();

/** O contrário, para preencher o input com um horário calculado. */
function paraInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
       + `T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Gravação de áudio no navegador.
 *
 * ⚠️ O formato é uma aposta que o navegador faz por nós. A Meta aceita
 * `audio/ogg` SÓ com codec opus; o Firefox grava ogg/opus e o Chrome grava
 * `audio/webm;codecs=opus` — mesmo codec, contêiner que ela não aceita.
 *
 * Por isso a preferência é explícita: ogg primeiro, webm em seguida — o webm é
 * reempacotado como ogg no servidor (`webmParaOgg.ts`), mesmo codec, sem perda.
 *
 * ⚠️ O `audio/mp4` ficou por ÚLTIMO, e por medição: o mp4 do MediaRecorder é
 * fragmentado e a Meta o recusa com 131053 — "uploaded with mimetype as
 * audio/mp4, however on processing it is of type application/octet-stream".
 * Ele estava antes do webm nesta lista e era exatamente por isso que o áudio
 * saía da tela e nunca chegava ao cliente. E não há remux que o salve: ali o
 * codec é AAC, não Opus.
 */
const FORMATOS_AUDIO = [
  "audio/ogg;codecs=opus",
  "audio/ogg",
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
];

function formatoDeAudio(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  return FORMATOS_AUDIO.find((f) => MediaRecorder.isTypeSupported(f)) ?? null;
}

/**
 * O painel que a barra `/` abre, logo acima do campo de resposta.
 *
 * ⚠️ Ele ABRE, mas quem manda nas setas e no Enter é o campo de texto — o foco
 * nunca sai de lá. Painel que rouba o foco obrigaria a pessoa a voltar ao campo
 * com o mouse depois de escolher, que é o contrário de um atalho de teclado.
 */
function PainelDaBarra({ itens, indice, aoEscolher }: {
  itens: RespostaRapida[]; indice: number; aoEscolher: (r: RespostaRapida) => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);

  // A destacada tem de ficar VISÍVEL ao descer com a seta: passando de umas
  // seis respostas o painel rola, e sem isto a seleção desce para fora da caixa
  // e a pessoa tecla no escuro.
  useEffect(() => {
    caixa.current?.querySelector<HTMLElement>(`[data-i="${indice}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [indice]);

  if (itens.length === 0) {
    return (
      <div className="mb-1.5 rounded-lg border border-dashed border-border/60 bg-muted/30
                      px-3 py-2 text-[11px] text-muted-foreground">
        {/* ⚠️ Diz ONDE se cria. "Nenhuma resposta" sozinho deixa a pessoa
            achando que o recurso está quebrado. */}
        Nenhuma resposta com esse atalho. Crie em
        <MessageSquarePlus className="mx-1 inline h-3 w-3" />.
      </div>
    );
  }

  return (
    <div ref={caixa} className="mb-1.5 max-h-56 overflow-y-auto rounded-lg border bg-background shadow-lg">
      {itens.map((r, i) => (
        <button key={r.id} type="button" data-i={i}
                /* ⚠️ `mousedown` e não `click`: o clique tira o foco do campo
                   de resposta antes de disparar, e o painel fecharia antes de
                   chegar aqui. */
                onMouseDown={(e) => { e.preventDefault(); aoEscolher(r); }}
                className={`flex w-full items-start gap-2 px-3 py-2 text-left transition-colors ${
                  i === indice ? "bg-carbo-green/10" : "hover:bg-muted/60"}`}>
          <span className="shrink-0 rounded bg-carbo-green/15 px-1.5 py-px font-mono
                           text-[10px] font-semibold text-carbo-green">
            /{r.atalho}
          </span>
          <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
            {r.corpo}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * O botão de gerenciar: ver o que existe, acrescentar e apagar.
 *
 * ⚠️ DUAS portas para a mesma lista, e a divisão é proposital: a BARRA é o
 * caminho de quem está atendendo (`/frete`, Enter, texto colado, mão no
 * teclado); este painel é o caminho de quem está organizando. Ninguém cadastra
 * frase no meio de um atendimento, e ninguém quer abrir painel para colar uma.
 */
function GerenciadorDeRespostas({ lista, aoUsar }: {
  lista: RespostaRapida[]; aoUsar: (r: RespostaRapida) => void;
}) {
  /* ⚠️ Pergunta ao `useAuth()` aqui dentro, em vez de receber por prop: o
     componente que o monta (`Conversa`) não conhece o usuário, e passar um id
     por três níveis só para decidir a visibilidade de um ícone seria um prop
     atravessando a árvore inteira. */
  const { user } = useAuth();
  const meuId = user?.id ?? null;
  const salvar = useSalvarResposta();
  const apagar = useApagarResposta();
  const [aberto, setAberto] = useState(false);
  const [criando, setCriando] = useState(false);
  const [atalho, setAtalho] = useState("");
  const [corpo, setCorpo] = useState("");
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (!caixa.current?.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);

  const limpo = normalizarAtalho(atalho);
  const podeSalvar = atalhoValido(atalho) && !!corpo.trim() && !salvar.isPending;

  return (
    <div ref={caixa} className="relative">
      <Button size="sm" variant="outline" className="h-8 w-8 p-0"
              title="Respostas rápidas"
              aria-label="Respostas rápidas" aria-expanded={aberto}
              onClick={() => setAberto((v) => !v)}>
        <MessageSquarePlus className="h-3.5 w-3.5" />
      </Button>

      {aberto && (
        /* `bottom-10`: o painel abre para CIMA. O campo de resposta fica no pé
           da tela, e para baixo ele sairia da janela. */
        <div className="fixed inset-x-4 bottom-24 z-30 rounded-xl border bg-background p-3 shadow-xl sm:absolute sm:inset-x-auto sm:bottom-10 sm:right-0 sm:w-80">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold">Respostas rápidas</p>
            <Button size="sm" variant="outline" className="h-6 gap-1 px-2 text-[10px]"
                    onClick={() => setCriando((v) => !v)}>
              {criando ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
              {criando ? "Cancelar" : "Nova"}
            </Button>
          </div>

          {criando && (
            <div className="mb-3 space-y-2 rounded-lg border bg-muted/40 p-2">
              <label className="block">
                <span className="mb-1 block text-[10px] uppercase tracking-wide text-muted-foreground">
                  Atalho
                </span>
                <div className="flex items-center gap-1">
                  <span className="font-mono text-sm text-muted-foreground">/</span>
                  <Input value={atalho} onChange={(e) => setAtalho(e.target.value)}
                         placeholder="frete" maxLength={24}
                         className="h-7 min-w-0 flex-1 font-mono text-xs" />
                </div>
                {/* ⚠️ Mostra o que vai ser GRAVADO enquanto se digita. Quem
                    escreve "Frete " não erra — o gatilho do banco normaliza —,
                    mas descobriria só depois que o atalho é outro. */}
                {!!atalho.trim() && (
                  <span className={`mt-1 block text-[10px] ${
                    atalhoValido(atalho) ? "text-muted-foreground" : "text-amber-500"}`}>
                    {atalhoValido(atalho)
                      ? <>vai ser chamada por <span className="font-mono">/{limpo}</span></>
                      : "só letras, números, hífen e _ — até 24, sem espaço"}
                  </span>
                )}
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] uppercase tracking-wide text-muted-foreground">
                  Texto
                </span>
                <Textarea value={corpo} onChange={(e) => setCorpo(e.target.value)}
                          rows={3} maxLength={4096}
                          placeholder="Me manda o CEP que eu calculo o frete pra você."
                          className="resize-none text-xs" />
              </label>
              <Button size="sm" className="h-7 w-full gap-1.5 text-xs" disabled={!podeSalvar}
                      onClick={() => salvar.mutate({ atalho, corpo }, {
                        onSuccess: () => {
                          toast.success(`Resposta salva. Chame por /${limpo}`);
                          setAtalho(""); setCorpo(""); setCriando(false);
                        },
                        onError: (e) => toast.error((e as Error).message),
                      })}>
                {salvar.isPending && <Loader2 className="h-3 w-3 animate-spin" />}
                Salvar
              </Button>
            </div>
          )}

          {lista.length === 0 ? (
            <p className="py-4 text-center text-[11px] text-muted-foreground">
              Nenhuma resposta ainda.
            </p>
          ) : (
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {lista.map((r) => (
                <div key={r.id} className="group flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/60">
                  <button type="button" className="min-w-0 flex-1 text-left"
                          onClick={() => { aoUsar(r); setAberto(false); }}>
                    <span className="block font-mono text-[11px] font-semibold text-carbo-green">
                      /{r.atalho}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-[11px] text-muted-foreground">
                      {r.corpo}
                    </span>
                  </button>
                  {/* ⚠️ O botão some para quem não escreveu, mas quem RECUSA é a
                      policy — esconder é a aparência da regra, não a regra. E a
                      chefia apaga qualquer uma: sem isso, a resposta de quem saiu
                      da empresa ficaria para sempre (`criado_por` vira null). */}
                  {!!meuId && r.criado_por === meuId && (
                    <button type="button" aria-label={`Apagar a resposta /${r.atalho}`}
                            className="shrink-0 rounded p-1 text-muted-foreground opacity-0
                                       transition-opacity hover:text-red-500 group-hover:opacity-100"
                            onClick={() => apagar.mutate(r.id, {
                              onError: (e) => toast.error((e as Error).message),
                            })}>
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** "Sem responsável" = o cliente ESCREVEU, a conversa não está resolvida e
 *  ninguém pegou (23/11/2026). Antes contava também a conversa que só recebeu
 *  aviso automático (status nulo) — eram ~1.860 de 2.364, e a fila real
 *  sumia no meio delas. */
const semDonoDeVerdade = (c: Conversa) =>
  !c.responsavel && c.status !== null && c.status !== "resolvido";

/** Rascunho por conversa (`numero:wa_id`), na memória da aba. */
const RASCUNHOS = new Map<string, string>();

function Conversa({ c, onVerPedido, aoVoltar, ocultarNoCelular = false, historico }: {
  c: Conversa;
  /** A leitura da conversa INTEIRA. ⚠️ Falhar não pode virar "balões vazios":
   *  enquanto ela não chega a tela mostra o resumo da lista, e o resumo só
   *  tem as últimas mensagens — sem dizer isso, parecia que o histórico tinha
   *  sumido. */
  historico?: { carregando: boolean; erro: string | null; tentar: () => void };
  /** Só no celular (abaixo do `lg`): lista e conversa não cabem lado a lado,
   *  então a conversa ocupa a tela e este botão volta para a lista. */
  aoVoltar?: () => void;
  /** No celular a conversa só aparece quando há uma ABERTA na URL (`?de=`). */
  ocultarNoCelular?: boolean;
  /** Abre o card do pedido. ⚠️ Vem de FORA: esta tela e o painel do contato
   *  mostram o MESMO pedido, e dois estados locais abririam duas janelas. */
  onVerPedido: (blingId: number) => void;
}) {
  const responder = useResponder();

  /* ── Lida / não lida (20261256) ────────────────────────────────────────
     Abrir marca LIDA para o time — o banco ignora gestor que não é atendente
     ("fantasma"). Quem clica "Marcar como não lida" fica na conversa sem que
     ela volte a lida sozinha; ao sair e entrar de novo, abrir marca de novo
     (o componente é montado por conversa: `key`). */
  const marcarLeitura = useMarcarLeitura();
  const deixouNaoLida = useRef(false);
  useEffect(() => {
    if (!c.numero_id || !c.nao_lida || deixouNaoLida.current) return;
    marcarLeitura.mutate({ numero_id: c.numero_id, wa_id: c.wa_id, lida: true, automatico: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.numero_id, c.wa_id, c.nao_lida, c.ultima_entrada_em]);
  const alternarLeitura = () => {
    if (!c.numero_id) return;
    const lida = !!c.nao_lida;
    deixouNaoLida.current = !lida;
    /* ⚠️ "Marcar como não lida" SAI da conversa (05/12/2026, dono do
       processo): ficar nela seria continuar lendo o que acabou de marcar.
       Só depois que o banco gravou — senão a linha voltaria lida. */
    marcarLeitura.mutate({ numero_id: c.numero_id, wa_id: c.wa_id, lida },
      { onError: (e) => toast.error((e as Error).message),
        onSuccess: () => { if (!lida) aoVoltar?.(); } });
  };

  const notas = useNotas(c.wa_id, c.numero_id);
  const anotar = useAnotar();
  const apagarNota = useApagarNota();
  const destacarNota = useDestacarNota();
  const [destacarRecado, setDestacarRecado] = useState(false);

  /* ── Em atendimento por X (20261334) ───────────────────────────────────
     Quem ESCREVE ou envia fica com a conversa por alguns minutos; a outra
     pessoa vê o aviso e, ao enviar, confirma. ⚠️ É aviso entre colegas: se a
     leitura falhar, o envio segue. */
  const { user: eu } = useAuth();
  const avisos = useAvisosDaCaixa(c.numero_id, false);
  const outro = outroAtendendo(avisos.data, c.wa_id, eu?.id);
  const ultimaBatida = useRef(0);
  const enviouNestaVisita = useRef(false);
  const avisoConfirmado = useRef<string | null>(null);
  const conferindo = useRef(false);
  useEffect(() => {
    const numero = c.numero_id, wa = c.wa_id;
    return () => {
      // Escreveu e saiu sem enviar: a conversa volta a ficar livre na hora.
      if (numero && ultimaBatida.current && !enviouNestaVisita.current) void soltarEmAtendimento(numero, wa);
    };
  }, [c.numero_id, c.wa_id]);
  /** Pergunta ao banco se há alguém na frente; devolve se pode enviar. */
  const podeEnviar = async (): Promise<boolean> => {
    if (!c.numero_id) return true;
    if (conferindo.current) return false;
    conferindo.current = true;
    try {
      const r = await antesDeEnviar(c.numero_id, c.wa_id);
      const pergunta = perguntaAntesDeEnviar(r, avisoConfirmado.current);
      if (pergunta) {
        if (!(await confirmar({ titulo: pergunta.titulo, mensagem: pergunta.mensagem, confirmar: "Enviar mesmo assim" }))) return false;
        avisoConfirmado.current = pergunta.chave;
        void baterEmAtendimento(c.numero_id, c.wa_id, true);
      }
      ultimaBatida.current = Date.now();
      enviouNestaVisita.current = true;
      return true;
    } finally {
      conferindo.current = false;
    }
  };
  const [recado, setRecado] = useState("");
  const [anexosRecado, setAnexosRecado] = useState<{ arquivo: File; url: string }[]>([]);
  const recadoArquivoRef = useRef<HTMLInputElement | null>(null);
  const [aba, setAba] = useState<"responder" | "nota">("responder");
  const [previa, setPrevia] = useState<{ arquivo: File; url: string; som: boolean } | null>(null);
  const [legendaPrevia, setLegendaPrevia] = useState("");

  // O objectURL da prévia é revogado ao trocar ou sair: sem isso cada gravação
  // descartada deixa um blob preso na aba, que fica aberta o dia inteiro.
  useEffect(() => () => { if (previa) URL.revokeObjectURL(previa.url); }, [previa]);

  const descartarPrevia = () => { setPrevia(null); setLegendaPrevia(""); };

  const enviarPrevia = async () => {
    if (!previa) return;
    // Quem desiste no aviso de "outra pessoa atendendo" não perde a prévia.
    if (!(await mandarArquivo(previa.arquivo, previa.som ? undefined : legendaPrevia))) return;
    setPrevia(null);
    setLegendaPrevia("");
  };

  // As miniaturas do recado em preparo são revogadas ao sair — mesma razão da
  // prévia do anexo: a aba fica aberta o dia inteiro.
  const anexosRecadoRef = useRef(anexosRecado);
  anexosRecadoRef.current = anexosRecado;
  useEffect(() => () => { anexosRecadoRef.current.forEach((a) => URL.revokeObjectURL(a.url)); }, []);

  /** Junta arquivos ao recado em preparo: imagem vira JPEG leve; o resto que o
   *  bucket não aceita é recusado AQUI, antes de subir. */
  const juntarAoRecado = async (arquivos: File[]) => {
    const prontos: { arquivo: File; url: string }[] = [];
    for (const bruto of arquivos) {
      let f = ehImagem(bruto) ? await prepararImagem(bruto) : bruto;
      if (!f.type && /\.pdf$/i.test(f.name)) f = new File([f], f.name, { type: "application/pdf" });
      if (!tipoAceitoNoRecado(f.type)) { toast.error(`"${bruto.name}": só imagem ou PDF.`); continue; }
      if (f.size > RECADO_LIMITE_BYTES) { toast.error(`"${bruto.name}" passa de 10 MB.`); continue; }
      prontos.push({ arquivo: f, url: URL.createObjectURL(f) });
    }
    setAnexosRecado((atual) => {
      const cabe = RECADO_MAX_ANEXOS - atual.length;
      if (prontos.length > cabe) {
        toast.error(`No máximo ${RECADO_MAX_ANEXOS} arquivos por recado.`);
        prontos.slice(cabe).forEach((p) => URL.revokeObjectURL(p.url));
      }
      return [...atual, ...prontos.slice(0, Math.max(0, cabe))];
    });
  };

  const tirarDoRecado = (i: number) => setAnexosRecado((atual) => {
    URL.revokeObjectURL(atual[i].url);
    return atual.filter((_, j) => j !== i);
  });

  const anotarAgora = () => {
    if (!recado.trim() && anexosRecado.length === 0) return;
    anotar.mutate({
      wa_id: c.wa_id, numero_id: c.numero_id, texto: recado,
      arquivos: anexosRecado.map((a) => a.arquivo),
    }, {
      onSuccess: (id) => {
        anexosRecado.forEach((a) => URL.revokeObjectURL(a.url));
        setAnexosRecado([]);
        setRecado(""); setAba("responder"); toast.success("Anotado");
        if (destacarRecado && id) {
          destacarNota.mutate({ id, wa_id: c.wa_id, destaque: true },
            { onError: (e) => toast.error((e as Error).message) });
        }
        setDestacarRecado(false);
      },
      onError: (e) => toast.error((e as Error).message),
    });
  };
  // ⚠️ RESOLVER PASSA PELO STATUS, não pela tabela antiga.
  //
  // `useResolverConversa` escreve em `carbo_wa_resolvidas`, e a migração
  // 20260935 mudou a FONTE DA VERDADE para `carbo_wa_atendimento` — o
  // `useConversas` deixou de ler a tabela antiga e o comentário dele diz isso
  // com todas as letras ("agora ele sai do ATENDIMENTO, não da tabela antiga").
  //
  // O lado da LEITURA migrou; estes três botões não. Resultado: o toast subia
  // ("Conversa marcada como resolvida"), a linha era gravada, e a conversa
  // continuava aberta — porque ninguém mais lia onde ela foi gravada. Meia
  // migração é o modo de falha mais caro deste projeto: não dá erro, dá tela
  // que discorda de si mesma.
  const resolver = useDefinirStatus();
  // Etapa 9.3: com a classificação ligada no Admin, resolver pergunta motivo e desfecho.
  const comMotivo = useResolverConversa();
  const { data: agendadas } = useAgendadas(c.wa_id, c.numero_id);
  const agendar = useAgendar();
  const cancelarAgendada = useCancelarAgendada();
  const enviarMidia = useEnviarMidia();
  const arquivoRef = useRef<HTMLInputElement>(null);
  const [gravando, setGravando] = useState(false);
  const gravadorRef = useRef<MediaRecorder | null>(null);
  const pedacosRef = useRef<BlobPart[]>([]);
  const [verAgendar, setVerAgendar] = useState(false);
  const [quando, setQuando] = useState("");
  /* ⚠️ O rascunho é da CONVERSA, não da tela (23/11/2026): quem abre outra
     conversa para consultar algo no meio da resposta volta e encontra o texto
     onde deixou. Mora na memória da aba, nunca no banco. */
  const chaveRascunho = `${c.numero_id ?? ""}:${c.wa_id}`;
  const [texto, setTextoCru] = useState(() => RASCUNHOS.get(chaveRascunho) ?? "");
  const setTexto = (v: string | ((t: string) => string)) => setTextoCru((t) => {
    const n = typeof v === "function" ? v(t) : v;
    if (n) RASCUNHOS.set(chaveRascunho, n); else RASCUNHOS.delete(chaveRascunho);
    return n;
  });

  /* ── A barra `/atalho` ────────────────────────────────────────────────────
     ⚠️ TDZ: tudo isto roda no RENDER (`useMemo`), então depende de `texto` já
     estar declarado acima. É a armadilha que derrubou o /vender nos seis apps
     e que nem o `tsc` nem o build pegam. */
  /* ── O mesmo cliente em OUTRO número nosso (29/12/2026) ───────────────
     A conversa é do par (número, cliente). Quem falou no CarboZé e no SAC tem
     duas conversas; aqui a outra aparece na MESMA linha do tempo, só para
     leitura (sem citar nem reagir: a janela e o envio são desta caixa). */
  const doFone = useConversasDoFone(c.wa_id);
  const outras = useMemo(() => outrasCaixas(doFone.data?.conversas ?? [], c.numero_id),
                         [doFone.data, c.numero_id]);
  const [verOutras, setVerOutras] = useState(false);
  const leiturasOutras = useQueries({
    queries: outras.map((o) => ({
      queryKey: ["wa-conversas", "mensagens", o.numero_id, o.wa_id],
      queryFn: () => lerMensagensDaConversa(o.numero_id, o.wa_id),
      enabled: verOutras,
      staleTime: 60_000,
    })),
  });
  const chaveOutras = leiturasOutras.map((q) => q.dataUpdatedAt).join(",");
  const mensagensDaTela = useMemo(() => {
    if (!verOutras) return c.mensagens;
    const deFora = leiturasOutras.flatMap((q, i) =>
      (q.data ?? []).map((m) => ({ ...m, numero_id: outras[i].numero_id })));
    return juntarMensagens(c.mensagens, deFora);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verOutras, c.mensagens, chaveOutras, outras]);
  const rotuloDoNumero = (id: string | null | undefined) => outras.find((o) => o.numero_id === id)?.rotulo ?? null;
  const carregandoOutras = verOutras && leiturasOutras.some((q) => q.isLoading);
  const erroOutras = verOutras ? (leiturasOutras.find((q) => q.error)?.error as Error | undefined) : undefined;

  const respostas = useRespostasRapidas();
  const modelos = useModelosAtendimento();
  // ⚠️ O "Aqui é do CarboZé" só no CarboZé; nos outros números, o neutro
  // (20261257). A MESMA regra que o `whatsapp-responder` confere.
  const modelosDoNumero = useMemo(
    () => (modelos.data ?? []).filter((m) => modeloDoNumero(m, c.numero_id)),
    [modelos.data, c.numero_id]);
  const enviarModelo = useEnviarModelo();
  const termoBarra = termoDaBarra(texto);
  const sugestoes = useMemo(
    () => (termoBarra === null ? [] : filtrarRespostas(respostas.data ?? [], termoBarra)),
    [respostas.data, termoBarra]);
  const [iBarra, setIBarra] = useState(0);
  /* ⚠️ Escape FECHA sem apagar o que foi digitado. Sem isto, quem escreveu "/"
     de propósito (uma data, um "e/ou") ficaria com o painel aberto por cima da
     conversa e sem saída a não ser apagar o texto. Ele se rearma sozinho na
     próxima tecla, porque o termo muda. */
  const [barraFechada, setBarraFechada] = useState(false);
  useEffect(() => { setIBarra(0); setBarraFechada(false); }, [termoBarra]);
  const barraAberta = termoBarra !== null && !barraFechada;
  /** ⚠️ COLA, nunca envia — ver a migração `20261021`. A resposta quase sempre
   *  precisa do nome do cliente ou de um ajuste, e enviar direto faria um Enter
   *  a mais mandar a frase errada para o cliente. */
  const colarResposta = (r: RespostaRapida) => {
    setTexto(preencherResposta(r.corpo, { nome: primeiroNome(c.cliente ?? c.nome_whatsapp) }));
    setBarraFechada(true);
  };

  // Busca e galeria: as duas respondem "onde foi que ele mandou aquilo?" por
  // caminhos diferentes — pelo que foi escrito e pelo que foi anexado.
  const [buscando, setBuscando] = useState(false);
  const [galeria, setGaleria] = useState(false);
  // ⚠️ O achado destaca a mensagem NA TELA quando ela está carregada. Quando
  // não está (a conversa carrega 30 dias, o achado pode ser de junho), a tela
  // diz isso em vez de rolar para lugar nenhum — rolagem que não acontece é
  // indistinguível de clique que não funcionou.
  const [realce, setRealce] = useState<string | null>(null);
  const fim = useRef<HTMLDivElement>(null);
  const aberta = janelaAberta(c.janela_ate);

  /* ── Responder CITANDO e REAGIR (26/11/2026) ──────────────────────────────
     A citação vai junto da próxima resposta (texto, foto ou áudio) e o cliente
     a vê no celular. Some ao enviar, no X, no Escape — e ao fechar a janela de
     24 h, que leva junto o campo de resposta. */
  const [citando, setCitando] = useState<MensagemConversa | null>(null);
  useEffect(() => { setCitando(null); }, [c.numero_id, c.wa_id]);
  const campoResposta = useRef<HTMLTextAreaElement | null>(null);
  const reagir = useReagir();
  const nomeDoCliente = c.cliente ?? c.nome_whatsapp ?? null;
  const porWamid = useMemo(() => new Map(c.mensagens.map((m) => [m.wamid, m])), [c.mensagens]);
  const reacoesCli = useMemo(() => reacoesDoCliente(c.mensagens), [c.mensagens]);
  const irPara = (wamid: string) => {
    const el = document.getElementById(`msg-${wamid}`);
    if (el) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      setRealce(wamid);
      setTimeout(() => setRealce((r) => (r === wamid ? null : r)), 2_000);
    } else {
      toast.info("A mensagem citada é anterior ao que está carregado na tela.");
    }
  };
  const ctxDoBalao = (m: MensagemConversa): ContextoDoBalao => ({
    citada: m.responde_a ? porWamid.get(m.responde_a) ?? null : null,
    alvoDaReacao: m.reage_a ? porWamid.get(m.reage_a) ?? null : null,
    reacaoCliente: reacoesCli.get(m.wamid) ?? null,
    nomeCliente: nomeDoCliente,
    irPara,
    aoResponder: aberta ? (alvo) => {
      setCitando(alvo); setAba("responder");
      // O foco vai para o campo: citar é sempre o primeiro passo de escrever.
      setTimeout(() => campoResposta.current?.focus(), 0);
    } : undefined,
    aoReagir: aberta ? (alvo, emoji) => {
      reagir.mutate({ wa_id: c.wa_id, numero_id: c.numero_id, alvo: alvo.wamid, emoji }, {
        onError: (e) => toast.error((e as Error).message),
      });
    } : undefined,
  });

  /**
   * Ctrl+V com print na área de transferência.
   *
   * ⚠️ O ouvinte é do DOCUMENTO, não do campo de texto, e é de propósito: quem
   * acabou de recortar a tela clica na conversa e cola — não vai primeiro
   * posicionar o cursor dentro da caixa de resposta. Preso ao campo, o atalho
   * funcionaria só para quem já sabia que precisava focar nele.
   *
   * ⚠️ E ele só INTERCEPTA quando há imagem: colar texto continua colando
   * texto, no lugar onde o cursor está. Chamar `preventDefault()` sempre
   * roubaria o Ctrl+V da tela inteira — inclusive o de copiar um código de
   * rastreio para dentro da resposta.
   *
   * A imagem cai na MESMA prévia do anexo e da gravação: nada sai antes de
   * alguém olhar. Print errado é o mais fácil de mandar sem querer, porque a
   * área de transferência guarda o que foi recortado há dez minutos.
   */
  useEffect(() => {
    // ⚠️ Na aba do recado o print vai para o RECADO, com a janela aberta ou
    // fechada — anotar não passa pela Meta. Na aba de responder, só com a
    // janela aberta (fechada não há o que enviar).
    const noRecado = aba === "nota";
    if (!noRecado && !aberta) return;
    const colar = (e: ClipboardEvent) => {
      const itens = Array.from(e.clipboardData?.items ?? []);
      const imgs = itens.filter((i) => i.kind === "file" && i.type.startsWith("image/"));
      if (!imgs.length) return;                // texto segue o caminho normal
      const arquivos = imgs.map((i) => i.getAsFile()).filter((f): f is File => !!f);
      if (!arquivos.length) return;
      e.preventDefault();

      // ⚠️ Nome próprio. O que vem da área de transferência costuma chegar como
      // "image.png", e três prints na mesma conversa ficariam indistinguíveis
      // para quem for procurar depois.
      const comNome = arquivos.map((arquivo, i) => {
        const ext = (arquivo.type.split("/")[1] || "png").replace("jpeg", "jpg");
        return new File([arquivo], `print-${Date.now()}${i ? `-${i}` : ""}.${ext}`, { type: arquivo.type });
      });
      if (noRecado) { void juntarAoRecado(comNome); return; }

      if (previa) { toast.error("Envie ou descarte o anexo atual antes de colar outro."); return; }
      // ⚠️ Print de site vem webp/gif e foto grande passa de 5 MB: os dois a
      // Meta recusa. Vira JPEG antes da prévia — a prévia mostra o que sai.
      void prepararImagem(comNome[0]).then((pronto) =>
        setPrevia({ arquivo: pronto, url: URL.createObjectURL(pronto), som: false }));
    };
    document.addEventListener("paste", colar);
    return () => document.removeEventListener("paste", colar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberta, previa, aba]);
  const nivel = nivelDaJanela(c.janela_ate);
  const tom = TOM_JANELA[nivel];
  const fracao = fracaoDaJanela(c.janela_ate);

  /* ⚠️ Qual mensagem trouxe o pedido — precisamos DELA, não só do `bling_id`,
     porque é nela que mora o `vinculo_exato`. `false` = o pedido foi DEDUZIDO
     do último aviso enviado ao número, não lido do `context.id` da resposta.
     Aproximação que se passa por certeza é como alguém responde sobre o pedido
     errado — por isso a marca aparece, discreta, mas aparece. */
  const msgDoPedido = [...c.mensagens].reverse().find((m) => m.bling_id != null);
  const pedidoId = pedidoDaConversa(c);
  const vinculoProvavel = pedidoId != null && msgDoPedido?.vinculo_exato === false;

  /* O contador só existe perto do teto (4096 é o limite da Cloud API). Mostrar
     "3/4096" o tempo todo é ruído; mostrar nada até estourar é surpresa. */
  const perto = texto.length >= 3_500;

  /* ⚠️ Rola para o fim SÓ se a pessoa já estava perto dele (23/11/2026). Antes
     rolava a cada mensagem nova ou recarga, e quem lia o histórico era
     arrastado para baixo no meio da leitura. A primeira vez sempre rola. */
  const rolagem = useRef<HTMLDivElement>(null);
  const pertoDoFim = useRef(true);
  const [novasAbaixo, setNovasAbaixo] = useState(0);
  const qtdAntes = useRef(c.mensagens.length);
  useEffect(() => {
    const novas = c.mensagens.length - qtdAntes.current;
    qtdAntes.current = c.mensagens.length;
    if (pertoDoFim.current) { fim.current?.scrollIntoView({ block: "end" }); setNovasAbaixo(0); }
    else if (novas > 0) setNovasAbaixo((n) => n + novas);
  }, [c.mensagens.length]);
  /* O conteúdo cresce DEPOIS da primeira rolagem: os recados chegam numa
     consulta à parte e as imagens (do cliente e do recado) carregam depois.
     Quem estava no fim continua no fim — sem isso a conversa abria parada
     acima do recado mais recente. Quem estava lendo o histórico não é mexido. */
  // ⚠️ Ref de CALLBACK, não `useRef` + `useEffect([])`: a área da conversa
  // não existe na primeira montagem (as mensagens ainda carregam), e o efeito
  // rodava uma vez com o ref nulo — o observador nunca era ligado.
  const observador = useRef<ResizeObserver | null>(null);
  const conteudo = useCallback((el: HTMLDivElement | null) => {
    observador.current?.disconnect();
    observador.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    // "Estava no fim" é medido contra a altura de ANTES de crescer: depois do
    // crescimento a distância ao fim já inclui o conteúdo novo, e uma imagem
    // de 160 px passava do limite e deixava a conversa parada acima dela.
    let alturaAntes = 0;
    const obs = new ResizeObserver(() => {
      const caixa = rolagem.current;
      if (!caixa) return;
      // ⚠️ Sem `pertoDoFim` aqui: a ancoragem de rolagem do navegador dispara
      // um `scroll` DEPOIS do crescimento e ANTES deste aviso, e o `aoRolar`
      // já marcava "longe do fim" com a altura nova (medido no Chromium).
      const estavaNoFim = alturaAntes === 0
        || alturaAntes - caixa.scrollTop - caixa.clientHeight < 120;
      alturaAntes = caixa.scrollHeight;
      if (estavaNoFim) { caixa.scrollTop = caixa.scrollHeight; pertoDoFim.current = true; }
    });
    obs.observe(el);
    observador.current = obs;
  }, []);
  const aoRolar = () => {
    const el = rolagem.current;
    if (!el) return;
    pertoDoFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (pertoDoFim.current) setNovasAbaixo(0);
  };

  const mandarArquivo = async (arquivo: File, legenda?: string): Promise<boolean> => {
    if (!(await podeEnviar())) return false;
    enviarMidia.mutate({ wa_id: c.wa_id, numero_id: c.numero_id, arquivo, legenda: legenda?.trim() || undefined,
                         responde_a: citando?.wamid ?? null }, {
      onSuccess: () => { setCitando(null); toast.success("Enviado"); },
      onError: (e) => toast.error((e as Error).message),
    });
    return true;
  };

  const gravar = async () => {
    if (gravando) { gravadorRef.current?.stop(); return; }
    const formato = formatoDeAudio();
    if (!formato) { toast.error("Este navegador não grava áudio."); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream, { mimeType: formato });
      pedacosRef.current = [];
      rec.ondataavailable = (e) => { if (e.data.size) pedacosRef.current.push(e.data); };
      rec.onstop = () => {
        // ⚠️ Solta o microfone. Sem isto o navegador continua mostrando a luz
        // de gravação e a aba fica com o áudio "em uso" para sempre.
        stream.getTracks().forEach((t) => t.stop());
        setGravando(false);
        const blob = new Blob(pedacosRef.current, { type: formato });
        if (!blob.size) return;
        const ext = formato.includes("ogg") ? "ogg" : formato.includes("mp4") ? "m4a" : "webm";

        // ⚠️ Parar NÃO envia. Antes o áudio saía no instante em que a pessoa
        // soltava o botão — e áudio é a única coisa que não dá para reler antes
        // de mandar: quem grava não sabe se ficou baixo, se cortou o começo ou
        // se o cachorro latiu no meio. Aqui ele fica em prévia até alguém
        // decidir. Descartar é o caminho barato; "desenviar" não existe.
        setPrevia({
          arquivo: new File([blob], `audio-${Date.now()}.${ext}`, { type: formato }),
          url: URL.createObjectURL(blob),
          som: true,
        });
      };
      rec.start();
      gravadorRef.current = rec;
      setGravando(true);
    } catch {
      // Permissão negada é o caso comum, e "erro ao gravar" não diria o que
      // fazer a respeito.
      toast.error("Não consegui acessar o microfone. Verifique a permissão do navegador.");
    }
  };

  const enviar = async () => {
    const t = texto.trim();
    // ⚠️ `isPending`: com o Enter enviando, dois toques rápidos mandariam a
    // mesma mensagem duas vezes ao cliente — o botão já travava, o Enter não.
    if (!t || responder.isPending) return;
    if (!(await podeEnviar())) return;
    responder.mutate({ wa_id: c.wa_id, numero_id: c.numero_id, texto: t, responde_a: citando?.wamid ?? null }, {
      onSuccess: () => { setTexto(""); setCitando(null); toast.success("Enviada"); },
      onError: (e) => toast.error((e as Error).message),
    });
  };

  return (
    <CarboCard className={`h-full min-h-0 min-w-0 flex-col p-0 ${ocultarNoCelular ? "hidden lg:flex" : "flex"}`}>
      <CarboCardContent className="flex min-h-0 flex-1 flex-col gap-2 p-3 sm:gap-3 sm:p-4">
        {/* ── Cabeçalho da conversa ─────────────────────────────────────────
            ⚠️ O que é do CONTATO mora no painel da direita (avatar, nome, nome
            do WhatsApp, telefone, card do pedido). Aqui ele aparece com
            `xl:hidden` — e a condição NÃO é estilo, é MEDIDA: o `PainelContato`
            é `hidden … xl:flex` e a terceira coluna do grid só existe a partir
            do `xl`. ABAIXO DE 1280 px O PAINEL NÃO EXISTE, então esconder sem a
            condição apagaria o nome do cliente em notebook de 1366 — onde não
            há painel nenhum para repeti-lo. A duplicação da queixa é só no `xl`.

            O que SOBRA em qualquer largura é o que é da CONVERSA: a janela de
            24 h, a dúvida sobre o vínculo do pedido, e as ações. */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-2.5">

          {/* No `xl` sobra aqui só o aviso de vínculo provável — e vazio é o
              estado CERTO: significa "não há dúvida sobre de que pedido é esta
              conversa". */}
          <div className="flex min-w-0 flex-1 basis-64 items-start gap-2.5 xl:flex-none xl:basis-auto">

            {/* Voltar para a lista — só no celular, onde a conversa ocupa a
                tela inteira e a lista não está ao lado. */}
            {aoVoltar && (
              <button type="button" onClick={aoVoltar} aria-label="Voltar para a lista"
                      className="-ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md
                                 text-muted-foreground transition-colors hover:bg-muted/60
                                 hover:text-foreground">
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}

            {/* Identidade do contato: só abaixo do `xl`. O painel mostra o mesmo
                avatar em 64 px, o mesmo nome e o telefone copiável. */}
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full
                            border border-carbo-green/30 bg-carbo-green/10
                            text-[11px] font-semibold uppercase text-emerald-500
                            xl:hidden">
              {inicialDe(c.cliente, c.wa_id)}
            </div>

            <div className="min-w-0">
              <div className="xl:hidden">
                <h3 className="truncate text-sm font-semibold leading-tight">
                  {c.cliente ?? c.wa_id}
                </h3>

                {/* ⚠️ O nome do WhatsApp em linha própria, e só quando existe.
                    Alguém que conhece o cliente como "advmauro166" não o
                    encontra por "Mauro Silva" — e vice-versa. */}
                {c.nome_whatsapp && (
                  <p className="truncate text-[10px] leading-tight text-muted-foreground/70">
                    no WhatsApp: {c.nome_whatsapp}
                  </p>
                )}

                {/* O número é identificador, não título: monoespaçado e mais
                    apagado que o nome. A ETAPA vem junto dele aqui; no `xl` quem
                    a mostra é o card de Pedido do painel, como subtítulo do
                    número — que é o lugar certo, porque ela é atributo do
                    PEDIDO, não do contato. */}
                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5
                                text-[10px] text-muted-foreground/80">
                  <span className="font-mono tracking-tight">{c.wa_id}</span>
                  {c.sobre_a_etapa && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{NOME_ETAPA[c.sobre_a_etapa] ?? c.sobre_a_etapa}</span>
                    </>
                  )}
                </div>

                {/* O chip neutro do pedido: abre o card sem sair da conversa.
                    Fica no bloco `xl:hidden` porque, no `xl`, o painel tem o
                    card inteiro — número, etapa e o mesmo clique. */}
                {/* Abaixo do `xl` o painel não existe: as etiquetas moram aqui. */}
                <div className="mt-1.5">
                  <EtiquetasDaConversa c={c} lugar="topo" />
                </div>
                <RetomarContato c={c} lugar="topo" />

                {pedidoId != null && !vinculoProvavel && (
                  <div className="mt-1.5">
                    <button type="button" onClick={() => onVerPedido(pedidoId)}
                            title="Ver pedido"
                            className="inline-flex items-center gap-1 rounded-md border bg-muted/40
                                       px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground
                                       transition-colors hover:bg-muted/70 hover:text-foreground">
                      <Package className="h-3 w-3" />
                      <span className="font-mono">#{pedidoId}</span>
                      <Maximize2 className="h-3 w-3 opacity-60" />
                    </button>
                  </div>
                )}
              </div>

              {/* ⚠️ ESTE fica em TODA largura, e é a única coisa do pedido que
                  sobrevive no `xl`: o painel da direita NÃO diz "provável" em
                  lugar nenhum — o card dele mostra só número e etapa. O aviso
                  carrega o número de propósito ("provável" sozinho não diz
                  provável o quê) e continua abrindo o card, porque a dúvida só
                  se resolve olhando o pedido. `vinculo_exato = false` significa
                  que o pedido foi DEDUZIDO do último aviso enviado ao número,
                  não lido do `context.id` da resposta. Aproximação que se passa
                  por certeza é como alguém responde sobre o pedido errado. */}
              {vinculoProvavel && (
                <button type="button" onClick={() => onVerPedido(pedidoId!)}
                        title="Pedido deduzido — confirme"
                        className="mt-1.5 inline-flex items-center gap-1 rounded-md border
                                   border-amber-500/30 bg-amber-500/5 px-1.5 py-0.5
                                   text-[10px] font-medium text-amber-500 transition-colors
                                   hover:bg-amber-500/10 xl:mt-0">
                  <HelpCircle className="h-3 w-3 shrink-0" />
                  <span className="font-mono">#{pedidoId}</span>
                  <span className="font-normal">· vínculo provável</span>
                  <Maximize2 className="h-3 w-3 opacity-60" />
                </button>
              )}
            </div>
          </div>

          {/* ── Lado direito: as AÇÕES da conversa e o relógio ──────────────
              Procurar, arquivos e resolver na MESMA linha: eram duas, e o
              cabeçalho ficou uma linha mais baixo sem perder nada. */}
          <div className="flex w-full shrink-0 flex-row-reverse flex-wrap items-center justify-between gap-1.5
                          sm:w-auto sm:flex-col sm:items-end">
            <div className="flex items-center gap-1">
              {/* Procurar e ver os arquivos ficam JUNTOS: as duas são a mesma
                  pergunta ("onde está aquilo?") por caminhos diferentes. */}
              {/* Escalar para o gestor (20261225): no cabeçalho, que existe em
                  toda largura (o painel do contato só aparece em tela larga). */}
              <EscalarParaGestor origem="whatsapp" refItem={`${c.numero_id}:${c.wa_id}`} cabecalho />
              <Button size="sm" variant="ghost" className="h-8 w-8 p-0"
                      title="Procurar nesta conversa"
                      onClick={() => { setBuscando((v) => !v); setRealce(null); }}>
                <Search className="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" variant="ghost" className="h-8 w-8 p-0"
                      title="Arquivos da conversa"
                      onClick={() => setGaleria(true)}>
                <Paperclip className="h-3.5 w-3.5" />
              </Button>

              {/* Lida / não lida (20261256). Ler NÃO tira da fila "Não
                  respondidas": é só o destaque, para o time. */}
              {c.numero_id && c.nao_lida !== undefined && (
                <Button size="sm" variant="outline" className="h-8 gap-1.5 text-[11px]"
                        disabled={marcarLeitura.isPending}
                        onClick={alternarLeitura}>
                  {c.nao_lida
                    ? <><MailOpen className="h-3.5 w-3.5" /> Marcar como lida</>
                    : <><Mail className="h-3.5 w-3.5" /> Marcar como não lida</>}
                </Button>
              )}

              {/* ⚠️ Resolver aqui só ABAIXO do `xl` (03/12/2026, dono do
                  processo: "deixa o resolver só na barra lateral"): a partir
                  do `xl` ele mora no painel do contato, e abaixo dele o painel
                  não existe — sem este, o notebook ficaria sem Resolver. */}
              {c.estado === "precisa_resposta" ? (
                <Button size="sm" variant="outline"
                        className="h-8 gap-1.5 text-emerald-500 xl:hidden"
                        disabled={resolver.isPending}
                        onClick={() => comMotivo.resolver(c, { toast: "Conversa marcada como resolvida" })}>
                  {resolver.isPending
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <CheckCheck className="h-3.5 w-3.5" />}
                  {/* O MESMO nome do botão do painel: dois nomes para a mesma
                      ação fazem procurar a diferença que não existe. */}
                  Resolver
                </Button>
              ) : c.estado === "resolvida" ? (
                <Button size="sm" variant="ghost"
                        className="h-8 gap-1.5 text-[11px] text-muted-foreground xl:hidden"
                        disabled={resolver.isPending}
                        /* ⚠️ Reabrir é voltar para "aberto", e não apagar a linha.
                           `aberto` não entra no ramo de decisão humana do
                           `statusEfetivo`, então o status volta a ser DERIVADO de
                           quem falou por último — que é o comportamento original. */
                        onClick={() => resolver.mutate({ wa_id: c.wa_id, numero_id: c.numero_id, status: "aberto" }, {
                          onError: (e) => toast.error((e as Error).message),
                        })}>
                  <Undo2 className="h-3.5 w-3.5" /> Reabrir
                </Button>
              ) : null}
            </div>

            {/* ⚠️ O relógio é a REGRA CENTRAL da tela, não enfeite de canto:
                texto livre só passa com a janela aberta, e ela abre quando o
                CLIENTE escreve. Markup IDÊNTICO ao de antes — badge, barra e o
                aviso de menos de 1 h —, e com o lado esquerdo mais leve ele ficou
                MAIS visível, não menos. A barra é a informação que o texto não
                dava: "23h59" e "12 min" liam-se igual. */}
            <div className="w-[9.5rem]">
              {aberta ? (
                <>
                  <CarboBadge variant="secondary"
                              className={`w-full justify-center gap-1 text-[11px] font-medium ${tom.texto}`}>
                    <Clock className="h-3 w-3" /> {faltaDaJanela(c.janela_ate)} de janela
                  </CarboBadge>
                  <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted/40">
                    <div className={`h-full rounded-full transition-all ${tom.barra}`}
                         style={{ width: `${Math.round(fracao * 100)}%` }} />
                  </div>
                  {nivel === "urgente" && (
                    <p className="mt-1 text-center text-[10px] text-red-500">
                      fecha em menos de 1 h
                    </p>
                  )}
                </>
              ) : (
                <CarboBadge variant="secondary"
                            className="w-full justify-center gap-1 text-[11px] text-muted-foreground">
                  <Lock className="h-3 w-3" /> janela fechada
                </CarboBadge>
              )}
            </div>
          </div>
        </div>

        {/* ⚠️ SUGESTÃO, e ela diz que é sugestão. A última mensagem parece só um
            agradecimento — mas quem decide é quem lê. Esconder sozinho seria
            arriscar sumir com uma pergunta de verdade; não dizer nada deixaria a
            pessoa abrir vinte conversas para ler vinte "ok". */}
        {c.parece_encerrada && (
          <div className="-mt-1 flex flex-wrap items-center gap-2 rounded-md border
                          border-emerald-500/20 bg-carbo-green/5 px-2.5 py-1.5">
            <Sparkles className="h-3 w-3 shrink-0 text-emerald-500" />
            <span className="text-[11px] text-muted-foreground">
              {c.sugestao === "automatica" ? "Parece resposta automática." : "Parece só um agradecimento."}
            </span>
            <Button size="sm" variant="ghost"
                    className="ml-auto h-6 gap-1 px-2 text-[11px] text-emerald-500"
                    disabled={resolver.isPending}
                    onClick={() => comMotivo.resolver(c)}>
              <CheckCheck className="h-3 w-3" /> Resolver
            </Button>
          </div>
        )}

        {/* ⚠️ A reabertura é DITA, não silenciosa.
            Quem marcou "resolvido" e vê a conversa de volta na fila sente que o
            sistema desfez o trabalho dele — é a queixa clássica dessas
            ferramentas. O comportamento está certo; o que faltava era o motivo
            aparecer. */}
        {c.reaberta && (
          <p className="flex items-center gap-1.5 rounded-md border border-amber-500/30
                        bg-amber-500/5 px-2 py-1.5 text-[11px] text-amber-500">
            <Undo2 className="h-3 w-3 shrink-0" />
            Reaberta — o cliente escreveu de novo
            {c.ultima_entrada_em ? ` às ${soHora(c.ultima_entrada_em)}` : ""}.
          </p>
        )}

        {/* `space-y` saiu: o espaçamento agora é do BLOCO (no próprio balão),
            porque mensagem colada e mensagem nova precisam de distâncias
            diferentes — um `space-y` único achatava as duas no mesmo valor. */}
        {/* A barra de busca fica ENTRE o cabeçalho e as mensagens, empurrando
            a lista para baixo em vez de sobrepô-la: sobreposta, ela cobriria
            justamente o topo do histórico, que é para onde a pessoa olha
            enquanto lê o resultado. */}
        {buscando && (
          <BuscaNaConversa
            waId={c.wa_id}
            numeroId={c.numero_id}
            aoFechar={() => { setBuscando(false); setRealce(null); }}
            aoAbrir={(a) => {
              const alvo = document.getElementById(`msg-${a.wamid}`);
              if (alvo) {
                alvo.scrollIntoView({ block: "center", behavior: "smooth" });
                setRealce(a.wamid);
              } else {
                // ⚠️ DIZ que não está carregada em vez de não fazer nada. A
                // conversa na tela é de 30 dias; achado de junho não tem para
                // onde rolar, e clique sem efeito lê-se como botão quebrado.
                setRealce(null);
                toast.info(`Mensagem de ${fmtDataHora(a.ocorrido_em)} — fora do período carregado na tela.`);
              }
            }}
          />
        )}

        {galeria && <GaleriaDaConversa waId={c.wa_id} numeroId={c.numero_id} aoFechar={() => setGaleria(false)} />}

        {historico?.erro && (
          <div className="mb-1.5 flex items-center gap-2 rounded-md border border-red-500/30
                          bg-red-500/5 px-2 py-1.5 text-[11px] text-red-500">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            <span className="min-w-0 flex-1 truncate" title={historico.erro}>
              O histórico não carregou — mostrando só as últimas mensagens.
            </span>
            <button type="button" onClick={historico.tentar}
                    className="shrink-0 font-medium underline-offset-2 hover:underline">
              Tentar de novo
            </button>
          </div>
        )}
        {outras.length > 0 && (
          <div data-outras-caixas
               className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
            <span className="text-muted-foreground">Também falou no</span>
            {outras.map((o) => (
              <Link key={o.numero_id} to={`/conversas?numero=${o.numero_id}&de=${o.wa_id}`}
                    className="inline-flex items-center gap-1 font-medium hover:underline">
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: o.cor ?? "currentColor" }} />
                {o.rotulo}
                <span className="font-normal text-muted-foreground">· {diaCurto(o.ultima_em)}</span>
              </Link>
            ))}
            <button type="button" onClick={() => setVerOutras((v) => !v)} aria-pressed={verOutras}
                    className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-primary hover:bg-primary/10">
              {carregandoOutras && <Loader2 className="h-3 w-3 animate-spin" />}
              {verOutras ? "Ocultar" : "Ver junto"}
            </button>
            {erroOutras && <span className="basis-full text-destructive">Não consegui ler a outra conversa: {erroOutras.message}</span>}
          </div>
        )}
        {!historico?.erro && historico?.carregando && (
          <p className="mb-1.5 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Carregando o histórico…
          </p>
        )}
        <div className="relative min-h-0 flex-1">
        <div ref={rolagem} onScroll={aoRolar}
             className="h-full overflow-y-auto px-0.5 pb-1 pr-1">
          <div ref={conteudo}>
            <TranscricoesDaConversa mensagens={mensagensDaTela}>
            {(() => {
              const linhas = montarLinhaDoTempo(mensagensDaTela, notas.data ?? []);
              // ⚠️ "Peça para reenviar" UMA vez, na mensagem não entregue mais
              // RECENTE. Repetir a instrução em cada linha não faz ninguém pedir
              // mais de uma vez — faz parar de ler, que é a doença do sininho
              // com 70 itens não lidos.
              const ultimoNaoEntregue = [...linhas].reverse()
                .find((l) => l.kind === "msg" && l.m.tipo === "unsupported");
              const alvo = ultimoNaoEntregue && ultimoNaoEntregue.kind === "msg"
                ? ultimoNaoEntregue.m.wamid : null;
              const deOutraCaixa = (m: MensagemConversa) =>
                verOutras && !!m.numero_id && !!c.numero_id && m.numero_id !== c.numero_id;
              // O nome do outro número aparece UMA vez por sequência de mensagens
              // dele, não em cada balão.
              const rotular = new Set<string>();
              {
                let anterior: string | null = null;
                for (const l of linhas) {
                  if (l.kind !== "msg") continue;
                  const num = deOutraCaixa(l.m) ? l.m.numero_id ?? null : null;
                  if (num && num !== anterior) rotular.add(l.m.wamid);
                  anterior = num;
                }
              }
              const item = (l: Exclude<typeof linhas[number], { kind: "dia" }>) =>
                l.kind === "nota"
                  ? <Recado key={l.n.id} n={l.n}
                            destacar={() => destacarNota.mutate(
                              { id: l.n.id, wa_id: c.wa_id, destaque: !l.n.destaque },
                              { onError: (e) => toast.error((e as Error).message) })}
                            apagar={() => apagarNota.mutate({ id: l.n.id, wa_id: c.wa_id })} />
                  : deOutraCaixa(l.m)
                  ? <div key={l.m.wamid} data-de-outra-caixa className="opacity-80">
                      {rotular.has(l.m.wamid) && (
                        <p className="mb-0.5 mt-2 flex items-center gap-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          <span className="h-px flex-1 bg-border" />
                          No {rotuloDoNumero(l.m.numero_id)}
                          <span className="h-px flex-1 bg-border" />
                        </p>
                      )}
                      <Balao m={l.m} primeira={l.primeira} ultima={l.ultima} />
                    </div>
                  : <div key={l.m.wamid} id={`msg-${l.m.wamid}`}
                         className={realce === l.m.wamid
                           ? "rounded-lg ring-2 ring-carbo-green/60 transition-shadow"
                           : undefined}>
                      <Balao m={l.m} primeira={l.primeira} ultima={l.ultima}
                             mostrarComoReenviar={l.m.wamid === alvo} ctx={ctxDoBalao(l.m)} />
                    </div>;
              // ⚠️ Um BLOCO por dia: o chip da data é `sticky` dentro do dia
              // dele e o dia seguinte o empurra para fora. Soltos na mesma
              // lista, todos grudavam no topo e um ficava por cima do outro.
              const dias: { chave: string; rotulo: string | null; itens: typeof linhas }[] = [];
              for (const l of linhas) {
                if (l.kind === "dia") dias.push({ chave: l.chave, rotulo: l.rotulo, itens: [] });
                else {
                  if (!dias.length) dias.push({ chave: "inicio", rotulo: null, itens: [] });
                  dias[dias.length - 1].itens.push(l);
                }
              }
              return dias.map((d) => (
                <section key={d.chave}>
                  {d.rotulo != null && <SeparadorDeDia rotulo={d.rotulo} />}
                  {d.itens.map((l) => l.kind === "dia" ? null : item(l))}
                </section>
              ));
            })()}
            </TranscricoesDaConversa>
            <div ref={fim} />
          </div>
        </div>
        {novasAbaixo > 0 && (
          <button type="button"
                  onClick={() => { fim.current?.scrollIntoView({ block: "end", behavior: "smooth" }); setNovasAbaixo(0); }}
                  className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full
                             border bg-background px-3 py-1 text-[11px] font-medium shadow-md hover:bg-muted">
            {novasAbaixo === 1 ? "1 nova" : `${novasAbaixo} novas`} <ArrowDown className="h-3 w-3" />
          </button>
        )}
        </div>

        {/* ⚠️ Os agendamentos ficam VISÍVEIS o tempo todo, inclusive os que
            falharam. Quem agendou foi embora achando que estava resolvido — a
            falha não aparece na cara de ninguém como num envio manual. Se não
            estiver aqui, não está em lugar nenhum. */}
        {!!agendadas?.length && (
          <div className="space-y-1">
            {agendadas.map((a) => (
              <div key={a.id}
                   className={`flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5 ${
                     a.status === "falhou"
                       ? "border-red-500/30 bg-red-500/5"
                       : "border-sky-500/25 bg-sky-500/5"}`}>
                {a.status === "falhou"
                  ? <AlertTriangle className="h-3 w-3 shrink-0 text-red-500" />
                  : <CalendarClock className="h-3 w-3 shrink-0 text-sky-500" />}
                <span className={`text-[11px] font-medium ${
                  a.status === "falhou" ? "text-red-500" : "text-sky-500"}`}>
                  {a.status === "falhou"
                    ? "Não foi enviada"
                    : `Agendada para ${hora(a.enviar_em)}`}
                </span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
                  “{a.texto}”
                </span>
                {a.status === "falhou" && a.motivo && (
                  <span className="w-full text-[10px] text-muted-foreground">{a.motivo}</span>
                )}
                {a.status === "pendente" && (
                  <Button size="sm" variant="ghost"
                          className="h-6 gap-1 px-2 text-[11px] text-muted-foreground"
                          disabled={cancelarAgendada.isPending}
                          onClick={() => cancelarAgendada.mutate({ id: a.id, wa_id: c.wa_id }, {
                            onError: (e) => toast.error((e as Error).message),
                          })}>
                    <Trash2 className="h-3 w-3" /> Cancelar
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}

        {previa && (
          <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border
                          border-carbo-green/40 bg-carbo-green/5 p-2">
            <p className="w-full text-[10px] font-medium text-muted-foreground">
              {previa.som
                ? "Ouça antes de mandar — ainda não enviado."
                : "Confira antes de mandar — ainda não enviado."}
            </p>
            {previa.som ? (
              <Reprodutor url={previa.url} />
            ) : previa.arquivo.type.startsWith("image/") ? (
              <img src={previa.url} alt="prévia"
                   className="max-h-32 w-auto rounded-md border object-contain" />
            ) : (
              <p className="flex items-center gap-2 rounded-md border bg-background/40
                            px-2 py-1.5 text-[11px] font-medium">
                <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="max-w-[14rem] truncate">{previa.arquivo.name}</span>
              </p>
            )}
            {/* ⚠️ A legenda vive AQUI, não no campo de resposta: ela pertence à
                foto ("é este o rótulo?"), e sai junto, num balão só. Antes o
                texto que estivesse escrito na resposta ia como legenda sem
                ninguém pedir — e uma frase começada para outra coisa saía
                grudada num arquivo.
                Áudio não tem: a Meta IGNORA legenda em áudio, em silêncio, e
                oferecer um campo que some faria quem atende achar que disse
                algo que o cliente nunca leu. */}
            {!previa.som && (
              <Input value={legendaPrevia} onChange={(e) => setLegendaPrevia(e.target.value)}
                     placeholder="Legenda (opcional)" maxLength={1024}
                     className="h-8 w-full text-xs sm:w-64"
                     onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); enviarPrevia(); } }} />
            )}
            <div className="ml-auto flex items-center gap-2">
              <Button size="sm" variant="ghost" className="h-8 gap-1.5"
                      disabled={enviarMidia.isPending} onClick={descartarPrevia}>
                <Trash2 className="h-3.5 w-3.5" /> Descartar
              </Button>
              <Button size="sm" className="h-8 gap-1.5"
                      disabled={enviarMidia.isPending} onClick={enviarPrevia}>
                {enviarMidia.isPending
                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  : <Send className="h-3.5 w-3.5" />}
                {previa.som ? "Enviar áudio" : "Enviar arquivo"}
              </Button>
            </div>
          </div>
        )}

        {/* ⚠️ ABA, não botão solto no meio da conversa.
            O recado interno é um MODO de escrever, não uma ação avulsa — é o
            mesmo campo, com outro destino. Como botão flutuante ele não dizia
            o que ia acontecer ao ser clicado, e ficava boiando entre a
            conversa e o campo de resposta sem pertencer a nenhum dos dois.
            Em aba, a pergunta "isso vai para o cliente?" é respondida ANTES de
            escrever, que é quando importa. */}
        {(notas.data ?? []).filter((n) => n.destaque).map((n) => (
          <div key={n.id} data-destaque-da-conversa
               className="mb-1.5 flex items-start gap-2 rounded-md border border-red-500/50 bg-red-500/10 px-2.5 py-1.5">
            <Pin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-500" />
            <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-xs font-medium leading-snug">
              {n.texto.trim() || "Recado em destaque"}
              <span className="ml-1.5 font-normal text-muted-foreground">
                {primeiroNomeDe(n.autor_nome)} · {soHora(n.criado_em)}
              </span>
            </p>
            <button type="button" aria-label="Tirar destaque"
                    className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
                    onClick={() => destacarNota.mutate({ id: n.id, wa_id: c.wa_id, destaque: false },
                      { onError: (e) => toast.error((e as Error).message) })}>
              <PinOff className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {outro && (
          <p data-em-atendimento
             className="mb-1.5 flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
            <PenLine className="h-3.5 w-3.5 shrink-0" />
            {primeiroNomeDe(outro.nome)} está respondendo agora
          </p>
        )}
        <div className="mb-1.5 flex items-center gap-1">
          {([
            { id: "responder", rotulo: "Responder" },
            { id: "nota", rotulo: "Recado interno" },
          ] as const).map((t) => (
            <button key={t.id} type="button" onClick={() => setAba(t.id)}
                    className={`flex items-center gap-1.5 rounded-t-md border-b-2 px-2.5 py-1
                                text-[11px] font-medium transition-colors ${
                      aba === t.id
                        ? t.id === "nota"
                          ? "border-amber-500 text-amber-500"
                          : "border-carbo-green text-foreground"
                        : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              {t.id === "nota" && <EyeOff className="h-3 w-3" />}
              {t.rotulo}
            </button>
          ))}
        </div>

        {aba === "nota" ? (
          /* ⚠️ O recado NÃO depende da janela de 24 h: ele não passa pela Meta.
             E é justamente na conversa fechada que anotar mais importa — é o
             que sobra para registrar o combinado quando não dá para responder. */
          <div className="rounded-lg border border-dashed border-amber-500/40
                          bg-amber-500/5 p-2">
            <Textarea
              value={recado} onChange={(e) => setRecado(e.target.value)}
              placeholder="Recado para o time…" rows={3} maxLength={2000}
              className="resize-y border-0 bg-transparent px-1 py-0.5 text-base shadow-none sm:text-xs
                         focus-visible:ring-0 focus-visible:ring-offset-0"
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); anotarAgora(); }
              }}
            />
            {anexosRecado.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5 px-1">
                {anexosRecado.map((a, i) => (
                  <div key={a.url} className="group/anexo relative">
                    {a.arquivo.type.startsWith("image/") ? (
                      <img src={a.url} alt={a.arquivo.name}
                           className="h-16 w-16 rounded-md border object-cover" />
                    ) : (
                      <div className="flex h-16 w-28 flex-col items-center justify-center gap-1 rounded-md
                                      border bg-background/60 px-1.5 text-center">
                        <FileText className="h-4 w-4 text-muted-foreground" />
                        <span className="w-full truncate text-[10px]">{a.arquivo.name}</span>
                      </div>
                    )}
                    <button type="button" onClick={() => tirarDoRecado(i)}
                            disabled={anotar.isPending}
                            aria-label={`Tirar ${a.arquivo.name}`}
                            className="absolute -right-1.5 -top-1.5 rounded-full border bg-background p-0.5
                                       text-muted-foreground shadow-sm hover:text-red-500">
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-1.5 flex items-center justify-between gap-2 border-t
                            border-amber-500/20 pt-1.5">
              {/* ⚠️ Este é o aviso que FICA, porque está colado no botão: é aqui
                  que acontece o clique irreversível. O `placeholder` dizia a
                  mesma coisa e desaparece na primeira tecla; a aba selecionada
                  já diz "Recado interno" com o olho cortado. Ficou a metade que
                  diz a CONSEQUÊNCIA — "só o time vê" é a mesma frase na voz
                  passiva. */}
              <p className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                <EyeOff className="h-3 w-3 shrink-0" />
                não vai para o WhatsApp
              </p>
              <div className="flex items-center gap-1.5">
                <input ref={recadoArquivoRef} type="file" className="hidden" multiple
                       accept="image/*,application/pdf"
                       onChange={(e) => {
                         const escolhidos = Array.from(e.target.files ?? []);
                         e.target.value = "";
                         if (escolhidos.length) void juntarAoRecado(escolhidos);
                       }} />
                <Button size="sm" variant="outline" className="h-8 w-8 p-0"
                        title="Anexar imagem ou PDF"
                        disabled={anotar.isPending || anexosRecado.length >= RECADO_MAX_ANEXOS}
                        onClick={() => recadoArquivoRef.current?.click()}>
                  <Paperclip className="h-3.5 w-3.5" />
                </Button>
                <Button size="sm" variant="outline" aria-pressed={destacarRecado}
                        data-destacar-recado
                        className={`h-8 gap-1.5 ${destacarRecado ? "border-red-500/60 bg-red-500/10 text-red-600 dark:text-red-400" : ""}`}
                        onClick={() => setDestacarRecado((v) => !v)}>
                  <Pin className="h-3.5 w-3.5" />
                  Destacar
                </Button>
                <Button size="sm" className="h-8 gap-1.5"
                        disabled={(!recado.trim() && anexosRecado.length === 0) || anotar.isPending}
                        onClick={anotarAgora}>
                  {anotar.isPending
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <StickyNote className="h-3.5 w-3.5" />}
                  Anotar
                </Button>
              </div>
            </div>
          </div>
        ) : aberta ? (
          <div className={`rounded-lg border bg-muted/40 p-2 transition-colors ${
                            responder.isPending ? "opacity-70" : ""}`}>
            {barraAberta && (
              <PainelDaBarra itens={sugestoes} indice={iBarra} aoEscolher={colarResposta} />
            )}
            {citando && (() => {
              const r = resumoDaCitada(citando, nomeDoCliente);
              return (
                <div className="mb-1.5 flex items-center gap-2 rounded-md border-l-2 border-carbo-green
                                bg-background/60 px-2 py-1.5">
                  <CornerUpLeft className="h-3.5 w-3.5 shrink-0 text-carbo-green" />
                  <button type="button" onClick={() => irPara(citando.wamid)}
                          className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-[11px] font-medium text-carbo-green">
                      Respondendo {r.autor}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">{r.trecho}</span>
                  </button>
                  <button type="button" onClick={() => setCitando(null)} aria-label="Não citar"
                          className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })()}
            <Textarea
              ref={campoResposta}
              value={texto}
              onChange={(e) => {
                setTexto(e.target.value);
                // Escrevendo: fico com a conversa (renova no máximo 1x por minuto).
                if (c.numero_id && !outro && e.target.value.trim()
                    && Date.now() - ultimaBatida.current > BATIDA_MS) {
                  ultimaBatida.current = Date.now();
                  void baterEmAtendimento(c.numero_id, c.wa_id);
                }
              }}
              placeholder={citando ? "Responder citando…" : "Responder…"} rows={3} maxLength={4096}
              className="resize-y border-0 bg-transparent px-1 py-0.5 text-base shadow-none sm:text-xs
                         focus-visible:ring-0 focus-visible:ring-offset-0"
              onKeyDown={(e) => {
                /* ⚠️ A barra vem ANTES do envio. Com o painel aberto o campo tem
                   só `/frete` escrito: Ctrl+Enter ali mandaria "/frete" para o
                   cliente, que é a pior coisa que este recurso poderia fazer. */
                if (!barraAberta && citando && e.key === "Escape") {
                  e.preventDefault(); setCitando(null); return;
                }
                if (barraAberta) {
                  if (e.key === "Escape") { e.preventDefault(); setBarraFechada(true); return; }
                  if (sugestoes.length > 0) {
                    if (e.key === "ArrowDown") {
                      e.preventDefault(); setIBarra((i) => (i + 1) % sugestoes.length); return;
                    }
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setIBarra((i) => (i - 1 + sugestoes.length) % sugestoes.length); return;
                    }
                    /* Enter SOZINHO escolhe. Aqui ele não conflita com o envio,
                       que é Ctrl+Enter — e nem com a quebra de linha, porque
                       ninguém quebra linha no meio de um `/atalho`. */
                    if (e.key === "Enter") {
                      e.preventDefault(); colarResposta(sugestoes[iBarra]); return;
                    }
                  }
                }
                /* Enter envia, Shift+Enter quebra linha (o jeito do WhatsApp
                   Web). ⚠️ Três exceções, e nenhuma é enfeite:
                   - `isComposing`: o Enter que confirma acento/sugestão do
                     teclado não pode mandar a frase pela metade;
                   - tela de TOQUE: no celular o Enter do teclado é a única
                     forma de quebrar linha — lá quem envia é o botão;
                   - Ctrl/⌘+Enter continua enviando, para quem já tinha o
                     costume. */
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                if (e.metaKey || e.ctrlKey) { e.preventDefault(); enviar(); return; }
                if (e.shiftKey || e.altKey || telaDeToque()) return;
                /* Com a barra `/` aberta e nenhuma resposta casando, o campo
                   tem só o atalho escrito: o Enter não pode mandá-lo. */
                if (barraAberta) { e.preventDefault(); return; }
                e.preventDefault(); enviar();
              }}
            />
            <div className="mt-1.5 flex flex-wrap items-center justify-end gap-x-2 gap-y-1.5 border-t pt-1.5 sm:justify-between">
              {/* ⚠️ Ficaram os DOIS atalhos que ninguém descobre sozinho: a barra
                  `/` e o colar de print. O `⌘/Ctrl + ↵` saiu daqui e virou o
                  `title` do botão Enviar — ele é convenção de qualquer caixa de
                  texto, e com o mesmo peso dos outros dois roubava a atenção de
                  quem precisava ser anunciado. Três dicas com o mesmo peso é
                  nenhuma dica.
                  ⚠️ O que NÃO pode sair: recurso que só existe para quem foi
                  avisado é recurso que metade do time nunca usa — e aqui o custo
                  disso é a frase ser redigitada diferente a cada vez, que é o
                  problema inteiro. O `/` vem na frente por ser o de maior uso. */}
              <div className="hidden min-w-0 items-center gap-1.5 overflow-hidden text-[10px] text-muted-foreground/70 sm:flex">
                <kbd className="rounded border bg-background px-1 py-px font-mono text-[10px]">/</kbd>
                <span className="shrink-0">resposta pronta</span>
                <span className="mx-0.5 shrink-0 text-muted-foreground/40">·</span>
                <kbd className="shrink-0 rounded border bg-background px-1 py-px font-sans text-[10px]">⌘/Ctrl</kbd>
                <span className="shrink-0" aria-hidden="true">+</span>
                <kbd className="shrink-0 rounded border bg-background px-1 py-px font-sans text-[10px]">V</kbd>
                <span className="truncate">cola print</span>
              </div>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
                {perto && (
                  <span className={`text-[10px] tabular-nums ${
                    texto.length >= 4096 ? "text-red-500" : "text-amber-500"}`}>
                    {texto.length}/4096
                  </span>
                )}
                {/* Anexo e microfone: a janela está aberta, então o WhatsApp
                    inteiro está disponível — limitar a atendimento a texto é
                    desperdiçar o canal. */}
                <input ref={arquivoRef} type="file" className="hidden"
                       accept="image/*,application/pdf,text/plain"
                       onChange={async (e) => {
                         const escolhido = e.target.files?.[0];
                         e.target.value = "";
                         const f = escolhido && ehImagem(escolhido)
                           ? await prepararImagem(escolhido) : escolhido;
                         // ⚠️ Também passa pela prévia. Escolher arquivo erra
                         // igual a gravar: é um clique numa lista de nomes
                         // parecidos, e o print errado sai antes de a pessoa
                         // ver o que mandou. Só o `image (1).png` na conversa
                         // já contou essa história.
                         if (f) setPrevia({ arquivo: f, url: URL.createObjectURL(f), som: false });
                       }} />
                <GerenciadorDeRespostas lista={respostas.data ?? []} aoUsar={colarResposta} />
                <Button size="sm" variant="outline" className="h-8 w-8 p-0"
                        title="Enviar foto ou documento"
                        disabled={enviarMidia.isPending || gravando || !!previa}
                        onClick={() => arquivoRef.current?.click()}>
                  {enviarMidia.isPending
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <Paperclip className="h-3.5 w-3.5" />}
                </Button>
                <Button size="sm" variant="outline"
                        className={`h-8 gap-1.5 ${gravando ? "border-red-500/50 text-red-500" : "w-8 p-0"}`}
                        // ⚠️ "Parar", não "Parar e enviar": parar leva à prévia.
                        title={gravando ? "Parar" : "Gravar áudio"}
                        disabled={enviarMidia.isPending || !!previa}
                        onClick={gravar}>
                  {gravando
                    ? <><Square className="h-3.5 w-3.5 fill-current" /> Parar</>
                    : <Mic className="h-3.5 w-3.5" />}
                </Button>

                {/* ⚠️ Agendar só existe com texto escrito: um agendamento
                    vazio não é nada, e o botão aceso sem conteúdo convida ao
                    clique que não faz nada. */}
                <Button size="sm" variant="outline" className="h-8 gap-1.5"
                        disabled={!texto.trim() || agendar.isPending}
                        onClick={() => {
                          // Sugestão de horário: uma hora à frente, ou o fim da
                          // janela quando falta menos que isso.
                          const daquiUmaHora = Date.now() + 3_600_000;
                          const limite = c.janela_ate ? new Date(c.janela_ate).getTime() : 0;
                          setQuando(paraInput(new Date(Math.min(daquiUmaHora, limite - 60_000))));
                          setVerAgendar((v) => !v);
                        }}>
                  <CalendarClock className="h-3.5 w-3.5" /> Agendar
                </Button>
                {/* ⚠️ O atalho de envio mora AQUI, no `title`, e não mais na
                    barra de dicas: é nesta tecla que a pessoa olha quando se
                    pergunta como manda. */}
                <Button size="sm" className="h-8 gap-1.5" title="Enviar — Enter (Shift + Enter quebra linha)"
                        disabled={!texto.trim() || responder.isPending} onClick={enviar}>
                  {responder.isPending
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <Send className="h-3.5 w-3.5" />}
                  Enviar
                </Button>
              </div>
            </div>

            {verAgendar && (
              <div className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2">
                <span className="text-[11px] text-muted-foreground">enviar em</span>
                <Input type="datetime-local" value={quando}
                       onChange={(e) => setQuando(e.target.value)}
                       /* ⚠️ O `max` é o fim da janela, não uma data qualquer.
                          Depois dela a Meta recusa com 131047, e um agendamento
                          que nasce condenado é pior que nenhum: quem marcou vai
                          embora achando que está resolvido. */
                       min={paraInput(new Date(Date.now() + 60_000))}
                       max={c.janela_ate ? paraInput(new Date(new Date(c.janela_ate).getTime() - 60_000)) : undefined}
                       className="h-8 w-full text-xs sm:w-[13rem]" />
                <Button size="sm" className="h-8 gap-1.5"
                        disabled={!quando || agendar.isPending}
                        onClick={() => {
                          const iso = paraIso(quando);
                          if (c.janela_ate && new Date(iso) >= new Date(c.janela_ate)) {
                            toast.error("Esse horário já está fora da janela de 24 h.");
                            return;
                          }
                          agendar.mutate({ wa_id: c.wa_id, numero_id: c.numero_id, texto: texto.trim(), enviar_em: iso }, {
                            onSuccess: () => {
                              setTexto(""); setVerAgendar(false);
                              toast.success(`Agendada para ${hora(iso)}`);
                            },
                            onError: (e) => toast.error((e as Error).message),
                          });
                        }}>
                  {agendar.isPending
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <CalendarClock className="h-3.5 w-3.5" />}
                  Confirmar
                </Button>
                <span className="text-[10px] text-muted-foreground">
                  até {c.janela_ate ? hora(c.janela_ate) : "—"} (fim da janela)
                </span>
              </div>
            )}
          </div>
        ) : (
          /* ⚠️ Sem campo de texto quando a janela fechou. Deixá-lo ali, para
             falhar no clique, é pior do que não ter: a pessoa escreve a
             resposta inteira antes de descobrir que não vai. */
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
            <div className="flex items-start gap-2">
              <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center
                               rounded-full bg-amber-500/10">
                <AlertTriangle className="h-3 w-3 text-amber-500" />
              </span>
              <div className="min-w-0 space-y-1">
                <p className="text-[11px] font-medium text-amber-500">
                  Janela de 24 h fechada — não dá para responder por aqui
                </p>
                <p className="flex items-center gap-1.5 text-[10px] text-muted-foreground/80">
                  <Lock className="h-3 w-3 shrink-0" />
                  Reabre quando o cliente escrever de novo.
                </p>
              </div>
            </div>
            {/* ⚠️ (23/11/2026) Com a janela fechada só template aprovado chega
                ao cliente. O modelo de retomada devolve a conversa: o cliente
                toca "Podemos sim" e a janela abre. Uma vez por dia por
                conversa (o servidor recusa a segunda). */}
            {modelosDoNumero.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-amber-500/20 pt-2.5">
                {modelosDoNumero.map((m) => (
                  <Button key={m.codigo} size="sm" variant="outline" className="h-8 gap-1.5"
                          title={textoDoModelo(m, primeiroNome(c.cliente ?? c.nome_whatsapp))}
                          disabled={enviarModelo.isPending}
                          onClick={async () => {
                            if (!(await confirmar({
                              titulo: `${m.rotulo}?`,
                              mensagem: textoDoModelo(m, primeiroNome(c.cliente ?? c.nome_whatsapp)),
                              confirmar: "Enviar",
                            }))) return;
                            if (!(await podeEnviar())) return;
                            enviarModelo.mutate(
                              { wa_id: c.wa_id, numero_id: c.numero_id, modelo: m.codigo,
                                nome: c.cliente ?? c.nome_whatsapp },
                              { onSuccess: () => toast.success("Enviado"),
                                onError: (e) => toast.error((e as Error).message) });
                          }}>
                    {enviarModelo.isPending
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <Send className="h-3.5 w-3.5" />}
                    {m.rotulo}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
      </CarboCardContent>
      {comMotivo.dialogo}
    </CarboCard>
  );
}

/**
 * Quem recebe o aviso de mensagem nova.
 *
 * ⚠️ A lista NASCE VAZIA e ninguém é avisado até alguém marcar. É a mesma
 * escolha do `meta_status` e do `CRON_SECRET`: a ausência fecha. O contrário —
 * avisar todo mundo por padrão — foi o que estava no ar por algumas horas hoje,
 * e vira ruído no dia em que os clientes começarem a responder de verdade.
 * Aviso ruidoso treina a equipe a ignorar o sininho, que é o oposto do que ele
 * existe para fazer.
 */
function QuemRecebe({ aoFechar }: { aoFechar: () => void }) {
  const { data: pessoas, isLoading, error } = useNotificaveis();
  const marcar = useMarcarNotificado();
  const [busca, setBusca] = useState("");

  const lista = pessoas ?? [];
  const ligados = lista.filter((p) => p.recebe).length;
  const filtradas = useMemo(() => {
    const alvo = normalizar(busca.trim());
    if (!alvo) return lista;
    return lista.filter((p) => normalizar(p.full_name ?? "").includes(alvo));
  }, [lista, busca]);

  return (
    <CarboCard className="mb-3">
      <CarboCardContent className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <BellRing className="h-4 w-4" /> Quem recebe o aviso
            </h3>
            <p className="mt-0.5 max-w-xl text-[11px] text-muted-foreground">
              {ligados === 0
                ? "Ninguém marcado — o aviso não sai para ninguém."
                : `${ligados} ${ligados === 1 ? "pessoa marcada" : "pessoas marcadas"}.`}
            </p>
          </div>
          <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={aoFechar}>
            <X className="h-3.5 w-3.5" /> Fechar
          </Button>
        </div>

        {error && (
          <p className="mt-3 flex items-start gap-1.5 text-xs text-red-500">
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
            Não consegui carregar: {(error as Error).message}
          </p>
        )}

        {!error && (
          <>
            <div className="relative mt-3 max-w-xs">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={busca} onChange={(e) => setBusca(e.target.value)}
                     placeholder="Buscar pessoa…" className="h-8 pl-7 text-xs" />
            </div>

            {isLoading ? (
              <p className="mt-3 text-xs text-muted-foreground">Carregando…</p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {filtradas.map((p) => (
                  <button
                    key={p.user_id} type="button"
                    disabled={marcar.isPending}
                    onClick={() => marcar.mutate(
                      { user_id: p.user_id, recebe: !p.recebe },
                      { onError: (e) => toast.error((e as Error).message) },
                    )}
                    className={`flex items-center gap-2 rounded-md border p-2 text-left transition-colors disabled:opacity-60 ${
                      p.recebe ? "border-carbo-green/50 bg-carbo-green/5"
                               : "border-transparent hover:border-border hover:bg-muted/40"}`}>
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                      p.recebe ? "border-carbo-green/50 bg-carbo-green/20 text-emerald-500"
                               : "border-border"}`}>
                      {p.recebe && <Check className="h-3 w-3" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium">
                        {p.full_name ?? "sem nome"}
                      </span>
                      <span className="block truncate text-[10px] text-muted-foreground">
                        {p.recebe ? "recebe o aviso" : "não recebe"}
                      </span>
                    </span>
                  </button>
                ))}
                {filtradas.length === 0 && (
                  <p className="text-xs text-muted-foreground">Ninguém com esse nome.</p>
                )}
              </div>
            )}
          </>
        )}
      </CarboCardContent>
    </CarboCard>
  );
}

/**
 * A linha da lista de conversas.
 *
 * ⚠️ `memo` com comparador EXPLÍCITO, nunca o raso. O raso não serviria aqui:
 * o `useConversas` remonta as conversas a cada refetch e a cada evento do
 * Realtime, devolvendo OBJETOS NOVOS com o mesmo conteúdo — `prev.c !== next.c`
 * seria sempre verdade, e as 241 linhas se redesenhariam inteiras a cada
 * mensagem que chega e a cada tecla digitada na busca.
 *
 * A comparação é pelo que a linha REALMENTE desenha: campo que ela não mostra
 * pode mudar à vontade sem custar repaint nenhum.
 *
 * ⚠️ Campo NOVO na linha entra AQUI junto. Esquecer é a falha silenciosa deste
 * padrão — a linha simplesmente para de atualizar aquele dado, sem erro, e o
 * sintoma (um nome velho na lista e o certo dentro da conversa) parece defeito
 * de cache do banco.
 */
/**
 * O card do pedido — O MESMO da Esteira, aberto aqui dentro.
 *
 * Quem atende quase sempre precisa ver o pedido antes de responder. Antes, o
 * chip mandava para `/ecommerce/esteira` e a pessoa tinha de achar o card no
 * meio do quadro — e nem isso acontecia: o link ia com `?pedido=`, e a Esteira
 * só lê `?card=`. Ela abria na home do quadro e o card não abria, sem erro
 * nenhum. É a armadilha que já estava escrita no CLAUDE.md, cometida de novo.
 *
 * ⚠️ Mas trocar o nome do parâmetro NÃO era a correção certa: mandar quem está
 * atendendo para outra tela é convite a abandonar o atendimento pela metade, e
 * a volta depende de um `?voltar=` que só a Esteira sabe montar. O card vem
 * para cá.
 *
 * ⚠️ E é o componente `Detalhe` da PRÓPRIA Esteira, importado, nunca uma
 * segunda versão dele. Duas cópias divergiriam em silêncio — a doença do
 * `quotePdf.ts` do `mkt`, que passou meses mostrando outro PDF e ninguém viu,
 * porque divergir não dá erro: dá dois cards diferentes sobre o mesmo pedido.
 */
function CardDoPedido({ blingId, onClose }: { blingId: number; onClose: () => void }) {
  const { data: row, isLoading, error } = useEsteiraPedido(blingId);
  const { data: avisos } = useAvisosDoPedido([blingId]);
  const { data: templates } = useTemplatesMsg();
  /* Um código só, e só depois que a linha chegou — `useRastreios` já sai
     desligado com a lista vazia. */
  const { data: mapaRastreio } = useRastreios(row?.rastreio ? [row.rastreio] : []);

  if (row) {
    return (
      <Detalhe row={row} rastreio={row.rastreio ? mapaRastreio?.get(row.rastreio) : undefined}
               avisos={avisos} templates={templates} onClose={onClose} />
    );
  }

  /* ⚠️ Carregando, erro e "não está na esteira" são TRÊS respostas, e a tela
     diz qual é. Colapsá-las num diálogo vazio repetiria o defeito que acabou
     de ser corrigido: o clique "não faz nada", e quem clicou não sabe se o
     pedido sumiu, se a consulta falhou ou se é para esperar. */
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="w-[min(28rem,calc(100vw-2rem))] max-w-none">
        <DialogHeader>
          <DialogTitle className="font-mono text-base">#{blingId}</DialogTitle>
        </DialogHeader>
        {isLoading ? (
          <p className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando o pedido…
          </p>
        ) : error ? (
          <p className="flex items-start gap-1.5 py-4 text-xs text-red-500">
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
            Não consegui carregar: {(error as Error).message}
          </p>
        ) : (
          <div className="py-4 text-xs text-muted-foreground">
            <p className="flex items-start gap-1.5 text-amber-500">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
              Este pedido não está na Esteira do On-line.
            </p>
            {/* ⚠️ Dizer POR QUÊ, porque os motivos pedem ações diferentes: o
                aviso é gravado com o `bling_id` no instante do envio, e o
                pedido pode ter saído da esteira depois (venda de balcão, que a
                esteira não mostra) ou nunca ter chegado ao Bling. */}
            <p className="mt-2 leading-relaxed text-muted-foreground/80">
              Venda fora do canal on-line ou ainda não chegou ao Bling.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Etiquetas visíveis na linha da lista; o resto vira "+N". */
const MAX_TAGS_LINHA = 3;

const LinhaDaConversa = memo(function LinhaDaConversa({ c, selecionada, comBusca, onAbrir, atendendo, destaque }: {
  c: Conversa; selecionada: boolean; comBusca: boolean; onAbrir: (wa_id: string) => void;
  /** Primeiro nome de quem está escrevendo/respondendo AGORA (outra pessoa). */
  atendendo?: string | null;
  /** A conversa tem recado em destaque ("não conduzir"). */
  destaque?: boolean;
}) {
  const nivelC = nivelDaJanela(c.janela_ate);
  const tomC = TOM_JANELA[nivelC];
  const abertoC = janelaAberta(c.janela_ate);
  /* "Não respondida" engrossa nome e prévia — a mesma gramática do WhatsApp.
     Sai de `aguardando`, que já é a conta do banco.
     ⚠️ Marcada Aguardando NÃO é "não respondida" (20261254: só muda à mão), nem
     quando o cliente manda o que se esperava — a aba "Abertas" e a
     bolinha do menu também não a contam. O contador aparece, em violeta: chegou
     coisa do cliente, mas a decisão continua sendo de quem marcou. */
  const emAguardo = c.status === "aguardando";
  /* ⚠️ Desde 20261256 o negrito é NÃO LIDA (do time), não "sem resposta":
     ler tira o negrito e a conversa continua na fila. Sem a leitura carregada
     (`nao_lida` ausente), a regra antiga. */
  const naoRespondida = c.nao_lida ?? (c.aguardando > 0 && !emAguardo);
  /* ⚠️ O segundo nome só aparece com BUSCA ativa: é ele que explica por que a
     linha casou (a busca olha os dois nomes). Fora da busca era uma terceira
     linha permanente para um dado que o cabeçalho da conversa já mostra. */
  const mostrarApelido = comBusca && !!c.nome_whatsapp;

  return (
    <button type="button" onClick={() => onAbrir(c.wa_id)}
            data-conversa={c.wa_id} aria-current={selecionada ? "true" : undefined}
            className={`relative w-full border-b border-border/60 px-3 py-2.5 text-left
                        transition-colors last:border-b-0 ${
              selecionada
                ? "bg-muted/60 before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-carbo-green before:content-['']"
                : c.retomar_vencida ? "bg-amber-500/[0.06] hover:bg-amber-500/10" : "hover:bg-muted/30"}`}>
      <div className="flex items-start gap-3">

        {/* ⚠️ Sem avatar na LISTA (05/12/2026, dono do processo): a Cloud API
            não dá a foto do cliente, e a bolinha com a inicial só gastava
            ~50 px de uma coluna de 320 — o espaço foi para o nome e as
            etiquetas. No cabeçalho e no painel do contato ela continua. */}
        {/* ⚠️ NÃO existe mais trilho direito. A hora morava numa coluna fixa à
            direita, e ela custava aquela largura em TODA linha — inclusive nas
            que não tinham nada para pôr ali. Com a hora aqui dentro, no topo,
            os chips de baixo ganharam a faixa inteira e pararam de quebrar em
            duas linhas. É o desenho do pacote do /atendimento, e o motivo é o
            mesmo: numa coluna de 320px, coluna fixa é largura que some. */}
        <div className="min-w-0 flex-1">

          {/* ── Nome · relógio da janela · hora ─────────────────────────────
              ⚠️ São DOIS tempos e eles não são a mesma coisa: `faltaDaJanela` é
              quanto ainda dá para responder (some quando fecha, e vira
              cadeado); `hora` é quando foi a última mensagem. Confundi-los faz
              alguém achar que tem seis horas para responder uma conversa de
              ontem. */}
          {/* ── Linha 1: nome · relógio da janela · ESTADO · contador ──────────
              ⚠️ São DOIS tempos e eles não são a mesma coisa: `faltaDaJanela` é
              quanto ainda dá para responder (some quando fecha, e vira
              cadeado); `hora` é quando foi a última mensagem.
              O estado mora à DIREITA do nome, como no ChatGuru (05/12/2026,
              dono do processo): é a primeira coisa que o olho procura na fila. */}
          <div className="flex items-center gap-1.5">
            {c.retomar_vencida && (
              <Pin className="h-3 w-3 shrink-0 text-amber-500" aria-label="Retomar contato" />
            )}
            <span className={`min-w-0 truncate text-[13px] leading-tight ${
              naoRespondida ? "font-semibold text-foreground"
                            : "font-medium text-foreground/90"}`}>
              {c.cliente ?? c.wa_id}
            </span>

            {abertoC ? (
              /* ⚠️ `folgada` fica CINZA, não verde: trinta relógios verdes
                 ensinam a ignorar a cor justamente antes de ela ficar
                 vermelha. */
              <span title={`Janela de 24 h fecha em ${faltaDaJanela(c.janela_ate)}`}
                    className={`shrink-0 text-[10px] leading-none tabular-nums ${
                      nivelC === "folgada" ? "text-muted-foreground/70"
                                           : `${tomC.texto} font-semibold`}`}>
                {faltaDaJanela(c.janela_ate)}
              </span>
            ) : (
              <Lock className="h-3 w-3 shrink-0 text-muted-foreground/50"
                    aria-label="Janela de 24 h fechada" />
            )}

            <span className="ml-auto flex shrink-0 items-center gap-1">
              {c.status && (
                <span className={`whitespace-nowrap rounded border px-1.5 text-[9px]
                                  font-semibold uppercase leading-[15px] tracking-wide
                                  ${STATUS[c.status].classe}`}>
                  {STATUS[c.status].rotulo}
                </span>
              )}
              {/* ⚠️ A bolinha é de NÃO LIDA (03/12/2026, dono do processo): lida,
                  ela some — a conversa continua na fila pelo estado e pela aba.
                  Violeta = o cliente escreveu depois do Aguardando. */}
              {c.aguardando > 0 && (c.nao_lida ?? true) && (
                <span title={emAguardo ? "O cliente escreveu depois do Aguardando" : undefined}
                      className={`flex h-[1.05rem] min-w-[1.05rem] items-center justify-center
                                 rounded-full px-1 text-[10px] font-semibold
                                 leading-none tabular-nums text-background ${
                                   emAguardo ? "bg-violet-500" : "bg-amber-500"}`}>
                  {c.aguardando}
                </span>
              )}
              {c.aguardando === 0 && c.nao_lida && (
                <span title="Marcada como não lida"
                      className="h-2.5 w-2.5 rounded-full bg-carbo-green" />
              )}
            </span>
          </div>

          {/* ── Linha 2: prévia · hora ─────────────────────────────────────── */}
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
            <p className={`flex min-w-0 flex-1 items-center gap-1 text-xs leading-snug ${
              naoRespondida ? "text-foreground/75" : "text-muted-foreground"}`}>
              {c.parece_encerrada && (
                <Sparkles className="h-3 w-3 shrink-0 text-emerald-500"
                          aria-label={c.sugestao === "automatica" ? "Parece resposta automática" : "Parece só um agradecimento"} />
              )}
              {c.ultima_direcao === "saida" && (
                <span className="shrink-0 text-muted-foreground/60">você:</span>
              )}
              {/* ⚠️ A prévia diz o que É: `unsupported` não tem arquivo. */}
              <span className="truncate">
                {c.ultima_texto
                  ?? (c.ultima_tipo === "unsupported"
                        ? "(não entregue pelo WhatsApp)"
                        : `(${(NOME_MIDIA[c.ultima_tipo] ?? "arquivo").toLowerCase()})`)}
              </span>
            </p>
            <span className="shrink-0 text-[10px] leading-none tabular-nums text-muted-foreground/60">
              {hora(c.ultima_em)}
            </span>
          </div>

          {mostrarApelido && (
            <p className="mt-0.5 truncate text-[10px] text-muted-foreground/60">
              no WhatsApp: {c.nome_whatsapp}
            </p>
          )}

          {/* ── Linha 3: etiquetas · dono ─────────────────────────────────────
              ⚠️ ALTURA FIXA e numa linha só, com ou sem etiqueta: a lista não
              pula de tamanho de uma conversa para outra (05/12/2026, dono do
              processo). Até TRÊS etiquetas; passou, "+N" e o resto aparece ao
              passar o mouse. Quem encolhe é a etiqueta, nunca o dono. */}
          <div className="mt-1 flex h-4 min-w-0 items-center gap-1 overflow-hidden">
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
              {c.retomar_dia && (
                <span title="Retomar contato"
                      className={`flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 text-[9px] leading-[13px] ${
                        c.retomar_vencida
                          ? "border-amber-500/50 bg-amber-500/15 font-semibold text-amber-600 dark:text-amber-400"
                          : "border-amber-500/30 text-amber-600/80 dark:text-amber-400/80"}`}>
                  <CalendarClock className="h-2.5 w-2.5" />
                  {c.retomar_vencida ? "Retomar" : `Retomar ${rotuloDoDiaRetomar(c.retomar_dia)}`}
                </span>
              )}
              {c.tags.slice(0, MAX_TAGS_LINHA).map((t) => (
                <span key={t.id} title={t.nome}
                      className={`min-w-0 max-w-[6rem] shrink truncate rounded-full border
                                  px-1.5 text-[9px] leading-[13px] ${
                        COR_TAG[t.cor] ?? COR_TAG.cinza}`}>
                  {t.nome}
                </span>
              ))}
              {c.tags.length > MAX_TAGS_LINHA && (
                <TooltipProvider delayDuration={150}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="shrink-0 rounded-full border border-border px-1 text-[9px]
                                       leading-[13px] text-muted-foreground">
                        +{c.tags.length - MAX_TAGS_LINHA}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="max-w-[16rem] text-xs">
                      {c.tags.slice(MAX_TAGS_LINHA).map((t) => t.nome).join(" · ")}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>

            {destaque && (
              <span data-linha-destaque title="Recado em destaque" className="shrink-0 text-red-500">
                <Pin className="h-3 w-3" />
              </span>
            )}
            {/* ⚠️ Quem está RESPONDENDO agora é um aviso passageiro e aparece AO LADO
                do responsável, nunca no lugar dele: o dono da conversa não muda. */}
            {atendendo && (
              <span data-linha-atendendo data-dica={`${atendendo} está respondendo agora`}
                    className="flex shrink-0 items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 text-[9px]
                               font-semibold leading-[13px] text-amber-700 dark:text-amber-300">
                <PenLine className="h-2.5 w-2.5" />
                {atendendo}
              </span>
            )}
            {c.responsavel_nome ? (
              <span className="flex shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground/70">
                <UserCheck className="h-3 w-3" />
                {c.responsavel_nome.split(" ")[0]}
              </span>
            ) : (
              /* ⚠️ "sem dono" é DITO, não deixado em branco: vazio se lê como
                 "não carregou". */
              <span className="shrink-0 rounded border border-dashed border-border px-1
                               text-[9px] leading-[13px] text-muted-foreground/60">
                sem dono
              </span>
            )}
          </div>
        </div>
      </div>
    </button>
  );
}, (a, b) =>
  a.selecionada === b.selecionada
  && a.atendendo === b.atendendo
  && a.destaque === b.destaque
  && a.comBusca === b.comBusca
  && a.onAbrir === b.onAbrir
  && a.c.wa_id === b.c.wa_id
  && a.c.cliente === b.c.cliente
  && a.c.nome_whatsapp === b.c.nome_whatsapp
  && a.c.ultima_em === b.c.ultima_em
  && a.c.ultima_texto === b.c.ultima_texto
  && a.c.ultima_tipo === b.c.ultima_tipo
  && a.c.ultima_direcao === b.c.ultima_direcao
  && a.c.aguardando === b.c.aguardando
  && a.c.nao_lida === b.c.nao_lida
  && a.c.janela_ate === b.c.janela_ate
  && a.c.status === b.c.status
  && a.c.responsavel_nome === b.c.responsavel_nome
  && a.c.parece_encerrada === b.c.parece_encerrada && a.c.sugestao === b.c.sugestao
  && a.c.retomar_dia === b.c.retomar_dia && a.c.retomar_vencida === b.c.retomar_vencida
  && a.c.tags.map((t) => t.id).join("\u0000") === b.c.tags.map((t) => t.id).join("\u0000"));

/**
 * O painel do contato — a FONTE ÚNICA de quem é esta pessoa, e o que fazer com
 * esta conversa.
 *
 * ⚠️ Identidade e pedido moram AQUI, e por isso o cabeçalho da conversa não os
 * repete no `xl`. Nome, apelido do WhatsApp, telefone, estado e número do pedido
 * apareciam nos DOIS lugares — e informação duplicada em duas pilhas é
 * informação que divergiu no dia em que alguém mexeu numa delas. A regra é a
 * mesma do `quotePdf.ts` e da `bling2_esteira`: um lugar decide, o resto lê.
 *
 * ⚠️ E a condição de largura NÃO é estilo: este painel é `hidden … xl:flex` e a
 * terceira coluna do grid só existe a partir do `xl`. ABAIXO DE 1280 px ELE NÃO
 * EXISTE — por isso o cabeçalho esconde a identidade com `xl:hidden` em vez de
 * apagá-la, senão o nome do cliente sumiria em notebook de 1366.
 *
 * ⚠️ A ordem não é estética: identidade → ação → etiquetas → pedido. Quem abre o
 * painel está fazendo uma destas três coisas, nesta frequência: conferir com
 * quem está falando, mudar o estado do atendimento, ou achar o pedido. O PEDIDO
 * fica por último de propósito — ele leva para OUTRA tela, e o que leva embora
 * não pode ficar no caminho de quem ainda está atendendo.
 *
 * ⚠️ E NÃO há cabeçalho de seção em caixa alta. Havia QUATRO (`ATENDIMENTO`,
 * `RESPONSÁVEL`, `ETIQUETAS`, `PEDIDO`) para um a três controles cada, mais uma
 * caixa com borda dentro da primeira: mais moldura que conteúdo, e foi o que o
 * dono do processo chamou de "informação demais". Hoje quem separa é o
 * agrupamento — uma caixa para o que exige AÇÃO, e o resto em fluxo.
 *
 * ⚠️ O telefone fica GRANDE e selecionável, e NÃO é formatado: ele é o que se
 * copia para procurar no Bling, e máscara com espaços sobrevive à cópia e vira
 * busca que não acha. Por isso continuam existindo as DUAS coisas — o
 * `select-all` e o botão de copiar —, e o número NÃO virou um botão só:
 * envolvê-lo num `<button>` mataria a seleção à mão, que é o caminho que
 * funciona quando a API de clipboard é recusada (sem HTTPS, sem permissão) e
 * falha calada.
 *
 * ⚠️ Os botões de estado continuam sendo DOIS, e são os dois que uma pessoa
 * decide. `aberto` e `em_atendimento` saem de quem falou por último
 * (`statusEfetivo`, em `lib/conversas.ts`) e NÃO podem ganhar botão — status
 * manual brigando com a realidade é a doença conhecida dessas ferramentas, e
 * produz fila em que ninguém confia.
 */
const emReais = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * A COMPRA ORIGINAL, aberta no painel.
 *
 * O card já existia e dizia só `#26970326 · Entregue` — ou seja, dizia que
 * havia uma compra e não dizia QUAL. Quem atende uma oferta de recompra precisa
 * da resposta antes de escrever a primeira frase: oferecer o kit de 100ml a
 * quem comprou sachê é a única coisa que não pode acontecer nesta caixa.
 *
 * ⚠️ É a MESMA consulta do card grande (`useEsteiraPedido`), de propósito e não
 * por preguiça: duas leituras do mesmo pedido divergiriam no dia em que a
 * `bling2_esteira` mudasse — e divergir aqui não dá erro, dá dois cards
 * diferentes sobre a mesma compra, que é a doença do `quotePdf.ts` do `mkt`. O
 * cache do TanStack é por `["esteira-pedido", blingId]`, então abrir o card
 * grande depois NÃO custa uma segunda ida ao banco.
 *
 * ⚠️ E o "não está na esteira" é DITO em vez de o painel mostrar um pedido sem
 * itens. Ausência disfarçada de resposta é a doença do `Math.round` inventando
 * `×1`: card com zero itens lê-se como "comprou nada", e o que é verdade é que
 * a venda não é de canal on-line (balcão não entra na esteira) ou ainda não
 * chegou ao Bling.
 */
function CompraOriginal({ c, onVerPedido }: {
  c: Conversa; onVerPedido: (blingId: number) => void;
}) {
  const { data: row, isLoading, error } = useEsteiraPedido(c.bling_id);
  const itens = Array.isArray(row?.items) ? (row!.items as any[]) : [];

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-muted/40">
      {/* O cabeçalho continua sendo o BOTÃO que abre o card completo — mesmo
          alvo de clique de antes, mesma função. O que mudou é que ele deixou de
          ser a única coisa no cartão. */}
      <button type="button" onClick={() => onVerPedido(c.bling_id!)}
              className="flex w-full items-center gap-2.5 p-3 text-left transition-colors
                         hover:bg-carbo-green/5">
        <Package className="h-4 w-4 shrink-0 text-carbo-green" />
        {/* ⚠️ O NÚMERO vem primeiro e SOZINHO na linha principal. Com a palavra
            "Pedido" na frente ele saía cortado ("#26970326…") na largura real do
            painel — e número cortado é a mesma doença do dropdown do /vender que
            dizia só "Microdistribuidor R$ 11,50": identificador pela metade não
            identifica nada. A palavra desceu para o subtítulo, onde pode truncar
            sem custo.
            ⚠️ Só apareceu RENDERIZANDO: nem o `tsc` nem o build sabem onde o
            texto estoura. */}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-mono text-[13px] font-semibold
                           leading-tight tabular-nums text-carbo-green">
            #{c.bling_id}
          </span>
          <span className="block truncate text-[11px] text-muted-foreground">
            Pedido{c.sobre_a_etapa
              ? ` · ${NOME_ETAPA[c.sobre_a_etapa] ?? c.sobre_a_etapa}`
              : ""}
          </span>
        </span>
        <Maximize2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </button>

      {/* ⚠️ Carregando, falha e "não está na esteira" são TRÊS respostas, e as
          três aparecem. Colapsá-las em nada faria o painel ficar idêntico ao de
          uma conversa sem pedido — e as ações são opostas. */}
      {isLoading && (
        <p className="flex items-center gap-1.5 border-t border-border px-3 py-2
                      text-[11px] text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" /> Carregando a compra…
        </p>
      )}

      {!isLoading && error && (
        <p className="flex items-start gap-1.5 border-t border-border px-3 py-2
                      text-[11px] text-red-500">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
          Não consegui ler a compra: {(error as Error).message}
        </p>
      )}

      {!isLoading && !error && !row && (
        <p className="flex items-start gap-1.5 border-t border-border px-3 py-2
                      text-[11px] text-amber-500">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
          Fora da Esteira do On-line: venda não on-line ou ainda não no Bling.
        </p>
      )}

      {row && (
        <div className="border-t border-border">
          {/* Valor e data: as duas perguntas que vêm antes de "o que foi". */}
          <div className="flex items-baseline justify-between gap-2 px-3 py-2">
            <span className="text-[13px] font-semibold tabular-nums">
              {emReais(row.total ?? 0)}
            </span>
            {/* ⚠️ A DATA, e o canal só no `title`. Os dois na mesma linha
                davam "28/06/2026 · Nuvem…" na largura real do painel — e canal
                cortado não identifica canal nenhum. Quem compra o canal inteiro
                é o card grande, a um clique daqui. */}
            <span className="shrink-0 text-[10px] text-muted-foreground"
                  title={row.canal ?? undefined}>
              {row.data_pedido ? diaEmSP(row.data_pedido) : "—"}
            </span>
          </div>

          {/* ⚠️ Os ITENS são o motivo desta seção existir, e o nome vem
              INTEIRO: `break-words`, nunca `truncate`. "CarboZé Kit 5 Frascos
              100ml" cortado em "CarboZé Kit 5 Fras…" tira exatamente a parte que
              decide qual checkout oferecer. Em painel estreito, duas linhas
              custam 14px e um nome pela metade custa a venda errada. */}
          {itens.length > 0 ? (
            <ul className="space-y-1.5 border-t border-border px-3 py-2">
              {itens.map((it, i) => (
                <li key={i} className="flex items-start gap-1.5 text-[11px] leading-snug">
                  <span className="shrink-0 font-semibold tabular-nums text-carbo-green">
                    {it?.quantidade ?? it?.quantity ?? 1}×
                  </span>
                  <span className="min-w-0 break-words text-foreground/90">
                    {it?.descricao ?? it?.name ?? "Produto"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            /* O pedido existe na esteira e veio sem item — é o caso do ramo do
               Bling 1, que não tem `raw_detalhe`. Dizer isso é diferente de não
               mostrar nada. */
            <p className="border-t border-border px-3 py-2 text-[10px] text-muted-foreground">
              Os itens deste pedido não vieram no espelho do Bling.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Os atalhos de checkout.
 *
 * ⚠️ São COPIAR, nunca enviar. A oferta termina em "Bora repor?" sem link
 * porque é uma pessoa que decide o preço de cada conversa; um botão que
 * DISPARASSE o link daqui tiraria dela a última conferência antes de o cliente
 * receber um desconto que ninguém autorizou. Copiar põe o link no cursor e
 * deixa o gesto de mandar onde ele já estava.
 *
 * ⚠️ E a cópia tem RESERVA, porque ela falha calada sem HTTPS ou sem permissão:
 * o `↗` abre o checkout e o endereço fica na barra do navegador. Sem essa
 * segunda porta, o atalho viraria um botão que às vezes não faz nada — que é
 * pior que atalho nenhum, porque ninguém descobre que não funcionou.
 */
function AtalhosDeCheckout() {
  const copiar = (url: string, oque: string) => {
    navigator.clipboard?.writeText(url)
      .then(() => toast.success(`${oque} copiado`))
      .catch(() => toast.error("Não consegui copiar — abra pelo ↗ e copie da barra do navegador."));
  };

  return (
    <div className="space-y-2">
      {/* ⚠️ Esta seção TEM cabeçalho, e é a única do painel que tem. As outras
          se nomeiam sozinhas (um chip de etiqueta é uma etiqueta); três pares de
          preço e link, sem título, leem-se como preços DESTA compra — que é
          exatamente a leitura que não pode acontecer num painel que mostra a
          compra original logo acima. */}
      <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
        <Link2 className="h-3 w-3 shrink-0" /> Links de checkout
      </p>

      {CHECKOUTS.map((k) => (
        <div key={k.kit} className="overflow-hidden rounded-lg border border-border bg-muted/40">
          <p className="truncate border-b border-border px-2.5 py-1.5 text-[11px]
                        font-semibold text-foreground" title={k.kit}>
            {k.curto}
          </p>
          <ul>
            {k.links.map((l) => (
              <li key={l.url}
                  className="flex items-center gap-1.5 border-b border-border/50 px-2.5 py-1.5
                             last:border-b-0">
                {/* ⚠️ A URL NÃO aparece. Ela saía truncada (`payt.site/6m…`),
                    que é um endereço pela metade — e ninguém digita um link do
                    Payt olhando: quem usa isto clica em copiar. Cada linha
                    ganhou metade da altura, e seis linhas num painel estreito é
                    a diferença entre caber e rolar.
                    ⚠️ A reserva para quando a área de transferência falha (sem
                    HTTPS, sem permissão) é o `↗`: abre o checkout e o endereço
                    fica na barra do navegador, de onde dá para copiar. */}
                <span className="min-w-0 flex-1 truncate text-[11px] leading-tight
                                 text-foreground/90">
                  {l.rotulo}
                </span>
                <span className="shrink-0 text-[11px] font-semibold tabular-nums">
                  {emReais(l.preco)}
                </span>
                <button type="button" onClick={() => copiar(l.url, `Link ${l.rotulo}`)}
                        title={`Copiar o link de ${k.kit} — ${l.rotulo}`}
                        aria-label={`Copiar o link de ${k.kit} — ${l.rotulo}`}
                        className="shrink-0 rounded-sm p-1 text-muted-foreground
                                   transition-colors hover:text-carbo-green">
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <a href={l.url} target="_blank" rel="noreferrer"
                   title={`Abrir o checkout de ${k.kit} — ${l.rotulo}`}
                   aria-label={`Abrir o checkout de ${k.kit} — ${l.rotulo}`}
                   className="shrink-0 rounded-sm p-1 text-muted-foreground
                              transition-colors hover:text-carbo-green">
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function PainelContato({ c, meuId, onVerPedido }: {
  c: Conversa; meuId: string | null; onVerPedido: (blingId: number) => void;
}) {
  const definirStatus = useDefinirStatus();
  const comMotivo = useResolverConversa();
  const { data: opTab } = useOpcoesTabulacao();
  const resolvida = c.status === "resolvido";
  const { data: tab } = useTabulacaoDaConversa(c.numero_id, c.wa_id, !!opTab?.ativo && resolvida);
  const [classificando, setClassificando] = useState(false);
  const definirResponsavel = useDefinirResponsavel();
  const { data: atendentes } = useAtendentes();
  /* ⚠️ O seletor de responsável é o caminho DE EXCEÇÃO e fica fechado. Ele e o
     botão "Assumir" eram dois controles de largura cheia, empilhados, para a
     MESMA decisão — e o dropdown dizia "— sem responsável —" ao lado de um botão
     que dizia "Assumir esta conversa". Aberto só sob demanda, o repouso tem um
     gesto só e o rótulo "Passar para" devolve sentido único ao `Sem
     responsável`, que é a opção de REMOVER o dono, não o estado da conversa. */
  const [verResponsavel, setVerResponsavel] = useState(false);
  const { data: naoContatar } = useNaoContatar(c.wa_id);
  const marcarNaoContatar = useMarcarNaoContatar();
  const [confirmarParar, setConfirmarParar] = useState(false);

  const souEu = !!meuId && c.responsavel === meuId;

  /* ⚠️ Só quando ACRESCENTA. Imprimir o mesmo nome duas vezes gasta uma linha e
     faz o painel parecer com defeito. */
  const outroNome =
    c.nome_whatsapp && c.nome_whatsapp !== c.cliente ? c.nome_whatsapp : null;

  /* O primeiro nome de quem já atende, para o BOTÃO poder dizer de quem se está
     assumindo. Sem isso, com o seletor fechado, o painel em repouso não diria o
     nome do dono em lugar nenhum — e "quem está com isto" é a pergunta que faz
     alguém assumir ou não. Primeiro nome só, como na lista da esquerda: o nome
     inteiro estoura um controle de ~16rem e sai cortado. */
  const donoPrimeiroNome = c.responsavel_nome
    ? c.responsavel_nome.trim().split(" ")[0]
    : null;


  /* Copiar COMPLEMENTA a seleção, não substitui: sem HTTPS ou sem permissão a
     API falha calada, e o `select-all` continua sendo o caminho. */
  const copiarNumero = () => {
    navigator.clipboard?.writeText(c.wa_id)
      .then(() => toast.success("Número copiado"))
      .catch(() => toast.error("Não consegui copiar — selecione e copie à mão."));
  };

  return (
    <CarboCard className="hidden min-h-0 xl:flex xl:flex-col">
      <CarboCardContent className="min-h-0 flex-1 space-y-3 overflow-y-auto p-0">

        {/* ── Identidade ──────────────────────────────────────────────────
            ⚠️ `sticky`: o painel rola quando a conversa tem muitas etiquetas, e
            o número é justamente o que se quer alcançar em qualquer ponto da
            rolagem.

            ⚠️ E ALINHADA À ESQUERDA, não centralizada. Centralizado, o avatar de
            64px mais nome, apelido, telefone e selo empilhados consumiam ~190px
            de altura antes do primeiro botão — as ações caíam abaixo da dobra em
            telas de 768px, que é o que o comentário antigo deste componente
            prometia evitar e o layout fazia. Avatar de 44px ao lado do nome
            custa 44px e diz a mesma coisa. */}
        <div className="sticky top-0 z-10 space-y-2 border-b border-border
                        bg-background/95 px-4 pb-3 pt-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center
                             rounded-full border border-carbo-green/30 bg-carbo-green/5
                             text-[15px] font-semibold uppercase text-carbo-green">
              {inicialDe(c.cliente, c.wa_id)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold leading-tight">
                {c.cliente ?? "Sem nome"}
              </p>
              {outroNome && (
                <p className="truncate text-[11px] leading-tight text-muted-foreground">
                  no WhatsApp: {outroNome}
                </p>
              )}
            </div>
          </div>

          {/* O telefone como OBJETO de cópia: pílula + botão. Sem máscara, porque
              é ele que se cola na busca do ERP. ⚠️ A pílula NÃO é um botão (ver o
              doc acima): o `select-all` tem de continuar funcionando. */}
          <div className="flex items-center gap-1 rounded-md border border-border
                          bg-muted/40 px-2 py-1">
            <span className="min-w-0 flex-1 select-all font-mono text-[15px]
                             tracking-tight tabular-nums text-foreground">
              {c.wa_id}
            </span>
            <button type="button" onClick={copiarNumero} title="Copiar número"
                    aria-label="Copiar número"
                    className="shrink-0 rounded-sm p-1 text-muted-foreground
                               transition-colors hover:text-carbo-green">
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="space-y-3 px-4 pb-4">

          {/* ── O que exige AÇÃO ────────────────────────────────────────────
              Uma caixa, sem cabeçalho. Ela era uma seção com título em caixa
              alta MAIS uma caixa com borda por dentro MAIS um segundo título em
              caixa alta para o responsável: três molduras para quatro controles.
              O que diz "isto é acionável" é o fundo, não o texto. */}
          <div className="space-y-2.5 rounded-lg border border-border bg-muted/40 p-3">

            {/* ⚠️ O estado é a PRIMEIRA linha da caixa de ação, e não um selo
                solto junto da identidade. Colado nos botões, ele lê como "é
                isto, e aqui se muda"; colado no nome, lia como um terceiro
                atributo do contato — e o contato não tem estado, a conversa tem.

                ⚠️ E status nulo é DITO. Em branco ele ficava igual a "não
                carregou"; "Sem pendência" é o mesmo rótulo que o agrupamento da
                lista já usa para `status === null`, então os dois contam a mesma
                história. */}
            <div className="flex items-center">
              {c.status ? (
                <span className={`inline-flex items-center rounded-md border px-2 py-0.5
                                  text-[10px] font-medium ${STATUS[c.status].classe}`}>
                  {STATUS[c.status].rotulo}
                </span>
              ) : (
                <span className="inline-flex items-center rounded-md border border-dashed
                                 border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                  Sem pendência
                </span>
              )}
            </div>

            {/* ⚠️ Só DOIS botões, e são os dois status que uma pessoa decide.
                "Aberto" e "Em atendimento" não têm botão de propósito: eles saem
                de quem falou por último, e um botão para eles seria um jeito de
                mentir para a própria fila. */}
            <div className="grid grid-cols-2 gap-1.5">
              <Button size="sm" variant={c.status === "aguardando" ? "default" : "outline"}
                      className="h-9 w-full gap-1.5 text-[11px]"
                      disabled={definirStatus.isPending}
                      onClick={() => definirStatus.mutate(
                        { wa_id: c.wa_id, numero_id: c.numero_id, status: c.status === "aguardando" ? "aberto" : "aguardando",
                          visto_ate: c.ultima_entrada_em },
                        { onError: (e) => toast.error((e as Error).message) })}>
                <Clock className="h-3.5 w-3.5" />
                {c.status === "aguardando" ? "Retomar" : "Aguardando"}
              </Button>
              <Button size="sm" variant={c.status === "resolvido" ? "default" : "outline"}
                      className="h-9 w-full gap-1.5 text-[11px]"
                      disabled={definirStatus.isPending}
                      onClick={() => c.status === "resolvido"
                        ? definirStatus.mutate(
                            { wa_id: c.wa_id, numero_id: c.numero_id, status: "aberto" },
                            { onError: (e) => toast.error((e as Error).message) })
                        : comMotivo.resolver(c)}>
                {c.status === "resolvido"
                  ? <><Undo2 className="h-3.5 w-3.5" /> Reabrir</>
                  : <><CheckCheck className="h-3.5 w-3.5" /> Resolver</>}
              </Button>
            </div>

            {opTab?.ativo && resolvida && (
              <div className="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-[11px]">
                {tab ? (
                  <span className="min-w-0 flex-1 truncate" title={tab.obs ?? undefined}>
                    {tab.motivo} · <span className="text-muted-foreground">{tab.desfecho}</span>
                  </span>
                ) : (
                  <span className="min-w-0 flex-1 truncate text-amber-600">Sem classificação</span>
                )}
                <button type="button" className="shrink-0 font-medium text-carbo-green hover:underline"
                        onClick={() => setClassificando(true)}>
                  {tab ? "Mudar" : "Classificar"}
                </button>
              </div>
            )}
            {comMotivo.dialogo}
            <DialogoMotivo alvo={classificando ? c : null} modo="classificar" inicial={tab ?? null}
                           onFechar={() => setClassificando(false)} />

            {/* ── Responsável: UM gesto, e o resto atrás do `⌄` ──────────────
                ⚠️ Em time pequeno, puxar da fila é o modelo certo — rodízio
                automático atribui conversa para quem está almoçando, e ninguém
                mais mexe porque "já tem dono". Quando JÁ sou eu, o lugar não
                fica vazio: o buraco de 28px era o que fazia o cartão parecer
                desmontado.

                ⚠️ E quando o dono é OUTRA pessoa, o nome dela vai DENTRO do
                botão ("Assumir de Maria"). Com o seletor fechado, era ali que o
                nome do dono deixaria de aparecer — e "quem está com isto" é
                justamente a pergunta que decide se alguém assume. */}
            <div className="flex items-center gap-1.5">
              {souEu ? (
                <p className="flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5
                              rounded-md border border-carbo-green/30 bg-carbo-green/5
                              px-2 text-[11px] font-medium text-carbo-green">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Você é o responsável</span>
                </p>
              ) : (
                <Button size="sm" variant="outline"
                        className="h-9 min-w-0 flex-1 gap-1.5 border-carbo-green/40
                                   text-[11px] text-carbo-green hover:bg-carbo-green/5
                                   hover:text-carbo-green"
                        disabled={definirResponsavel.isPending}
                        title={donoPrimeiroNome
                          ? `Assumir esta conversa de ${c.responsavel_nome}`
                          : "Assumir esta conversa"}
                        onClick={async () => {
                          // ⚠️ Tirar de OUTRA pessoa pede confirmação e passa
                          // pela trava do dono (20261186): se ela mudou no meio,
                          // o banco recusa em vez de atropelar.
                          if (c.responsavel && c.responsavel !== meuId) {
                            if (!(await confirmar({
                              titulo: `Assumir a conversa de ${c.responsavel_nome ?? "outra pessoa"}?`,
                              confirmar: "Assumir",
                            }))) return;
                          }
                          // ⚠️ Assumir muda só o DONO (03/12/2026): ele gravava
                          // status `em_atendimento`, e isso apagava o Aguardando
                          // (ou reabria a resolvida) que alguém tinha marcado.
                          const eu = (atendentes ?? []).find((a) => a.user_id === meuId)?.full_name ?? null;
                          definirResponsavel.mutate(
                            { wa_id: c.wa_id, numero_id: c.numero_id, user_id: meuId ?? null, nome: eu,
                              esperado: c.responsavel ?? null },
                            { onError: (e) => toast.error((e as Error).message) });
                        }}>
                  <UserCheck className="h-3.5 w-3.5 shrink-0" />
                  {/* ⚠️ "Assumir esta conversa" NÃO cabe: renderizado, saía
                      "Assumir esta con…" ao lado do `⌄`, que lê como tela
                      quebrada. O rótulo curto cabe inteiro e o `title` guarda a
                      frase — e quando há dono, o NOME é a parte que não pode
                      sumir, porque é ela que decide se alguém assume. */}
                  <span className="truncate">
                    {donoPrimeiroNome ? `Assumir de ${donoPrimeiroNome}` : "Assumir"}
                  </span>
                </Button>
              )}

              <button type="button" onClick={() => setVerResponsavel((v) => !v)}
                      aria-expanded={verResponsavel}
                      title="Passar para outra pessoa"
                      aria-label="Passar para outra pessoa"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center
                                  rounded-md border border-border transition-colors ${
                        verResponsavel ? "bg-muted/60 text-foreground"
                                       : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"}`}>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${
                  verResponsavel ? "rotate-180" : ""}`} />
              </button>
            </div>

            {verResponsavel && (
              /* ⚠️ `Sem responsável` é a opção de REMOVER o dono, e só faz
                 sentido sob este rótulo. Em repouso, no campo fechado, ela se
                 lia como o estado da conversa ao lado de um botão "Assumir" —
                 dois controles dizendo a mesma coisa, que é a queixa que este
                 desenho responde. */
              <div className="flex items-center gap-2 border-t border-border pt-2.5">
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  Passar para
                </span>
                <select
                  value={c.responsavel ?? ""}
                  disabled={definirResponsavel.isPending}
                  onChange={(e) => {
                    const id = e.target.value || null;
                    const nome = (atendentes ?? []).find((a) => a.user_id === id)?.full_name ?? null;
                    definirResponsavel.mutate({ wa_id: c.wa_id, numero_id: c.numero_id, user_id: id, nome,
                                                esperado: c.responsavel },
                      { onError: (err) => toast.error((err as Error).message) });
                    setVerResponsavel(false);
                  }}
                  className="h-9 min-w-0 flex-1 rounded-md border border-border
                             bg-background px-2 text-[11px] text-foreground
                             disabled:opacity-60">
                  <option value="">Sem responsável</option>
                  {(atendentes ?? []).map((a) => (
                    <option key={a.user_id} value={a.user_id}>{a.full_name ?? a.user_id}</option>
                  ))}
                </select>
              </div>
            )}

            {/* ── Não contatar ───────────────────────────────────────────────
                ⚠️ Fica na caixa de AÇÃO, abaixo do responsável, e não junto da
                identidade: é uma decisão de quem atende, tomada na conversa em
                que o cliente pediu. Vale para a PESSOA em todos os números
                nossos, e só para oferta e lembrete de carrinho — os avisos do
                pedido continuam, e a frase de confirmação diz isso antes do
                clique, que é quando a dúvida aparece.
                ⚠️ Confirmação NA TELA, não `confirm()`: o gesto tira a pessoa de
                toda campanha, e um clique solto não pode fazer isso. */}
            <div className="border-t border-border pt-2.5">
              {naoContatar ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-purple-500/30
                                   bg-purple-500/10 px-2 py-1 text-[11px] font-medium text-purple-600 dark:text-purple-300">
                    <BellOff className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Não recebe ofertas desde {new Date(naoContatar.marcado_em).toLocaleDateString("pt-BR")}</span>
                  </span>
                  <button type="button"
                          disabled={marcarNaoContatar.isPending}
                          onClick={() => marcarNaoContatar.mutate({ wa_id: c.wa_id, numero_id: c.numero_id, parar: false },
                            { onSuccess: () => toast.success("Voltou a receber ofertas."),
                              onError: (e) => toast.error((e as Error).message) })}
                          className="shrink-0 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                    Voltar a enviar
                  </button>
                </div>
              ) : confirmarParar ? (
                <div className="space-y-2">
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    Este cliente deixa de receber oferta de recompra e lembrete de carrinho, em todos os
                    números. Os avisos do pedido continuam.
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button size="sm" variant="outline" className="h-8 text-[11px]"
                            onClick={() => setConfirmarParar(false)}>
                      Cancelar
                    </Button>
                    <Button size="sm" className="h-8 bg-purple-600 text-[11px] text-white hover:bg-purple-700"
                            disabled={marcarNaoContatar.isPending}
                            onClick={() => marcarNaoContatar.mutate({ wa_id: c.wa_id, numero_id: c.numero_id, parar: true },
                              { onSuccess: () => { setConfirmarParar(false); toast.success("Não recebe mais ofertas."); },
                                onError: (e) => toast.error((e as Error).message) })}>
                      Parar ofertas
                    </Button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirmarParar(true)}
                        className="flex w-full items-center gap-1.5 text-[11px] text-muted-foreground
                                   hover:text-foreground">
                  <BellOff className="h-3.5 w-3.5 shrink-0" />
                  Parar de enviar ofertas a este cliente
                </button>
              )}
            </div>
          </div>

          {/* ── Retomar contato (20261263): o dia em que alguém precisa voltar
              a falar com o cliente; a partir dele a conversa fica fixa no topo
              até alguém escrever. */}
          <RetomarContato c={c} />

          {/* ── Etiquetas: aberta por padrão, recolhe pelo cabeçalho
              (`components/conversas/Etiquetas.tsx`, a mesma do topo). */}
          <EtiquetasDaConversa c={c} />

          {/* ── Pedido ──────────────────────────────────────────────────────
              Por último porque é o CONTEXTO, não a ação: quem abre a conversa
              vem responder, e o pedido é o que ele confere antes. ⚠️ Já foi um
              link para a Esteira, e por isso ficava aqui embaixo — sair da tela
              no meio do atendimento é como a resposta fica pela metade. Agora
              abre o card aqui mesmo, e a ordem continua certa pelo outro motivo.

              ⚠️ O cabeçalho `PEDIDO` saiu e a palavra entrou NO CARD, na mesma
              linha do número: o título ocupava uma linha inteira para rotular um
              único elemento que já traz o ícone de caixa. */}
          {pedidoDaConversa(c) != null && <CompraOriginal c={c} onVerPedido={onVerPedido} />}

          {/* ── Pós-venda: os pedidos deste telefone e o caso de cada um ──── */}
          <PosVendaDoCliente waId={c.wa_id} numeroId={c.numero_id} />

          {/* ── Os links de checkout ────────────────────────────────────────
              DEPOIS do pedido, e a ordem é a do atendimento: primeiro se vê o
              que a pessoa comprou, depois se escolhe o que oferecer. */}
          <AtalhosDeCheckout />
        </div>
      </CarboCardContent>
    </CarboCard>
  );
}

/** Aparelho cujo ponteiro principal é o dedo (celular, tablet): lá o Enter do
 *  teclado quebra linha e quem envia é o botão. */
function telaDeToque(): boolean {
  try { return window.matchMedia("(pointer: coarse)").matches; } catch { return false; }
}

export default function Conversas() {
  // Quem sou eu — é o que faz a aba "Minhas" significar alguma coisa.
  const { user } = useAuth();
  const meuId = user?.id ?? null;
  const [params, setParams] = useSearchParams();
  const voltar = params.get("voltar") || "/ecommerce/mensagens";

  /**
   * ⚠️ A conversa aberta mora na URL, não no estado do componente.
   *
   * Com estado, todo F5 devolvia a pessoa para a primeira conversa da lista —
   * e num atendimento se dá F5 o tempo todo (para conferir se chegou resposta,
   * porque a aba ficou horas aberta, porque alguém mandou o link). Perder o
   * lugar a cada recarga é perder o fio da conversa que se estava lendo.
   *
   * E vira endereço: dá para mandar `?de=5584...` para outra pessoa do time e
   * ela abre exatamente a mesma conversa.
   *
   * `replace` e não `push`: cada clique na lista não pode virar um passo no
   * histórico, senão o botão Voltar do navegador percorre vinte conversas
   * antes de sair da tela.
   */
  const aberta = params.get("de");
  const abrir = (wa_id: string) => {
    const p = new URLSearchParams(params);
    p.set("de", wa_id);
    setParams(p, { replace: true });
  };

  // ⚠️ Antes de qualquer coisa que leia a hora: é o que faz o relógio da janela
  // andar sem F5 e sem depender da rede.
  useRelogio();

  /* ── Qual NÚMERO esta caixa está mostrando ─────────────────────────────
     ⚠️ Desde 02/10/2026 o WABA tem três números (serviço, CarboZé Clube /
     recompra e carrinho), e a janela de 24 h da Meta é por PAR — nosso número
     ↔ cliente. A mesma pessoa em dois números são DUAS conversas, com janelas,
     status e etiquetas independentes. Misturá-las faria a tela oferecer texto
     livre que a Meta recusa com 131047, depois de a pessoa ter escrito a
     resposta inteira.

     ⚠️ Mora na URL, como o resto do estado desta família de telas: sem isso o
     F5 devolve a caixa do serviço com a conversa do Clube aberta, e não dá
     para mandar "olha essa conversa" para alguém. */
  const { data: numeros, error: erroNumeros, isLoading: carregandoNumeros } = useNumerosDaCaixa();
  /* O número dos avisos (`so_gestor`) não é caixa de atendente (30/12/2026): o
     link antigo que aponta para ele abre a primeira caixa da pessoa. Só vale
     depois de se saber quem é gestor, senão a caixa do gestor piscaria. */
  const { data: todosOsNumeros } = useNumeros();
  const { isGestor: souGestor, acessoPronto } = useAuth();
  const numeroPedido = params.get("numero");
  const foraDaMinhaTela = !!numeroPedido && acessoPronto && !souGestor
    && (todosOsNumeros ?? []).some((n: NumeroWa) => n.phone_number_id === numeroPedido && n.so_gestor);
  const numeroDaUrl = foraDaMinhaTela ? null : numeroPedido;
  /* ⚠️ A reserva é o PRIMEIRO da ordem do cadastro (serviço), nunca uma
     constante aqui: número novo passa a existir com um INSERT, e um literal
     nesta linha seria mais uma cópia do cadastro. E `null` enquanto o cadastro
     não chega NÃO consulta — o hook tem `enabled`, porque consulta sem filtro
     voltaria a misturar as caixas. */
  const numeroId = numeroDaUrl
    ?? (numeros?.[0]?.phone_number_id ?? null);
  const numeroAtual = (numeros ?? []).find((n: NumeroWa) => n.phone_number_id === numeroId) ?? null;
  /* Só o celular usa: lá a conversa ocupa a tela, e voltar é tirar o `?de=`.
     No `lg` a lista está sempre ao lado e o botão nem aparece. */
  const fecharConversa = () => {
    const p = new URLSearchParams(params);
    p.delete("de");
    setParams(p, { replace: true });
  };

  /* ⚠️ (fase 3b) A lista traz o TRABALHO inteiro e as "quietas" (resolvidas
     ou só com aviso) em página: `quietas` cresce com "Carregar mais antigas".
     Busca e filtros simples também vão ao banco, para achar a quieta que não
     está carregada. Busca espera a pessoa parar de digitar. */
  const [limiteQuietas, setLimiteQuietas] = useState(300);
  const buscaUrl = params.get("busca") ?? "";
  const [buscaServidor, setBuscaServidor] = useState(buscaUrl);
  useEffect(() => {
    const id = setTimeout(() => setBuscaServidor(buscaUrl), 350);
    return () => clearTimeout(id);
  }, [buscaUrl]);
  const pRespC = params.get("responsavel") || null, pTagC = params.get("etiqueta") || null;
  const pEtapaC = params.get("etapa") || null;
  useEffect(() => { setLimiteQuietas(300); }, [numeroId, buscaServidor, pRespC, pTagC, pEtapaC]);
  const { data: caixa, isLoading, error, isPlaceholderData: caixaProvisoria, dataUpdatedAt: caixaLidaEm } = useConversas(30, numeroId, {
    quietas: limiteQuietas, busca: buscaServidor,
    responsavel: pRespC, tag: pTagC, etapa: pEtapaC,
  });

  const listaCrua = caixa?.conversas ?? [];
  /* Lida/não lida é do TIME (20261256): o negrito da linha sai daqui. */
  const idsDaLista = useMemo(() => listaCrua.map((c) => c.wa_id), [listaCrua]);
  const {
    data: leituras, isPlaceholderData: leiturasProvisorias,
    isFetching: lendoLeituras, dataUpdatedAt: leiturasLidasEm,
  } = useLeituras(numeroId, idsDaLista);
  /* Retomar contato (20261263): o dia marcado e se ele já venceu sem ninguém
     escrever. As vencidas que não estão na caixa (fora dos 30 dias, quietas
     não carregadas) entram na lista pelo `retomadas.conversas`. */
  const { data: retomadas } = useRetomadas(numeroId);
  const hojeRetomar = hojeBr();
  const marcarRetomada = useCallback(<T extends Conversa>(c: T): T => {
    const r = retomadas?.porWa[c.wa_id];
    if (!r) return c.retomar_dia ? { ...c, retomar_dia: null, retomar_vencida: false } : c;
    return { ...c, retomar_dia: r.dia, retomar_vencida: retomadaVencida(r, c.ultima_resposta_em, hojeRetomar) };
  }, [retomadas, hojeRetomar]);
  const listaJanela = useMemo(
    () => (leituras ? listaCrua.map((c) => ({ ...c, nao_lida: conversaNaoLida(c, leituras[c.wa_id]) })) : listaCrua)
      .map(marcarRetomada),
    [listaCrua, leituras, marcarRetomada],
  );

  /* As conversas de ANTES dos 30 dias (20261261), só quando alguém pede no
     fim da aba Todas e sem busca (a busca já olha o histórico inteiro). A
     caixa continua abrindo com os 30 dias; as abas e os números delas não
     mudam com isso. */
  const [pedirAntigas, setPedirAntigas] = useState(false);
  useEffect(() => { setPedirAntigas(false); }, [numeroId, pRespC, pTagC, pEtapaC]);
  const semBuscaServidor = buscaServidor.trim().length < 2;
  const antigasQ = useConversasAntigas(30, numeroId,
    { responsavel: pRespC, tag: pTagC, etapa: pEtapaC }, pedirAntigas && semBuscaServidor);
  const antigas = useMemo(() => {
    if (!pedirAntigas || !semBuscaServidor) return [];
    const ja = new Set(listaJanela.map((c) => c.wa_id));
    return (antigasQ.data?.pages ?? []).flatMap((pg) => pg.conversas).filter((c) => !ja.has(c.wa_id));
  }, [pedirAntigas, semBuscaServidor, antigasQ.data, listaJanela]);
  const antigasTotal = antigasQ.data?.pages[0]?.total ?? 0;
  const lista = useMemo(() => {
    const ja = new Set(listaJanela.map((c) => c.wa_id));
    const extras = [...antigas, ...(retomadas?.conversas ?? [])]
      .filter((c) => (ja.has(c.wa_id) ? false : (ja.add(c.wa_id), true)))
      .map(marcarRetomada);
    return extras.length ? [...listaJanela, ...extras] : listaJanela;
  }, [listaJanela, antigas, retomadas, marcarRetomada]);
  /* ⚠️ Sem `?de=` NÃO abre conversa nenhuma (05/12/2026, dono do processo): o
     lugar da conversa mostra o RESUMO do número (`ResumoConversas`). Antes
     abria a primeira da lista, fixa nela. */
  const alvo = aberta;
  const daLista = useMemo(
    () => (alvo ? lista.find((c) => c.wa_id === alvo) ?? null : null),
    [lista, alvo],
  );

  /* ⚠️ A lista traz só o RESUMO de cada conversa (`carbo_wa_caixa`); a linha do
     tempo da conversa aberta vem inteira daqui. Enquanto carrega, mostra o que
     a lista já tem (as últimas) em vez de tela vazia. */
  const historico = useMensagensDaConversa(numeroId, alvo);
  const mensagensDaAtual = historico.data;
  /* ⚠️ `?de=` de uma conversa que NÃO está na caixa (mais de 30 dias, link do
     Pós-venda ou do Painel) abre ESSA conversa, montada pelas mensagens dela.
     A reserva antiga era `lista[0]`: abria OUTRO cliente, calado. */
  const avulsa = useMemo(
    () => (!daLista && aberta && mensagensDaAtual?.length ? conversaAvulsa(mensagensDaAtual) : null),
    [daLista, aberta, mensagensDaAtual],
  );
  const atual = daLista ?? avulsa;
  /* No celular a tela mostra a CONVERSA só quando há uma aberta na URL; senão
     mostra a LISTA. */
  const naConversa = !!aberta && atual?.wa_id === aberta;

  const atualCompleta = useMemo(
    () => (daLista && mensagensDaAtual?.length ? { ...daLista, mensagens: mensagensDaAtual } : atual),
    [daLista, atual, mensagensDaAtual],
  );

  // E a mensagem nova chega sozinha, sem esperar o intervalo de 30 s — só a
  // deste número, e a conversa aberta só recarrega com evento DELA.
  useConversasAoVivo(numeroId, alvo);

  // Quem atende o quê AGORA e quais conversas têm recado em destaque (20261334).
  const avisosDaCaixa = useAvisosDaCaixa(numeroId);
  const quemAtende = atendendoPorConversa(avisosDaCaixa.data, meuId);
  const comDestaque = new Set((avisosDaCaixa.data?.destaques ?? []).map((d) => d.wa_id));

  /* ⚠️ Busca e filtro são LOCAIS e só escondem linhas. A ordenação vem pronta
     do hook (quem espera resposta primeiro) e não é tocada aqui: reordenar na
     tela criaria uma segunda regra de prioridade competindo com a do
     `agruparConversas`. E `atual` sai da lista COMPLETA — filtrar não pode
     fechar a conversa que já está aberta na direita.
     Busca, aba e filtros moram na URL (`?busca=&aba=&responsavel=&etiqueta=
     &etapa=&status=&ordem=antigas`), com `replace` como a conversa aberta: F5
     não devolve a caixa ao padrão e dá para mandar "olha as sem responsável" a
     alguém. O padrão de cada um não vai para o endereço. */
  const [busca, setBusca] = useParamUrl("busca", "", { replace: true });
  /* ⚠️ O card do pedido mora AQUI, e não dentro de cada chip: a conversa e o
     painel do contato mostram o mesmo pedido, e dois estados locais abririam
     duas janelas sobre ele. Nulo = fechado, e ele NÃO entra na URL — a URL
     desta tela guarda qual CONVERSA está aberta, e empilhar o card ali faria o
     "voltar" do navegador fechar a conversa junto. */
  const [verPedido, setVerPedido] = useState<number | null>(null);
  /* ⚠️ A tela abre em "Todas" (27/11/2026, pedido do dono do processo): as
     outras abas são FILTRO, e abrir já filtrado atrapalhava o uso. Antes
     abria em "Abertas" (então "Não respondidas") quando havia pendência. A aba escolhida vai
     para a URL (`?aba=sem-dono`); "Todas" é o padrão e não vai. */
  const [abaUrl, setAbaUrl] = useParamUrl("aba", "", { replace: true });
  const filtroDaUrl = FILTROS.find((f) => abaNaUrl(f.id) === abaUrl)?.id ?? null;
  const setFiltro = (f: FiltroConversa) => setAbaUrl(f === "todas" ? "" : abaNaUrl(f));
  // ⚠️ As dependências são os VALORES, nunca o `params` inteiro: abrir uma
  // conversa (`?de=`) troca o objeto e recriaria os filtros — e o "Mostrar
  // mais" da lista, que zera quando os filtros mudam, voltaria aos 100.
  const pResp = params.get("responsavel") || null, pTag = params.get("etiqueta") || null;
  const pEtapa = params.get("etapa") || null, pStatus = params.get("status") || null;
  const pOrdem = params.get("ordem");
  const filtros = useMemo<TipoFiltros>(() => ({
    responsavel: pResp, tag: pTag, etapa: pEtapa,
    status: pStatus as TipoFiltros["status"],
    // Padrão (23/11/2026): quem espera há mais tempo primeiro.
    ordem: pOrdem === "antigas" ? "antigas" : pOrdem === "espera" ? "espera" : pOrdem === "janela" ? "janela" : "recentes",
  }), [pResp, pTag, pEtapa, pStatus, pOrdem]);
  const setFiltros = (f: TipoFiltros | ((atual: TipoFiltros) => TipoFiltros)) => {
    const n = typeof f === "function" ? f(filtros) : f;
    // Parte da URL ATUAL (não do render): "Limpar" troca cinco chaves de uma vez.
    const p = new URLSearchParams(window.location.search);
    const grava = (k: string, v: string | null) => (v ? p.set(k, v) : p.delete(k));
    grava("responsavel", n.responsavel); grava("etiqueta", n.tag);
    grava("etapa", n.etapa); grava("status", n.status);
    grava("ordem", n.ordem === "recentes" ? null : n.ordem);
    setParams(p, { replace: true });
  };
  const [painelFiltros, setPainelFiltros] = useState(false);
  const [verQuemRecebe, setVerQuemRecebe] = useState(false);
  const { data: notificaveis } = useNotificaveis();
  const quantosRecebem = (notificaveis ?? []).filter((p) => p.recebe).length;

  const contagens = useMemo(() => ({
    // "Todas" conta no BANCO: as quietas não carregadas também são conversas.
    todas: Math.max(caixa?.total ?? 0, listaJanela.length),
    pendentes: listaJanela.filter((c) => c.status === "aberto").length,
    minhas: listaJanela.filter((c) => c.responsavel && c.responsavel === meuId).length,
    sem_dono: listaJanela.filter(semDonoDeVerdade).length,
    aberta: listaJanela.filter((c) => janelaAberta(c.janela_ate)).length,
    nao_lidas: listaJanela.filter((c) => !!c.nao_lida).length,
  }), [listaJanela, meuId, caixa?.total]);

  /* A bolinha do menu (`useNaoLidasPorNumero`) recebe a contagem que esta
     tela JÁ tem — abriu a conversa, o número do menu cai na hora, sem esperar
     a releitura de 2 min. É a mesma conta: a aba "Não lidas".
     ⚠️ Só com as leituras CARREGADAS: sem elas `nao_lida` vem vazio, a conta
     dá zero e a bolinha diria "tudo lido".
     ⚠️ E só com dado NOVO deste número (`contagemDaTelaVale`): ao voltar de
     outra página ou trocar de número a tela mostra primeiro a lista guardada,
     e a conta dela ia para o menu — o número subia e descia sozinho.
     ⚠️ `noMenu` está nas dependências: a releitura do menu que chega com o
     valor de antes de um clique daqui é corrigida na hora. */
  const qc = useQueryClient();
  const abriuNoNumero = useRef({ numero: numeroId, em: Date.now() });
  if (abriuNoNumero.current.numero !== numeroId) abriuNoNumero.current = { numero: numeroId, em: Date.now() };
  const noMenu = useNaoLidasPorNumero().data?.[numeroId ?? ""];
  const contagemVale = !!numeroId && !isLoading && !!caixa && !!leituras && contagemDaTelaVale({
    desde: abriuNoNumero.current.em,
    caixaLidaEm, caixaProvisoria,
    leiturasLidasEm, leiturasProvisorias, lendoLeituras,
    comBusca: buscaServidor.trim().length >= 2 || buscaUrl.trim().length >= 2,
  });
  useEffect(() => {
    if (!numeroId || !contagemVale || noMenu === contagens.nao_lidas) return;
    qc.setQueryData<Record<string, number>>(CHAVE_NAO_LIDAS_POR_NUMERO,
      (antes) => ({ ...(antes ?? {}), [numeroId]: contagens.nao_lidas }));
  }, [qc, numeroId, contagemVale, noMenu, contagens.nao_lidas]);

  /* ── O AVISO das conversas PARADAS (27/11/2026; revisto em 29/11) ─────────
     Ao abrir um número com conversa sem resposta há mais de 24 h, ou
     respondida e não encerrada há mais de 2 dias, a tela pede para tratar.
     ⚠️ No MÁXIMO 1× POR HORA, por pessoa e número (dono do processo, 29/11:
     aparecia a cada troca de aba e virava clique em "Ciente" sem ler). A marca
     é dupla: o navegador (`localStorage`, vale entre abas e F5 na hora) e o
     banco (`carbo_wa_aviso_ciente`, vale entre aparelhos). Leitura do banco
     que falha ⇒ decide só pela marca local. */
  const [avisoParadas, setAvisoParadas] = useState<
    ({ numero: string } & ReturnType<typeof conversasParadas>) | null>(null);
  const avisado = useRef<string | null>(null);
  const chaveAviso = (numero: string) => `carbo:conversas:aviso-paradas:${meuId ?? "anon"}:${numero}`;
  useEffect(() => {
    if (!numeroId || isLoading || !caixa || avisado.current === numeroId) return;
    avisado.current = numeroId;
    const p = conversasParadas(listaJanela);
    if (p.semResposta + p.semEncerrar === 0) return;
    let local: string | null = null;
    try { local = localStorage.getItem(chaveAviso(numeroId)); } catch { /* sem storage */ }
    if (!avisoParadasPodeVoltar(local ? Number(local) : null)) return;
    let vivo = true;
    const numero = numeroId;
    void (meuId ? ultimoAvisoParadas(numero, meuId) : Promise.resolve(undefined)).then((ultimo) => {
      if (!vivo) return;
      if (ultimo && !avisoParadasPodeVoltar(ultimo)) {
        try { localStorage.setItem(chaveAviso(numero), String(new Date(ultimo).getTime())); } catch { /* */ }
        return;
      }
      setAvisoParadas({ numero, ...p });
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numeroId, isLoading, caixa, lista, meuId]);
  const fecharAviso = (acao: "ciente" | "ver_sem_resposta" | "ver_sem_resolver", abrirWaId?: string) => {
    if (!avisoParadas) return;
    try { localStorage.setItem(chaveAviso(avisoParadas.numero), String(Date.now())); } catch { /* */ }
    void registrarAvisoCiente({
      numero_id: avisoParadas.numero, sem_resposta: avisoParadas.semResposta,
      sem_resolver: avisoParadas.semEncerrar, acao,
    });
    setAvisoParadas(null);
    if (acao === "ciente") return;
    // Parte da URL ATUAL: aba, status e ordem trocam de uma vez.
    const p = new URLSearchParams(window.location.search);
    if (acao === "ver_sem_resposta") {
      p.set("aba", abaNaUrl("pendentes")); p.delete("status");
    } else {
      p.delete("aba"); p.set("status", "em_atendimento");
    }
    p.set("ordem", "antigas");
    if (abrirWaId) p.set("de", abrirWaId);
    setParams(p, { replace: true });
  };

  const aba: FiltroConversa = filtroDaUrl ?? "todas";
  /* ⚠️ Buscando, a aba NÃO recorta: a lista é a de "Todas". A aba escolhida
     fica guardada (e acesa, apagada) e volta quando a busca é apagada. */
  const buscando = busca.trim().length >= BUSCA_MINIMA;
  const abaLista: FiltroConversa = buscando ? "todas" : aba;

  const filtradas = useMemo(() => {
    const termo = busca.trim();
    const alvoTexto = normalizar(termo);
    const aba = abaLista;
    return (aba === "todas" ? lista : listaJanela).filter((c) => {
      if (aba === "pendentes" && c.status !== "aberto") return false;
      if (aba === "minhas" && c.responsavel !== meuId) return false;
      // ⚠️ Resolvida sem dono não é trabalho parado: ela sairia como "ninguém
      // pegou" e encheria a aba de conversa encerrada.
      if (aba === "sem_dono" && !semDonoDeVerdade(c)) return false;
      if (aba === "aberta" && !janelaAberta(c.janela_ate)) return false;
      if (aba === "nao_lidas" && !c.nao_lida) return false;
      if (!termo) return true;
      // ⚠️ Os DOIS nomes: quem procura pelo que viu no WhatsApp tem de achar,
      // e quem procura pelo do cadastro também.
      const nomes = normalizar(`${c.cliente ?? ""} ${c.nome_whatsapp ?? ""}`);
      if (alvoTexto && nomes.includes(alvoTexto)) return true;
      // Número só casa com número (sem dígito não casa ninguém), e o 9º dígito
      // e o 55 não contam — `buscaCasaNumero`, o espelho do banco.
      if (buscaCasaNumero(termo, c.wa_id)) return true;
      return false;
    });
  }, [lista, listaJanela, busca, abaLista, meuId]);

  /* ⚠️ Os filtros entram DEPOIS da aba e da busca, e a ordem importa: a aba diz
     DE QUE FILA a pessoa está tratando, a busca é a pergunta pontual, o filtro
     é o recorte dentro dela. Aplicá-los antes faria a contagem das abas — que
     mede a caixa INTEIRA — deixar de bater com o que a lista mostra, e o placar
     viraria decoração. */
  /* ⚠️ As de RETOMAR CONTATO vencidas vêm no topo, em qualquer ordem escolhida
     (`fixarRetomadas`, partição estável) — até alguém escrever ao cliente. */
  const visiveis = useMemo(
    () => fixarRetomadas(aplicarFiltrosDaCaixa(filtradas, filtros)), [filtradas, filtros]);
  const { data: achadosFora } = useBuscaOutrosNumeros(
    busca, numeroId, !isLoading && visiveis.length === 0 && busca.trim().length >= 2);

  /* ⚠️ A lista DESENHA 100 por grupo, mas busca e filtro valem sobre TODAS: com
     500 vendas/semana a caixa de 30 dias tem milhares de conversas (quase
     todas só com avisos automáticos), e desenhar todas a cada recarga travava
     a tela. Quem procura alguém digita — e acha, mesmo que ele seja o 3.000º.
     Mudou a busca, a aba ou um filtro: volta aos 100. */
  const PASSO_LISTA = 100;
  const [mostrarAte, setMostrarAte] = useState<Record<string, number>>({});
  useEffect(() => { setMostrarAte({}); }, [busca, aba, filtros]);
  const filtrosAtivos = quantosFiltrosAtivos(filtros);

  /* As opções saem do que EXISTE nas conversas carregadas, nunca de uma lista
     fixa: etiqueta que ninguém usou não deve aparecer para ser escolhida e
     devolver zero — opção que só leva a lista vazia é a doença do relatório
     que discorda para sempre do que o sistema faz. */
  const opcoesResponsavel = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of lista) if (c.responsavel) m.set(c.responsavel, c.responsavel_nome ?? "sem nome");
    return [...m].map(([id, nome]) => ({ id, nome }))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [lista]);
  const opcoesTag = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of lista) for (const t of c.tags) m.set(t.id, t.nome);
    return [...m].map(([id, nome]) => ({ id, nome }))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [lista]);
  const opcoesEtapa = useMemo(() => {
    const vistas = new Set<string>();
    for (const c of lista) if (c.sobre_a_etapa) vistas.add(c.sobre_a_etapa);
    // Ordem da ESTEIRA, não alfabética: "A caminho" antes de "Entregue" é como
    // quem atende pensa o pedido.
    return Object.keys(NOME_ETAPA).filter((k) => vistas.has(k));
  }, [lista]);

  /* O cabeçalho é o placar da caixa INTEIRA, não da lista filtrada: um filtro na
     coluna não pode fazer o número de urgências parecer menor. */
  /* ⚠️ A MESMA conta da aba "Abertas" (status aberto): com o Aguardando
     que só muda à mão, "precisa_resposta" contava também a conversa em que o
     cliente mandou o que se esperava — e o placar dizia um número, a aba outro. */
  const esperando = listaJanela.filter((c) => c.status === "aberto").length;
  const urgentes = listaJanela.filter(
    (c) => c.status === "aberto" && janelaAberta(c.janela_ate)).length;

  return (
    /* ⚠️ `h-full` + coluna flex, para o quadro das três colunas poder pedir "o
       que sobrou" em vez de uma conta. Ver o comentário do grid, abaixo. */
    <div className="flex h-full min-h-0 flex-col gap-3 p-3 sm:gap-4 sm:p-4 md:p-6">
      <CarboPageHeader
        /* No celular, com uma conversa aberta, o cabeçalho sai: a conversa
           ocupa a tela e o seletor de número não vale ali (trocar de número
           fecha a conversa). Volta ao clicar em "voltar para a lista". */
        className={naConversa ? "hidden lg:flex" : undefined}
        icon={MessagesSquare}
        title="Conversas"
        /* ⚠️ Uma linha, e ela guarda a cláusula que MANDA: estas mensagens não
           existem em outro lugar. O MECANISMO (o número da Cloud API não
           aparece na Caixa de Entrada da Meta, e a Cloud API não guarda
           histórico) saiu do cabeçalho porque é explicação, não algo que alguém
           faça a respeito — e foi para o card de caixa vazia, que é lido por
           quem chega sem contexto em vez de a cada abertura da tela. */
        actions={
          <div className="flex flex-wrap items-center gap-3">
            {/* ── QUAL NÚMERO é esta caixa ────────────────────────────────
                Desde 27/11/2026 os números são itens da barra lateral, com a
                contagem de "sem resposta" (pedido do dono do processo). Aqui
                fica só a etiqueta — dois lugares para trocar de caixa seriam
                dois caminhos para a mesma ação. */}
            {numeroAtual && (numeros?.length ?? 0) > 1 && (
              <span title={numeroAtual.numero_exibicao ?? undefined}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border
                               bg-muted/40 px-2.5 text-[11px] font-medium text-foreground">
                <span className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: numeroAtual.cor ?? "#64748B" }} />
                {numeroAtual.rotulo}
              </span>
            )}
            {/* ⚠️ UM placar, não dois números soltos — mas as DUAS contas
                continuam na tela, porque elas pedem coisas OPOSTAS: janela
                aberta ainda dá para responder; janela fechada a Meta recusa
                (131047), e nenhum dos seis templates da esteira serve para
                responder dúvida. Fundi-las num total só apagaria exatamente a
                regra central desta tela.
                ⚠️ E o placar é da caixa INTEIRA, não da lista filtrada: filtro
                na coluna não pode fazer a urgência parecer menor. */}
            {esperando > 0 && (
              <span
                title="Precisam de resposta"
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1
                            text-[11px] leading-none ${
                  urgentes > 0
                    ? "border-amber-500/30 bg-amber-500/5 font-medium text-amber-500"
                    : "border-border bg-muted/40 text-muted-foreground"}`}>
                <Clock className="h-3.5 w-3.5 shrink-0" />
                {urgentes > 0 && (
                  <span className="tabular-nums">{urgentes} esperando resposta</span>
                )}
                {urgentes > 0 && esperando > urgentes && (
                  <span aria-hidden="true" className="text-muted-foreground/60">·</span>
                )}
                {esperando > urgentes && (
                  <span className={`tabular-nums ${
                    urgentes > 0 ? "font-normal text-muted-foreground" : ""}`}>
                    {esperando - urgentes} com a janela fechada
                  </span>
                )}
              </span>
            )}
            {/* ⚠️ Zero recebendo não é um detalhe de configuração: é ninguém
                sendo avisado enquanto a janela de 24 h corre. Por isso o estado
                aparece no botão, e em âmbar quando é zero. */}
            <Button size="sm" variant="outline"
                    className={`h-8 gap-1.5 ${quantosRecebem === 0 ? "text-amber-500" : ""}`}
                    onClick={() => setVerQuemRecebe((v) => !v)}>
              {quantosRecebem === 0
                ? <><BellOff className="h-3.5 w-3.5" /> Ninguém recebe aviso</>
                : <><BellRing className="h-3.5 w-3.5" /> {quantosRecebem} {quantosRecebem === 1 ? "recebe" : "recebem"} aviso</>}
            </Button>
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
              <Link to={voltar}><ArrowLeft className="h-3.5 w-3.5" /> Voltar</Link>
            </Button>
          </div>
        }
      />

      {verQuemRecebe && <QuemRecebe aoFechar={() => setVerQuemRecebe(false)} />}

      {/* O aviso das conversas paradas. Fechar por qualquer caminho conta como
          "Agora não" (acao 'ciente'); clicar fora não fecha. Volta em 1 h. */}
      <Dialog open={!!avisoParadas} onOpenChange={(o) => { if (!o) fecharAviso("ciente"); }}>
        <DialogContent className="max-w-lg gap-0 p-0" onInteractOutside={(e) => e.preventDefault()}>
          {avisoParadas && (() => {
            const a = avisoParadas;
            const total = a.semResposta + a.semEncerrar;
            const dia = (iso: string) => {
              const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
              return d <= 1 ? "há 1 dia" : `há ${d} dias`;
            };
            return (
              <>
                <DialogHeader className="space-y-1 border-b px-5 pb-4 pt-5 text-left">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-500/15">
                      <AlertTriangle className="h-4 w-4 text-amber-500" />
                    </span>
                    <div className="min-w-0">
                      <DialogTitle className="text-base">
                        {total} {total === 1 ? "conversa parada" : "conversas paradas"}
                      </DialogTitle>
                      {numeroAtual && <p className="truncate text-xs text-muted-foreground">{numeroAtual.rotulo}</p>}
                    </div>
                  </div>
                </DialogHeader>

                <div className="space-y-4 px-5 py-4">
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" disabled={!a.semResposta}
                            onClick={() => fecharAviso("ver_sem_resposta")}
                            className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-left transition-colors hover:bg-amber-500/10 disabled:opacity-50">
                      <p className="text-2xl font-semibold tabular-nums text-amber-600 dark:text-amber-400">{a.semResposta}</p>
                      <p className="text-xs leading-snug text-muted-foreground">sem resposta há mais de 24 h</p>
                    </button>
                    <button type="button" disabled={!a.semEncerrar}
                            onClick={() => fecharAviso("ver_sem_resolver")}
                            className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-left transition-colors hover:bg-sky-500/10 disabled:opacity-50">
                      <p className="text-2xl font-semibold tabular-nums text-sky-600 dark:text-sky-400">{a.semEncerrar}</p>
                      <p className="text-xs leading-snug text-muted-foreground">respondidas e abertas há mais de 2 dias</p>
                    </button>
                  </div>

                  {a.maisAntigas.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-xs font-medium text-muted-foreground">Esperando há mais tempo</p>
                      <ul className="divide-y rounded-lg border">
                        {a.maisAntigas.map((c) => (
                          <li key={c.wa_id}>
                            <button type="button" onClick={() => fecharAviso("ver_sem_resposta", c.wa_id)}
                                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/50">
                              <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                              <span className="min-w-0 flex-1 truncate">{c.nome}</span>
                              <span className="shrink-0 text-xs tabular-nums text-amber-600 dark:text-amber-400">{dia(c.desde)}</span>
                              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="rounded-lg bg-muted/50 p-3">
                    <p className="mb-2 text-xs font-medium">Para manter a caixa limpa</p>
                    <ul className="space-y-2 text-xs text-muted-foreground">
                      <li className="flex gap-2">
                        <CheckCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        <span><b className="font-medium text-foreground">Acabou o atendimento?</b> Marque <b className="font-medium text-foreground">Resolvida</b>. Se o cliente escrever de novo, ela volta sozinha.</span>
                      </li>
                      <li className="flex gap-2">
                        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-500" />
                        <span><b className="font-medium text-foreground">Esperando o cliente</b> (foto, comprovante, endereço)? Marque <b className="font-medium text-foreground">Aguardando</b>. Fica assim até você Retomar ou Resolver.</span>
                      </li>
                      <li className="flex gap-2">
                        <ArrowDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <span><b className="font-medium text-foreground">Comece pela mais antiga.</b> Quem espera há mais tempo é quem mais reclama.</span>
                      </li>
                    </ul>
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-2 border-t px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-center text-[11px] text-muted-foreground sm:text-left">Lembramos de novo em 1 hora</p>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row">
                    <Button size="sm" variant="ghost" onClick={() => fecharAviso("ciente")}>Agora não</Button>
                    <Button size="sm" onClick={() => fecharAviso(a.semResposta ? "ver_sem_resposta" : "ver_sem_resolver")}>
                      {a.semResposta ? `Ver as ${a.semResposta} sem resposta` : `Ver as ${a.semEncerrar} abertas`}
                    </Button>
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* ⚠️ Erro e vazio são coisas diferentes, e mostrá-los igual já custou
          caro nesta base: a tela de estoque dos vendedores dizia "ninguém tem
          caixa" quando o que havia era falha de permissão. */}
      {/* ⚠️ CADASTRO VAZIO NÃO PODE VIRAR TELA BRANCA. `carbo_wa_numeros` é
          guardada por `carbo_e_time_interno()`, e quem não estiver nessa lista
          recebe ZERO linhas — sem erro. Sem este aviso, a caixa não consultaria
          nada (o hook tem `enabled`) e a tela ficaria vazia para sempre,
          exatamente como a `bling2_esteira` ficava "travada na primeira coluna"
          para quem não tinha leitura. Falha de consulta não pode virar "nada". */}
      {!carregandoNumeros && !erroNumeros && (numeros?.length ?? 0) === 0 && (
        <CarboCard>
          <CarboCardContent className="p-4">
            <p className="flex items-start gap-1.5 text-xs text-amber-500">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0">
                Nenhum número de WhatsApp disponível para o seu acesso — não é a caixa que está vazia.
              </span>
            </p>
          </CarboCardContent>
        </CarboCard>
      )}

      {(error || erroNumeros) && (
        <CarboCard>
          <CarboCardContent className="p-4">
            <p className="flex items-start gap-1.5 text-xs text-red-500">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
              Não consegui carregar: {((error ?? erroNumeros) as Error).message}
            </p>
          </CarboCardContent>
        </CarboCard>
      )}

      {!error && isLoading && <p className="text-xs text-muted-foreground">Carregando…</p>}

      {!error && !isLoading && lista.length === 0 && (
        <CarboCard>
          <CarboCardContent className="p-6 text-center">
            <p className="text-sm text-muted-foreground">Nenhuma conversa ainda.</p>
          </CarboCardContent>
        </CarboCard>
      )}

      {/* ⚠️ Três colunas a partir do XL, duas no lg: o painel do contato é o
          primeiro a sair quando falta espaço — sem ele dá para atender, sem a
          conversa não. */}
      {lista.length > 0 && (
        /* ⚠️ A altura é O QUE SOBROU (`flex-1 min-h-0`), nunca uma conta. Era
           `h-[calc(100vh-13rem)]`, e o `13rem` era um chute sobre cabeçalho
           mais respiro: a tarja de status, que monta ACIMA desta tela e
           aparece e some sozinha, já fazia a conta errar — a coluna ficava uns
           40px mais alta que o espaço real e a página inteira passava a rolar.
           Conta sobre altura de cabeçalho erra toda vez que alguém acrescenta
           um aviso, e ninguém liga uma coisa à outra.

           ⚠️ E `100vh` estava errado no celular por um segundo motivo: no
           Safari e no Chrome de telefone ele INCLUI a barra de endereço, então
           o pé da lista ficava atrás dela, inalcançável. */
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[clamp(20rem,30vw,24rem)_minmax(0,1fr)] xl:grid-cols-[clamp(22rem,26vw,30rem)_minmax(0,1fr)_19rem]">
          {/* ⚠️ No CELULAR (abaixo do `lg`) é uma coisa OU a outra, como em
              qualquer app de mensagens: a lista, ou a conversa aberta em
              `?de=`. Lado a lado não cabe, e empilhado a conversa ficava abaixo
              de uma lista que já ocupava a tela. Do `lg` para cima nada muda. */}
          <CarboCard className={`min-h-0 min-w-0 overflow-hidden p-0 ${naConversa ? "hidden lg:block" : ""}`}>
            <CarboCardContent className="flex h-full min-h-0 flex-col gap-0 p-0">
              {/* Busca e filtro ficam FORA da área que rola: com 40 conversas,
                  um campo que sobe junto com a lista é um campo que ninguém
                  encontra na hora em que precisa dele. */}
              <div className="shrink-0 space-y-2 border-b p-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5
                                     -translate-y-1/2 text-muted-foreground" />
                  <Input value={busca} onChange={(e) => setBusca(e.target.value)}
                         placeholder="Buscar por nome ou número…"
                         className="h-10 border-border bg-muted/40 pl-8 pr-8 text-base sm:h-9 sm:text-xs
                                    placeholder:text-muted-foreground/70" />
                  {busca && (
                    <button type="button" onClick={() => setBusca("")} aria-label="Limpar busca"
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-sm p-1
                                       text-muted-foreground transition-colors hover:text-foreground">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* ⚠️ O escopo da busca DITO em texto. Os contadores das abas são
                    da caixa inteira — se obedecessem à busca, cada tecla mexeria
                    nos cinco números e o contador deixaria de ser placar. Com
                    busca ativa a aba pode dizer "3" e a lista mostrar zero; sem
                    esta linha isso parece defeito. */}
                {busca.trim() && (
                  <p className="px-0.5 text-[10px] leading-none text-muted-foreground">
                    {buscando
                      ? <>{filtradas.length} com “{busca.trim()}” em todas as abas</>
                      : <>{filtradas.length} de {lista.length} com “{busca.trim()}”</>}
                  </p>
                )}

                {/* ⚠️ Grade de 2 colunas, não uma fila de 5. Em 20rem cada aba de
                    uma fila fica com ~58px e o nome mais longo quebra em duas
                    linhas com o contador órfão embaixo. Aqui cada célula tem
                    ~148px: nada quebra, nada é abreviado e nada fica escondido
                    atrás de menu — filtro escondido fica ligado sem a pessoa
                    perceber, e aí "a conversa sumiu do sistema".

                    "Não lidas" divide a última linha com "Todas" (09/12/2026, dono
                    do processo). Buscando, as abas ficam apagadas: a busca
                    procura em todas. */}
                <div className={`grid grid-cols-2 gap-1 transition-opacity ${buscando ? "opacity-50" : ""}`}
                     data-dica={buscando ? "A busca procura em todas as abas" : undefined}>
                  {FILTROS.map((f) => {
                    const ativo = aba === f.id;
                    const n = contagens[f.id];
                    // Pendentes é a única aba que mede trabalho parado: fica âmbar
                    // mesmo inativa, na mesma cor do placar do cabeçalho da página.
                    const alerta = f.id === "pendentes" && n > 0 && !ativo;
                    return (
                      <button key={f.id} type="button" aria-pressed={ativo}
                              // Buscando, clicar numa aba é voltar a ela: a busca sai.
                              onClick={() => { if (buscando) setBusca(""); setFiltro(f.id); }}
                              className={`flex items-center justify-between gap-1.5 rounded-md border
                                          px-2 py-1.5 text-[11px] font-medium leading-none
                                          transition-colors ${
                                ativo
                                  ? "border-carbo-green/40 bg-carbo-green/10 text-foreground"
                                  : "border-border/60 bg-muted/40 hover:bg-muted/70 hover:text-foreground " +
                                    (alerta ? "text-amber-500" : "text-muted-foreground")}`}>
                        <span className="truncate">{f.rotulo}</span>
                        {/* `tabular-nums` + largura mínima: sem isso, 9 → 10
                            empurra o rótulo e a grade "respira" a cada mensagem
                            que chega pelo Realtime. Zero fica APAGADO — número em
                            destaque numa aba vazia convida ao clique que não leva
                            a lugar nenhum. */}
                        <span className={`min-w-[1.5rem] shrink-0 rounded px-1 py-0.5 text-center
                                          text-[10px] font-semibold tabular-nums ${
                          n === 0 ? "text-muted-foreground/40"
                          : ativo ? "bg-carbo-green/20 text-carbo-green"
                          : alerta ? "bg-amber-500/10 text-amber-500"
                          : "bg-background text-muted-foreground"}`}>
                          {n}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* ── Filtros ────────────────────────────────────────────────
                    ⚠️ NASCE FECHADO, e o botão diz quantos estão ativos. Quatro
                    seletores abertos o tempo todo empurrariam a primeira
                    conversa para fora da tela — o oposto do que uma caixa de
                    entrada precisa fazer. O selo com o número é o que impede o
                    outro defeito: filtro ligado que ninguém lembra de ter
                    ligado, e aí "a conversa sumiu do sistema".

                    ⚠️ E eles NÃO repetem as abas. "Minhas", "Sem responsável" e
                    "Janela aberta" estão logo acima; repetir aqui seria dois
                    lugares para a mesma pergunta. */}
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => setPainelFiltros((v) => !v)}
                          aria-expanded={painelFiltros}
                          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md border
                                      px-2 py-1.5 text-[11px] font-medium leading-none transition-colors ${
                            filtrosAtivos > 0
                              ? "border-carbo-green/40 bg-carbo-green/10 text-foreground"
                              : "border-border/60 bg-muted/40 text-muted-foreground hover:bg-muted/70"}`}>
                    <SlidersHorizontal className="h-3 w-3" />
                    Filtros
                    {filtrosAtivos > 0 && (
                      <span className="rounded bg-carbo-green/20 px-1 py-0.5 text-[10px]
                                       font-semibold tabular-nums text-carbo-green">
                        {filtrosAtivos}
                      </span>
                    )}
                    <ChevronDown className={`h-3 w-3 transition-transform ${painelFiltros ? "rotate-180" : ""}`} />
                  </button>
                  {/* ⚠️ Limpar aparece MESMO com o painel fechado: é justamente
                      fechado que a pessoa esquece que filtrou. */}
                  {filtrosAtivos > 0 && (
                    <button type="button" onClick={() => setFiltros(FILTROS_VAZIOS)}
                            title="Limpar filtros"
                            className="shrink-0 rounded-md border border-border/60 bg-muted/40 p-1.5
                                       text-muted-foreground transition-colors hover:bg-muted/70">
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                {painelFiltros && (
                  <div className="space-y-1">
                    {[
                      { rot: "Responsável", val: filtros.responsavel,
                        set: (v: string) => setFiltros((f) => ({ ...f, responsavel: v || null })),
                        ops: opcoesResponsavel.map((o) => [o.id, o.nome] as const) },
                      { rot: "Etiqueta", val: filtros.tag,
                        set: (v: string) => setFiltros((f) => ({ ...f, tag: v || null })),
                        ops: opcoesTag.map((o) => [o.id, o.nome] as const) },
                      { rot: "Etapa do aviso", val: filtros.etapa,
                        set: (v: string) => setFiltros((f) => ({ ...f, etapa: v || null })),
                        ops: opcoesEtapa.map((k) => [k, NOME_ETAPA[k] ?? k] as const) },
                      { rot: "Status", val: filtros.status,
                        set: (v: string) => setFiltros((f) => ({ ...f, status: (v || null) as TipoFiltros["status"] })),
                        ops: ORDEM_STATUS.filter((e): e is NonNullable<typeof e> => !!e)
                          /* ⚠️ O rótulo sai do MESMO `STATUS` do chip e do
                             cabeçalho de grupo: uma segunda tabela aqui diria
                             "Aberto" num lugar e outra coisa no outro. */
                          .map((e) => [e, STATUS[e].rotulo] as const) },
                    ].map((sel) => (
                      /* ⚠️ Seletor com ZERO opção não é mostrado. Um "Etiqueta:
                         qualquer" sozinho, sem nada para escolher, ocupa altura
                         e promete um recorte que não existe. */
                      sel.ops.length === 0 ? null : (
                        <select key={sel.rot} aria-label={sel.rot}
                                value={sel.val ?? ""} onChange={(e) => sel.set(e.target.value)}
                                className="w-full rounded-md border border-border/60 bg-muted/40 px-2 py-1.5
                                           text-[11px] outline-none focus:border-carbo-green/40">
                          {/* ⚠️ O RÓTULO vai dentro de cada opção, não só no
                              "qualquer". Campo fechado só mostra a opção
                              escolhida: sem isso ele dizia "Carla Reis" — e
                              Carla Reis é o quê, responsável ou etiqueta? É o
                              mesmo defeito do dropdown de produto do /vender,
                              que dizia "Microdistribuidor R$ 11,50" sem o nome
                              do produto, e que só apareceu renderizando. */}
                          <option value="">{sel.rot}: qualquer</option>
                          {sel.ops.map(([v, r]) => (
                            <option key={v} value={v}>{sel.rot}: {r}</option>
                          ))}
                        </select>
                      )
                    ))}
                    <select aria-label="Ordenar" value={filtros.ordem}
                            onChange={(e) => setFiltros((f) => ({ ...f, ordem: e.target.value as TipoFiltros["ordem"] }))}
                            className="w-full rounded-md border border-border/60 bg-muted/40 px-2 py-1.5
                                       text-[11px] outline-none focus:border-carbo-green/40">
                      <option value="recentes">Mais recentes primeiro</option>
                      <option value="antigas">Mais antigas primeiro</option>
                      <option value="espera">Esperando há mais tempo</option>
                      <option value="janela">Janela fechando primeiro</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-0">
                {/* ⚠️ "Nada casou com a busca" é diferente de "não há conversa".
                    O segundo vive fora daqui; este só precisa mostrar a saída —
                    senão a lista some e parece que os dados sumiram. */}
                {visiveis.length === 0 ? (
                  <div className="px-3 py-8 text-center">
                    <SearchX className="mx-auto h-5 w-5 text-muted-foreground/60" />
                    <p className="mt-2 text-xs text-muted-foreground">
                      Nenhuma conversa com esse filtro.
                    </p>
                    <p className="mx-auto mt-1 max-w-[15rem] text-[10px] text-muted-foreground/80">
                      {busca.trim()
                        ? <>Nada casou com “{busca.trim()}” em nenhuma data deste número.</>
                        : <>São {lista.length} conversas no total — troque o filtro para vê-las.</>}
                    </p>
                    {/* ⚠️ A busca vai ao histórico inteiro DESTE número; o
                        contato pode ter escrito em outro (01/12/2026). */}
                    {(achadosFora ?? []).length > 0 && (
                      <div className="mt-3 flex flex-col items-center gap-1.5">
                        <p className="text-[11px] text-muted-foreground">Achei em:</p>
                        {(achadosFora ?? []).map((a) => (
                          <Link key={a.numero_id}
                                to={`/conversas?numero=${encodeURIComponent(a.numero_id)}&busca=${encodeURIComponent(busca.trim())}`}
                                className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-2.5 py-1
                                           text-[11px] hover:bg-muted">
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: a.cor ?? "#64748B" }} />
                            {a.rotulo} · {a.conversas} {a.conversas === 1 ? "conversa" : "conversas"}
                          </Link>
                        ))}
                      </div>
                    )}
                    {/* ⚠️ Ele limpa os TRÊS recortes — aba, busca e filtros.
                        Antes zerava só os dois primeiros, e a lista ficava
                        vazia depois do clique quando quem a esvaziou tinha sido
                        um filtro: um botão que promete desfazer e não desfaz é
                        pior que botão nenhum, porque a pessoa conclui que não
                        há conversa nenhuma. Pela mesma razão ele aparece também
                        quando só há filtro ativo. */}
                    {(busca.trim() || aba !== "todas" || filtrosAtivos > 0) && (
                      <Button size="sm" variant="outline" className="mt-3 h-7 text-[11px]"
                              onClick={() => { setBusca(""); setFiltro("todas"); setFiltros(FILTROS_VAZIOS); }}>
                        Limpar busca e filtros
                      </Button>
                    )}
                  </div>
                ) : (
                  /* ⚠️ Lista ÚNICA, pela ordem escolhida (05/12/2026, dono do
                     processo, no molde do ChatGuru). Antes era agrupada por
                     situação, e marcar Resolvida/Aguardando MUDAVA a conversa
                     de grupo — ela sumia de onde a pessoa estava olhando. Hoje
                     a situação é só o chip da linha; quem recorta por situação
                     são as abas e o filtro "Status". Desenha 100 por vez. */
                  <>
                    {visiveis.slice(0, mostrarAte.lista ?? PASSO_LISTA).map((c) => (
                      <LinhaDaConversa key={c.wa_id} c={c}
                                       selecionada={atual?.wa_id === c.wa_id}
                                       atendendo={quemAtende.get(c.wa_id) ?? null}
                                       destaque={comDestaque.has(c.wa_id)}
                                       comBusca={!!busca.trim()} onAbrir={abrir} />
                    ))}
                    {visiveis.length > (mostrarAte.lista ?? PASSO_LISTA) && (
                      <button type="button"
                              onClick={() => setMostrarAte((m) => ({
                                ...m, lista: (m.lista ?? PASSO_LISTA) + PASSO_LISTA * 3,
                              }))}
                              className="w-full border-b border-border/60 px-3 py-2.5 text-center text-[11px]
                                         font-medium text-muted-foreground hover:bg-muted/40 hover:text-foreground">
                        Mostrar mais {Math.min(PASSO_LISTA * 3, visiveis.length - (mostrarAte.lista ?? PASSO_LISTA))}
                        {" "}· faltam {visiveis.length - (mostrarAte.lista ?? PASSO_LISTA)}
                      </button>
                    )}
                  </>
                )}
                {/* ⚠️ (fase 3b) As quietas — resolvidas e as que só receberam
                    aviso — vêm em página. Elas só aparecem em "Todas". */}
                {abaLista === "todas" && (caixa?.quietasTotal ?? 0) > (caixa?.quietasCarregadas ?? 0) && (
                  <button type="button" onClick={() => setLimiteQuietas((n) => n + 300)}
                          className="w-full px-3 py-2.5 text-center text-[11px] font-medium
                                     text-muted-foreground hover:bg-muted/40 hover:text-foreground">
                    Carregar mais antigas · faltam {(caixa?.quietasTotal ?? 0) - (caixa?.quietasCarregadas ?? 0)}
                  </button>
                )}
                {/* ⚠️ Depois das quietas dos 30 dias, o histórico de ANTES
                    (20261261) — só se alguém pedir, de 300 em 300. */}
                {abaLista === "todas" && semBuscaServidor && caixa
                  && (caixa.quietasTotal ?? 0) <= (caixa.quietasCarregadas ?? 0) && (
                  antigasQ.error ? (
                    <p className="flex items-start gap-1.5 px-3 py-2.5 text-[11px] text-red-500">
                      <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
                      Não consegui carregar as anteriores: {(antigasQ.error as Error).message}
                    </p>
                  ) : antigasQ.isFetching ? (
                    <p className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-[11px] text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" /> Carregando…
                    </p>
                  ) : !pedirAntigas ? (
                    <button type="button" onClick={() => setPedirAntigas(true)}
                            className="w-full px-3 py-2.5 text-center text-[11px] font-medium
                                       text-muted-foreground hover:bg-muted/40 hover:text-foreground">
                      Carregar conversas de antes dos últimos 30 dias
                    </button>
                  ) : antigasQ.hasNextPage ? (
                    <button type="button" onClick={() => { void antigasQ.fetchNextPage(); }}
                            className="w-full px-3 py-2.5 text-center text-[11px] font-medium
                                       text-muted-foreground hover:bg-muted/40 hover:text-foreground">
                      Carregar mais antigas · faltam {Math.max(0, antigasTotal - (antigasQ.data?.pages ?? []).reduce((n, pg) => n + pg.conversas.length, 0))}
                    </button>
                  ) : (
                    <p className="px-3 py-2.5 text-center text-[11px] text-muted-foreground/70">
                      {antigasTotal > 0 ? `Todo o histórico carregado · ${antigasTotal} de antes dos 30 dias` : "Não há conversas de antes dos 30 dias"}
                    </p>
                  )
                )}
              </div>
            </CarboCardContent>
          </CarboCard>

          {atualCompleta && <Conversa key={atualCompleta.wa_id} c={atualCompleta} onVerPedido={setVerPedido}
                              aoVoltar={fecharConversa} ocultarNoCelular={!naConversa}
                              historico={{
                                carregando: historico.isLoading,
                                erro: historico.error ? (historico.error as Error).message : null,
                                tentar: () => { void historico.refetch(); },
                              }} />}
          {!atualCompleta && !aberta && (
            <ResumoConversas lista={listaJanela} numeroId={numeroId} numeroRotulo={numeroAtual?.rotulo ?? null}
                             meuId={meuId} carregandoLista={isLoading}
                             className="hidden lg:flex xl:col-span-2"
                             onFiltrar={({ aba: a, status: st }) => {
                               const p = new URLSearchParams(window.location.search);
                               if (a) p.set("aba", a.replace("_", "-")); else p.delete("aba");
                               if (st) p.set("status", st); else p.delete("status");
                               setParams(p, { replace: true });
                             }} />
          )}
          {!atualCompleta && aberta && (
            <CarboCard className="hidden h-full min-h-0 min-w-0 flex-col items-center justify-center p-6 lg:flex">
              {historico.isLoading
                ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                : historico.error
                  ? <p className="text-sm text-red-500">{(historico.error as Error).message}</p>
                  : <p className="text-sm text-muted-foreground">Nenhuma conversa com {aberta} neste número.</p>}
            </CarboCard>
          )}
          {atualCompleta && <PainelContato key={`p-${atualCompleta.wa_id}`} c={atualCompleta} meuId={meuId}
                                   onVerPedido={setVerPedido} />}
        </div>
      )}

      {/* ⚠️ FORA do grid das três colunas, e é de propósito: ele é um diálogo
          e o grid tem `min-h-0` com colunas que rolam — montado lá dentro, o
          card herdaria aquele recorte e a parte de baixo dele ficaria cortada
          sem barra de rolagem, que é o modo de falhar do `min-h-0` ao
          contrário. */}
      {verPedido != null && (
        <CardDoPedido blingId={verPedido} onClose={() => setVerPedido(null)} />
      )}
    </div>
  );
}
