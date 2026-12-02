// ─────────────────────────────────────────────────────────────────────────────
// As QUESTÕES do minicurso "Gestão da célula de atendimento".
// Mesmas regras da trilha dos atendentes (../questoes.mjs): as erradas são o
// erro que um gestor comete de verdade, o detalhe do caso decide, e a certa não
// é a mais longa. ⚠️ Pessoas e números FICTÍCIOS.
// ⚠️ Fiel ao Admin → Atendimento (apps/admin/src/docs/secoes/atendimento.ts) e às
// regras do banco descritas lá; mudou a regra, revise a questão.
// ─────────────────────────────────────────────────────────────────────────────

const L = (aula, ancora, rotulo) => ({ apoio: { aula, ancora }, apoio_rotulo: rotulo });
const ROT = (a) => L("rotina", a, "A rotina do gestor");
const EQ = (a) => L("equipe", a, "Equipe, escala e distribuição");
const DIA = (a) => L("dia", a, "O dia a dia do gestor");
const NUM = (a) => L("numeros", a, "As definições dos números");
const PES = (a) => L("pessoas", a, "Monitoria e 1:1");

function ops(...textos) {
  const letras = "abcdef";
  let correta = null;
  const opcoes = textos.map((t, i) => {
    const certa = t.startsWith("*");
    if (certa) correta = letras[i];
    return { id: letras[i], texto: certa ? t.slice(1).trim() : t };
  });
  if (!correta) throw new Error(`sem resposta certa: ${textos[0]}`);
  return { opcoes, correta };
}
const ficha = (...pares) => ({ ficha: pares.map(([rotulo, valor]) => ({ rotulo, valor })) });

