import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Pós-venda (/pos-venda), o pedido aberto com o caso e o Painel do pós-venda.
// ⚠️ O `n` de cada item é o número do marcador no print
// (docs-prints/shots_posvenda.mjs). Mudou a tela, refaça o print.
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_POSVENDA: Secao[] = [
  {
    id: "pos-venda",
    titulo: "Pós-venda",
    rota: "/pos-venda",
    resumo:
      "Todos os pedidos da loja própria depois da venda: o que precisa de alguém agora, os casos em andamento e a consulta de qualquer pedido. São três abas: Todos os pedidos, Para tratar e Casos abertos.",
    regras: {
      colaborador: [
        "Você vê todos os pedidos e todos os casos, não só os seus.",
        "Quem é atendente da equipe e abre um caso vira o responsável por ele.",
        "Pedido do Mercado Livre Full não aparece aqui: o pós-venda dele é do Mercado Livre.",
      ],
      gestor: [
        "Caso aberto por gestor nasce sem responsável, para alguém da equipe pegar.",
        "Em oferta por atraso com o pedido ainda no prazo, só o gestor registra a escolha do cliente.",
      ],
    },
    blocos: [
      {
        titulo: "Para tratar",
        texto: "A fila do que pede ação agora, de qualquer data. Pedido dentro do prazo do centro de distribuição, pedido de canal que o pós-venda não atende e reclamação já respondida sem retorno do cliente ficam fora do contador.",
        print: { chave: "posvenda", legenda: "A aba Para tratar." },
        itens: [
          { n: 1, titulo: "Abas", texto: "Todos os pedidos (a consulta), Para tratar (a fila) e Casos abertos. O número em vermelho é quanto há para tratar." },
          { n: 2, titulo: "Cliente espera resposta", texto: "O cliente reclamou no WhatsApp e ainda não teve resposta de uma pessoa. É o que se atende primeiro." },
          { n: 3, titulo: "Precisamos agir", texto: "Problema de entrega confirmado (avaria, extravio, devolução, parado, atrasado, etiqueta vencida ou cancelada) ou reclamação já respondida em que o cliente voltou a escrever." },
          { n: 4, titulo: "Aguardando", texto: "Não depende de nós agora: está com a transportadora, tem reenvio a caminho, ou respondemos e o cliente não voltou há 7 dias. Se o cliente escrever, o pedido volta para a fila." },
          { n: 5, titulo: "Fora da fila", texto: "Quantos pedidos ainda estão no prazo do centro de distribuição (5 dias úteis depois da compra) e quantos são de outros canais. Eles não entram na conta." },
          { n: 6, titulo: "Motivos", texto: "Um cartão por motivo. Clique para ver só aquele. Risco reúne quem citou Procon, Reclame Aqui, polícia ou redes sociais." },
          { n: 7, titulo: "Ordenar", texto: "“Mais urgente” põe o risco em cima, depois o prazo de resposta que vence antes, depois o mais antigo." },
          { n: 8, titulo: "Antigas", texto: "Reclamações com mais de 30 dias sem caso. Ficam fora da lista até você clicar aqui." },
          { n: 9, titulo: "Linha", texto: "Cliente, pedido, canal e data da compra; ao lado, o que aconteceu e há quanto tempo. O balão mostra o assunto da reclamação no WhatsApp. Clique para abrir o pedido." },
          { n: 10, titulo: "Responder", texto: "O prazo da primeira resposta: 24 horas em dias úteis desde a reclamação. Em vermelho, já passou. “Respondida” quando alguém já respondeu." },
          { n: 11, titulo: "Acompanhamento", texto: "Abre o Painel do pós-venda." },
          { n: 12, titulo: "Mais", texto: "Os fluxos de atendimento e a planilha do que está na tela." },
        ],
      },
      {
        titulo: "Todos os pedidos",
        texto: "A consulta de qualquer pedido, com ou sem problema, entregue ou não. É a aba que abre primeiro.",
        print: { chave: "posvenda-todos", legenda: "A aba Todos os pedidos, numa semana." },
        itens: [
          { n: 1, titulo: "Busca", texto: "Cliente, telefone, número do pedido, rastreio ou nota fiscal." },
          { n: 2, titulo: "Período", texto: "As setas andam uma semana, de domingo a sábado. O campo ao lado troca para mês ou período livre." },
          { n: 3, titulo: "Filtros", texto: "Situação (com problema, em andamento, entregue, cancelado), caso e canal." },
          { n: 4, titulo: "Linha", texto: "Clique para abrir o pedido. A lista vem em páginas de 50, numeradas no rodapé." },
          { n: 5, titulo: "Situação", texto: "A etapa do pedido e, quando houver, o problema e o caso." },
        ],
      },
      {
        titulo: "Casos abertos",
        texto: "Os casos em andamento, de qualquer data.",
        print: { chave: "posvenda-casos", legenda: "A aba Casos abertos, vista por quem coordena." },
        itens: [
          { n: 1, titulo: "Comigo", texto: "Os casos em que você é o responsável." },
          { n: 2, titulo: "Sem responsável", texto: "Casos que ninguém pegou. Em vermelho quando há algum." },
          { n: 3, titulo: "Aguardando", texto: "Casos esperando o cliente, um terceiro (transportadora) ou o Financeiro." },
          { n: 4, titulo: "Tipo", texto: "Filtra pelo tipo do caso." },
          { n: 5, titulo: "Linha", texto: "Cliente e pedido, o tipo do caso e o passo em que ele está. Clique para abrir." },
          { n: 6, titulo: "Estado", texto: "Em atendimento, Aguardando cliente ou Aguardando terceiro. Quem muda é o responsável, dentro do caso." },
          { n: 7, titulo: "Cliente respondeu", texto: "O caso esperava o cliente e ele escreveu no WhatsApp." },
          { n: 8, titulo: "Pegar", texto: "Coloca o caso no seu nome." },
          { n: 9, titulo: "Prazo", texto: "Em faltante, avaria, defeito e produto errado, quantos dias faltam dos 30 que a lei dá para resolver." },
        ],
      },
    ],
  },
  {
    id: "pos-venda-caso",
    titulo: "O pedido aberto e o caso",
    rota: "/pos-venda",
    resumo:
      "Ao clicar num pedido, ele abre com tudo o que se sabe: o caso e o seu roteiro no centro, e ao lado o cliente, a reclamação, o pedido, a entrega e as anotações. O caso conduz passo a passo até o desfecho: reenvio, troca, reembolso ou recusa justificada.",
    blocos: [
      {
        titulo: "Abrir um caso",
        texto: "Pedido sem caso mostra os tipos de problema. O caso também pode ser aberto de dentro da conversa, no cartão Pós-venda.",
        print: { chave: "posvenda-abrir-caso", legenda: "Um pedido sem caso, com a reclamação da cliente ao lado." },
        itens: [
          { n: 1, titulo: "Tipo do problema", texto: "Clique no tipo para abrir o caso no primeiro passo do roteiro dele." },
          { n: 2, titulo: "Cliente reclamou disso", texto: "O tipo que combina com o assunto da reclamação no WhatsApp vem primeiro e marcado." },
          { n: 3, titulo: "Compensação / reembolso avulso", texto: "Para o cliente que pagou sem o desconto, foi cobrado a mais ou vai receber uma cortesia. Serve também para anotar um reembolso que já foi feito por fora." },
          { n: 4, titulo: "Fluxos", texto: "Abre os desenhos dos fluxos de atendimento." },
          { n: 5, titulo: "Reclamação no WhatsApp", texto: "O que o cliente escreveu e os assuntos identificados. “Abrir” leva à conversa." },
        ],
      },
      {
        titulo: "Falar com o cliente",
        texto: "No bloco Cliente do pedido aberto. Se o cliente já tem conversa, o botão “Conversa” abre a conversa dele, de preferência a do CarboZé SAC. Se ele nunca conversou com a gente, aparece “Chamar no WhatsApp”.",
        print: { chave: "posvenda-chamar", legenda: "Um cliente que nunca conversou com a gente." },
        itens: [
          { n: 1, titulo: "Chamar no WhatsApp", texto: "Mostra a mensagem que vai sair e pede a confirmação. A mensagem é o modelo de retomada, enviado pelo CarboZé SAC. A conversa abre quando o cliente responder." },
          { titulo: "Limites", texto: "O mesmo cliente recebe o modelo no máximo uma vez a cada 24 horas. Quem está em “Não contatar” não recebe: no lugar do botão aparece “Não contatar”." },
        ],
      },
      {
        titulo: "O caso em andamento",
        print: { chave: "posvenda-pedido", legenda: "Um caso de “Entregue e não recebido” no terceiro passo." },
        itens: [
          { n: 1, titulo: "Situação do pedido", texto: "O problema de entrega e, ao lado, o assunto da reclamação." },
          { n: 2, titulo: "Tipo do caso", texto: "O tipo e o artigo do Código de Defesa do Consumidor que se aplica." },
          { n: 3, titulo: "Voltar passo", texto: "Desfaz a última resposta do roteiro. Se havia um pedido de reembolso ainda não pago, ele é cancelado." },
          { n: 4, titulo: "Mais ações", texto: "Ver o fluxo, cliente não respondeu, aberto por engano. Veja “O menu do caso”, abaixo." },
          { n: 5, titulo: "Responsável", texto: "Quem cuida do caso. Troque aqui para passar a outra pessoa." },
          { n: 6, titulo: "Estado", texto: "Em atendimento, Aguardando cliente ou Aguardando terceiro. Volta sozinho para Em atendimento quando o caso anda." },
          { n: 7, titulo: "Anexos", texto: "Fotos, vídeos e documentos anexados pela conversa. Clique para ampliar; o × tira do caso sem apagar da conversa." },
          { n: 8, titulo: "Histórico", texto: "Cada passo respondido, com o que foi informado, quem respondeu e quando." },
          { n: 9, titulo: "Passo atual", texto: "A pergunta ou a tarefa de agora. Quando o passo tem uma mensagem pronta, ela aparece aqui para copiar." },
          { n: 10, titulo: "Resposta", texto: "A resposta leva o caso ao próximo passo ou ao desfecho." },
          { n: 11, titulo: "Conversa", texto: "Abre a conversa do cliente no WhatsApp." },
          { n: 12, titulo: "Reclamação", texto: "A reclamação que o cliente fez no WhatsApp." },
          { n: 13, titulo: "Esteira", texto: "Abre o pedido na Esteira do On-line." },
          { n: 14, titulo: "Anotações anteriores", texto: "As tratativas escritas à mão antes de existir o caso." },
        ],
      },
      {
        titulo: "O menu do caso",
        print: { chave: "posvenda-caso-menu", legenda: "O menu de mais ações do caso." },
        itens: [
          { n: 1, titulo: "Ver o fluxo deste caso", texto: "Abre o desenho do fluxo na página do passo atual, com “O caso está aqui”." },
          { n: 2, titulo: "Cliente não respondeu", texto: "Encerra o caso porque o cliente parou de responder." },
          { n: 3, titulo: "Aberto por engano", texto: "Cancela o caso. Ele não conta nos números." },
          { titulo: "O original foi entregue", texto: "Aparece quando o caso está no passo de enviar o reenvio ou a troca. Encerra como resolvido sem reenviar, e o reenvio que ainda não tinha etiqueta sai do quadro de Reenvios." },
        ],
      },
      {
        titulo: "Pedir o reembolso",
        texto: "Quem paga o reembolso é o Financeiro. O atendente pede aqui, o caso espera, e depois de pago o atendente envia o comprovante ao cliente.",
        print: { chave: "posvenda-reembolso", legenda: "O passo de pedir o reembolso, num pedido da PayT." },
        itens: [
          { n: 1, titulo: "Passo", texto: "Reembolso integral ou parcial, conforme o caminho do roteiro." },
          { n: 2, titulo: "Prazo da PayT", texto: "Só em pedido da PayT. O estorno sai por Pix até 89 dias depois da compra e por cartão até 180 dias. Em amarelo, o prazo do Pix venceu ou vence em até 7 dias. Em vermelho, o do cartão também passou e o reembolso é feito por fora." },
          { n: 3, titulo: "Valor", texto: "Quanto devolver, com o frete quando for o caso." },
          { n: 4, titulo: "Como devolver", texto: "Pix, estorno na plataforma ou transferência." },
          { n: 5, titulo: "Chave Pix ou dados bancários", texto: "O que o Financeiro precisa para pagar." },
          { n: 6, titulo: "Enviar ao Financeiro", texto: "O pedido aparece em Finanças, em Reembolsos. O caso fica em “Aguardando Financeiro” até o pagamento ou a devolução do pedido com o motivo." },
          { titulo: "Depois de pago", texto: "O caso volta para você no passo de enviar o comprovante. “Enviar pelo WhatsApp” manda o arquivo ao cliente; “Já enviei por outro meio” encerra sem enviar. O estorno na PayT é pedido à mão no painel da PayT." },
        ],
      },
    ],
  },
  {
    id: "pos-venda-painel",
    titulo: "Painel do pós-venda",
    rota: "/pos-venda/acompanhamento",
    resumo: "Os números do pós-venda no mês ou num período: casos, tempo até resolver, reembolsos e reclamações.",
    blocos: [
      {
        print: { chave: "posvenda-painel", legenda: "O painel de um mês." },
        itens: [
          { n: 1, titulo: "Período", texto: "Mês, com as setas, ou um período livre." },
          { n: 2, titulo: "Casos abertos agora", texto: "Quantos estão em andamento neste momento, quantos passaram do prazo e há quanto tempo está o mais antigo." },
          { n: 3, titulo: "Tempo até resolver", texto: "A mediana dos casos encerrados no período e em quanto tempo 9 de cada 10 foram resolvidos." },
          { n: 4, titulo: "Resolvidos no prazo", texto: "Dos casos de faltante, avaria, defeito e produto errado, quantos foram resolvidos em até 30 dias." },
          { n: 5, titulo: "Reembolsado", texto: "A soma dos reembolsos dos casos encerrados no período." },
          { n: 6, titulo: "Reclamações sem caso", texto: "Clientes que reclamaram no WhatsApp e não têm caso aberto. É a lista de trabalho, mais abaixo na tela." },
          { n: 7, titulo: "Por tipo", texto: "Para cada tipo de caso: abertos, encerrados, como foram resolvidos, quanto foi reembolsado e o tempo." },
          { n: 8, titulo: "Desfechos", texto: "Como os casos do período terminaram." },
        ],
      },
    ],
  },
];
