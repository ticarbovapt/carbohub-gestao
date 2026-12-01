import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Escalados (/escalados) e o botão "Escalar para o gestor" — migração 20261225
// (docs/atendimento-celula/PLANO.md).
// ⚠️ O `n` de cada item é o número do marcador no print de mesma chave
// (docs-prints/shots_escalados.mjs). Mudou a tela, refaça o print.
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_ESCALADOS: Secao[] = [
  {
    id: "escalados",
    titulo: "Escalar para o gestor",
    rota: "/escalados",
    resumo:
      "Quando um atendimento precisa de uma decisão que não é sua — reembolso, aceitar ou contestar uma devolução, ameaça de Procon, caso fora do roteiro —, escale para o gestor em vez de mandar mensagem no WhatsApp. O gestor é avisado, trata o atendimento pela tela normal e marca como resolvido.",
    regras: {
      colaborador: [
        "O botão “Escalar para o gestor” fica no cabeçalho da conversa do WhatsApp (ao lado da lupa e do “Marcar resolvida”), na reclamação e na conversa do Mercado Livre e na devolução e no chat da Shopee.",
        "Escalar pede uma linha dizendo por quê. O atendimento continua no seu nome, ganha a etiqueta roxa “Escalado para o gestor” e sai da sua Minha fila e da sua carga.",
        "Enquanto está escalado, o atendimento NÃO conta nas suas métricas (tempo de resposta, sem resposta, dentro da meta).",
        "Você vê os seus em Escalados e pode desfazer enquanto ninguém resolveu. Quando o gestor resolve, chega um aviso no sininho com o que foi decidido.",
      ],
      gestor: [
        "Chega um aviso no sininho (e no celular, se estiver ativado) a cada escalada, e a bolinha roxa do menu Escalados mostra quantas esperam.",
        "Abrir leva à tela do atendimento; trate normalmente (responda, assuma, decida) e marque como resolvido, aqui ou na própria etiqueta do atendimento. A nota é opcional e vai para quem escalou.",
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
        titulo: "A aba Escalados",
        print: { chave: "escalados", legenda: "Aguardando: o que ainda espera o gestor, o mais antigo primeiro." },
        itens: [
          { n: 1, titulo: "Aguardando e Resolvidos", texto: "Aguardando mostra o que ainda espera; Resolvidos, o que o gestor resolveu (com a decisão) ou foi desfeito. O gestor vê de todos; o atendente, os que escalou." },
          { n: 2, titulo: "O motivo", texto: "O que o atendente escreveu ao escalar." },
          { n: 3, titulo: "Quem e quando", texto: "Quem escalou e há quanto tempo espera." },
          { n: 4, titulo: "Abrir", texto: "Vai para a tela do atendimento (a conversa, a reclamação ou a devolução)." },
          { n: 5, titulo: "Resolver", texto: "Só gestor. Pede a decisão (opcional) e avisa quem escalou.", papel: "gestor" },
          { n: 6, titulo: "Desfazer", texto: "Quem escalou (ou o gestor) desfaz enquanto está aguardando: o atendimento volta para a fila de quem escalou." },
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
