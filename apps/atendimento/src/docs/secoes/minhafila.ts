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
      "O que está com você agora: as conversas do WhatsApp em que você é o responsável e os casos de pós-venda abertos no seu nome, com quem espera há mais tempo primeiro. É também onde você pausa o recebimento de atendimentos novos.",
    regras: {
      colaborador: [
        "Fica no menu, em Cliente, logo acima de Conversas.",
        "Quando a distribuição automática está ligada (o gestor liga no Admin), conversa e caso novos chegam aqui sozinhos, um de cada vez entre quem está disponível.",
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
        print: { chave: "minha-fila", legenda: "A Minha fila de quem está recebendo: duas conversas esperando resposta e dois casos de pós-venda." },
        itens: [
          { n: 1, titulo: "Pausar / Voltar a receber", texto: "Pausado, você não recebe atendimento novo; o que já está com você continua com você. Use para o almoço ou uma reunião, e clique em Voltar a receber quando terminar. Folga, férias e atestado não são pausa: o gestor registra no Admin." },
          { n: 2, titulo: "Situação", texto: "Recebendo, Pausado (com o horário em que pausou), a ausência registrada pelo gestor (até quando) ou Fora da equipe do atendimento." },
          { n: 3, titulo: "Abertos", texto: "Quantos atendimentos estão com você e o seu limite. Chegou ao limite, a distribuição para de mandar para você até algum ser resolvido." },
          { n: 4, titulo: "Esperando resposta", texto: "Quantas das suas conversas têm o cliente esperando que alguém escreva." },
          { n: 5, titulo: "Conversa", texto: "Cada linha abre a conversa nas Conversas. As que esperam resposta vêm primeiro, a mais antiga no topo, com há quanto tempo o cliente espera." },
          { n: 6, titulo: "Caso de pós-venda", texto: "Cliente, pedido, tipo do caso e o passo em que ele está. A linha abre o pedido no Pós-venda." },
          { n: 7, titulo: "Aguardando", texto: "O caso está esperando o cliente ou um terceiro (transportadora, Financeiro). Ele não conta no seu limite enquanto espera." },
        ],
      },
      {
        titulo: "Quando você fica ausente",
        texto:
          "Com a distribuição ligada, no dia em que começa uma ausência registrada pelo gestor (folga, férias, atestado) os seus casos abertos e as conversas em que o cliente espera resposta vão para quem está disponível. A conversa em que você está aguardando o cliente fica com você. O gestor também pode redistribuir tudo o que está com você a qualquer momento.",
      },
    ],
  },
];
