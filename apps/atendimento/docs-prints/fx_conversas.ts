// Fixtures da área "conversas" (ver areas.ts): a tela /conversas.
// Tudo FICTÍCIO — nenhum cliente, telefone, pedido ou mensagem é real. Os
// nomes e números de pedido são os MESMOS da fixture da Esteira, para o card
// do pedido abrir com dado coerente.
//
// ⚠️ `carbo_wa_numeros`, `carbo_wa_nao_contatar` e `bling2_esteira` também
// são definidas pela área "esteira", que vem ANTES em areas.ts. Aqui elas
// respondem por ROTA: em /conversas, os dados desta área; fora, os da esteira.
import { PAPEL, U, EU } from "./pessoas";
import { FX as FX_ESTEIRA } from "./fx_esteira";
void PAPEL; void EU;

const agora = Date.now();
const min = (m: number) => new Date(agora - m * 60000).toISOString();
const hrs = (h: number) => min(h * 60);
const naConversas = () => { try { return location.pathname.startsWith("/conversas"); } catch { return false; } };
const daEsteira = (t: string) => {
  const f = FX_ESTEIRA[t];
  return typeof f === "function" ? (f as () => unknown)() : f ?? [];
};
const porRota = (t: string, meu: () => unknown) => () => (naConversas() ? meu() : daEsteira(t));
const noPosVenda = () => { try { return location.pathname.startsWith("/pos-venda"); } catch { return false; } };

export const NUM_SERVICO = "1255756280958635";
export const NUM_VAPT = "1274076859132981";
export const NUM_SAC = "1347087218483622";

const NUMEROS = [
  { phone_number_id: NUM_SERVICO, rotulo: "CarboZé", numero_exibicao: "(84) 90000-0001", funcao: "servico", cor: "#3BC770", ordem: 1, ativo: true },
  { phone_number_id: NUM_VAPT, rotulo: "CarboVAPT", numero_exibicao: "(84) 90000-0002", funcao: "carbovapt", cor: "#8B5CF6", ordem: 2, ativo: true },
  { phone_number_id: NUM_SAC, rotulo: "CarboZé SAC", numero_exibicao: "(84) 90000-0003", funcao: "sac", cor: "#F59E0B", ordem: 3, ativo: true },
];

// ── As mensagens ────────────────────────────────────────────────────────────
type Msg = Record<string, unknown>;
let seq = 0;
const base = (numero_id: string, wa_id: string, cliente: string, bling_id: number | null, etapa: string | null) =>
  ({ numero_id, wa_id, cliente_pedido: cliente, bling_id, sobre_a_etapa: etapa, vinculo_exato: true, nome_whatsapp: null });
/** Aviso automático (template da esteira ou do comercial). */
const aviso = (b: Msg, m: number, etapa: string, texto: string, extra: Msg = {}): Msg => ({
  ...b, wamid: `wamid.${++seq}`, cliente: null, direcao: "saida", tipo: "template", texto, midia_id: null,
  ocorrido_em: min(m), sobre_a_etapa: etapa, enviado_por_nome: null, botao_rastreio: null, status: "lido", ...extra,
});
/** O cliente escreveu. */
const dele = (b: Msg, m: number, texto: string | null, extra: Msg = {}): Msg => ({
  ...b, wamid: `wamid.${++seq}`, cliente: b.cliente_pedido, direcao: "entrada", tipo: "text", texto, midia_id: null,
  ocorrido_em: min(m), enviado_por_nome: null, botao_rastreio: null, status: null, ...extra,
});
/** Alguém do time respondeu. */
const nossa = (b: Msg, m: number, quem: string, texto: string, extra: Msg = {}): Msg => ({
  ...b, wamid: `wamid.${++seq}`, cliente: null, direcao: "saida", tipo: "text", texto, midia_id: null,
  ocorrido_em: min(m), enviado_por_nome: quem, botao_rastreio: null, status: "lido", ...extra,
});

