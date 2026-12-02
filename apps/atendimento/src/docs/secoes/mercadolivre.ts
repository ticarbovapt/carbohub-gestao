import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Mercado Livre (/mercado-livre) — Etapas 5b e 5c da célula (docs/atendimento-celula/PLANO.md).
// ⚠️ O `n` de cada item é o número do marcador no print de mesma chave
// (docs-prints/shots_mercadolivre.mjs). Mudou a tela, refaça o print.
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_MERCADO_LIVRE: Secao[] = [
  {
    id: "mercado-livre",
    titulo: "Mercado Livre",
    rota: "/mercado-livre",
    resumo:
      "As reclamações e as mensagens pós-venda do Mercado Livre (conta Full), num lugar só. A tela lê uma cópia que o sistema busca no Mercado Livre a cada 15 minutos. Cada reclamação e cada conversa tem um responsável, e a resposta ao comprador sai daqui mesmo.",
    regras: {
      colaborador: [
        "Fica no menu, em Cliente.",
        "Ler aqui não marca nada como lido no Mercado Livre: a conversa continua “não lida” lá até alguém abrir no painel do Mercado Livre.",
        "O que aconteceu no Mercado Livre há menos de 15 minutos pode ainda não estar aqui. A linha abaixo da busca diz quando a conta foi lida pela última vez. A mensagem que você envia daqui aparece na hora.",
        "O que espera a sua resposta e está com você aparece também na Minha fila.",
        "Precisa de decisão do gestor? Use “Escalar para o gestor” na reclamação ou na conversa — ver Escalar para o gestor.",
        "Responder sem dono torna você o responsável se você é atendente da equipe (gestor e líder não viram dono por responder). Se outra pessoa assumiu enquanto você olhava, o sistema avisa em vez de tomar o item dela.",
        "A reclamação do Mercado Livre NÃO vira caso de pós-venda: quem conduz a reclamação é o Mercado Livre, e o caminho dela é o que o Mercado Livre permite.",
      ],
      gestor: [
        "A mesma tela para todos com o app Atendimento. Ler aqui não marca nada como lido no Mercado Livre, e a cópia é atualizada a cada 15 minutos.",
        "A fila “Mercado Livre · Full” entra na distribuição automática como as outras (Admin → Equipe do atendimento): quando ligada, a reclamação que espera o vendedor e a conversa em que o comprador escreveu por último ganham dono pelo rodízio. Ela nasce desligada.",
        "Responder pelo sistema tem um interruptor no banco e nasce desligado; desligado, a caixa de resposta não aparece.",
        "“Redistribuir” leva junto os itens do Mercado Livre da pessoa que saiu ou se ausentou.",
      ],
    },
    blocos: [
      {
        titulo: "As reclamações",
        print: { chave: "mercado-livre", legenda: "Reclamações abertas: as que esperam a sua resposta vêm primeiro, o prazo mais curto no topo." },
        itens: [
          { n: 1, titulo: "Abas", texto: "Reclamações abertas, Todas as reclamações (inclusive as encerradas) e Mensagens. O número laranja é quanto espera a resposta do vendedor: nas abertas, as reclamações; nas mensagens, as conversas em que o comprador escreveu por último (nos últimos 30 dias)." },
          { n: 2, titulo: "Mensagens", texto: "As conversas pós-venda dos pedidos (as mensagens que o comprador manda pelo pedido, fora de uma reclamação)." },
          { n: 3, titulo: "Responsável", texto: "Todos, Comigo (só o que é seu) ou Sem responsável (o que ninguém pegou)." },
          { n: 4, titulo: "Busca", texto: "Pelo número do pedido ou da reclamação, pelo produto, pelo apelido do comprador ou, nas mensagens, por um trecho do texto." },
          { n: 5, titulo: "Última leitura", texto: "Quando o sistema buscou a conta no Mercado Livre. Em vermelho, a última busca teve erro (passe o mouse para ver qual)." },
          { n: 6, titulo: "Quem age", texto: "Você responde: a reclamação espera a resposta do vendedor. Aguardando comprador: a vez é do comprador. Com o Mercado Livre: o Mercado Livre está analisando." },
          { n: 7, titulo: "Prazo", texto: "Até quando o Mercado Livre espera a resposta do vendedor. Em vermelho, falta menos de um dia; vencido aparece como “venceu”." },
          { n: 8, titulo: "Etapa e tipo", texto: "Mediação aparece quando o Mercado Livre entrou na reclamação; Recontato, quando ela foi reaberta. Devolução e Cancelamento marcam o que não é reclamação comum. Sem etiqueta, é uma reclamação entre vendedor e comprador." },
          { n: 9, titulo: "Responsável", texto: "“com você” quando é seu; o nome de quem cuida quando é de outra pessoa; nada quando ninguém pegou." },
        ],
      },
      {
        titulo: "A reclamação aberta",
        print: { chave: "mercado-livre-reclamacao", legenda: "Clicar numa reclamação abre o detalhe, com o pedido e as mensagens trocadas dentro dela." },
        itens: [
          { n: 1, titulo: "Situação", texto: "O tipo e a etapa quando não é uma reclamação comum, aberta ou encerrada e de quem é a vez." },
          { n: 2, titulo: "Prazo", texto: "O mesmo prazo da lista, com data e hora." },
          { n: 3, titulo: "O problema", texto: "O que o comprador relatou, como o Mercado Livre resume para o vendedor." },
          { n: 4, titulo: "Pedido", texto: "Número do pedido, comprador, produtos, total e a situação do pedido." },
          { n: 5, titulo: "Mensagens da reclamação", texto: "O que o comprador, você e o Mercado Livre escreveram dentro da reclamação, na ordem. As fotos que vieram na mensagem aparecem em miniatura; clicar abre a foto inteira em outra guia. Arquivo que não é foto aparece pelo nome e abre ao clicar." },
          { n: 6, titulo: "Conversa do pedido", texto: "Quando o comprador também escreveu pelo pedido, o botão abre essa conversa." },
          { n: 7, titulo: "Assumir", texto: "Torna você o responsável. Se outra pessoa assumiu enquanto a tela estava aberta, aparece quem foi e nada muda." },
          { n: 8, titulo: "Para quem", texto: "Comprador ou Mediação do Mercado Livre. Só aparecem os destinos que o Mercado Livre aceita naquela etapa; com um só, aparece “Para:” com o destino. Depois que o Mercado Livre decide (por exemplo, aplica a devolução), o comprador costuma sair da lista: para contestar a decisão, escreva para a mediação. Se nenhum destino é aceito, a tela diz que o Mercado Livre não aceita mensagem nesta etapa." },
          { n: 9, titulo: "Enviar", texto: "Manda a mensagem para dentro da reclamação no Mercado Livre (até 2.000 caracteres). Ela aparece nas mensagens da reclamação logo em seguida. Antes de enviar, o sistema confere no Mercado Livre se o destino ainda vale; se a etapa mudou, ele avisa para quem dá e o texto continua escrito (o rascunho fica guardado no navegador até sair). Reclamação encerrada não tem caixa de resposta." },
        ],
      },
      {
        titulo: "Compra cancelada",
        print: { chave: "mercado-livre-cancelamento", legenda: "Quando o comprador cancela a compra pelo Mercado Livre, ela aparece como “Compra cancelada”." },
        itens: [
          { n: 1, titulo: "Compra cancelada", texto: "O Mercado Livre não dá título nem mensagens para o cancelamento: o que se vê é o motivo, como terminou e o pedido." },
          { n: 2, titulo: "Motivo", texto: "Por que o comprador cancelou, como o Mercado Livre registra (por exemplo, produto não recebido)." },
          { n: 3, titulo: "Como terminou", texto: "Quem encerrou, a favor de quem, se o Mercado Livre cobriu o valor e quando." },
          { n: 4, titulo: "Pedido", texto: "O pedido da compra cancelada, com comprador, produto e total. Quando o comprador também escreveu pelo pedido, aparece o botão da conversa." },
        ],
      },
      {
        titulo: "As mensagens",
        print: { chave: "mercado-livre-mensagens", legenda: "Mensagens: as não lidas no Mercado Livre primeiro, depois a mais recente." },
        itens: [
          { n: 1, titulo: "Não lida", texto: "O Mercado Livre ainda marca a conversa como não lida pelo vendedor." },
          { n: 2, titulo: "Última mensagem", texto: "“Você:” na frente quando a última mensagem foi do vendedor, ou seja, o comprador já teve resposta." },
          { n: 3, titulo: "Você responde", texto: "O comprador escreveu por último nos últimos 30 dias: a conversa espera resposta." },
        ],
      },
      {
        titulo: "A conversa aberta",
        print: { chave: "mercado-livre-conversa", legenda: "A conversa do pedido, com as reclamações do mesmo pedido em botões acima das mensagens." },
        itens: [
          { n: 1, titulo: "Não lida no ML", texto: "Continua não lida no Mercado Livre: abrir aqui não muda isso." },
          { n: 2, titulo: "Mensagens", texto: "Como num chat: comprador à esquerda, loja à direita, com o dia e a hora. À direita da conversa ficam o responsável (com Assumir), o pedido e as reclamações do mesmo pedido." },
          { n: 3, titulo: "Responder", texto: "A mensagem vai para o comprador pela conversa do pedido (Ctrl+Enter também envia). O Mercado Livre limita o tamanho (o contador mostra quanto cabe). Quando o Mercado Livre fecha a conversa, a caixa some e a etiqueta “Fechada pelo Mercado Livre” aparece." },
        ],
      },
    ],
  },
];
