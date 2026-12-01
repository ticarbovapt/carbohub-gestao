import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Minha fila (/minha-fila) — Etapa 2 da célula (docs/atendimento-celula/PLANO.md).
// ⚠️ O `n` de cada item é o número do marcador no print `minha-fila`
// (docs-prints/shots_minhafila.mjs). Mudou a tela, refaça o print.
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_MINHA_FILA: Secao[] = [
  {
    id: "minha-fila",
    titulo: "Minha fila",
    rota: "/minha-fila",
    resumo:
      "O que está com você agora: as conversas do WhatsApp em que você é o responsável, o Mercado Livre e a Shopee que esperam a sua resposta e os casos de pós-venda abertos no seu nome, com quem espera há mais tempo primeiro. É também onde você pausa o recebimento de atendimentos novos.",
    regras: {
      colaborador: [
        "Fica no menu, em Cliente, logo acima de Conversas.",
        "Quando a distribuição automática está ligada (o gestor liga no Admin), conversa e caso novos chegam aqui sozinhos, um de cada vez entre quem está disponível.",
        "Quem é ATENDENTE da equipe e responde uma conversa sem dono (WhatsApp ou Mercado Livre), ou abre um caso, vira o responsável. Gestor e líder não: responder não muda o dono.",
        "Quem monta a equipe, as filas e as ausências é o gestor, no Admin. Se você não está na equipe, a tela diz isso.",
      ],
      gestor: [
        "Mostra o que está com VOCÊ, como para qualquer atendente. A equipe inteira, a distribuição e o “Redistribuir abertos” ficam no Admin, em Atendimento → Equipe.",
        "Quando a distribuição automática está ligada, conversa e caso novos chegam às pessoas da equipe sozinhos. O Líder só recebe quando nenhum atendente pode.",
      ],
    },
    blocos: [
      {
        titulo: "A tela",
        print: { chave: "minha-fila", legenda: "A Minha fila de quem está recebendo: conversas esperando resposta, o Mercado Livre e os casos de pós-venda." },
        itens: [
          { n: 1, titulo: "Pausar / Voltar a receber", texto: "Pausado, você não recebe atendimento novo; o que já está com você continua com você. Use para o almoço ou uma reunião, e clique em Voltar a receber quando terminar. Folga, férias e atestado não são pausa: o gestor registra no Admin." },
          { n: 2, titulo: "Situação", texto: "Recebendo, Pausado (com o horário em que pausou), Fora do horário (fora da sua escala), a ausência registrada pelo gestor (até quando) ou Fora da equipe do atendimento. Se o gestor marcou a sua escala, os dias e o horário aparecem ao lado. Fora do horário você não recebe atendimento novo; o que já está com você continua com você." },
          { n: 3, titulo: "Abertos", texto: "Quantos atendimentos estão com você e o seu limite. Chegou ao limite, a distribuição para de mandar para você até algum ser resolvido." },
          { n: 4, titulo: "Esperando resposta", texto: "Quantas das suas conversas têm o cliente esperando que alguém escreva." },
          { n: 5, titulo: "Conversa", texto: "Cada linha abre a conversa nas Conversas. As que esperam resposta vêm primeiro, a mais antiga no topo, com há quanto tempo o cliente espera." },
          { n: 6, titulo: "Caso de pós-venda", texto: "Cliente, pedido, tipo do caso e o passo em que ele está. A linha abre o pedido no Pós-venda." },
          { n: 7, titulo: "Aguardando", texto: "O caso está esperando o cliente ou um terceiro (transportadora, Financeiro). Ele não conta no seu limite enquanto espera." },
          { n: 8, titulo: "Mercado Livre", texto: "Reclamações do Mercado Livre que esperam o vendedor e conversas de pedido em que o comprador escreveu por último, com você. A reclamação mostra o prazo do Mercado Livre; a conversa, há quanto tempo o comprador espera. A seção só aparece quando há algo. A linha abre na tela do Mercado Livre." },
          { n: 9, titulo: "Shopee", texto: "Devoluções que esperam o vendedor e conversas em que o comprador escreveu por último, com você. A linha abre na tela da Shopee." },
        ],
      },
      {
        titulo: "Monitoria esperando ciência",
        texto: "Quando a gestão avalia um atendimento seu e você ainda não deu ciência, aparece uma faixa no topo da Minha fila. Ela leva a Minhas monitorias.",
      },
      {
        titulo: "Quando você fica ausente",
        texto:
          "Com a distribuição ligada, no dia em que começa uma ausência registrada pelo gestor (folga, férias, atestado) os seus casos abertos e as conversas em que o cliente espera resposta vão para quem está disponível. A conversa em que você está aguardando o cliente fica com você. O gestor também pode redistribuir tudo o que está com você a qualquer momento.",
      },
    ],
  },
  {
    id: "minhas-monitorias",
    titulo: "Minhas monitorias",
    rota: "/monitoria",
    resumo:
      "As avaliações de qualidade dos seus atendimentos. Toda semana a gestão sorteia alguns atendimentos que você encerrou (conversas que você resolveu e casos de pós-venda que você encerrou), lê e avalia por um checklist. Aqui você vê a nota, o que foi bem, o que faltou, e dá ciência.",
    regras: {
      colaborador: [
        "Fica no menu, em Acompanhamento.",
        "Só aparecem as JÁ avaliadas, e só as suas. O que foi sorteado e ainda não foi avaliado não aparece.",
      ],
      gestor: [
        "Mostra só as SUAS avaliações, como para qualquer atendente. O sorteio, a avaliação e o checklist ficam no Admin, em Atendimento → Monitoria.",
      ],
    },
    blocos: [
      {
        titulo: "A lista",
        print: { chave: "minhas-monitorias", legenda: "Quatro avaliações, uma ainda esperando ciência." },
        itens: [
          { n: 1, titulo: "Média das últimas 4 semanas", texto: "A média das notas das avaliações das últimas quatro semanas. Verde a partir de 90, amarela de 70 a 89, vermelha abaixo de 70." },
          { n: 2, titulo: "Esperando sua ciência", texto: "Quantas avaliações você ainda não leu e confirmou." },
          { n: 3, titulo: "Avaliação", texto: "O cliente, a semana e quando o atendimento foi encerrado. Clique para abrir. As que esperam ciência vêm primeiro." },
          { n: 4, titulo: "Dar ciência", texto: "Ainda não confirmada. Depois de confirmar, vira “Ciente”." },
          { n: 5, titulo: "Falha crítica", texto: "O triângulo diz que um critério crítico (informação errada, por exemplo) recebeu “Não”, e isso zera a nota." },
        ],
      },
      {
        titulo: "A avaliação aberta",
        print: { chave: "minhas-monitorias-item", legenda: "A conversa avaliada à esquerda, a avaliação à direita." },
        itens: [
          { n: 1, titulo: "O atendimento", texto: "A conversa como ela estava quando você a resolveu, ou o passo a passo do caso de pós-venda." },
          { n: 2, titulo: "Nota", texto: "O peso dos critérios com “Sim” dividido pelo peso dos “Sim” e “Não”, vezes 100. “N/A” (não se aplica) fica fora da conta." },
          { n: 3, titulo: "Critério com “Não”", texto: "Logo abaixo vem o que faltou, escrito por quem avaliou." },
          { n: 4, titulo: "Comentário", texto: "O retorno de quem avaliou." },
          { n: 5, titulo: "Sua resposta", texto: "Opcional: uma dúvida, uma explicação ou um combinado. Vai junto com a ciência e quem avaliou lê no Admin." },
          { n: 6, titulo: "Dar ciência", texto: "Confirma que você leu. Se a gestão reavaliar depois, a avaliação volta a pedir ciência." },
        ],
      },
    ],
  },
];
