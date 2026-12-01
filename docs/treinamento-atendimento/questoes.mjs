// ─────────────────────────────────────────────────────────────────────────────
// Trilha "Atendimento e pós-venda CarboZé" no Carbo Academy — as QUESTÕES.
//
// Fonte única dos exercícios; `gerar-sql.mjs` monta daqui o curso. Depois de
// criado, as questões se editam pela tela do Academy (editor do curso → aula de
// exercício); este arquivo serve para recriar o curso do zero.
//
// Como as questões são feitas (pedido do dono do processo: "nada de pergunta
// para saber se o cara sabe ler, tem que ter desafio"):
//   - as alternativas têm o mesmo tamanho e todas parecem razoáveis: as erradas
//     são o erro que se comete de verdade (o passo certo na hora errada, o tipo
//     do pedido em vez do tipo do problema, a regra de outro tipo);
//   - quem decide é um DETALHE do caso (a data, a caixa nas fotos, o rastreio,
//     o passo em que o caso parou) — ler o enunciado não basta;
//   - o "por quê" explica o erro de cada caminho, e o apoio leva à seção do
//     fluxo ou da leitura dentro do próprio curso.
//
// ⚠️ FIEL AOS ROTEIROS: as respostas saem de
// `apps/atendimento/src/lib/posvendaCasos.ts` e da documentação do Atendimento.
// Roteiro mudou ⇒ revise a questão que fala dele.
// ⚠️ Nomes, pedidos e datas são FICTÍCIOS.
// ─────────────────────────────────────────────────────────────────────────────

/** Apoio dentro do curso: a aula de leitura (chave em curso.mjs) e a seção. */
const L = (aula, ancora, rotulo) => ({ apoio: { aula, ancora }, apoio_rotulo: rotulo });
const FL = {
  faltante: L("fluxos", "produto-faltante", "Fluxo: produto faltante"),
  avaria: L("fluxos", "avaria-vazamento", "Fluxo: avaria / vazamento"),
  defeito: L("fluxos", "defeito-nao-funcionou", "Fluxo: defeito"),
  errado: L("fluxos", "produto-errado", "Fluxo: produto errado"),
  arrependimento: L("fluxos", "arrependimento", "Fluxo: arrependimento"),
  nao_recebido: L("fluxos", "entregue-e-nao-recebido", "Fluxo: entregue e não recebido"),
  atraso: L("fluxos", "atraso-extravio", "Fluxo: atraso / extravio"),
  devolvido: L("fluxos", "devolvido-ao-remetente", "Fluxo: devolvido ao remetente"),
  reembolso: L("fluxos", "reembolso-pelo-financeiro", "Fluxo: reembolso"),
};
const TIPOS = L("tipificacao", "os-nove-tipos", "Tabela de tipificação");
const PRAZOS = L("tipificacao", "prazos-que-mudam-a-resposta", "Prazos");
const ESCOLHAS = L("tipificacao", "o-que-o-cliente-pode-escolher", "O que o cliente escolhe");
const CEL = (ancora) => L("celula", ancora, "Como a célula funciona");
const MKT = (ancora) => L("marketplaces", ancora, "Mercado Livre e Shopee");

const C = (texto) => ({ de: "cliente", texto });
const V = (texto) => ({ de: "atendente", texto });
const S = (texto) => ({ de: "sistema", texto });

/** Opções a partir de uma lista; a certa é marcada com `*` no começo. */
function ops(...textos) {
  const letras = "abcdef";
  let correta = null;
  const opcoes = textos.map((t, i) => {
    const certa = t.startsWith("*");
    if (certa) correta = letras[i];
    return { id: letras[i], texto: certa ? t.slice(1).trim() : t };
  });
  if (!correta) throw new Error(`sem resposta certa: ${textos[0]}`);
  return { opcoes, correta };
}

