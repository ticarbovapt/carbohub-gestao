import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// O botão "Escalar para o gestor" — migração 20261225. A aba Escalados saiu do
// Atendimento em 01/12/2026 (mora no Admin → Atendimento → Escalados)
// (docs/atendimento-celula/PLANO.md).
// ⚠️ O `n` de cada item é o número do marcador no print de mesma chave
// (docs-prints/shots_escalados.mjs). Mudou a tela, refaça o print.
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_ESCALADOS: Secao[] = [
  {
    id: "escalados",
    titulo: "Escalar para o gestor",
    rota: "/minha-fila",
    resumo:
      "Quando um atendimento precisa de uma decisão que não é sua — reembolso, aceitar ou contestar uma devolução, ameaça de Procon, caso fora do roteiro —, escale para o gestor em vez de mandar mensagem no WhatsApp. O gestor é avisado, trata o atendimento pela tela normal e marca como resolvido.",
    regras: {
      colaborador: [
        "O botão “Escalar para o gestor” fica no cabeçalho da conversa do WhatsApp (ao lado da lupa e do “Marcar resolvida”), na reclamação e na conversa do Mercado Livre e na devolução e no chat da Shopee.",
        "Escalar pede uma linha dizendo por quê. O atendimento continua no seu nome, ganha a etiqueta roxa “Escalado para o gestor” e sai da sua Minha fila e da sua carga.",
        "Enquanto está escalado, o atendimento NÃO conta nas suas métricas (tempo de resposta, sem resposta, dentro da meta).",
        "Para desfazer enquanto ninguém resolveu, use “Desfazer” na etiqueta roxa do próprio atendimento. Quando o gestor resolve, chega um aviso no sininho com o que foi decidido; clicar nele abre o atendimento.",
      ],
      gestor: [
        "Chega um aviso no sininho (e no celular, se estiver ativado) a cada escalada. A lista do que espera mora no Admin → Atendimento → Escalados, com a bolinha roxa no menu de lá.",
        "Abrir leva à tela do atendimento; trate normalmente (responda, assuma, decida) e marque como resolvido, no Admin ou na própria etiqueta do atendimento. A nota é opcional e vai para quem escalou.",
        "Só o gestor resolve. Aceitar, propor solução, aceitar a proposta do comprador e contestar uma devolução da Shopee aparecem só para o gestor.",
      ],
    },
    blocos: [
      {
        titulo: "O botão",
        print: { chave: "escalar-botao", legenda: "Na devolução da Shopee, o atendente vê “Escalar para o gestor” no lugar das decisões." },
        itens: [
          { n: 1, titulo: "Escalar para o gestor", texto: "Abre um campo para dizer por que precisa do gestor. Ao confirmar, o gestor é avisado." },
        ],
      },
      {
        titulo: "A decisão na devolução da Shopee",
        papel: "gestor",
        print: { chave: "escalado-gestor", legenda: "O gestor vê a etiqueta do escalado e as decisões da devolução.", papel: "gestor" },
        itens: [
          { n: 1, titulo: "Escalado para o gestor", texto: "O motivo, quem escalou e quando." },
          { n: 2, titulo: "Resolver", texto: "Marca o escalado como resolvido, com a decisão." },
          { n: 3, titulo: "Aceitar devolução", texto: "A Shopee reembolsa o comprador. Pede confirmação e não tem volta." },
          { n: 4, titulo: "Propor solução", texto: "Só reembolso (o comprador fica com o produto) ou devolução e reembolso, com o valor proposto. O comprador aceita ou recusa na Shopee." },
          { n: 5, titulo: "Contestar", texto: "Leva a devolução à análise da Shopee: escolha o motivo (a lista vem da Shopee), explique e informe o e-mail de contato. As fotos de prova se mandam pelo painel da Shopee." },
          { titulo: "Aceitar proposta do comprador", texto: "Aparece quando o comprador fez uma contraproposta que espera a loja. Fecha o acordo e não tem volta." },
        ],
      },
    ],
  },
];