const luana = base(NUM_SERVICO, "5584991231007", "Luana Ribeiro", 9007, "em_transito");
const patricia = base(NUM_SERVICO, "5584991231003", "Patrícia Lopes", 9003, "nf_emitida");
const rodrigo = base(NUM_SERVICO, "558488123456", "Rodrigo Alves", 9004, "nf_emitida");
const fernanda = base(NUM_SERVICO, "5584991231005", "Fernanda Rocha", 9005, "etiqueta");
const beatriz = { ...base(NUM_SERVICO, "5584991231009", "Beatriz Nunes", 9009, "em_transito"), vinculo_exato: false };
const gustavo = base(NUM_SERVICO, "5584991231010", "Gustavo Pereira", 9010, "entregue");
const marcos = base(NUM_SERVICO, "5519991231006", "Marcos Teixeira", 9006, "etiqueta");
const juliana = base(NUM_SERVICO, "5584991231001", "Juliana Prado", 9001, "confirmado");
const renato = base(NUM_SERVICO, "5582998761212", "Renato Dias", 9012, "recompra");
const debora = base(NUM_SERVICO, "5584998761234", "Débora Freire", null, "recompra");
const heitor = base(NUM_SERVICO, "5581996541275", "Heitor Campos", -7011, "carrinho_1");
// Helena — conversa de MAIS de 30 dias: fora da caixa, abre só por link (?de=).
const helena = base(NUM_SERVICO, "5584991231045", "Helena Duarte", 9045, "entregue");

// Citação e reação (26/11/2026): a resposta do Rafael CITA a pergunta do
// Rodrigo, e nós reagimos 👍 ao comprovante; a Luana reagiu ❤️ à resposta dele.
const rodrigoPergunta = dele(rodrigo, 125, "Boa tarde! Dá pra trocar o kit de 5 frascos pelo de sachês?");
const rodrigoComprovante = dele(rodrigo, 124, null, { tipo: "document", midia_id: "midia-doc-1", texto: "comprovante-pix.pdf",
  nossa_reacao: "👍", nossa_reacao_por: "Rafael Costa" });
const luanaResposta = nossa(luana, 60 * 23 - 12, "Rafael Costa", "Imagina, Luana! Qualquer dúvida é só chamar por aqui. 😊");

