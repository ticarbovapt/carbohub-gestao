import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Conversas (/conversas) — a caixa do WhatsApp oficial.
//
// ⚠️ O `n` de cada item é o número do marcador no print (`chave`) — medido pelo
// harness em docs-prints/shots_conversas.mjs. Mudou a tela, refaça o print e
// confira os números.
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_CONVERSAS: Secao[] = [
  // ── A caixa: números, lista, busca e filtros ────────────────────────────────
  {
    id: "conversas",
    titulo: "Conversas",
    rota: "/conversas",
    resumo:
      "As mensagens que os clientes mandam para os números oficiais de WhatsApp da CarboZé — e as respostas do time. Esta tela é o único lugar onde essas conversas existem: elas não aparecem no WhatsApp do celular nem em outro painel. Cada número tem a sua caixa, e a regra que manda em tudo é a janela de 24 horas.",
    regras: {
      colaborador: [
        "Todo o time de atendimento vê as mesmas caixas e as mesmas conversas.",
        "Qualquer pessoa pode responder, assumir uma conversa, passá-la para alguém, marcar etiquetas e escrever recados internos.",
        "A janela de 24 h: só dá para escrever livremente ao cliente até 24 horas depois da ÚLTIMA mensagem dele. Passou disso, o WhatsApp recusa — e o campo de resposta some.",
        "A mensagem que nós mandamos não abre a janela. Só o cliente abre, quando escreve.",
        "A tela se atualiza sozinha: mensagem nova aparece sem precisar apertar F5, e o relógio da janela anda sozinho.",
        "A conversa aberta e a caixa escolhida ficam no endereço da página — dá para mandar o link para um colega abrir a mesma conversa.",
      ],
      gestor: [
        "A tela é a mesma para o gestor: não há botão nem conversa a mais.",
        "Respostas rápidas: na tela, só quem criou vê a lixeira para apagar; o gestor consegue apagar qualquer uma (por exemplo, a de quem saiu da empresa).",
      ],
    },
    blocos: [
      {
        titulo: "A tela",
        texto:
          "São três colunas: à esquerda a lista de conversas, no meio a conversa aberta e à direita o painel do contato. Em telas menores o painel do contato sai e o que ele mostra fica no topo da conversa; no celular aparece a lista OU a conversa, como num aplicativo de mensagens.",
        print: { chave: "conversas", legenda: "A caixa do número CarboZé, com a conversa da Luana aberta." },
        itens: [
          { n: 1, titulo: "Qual número (caixa)", texto: "Os números ficam na barra lateral, embaixo de Conversas, cada um com a bolinha laranja de quantas conversas estão NÃO LIDAS — dá para ver de qualquer tela do app. A meta é a bolinha zerada. Cada número oficial tem a sua caixa: CarboZé (todas as mensagens automáticas — avisos do pedido, oferta de recompra e lembrete de carrinho — e as respostas a elas), CarboZé SAC (dúvidas, ajuda e pós-venda) e CarboVAPT (o outro produto). A mesma pessoa em dois números são duas conversas diferentes, cada uma com a sua janela de 24 h. Trocar de caixa fecha a conversa que estava aberta." },
          { n: 2, titulo: "Esperando resposta", texto: "Quantas conversas desta caixa precisam de resposta. A primeira conta é das que ainda estão dentro da janela (dá para responder); a segunda, quando aparece, é das que já estão com a janela fechada. Conta a caixa inteira, sem olhar busca ou filtro." },
          { n: 3, titulo: "Quem recebe aviso", texto: "Quantas pessoas são avisadas (sininho e notificação) quando um cliente escreve. Em laranja, “Ninguém recebe aviso”, quer dizer que ninguém está sendo avisado. Clique para escolher quem recebe — veja “Quem recebe o aviso”, abaixo." },
          { n: 4, titulo: "Voltar", texto: "Volta para a tela de onde você veio (por padrão, Mensagens ao cliente)." },
          { n: 5, titulo: "A lista", texto: "As conversas dos últimos 30 dias desta caixa, da mensagem mais recente para a mais antiga. Clique numa para abri-la." },
          { n: 6, titulo: "A conversa", texto: "A conversa aberta: mensagens do cliente, respostas do time, avisos automáticos e recados internos, em ordem. Veja a seção “A conversa aberta”." },
          { n: 7, titulo: "O painel do contato", texto: "Quem é o cliente, a situação do atendimento, o responsável, as etiquetas, o pedido e os links de checkout." },
        ],
      },
      {
        titulo: "A lista de conversas",
        texto:
          "A lista abre em “Todas”; as outras abas são filtros. Os números das abas são da caixa inteira — a busca e os filtros não mexem neles. A lista traz as conversas dos últimos 30 dias; no fim da aba Todas, “Carregar conversas de antes dos últimos 30 dias” traz o histórico mais antigo, de 300 em 300. A busca já procura em todas as datas.",
        print: { chave: "conversas-lista", legenda: "A lista na aba Todas." },
        itens: [
          { n: 1, titulo: "Buscar", texto: "Procura pelo nome do cliente (o do pedido ou o que ele usa no WhatsApp) ou pelo telefone, digitado de qualquer jeito — com ou sem o 9 e o 55. Procura em todas as datas deste número, não só nos últimos 30 dias. Sem acento e sem diferença de maiúscula. Com duas letras ou mais, a busca procura em todas as abas: elas ficam apagadas, e clicar numa aba apaga a busca. Abaixo do campo aparece quantas conversas casaram; se nada casou aqui e o contato existe em outro número, a tela mostra em qual, com o atalho para abrir." },
          { n: 2, titulo: "Abertas", texto: "Conversas em que o cliente escreveu por último e ninguém respondeu (o status Aberto). As que estão em Aguardando ou Em atendimento ficam de fora. Fica laranja quando tem alguém dentro." },
          { n: 3, titulo: "Minhas", texto: "Conversas em que você é o responsável." },
          { n: 4, titulo: "Sem responsável", texto: "Conversas que ninguém assumiu (as resolvidas ficam de fora)." },
          { n: 5, titulo: "Janela aberta", texto: "Conversas em que ainda dá para responder livremente — o cliente escreveu há menos de 24 h." },
          { n: 6, titulo: "Todas", texto: "Tudo, inclusive as resolvidas e as que só receberam aviso automático." },
          { n: 7, titulo: "Filtros", texto: "Abre filtros por responsável, etiqueta, etapa do aviso e situação, e a ordem da lista. O número no botão diz quantos filtros estão ligados; o X ao lado limpa todos." },
          { n: 8, titulo: "Uma lista só", texto: "As conversas ficam numa lista só, pela última mensagem: quem escreveu agora sobe para o topo. Para ver das mais antigas, ou quem espera resposta há mais tempo, troque em Filtros → Ordem. Marcar Aguardando ou Resolvida só troca a situação na linha; a conversa não sai do lugar. Para ver só uma situação, use as abas ou o filtro Status. Com muitas conversas, a lista mostra 100 e um botão “Mostrar mais”." },
          { n: 9, titulo: "Tempo de janela", texto: "Quanto falta para a janela de 24 h fechar. Em cinza com folga; fica laranja com menos de 6 horas." },
          { n: 10, titulo: "Janela fechando", texto: "Em vermelho, falta menos de 1 hora: é a conversa para responder primeiro." },
          { n: 11, titulo: "Cadeado", texto: "A janela está fechada (ou o cliente nunca escreveu): não dá mais para responder por aqui até ele escrever de novo. Ao lado fica o dia e a hora da última mensagem." },
          { n: 12, titulo: "Parece só um agradecimento", texto: "A estrelinha verde avisa que a última mensagem do cliente parece só um “ok, obrigado” — provavelmente não precisa de resposta. É uma sugestão: quem decide é você, ao abrir." },
          { n: 13, titulo: "Situação", texto: "À direita do nome. Aberto (cliente esperando), Em atendimento (o time respondeu por último), Aguardando (alguém marcou que espera o cliente) ou Resolvido. As duas primeiras o sistema calcula sozinho; as duas últimas são marcadas por uma pessoa." },
          { n: 14, titulo: "Etiquetas", texto: "Até três etiquetas, na última linha (ela tem sempre a mesma altura, com ou sem etiqueta). Passou de três, aparece “+N”: passe o mouse para ver as outras." },
          { n: 15, titulo: "Sem dono", texto: "Ninguém assumiu a conversa ainda." },
          { n: 16, titulo: "Responsável", texto: "O primeiro nome de quem está com a conversa." },
          { n: 17, titulo: "Mensagens não lidas", texto: "Quantas mensagens do cliente chegaram depois da nossa última resposta e ninguém do time leu ainda (o nome também fica em negrito). Lida, a bolinha some — e a conversa continua na fila até alguém responder, marcar Aguardando ou Resolver. Uma bolinha verde sem número quer dizer que alguém marcou como não lida. Em laranja, a conversa está esperando resposta. Em violeta, ela está marcada Aguardando e o cliente mandou algo — continua Aguardando até alguém Retomar ou Resolver." },
          { n: 18, titulo: "Não lidas", texto: "Só as conversas em negrito: mensagem do cliente que ninguém do time abriu ainda, ou que alguém marcou como não lida." },
        ],
      },
      {
        titulo: "O resumo (sem conversa aberta)",
        texto:
          "Sem nenhuma conversa aberta, o lugar dela mostra o resumo do número: o que está acontecendo agora e os números do período, de todo o time. Para voltar a ele, use a seta no topo da conversa ou “Marcar como não lida”.",
        print: { chave: "conversas-resumo", legenda: "O resumo do número, com o período em Hoje." },
        itens: [
          { n: 1, titulo: "Agora", texto: "Quantas conversas estão esperando resposta (e há quanto tempo espera a mais antiga), em atendimento, aguardando o cliente, sem dono e com você. Clique num quadro para filtrar a lista ao lado." },
          { n: 2, titulo: "Período", texto: "Hoje, Ontem, Esta semana (de domingo até hoje) ou Este mês. Vale para os números abaixo." },
          { n: 3, titulo: "No período", texto: "Quantas vezes clientes pediram resposta, quantas foram respondidas, o tempo de resposta (mediana, contando só o horário de atendimento), quantas conversas foram resolvidas e quantas ficaram sem resposta. As mesmas contas do Painel do atendimento, só deste número." },
          { n: 4, titulo: "Por atendente", texto: "Respondidas, mensagens enviadas (o que a própria pessoa escreveu no número: texto, foto, áudio e documento — avisos automáticos não contam), resolvidas e tempo de resposta de cada pessoa no período. Aqui a resposta conta no dia em que foi dada (a mensagem da noite respondida de manhã é trabalho da manhã); nos cartões de cima ela conta no dia em que o cliente escreveu, por isso a soma pode diferir. A sua linha aparece em verde, mesmo sem nenhuma resposta ainda." },
        ],
      },
      {
        titulo: "Filtros",
        texto:
          "Os filtros só aparecem com opções que existem nas conversas carregadas — etiqueta que ninguém usou não aparece para ser escolhida.",
        print: { chave: "conversas-filtros", legenda: "O painel de filtros aberto." },
        itens: [
          { n: 1, titulo: "Responsável", texto: "Só as conversas de uma pessoa específica." },
          { n: 2, titulo: "Etiqueta", texto: "Só as conversas com uma etiqueta." },
          { n: 3, titulo: "Etapa do aviso", texto: "Pelo assunto do último aviso automático: Compra identificada, Nota fiscal emitida, Aguardando coleta, A caminho, Saiu para entrega, Entregue, Hora de repor ou um dos lembretes de carrinho." },
          { n: 4, titulo: "Status", texto: "Pela situação: Aberto, Em atendimento, Aguardando ou Resolvido." },
          { n: 5, titulo: "Ordem", texto: "Mais recentes primeiro (o padrão), mais antigas primeiro, esperando há mais tempo (quem perguntou primeiro e ainda não teve resposta vem no topo) ou janela fechando primeiro (quem espera resposta ou está não lida, inclusive em Aguardando, pela janela de 24 h que fecha antes; depois quem espera com a janela já fechada)." },
        ],
      },
      {
        titulo: "Conversas paradas",
        texto:
          "Ao abrir um número que tem conversa parada, aparece um aviso pedindo para tratar. Ele aparece no máximo uma vez por hora para cada pessoa em cada número — trocar de aba ou de conversa não o traz de volta antes disso. A ideia é manter a caixa limpa, sem conversa esquecida de semanas atrás. O que cada pessoa fez com o aviso, e quando, fica registrado.",
        print: { chave: "conversas-paradas", legenda: "O aviso ao abrir a caixa do CarboZé." },
        itens: [
          { n: 1, titulo: "Sem resposta há mais de 24 h", texto: "O cliente escreveu e ninguém respondeu há mais de um dia. Clique no número para abrir a lista já filtrada, da mais antiga para a mais nova." },
          { n: 2, titulo: "Respondidas e abertas há mais de 2 dias", texto: "O time respondeu, o cliente não voltou e a conversa ficou como “Em atendimento”. Se o assunto acabou, marque como resolvida." },
          { n: 3, titulo: "Esperando há mais tempo", texto: "As três conversas sem resposta mais antigas, com há quanto tempo esperam. O tempo conta da primeira mensagem do cliente que ficou sem resposta; \"ok\", \"obrigado\" e 👍 não contam. Clique numa para abri-la direto." },
          { n: 4, titulo: "Para manter a caixa limpa", texto: "Acabou o atendimento: Resolvida (se o cliente escrever de novo, ela volta sozinha). Esperando o cliente mandar algo: Aguardando (fica assim até você Retomar ou Resolver). E comece pela mais antiga." },
          { n: 5, titulo: "Agora não", texto: "Fecha o aviso; ele volta daqui a 1 hora se ainda houver conversa parada. Fechar pelo X conta igual." },
          { n: 6, titulo: "Ver as sem resposta", texto: "Abre a lista das sem resposta, da mais antiga para a mais nova." },
        ],
      },
      {
        titulo: "Oferta de recompra e lembrete de carrinho",
        texto:
          "Desde 26/11/2026 tudo que o sistema manda sozinho sai pelo número CarboZé — os avisos do pedido, a oferta de recompra (“Hora de repor”) e o lembrete de carrinho abandonado —, e a resposta do cliente cai na caixa do CarboZé. As caixas CarboZé SAC e CarboVAPT são de atendimento: nelas não sai nada automático (conversas antigas da recompra e do carrinho continuam lá). A conversa aparece na lista assim que a mensagem é enviada — com o nome do cliente —, mas o campo de resposta só aparece quando o cliente responde: a oferta não abre a janela. A oferta não leva link; quem manda o link é você, pelo painel “Links de checkout”.",
        print: { chave: "conversas-ofertas", legenda: "A caixa do CarboZé, com uma cliente que pediu para não receber ofertas." },
        itens: [
          { n: 1, titulo: "As outras caixas", texto: "CarboZé SAC e CarboVAPT, na barra lateral: clique para abrir a caixa de cada número. Cada caixa tem a sua lista, as suas janelas, situações e etiquetas." },
          { n: 2, titulo: "Conversa da recompra", texto: "A cliente respondeu à oferta. Responda dentro das 24 h." },
          { n: 3, titulo: "Aviso automático da oferta", texto: "A mensagem “Hora de repor” que o sistema mandou, com o nome da etapa." },
          { n: 4, titulo: "Não recebe ofertas", texto: "Esta pessoa pediu para parar: não recebe mais oferta de recompra nem lembrete de carrinho, em nenhum dos números. A data é de quando foi marcado." },
          { n: 5, titulo: "Voltar a enviar", texto: "Desfaz a marca — use só se o próprio cliente pedir." },
        ],
      },
      {
        titulo: "Quem recebe o aviso",
        texto:
          "Escolhe quem é avisado (toast e sininho, em qualquer app do Carbo) quando um cliente escreve. Ninguém é avisado até ser marcado aqui.",
        print: { chave: "quem-recebe", legenda: "A lista de quem recebe o aviso de mensagem nova." },
        itens: [
          { n: 1, titulo: "Buscar pessoa", texto: "Procura alguém do time pelo nome." },
          { n: 2, titulo: "Marcado", texto: "Em verde: esta pessoa recebe o aviso. Clique para desmarcar." },
          { n: 3, titulo: "Não marcado", texto: "Esta pessoa não é avisada. Clique para marcar. Só aparece quem é do time interno — lojista e licenciado não podem ser marcados." },
          { n: 4, titulo: "Fechar", texto: "Fecha a lista. O botão no topo da tela continua mostrando quantas pessoas recebem." },
        ],
      },
    ],
  },

  // ── A conversa aberta ───────────────────────────────────────────────────────
  {
    id: "conversa-aberta",
    titulo: "Conversas — a conversa aberta",
    rota: "/conversas",
    resumo:
      "Como ler a conversa, responder (texto, foto, documento ou áudio), agendar uma mensagem, deixar um recado para o time e cuidar da situação do atendimento — responsável, etiquetas, pedido e o pedido de não receber ofertas.",
    regras: {
      colaborador: [
        "Responder só funciona com a janela de 24 h aberta. Fechada, o campo some e aparece o aviso; ela reabre sozinha quando o cliente escrever de novo.",
        "Recado interno nunca vai para o cliente e funciona mesmo com a janela fechada.",
        "“Resolvido” volta a “Aberto” sozinho quando o cliente escreve de novo — e a tela avisa que a conversa foi reaberta.",
        "“Aguardando” só muda à mão: a mensagem nova do cliente aparece na conversa, mas a situação continua “Aguardando” até alguém clicar em “Retomar” ou “Resolver”.",
        "Lida e não lida valem para o time: quando um atendente abre a conversa, ela fica lida para todos. Ler não responde: a conversa continua em “Abertas” e o tempo de resposta continua contando. A bolinha de cada número na barra lateral conta as não lidas.",
        "“Parar de enviar ofertas” vale para a pessoa em todos os números, e só para oferta de recompra e lembrete de carrinho. Os avisos do pedido continuam.",
      ],
      gestor: [
        "A conversa é a mesma para o gestor: não há botão a mais.",
        "Gestor que não é atendente da equipe não marca a conversa como lida só por abrir — ela continua em negrito para o time. Se ele responder ou clicar em “Marcar como lida”, aí sim.",
      ],
    },
    blocos: [
      {
        titulo: "Lendo a conversa",
        texto:
          "As mensagens do cliente ficam à esquerda, em cinza; as do time, à direita, em verde. Os avisos automáticos (da esteira, da recompra e do carrinho) ficam à direita com contorno tracejado. Mensagens seguidas em poucos minutos viram um bloco, com a hora só na última.",
        print: { chave: "conversa-aberta", legenda: "A conversa da Luana: avisos automáticos, mensagens, um áudio e um recado interno." },
        itens: [
          { n: 1, titulo: "Procurar nesta conversa", texto: "Busca uma palavra na conversa inteira, desde o começo (a partir de 2 letras). Clique num resultado para ir até a mensagem." },
          { n: 2, titulo: "Arquivos da conversa", texto: "Lista as fotos, documentos e áudios trocados nesta conversa, do mais novo para o mais antigo." },
          { n: 3, titulo: "Marcar como não lida", texto: "Abrir a conversa a deixa lida para o time todo. Vai sair sem resolver e quer lembrar de voltar? “Marcar como não lida”: a conversa fecha e volta em negrito na lista (com a bolinha), para todos, até alguém abrir de novo ou responder. Ler não tira a conversa de “Não respondidas”. Em telas menores, sem o painel da direita, o “Resolver” também fica aqui." },
          { n: 4, titulo: "Janela de 24 h", texto: "Quanto tempo ainda dá para responder, com a barrinha. Verde com folga, laranja com menos de 6 h, vermelho com menos de 1 h (“fecha em menos de 1 h”)." },
          { n: 5, titulo: "Dia", texto: "Separador de dia: Hoje, Ontem ou a data." },
          { n: 6, titulo: "Aviso automático", texto: "Mensagem que o sistema mandou sozinho. Em cima diz de qual etapa é (por exemplo, “A caminho”). Não conta como atendimento." },
          { n: 7, titulo: "Botão do aviso", texto: "O botão “Acompanhar pedido” que o cliente recebeu junto, com o código de rastreio." },
          { n: 8, titulo: "Mensagem do cliente", texto: "O que o cliente escreveu, com a hora." },
          { n: 9, titulo: "Resposta do time", texto: "Embaixo, quem do time enviou e a hora (o cliente não vê o nome). Um tique: enviada; dois: entregue; dois azuis: lida. Se não chegar, aparece em vermelho “não chegou ao cliente” com o motivo." },
          { n: 10, titulo: "Áudio, documento ou foto", texto: "Foto e áudio aparecem sozinhos (o áudio já vem pronto para tocar, e o botão ao lado da barra troca a velocidade: 1x, 1,5x ou 2x — a escolhida vale para os próximos áudios); documento abre no clique. Se o arquivo não carregar, o próprio balão oferece tentar de novo ou baixar. Se o cliente mandou um formato que o WhatsApp não entrega, aparece “mensagem não entregue pelo WhatsApp” — peça para ele reenviar como texto, foto ou áudio." },
          { n: 11, titulo: "Recado interno", texto: "Anotação do time, com moldura tracejada laranja e “só o time vê”. Fica no ponto da conversa em que foi escrita, com o autor e a hora. Nunca vai para o cliente." },
          { n: 12, titulo: "Responder", texto: "Aba para escrever ao cliente." },
          { n: 13, titulo: "Recado interno", texto: "Aba para escrever um recado para o time em vez de para o cliente." },
          { n: 14, titulo: "Campo de resposta", texto: "Escreva a mensagem. Enter envia e Shift + Enter quebra linha (no celular, o Enter quebra linha e quem envia é o botão). Digite / para usar uma resposta pronta e cole um print com Ctrl + V para enviá-lo como foto." },
          { n: 15, titulo: "Respostas rápidas", texto: "Abre as frases prontas do time para usar, criar ou apagar. Veja “Respostas rápidas”, abaixo." },
          { n: 16, titulo: "Enviar foto ou documento", texto: "Escolhe uma imagem (JPG ou PNG), PDF ou texto. Antes de sair, aparece uma prévia para conferir, com campo para legenda." },
          { n: 17, titulo: "Gravar áudio", texto: "Grava um áudio pelo microfone. Ao parar, você ouve antes de enviar e pode descartar." },
          { n: 18, titulo: "Agendar", texto: "Marca a mensagem escrita para sair mais tarde, sempre dentro da janela de 24 h. Só acende com texto escrito." },
          { n: 19, titulo: "Enviar", texto: "Manda a mensagem agora." },
          { n: 20, titulo: "Transcrição do áudio", texto: "O que foi falado no áudio, por escrito, embaixo do player. O áudio que o cliente manda é transcrito sozinho em um ou dois minutos. Em áudio antigo, ou em áudio enviado pelo time, aparece o botão “Transcrever”. É feita por um serviço automático e pode errar nomes e números: na dúvida, ouça." },
        ],
      },
      {
        titulo: "Responder citando e reagir",
        texto:
          "Passe o mouse sobre uma mensagem (no celular os botões ficam sempre à mostra) para citá-la na resposta ou reagir com um emoji, como no WhatsApp. As duas coisas chegam ao cliente: ele vê a mensagem citada em cima da sua resposta e a reação no balão dele. Só funcionam com a janela de 24 h aberta.",
        print: { chave: "conversa-citar", legenda: "A conversa do Rodrigo: a pergunta dele sendo citada, e o comprovante com a nossa reação." },
        itens: [
          { n: 1, titulo: "Reagir", texto: "Abre os emoji para reagir à mensagem. Só aparece nas mensagens do cliente." },
          { n: 2, titulo: "Responder citando", texto: "Prende esta mensagem à sua próxima resposta (texto, foto, documento ou áudio)." },
          { n: 3, titulo: "Nossa reação", texto: "O emoji que o time pôs, embaixo da mensagem. Passe o mouse para ver quem reagiu; clique para tirar a reação (o cliente vê que ela saiu). Reagir não conta como resposta: a conversa continua esperando alguém escrever." },
          { n: 4, titulo: "Mensagem citada", texto: "Em cima da resposta aparece quem disse e o começo do que disse. Clique para ir até a mensagem original." },
          { n: 5, titulo: "Respondendo…", texto: "A mensagem que vai junto com a próxima resposta. O × (ou a tecla Esc) desiste de citar; o texto escrito continua." },
        ],
      },
      {
        titulo: "Escolher a reação",
        print: { chave: "conversa-reagir", legenda: "Os emoji abertos sobre a pergunta do Rodrigo." },
        itens: [
          { n: 1, titulo: "Emoji", texto: "Clique num para reagir. Clicar no mesmo emoji que já está na mensagem tira a reação; clicar em outro troca. Vale uma reação nossa por mensagem, como no WhatsApp." },
        ],
      },
      {
        titulo: "Quando o cliente reage",
        print: { chave: "conversa-reacao-cliente", legenda: "A Luana reagiu com ❤️ à resposta do Rafael." },
        itens: [
          { n: 1, titulo: "Reação do cliente", texto: "O emoji fica embaixo da mensagem que ele reagiu. Se ele tirar a reação, o emoji some." },
          { n: 2, titulo: "Quando reagiu", texto: "Na hora em que aconteceu aparece “reagiu a” e o começo da mensagem reagida — clique para ir até ela. Assim uma reação a algo antigo não passa despercebida. Se ele tirou a reação, aparece “tirou a reação”." },
        ],
      },
      {
        titulo: "Agendar uma mensagem",
        print: { chave: "conversa-agendar", legenda: "A conversa do Rodrigo, com uma mensagem já agendada e outra sendo agendada." },
        itens: [
          { n: 1, titulo: "Documento do cliente", texto: "Clique para baixar e abrir o arquivo que o cliente mandou." },
          { n: 2, titulo: "Mensagem agendada", texto: "Fica visível até sair, com o dia e a hora. “Cancelar” desiste do envio. Se o envio falhar, a faixa fica vermelha com “Não foi enviada” e o motivo." },
          { n: 3, titulo: "Enviar em", texto: "O dia e a hora do envio. O sistema sugere daqui a uma hora (ou o fim da janela, se faltar menos)." },
          { n: 4, titulo: "Confirmar", texto: "Agenda a mensagem e limpa o campo." },
          { titulo: "Limite", texto: "O campo não aceita horário depois do fim da janela de 24 h: depois disso o WhatsApp recusaria a mensagem." },
        ],
      },
      {
        titulo: "Recado interno",
        print: { chave: "conversa-recado", legenda: "A aba Recado interno, com um recado sendo escrito e um print anexado." },
        itens: [
          { n: 1, titulo: "Aba Recado interno", texto: "O campo passa a escrever para o time, em laranja." },
          { n: 2, titulo: "O recado", texto: "Escreva o que o colega precisa saber (até 2.000 letras). Ctrl + Enter também anota." },
          { n: 3, titulo: "Não vai para o WhatsApp", texto: "Lembrete de que o cliente nunca vê este texto nem as imagens do recado." },
          { n: 4, titulo: "Anotar", texto: "Grava o recado na conversa e volta para a aba Responder. Funciona mesmo com a janela fechada." },
          { n: 5, titulo: "Anexar", texto: "Junta imagens ou PDF ao recado (até 10, de até 10 MB cada). Com a aba Recado interno aberta, Ctrl + V cola um print direto no recado. O recado pode ser só a imagem, sem texto; o × tira o arquivo antes de anotar." },
          { n: 6, titulo: "Destacar", texto: "Marque antes de anotar quando o recado é um aviso que ninguém pode deixar de ler (por exemplo, “não conduzir”). O recado fica em vermelho no topo do campo de resposta e a conversa ganha um alfinete na lista. No recado já gravado, o alfinete ao lado do autor põe ou tira o destaque." },
          { titulo: "Ver a imagem", texto: "No recado gravado, a imagem aparece em miniatura: clique para abrir em tela cheia. O PDF abre numa aba nova." },
        ],
      },
      {
        titulo: "Quando outra pessoa está respondendo",
        texto: "A conversa tem um responsável, dado pela distribuição da equipe, e ele não muda por causa disto. Este aviso só mostra quem está escrevendo ou acabou de responder, para duas pessoas não responderem o mesmo cliente ao mesmo tempo. Ele some 10 minutos depois da última resposta da pessoa, ou na hora se ela sair sem enviar.",
        print: { chave: "conversa-em-atendimento", legenda: "A Ana está respondendo o Rodrigo, e a conversa tem um recado em destaque." },
        itens: [
          { n: 1, titulo: "Na lista", texto: "O nome de quem está respondendo agora aparece em amarelo, ao lado do responsável." },
          { n: 2, titulo: "Alfinete", texto: "A conversa tem um recado em destaque. Leia antes de responder." },
          { n: 3, titulo: "Recado em destaque", texto: "Fica acima do campo de resposta até alguém tirar o destaque, no ícone à direita." },
          { n: 4, titulo: "Quem está respondendo", texto: "Aparece enquanto a outra pessoa escreve ou até 10 minutos depois da última resposta dela. O responsável da conversa continua o mesmo." },
        ],
      },
      {
        titulo: "A pergunta antes de enviar",
        texto: "Ao enviar texto, arquivo, áudio ou o modelo de retomada, o sistema confere se outra pessoa está na conversa ou se outra pessoa já respondeu depois da última mensagem do cliente. Se sim, mostra quem foi e o que ela disse.",
        print: { chave: "conversa-enviar-aviso", legenda: "A Ana já respondeu o cliente; o sistema pergunta antes de enviar outra resposta." },
        itens: [
          { n: 1, titulo: "O que já foi dito", texto: "Quem respondeu, a que horas e o texto. Confira se a sua resposta ainda faz sentido." },
          { n: 2, titulo: "Enviar mesmo assim", texto: "Envia a sua mensagem. O responsável da conversa não muda. O mesmo aviso não é perguntado de novo nesta conversa; uma resposta nova de outra pessoa pergunta de novo. “Cancelar” mantém o texto no campo." },
        ],
      },
      {
        titulo: "Respostas rápidas",
        texto:
          "As frases que o time repete todo dia. Elas são COLADAS no campo, nunca enviadas direto: ajuste o nome do cliente ou o que precisar e depois envie.",
        print: { chave: "conversa-barra", legenda: "Digitando / no campo de resposta." },
        itens: [
          { n: 1, titulo: "Digite /", texto: "Comece com / e as letras do atalho (por exemplo, /frete). As respostas que combinam aparecem acima do campo." },
          { n: 2, titulo: "Escolher", texto: "Clique, ou use as setas e Enter, para colar o texto no campo. Esc fecha a lista." },
        ],
      },
      {
        print: { chave: "respostas-rapidas", legenda: "O botão Respostas rápidas, criando uma resposta nova." },
        itens: [
          { n: 1, titulo: "Nova", texto: "Abre o formulário para criar uma resposta (o botão vira “Cancelar”)." },
          { n: 2, titulo: "Atalho", texto: "A palavra que chama a resposta depois da /. Só letras, números, hífen e _, até 24, sem espaço. Abaixo aparece como ela vai ficar." },
          { n: 3, titulo: "Texto", texto: "A frase que vai ser colada no campo." },
          { n: 4, titulo: "Salvar", texto: "Grava a resposta para todo o time." },
          { n: 5, titulo: "Respostas do time", texto: "Clique numa para colar no campo. A lixeira (ao passar o mouse) aparece só nas que você criou.", },
        ],
      },
      {
        titulo: "Sinais que a conversa mostra",
        print: { chave: "conversa-sinais", legenda: "Cliente que só agradeceu, com a janela quase fechando." },
        itens: [
          { n: 1, titulo: "Janela fechando", texto: "Menos de 1 hora para responder: vermelho e “fecha em menos de 1 h”." },
          { n: 2, titulo: "Parece só um agradecimento", texto: "A última mensagem parece só um “ok, obrigada” — provavelmente não precisa de resposta. Leia antes de decidir." },
          { n: 3, titulo: "Resolver", texto: "Marca a conversa como resolvida com um clique." },
        ],
      },
      {
        print: { chave: "conversa-reaberta", legenda: "Conversa resolvida que o cliente reabriu, com o pedido deduzido." },
        itens: [
          { n: 1, titulo: "Reaberta", texto: "Alguém tinha marcado a conversa como resolvida e o cliente escreveu depois. Ela voltou para a fila sozinha — a faixa diz o porquê e a hora." },
          { n: 2, titulo: "Vínculo provável", texto: "O número do pedido foi deduzido do último aviso enviado a este telefone, não da resposta do cliente. Confira o pedido (clique para abrir) antes de tratar como certo." },
        ],
      },
      {
        print: { chave: "conversa-fechada", legenda: "Conversa resolvida, com a janela de 24 h fechada." },
        itens: [
          { n: 1, titulo: "Janela fechada", texto: "Passaram-se mais de 24 h desde a última mensagem do cliente." },
          { n: 2, titulo: "Reabrir", texto: "Devolve a conversa resolvida para a fila. Em telas largas ele fica no painel da direita, no lugar do “Resolver”." },
          { n: 3, titulo: "Não dá para responder", texto: "Com a janela fechada o campo de resposta some: o WhatsApp só aceita mensagem modelo aprovada, e os avisos automáticos não servem para responder dúvida. O botão “Retomar atendimento” manda a mensagem modelo que pergunta se podemos continuar (no CarboZé ela diz a marca; nos outros números é a versão neutra): quando o cliente toca “Podemos sim”, a janela reabre. Uma vez por dia por conversa. O recado interno continua funcionando." },
        ],
      },
      {
        titulo: "O painel do contato",
        texto: "A coluna da direita. Em telas menores ela não aparece; o nome, o número e o pedido ficam no topo da conversa.",
        print: { chave: "conversa-painel", legenda: "O painel do Rodrigo, que está em atendimento com você." },
        itens: [
          { n: 1, titulo: "Cliente", texto: "O nome do pedido. Quando o nome do WhatsApp é outro, aparece embaixo (“no WhatsApp: …”)." },
          { n: 2, titulo: "Copiar número", texto: "Copia o telefone sem máscara, pronto para colar na busca do Bling ou da loja. Também dá para selecionar com o mouse." },
          { n: 3, titulo: "Situação", texto: "A situação atual do atendimento. “Sem pendência” quando não há nada a fazer." },
          { n: 4, titulo: "Aguardando", texto: "Marca que você está esperando o cliente (um comprovante, uma foto) ou outro setor. Fica assim mesmo que o cliente escreva; “Retomar” volta a conversa para Aberto." },
          { n: 5, titulo: "Resolver", texto: "Encerra a conversa até o cliente voltar a escrever. Na conversa resolvida o botão vira “Reabrir”." },
          { n: 6, titulo: "Responsável", texto: "“Você é o responsável” quando a conversa é sua. Se não for, o botão “Assumir” (ou “Assumir de Ana”, quando já há dono) pega a conversa para você. A situação não muda: Aguardando continua Aguardando." },
          { n: 7, titulo: "Passar para outra pessoa", texto: "Abre a lista do time para passar a conversa a alguém, ou “Sem responsável” para tirar o dono." },
          { n: 8, titulo: "Parar de enviar ofertas", texto: "Para quando o cliente pede para não receber mais ofertas. Pede confirmação antes — veja abaixo." },
          { n: 9, titulo: "Etiquetas", texto: "As etiquetas marcadas nesta conversa. Clique numa para tirá-la." },
          { n: 10, titulo: "Etiquetas para marcar", texto: "A lista de etiquetas, aberta. Clique no título para recolher ou mostrar — veja abaixo." },
          { n: 11, titulo: "Pedido", texto: "O pedido de que a conversa trata: número, etapa, valor, data e os itens comprados. Clique para abrir o card completo da Esteira do On-line sem sair da conversa." },
          { n: 12, titulo: "Links de checkout", texto: "Os links de compra dos kits, do preço cheio ao maior desconto. O ícone de copiar põe o link na área de transferência para colar na resposta; a seta abre o checkout numa nova aba. Nada é enviado sozinho." },
          { n: 13, titulo: "Pós-venda", texto: "Os pedidos deste telefone, do mais recente para o mais antigo: etapa, valor, nota fiscal, transportadora e rastreio (o ícone ao lado copia o código), o que a transportadora informou por último e o caso de pós-venda. Com o pedido ainda no centro de distribuição aparece “No prazo do CD” ou “Fora do prazo do CD”, contado em dias úteis desde a compra. Pedido de canal que o pós-venda não atende traz o aviso com o texto pronto para copiar. No topo ficam as compras pagas que ainda não viraram pedido. “Abrir caso” começa um caso daqui mesmo; a seta abre o pedido no Pós-venda." },
          { n: 14, titulo: "Retomar contato", texto: "O dia marcado para voltar a falar com o cliente, ou os botões para marcar um. Veja “Retomar contato num dia”, abaixo." },
          { n: 15, titulo: "Cliente escolheu", texto: "Quando o cliente já disse se quer novo envio ou reembolso. Veja “O cliente escolheu”, abaixo." },
        ],
      },
      {
        titulo: "O cliente escolheu",
        texto: "Quando o cliente responde à oferta (novo envio ou reembolso), registre a escolha no pedido dele, no cartão Pós-venda. O caso é aberto já no passo certo; se o pedido já tinha um caso aberto, ele avança até lá.",
        print: { chave: "conversa-cliente-escolheu", legenda: "Registrando que o cliente escolheu o novo envio." },
        itens: [
          { n: 1, titulo: "Motivo", texto: "Por que a oferta foi feita. O sistema já sugere um, pelo rastreio do pedido ou pelo caso aberto. No atraso, se o pedido ainda está dentro do prazo do centro de distribuição ou o pacote está em movimento, aparece o aviso em vermelho e só o gestor registra." },
          { n: 2, titulo: "Escolha", texto: "Novo envio (ou Reposição, em avaria, falta de item e defeito) coloca o pedido no quadro de Reenvios da Esteira. Reembolso deixa o caso no passo de pedir ao Financeiro: abra o pedido no Pós-venda para informar o valor e a forma." },
          { n: 3, titulo: "Endereço novo", texto: "Só quando o cliente informou outro endereço. Em branco, o reenvio vai para o endereço do pedido. O endereço novo aparece no card do reenvio." },
          { n: 4, titulo: "Registrar", texto: "Grava a escolha no caso, com o seu nome e a hora." },
        ],
      },
      {
        titulo: "O mesmo cliente em outro número",
        texto: "A conversa é de um número nosso com um cliente. Quem escreveu no CarboZé e também no CarboZé SAC tem duas conversas. Quando isso acontece, uma faixa aparece no topo da conversa.",
        print: { chave: "conversa-duas-caixas", legenda: "O Rodrigo também falou no CarboZé SAC, e as duas conversas aparecem juntas." },
        itens: [
          { n: 1, titulo: "O outro número", texto: "Em qual número o cliente também falou e o dia da última mensagem. O nome abre a conversa de lá." },
          { n: 2, titulo: "Ver junto", texto: "Mostra as mensagens do outro número na mesma linha do tempo, na ordem em que aconteceram. “Ocultar” volta a mostrar só esta conversa." },
          { n: 3, titulo: "No outro número", texto: "As mensagens de lá vêm mais claras, com o nome do número em cima. São só para leitura: para responder, abra a conversa de lá." },
        ],
      },
      {
        titulo: "Anexar fotos ao caso",
        texto: "No cartão Pós-venda, o pedido com caso aberto tem o botão “Anexar fotos”. Ele mostra as fotos, os vídeos e os documentos desta conversa para você escolher o que vai para o caso. Os anexos aparecem no caso, no Pós-venda, para quem for tratar.",
        print: { chave: "conversa-anexar-ao-caso", legenda: "Escolhendo o que anexar ao caso do pedido." },
        itens: [
          { n: 1, titulo: "Marcar", texto: "Clique no arquivo para marcar ou desmarcar. O que já está no caso aparece marcado, com “já no caso”." },
          { n: 2, titulo: "Fotos, vídeos e documentos", texto: "Vêm do mais novo para o mais antigo, com quem mandou e quando. Áudio e figurinha não entram." },
          { n: 3, titulo: "Anexar", texto: "Junta os arquivos marcados ao caso e registra no histórico dele. No caso, o × tira o anexo; a conversa não muda." },
        ],
      },
      {
        titulo: "Retomar contato num dia",
        texto: "Quando você combina de voltar a falar com o cliente (ou precisa conferir algo depois), marque o dia no painel do contato. A partir desse dia a conversa fica fixa no topo da lista até alguém do time escrever para a pessoa — a resposta de qualquer um vale, e o aviso automático não conta. Mensagem mandada antes do dia não tira o lembrete. Com a janela de 24 h fechada, use “Retomar atendimento” no campo de resposta.",
        print: { chave: "conversa-retomar-rapido", legenda: "O bloco Retomar contato no painel da Luana, sem lembrete." },
        itens: [
          { n: 1, titulo: "Um clique marca", texto: "Amanhã, Em 3 dias ou Em 7 dias: o lembrete já fica salvo, sem motivo." },
          { n: 2, titulo: "Outro dia…", texto: "Abre a data e o motivo, para escolher qualquer dia e anotar o que precisa ser feito." },
        ],
      },
      {
        titulo: "Escolher o dia e o motivo",
        print: { chave: "conversa-retomar", legenda: "Marcando o dia para retomar o contato com a Luana." },
        itens: [
          { n: 1, titulo: "Atalhos", texto: "Amanhã, em 3 dias ou em 7 dias." },
          { n: 2, titulo: "Data", texto: "Qualquer dia de hoje em diante." },
          { n: 3, titulo: "Motivo", texto: "Opcional: o que precisa ser feito. Aparece para quem abrir a conversa." },
          { n: 4, titulo: "Salvar", texto: "Guarda o lembrete. Ele vale para o time todo: quem retoma pode não ser quem marcou." },
        ],
      },
      {
        titulo: "O lembrete marcado",
        print: { chave: "conversa-retomar-marcado", legenda: "O Rodrigo, marcado para daqui a três dias." },
        itens: [
          { n: 1, titulo: "Quando", texto: "O dia marcado, o motivo e quem marcou. No dia, o bloco fica mais forte, ganha o alfinete e diz “Hoje” (ou “Atrasado” se o dia já passou)." },
          { n: 2, titulo: "Alterar", texto: "Troca o dia ou anota o motivo." },
          { n: 3, titulo: "Tirar lembrete", texto: "Apaga o lembrete." },
          { titulo: "Depois do contato", texto: "Quando alguém escreve ao cliente no dia marcado ou depois, o lembrete sai sozinho e o painel mostra “Contato retomado”." },
        ],
      },
      {
        titulo: "A conversa fixada na lista",
        print: { chave: "conversas-fixada", legenda: "Uma conversa que chegou ao dia de retomar o contato." },
        itens: [
          { n: 1, titulo: "Alfinete", texto: "A conversa está fixa no topo da lista, em qualquer ordem escolhida, até alguém escrever ao cliente. Ela aparece mesmo que seja mais antiga que os 30 dias da lista." },
          { n: 2, titulo: "Retomar", texto: "O lembrete. Antes do dia ele aparece mais claro, com a data (“Retomar 11/12”), e a conversa fica no lugar de sempre." },
        ],
      },
      {
        titulo: "Etiquetas",
        texto: "As etiquetas servem para achar e separar conversas pelo assunto (o filtro “Etiqueta” da lista) e para dizer em que pé o caso está. Uma conversa pode ter várias ao mesmo tempo — por exemplo, “Extravio” e “Reenvio pendente” e, quando o novo pacote sai, “Reenvio feito”.",
        print: { chave: "conversa-etiquetas", legenda: "As etiquetas da conversa do Rodrigo." },
        itens: [
          { n: 1, titulo: "Etiquetas da conversa", texto: "As marcadas ficam sempre à vista, mesmo com a lista recolhida. Clique numa para tirá-la." },
          { n: 2, titulo: "Procurar ou criar", texto: "Digite parte do nome para filtrar. Enter marca a etiqueta quando só sobra uma." },
          { n: 3, titulo: "Problema", texto: "O que aconteceu, em vermelho: extravio, entrega não reconhecida (consta entregue e o cliente não recebeu), avaria, embalagem violada, defeito, produto faltando ou errado, atraso na entrega, não coletado (LogHouse — o atraso é nosso, não da transportadora), endereço incorreto, devolvido ao remetente, arrependimento, compra adicional sem querer (upsell) e reclamação." },
          { n: 4, titulo: "Em andamento", texto: "O que falta fazer, em laranja: reenvio, troca, estorno, reembolso e devolução pendentes, chamado no Melhor Envio já aberto, e as esperas: cliente (fotos, endereço, escolha, CPF), transportadora, financeiro e decisão do Lucas." },
          { n: 5, titulo: "Resolução", texto: "Como terminou, em verde: reenvio, troca, estorno e reembolso feitos, devolução recebida, recusa justificada e problema resolvido. Marcar “Reembolso feito” tira “Reembolso pendente” da conversa sozinho (o mesmo vale para reenvio, troca, estorno e “Devolução recebida” com “Devolução pendente”)." },
          { n: 6, titulo: "Venda", texto: "Em azul, o que é comercial e não pós-venda: Comercial – Anderson (B2B, 500 mL e 1 L, representantes), PDV indicado e Brinde/compensação." },
          { n: 7, titulo: "Do time", texto: "As criadas por quem atende. Valem para todo o time." },
          { n: 8, titulo: "Recolher", texto: "A lista vem aberta. “Recolher” a fecha; recolhida, o título diz “Mostrar N” (quantas há para marcar) e abre de novo. O sistema lembra a sua escolha. No topo da conversa, em telas menores, ela vem recolhida." },
          { titulo: "Criar uma etiqueta", texto: "Digite um nome que ainda não existe, escolha a cor e clique em “Criar”. Ela já entra marcada nesta conversa e aparece para todo o time." },
        ],
      },
      {
        titulo: "Resolver com motivo e desfecho",
        texto: "Quando o gestor liga a classificação (Admin → Atendimento → Motivos), qualquer “Resolver” pergunta antes do que o cliente tratou e como terminou. Desligada, o Resolver segue resolvendo com um clique.",
        print: { chave: "conversa-resolver-motivo", legenda: "Resolvendo a conversa do Rodrigo com motivo e desfecho." },
        itens: [
          { n: 1, titulo: "Do que o cliente tratou", texto: "Escolha um motivo da lista." },
          { n: 2, titulo: "Como terminou", texto: "Escolha o desfecho: resolvido no atendimento, virou caso no pós-venda, encaminhado a outra área…" },
          { n: 3, titulo: "Observação", texto: "Opcional, para quem for ler o relatório depois." },
          { n: 4, titulo: "Resolver", texto: "Resolve e guarda a classificação juntos. Se o cliente escreveu nesse meio-tempo, a conversa não é resolvida e a tela avisa." },
          { titulo: "Resolver sem classificar", texto: "Aparece quando o gestor não deixou a classificação obrigatória." },
          { titulo: "Classificar depois", texto: "Na conversa resolvida, o painel do contato mostra o motivo e o desfecho, ou “Sem classificação”, com “Classificar” (ou “Mudar”) ao lado." },
        ],
      },
      {
        titulo: "Parar de enviar ofertas",
        print: { chave: "nao-contatar", legenda: "A confirmação antes de parar as ofertas." },
        itens: [
          { n: 1, titulo: "O que muda", texto: "O cliente deixa de receber a oferta de recompra e o lembrete de carrinho, em todos os números. Os avisos do pedido (nota, envio, entrega) continuam." },
          { n: 2, titulo: "Parar ofertas", texto: "Confirma. Depois, o painel mostra “Não recebe ofertas desde …” com “Voltar a enviar” ao lado. “Cancelar” desiste." },
        ],
      },
    ],
  },
];
