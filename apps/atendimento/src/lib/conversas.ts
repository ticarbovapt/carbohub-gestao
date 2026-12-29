/**
 * As conversas do WhatsApp oficial — as regras, sem IO.
 *
 * ⚠️ Módulo separado do hook DE PROPÓSITO: o hook importa o cliente do
 * Supabase, e importar o cliente num teste derruba a suíte antes da primeira
 * asserção. Mesma razão pela qual `melhorEnvioParse.ts` e `metaTemplate.ts`
 * são módulos puros — a regra que decide alguma coisa fica onde o teste
 * alcança.
 *
 * ⚠️ Este é o ÚNICO lugar onde elas existem. Número da Cloud API não aparece na
 * Caixa de Entrada do Meta Business Suite (aquela tela só aceita número do
 * aplicativo WhatsApp Business), e a Cloud API não tem endpoint de histórico.
 * O que o webhook não gravou existe só no celular do cliente.
 *
 * Ler vem da view `carbo_wa_conversas`; responder vai pela edge function
 * `whatsapp-responder`, que confere a janela de 24 h antes de chamar a Meta.
 */

/** ⚠️ A janela de 24 h é a regra central do atendimento oficial.
 *
 * Ela abre quando o CLIENTE escreve. Dentro dela dá para responder em texto
 * livre; fora, a Meta recusa com 131047 e nenhum dos seis templates da esteira
 * serve para responder dúvida — eles avisam sobre o pedido, não conversam.
 *
 * Por isso o relógio é a informação mais importante da tela, não um detalhe. */
export const JANELA_MS = 24 * 60 * 60 * 1000;

export interface MensagemConversa {
  wamid: string;
  wa_id: string;
  /** ⚠️ Por qual NÚMERO NOSSO ela passou. Desde 02/10/2026 o WABA tem três
   *  (serviço, CarboZé Clube/recompra e carrinho), e a janela de 24 h da Meta é
   *  por PAR — nosso número ↔ cliente. A mesma pessoa em dois números são DUAS
   *  conversas, com janelas, status e etiquetas independentes. */
  numero_id?: string | null;
  cliente: string | null;
  direcao: "entrada" | "saida";
  tipo: string;
  texto: string | null;
  midia_id: string | null;
  ocorrido_em: string;
  bling_id: number | null;
  sobre_a_etapa: string | null;
  /** ⚠️ `false` significa que o pedido foi DEDUZIDO do último aviso enviado
   *  àquele número, não lido do `context.id` da resposta. Quase sempre certo,
   *  mas a tela precisa dizer qual dos dois — aproximação que se passa por
   *  certeza é como alguém responde sobre o pedido errado. */
  vinculo_exato: boolean;
  /** ⚠️ Quem CLICOU em enviar. Nulo em entrada (é o cliente) e em aviso
   *  automático da esteira (é o sistema) — nos dois casos nulo é informação,
   *  não falta de dado, e por isso a tela não escreve "—" no lugar. */
  enviado_por_nome?: string | null;
  /** O nome do CADASTRO. Existe desde o primeiro aviso, muito antes de a pessoa
   *  responder — é ele que tira a lista de "vinte números soltos". */
  cliente_pedido: string | null;
  /** O nome que a PESSOA escolheu no perfil do WhatsApp. Só existe depois que
   *  ela escreve, e diverge do cadastro com frequência (apelido, empresa). */
  nome_whatsapp: string | null;
  /** O sufixo do botão URL que foi enviado — o código de rastreio. A base
   *  (rastreio.carboze.com.br/rastreio/) está no template aprovado, não aqui.
   *  Null nos templates sem botão e em toda mensagem que não é da esteira. */
  botao_rastreio: string | null;
  /** ⚠️ O que a Meta disse DEPOIS de aceitar o envio. Aceitar não é entregar: o
   *  áudio que ninguém recebeu voltou com `falhou` pelo webhook, e enquanto
   *  isso não chegava à tela o balão ficava idêntico ao que deu certo — quem
   *  atendeu ia embora achando que respondeu. Null = ainda sem status (e toda
   *  mensagem de entrada é assim). */
  status?: string | null;
  erro_codigo?: number | null;
  erro_detalhe?: string | null;
  /** O wamid da mensagem que ESTA cita (o `context` da Cloud API): o cliente
   *  respondendo a algo nosso, ou nós respondendo citando. Só vem da leitura da
   *  conversa aberta (20261198); a lista não o traz. */
  responde_a?: string | null;
  /** Quando esta linha é uma REAÇÃO do cliente: a mensagem a que ela se refere. */
  reage_a?: string | null;
  /** A reação que NÓS pusemos nesta mensagem (nulo = nenhuma) e quem pôs. */
  nossa_reacao?: string | null;
  nossa_reacao_por?: string | null;
}

/**
 * O estado da conversa para quem atende.
 *
 * ⚠️ Três, e não dois. "Tem mensagem do cliente" e "precisa de resposta" são
 * coisas diferentes — metade das respostas é "Ok recebido", o cliente
 * ENCERRANDO a conversa. Tratar as duas como uma faz a pendência de verdade se
 * perder no meio dos agradecimentos, com a janela de 24 h correndo em cima
 * justamente dela.
 */
/**
 * O status de atendimento da conversa.
 *
 * ⚠️ DOIS deles são calculados e DOIS são clicados, e essa divisão é a decisão
 * mais importante desta tela:
 *
 *   aberto          cliente falou por último  → sai da conversa, ninguém clica
 *   em_atendimento  gente nossa falou por último → idem
 *   aguardando      esperando o cliente ou outro setor → decisão humana
 *   resolvido       encerrado até o cliente voltar     → decisão humana
 *
 * Deixar "aberto" e "em atendimento" na mão de alguém cria a doença conhecida
 * dessas ferramentas: o status manual briga com a realidade, e quem lê a fila
 * passa a não confiar nela. Ninguém mantém etiqueta à mão a cada mensagem que
 * chega — mas o sistema sabe, sem falhar, quem falou por último.
 *
 * E o contrário também vale: "estou esperando o cliente mandar o comprovante"
 * não está escrito em lugar nenhum da conversa. Isso só uma pessoa sabe, e por
 * isso esses dois são clicados.
 */
export type StatusAtendimento = "aberto" | "em_atendimento" | "aguardando" | "resolvido";

export interface Atendimento {
  wa_id: string;
  status: StatusAtendimento;
  /** Quando a decisão foi tomada — é com isto que a reabertura é comparada. */
  desde: string;
  responsavel: string | null;
  responsavel_nome: string | null;
}

export interface TagConversa {
  id: string;
  nome: string;
  cor: string;
  /** Etiqueta do sistema (pós-venda). Ausente = criada pelo time. */
  padrao?: boolean;
  /** problema · andamento · resolucao (20261255) · venda (20261271). Nulo = criada pelo time. */
  grupo?: "problema" | "andamento" | "resolucao" | "venda" | null;
  /** Na de resolução: a pendente que ela fecha ("Reembolso feito" → "Reembolso pendente"). */
  encerra?: string | null;
}

/**
 * O status que VALE agora.
 *
 * ⚠️ `resolvido` REABRE quando o cliente escreve depois da decisão; uma
 * pergunta nova não pode ficar escondida atrás de uma decisão de ontem.
 * `aguardando` NÃO reabre: só sai à mão (Retomar ou Resolver).
 *
 * ⚠️ `em_atendimento` NÃO reabre: ele significa que alguém está cuidando, e
 * mensagem nova do cliente é justamente o que se espera durante um
 * atendimento. Rebaixá-lo para "aberto" tiraria a conversa da mão de quem está
 * nela e faria outra pessoa responder por cima.
 *
 * Sem atendimento registrado, o status sai da realidade: há pergunta pendente
 * → `aberto`; não há → `null`, que a tela mostra como conversa sem pendência.
 * Marcar tudo como "aberto" encheria a fila de conversa que ninguém precisa
 * abrir, que é o mesmo que não ter fila.
 */