const MSGS: Msg[] = [
  // Luana — a conversa aberta nos prints: pergunta nova, sem responsável.
  aviso(luana, 60 * 50, "etiqueta", "Luana, a etiqueta do seu pedido CZ2026100107 foi gerada. Ele segue pela Jadlog, código ME2600EXEMPLO2BR.", { botao_rastreio: "ME2600EXEMPLO2BR" }),
  aviso(luana, 60 * 26, "em_transito", "Luana, seu pedido CZ2026100107 está a caminho! Previsão de entrega: quinta-feira. Acompanhe pelo botão abaixo.", { botao_rastreio: "ME2600EXEMPLO2BR" }),
  dele(luana, 60 * 23, "Oi! Recebi o aviso, obrigada"),
  luanaResposta,
  dele(luana, 60 * 23 - 14, "❤️", { tipo: "reaction", reage_a: luanaResposta.wamid }),
  dele(luana, 42, null, { tipo: "audio", midia_id: "midia-audio-1" }),
  dele(luana, 25, "Meu pedido chega até sexta? Vou viajar no sábado cedo"),
  // Patrícia — "obrigada 👍" com a janela quase fechando.
  aviso(patricia, 60 * 30, "nf_emitida", "Patrícia, a nota fiscal 000412 do seu pedido CZ2026100103 foi emitida. Em breve ele sai para a transportadora."),
  dele(patricia, 60 * 23 + 20, "Recebi, obrigada! 👍"),
  // Rodrigo — em atendimento comigo (Rafael), com mensagem agendada.
  aviso(rodrigo, 60 * 52, "nf_emitida", "Rodrigo, a nota fiscal 000415 do seu pedido CZ2026100104 foi emitida. Em breve ele sai para a transportadora."),
  rodrigoPergunta,
  rodrigoComprovante,
  nossa(rodrigo, 62, "Rafael Costa", "Dá sim, Rodrigo! Vou confirmar com a logística e te retorno ainda hoje.",
        { status: "entregue", responde_a: rodrigoPergunta.wamid }),
  // Fernanda — aguardando o comprovante, com a Ana.
  aviso(fernanda, 60 * 30, "etiqueta", "Fernanda, a etiqueta do seu pedido CZ2026100105 foi gerada. Ele segue pela Jadlog, código ME2600EXEMPLO1BR.", { botao_rastreio: "ME2600EXEMPLO1BR" }),
  dele(fernanda, 60 * 4, "Paguei a diferença do frete, vou te mandar o comprovante"),
  nossa(fernanda, 60 * 4 - 8, "Ana Souza", "Combinado, Fernanda! Assim que chegar eu libero o envio."),
  // Aguardando só muda à mão (20261254): ela respondeu e a marca ficou.
  dele(fernanda, 35, "Pronto, mandei o comprovante agora"),
  // Beatriz — resolvida e REABERTA, com vínculo provável.
  aviso(beatriz, 60 * 30, "em_transito", "Beatriz, seu pedido CZ2026100109 está a caminho! Previsão de entrega: sexta-feira. Acompanhe pelo botão abaixo.", { botao_rastreio: "AA000000002BR" }),
  dele(beatriz, 60 * 5, "Oi, o pedido vai pra casa da minha mãe né?"),
  nossa(beatriz, 60 * 5 - 15, "Marina Alves", "Isso, Beatriz — está indo para a Rua das Acácias, 120."),
  dele(beatriz, 30, "Ah, esqueci de perguntar: dá pra mudar o endereço?"),
  // Gustavo — resolvida, janela fechada.
  aviso(gustavo, 60 * 51, "entregue", "Gustavo, seu pedido CZ2026100110 foi entregue. Chegou tudo certo? Qualquer coisa, é só responder aqui."),
  dele(gustavo, 60 * 49, "Chegou certinho, obrigado!"),
  nossa(gustavo, 60 * 48, "Ana Souza", "Que bom, Gustavo! Obrigada pela compra. 💚"),
  // Marcos — só o aviso automático: sem pendência.
  aviso(marcos, 60 * 20, "etiqueta", "Marcos, a etiqueta do seu pedido CZ2026100106 foi gerada. Ele segue pela Correios, código AA000000001BR.", { botao_rastreio: "AA000000001BR" }),
  // Juliana — pergunta sem ninguém.
  aviso(juliana, 130, "confirmado", "Oi, Juliana! Seu pedido CZ2026100101 foi confirmado e já está sendo separado. Avisamos aqui a cada passo."),
  dele(juliana, 55, "Oi! Qual o prazo pra chegar em Natal?"),
  // Recompra — desde 26/11/2026 sai pelo CarboZé.
  aviso(renato, 60 * 48, "recompra", "Oi, Renato! Já faz um mês que seu CarboZé chegou. Que tal repor antes de acabar? Bora repor?"),
  dele(renato, 180, "Bora! Me manda o link do kit de 5 de novo"),
  aviso(debora, 60 * 26, "recompra", "Oi, Débora! Já faz um mês que seu CarboZé chegou. Que tal repor antes de acabar? Bora repor?"),
  dele(debora, 60 * 5, "Não quero mais receber essas ofertas, por favor"),
  nossa(debora, 60 * 5 - 10, "Rafael Costa", "Tudo bem, Débora! Tirei seu número das ofertas. Os avisos dos seus pedidos continuam chegando."),
  // Carrinho — desde 26/11/2026 sai pelo CarboZé.
  aviso(heitor, 40, "carrinho_1", "Oi, Heitor! Vi que você começou um pedido com CarboZé 100ml - Kit 5 frascos. Ele continua salvo: https://loja.exemplo.com.br/checkout/carrinho"),
  dele(heitor, 12, "Tive problema no cartão, dá pra pagar no Pix?"),
  aviso(helena, 60 * 24 * 45, "entregue", "Helena, seu pedido CZ2026090045 foi entregue. Chegou tudo certo? Qualquer coisa, é só responder aqui."),
  dele(helena, 60 * 24 * 45 - 30, "Chegou sim, obrigada!"),
];

// A caixa é de 30 dias, como a `carbo_wa_caixa`.
const doNumero = (n: unknown) => MSGS.filter((m) => m.numero_id === n
  && Date.parse(String(m.ocorrido_em)) >= Date.now() - 30 * 86_400_000);

// ── Janela (última mensagem do cliente), status, etiquetas ─────────────────
const ultimaEntrada = (wa: string) => {
  const e = MSGS.filter((m) => m.wa_id === wa && m.direcao === "entrada").map((m) => m.ocorrido_em as string).sort();
  return e.length ? e[e.length - 1] : null;
};
const CONTATOS = [...new Set(MSGS.map((m) => `${m.numero_id}|${m.wa_id}`))].map((k) => {
  const [numero_id, wa_id] = k.split("|");
  return { numero_id, wa_id, last_inbound_at: ultimaEntrada(wa_id) };
});

const at = (b: Msg, status: string, desde: string, quem: { id: string; full_name: string } | null) => ({
  numero_id: b.numero_id, wa_id: b.wa_id, status, desde, responsavel: quem?.id ?? null, responsavel_nome: quem?.full_name ?? null,
});
const ATENDIMENTO = [
  at(rodrigo, "em_atendimento", min(118), U.colab),
  at(fernanda, "aguardando", min(60 * 4 - 9), U.vend2),
  at(beatriz, "resolvido", min(60 * 3), U.gestor),
  at(gustavo, "resolvido", min(60 * 47), U.vend2),
  at(debora, "em_atendimento", min(60 * 5 - 11), U.colab),
];

