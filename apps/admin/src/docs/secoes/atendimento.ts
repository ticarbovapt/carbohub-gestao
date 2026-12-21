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
    id: "atendimento-painel",
    titulo: "Painel da célula",
    rota: "/atendimento/painel",
    resumo:
      "Os números da célula de atendimento por pessoa e por semana (domingo a sábado): conversas respondidas (no WhatsApp e no marketplace), tempo de resposta, dentro da meta, resolvidas no 1º contato, fechadas sem resposta, casos de pós-venda, reembolsos e a nota da monitoria. As contas são as MESMAS do Painel do atendimento (no app Atendimento), que continua igual; aqui elas vêm separadas por semana e só da célula.",
    regras: {
      colaborador: ["Quem tem o Admin vê o painel inteiro."],
      gestor: [
        "Vê exatamente a mesma tela de quem tem o Admin.",
        "Conversa conta só nos números das filas de WhatsApp da célula (hoje o CarboZé SAC), ou no número escolhido no topo.",
        "Respostas no Mercado Livre e na Shopee contam para quem respondeu, quando a resposta saiu pelo sistema (Atendimento → Mercado Livre / Shopee). Resposta dada direto no painel do Mercado Livre ou da Shopee não tem dono aqui e não conta.",
        "Aparece toda a equipe, mesmo quem não fez nada na semana, e quem trabalhou na célula sem estar na equipe (marcado “não está na equipe”: acrescente em Atendimento → Equipe).",
        "Período, semana escolhida e indicador ficam no endereço, para mandar o link.",
      ],
    },
    blocos: [
      {
        titulo: "A semana",
        print: { chave: "atend-painel", legenda: "A última semana completa, com o total do time e cada atendente." },
        itens: [
          { n: 1, titulo: "Período", texto: "Quantas semanas o painel traz (4, 8, 12 ou 26). Vale para a tabela “Semana a semana”." },
          { n: 2, titulo: "Semana", texto: "Abre na última semana COMPLETA; a semana atual aparece como “em andamento”. As setas andam entre as semanas do período." },
          { n: 3, titulo: "Respondidas", texto: "Rodadas do cliente no WhatsApp que pediam resposta e foram respondidas por alguém do time, mais as respostas enviadas no Mercado Livre e na Shopee (embaixo, quanto foi de cada lado). A seta compara com a semana anterior: verde quando melhorou, vermelha quando piorou." },
          { n: 4, titulo: "Dentro da meta", texto: "Do time: respondidas dentro da meta de resposta (em horário útil) ÷ as que pediam resposta, contando a que esperou além da meta sem resposta. Da pessoa: dentro da meta ÷ as respondidas dela. A meta e o horário são os do “Horário e metas” do Painel do atendimento." },
          { n: 5, titulo: "Resolvidas no 1º contato", texto: "Atendimentos resolvidos numa rodada só, sem o cliente voltar a pedir nada em 7 dias. Só se julga o atendimento que já passou dos 7 dias: na semana que acabou, o número ainda aparece como “—”. Na pessoa, conta para quem deu a primeira resposta." },
          { n: 6, titulo: "Nota da monitoria", texto: "A média das avaliações da semana (pela semana do atendimento avaliado). Veja “Monitoria”." },
          { n: 7, titulo: "Atendente", texto: "Respondidas (WhatsApp + marketplace, com quantas foram no Mercado Livre e na Shopee embaixo), tempo de resposta (mediana, em horário útil; embaixo, o do marketplace — do 1º recado do comprador que esperava até a resposta), dentro da meta, 1º contato, fechadas sem resposta (em vermelho quando há), reabertas (resolvidas em que o cliente voltou a pedir algo em 7 dias), casos encerrados com o tempo até encerrar, reembolsos pedidos com o valor, e a nota da monitoria." },
          { n: 8, titulo: "Time", texto: "A célula inteira na semana. O tempo do time é a mediana de todas as respostas, não a média das pessoas." },
          { n: 9, titulo: "Metas", texto: "Quantas metas a pessoa bateu na semana, das que dá para julgar (sem meta ou sem número, não conta). Verde quando bateu todas, vermelho quando faltou alguma. Na semana em andamento fica cinza: ainda não acabou." },
          { n: 10, titulo: "Meta embaixo do número", texto: "A meta daquela semana. Nas semanas fechadas o número fica verde quando bateu e vermelho quando faltou. Respondidas e casos são proporcionais aos dias em que a pessoa estava disponível: com 2 dias de férias numa semana de 5, a meta de 100 vira 60; com a semana inteira fora, não há meta de volume. No Time, a meta de volume é a soma das metas das pessoas." },
          { n: 11, titulo: "Metas (botão)", texto: "Abre as metas da equipe. A meta de cada pessoa se muda em Atendimento → Equipe, no ⋯ dela." },
          { n: 12, titulo: "Exportar", texto: "Baixa o relatório em planilha. Veja “Exportar”, abaixo." },
        ],
      },
      {
        titulo: "Exportar",
        texto: "O relatório em planilha (.csv, abre direto no Excel), com os mesmos números da tela e o número escolhido no topo.",
        print: { chave: "atend-painel-exportar", legenda: "Exportar: só a semana escolhida ou todas as do período." },
        itens: [
          { n: 1, titulo: "Semana de … a …", texto: "Só a semana que está na tela." },
          { n: 2, titulo: "Todas as semanas", texto: "Todas as semanas do período escolhido (4, 8, 12 ou 26)." },
          { titulo: "O que vem", texto: "Uma linha por semana e por atendente, mais o Time: respondidas (o total e, ao lado, WhatsApp, Mercado Livre e Shopee), tempo de resposta (minutos, mediana em horário útil, e o do marketplace), dentro da meta, perdidas, fechadas sem resposta, 1º contato, resolvidas, reabertas, mensagens, casos, reembolsos (quantos e R$), monitoria, e cada meta com “sim” ou “não”. Porcentagens e tempos vêm como número, para somar e filtrar na planilha; vazio quando não há o que medir." },
          { titulo: "Semana em andamento", texto: "Vem marcada como “em andamento”, sem julgar as metas — igual à tela." },
        ],
      },
      {
        titulo: "Semana a semana",
        print: { chave: "atend-painel-semanas", legenda: "O tempo de resposta de cada pessoa nas últimas 8 semanas." },
        itens: [
          { n: 1, titulo: "Indicador", texto: "Qual número mostrar: respondidas, respondidas no marketplace, tempo de resposta, tempo de resposta no marketplace, dentro da meta, 1º contato, fechadas sem resposta, conversas resolvidas, reabertas, casos encerrados, tempo do caso, reembolsos, nota da monitoria ou mensagens enviadas." },
          { n: 2, titulo: "Semanas", texto: "Cada coluna é uma semana (o dia é o domingo). A destacada é a escolhida em cima; clicar na data escolhe aquela semana. Com meta cadastrada, ela aparece embaixo e o número fica verde ou vermelho (a semana em andamento não é julgada)." },
          { n: 3, titulo: "Time", texto: "A célula inteira, semana a semana." },
        ],
      },
      {
        titulo: "Metas da equipe e de cada atendente",
        texto: "As metas são por semana (domingo a sábado) e valem a partir da semana escolhida: esta ou a próxima. Mudar a meta não muda o passado: cada semana é julgada pela meta que valia nela. Nenhuma meta vem preenchida: só aparece o que você cadastrar.",
        print: { chave: "atend-metas", legenda: "Metas da equipe (Equipe → Metas da equipe, ou o botão Metas do Painel da célula)." },
        itens: [
          { n: 1, titulo: "A partir de", texto: "Esta semana ou a próxima. O formulário mostra o que vale na semana escolhida." },
          { n: 2, titulo: "Respondidas por semana", texto: "Quantas respostas cada atendente deve dar na semana: rodadas do WhatsApp mais respostas no Mercado Livre e na Shopee. Proporcional aos dias disponíveis (ausências contam)." },
          { n: 3, titulo: "Tempo de resposta máximo", texto: "A mediana do tempo de resposta (horário útil) não pode passar disto. As outras metas (dentro da meta, 1º contato, fechadas sem resposta, casos encerrados) seguem a mesma ideia: em branco = sem meta." },
          { n: 4, titulo: "Nota da monitoria", texto: "A média mínima das avaliações da semana (0 a 100)." },
          { n: 5, titulo: "Vigências", texto: "As metas anteriores, de quando valeram e quem cadastrou." },
        ],
      },
      {
        titulo: "A meta de uma pessoa",
        print: { chave: "atend-metas-pessoa", legenda: "Equipe → ⋯ da pessoa → Metas." },
        itens: [
          { n: 1, titulo: "Campo preenchido", texto: "Vale para esta pessoa no lugar da meta da equipe." },
          { n: 2, titulo: "Campo vazio", texto: "Vale a meta da equipe (ela aparece apagada no campo). Para voltar a seguir a equipe, apague o campo e salve." },
        ],
      },
      {
        titulo: "Horário e metas",
        texto: "Vale para o time inteiro, no Painel do atendimento e aqui, e muda as contas na hora, inclusive as do passado. Só se altera aqui.",
        print: { chave: "atend-painel-config", legenda: "O botão “Horário e metas”, no topo do Painel da célula." },
        itens: [
          { n: 1, titulo: "Início e fim", texto: "O horário de atendimento. É dele que sai o tempo em horário útil." },
          { n: 2, titulo: "Dias", texto: "Os dias em que há atendimento. Dia desmarcado não conta no horário útil." },
          { n: 3, titulo: "1ª resposta em até", texto: "A meta, em minutos, de tempo até a resposta (horário útil)." },
          { n: 4, titulo: "Dentro da meta", texto: "Quantos por cento das rodadas o time quer responder dentro da meta de minutos." },
          { n: 5, titulo: "Taxa de resposta", texto: "Quantos por cento das rodadas que pediam resposta o time quer responder." },
        ],
      },
      {
        titulo: "Resumo semanal",
        texto: "Toda segunda às 8h37 quem recebe os alertas da célula (os gestores com o app Atendimento que não são atendentes da equipe) ganha uma notificação com a semana que acabou, de domingo a sábado. Os números são os deste painel. Clicar na notificação abre o Painel da célula naquela semana. Nasce desligado.",
        print: { chave: "atend-painel-resumo", legenda: "O botão “Resumo semanal”, no topo do Painel da célula." },
        itens: [
          { n: 1, titulo: "Enviar toda segunda", texto: "Liga e desliga o envio. Cada semana é enviada uma vez só." },
          { n: 2, titulo: "Recebem", texto: "Quem vai receber: as mesmas pessoas dos alertas do Ao vivo." },
          { n: 3, titulo: "Prévia", texto: "O texto da última semana fechada, como ele sai: respondidas (WhatsApp + marketplace, com a variação sobre a semana anterior), dentro da meta, tempo de resposta (mediana em horário útil), sem resposta e fechadas sem resposta (quando há), CSAT da semana, o que espera o gestor agora (notas baixas a tratar e escalados abertos) e o motivo mais tratado (com o motivo ao resolver ligado)." },
          { n: 4, titulo: "Enviados", texto: "Os últimos resumos que saíram, com quando e para quantas pessoas." },
        ],
      },
    ],
  },
  {
    id: "atendimento-ao-vivo",
    titulo: "Ao vivo",
    rota: "/atendimento/ao-vivo",
    resumo:
      "O que espera resposta AGORA na célula (WhatsApp dos números de atendimento, Mercado Livre e Shopee), com quem está cada cliente e há quanto tempo, e os alertas que o gestor recebe no sininho e no celular. A régua de “esperando” é a mesma da Minha fila do atendente.",
    regras: {
      colaborador: ["Quem tem o Admin vê a tela inteira."],
      gestor: [
        "A tela se atualiza sozinha a cada 30 segundos.",
        "A Produção do dia mostra o que cada pessoa fez hoje ou ontem, em todos os números de WhatsApp, e à parte as respostas no Mercado Livre e na Shopee.",
        "Trocar o responsável na linha passa o cliente para a pessoa (ou o deixa sem dono). Se alguém mudou antes, a tela avisa com quem está e não troca.",
        "Os alertas nascem DESLIGADOS. Recebem os gestores que têm o app Atendimento e não são atendentes da equipe.",
        "Alerta de risco: um por mensagem do cliente que fala em Procon, Reclame Aqui, advogado, golpe etc., no máximo um por conversa a cada 6 horas.",
        "Alerta de espera: um resumo quando há clientes esperando além do tempo escolhido, repetido no intervalo escolhido enquanto durar.",
        "Tocar no alerta abre esta tela, já com o cliente destacado.",
      ],
    },
    blocos: [
      {
        titulo: "A fila de agora",
        print: { chave: "atend-ao-vivo", legenda: "Quem espera resposta, quem está com cada um, e a equipe neste momento." },
        itens: [
          { n: 1, titulo: "Alertas", texto: "Mostra se os alertas estão ligados e abre a configuração." },
          { n: 2, titulo: "Há mais de…", texto: "Quantos clientes esperam além do tempo dos alertas. O total, a espera mais antiga e os com risco ficam ao lado." },
          { n: 3, titulo: "Sem dono", texto: "Quem espera sem responsável. Clicar filtra a lista." },
          { n: 4, titulo: "Atendente", texto: "Situação (disponível, em pausa, ausente, fora do horário da escala), quantos esperam por ele, em atendimento e casos abertos, a espera mais antiga e a última resposta. Embaixo da situação, a presença: “app aberto” quando o app Atendimento da pessoa está aberto e em uso, “fora do app há 12 min” quando parou de avisar (em laranja se ela está como disponível) e “app não aberto” quando nunca abriu. Com limite cadastrado, “Abertos: 9 de 15” é a mesma conta da coluna Abertos da Equipe, a que a distribuição usa; vira “No limite” quando ela para de mandar para a pessoa. Clicar filtra a lista pela pessoa." },
          { n: 5, titulo: "Risco", texto: "A mensagem fala em Procon, Reclame Aqui, advogado, golpe ou parecido." },
          { n: 6, titulo: "Responsável", texto: "Passa o cliente para outra pessoa da equipe, ou deixa sem dono." },
          { n: 7, titulo: "Abrir", texto: "Abre a conversa, a reclamação ou a devolução no app Atendimento." },
        ],
      },
      {
        titulo: "Produção do dia",
        print: { chave: "atend-ao-vivo-producao", legenda: "O que cada pessoa fez hoje, em todos os números." },
        itens: [
          { n: 1, titulo: "Hoje ou ontem", texto: "O dia mostrado. Hoje se atualiza a cada minuto; ontem é o dia fechado." },
          { n: 2, titulo: "O dia de cada número", texto: "Quantos clientes pediram resposta naquele número, quantos foram respondidos, quantos ainda esperam e quantas mensagens o time enviou. “Fora da célula” marca o número que não é de atendimento (o dos disparos)." },
          { n: 3, titulo: "Respondidas", texto: "Vezes em que o cliente pediu resposta e a pessoa respondeu, e quantas dessas ficaram dentro da meta de tempo. A resposta conta no dia em que foi dada, mesmo que o cliente tenha escrito na véspera." },
          { n: 4, titulo: "Tempo de resposta", texto: "Metade das respostas da pessoa saiu em até esse tempo, contado só dentro do horário de atendimento." },
          { n: 5, titulo: "Enviadas", texto: "Mensagens que a pessoa enviou no WhatsApp (texto, foto, áudio, documento e modelo enviado por ela). Embaixo, quantas foram em número fora da célula e quantas falharam. Avisos automáticos não contam." },
          { n: 6, titulo: "Por conversa", texto: "Enviadas dividido pelos clientes a quem a pessoa escreveu. É o que dá sentido ao número de enviadas: o mesmo total pode ser muitos clientes ou muito vai-e-vem com poucos." },
          { n: 7, titulo: "Marketplace", texto: "Respostas enviadas pelo sistema ao comprador do Mercado Livre e da Shopee. Não entram em Enviadas. A coluna só aparece quando houve alguma." },
          { n: 8, titulo: "Atividade por hora", texto: "Uma barra por hora do dia, da altura das mensagens enviadas naquela hora, com o horário da primeira e da última." },
          { n: 9, titulo: "Fora da equipe", texto: "Quem respondeu sem estar na Equipe (o gestor, por exemplo) aparece pelo nome, marcado. Quem é da equipe e não fez nada aparece com zero." },
          { titulo: "Como ler", texto: "É a mesma conta da tabela “Por atendente” do Resumo das Conversas do app Atendimento, somando todos os números. O Painel da célula conta só os números da célula, por semana, e credita a resposta à semana em que o cliente escreveu; por isso os dois não são o mesmo número." },
          { titulo: "Online e em pausa", texto: "Embaixo do nome: quanto tempo a pessoa ficou online no dia e quanto ficou em pausa (a pausa, só dentro do horário de atendimento). Online é o app Atendimento aberto numa aba à vista, ou em que a pessoa mexeu nos últimos 5 minutos: o app avisa de minuto em minuto, e três minutos sem aviso encerram o período. Só a equipe é registrada; o gestor que não é da equipe não tem tempo online. O registro começou em 21/12/2026: dia anterior aparece sem o tempo online." },
          { titulo: "O que a presença não faz", texto: "Não muda a distribuição nem os alertas: quem está disponível e dentro do horário continua recebendo atendimento mesmo com o app fechado. Ela serve para o gestor ver, não para o sistema decidir." },
          { titulo: "Total", texto: "Soma respondidas, enviadas, resolvidas e marketplace. Conversas e tempo não são somados: o mesmo cliente pode ter sido atendido por duas pessoas." },
        ],
      },
      {
        titulo: "Jornada, dia a dia",
        print: { chave: "atend-ao-vivo-jornada", legenda: "Os dias de uma pessoa: a jornada cadastrada, o app aberto e as mensagens." },
        itens: [
          { n: 1, titulo: "Período", texto: "Os últimos 7, 14 ou 30 dias, até hoje." },
          { n: 2, titulo: "Jornada", texto: "O horário cadastrado na escala da pessoa (Equipe) para aquele dia. Dia fora da escala aparece como “Sem jornada”; dia de folga, férias ou atestado registrados aparece com o motivo." },
          { n: 3, titulo: "App aberto", texto: "A hora em que a pessoa abriu o app Atendimento pela primeira vez no dia e a última em que ele estava aberto. “agora” quando está aberto neste momento; “Não abriu” quando não abriu no dia." },
          { n: 4, titulo: "Com o app", texto: "Quanto tempo o app ficou aberto dentro da jornada, de quanto da jornada já passou, e o percentual. Hoje conta até agora." },
          { n: 5, titulo: "Sem o app", texto: "O tempo da jornada em que o app não estava aberto. O almoço entra aqui: a escala não tem intervalo." },
          { n: 6, titulo: "Mensagens na jornada", texto: "Mensagens que a pessoa enviou dentro do horário da jornada: WhatsApp, em todos os números, mais as respostas dadas pelo sistema no Mercado Livre e na Shopee. Fica em laranja quando a jornada passou e nenhuma mensagem saiu." },
          { n: 7, titulo: "Fora da jornada", texto: "O que a pessoa fez fora do horário: mensagens enviadas e tempo com o app aberto. Em dia sem jornada, tudo o que houve aparece aqui." },
          { n: 8, titulo: "1ª e última mensagem", texto: "A hora da primeira e da última mensagem que a pessoa enviou no dia, dentro ou fora da jornada." },
          { n: 9, titulo: "Período", texto: "A soma dos dias. O tempo de app soma só os dias medidos; as mensagens somam todos." },
          { titulo: "No cartão do atendente", texto: "Em “Equipe agora”, a linha “Jornada 08:00–17:00: app 4h12 de 5h10” é o dia de hoje: tempo com o app aberto, de quanto da jornada já passou." },
          { titulo: "Sem pausa", texto: "Ninguém precisa avisar pausa, almoço ou saída. A conta usa só o que o sistema registra sozinho: o app aberto e as mensagens enviadas." },
          { titulo: "Como ler", texto: "App aberto não é o mesmo que atender: leia o tempo com o app junto das mensagens. Muito tempo com o app e poucas mensagens, ou mensagens só fora da jornada, são o que vale olhar. O app aberto conta numa aba à vista, ou em que a pessoa mexeu nos últimos 5 minutos." },
          { titulo: "Desde quando", texto: "O registro do app aberto começou em 21/12/2026: os dias anteriores aparecem com “—” nas colunas de app, e naquele dia a conta vale só do começo do registro em diante (“medido em parte”). As mensagens têm histórico e aparecem em qualquer dia." },
        ],
      },
      {
        titulo: "Jornada da equipe",
        print: { chave: "atend-ao-vivo-jornada-resumo", legenda: "Com mais de uma pessoa na equipe, a soma do período por pessoa." },
        itens: [
          { n: 1, titulo: "Atendente", texto: "Clicar na linha, ou no cartão da pessoa em “Equipe agora”, abre os dias dela." },
          { n: 2, titulo: "Dias sem mensagem", texto: "Dias com jornada em que a pessoa não enviou nenhuma mensagem dentro dela." },
        ],
      },
      {
        titulo: "Esperando ao fim do dia",
        print: { chave: "atend-ao-vivo-serie", legenda: "Com quantos clientes esperando cada dia fechou, nos últimos 14 dias." },
        itens: [
          { n: 1, titulo: "O dia", texto: "A altura é quantos clientes esperavam resposta no fim do horário de atendimento. A parte âmbar são os que já esperavam além do tempo dos alertas. Passe o mouse para ver o pico do dia." },
          { n: 2, titulo: "Hoje", texto: "O dia de hoje vale até a última medição, feita de hora em hora." },
          { titulo: "Desde quando", texto: "A medição começou em 21/12/2026. A seção aparece quando há pelo menos dois dias medidos." },
        ],
      },
      {
        titulo: "Alertas",
        print: { chave: "atend-ao-vivo-alertas", legenda: "O que avisa o gestor, e quando." },
        itens: [
          { n: 1, titulo: "Alertas ligados", texto: "Liga ou desliga todos os alertas. Ao ligar, só conta o que acontecer dali em diante." },
          { n: 2, titulo: "Cliente esperando há mais de", texto: "A partir de quanto tempo de espera o cliente entra no resumo." },
          { n: 3, titulo: "Repetir o resumo a cada", texto: "De quanto em quanto tempo o resumo volta enquanto houver gente esperando." },
          { n: 4, titulo: "Mensagem de risco", texto: "Avisa na hora quando o cliente fala em Procon, Reclame Aqui, advogado, golpe ou parecido." },
          { n: 5, titulo: "Só no horário de atendimento", texto: "Fora do horário do “Horário e metas”, nenhum alerta sai." },
          { n: 6, titulo: "Recebem", texto: "Quem recebe os alertas: os gestores com o app Atendimento que não são atendentes da equipe." },
        ],
      },
    ],
  },
  {
    id: "atendimento-escalados",
    titulo: "Escalados",
    rota: "/atendimento/escalados",
    resumo:
      "O que os atendentes escalaram para o gestor decidir: reembolso, devolução, ameaça de Procon, caso fora do roteiro. O atendente escala no próprio atendimento (botão “Escalar”); aqui você vê o que espera, abre o atendimento, trata pela tela normal e marca como resolvido.",
    regras: {
      colaborador: ["Quem tem o Admin vê a lista inteira."],
      gestor: [
        "A cada escalada chega um aviso no sininho (e no celular, se estiver ativado); a bolinha roxa do menu mostra quantas esperam.",
        "Enquanto está escalado, o atendimento NÃO conta nas métricas do atendente.",
        "Resolver pede a decisão (opcional), que vai para quem escalou.",
      ],
    },
    blocos: [
      {
        titulo: "Os números dos últimos 30 dias",
        print: { chave: "atend-escalados-numeros", legenda: "Quantos foram escalados, quanto tempo até resolver e quem escalou." },
        itens: [
          { n: 1, titulo: "Escalados e resolvidos", texto: "Quantos atendimentos foram escalados nos últimos 30 dias, quantos já foram resolvidos e quantos foram desfeitos por quem escalou." },
          { n: 2, titulo: "Tempo até resolver", texto: "Metade dos escalados foi resolvida em até esse tempo, contado de quando o atendente escalou até o gestor resolver. Embaixo, o tempo em que 90% foram resolvidos." },
          { n: 3, titulo: "Aguardando agora", texto: "Quantos esperam o gestor neste momento, de qualquer data, e há quanto tempo espera o mais antigo." },
          { n: 4, titulo: "Quem escalou e de onde", texto: "Quantos cada pessoa escalou e de qual canal vieram." },
        ],
      },
      {
        titulo: "A lista",
        print: { chave: "atend-escalados", legenda: "Aguardando: o que ainda espera o gestor, o mais antigo primeiro." },
        itens: [
          { n: 1, titulo: "Aguardando e Resolvidos", texto: "Aguardando mostra o que ainda espera; Resolvidos, o que foi resolvido (com a decisão) ou desfeito." },
          { n: 2, titulo: "O motivo", texto: "O que o atendente escreveu ao escalar." },
          { n: 3, titulo: "Quem e quando", texto: "Quem escalou e há quanto tempo espera." },
          { n: 4, titulo: "Abrir", texto: "Abre o atendimento no app Atendimento (a conversa, a reclamação ou a devolução), para tratar." },
          { n: 5, titulo: "Resolver", texto: "Pede a decisão (opcional) e avisa quem escalou." },
          { n: 6, titulo: "Desfazer", texto: "Devolve o atendimento para a fila de quem escalou, sem resolver." },
        ],
      },
    ],
  },
  {
    id: "atendimento-csat",
    titulo: "CSAT",
    rota: "/atendimento/csat",
    resumo:
      "A pesquisa de satisfação que o cliente recebe depois do atendimento no CarboZé SAC: a nota de 1 a 5, por atendente e no período. A mesma tela aparece para quem atende, na aba CSAT da tela da célula do Painel do atendimento, só com os próprios números.",
    regras: {
      colaborador: ["Quem tem o Admin vê a tela inteira."],
      gestor: ["Vê a célula inteira ou uma pessoa, e liga ou desliga a pesquisa."],
    },
    blocos: [
      {
        titulo: "A pesquisa de satisfação",
        print: { chave: "atend-csat", legenda: "CSAT: a nota que o cliente deu ao atendimento do CarboZé SAC." },
        itens: [
          { n: 1, titulo: "Pesquisa ligada | desligada", texto: "Liga ou desliga o envio da pesquisa. Desligada, nada sai; o que já foi respondido continua na tela." },
          { n: 2, titulo: "Atendente", texto: "Toda a célula ou uma pessoa." },
          { n: 3, titulo: "CSAT", texto: "De quem respondeu, quantos deram nota 4 ou 5. Ao lado: a nota média, quantos responderam e quantos ficaram insatisfeitos (nota 1 ou 2)." },
          { n: 4, titulo: "Por atendente", texto: "O CSAT, a média e as respostas de cada um. Clicar no nome filtra a tela por aquela pessoa." },
          { n: 5, titulo: "Últimas avaliações", texto: "Cada nota, de quem e quando. O nome do cliente abre a conversa no Atendimento." },
          { titulo: "Quando a pesquisa sai", texto: "Alguns minutos depois que a conversa do CarboZé SAC é marcada como resolvida, se alguém do time respondeu e a janela de 24 h do WhatsApp ainda está aberta. O cliente toca em “Avaliar” e escolhe a nota de 1 a 5; a nota não reabre a conversa. Cada cliente recebe no máximo uma pesquisa por semana, e a nota vale para quem marcou a conversa como resolvida." },
          { n: 6, titulo: "Notas baixas", texto: "As notas 1 e 2 viram tarefa: a bolinha vermelha conta as que ninguém pegou ainda (a mesma do item CSAT no menu)." },
        ],
      },
      {
        titulo: "Notas baixas: tratar o cliente insatisfeito",
        print: { chave: "atend-csat-notas", legenda: "Notas baixas: o que ainda precisa de alguém." },
        itens: [
          { n: 1, titulo: "Abertas | Encerradas | Todas", texto: "Abertas = a tratar e em contato. As que ninguém pegou vêm primeiro." },
          { n: 2, titulo: "A nota", texto: "1 ou 2 estrelas." },
          { n: 3, titulo: "O cliente", texto: "Abaixo, quem atendeu e o número. Clicar na linha abre a nota." },
          { n: 4, titulo: "Situação", texto: "A tratar, Em contato (com quem pegou) ou Encerrada (com o desfecho)." },
          { titulo: "O aviso", texto: "Quando um cliente dá nota baixa, os gestores do atendimento recebem um aviso no sininho (e no celular, se ativado). O toque abre a nota direto." },
        ],
      },
      {
        titulo: "Uma nota aberta",
        print: { chave: "atend-csat-nota", legenda: "Encerrando uma nota baixa: como terminou e o que foi feito." },
        itens: [
          { n: 1, titulo: "Abrir a conversa", texto: "A conversa do cliente no Atendimento, para ler o que aconteceu e falar com ele." },
          { n: 2, titulo: "Histórico", texto: "Quem fez o quê e quando: em contato, anotações, encerramento e reabertura." },
          { n: 3, titulo: "Como terminou", texto: "Cliente recuperado; Sem retorno do cliente; Não procede (exige dizer por quê); Virou caso no pós-venda." },
          { n: 4, titulo: "Observação", texto: "O que foi feito. Em contato, “Anotar” acrescenta uma anotação sem mudar a situação." },
          { n: 5, titulo: "Encerrar", texto: "Fecha a nota. Encerrada, ela pode ser reaberta pelo botão “Reabrir”." },
          { titulo: "Duas pessoas na mesma nota", texto: "Se outra pessoa mudou a nota enquanto ela estava aberta, o sistema recusa e pede para atualizar a tela." },
        ],
      },
    ],
  },
  {
    id: "atendimento-motivos",
    titulo: "Motivos",
    rota: "/atendimento/motivos",
    resumo:
      "Do que os clientes trataram e como terminou cada atendimento, a partir da classificação que quem atende faz ao marcar a conversa como resolvida. Daqui também se liga a classificação e se edita a lista de motivos e desfechos.",
    regras: {
      colaborador: ["Quem tem o Admin vê a tela inteira."],
      gestor: ["Liga ou desliga a classificação, deixa obrigatória e edita a lista."],
    },
    blocos: [
      {
        titulo: "O relatório",
        print: { chave: "atend-motivos", legenda: "Motivos dos últimos 30 dias, de toda a célula." },
        itens: [
          { n: 1, titulo: "Pedindo ao resolver | Desligado", texto: "Ligada, todo “Resolver” das Conversas pergunta o motivo e o desfecho antes de resolver. Desligada, o Resolver segue com um clique." },
          { n: 2, titulo: "Obrigatório", texto: "Ligado, some o “Resolver sem classificar” do diálogo." },
          { n: 3, titulo: "Editar lista", texto: "Abre a lista de motivos e desfechos — veja abaixo." },
          { n: 4, titulo: "Resolvidas · Classificadas · Sem classificar", texto: "As conversas resolvidas por alguém do time no período (nos números de atendimento), quantas delas foram classificadas e quantas ficaram sem." },
          { n: 5, titulo: "Do que o cliente tratou", texto: "Os motivos, do mais frequente ao menos, e embaixo de cada um como esses atendimentos terminaram." },
          { n: 6, titulo: "Como terminou", texto: "Os desfechos do período." },
          { n: 7, titulo: "Por atendente", texto: "Quantas cada pessoa resolveu e quantas classificou. Clicar no nome filtra a tela por ela." },
          { titulo: "Classificar depois", texto: "Quem resolveu sem classificar pode classificar depois, pelo painel do contato da conversa resolvida — enquanto ela continuar resolvida." },
        ],
      },
      {
        titulo: "A lista de motivos e desfechos",
        print: { chave: "atend-motivos-lista", legenda: "A lista que aparece no diálogo de resolver." },
        itens: [
          { n: 1, titulo: "Renomear", texto: "Troca o nome. Os atendimentos já classificados passam a mostrar o nome novo." },
          { n: 2, titulo: "Na lista", texto: "Desligado, o item some do diálogo de resolver e continua nos atendimentos antigos. Nada é apagado." },
          { n: 3, titulo: "Adicionar", texto: "Põe um motivo (ou desfecho) novo na lista, logo antes de “Outro”." },
        ],
      },
    ],
  },
  {
    id: "atendimento-dimensionamento",
    titulo: "Dimensionamento",
    rota: "/atendimento/dimensionamento",
    resumo:
      "Quantos atendentes a célula precisa em cada dia da semana e em cada hora, pelo volume que chegou nas últimas semanas, comparado com a escala cadastrada na Equipe. Serve para montar turnos e para saber quando contratar.",
    regras: {
      colaborador: ["Quem tem o Admin vê a tela."],
      gestor: ["Só a gestão da célula lê e muda os parâmetros (o banco recusa o resto)."],
    },
    blocos: [
      {
        titulo: "A grade",
        print: { chave: "atend-dimensionamento", legenda: "Os últimos 28 dias, com duas pessoas na escala e uma ainda sem escala." },
        itens: [
          { n: 1, titulo: "Parâmetros", texto: "Os minutos de trabalho de cada atendimento, a ocupação e quantas semanas entram na conta — veja abaixo." },
          { n: 2, titulo: "Dias de base", texto: "Quantos dias inteiros, até ontem, entram na média, sempre em blocos de 7 (cada dia da semana entra o mesmo número de vezes). Não é a semana de domingo a sábado do Painel da célula: as datas ao lado dizem o período. Mais dias suavizam um dia atípico; menos mostram melhor uma mudança recente." },
          { n: 3, titulo: "Precisa / escala · Chegadas", texto: "A grade mostra quantas pessoas cada hora pede contra quantas a escala põe ali, ou só quantos atendimentos chegam, em média por semana." },
          { n: 4, titulo: "Chegadas por semana", texto: "Atendimentos que pediram resposta no WhatsApp da célula (os números com fila na Equipe, hoje o CarboZé SAC) mais as mensagens de comprador do Mercado Livre e da Shopee respondidas pelo sistema." },
          { n: 5, titulo: "Pico", texto: "A hora que mais pede gente, e quantas pessoas." },
          { n: 6, titulo: "Horas-pessoa por semana", texto: "A soma do que a grade pede contra a soma do que a escala oferece. Escala muito maior que a necessidade quase sempre é gente na hora errada, não gente demais: veja onde estão as horas vermelhas." },
          { n: 7, titulo: "Horas sem gente suficiente", texto: "Quantas horas da semana pedem mais gente do que a escala tem, e quantas delas caem dentro do horário de atendimento." },
          { n: 8, titulo: "A grade dia × hora", texto: "Em cada hora: quantos precisa / quantos na escala. Vermelho = falta gente; verde = coberto; cinza = fora do horário de atendimento. Passe o mouse para ver as chegadas e os minutos de trabalho daquela hora." },
          { n: 9, titulo: "Escala da equipe", texto: "A escala vigente hoje de cada atendente ativo. Quem está “sem escala” não entra na conta — cadastre a escala na Equipe." },
          { titulo: "Como a conta é feita", texto: "Precisa = chegadas da hora × minutos de trabalho de cada uma ÷ 60 ÷ ocupação, arredondado para cima com uma folga de 0,25 — hora com duas mensagens por semana não pede uma pessoa, e 1,1 pessoa não pede duas. Na escala = a fração da hora que cada escala cobre (quem entra às 8h30 conta meia pessoa às 8h). Líder não entra: só atendentes ativos." },
          { titulo: "O que a conta não sabe", texto: "Os minutos de trabalho são uma estimativa: no WhatsApp o atendimento é picado e o tempo de cada um não aparece nos dados. Ajuste pelo que a monitoria mostra. Mensagem respondida direto no painel do Mercado Livre ou da Shopee não entra nas chegadas." },
        ],
      },
      {
        titulo: "Parâmetros",
        print: { chave: "atend-dimensionamento-parametros", legenda: "Os parâmetros da conta." },
        itens: [
          { n: 1, titulo: "Minutos por atendimento no WhatsApp", texto: "Quanto trabalho, em média, cada atendimento que pede resposta dá: ler, consultar o pedido, responder. Padrão 4." },
          { n: 2, titulo: "Minutos por mensagem no marketplace", texto: "O mesmo para cada mensagem de comprador no Mercado Livre e na Shopee. Padrão 5." },
          { n: 3, titulo: "Ocupação", texto: "Quanto da hora uma pessoa passa de fato atendendo. 75% (o padrão) deixa folga para registro, pausa curta e caso difícil; 100% é ninguém respirar." },
          { n: 4, titulo: "Semanas de base", texto: "O padrão do filtro de semanas da tela." },
        ],
      },
    ],
  },
  {
    id: "atendimento-feedbacks",
    titulo: "Feedback 1:1",
    rota: "/atendimento/feedbacks",
    resumo:
      "O registro das conversas individuais com cada pessoa da equipe: o que foi bem, o que melhorar, os combinados (com prazo) e a data do próximo 1:1. Quem recebe o 1:1 é avisado, lê em Atendimento → Meus 1:1, marca os combinados que fez e dá ciência.",
    regras: {
      colaborador: ["Quem tem o Admin vê a tela inteira."],
      gestor: [
        "Registra, edita e exclui um 1:1 enquanto a pessoa não deu ciência. Depois da ciência o registro não muda: corrigir é registrar um 1:1 novo.",
        "A nota privada nunca aparece para a pessoa.",
      ],
    },
    blocos: [
      {
        titulo: "A equipe",
        print: { chave: "atend-feedbacks", legenda: "Cada pessoa da equipe com o último e o próximo 1:1." },
        itens: [
          { n: 1, titulo: "Pessoa", texto: "Clique para abrir o histórico de 1:1 dela. Também se chega por Equipe → ⋯ → Feedback 1:1." },
          { n: 2, titulo: "Próximo", texto: "A data combinada no último 1:1. Em vermelho, com “atrasado”, quando já passou." },
          { n: 3, titulo: "Combinados", texto: "Quantos combinados dos 1:1 dessa pessoa ainda não foram feitos." },
          { n: 4, titulo: "Sem ciência", texto: "1:1 que a pessoa ainda não leu e confirmou." },
        ],
      },
      {
        titulo: "O histórico de uma pessoa",
        print: { chave: "atend-feedbacks-pessoa", legenda: "Os números, os combinados em aberto e os 1:1 anteriores." },
        itens: [
          { n: 1, titulo: "Registrar 1:1", texto: "Abre o registro de um 1:1 novo — veja abaixo." },
          { n: 2, titulo: "Últimas 4 semanas", texto: "Os números da pessoa nas quatro últimas semanas fechadas, os mesmos do Painel da célula: respondidas (WhatsApp, Mercado Livre e Shopee), dentro da meta, tempo de resposta (mediana em horário útil), fechadas sem resposta, casos encerrados e a nota da monitoria. Embaixo, o CSAT dos últimos 28 dias. Cada 1:1 guarda a foto desses números do dia em que foi registrado." },
          { n: 3, titulo: "Combinados em aberto", texto: "Os combinados de todos os 1:1 que ainda não foram feitos. Marque quando a pessoa cumprir — ela também pode marcar." },
          { n: 4, titulo: "Um 1:1", texto: "A data, quem registrou, o próximo 1:1 e se a pessoa já deu ciência." },
          { n: 5, titulo: "Nota privada", texto: "O que só a gestão lê. Não aparece para a pessoa." },
          { n: 6, titulo: "⋯", texto: "Editar ou excluir, enquanto a pessoa não deu ciência." },
          { n: 7, titulo: "Comentário do atendente", texto: "O que a pessoa escreveu ao dar ciência." },
        ],
      },
      {
        titulo: "Registrar um 1:1",
        print: { chave: "atend-feedbacks-registrar", legenda: "O registro do encontro." },
        itens: [
          { n: 1, titulo: "Data do 1:1", texto: "O dia da conversa (hoje ou antes)." },
          { n: 2, titulo: "Próximo 1:1", texto: "Quando vai ser o próximo. Passou da data sem um 1:1 novo, a lista mostra “atrasado”." },
          { n: 3, titulo: "O que foi bem", texto: "O que reconhecer." },
          { n: 4, titulo: "O que melhorar", texto: "Os pontos de desenvolvimento." },
          { n: 5, titulo: "Combinados", texto: "As ações combinadas, cada uma com prazo opcional. Elas aparecem para a pessoa e ficam em aberto até alguém marcar como feitas." },
          { n: 6, titulo: "Nota privada", texto: "Para a gestão. A pessoa não vê." },
          { titulo: "Ao salvar", texto: "A pessoa recebe o aviso no sininho e no celular, e o 1:1 aparece em Atendimento → Meus 1:1. Quando ela der ciência, quem registrou é avisado." },
        ],
      },
    ],
  },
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
          { n: 13, titulo: "Metas da equipe", texto: "As metas semanais de cada atendente (veja “Painel da célula → Metas da equipe e de cada atendente”)." },
          { n: 14, titulo: "Fora do horário", texto: "A pessoa tem escala e agora está fora dela: não recebe atendimento novo e o que já está com ela continua com ela, como na pausa. Embaixo, a escala (dias e horário) e, se houver, a próxima escala já marcada." },
          { n: 3, titulo: "Situação", texto: "Na equipe (todos), Disponíveis, Pausados, Ausentes e Fora da equipe, com quantos há em cada. O número respeita a busca e a fila escolhidas." },
          { n: 4, titulo: "Buscar pessoa", texto: "Pelo nome, sem precisar de acento." },
          { n: 5, titulo: "Pessoa", texto: "Nome e papel (Atendente ou Líder). Se aparecer “sem o app Atendimento”, a pessoa perdeu o acesso ao app e não consegue trabalhar a fila: libere em TI → Usuários." },
          { n: 6, titulo: "Filas da pessoa", texto: "Em quais filas ela atende. Muda em ⋯ → Editar." },
          { n: 7, titulo: "Situação da pessoa", texto: "Disponível, Pausado (desde quando), Fora do horário ou o motivo da ausência (até quando). Embaixo, a escala da pessoa e a próxima ausência marcada, se houver. Disponível = está na equipe, não está pausada, não tem ausência hoje e está dentro da escala (quem não tem escala recebe a qualquer hora)." },
          { n: 8, titulo: "Abertos", texto: "Quantas conversas e casos estão com a pessoa agora, e o limite dela (“9 / 15”). Em vermelho quando chegou ao limite: a distribuição para de mandar para ela até baixar. Conta conversa que não foi resolvida nem está aguardando, e caso aberto que não está esperando o cliente ou um terceiro." },
          { n: 9, titulo: "Pausar / Retomar", texto: "Para quando a pessoa sai mais cedo ou precisa parar um pouco: pausada, ela não recebe atendimento novo, mas o que já está com ela continua com ela. A própria pessoa também pode se pausar, na Minha fila do Atendimento. Para dias inteiros, use Ausências." },
          { n: 10, titulo: "Mais ações", texto: "Editar, Ausências, Escala, Histórico, Redistribuir abertos e Tirar da equipe." },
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
          { n: 6, titulo: "Metas", texto: "As metas desta pessoa (só de atendente). Campo vazio segue a meta da equipe." },
          { n: 7, titulo: "Escala", texto: "Os dias e o horário de trabalho da pessoa." },
        ],
      },
      {
        titulo: "Escala",
        print: { chave: "atend-equipe-escala", legenda: "A escala de uma atendente: segunda a sexta, das 8h às 17h." },
        texto: "Fora da escala a pessoa não recebe atendimento novo e fica com o que já tem, como na pausa; quando o horário começa, volta a receber sozinha. Quem não tem escala recebe a qualquer hora. A meta de volume (respondidas, casos) conta os dias da escala: quem trabalha três dias por semana tem a meta de três dias.",
        itens: [
          { n: 1, titulo: "Agora", texto: "A escala que vale hoje e se a pessoa está dentro dela neste momento." },
          { n: 2, titulo: "Dias", texto: "Clique para marcar ou desmarcar. Sem nenhum dia marcado = sem escala." },
          { n: 3, titulo: "O dia todo", texto: "Ligado, a pessoa recebe a qualquer hora nos dias marcados." },
          { n: 4, titulo: "Início e fim", texto: "O horário de Brasília. Às 17:00 em ponto a pessoa já está fora." },
          { n: 5, titulo: "A partir de", texto: "Hoje ou um dia à frente. Escala marcada para o futuro aparece embaixo da situação na lista da Equipe e só vale naquele dia." },
          { n: 6, titulo: "Vigências", texto: "As escalas anteriores e as já marcadas. Uma que ainda não começou pode ser desfeita; as que já valeram ficam, porque foram elas que contaram nas metas da época." },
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
      "A avaliação de qualidade do atendimento. Toda segunda o sistema sorteia, para cada atendente da equipe, atendimentos ENCERRADOS por ele na semana anterior (conversas que ele marcou como resolvidas e casos de pós-venda que ele encerrou). Você lê o atendimento, responde o checklist e o sistema dá a nota. O atendente vê as dele, já avaliadas, no Atendimento, em Minhas monitorias (chega um aviso no sininho), e dá ciência ou contesta. A contestação chega no seu sininho e você responde aqui.",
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
          { n: 10, titulo: "Contestações", texto: "As contestações de todas as semanas. O número é quantas esperam resposta. Veja “Contestações”, abaixo." },
          { n: 11, titulo: "Contestada", texto: "O atendente discordou da nota e espera a sua resposta. Abra para responder." },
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
        titulo: "Contestações",
        texto: "Quando o atendente discorda da avaliação, ele contesta com o motivo. Você e quem avaliou recebem um aviso no sininho, que abre a avaliação.",
        print: { chave: "atend-monitoria-contestacoes", legenda: "Duas contestações esperando resposta e uma já respondida." },
        itens: [
          { n: 1, titulo: "Abertas · Respondidas · Todas", texto: "Abre nas que esperam resposta. Não depende da semana escolhida na tela." },
          { n: 2, titulo: "A contestação", texto: "Quem contestou, o cliente, o motivo e quando. Clique para abrir a avaliação." },
          { n: 3, titulo: "Situação", texto: "Aberta, Mantida ou Revista, com a nota atual ao lado." },
        ],
      },
      {
        titulo: "Responder a contestação",
        texto: "A avaliação abre com a contestação em destaque, acima do checklist.",
        print: { chave: "atend-monitoria-contestada", legenda: "Uma contestação aberta, com a resposta escrita para manter a nota." },
        itens: [
          { n: 1, titulo: "O motivo", texto: "O que o atendente escreveu. Leia junto com a conversa ou o caso, à esquerda." },
          { n: 2, titulo: "Resposta", texto: "A explicação para o atendente. Obrigatória para manter a nota; opcional ao revisar." },
          { n: 3, titulo: "Manter a nota", texto: "Fecha a contestação sem mudar a avaliação. O atendente recebe a resposta no sininho." },
          { n: 4, titulo: "Revisar", texto: "Para dar razão ao atendente, mude as respostas do checklist (ou o comentário)." },
          { n: 5, titulo: "Revisar a nota", texto: "Salva a nova avaliação e fecha a contestação como revista. O atendente recebe a nota nova e precisa dar ciência de novo." },
          { titulo: "Uma vez por avaliação", texto: "Respondida, aquela avaliação não pode ser contestada de novo. A contestação e a resposta ficam guardadas na avaliação." },
        ],
      },
      {
        titulo: "Pedir monitorias",
        texto: "Além do sorteio da semana, você monta o seu: o que quer ver, quantas por atendente e de quem. Entram na lista da semana escolhida, com a etiqueta de como entraram.",
        print: { chave: "atend-monitoria-pedir", legenda: "Pedido: 5 resolvidas, 2 em atendimento agora e 2 com nota 1 no CSAT, de toda a equipe." },
        itens: [
          { n: 1, titulo: "O que", texto: "Resolvidas na semana; Em atendimento agora (a conversa ou o caso que ainda está com a pessoa, até este momento — para ver o meio do atendimento antes de ele acabar); ou uma nota do CSAT (1 a 5), para ver por que o cliente deu aquela nota, inclusive quando a culpa não foi do atendente." },
          { n: 2, titulo: "Quantas", texto: "Quantas de cada atendente, de 1 a 50. Se a pessoa não tem tantas, vêm as que houver." },
          { n: 3, titulo: "Adicionar linha", texto: "Monte o pedido como quiser: por exemplo, 2 com nota 1 e 2 com nota 3." },
          { n: 4, titulo: "De quem", texto: "Toda a equipe ou só quem você marcar." },
          { n: 5, titulo: "Pedir", texto: "Sorteia na hora. O mesmo atendimento nunca entra duas vezes, e a mesma conversa entra uma vez por semana." },
          { titulo: "As etiquetas na lista", texto: "“Em atendimento” e “CSAT 1” (a nota) mostram como a monitoria entrou. Sem etiqueta: sorteio da semana ou resolvida pedida." },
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
