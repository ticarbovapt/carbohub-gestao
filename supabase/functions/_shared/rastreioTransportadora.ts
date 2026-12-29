// ─────────────────────────────────────────────────────────────────────────────
// O que a TRANSPORTADORA diz de um envio — regras PURAS (28/12/2026).
//
// O Melhor Envio só devolve MARCOS (gerada, postada, entregue). Os eventos de
// verdade — coletado, em trânsito, avariado, devolvido — vêm do Melhor
// Rastreio, o rastreador público do próprio Melhor Envio
// (`melhor-rastreio-api.melhorrastreio.com.br/graphql`, mutation
// `searchParcel`). Cada evento chega com `translatedEventId` (o dicionário
// deles, lido em 28/12/2026 por `findAllTranslatedTrackingEvents`) e `flag`.
//
// ⚠️ A `flag` sozinha ENGANA: "Seu pacote será devolvido" (27) vem como POSTED,
// "Pacote devolvido ao remetente" (20) vem como DELIVERED, e POSTING mistura
// "Aguardando postagem" (31) com "Seu pacote foi coletado" (33). Por isso a
// leitura é pelo ID; a flag é só a reserva para ID que ainda não conhecemos.
// ⚠️ O ID nem sempre vem (29/12/2026): sem ele vale o TÍTULO inteiro do
// dicionário (`POR_TITULO`), e só depois a flag.
// ⚠️ Evento sem tradução (999) é lido pelo TEXTO, e só para o que é problema:
// palavra nunca vira "entregue".
//
// Quem usa: a edge function `rastreio-transportadora` (grava em
// `carbo_rastreio_transp`) e, pelo banco, o Pós-venda. Não move card da
// Esteira e não dispara mensagem.
// ─────────────────────────────────────────────────────────────────────────────

export type TipoTransp =
  | "correios" | "jadlog" | "jet" | "melhorenvio" | "loggi"
  | "azul" | "latam" | "buslog" | "totalexpress" | "imile";

/** O tipo que o Melhor Rastreio exige junto com o código. Nulo = não sei (não consulta). */
export function tipoDoCodigo(codigo: string, transportadora?: string | null): TipoTransp | null {
  const c = (codigo ?? "").trim().toUpperCase();
  const t = (transportadora ?? "").toLowerCase();
  if (!c) return null;
  // Formatos que só uma transportadora usa (as mesmas expressões do site deles).
  if (/^888\d{12}$/.test(c)) return "jet";
  if (/^(?!ME)[A-Z]{2}\d{9}[A-Z]{2}$/.test(c)) return "correios";
  if (/^LGI-[A-Z]{2}\w{9}[A-Z]{2}/.test(c)) return "loggi";
  if (/^TX/.test(c)) return "totalexpress";
  if (/^IME-\d+$/.test(c)) return "imile";
  if (/^BUS-\d{8}$/.test(c)) return "buslog";
  if (/^[A-Z]{3}-[A-Z]{2}\d{8}$/.test(c)) return "azul";
  if (/^ME.{9,}[A-Z]{2}$/.test(c)) return "melhorenvio";
  // Só números: quem desempata é o nome da transportadora do pedido.
  if (/j\s*&\s*t|jt\s*express|\bjet\b/.test(t)) return "jet";
  if (/jadlog/.test(t)) return "jadlog";
  if (/correios/.test(t)) return "correios";
  if (/loggi/.test(t)) return "loggi";
  if (/azul/.test(t)) return "azul";
  if (/latam/.test(t)) return "latam";
  if (/buslog/.test(t)) return "buslog";
  if (/total\s*express/.test(t)) return "totalexpress";
  if (/^(1008|18\d\d)\d{10}$/.test(c) || /^(?!957)\d{9,13}$/.test(c)) return "jadlog";
  return null;
}

export interface EventoMR {
  createdAt?: string | null;
  translatedEventId?: number | string | null;
  flag?: string | null;
  title?: string | null;
  description?: string | null;
  location?: { city?: string | null; state?: string | null } | null;
}