const TAGS = [
  { id: "t-extravio", nome: "Extravio", cor: "vermelho", ativo: true, padrao: true, grupo: "problema" },
  { id: "t-avaria", nome: "Avaria", cor: "vermelho", ativo: true, padrao: true, grupo: "problema" },
  { id: "t-defeito", nome: "Defeito", cor: "vermelho", ativo: true, padrao: true, grupo: "problema" },
  { id: "t-atraso", nome: "Atraso na entrega", cor: "vermelho", ativo: true, padrao: true, grupo: "problema" },
  { id: "t-naocoletado", nome: "Não coletado (LogHouse)", cor: "vermelho", ativo: true, padrao: true, grupo: "problema" },
  { id: "t-naoreconhecida", nome: "Entrega não reconhecida", cor: "vermelho", ativo: true, padrao: true, grupo: "problema" },
  { id: "t-aguardacliente", nome: "Aguardando cliente", cor: "ambar", ativo: true, padrao: true, grupo: "andamento" },
  { id: "t-devpend", nome: "Devolução pendente", cor: "ambar", ativo: true, padrao: true, grupo: "andamento" },
  { id: "t-aguardafin", nome: "Aguardando financeiro", cor: "ambar", ativo: true, padrao: true, grupo: "andamento" },
  { id: "t-reenviopend", nome: "Reenvio pendente", cor: "ambar", ativo: true, padrao: true, grupo: "andamento" },
  { id: "t-trocapend", nome: "Troca pendente", cor: "ambar", ativo: true, padrao: true, grupo: "andamento" },
  { id: "t-reembolsopend", nome: "Reembolso pendente", cor: "ambar", ativo: true, padrao: true, grupo: "andamento" },
  { id: "t-reenviofeito", nome: "Reenvio feito", cor: "verde", ativo: true, padrao: true, grupo: "resolucao", encerra: "t-reenviopend" },
  { id: "t-trocafeita", nome: "Troca feita", cor: "verde", ativo: true, padrao: true, grupo: "resolucao", encerra: "t-trocapend" },
  { id: "t-reembolsofeito", nome: "Reembolso feito", cor: "verde", ativo: true, padrao: true, grupo: "resolucao", encerra: "t-reembolsopend" },
  { id: "t-resolvido", nome: "Problema resolvido", cor: "verde", ativo: true, padrao: true, grupo: "resolucao" },
  { id: "t-devrecebida", nome: "Devolução recebida", cor: "verde", ativo: true, padrao: true, grupo: "resolucao", encerra: "t-devpend" },
  { id: "t-comercial", nome: "Comercial – Anderson", cor: "azul", ativo: true, padrao: true, grupo: "venda" },
  { id: "t-pdv", nome: "PDV indicado", cor: "azul", ativo: true, padrao: true, grupo: "venda" },
  { id: "t-brinde", nome: "Brinde/compensação", cor: "azul", ativo: true, padrao: true, grupo: "venda" },
  { id: "t-prazo", nome: "Prazo de entrega", cor: "ambar", ativo: true },
  { id: "t-comprovante", nome: "Comprovante", cor: "azul", ativo: true },
  { id: "t-recompra", nome: "Quer recomprar", cor: "verde", ativo: true },
  { id: "t-endereco", nome: "Mudança de endereço", cor: "roxo", ativo: true },
  { id: "t-elogio", nome: "Elogio", cor: "cinza", ativo: true },
];
const tag = (b: Msg, id: string) => ({ numero_id: b.numero_id, wa_id: b.wa_id, tag_id: id, carbo_wa_tags: TAGS.find((t) => t.id === id) });
const CONVERSA_TAG = [
  tag(luana, "t-prazo"),
  tag(rodrigo, "t-trocapend"), tag(rodrigo, "t-comprovante"),
  tag(fernanda, "t-comprovante"),
  tag(beatriz, "t-endereco"),
  tag(gustavo, "t-elogio"),
  tag(renato, "t-recompra"),
];

