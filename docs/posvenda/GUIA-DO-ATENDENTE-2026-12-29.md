# Pós-venda CarboZé: o que foi feito das sugestões de 28/12 e como usar

Situação em 29/12/2026. Este texto é para quem atende pelo sistema
(atendimento.carbohub.com.br), pessoa ou assistente no navegador. Ele responde
ao documento "Pós-venda CarboZé: correções e melhorias" de 28/12/2026, item por
item, e diz como usar o que entrou.

Legenda: **FEITO** já está no ar · **PARCIAL** entrou uma parte · **NÃO FEITO**
continua como antes · **DESCARTADO** o dono do processo decidiu não fazer.

---

## 1. O que muda no jeito de atender, em resumo

1. **O pedido está dentro da conversa.** No painel à direita da conversa, o
   cartão "Pós-venda" mostra os pedidos do telefone com etapa, valor, NF,
   rastreio, o último evento da transportadora, o prazo do CD e o caso. Não é
   mais preciso abrir Bling, Melhor Envio, PayT e Melhor Rastreio para isso.
2. **Antes de ofertar novo envio ou reembolso, leia o selo de prazo.** "No
   prazo do CD · n/5 dias úteis" quer dizer que o pedido ainda está no prazo
   normal: não se oferta. O sistema avisa em vermelho se você tentar.
3. **A escolha do cliente se registra em um clique**, no botão "Cliente
   escolheu" do pedido, dentro da conversa. Não se abre mais o caso passo a
   passo para isso, e o reenvio não vai mais para a planilha: ele entra no
   quadro de Reenvios.
4. **Não se pede confirmação de endereço no reenvio.** Vai para o endereço do
   pedido. Só preencha "Endereço novo" se o cliente informou outro.
5. **Fotos e vídeos de avaria** vão da conversa para o caso pelo botão "Anexar
   fotos". Não precisa salvar nem reenviar arquivo.
6. **Se aparecer "Fulano está respondendo agora", não responda por
   cima.** O responsável da conversa continua o mesmo: o aviso só mostra quem
   está escrevendo naquele momento. Se o sistema perguntar antes de enviar, leia o que a outra pessoa
   disse. Só use "Enviar mesmo assim" se a sua resposta ainda fizer sentido.