export type SituacaoTransp =
  | "sem_eventos" | "aguardando_coleta" | "em_transito" | "saiu_entrega"
  | "tentativa_falhou" | "aguardando_retirada" | "entregue" | "devolucao" | "problema";

export type ProblemaTransp =
  | "avaria" | "extravio" | "apreensao" | "recusado" | "devolucao"
  | "coleta" | "etiqueta_expirada" | "entrega_falhou" | "entrega_parcial" | "outro";

type Classe =
  | "nada" | "incerto" | "pre" | "coleta_falhou" | "coletado" | "saiu" | "retirada" | "tentativa"
  | "entregue" | "anula"
  | { problema: ProblemaTransp };

const P = (problema: ProblemaTransp): Classe => ({ problema });

/** O dicionário do Melhor Rastreio, por `referenceId`. */
const POR_ID: Record<number, Classe> = {
  1: "nada", 105: "nada", 64: "nada", 71: "nada", 999: "nada", 125: "nada", 127: "nada", 128: "nada",
  30: "anula",
  // Ainda com a gente
  31: "pre", 122: "pre", 72: "pre", 86: "pre",
  70: "coleta_falhou", 95: "coleta_falhou", 65: "coleta_falhou", 94: "coleta_falhou",
  110: P("etiqueta_expirada"),
  // Com a transportadora
  32: "coletado", 33: "coletado", 107: "coletado", 111: "coletado", 118: "coletado",
  2: "coletado", 106: "coletado", 84: "coletado", 5: "coletado", 4: "coletado", 6: "coletado",
  14: "coletado", 80: "coletado", 8: "coletado", 3: "coletado", 59: "coletado", 121: "coletado",
  15: "saiu", 97: "saiu", 22: "saiu", 16: "coletado",
  // Em movimentação (fiscalização, transferência, atraso operacional…)
  7: "coletado", 10: "coletado", 35: "coletado", 36: "coletado", 38: "coletado", 39: "coletado", 74: "coletado", 77: "coletado", 85: "coletado", 98: "coletado",
  103: "coletado", 112: "coletado", 13: "coletado", 41: "coletado", 67: "coletado", 82: "coletado", 88: "coletado", 90: "coletado", 102: "coletado", 11: "coletado",
  40: "coletado", 54: "coletado", 89: "coletado", 96: "coletado", 100: "coletado", 115: "coletado", 37: "coletado", 42: "coletado", 75: "coletado", 120: "coletado",
  136: "coletado",
  21: "retirada", 73: "retirada", 9: "retirada", 132: "retirada", 133: "retirada", 134: "retirada",
  63: "tentativa", 79: "tentativa", 17: "tentativa", 19: "tentativa", 60: "tentativa", 61: "tentativa",
  81: "tentativa", 18: "tentativa", 62: "tentativa", 66: "tentativa", 93: "tentativa", 104: "tentativa",
  68: "tentativa", 12: "coletado",
  23: "entregue", 116: "entregue", 114: "entregue",
  78: P("entrega_parcial"),
  // Voltando
  27: P("devolucao"), 20: P("devolucao"), 109: P("devolucao"), 113: P("devolucao"), 101: P("devolucao"),
  24: P("devolucao"), 26: P("devolucao"), 108: P("devolucao"), 25: P("devolucao"), 28: P("devolucao"),
  117: P("devolucao"),
  56: P("avaria"), 55: P("recusado"), 57: P("recusado"), 131: P("recusado"),
  // Deu errado
  58: P("avaria"), 76: P("avaria"), 69: P("avaria"), 137: P("avaria"),
  29: P("extravio"), 123: P("extravio"), 126: P("extravio"), 124: P("extravio"), 129: P("extravio"),
  92: P("extravio"),
  53: P("apreensao"), 43: P("apreensao"), 45: P("apreensao"), 49: P("apreensao"), 50: P("apreensao"),
  52: P("apreensao"), 44: P("apreensao"), 48: P("apreensao"), 83: P("apreensao"), 46: P("apreensao"),
  47: P("apreensao"), 51: P("apreensao"), 99: P("apreensao"),
  130: P("outro"), 135: P("outro"), 138: P("outro"), 87: P("outro"), 91: P("outro"), 34: P("outro"),
  119: P("outro"),
};