const NOTAS = [
  { id: "nota1", wa_id: luana.wa_id, texto: "A Jadlog confirmou a previsão para quinta. Se ela perguntar de novo, pode garantir antes de sábado.", autor: U.gestor.id, autor_nome: "Marina Alves", criado_em: min(18), apagada_em: null },
  { id: "nota2", wa_id: luana.wa_id, texto: "Print do rastreio de hoje.", autor: U.colab.id, autor_nome: "Rafael Costa", criado_em: min(12), apagada_em: null,
    anexos: [{ path: "/docs/conversa-aberta.jpg", nome: "print-rastreio.jpg", mime: "image/jpeg", tamanho: 180000 },
             { path: "/docs/conversa-aberta.jpg", nome: "comprovante-jadlog.pdf", mime: "application/pdf", tamanho: 90000 }] },
];
// "Em atendimento por X" e recado em destaque (20261334): só no print pedido
// com `&demo=atendendo`, para os outros prints da conversa não mudarem.
const demoAtendendo = () => location.search.includes("demo=atendendo");
const NOTA_DESTAQUE = { id: "nota-destaque", wa_id: rodrigo.wa_id, destaque: true,
  texto: "Não conduzir: a troca deste pedido está com o Financeiro. Falar com a Marina antes de responder.",
  autor: U.gestor.id, autor_nome: "Marina Alves", criado_em: min(40), apagada_em: null };
const AGENDADAS = [
  { id: "ag1", wa_id: rodrigo.wa_id, texto: "Rodrigo, a troca foi aprovada! O kit de sachês sai amanhã.", enviar_em: new Date(agora + 150 * 60000).toISOString(), status: "pendente", motivo: null, erro_codigo: null, criado_em: min(30) },
];
const RESPOSTAS = [
  { id: "r1", atalho: "frete", corpo: "Me manda o CEP que eu calculo o frete pra você.", criado_por: U.colab.id, criado_em: min(60 * 24 * 20) },
  { id: "r2", atalho: "prazo", corpo: "O prazo começa a contar depois que a nota fiscal sai. Te aviso por aqui a cada passo!", criado_por: U.gestor.id, criado_em: min(60 * 24 * 30) },
  { id: "r3", atalho: "pix", corpo: "Pode pagar no Pix, sim! Vou te mandar o link do checkout com o Pix habilitado.", criado_por: U.vend2.id, criado_em: min(60 * 24 * 12) },
  { id: "r4", atalho: "troca", corpo: "Sem problema! Me conta o motivo da troca e me manda uma foto da embalagem, por favor.", criado_por: U.colab.id, criado_em: min(60 * 24 * 8) },
];
const NOTIFICAVEIS = [
  { user_id: U.gestor.id, full_name: "Marina Alves", allowed_interfaces: ["carbo_atendimento"], recebe: true, marcado_em: min(60 * 24 * 40) },
  { user_id: U.colab.id, full_name: "Rafael Costa", allowed_interfaces: ["carbo_atendimento"], recebe: true, marcado_em: min(60 * 24 * 40) },
  { user_id: U.vend2.id, full_name: "Ana Souza", allowed_interfaces: ["carbo_atendimento"], recebe: false, marcado_em: null },
  { user_id: U.closer.id, full_name: "Bruno Lima", allowed_interfaces: ["carbo_atendimento"], recebe: false, marcado_em: null },
];
const ATENDENTES = [U.gestor, U.colab, U.vend2, U.closer].map((u) => ({ user_id: u.id, full_name: u.full_name }));

/** A esteira inteira (a função dela alterna "tudo" e "só os antigos"). */
const esteiraInteira = () => {
  const a = daEsteira("bling2_esteira") as unknown[];
  const b = daEsteira("bling2_esteira") as unknown[];
  return a.length >= b.length ? a : b;
};

