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
];