/**
 * O mesmo dicionário, pelo TÍTULO (sem acento, só letras e números) → `referenceId`.
 * Existe porque o Melhor Rastreio nem sempre manda o número: "Seu pacote foi
 * coletado pela transportadora" e "Seu pacote foi recebido no Ponto" chegam
 * sem ele (medido em 29/12/2026: 136 pedidos lidos como "aguardando coleta"
 * com a coleta registrada), e a flag dos dois é POSTING, a mesma de
 * "Aguardando postagem". Só vale o título INTEIRO e igual; trecho de texto
 * continua sem provar coleta nem entrega. Título repetido no dicionário tem
 * a mesma leitura em todos os números (o teste confere).
 * ⚠️ Ficam FORA o 999 ("Este evento ainda não está traduzido": o texto de
 * verdade vem na descrição e é lido pela palavra) e os eventos de teste deles.
 */
const POR_TITULO: Record<string, number> = {
  "rastreio adicionado ao melhor rastreio": 1, "seu pacote foi recebido pela transportadora": 2,
  "seu pacote foi postado": 3, "seu pacote foi postado apos o horario limite": 4,
  "seu pacote esta em movimentacao": 5, "seu pacote foi transferido para outra unidade": 6,
  "seu pacote ainda nao entrou na unidade de destino": 7, "seu pacote chegou na transportadora": 8,
  "pacote disponivel para retirada na transportadora": 9, "o trajeto do pacote esta sendo corrigido": 10,
  "seu pacote seguira o trajeto no proximo dia util": 11, "seu pacote esta em processo de fiscalizacao": 12,
  "seu pacote foi liberado pela fiscalizacao": 13, "seu pacote embarcou no veiculo": 14,
  "seu pacote saiu para entrega": 15, "o prazo da entrega pode sofrer alteracoes": 16,
  "a entrega nao pode ser efetuada": 17, "pacote devolvido ao remetente": 20,
  "seu pacote esta disponivel para retirada em caixa postal": 21,
  "seu pacote sera direcionado para entrega interna": 22, "seu pacote foi entregue": 23,
  "solicitacao de suspensao de entrega recebida": 24, "o prazo de retirada do pacote foi encerrado": 25,
  "seu pacote foi devolvido aos correios": 26, "seu pacote sera devolvido": 27,
  "seu pacote saiu para devolucao ao remetente": 28, "seu pacote foi extraviado": 29,
  "a informacao anterior pode ser desconsiderada": 30, "aguardando postagem": 31,
  "seu pacote foi recebido no ponto": 32, "seu pacote foi coletado pela transportadora": 33,
  "pacote aguardando prazo de refugo": 34, "seu pacote esta em processo de fiscalizacao na sefaz": 35,
  "seu pacote esta em processo de fiscalizacao no ibama": 36,
  "seu pacote esta em processo de fiscalizacao no exercito": 37,
  "seu pacote esta em processo de fiscalizacao no vigiagro": 38,
  "seu pacote esta em processo de fiscalizacao na policia federal": 39,
  "seu pacote esta em processo de fiscalizacao no inmetro": 40,
  "seu pacote esta em processo de fiscalizacao na anatel": 41,
  "seu pacote esta em processo de fiscalizacao na anvisa": 42, "seu pacote foi apreendido pelo ibama": 43,
  "seu pacote foi apreendido pelo exercito": 44, "seu pacote foi apreendido pelo vigiagro": 45,
  "seu pacote foi apreendido pela policia federal": 46, "seu pacote foi apreendido pelo inmetro": 47,
  "seu pacote foi apreendido pela anatel": 48,
  "seu pacote foi apreendido pela anvisa ou pela vigilancia sanitaria": 49,
  "seu pacote foi apreendido pela policia civil ou militar": 50, "seu pacote foi apreendido pelos bombeiros": 51,
  "seu pacote foi apreendido pelos orgaos de fiscalizacao": 52, "seu pacote foi encaminhado para apreensao": 53,
  "seu pacote esta em processo de fiscalizacao na receita federal": 54, "pacote recusado": 55,
  "pacote recusado por avaria": 56, "seu pacote foi recusado por divergencia de pedido": 57,
  "seu pacote foi avariado": 58, "seu pacote chegou na unidade de destino": 59,
  "o pedido esta pronto para ser postado": 64, "o endereco de coleta nao foi localizado": 65,
  "mudanca no destino da entrega": 67, "seu pacote foi sinistrado": 69, "nao foi possivel coletar seu pacote": 70,
  "a coleta foi cancelada": 71, "seu pacote esta sendo coletado": 72, "seu pacote esta disponivel para retirada": 73,
  "seu pacote esta em processo de fiscalizacao na suframa": 74, "aguardando proximo voo": 75,
  "seu pacote sofreu avaria parcial": 76, "seu pacote foi liberado pela fiscalizacao com revisao de tributos": 77,
  "seu pacote foi entregue parcialmente": 78, "seu pacote esta separado para embarque": 80,
  "um de seus pacotes foi apreendido pelos orgaos de fiscalizacao": 83, "cte do pacote emitido": 84,
  "seu pacote esta aguardando desembarque": 85, "postagem cancelada no ponto": 86,
  "problemas na documentacao do pacote": 87, "objeto encaminhado para emissao de dsi": 88,
  "pacote destinado a outro pais": 89, "verificando situacao do objeto": 90,
  "acao para liberacao do pacote nao realizada pelo remetente": 91, "objeto nao localizado no fluxo postal": 92,
  "a coleta foi recusada": 94, "a coleta esta fora dos padroes aceitos": 95, "pacotes unitizados": 96,
  "entrega agendada": 97, "atraso operacional": 98, "seu pacote foi apreendido pelo segope": 99,
  "seu pacote com conteudo perigoso foi liberado pela fiscalizacao": 100,
  "seu pacote sera devolvido por determinacao da receita federal": 101, "seu pacote chegou no brasil": 102,
  "seu pacote chegou no brasil com codigo de rastreio diferente": 103, "endereco em zona rural": 104,
  "adicionado no sistema": 105, "seu pacote foi conferido pela transportadora": 106,
  "seu pacote entrou no centro de distribuicao": 107, "pacote devolvido ao ponto": 109,
  "a etiqueta de postagem expirou": 110, "seu pacote esta indo para o centro de distribuicao": 111,
  "seu pacote saiu do centro internacional": 112,
  "seu pacote sera devolvido por determinacao da autoridade competente": 113,
  "seu pacote foi entregue numa caixa de correios inteligente": 114, "seu pacote entrou no brasil": 115,
  "pacote devolvido ao cd": 117, "seu pacote foi coletado": 118,
  "seus pacotes foram liberados parcialmente pela fiscalizacao": 119,
  "pacote aguardando retirada pela transportadora": 122, "mercadoria furtada": 124, 
  "extravio parcial": 126, "ct e cancelado": 130, "pacote disponivel para retirada nos correios": 132,
  "fluxo postal encerrado por inatividade": 135, "envio em andamento": 136, "pacote violado": 137,
  "pacote em processo de analise pela transportadora": 138, 
};

