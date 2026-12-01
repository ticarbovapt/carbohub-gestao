import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Mercado Livre (/mercado-livre) — Etapa 5b da célula (docs/atendimento-celula/PLANO.md).
// ⚠️ O `n` de cada item é o número do marcador no print de mesma chave
// (docs-prints/shots_mercadolivre.mjs). Mudou a tela, refaça o print.
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_MERCADO_LIVRE: Secao[] = [
  {
    id: "mercado-livre",
    titulo: "Mercado Livre",
    rota: "/mercado-livre",
    resumo:
      "As reclamações e as mensagens pós-venda das duas contas do Mercado Livre (LogHouse e Full), num lugar só. A tela lê uma cópia que o sistema busca no Mercado Livre a cada 15 minutos. Por enquanto ela é só de leitura: a resposta ao comprador continua sendo dada no Mercado Livre.",
    regras: {
      colaborador: [
        "Fica no menu, em Cliente.",
        "Ler aqui não marca nada como lido no Mercado Livre: a conversa continua “não lida” lá até alguém abrir no painel do Mercado Livre.",
        "O que aconteceu no Mercado Livre há menos de 15 minutos pode ainda não estar aqui. A linha abaixo da busca diz quando cada conta foi lida pela última vez.",
      ],
      gestor: [
        "A mesma tela para todos com o app Atendimento. Por enquanto as reclamações do Mercado Livre não entram na distribuição automática nem viram caso de pós-venda: isso vem quando a resposta pelo sistema estiver pronta.",
        "Ler aqui não marca nada como lido no Mercado Livre, e a cópia é atualizada a cada 15 minutos.",
      ],
    },
    blocos: [
      {
        titulo: "As reclamações",
        print: { chave: "mercado-livre", legenda: "Reclamações abertas: as que esperam a sua resposta vêm primeiro, o prazo mais curto no topo." },
        itens: [
          { n: 1, titulo: "Abas", texto: "Reclamações abertas, Todas as reclamações (inclusive as encerradas) e Mensagens. O número laranja nas abertas é quantas esperam a sua resposta; nas mensagens, quantas conversas estão não lidas no Mercado Livre." },
          { n: 2, titulo: "Mensagens", texto: "As conversas pós-venda dos pedidos (as mensagens que o comprador manda pelo pedido, fora de uma reclamação)." },
          { n: 3, titulo: "Conta", texto: "Todas, só a LogHouse (despacho nosso) ou só o Full (estoque no Mercado Livre)." },
          { n: 4, titulo: "Busca", texto: "Pelo número do pedido ou da reclamação, pelo produto, pelo apelido do comprador ou, nas mensagens, por um trecho do texto." },
          { n: 5, titulo: "Última leitura", texto: "Quando o sistema buscou cada conta no Mercado Livre. Em vermelho, a última busca teve erro (passe o mouse para ver qual)." },
          { n: 6, titulo: "Quem age", texto: "Você responde: a reclamação espera a resposta do vendedor. Aguardando comprador: a vez é do comprador. Com o Mercado Livre: o Mercado Livre está analisando." },
          { n: 7, titulo: "Prazo", texto: "Até quando o Mercado Livre espera a resposta do vendedor. Em vermelho, falta menos de um dia; vencido aparece como “venceu”." },
          { n: 8, titulo: "Etapa e tipo", texto: "Mediação aparece quando o Mercado Livre entrou na reclamação; Recontato, quando ela foi reaberta. Devolução e Cancelamento marcam o que não é reclamação comum. Sem etiqueta, é uma reclamação entre vendedor e comprador." },
        ],
      },
      {
        titulo: "A reclamação aberta",
        print: { chave: "mercado-livre-reclamacao", legenda: "Clicar numa reclamação abre o detalhe, com o pedido e as mensagens trocadas dentro dela." },
        itens: [
          { n: 1, titulo: "Situação", texto: "Conta, o tipo e a etapa quando não é uma reclamação comum, aberta ou encerrada e de quem é a vez." },
          { n: 2, titulo: "Prazo", texto: "O mesmo prazo da lista, com data e hora." },
          { n: 3, titulo: "O problema", texto: "O que o comprador relatou, como o Mercado Livre resume para o vendedor." },
          { n: 4, titulo: "Pedido", texto: "Número do pedido, comprador, produtos, total e a situação do pedido." },
          { n: 5, titulo: "Mensagens da reclamação", texto: "O que o comprador, você e o Mercado Livre escreveram dentro da reclamação, na ordem. O clipe indica quantos anexos (fotos) a mensagem tem; os anexos se veem no Mercado Livre." },
          { n: 6, titulo: "Conversa do pedido", texto: "Quando o comprador também escreveu pelo pedido, o botão abre essa conversa." },
        ],
      },
      {
        titulo: "As mensagens",
        print: { chave: "mercado-livre-mensagens", legenda: "Mensagens: as não lidas no Mercado Livre primeiro, depois a mais recente." },
        itens: [
          { n: 1, titulo: "Não lida", texto: "O Mercado Livre ainda marca a conversa como não lida pelo vendedor." },
          { n: 2, titulo: "Última mensagem", texto: "“Você:” na frente quando a última mensagem foi do vendedor, ou seja, o comprador já teve resposta." },
        ],
      },
      {
        titulo: "A conversa aberta",
        print: { chave: "mercado-livre-conversa", legenda: "A conversa do pedido, com as reclamações do mesmo pedido em botões acima das mensagens." },
        itens: [
          { n: 1, titulo: "Não lida no ML", texto: "Continua não lida no Mercado Livre: abrir aqui não muda isso." },
          { n: 2, titulo: "Mensagens", texto: "Comprador à esquerda, vendedor à direita, com data e hora." },
        ],
      },
    ],
  },
];