export const EXERCICIOS = {
  // ── Módulo 1 ───────────────────────────────────────────────────────────────
  rotina: {
    titulo: "Exercício: o que você faz primeiro",
    descricao: "Situações do começo do dia e da semana. Escolha o que vem primeiro e por quê.",
    nota_minima: 70,
    questoes: [
      {
        tipo: "caso",
        contexto: ficha(["Agora", "segunda, 09:05"], ["Ao vivo", "6 esperando · 2 sem dono · 1 com risco"],
          ["Escalados", "3 aguardando (o mais antigo há 2 dias)"], ["Painel", "semana passada ainda não lida"]),
        enunciado: "Por onde você começa a segunda?",
        ...ops(
          "Painel da célula: a semana fechada define as prioridades do dia e de cada pessoa.",
          "*Ao vivo: o cliente com risco e os dois sem dono, e logo depois os escalados.",
          "Escalados: o mais antigo espera há 2 dias, então ele vem antes de tudo.",
          "Monitoria: o sorteio de segunda já saiu e precisa ser avaliado hoje.",
        ),
        explicacao: "Primeiro o que tem cliente esperando AGORA — e o risco antes de tudo. Os escalados vêm logo depois (também é cliente esperando, mas a fila de agora pode estar sem dono nenhum). O painel e a monitoria olham o passado: podem esperar uma hora.",
        ...ROT("ao-comecar-o-dia"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Escalados", "4 aguardando"], ["Painel da célula", "Ana: 100% dentro da meta, 0 fechadas sem resposta"]),
        enunciado: "Os 4 escalados são todos da Ana, de terça e quarta. O que os números da Ana NÃO mostram?",
        ...ops(
          "Nada: o painel conta o escalado normalmente, só que como resolvido por ela na hora.",
          "Os escalados entram como fechadas sem resposta e puxam a nota dela.",
          "*Esses 4 atendimentos: enquanto estão escalados, não contam nas métricas dela.",
          "Os escalados só deixam de contar depois que você os resolve.",
        ),
        explicacao: "Escalado sai das métricas de quem escalou enquanto espera o gestor. Por isso escalado parado esconde problema: o cliente espera e o painel da atendente fica limpo.",
        ...ROT("ao-comecar-o-dia"),
      },
      {
        tipo: "escolha",
        enunciado: "Você ligou a distribuição do SAC às 10h. Às 10h05 o Ao vivo ainda mostra 12 conversas sem dono, de ontem. O que aconteceu?",
        ...ops(
          "A distribuição demora até uma hora para alcançar todo mundo.",
          "Ninguém está disponível agora; assim que alguém ficar livre, as 12 vão sozinhas.",
          "*Ela só pega o que chegou depois de ligada; as 12 alguém precisa pegar.",
          "As 12 já foram distribuídas, mas o Ao vivo só atualiza no dia seguinte.",
        ),
        explicacao: "Ligar a distribuição marca um \"desde\": só o que chega depois ganha dono sozinho. O que já estava parado continua em \"Sem responsável\" — distribua pelo Ao vivo (Responsável na linha) ou peça para a equipe pegar.",
        ...ROT("a-ordem-para-ligar"),
      },
      {
        tipo: "escolha",
        enunciado: "Qual destas automações você liga PRIMEIRO numa célula que acabou de ganhar duas atendentes?",
        ...ops(
          "O CSAT: quanto antes a pesquisa sair, mais nota se junta.",
          "*A escala das duas na Equipe, e só depois a distribuição.",
          "A distribuição: a escala pode ser cadastrada depois.",
          "Os motivos ao resolver, já obrigatórios desde o início.",
        ),
        explicacao: "Sem escala, a pessoa recebe a qualquer hora (inclusive fora do turno), a meta de volume não considera os dias dela e o dimensionamento a deixa fora da conta. Equipe completa e com escala vem antes de qualquer automação.",
        ...ROT("a-ordem-para-ligar"),
      },
      {
        tipo: "escolha",
        enunciado: "Os alertas do Ao vivo estão ligados, mas a Júlia, atendente da equipe que também é gestora, diz que não recebe nenhum. Por quê?",
        ...ops(
          "*Alerta vai para gestor com o app Atendimento que NÃO é atendente da equipe.",
          "Ela precisa ligar os alertas no próprio app Atendimento, na tela da Minha fila.",
          "Os alertas só chegam por e-mail, e o dela não está cadastrado.",
          "Só o primeiro gestor cadastrado recebe os alertas.",
        ),
        explicacao: "Os alertas avisam quem gere a célula, não quem atende. Quem está na equipe como atendente fica de fora, de propósito: ela já vê a própria fila.",
        ...DIA("os-alertas"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Hoje", "sexta, 18:20"], ["Horário de atendimento", "seg a sex, 8h às 18h"], ["Alertas", "ligados · só no horário de atendimento"]),
        enunciado: "Um cliente escreve às 18:20 ameaçando ir ao Procon. Quando chega o alerta de risco?",
        ...ops(
          "Na hora: alerta de risco ignora o horário de atendimento.",
          "Às 18:20, mas só no celular, porque o sininho fica fora do horário.",
          "*Não chega: com \"só no horário\", nenhum alerta sai fora do horário.",
          "Na segunda às 8h, junto com o resumo semanal.",
        ),
        explicacao: "\"Só no horário de atendimento\" vale para TODOS os alertas. Fora do horário nenhum sai — e ao reabrir o expediente o Ao vivo mostra o cliente com a marca de risco. Se a célula quer saber de risco a qualquer hora, essa opção fica desligada.",
        ...DIA("os-alertas"),
      },
    ],
  },

  // ── Módulo 2 ───────────────────────────────────────────────────────────────
  equipe: {
    titulo: "Exercício: montar e mexer na equipe",
    descricao: "Pausa, ausência, escala, limite e distribuição. O detalhe do caso decide.",
    nota_minima: 70,
    questoes: [
      {
        tipo: "caso",
        contexto: ficha(["Pessoa", "Caio, atendente"], ["Situação", "Disponível · 9 / 15 abertos"], ["Hoje", "terça, 14:00"]),
        enunciado: "Caio precisa sair às 15h para uma consulta médica e volta amanhã. O que você faz?",
        ...ops(
          "Marco uma ausência de hoje a hoje: assim os 9 abertos vão para o rodízio.",
          "*Pauso o Caio às 15h; o que está com ele continua com ele.",
          "Redistribuo os abertos dele agora, antes de ele sair.",
          "Tiro o Caio da equipe e o devolvo amanhã cedo.",
        ),
        explicacao: "Pausa é para horas: ele para de receber e fica com o que tem — amanhã continua de onde parou. Ausência é para dias inteiros e, com a distribuição ligada, manda os casos e as conversas com cliente esperando para outros. Redistribuir só se o que está com ele não puder esperar até amanhã.",
        ...EQ("quem-pode-receber-agora"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Pessoa", "Lara, atendente"], ["Férias", "de segunda a sexta"], ["Distribuição", "ligada no SAC"],
          ["Com ela", "3 conversas com o cliente esperando · 2 aguardando o cliente · 1 caso aberto"]),
        enunciado: "Na segunda, primeiro dia das férias, o que fica com a Lara?",
        ...ops(
          "Nada: todos os 6 vão para quem está disponível.",
          "Tudo: ausência funciona como a pausa, só para de chegar coisa nova para ela.",
          "*As 2 conversas aguardando o cliente; o resto vai para quem está disponível.",
          "Só o caso aberto, porque caso de pós-venda não se redistribui.",
        ),
        explicacao: "Na ausência, com a distribuição ligada, vão para o rodízio os casos abertos e as conversas em que o cliente espera resposta. A conversa que está aguardando o cliente fica com ela até ele escrever de novo — aí sim ela volta ao rodízio.",
        ...EQ("quem-pode-receber-agora"),
      },
      {
        tipo: "escolha",
        enunciado: "A líder da célula também está na fila do SAC. Com a distribuição ligada, quando ela recebe uma conversa nova?",
        ...ops(
          "Sempre que for a vez dela no rodízio, como qualquer pessoa.",
          "Nunca: líder não recebe pela distribuição.",
          "Só quando ela mesma pegar pelo \"Assumir\".",
          "*Só quando nenhum atendente disponível puder receber.",
        ),
        explicacao: "O líder é a reserva: recebe só quando nenhum atendente pode (todos pausados, ausentes, fora do horário ou no limite). Assim a liderança não some na fila quando a equipe está completa.",
        ...EQ("papel-e-limite"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Bruno", "volta hoje de 10 dias de férias · 0 abertos"], ["Ana e Caio", "14 e 15 abertos (limite 15)"], ["Modo", "Rodízio"]),
        enunciado: "Como equilibrar a equipe mais rápido sem tirar nada de ninguém?",
        ...ops(
          "Redistribuir os abertos da Ana e do Caio para o Bruno.",
          "Baixar o limite da Ana e do Caio para 10.",
          "*Trocar a fila para \"Menos ocupado\" até o Bruno alcançar os outros.",
          "Manter o rodízio: ele já manda primeiro para quem recebeu há mais tempo.",
        ),
        explicacao: "\"Menos ocupado\" manda o que chega para quem tem menos abertos — o Bruno recebe tudo até alcançar os outros, sem mexer no que já está com a Ana e o Caio. Redistribuir tiraria atendimentos no meio. O rodízio só alterna a vez, não olha a carga.",
        ...EQ("a-distribuicao"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Escala da Ana", "seg a sex, 8h às 17h"], ["Agora", "quarta, 17:10"], ["Com ela", "4 abertos"]),
        enunciado: "Às 17:10, o que acontece com a Ana e os 4 abertos?",
        ...ops(
          "*Ela aparece \"fora do horário\": não recebe novo e os 4 continuam com ela.",
          "Os 4 voltam ao rodízio às 17:00 em ponto.",
          "Ela continua recebendo até o limite, porque a escala só vale para a meta.",
          "Ela vira ausente até as 8h de amanhã, como numa folga.",
        ),
        explicacao: "Fora da escala é como a pausa: não chega nada novo e o que ela tem fica com ela. Se não fosse assim, todo fim de turno jogaria a carteira de todo mundo no rodízio.",
        ...EQ("a-escala"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Grade, quarta 10h", "precisa 3 / escala 1"], ["Grade, quarta 15h", "precisa 1 / escala 3"],
          ["Horas-pessoa", "precisa 62 · escala 80"]),
        enunciado: "O que a grade está dizendo?",
        ...ops(
          "Há gente demais: dá para reduzir a equipe em uma pessoa.",
          "Falta gente: é preciso contratar mais um atendente.",
          "*A escala está na hora errada: falta de manhã e sobra à tarde.",
          "A conta está errada, porque a escala é maior que a necessidade.",
        ),
        explicacao: "A soma da escala passa da necessidade, mas há hora vermelha: é gente na hora errada. Mudar o turno de alguém (entrar mais cedo) resolve antes de pensar em contratar ou cortar.",
        ...EQ("o-dimensionamento"),
      },
      {
        tipo: "escolha",
        enunciado: "A monitoria mostra que cada atendimento do SAC leva uns 8 minutos de trabalho, não 4. O que muda no dimensionamento ao ajustar o parâmetro?",
        ...ops(
          "Nada: o parâmetro só muda o texto da legenda.",
          "As chegadas por semana dobram.",
          "A ocupação cai pela metade.",
          "*O \"precisa\" de cada hora praticamente dobra.",
        ),
        explicacao: "Precisa = chegadas × minutos ÷ 60 ÷ ocupação. Dobrar os minutos dobra a carga de cada hora; as chegadas são as mesmas. É por isso que o parâmetro deve vir do que a monitoria mostra, não de um chute.",
        ...EQ("o-dimensionamento"),
      },
      {
        tipo: "escolha",
        enunciado: "A Marta, gestora, respondeu um cliente do SAC que estava sem dono para ajudar a fila. Com quem fica a conversa?",
        ...ops(
          "Com a Marta, porque quem responde um cliente sem dono vira o dono dele.",
          "*Continua sem dono: gestor e líder não viram donos ao responder.",
          "Com o próximo atendente do rodízio, na hora da resposta.",
          "Com a última pessoa que tinha falado com o cliente.",
        ),
        explicacao: "Só atendente da equipe vira dono ao responder. Gestor e líder ajudam sem tomar a conversa; quem quiser ficar com ela usa \"Assumir\" (ou passa pelo Responsável no Ao vivo).",
        ...EQ("papel-e-limite"),
      },
    ],
  },

  // ── Módulo 3 ───────────────────────────────────────────────────────────────
  dia: {
    titulo: "Exercício: decisões do dia",
    descricao: "Ao vivo, alertas, escalados e notas baixas.",
    nota_minima: 70,
    questoes: [
      {
        tipo: "caso",
        contexto: ficha(["Ao vivo", "cliente esperando há 40 min, responsável: Caio"], ["Você", "troca o responsável para a Ana"],
          ["Aviso da tela", "\"O Caio passou para o Bruno antes\""]),
        enunciado: "O que aconteceu com a sua troca?",
        ...ops(
          "Valeu: a última troca sempre vence, e o cliente agora está com a Ana.",
          "*Não valeu: o cliente está com o Bruno, e a tela não trocou.",
          "Os dois ficaram como responsáveis até alguém responder.",
          "O cliente voltou para sem dono por causa do conflito.",
        ),
        explicacao: "A troca leva o dono que a tela mostrava. Se alguém mudou antes, a tela avisa com quem está e não troca — ninguém tira o cliente de outro sem ver. Olhe se o Bruno já está resolvendo antes de trocar de novo.",
        ...DIA("ao-vivo"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Escalado", "\"cliente quer reembolso de R$ 340, fora do roteiro\""], ["Quem escalou", "Ana, há 1 dia"]),
        enunciado: "Você decidiu que o reembolso sai. Qual é o caminho certo?",
        ...ops(
          "Marco \"Desfazer\": o atendimento volta para a Ana, que segue com a decisão.",
          "Marco \"Resolver\" e deixo a Ana descobrir pelo atendimento.",
          "*Abro o atendimento, faço o que é preciso e marco \"Resolver\" com a decisão.",
          "Respondo o cliente pelo meu WhatsApp e apago o escalado.",
        ),
        explicacao: "Resolver pede a decisão (opcional), que vai para quem escalou — a Ana fica sabendo o que foi decidido. \"Desfazer\" devolve SEM resolver, como se ninguém tivesse decidido. Escalado não se apaga.",
        ...DIA("escalados"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Nota", "1 estrela"], ["Cliente", "\"O frasco chegou vazado e ninguém resolveu\""],
          ["Você", "liga, ele confirma o vazamento e aceita receber outro frasco"]),
        enunciado: "Como você encerra a nota baixa?",
        ...ops(
          "\"Cliente recuperado\": ele aceitou a solução, isso basta.",
          "\"Não procede\": a avaria é da transportadora, não do atendimento.",
          "*\"Virou caso no pós-venda\", depois de abrir o caso de avaria.",
          "Deixo \"Em contato\" até o frasco novo chegar.",
        ),
        explicacao: "A queixa procede e a solução é um reenvio, que mora num CASO de pós-venda (com roteiro, prazo e dono). Encerrar como \"recuperado\" antes do frasco chegar esconde o caso; \"não procede\" culpa o cliente pelo que não é dele; deixar \"em contato\" deixa a tarefa aberta sem ninguém para fechar.",
        ...DIA("nota-baixa-no-csat"),
      },
      {
        tipo: "escolha",
        enunciado: "O alerta de espera está em \"mais de 30 min\" e \"repetir a cada 1 hora\". Às 10h há 5 clientes esperando há 40 min; às 10h30 ainda há 3. Quantos resumos você recebeu até 10h30?",
        ...ops(
          "Cinco, um por cliente.",
          "Dois: um às 10h e outro às 10h30, enquanto ainda houver gente esperando.",
          "*Um: o próximo só sai uma hora depois, se ainda houver gente esperando.",
          "Nenhum: o resumo só sai no fim do dia.",
        ),
        explicacao: "O alerta de espera é UM resumo, repetido no intervalo escolhido enquanto durar. Um por cliente é o alerta de risco, não o de espera.",
        ...DIA("os-alertas"),
      },
      {
        tipo: "escolha",
        enunciado: "O mesmo cliente manda três mensagens seguidas falando em Reclame Aqui, em 20 minutos. Quantos alertas de risco você recebe?",
        ...ops(
          "Três, um por mensagem.",
          "*Um: no máximo um por conversa a cada 6 horas.",
          "Nenhum, se ele já estiver com um responsável.",
          "Dois: o primeiro e o último.",
        ),
        explicacao: "O alerta de risco é por mensagem, mas com trava de um por conversa a cada 6 horas — senão um cliente nervoso viraria dez avisos e o sininho seria ignorado.",
        ...DIA("os-alertas"),
      },
    ],
  },

  // ── Módulo 4 ───────────────────────────────────────────────────────────────
  numeros: {
    titulo: "Exercício: o que o número quer dizer",
    descricao: "Casos com números do Painel da célula. Antes de cobrar, entenda o que o número mede.",
    nota_minima: 70,
    questoes: [
      {
        tipo: "caso",
        contexto: ficha(["Ana", "dentro da meta 95%"], ["Caio", "dentro da meta 92%"], ["Time", "dentro da meta 71%"]),
        enunciado: "Como o time pode estar tão abaixo dos dois atendentes?",
        ...ops(
          "O time é a média das pessoas, e alguém fora da equipe puxou a média para baixo.",
          "*Rodadas que ninguém respondeu contam para o time e para ninguém em especial.",
          "O número do time inclui o Mercado Livre e o das pessoas não.",
          "É um erro: o time não pode ficar abaixo de todos.",
        ),
        explicacao: "Da pessoa: dentro da meta ÷ as respondidas DELA. Do time: dentro da meta ÷ as que pediam resposta, contando as que esperaram além da meta sem resposta. Cliente sem dono e sem resposta pesa só no time — é exatamente o buraco que o gestor precisa ver.",
        ...NUM("dentro-da-meta"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Bruno, semana passada", "tempo de resposta 6 min · fechadas sem resposta 14"],
          ["Bruno, semana anterior", "tempo 22 min · fechadas sem resposta 1"]),
        enunciado: "O tempo de resposta do Bruno caiu de 22 para 6 minutos. O que você conclui?",
        ...ops(
          "Ele melhorou muito: vale reconhecer no próximo 1:1.",
          "O número está errado; o tempo não cai tanto numa semana.",
          "*Antes de elogiar, olho as 14 fechadas sem resposta.",
          "Ele pegou só as conversas fáceis da semana; o tempo de resposta não diz nada.",
        ),
        explicacao: "Fechar sem responder tira a rodada da conta do tempo — por isso existe a métrica \"fechadas sem resposta\". Tempo que melhora de repente junto com ela subindo é o sinal clássico. Abra algumas dessas conversas (ou peça monitoria delas) antes de concluir.",
        ...NUM("fechadas-sem-resposta"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Meta da equipe", "100 respondidas por semana"], ["Lara", "folga na quinta e na sexta"], ["Dias de atendimento", "seg a sex"]),
        enunciado: "Qual é a meta de respondidas da Lara nessa semana?",
        ...ops(
          "100: a meta é da pessoa, e as folgas da semana não mudam nada nela.",
          "40, porque ela perdeu dois dias.",
          "*60: a meta de volume é proporcional aos dias disponíveis.",
          "Nenhuma: semana com ausência não tem meta.",
        ),
        explicacao: "Respondidas e casos são proporcionais aos dias em que a pessoa estava disponível: 3 de 5 dias = 60% da meta. Só a semana inteira fora fica sem meta de volume.",
        ...NUM("metas"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Hoje", "segunda"], ["Semana passada", "1º contato: —"], ["Há duas semanas", "1º contato: 78%"]),
        enunciado: "Por que a semana passada mostra \"—\" no 1º contato?",
        ...ops(
          "Ninguém resolveu no 1º contato na semana passada.",
          "*Só se julga o que já passou de 7 dias sem o cliente voltar.",
          "O 1º contato só é calculado no fechamento do mês, junto com as metas.",
          "A pesquisa de satisfação ainda não voltou.",
        ),
        explicacao: "Resolvido no 1º contato = uma rodada só, sem o cliente voltar a pedir nada em 7 dias. A semana que acabou ainda não teve os 7 dias, então não dá para julgar — e julgar cedo daria sempre um número perfeito.",
        ...NUM("resolvidas-no-1-contato"),
      },
      {
        tipo: "escolha",
        enunciado: "Você muda o horário de atendimento de 8h–18h para 9h–18h. O que acontece com o tempo de resposta das semanas que já passaram?",
        ...ops(
          "Nada: a mudança vale desta semana em diante, como acontece com as metas.",
          "*É recalculado: o horário muda todas as contas, inclusive as antigas.",
          "Só a semana atual é recalculada.",
          "As semanas passadas ficam marcadas como \"em revisão\".",
        ),
        explicacao: "Meta tem vigência (o passado é julgado pela meta que valia); o HORÁRIO não — ele é a régua do tempo útil e vale para todas as contas, inclusive as antigas. Avise a equipe antes de mudar, senão o histórico \"muda\" sem explicação.",
        ...NUM("horario-e-metas"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Conversa", "Ana respondeu de manhã; Caio marcou como resolvida à tarde"], ["CSAT", "nota 2"]),
        enunciado: "Para quem conta a nota 2?",
        ...ops(
          "Para a Ana, que foi quem respondeu o cliente de manhã.",
          "*Para o Caio, que marcou a conversa como resolvida.",
          "Para os dois, meio a meio.",
          "Para ninguém: com duas pessoas, a nota é do time.",
        ),
        explicacao: "A nota vale para quem marcou como resolvida. Antes de cobrar o Caio, peça monitoria da nota (Pedir → nota do CSAT): ela pode ter vindo do que aconteceu de manhã — ou nem ser culpa do atendimento.",
        ...NUM("csat"),
      },
      {
        tipo: "escolha",
        enunciado: "No relatório de Motivos, \"Troca\" aparece pouco porque metade da equipe escolhe \"Outro\". Você renomeia \"Outro\" para \"Outro (descreva)\". O que acontece com os atendimentos antigos classificados como \"Outro\"?",
        ...ops(
          "Continuam como \"Outro\", com o nome antigo.",
          "*Passam a mostrar \"Outro (descreva)\".",
          "Ficam sem classificação até alguém classificar de novo.",
          "São apagados do relatório.",
        ),
        explicacao: "Renomear muda o nome nos atendimentos já classificados — é o mesmo item. Para separar \"Troca\" de verdade, o caminho é criar o motivo que falta e combinar com a equipe quando usar cada um.",
        ...NUM("motivos"),
      },
    ],
  },

  // ── Prova final ────────────────────────────────────────────────────────────
  prova: {
    titulo: "Prova final",
    descricao: "Uma questão de cada parte do curso, mais a monitoria e o 1:1. Nota mínima 80.",
    nota_minima: 80,
    questoes: [
      {
        tipo: "caso",
        contexto: ficha(["Critérios", "5 de peso 2 · 1 crítico de peso 3"], ["Respostas", "4 Sim · 1 Não (peso 2) · 1 Não se aplica (o crítico)"]),
        enunciado: "Qual é a nota da avaliação?",
        ...ops(
          "0, porque o crítico não foi \"Sim\".",
          "67, porque 4 de 6 critérios foram \"Sim\".",
          "*80: peso dos Sim (8) ÷ peso dos Sim e Não (10).",
          "73, contando o \"Não se aplica\" como meio ponto.",
        ),
        explicacao: "\"Não se aplica\" sai da conta — inclusive o crítico, que só zera com um \"Não\". Nota = 8 ÷ 10 × 100 = 80.",
        ...PES("a-nota"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Contestação", "\"O critério 'confirmou o endereço' não se aplica: era retirada na loja\""], ["Conversa", "o cliente de fato ia retirar"]),
        enunciado: "Você concorda com o atendente. O que faz?",
        ...ops(
          "Mantenho a nota e explico na resposta que concordo.",
          "*Revejo: mudo o critério para \"Não se aplica\" e salvo a avaliação revista.",
          "Descarto a avaliação e sorteio outra.",
          "Excluo a contestação e avalio o mesmo atendimento de novo, do zero, com outro checklist.",
        ),
        explicacao: "Dar razão é REVISAR: muda o checklist e salva como revista — a nota nova vai ao atendente, que dá ciência de novo. Manter com \"concordo\" na resposta deixa a nota errada. Descartar é para o que não serve para avaliar, não para corrigir avaliação.",
        ...PES("contestacao"),
      },
      {
        tipo: "escolha",
        enunciado: "O Bruno deu ciência no 1:1 de ontem, e você percebe que escreveu o prazo de um combinado errado. Como corrige?",
        ...ops(
          "Edito o 1:1: o prazo do combinado sempre pode ser alterado.",
          "Peço ao TI para desfazer a ciência.",
          "*Registro um 1:1 novo com o combinado certo.",
          "Escrevo a correção na nota privada do mesmo 1:1.",
        ),
        explicacao: "Depois da ciência o registro congela — é o que dá valor a ele. Corrigir é registrar um 1:1 novo. A nota privada a pessoa não vê, então não corrige nada para ela.",
        ...PES("o-1-1"),
      },
      {
        tipo: "escolha",
        enunciado: "Você quer entender por que três clientes deram nota 1 na semana. Qual é o jeito mais direto de pôr esses atendimentos na monitoria?",
        ...ops(
          "Esperar o sorteio de segunda, que prioriza nota baixa.",
          "Sortear de novo até eles aparecerem.",
          "*Pedir monitorias: nota do CSAT 1, quantas quiser, de quem precisar.",
          "Abrir cada conversa no Atendimento e avaliar por fora, fora da monitoria.",
        ),
        explicacao: "\"Pedir monitorias\" monta o seu sorteio: resolvidas, em atendimento agora ou por nota do CSAT. O sorteio da semana é aleatório e não olha a nota.",
        ...PES("o-sorteio"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Pessoa", "Caio"], ["Situação", "Disponível · 15 / 15"], ["Distribuição", "ligada · rodízio"]),
        enunciado: "É a vez do Caio no rodízio e chega uma conversa nova. Para onde ela vai?",
        ...ops(
          "Para o Caio: a vez é dele, o limite só avisa.",
          "Fica sem dono até o Caio baixar para 14.",
          "*Para o próximo disponível que não chegou ao limite.",
          "Para a líder, que é a reserva de quem está no limite.",
        ),
        explicacao: "Quem chegou ao limite sai da conta até baixar; a conversa vai para o próximo atendente que pode. A líder só recebe se NENHUM atendente puder.",
        ...EQ("papel-e-limite"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Meta de tempo de resposta", "até 30 min"], ["Ana, semana em andamento (quarta)", "41 min"]),
        enunciado: "A Ana pergunta se está \"reprovada\" na meta da semana. O que você responde?",
        ...ops(
          "Sim: passou de 30 minutos na quarta, então a meta da semana já não foi batida.",
          "*Ainda não: a semana em andamento não é julgada; vale o fechamento de sábado.",
          "Depende do time: se o time bater, ela também bate.",
          "Não: tempo de resposta só conta no fim do mês.",
        ),
        explicacao: "A semana em andamento aparece cinza e não é julgada. Use o número parcial para conversar e ajustar — não para cobrar.",
        ...NUM("metas"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Escalados", "Ana escalou 9 atendimentos na semana; o time inteiro, 3"]),
        enunciado: "O que é mais provável e o que você faz?",
        ...ops(
          "A Ana está fugindo do trabalho difícil; registro no 1:1 como ponto a melhorar.",
          "É normal: escalar não afeta nada, então deixo como está.",
          "*Ela pode estar sem segurança em algum tipo de caso; vejo os motivos e treino.",
          "Desligo o botão de escalar para a Ana.",
        ),
        explicacao: "Os motivos dos escalados dizem onde a pessoa trava (reembolso? arrependimento?). Isso vira treino e combinado no 1:1 — não acusação. Lembre que escalado sai das métricas dela: muitos escalados também escondem volume.",
        ...DIA("escalados"),
      },
      {
        tipo: "escolha",
        enunciado: "A meta de respondidas da equipe era 100 e você muda para 120 \"a partir desta semana\" numa quarta-feira. O que acontece com a semana passada?",
        ...ops(
          "Passa a ser julgada pela meta de 120.",
          "*Continua julgada pela meta de 100, que valia nela.",
          "Fica sem meta, porque a vigência mudou.",
          "É julgada pela média entre 100 e 120, até a semana atual fechar.",
        ),
        explicacao: "Mudar a meta não muda o passado: cada semana é julgada pela meta que valia nela. (O horário de atendimento é diferente — ele recalcula tudo.)",
        ...NUM("metas"),
      },
      {
        tipo: "caso",
        contexto: ficha(["Monitoria", "\"Ainda dá para sortear: 0\" para o Bruno"], ["Sorteados do Bruno", "2 de 5"]),
        enunciado: "Por que o Bruno tem só 2 sorteados?",
        ...ops(
          "O sorteio falhou e precisa ser refeito pelo TI.",
          "*Ele só encerrou 2 atendimentos na semana: não há mais o que sortear.",
          "Os outros 3 foram descartados automaticamente.",
          "Ele está pausado, e o sorteio de segunda pula quem está pausado na hora.",
        ),
        explicacao: "O sorteio pega atendimentos ENCERRADOS pela pessoa (resolvidos por ela, casos que ela encerrou). Zero em \"ainda dá\" significa que tudo o que ela encerrou já está na lista — e um volume baixo assim também é informação para o painel.",
        ...PES("o-sorteio"),
      },
      {
        tipo: "escolha",
        enunciado: "Qual destas é a melhor abertura para um 1:1 com quem teve uma semana ruim de tempo de resposta?",
        ...ops(
          "\"Seu tempo foi o pior do time, precisamos resolver isso.\"",
          "\"Vamos direto aos números: 41 minutos contra 30 de meta.\"",
          "*\"Na quinta o tempo subiu; o que aconteceu naquele dia?\"",
          "\"Não se preocupe com o tempo, o importante é a nota do cliente.\"",
        ),
        explicacao: "O número serve para perguntar, não para acusar. Começar pelo dia específico abre a conversa para a causa (fila sem gente, caso difícil, sistema) e leva a um combinado com prazo.",
        ...PES("um-1-1-que-funciona"),
      },
    ],
  },
};