export const chaveDoTitulo = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Reserva para ID que o dicionário ganhou depois: a flag (menos precisa). */
const POR_FLAG: Record<string, Classe> = {
  ADDED: "nada", INFO: "nada", POSTING: "pre", POSTED: "coletado", MOVEMENT: "coletado",
  ONROUTE: "saiu", ROUTEWARNING: "tentativa", DELIVERED: "entregue",
  WARNING: P("outro"), BADMOVEMENT: P("outro"), REVERSE: P("devolucao"), RETURNED: P("devolucao"),
};

const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Evento sem tradução: o texto só acusa PROBLEMA; nunca vira "entregue". */
function pelaPalavra(texto: string): Classe | null {
  const t = semAcento(texto);
  if (!t) return null;
  if (/avaria|danific|sinistr|violad/.test(t)) return P("avaria");
  if (/extravi|roub|furt|nao localizad/.test(t)) return P("extravio");
  if (/devolu|devolvid|retorno ao remetente/.test(t)) return P("devolucao");
  if (/recusad/.test(t)) return P("recusado");
  return null;
}

export function classificar(e: EventoMR): Classe {
  const id = Number(e.translatedEventId);
  const texto = `${e.title ?? ""} ${e.description ?? ""}`;
  if (Number.isFinite(id) && id !== 999 && POR_ID[id] !== undefined) return POR_ID[id];
  // Sem o número (ou com um que não conhecemos): o título inteiro do dicionário.
  const ref = POR_TITULO[chaveDoTitulo(e.title ?? "")];
  if (ref !== undefined && POR_ID[ref] !== undefined) return POR_ID[ref];
  const palavra = pelaPalavra(texto);
  if (palavra) return palavra;
  // Sem tradução e sem palavra de problema: houve ALGO (conta como atividade),
  // mas não prova coleta — o card da Esteira anda pela coleta, e texto solto
  // ("etiqueta gerada", "aguardando coleta") não pode avisar o cliente.
  if (Number.isFinite(id) && id === 999) return texto.trim() ? "incerto" : "nada";
  const flag = String(e.flag ?? "").toUpperCase();
  return POR_FLAG[flag] ?? "nada";
}

