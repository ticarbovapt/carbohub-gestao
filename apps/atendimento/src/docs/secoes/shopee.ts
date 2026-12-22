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
      "As devoluções/reembolsos e o chat dos compradores da Shopee, num lugar só. A tela lê uma cópia que o sistema busca na Shopee a cada 5 minutos; as mensagens, a cada minuto com a tela aberta. Cada devolução e cada conversa tem um responsável, e a resposta ao comprador pelo chat sai daqui mesmo. A decisão sobre a devolução (aceitar, propor outra solução, contestar) é do gestor: o atendente escala.",
    regras: {
      colaborador: [
        "Fica no menu, em Cliente.",
        "Abrir uma conversa aqui não a marca como lida na Shopee; responder, marcar como tratada ou “Marcar como lida na Shopee” marca.",
        "Devolução que mudou na Shopee há menos de 5 minutos pode ainda não estar aqui. “Atualizado há…” diz quando a Shopee foi lida pela última vez.",
        "O que espera a sua resposta e está com você aparece também na Minha fila.",
        "Precisa de decisão (reembolso, aceitar ou contestar a devolução)? Use “Escalar para o gestor” — ver Escalar para o gestor.",
        "Quem é atendente da equipe e responde uma conversa sem dono vira o responsável. Se outra pessoa assumiu enquanto você olhava, o sistema avisa em vez de tomar o item dela.",
      ],
      gestor: [
        "A mesma tela para todos com o app Atendimento.",
        "A fila “Shopee” entra na distribuição automática como as outras (Admin → Equipe do atendimento): quando ligada, a devolução que espera o vendedor e a conversa em que o comprador espera resposta ganham dono pelo rodízio. Ela nasce desligada.",
        "“Redistribuir” leva junto os itens da Shopee da pessoa que saiu ou se ausentou.",
        "Responder pelo sistema tem um interruptor no banco e nasce desligado; desligado, a caixa de resposta não aparece. Gestor e líder respondem sem virar dono.",
      ],
    },
    blocos: [
      {
        titulo: "As devoluções",
        print: { chave: "shopee", legenda: "Devoluções abertas: as que esperam a sua resposta vêm primeiro, o prazo mais curto no topo." },
        itens: [
          { n: 1, titulo: "Abas", texto: "Devoluções abertas, Todas as devoluções (inclusive as encerradas) e Mensagens. O número laranja é quanto espera a resposta do vendedor: nas devoluções, as pedidas que ninguém respondeu (ou em negociação esperando o vendedor); nas mensagens, as conversas em que o comprador perguntou algo e ninguém respondeu (nos últimos 30 dias)." },
          { n: 2, titulo: "Mensagens", texto: "O chat dos compradores com a loja — antes e depois da compra." },
          { n: 3, titulo: "Responsável", texto: "Todos, Comigo (só o que é seu) ou Sem responsável (o que ninguém pegou)." },
          { n: 4, titulo: "Busca", texto: "Pelo número do pedido ou da devolução, pelo produto, pelo nome do cliente ou do comprador na Shopee, ou, nas mensagens, por um trecho do texto." },
          { n: 5, titulo: "Atualizado", texto: "Quando o sistema buscou a Shopee (de 5 em 5 minutos; na aba Mensagens, a cada minuto com a tela aberta). Em vermelho, a última busca teve erro (passe o mouse para ver qual)." },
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
        titulo: "As mensagens",
        print: { chave: "shopee-mensagens", legenda: "Mensagens: quem espera resposta vem primeiro, com o tempo de espera." },
        itens: [
          { n: 1, titulo: "Situação", texto: "Todas, Para responder (o comprador perguntou e ninguém respondeu; a mais antiga primeiro), Não lidas (como estão no painel da Shopee) e Tratadas (as que alguém tirou da fila e as de comprador que bloqueou a loja)." },
          { n: 2, titulo: "Atualizar agora", texto: "Busca na Shopee na hora. Com a aba aberta, isso já acontece sozinho a cada minuto." },
          { n: 3, titulo: "Responder", texto: "O comprador espera resposta, e há quanto tempo. A data à direita fica vermelha depois de 12 horas de espera. Resposta automática da loja não conta como resposta." },
          { n: 4, titulo: "Não lidas", texto: "Quantas mensagens estão como não lidas no painel da Shopee. Some quando alguém responde por aqui, marca como tratada ou marca como lida." },
          { n: 5, titulo: "Só abriu o chat", texto: "O comprador abriu o chat pelo anúncio e não escreveu: a Shopee manda só o cartão do produto. Não entra na fila." },
          { n: 6, titulo: "Tratada", texto: "Alguém tirou a conversa da fila, com o motivo. Se o comprador escrever de novo, ela volta sozinha." },
          { n: 7, titulo: "Comprador bloqueou a loja", texto: "A Shopee recusou o envio porque o comprador bloqueou a loja no chat. Sai da fila; volta se ele escrever de novo." },
        ],
      },
      {
        titulo: "A conversa aberta",
        print: { chave: "shopee-conversa", legenda: "A conversa do comprador, com a devolução do mesmo pedido na coluna da direita." },
        itens: [
          { n: 1, titulo: "Devolução do pedido", texto: "Na coluna da direita, com a situação, o responsável (e o Assumir) e o pedido de que a conversa trata. Quando há devolução desse pedido, ela aparece ali e abre com um clique." },
          { n: 2, titulo: "Mensagens", texto: "Como num chat: comprador à esquerda, loja à direita, aviso automático da Shopee no centro. Com a conversa aberta, o sistema busca mensagens novas na Shopee a cada 20 segundos. Foto que o comprador manda aparece em miniatura; pedido, anúncio e figurinha aparecem pelo nome, em itálico." },
          { n: 3, titulo: "Enviar", texto: "Manda a mensagem ao comprador pelo chat da Shopee (até 600 caracteres, o limite da Shopee; o contador mostra quanto cabe). Ctrl+Enter também envia. Enviada, a conversa fica como lida na Shopee. Se a Shopee recusar, o motivo aparece em vermelho acima da caixa e fica ali até você mexer no texto." },
        ],
      },
      {
        titulo: "Tirar a conversa da fila",
        print: { chave: "shopee-conversa-fila", legenda: "Uma conversa que espera resposta: o que o comprador viu e as ações da coluna da direita." },
        itens: [
          { n: 1, titulo: "Anúncio", texto: "O comprador abriu o chat por este anúncio. É o cartão que a Shopee manda sozinha; a pergunta de verdade vem depois." },
          { n: 2, titulo: "Resposta automática da loja", texto: "Mensagem que a Shopee mandou em nome da loja. Não encerra a espera do comprador." },
          { n: 3, titulo: "Marcar como tratada", texto: "Tira a conversa da fila sem responder por aqui: escolha o motivo (respondido no painel da Shopee, não precisa de resposta, resolvido por outro canal, comprador bloqueou a loja). Fica registrado quem marcou e quando, e a conversa fica como lida na Shopee. “Devolver à fila” desfaz." },
          { n: 4, titulo: "Marcar como lida na Shopee", texto: "Tira o “não lida” do painel da Shopee sem mexer na fila daqui." },
        ],
      },
      {
        titulo: "Quando a Shopee recusa a mensagem",
        texto:
          "A Shopee só aceita mensagem enviada por aqui quando o comprador escreveu nos últimos 7 dias, tem pedido nos últimos 30 dias ou tem devolução em andamento. Fora disso a conversa mostra um aviso amarelo acima da caixa; responda pelo painel da Shopee e, se quiser, marque como tratada.\n\nOutras recusas aparecem com o motivo: comprador bloqueou a loja, mais de 5 mensagens seguidas sem resposta dele, a mesma mensagem repetida em 24 horas, texto barrado pela Shopee (telefone, link) ou limite de envio do dia.",
      },
    ],
  },
];
