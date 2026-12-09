import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// O botão "Escalar para o gestor" — migração 20261225. A GESTÃO dos escalados
// mora no Admin → Atendimento → Escalados (01/12/2026); aqui fica "Meus
// escalados", com o retorno do gestor (20261270) (docs/atendimento-celula/PLANO.md).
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
        "O botão “Escalar para o gestor” fica no cabeçalho da conversa do WhatsApp (ao lado da lupa e do clipe), na reclamação e na conversa do Mercado Livre e na devolução e no chat da Shopee.",
        "Escalar pede uma linha dizendo por quê. O atendimento continua no seu nome, ganha a etiqueta roxa “Escalado para o gestor” e sai da sua Minha fila e da sua carga.",
        "Enquanto está escalado, o atendimento NÃO conta nas suas métricas (tempo de resposta, sem resposta, dentro da meta).",
        "Para desfazer enquanto ninguém resolveu, use “Desfazer” na etiqueta roxa do próprio atendimento ou em Meus escalados.",
        "Quando o gestor resolve, chega um aviso no sininho; clicar nele abre Meus escalados com aquele escalado no topo e o retorno do gestor em verde.",
        "Em conversa do WhatsApp, a escalada, o retorno do gestor e o desfazer também ficam nos Recados internos da própria conversa — quem abrir a conversa depois vê a história. Recado interno nunca vai para o cliente.",
      ],
      gestor: [
        "Chega um aviso no sininho (e no celular, se estiver ativado) a cada escalada. A lista do que espera mora no Admin → Atendimento → Escalados, com a bolinha roxa no menu de lá.",
        "Abrir leva à tela do atendimento; trate normalmente (responda, assuma, decida) e marque como resolvido, no Admin ou na própria etiqueta do atendimento. O retorno é opcional: quem escalou o lê em Meus escalados e, se for conversa do WhatsApp, nos Recados internos dela.",
        "Meus escalados mostra só o que VOCÊ escalou; a lista de todos é a do Admin.",
        "Só o gestor resolve. Aceitar, propor solução, aceitar a proposta do comprador e contestar uma devolução da Shopee aparecem só para o gestor.",
      ],
    },
    blocos: [
      {
        titulo: "Meus escalados",
        print: { chave: "meus-escalados", legenda: "Menu Atendimento → Meus escalados, aberto pelo aviso de escalado resolvido." },
        itens: [
          { n: 1, titulo: "Aguardando o gestor", texto: "O que você escalou e ninguém resolveu ainda. O número é quantos são." },
          { n: 2, titulo: "Com retorno", texto: "O que o gestor resolveu (ou foi desfeito), do mais recente para o mais antigo." },
          { n: 3, titulo: "Retorno do gestor", texto: "Quem resolveu, quando e o que respondeu. O escalado do aviso aparece no topo, destacado." },
          { n: 4, titulo: "Abrir atendimento", texto: "Leva à conversa, à reclamação ou à devolução para continuar dali." },
        ],
      },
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