export interface EventoResumido { em: string; titulo: string; local: string | null; id: number | null; flag: string | null }

export interface ResumoTransp {
  situacao: SituacaoTransp;
  problema: ProblemaTransp | null;
  problema_titulo: string | null;
  problema_em: string | null;
  coletado_em: string | null;
  entregue_em: string | null;
  ultimo_em: string | null;
  ultimo_titulo: string | null;
  ultimo_local: string | null;
  tentativas: number;
  n_eventos: number;
  /** Do mais recente para o mais antigo, no máximo 40. */
  eventos: EventoResumido[];
}

const VAZIO: ResumoTransp = {
  situacao: "sem_eventos", problema: null, problema_titulo: null, problema_em: null,
  coletado_em: null, entregue_em: null, ultimo_em: null, ultimo_titulo: null, ultimo_local: null,
  tentativas: 0, n_eventos: 0, eventos: [],
};

/** Quantas tentativas de entrega sem sucesso viram problema. */
export const TENTATIVAS_PARA_PROBLEMA = 3;

/**
 * Lê a linha do tempo inteira e diz onde o pacote está e se algo deu errado.
 *
 *   · avaria e entrega parcial FICAM, mesmo com "entregue" depois (o aviso de
 *     entregue em pacote avariado é o caso que motivou isto);
 *   · extravio, apreensão, recusa e devolução caem se o pacote for entregue
 *     depois (foi achado, liberado, reentregue);
 *   · "A informação anterior pode ser desconsiderada" (30) apaga o evento de antes;
 *   · problema de coleta e etiqueta expirada só valem enquanto não houve coleta.
 */