export function statusEfetivo(
  at: Atendimento | null | undefined,
  ultimaEntradaEm: string | null,
  aguardando: number,
  respondidaPorGente: boolean,
): StatusAtendimento | null {
  // ── Primeiro a decisão humana ─────────────────────────────────────────────
  //
  // ⚠️ AGUARDANDO só muda À MÃO (03/12/2026, dono do processo: "se marcar
  // aguardando só deve mudar manualmente para resolvido ou para aberto"). A
  // mensagem nova do cliente aparece na conversa, mas a marca fica.
  // ⚠️ RESOLVIDO reabre quando o cliente escreve depois: uma pergunta nova não
  // pode ficar escondida numa conversa encerrada. É a mesma regra que fez
  // `resolvido_ate` ser data e não booleano.
  // Espelho no banco: as funções trocadas pela 20261254 (`carbo_wa_status_agora`,
  // contagem do menu, carga/Minha fila, Ao vivo). Mudou aqui, mude lá.
  if (at?.status === "aguardando") return "aguardando";
  if (at?.status === "resolvido") {
    const reabriu = !!ultimaEntradaEm &&
      new Date(ultimaEntradaEm).getTime() > new Date(at.desde).getTime();
    if (!reabriu) return "resolvido";
  }

  // ── O resto sai da conversa, não de um clique ────────────────────────────
  //
  // Cliente falou por último → aberto. Gente nossa falou por último → em
  // atendimento. Ninguém precisa manter isso à mão, e por isso ele nunca fica
  // desatualizado.
  if (aguardando > 0) return "aberto";

  // ⚠️ Aviso automático da esteira NÃO é atendimento. Uma conversa em que só
  // saiu o "nota fiscal emitida" e o cliente nunca respondeu viraria
  // "em atendimento" sem ninguém ter atendido — e a fila do time encheria de
  // trabalho que não existe.
  return respondidaPorGente ? "em_atendimento" : null;
}

/**
 * A conversa foi REABERTA pelo cliente?
 *
 * ⚠️ Existe para a tela poder DIZER isso. Reabertura silenciosa é a queixa
 * clássica dessas ferramentas: quem marcou resolvido acha que o sistema desfez
 * o trabalho dele. O comportamento está certo; o que faltava era o aviso.
 */
export function foiReaberta(
  at: Atendimento | null | undefined,
  ultimaEntradaEm: string | null,
): boolean {
  if (!at || at.status !== "resolvido") return false;
  return !!ultimaEntradaEm &&
    new Date(ultimaEntradaEm).getTime() > new Date(at.desde).getTime();
}

export type EstadoConversa = "precisa_resposta" | "resolvida" | "sem_pendencia";
export type SugestaoConversa = "agradecimento" | "automatica" | null;

export interface Conversa {
  wa_id: string;
  /** De qual número NOSSO é esta conversa. Toda escrita (status, responsável,
   *  etiqueta, recado, resposta) precisa dele: as chaves viraram o PAR. */
  numero_id: string | null;
  cliente: string | null;
  ultima_em: string;
  ultima_texto: string | null;
  /** ⚠️ O TIPO da última mensagem, porque `ultima_texto` nulo não diz POR QUÊ.
   *  A lista escrevia "(arquivo)" para todo texto nulo — inclusive para
   *  `unsupported`, em que não há arquivo nenhum e nunca vai haver. Prévia que
   *  inventa um anexo faz alguém abrir a conversa procurando um arquivo. */
  ultima_tipo: string;
  ultima_direcao: "entrada" | "saida";
  /** Quantas mensagens do cliente ainda não foram respondidas por nós. */
  aguardando: number;
  /** Quando a janela fecha. `null` = o cliente nunca escreveu. */
  janela_ate: string | null;
  /** ⚠️ Segundo nome, mostrado numa linha discreta QUANDO diferente do
   *  principal. Quem procura pelo nome que viu no WhatsApp precisa achar; quem
   *  procura pelo do pedido também. */
  nome_whatsapp: string | null;
  bling_id: number | null;
  sobre_a_etapa: string | null;
  mensagens: MensagemConversa[];
  estado: EstadoConversa;
  /** Quando alguém marcou como tratada. Null = nunca foi marcada. */
  resolvido_ate: string | null;
  /** ⚠️ SUGESTÃO, não decisão. A última mensagem do cliente parece só um
   *  agradecimento — a tela oferece resolver com um clique, e não resolve
   *  sozinha. Aproximação que se passa por certeza é como uma pergunta de
   *  verdade some da fila. */
  parece_encerrada: boolean;
  /** Qual sugestão: "agradecimento" (só um ok/obrigado) ou "automatica"
   *  (resposta automática do WhatsApp do cliente). Null = nenhuma. */
  sugestao: SugestaoConversa;
  /** A PRIMEIRA mensagem do cliente ainda sem resposta que PEDE resposta — de
   *  onde conta a espera ("ok"/👍/"obrigado" não começam espera). Null = não
   *  espera nada. */
  aguardando_desde: string | null;
  /** O que o time decidiu — já com a reabertura aplicada. Null = sem status. */
  status: StatusAtendimento | null;
  responsavel: string | null;
  responsavel_nome: string | null;
  tags: TagConversa[];
  /** A última mensagem DO CLIENTE. É ela que reabre `aguardando`/`resolvido`. */
  ultima_entrada_em: string | null;
  /** A última resposta de GENTE (aviso automático não conta). É ela que faz a
   *  conversa marcada "não lida" voltar a lida: quem respondeu leu. */
  ultima_resposta_em?: string | null;
  /** Dia (AAAA-MM-DD) marcado para RETOMAR CONTATO (20261263). Ausente = sem
   *  lembrete. */
  retomar_dia?: string | null;
  /** O dia chegou e ninguém do time escreveu desde então: a conversa fica FIXA
   *  no topo (`fixarRetomadas`). */
  retomar_vencida?: boolean;
  /** Não lida pelo TIME (`conversaNaoLida` + `carbo_wa_leitura`). Ausente =
   *  leitura não carregada: a tela cai na regra antiga (sem resposta = negrito). */
  nao_lida?: boolean;
  /** ⚠️ O cliente escreveu depois de alguém marcar aguardando/resolvido. A tela
   *  DIZ isso — reabertura silenciosa faz quem marcou achar que o sistema
   *  desfez o trabalho dele. */
  reaberta: boolean;
}

export function janelaAberta(janela_ate: string | null): boolean {
  return !!janela_ate && new Date(janela_ate).getTime() > Date.now();
}

