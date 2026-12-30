import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Esteira do On-line e Mensagens ao cliente.
//
// ⚠️ As duas telas são CÓPIAS das do Admin (e a Esteira também do Atendimento):
// o texto foi escrito para servir aos três apps. Mudou a tela lá, refaça o
// print aqui e confira os números.
// ⚠️ O `n` de cada item é o número do marcador no print (`chave`) — medido pelo
// harness em docs-prints/shots_esteira.mjs.
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_ESTEIRA: Secao[] = [
  // ── Esteira do On-line ──────────────────────────────────────────────────────
  {
    id: "esteira",
    titulo: "Esteira do On-line",
    rota: "/ecommerce/esteira",
    resumo:
      "O caminho de cada venda on-line, da compra até a entrega — e, no mesmo lugar, a régua de recompra e a recuperação de carrinho. A tela é um espelho: as etapas vêm do Bling, da nota fiscal, da etiqueta e das plataformas. Nenhum card se arrasta à mão.",
    regras: {
      colaborador: [
        "Todo mundo vê a mesma esteira: todos os pedidos on-line, de todos os canais.",
        "Só venda on-line aparece aqui (Nuvemshop, PayT, Mercado Livre, Amazon, Shopee…). Venda de balcão ou venda direta da equipe não entra — e também não recebe aviso por WhatsApp.",
        "Nada se move à mão: o card anda sozinho quando o fato acontece (nota emitida, etiqueta gerada, postagem, entrega).",
        "A tela se atualiza sozinha a cada minuto, e na hora quando você volta para a aba — não precisa apertar F5.",
      ],
      gestor: [
        "A tela é a mesma para o gestor: não há botão nem dado a mais.",
      ],
    },
    blocos: [
      {
        titulo: "Da venda à entrega",
        print: { chave: "esteira", legenda: "O quadro “Da venda à entrega”, com os filtros e os números do topo." },
        itens: [
          { n: 1, titulo: "Qual quadro", texto: "Troca entre os quatro quadros da tela: Da venda à entrega (o padrão), Régua de recompra, Recuperação de carrinho e Reenvios. O quadro escolhido fica no endereço da página, então dá para mandar o link para alguém." },
          { n: 2, titulo: "Mensagens ao cliente", texto: "Abre a tela onde estão os textos do WhatsApp que o cliente recebe a cada etapa. Veja a seção “Mensagens ao cliente”." },
          { n: 3, titulo: "Números do topo", texto: "Pedidos em andamento (ainda não entregues), quanto eles somam em reais (a entregar), quantos já foram entregues, quantos precisam de atenção e quantos estão sem telefone (esses não recebem aviso nenhum). Contam só o que os filtros deixam à vista." },
          { n: 4, titulo: "Buscar", texto: "Procura em TODOS os pedidos on-line, de qualquer data: com 3 letras ou mais o período é ignorado (fica apagado) e os tratados aparecem junto. Acha por nome, e-mail, telefone, CPF/CNPJ, número CZ (o que o cliente vê), código do carrinho ou da transação da PayT, número do pedido na loja ou no Bling, rastreio, nota fiscal ou cidade. Mostra até 300 pedidos, os mais recentes primeiro. Apagou a busca, o quadro volta ao período." },
          { n: 5, titulo: "Canal", texto: "Mostra só um canal de venda: Nuvemshop, PayT, Mercado Livre, Amazon…" },
          { n: 6, titulo: "Período", texto: "Quais pedidos entram no quadro pela data da compra: Hoje, Ontem, Últimos 7, 30 ou 90 dias, Últimos 6 ou 12 meses, Este mês (até hoje), Mês fechado… (escolhe o mês ao lado) ou Por período… (abre as duas datas). O padrão é Últimos 30 dias. Não vale enquanto há busca." },
          { n: 7, titulo: "Aviso", texto: "Filtra pelo WhatsApp da etapa atual: Sem aviso enviado (inclui os que estão na fila e os sem telefone), Aviso com erro (a mensagem não chegou) e Aviso enviado (enviado, entregue ou lido)." },
          { n: 8, titulo: "Só os que precisam de atenção", texto: "Deixa no quadro apenas os pedidos que pedem alguém agora. É a mesma conta da tela Pós-venda › Para tratar, mais os pedidos que estão há mais de 8 horas na coluna Pago. O número ao lado é quantos são no período escolhido (veja “Só os que precisam de atenção”)." },
          { n: 9, titulo: "Tratados", texto: "Pedido que o atendimento encerrou na tela de Pós-venda (Resolvido, Reembolsado ou Sem solução) sai do quadro, porque já tem dono e não vai andar sozinho. O botão mostra quantos estão escondidos com os filtros atuais; clique para trazê-los de volta, marcados com \"tratado na Pendências\". Entregue nunca sai. O botão só aparece quando há algum." },
          { n: 10, titulo: "Pago", texto: "Compras já pagas na loja que ainda não chegaram ao Bling. Aparece só quando há alguém dentro. Cada etapa tem uma cor própria, que aparece na bolinha do título e na faixa à esquerda de cada card: laranja (Pago), roxo (Confirmado), rosa (Sem etiqueta), índigo (Etiqueta), ciano (Em trânsito) e verde (Entregue). O tempo fica laranja depois de 2 horas e vermelho depois de 6 (na PayT, 4 e 8, porque ela leva até 8 horas para mandar ao Bling) — é hora de cobrar o faturamento. Vazia quer dizer que tudo o que foi pago já chegou ao Bling." },
          { n: 11, titulo: "Confirmado", texto: "Pedido atendido no Bling, ainda sem nota fiscal." },
          { n: 12, titulo: "Sem etiqueta", texto: "A nota já saiu e ainda não existe etiqueta de envio. É trabalho de expedição." },
          { n: 13, titulo: "Etiqueta", texto: "Etiqueta gerada, esperando a postagem." },
          { n: 14, titulo: "Em trânsito", texto: "Postado e a caminho do cliente." },
          { n: 15, titulo: "Entregue", texto: "Entrega confirmada. Aqui o mais recente fica no topo; nas outras colunas o topo é quem está esperando há mais tempo. Pedido entregue com avaria registrada pela transportadora sobe para o topo, em vermelho." },
          { n: 16, titulo: "Travados de antes do período", texto: "Pedidos mais antigos que o período escolhido e que ainda não chegaram a Entregue. Ficariam escondidos pelo filtro de data, e são justamente os que esperam há mais tempo. Clique para abrir." },
          { n: 17, titulo: "Cancelados", texto: "Pedidos cancelados no período (no Bling, na nota ou na própria loja). Ficam fora das colunas, mas não somem." },
          { n: 20, titulo: "Sem desfecho", texto: "Pedidos do Mercado Livre e da Amazon (canais em que a própria plataforma cuida da entrega e do atendimento) com compra há mais de 30 dias, sem entrega nem cancelamento. Saem das colunas e ficam aqui, recolhidos. A busca continua achando esses pedidos." },
          { n: 18, titulo: "Saúde", texto: "Cinco sinais que dizem se a Esteira está funcionando: Robôs, Avisos, Pago, Transportadora e Etiquetas. Verde é em dia, laranja pede atenção, vermelho é problema. Clique em qualquer um para ver o detalhe (veja “Saúde da Esteira”)." },
          { n: 19, titulo: "Com problema", texto: "Pedidos com problema registrado pela transportadora que ninguém pegou, e os que estão com a etiqueta vencida ou cancelada. O card sai da coluna da etapa e fica aqui até alguém tratar. Mostra os de qualquer data." },
        ],
      },
      {
        titulo: "Só os que precisam de atenção",
        texto:
          "A Esteira e o Pós-venda usam a mesma regra para dizer que um pedido pede atenção, então os dois mostram o mesmo número. A regra considera os dias úteis do centro de distribuição, o que a transportadora registra, a previsão de entrega, a reclamação do cliente e o que já está sendo tratado. Mercado Livre e Amazon ficam de fora, porque o atendimento desses canais é da própria plataforma.",
        print: { chave: "esteira-atencao", legenda: "O quadro só com os pedidos que pedem atenção." },
        itens: [
          { n: 1, titulo: "Filtro ligado", texto: "Clique de novo para voltar a ver todos os pedidos." },
          { n: 2, titulo: "Por motivo", texto: "Um botão para cada motivo, com a quantidade: Cliente esperando resposta, Problema na transportadora, Parado na transportadora (7 dias ou mais sem evento), Não saiu do CD (passou de 5 dias úteis desde a compra), Atrasado, Etiqueta vencida ou cancelada, Cliente reclamou e Pago há mais de 8 h. Clique para ver só aquele motivo; clique de novo para ver todos." },
          { n: 3, titulo: "Cliente esperando resposta", texto: "O cliente reclamou no WhatsApp e ninguém respondeu ainda. Vem primeiro na coluna, inclusive em Entregue." },
          { n: 4, titulo: "Sem etiqueta", texto: "A nota saiu e a etiqueta não, com os dias úteis desde a compra." },
          { n: 5, titulo: "Não coletado", texto: "Etiqueta gerada e nenhuma coleta registrada pela transportadora." },
          { n: 6, titulo: "Atrasado", texto: "Passou da previsão de entrega, com dois dias de folga." },
        ],
      },
      {
        titulo: "Saúde da Esteira",
        texto:
          "Abre ao clicar em qualquer sinal da faixa Saúde. É atualizada a cada 2 minutos e ao voltar para a aba. Se uma parte não puder ser lida, o erro aparece naquela parte.",
        print: { chave: "esteira-saude", legenda: "A saúde da Esteira, aberta." },
        itens: [
          { n: 1, titulo: "Problemas registrados pela transportadora", texto: "Quantos pedidos têm avaria, extravio ou devolução sem tratamento, quantos apareceram nas últimas 24 horas, quantos estão em tratamento e quantos foram resolvidos. “Ver no quadro” e os botões por tipo fecham esta janela e deixam no quadro só esses pedidos. Vermelho enquanto houver algum sem tratamento." },
          { n: 2, titulo: "Registrados nos últimos 14 dias", texto: "Cada problema com o dia e a hora em que a transportadora registrou, o cliente, o número do pedido, a coluna em que o card está e a situação. Clique na linha para abrir o pedido." },
          { n: 3, titulo: "Avisos do WhatsApp", texto: "Por etapa, nos últimos 7 dias: quantos saíram, quantos foram lidos, quantos falharam e a taxa de falha, quantos estão esperando e quantos não foram enviados de propósito (carimbo antigo, cliente que pediu para não receber). Nos avisos do pedido, falha de 2% é laranja e de 5% é vermelha. Em recompra e carrinho o normal é de 10% a 15%, porque a Meta limita ofertas por pessoa: laranja a partir de 25% e vermelho a partir de 40%." },
          { n: 4, titulo: "Esperando agora", texto: "Avisos que ainda não saíram, com o motivo e há quanto tempo o mais antigo espera. Fica laranja quando dez ou mais esperam há mais de um dia pelo mesmo motivo." },
          { n: 5, titulo: "Pago, esperando o Bling", texto: "Quantos pedidos estão na coluna Pago, quantos estão lá há mais de 8 horas, quanto somam e a lista deles. Até 8 horas é fila normal: a PayT leva esse tempo para mandar o pedido ao Bling." },
          { n: 6, titulo: "Robôs", texto: "Os alarmes abertos, com o motivo e desde quando, e a última vez em que a Esteira foi recalculada, a transportadora foi lida e um aviso foi enviado. Vermelho quando há alarme aberto ou a Esteira está há mais de 10 minutos sem recalcular." },
          { n: 7, titulo: "Pedidos em andamento", texto: "Quantos pedidos ainda não foram entregues, quantos têm etiqueta vencida ou cancelada e quantos estão em trânsito há mais de 30 dias." },
        ],
      },
      {
        titulo: "Lendo um card",
        texto:
          "Todo card tem a mesma ordem: quem é e quanto vale; o canal, o aviso ao cliente e a idade; UM alerta (o mais grave) e onde o pedido está; e, em cinza, cidade, transportadora, nota e rastreio. Cor só aparece quando há algo fora do normal: borda vermelha é problema que pede ação, borda laranja pede atenção. Quando há mais de um alerta, o card mostra o mais grave e um “+1” ao lado (passe o mouse para ler os outros); ao abrir o card, todos aparecem no topo.",
        print: { chave: "esteira-cards", legenda: "Cards das colunas Sem etiqueta, Etiqueta e Em trânsito." },
        itens: [
          { n: 1, titulo: "Cliente", texto: "Clique em qualquer parte do card para abri-lo (veja “O card aberto”)." },
          { n: 2, titulo: "Valor do pedido", texto: "O total da compra." },
          { n: 3, titulo: "Canal", texto: "Por onde a venda entrou: ML, ML Full, PayT, Nuvemshop, Amazon ou Shopee, cada um com a sua bolinha de cor." },
          { n: 4, titulo: "Idade do pedido", texto: "Há quanto tempo foi comprado. Fica laranja quando o pedido passou de uma semana numa etapa que ainda não é transporte." },
          { n: 5, titulo: "Alerta: sem etiqueta", texto: "O alerta mais grave do pedido. Vermelho pede alguém agora; laranja é espera ou aviso. Este diz que a nota saiu e a etiqueta não foi gerada dentro do prazo do centro de distribuição, contado em dias úteis desde a compra. Os outros alertas estão em “Só os que precisam de atenção”." },
          { n: 6, titulo: "Aviso: falhou", texto: "A mensagem desta etapa saiu e não chegou ao cliente — quase sempre porque o número não tem WhatsApp. Abra o card para ver o motivo." },
          { n: 7, titulo: "Etiqueta em preparação", texto: "O envio já está montado no Melhor Envio, só falta pagar a etiqueta. Não é abandono." },
          { n: 8, titulo: "Aviso: avisado", texto: "O cliente recebeu a mensagem desta etapa (enviada, entregue ou lida). Outros sinais possíveis: “na fila” (vai sair em instantes), “sem aviso” (devia ter saído e não há registro) e o ícone de telefone cortado (sem telefone)." },
          { n: 9, titulo: "Previsão e onde está", texto: "Quando a transportadora diz que chega e o último evento do rastreio. Quando a data passa, a previsão vira o alerta vermelho “atrasado”; quando chega, vira “entregue” com a data." },
          { n: 10, titulo: "Cidade e transportadora", texto: "Para onde vai, a transportadora e o serviço. “via Melhor Envio” quer dizer que o rastreio veio do Melhor Envio (etiqueta comprada direto no painel dele), não do Bling — quando vem do Bling, nada aparece." },
          { n: 11, titulo: "Atrasado", texto: "A entrega passou da previsão da transportadora, com dois dias de folga: alerta vermelho e borda vermelha." },
          { n: 12, titulo: "Sem telefone", texto: "O ícone de telefone cortado: o pedido não tem telefone, então o cliente não recebe aviso nenhum. No Mercado Livre isso é normal: a plataforma não entrega o telefone do comprador." },
          { n: 13, titulo: "Nota e data", texto: "Número da nota fiscal e data do pedido. Sem nota, aparece “sem NF”." },
          { n: 14, titulo: "Copiar rastreio", texto: "Copia o código de rastreio sem precisar abrir o card." },
        ],
      },
      {
        titulo: "Outros sinais do quadro",
        print: { chave: "esteira-cards2", legenda: "A coluna Pago e cards de Confirmado, Sem etiqueta e Etiqueta." },
        itens: [
          { n: 1, titulo: "Tempo no Pago", texto: "Há quanto tempo a compra foi paga e ainda não chegou ao Bling. Na PayT conta do pagamento, não da abertura do carrinho. Cinza até 2 h, laranja até 6 h, vermelho depois (PayT: 4 h e 8 h)." },
          { n: 2, titulo: "Sem telefone na plataforma", texto: "O ícone de telefone cortado: a loja não mandou o telefone (Mercado Livre e Amazon não mandam). Esse cliente não vai receber os avisos." },
          { n: 3, titulo: "Etiqueta vence em N dias", texto: "Etiqueta do Melhor Envio perto do vencimento — se vencer sem postar, o frete pago se perde. Também pode aparecer “etiqueta vencida” ou “etiqueta cancelada”, em vermelho, com a borda do card vermelha." },
          { n: 4, titulo: "Na fila", texto: "O aviso desta etapa está esperando para sair. Às vezes espera um dado (por exemplo, o código de rastreio da transportadora, que só nasce na coleta)." },
          { n: 5, titulo: "Não coletado", texto: "A etiqueta foi gerada e a transportadora ainda não coletou, passados os dias úteis do prazo do centro de distribuição. O número é quantos dias úteis se passaram desde a compra." },
          { n: 6, titulo: "Sem NF", texto: "Pedido confirmado que ainda não tem nota fiscal. Em Confirmado é o normal, por isso fica em cinza." },
          { n: 7, titulo: "Quem comprou", texto: "No card do Pago: o produto, o telefone e o e-mail de quem comprou. Clique no telefone, no e-mail ou no número do pedido (na PayT, o código do carrinho) para copiar." },
        ],
      },
      {
        titulo: "Pedido parado no Pago",
        texto:
          "O pedido sai do Pago sozinho quando chega ao Bling. Quando ele entra no Bling por outro caminho, o sistema procura o pedido lá pelo código da compra e pelo CPF com o mesmo valor. Achou com certeza e o pedido está atendido e na Esteira, tira do Pago sem ninguém clicar (confere de 5 em 5 minutos). O resto aparece no card.",
        print: { chave: "esteira-pago", legenda: "A coluna Pago com pedidos parados." },
        itens: [
          { n: 1, titulo: "No Bling", texto: "O pedido do Bling que é esta compra, com a nota fiscal. Em laranja quando ele ainda não está atendido no Bling (a situação aparece escrita) ou quando está fora da Esteira: enquanto for assim, ele não aparece nas outras colunas." },
          { n: 2, titulo: "Tirar do Pago", texto: "Tira o pedido da coluna. Com o pedido do Bling achado, pede só a confirmação; sem ele, pede o motivo. Fica registrado quem tirou." },
          { n: 3, titulo: "Mesmo CPF no Bling", texto: "Há um pedido do mesmo CPF no Bling, mas o valor é outro ou ele é de outra compra do cliente. Não sai sozinho: confira antes de tirar." },
          { n: 4, titulo: "Não achei no Bling", texto: "Passou de 8 horas e não há pedido desta compra no Bling. É o caso de criar o pedido lá." },
          { n: 5, titulo: "Fora do Pago", texto: "Com Tratados ligado, quem já saiu da coluna aparece apagado, com o motivo. Voltar ao Pago desfaz." },
          { n: 6, titulo: "Pagamento avisado", texto: "O cliente recebeu no WhatsApp o aviso de que o pagamento chegou. O card diz também se a mensagem foi entregue ou lida, e \"na fila\" enquanto ela não sai. Só nas compras da PayT e da Nuvemshop." },
          { n: 7, titulo: "Aviso de pagamento falhou", texto: "A mensagem não chegou ao cliente; passe o mouse para ver o motivo. Em cinza, \"sem aviso de pagamento\": a compra não tem telefone ou é de antes de o aviso ser ligado." },
        ],
      },
      {
        titulo: "Problema registrado pela transportadora",
        texto:
          "Avaria, extravio e devolução ao remetente aparecem assim que a transportadora registra, antes de o cliente reclamar. A leitura é feita a cada 3 horas para cada pedido em andamento. Enquanto ninguém pega o problema, o card sai da coluna da etapa e fica em Com problema, a primeira coluna do quadro; quando alguém abre o caso, registra o reenvio ou a tratativa, ele volta para a coluna da etapa.",
        print: { chave: "esteira-transp", legenda: "Pedidos com problema registrado pela transportadora." },
        itens: [
          { n: 1, titulo: "Problema na transportadora", texto: "Deixa no quadro só os pedidos com problema registrado que ninguém pegou ainda. O número é quantos são no período. Com o filtro ligado aparecem os botões por tipo (Avaria, Extravio, Devolução ao remetente…). O botão só aparece quando há algum." },
          { n: 2, titulo: "Avaria em pedido entregue", texto: "O nome do problema e o dia em que a transportadora registrou, em vermelho. Passe o mouse para ler o texto do evento." },
          { n: 3, titulo: "Devolução ao remetente", texto: "O pacote está voltando ou vai voltar. Também em vermelho." },
          { n: 4, titulo: "Em tratamento", texto: "Em laranja quando alguém já pegou: caso aberto no Pós-venda, reenvio no quadro ou tratativa em andamento. Esses ficam na coluna da etapa e não contam no botão. Pedido encerrado no Pós-venda (resolvido, reembolsado ou sem solução) não mostra alerta." },
          { n: 5, titulo: "Com problema", texto: "A primeira coluna do quadro. Reúne os pedidos com problema registrado pela transportadora que ninguém pegou e os que estão com a etiqueta vencida ou cancelada sem outra no lugar. Mostra os de qualquer data, mesmo fora do período escolhido; o cabeçalho diz quantos são de cada tipo. Primeiro vêm os da transportadora, do mais grave para o menos; depois as etiquetas, a mais antiga em cima. Vazia, a coluna fica estreita e diz “nenhum problema registrado”." },
          { n: 6, titulo: "Etapa do pedido", texto: "A etapa em que o pedido está (Em trânsito, Entregue…), já que ele saiu da coluna dela." },
          { n: 7, titulo: "Cliente avisado do problema", texto: "Aparece quando uma das duas mensagens do problema (o aviso pelo CarboZé ou a do SAC) chegou ao cliente. Em vermelho, “aviso do problema não chegou”." },
          { n: 8, titulo: "Já tem atendimento?", texto: "Diz se o cliente deste pedido já está ou já esteve em atendimento: “cliente esperando há…” (vermelho), “em atendimento”, “aguardando o cliente” ou “caso aberto”, com o nome de quem atende (azul), “já atendido” ou “caso encerrado” (cinza) e “sem atendimento” quando não há conversa nem caso. Vale a conversa de WhatsApp do telefone do pedido em qualquer número e o caso de pós-venda do pedido; aviso automático sozinho não conta." },
        ],
      },
      {
        titulo: "O problema no card aberto",
        print: { chave: "esteira-transp-detalhe", legenda: "Um pedido entregue com avaria registrada." },
        itens: [
          { n: 1, titulo: "O que a transportadora registrou", texto: "O problema, o dia, o texto do evento e a situação: Sem tratamento, com quem está (caso aberto, reenvio, aguardando a transportadora) ou como foi resolvido." },
          { n: 2, titulo: "Abrir no Pós-venda", texto: "Abre o pedido no Pós-venda do Carbo Atendimento, onde se abre o caso e se registra o reenvio ou o reembolso." },
          { n: 3, titulo: "Aviso segurado", texto: "Quando a transportadora registra avaria, extravio, devolução, entrega parcial, recusa ou apreensão, o cliente não recebe os avisos automáticos de “saiu para entrega” e “entregue”. O motivo aparece aqui, e o card mostra “aviso segurado”. O aviso de entrega também espera alguns minutos até o rastreio da transportadora ser conferido (“conferindo o rastreio”)." },
          { n: 4, titulo: "Enviar mesmo assim", texto: "Libera o aviso depois de você conferir o pedido: ele volta à fila e sai em até um minuto." },
          { n: 5, titulo: "Cliente avisado", texto: "Quando a transportadora registra avaria, extravio, devolução ou entrega parcial, o cliente recebe duas mensagens: o aviso pelo número do CarboZé, dizendo que o SAC vai chamar, e a mensagem do SAC, que oferece o reenvio ou o reembolso e pede a resposta. É no SAC que o atendimento acontece. Aqui aparece quando cada uma foi enviada e se o cliente leu; no card, a marca é “cliente avisado do problema”. Só recebe quem ainda não tem caso, reenvio nem tratativa." },
          { n: 6, titulo: "Atendimento", texto: "Se o cliente já está ou já esteve em atendimento, com quem e desde quando." },
          { n: 7, titulo: "Abrir conversa", texto: "Abre a conversa do cliente no Carbo Atendimento. Aparece quando ele tem conversa em algum número." },
        ],
      },
      {
        titulo: "O card aberto",
        texto:
          "O pedido aberto fica no endereço da página (…/esteira?pedido=número). Se você colar um link de pedido que está fora do período escolhido, a tela avisa em laranja: amplie as datas no filtro para encontrá-lo.",
        print: { chave: "esteira-detalhe", legenda: "Um pedido em trânsito, aberto." },
        itens: [
          { n: 1, titulo: "Cliente, canal, etapa e alertas", texto: "Quem comprou, por onde, em que coluna o pedido está e TODOS os alertas dele (no card só aparece o mais grave)." },
          { n: 2, titulo: "Valor e data", texto: "Total do pedido e data da compra." },
          { n: 3, titulo: "Copiar mensagem ao cliente", texto: "Copia um texto pronto com transportadora, código, link e previsão, para mandar ao cliente pelo canal que você usar." },
          { n: 4, titulo: "Rastrear", texto: "Abre a página de rastreio da transportadora." },
          { n: 5, titulo: "DANFE", texto: "Abre o PDF da nota fiscal." },
          { n: 6, titulo: "Copiar link", texto: "Copia o endereço deste pedido aberto, para mandar a um colega." },
          { n: 7, titulo: "Trajeto", texto: "Transportadora, serviço, previsão (ou data de entrega), volumes e peso, o código (clique para copiar) e os eventos do mais recente para o mais antigo. Quando a loja já confirmou a entrega e a transportadora ainda não, aparece um aviso verde: vale a loja." },
          { n: 8, titulo: "Avisos ao cliente", texto: "O que o cliente já recebeu por WhatsApp, etapa por etapa: lido, entregue, enviado, na fila, falhou (com o motivo), “ainda não” (a etapa ainda não aconteceu) ou “aviso desligado”. Leia antes de falar com o cliente." },
          { n: 9, titulo: "Pedido", texto: "Os números do pedido: o do cliente (CZ…, clique para copiar), o do Bling e o da loja." },
          { n: 10, titulo: "Nota fiscal", texto: "Número, situação, data de emissão e chave (clique para copiar)." },
          { n: 11, titulo: "Cliente", texto: "CPF/CNPJ e telefone (clique para copiar)." },
          { n: 12, titulo: "Entrega", texto: "Endereço, cidade e CEP de entrega." },
          { n: 13, titulo: "Itens", texto: "O que foi comprado, com quantidade e valor." },
        ],
      },
      {
        titulo: "Telefone com problema",
        texto: "Quando o número do cliente parece errado, ou quando o WhatsApp recusou a entrega, uma faixa aparece no topo do card aberto. O pedido continua andando normalmente — só os avisos podem não chegar.",
        print: { chave: "esteira-telefone", legenda: "Faixa de telefone e a lista de avisos de um pedido cujo aviso falhou." },
        itens: [
          { n: 1, titulo: "A faixa", texto: "Vermelha quando o WhatsApp confirmou que o número não recebe mensagens. Laranja quando é só suspeita pelo formato: celular sem o 9 depois do DDD (a tela sugere o número certo), telefone fixo ou número repetido. Se uma mensagem já foi entregue, a suspeita some. O caminho é pedir outro contato ao cliente." },
          { n: 2, titulo: "Motivo da falha", texto: "O código e a explicação de por que a mensagem não chegou." },
          { n: 3, titulo: "Ainda não", texto: "Etapas que o pedido ainda não alcançou — não é falha." },
        ],
      },
      {
        titulo: "Fonte parada",
        texto: "Se o Bling ou outra fonte de dados para de atualizar, uma faixa vermelha aparece acima do quadro. Ela importa: com a fonte parada, o quadro mostra uma situação velha e as mensagens ao cliente não saem. Avise o TI.",
        print: { chave: "esteira-alarme", legenda: "O aviso de fonte parada." },
        itens: [
          { n: 1, titulo: "O aviso", texto: "Quantas fontes pararam de atualizar." },
          { n: 2, titulo: "Qual fonte", texto: "O nome da fonte, há quanto tempo está parada e o limite aceito para ela." },
        ],
      },
      {
        titulo: "Régua de recompra",
        texto:
          "Para quem já recebeu: o cliente descansa, e quando o kit deve estar acabando recebe 7 mensagens, uma por dia, com 20% de desconto de cliente no link. Quem comprou o Kit 10 Sachês entra 30 dias depois da entrega; quem comprou o Kit 5 Frascos, 45. A régua para sozinha quando o cliente responde (qualquer resposta), compra de novo, pede para parar ou está com um carrinho aberto. A coluna é calculada pelo sistema; nenhum card se arrasta.",
        print: { chave: "esteira-recompra", legenda: "O quadro da régua de recompra." },
        itens: [
          { n: 1, titulo: "Qual quadro", texto: "“Régua de recompra” escolhido. A busca e os filtros de cima são só do quadro de entrega." },
          { n: 2, titulo: "A régua em vigor", texto: "Quantos dias depois da entrega cada kit entra na régua, e quantos dias ela dura." },
          { n: 3, titulo: "Entregue", texto: "Recebeu e está descansando." },
          { n: 4, titulo: "Hora do Dia 1", texto: "Chegou a hora e a primeira mensagem está na fila. As mensagens saem das 9h às 18h, todos os dias." },
          { n: 5, titulo: "Dia 1 a Dia 5", texto: "Em que mensagem o cliente está. Cada uma sai um dia depois da anterior, no mesmo horário. Se a Meta segurar uma mensagem, ela sai no dia seguinte." },
          { n: 6, titulo: "Dia 6", texto: "“Amanhã acaba”: sai sempre no sexto dia." },
          { n: 7, titulo: "Dia 7", texto: "O último dia do desconto: sai sempre no sétimo dia." },
          { n: 8, titulo: "Kit e dia da régua", texto: "No card: qual kit o cliente comprou (Sachês ou Frascos) e em que dia da régua ele está hoje." },
          { n: 9, titulo: "Respondeu", texto: "O cliente respondeu a uma das mensagens, seja o que for. A régua para na hora e uma pessoa assume a conversa (“abrir conversa” no card). Fica aqui por 7 dias; sem recompra, vai para Não comprou." },
          { n: 10, titulo: "Recomprou", texto: "Voltou a comprar depois da entrega. A régua para na hora, e a nova entrega começa outra régua." },
          { n: 11, titulo: "Não comprou", texto: "Recebeu as mensagens e não comprou até o fim do sétimo dia, ou respondeu e não comprou em 7 dias." },
          { n: 12, titulo: "Sem telefone (recolhida)", texto: "Quem não tem como receber a mensagem. A coluna fica fechada para não poluir o quadro, mas o número está sempre à vista. Clique para abrir." },
          { n: 13, titulo: "Erro ao enviar (recolhida)", texto: "A mensagem saiu e não chegou." },
          { n: 14, titulo: "Não contatar (recolhida)", texto: "Pediu para não receber ofertas. Não recebe mais nada comercial (os avisos do pedido continuam). Entra aqui quando o cliente escreve só “parar”, “sair”, “não quero mais”, quando desliga as ofertas no WhatsApp ou quando o atendimento marca na conversa." },
          { n: 15, titulo: "Entregues antes da régua", texto: "Pedidos entregues antes de a régua existir, com data estimada. Ficam fora do envio automático." },
        ],
      },
      {
        titulo: "Colunas recolhidas, abertas",
        print: { chave: "esteira-recolhidas", legenda: "Sem telefone e Erro ao enviar abertas; Não contatar fechada." },
        itens: [
          { n: 1, titulo: "Recolher", texto: "Fecha a coluna de novo." },
          { n: 2, titulo: "Card sem telefone", texto: "O cliente não tem telefone cadastrado — dá para tentar por e-mail ou ligação." },
          { n: 3, titulo: "Motivo do erro", texto: "Por que a mensagem não chegou." },
          { n: 4, titulo: "Coluna fechada", texto: "Mostra a quantidade. Clique para abrir." },
        ],
      },
      {
        titulo: "Recuperação de carrinho",
        texto:
          "Para quem encheu o carrinho e não terminou a compra. Só existe para a loja própria (Nuvemshop e PayT): Mercado Livre e Amazon fazem a recuperação delas e não entregam o contato de quem abandonou. São até três mensagens, cada uma contada a partir da anterior — nunca três de uma vez.",
        print: { chave: "esteira-carrinho", legenda: "O quadro da recuperação de carrinho." },
        itens: [
          { n: 1, titulo: "Números do topo", texto: "Neste quadro os números mudam: carrinhos em perseguição (ainda podem virar venda), quanto eles somam, quantos foram recuperados e quantos estão sem telefone." },
          { n: 2, titulo: "A régua em vigor", texto: "Quando sai cada mensagem: a 1ª minutos após o abandono, a 2ª num horário do dia seguinte à 1ª, a 3ª alguns dias depois da 2ª." },
          { n: 3, titulo: "Abandonado", texto: "Ainda dentro da espera da 1ª mensagem." },
          { n: 4, titulo: "1ª mensagem", texto: "O primeiro lembrete saiu." },
          { n: 5, titulo: "2ª mensagem", texto: "A segunda tentativa saiu." },
          { n: 6, titulo: "3ª mensagem", texto: "A última. Depois dela o sistema não insiste." },
          { n: 7, titulo: "Respondeu", texto: "O cliente respondeu a uma das mensagens: a sequência para e uma pessoa assume a conversa." },
          { n: 8, titulo: "Recuperado", texto: "Houve compra da mesma pessoa depois do abandono. É observação, não prova de que veio da mensagem." },
          { n: 9, titulo: "Perdido", texto: "Não voltou, ou é carrinho que ficou fora da régua (anterior a ela, ou uma tentativa repetida da mesma pessoa). Nenhum deles recebe mensagem." },
          { n: 10, titulo: "Recolhidas", texto: "Sem telefone (só e-mail), Erro ao enviar e Não contatar — fechadas, com o número à vista. Clique para abrir." },
        ],
      },
      {
        titulo: "O card do carrinho",
        print: { chave: "esteira-carrinho-card", legenda: "Cards de carrinho abandonado." },
        itens: [
          { n: 1, titulo: "O que estava no carrinho", texto: "Os produtos escolhidos." },
          { n: 2, titulo: "Loja e tempo", texto: "Em qual loja (Nuvemshop ou PayT) e há quanto tempo o carrinho foi abandonado." },
          { n: 3, titulo: "Próxima mensagem", texto: "Quanto falta para a próxima mensagem sair. “Na fila” quer dizer que já venceu e sai na próxima rodada." },
          { n: 4, titulo: "Telefone e e-mail", texto: "O contato do cliente. Sem telefone, aparece “sem telefone” em vermelho." },
          { n: 5, titulo: "Abrir o carrinho", texto: "Abre o carrinho salvo na loja — o mesmo link que vai na mensagem." },
          { n: 6, titulo: "Carrinho da PayT", texto: "Carrinho do checkout da PayT, no mesmo quadro." },
          { n: 7, titulo: "Respondeu", texto: "Há quanto tempo o cliente respondeu." },
          { n: 8, titulo: "Abrir conversa", texto: "Abre a conversa com o cliente no Carbo Atendimento, para alguém responder." },
        ],
      },
      {
        titulo: "Reenvios",
        texto:
          "Os pedidos que estão sendo enviados de novo ao cliente. O reenvio entra aqui sozinho quando o caso de pós-venda chega ao passo de enviar, quando o pedido é marcado como reenviado no Pós-venda, ou quando o Melhor Envio mostra uma segunda etiqueta do mesmo pedido depois de a primeira ter sido postada. A etiqueta continua sendo comprada no Melhor Envio: o sistema liga a etiqueta ao reenvio e acompanha a entrega.",
        print: { chave: "esteira-reenvios", legenda: "O quadro de reenvios." },
        itens: [
          { n: 1, titulo: "Números do topo", texto: "Reenvios em andamento, quantos ainda não têm etiqueta, quantos estão com problema e quantos foram entregues." },
          { n: 2, titulo: "Novo reenvio", texto: "Lança um reenvio pelo número do pedido, para o que não veio de um caso." },
          { n: 3, titulo: "Aguardando etiqueta", texto: "O reenvio foi decidido e a etiqueta ainda não apareceu no Melhor Envio. Quem espera há mais tempo fica em cima." },
          { n: 4, titulo: "Etiqueta gerada", texto: "A etiqueta existe e ainda não foi postada." },
          { n: 5, titulo: "Em trânsito", texto: "Postado, com o último evento da transportadora e a previsão." },
          { n: 6, titulo: "Com problema", texto: "Avaria, extravio, devolução, entrega atrasada, pacote parado ou etiqueta cancelada ou vencida antes de postar. O card diz qual e há quantos dias (\"Atrasado 6 dias\", \"Parado há 11 dias\"). O mais grave fica em cima." },
          { n: 7, titulo: "Entregue", texto: "Chegou ao cliente. Sai do quadro depois de 30 dias." },
          { n: 8, titulo: "Encerrados", texto: "Os reenvios que alguém tirou do quadro, com o motivo: os que não vão ser enviados e os que já tinham sido postados e foram encerrados (por exemplo, devolução pedida por nós porque o cliente preferiu o reembolso). Fechados por padrão. Abrindo um deles, \"Voltar ao quadro\" desfaz." },
          { n: 9, titulo: "Pedido com reembolso", texto: "Aviso de que um reenvio que ainda vai sair é de um pedido que já tem reembolso registrado." },
          { n: 10, titulo: "Tipos de problema", texto: "Um botão para cada tipo de problema que existe agora, com a quantidade. Clicar mostra só os reenvios com aquele problema; clicar de novo volta a mostrar todos." },
        ],
      },
      {
        titulo: "O reenvio aberto",
        print: { chave: "esteira-reenvio-aberto", legenda: "Um reenvio aberto, escolhendo a etiqueta." },
        itens: [
          { n: 1, titulo: "A situação", texto: "Onde o reenvio está, numa linha: aguardando etiqueta e há quantos dias, em trânsito com a previsão, o problema e há quantos dias, ou entregue. Abaixo ficam o rastreio, o último evento da transportadora e o motivo do reenvio. Depois que a etiqueta é ligada, \"Detalhes da etiqueta\" mostra as datas, o protocolo do Melhor Envio e o botão de desfazer o vínculo." },
          { n: 2, titulo: "Código de rastreio", texto: "Cole o código da etiqueta e clique em Vincular. Se o código não for de uma etiqueta do Melhor Envio, ele fica guardado e é acompanhado mesmo assim." },
          { n: 3, titulo: "É esta", texto: "As etiquetas do Melhor Envio do mesmo cliente que ainda não estão em nenhum reenvio. Quando só existe uma possível, o sistema liga sozinho; quando há mais de uma, a escolha é feita aqui." },
          { n: 4, titulo: "Abrir no pós-venda", texto: "Abre o pedido no Pós-venda do Carbo Atendimento." },
          { n: 5, titulo: "Não enviar ou Encerrar reenvio", texto: "Tira o reenvio do quadro, com o motivo. Antes de o pacote ser postado o botão se chama \"Não enviar\"; depois de postado, \"Encerrar reenvio\". Serve para o reenvio com problema que já foi resolvido de outro jeito. Não aparece em reenvio entregue." },
          { n: 6, titulo: "Anotação", texto: "O que aconteceu com este reenvio e o que foi combinado (por exemplo, que a devolução foi pedida por nós porque o cliente preferiu o reembolso). Depois de salva, aparece no card, no quadro, e a busca também procura por ela." },
        ],
      },
    ],
  },

  // ── Mensagens ao cliente ────────────────────────────────────────────────────
  {
    id: "mensagens",
    titulo: "Mensagens ao cliente",
    rota: "/ecommerce/mensagens",
    resumo:
      "Os textos de WhatsApp que o cliente recebe a cada avanço da esteira, na régua de recompra e na recuperação de carrinho. Aqui se liga e desliga cada mensagem e se confere como ela chega. A tela não dispara nada: quem envia é o sistema, quando o pedido muda de etapa.",
    regras: {
      colaborador: [
        "Todo mundo vê os mesmos textos e o mesmo histórico de envios.",
        "As mensagens saem pela API oficial do WhatsApp (Meta). O texto é o que a Meta aprovou: editar aqui não muda o que o cliente recebe — mudar a redação exige um modelo novo e nova aprovação.",
        "Toda mensagem nasce desligada. Ligar é uma decisão: confira a pré-visualização e ligue uma de cada vez. Pedidos que já existiam não recebem nada; só quem avançar de etapa a partir daí.",
        "Ligar não basta se a Meta ainda não aprovou o modelo: enquanto o status não for APPROVED, nada sai.",
      ],
      gestor: [
        "A tela é a mesma para o gestor.",
      ],
    },
    blocos: [
      {
        titulo: "A tela",
        print: { chave: "mensagens", legenda: "Mensagens ao cliente, grupo “Da venda à entrega”." },
        itens: [
          { n: 1, titulo: "Voltar à Esteira", texto: "Volta para a Esteira do On-line." },
          { n: 2, titulo: "Ligadas", texto: "Quantas mensagens estão ligadas." },
          { n: 3, titulo: "Na fila agora", texto: "Quantos avisos estão esperando para sair. É um número de referência, atualizado de 5 em 5 minutos." },
          { n: 4, titulo: "Grupos", texto: "Três conversas diferentes, cada uma com o seu número de WhatsApp: Da venda à entrega (avisos de serviço do pedido), Recompra (oferta dias depois da entrega) e Carrinho abandonado (para quem ainda não comprou). O número no botão é quantas estão ligadas." },
          { n: 5, titulo: "Sai pelo número", texto: "De qual número de WhatsApp o grupo envia." },
          { n: 6, titulo: "Uma mensagem", texto: "Cada etapa tem o seu cartão. Veja abaixo." },
        ],
      },
      {
        titulo: "O cartão de uma mensagem",
        print: { chave: "mensagens-editor", legenda: "A mensagem da etapa Em trânsito." },
        itens: [
          { n: 1, titulo: "Etapa e situação", texto: "O nome da etapa (o mesmo da coluna da esteira) e se está ligada ou desligada." },
          { n: 2, titulo: "Enviar", texto: "Liga ou desliga a mensagem na hora, sem precisar de Salvar. Ligar pede confirmação." },
          { n: 3, titulo: "Texto aprovado pela Meta", texto: "O nome do modelo aprovado no WhatsApp e o status dele na Meta. Enquanto não for APPROVED, nada é enviado." },
          { n: 4, titulo: "O texto", texto: "Só para conferência — não dá para editar, porque o que sai é o texto aprovado pela Meta." },
          { n: 5, titulo: "Variáveis", texto: "Os dados que entram na mensagem. Com asterisco laranja é obrigatória: sem o dado, a mensagem espera até ele existir, em vez de sair incompleta. As outras têm um texto de reserva (por exemplo, “tudo bem” no lugar do nome)." },
          { n: 6, titulo: "Como chega no WhatsApp", texto: "A pré-visualização com dados de exemplo. Se faltar algum dado obrigatório, aparece embaixo, em laranja, o que está segurando o envio." },
          { n: 7, titulo: "Salvar", texto: "Grava o texto e, na mensagem de Entregue, quantos minutos esperar depois da entrega. “Alterações não salvas” aparece enquanto houver algo para gravar." },
          { titulo: "Quando sai", texto: "“Pagamento confirmado” sai quando o cliente paga na PayT ou na Nuvemshop, antes de o pedido chegar ao Bling: é o primeiro aviso, para ele não ficar sem notícia enquanto o pedido está na coluna Pago. Ao ligar, só recebe quem pagar dali em diante. “Saiu para entrega” não é coluna da esteira: vem do rastreio da transportadora. As de carrinho vão para quem ainda não comprou." },
        ],
      },
      {
        titulo: "Últimos envios",
        print: { chave: "mensagens-envios", legenda: "O histórico do que saiu." },
        itens: [
          { n: 1, titulo: "Um envio", texto: "Cada linha é uma mensagem: a etapa, o telefone, o motivo quando não saiu (ou o começo do texto) e a hora. O símbolo verde é enviado; o relógio laranja, na fila." },
        ],
      },
      {
        titulo: "WhatsApp que envia os avisos",
        texto:
          "Se alguma mensagem voltar a sair pela Evolution (o WhatsApp comum, ligado por QR Code), aparece no topo um cartão com o estado da conexão e os botões Conectar número (mostra o QR Code, que se renova sozinho), Desconectar e Reiniciar instância. Hoje todas as mensagens saem pela API oficial, e por isso o cartão não aparece.",
      },
    ],
  },
];