export function interpretar(brutos: EventoMR[] | null | undefined): ResumoTransp {
  const lidos = (brutos ?? [])
    .map((e) => {
      const d = e?.createdAt ? new Date(e.createdAt) : null;
      if (!d || isNaN(d.getTime())) return null;
      const titulo = (e.title ?? "").trim() || (e.description ?? "").trim();
      const cidade = (e.location?.city ?? "").trim();
      const uf = (e.location?.state ?? "").trim();
      const id = Number(e.translatedEventId);
      return {
        em: d.toISOString(), titulo, classe: classificar(e),
        local: cidade ? (uf ? `${cidade}/${uf}` : cidade) : (uf || null),
        id: Number.isFinite(id) ? id : null, flag: e.flag ? String(e.flag) : null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .sort((a, b) => a.em.localeCompare(b.em));

  // "Desconsidere a informação anterior": some o próprio aviso e o evento de antes.
  const linha: typeof lidos = [];
  for (const ev of lidos) {
    if (ev.classe === "anula") { linha.pop(); continue; }
    linha.push(ev);
  }
  const uteis = linha.filter((ev) => ev.classe !== "nada");
  if (!uteis.length) return { ...VAZIO, n_eventos: lidos.length, eventos: resumir(lidos) };

  let coletado: string | null = null;
  let entregue: string | null = null;
  let tentativas = 0;
  let situacao: SituacaoTransp = "aguardando_coleta";
  let fixo: { tipo: ProblemaTransp; titulo: string; em: string } | null = null;      // avaria, parcial
  let solto: { tipo: ProblemaTransp; titulo: string; em: string } | null = null;     // cai com a entrega
  let coleta: { tipo: ProblemaTransp; titulo: string; em: string } | null = null;    // cai com a coleta

  for (const ev of uteis) {
    const c = ev.classe;
    if (c === "incerto") continue;
    if (c === "pre") { if (!coletado) situacao = "aguardando_coleta"; continue; }
    if (c === "coleta_falhou") { if (!coletado) coleta = { tipo: "coleta", titulo: ev.titulo, em: ev.em }; continue; }
    if (typeof c === "object" && c.problema === "etiqueta_expirada") {
      if (!coletado) coleta = { tipo: "etiqueta_expirada", titulo: ev.titulo, em: ev.em };
      continue;
    }
    // Daqui para baixo o pacote está (ou esteve) com a transportadora.
    if (!coletado) { coletado = ev.em; coleta = null; }
    if (c === "coletado") { situacao = "em_transito"; continue; }
    if (c === "saiu") { situacao = "saiu_entrega"; continue; }
    if (c === "retirada") { situacao = "aguardando_retirada"; continue; }
    if (c === "tentativa") { situacao = "tentativa_falhou"; tentativas++; continue; }
    if (c === "entregue") { situacao = "entregue"; entregue = ev.em; solto = null; continue; }
    if (typeof c === "object") {
      const p = { tipo: c.problema, titulo: ev.titulo, em: ev.em };
      if (c.problema === "avaria" || c.problema === "entrega_parcial") fixo = p;
      else solto = p;
      situacao = c.problema === "devolucao" ? "devolucao" : "problema";
      if (c.problema === "devolucao") entregue = null;
    }
  }

  let problema = fixo ?? solto ?? coleta;
  if (!problema && situacao === "tentativa_falhou" && tentativas >= TENTATIVAS_PARA_PROBLEMA) {
    const ult = [...uteis].reverse().find((ev) => ev.classe === "tentativa")!;
    problema = { tipo: "entrega_falhou", titulo: ult.titulo, em: ult.em };
  }
  // Avariado e depois "entregue": a situação é entregue, o problema fica.
  if (fixo && entregue && situacao === "problema") situacao = "entregue";

  const ultimo = uteis[uteis.length - 1];
  return {
    situacao, problema: problema?.tipo ?? null,
    problema_titulo: problema?.titulo ?? null, problema_em: problema?.em ?? null,
    coletado_em: coletado, entregue_em: situacao === "entregue" ? entregue : null,
    ultimo_em: ultimo.em, ultimo_titulo: ultimo.titulo || null, ultimo_local: ultimo.local,
    tentativas, n_eventos: lidos.length, eventos: resumir(lidos),
  };
}

function resumir(lidos: { em: string; titulo: string; local: string | null; id: number | null; flag: string | null }[]): EventoResumido[] {
  return [...lidos].reverse().slice(0, 40)
    .map((e) => ({ em: e.em, titulo: e.titulo.slice(0, 160), local: e.local, id: e.id, flag: e.flag }));
}

/** A consulta enviada ao Melhor Rastreio (só o que a leitura usa; nada de destinatário). */
export const CONSULTA_MR = `mutation searchParcel ($tracker: TrackerSearchInput!) {
  result: searchParcel (tracker: $tracker) {
    id
    lastStatus
    lastSyncTracker
    estimatedDelivery
    trackers { type shippingService trackingCode }
    trackingEvents {
      trackerType trackingCode createdAt translatedEventId flag
      title description
      location { city state }
    }
  }
}`;

/** "2026-12-30T…" ou "2026-12-30" → "2026-12-30"; lixo → null. */
export function dataPrevista(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (isNaN(d.getTime())) return null;
  // A previsão é um DIA: lido em Brasília, para não voltar um dia à meia-noite UTC.
  return new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
}