export const FX: Record<string, unknown> = {
  carbo_wa_numeros: () => (naConversas() || noPosVenda() ? NUMEROS : daEsteira("carbo_wa_numeros")),
  carbo_wa_nao_contatar: porRota("carbo_wa_nao_contatar", () => [
    { chave: "8498761234", motivo: "marcado na conversa", marcado_em: min(60 * 5 - 9), removido_em: null },
  ]),
  bling2_esteira: porRota("bling2_esteira", esteiraInteira),
  carbo_wa_contatos: CONTATOS,
  carbo_wa_atendimento: ATENDIMENTO,
  carbo_wa_conversa_tag: CONVERSA_TAG,
  carbo_wa_tags: TAGS,
  // O texto do que foi falado no áudio (20261337): ligada, com o áudio da Luana já transcrito.
  carbo_wa_transcricao_config: [{ ativo: true }],
  carbo_wa_transcricoes: () => (location.search.includes("demo=semtexto") ? [] : MSGS.filter((m) => m.tipo === "audio").map((m) => ({
    wamid: m.wamid, status: "feito", tentativas: 1, erro: null,
    texto: "Oi, tudo bem? Só para avisar que amanhã cedo não vai ter ninguém em casa. Pode deixar com o porteiro, o nome dele é Seu Antônio.",
  }))),
  carbo_wa_notas: () => (demoAtendendo() ? [...NOTAS, NOTA_DESTAQUE] : NOTAS),
  carbo_wa_agendadas: AGENDADAS,
  carbo_wa_respostas: RESPOSTAS,
  carbo_wa_modelos_atendimento: [{ codigo: "retomada", rotulo: "Retomar atendimento", numeros: [NUM_SERVICO],
    texto: "Oi, {{primeiro_nome}}! Aqui é do CarboZé 💚\n\nSeu atendimento ficou em aberto por aqui. Podemos continuar agora?" },
    { codigo: "retomada_neutro", rotulo: "Retomar atendimento", numeros: [NUM_VAPT, NUM_SAC],
      texto: "Oi, {{primeiro_nome}}! Tudo bem?\n\nSeu atendimento ficou em aberto por aqui. Podemos continuar agora?" }],
  carbo_wa_notificaveis: NOTIFICAVEIS,
  carbo_wa_atendentes: ATENDENTES,
  // Busca e galeria dentro de uma conversa leem a view direto (o mock ignora o
  // `ilike`, então a busca devolve a conversa inteira).
  // Fotos e vídeo do cliente, só no print de anexar ao caso (`&demo=anexos`).
  carbo_wa_conversas: () => (location.search.includes("demo=anexos") ? [...MSGS,
    dele(rodrigo, 118, null, { tipo: "image", midia_id: "foto-caixa-1" }),
    dele(rodrigo, 117, null, { tipo: "image", midia_id: "foto-caixa-2" }),
    dele(rodrigo, 116, "Olha como chegou", { tipo: "image", midia_id: "foto-caixa-3" }),
    dele(rodrigo, 115, null, { tipo: "video", midia_id: "video-caixa-1" }),
  ] : MSGS),
};

// O resumo por conversa (`carbo_wa_caixa_resumo`, 20261187) montado das
// mesmas mensagens — espelho da conta do banco, só para o harness.
const resumoDoNumero = (n: unknown) => {
  const porWa = new Map<string, Msg[]>();
  for (const m of doNumero(n)) (porWa.get(String(m.wa_id)) ?? porWa.set(String(m.wa_id), []).get(String(m.wa_id))!).push(m);
  const t = (m: Msg) => Date.parse(String(m.ocorrido_em));
  return [...porWa.entries()].map(([wa, ms]) => {
    const o = [...ms].sort((a, b) => t(a) - t(b));
    const ult = o[o.length - 1];
    const resp = o.filter((m) => m.direcao === "saida" && (m.tipo !== "template" || m.enviado_por_nome));
    const ultResp = resp.length ? t(resp[resp.length - 1]) : -Infinity;
    const pend = o.filter((m) => m.direcao === "entrada" && t(m) > ultResp);
    const comPedido = [...o].reverse().find((m) => m.bling_id != null);
    const ent = o.filter((m) => m.direcao === "entrada");
    const c = CONTATOS.find((x: any) => x.numero_id === n && x.wa_id === wa) as any;
    const a = ATENDIMENTO.find((x: any) => x.numero_id === n && x.wa_id === wa) as any;
    return {
      wa_id: wa, numero_id: n, ultima_em: ult.ocorrido_em, ultima_wamid: ult.wamid, ultima_texto: ult.texto,
      ultima_tipo: ult.tipo, ultima_direcao: ult.direcao,
      ultima_entrada_em: ent.length ? ent[ent.length - 1].ocorrido_em : null,
      ultima_resposta_em: resp.length ? resp[resp.length - 1].ocorrido_em : null,
      pendentes_em: pend.map((m) => m.ocorrido_em), ultima_pendente_texto: pend.length ? pend[pend.length - 1].texto : null,
      bling_id: comPedido?.bling_id ?? null, sobre_a_etapa: comPedido?.sobre_a_etapa ?? null,
      vinculo_exato: comPedido?.vinculo_exato ?? null,
      cliente_pedido: o.find((m) => m.cliente_pedido)?.cliente_pedido ?? null,
      nome_whatsapp: c?.nome ?? null, last_inbound_at: c?.last_inbound_at ?? null,
      at_status: a?.status ?? null, at_desde: a?.desde ?? null,
      responsavel: a?.responsavel ?? null, responsavel_nome: a?.responsavel_nome ?? null,
      tags: CONVERSA_TAG.filter((x: any) => x.numero_id === n && x.wa_id === wa).map((x: any) => x.carbo_wa_tags),
    };
  });
};

