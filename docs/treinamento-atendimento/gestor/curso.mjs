// ─────────────────────────────────────────────────────────────────────────────
// O minicurso "Gestão da célula de atendimento" no Carbo Academy (pedido do
// dono do processo, 02/12/2026: "monta um minicurso para o gestor de atendimento
// saber gestionar… coloca lá no Academy, qualquer coisa já está lá para ensinar").
//
// Mesmo formato e mesmos geradores da trilha dos atendentes (../):
//   TRILHA=gestor node docs/treinamento-atendimento/gerar-sql.mjs > <arquivo>.sql
//   TRILHA=gestor … node docs/treinamento-atendimento/gerar-videos.mjs <saida>
// ⚠️ Fiel às telas do Admin → Atendimento (apps/admin/src/docs/secoes/atendimento.ts):
//    mudou a tela ou a regra, revise a leitura e a questão que falam dela.
// ─────────────────────────────────────────────────────────────────────────────

export const CURSO = {
  chave: "gestao-celula-atendimento",
  titulo: "Gestão da célula de atendimento",
  descricao:
    "Para quem lidera a célula de atendimento e pós-venda: a rotina do gestor, equipe, escala e distribuição, o dia a dia no Ao vivo, como ler os números sem se enganar, e como desenvolver cada pessoa com monitoria e 1:1.\n" +
    "Cada módulo tem vídeo, leitura para consulta e exercício com casos de gestão. A prova final pede nota 80.",
  publico: "equipe",
  modulos: [
    {
      titulo: "O papel do gestor",
      aulas: [
        { tipo: "video", video: "g01-rotina", titulo: "A rotina do gestor da célula",
          descricao: "O que olhar ao começar o dia, toda segunda e todo mês — e o que nasce desligado." },
        { tipo: "leitura", leitura: "rotina", titulo: "Leitura: a rotina e os interruptores",
          descricao: "O checklist do dia, da semana e do mês, e a ordem para ligar cada automação." },
        { tipo: "exercicio", exercicio: "rotina", titulo: "Exercício: o que você faz primeiro" },
      ],
    },
    {
      titulo: "Equipe, escala e distribuição",
      aulas: [
        { tipo: "video", video: "g02-equipe", titulo: "Equipe e distribuição",
          descricao: "Filas, papel, limite de abertos, pausa, ausência, escala, rodízio e redistribuir." },
        { tipo: "video", video: "g03-dimensionamento", titulo: "Quantas pessoas a célula precisa",
          descricao: "A grade de dimensionamento: chegadas, minutos por atendimento, ocupação e escala." },
        { tipo: "leitura", leitura: "equipe", titulo: "Leitura: equipe, escala e distribuição" },
        { tipo: "exercicio", exercicio: "equipe", titulo: "Exercício: montar e mexer na equipe" },
      ],
    },
    {
      titulo: "O dia: Ao vivo, alertas e escalados",
      aulas: [
        { tipo: "video", video: "g04-ao-vivo", titulo: "Ao vivo, alertas e escalados",
          descricao: "Quem espera agora, com quem, o alerta de risco e o que o atendente escalou para você." },
        { tipo: "leitura", leitura: "dia", titulo: "Leitura: o dia a dia do gestor" },
        { tipo: "exercicio", exercicio: "dia", titulo: "Exercício: decisões do dia" },
      ],
    },
    {
      titulo: "Ler os números sem se enganar",
      aulas: [
        { tipo: "video", video: "g05-numeros", titulo: "Painel da célula, metas, CSAT e motivos",
          descricao: "O que cada número mede, as armadilhas e como cobrar com justiça." },
        { tipo: "leitura", leitura: "numeros", titulo: "Leitura: as definições dos números" },
        { tipo: "exercicio", exercicio: "numeros", titulo: "Exercício: o que o número quer dizer" },
      ],
    },
    {
      titulo: "Desenvolver a equipe",
      aulas: [
        { tipo: "video", video: "g06-pessoas", titulo: "Monitoria, contestação e 1:1",
          descricao: "Avaliar com o checklist, responder contestação e conduzir o 1:1 com números e combinados." },
        { tipo: "leitura", leitura: "pessoas", titulo: "Leitura: monitoria e 1:1" },
        { tipo: "exercicio", exercicio: "prova", titulo: "Prova final" },
      ],
    },
  ],
};
