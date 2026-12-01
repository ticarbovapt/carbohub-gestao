// ─────────────────────────────────────────────────────────────────────────────
// A TRILHA "Atendimento e pós-venda CarboZé" no Carbo Academy: módulos e aulas,
// na ordem em que se fazem. Cada aula aponta o conteúdo:
//   video     → roteiros.mjs (o MP4 que `gerar-videos.mjs` gera; sobe pelo editor)
//   leitura   → leituras.mjs
//   exercicio → questoes.mjs
// `gerar-sql.mjs` transforma isto no SQL que cria o curso (ids FIXOS: rodar de
// novo não duplica).
// ─────────────────────────────────────────────────────────────────────────────

export const CURSO = {
  chave: "atendimento-posvenda-carboze",
  titulo: "Atendimento e pós-venda CarboZé",
  descricao:
    "A trilha da célula de atendimento: como o trabalho chega, a janela de 24 horas, tipificar o caso certo e conduzir cada tipo pelo fluxo do pós-venda, até o reembolso pelo Financeiro.\n" +
    "Cada módulo tem vídeo com um caso, leitura para consulta e exercício com casos simulados. A prova final pede nota 80.",
  publico: "equipe",
  modulos: [
    {
      titulo: "Começando na célula",
      aulas: [
        { tipo: "video", video: "01-bem-vindo", titulo: "Bem-vindo à célula de atendimento",
          descricao: "Os três números, a Minha fila, pausar, o limite de atendimentos, a janela de 24 horas e quando escalar." },
        { tipo: "video", video: "02-atendimento-completo", titulo: "Um atendimento do começo ao fim",
          descricao: "Um caso fictício de produto faltante, da primeira mensagem ao Resolver com motivo." },
        { tipo: "leitura", leitura: "celula", titulo: "Leitura: como a célula funciona",
          descricao: "As regras do dia a dia para consultar: números, Minha fila, janela, situações da conversa e escalar." },
        { tipo: "exercicio", exercicio: "conversas", titulo: "Exercício: conversas no WhatsApp" },
      ],
    },
    {
      titulo: "Tipificar certo",
      aulas: [
        { tipo: "video", video: "03-tipificar", titulo: "O tipo é o problema, não o pedido",
          descricao: "Os pares que mais se confundem: avaria ou defeito, faltante ou errado, os três “não chegou”, e quando é arrependimento." },
        { tipo: "leitura", leitura: "tipificacao", titulo: "Leitura: tabela de tipificação",
          descricao: "Os nove tipos, o sinal que decide cada um, os prazos e o que o cliente pode escolher." },
        { tipo: "exercicio", exercicio: "tipificacao", titulo: "Exercício: tipificação que chegou errada" },
      ],
    },
    {
      titulo: "Conduzir o caso pelo fluxo",
      aulas: [
        { tipo: "leitura", leitura: "fluxos", titulo: "Leitura: os fluxos do pós-venda",
          descricao: "Todos os fluxos, para estudar e consultar durante os exercícios." },
        { tipo: "video", video: "04-caso-avaria", titulo: "Lendo o fluxo: um caso de avaria",
          descricao: "Passo a passo no fluxo de avaria, com as mensagens prontas de cada passo." },
        { tipo: "video", video: "05-caso-arrependimento", titulo: "O arrependimento que era defeito",
          descricao: "Por que o arrependimento fora do prazo não termina sempre em recusa." },
        { tipo: "video", video: "06-caso-nao-recebido", titulo: "Entregue e não recebido",
          descricao: "Comprovante, portaria e vizinhos, reclamação e a escolha do cliente." },
        { tipo: "video", video: "07-reembolso", titulo: "Reembolso: o caminho pelo Financeiro",
          descricao: "Pedir, esperar o Financeiro e mandar o comprovante." },
        { tipo: "exercicio", exercicio: "casos", titulo: "Exercício: casos simulados — como seguir" },
      ],
    },
    {
      titulo: "Mercado Livre e Shopee",
      aulas: [
        { tipo: "video", video: "08-marketplaces", titulo: "Mercado Livre e Shopee",
          descricao: "Reclamação, prazo e destinos no Mercado Livre; devolução e decisões na Shopee." },
        { tipo: "leitura", leitura: "marketplaces", titulo: "Leitura: Mercado Livre e Shopee" },
        { tipo: "exercicio", exercicio: "marketplaces", titulo: "Exercício: Mercado Livre e Shopee" },
      ],
    },
    {
      titulo: "Qualidade e prova final",
      aulas: [
        { tipo: "video", video: "09-qualidade", titulo: "Como o seu atendimento é acompanhado",
          descricao: "Monitoria semanal, a nota do cliente e o 1:1 com a gestão." },
        { tipo: "leitura", leitura: "checklist", titulo: "Leitura: o checklist do bom atendimento" },
        { tipo: "exercicio", exercicio: "prova", titulo: "Prova final" },
      ],
    },
  ],
};