// A conversa do Rodrigo no SAC, dois dias antes (o mesmo cliente em outra caixa).
const rodrigoNoSac = { ...rodrigo, numero_id: NUM_SAC };
const NO_SAC: Msg[] = [
  dele(rodrigoNoSac, 51 * 60, "Oi, comprei o kit de 5 e queria saber como usar no diesel"),
  nossa(rodrigoNoSac, 50 * 60, "Ana Souza", "Oi, Rodrigo! No diesel é um frasco a cada tanque cheio, direto no tanque antes de abastecer."),
  dele(rodrigoNoSac, 50 * 60 - 5, "Entendi, obrigado"),
  nossa(rodrigoNoSac, 49 * 60, "Ana Souza", "Por nada! Qualquer dúvida é só chamar."),
];

export const RPC_FX: Record<string, unknown> = {
  carbo_wa_caixa_avisos: () => (demoAtendendo() ? {
    minutos: 10,
    atendendo: [{ wa_id: rodrigo.wa_id, user_id: U.vend2.id, nome: "Ana Souza",
                  desde: min(4), ate: new Date(agora + 6 * 60000).toISOString() }],
    destaques: [{ id: NOTA_DESTAQUE.id, wa_id: rodrigo.wa_id, texto: NOTA_DESTAQUE.texto,
                  autor_nome: "Marina Alves", criado_em: NOTA_DESTAQUE.criado_em }],
  } : { minutos: 10, atendendo: [], destaques: [] }),
  carbo_wa_antes_de_enviar: () => (demoAtendendo() ? {
    outra_pessoa: { user_id: U.vend2.id, nome: "Ana Souza", desde: min(4), ate: new Date(agora + 6 * 60000).toISOString() },
    respondeu: { wamid: "wamid-ana", nome: "Ana Souza", em: min(3), tipo: "text",
                 texto: "Oi, Rodrigo! Já estou vendo a troca com o Financeiro e te retorno ainda hoje." },
  } : { outra_pessoa: null, respondeu: null }),
  // Motivo e desfecho ao resolver (20261244), ligado para os prints.
  carbo_atend_tab_opcoes: {
    ativo: true, obrigatoria: false,
    motivos: [
      { id: 1, rotulo: "Onde está meu pedido" }, { id: 2, rotulo: "Problema com o produto" },
      { id: 3, rotulo: "Dúvida sobre o produto ou o uso" }, { id: 4, rotulo: "Quer comprar / orçamento" },
      { id: 5, rotulo: "Troca, devolução ou reembolso" }, { id: 6, rotulo: "Cancelamento" },
      { id: 7, rotulo: "Pagamento ou nota fiscal" }, { id: 8, rotulo: "Elogio" }, { id: 9, rotulo: "Outro" },
    ],
    desfechos: [
      { id: 10, rotulo: "Resolvido no atendimento" }, { id: 11, rotulo: "Virou caso no pós-venda" },
      { id: 12, rotulo: "Encaminhado a outra área" }, { id: 13, rotulo: "Venda encaminhada" },
      { id: 14, rotulo: "Cliente não respondeu" }, { id: 15, rotulo: "Sem solução" },
    ],
  },
  carbo_wa_tabulacoes_da_caixa: {},
  carbo_wa_caixa_resumo: (a: { p_numero_id?: string }) => resumoDoNumero(a.p_numero_id),
  carbo_wa_caixa_v2: (a: { p_numero_id?: string }) => {
    const itens = resumoDoNumero(a.p_numero_id).map((r) => ({ ...r, ativa: true }));
    return { total: itens.length, ativas: itens.length, quietas_total: 0, itens };
  },
  // O histórico de antes dos 30 dias (20261261): duas conversas de outubro.
  carbo_wa_caixa_antigas: (a: { p_numero_id?: string }) => {
    const base = resumoDoNumero(a.p_numero_id).slice(0, 2);
    const itens = base.map((r, i) => ({
      ...r, wa_id: `55849900000${i}`, cliente_pedido: i ? "Joana Antiga" : "Paulo Outubro",
      ultima_em: new Date(Date.now() - (40 + i) * 86_400_000).toISOString(),
      pendentes_em: [], pendentes_pede_em: [], at_status: "resolvido", ativa: false, tags: [],
    }));
    return { total: itens.length, itens };
  },
  carbo_wa_caixa: (a: { p_numero_id?: string }) => doNumero(a.p_numero_id),
  // A bolinha de "sem resposta" de cada número no menu (20261204).
  carbo_wa_pendentes_por_numero: () => ({ [NUM_SERVICO]: 12, [NUM_SAC]: 4 }),
  carbo_wa_nao_lidas_por_numero: () => ({ [NUM_SERVICO]: 9, [NUM_SAC]: 3 }),
  carbo_wa_aviso_ciente: [],
  carbo_wa_conversa_mensagens: (a: { p_numero_id?: string; p_wa_id?: string }) =>
    // O Rodrigo também falou no SAC (print `conversa-duas-caixas`).
    a.p_numero_id === NUM_SAC && a.p_wa_id === rodrigo.wa_id ? NO_SAC
    : MSGS.filter((m) => m.numero_id === a.p_numero_id && m.wa_id === a.p_wa_id)
      .sort((x, y) => String(x.ocorrido_em).localeCompare(String(y.ocorrido_em))),
  // O mesmo telefone nos outros números (20261336). Só nos prints que pedem:
  // `demo=duascaixas` (conversa) e `demo=chamar` (pedido sem conversa).
  carbo_wa_conversas_do_fone: (a: { p_fone?: string }) => {
    const q = location.search;
    if (naConversas()) {
      if (!q.includes("demo=duascaixas") || !String(a.p_fone ?? "").endsWith("88123456")) return { chave: null, nao_contatar: false, conversas: [] };
      return { chave: "8488123456", nao_contatar: false, conversas: [
        { numero_id: NUM_SERVICO, rotulo: "CarboZé", cor: "#3BC770", funcao: "servico", wa_id: rodrigo.wa_id, nome: "Rodrigo Alves", ultima_em: min(30), ultima_entrada_em: min(30), ultima_direcao: "entrada" },
        { numero_id: NUM_SAC, rotulo: "CarboZé SAC", cor: "#F59E0B", funcao: "sac", wa_id: rodrigo.wa_id, nome: null, ultima_em: hrs(49), ultima_entrada_em: hrs(50), ultima_direcao: "saida" },
      ] };
    }
    return q.includes("demo=chamar") ? { chave: "8400000000", nao_contatar: false, conversas: [] } : null;
  },
  carbo_wa_nomes_por_fone: [],
  // Lida/não lida do time (20261256): a Luana já foi lida (continua na fila,
  // sem negrito); a Débora foi marcada não lida à mão (bolinha verde).
  carbo_wa_leituras: () => ({
    [luana.wa_id]: { lido_ate: min(1), nao_lida_em: null },
    [debora.wa_id]: { lido_ate: min(60), nao_lida_em: min(2) },
  }),
  carbo_wa_marcar_leitura: "lida",
  // Retomar contato (20261263): uma conversa vencida HOJE e sem resposta de
  // gente desde a meia-noite (fixa no topo) e o Rodrigo marcado para daqui a
  // 3 dias. A vencida é escolhida pelo dado, para nunca cair numa conversa
  // que a tela consideraria já retomada.
  carbo_wa_retomadas: (a: { p_numero_id?: string }) => {
    const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const inicio = Date.parse(`${hoje}T00:00:00-03:00`);
    const em3 = new Date(inicio + 3.5 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const base = resumoDoNumero(a.p_numero_id);
    const vencida = base.find((r) => r.wa_id !== "5584991231007" && r.wa_id !== "558488123456" && r.cliente_pedido
      && (!r.ultima_resposta_em || Date.parse(String(r.ultima_resposta_em)) < inicio));
    const itens = [
      ...(vencida ? [{ wa_id: vencida.wa_id, dia: hoje, obs: "Confirmar se o reenvio chegou", definido_em: hrs(72),
                       definido_por_nome: "Ana Souza", feito: false }] : []),
      ...(base.some((r) => r.wa_id === "558488123456")
        ? [{ wa_id: "558488123456", dia: em3, obs: "Perguntar se o produto resolveu o consumo", definido_em: hrs(2),
             definido_por_nome: "Rafael Costa", feito: false }] : []),
    ];
    return { itens, conversas: [] };
  },
  carbo_wa_retomar_definir: { dia: null },
};
void hrs;
