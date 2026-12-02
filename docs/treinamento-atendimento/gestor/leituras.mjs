// ─────────────────────────────────────────────────────────────────────────────
// As LEITURAS do minicurso "Gestão da célula de atendimento" (markdown).
// Cada título vira âncora no Academy; as questões apontam para elas.
// ⚠️ Fiel ao Admin → Atendimento: apps/admin/src/docs/secoes/atendimento.ts.
// ─────────────────────────────────────────────────────────────────────────────

export const LEITURAS = {
  rotina: {
    titulo: "Leitura: a rotina e os interruptores",
    texto: `# A rotina do gestor da célula

Tudo o que o gestor usa mora no **Admin → Atendimento**. O atendente trabalha no app Atendimento e não vê estas telas.

## Ao começar o dia

1. **Ao vivo** — quem espera resposta agora, há quanto tempo, com quem e se há **risco** (Procon, Reclame Aqui, advogado, golpe). Comece pelo "Sem dono" e pela espera mais antiga.
2. **Escalados** — o que os atendentes deixaram para você decidir. Enquanto está escalado, o atendimento não conta nas métricas de quem escalou: deixar parado ali esconde o problema dos números.
3. **CSAT → Notas baixas** — cliente que deu nota 1 ou 2 e ainda não foi procurado.
4. **Equipe** — quem está ausente hoje, pausado, fora do horário ou no limite de abertos.

## Toda segunda

1. **Resumo semanal** (se ligado): chega às 8h37 com a semana que acabou, de domingo a sábado.
2. **Painel da célula** — a última semana COMPLETA, pessoa a pessoa, com as metas.
3. **Monitoria** — o sorteio da semana anterior (às 06:23, se ligado). Avalie, e responda as contestações.

## Todo mês

1. **Dimensionamento** — a escala cobre as horas que pedem gente?
2. **Metas** — ainda fazem sentido? Mudar vale desta semana ou da próxima em diante; o passado é julgado pela meta que valia.
3. **Feedback 1:1** com cada pessoa — "Próximo" atrasado aparece em vermelho.
4. **Motivos** — do que os clientes mais trataram e como terminou.

## O que nasce desligado

Nenhuma automação da célula liga sozinha. Cada uma tem o seu interruptor:

| O quê | Onde se liga |
| --- | --- |
| Distribuição automática (por fila) | Equipe → cartão da fila |
| Alertas do gestor (risco e espera) | Ao vivo → Alertas |
| Pesquisa de satisfação (CSAT) | CSAT → Pesquisa ligada |
| Motivo e desfecho ao resolver | Motivos → Pedindo ao resolver |
| Resumo semanal | Painel da célula → Resumo semanal |
| Sorteio automático da monitoria | Monitoria → Checklist → Sortear toda segunda |
| Responder pelo sistema no Mercado Livre e na Shopee | pelo TI |

## A ordem para ligar

1. **Equipe completa e com escala** — sem isso a distribuição, a meta de volume e o dimensionamento erram.
2. **Distribuição**, uma fila por vez. Só conta o que chegar depois de ligar: o que já estava parado continua em "Sem responsável".
3. **Alertas** — avisam quem gere, não quem atende.
4. **Motivos** — primeiro sem obrigar; depois de a equipe se acostumar, obrigatório.
5. **CSAT** e **resumo semanal**, quando os números já forem lidos toda semana.
`,
  },

  equipe: {
    titulo: "Leitura: equipe, escala e distribuição",
    texto: `# Equipe, escala e distribuição

## Quem pode receber agora

**Disponível** = está na equipe, não está pausado, não tem ausência hoje e está **dentro da escala**. Quem não tem escala cadastrada recebe a qualquer hora.

| Situação | Recebe atendimento novo? | O que já está com a pessoa |
| --- | --- | --- |
| Disponível | Sim, até o limite de abertos | Fica com ela |
| Pausado | Não | Fica com ela |
| Fora do horário da escala | Não | Fica com ela (como na pausa) |
| Ausente (folga, férias, atestado) | Não | Com a distribuição ligada, casos abertos e conversas em que o cliente espera resposta vão para quem está disponível |
| Fora da equipe | Não | Com a distribuição ligada, volta ao rodízio |

- **Pausa** é para horas: sair mais cedo, parar um pouco. A própria pessoa também se pausa na Minha fila.
- **Ausência** é para dias inteiros. O "Até" é o último dia fora; no dia seguinte a pessoa volta sozinha.
- A conversa que está **aguardando o cliente** fica com a pessoa ausente até o cliente escrever de novo.

## Papel e limite

- **Atendente** recebe pela distribuição. **Líder** só recebe quando nenhum atendente pode (reserva).
- **Limite de abertos**: chegou nele, a distribuição para de mandar até baixar. Contam conversas não resolvidas nem aguardando, e casos abertos que não esperam o cliente ou um terceiro.
- Só **atendente** vira dono sozinho ao responder. Gestor e líder que respondem não viram donos — para pegar, usam "Assumir".

## A distribuição

- Ligada por **fila** (WhatsApp do SAC, casos de pós-venda, Mercado Livre, Shopee).
- Só conta o que chegar **depois de ligar**.
- **Rodízio**: vai para quem recebeu há mais tempo. **Menos ocupado**: vai para quem tem menos abertos — use quando alguém volta de férias e a equipe está desequilibrada.
- Ninguém disponível: o atendimento fica sem dono, e aparece no Ao vivo.
- **Redistribuir abertos** (⋯ da pessoa): tira tudo o que está aberto com ela e manda pelo rodízio. Antes, a tela diz quantos vão e quantos ficariam sem dono.

## A escala

- Dias e horário de Brasília. Às 17:00 em ponto, quem sai às 17:00 já está fora.
- Vale a partir de hoje ou de um dia à frente. A que já valeu não se apaga: foi ela que contou nas metas da época.
- A meta de volume é proporcional aos dias da escala e às ausências.

## O dimensionamento

**Precisa** = chegadas da hora × minutos de trabalho de cada uma ÷ 60 ÷ ocupação, arredondado para cima com folga de 0,25.

- **Chegadas**: atendimentos que pediram resposta no WhatsApp da célula mais mensagens de comprador do Mercado Livre e da Shopee respondidas pelo sistema, em média por semana.
- **Ocupação** 75% deixa folga para registro e caso difícil; 100% é ninguém respirar.
- **Na escala** = a fração da hora que cada escala cobre (quem entra às 8h30 conta meia pessoa às 8h). Só atendentes ativos; quem está sem escala não entra.
- Escala total maior que a necessidade, com horas vermelhas, quase sempre é **gente na hora errada**, não gente demais.
- Os minutos por atendimento são estimativa: ajuste pelo que a monitoria mostra.
`,
  },

  dia: {
    titulo: "Leitura: o dia a dia do gestor",
    texto: `# O dia a dia do gestor

## Ao vivo

- Atualiza sozinho a cada 30 segundos. A régua de "esperando" é a mesma da Minha fila do atendente.
- **Sem dono**: quem espera sem responsável. Clicar filtra a lista.
- **Responsável** na linha passa o cliente para outra pessoa. Se alguém mudou antes, a tela avisa com quem está e não troca.
- **Risco**: a mensagem fala em Procon, Reclame Aqui, advogado, golpe ou parecido.

## Os alertas

- Nascem desligados. Recebem os gestores com o app Atendimento que **não** são atendentes da equipe.
- **Risco**: um por mensagem, no máximo um por conversa a cada 6 horas.
- **Espera**: um resumo quando há clientes esperando além do tempo escolhido, repetido no intervalo escolhido enquanto durar.
- Com "Só no horário de atendimento", nada sai fora do horário do "Horário e metas".
- Ao ligar, só conta o que acontecer dali em diante.

## Escalados

- O atendente escala no próprio atendimento, com o motivo (reembolso, devolução, ameaça, caso fora do roteiro).
- Enquanto está escalado, o atendimento **não conta nas métricas** do atendente.
- **Abrir** leva ao atendimento no app Atendimento para tratar. **Resolver** pede a decisão (opcional), que vai para quem escalou. **Desfazer** devolve à fila de quem escalou, sem resolver.
- Escalado parado é atendimento parado: o cliente continua esperando.

## Nota baixa no CSAT

- Nota 1 ou 2 vira tarefa e avisa os gestores no sininho.
- **A tratar** → **Em contato** → **Encerrada** com o desfecho: Cliente recuperado, Sem retorno do cliente, Não procede (exige dizer por quê) ou Virou caso no pós-venda.
- "Anotar" acrescenta anotação sem mudar a situação. Encerrada pode ser reaberta.
- Duas pessoas na mesma nota: o sistema recusa a segunda e pede para atualizar.
`,
  },

  numeros: {
    titulo: "Leitura: as definições dos números",
    texto: `# As definições dos números

Os números do Painel da célula são os MESMOS do Painel do atendimento (app Atendimento), separados por semana (domingo a sábado) e só da célula.

## Respondidas

Rodadas do cliente no WhatsApp que pediam resposta e foram respondidas por alguém do time, mais as respostas enviadas pelo sistema no Mercado Livre e na Shopee. Resposta dada direto no painel do Mercado Livre ou da Shopee não tem dono e não conta.

## Tempo de resposta

A **mediana**, em horário útil (o do "Horário e metas"). O do time é a mediana de **todas** as respostas, não a média das pessoas.

## Dentro da meta

- **Do time**: respondidas dentro da meta ÷ as que pediam resposta, **contando a que esperou além da meta sem resposta**.
- **Da pessoa**: dentro da meta ÷ as respondidas dela.

Por isso o time pode estar abaixo de todos os atendentes: a conversa que ninguém respondeu pesa no time e em ninguém.

## Fechadas sem resposta

A rodada pedia resposta, ninguém escreveu e alguém marcou resolvido ou aguardando. Sem esta métrica, fechar sem responder **melhoraria** o tempo de resposta. É a primeira coisa a olhar quando o tempo melhora de repente.

## Resolvidas no 1º contato

Resolvido numa rodada só, sem o cliente voltar a pedir nada em 7 dias. Só se julga o que já passou dos 7 dias: na semana que acabou, ainda aparece "—".

## Metas

- Semanais, valem a partir desta semana ou da próxima. Mudar não muda o passado.
- Respondidas e casos são **proporcionais aos dias disponíveis**: 2 dias de férias numa semana de 5 transformam a meta de 100 em 60 — com a semana inteira fora, não há meta de volume. A do time é a soma das pessoas.
- A semana em andamento não é julgada.
- Campo vazio na meta da pessoa = segue a meta da equipe.

## Horário e metas

Vale para o time inteiro e **muda as contas na hora, inclusive as do passado**. Mexer no horário muda o tempo útil de semanas já fechadas.

## CSAT

- A pesquisa sai depois que a conversa do CarboZé SAC é marcada como resolvida, se alguém do time respondeu e a janela de 24 h ainda está aberta.
- No máximo uma pesquisa por cliente por semana. A nota vale para **quem marcou como resolvida**.
- CSAT = das respostas, quantas deram 4 ou 5.

## Motivos

- Ligado, todo "Resolver" pergunta motivo e desfecho. Obrigatório tira o "Resolver sem classificar".
- Renomear muda o nome nos atendimentos antigos; desligar um item tira da lista e mantém nos antigos.

## Cobrar com justiça

- Compare a pessoa com ela mesma, semana a semana, antes de comparar com o time.
- Volume baixo com dias fora é a meta proporcional funcionando, não falta.
- Tempo ótimo com "fechadas sem resposta" alto não é desempenho.
- Semana em andamento não é semana para cobrar.
`,
  },

  pessoas: {
    titulo: "Leitura: monitoria e 1:1",
    texto: `# Monitoria e 1:1

## O sorteio

- Toda segunda (se ligado) o sistema sorteia, para cada atendente, atendimentos **encerrados** por ele na semana anterior: conversas que ele marcou como resolvidas e casos que ele encerrou. Padrão: 5 por pessoa.
- "Sortear" completa a semana na tela até o número; o que já foi sorteado continua.
- **Pedir monitorias**: resolvidas, **em atendimento agora** (para ver o meio do atendimento antes de acabar) ou uma **nota do CSAT** (para entender por que o cliente deu aquela nota).

## A nota

- Responda todos os critérios: Sim, Não ou Não se aplica. "Não se aplica" fica fora da conta.
- Nota = peso dos "Sim" ÷ peso dos "Sim" e "Não" × 100.
- Um "Não" em critério **crítico** zera a nota.
- "O que faltou" aparece no "Não", e o comentário é o retorno para o atendente: o que foi bem e o que mudar.
- **Descartar** é para o que não serve (teste, engano): pede o motivo e sorteia outro da mesma pessoa.
- Reavaliar mantém os critérios daquela avaliação e exige ciência de novo.

## Contestação

- O atendente contesta com o motivo; você e quem avaliou recebem aviso.
- **Manter a nota** exige resposta escrita. **Revisar** é mudar o checklist e salvar como revista — o atendente recebe a nota nova e dá ciência de novo.
- Uma contestação por versão da avaliação.
- Contestação respondida em dias vale mais que contestação ganha: ela diz que a régua é a mesma para todos.

## O 1:1

- O que foi bem, o que melhorar, **combinados com prazo** e a data do próximo 1:1.
- Os números das últimas 4 semanas fechadas e o CSAT de 28 dias ficam guardados como foto do dia.
- A **nota privada** nunca aparece para a pessoa.
- Depois que a pessoa dá ciência, o registro não muda: corrigir é registrar um 1:1 novo.

## Um 1:1 que funciona

1. Comece pelo que foi bem, com exemplo (uma conversa da monitoria).
2. Um ou dois pontos a melhorar, nunca dez.
3. Cada ponto vira combinado com prazo — e o próximo 1:1 começa por eles.
4. Use os números para perguntar, não para acusar: "o tempo subiu na quinta, o que aconteceu?"
`,
  },
};