// ═════════════════════════════════════════════════════════════════════════════
export const EXERCICIOS = {

  // ── Módulo 1 ───────────────────────────────────────────────────────────────
  conversas: {
    titulo: "Exercício: conversas no WhatsApp",
    descricao: "Situações reais da caixa do SAC. Pense no que acontece DEPOIS da sua ação.",
    nota_minima: 70,
    questoes: [
      {
        tipo: "caso",
        contexto: {
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Agora", valor: "terça, 16:40" }],
          conversa: [
            C("Oi! Meu pedido ainda não chegou, consegue ver? (segunda, 17:05)"),
            C("Alguém? (segunda, 17:30)"),
          ],
        },
        enunciado: "A conversa caiu na sua fila agora, sem responsável. Quanto tempo você tem para responder livremente, e como segue?",
        ...ops(
          "A janela fecha às 17:05 de terça; respondo com calma depois de olhar o rastreio.",
          "*A janela fecha às 17:30 de terça: respondo já, e se o rastreio demorar, aviso que estou verificando.",
          "A janela já fechou, porque a primeira mensagem foi há mais de 23 h; mando o modelo de retomada.",
          "Não há pressa: quando a janela fecha, o aviso automático do pedido responde por mim.",
        ),
        explicacao: "A janela conta da ÚLTIMA mensagem do cliente (segunda 17:30), então fecha terça às 17:30 — faltam 50 minutos. Responder já, nem que seja “estou verificando”, mantém a conversa viva; se ela fechar, só o modelo de retomada sai. O aviso automático não responde dúvida.",
        ...CEL("a-janela-de-24-horas"),
      },
      {
        tipo: "caso",
        contexto: {
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Situação", valor: "Resolvido (ontem)" }, { rotulo: "Janela", valor: "fechada" }],
          conversa: [V("Pronto, Juliana! Seu reenvio já saiu, código no link."), C("Obrigada!"), S("Hoje, 09:12"), C("Oi, o código que vocês mandaram não abre 😕")],
        },
        enunciado: "A conversa estava resolvida e a cliente escreveu hoje. O que é verdade agora?",
        ...ops(
          "Ela continua resolvida até alguém reabrir; e a janela segue fechada desde ontem.",
          "Ela volta para a fila, mas eu preciso mandar o modelo de retomada para responder.",
          "*Voltou sozinha para a fila e a janela reabriu até amanhã 09:12.",
          "Ela foi reaberta, mas como já foi resolvida uma vez, preciso escalar para o gestor.",
        ),
        explicacao: "Resolvido volta a Aberto sozinho quando o cliente escreve, e a mensagem dela abre uma nova janela de 24 h a partir das 09:12. O modelo de retomada só é necessário quando ELE ainda não escreveu e a janela está fechada.",
        ...CEL("as-situacoes-da-conversa"),
      },
      {
        tipo: "caso",
        contexto: {
          canal: "WhatsApp · CarboZé SAC",
          conversa: [C("O frasco chegou com a tampa rachada"), V("Poxa, sinto muito! Pode mandar uma foto do frasco e da caixa?"), C("Mando à noite quando chegar em casa")],
        },
        enunciado: "Você vai sair às 18h. O que deixa feito para a conversa não se perder?",
        ...ops(
          "Marco Resolvido: quando ela mandar as fotos, a conversa reabre e alguém pega.",
          "Deixo como Em atendimento, que é a situação de quem já respondeu.",
          "*Marco Aguardando e deixo um recado interno com o que falta conferir nas fotos.",
          "Passo para “Sem responsável”, para quem estiver de plantão assumir à noite.",
        ),
        explicacao: "Aguardando tira a conversa da fila de “esperando resposta” e a traz de volta quando ela escrever; o recado interno diz ao colega (ou a você amanhã) o que conferir. Resolvido faria a conversa contar como encerrada sem estar (e o CSAT iria para quem resolveu); tirar o dono a deixa órfã.",
        ...CEL("as-situacoes-da-conversa"),
      },
      {
        tipo: "caso",
        contexto: {
          canal: "WhatsApp · CarboZé",
          conversa: [S("Aviso automático · Hora de repor"), C("Não quero mais receber oferta. Mas quero saber quando chega o pedido que fiz ontem.")],
        },
        enunciado: "O que acontece com os avisos do pedido de ontem depois que você marca “Parar de enviar ofertas”?",
        ...ops(
          "Param também: ele pediu para não receber mais nada pelo WhatsApp.",
          "*Continuam: a marca vale só para recompra e lembrete de carrinho, em todos os números.",
          "Continuam só no número CarboZé; nos outros números ele não recebe mais nada.",
          "Param até ele mandar uma mensagem nova, que desfaz a marca sozinha.",
        ),
        explicacao: "“Parar de enviar ofertas” vale para a pessoa em todos os números e só para o comercial (recompra e carrinho). Nota fiscal, envio e entrega continuam — justamente o que ele pediu. Só “Voltar a enviar” desfaz, e só se o próprio cliente pedir.",
        ...CEL("ferramentas-da-conversa"),
      },
      {
        tipo: "caso",
        contexto: {
          canal: "WhatsApp · CarboZé SAC",
          conversa: [C("Já falei com vocês 3 vezes. Se não devolverem meu dinheiro HOJE vou no Procon e no Reclame Aqui.")],
          ficha: [{ rotulo: "Caso", valor: "Atraso · reclamação aberta na transportadora ontem" }],
        },
        enunciado: "O caso está no roteiro e a transportadora ainda não respondeu. Como você segue?",
        ...ops(
          "Prometo o reembolso para hoje, para evitar o Procon, e peço ao Financeiro depois.",
          "Sigo o roteiro normalmente e respondo que é preciso esperar a transportadora.",
          "*Escalo para o gestor (risco de Procon) e aviso que o caso foi à gestão.",
          "Passo a conversa para outro atendente, que ainda não falou com o cliente.",
        ),
        explicacao: "Ameaça de Procon é motivo de escalar: a decisão de antecipar um reembolso fora do roteiro é do gestor. Prometer o que não é seu piora o caso; só repetir o roteiro ignora o risco. Ao escalar, diga em uma linha onde o caso está — o gestor trata pela tela normal.",
        ...CEL("escalar-para-o-gestor"),
      },
      {
        tipo: "escolha",
        contexto: {},
        enunciado: "Qual destas ações faz a conversa SAIR de “Não respondidas”?",
        ...ops(
          "Reagir com 👍 à última mensagem do cliente.",
          "Deixar um recado interno dizendo que você está vendo.",
          "*Mandar uma resposta em texto, foto ou áudio ao cliente.",
          "Assumir a conversa, ficando como responsável.",
        ),
        explicacao: "Só resposta de gente ao cliente tira a conversa da espera. Reação chega ao cliente mas não é resposta; recado interno é só do time; assumir dá dono, mas o cliente continua esperando.",
        ...CEL("ferramentas-da-conversa"),
      },
      {
        tipo: "caso",
        contexto: {
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Classificação ao resolver", valor: "ligada" }],
          conversa: [C("A nota fiscal veio com meu CPF errado"), V("Já pedi a correção, em até 2 dias úteis chega a carta de correção no seu e-mail."), C("Ok, obrigado")],
        },
        enunciado: "Ao resolver, o sistema pede motivo e desfecho. Qual combinação é a certa?",
        ...ops(
          "Troca, devolução ou reembolso · Virou caso no pós-venda.",
          "*Pagamento ou nota fiscal · Encaminhado a outra área.",
          "Pagamento ou nota fiscal · Resolvido no atendimento.",
          "Outro · Resolvido no atendimento.",
        ),
        explicacao: "O motivo é o assunto do cliente (a nota fiscal), não o que fizemos. Quem corrige a nota é outra área; o atendimento encaminhou e avisou o cliente. Marcar “Resolvido no atendimento” diria à gestão que o SAC resolveu sozinho, e o relatório passa a mentir; “Outro” esconde um motivo que existe na lista.",
        ...CEL("ferramentas-da-conversa"),
      },
    ],
  },

  // ── Módulo 2 ───────────────────────────────────────────────────────────────
  tipificacao: {
    titulo: "Exercício: tipificação que chegou errada",
    descricao: "O caso chegou com um tipo. Leia a conversa e a ficha e diga qual é o certo. Quem decide é a prova, não a frase do cliente.",
    nota_minima: 70,
    questoes: [
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Arrependimento",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Fotos", valor: "caixa amassada e úmida num canto" }],
          conversa: [C("Quero devolver. O frasco chegou vazando, molhou tudo dentro da caixa.")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Arrependimento: ele pediu para devolver, e está dentro dos 7 dias.",
          "*Avaria / vazamento: chegou danificado, e a caixa mostra dano de transporte.",
          "Defeito / não funcionou: o vazamento é um problema do produto.",
          "Produto faltante: parte do líquido se perdeu no caminho.",
        ),
        explicacao: "“Quero devolver” é o pedido, não o tipo: ele relatou um problema. A caixa amassada e úmida aponta transporte — Avaria. Se a caixa estivesse intacta e o problema fosse de fábrica, seria Defeito (e o passo “De onde veio o dano?” faz essa mudança).",
        ...FL.avaria,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Avaria / vazamento",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Fotos", valor: "caixa perfeita · lacre do frasco rompido · lote L2310" }],
          conversa: [C("A caixa chegou perfeita, mas o lacre do frasco já estava rompido e a tampa vazando.")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Avaria / vazamento: vazou, e todo vazamento é avaria.",
          "Produto errado: veio um frasco fora do padrão de fábrica.",
          "Arrependimento: o produto aberto não pode ser vendido de novo.",
          "*Defeito / não funcionou: caixa intacta e lacre rompido de fábrica.",
        ),
        explicacao: "Caixa intacta + lacre rompido de fábrica: o problema nasceu no produto, não na viagem. É Defeito (art. 18): fotos com lote e validade e a escolha do cliente. Avaria é o dano do transporte.",
        ...FL.defeito,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Produto faltante",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Pedido", valor: "#58210 · Kit 5 frascos 100ml" }, { rotulo: "Fotos", valor: "Kit 3 frascos 100ml, lacrado" }],
          conversa: [C("Comprei o kit de 5 e vieram só 3 frascos.")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Produto faltante: faltaram 2 frascos do que foi comprado.",
          "*Produto errado: veio outro produto (o kit de 3), lacrado.",
          "Avaria: a caixa pode ter sido aberta e 2 frascos retirados.",
          "Outro assunto: é um erro de cadastro do kit na loja.",
        ),
        explicacao: "A foto mostra um KIT DE 3 lacrado — outro produto, não parte do kit de 5. É Produto errado: o certo vai junto com a reversa do errado, os dois fretes nossos. Seria Faltante se viesse o kit de 5 com frascos a menos dentro.",
        ...FL.errado,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Defeito / não funcionou",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Pedido", valor: "#58377 · Kit 5 frascos × 2" }, { rotulo: "Fotos", valor: "uma caixa, um kit lacrado" }],
          conversa: [C("Comprei dois kits e na caixa só veio um.")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Defeito / não funcionou: o pedido veio com problema.",
          "Produto errado: veio uma quantidade diferente da comprada.",
          "*Produto faltante: veio parte do pedido (um dos dois kits).",
          "Entregue e não recebido: um dos kits não foi entregue.",
        ),
        explicacao: "Veio parte do que foi comprado: Produto faltante (art. 19). O roteiro confere se a embalagem chegou lacrada (violada abre reclamação na transportadora) e compara com o pedido antes de oferecer completar, abater ou desfazer.",
        ...FL.faltante,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Atraso / extravio",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Rastreio", valor: "Entregue · há 2 dias · 14:32" }],
          conversa: [C("Já passou do prazo e eu não recebi nada!")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Atraso / extravio: o cliente diz que passou do prazo.",
          "Devolvido ao remetente: se não está com ele, voltou.",
          "Atraso / extravio, mas já com reenvio, porque passou do prazo.",
          "*Entregue e não recebido: o rastreio marca entrega.",
        ),
        explicacao: "Quem decide é o rastreio, não a frase. Consta ENTREGUE: o roteiro é outro — conferir o comprovante, pedir para procurar com portaria e vizinhos, e só então reclamação na transportadora.",
        ...FL.nao_recebido,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Entregue e não recebido",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Rastreio", valor: "Saiu para entrega há 6 dias · sem atualização" }],
          conversa: [C("Apareceu que saiu para entrega e nunca chegou.")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Entregue e não recebido: saiu para entrega e ele não recebeu.",
          "*Atraso / extravio: o rastreio não diz entregue e está parado.",
          "Devolvido ao remetente: depois de 6 dias parado, ele volta.",
          "Outro assunto: é uma dúvida sobre o rastreio.",
        ),
        explicacao: "“Saiu para entrega” não é ENTREGUE. Parado há 6 dias sem atualização é Atraso / extravio: o rastreio decide e o próximo passo é a reclamação na transportadora.",
        ...FL.atraso,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Arrependimento",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Rastreio", valor: "Devolvido ao remetente · destinatário ausente (3 tentativas)" }],
          conversa: [C("Cadê meu pedido? Paguei faz 10 dias.")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "*Devolvido ao remetente: voltou por ausência; confirmar endereço.",
          "Arrependimento: quem não recebe em 3 tentativas desistiu da compra.",
          "Atraso / extravio: o pedido não chegou no prazo.",
          "Entregue e não recebido: houve tentativa de entrega no endereço.",
        ),
        explicacao: "Voltando ao remetente por ausência é Devolvido. O roteiro confirma endereço e melhor horário e pergunta se ele ainda quer receber. Só se o CLIENTE tivesse recusado a entrega é que o roteiro mudaria para Arrependimento.",
        ...FL.devolvido,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Arrependimento",
          canal: "WhatsApp · CarboZé SAC",
          conversa: [C("Já usei em dois tanques e não senti diferença nenhuma. Quero meu dinheiro de volta.")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Arrependimento: ele quer o dinheiro de volta e o produto está aberto.",
          "*Defeito / não funcionou: o roteiro começa orientando o uso.",
          "Outro assunto: é dúvida de uso, não pós-venda.",
          "Avaria / vazamento: o produto pode ter sido danificado.",
        ),
        explicacao: "“Não vi resultado” entra em Defeito / não funcionou: o primeiro passo separa defeito de dúvida de uso e orienta (dosagem, abastecimento, tempo de uso). Abrir como Arrependimento levaria direto à recusa do produto aberto, sem tentar resolver. Se, orientado, ele ainda quiser devolver, aí o caso muda para Arrependimento.",
        ...FL.defeito,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Produto errado",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Pedido", valor: "#58801 · Kit 10 sachês" }, { rotulo: "Entregue em", valor: "ontem" }],
          conversa: [C("Pedi o kit de sachês, mas na verdade queria o frasco. Ainda tá lacrado, dá pra trocar?")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Produto errado: ele recebeu um produto que não queria.",
          "Outro assunto: é um pedido de troca, não um problema.",
          "*Arrependimento: veio o que foi comprado, sem problema, e ele desistiu.",
          "Defeito / não funcionou: o produto não atende à necessidade dele.",
        ),
        explicacao: "Veio exatamente o comprado, lacrado, sem problema: é Arrependimento, dentro dos 7 dias. Produto errado é quando NÓS mandamos outra coisa. No arrependimento, a lei devolve o dinheiro; a troca acontece se o cliente preferir.",
        ...FL.arrependimento,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Atraso / extravio",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Situação do pedido", valor: "Pago · ainda não saiu" }],
          conversa: [C("Ainda não saiu? Então cancela, não quero mais.")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Atraso / extravio: o pedido não saiu no prazo esperado.",
          "Outro assunto: cancelamento antes do envio não é pós-venda.",
          "Devolvido ao remetente: o pedido nem chegou a sair.",
          "*Arrependimento: desistiu antes de receber; o roteiro cancela.",
        ),
        explicacao: "Desistir antes de receber também é Arrependimento. O primeiro passo pergunta se já foi entregue: “ainda não saiu” leva a cancelar no Bling e na loja e pedir o estorno ao Financeiro.",
        ...FL.arrependimento,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Avaria / vazamento",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Pedido", valor: "#58502 · Kit 5 frascos" }, { rotulo: "Fotos", valor: "fita rasgada · 4 frascos inteiros" }],
          conversa: [C("A caixa chegou com a fita rasgada e só tinha 4 frascos.")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Avaria / vazamento: a caixa chegou danificada pela transportadora.",
          "*Produto faltante: o problema é o frasco que faltou.",
          "Produto errado: veio um kit diferente do comprado.",
          "Entregue e não recebido: parte do pedido não foi entregue.",
        ),
        explicacao: "O problema é o que FALTOU (os 4 frascos estão inteiros). Produto faltante: no passo do lacre, “violada ou aberta” abre a reclamação na transportadora, e nós resolvemos com o cliente do mesmo jeito.",
        ...FL.faltante,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Produto errado",
          canal: "WhatsApp · CarboZé SAC",
          conversa: [C("O boleto veio no nome da minha empresa errada, preciso que mude para o CNPJ certo.")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Produto errado: veio algo diferente do pedido.",
          "Defeito / não funcionou: o documento veio com defeito.",
          "Arrependimento: ele quer desfazer a compra no CNPJ errado.",
          "*Outro assunto: é cadastro e documento, não produto nem entrega.",
        ),
        explicacao: "Nota, boleto e cadastro não são problema com o produto nem com a entrega: Outro assunto, que registra o que foi tratado e encerra como resolvido ou sem solução (aqui, encaminhando a quem corrige o documento).",
        ...TIPOS,
      },
    ],
  },

  // ── Módulo 3 ───────────────────────────────────────────────────────────────
  casos: {
    titulo: "Exercício: casos simulados — como seguir",
    descricao: "Cada questão é um atendimento parado num passo do roteiro. Escolha o próximo passo. Use o fluxo do tipo como consulta.",
    nota_minima: 70,
    questoes: [
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Produto faltante",
          ficha: [{ rotulo: "Pedido", valor: "#60114 · Kit 5 frascos × 2" }, { rotulo: "Fotos", valor: "caixa lacrada · 1 kit dentro" }],
          conversa: [C("Só veio um kit! Me manda o outro, por favor.")],
        },
        enunciado: "Você recebeu as fotos. Qual é o passo seguinte no roteiro?",
        ...ops(
          "Envio o kit que faltou: a cliente já disse o que prefere.",
          "Abro a reclamação na transportadora, porque faltou mercadoria.",
          "*Registro se chegou lacrada e confiro com o pedido se falta mesmo.",
          "Ofereço as três opções: completar, abater ou desfazer a compra.",
        ),
        explicacao: "Depois das fotos vêm, nessa ordem: “a embalagem chegou lacrada?” e “comparando com o pedido, falta algum item?”. Só com a falta confirmada se chega à escolha do cliente. A reclamação na transportadora é para embalagem VIOLADA — aqui ela chegou lacrada.",
        ...FL.faltante,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Produto faltante",
          ficha: [{ rotulo: "Fotos", valor: "fita cortada e recolada · faltam 2 frascos" }],
          conversa: [C("Alguém abriu a caixa no caminho.")],
        },
        enunciado: "No passo do lacre, a embalagem chegou violada. O que você faz?",
        ...ops(
          "*Abro a reclamação com protocolo e sigo conferindo com a cliente.",
          "Oriento a cliente a abrir a reclamação nos Correios, que é quem responde.",
          "Abro a reclamação e paro o caso até a transportadora devolver o valor.",
          "Envio os 2 frascos e abro a reclamação só se a cliente pedir.",
        ),
        explicacao: "Violada: reclamação na transportadora / Melhor Envio, com protocolo no caso — e o roteiro segue para “falta algum item?”. Quem resolve com a cliente somos nós; a transportadora responde para nós, e o caso não espera por ela.",
        ...FL.faltante,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Avaria / vazamento",
          ficha: [{ rotulo: "Fotos", valor: "caixa amassada · frasco quebrado" }, { rotulo: "Reclamação", valor: "aberta, protocolo ME-88231" }],
          conversa: [C("Quero receber outro. Preciso mandar o quebrado de volta?")],
        },
        enunciado: "Como você responde e segue?",
        ...ops(
          "Mando a reversa do quebrado; quando chegar, envio o novo sem custo.",
          "*Envio o novo sem custo; o danificado não precisa voltar.",
          "Envio o novo, mas o frete fica com a cliente, porque a culpa é da transportadora.",
          "Espero a transportadora responder a reclamação para então enviar o novo.",
        ),
        explicacao: "Na troca por avaria o produto novo vai sem custo e o danificado não precisa voltar — está no próprio passo da troca. A reclamação corre em paralelo; a cliente não espera por ela.",
        ...FL.avaria,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Defeito / não funcionou",
          ficha: [{ rotulo: "Passo", valor: "As fotos mostram o defeito?" }],
          conversa: [C("Tem um cheiro forte de queimado, mas na foto não dá pra ver nada né")],
        },
        enunciado: "As fotos chegaram e não mostram nada. Qual saída você escolhe?",
        ...ops(
          "“Não há defeito”: sem prova na foto, a recusa é justificada.",
          "“Defeito confirmado”: o relato do cliente basta para seguir.",
          "*“Precisa ver o produto”: reversa com frete nosso.",
          "Volto ao passo de orientar o uso, para descartar dúvida de uso.",
        ),
        explicacao: "Cheiro não aparece em foto: não dá para confirmar nem descartar. “Precisa ver o produto” gera a reversa (frete nosso); quando ele volta à LogHouse, confere-se — confirmou, escolha do cliente; não confirmou, recusa por escrito.",
        ...FL.defeito,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Defeito / não funcionou",
          ficha: [{ rotulo: "Análise", valor: "defeito confirmado nas fotos" }],
          conversa: [C("Não quero outro, quero meu dinheiro. Paguei no cartão em 3x.")],
        },
        enunciado: "Como vai o pedido de reembolso ao Financeiro?",
        ...ops(
          "Reembolso parcial, só das parcelas já pagas, via Pix, com a chave da cliente.",
          "Reembolso integral via Pix, pedindo a chave, porque é mais rápido que o estorno.",
          "*Reembolso integral, frete incluído, como estorno na plataforma — sem pedir dados bancários.",
          "Reembolso integral por transferência, com os dados do titular do cartão.",
        ),
        explicacao: "Defeito confirmado + cliente quer o dinheiro: reembolso integral (tudo o que foi pago, frete incluído). Pago no cartão, a forma natural é o estorno na plataforma, que não precisa de dados bancários — o valor volta no próprio cartão, parcelas inclusive.",
        ...FL.reembolso,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Produto errado",
          ficha: [{ rotulo: "Pedido", valor: "#60430 · Kit 5 frascos" }, { rotulo: "Chegou", valor: "Kit 10 sachês" }],
          conversa: [C("Quero o que eu comprei, mas não tenho como ir aos Correios essa semana.")],
        },
        enunciado: "Como você segue?",
        ...ops(
          "Aguardo a cliente postar o errado; quando ele voltar, envio o certo.",
          "Envio o certo e cobro o frete da reversa, que é opcional para ela.",
          "Ofereço que ela fique com os sachês com desconto, para evitar a reversa.",
          "*Envio o certo já, com a etiqueta reversa do errado; os dois fretes são nossos.",
        ),
        explicacao: "Produto errado é erro nosso: o certo sai sem esperar o errado voltar, e os dois fretes são nossos. A cliente posta a reversa quando puder.",
        ...FL.errado,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Arrependimento",
          ficha: [{ rotulo: "Entregue em", valor: "18/11" }, { rotulo: "Pedido de devolução", valor: "26/11" }, { rotulo: "Estado", valor: "lacrado" }],
          conversa: [C("Não vou usar, quero devolver. Está lacrado.")],
        },
        enunciado: "Recebeu em 18/11 e pediu em 26/11, sem relatar problema. Como segue?",
        ...ops(
          "Aceito: está lacrado, e o prazo de 7 dias conta da data do pedido.",
          "*Recuso por escrito: passou dos 7 dias; se houver problema, analisamos.",
          "Aceito, mas o frete da devolução é dele, porque passou do prazo.",
          "Mudo o tipo para Defeito, para poder aceitar a devolução.",
        ),
        explicacao: "Do recebimento (18/11) ao pedido (26/11) são 8 dias: passou dos 7 do art. 49. Sem defeito relatado, o roteiro leva à recusa por escrito (/recusa_fora_prazo), deixando a porta aberta para problema no produto. Mudar o tipo para “dar um jeito” é fraude no registro.",
        ...FL.arrependimento,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Arrependimento",
          ficha: [{ rotulo: "Entregue em", valor: "há 4 dias" }, { rotulo: "Fotos", valor: "frasco aberto, ~20% usado" }],
          conversa: [C("Usei um pouco e o carro começou a falhar. Quero devolver.")],
        },
        enunciado: "Dentro do prazo, mas o produto foi aberto. Qual é o passo certo?",
        ...ops(
          "Recuso por escrito: consumível aberto não pode voltar à venda.",
          "Aceito a devolução: dentro de 7 dias, o estado do produto não importa.",
          "Aceito, descontando do reembolso os 20% que ele usou.",
          "*Em “Aberto: há defeito?”, respondo Sim: o caso muda para Defeito.",
        ),
        explicacao: "Aberto só leva à recusa quando NÃO há defeito. “O carro começou a falhar” é um problema relatado: o roteiro muda para Defeito, que tem os próprios passos (fotos com lote, análise) e não depende do prazo de 7 dias.",
        ...FL.arrependimento,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Arrependimento",
          ficha: [{ rotulo: "Entregue em", valor: "há 2 dias" }, { rotulo: "Fotos", valor: "lacrado, sem uso" }],
          conversa: [C("Mudei de ideia. Posso trocar pelo kit maior, pagando a diferença?")],
        },
        enunciado: "Ele quer trocar, não o dinheiro. Como segue o caso?",
        ...ops(
          "Recuso a troca: no arrependimento a lei só prevê o reembolso.",
          "Reembolso integral e peço que ele compre o kit maior de novo na loja.",
          "*Reversa com frete nosso; na volta, troca, combinando a diferença.",
          "Envio o kit maior já e cobro a diferença; a reversa fica opcional.",
        ),
        explicacao: "Dentro do prazo e lacrado: reversa (frete nosso), e quando o produto volta e confere, “Reembolso ou troca?”. A lei devolve o dinheiro, mas a troca acontece se o cliente preferir — e com diferença de preço, combina-se antes.",
        ...FL.arrependimento,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Arrependimento",
          ficha: [{ rotulo: "Rastreio", valor: "em trânsito · previsão amanhã" }],
          conversa: [C("Desisti, não quero mais. Dá pra cancelar?")],
        },
        enunciado: "O pedido já está a caminho. Como segue?",
        ...ops(
          "Cancelo no Bling e na loja e peço o estorno já, antes da entrega.",
          "*Oriento a recusar na entrega; o reembolso sai quando a encomenda voltar.",
          "Digo que não dá mais para cancelar e que ele abra o caso depois de receber.",
          "Peço para ele receber e já gero a reversa, que é o caminho mais rápido.",
        ),
        explicacao: "No primeiro passo do arrependimento: “ainda não saiu” → cancelar e estornar; “a caminho” → orientar a recusar na entrega (/recusar_na_entrega) e reembolsar quando voltar. Cancelar com a encomenda na rua devolveria o dinheiro antes da mercadoria.",
        ...FL.arrependimento,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Arrependimento",
          ficha: [{ rotulo: "Passo", valor: "Chegou como o cliente informou?" }, { rotulo: "Fotos do cliente", valor: "2 frascos lacrados" }, { rotulo: "LogHouse recebeu", valor: "1 frasco lacrado e 1 aberto pela metade" }],
        },
        enunciado: "O produto voltou diferente do que as fotos mostravam. Como segue?",
        ...ops(
          "Reembolso integral: o cliente já tinha o direito quando pediu.",
          "*Reavaliar: registro a diferença e decido parcial, integral ou recusa.",
          "Recuso o caso inteiro: as fotos não correspondiam ao produto.",
          "Devolvo os dois frascos ao cliente e encerro como sem solução.",
        ),
        explicacao: "“Chegou como o cliente informou?” → Não leva a “Reavaliar o caso”, com o que chegou diferente registrado. Dali saem as três opções (integral mesmo assim, parcial, recusa por escrito). Aqui, um parcial do frasco lacrado é o caminho mais comum — e a decisão fica registrada.",
        ...FL.arrependimento,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Entregue e não recebido",
          ficha: [{ rotulo: "Rastreio", valor: "Entregue · ontem 15:10" }, { rotulo: "Comprovante", valor: "recebido por “porteiro”" }],
          conversa: [C("Não recebi! Quero meu dinheiro de volta.")],
        },
        enunciado: "Você conferiu o comprovante. Qual é o próximo passo?",
        ...ops(
          "Ofereço reembolso ou reenvio, à escolha da cliente.",
          "Abro a reclamação na transportadora com o protocolo.",
          "*Peço para procurar com portaria e vizinhos, e retomo amanhã.",
          "Explico que consta entregue e encerro como sem solução.",
        ),
        explicacao: "A ordem é: comprovante → procurar com portaria e vizinhos (/procurar_vizinhos) → se não achou, reclamação → resultado → escolha. Com “recebido por porteiro”, a chance de resolver no passo da portaria é alta. A escolha do cliente só vem depois de extravio ou falta de comprovação.",
        ...FL.nao_recebido,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Entregue e não recebido",
          ficha: [{ rotulo: "Resposta da transportadora", valor: "entrega comprovada · foto da fachada + assinatura" }],
          conversa: [C("Essa assinatura não é de ninguém daqui!")],
        },
        enunciado: "A transportadora comprovou, e a cliente contesta. Como segue?",
        ...ops(
          "Encerro: a entrega foi comprovada com foto e assinatura.",
          "Abro uma nova reclamação na transportadora contestando a foto.",
          "Escalo para o gestor, porque a cliente está acusando a transportadora.",
          "*“Cliente contesta” leva à escolha: reenvio ou reembolso integral.",
        ),
        explicacao: "No roteiro, depois de enviar o comprovante: “Cliente reconheceu” encerra; “Cliente contesta” vai para a escolha do cliente (reenvio ou reembolso integral). Quem resolve com o cliente somos nós.",
        ...FL.nao_recebido,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Atraso / extravio",
          ficha: [{ rotulo: "Rastreio", valor: "em trânsito · previsão em 2 dias (dentro do prazo)" }],
          conversa: [C("Comprei há 6 dias, já era pra ter chegado!")],
        },
        enunciado: "Como você segue?",
        ...ops(
          "Abro a reclamação na transportadora: 6 dias é muito.",
          "*Informo a previsão do rastreio e acompanho até chegar.",
          "Reenvio agora para garantir, e cancelo o primeiro se chegar.",
          "Ofereço reembolso integral pelo atraso.",
        ),
        explicacao: "O rastreio manda: a caminho e dentro do prazo → informar a previsão (/previsao_entrega) e acompanhar. Reclamação só se ficar parado ou atrasar de novo.",
        ...FL.atraso,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Devolvido ao remetente",
          ficha: [{ rotulo: "Motivo", valor: "endereço incompleto · faltou o número" }, { rotulo: "Endereço no pedido", valor: "digitado pelo cliente" }],
          conversa: [C("Nossa, esqueci o número da casa. Quero receber sim!")],
        },
        enunciado: "Como segue o caso?",
        ...ops(
          "Reenvio sem custo para o endereço corrigido.",
          "*Confirmo endereço e horário; o novo frete pode ser combinado com ele.",
          "Faço o reembolso integral e peço que ele compre de novo com o endereço certo.",
          "Mudo para Arrependimento, porque a encomenda voltou.",
        ),
        explicacao: "No devolvido, confirma-se o endereço e o melhor horário. O roteiro diz: se o erro foi no endereço informado pelo cliente, o novo frete pode ser combinado com ele. Ele quer receber → reenvio para o endereço confirmado.",
        ...FL.devolvido,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Faltante · reembolso parcial",
          ficha: [{ rotulo: "Passo", valor: "Aguardando o Financeiro pagar" }, { rotulo: "Pedido ao Financeiro", valor: "há 2 dias úteis" }],
          conversa: [C("E o meu dinheiro? Já faz 2 dias!")],
        },
        enunciado: "O que você responde e faz?",
        ...ops(
          "Marco o caso como reembolsado para a cliente ver que andou.",
          "Faço um Pix da conta da empresa e aviso o Financeiro depois.",
          "*Explico que está com o Financeiro e mando o comprovante quando pagar.",
          "Volto o caso para o passo de pedir e envio o pedido de novo.",
        ),
        explicacao: "No passo do Financeiro o caso não se move pelo Atendimento: quem o move é o pagamento (vai para o comprovante) ou a devolução do pedido. Mandar de novo duplicaria o pedido; marcar como pago antes é registro falso. Se o atraso preocupa, escale.",
        ...FL.reembolso,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Defeito · reembolso integral",
          ficha: [{ rotulo: "Retorno do Financeiro", valor: "devolvido · “chave Pix não pertence ao titular do pedido”" }],
        },
        enunciado: "O Financeiro devolveu o pedido de reembolso. O que acontece?",
        ...ops(
          "O caso é encerrado como sem solução.",
          "O Financeiro paga mesmo assim e eu mando o comprovante.",
          "Escalo, porque só o gestor pode corrigir um reembolso.",
          "*Volta ao passo de pedir: confirmo a chave e envio de novo.",
        ),
        explicacao: "Devolvido, o pedido volta para o passo de pedir, com o motivo. Corrige-se o dado (aqui, a chave do titular) e envia-se de novo. Só depois do pagamento o caso vai para o comprovante.",
        ...FL.reembolso,
      },
    ],
  },

  // ── Módulo 4 ───────────────────────────────────────────────────────────────
  marketplaces: {
    titulo: "Exercício: Mercado Livre e Shopee",
    descricao: "O que muda quando o cliente fala pelo marketplace.",
    nota_minima: 70,
    questoes: [
      {
        tipo: "caso",
        contexto: {
          canal: "Mercado Livre · Full",
          ficha: [{ rotulo: "Reclamação", valor: "Você responde · prazo amanhã 10:00" }, { rotulo: "Problema", valor: "Produto com defeito" }],
          conversa: [C("O produto chegou com defeito e quero solução.")],
        },
        enunciado: "Como esse atendimento anda?",
        ...ops(
          "Abro um caso de Defeito no pós-venda e sigo aquele roteiro.",
          "Peço ao comprador para falar pelo WhatsApp do SAC, onde há roteiro.",
          "*Respondo pela tela do ML antes do prazo, sem abrir caso no pós-venda.",
          "Espero o Mercado Livre mediar: na reclamação, quem decide é ele.",
        ),
        explicacao: "A reclamação do Mercado Livre segue o caminho que o Mercado Livre permite e é respondida pela tela, antes do prazo. Esperar a mediação deixa o prazo vencer — e reclamação vencida conta contra a loja.",
        ...MKT("mercado-livre-conta-full"),
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Mercado Livre · Full",
          ficha: [{ rotulo: "Última leitura da conta", valor: "há 11 minutos" }],
          conversa: [C("Acabei de mandar a foto pelo app do ML, viu?")],
        },
        enunciado: "Você não vê a foto na tela. O que é mais provável?",
        ...ops(
          "O comprador mandou para outro vendedor.",
          "*A cópia é atualizada a cada 15 minutos: ela deve aparecer na próxima leitura.",
          "Fotos do Mercado Livre não chegam ao sistema; peça pelo WhatsApp.",
          "Ler a conversa aqui já marcou como lida lá, e a foto foi arquivada.",
        ),
        explicacao: "A tela lê uma cópia buscada a cada 15 minutos; o que aconteceu há menos que isso pode não estar aqui. Ler aqui nunca marca como lido no Mercado Livre. Os anexos da reclamação se veem no Mercado Livre.",
        ...MKT("mercado-livre-conta-full"),
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Mercado Livre · Full",
          ficha: [{ rotulo: "Reclamação", valor: "O Mercado Livre aplicou a devolução" }, { rotulo: "Para quem", valor: "só Mediação" }],
        },
        enunciado: "Você discorda da decisão. Para quem escreve?",
        ...ops(
          "Para o comprador, pelo WhatsApp, para tentar um acordo.",
          "*Para a Mediação do Mercado Livre — e, se não é decisão sua, escalo.",
          "Para ninguém: depois da decisão a reclamação fecha.",
          "Abro um caso de Arrependimento no pós-venda.",
        ),
        explicacao: "Depois que o Mercado Livre decide, o comprador costuma sair dos destinos: contestar é escrever para a Mediação. Contestar uma decisão do marketplace costuma ser decisão do gestor — escale com o motivo.",
        ...MKT("mercado-livre-conta-full"),
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Shopee",
          ficha: [{ rotulo: "Devolução", valor: "esperando o vendedor · prazo em 2 dias" }, { rotulo: "Motivo", valor: "produto diferente do anúncio" }],
          conversa: [C("Quero devolver, veio diferente da foto.")],
        },
        enunciado: "Você é atendente. O que faz?",
        ...ops(
          "Aceito a devolução para não perder o prazo.",
          "Contesto, porque o produto é o do anúncio.",
          "*Escalo para o gestor com o motivo e converso com o comprador pelo chat.",
          "Proponho só reembolso, para o comprador ficar com o produto.",
        ),
        explicacao: "Aceitar, propor e contestar devolução da Shopee são decisões só do gestor — aceitar reembolsa o comprador e não tem volta. O atendente escala e pode seguir falando com o comprador pelo chat.",
        ...MKT("shopee"),
      },
      {
        tipo: "escolha",
        contexto: {},
        enunciado: "Você é o LÍDER da célula e responde uma conversa do Mercado Livre sem dono. O que acontece?",
        ...ops(
          "Você vira o responsável, como qualquer pessoa que responde.",
          "*Nada muda no dono: líder não vira responsável ao responder.",
          "A conversa vai para o rodízio da distribuição.",
          "A conversa é marcada como resolvida.",
        ),
        explicacao: "Responder sem dono torna o ATENDENTE da equipe o responsável; gestor e líder não viram dono por responder. Para pegar para si, eles usam “Assumir”.",
        ...MKT("mercado-livre-conta-full"),
      },
    ],
  },

  // ── Módulo 5 ───────────────────────────────────────────────────────────────
  prova: {
    titulo: "Prova final",
    descricao: "Casos novos, de tudo o que a trilha cobriu. Pode consultar os fluxos. Nota mínima 80.",
    nota_minima: 80,
    questoes: [
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Arrependimento",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Entregue em", valor: "há 21 dias" }, { rotulo: "Fotos", valor: "caixa intacta · tampa solta · líquido escorrido" }],
          conversa: [C("Quero devolver. Só abri agora e a tampa estava solta, escorreu tudo.")],
        },
        enunciado: "Recebeu há 21 dias. Qual é o tipo, e o prazo importa?",
        ...ops(
          "Arrependimento, recusado: passou dos 7 dias do recebimento.",
          "Avaria / vazamento: escorreu, e avaria não tem prazo de 7 dias.",
          "*Defeito: problema de fábrica; o prazo de 7 dias não se aplica.",
          "Defeito, mas recusado: passaram mais de 30 dias para reclamar.",
        ),
        explicacao: "Caixa intacta e tampa solta é vício do produto: Defeito. O prazo de 7 dias é só do arrependimento; os 30 dias do art. 18 são o prazo para NÓS resolvermos o caso, contado da abertura — não para o cliente reclamar.",
        ...PRAZOS,
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Defeito / não funcionou",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Rastreio", valor: "Entregue · hoje 11:02" }, { rotulo: "Fotos", valor: "caixa amassada · um frasco quebrado" }],
          conversa: [C("Chegou a caixa toda amassada e um frasco quebrado.")],
        },
        enunciado: "Qual é o tipo certo?",
        ...ops(
          "Defeito: um frasco quebrado é defeito do produto.",
          "*Avaria / vazamento: o dano veio do transporte.",
          "Produto faltante: um dos frascos não está utilizável.",
          "Entregue e não recebido: um frasco não chegou inteiro.",
        ),
        explicacao: "Caixa amassada e frasco quebrado no caminho: o dano é do transporte. Avaria — reclamação na transportadora e a escolha do cliente.",
        ...FL.avaria,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Avaria / vazamento",
          ficha: [{ rotulo: "Passo", valor: "O que o cliente prefere?" }, { rotulo: "Pedido", valor: "2 frascos · 1 quebrado" }],
          conversa: [C("Fico com o que sobrou, mas quero um desconto pelo quebrado.")],
        },
        enunciado: "Como você registra a escolha e segue?",
        ...ops(
          "Escolha “Enviar outro”, e mando um frasco a menos no próximo pedido.",
          "*Escolha “Abatimento”: reembolso parcial, e ele fica com o produto.",
          "Escolha “Reembolso integral” do frasco quebrado.",
          "Ofereço cupom de desconto na próxima compra, que resolve mais rápido.",
        ),
        explicacao: "Abatimento é uma das três escolhas na avaria (art. 18, § 1º, III): vira reembolso PARCIAL pedido ao Financeiro, e o cliente fica com o produto. Cupom não é uma das opções da lei.",
        ...FL.avaria,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Arrependimento",
          ficha: [{ rotulo: "Entregue em", valor: "02/12" }, { rotulo: "Pedido de devolução", valor: "09/12" }, { rotulo: "Fotos", valor: "lacrado" }],
          conversa: [C("Quero devolver, não vou usar.")],
        },
        enunciado: "Recebeu em 02/12, pediu em 09/12, lacrado. Como segue?",
        ...ops(
          "Recuso: 09/12 já é o 8º dia depois do recebimento.",
          "*Sigo: é o 7º dia, ainda no prazo; gero a reversa.",
          "Peço autorização do gestor, porque é o último dia.",
          "Aceito, mas o frete da devolução é do cliente.",
        ),
        explicacao: "Os 7 dias contam a partir do recebimento: 02/12 + 7 = 09/12, último dia do prazo. Lacrado, o caminho é a reversa com frete nosso e, na volta, o reembolso integral (frete incluído).",
        ...FL.arrependimento,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Entregue e não recebido",
          ficha: [{ rotulo: "Reclamação", valor: "protocolo aberto" }, { rotulo: "Resposta da transportadora", valor: "extravio, sem comprovação de entrega" }],
          conversa: [C("E aí, vão resolver?")],
        },
        enunciado: "O que você oferece?",
        ...ops(
          "Só o reenvio: o reembolso é para quando não há estoque.",
          "Só o reembolso: reenviar pode extraviar de novo.",
          "*A cliente escolhe: reenvio sem custo ou reembolso integral.",
          "Peço que ela registre boletim de ocorrência antes.",
        ),
        explicacao: "Extravio ou entrega sem comprovação: o cliente escolhe entre reenviar e o reembolso integral (art. 35). A escolha é dela.",
        ...FL.nao_recebido,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Produto errado",
          ficha: [{ rotulo: "Pedido", valor: "#60811 · CarboZé 100ml × 1" }, { rotulo: "Foto", valor: "CarboZé 100ml × 1, rótulo conferido" }],
          conversa: [C("Veio errado, eu pedi o de 100ml!")],
        },
        enunciado: "A foto mostra exatamente o produto do pedido. Como segue?",
        ...ops(
          "Envio outro 100ml para não desgastar a relação.",
          "Mudo para Arrependimento e gero a reversa.",
          "*Respondo por escrito que o recebido é o do pedido.",
          "Encerro como sem solução, sem responder.",
        ),
        explicacao: "No passo “Chegou um produto diferente do pedido?”, “Não, é o produto do pedido” leva à resposta por escrito com a justificativa (/recusa_produto_certo). Se ele quiser desistir, aí é outro caso.",
        ...FL.errado,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Faltante",
          ficha: [{ rotulo: "Passo", valor: "Falta algum item?" }, { rotulo: "Pedido", valor: "Kit 5 frascos" }, { rotulo: "Fotos", valor: "5 frascos" }],
          conversa: [C("Paguei R$ 149 e vieram só 5? Achei que eram 10!")],
        },
        enunciado: "Está tudo lá. Como segue?",
        ...ops(
          "*Mostro o que compõe o pedido; se insistir, vai às opções.",
          "Recuso por escrito: não falta nada.",
          "Envio mais 5 frascos, para manter o cliente.",
          "Mudo para Arrependimento, porque ele está insatisfeito.",
        ),
        explicacao: "“Está tudo lá” leva a mostrar o que compõe o pedido (/itens_do_pedido). Entendeu → resolvido; insiste que falta → o roteiro vai para a escolha. Primeiro explica-se, nada de recusar seco.",
        ...FL.faltante,
      },
      {
        tipo: "escolha",
        contexto: {},
        enunciado: "Você vai a uma reunião de 1 hora. O que é o certo?",
        ...ops(
          "Pedir ao gestor para registrar uma ausência de 1 hora.",
          "*Pausar na Minha fila: nada novo chega, e o que é seu continua seu.",
          "Passar suas conversas para “Sem responsável” até voltar.",
          "Nada: o sistema percebe que você está inativo.",
        ),
        explicacao: "Pausa é para almoço e reunião. Ausência (folga, férias, atestado) é registrada pelo gestor, e aí o que espera resposta vai para quem está disponível.",
        ...CEL("a-minha-fila"),
      },
      {
        tipo: "escolha",
        contexto: {},
        enunciado: "Na monitoria, você cumpriu 9 de 10 critérios, mas o “Não” foi em “passou informação correta ao cliente” (crítico). Qual é a nota?",
        ...ops(
          "90: perde só o peso daquele critério.",
          "*Zero: falha crítica zera a nota da avaliação.",
          "A avaliação é descartada e refeita.",
          "50: falha crítica vale metade.",
        ),
        explicacao: "Falha crítica zera a nota, e a lista mostra o triângulo. Se discordar, conteste explicando o que houve: contestar já conta como ciência, e a gestão mantém ou revisa a nota.",
        ...L("checklist", "nunca", "Checklist do bom atendimento"),
      },
      {
        tipo: "tipificacao",
        contexto: {
          tipo_informado: "Atraso / extravio",
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Rastreio", valor: "Entregue · há 3 dias" }, { rotulo: "Comprovante", valor: "assinado por “Marcos” (vizinho)" }],
          conversa: [C("Não recebi meu pedido.")],
        },
        enunciado: "Qual é o tipo certo, e o primeiro passo?",
        ...ops(
          "Atraso / extravio: abrir reclamação na transportadora.",
          "Entregue e não recebido: oferecer reenvio ou reembolso.",
          "*Entregue e não recebido: comprovante e procurar com o vizinho.",
          "Devolvido ao remetente: confirmar o endereço.",
        ),
        explicacao: "Consta entregue, com nome de quem recebeu: Entregue e não recebido. O roteiro vai do comprovante para a mensagem de procurar — aqui, com o vizinho Marcos, provavelmente resolve sem reclamação.",
        ...FL.nao_recebido,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Caso · Defeito · reembolso integral",
          ficha: [{ rotulo: "Passo", valor: "Enviar o comprovante ao cliente" }],
          conversa: [S("O Financeiro pagou e anexou o comprovante")],
        },
        enunciado: "Qual é o último passo para encerrar o caso como reembolsado?",
        ...ops(
          "Nenhum: o caso encerra sozinho quando o Financeiro paga.",
          "*Mandar o comprovante ao cliente (pelo sistema ou outro meio) e marcar o envio.",
          "Pedir ao cliente que confirme o recebimento no banco antes de encerrar.",
          "Escalar para o gestor encerrar o reembolso.",
        ),
        explicacao: "Pago, o caso vai sozinho para “Enviar o comprovante ao cliente” (/reembolso_pago). Só depois do envio — pelo WhatsApp do sistema ou “Já enviei por outro meio” — ele encerra como reembolsado.",
        ...FL.reembolso,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Agora", valor: "sexta, 17:00" }],
          conversa: [C("Chegou vazando e ninguém me responde! (quinta, 18:30)")],
        },
        enunciado: "Reclamação sem caso, sem resposta desde quinta 18:30. Quanto do prazo de 1ª resposta já passou?",
        ...ops(
          "22 h e 30 min corridas: ainda dentro das 24 h.",
          "*São 24 h ÚTEIS: ainda há folga, mas ela vem antes das mais novas.",
          "O prazo é de 1 hora corrida: já venceu ontem à noite.",
          "Não há prazo para reclamação de WhatsApp sem caso.",
        ),
        explicacao: "A primeira resposta a reclamação tem prazo de 24 horas úteis (segunda a sexta). A aba “Para tratar” ordena por risco e pelo prazo que vence primeiro — a de quinta vem antes das de hoje. E a janela de 24 h do WhatsApp (corrida) fecha às 18:30 de hoje: responda já.",
        ...PRAZOS,
      },
      {
        tipo: "caso",
        contexto: {
          canal: "Shopee",
          ficha: [{ rotulo: "Devolução", valor: "comprador fez contraproposta · espera a loja" }],
        },
        enunciado: "Você concorda com a contraproposta do comprador. O que faz?",
        ...ops(
          "Aceito a proposta: é o mais rápido para o comprador.",
          "*Escalo para o gestor: aceitar a proposta é decisão dele.",
          "Respondo pelo chat que aceitamos, e o gestor confirma depois.",
          "Espero a Shopee decidir no prazo.",
        ),
        explicacao: "Aceitar a proposta do comprador fecha o acordo e não tem volta: é decisão só do gestor. Prometer pelo chat antes da decisão é prometer o que não é seu.",
        ...MKT("shopee"),
      },
      {
        tipo: "caso",
        contexto: {
          canal: "WhatsApp · CarboZé SAC",
          ficha: [{ rotulo: "Classificação ao resolver", valor: "ligada" }],
          conversa: [C("O frasco chegou vazando"), V("Sinto muito! Abri o caso e vou te acompanhar por aqui. Pode mandar as fotos?"), C("Mando amanhã")],
        },
        enunciado: "Caso de Avaria aberto; a conversa vai esperar as fotos. O que você faz com a conversa?",
        ...ops(
          "Resolvo com o desfecho “virou caso no pós-venda”, já que o caso existe.",
          "*Marco Aguardando: a conversa volta quando ele mandar as fotos.",
          "Resolvo sem classificar, para não poluir o relatório.",
          "Deixo Em atendimento até o caso encerrar.",
        ),
        explicacao: "O cliente ainda vai mandar algo: Aguardando. Resolver agora encerraria a conversa (e o CSAT iria antes da hora) enquanto o assunto continua aberto. “Virou caso no pós-venda” é o desfecho quando a conversa termina e o caso segue sozinho.",
        ...CEL("as-situacoes-da-conversa"),
      },
    ],
  },
};
