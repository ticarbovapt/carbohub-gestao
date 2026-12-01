import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Documentação do Carbo Admin — Atendimento → Equipe (`/atendimento/equipe`).
// Plano da célula: docs/atendimento-celula/PLANO.md (Etapa 1).
//
// ⚠️ O `n` de cada item é o MESMO marcador do print (`chave`), medido pelo
// harness (docs-prints/shots_atendimento.mjs). Mudou a tela: refaça o print.
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_ATENDIMENTO: Secao[] = [
  {
    id: "atendimento-equipe",
    titulo: "Equipe do atendimento",
    rota: "/atendimento/equipe",
    resumo:
      "Quem faz parte da célula de atendimento e pós-venda: em quais filas cada pessoa atende, quem é líder, o limite de conversas abertas, quem está pausado e as ausências (folga, férias, atestado). É daqui também que se liga a distribuição automática: conversa e caso sem dono ganham dono pelo rodízio entre quem está disponível. Os atendentes não veem esta tela: ela só existe no Admin.",
    regras: {
      colaborador: ["Quem tem o Admin vê e altera a equipe inteira."],
      gestor: ["Vê exatamente a mesma tela de quem tem o Admin."],
    },
    blocos: [
      {
        titulo: "A tela",
        print: { chave: "atend-equipe", legenda: "A equipe com uma líder, um atendente disponível, uma de atestado e um pausado." },
        itens: [
          { n: 1, titulo: "Adicionar à equipe", texto: "Coloca alguém na célula. Só aparece quem tem o app Atendimento liberado (TI → Usuários). Quem já foi da equipe e saiu também aparece, para voltar." },
          { n: 2, titulo: "Filas", texto: "De onde vem o trabalho: o WhatsApp do CarboZé SAC e os casos de pós-venda (Mercado Livre e Shopee entram aqui depois). Cada cartão diz quantas pessoas atendem aquela fila e quantas estão disponíveis agora. Fica vermelho quando ninguém está disponível. Clique no nome da fila para ver só a equipe dela; clique de novo para voltar." },
          { n: 11, titulo: "Distribuição automática", texto: "Ligada, todo atendimento novo da fila ganha dono sozinho, em até um minuto: conversa do SAC esperando resposta e caso de pós-venda sem responsável. Só conta o que chegar DEPOIS de ligar (o “desde” ao lado): o que já estava parado continua em “Sem responsável” para alguém pegar. Quem recebe: atendente disponível que não chegou ao limite de abertos; o Líder só recebe quando nenhum atendente pode. Ninguém disponível: o atendimento fica sem dono, como hoje. Desligada, nada muda no jeito de trabalhar." },
          { n: 12, titulo: "Rodízio ou Menos ocupado", texto: "Rodízio: vai para quem recebeu há mais tempo, um de cada vez. Menos ocupado: vai para quem tem menos atendimentos abertos (no empate, o rodízio decide). Use Menos ocupado quando alguém volta de férias e você quer equilibrar a equipe mais rápido." },
          { n: 3, titulo: "Situação", texto: "Na equipe (todos), Disponíveis, Pausados, Ausentes e Fora da equipe, com quantos há em cada. O número respeita a busca e a fila escolhidas." },
          { n: 4, titulo: "Buscar pessoa", texto: "Pelo nome, sem precisar de acento." },
          { n: 5, titulo: "Pessoa", texto: "Nome e papel (Atendente ou Líder). Se aparecer “sem o app Atendimento”, a pessoa perdeu o acesso ao app e não consegue trabalhar a fila: libere em TI → Usuários." },
          { n: 6, titulo: "Filas da pessoa", texto: "Em quais filas ela atende. Muda em ⋯ → Editar." },
          { n: 7, titulo: "Situação da pessoa", texto: "Disponível, Pausado (desde quando) ou o motivo da ausência (até quando). Embaixo, a próxima ausência marcada, se houver. Disponível = está na equipe, não está pausada e não tem ausência hoje." },
          { n: 8, titulo: "Abertos", texto: "Quantas conversas e casos estão com a pessoa agora, e o limite dela (“9 / 15”). Em vermelho quando chegou ao limite: a distribuição para de mandar para ela até baixar. Conta conversa que não foi resolvida nem está aguardando, e caso aberto que não está esperando o cliente ou um terceiro." },
          { n: 9, titulo: "Pausar / Retomar", texto: "Para quando a pessoa sai mais cedo ou precisa parar um pouco: pausada, ela não recebe atendimento novo, mas o que já está com ela continua com ela. A própria pessoa também pode se pausar, na Minha fila do Atendimento. Para dias inteiros, use Ausências." },
          { n: 10, titulo: "Mais ações", texto: "Editar, Ausências, Histórico, Redistribuir abertos e Tirar da equipe." },
        ],
      },
      {
        titulo: "Mais ações",
        print: { chave: "atend-equipe-menu", legenda: "O menu ⋯ de uma pessoa da equipe." },
        itens: [
          { n: 1, titulo: "Editar", texto: "Papel, filas e limite de abertos." },
          { n: 2, titulo: "Ausências", texto: "Marca folga, férias, atestado ou outro motivo, com o período." },
          { n: 3, titulo: "Histórico", texto: "Tudo o que mudou na pessoa: quando entrou, saiu, foi pausada, as ausências e as alterações de cadastro, com quem fez." },
          { n: 4, titulo: "Redistribuir abertos", texto: "Tira da pessoa tudo o que está aberto com ela e manda para quem está disponível, pelo rodízio. Antes de fazer, a tela diz quantas conversas e casos vão e se algum vai ficar sem dono (quando não há ninguém para receber). Bom para quando alguém sai no meio do expediente." },
          { n: 5, titulo: "Tirar da equipe", texto: "A pessoa deixa de receber atendimentos e vai para “Fora da equipe”. Com a distribuição ligada, o que estava com ela volta sozinho para o rodízio. Nada é apagado: o histórico continua. Para voltar, abra ⋯ → Voltar à equipe." },
        ],
      },
      {
        titulo: "Adicionar à equipe",
        print: { chave: "atend-equipe-novo", legenda: "Escolhendo a pessoa, o papel, as filas e o limite." },
        itens: [
          { n: 1, titulo: "Pessoa", texto: "Digite parte do nome. A lista mostra só quem tem o app Atendimento." },
          { n: 2, titulo: "Já foi da equipe", texto: "Quem saiu e pode voltar. Voltar mantém todo o histórico anterior." },
          { n: 3, titulo: "Papel", texto: "Atendente ou Líder. O líder também pode atender filas." },
          { n: 4, titulo: "Filas", texto: "Pessoa nova já vem marcada em todas as filas; desmarque as que ela não atende." },
          { n: 5, titulo: "Limite de abertos", texto: "De 1 a 1000, ou vazio para sem limite." },
        ],
      },
      {
        titulo: "Ausências",
        print: { chave: "atend-equipe-ausencias", legenda: "As férias já marcadas e o formulário para uma ausência nova." },
        itens: [
          { n: 1, titulo: "Ausências marcadas", texto: "A atual e as próximas. “Cancelar” desfaz uma marcada por engano (ela sai da conta, mas o histórico guarda que existiu)." },
          { n: 2, titulo: "Anteriores", texto: "As últimas ausências que já passaram." },
          { n: 3, titulo: "Motivo", texto: "Folga, Férias, Atestado ou Outro." },
          { n: 4, titulo: "De / Até", texto: "Os dois dias contam (o “Até” é o último dia fora). Pode ser um dia só. Não dá para marcar duas ausências no mesmo período nem mais de um ano de uma vez." },
          { n: 5, titulo: "Registrar ausência", texto: "No primeiro dia da ausência a pessoa passa a aparecer como ausente e deixa de receber; no dia seguinte ao último, volta sozinha. Com a distribuição ligada, os casos abertos dela e as conversas em que o cliente está esperando resposta vão para quem está disponível. A conversa que está aguardando o cliente fica com ela até o cliente escrever de novo." },
        ],
      },
      {
        titulo: "Histórico",
        print: { chave: "atend-equipe-historico", legenda: "O histórico de uma pessoa da equipe, do mais recente ao mais antigo." },
        texto: "Mostra 30 registros de cada vez; “Carregar mais” traz os anteriores.",
      },
    ],
  },
  {
    id: "atendimento-monitoria",
    titulo: "Monitoria",
    rota: "/atendimento/monitoria",
    resumo:
      "A avaliação de qualidade do atendimento. Toda segunda o sistema sorteia, para cada atendente da equipe, atendimentos ENCERRADOS por ele na semana anterior (conversas que ele marcou como resolvidas e casos de pós-venda que ele encerrou). Você lê o atendimento, responde o checklist e o sistema dá a nota. O atendente vê as dele, já avaliadas, no Atendimento, em Minhas monitorias, e dá ciência.",
    regras: {
      colaborador: ["Quem tem o Admin sorteia, avalia e edita o checklist."],
      gestor: ["Vê exatamente a mesma tela de quem tem o Admin."],
    },
    blocos: [
      {
        titulo: "A semana",
        print: { chave: "atend-monitoria", legenda: "A semana passada, com três atendimentos ainda a avaliar e quatro avaliados." },
        itens: [
          { n: 1, titulo: "Sortear", texto: "Completa a semana na tela até o número por atendente (padrão 5). O que já foi sorteado continua; sortear de novo só preenche o que falta. Serve para a semana atual (parcial) e para semanas passadas. O sorteio automático de segunda faz a mesma coisa com a semana anterior." },
          { n: 2, titulo: "Checklist", texto: "Os critérios da avaliação, quantos sortear por semana e o sorteio automático. Veja “O checklist”, abaixo." },
          { n: 3, titulo: "Semana", texto: "As setas andam semana a semana (domingo a sábado). “Esta semana” volta para a atual. A semana fica no endereço, para mandar o link." },
          { n: 4, titulo: "Por atendente", texto: "Quantos já foram avaliados de quantos foram sorteados, a média das notas da semana e quantos ele já deu ciência. Clique na linha para ver só os atendimentos dele; clique de novo para voltar a todos." },
          { n: 5, titulo: "Ainda dá para sortear", texto: "Quantos atendimentos encerrados da pessoa na semana ainda não foram sorteados. Zero significa que tudo o que ela encerrou já está na lista: com pouco movimento, a semana pode ter menos que o número padrão." },
          { n: 6, titulo: "A avaliar · Avaliadas · Descartadas · Todas", texto: "A lista abre em A avaliar. Cada aba mostra quantos tem." },
          { n: 7, titulo: "A avaliar", texto: "Clique na linha para ler o atendimento e avaliar." },
          { n: 8, titulo: "Nota", texto: "Verde a partir de 90, amarela de 70 a 89, vermelha abaixo de 70. O triângulo é falha em critério crítico (nota zero)." },
          { n: 9, titulo: "Ciência", texto: "“Aguardando” até o atendente ler e confirmar. “Respondeu” quando ele escreveu algo junto da ciência — abra a avaliação para ler." },
        ],
      },
      {
        titulo: "Avaliar",
        texto: "A janela abre com o atendimento à esquerda e o checklist à direita.",
        print: { chave: "atend-monitoria-avaliar", legenda: "Uma conversa sendo avaliada: um “Não”, um “Não se aplica” e o resto “Sim”." },
        itens: [
          { n: 1, titulo: "Abrir no Atendimento", texto: "A conversa ou o pedido no app Atendimento, para ver foto, áudio e o resto do histórico." },
          { n: 2, titulo: "O atendimento", texto: "Conversa: as mensagens desde a resolução anterior daquela conversa (até 14 dias antes) até o momento em que a pessoa a resolveu. Em cinza, as mensagens automáticas. Caso de pós-venda: o resumo do caso e cada passo, com quem fez." },
          { n: 3, titulo: "Sim · Não · Não se aplica", texto: "Responda todos. “Não se aplica” fica fora da conta (um caso que não tinha roteiro, por exemplo)." },
          { n: 4, titulo: "Crítico", texto: "Um “Não” em critério crítico zera a nota, qualquer que seja o resto." },
          { n: 5, titulo: "O que faltou", texto: "Aparece quando você marca “Não”. O atendente lê junto com a nota." },
          { n: 6, titulo: "Comentário", texto: "O retorno para o atendente: o que foi bem e o que mudar." },
          { n: 7, titulo: "Nota", texto: "Muda enquanto você marca. É o peso dos critérios “Sim” dividido pelo peso dos “Sim” e “Não”, vezes 100." },
          { n: 8, titulo: "Descartar", texto: "Para o que não serve para avaliar (conversa de teste, engano). Pede o motivo e sorteia outro atendimento da mesma pessoa no lugar, se houver." },
          { n: 9, titulo: "Salvar avaliação", texto: "Só libera com todos os critérios respondidos. Dá para reavaliar depois: os critérios continuam os daquela avaliação, mesmo que o checklist mude, e o atendente precisa dar ciência de novo." },
        ],
      },
      {
        titulo: "O checklist",
        print: { chave: "atend-monitoria-checklist", legenda: "O checklist com os oito critérios de partida e um desativado." },
        itens: [
          { n: 1, titulo: "Por atendente, por semana", texto: "Quantos atendimentos sortear de cada pessoa (1 a 50)." },
          { n: 2, titulo: "Sortear toda segunda", texto: "Ligado, toda segunda às 06:23 o sistema sorteia a semana anterior sozinho. Desligado, só quando você clicar em Sortear." },
          { n: 3, titulo: "Novo critério", texto: "Título, o que observar, peso de 1 a 10 e se é crítico. Entra no fim da lista." },
          { n: 4, titulo: "Ordem", texto: "As setas sobem e descem o critério. É a ordem em que ele aparece na avaliação." },
          { n: 5, titulo: "Crítico", texto: "Critério em que um “Não” zera a nota." },
          { n: 6, titulo: "Editar", texto: "Muda título, descrição, peso, crítico ou desativa. Avaliação já feita não muda: os critérios ficam guardados nela como eram." },
          { n: 7, titulo: "Desativados", texto: "Não aparecem nas avaliações novas. Para voltar, edite e ligue “Ativo”." },
        ],
      },
    ],
  },
];
