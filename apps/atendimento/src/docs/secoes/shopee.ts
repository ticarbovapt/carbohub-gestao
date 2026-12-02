import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Shopee (/shopee) — Etapas 6b e 6c da célula (docs/atendimento-celula/PLANO.md).
// ⚠️ O `n` de cada item é o número do marcador no print de mesma chave
// (docs-prints/shots_shopee.mjs). Mudou a tela, refaça o print.
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_SHOPEE: Secao[] = [
  {
    id: "shopee",
    titulo: "Shopee",
    rota: "/shopee",
    resumo:
      "As devoluções/reembolsos e o chat dos compradores da Shopee, num lugar só. A tela lê uma cópia que o sistema busca na Shopee a cada 15 minutos. Cada devolução e cada conversa tem um responsável, e a resposta ao comprador pelo chat sai daqui mesmo. A decisão sobre a devolução (aceitar, propor outra solução, contestar) é do gestor: o atendente escala.",
    regras: {
      colaborador: [
        "Fica no menu, em Cliente.",
        "Ler aqui não marca nada como lido na Shopee.",
        "O que aconteceu na Shopee há menos de 15 minutos pode ainda não estar aqui. A linha abaixo da busca diz quando a Shopee foi lida pela última vez.",
        "O que espera a sua resposta e está com você aparece também na Minha fila.",
        "Precisa de decisão (reembolso, aceitar ou contestar a devolução)? Use “Escalar para o gestor” — ver Escalar para o gestor.",
        "Quem é atendente da equipe e responde uma conversa sem dono vira o responsável. Se outra pessoa assumiu enquanto você olhava, o sistema avisa em vez de tomar o item dela.",
      ],
      gestor: [
        "A mesma tela para todos com o app Atendimento.",
        "A fila “Shopee” entra na distribuição automática como as outras (Admin → Equipe do atendimento): quando ligada, a devolução que espera o vendedor e a conversa em que o comprador escreveu por último ganham dono pelo rodízio. Ela nasce desligada.",
        "“Redistribuir” leva junto os itens da Shopee da pessoa que saiu ou se ausentou.",
        "Responder pelo sistema tem um interruptor no banco e nasce desligado; desligado, a caixa de resposta não aparece. Gestor e líder respondem sem virar dono.",
      ],
    },
    blocos: [
      {
        titulo: "As devoluções",
        print: { chave: "shopee", legenda: "Devoluções abertas: as que esperam a sua resposta vêm primeiro, o prazo mais curto no topo." },
        itens: [
          { n: 1, titulo: "Abas", texto: "Devoluções abertas, Todas as devoluções (inclusive as encerradas) e Mensagens. O número laranja é quanto espera a resposta do vendedor: nas devoluções, as pedidas que ninguém respondeu (ou em negociação esperando o vendedor); nas mensagens, as conversas em que o comprador escreveu por último (nos últimos 30 dias)." },
          { n: 2, titulo: "Mensagens", texto: "O chat dos compradores com a loja — antes e depois da compra." },
          { n: 3, titulo: "Responsável", texto: "Todos, Comigo (só o que é seu) ou Sem responsável (o que ninguém pegou)." },
          { n: 4, titulo: "Busca", texto: "Pelo número do pedido ou da devolução, pelo produto, pelo nome do cliente ou do comprador na Shopee, ou, nas mensagens, por um trecho do texto." },
          { n: 5, titulo: "Última leitura", texto: "Quando o sistema buscou a Shopee. Em vermelho, a última busca teve erro (passe o mouse para ver qual)." },
          { n: 6, titulo: "Você responde", texto: "A devolução espera o vendedor: aceitar, propor outra solução ou contestar, no painel da Shopee." },
          { n: 7, titulo: "Prazo", texto: "Até quando a Shopee espera o vendedor. Em vermelho, falta menos de um dia; vencido aparece como “venceu”." },
          { n: 8, titulo: "Responsável", texto: "“com você” quando é seu; o nome de quem cuida quando é de outra pessoa; nada quando ninguém pegou." },
        ],
      },
      {
        titulo: "A devolução aberta",
        print: { chave: "shopee-devolucao", legenda: "Clicar numa devolução abre o detalhe, com o pedido e os itens devolvidos." },
        itens: [
          { n: 1, titulo: "Situação", texto: "Pedida, Em andamento, Em análise na Shopee, Contestada, Aceita, Cancelada ou Encerrada, e se a vez é do vendedor. Ao lado, se o comprador pediu devolução e reembolso ou só reembolso." },
          { n: 2, titulo: "Prazo", texto: "O mesmo prazo da lista, com data e hora." },
          { n: 3, titulo: "Fotos e vídeos", texto: "O que o comprador mandou como prova, em miniatura. Clicar abre a foto ou o vídeo em outra guia." },
          { n: 4, titulo: "Assumir", texto: "Torna você o responsável. Se outra pessoa assumiu enquanto a tela estava aberta, aparece quem foi e nada muda." },
          { n: 5, titulo: "Itens devolvidos", texto: "O que o comprador quer devolver, com quantidade e preço." },
          { n: 6, titulo: "Conversa com o comprador", texto: "Quando o comprador escreveu no chat sobre o mesmo pedido, o botão abre essa conversa." },
        ],
      },
      {
        titulo: "A conversa aberta",
        print: { chave: "shopee-conversa", legenda: "A conversa do comprador, com a devolução do mesmo pedido em botão acima das mensagens." },
        itens: [
          { n: 1, titulo: "Devolução do pedido", texto: "Na coluna da direita, com o responsável (e o Assumir) e o pedido de que a conversa trata. Quando há devolução desse pedido, ela aparece ali e abre com um clique." },
          { n: 2, titulo: "Mensagens", texto: "Como num chat: comprador à esquerda, loja à direita, aviso automático da Shopee no centro. Foto que o comprador manda no chat aparece em miniatura; o resto que não é texto (pedido, produto, figurinha) aparece entre colchetes, em itálico." },
          { n: 3, titulo: "Enviar", texto: "Manda a mensagem ao comprador pelo chat da Shopee (até 1.000 caracteres; o contador mostra quanto cabe). Ctrl+Enter também envia. Ela aparece na conversa logo em seguida." },
        ],
      },
    ],
  },
];
