// ─────────────────────────────────────────────────────────────────────────────
// As LEITURAS da trilha de atendimento (aula do tipo "leitura" no Carbo
// Academy, markdown). Os fluxos entram como imagem — os mesmos slides da tela
// de Fluxos do Atendimento (`/fluxos-posvenda/pagina-N.jpg`, gerados por
// docs/posvenda/gerar-pptx.mjs + publicar-nos-apps.mjs).
//
// ⚠️ Cada `## título` vira uma âncora (#avaria-vazamento…): as questões apontam
// para elas no "material de apoio". Mudou um título, confira `questoes.mjs`.
// ⚠️ Fiel a apps/atendimento/src/lib/posvendaCasos.ts e à documentação do app.
// ─────────────────────────────────────────────────────────────────────────────

const IMG = (n, legenda) => `![${legenda}](https://atendimento.carbohub.com.br/fluxos-posvenda/pagina-${n}.jpg)`;
const FLUXOS_APP = "https://atendimento.carbohub.com.br/pos-venda/fluxos";

export const LEITURAS = {
  celula: {
    titulo: "Leitura: como a célula funciona",
    texto: `# Como a célula funciona

Consulta rápida das regras do dia a dia. Volte aqui sempre que tiver dúvida.

## Os números

| Número | Para quê | O que cai na caixa |
| --- | --- | --- |
| **CarboZé** | Tudo o que é automático: avisos do pedido, oferta de recompra, lembrete de carrinho | A resposta do cliente a esses avisos |
| **CarboZé SAC** | O atendimento: dúvidas, ajuda e pós-venda | O trabalho da célula |
| **CarboVAPT** | O outro produto, a descarbonização | Clientes do CarboVAPT |

> A mesma pessoa em dois números são **duas conversas**, cada uma com a sua janela de 24 h.

## A Minha fila

- Tudo o que está com você: conversas, Mercado Livre, Shopee e casos de pós-venda. Quem espera há mais tempo vem primeiro.
- **Pausar** é para almoço e reunião: você não recebe nada novo e o que já está com você continua com você.
- **Folga, férias e atestado** não são pausa: o gestor registra a ausência no Admin, e o que espera resposta vai para quem está disponível.
- Você tem um **limite** de atendimentos abertos. Chegou nele, a distribuição para de mandar para você até algum ser resolvido.
- Quem é atendente da equipe e **responde uma conversa sem dono** (ou abre um caso) vira o responsável por ela.

## A janela de 24 horas

- Só dá para escrever livremente ao cliente até **24 h depois da última mensagem DELE**.
- A nossa mensagem **não abre** a janela. Só o cliente abre, escrevendo.
- Janela fechada: o campo de resposta some. O caminho é o **modelo de retomada** (uma vez por dia por conversa) ou esperar o cliente escrever. Os avisos automáticos não servem para responder dúvida.
- O relógio de cada conversa: cinza com folga, **laranja** com menos de 6 h, **vermelho** com menos de 1 h. Responda primeiro a que fecha antes.

## As situações da conversa

| Situação | Quem marca | Quando |
| --- | --- | --- |
| **Aberto** | O sistema | O cliente escreveu por último e ninguém respondeu |
| **Em atendimento** | O sistema | O time respondeu por último |
| **Aguardando** | Você | Você espera algo do cliente (foto, comprovante) ou de outra área |
| **Resolvido** | Você | O assunto acabou |

> Aguardando e Resolvido **voltam a Aberto sozinhos** quando o cliente escreve de novo, e a tela avisa que a conversa foi reaberta.

## Ferramentas da conversa

- **Recado interno**: só o time vê, fica no ponto da conversa, aceita imagem e PDF e funciona com a janela fechada.
- **Respostas rápidas**: digite \`/\` e o atalho. O texto é colado no campo, nunca enviado direto: ajuste antes de mandar.
- **Reagir** com emoji não é responder: a conversa continua esperando alguém escrever.
- **Parar de enviar ofertas**: o cliente deixa de receber recompra e lembrete de carrinho em todos os números; os avisos do pedido continuam.
- **Resolver com motivo**: com a classificação ligada, todo Resolver pergunta do que o cliente tratou e como terminou.

## Escalar para o gestor

Use quando a decisão não é sua:

- ameaça de **Procon**, golpe, cliente muito exaltado;
- reembolso ou condição **fora do roteiro**;
- aceitar, propor ou contestar uma **devolução da Shopee**.

Escalar pede uma linha dizendo por quê. O atendimento continua no seu nome, ganha a etiqueta roxa, sai da sua Minha fila e das suas métricas, e você é avisado quando o gestor resolver.
`,
  },

  tipificacao: {
    titulo: "Leitura: tabela de tipificação",
    texto: `# Tabela de tipificação

**O tipo é o problema, não o pedido.** “Quero devolver” é o que o cliente pede; o tipo é o que aconteceu. Antes de tipificar, confira a prova: as **fotos** para o produto, o **rastreio** para a entrega e a **data do recebimento** para o arrependimento.

## Os nove tipos

| Tipo | O que aconteceu | Sinal que decide |
| --- | --- | --- |
| **Produto faltante** | Chegou incompleto | Veio **parte** do pedido |
| **Avaria / vazamento** | Chegou danificado | Caixa **amassada, molhada**, frasco quebrado no caminho |
| **Defeito / não funcionou** | Problema no produto | Caixa **intacta** e problema de fábrica (lacre, tampa, cheiro, validade) — ou “não vi resultado” |
| **Produto errado** | Veio outro produto | Veio **outra coisa** que não a comprada |
| **Arrependimento** | Desistiu da compra | Veio **exatamente** o comprado, **sem problema**, e ele não quer mais |
| **Entregue e não recebido** | Rastreio diz entregue | Rastreio marca **ENTREGUE** |
| **Atraso / extravio** | Ainda não chegou | Rastreio **não** diz entregue: parado ou atrasado |
| **Devolvido ao remetente** | Voltou para nós | Rastreio diz **devolvido ao remetente** |
| **Outro assunto** | Dúvida, NF, cadastro | Não é problema com produto nem com entrega |

## Os pares que mais se confundem

### Vazou: avaria ou defeito?
- Caixa amassada, molhada, frasco quebrado na viagem → **Avaria**.
- Caixa intacta, lacre rompido de fábrica, tampa mal fechada → **Defeito**.
- Abriu como Avaria e era fabricação? No passo “De onde veio o dano?”, a resposta “Do próprio produto” **muda o caso para Defeito**.

### Faltou ou veio errado?
- Dois kits comprados e um entregue → **Faltante**.
- Comprou o frasco e veio o sachê → **Errado**.
- Caixa aberta e faltando frasco → continua **Faltante** (o roteiro abre reclamação na transportadora quando a embalagem chega violada).

### Não chegou: qual dos três?
- Rastreio **entregue** → Entregue e não recebido.
- Rastreio **parado / atrasado** → Atraso / extravio.
- Rastreio **devolvido** → Devolvido ao remetente.

### Arrependimento ou outra coisa?
- “Quero devolver” **com problema** relatado → o tipo é o do problema (avaria, defeito, errado…).
- “Não vi resultado” → **Defeito / não funcionou**: o roteiro orienta o uso primeiro. Só vira Arrependimento se, orientado, ele quiser devolver.
- Desistir **antes de receber** também é Arrependimento: o roteiro cancela (ainda não saiu) ou orienta a recusar na entrega (a caminho).

## Prazos que mudam a resposta

| Situação | Prazo |
| --- | --- |
| Arrependimento (art. 49) | **7 dias a partir do recebimento**. Depois disso, sem defeito, recusa justificada por escrito |
| Vício do produto: faltante, avaria, defeito, errado (art. 18) | Resolver em até **30 dias** da abertura do caso |
| Primeira resposta a uma reclamação no WhatsApp | **24 horas úteis** (segunda a sexta) |

> O prazo de 7 dias é **só** do arrependimento. Produto com defeito recebido há 20 dias não é recusado por prazo: segue o roteiro de Defeito.

## O que o cliente pode escolher

| Tipo | Escolhas do cliente |
| --- | --- |
| Faltante | Receber o que faltou · reembolso do que faltou · desfazer a compra |
| Avaria / Defeito | Outro produto · dinheiro de volta · abatimento (fica com o produto) |
| Produto errado | Receber o produto certo · reembolso integral |
| Arrependimento (dentro do prazo) | Reembolso integral (frete incluído); troca só se o cliente preferir |
| Entregue e não recebido / Atraso (extravio) | Reenvio · reembolso integral |
| Devolvido ao remetente | Reenvio para o endereço confirmado · reembolso integral |

**A escolha é sempre do cliente.** O atendente pergunta; não decide por ele.
`,
  },

  fluxos: {
    titulo: "Leitura: os fluxos do pós-venda",
    texto: `# Os fluxos do pós-venda

Cada tipo de caso segue um roteiro passo a passo, pelo Código de Defesa do Consumidor, até o desfecho. Aqui estão todos, para estudar e consultar. No trabalho, a mesma página existe no Atendimento, com os atalhos clicáveis: [abrir os fluxos no Atendimento](${FLUXOS_APP}).

## Como ler um fluxo

1. Ache o passo em que o caso **está** e leia só a pergunta dele.
2. A sua resposta é uma das **setas**: siga a que corresponde ao que aconteceu.
3. As pílulas verdes são as **mensagens prontas**: digite \`/\` e o atalho no campo de resposta.
4. “→ vá ao passo N” e “→ pág. N” indicam que o caminho continua em outro ponto ou outro fluxo.
5. O topo de cada fluxo lembra o artigo do CDC e o prazo para resolver.

${IMG(2, "Qual fluxo seguir")}

## Produto faltante

Chegou incompleto (art. 19). Pede-se as fotos (caixa fechada com etiqueta, lacre, o que veio dentro), confere-se se a embalagem chegou **lacrada** — violada abre reclamação na transportadora — e compara-se com o pedido. Faltou de verdade: o cliente escolhe completar, abater ou desfazer a compra. Está tudo lá: mostra-se ao cliente o que compõe o pedido.

${IMG(3, "Fluxo: produto faltante")}

## Avaria / vazamento

Chegou danificado (art. 18). Fotos (caixa por fora com etiqueta, produto danificado, vídeo), e a pergunta que decide: **de onde veio o dano?** Transporte → reclamação na transportadora e a escolha do cliente. Fabricação → o caso muda para Defeito. Na troca, o produto novo vai **sem custo** e o danificado **não precisa voltar**.

${IMG(4, "Fluxo: avaria ou vazamento")}

## Defeito / não funcionou

Problema no produto (art. 18). Primeiro: o que o cliente relata? **Dúvida de uso** → orientar (dosagem, abastecimento, tempo de uso). **Defeito** → fotos com lote e validade. As fotos mostram o defeito? Sim → escolha do cliente. Não há defeito → recusa por escrito, com o motivo. **Precisa ver o produto** → etiqueta reversa com frete nosso, e confere-se quando voltar.

${IMG(5, "Fluxo: defeito (parte 1)")}

${IMG(6, "Fluxo: defeito (parte 2)")}

## Produto errado

Veio outro produto. Foto do que chegou e da etiqueta. Chegou mesmo um produto diferente? O cliente escolhe receber o certo — vai junto a etiqueta reversa do errado, os **dois fretes são nossos** e o certo **não espera** o errado voltar — ou o reembolso integral, depois da reversa. Se a foto mostra o produto do pedido, responde-se por escrito com a justificativa.

${IMG(7, "Fluxo: produto errado")}

## Arrependimento

Desistiu da compra (art. 49). O primeiro passo pergunta se o pedido já foi entregue: **ainda não saiu** → cancelar no Bling e na loja e pedir o estorno; **a caminho** → orientar a recusar na entrega. Já recebeu: pediu **até 7 dias** depois de receber? Não → o cliente relata defeito? Sim muda para Defeito; não, recusa por escrito. Dentro do prazo → fotos: **lacrado** segue para a reversa (frete nosso); **aberto** só é recusado se não houver defeito. Quando o produto volta e confere, reembolso integral (frete incluído) ou troca, se o cliente preferir.

${IMG(8, "Fluxo: arrependimento (parte 1)")}

${IMG(9, "Fluxo: arrependimento (parte 2)")}

${IMG(10, "Fluxo: arrependimento (parte 3)")}

## Entregue e não recebido

O rastreio diz entregue (art. 35). Confere-se o comprovante (data, hora, endereço, quem recebeu), pede-se para procurar com portaria, vizinhos e familiares. Não apareceu → reclamação na transportadora. Comprovou a entrega → envia-se o comprovante ao cliente. Extravio ou sem comprovação → o cliente escolhe reenvio ou reembolso integral.

${IMG(11, "Fluxo: entregue e não recebido")}

## Atraso / extravio

Ainda não chegou (art. 35). O rastreio decide: **a caminho no prazo** → informar a previsão e acompanhar; **parado ou atrasado** → reclamação na transportadora; **voltando ao remetente** → muda para Devolvido. Extravio confirmado → reenvio ou reembolso integral.

${IMG(12, "Fluxo: atraso ou extravio")}

## Devolvido ao remetente

Voltou para nós. Por quê? Endereço incorreto ou ninguém para receber → confirmar endereço e melhor horário (se o erro foi do endereço que o cliente informou, o novo frete pode ser combinado com ele) e perguntar se ele ainda quer receber. O cliente recusou → muda para Arrependimento.

${IMG(13, "Fluxo: devolvido ao remetente")}

## Reembolso pelo Financeiro

Vale para todos os tipos. **Quem atende pede; quem paga é o Financeiro.** No pedido vão o valor (integral = tudo o que foi pago, frete incluído; parcial = o que faltou ou o abatimento), a forma (Pix, estorno na plataforma, transferência) e os dados — o estorno não precisa de dados bancários. O caso **espera** o Financeiro: pago, vai sozinho para “Enviar o comprovante”; devolvido, volta para o pedido, com o motivo. O caso só encerra depois que o comprovante foi enviado ao cliente.

${IMG(14, "Fluxo: reembolso pelo Financeiro")}
`,
  },

  marketplaces: {
    titulo: "Leitura: Mercado Livre e Shopee",
    texto: `# Mercado Livre e Shopee

## Mercado Livre (conta Full)

- A tela junta **reclamações** e **mensagens** pós-venda. Ela lê uma cópia que o sistema busca a cada **15 minutos**: o que aconteceu há menos que isso pode ainda não estar aqui.
- Ler aqui **não marca como lido** no Mercado Livre.
- **Quem age**: “Você responde” (a vez é do vendedor), “Aguardando comprador” ou “Com o Mercado Livre”.
- **Prazo**: até quando o Mercado Livre espera a resposta. Em vermelho, falta menos de um dia — vem antes de tudo.
- **Para quem**: só os destinos que o Mercado Livre aceita naquela etapa. Depois que ele decide (por exemplo, aplica a devolução), o comprador costuma sair da lista; para **contestar**, escreva para a **Mediação**.
- A reclamação do Mercado Livre **não vira caso** do pós-venda: quem conduz é o Mercado Livre.
- Responder um item **sem dono** faz de você, atendente da equipe, o responsável.

## Shopee

- **Devoluções** e **chat** com o comprador.
- Aceitar a devolução, propor solução, aceitar a proposta do comprador e contestar são **decisões só do gestor** — aceitar reembolsa o comprador e não tem volta. No lugar delas, o atendente vê **Escalar para o gestor**.
- Enquanto o gestor decide, você pode conversar com o comprador pelo chat.

## Nos dois

> Precisa de decisão que não é sua? **Escale para o gestor**, com uma linha dizendo por quê. O que espera a sua resposta e está com você aparece também na **Minha fila**.
`,
  },

  checklist: {
    titulo: "Leitura: o checklist do bom atendimento",
    texto: `# O checklist do bom atendimento

Antes da prova, e antes de cada atendimento difícil.

## Antes de responder

- A conversa tem **dono**? Se é sua, assuma.
- Quanto falta para a **janela** fechar? A que fecha antes vem primeiro.
- Tem **pedido** ligado? Confira número, itens, data de entrega e **rastreio** antes de afirmar qualquer coisa.

## Ao tratar um problema

- **Tipifique pelo problema**, não pelo pedido. Confira a prova (fotos, rastreio, data).
- **Peça prova antes de oferecer** qualquer coisa.
- Siga o **fluxo** do tipo, passo a passo. Use a mensagem pronta do passo e ajuste o texto.
- **A escolha é do cliente**: pergunte, não decida por ele.
- Recusa é sempre **por escrito e com a justificativa**.
- Reembolso: você **pede**, o Financeiro **paga**, você manda o **comprovante**.

## Ao encerrar

- Esperando algo do cliente? **Aguardando**, não Resolvido.
- Acabou? **Resolva**, com o motivo e o desfecho certos.
- Deixou algo para o próximo? **Recado interno**.

## Nunca

- Prometer o que não é seu de decidir — **escale**.
- Mandar o cliente reclamar com a transportadora — quem resolve com o cliente somos nós.
- Recusar arrependimento fora do prazo **sem perguntar** se há problema no produto.
- Fazer Pix da sua conta, ou marcar como reembolsado antes do Financeiro pagar.
`,
  },
};
