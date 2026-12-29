import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Assistente do site — as conversas do Roberto, o chat de carbovapt.com
// (migrações 20261311 e 20261312). A tela é `/assistente-do-site`.
// ⚠️ O `n` de cada item é o número do marcador no print de mesma chave
// (docs-prints/shots_assistente.mjs). Mudou a tela, refaça o print.
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_ASSISTENTE: Secao[] = [
  {
    id: "assistente-do-site",
    titulo: "Assistente do site",
    rota: "/assistente-do-site",
    resumo:
      "O Roberto é o assistente virtual da landing page do CarboVapt (carbovapt.com). Ele pergunta o nome e o WhatsApp, o veículo e a cidade, mostra o Centro Autorizado e o preço e leva a pessoa a agendar. Cada passo fica registrado, e o quadro mostra em que ponto cada pessoa parou — para você chamar quem deixou o contato e não terminou.",
    regras: {
      colaborador: [
        "Cada cartão é uma conversa de quem informou o WhatsApp no chat do site. Quem saiu antes de informar o telefone não aparece.",
        "A coluna é o último passo que a pessoa deu, e o cartão só anda para a frente. Ninguém arrasta cartão: quem move é o próprio chat.",
        "Deixou o contato: informou nome e WhatsApp e parou. Sem Centro: não há Centro Autorizado a até 150 km. Viu o preço: recebeu o Centro e o valor. Com dúvida: pediu o consultor com uma pergunta. Quis agendar: tocou em “Quero agendar” ou já escolheu Pix ou cartão. No pagamento: recebeu o link de pagamento e não concluiu a conversa. Terminou: chegou ao fim e recebeu a mensagem pronta para o WhatsApp. Licenciamento: preencheu a ficha de quem quer ser licenciado, ou começou e parou depois de informar o WhatsApp (marca “Ficha incompleta”, com o nome, a empresa e a cidade que já respondeu).",
        "“Abriu o WhatsApp” quer dizer que a pessoa tocou no botão do fim do chat, que abre o WhatsApp da CarboVapt com a mensagem pronta. “Não abriu o WhatsApp” é quem terminou e não tocou: essa pessoa não chegou até nós, então chame.",
        "“Pago” só aparece quando o provedor de pagamento confirmou. “Diz que pagou” é o que o chat informou e não vale como confirmação: confira antes de agendar.",
        "O valor no cartão é o que o chat mostrou para a pessoa, não uma cobrança.",
        "Depois de falar com a pessoa, abra o cartão e use “Marcar como atendida”, com uma anotação se quiser. O cartão sai de “A atender” e fica em “Atendidas”, com o seu nome e a hora. “Desfazer” devolve.",
        "“Conversas” abre a busca das Conversas pelo telefone da pessoa. Se ela ainda não falou com nenhum dos nossos números, a busca vem vazia.",
        "O quadro olha os últimos 30 dias (ou 7, ou 90) pela última atividade da pessoa no chat, e se atualiza sozinho a cada minuto.",
        "“Testes” mostra só as conversas do cliente de teste da equipe, que ficam fora do quadro normal.",
      ],
      gestor: [
        "O quadro é o mesmo para todo mundo que tem o Atendimento: qualquer pessoa do time marca como atendida e desfaz.",
      ],
    },
    blocos: [
      {
        titulo: "O quadro",
        print: { chave: "assistente-do-site", legenda: "Menu Atendimento → Assistente do site." },
        itens: [
          { n: 1, titulo: "A atender · Atendidas · Todas", texto: "Quem ainda não foi chamado, quem já foi e todo mundo. O número é quantas conversas há no período." },
          { n: 2, titulo: "Período", texto: "Conversas com atividade nos últimos 7, 30 ou 90 dias." },
          { n: 3, titulo: "Busca", texto: "Por nome ou por telefone (quatro dígitos ou mais)." },
          { n: 4, titulo: "Testes", texto: "Troca o quadro para as conversas do cliente de teste." },
          { n: 5, titulo: "Coluna", texto: "O ponto em que a pessoa parou, com quantas conversas há nele. Coluna com mais de 30 mostra “Mostrar mais”." },
          { n: 6, titulo: "Cartão", texto: "Nome, telefone, veículo, Centro e o valor mostrado. Clique para abrir a conversa." },
          { n: 7, titulo: "Não abriu o WhatsApp", texto: "A pessoa terminou o chat e não tocou no botão do WhatsApp. É a primeira a chamar." },
        ],
      },
      {
        titulo: "A conversa aberta",
        print: { chave: "assistente-conversa", legenda: "O cartão aberto, com o que a pessoa contou ao chat." },
        itens: [
          { n: 1, titulo: "Conversas", texto: "Abre a busca das Conversas pelo telefone. Ao lado, o botão de copiar o telefone." },
          { n: 2, titulo: "Veículo e agendamento", texto: "O que a pessoa informou: veículo, Centro, valor mostrado, forma de pagamento e preferência de dia." },
          { n: 3, titulo: "Mensagem que levou ao WhatsApp", texto: "O texto pronto que o chat montou para ela enviar. Só aparece se ela tocou no botão." },
          { n: 4, titulo: "Linha do tempo", texto: "Cada passo da conversa, com a hora em que chegou." },
          { n: 5, titulo: "Marcar como atendida", texto: "Registra que você já falou com a pessoa, com a anotação que escrever." },
        ],
      },
    ],
  },
  // ── Assistente CarboZé (o Zé) ── prints: assistente-carboze*
  {
    id: "assistente-carboze",
    titulo: "Assistente CarboZé",
    rota: "/assistente-carboze",
    resumo:
      "O Zé é o assistente virtual do CarboZé. Quando ele não resolve sozinho, pede o WhatsApp da pessoa e o número do SAC manda a primeira mensagem para ela. O quadro mostra quem recebeu, quem respondeu, quem está sendo atendido e quem falta chamar.",
    regras: {
      colaborador: [
        "Cada cartão é um pedido feito no Zé: dúvida, FDS, onde está o pedido, problema com o produto, troca ou devolução, outro assunto e o suporte a parceiros (marca “Parceiro”).",
        "O atendimento acontece em Conversas, no número CarboZé SAC. Ninguém arrasta cartão: a coluna muda sozinha conforme a conversa anda.",
        "Falta chamar: a mensagem não saiu ou não foi entregue, e a pessoa ainda não escreveu. Chame você: abra o cartão para ver o motivo e copiar o telefone.",
        "Mensagem enviada: a pessoa recebeu e ainda não respondeu. Só dá para escrever texto livre depois que ela tocar em “Continuar atendimento” ou responder.",
        "Respondeu: ela está esperando alguém do time. A conversa entra na fila de atendimento como qualquer outra.",
        "Em atendimento: alguém do time já respondeu. “Esperando resposta” quer dizer que a última mensagem é da pessoa.",
        "Não respondeu: passaram 24 horas sem resposta.",
        "Resolvido: a conversa foi resolvida em Conversas, ou o pedido foi marcado aqui.",
        "O que a pessoa contou ao Zé (mensagem, CPF, pedido, empresa) aparece no cartão e também como recado interno na conversa. Na mensagem enviada a ela vão só o primeiro nome e o assunto.",
        "“Não foi a pessoa” é quem recebeu a mensagem e tocou em “Não fui eu”: alguém digitou o telefone errado. O pedido se encerra sozinho.",
        "Quem pede de novo em até 12 horas sem ter respondido não recebe outra mensagem: o novo pedido entra como recado na mesma conversa.",
        "Quem quer ser parceiro ou comprar 500 mL e 1 L não aparece aqui: vai para o Carbo Sales.",
      ],
      gestor: ["O quadro é o mesmo para todo mundo que tem o Atendimento."],
    },
    blocos: [
      {
        titulo: "O quadro",
        print: { chave: "assistente-carboze", legenda: "Menu Atendimento → Assistente CarboZé." },
        itens: [
          { n: 1, titulo: "Período", texto: "Pedidos feitos nos últimos 7, 30 ou 90 dias." },
          { n: 2, titulo: "Busca", texto: "Por nome, empresa ou telefone (quatro dígitos ou mais)." },
          { n: 3, titulo: "Falta chamar", texto: "A pessoa não recebeu a nossa mensagem. Comece por esta coluna." },
          { n: 4, titulo: "Mensagem enviada", texto: "O SAC já chamou e a pessoa tem 24 horas para responder antes de ir para “Não respondeu”." },
          { n: 5, titulo: "Respondeu", texto: "Está esperando o time. Atenda em Conversas." },
          { n: 6, titulo: "Esperando resposta", texto: "Já está em atendimento, e a última mensagem é da pessoa." },
          { n: 7, titulo: "Não respondeu", texto: "Mais de 24 horas sem resposta à nossa mensagem." },
          { n: 8, titulo: "Parceiro", texto: "Veio por “Já sou parceiro” no Zé." },
        ],
      },
      {
        titulo: "O pedido aberto",
        print: { chave: "assistente-carboze-pedido", legenda: "O cartão aberto, com o que a pessoa contou ao Zé." },
        itens: [
          { n: 1, titulo: "Conversas", texto: "Abre a conversa da pessoa no WhatsApp do SAC. Ao lado, o botão de copiar o telefone." },
          { n: 2, titulo: "Pedido", texto: "O assunto, o que a pessoa escreveu e os dados que ela informou." },
          { n: 3, titulo: "WhatsApp", texto: "A mensagem que o SAC mandou, com a hora em que foi entregue e lida. Se não saiu, o motivo." },
          { n: 4, titulo: "Marcar como resolvido", texto: "Encerra o pedido no quadro, com a anotação que escrever. Não muda a conversa em Conversas." },
        ],
      },
    ],
  },
];