/** Quanto falta, em texto curto. Vazio quando já fechou. */
export function faltaDaJanela(janela_ate: string | null): string {
  if (!janela_ate) return "";
  const ms = new Date(janela_ate).getTime() - Date.now();
  if (ms <= 0) return "";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h${String(m).padStart(2, "0")}` : `${m} min`;
}

/**
 * A última mensagem do cliente é só um "ok"?
 *
 * ⚠️ Serve para SUGERIR, nunca para esconder. O método é subtrativo: tira do
 * texto todas as palavras de encerramento conhecidas e vê se sobrou alguma
 * coisa. "Ok recebido" fica vazio; "Ok mas não chegou" sobra "mas nao chegou",
 * e não é encerramento.
 *
 * Assim um agradecimento com uma pergunta grudada NUNCA passa por
 * agradecimento — que é o erro que não se pode cometer aqui. O contrário
 * (deixar de sugerir) custa um clique.
 */
const ENCERRAMENTOS = [
  "ok", "okay", "oki", "blz", "beleza", "certo", "combinado", "fechado",
  "obrigado", "obrigada", "obg", "vlw", "valeu", "grato", "grata",
  "recebi", "recebido", "chegou", "entendi", "perfeito", "otimo", "excelente",
  "show", "top", "joia", "tudo", "bem", "bom", "boa", "sim", "isso", "eh",
  "de", "mais", "abraco", "bs", "abs", "att",
  // Acrescentadas em 06/11/2026, medidas nas conversas reais. ⚠️ A MESMA lista
  // mora em `public.carbo_wa_pede_resposta` (migração 20261148), que decide o
  // que o Painel do atendimento conta como "pede resposta". Mudou uma, mude a
  // outra. ⚠️ FORA de propósito: "dia/tarde/noite" ("Bom dia" sozinho costuma
  // abrir uma conversa) e "sem/problema/avaria/entrega" ("sem entrega" e
  // "avaria" são reclamação — juntas, todas sairiam como agradecimento), e
  // "nada/ate/foi" ("até agora nada", "chegou nada", "já foi entregue").
  "okk", "obgd", "muito", "pela", "pelo", "atencao", "retorno", "agilidade", "gentileza",
  "agradeco", "agradecido", "agradecida", "deus", "abencoe",
  "certinho", "certinha", "direitinho", "tranquilo", "maravilha", "positivo",
  "confirmado", "confirmo", "ja", "ta", "to", "td", "tb", "tbm", "tambem", "sucesso",
  "entregue", "recebida", "recebidos", "recebidas", "chegaram", "bacana", "legal", "certa",
  "aqui", "agora", "o", "a", "os", "as", "e", "esta", "grande",
  "ordem", "conforme",
  "vou", "vamos", "testar", "usar",
];

/** ⚠️ Emoji de aprovação é encerramento; emoji qualquer NÃO é. `👍` sozinho é
 *  um "ok"; `🤔` sozinho é uma dúvida, e sugerir fechar ali seria o erro que
 *  esta função não pode cometer. Por isso a lista é explícita, e o que não
 *  está nela não vira sugestão. */
const EMOJI_OK = ["👍", "👌", "🙏", "✅", "❤️", "❤", "💚", "😊", "🙂", "😉", "🤝", "👏", "🚀", "🫂", "🥰", "😁", "😀", "🙌", "💪", "👊"];

/**
 * Resposta AUTOMÁTICA do WhatsApp Business do CLIENTE (ou de outra empresa):
 * "ACAssistência agradece seu contato", "Deixe seu nome e recado…". Medido na
 * tela em 23/11/2026: elas contavam como pergunta sem resposta. É SUGESTÃO,
 * como o agradecimento — a tela oferece resolver, nunca resolve sozinha.
 */
const AUTOMATICA = [
  /agradece (o |a )?(seu |sua )?(contato|mensagem)/,
  /agradecemos (o |a )?(seu |sua )?(contato|mensagem)/,
  /obrigad[oa] por (entrar em contato|sua mensagem|seu contato|nos contatar)/,
  /mensagem automatica/, /resposta automatica/,
  /deixe (seu nome|sua mensagem|seu recado|o seu recado)/,
  /no momento nao (podemos|estamos|conseguimos)/,
  /(estamos )?fora do (nosso )?horario (de atendimento)?/,
  /nosso horario de atendimento/,
  /(retornaremos|responderemos|entraremos em contato) (o mais breve|em breve|assim que)/,
  /em breve (retornaremos|responderemos|entraremos em contato)/,
  /como (podemos|posso) (te |lhe )?ajudar/,
];

export function pareceRespostaAutomatica(texto: string | null): boolean {
  if (!texto) return false;
  const t = texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
  return AUTOMATICA.some((re) => re.test(t));
}

/** Nossa mensagem que ENCERRA a espera do cliente: resposta de gente. Aviso
 *  automático da esteira (template sem autor) NÃO é resposta (23/11/2026):
 *  pergunta seguida de "NF emitida" saía da fila sem ninguém responder. O
 *  template mandado por uma PESSOA (retomada) conta — ela agiu. */
export function ehRespostaDeGente(m: Pick<MensagemConversa, "direcao" | "tipo" | "enviado_por_nome">): boolean {
  return m.direcao === "saida" && (m.tipo !== "template" || !!m.enviado_por_nome);
}

/** Esta mensagem do cliente PEDE resposta? ESPELHO (aproximado) de
 *  `public.carbo_wa_pede_resposta`: reação e figurinha não pedem; mídia pede;
 *  "ok", 👍, "obrigado" e a resposta automática do WhatsApp Business do
 *  cliente não pedem. É ela que diz de onde a ESPERA conta (02/12/2026). */
export function pedeResposta(m: Pick<MensagemConversa, "tipo" | "texto">): boolean {
  if (m.tipo === "reaction" || m.tipo === "sticker") return false;
  if (["audio", "voice", "image", "video", "document", "location", "contacts"].includes(m.tipo)) return true;
  if (!m.texto?.trim()) return !["text", "button", "interactive"].includes(m.tipo);
  return !pareceRespostaAutomatica(m.texto) && !pareceEncerramento(m.texto);
}

export function pareceEncerramento(texto: string | null): boolean {
  if (!texto) return false;
  const t = texto.trim();
  // Pergunta explícita nunca é encerramento, por mais curta que seja.
  if (t.includes("?")) return false;
  // Texto longo raramente é só um "ok", e o custo de errar cresce com o
  // tamanho: uma reclamação de três linhas não pode virar sugestão de fechar.
  if (t.length > 60) return false;

  // Tira os emoji de aprovação ANTES de limpar, guardando que existiam: é o que
  // distingue "só um joinha" de "só um símbolo qualquer".
  let base = t;
  let temEmojiOk = false;
  for (const e of EMOJI_OK) {
    if (base.includes(e)) { temEmojiOk = true; base = base.split(e).join(" "); }
  }

  const limpo = base
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    // Emoji, pontuação e símbolos somem: 👍 e "!!!" são encerramento tanto
    // quanto "ok".
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  // Sobrou nada: vale como encerramento só se o que havia era emoji de
  // aprovação.
  if (!limpo.length) return temEmojiOk;
  return limpo.every((palavra) => ENCERRAMENTOS.includes(palavra));
}

/**
 * Agrupa as mensagens por pessoa.
 *
 * ⚠️ Agrupar por `wa_id` e não por pedido é deliberado: a janela é da PESSOA.
 * Quem tem dois pedidos abertos tem uma conversa só, e separar por pedido faria
 * a tela mostrar duas caixas onde só uma pode receber resposta.
 */
export function agruparConversas(
  linhas: MensagemConversa[],
  janelas: Record<string, string | null>,
  resolvidos: Record<string, string> = {},
  atendimentos: Record<string, Atendimento> = {},
  tagsPorConversa: Record<string, TagConversa[]> = {},
): Conversa[] {
  const porPessoa = new Map<string, MensagemConversa[]>();
  for (const l of linhas) {
    if (!porPessoa.has(l.wa_id)) porPessoa.set(l.wa_id, []);
    porPessoa.get(l.wa_id)!.push(l);
  }

  const conversas: Conversa[] = [];
  for (const [wa_id, msgs] of porPessoa) {
    // ⚠️ O número sai das MENSAGENS, não de um parâmetro: a lista já vem
    // filtrada por número, então todas as linhas do grupo têm o mesmo. Pegar o
    // primeiro não-nulo tolera linha antiga sem a coluna, que a migração
    // preencheu mas um cache velho poderia não ter.
    const numeroDaConversa = msgs.find((m) => m.numero_id)?.numero_id ?? null;
    const ordenadas = [...msgs].sort(
      (a, b) => new Date(a.ocorrido_em).getTime() - new Date(b.ocorrido_em).getTime());
    const ultima = ordenadas[ordenadas.length - 1];

    // ⚠️ DOIS cortes, e vale o mais recente: a nossa última resposta e a marca
    // de "resolvida". Sem o segundo, "Ok obrigado" ficaria pendente para sempre
    // — a única forma de zerar seria responder um "de nada" ao cliente.
    const ultimaNossa = [...ordenadas].reverse().find(ehRespostaDeGente);
    const corteResposta = ultimaNossa ? new Date(ultimaNossa.ocorrido_em).getTime() : 0;
    const resolvidoAte = resolvidos[wa_id] ?? null;
    const corteResolvido = resolvidoAte ? new Date(resolvidoAte).getTime() : 0;
    const corte = Math.max(corteResposta, corteResolvido);

    // A última do CLIENTE — é ela que reabre `aguardando` e `resolvido`, e ela
    // existe mesmo quando já foi respondida (então não dá para reusar
    // `pendentes`, que só olha o que veio depois do corte).
    const ultimaEntrada = [...ordenadas].reverse().find((m) => m.direcao === "entrada");
    const ultimaEntradaEm = ultimaEntrada?.ocorrido_em ?? null;

    const pendentes = ordenadas.filter(
      (m) => m.direcao === "entrada" && new Date(m.ocorrido_em).getTime() > corte);
    const aguardando = pendentes.length;

    const estado: EstadoConversa =
      aguardando > 0 ? "precisa_resposta"
      : corteResolvido >= corteResposta && corteResolvido > 0 ? "resolvida"
      : "sem_pendencia";

    // A sugestão olha só a ÚLTIMA pendente: é ela que a pessoa vai ler ao abrir.
    const textoPendente = aguardando > 0 ? pendentes[pendentes.length - 1].texto : null;
    const sugestao: SugestaoConversa =
      aguardando === 0 ? null
      : pareceRespostaAutomatica(textoPendente) ? "automatica"
      : pareceEncerramento(textoPendente) ? "agradecimento"
      : null;
    const parece_encerrada = sugestao !== null;

    // O pedido vem da mensagem mais recente que tenha um — a conversa é da
    // pessoa, mas o assunto é o do último contato.
    const comPedido = [...ordenadas].reverse().find((m) => m.bling_id != null);

    // ⚠️ O nome do PEDIDO na frente. Ele existe desde o primeiro aviso; o do
    // WhatsApp só depois que a pessoa escreve, e é ele que hoje deixa vinte
    // linhas como número puro.
    const doPedido = ordenadas.find((m) => m.cliente_pedido)?.cliente_pedido ?? null;
    const doWhats = ordenadas.find((m) => m.nome_whatsapp)?.nome_whatsapp ?? null;

    conversas.push({
      wa_id,
      numero_id: numeroDaConversa,
      cliente: nomeLegivel(doPedido ?? doWhats) || null,
      // Só vale mostrar o segundo quando ele diz alguma coisa a mais.
      nome_whatsapp:
        doWhats && doPedido &&
        doWhats.trim().toLowerCase() !== doPedido.trim().toLowerCase()
          ? doWhats : null,
      ultima_em: ultima.ocorrido_em,
      ultima_texto: ultima.texto,
      ultima_tipo: ultima.tipo,
      ultima_direcao: ultima.direcao,
      aguardando,
      janela_ate: janelas[wa_id] ?? null,
      bling_id: comPedido?.bling_id ?? null,
      sobre_a_etapa: comPedido?.sobre_a_etapa ?? null,
      mensagens: ordenadas,
      estado,
      resolvido_ate: resolvidoAte,
      parece_encerrada,
      sugestao,
      // ⚠️ Da 1ª pendente que PEDE resposta (02/12/2026): o "obrigado" ao
      // aviso do dia da compra fazia a pergunta de semanas depois aparecer
      // "há 43 dias". Mais mensagens depois não mudam o início.
      aguardando_desde: pendentes.find(pedeResposta)?.ocorrido_em ?? null,
      // ⚠️ `respondidaPorGente` olha o TIPO: aviso automático da esteira não é
      // atendimento, e sem essa distinção toda conversa que recebeu um
      // "nota fiscal emitida" apareceria como "em atendimento" sem ninguém ter
      // atendido.
      status: statusEfetivo(
        atendimentos[wa_id], ultimaEntradaEm, aguardando, !!ultimaNossa),
      reaberta: foiReaberta(atendimentos[wa_id], ultimaEntradaEm),
      responsavel: atendimentos[wa_id]?.responsavel ?? null,
      responsavel_nome: atendimentos[wa_id]?.responsavel_nome ?? null,
      tags: tagsPorConversa[wa_id] ?? [],
      ultima_entrada_em: ultimaEntradaEm,
      ultima_resposta_em: ultimaNossa?.ocorrido_em ?? null,
    });
  }

  // ⚠️ Quem espera resposta primeiro, e dentro disso o mais recente. Ordenar só
  // por data deixaria uma pergunta de ontem com a janela quase fechando abaixo
  // de uma conversa já resolvida de agora.
  return conversas.sort((a, b) => {
    if ((a.aguardando > 0) !== (b.aguardando > 0)) return a.aguardando > 0 ? -1 : 1;
    // ⚠️ "Ok obrigado" e resposta automática esperam DEPOIS das perguntas.
    if (a.parece_encerrada !== b.parece_encerrada) return a.parece_encerrada ? 1 : -1;
    return new Date(b.ultima_em).getTime() - new Date(a.ultima_em).getTime();
  });
}

/**
 * Milissegundos que faltam da janela. Negativo ou zero = fechada.
 *
 * ⚠️ Existe ao lado de `faltaDaJanela` porque aquela devolve TEXTO e devolve
 * vazio quando já fechou — serve para mostrar, não para decidir. A cor e a
 * barra dependem de quão perto do fim está, e isso é número. As duas fazem a
 * mesma conta; quem decide se está aberta continua sendo `janelaAberta`.
 */
export function msDaJanela(janela_ate: string | null): number {
  if (!janela_ate) return 0;
  return new Date(janela_ate).getTime() - Date.now();
}

/**
 * O relógio da janela em forma de INTENSIDADE.
 *
 * ⚠️ `23h59` e `12 min` tinham exatamente a mesma aparência, e é aqui que a
 * tela precisa gritar: janela fechada não tem segunda chance — a Meta recusa
 * texto livre com 131047 e nenhum dos seis templates da esteira serve para
 * responder dúvida.
 *
 * Os cortes são de OPERAÇÃO, não de estatística: acima de 6 h dá para responder
 * depois do almoço; abaixo de 1 h é agora.
 *
 * ⚠️ E existe UM só. A lista da esquerda e o cabeçalho da conversa mostram a
 * mesma urgência; dois cortes diferentes fariam a mesma conversa parecer
 * tranquila num lugar e urgente no outro.
 */
export type NivelJanela = "folgada" | "apertando" | "urgente" | "fechada";

export function nivelDaJanela(janela_ate: string | null): NivelJanela {
  const ms = msDaJanela(janela_ate);
  if (ms <= 0) return "fechada";
  if (ms <= 3_600_000) return "urgente";
  if (ms <= 6 * 3_600_000) return "apertando";
  return "folgada";
}

/** Quanto da janela ainda resta, de 0 a 1 — a largura da barrinha.
 *  Preso em [0,1] porque `janela_ate` vem do banco e um relógio adiantado no
 *  navegador produziria barra maior que a caixa. */
export function fracaoDaJanela(janela_ate: string | null): number {
  return Math.max(0, Math.min(1, msDaJanela(janela_ate) / JANELA_MS));
}

// ─────────────────────────────────────────────────────────────────────────────
// Filtros da caixa
//
// A busca livre resolve enquanto há cinco conversas. Com 241 — o número real em
// 30/09/2026 — a pergunta de quem atende deixa de ser "onde está o Fulano" e
// passa a ser "o que está marcado como orçamento", "o que é do Pedro", "o que
// ficou parado em Nota fiscal emitida". Nenhuma dessas se responde digitando
// um nome.
//
// ⚠️ TUDO NO NAVEGADOR, sobre a lista que já está carregada. Filtrar no
// servidor seria uma ida ao banco por clique, e a lista já vem inteira.
//
// ⚠️ E ELES NÃO REPETEM AS ABAS. "Abertas", "Minhas", "Sem
// responsável", "Janela aberta" e "Todas" já existem em cima da lista. Repetir
// "sem dono" e "não lidas" aqui criaria DOIS lugares para a mesma pergunta —
// e dois lugares que discordam é o defeito que este repositório mais paga.
// O que os filtros acrescentam é o que as abas não sabem perguntar:
// atendente ESPECÍFICO, etiqueta, etapa do aviso e status do atendimento.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * ⚠️ Só DUAS, e "quem espera resposta primeiro" foi tirada de propósito.
 *
 * A lista é renderizada AGRUPADA por status (`ORDEM_STATUS`), e a ordem dos
 * grupos já é a da urgência — "Abertas, ninguém respondeu" vem primeiro. Uma
 * ordenação por pendência só poderia agir DENTRO de cada grupo, onde ela é
 * quase sempre idêntica à que já está lá: no grupo `aberto` o cliente falou por
 * último, então praticamente todo mundo tem `aguardando > 0`.
 *
 * Seria um seletor que soma 1 no selo de filtros ativos e não muda uma linha da
 * tela — a mesma doença do relatório que só sabe concordar consigo mesmo, na
 * versão mais barata de cometer.
 */
export type OrdemDaCaixa = "recentes" | "antigas" | "espera" | "janela";

export interface FiltrosDaCaixa {
  /** Id do responsável. `null` = qualquer. As abas cobrem "minhas" e "sem dono". */
  responsavel: string | null;
  /** Id da etiqueta. */
  tag: string | null;
  /** Etapa do aviso da esteira sobre o qual a conversa fala. */
  etapa: string | null;
  /** Status do atendimento — o que o time decidiu. */
  status: StatusAtendimento | null;
  ordem: OrdemDaCaixa;
}

export const FILTROS_VAZIOS: FiltrosDaCaixa = {
  responsavel: null, tag: null, etapa: null, status: null, ordem: "recentes",
};

/** Quantos filtros estão de fato mudando o que se vê — é o número do selo.
 *  ⚠️ A ordenação PADRÃO não conta: ela não esconde nada, e contá-la faria o
 *  selo nascer com 1 e perder o significado. */
export function quantosFiltrosAtivos(f: FiltrosDaCaixa): number {
  return (f.responsavel ? 1 : 0) + (f.tag ? 1 : 0) + (f.etapa ? 1 : 0)
    + (f.status ? 1 : 0) + (f.ordem !== "recentes" ? 1 : 0);
}

/**
 * Aplica os filtros e a ordenação. Fora do componente, de propósito: dá para
 * conferir sem montar tela.
 *
 * ⚠️ A ordenação devolve lista NOVA (`[...]`) — ordenar no lugar mutaria o
 * array do cache do react-query, e o próximo render partiria de uma ordem que
 * ninguém escolheu.
 */
export function aplicarFiltrosDaCaixa(
  lista: Conversa[], f: FiltrosDaCaixa, agora: number = Date.now(),
): Conversa[] {
  const filtrada = lista.filter((c) => {
    if (f.responsavel && c.responsavel !== f.responsavel) return false;
    if (f.tag && !c.tags.some((t) => t.id === f.tag)) return false;
    if (f.etapa && c.sobre_a_etapa !== f.etapa) return false;
    if (f.status && c.status !== f.status) return false;
    return true;
  });

  const quando = (c: Conversa) => new Date(c.ultima_em).getTime();

  // ⚠️ "Esperando há mais tempo" (23/11/2026): quem perguntou primeiro e ainda
  // não teve resposta vem no topo — ordenar por recente enterrava a reclamação
  // de dois dias atrás atrás do "Mostrar mais". Sugestão (ok/automática) vai
  // para o fim; quem não espera nada, depois de todos, pelo mais recente.
  if (f.ordem === "espera") {
    return [...filtrada].sort((a, b) => {
      const ea = a.aguardando_desde && !a.parece_encerrada ? new Date(a.aguardando_desde).getTime() : null;
      const eb = b.aguardando_desde && !b.parece_encerrada ? new Date(b.aguardando_desde).getTime() : null;
      if (ea !== null && eb !== null) return ea - eb;
      if (ea !== null) return -1;
      if (eb !== null) return 1;
      if (a.parece_encerrada !== b.parece_encerrada) return a.parece_encerrada ? -1 : 1;
      return quando(b) - quando(a);
    });
  }
  // ⚠️ "Janela fechando primeiro" (29/12/2026, etapa 7): quem espera resposta
  // ou está não lida (também em Aguardando) e ainda pode receber texto livre
  // vem no topo, pela janela de 24 h que fecha antes. Depois quem espera com a
  // janela já fechada (há mais tempo primeiro) e, por fim, o resto.
  if (f.ordem === "janela") {
    const pede = (c: Conversa) => (!!c.aguardando_desde && !c.parece_encerrada) || !!c.nao_lida;
    const fecha = (c: Conversa) => {
      const t = c.janela_ate ? new Date(c.janela_ate).getTime() : 0;
      return t > agora ? t : null;
    };
    const grupo = (c: Conversa) => (!pede(c) ? 2 : fecha(c) !== null ? 0 : 1);
    return [...filtrada].sort((a, b) => {
      const ga = grupo(a), gb = grupo(b);
      if (ga !== gb) return ga - gb;
      if (ga === 0) return fecha(a)! - fecha(b)!;
      if (ga === 1) {
        const ea = a.aguardando_desde ? new Date(a.aguardando_desde).getTime() : quando(a);
        const eb = b.aguardando_desde ? new Date(b.aguardando_desde).getTime() : quando(b);
        return ea - eb;
      }
      return quando(b) - quando(a);
    });
  }
  if (f.ordem === "antigas") return [...filtrada].sort((a, b) => quando(a) - quando(b));
  return [...filtrada].sort((a, b) => quando(b) - quando(a));
}

// ─── Respostas rápidas: a barra `/atalho` ────────────────────────────────────
//
// As frases que o time repete todo dia. ⚠️ O texto é COLADO no campo, NUNCA
// enviado: quase toda resposta precisa do nome do cliente ou de um ajuste antes
// de sair, e enviar direto transformaria o atalho numa armadilha — um Enter a
// mais e o cliente recebeu a frase errada.
//
// ⚠️ Puras e aqui, não no componente: são elas que decidem QUANDO o painel
// abre, e isso é a parte que erra de um jeito difícil de enxergar na tela.
// ─────────────────────────────────────────────────────────────────────────────

export interface RespostaRapida {
  id: string;
  atalho: string;
  corpo: string;
  criado_por: string | null;
  criado_em: string;
}
// ⚠️ Sem o NOME do autor, de propósito. Trazê-lo pediria um embed
// `profiles(full_name)`, que depende do cache de esquema do PostgREST e, ao
// falhar, derruba a consulta INTEIRA — a lista de respostas viria vazia por
// causa de um rótulo decorativo. Mesma razão pela qual `useFaixasPreco` é
// consulta separada. O que a tela precisa de verdade é `criado_por`, para saber
// se mostra o botão de apagar.

/**
 * O que foi digitado depois da barra, ou `null` quando não é uma chamada.
 *
 * ⚠️ Só vale no COMEÇO do campo e sem espaço, e as duas condições são
 * necessárias:
 *
 *   · no MEIO do texto, "10/04" e "contato@x.com/br" abririam o painel no meio
 *     de uma frase — barra ali é pontuação, não gesto;
 *   · DEPOIS de um espaço, o painel ficaria aberto enquanto a pessoa continua
 *     escrevendo a resposta de verdade.
 *
 * Barra sozinha (`/`) devolve string VAZIA, não null: é o caso de quem quer ver
 * a lista inteira sem saber o nome de nenhum atalho. `null` e `""` significam
 * coisas diferentes aqui, e colapsá-los fecharia o painel justamente para quem
 * mais precisa dele.
 */
export function termoDaBarra(rascunho: string): string | null {
  const m = /^\/([a-zA-Z0-9_-]*)$/.exec(rascunho);
  return m ? m[1].toLowerCase() : null;
}

/**
 * As respostas que casam com o termo.
 *
 * Casa no atalho E no corpo: quem lembra da frase ("parcelamos em 3x") mas não
 * do atalho encontra do mesmo jeito. ⚠️ O atalho vem PRIMEIRO na ordem porque
 * ele é a busca deliberada; achar pelo corpo é o resgate, e inverter faria a
 * primeira linha — a que o Enter escolhe — ser a menos provável.
 */
export function filtrarRespostas(lista: RespostaRapida[], termo: string): RespostaRapida[] {
  const t = termo.trim().toLowerCase();
  if (!t) return lista;
  const porAtalho = lista.filter((r) => r.atalho.includes(t));
  const porCorpo = lista.filter(
    (r) => !r.atalho.includes(t) && r.corpo.toLowerCase().includes(t));
  return [...porAtalho, ...porCorpo];
}

/**
 * O atalho como ele vai ser GRAVADO — a mesma normalização do gatilho do banco.
 *
 * ⚠️ Espelho de APRESENTAÇÃO, nunca a regra: quem normaliza de verdade é o
 * `trg_carbo_wa_resposta_normaliza`, porque a tela é um lugar por onde se passa
 * e o banco é o único por onde TODO mundo passa. Isto existe só para o campo
 * poder mostrar, enquanto se digita, o que o `/` vai chamar depois — e para o
 * botão de salvar recusar antes de uma viagem ao banco.
 */
export function normalizarAtalho(bruto: string): string {
  return bruto.trim().replace(/^\/+/, "").trim().toLowerCase();
}

/** O mesmo CHECK da tabela, para a tela dizer "não serve" antes de tentar. */
export function atalhoValido(bruto: string): boolean {
  return /^[a-z0-9_-]{1,24}$/.test(normalizarAtalho(bruto));
}

/** As variáveis que as respostas padrão (as do pós-venda) usam, e o rótulo que
 *  aparece no lugar quando a tela não sabe o valor. */
export const VARIAVEIS_DA_RESPOSTA: Record<string, string> = {
  nome: "nome", pedido: "pedido", entregue: "data da entrega",
  previsao: "previsão", rastreio: "rastreio", valor: "valor",
};

/** "MARIA DA SILVA" → "Maria". Vazio quando não há nome. */
export function primeiroNome(nome: string | null | undefined): string {
  const p = (nome ?? "").trim().split(/\s+/)[0] ?? "";
  if (!p || /\d/.test(p)) return "";
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
}

/**
 * O texto que a barra COLA: `{nome}` vira o primeiro nome do cliente, e o que a
 * tela não sabe vira `[rótulo]` — visível, para quem atende preencher antes de
 * enviar.
 *
 * ⚠️ Só o NOME é preenchido. O pedido da conversa pode ter vindo do vínculo
 * APROXIMADO (o último aviso enviado ao número), e preencher número de pedido
 * por aproximação é responder sobre o pedido errado com cara de certeza.
 * ⚠️ Chave desconhecida fica como está: resposta escrita pelo time pode ter
 * chaves por outro motivo.
 */
export function preencherResposta(corpo: string, valores: Partial<Record<string, string>>): string {
  return corpo.replace(/\{(\w+)\}/g, (inteiro, k: string) => {
    if (!(k in VARIAVEIS_DA_RESPOSTA)) return inteiro;
    const v = valores[k]?.trim();
    return v ? v : `[${VARIAVEIS_DA_RESPOSTA[k]}]`;
  });
}

/**
 * A conversa que NÃO está na caixa carregada (mais de 30 dias, ou aberta por
 * link do Pós-venda/Painel), montada só com as mensagens DELA.
 *
 * ⚠️ Existe porque a reserva antiga era `lista[0]`: o link `?de=` de uma
 * conversa fora da caixa abria OUTRO cliente, calado, com a URL dizendo um
 * número e a tela mostrando outro — risco de responder à pessoa errada.
 *
 * A janela sai da última mensagem do cliente (é exatamente o que o
 * `last_inbound_at` guarda). Status, responsável e etiquetas não vêm: a caixa
 * não as leu, e inventá-las seria pior que mostrá-las vazias.
 */
export function conversaAvulsa(msgs: MensagemConversa[]): Conversa | null {
  if (!msgs.length) return null;
  const waId = msgs[0].wa_id;
  const entradas = msgs.filter((m) => m.direcao === "entrada")
    .map((m) => new Date(m.ocorrido_em).getTime());
  const ultima = entradas.length ? Math.max(...entradas) : null;
  const janelas = { [waId]: ultima ? new Date(ultima + JANELA_MS).toISOString() : null };
  return agruparConversas(msgs, janelas)[0] ?? null;
}

/**
 * A linha da `carbo_wa_resumo` como a lista recebe (`carbo_wa_caixa_resumo`,
 * 20261187): uma por conversa, já com janela, status, dono e etiquetas.
 */
export interface ResumoConversa {
  wa_id: string;
  numero_id: string | null;
  ultima_em: string;
  ultima_wamid: string | null;
  ultima_texto: string | null;
  ultima_tipo: string | null;
  ultima_direcao: "entrada" | "saida" | null;
  ultima_entrada_em: string | null;
  /** Última resposta de GENTE (aviso automático não conta). */
  ultima_resposta_em: string | null;
  /** Instantes das mensagens do cliente depois da última resposta de gente. */
  pendentes_em: string[] | null;
  /** Os de `pendentes_em` que PEDEM resposta (20261251). Ausente/nulo = não
   *  calculado: a espera conta de `pendentes_em`, como antes. */
  pendentes_pede_em?: string[] | null;
  ultima_pendente_texto: string | null;
  bling_id: number | null;
  sobre_a_etapa: string | null;
  vinculo_exato: boolean | null;
  cliente_pedido: string | null;
  nome_whatsapp: string | null;
  last_inbound_at: string | null;
  at_status: StatusAtendimento | null;
  at_desde: string | null;
  responsavel: string | null;
  responsavel_nome: string | null;
  tags: TagConversa[] | null;
}

/**
 * A conversa da lista montada do RESUMO — a MESMA regra do
 * `agruparConversas`, aplicada a uma linha em vez de às mensagens. A marca de
 * "resolvida" é aplicada aqui (leitura), por isso o resumo traz os instantes
 * das pendentes e não só a contagem. ⚠️ Mudou a regra num, mude no outro: o
 * teste `conversasResumo.test.ts` confere os dois lado a lado.
 */
export function conversaDoResumo(r: ResumoConversa): Conversa {
  const ms = (s: string | null | undefined) => (s ? new Date(s).getTime() : 0);
  const at: Atendimento | undefined = r.at_status
    ? { wa_id: r.wa_id, status: r.at_status, desde: r.at_desde ?? r.ultima_em,
        responsavel: r.responsavel, responsavel_nome: r.responsavel_nome }
    : undefined;
  const resolvidoAte = at?.status === "resolvido" ? at.desde : null;
  const corteResolvido = ms(resolvidoAte);
  const corteResposta = ms(r.ultima_resposta_em);
  const corte = Math.max(corteResposta, corteResolvido);
  const pend = (r.pendentes_em ?? []).filter((t) => ms(t) > corte);
  const aguardando = pend.length;

  const estado: EstadoConversa =
    aguardando > 0 ? "precisa_resposta"
    : corteResolvido >= corteResposta && corteResolvido > 0 ? "resolvida"
    : "sem_pendencia";

  const textoPendente = aguardando > 0 ? r.ultima_pendente_texto : null;
  const sugestao: SugestaoConversa =
    aguardando === 0 ? null
    : pareceRespostaAutomatica(textoPendente) ? "automatica"
    : pareceEncerramento(textoPendente) ? "agradecimento"
    : null;

  const doPedido = r.cliente_pedido;
  const doWhats = r.nome_whatsapp;
  const direcao = (r.ultima_direcao ?? "entrada") as "entrada" | "saida";
  const tipo = r.ultima_tipo ?? "text";

  // A última mensagem, para a conversa aberta ter o que mostrar enquanto a
  // linha do tempo inteira (`useMensagensDaConversa`) não chega.
  const ultima: MensagemConversa = {
    wamid: r.ultima_wamid ?? `resumo-${r.wa_id}`, wa_id: r.wa_id, numero_id: r.numero_id,
    cliente: doWhats, direcao, tipo, texto: r.ultima_texto, midia_id: null,
    ocorrido_em: r.ultima_em, bling_id: r.bling_id, sobre_a_etapa: r.sobre_a_etapa,
    vinculo_exato: r.vinculo_exato ?? false, botao_rastreio: null,
    cliente_pedido: doPedido, nome_whatsapp: doWhats,
  } as MensagemConversa;

  return {
    wa_id: r.wa_id,
    numero_id: r.numero_id,
    cliente: nomeLegivel(doPedido ?? doWhats) || null,
    nome_whatsapp:
      doWhats && doPedido && doWhats.trim().toLowerCase() !== doPedido.trim().toLowerCase()
        ? doWhats : null,
    ultima_em: r.ultima_em,
    ultima_texto: r.ultima_texto,
    ultima_tipo: tipo,
    ultima_direcao: direcao,
    aguardando,
    janela_ate: r.last_inbound_at ? new Date(ms(r.last_inbound_at) + JANELA_MS).toISOString() : null,
    bling_id: r.bling_id,
    sobre_a_etapa: r.sobre_a_etapa,
    mensagens: [ultima],
    estado,
    resolvido_ate: resolvidoAte,
    parece_encerrada: sugestao !== null,
    sugestao,
    aguardando_desde: r.pendentes_pede_em
      ? (r.pendentes_pede_em.filter((t) => ms(t) > corte)
           .sort((a, b) => ms(a) - ms(b))[0] ?? null)
      : (aguardando > 0 ? pend[0] : null),
    status: statusEfetivo(at, r.ultima_entrada_em, aguardando, !!r.ultima_resposta_em),
    reaberta: foiReaberta(at, r.ultima_entrada_em),
    responsavel: at?.responsavel ?? null,
    responsavel_nome: at?.responsavel_nome ?? null,
    tags: r.tags ?? [],
    ultima_entrada_em: r.ultima_entrada_em,
    ultima_resposta_em: r.ultima_resposta_em,
  };
}

/** A mesma ordem do `agruparConversas`: quem espera primeiro; sugestão depois. */
export function ordenarConversas(conversas: Conversa[]): Conversa[] {
  return [...conversas].sort((a, b) => {
    if ((a.aguardando > 0) !== (b.aguardando > 0)) return a.aguardando > 0 ? -1 : 1;
    if (a.parece_encerrada !== b.parece_encerrada) return a.parece_encerrada ? 1 : -1;
    return new Date(b.ultima_em).getTime() - new Date(a.ultima_em).getTime();
  });
}


// ─── Citação e reação (26/11/2026) ───────────────────────────────────────────

/** Os emoji do seletor de reação — os do Carbo Chat, menos o ✅ (que no
 *  WhatsApp do cliente parece "visto", não reação). */
export const REACOES = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

/**
 * A reação ATUAL do cliente em cada mensagem: a última que ele mandou para
 * aquele alvo. ⚠️ Reação TIRADA chega como `reaction` SEM emoji — e ela tem de
 * apagar a anterior, senão o 👍 que o cliente desfez continuaria na tela.
 */
export function reacoesDoCliente(
  mensagens: Pick<MensagemConversa, "direcao" | "tipo" | "texto" | "reage_a" | "ocorrido_em">[],
): Map<string, string> {
  const ultima = new Map<string, { em: string; emoji: string | null }>();
  for (const m of mensagens) {
    if (m.direcao !== "entrada" || m.tipo !== "reaction" || !m.reage_a) continue;
    const ant = ultima.get(m.reage_a);
    if (!ant || ant.em <= m.ocorrido_em) ultima.set(m.reage_a, { em: m.ocorrido_em, emoji: m.texto || null });
  }
  const out = new Map<string, string>();
  for (const [alvo, r] of ultima) if (r.emoji) out.set(alvo, r.emoji);
  return out;
}

const ROTULO_TIPO: Record<string, string> = {
  image: "Foto", sticker: "Figurinha", video: "Vídeo", audio: "Áudio",
  document: "Documento", location: "Localização", contacts: "Contato",
  reaction: "Reação", unsupported: "Mensagem não entregue",
};

/** Quem falou e o começo do que disse — o cabeçalho da citação. */
export function resumoDaCitada(
  m: Pick<MensagemConversa, "direcao" | "tipo" | "texto" | "enviado_por_nome">,
  nomeCliente?: string | null,
): { autor: string; trecho: string } {
  const autor = m.direcao === "entrada"
    ? (nomeCliente?.trim() || "Cliente")
    : m.tipo === "template" && !m.enviado_por_nome
      ? "Aviso automático"
      : (m.enviado_por_nome?.trim() || "Nós");
  const texto = (m.texto ?? "").replace(/\s+/g, " ").trim();
  const ehArquivoNosso = /^(audio|print|foto)-\d+\.[a-z0-9]+$/i.test(texto);
  const trecho = texto && !ehArquivoNosso
    ? (texto.length > 120 ? `${texto.slice(0, 119)}…` : texto)
    : (ROTULO_TIPO[m.tipo] ?? "Mensagem");
  return { autor, trecho };
}

/**
 * Esta mensagem pode ser CITADA numa resposta? Precisa ter chegado ao cliente:
 * citar o que falhou (ou reação, ou o que a Meta não entregou) mostraria a ele
 * uma referência a algo que ele nunca viu.
 */
export function podeCitar(m: Pick<MensagemConversa, "tipo" | "status" | "wamid">): boolean {
  if (!m.wamid) return false;
  if (m.tipo === "reaction" || m.tipo === "unsupported") return false;
  if (m.status === "falhou" || m.status === "failed") return false;
  return true;
}

/** Esta mensagem pode receber reação NOSSA? Só a do cliente, e não reação. */
export function podeReagir(m: Pick<MensagemConversa, "direcao" | "tipo" | "wamid">): boolean {
  return !!m.wamid && m.direcao === "entrada" && m.tipo !== "reaction" && m.tipo !== "unsupported";
}

/* ── Conversas PARADAS: o aviso ao abrir um número (27/11/2026) ─────────────
   Pedido do dono do processo: a caixa do CarboZé chegou a 694 "não
   respondidas", muitas de semanas atrás. Ao abrir um número, a tela pede para
   responder ou encerrar o que parou, e a pessoa marca "Ciente".
   ⚠️ São duas filas, e as duas pedem coisas diferentes:
     sem resposta     o cliente escreveu e ninguém respondeu  → responder
     sem encerrar     respondemos, o cliente sumiu            → marcar resolvida
   ⚠️ "Aguardando" fica FORA: foi uma decisão de alguém, e só sai à mão
   (Retomar ou Resolver). */
export const PARADA_SEM_RESPOSTA_MS = 24 * 3_600_000;
export const PARADA_SEM_ENCERRAR_MS = 48 * 3_600_000;

export interface ConversasParadas {
  semResposta: number;
  semEncerrar: number;
  /** Desde quando a mais antiga sem resposta espera (ISO), ou nulo. */
  maisAntigaSemResposta: string | null;
  /** As três que esperam há mais tempo — o aviso as NOMEIA (número solto não
   *  pede ação de ninguém; "Paulo, há 12 dias" pede). */
  maisAntigas: { wa_id: string; nome: string; desde: string }[];
}

/** De quanto em quanto tempo o aviso volta para a MESMA pessoa no MESMO número
 *  (pedido do dono do processo, 29/11/2026: aparecia a cada troca de aba e
 *  virou clique em "Ciente" sem ler). */
export const AVISO_PARADAS_INTERVALO_MS = 3_600_000;

/** O aviso pode aparecer agora? Nulo = nunca apareceu para esta pessoa aqui. */
export function avisoParadasPodeVoltar(ultimoEm: string | number | null | undefined, agora: number = Date.now()): boolean {
  if (ultimoEm === null || ultimoEm === undefined || ultimoEm === "") return true;
  const t = typeof ultimoEm === "number" ? ultimoEm : new Date(ultimoEm).getTime();
  if (!Number.isFinite(t)) return true;
  return agora - t >= AVISO_PARADAS_INTERVALO_MS;
}

export function conversasParadas(
  lista: (Pick<Conversa, "status" | "aguardando_desde" | "ultima_em">
          & Partial<Pick<Conversa, "wa_id" | "cliente" | "nome_whatsapp">>)[],
  agora: number = Date.now(),
): ConversasParadas {
  let semResposta = 0;
  let semEncerrar = 0;
  const esperando: { wa_id: string; nome: string; t: number }[] = [];
  for (const c of lista) {
    if (c.status === "aberto" && c.aguardando_desde) {
      const desde = new Date(c.aguardando_desde).getTime();
      if (agora - desde > PARADA_SEM_RESPOSTA_MS) {
        semResposta++;
        esperando.push({ wa_id: c.wa_id ?? "", nome: c.cliente || c.nome_whatsapp || c.wa_id || "Sem nome", t: desde });
      }
    } else if (c.status === "em_atendimento") {
      if (agora - new Date(c.ultima_em).getTime() > PARADA_SEM_ENCERRAR_MS) semEncerrar++;
    }
  }
  esperando.sort((a, b) => a.t - b.t);
  return {
    semResposta,
    semEncerrar,
    maisAntigaSemResposta: esperando.length ? new Date(esperando[0].t).toISOString() : null,
    maisAntigas: esperando.slice(0, 3).map((e) => ({ wa_id: e.wa_id, nome: e.nome, desde: new Date(e.t).toISOString() })),
  };
}

/**
 * A busca da caixa casa o NÚMERO procurado com o `wa_id` da conversa
 * (01/12/2026, chamado: "(81) 99294-0838" dava "0 de 277" com o cliente na
 * base).
 *
 * ⚠️ O `wa_id` da Meta vem com o 55 e, em parte dos números, SEM o 9º dígito
 * (`558192940838`); quem procura digita o número do cadastro, com o 9
 * (`81992940838`). Substring pura nunca casava os dois. Com 10 dígitos ou mais
 * compara a CHAVE (DDD + 8 últimos, a mesma `carbo_fone_chave` do banco, que a
 * `carbo_wa_caixa_v2` usa); com menos, é número pela metade e vale o trecho.
 */
export function buscaCasaNumero(termo: string, wa_id: string): boolean {
  const alvo = semZeroDoDdd(termo.replace(/\D/g, ""));
  if (!alvo) return false;
  const d = wa_id.replace(/\D/g, "");
  if (d.includes(alvo)) return true;
  // ⚠️ Nove dígitos começando por 9 = o celular SEM o DDD, do jeito que as
  // pessoas falam o número (29/12/2026: "só acha pelos últimos 8"). O `wa_id`
  // muitas vezes vem sem esse 9, então vale o final de 8 dígitos.
  if (alvo.length === 9 && alvo[0] === "9") return d.endsWith(alvo.slice(1));
  if (alvo.length < 10) return false;
  const chave = chaveDaBusca(alvo);
  return !!chave && chave === chaveDaBusca(d);
}

/**
 * O termo que vai ao BANCO. Quando a busca é só um número (com espaço, traço,
 * parênteses ou +), vai em dígitos, sem o zero da frente; o celular de nove
 * dígitos sem DDD vai pelos oito finais, que é o que o banco acha por trecho.
 * Texto com letra vai como foi digitado, com a fonte "enfeitada" desfeita.
 */
export function termoDeBusca(bruto: string): string {
  const t = bruto.normalize("NFKC").trim();
  if (!t || !/^[\d\s()+.\-]+$/.test(t)) return t;
  const d = semZeroDoDdd(t.replace(/\D/g, ""));
  if (d.length === 9 && d[0] === "9") return d.slice(1);
  return d || t;
}

/** "081 9…": o zero na frente do DDD não faz parte do número. Só com o
 *  tamanho de DDD + número (11 ou 12 com o zero); trecho como "0838" fica. */
function semZeroDoDdd(d: string): string {
  return d[0] === "0" && (d.length === 11 || d.length === 12) ? d.slice(1) : d;
}

/** O nome como se lê: letras "enfeitadas" (𝖏𝖔𝖓𝖆𝖙𝖍𝖆𝖓, ｊｏｎ) viram letras comuns. */
export function nomeLegivel(nome: string | null | undefined): string {
  return (nome ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
}

/** DDD + 8 últimos — CÓPIA de `public.carbo_fone_chave`. */
function chaveDaBusca(d: string): string | null {
  if (!d) return null;
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) return d.slice(2, 4) + d.slice(-8);
  if (d.length === 10 || d.length === 11) return d.slice(0, 2) + d.slice(-8);
  return d;
}

// ─── Lida / não lida (20261256, 03/12/2026) ─────────────────────────────────
/**
 * O que o banco guarda de cada conversa (para o TIME, não por pessoa).
 * Sem linha = nunca ninguém abriu.
 */
export interface Leitura {
  lido_ate: string | null;
  nao_lida_em: string | null;
}

/**
 * A conversa está NÃO LIDA?
 *
 * ⚠️ ESPELHO no banco: `carbo_wa_nao_lidas_por_numero` (20261286), a bolinha
 * de cada número no menu. Mudou a regra aqui, mude lá.
 *
 * ⚠️ Lida é só o DESTAQUE (decisão do dono do processo): não tira da fila
 * "Abertas" (ex-"Não respondidas") nem do tempo de resposta. Por isso a regra não mexe em
 * `aguardando`/`status` — só diz se a linha vai em negrito.
 *
 *  • marcada "não lida" à mão depois da última leitura E da última resposta de
 *    gente ⇒ não lida (quem respondeu leu);
 *  • sem mensagem do cliente sem resposta ⇒ lida;
 *  • senão, não lida se o cliente escreveu depois da última leitura. Sem
 *    leitura nenhuma vale como antes: mensagem sem resposta = não lida.
 */
export function conversaNaoLida(
  c: Pick<Conversa, "aguardando" | "ultima_entrada_em" | "ultima_resposta_em">,
  l: Leitura | null | undefined,
): boolean {
  const ms = (s: string | null | undefined) => (s ? new Date(s).getTime() : 0);
  const naoLidaEm = ms(l?.nao_lida_em);
  if (naoLidaEm > 0 && naoLidaEm > ms(l?.lido_ate) && naoLidaEm > ms(c.ultima_resposta_em)) return true;
  if (c.aguardando === 0) return false;
  return ms(c.ultima_entrada_em) > ms(l?.lido_ate);
}

/**
 * A contagem de não lidas que a TELA tem pode ir para a bolinha do menu?
 *
 * A bolinha vem do banco; a tela de Conversas a atualiza na hora com a conta
 * que ela já tem. Só que a tela mostra primeiro o que estava GUARDADO (a lista
 * de minutos atrás, ao voltar de outra página; a lista do número anterior, ao
 * trocar de número) e só depois a leitura nova — e a conta dessa lista velha
 * ia para o menu: o número subia para um valor errado e descia sozinho.
 *
 * Vale só quando:
 *  • a caixa é DESTE número e foi lida depois de a tela abrir nele;
 *  • as leituras são as DESTA lista, e não estão sendo relidas por terem
 *    ficado velhas;
 *  • não há busca (a busca traz conversa de fora da janela que a bolinha conta).
 */
export function contagemDaTelaVale(e: {
  /** Quando a tela abriu neste número (ms). */
  desde: number;
  caixaLidaEm: number;
  caixaProvisoria: boolean;
  leiturasLidasEm: number;
  leiturasProvisorias: boolean;
  lendoLeituras: boolean;
  comBusca: boolean;
}): boolean {
  if (e.comBusca) return false;
  if (e.caixaProvisoria || e.caixaLidaEm < e.desde) return false;
  if (e.leiturasProvisorias) return false;
  if (e.leiturasLidasEm < e.desde && e.lendoLeituras) return false;
  return true;
}

// ─── Retomar contato (20261263, chamado do Atendimento de 08/12/2026) ───────
//
// Quem atende marca o dia em que precisa voltar a falar com o cliente; a
// partir dele a conversa fica FIXA no topo até alguém do time escrever.
// ⚠️ "Feito" = resposta de GENTE (`ultima_resposta_em`, a régua do
// `ehRespostaDeGente`) a partir do começo do dia, em Brasília — ESPELHO da
// `carbo_wa_retomadas`. A tela recalcula com a resposta que ELA tem, que pode
// ser mais nova que a da leitura do lembrete: quem acabou de responder vê o
// pino sumir na hora.

export interface Retomada {
  wa_id: string;
  /** AAAA-MM-DD */
  dia: string;
  obs: string | null;
  definido_em: string;
  definido_por_nome: string | null;
  feito: boolean;
}

/** Hoje em Brasília, AAAA-MM-DD. */
export function hojeBr(agora: Date = new Date()): string {
  return agora.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

/** O começo do dia (Brasília) em ms. Brasília é UTC−3 o ano todo desde 2019. */
export function inicioDoDiaBr(dia: string): number {
  return new Date(`${dia}T00:00:00-03:00`).getTime();
}

export function retomadaFeita(
  r: Pick<Retomada, "dia" | "feito">, ultimaRespostaEm: string | null | undefined,
): boolean {
  if (r.feito) return true;
  return !!ultimaRespostaEm && new Date(ultimaRespostaEm).getTime() >= inicioDoDiaBr(r.dia);
}

/** O dia chegou e ninguém escreveu desde o começo dele. */
export function retomadaVencida(
  r: Pick<Retomada, "dia" | "feito">, ultimaRespostaEm: string | null | undefined,
  hoje: string = hojeBr(),
): boolean {
  return r.dia <= hoje && !retomadaFeita(r, ultimaRespostaEm);
}

/** As vencidas no TOPO (o dia mais antigo primeiro); o resto na ordem que veio.
 *  ⚠️ Partição ESTÁVEL: a ordem escolhida na tela continua valendo abaixo. */
export function fixarRetomadas<T extends Pick<Conversa, "retomar_vencida" | "retomar_dia">>(lista: T[]): T[] {
  const fixas = lista.filter((c) => c.retomar_vencida);
  if (fixas.length === 0) return lista;
  fixas.sort((a, b) => (a.retomar_dia ?? "").localeCompare(b.retomar_dia ?? ""));
  return [...fixas, ...lista.filter((c) => !c.retomar_vencida)];
}

/** "hoje", "amanhã", "ontem" ou "dd/mm". */
export function rotuloDoDiaRetomar(dia: string, hoje: string = hojeBr()): string {
  const d = Math.round((inicioDoDiaBr(dia) - inicioDoDiaBr(hoje)) / 86_400_000);
  if (d === 0) return "hoje";
  if (d === 1) return "amanhã";
  if (d === -1) return "ontem";
  const [, m, dd] = dia.split("-");
  return `${dd}/${m}`;
}