7. **Recado em vermelho no topo da conversa é ordem** (por exemplo "não
   conduzir, falar com o Lucas"). Leia antes de escrever.

---

## 2. Como usar cada coisa nova

### 2.1 Conversas (atendimento.carbohub.com.br/conversas)

- **Buscar cliente**: o campo de busca acha o telefone em qualquer formato (com
  ou sem 55, com ou sem DDD, com ou sem o nono dígito) e acha nome escrito com
  letra enfeitada. A busca olha o histórico inteiro do número, não só 30 dias.
- **Ordem "Janela fechando primeiro"**: no seletor de ordem da lista. Sobe quem
  espera resposta e vai perder a janela de 24 h antes, inclusive quem está em
  "Aguardando".
- **Transcrição do áudio**: embaixo do player aparece o texto do que foi
  falado (em itálico). Em áudio antigo, clique em "Transcrever". O texto é
  automático e pode errar nomes e números.
- **Quem está respondendo agora**: a linha da lista mostra o nome em amarelo
  ao lado do responsável, e a conversa mostra uma faixa amarela. O responsável
  não muda. A marca nasce quando a pessoa começa a
  escrever ou envia, e dura 10 minutos. Só abrir a conversa não marca nada.
- **Pergunta antes de enviar**: aparece quando outra pessoa está na conversa ou
  já respondeu depois da última mensagem do cliente. Mostra o que ela disse.
- **Recado em destaque**: na aba "Recado interno", o botão "Destacar". O recado
  fica em vermelho no topo e a linha da lista ganha um alfinete.
- **Cliente em outro número**: se o mesmo telefone falou em outro número nosso
  (CarboZé e CarboZé SAC, por exemplo), aparece a faixa "Também falou no ...".
  "Ver junto" mostra as duas conversas na mesma linha do tempo, só para
  leitura. Para responder na outra, clique no nome do número.
- **Lida e não lida**: quando um atendente da equipe abre a conversa, ela fica
  lida para todos. Quem entra com login de gestor que não é atendente da equipe
  NÃO marca como lida ao abrir: use "Marcar como lida" no topo da conversa.
- **Pesquisa de satisfação**: não sai mais para cliente com problema em aberto
  (etiqueta do grupo "em andamento" na conversa ou caso de pós-venda aberto).

Para automação: cada linha da lista tem o atributo `data-conversa` com o número
do cliente e `aria-current` na conversa aberta. Os botões têm nome de verdade
(`aria-label`), inclusive os que são só ícone.

### 2.2 O cartão Pós-venda dentro da conversa

Em cada pedido do cliente:

| Botão | Quando usar | O que acontece |
| --- | --- | --- |
| Abrir caso | O cliente trouxe um problema e ainda não há decisão | Abre o caso no primeiro passo do roteiro do tipo escolhido |
| Cliente escolheu | Você ofertou novo envio ou reembolso e o cliente respondeu | Abre o caso já no passo de destino, ou leva o caso aberto até lá |
| Anexar fotos | O pedido tem caso aberto | Marca fotos, vídeos e documentos da conversa e leva ao caso |

**Cliente escolheu, passo a passo**

1. Clique em "Cliente escolheu" no pedido certo (confira o número CZ).
2. Confira o motivo sugerido (atraso, extravio, avaria, falta de item, defeito,
   devolvido).
3. Marque **Novo envio** (ou **Reposição**, em avaria, falta e defeito) ou
   **Reembolso**.
4. Preencha "Endereço novo" só se o cliente informou outro.
5. Clique em "Registrar".

Depois disso:

- Novo envio ou Reposição: o pedido aparece no quadro de Reenvios, coluna
  "Aguardando etiqueta". A etiqueta continua sendo comprada no painel do
  Melhor Envio.
- Reembolso: o caso para no passo de pedir ao Financeiro. Abra o pedido no
  Pós-venda (a seta ao lado do pedido) e preencha valor, forma e chave.

**Aviso em vermelho no "Cliente escolheu"**: em oferta por atraso, se o pedido
está dentro do prazo do CD, ou se o pacote está andando (evento há menos de 7
dias e previsão não vencida), o sistema avisa e só o gestor consegue registrar.
Quem entra com login de gestor consegue registrar mesmo assim: NÃO registre
sem falar com o gestor. O aviso existe para não reenviar o que vai chegar.

**Outros avisos do cartão**

- "Mercado Livre: atender pelo ML" e "Amazon: canal inativo", com o texto
  pronto para copiar. Esses pedidos não são tratados aqui.
- No topo, as compras pagas nos últimos 45 dias que ainda não viraram pedido.
  Serve para o cliente que pagou hoje e ainda não aparece.
- O status "Melhor Envio: etiqueta liberada", "Melhor Envio: recebido" e
  parecidos é o que o Melhor Envio informa, em português.

### 2.3 Pós-venda (atendimento.carbohub.com.br/pos-venda)

Três abas:

- **Todos os pedidos**: a consulta de qualquer pedido. Busca por cliente,
  telefone, CZ, rastreio ou NF. As setas andam uma semana.
- **Para tratar**: a fila do que pede ação agora.
  - "Cliente espera resposta": reclamou no WhatsApp e ninguém respondeu. Vem
    primeiro. O prazo é de 24 horas úteis.
  - "Precisamos agir": problema de entrega confirmado ou reclamação que voltou.
  - "Aguardando": está com a transportadora, tem reenvio a caminho, ou
    respondemos e o cliente não voltou há 7 dias.
  - Ficam fora: pedido no prazo do CD, Amazon e Mercado Livre, pedido que a
    transportadora já entregou, reclamação com mais de 30 dias ("Antigas").
- **Casos abertos**: filtros "Comigo", "Sem responsável", "Aguardando cliente",
  "Aguardando terceiro", "Aguardando Financeiro".

No rodapé da lista os botões se chamam "Próxima página" e "Página anterior".
As setas do topo se chamam "Próximo período" e "Período anterior".

**O pedido aberto** (clique na linha):

- No centro, o caso: histórico, passo atual e os botões da resposta.
- "Voltar passo" desfaz a última resposta.
- Menu "Mais ações" (⋯): "Ver o fluxo deste caso", "Cliente não respondeu",
  "Aberto por engano" e, quando o caso está no passo de enviar, **"O original
  foi entregue"**, que encerra sem reenviar.
- "Anexos": o que veio da conversa. Clique para ampliar.
- Bloco "Cliente": o botão "Conversa" abre a conversa do cliente. Se ele nunca
  conversou com a gente, o botão é **"Chamar no WhatsApp"**: mostra a mensagem,
  pede confirmação e envia o modelo de retomada pelo CarboZé SAC. Uma vez a
  cada 24 horas por cliente. Quem está em "Não contatar" não recebe.
- Tratativa "Aguardando transportadora": use quando há chamado aberto no
  Melhor Envio. O pedido sai de "Precisamos agir" e vai para "Aguardando".
- Caso aberto por gestor nasce com responsável "Ninguém". Quem for tratar
  clica em "Pegar".

### 2.4 Reembolso

1. Na conversa: "Cliente escolheu" → Reembolso. (Ou, no caso, o roteiro chega
   ao passo de reembolso.)
2. No pedido aberto do Pós-venda, passo "Pedir o reembolso ao Financeiro":
   valor, como devolver (Pix, estorno na plataforma, transferência) e a chave
   Pix ou os dados bancários, copiados da conversa.
3. Em pedido da PayT aparece o prazo de estorno: Pix até 89 dias depois da
   compra, cartão até 180 dias. Em vermelho, os dois passaram e o reembolso é
   feito por fora (Pix direto).
4. "Enviar ao Financeiro". O caso fica em "Aguardando Financeiro".
5. O Financeiro paga em finance.carbohub.com.br/reembolsos e anexa o
   comprovante. Se faltar dado, ele devolve com o motivo.
6. O caso volta no passo "enviar comprovante": "Enviar pelo WhatsApp" manda o
   arquivo ao cliente, ou "Já enviei por outro meio". Só aí o caso encerra.

O estorno na PayT continua sendo pedido à mão no painel da PayT. O sistema não
pede o estorno e não fecha o caso sozinho quando a PayT estorna.

**Reembolso que já foi feito por fora**: abra um caso do tipo "Compensação /
reembolso avulso", responda que já foi feito e registre valor, forma e quem
fez. Ele entra na aba "Feitos por fora" do Financeiro, que só confere.

**Caso parado em "enviar comprovante" de reembolso feito por outro caminho**:
feche com "Já enviei por outro meio".

### 2.5 Reenvios (atendimento.carbohub.com.br/ecommerce/esteira?quadro=reenvios)

Substitui a aba "Pendentes de envio" da planilha para tudo o que for
registrado daqui em diante.

- Colunas: Aguardando etiqueta · Etiqueta gerada · Em trânsito · Com problema ·
  Entregue · Encerrados (recolhida).
- O reenvio entra sozinho pelo "Cliente escolheu", pelo caso no passo de
  enviar, pela tratativa "Reenviado" ou quando o Melhor Envio mostra uma
  segunda etiqueta do mesmo pedido. "Novo reenvio" cria à mão pelo número do
  pedido.
- O sistema liga a etiqueta do Melhor Envio ao reenvio quando só há uma
  possível. Na dúvida, abra o reenvio e escolha a etiqueta na lista.
- O card diz o problema com os dias ("Atrasado 6 dias", "Parado há 19 dias").
  Os botões no topo filtram por tipo de problema.
- No reenvio aberto: "Anotação" (o porquê do problema, aparece no card),
  "Não enviar" antes da postagem ou "Encerrar reenvio" depois, sempre com
  motivo.
- "Pedido com reembolso" no card: o pedido tem reenvio a sair e um caso
  encerrado em reembolso. Não deixe sair os dois: fale com o gestor.

O quadro não compra etiqueta e não manda mensagem ao cliente. O rastreio do
reenvio é informado ao cliente por você, na conversa.

---

## 3. Situação de cada sugestão do documento

### 3.1 Regras do contador "Para tratar"

| Regra | Situação | Observação |
| --- | --- | --- |
| 1. Tirar Amazon e Mercado Livre | FEITO | Lista de canais é cadastro |
| 2. "Nunca postado" só depois de 5 dias úteis da compra | FEITO | Com feriados |
| 3. Caso com passo final concluído sai | FEITO | |
| 4. Cliente que já escolheu vai para "reenvio pendente" | FEITO | Fica em "Aguardando" e no quadro de Reenvios |
| 5. Atraso sem reclamação só se parado 7 dias ou previsão + 48 h | FEITO | Com chamado aberto: tratativa "Aguardando transportadora" |
| 6. Reconsultar o rastreio | FEITO | Robô a cada 5 minutos |
| 7. Separar "cliente espera resposta" de "precisamos agir" | FEITO | |
| Meta de 100 a 150 itens | NÃO ATINGIDA | Em 29/12 ainda perto de 470. Falta medir quantos já têm reenvio |

### 3.2 Bugs

| # | Bug | Situação | Observação |
| --- | --- | --- | --- |
| 1 | "Nunca postado" em pedido já coletado | FEITO (corrigido de novo em 29/12) | Lê a coleta na transportadora, também quando o evento chega sem o número do dicionário. Os pedidos são relidos em até 3 horas |
| 2 | "Etiqueta vencida" em pedido entregue | FEITO | |
| 3 | "Entregue" quando a transportadora marcou avariado | FEITO | Avaria, extravio e devolução viram problema |
| 4 | Rastreio parado de sincronizar | FEITO | Pedidos de até 400 dias são relidos |
| 5 | Nota 5 respondida como 4 | DESCARTADO | Não foi achado defeito: o sistema devolve a nota tocada |
| 6 | Pesquisa enviada com problema aberto | FEITO | |
| 7 | Busca por telefone | FEITO | |
| 8 | Nome com fonte especial; regra de lida | PARCIAL | Nome e busca resolvidos; gestor fora da equipe continua sem marcar lida ao abrir |
| 9 | Mensagem aparece só como "[promo Noronha]" | NÃO FEITO | Falta uma conversa de exemplo para medir |
| 10 | Rastreio aparece como "#" no aviso | NÃO FEITO | Falta uma conversa de exemplo para medir |
| 11 | Áudio do cliente | FEITO (esperando ligar) | O áudio toca em 1x, 1,5x e 2x. A transcrição está pronta: o texto do que foi falado aparece embaixo do player, e áudio antigo tem o botão "Transcrever". Só passa a funcionar depois que a chave do serviço de transcrição for cadastrada e a transcrição for ligada |
| 12 | Caso preso em "enviar comprovante" | DECIDIDO: manual | Fechar com "Já enviei por outro meio" |
| 13 | Encerrar: original entregue | FEITO | Menu ⋯ do caso |
| 14 | Botão "Seguinte" | FEITO | Agora "Próxima página" e "Próximo período" |
| 15 | Pedido pago hoje não aparece | PARCIAL | Aparece no cartão da conversa (compras ainda fora da Esteira); na lista do Pós-venda só depois de virar pedido |
| 16 | Bling "sem etiqueta" com etiqueta no Melhor Envio | NÃO FEITO | O quadro de Reenvios lê o Melhor Envio; a marca no Bling não muda |
| 17 | Responsável do caso | FEITO | Caso de gestor nasce com "Ninguém" |

### 3.3 O que faltava para o sistema ficar completo

**1. Pedido e cliente ligados à conversa**

| Item | Situação |
| --- | --- |
| Painel com todos os pedidos do telefone | FEITO |
| Vínculo pelo telefone e busca por nome, CZ, código PayT e NF | FEITO |
| Selo do canal com o texto pronto | FEITO |
| Mostrar as duas caixas e juntar o histórico | FEITO |
| Iniciar conversa com modelo a partir do pedido | FEITO ("Chamar no WhatsApp") |

**2. Prazos e rastreio**

| Item | Situação |
| --- | --- |
| Dias úteis desde a compra e selo do prazo do CD | FEITO |
| Monitor de rastreio com regras | FEITO (parado 7 dias, previsão + 48 h, devolução, avaria, extravio) |
| Abrir chamado no Melhor Envio pelo caso | NÃO FEITO. Abra no Melhor Envio e marque a tratativa "Aguardando transportadora" |
| Suspender o envio original no Melhor Envio | NÃO FEITO. Faça no painel do Melhor Envio |

**3. Escolha do cliente**

| Item | Situação |
| --- | --- |
| Botões de escolha na conversa | FEITO ("Cliente escolheu") |
| Texto de oferta por motivo com a data dos reenvios | NÃO FEITO. Use as respostas rápidas (digite / no campo) |
| Bloquear oferta fora da regra, com o motivo | FEITO (aviso em vermelho) |
| Não pedir confirmação de endereço | FEITO (campo "Endereço novo" opcional) |

**4. Fila de reenvios**

| Item | Situação |
| --- | --- |
| Fila de reenvio com status e rastreio | FEITO (quadro de Reenvios) |
| Gerar etiquetas no Melhor Envio a partir da fila | NÃO FEITO. A etiqueta é comprada no Melhor Envio |
| Ao pagar a etiqueta: rastreio no caso, mensagem e caso encerrado | PARCIAL. O rastreio entra no reenvio sozinho; a mensagem ao cliente e o encerramento do caso são feitos por você |
| Trava de duplicidade reembolso + reenvio | FEITO como aviso ("Pedido com reembolso") |
| Importar a aba "Pendentes de envio" | PRONTO, NÃO RODADO. Até rodar, o que já estava na planilha continua nela |

**5. Reembolsos**

| Item | Situação |
| --- | --- |
| Um fluxo só, da escolha ao comprovante | PARCIAL. Escolha, pedido ao Financeiro, pagamento com comprovante e envio ao cliente estão no sistema; o estorno na PayT é à mão |
| Prazos da PayT (Pix 89 dias, cartão 180) | FEITO (aviso no passo do reembolso) |
| Parcial acima de 50% vai ao Financeiro | Todo reembolso já passa pelo Financeiro |
| Formulário para o cliente informar a chave Pix | DESCARTADO. A chave é pedida na conversa e copiada para o caso |
| Compensação por diferença de preço | PARCIAL. Existe o tipo "Compensação / reembolso avulso"; o valor é digitado |
| Etiqueta de devolução gerada no caso | NÃO FEITO. É gerada no Melhor Envio e o pacote volta para a LogHouse |

**6. Avaria e falta**

| Item | Situação |
| --- | --- |
| Fotos e vídeos da conversa no caso | FEITO ("Anexar fotos") |
| Reposição com kit completo por padrão | NÃO FEITO. Escreva o conteúdo na anotação do reenvio |
| Reclamação de avaria no Melhor Envio pelo caso | NÃO FEITO |

**7. Vários atendentes**

| Item | Situação |
| --- | --- |
| "Em atendimento por X" que expira | FEITO (10 minutos) |
| Aviso antes de enviar | FEITO |
| Recado "não conduzir" com destaque | FEITO |

**8. Fila e prazo de resposta**

| Item | Situação |
| --- | --- |
| Não respondidas, não lidas, janela fechando, ordenado pela janela | FEITO (abas "Abertas" e "Não lidas", ordem "Janela fechando primeiro") |
| Rondas automáticas | NÃO FEITO |

**9. Respostas e dados de apoio**

| Item | Situação |
| --- | --- |
| Catálogo e preços vigentes num lugar só | NÃO FEITO |
| Respostas do MKT como atalhos com variáveis | PARCIAL. Existem respostas rápidas com / e o nome do cliente; veículo e litros não |
| PDVs por cidade ou raio | PARCIAL. A tela Pontos de Venda busca por cidade; não insere na resposta |
| Fila de leads B2B para o comercial | NÃO FEITO |
| Ganhadores da roleta e da campanha Noronha | NÃO FEITO |

**10. Relatórios**

| Item | Situação |
| --- | --- |
| Custos do pós-venda por mês e motivo | PARCIAL. O Painel do pós-venda mostra o reembolsado e os casos por tipo; custo de etiqueta e reenvio não |
| Motivos de problema por transportadora | NÃO FEITO |

---

## 4. O que continua sendo feito fora do sistema

- Comprar etiqueta de reenvio e de devolução: painel do Melhor Envio.
- Abrir chamado e reclamação de avaria: painel do Melhor Envio. Depois marque
  "Aguardando transportadora" no pedido.
- Pedir estorno: painel da PayT.
- Reenvios que já estavam na planilha antes de 29/12: seguem na planilha até a
  importação ser rodada.
- Abas "Reembolsos pendentes" e "Regularização de Casos" da planilha: ainda
  não foram importadas.
- Pedidos de Mercado Livre e Amazon: não são tratados aqui.

## 5. Onde tirar dúvida

O manual com prints numerados está no próprio sistema: menu Ajuda →
Documentação. As seções novas são "Pós-venda", "O pedido aberto e o caso",
"Painel do pós-venda", "Conversas, a conversa aberta" e "Esteira do On-line"
(Reenvios).
