import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Documentação do Carbo Admin — Dashboards (Mapa da Conquista, Portal de
// Vendas, Licenciados, Metas (Placar), Suprimentos) e Configurar Metas.
//
// ⚠️ O `n` de cada item é o MESMO marcador do print (`chave`), medido pelo
// harness (docs-prints/shots_paineis.mjs). Mudou a tela: refaça o print.
// ─────────────────────────────────────────────────────────────────────────────

const SO_LEITURA = "Esta tela só mostra números: nada do que você clica aqui altera venda, estoque ou meta.";

export const SECOES_PAINEIS: Secao[] = [
  // ── Mapa da Conquista ─────────────────────────────────────────────────────
  {
    id: "mapa-conquista",
    titulo: "Mapa da Conquista",
    rota: "/mapa-da-conquista",
    resumo:
      "Onde a Carbo já chegou. Cada estado (e, ao abrir um estado, cada município) acende quando tem presença: uma venda, um ponto de venda ou um licenciado. O mapa responde “chegamos ou não” — para saber quanto vendemos, use o Dashboard Comercial. " + SO_LEITURA,
    regras: {
      colaborador: [
        "Vê o mapa inteiro, com todas as cidades e os números da empresa.",
      ],
      gestor: [
        "Vê exatamente a mesma tela que o colaborador.",
      ],
    },
    blocos: [
      {
        titulo: "A tela",
        print: { chave: "mapa-conquista", legenda: "O Brasil por estado, com o período “Este mês (até hoje)”." },
        itens: [
          { n: 1, titulo: "Cidades", texto: "Quantos municípios já têm presença da Carbo, e quantos municípios o Brasil tem ao todo." },
          { n: 2, titulo: "Estados", texto: "Em quantos dos 27 estados a Carbo já chegou." },
          { n: 3, titulo: "Novas no período", texto: "Cidades que fizeram a PRIMEIRA compra dentro do período escolhido (item 8). É o número de conquistas." },
          { n: 4, titulo: "Pedidos", texto: "Quantos pedidos essas cidades somam. Com um estado aberto, conta só as cidades daquele estado." },
          { n: 5, titulo: "Faturamento", texto: "Quanto essas cidades somam em vendas. Com um estado aberto, só aquele estado." },
          { n: 6, titulo: "Que presença mostrar", texto: "“Toda presença” acende qualquer cidade com venda, PDV ou licenciado. Os outros botões mostram só um tipo: só onde houve venda, só onde há ponto de venda ou só onde há licenciado." },
          { n: 7, titulo: "Tela cheia", texto: "Esconde os números e a lista ao lado e deixa só o mapa, maior. Bom para deixar numa TV. Clique de novo para sair." },
          { n: 8, titulo: "Período", texto: "Hoje, Ontem, Últimos 7, 30 ou 90 dias, Últimos 6 ou 12 meses, Este mês (até hoje), Mês fechado… (escolhe o mês ao lado) ou Por período… (abre as duas datas). Abre em Este mês (até hoje). Decide o que conta como “conquista nova”: o cartão Novas, a cor âmbar no mapa e a lista Conquistas mudam juntos." },
          { n: 9, titulo: "Por estado / Por município", texto: "Como o Brasil é desenhado: 27 estados (mais forte = mais cidades conquistadas) ou todos os municípios de uma vez. Dentro de um estado aberto o desenho é sempre por município." },
          { n: 10, titulo: "O mapa", texto: "Passe o mouse num estado para ver quantos municípios dele já acenderam. Clique para abrir o estado: aí aparecem os municípios, e o botão “Ver o Brasil” volta. Dentro do estado, o mouse sobre uma cidade mostra pedidos, PDVs e licenciados dela. A roda do mouse aproxima." },
          { n: 11, titulo: "Legenda", texto: "Verde = conquistado. Âmbar = conquistado dentro do período escolhido (só aparece com os municípios). Escuro = ainda não." },
          { n: 12, titulo: "Conquistas do período", texto: "As cidades mais recentes, com o dia da primeira compra. Mostra até 12; quando há mais, diz “12 de N”." },
          { n: 13, titulo: "Cidades por estado", texto: "Quantos municípios de cada estado já acenderam, de quantos existem. Clique num estado para abri-lo no mapa." },
          { n: 14, titulo: "Mapa / Vendas por estado / Ao vivo", texto: "Troca o mapa pelo ranking de vendas: quanto cada estado, cada cidade e cada produto vendeu, com B2B e on-line separados. O período e o estado escolhido continuam os mesmos. “Ao vivo” abre o Mapa ao vivo, com as vendas de hoje caindo no mapa." },
        ],
      },
      {
        titulo: "Vendas por estado",
        print: { chave: "mapa-vendas", legenda: "O Brasil, com B2B e on-line juntos e o ranking por pedidos." },
        itens: [
          { n: 1, titulo: "A visão", texto: "Abre com o botão “Vendas por estado” no topo; “Mapa” volta. O endereço guarda a escolha, então o link abre igual." },
          { n: 2, titulo: "Tudo · B2B · On-line", texto: "Qual canal contar. On-line é a venda das lojas e marketplaces (Nuvemshop, Mercado Livre, Amazon, Shopee, PayT); B2B é o resto. Em “Tudo” as barras mostram as duas partes: verde = B2B, azul = on-line. Use B2B e On-line separados quando um canal for muito maior que o outro — senão o grande esconde o pequeno." },
          { n: 3, titulo: "Pedidos · Unidades · Faturamento", texto: "Por qual número ordenar e medir as barras. Unidades conta o que o cliente levou: um kit de 5 frascos são 5 unidades, um kit de sachês são 10." },
          { n: 4, titulo: "Regiões", texto: "Quanto de cada região entra no total do período, em %. É a conta que ajuda a decidir de onde despachar (Natal ou o CD de São Paulo)." },
          { n: 5, titulo: "Estados", texto: "Do que mais vendeu ao que menos vendeu, com a % do total. Embaixo: pedidos, unidades e em quantas cidades houve venda. Clique num estado para abri-lo." },
          { n: 6, titulo: "Produtos", texto: "O que foi vendido, com a embalagem (avulsa ou kit de N), os pedidos, a quantidade vendida (kits contam como 1), as unidades e a % das unidades. Em “Tudo”, a mesma embalagem do mesmo produto junta os dois canais e diz quanto foi de cada um. Serviços (descarbonização) ficam à parte, no rodapé, porque não são unidade de produto." },
          { n: 7, titulo: "Sem cadastro", texto: "Item de pedido que não casou com nenhum produto do catálogo nem com o mapa de SKU. Ele conta como 1 unidade por item, que pode estar errado. O código ao lado é o que o pedido trouxe; mande ao TI ou cadastre em Ops → Suprimentos → Mapeamento SKU." },
          { titulo: "O que entra na conta", texto: "As mesmas vendas do mapa: pedidos que não são orçamento nem cancelados e que não foram tirados das métricas, pela cidade de entrega (ou a de cobrança) e pela data da venda. A venda on-line só aparece depois de faturada no Bling, então pedido pago e ainda sem nota não conta aqui." },
        ],
      },
      {
        titulo: "Um estado aberto",
        print: { chave: "mapa-vendas-estado", legenda: "O Rio Grande do Norte aberto, com B2B e on-line juntos." },
        itens: [
          { n: 1, titulo: "O estado", texto: "Os totais do estado no canal escolhido e, em “Tudo”, a barra de quanto foi B2B e quanto foi on-line. “Brasil” fecha o estado." },
          { n: 2, titulo: "Cidades", texto: "O ranking das cidades do estado, com pedidos, unidades, faturamento e a % do estado. Mostra 30; “Mostrar todas” traz o resto." },
          { n: 3, titulo: "Produtos do estado", texto: "A mesma tabela de produtos, só com as vendas do estado." },
          { n: 4, titulo: "Serviços", texto: "A descarbonização vendida no estado: pedidos e veículos." },
        ],
      },
      {
        titulo: "Cidade que não aparece no mapa",
        print: { chave: "mapa-nao-localizadas", legenda: "O aviso das cidades que não casaram com a lista do IBGE." },
        itens: [
          { n: 1, titulo: "O aviso", texto: "Aparece só quando alguma cidade não foi achada na lista oficial de municípios. Ela conta nos números do topo, mas não tem onde ser pintada." },
          { n: 2, titulo: "As cidades", texto: "Quase sempre é o comprador escrevendo o nome curto, o bairro ou com erro no endereço (ex.: “Jaboatão” em vez de “Jaboatão dos Guararapes”). Corrigir o pedido não adianta — o próximo chega igual. Mande a lista ao TI: ele cadastra o apelido uma vez e a cidade acende dali em diante." },
          { titulo: "Se o mapa não carregar", texto: "O desenho do mapa vem do IBGE. Se a tela disser “Não consegui carregar o mapa”, o IBGE ou o banco estão fora do ar; tente de novo mais tarde." },
        ],
      },
    ],
  },

  // ── Mapa ao vivo ──────────────────────────────────────────────────────────
  {
    id: "mapa-ao-vivo",
    titulo: "Mapa ao vivo",
    rota: "/mapa-da-conquista/ao-vivo",
    resumo:
      "As vendas de HOJE no mapa do Brasil, na hora em que acontecem. As cidades que já compraram da Carbo ficam verdes; cada venda nova cai como uma gota do CarboZé na cidade do comprador, que fica piscando em amarelo até o fim do dia. Feita para ficar aberta numa TV. " + SO_LEITURA,
    regras: {
      colaborador: [
        "A tela é do Admin: quem entra no Admin vê o mapa inteiro.",
      ],
      gestor: [
        "Vê exatamente a mesma tela.",
      ],
    },
    blocos: [
      {
        titulo: "A tela",
        print: { chave: "mapa-ao-vivo", legenda: "O dia até agora: cada ponto é uma cidade que comprou hoje." },
        itens: [
          { n: 1, titulo: "Tudo · On-line · B2B", texto: "Qual canal mostrar. On-line é a venda das lojas e marketplaces (Nuvemshop, PayT, Mercado Livre, Amazon, Shopee); B2B é a venda feita pelo time, CarboVAPT incluído. Os números do painel seguem a escolha." },
          { n: 2, titulo: "Rever o dia", texto: "Apaga o mapa e faz as vendas de hoje caírem de novo, na ordem em que aconteceram, em uns 30 segundos. Bom para mostrar o dia numa reunião. As vendas novas continuam chegando normalmente." },
          { n: 3, titulo: "Tela cheia", texto: "O mapa ocupa a tela toda, sem menu. Esc sai. Com o Mapa ao vivo aberto, a tela do computador não apaga sozinha (nos navegadores que permitem)." },
          { n: 4, titulo: "Voltar", texto: "Volta ao Mapa da Conquista." },
          { n: 5, titulo: "O mapa", texto: "O Brasil com os estados e os municípios, parado, sem arrastar nem aproximar. Venda nova cai como gota e abre ondas na cidade; o nome da cidade, o valor e o canal aparecem ao lado por alguns segundos. A cidade que comprou hoje pisca em amarelo até a meia-noite — também quando ela já era verde —, mais forte na última hora e com brilho maior quanto mais vendas teve. Venda sem cidade conhecida, mas com o estado, cai no meio do estado e pisca mais fraco." },
          { n: 6, titulo: "Legenda", texto: "Verde = município que já comprou da Carbo alguma vez (os mesmos do Mapa da Conquista com venda). Amarelo piscando = venda hoje." },
          { n: 7, titulo: "Vendas hoje", texto: "Quantas vendas caíram hoje e quanto somam (passe o mouse no valor para ver o número exato), separadas por tipo. Cada pedido conta uma vez, mesmo com vários produtos; na PayT, o carrinho inteiro é um pedido." },
          { n: 8, titulo: "Mês até aqui", texto: "Quantas vendas e quanto somam do dia 1 do mês até agora, hoje incluído, na mesma conta das vendas do dia e no canal escolhido." },
          { n: 9, titulo: "Por plataforma", texto: "Quanto cada loja e marketplace (e o B2B e o CarboVAPT) faturou hoje, em amarelo, com o número de vendas, e no mês até agora, ao lado. Aparece quem vendeu hoje ou no mês, do maior faturamento do mês para o menor; a bolinha acende em quem já vendeu hoje." },
          { n: 10, titulo: "Cidades que mais compraram", texto: "As cinco cidades com mais vendas hoje, com o valor." },
          { n: 11, titulo: "Última venda", texto: "Quanto tempo passou desde a venda mais recente (no canal escolhido) e a hora dela. Fica laranja depois de uma hora sem venda. Antes da primeira venda do dia, conta a partir da última do mês." },
          { titulo: "O que é “venda” aqui", texto: "On-line: pedido PAGO no dia (o boleto ou Pix ainda não pago só aparece quando pagar). B2B: pedido criado no dia pelo /vender ou importado do Bling, fora orçamentos, cancelados e parcelas agendadas. A tela relê a cada 15 segundos; uma venda do Mercado Livre pode levar até 5 minutos para chegar, que é o tempo da sincronização com o Mercado Livre." },
          { titulo: "Onde a gota cai", texto: "Na cidade de entrega que a loja mandou. Quando a loja não manda a cidade, ela é procurada na Esteira do On-line. Se só o estado é conhecido, a gota cai no meio do estado. Sem cidade nem estado, a venda entra nos números e na lista, mas fica fora do mapa (o painel diz quantas)." },
          { titulo: "Ao abrir a tela", texto: "As vendas que já aconteceram hoje acendem de uma vez, sem gota — só o que chega depois cai como gota. À meia-noite o mapa zera e começa o dia novo." },
        ],
      },
    ],
  },

  // ── Projeção ──────────────────────────────────────────────────────────────
  {
    id: "projecao",
    titulo: "Projeção",
    rota: "/projecao",
    resumo:
      "Uma tela para deixar aberta na TV: ela troca sozinha, a cada 30 segundos, entre o Mapa ao vivo, o Faturamento do mês, as Metas dos vendedores, o Rastreio de vendas e o Atendimento. Abre sem o menu e sem o cabeçalho do Admin, ocupa a janela inteira, fica sempre no tema escuro e atualiza ao vivo. " + SO_LEITURA,
    regras: {
      colaborador: [
        "A tela é do Admin: quem entra no Admin vê as cinco telas.",
        "Os valores em R$ das metas só aparecem para gestor; sem eles a tela mostra os percentuais.",
      ],
      gestor: [
        "Vê as cinco telas com os valores.",
      ],
    },
    blocos: [
      {
        titulo: "Metas dos vendedores e a troca de telas",
        print: { chave: "projecao-metas", legenda: "A tela das metas, com a barra da troca embaixo." },
        itens: [
          { n: 1, titulo: "Total do time", texto: "O faturado do mês contra a meta do time, com a barra verde (faturado) e a azul (vendido = faturado mais o que espera faturamento). O risco nas barras é onde o time deveria estar hoje. Embaixo: dias que restam, quantos já bateram a meta, quanto precisa por dia e a projeção para o fim do mês." },
          { n: 2, titulo: "Top 3 do mês", texto: "Os três com o maior percentual da meta. A altura de cada degrau é o percentual da meta de cada um, e a linha tracejada marca a meta: o trecho do degrau acima dela aparece mais forte. Quem passa de uma vez e meia a meta ganha o aviso de quantas vezes bateu (“3,4× a meta”). A escala vai até três vezes a meta: acima disso o degrau para no topo, com as setas, e o número de verdade continua escrito em cima. Enquanto ninguém bateu a meta não há linha, e o degrau mais alto é o do líder." },
          { n: 3, titulo: "Um vendedor por linha", texto: "Na ordem do percentual da meta: a barra com o risco do esperado para hoje, o faturado e a meta, o percentual, a projeção para o fim do mês e a comparação com o mês anterior. Sob o nome, quanto falta e quanto precisa por dia; em roxo, quanto veio de nota da Filial SP. Verde = no ritmo, âmbar = até 15 pontos atrás, vermelho = mais que isso." },
          { n: 4, titulo: "As cinco telas", texto: "Mapa ao vivo, Faturamento, Metas, Rastreio de vendas e Atendimento, nessa ordem. A linha verde sob o nome mostra o tempo correndo; quando enche, entra a próxima. Clique num nome para ir direto a ele." },
          { n: 5, titulo: "Ao vivo", texto: "A tela é avisada pelo sistema quando um pedido é criado, faturado ou muda de etapa, e quando entra uma venda on-line, e se atualiza em poucos segundos. Verde = ligada ao vivo. Âmbar (“Reconectando”) = a ligação caiu; a tela continua se atualizando sozinha, de meio em meio minuto, até voltar. Ao lado, a hora." },
          { n: 6, titulo: "Pausar e setas", texto: "Pausar segura a tela atual até você continuar. As setas vão para a tela anterior ou a próxima. No teclado: ← e → trocam, a barra de espaço pausa e F abre a tela cheia. Com o mouse parado por alguns segundos, os botões e o ponteiro somem; mexa o mouse para voltarem." },
          { n: 7, titulo: "Tela cheia", texto: "Esconde também a barra do navegador; é o modo para a TV. Esc sai. Na TV, a tecla F11 do navegador faz o mesmo e continua valendo depois de recarregar a página. Com a Projeção aberta, a tela do computador não apaga sozinha (nos navegadores que permitem)." },
          { n: 8, titulo: "Sair", texto: "Volta ao Admin." },
          { titulo: "Mudar o tempo", texto: "Para outro tempo por tela, acrescente o número de segundos no endereço: /projecao?tempo=90 (de 10 a 600)." },
          { titulo: "De onde vêm os números das metas", texto: "São os mesmos do Placar de Metas, do mês corrente. A tela relê cada vez que entra em cena." },
          { titulo: "Mapa ao vivo", texto: "É o mesmo Mapa ao vivo do menu, sem os botões de tela cheia e de voltar. As vendas que chegam enquanto outra tela está em cena caem como gota quando o mapa volta." },
        ],
      },
      {
        titulo: "Faturamento do mês",
        texto:
          "Quanto já foi faturado no mês, pelas notas emitidas do dia 1 até hoje. É a mesma conta do Finanças → NFs do mês: só nota de venda válida, pelo dia da emissão e pelo valor da nota. No On-line entra também a venda paga do Mercado Livre Full, que emite a nota dentro do Mercado Livre.",
        print: { chave: "projecao-faturamento", legenda: "O faturamento do mês por canal e o acumulado dia a dia." },
        itens: [
          { n: 1, titulo: "Total faturado", texto: "A soma dos três canais. Embaixo, a comparação com o mês anterior até o mesmo dia do mês (dia 22 contra dia 22), para a conta ser justa com o mês que ainda não acabou." },
          { n: 2, titulo: "Hoje, notas e o mês anterior", texto: "Quanto foi faturado hoje, quantas notas entraram no mês e em quanto o mês anterior fechou." },
          { n: 3, titulo: "On-line, B2B e CarboVAPT", texto: "On-line são as notas dos pedidos das lojas on-line mais os pedidos pagos do Mercado Livre Full; B2B, as notas das vendas do time (matriz e filial); CarboVAPT, as notas de serviço do Portal Nacional. Cada um traz o valor, a parte dele no total, quantas notas, o que entrou hoje e a comparação com o mês anterior até o mesmo dia." },
          { titulo: "Vendido no mês", texto: "Na linha do On-line. É o que foi vendido e pago no mês em todas as lojas on-line, o mesmo número do Acompanhamento de Metas. Ele não é igual ao faturado: venda paga que ainda não tem nota entra no vendido e só entra no faturado quando a nota sai, e nota emitida no começo do mês pode ser de compra do mês anterior." },
          { n: 4, titulo: "Acumulado no mês", texto: "O faturamento somado dia a dia, com as cores dos três canais. A linha tracejada é o mês anterior: enquanto a área colorida está acima dela, o mês está na frente. A linha “hoje” marca até onde o mês chegou." },
          { titulo: "O que não entra", texto: "Nota de bonificação e de remessa, nota de pedido cancelado e nota cancelada. Venda do time que ainda não tem nota não aparece aqui: ela está em Metas, na linha Vendido." },
          { titulo: "Quando atualiza", texto: "A cada minuto enquanto a tela está em cena, e na hora em que ela volta." },
        ],
      },
      {
        titulo: "Rastreio de vendas",
        print: { chave: "projecao-rastreio", legenda: "O Rastreio resumido em sete colunas." },
        itens: [
          { n: 1, titulo: "Sete colunas", texto: "Nova venda, Produzindo, Separado, Gerar nota fiscal, Etiqueta emitida, Em transporte e Entregue. O cabeçalho traz quantos pedidos há na coluna e quanto somam. Em cada coluna, o pedido que espera há mais tempo vem primeiro; em Entregue, o mais recente." },
          { n: 2, titulo: "A etapa de verdade", texto: "O Rastreio tem mais etapas que colunas aqui, e nenhuma some: “Pedido recebido” aparece em Nova venda; “Criar ordem de produção” e “Em separação”, em Produzindo; o pedido com nota que ainda precisa da etiqueta aparece em Etiqueta emitida com “Falta emitir”. Em âmbar, a etapa que pede uma ação." },
          { n: 3, titulo: "+ N", texto: "A tela não rola. Quando a coluna tem mais pedidos do que cabem, o último espaço diz quantos ficaram de fora; a contagem e o valor do cabeçalho são sempre de todos." },
          { n: 4, titulo: "Agendados e cancelados", texto: "Parcelas de recorrência que ainda vão entrar e pedidos cancelados nos últimos 7 dias aparecem só como número. Entregue também mostra os últimos 7 dias." },
          { titulo: "Quais pedidos", texto: "Os mesmos do Rastreio de venda do Ops: vendas feitas pelo time, sem orçamento. A tela relê a cada minuto." },
        ],
      },
      {
        titulo: "Atendimento",
        texto:
          "No topo, uma frase diz como está a fila agora. Embaixo: quem espera resposta, o dia até aqui, a satisfação dos clientes, o pós-venda, as conversas que chegaram e as respondidas em cada hora e do que os clientes reclamaram nos últimos 7 dias.",
        print: { chave: "projecao-atendimento", legenda: "A fila agora, o dia, a satisfação, o pós-venda e as reclamações." },
        itens: [
          { n: 1, titulo: "A frase do topo", texto: "Verde, “Tudo em dia” ou “Ninguém esperando”: nenhum cliente passou do prazo de espera. Âmbar: quantos clientes passaram do prazo. Vermelho: há conversa com risco (Procon, golpe, processo). À direita: quantos da equipe estão disponíveis, quantas conversas estão em atendimento e quantos atendimentos escalados ao gestor ainda esperam, com o tempo do mais antigo." },
          { n: 2, titulo: "Esperando resposta", texto: "Quantos clientes esperam resposta agora e em qual canal: WhatsApp do SAC, Mercado Livre e Shopee. Embaixo: quantos passaram do prazo de espera, quantos estão sem responsável e há quanto tempo espera o mais antigo. Quando há reclamação ou conversa do Mercado Livre ou da Shopee com o prazo da plataforma vencido ou vencendo hoje, aparece uma linha a mais." },
          { n: 3, titulo: "Hoje", texto: "Conversas do WhatsApp do SAC que pediram resposta hoje, respostas dadas hoje, quantas das que pediram hoje ainda esperam e a parte respondida no prazo, com a meta ao lado (verde quando bate, âmbar até 10 pontos abaixo, vermelho abaixo disso). Sob os dois primeiros números, o dia útil anterior até a mesma hora. Na linha de baixo: conversas resolvidas, o tempo de resposta do dia e as respostas dadas no Mercado Livre e na Shopee." },
          { n: 4, titulo: "Satisfação", texto: "Dos clientes que responderam à pesquisa nos últimos 30 dias, quantos deram nota 4 ou 5 e a nota média. Embaixo: o total de respostas, o percentual dos 30 dias anteriores, quantos dos clientes que receberam a pesquisa responderam e quantas respostas teve cada nota." },
          { n: 5, titulo: "Pós-venda agora", texto: "Casos de pós-venda abertos e há quanto tempo está aberto o mais antigo; casos de falta, avaria, defeito ou produto errado abertos há mais de 30 dias; pedidos com reclamação no WhatsApp nos últimos 7 dias e sem caso aberto; e reembolsos pedidos que esperam o pagamento pelo Financeiro." },
          { n: 6, titulo: "Chegaram × respondidas por hora", texto: "Em cada hora de hoje, as conversas do WhatsApp do SAC que chegaram pedindo resposta (cinza) e as que foram respondidas (verde). A frase acima do gráfico diz o saldo do dia: se chegaram mais do que foram respondidas, a fila cresceu." },
          { n: 7, titulo: "Reclamações", texto: "Quantos clientes reclamaram no WhatsApp nos últimos 7 dias e, por assunto, quantos reclamaram de cada coisa: atraso na entrega, consta entregue e não recebeu, veio faltando ou errado, chegou violado, não funcionou e os demais. A seta mostra a diferença contra os 7 dias anteriores: vermelha quando subiu, verde quando caiu. “N sem caso” são os pedidos reclamados daquele assunto que ainda não têm caso de pós-venda. Na última linha, os motivos mais marcados ao resolver as conversas." },
          { n: 8, titulo: "A equipe", texto: "Cada pessoa da equipe com a situação dela: disponível, em pausa, fora do horário ou ausente. Com mais de seis pessoas, a tela mostra só a contagem por situação. Em tela mais baixa que a de uma TV, este bloco não aparece e a contagem fica só no topo." },
          { titulo: "O prazo de espera", texto: "O prazo é contado em horário de atendimento. Quem escreveu depois do expediente só começa a contar quando o atendimento abre." },
          { titulo: "No prazo", texto: "Das conversas que pediram resposta hoje, as respondidas dentro da meta. A conta divide pelas que pediram, não pelas respondidas: conversa sem resposta além da meta entra na conta e baixa o percentual." },
          { titulo: "O que não aparece", texto: "Números por pessoa, o nome do cliente e o texto das mensagens. A tela fica à vista de quem passa." },
          { titulo: "Quando atualiza", texto: "Quem espera, a equipe e os números do dia, cada vez que a tela entra em cena; o pós-venda e as reclamações, de cinco em cinco minutos; a satisfação, de dez em dez." },
        ],
      },
    ],
  },

  // ── Portal de Vendas ──────────────────────────────────────────────────────
  {
    id: "painel-lojas",
    titulo: "Portal de Vendas (painel)",
    rota: "/portal-de-vendas",
    resumo:
      "O consolidado das lojas que usam o Portal de Vendas (o balcão do CarboZé nos postos): quanto a rede vendeu, quantas unidades e quantas lojas estão ativas no período. " + SO_LEITURA,
    regras: {
      colaborador: [
        "Não vê os números: a tela mostra só o aviso “Sem dados do Portal de Vendas”.",
      ],
      gestor: [
        "Vê o painel inteiro.",
        "Além de ser gestor, precisa ter o Portal de Vendas liberado em Usuários → Sistemas liberados. Sem essa liberação a tela também mostra o aviso, mesmo para o gestor.",
      ],
    },
    blocos: [
      {
        titulo: "A tela",
        papel: "gestor",
        print: { chave: "painel-lojas", legenda: "O painel do mês atual.", papel: "gestor" },
        itens: [
          { n: 1, titulo: "Período", texto: "Hoje, Ontem, Últimos 7 ou 30 dias, Este mês (até hoje), Mês fechado… (escolhe o mês ao lado) ou Por período… (abre as duas datas). Vale para a tela inteira. Abre em Este mês (até hoje)." },
          { n: 2, titulo: "Receita", texto: "Quanto as lojas venderam no período, com a variação contra o período anterior de mesmo tamanho (verde subiu, vermelho caiu)." },
          { n: 3, titulo: "Vendas", texto: "Quantas vendas foram registradas no balcão, com a variação contra o período anterior." },
          { n: 4, titulo: "Unidades vendidas", texto: "Quantos produtos saíram no balcão." },
          { n: 5, titulo: "Lojas ativas", texto: "Quantas lojas venderam no período." },
          { n: 6, titulo: "Total de lojas", texto: "Quantas lojas estão cadastradas no Portal, vendendo ou não." },
          { n: 7, titulo: "Estoque", texto: "“Atenção” quando alguma loja tem produto abaixo do mínimo; “Em dia” quando não." },
          { n: 8, titulo: "Ticket médio", texto: "Receita dividida pelo número de vendas." },
          { n: 9, titulo: "Total faturado no período", texto: "Faturamento dia a dia, com o acumulado em cima. Passe o mouse na barra para ver o valor do dia." },
          { n: 10, titulo: "Unidades vendidas no período", texto: "Unidades dia a dia, com o total em cima." },
        ],
      },
      {
        titulo: "Sem acesso",
        print: { chave: "painel-lojas-colab", legenda: "O que aparece para quem não tem acesso." },
        itens: [
          { n: 1, titulo: "Sem dados do Portal de Vendas", texto: "Quem não é gestor vê este aviso. O gestor também o vê se o Portal de Vendas não estiver liberado no usuário dele — peça ao TI para liberar em Usuários → Sistemas liberados." },
        ],
      },
    ],
  },

  // ── Licenciados ───────────────────────────────────────────────────────────
  {
    id: "painel-licenciados",
    titulo: "Licenciados (painel)",
    rota: "/licenciados",
    resumo:
      "O consolidado da rede de descarbonização CarboVAPT: quanto os licenciados faturaram, quantos serviços fizeram, quem mais fez e quais lojas não registraram nada no período. " + SO_LEITURA,
    regras: {
      colaborador: [
        "Não vê os números: a tela mostra só o aviso “Sem acesso aos dados da rede”.",
      ],
      gestor: [
        "Vê o painel inteiro.",
        "Além de ser gestor, precisa ter o Portal de Licenciados liberado em Usuários → Sistemas liberados; sem isso a tela mostra o mesmo aviso.",
      ],
    },
    blocos: [
      {
        titulo: "A tela",
        papel: "gestor",
        print: { chave: "painel-licenciados", legenda: "O painel do mês atual.", papel: "gestor" },
        itens: [
          { n: 1, titulo: "Período", texto: "Hoje, Ontem, Últimos 7 ou 30 dias, Este mês (até hoje), Mês fechado… (escolhe o mês ao lado) ou Por período… (abre as duas datas). Vale para todos os blocos da tela. Abre em Este mês (até hoje)." },
          { n: 2, titulo: "Receita no período", texto: "Quanto a rede faturou com serviços, com a variação contra o período anterior. Sem período anterior para comparar, a variação não aparece (em vez de mostrar um 0% que não quer dizer nada)." },
          { n: 3, titulo: "Serviços no período", texto: "Quantas descarbonizações foram registradas, com a variação." },
          { n: 4, titulo: "Ticket médio", texto: "Valor médio de um serviço." },
          { n: 5, titulo: "Lojas ativas", texto: "Quantas lojas estão ativas, de quantas existem." },
          { n: 6, titulo: "Receita / Serviços", texto: "Escolhe o que o gráfico mostra: dinheiro ou quantidade de serviços." },
          { n: 7, titulo: "Dia / Mês", texto: "Barras por dia ou por mês. Em períodos de mais de dois meses a tela já começa por mês." },
          { n: 8, titulo: "Top Licenciados", texto: "As seis lojas que mais fizeram serviços no período, com cidade e faturamento." },
          { n: 9, titulo: "Serviços por categoria", texto: "Leves e caminhonetes (R$ 700) contra pesados (R$ 1.400). Serviço antigo com porte P ou M entra em leves; G entra em pesados. Serviço sem categoria informada não entra no gráfico — embaixo aparece quantos ficaram de fora." },
          { n: 10, titulo: "Últimos serviços", texto: "Os dez serviços mais recentes da rede: loja, categoria, combustível, dia e valor. Esta lista não segue o período — é sempre o que acabou de acontecer." },
        ],
      },
      {
        titulo: "Lojas ativas",
        papel: "gestor",
        print: { chave: "painel-licenciados-lojas", legenda: "A lista das lojas ativas, no fim da tela, depois de “Mostrar mais”.", papel: "gestor" },
        itens: [
          { n: 1, titulo: "Quantas e quantas sem registro", texto: "Total de lojas ativas e quantas não registraram nenhum serviço no período. É a lista de quem precisa de atenção." },
          { n: 2, titulo: "Sem registro", texto: "Loja ativa que não lançou serviço no período. Pode estar parada ou fazendo serviço sem registrar no portal." },
          { n: 3, titulo: "Mostrar mais / Recolher", texto: "A lista mostra 10 lojas por vez, das que mais fizeram para as que menos fizeram. “Mostrar mais” traz as próximas (no print, já clicado); “Recolher” volta às 10 primeiras." },
        ],
      },
    ],
  },

  // ── Metas (Placar) ────────────────────────────────────────────────────────
  {
    id: "painel-metas",
    titulo: "Metas (Placar)",
    rota: "/placar-de-metas",
    resumo:
      "O placar dos vendedores: quanto cada um já vendeu da meta do mês, quem está no ritmo e quem está atrás. É o mesmo placar do Carbo Sales, com os valores em reais. " + SO_LEITURA + " As metas se definem em Configurar Metas.",
    regras: {
      colaborador: [
        "Não vê o placar: a tela mostra “Acesso restrito a gestores”. O vendedor acompanha a própria meta no Carbo Sales.",
      ],
      gestor: [
        "Vê o placar de todos os vendedores, com os valores em reais (realizado, meta, quanto falta e quanto precisa por dia).",
      ],
    },
    blocos: [
      {
        titulo: "O placar do mês",
        papel: "gestor",
        print: { chave: "placar-metas", legenda: "O placar mensal do mês atual.", papel: "gestor" },
        itens: [
          { n: 1, titulo: "Mensal / Semanal", texto: "Troca entre o placar do mês e o da semana comercial (que começa na sexta)." },
          { n: 2, titulo: "O mês", texto: "As setas vão para o mês anterior ou o seguinte. Não dá para passar do mês atual." },
          { n: 3, titulo: "Esperado hoje", texto: "Quanto da meta já deveria estar feito, pelo dia do mês (dia 26 de 31 = 83,9%). As cores comparam cada vendedor com esse número: verde = no ritmo ou à frente, amarelo = até 15 pontos atrás, vermelho = mais atrás que isso." },
          { n: 4, titulo: "Total do time", texto: "Quanto o time inteiro já vendeu, a meta do time e a porcentagem. A barra tem um traço fino na posição do “esperado hoje”." },
          { n: 5, titulo: "Dias restantes, precisa por dia e na meta", texto: "Quantos dias faltam no mês, quanto o time precisa vender por dia para fechar a meta e quantos vendedores já passaram de 100%." },
          { n: 6, titulo: "Projeção", texto: "Se o time continuar no ritmo de hoje, onde ele termina o mês (em reais e em %)." },
          { n: 7, titulo: "Top 3 do mês", texto: "O pódio: os três vendedores com maior porcentagem da meta." },
          { n: 8, titulo: "Cada vendedor", texto: "Uma linha por vendedor, do maior para o menor %: realizado / meta, a porcentagem, a barra com o traço do esperado e a cor do ritmo." },
          { n: 9, titulo: "Faltam e por dia", texto: "Quanto falta para a meta e quanto o vendedor precisa vender por dia até o fim do mês. Ao lado, a projeção dele e quantos pedidos fez." },
          { n: 10, titulo: "Comparado ao mês anterior", texto: "Quanto o vendedor subiu ou caiu contra o mês passado. “primeiro mês” quando não havia venda antes." },
          { titulo: "O que conta como realizado", texto: "A conta é feita no banco e é a mesma do placar do Carbo Sales — os dois mostram o mesmo número." },
        ],
      },
      {
        titulo: "O placar da semana",
        papel: "gestor",
        print: { chave: "placar-semanal", legenda: "A visão semanal.", papel: "gestor" },
        itens: [
          { n: 1, titulo: "Semanal", texto: "A semana comercial vai de sexta a quinta." },
          { n: 2, titulo: "A semana", texto: "As setas andam uma semana para trás ou para a frente, até a semana atual." },
          { n: 3, titulo: "Top 3 da semana", texto: "Os três com maior porcentagem da meta da semana (a meta do mês dividida pelas semanas do mês), com o valor vendido." },
          { n: 4, titulo: "Desempenho da semana", texto: "Uma barra por vendedor, em ordem alfabética, com a % da meta da semana em cima e a posição embaixo. A cor é a projeção: verde = vai fechar a semana, amarelo = perto, vermelho = longe." },
        ],
      },
    ],
  },

  // ── Suprimentos ───────────────────────────────────────────────────────────
  {
    id: "painel-suprimentos",
    titulo: "Suprimentos (painel)",
    rota: "/suprimentos",
    resumo:
      "A visão da diretoria sobre o estoque do Hub Natal: quanto dinheiro está parado em estoque, quanto tempo ele dura, o que corre risco de faltar e quanto custa fabricar cada produto. Hoje a tela olha só o Hub Natal; os CDs de São Paulo são acompanhados no Ops. " + SO_LEITURA + " Registrar remessa, ajustar estoque ou mudar mínimo é no Carbo Ops.",
    regras: {
      colaborador: [
        "Não vê o painel: a tela mostra “Área restrita a gestores”.",
      ],
      gestor: [
        "Vê o painel inteiro.",
      ],
    },
    blocos: [
      {
        titulo: "Saúde do estoque",
        papel: "gestor",
        print: { chave: "suprimentos-topo", legenda: "Os cartões do topo, o risco de ruptura e o capital congelado.", papel: "gestor" },
        itens: [
          { n: 1, titulo: "Capital em estoque", texto: "Quanto vale o estoque (quantidade × custo de cada produto) e quantos produtos ativos existem. A setinha embaixo compara com cerca de uma semana atrás." },
          { n: 2, titulo: "Giro anualizado", texto: "Quantas vezes por ano o estoque “gira” no ritmo dos últimos 90 dias, e para quantos dias ele dá. Mais giro = menos dinheiro parado." },
          { n: 3, titulo: "Capital congelado", texto: "Dinheiro que não está trabalhando: o estoque parado (sem movimento em 90 dias) mais o excesso (estoque além de 90 dias de consumo)." },
          { n: 4, titulo: "Risco de ruptura (R$)", texto: "Quanto custaria repor até o mínimo tudo o que está abaixo dele, quantos produtos estão abaixo e quantos estão zerados. A borda fica vermelha quando há produto zerado." },
          { n: 5, titulo: "Cobertura de custo", texto: "Quantos por cento dos produtos têm custo cadastrado. Produto sem custo some do valor do estoque — abaixo de 80% os números de dinheiro da tela ficam menores que a realidade." },
          { n: 6, titulo: "Risco de ruptura", texto: "Os produtos abaixo do mínimo, zerados primeiro e depois os mais caros de repor: quanto tem / quanto deveria ter, para quantos dias dá e quanto custa repor." },
          { n: 7, titulo: "Produtos parados", texto: "Têm estoque e não se mexeram nenhuma vez em 90 dias. São candidatos a liquidação ou a parar de comprar." },
          { n: 8, titulo: "Excesso de estoque", texto: "Ainda vendem, mas há mais de 90 dias de consumo na prateleira. Mostra para quantos dias dá e quanto vale o que passa dos 90 dias." },
        ],
      },
      {
        titulo: "Onde está o dinheiro e quanto custa fabricar",
        papel: "gestor",
        print: { chave: "suprimentos-meio", legenda: "Concentração, maiores valores e custo de fabricação.", papel: "gestor" },
        itens: [
          { n: 1, titulo: "Concentração (ABC)", texto: "Classe A = os poucos produtos que somam 80% do valor do estoque; B = os próximos 15%; C = o resto. Controle mais de perto os itens A." },
          { n: 2, titulo: "Top 10 produtos por valor", texto: "Os dez produtos com mais dinheiro em estoque e quanto do total eles representam." },
          { n: 3, titulo: "Custo de fabricação", texto: "Quanto custa produzir uma unidade, somando os insumos da ficha técnica. Quando o produto usa um semi-acabado, a tela compara “Rotular” (usar o semi-acabado pronto) com “Do zero” e mostra a rota mais barata. Ao lado, o preço sugerido e a margem. Ficha com insumo sem custo aparece como “custo incompleto” e não sugere preço, para não mostrar número enganoso." },
        ],
      },
      {
        titulo: "Entradas, saídas e o que falta cadastrar",
        papel: "gestor",
        print: { chave: "suprimentos-fim", legenda: "O fluxo do estoque e os custos a cadastrar.", papel: "gestor" },
        itens: [
          { n: 1, titulo: "Fluxo de caixa em estoque", texto: "Quanto entrou (produção e compras) e quanto saiu do estoque por dia, em reais." },
          { n: 2, titulo: "30d / 90d", texto: "O período dos dois gráficos de fluxo." },
          { n: 3, titulo: "Fluxo líquido por categoria", texto: "Entradas menos saídas de cada categoria. Positivo = o estoque daquela categoria está crescendo; negativo = está sendo consumido." },
          { n: 4, titulo: "Valor mobilizado por categoria", texto: "Quanto do estoque está em produto final, insumo, embalagem, trade marketing etc." },
          { n: 5, titulo: "Custos a cadastrar", texto: "Produtos que têm estoque mas estão com custo zero. Eles não entram no valor do estoque; o cadastro do custo é feito no Ops." },
        ],
      },
    ],
  },

  // ── Configurar Metas ──────────────────────────────────────────────────────
  {
    id: "configurar-metas",
    titulo: "Configurar Metas",
    rota: "/configurar-metas",
    resumo:
      "Onde se definem as metas de faturamento do mês: a meta de cada vendedor e a meta de cada canal do e-commerce. É daqui que saem os números do Placar de Metas, do Carbo Sales e do Acompanhamento de Metas do e-commerce.",
    regras: {
      colaborador: [
        "Abre a tela, mas os valores realizados mostram só as vendas que ele enxerga — use a versão do gestor como referência.",
      ],
      gestor: [
        "Define a meta padrão e a meta do mês de cada vendedor, a meta geral e a distribuição entre vendedores ou canais.",
        "Toda gravação avisa com uma mensagem no canto da tela (“Meta salva!”).",
      ],
    },
    blocos: [
      {
        titulo: "Metas dos vendedores",
        print: { chave: "metas-config", legenda: "A aba Vendedores do mês atual." },
        itens: [
          { n: 1, titulo: "Vendedores / E-commerce", texto: "As duas abas: metas do time de vendas e metas dos canais da internet." },
          { n: 2, titulo: "O mês", texto: "Vale para as DUAS abas. As setas trocam o mês; não dá para passar do mês atual. Confira o mês antes de salvar." },
          { n: 3, titulo: "Meta geral do mês", texto: "A meta do time inteiro no mês e quanto dela já foi distribuído entre os vendedores. O selo diz se a soma fecha, se faltam reais ou se passou do total." },
          { n: 4, titulo: "Ajustar distribuição", texto: "Abre o painel para definir a meta geral e reparti-la entre os vendedores (veja abaixo). Fica fechado no dia a dia." },
          { n: 5, titulo: "Meta padrão (novo)", texto: "Abre a janela para criar a meta padrão de um vendedor. Hoje a lista de vendedores dessa janela vem vazia — para dar meta a quem está “Sem meta”, use o botão “Meta padrão” na linha da pessoa (item 7)." },
          { n: 6, titulo: "Selo da meta", texto: "“Meta padrão” (verde), “Específica deste mês” (âmbar) ou “Sem meta”. Embaixo do nome: a meta que vale, o realizado e a porcentagem." },
          { n: 7, titulo: "Meta padrão (editar)", texto: "Muda a meta padrão do vendedor, que vale para todos os meses sem exceção." },
          { n: 8, titulo: "Meta deste mês", texto: "Cria ou muda a exceção só do mês escolhido. Começa preenchida com a meta que vale hoje, para facilitar o ajuste." },
          { n: 9, titulo: "Voltar ao padrão", texto: "Aparece só em quem tem meta específica do mês. Apaga a exceção (com confirmação) e o mês volta a usar a meta padrão." },
          { titulo: "Padrão x deste mês", texto: "A meta padrão vale para todos os meses, sozinha. Quando um mês precisa ser diferente, crie a meta deste mês: ela vale só naquele mês e vence a padrão." },
        ],
      },
      {
        titulo: "Distribuir a meta geral",
        print: { chave: "metas-distribuir", legenda: "O painel aberto por “Ajustar distribuição”." },
        itens: [
          { n: 1, titulo: "Valor da meta geral", texto: "A meta do time no mês. Digite o valor em reais." },
          { n: 2, titulo: "Dividir igual", texto: "Reparte a meta geral em partes iguais entre as linhas que não estão travadas." },
          { n: 3, titulo: "Proporcional ao realizado", texto: "Reparte de acordo com o que cada um já vendeu no mês. Fica desligado se ninguém vendeu ainda." },
          { n: 4, titulo: "A barra", texto: "Quanto já foi distribuído do total. Verde = fecha; âmbar = falta distribuir; vermelho = passou do total." },
          { n: 5, titulo: "Meta de cada um", texto: "Dá para digitar o valor de uma pessoa à mão. Ao lado, a porcentagem do total e o que ela já vendeu." },
          { n: 6, titulo: "Cadeado", texto: "Trava a linha: os botões de repartir não mexem nela. Digitar um valor à mão já trava sozinho." },
          { n: 7, titulo: "Salvar distribuição", texto: "Grava a meta geral e a meta do mês de cada pessoa. Até salvar, nada mudou — ao fechar o painel com alterações, aparece “alterações não salvas”." },
        ],
      },
      {
        titulo: "Editar a meta de um vendedor",
        print: { chave: "metas-dialogo", legenda: "A janela da meta deste mês." },
        itens: [
          { n: 1, titulo: "Qual meta", texto: "O título diz se você está mexendo na meta padrão (vale todo mês) ou na meta deste mês (só o mês escolhido)." },
          { n: 2, titulo: "Vendedor", texto: "Ao editar, a meta é da pessoa da linha em que você clicou e o campo não muda. Hoje ele aparece em branco, mas a meta é gravada para a pessoa certa." },
          { n: 3, titulo: "Meta de faturamento", texto: "O valor em reais. Digite só os números; a tela formata." },
          { n: 4, titulo: "Salvar", texto: "Grava a meta. Na meta padrão aparece também “Remover padrão”, que tira a meta padrão do vendedor." },
        ],
      },
      {
        titulo: "Metas do e-commerce",
        print: { chave: "metas-ecommerce", legenda: "A aba E-commerce." },
        itens: [
          { n: 1, titulo: "E-commerce", texto: "A aba das metas por canal da internet, no mesmo mês escolhido em cima." },
          { n: 2, titulo: "Meta geral do on-line", texto: "A meta do e-commerce inteiro no mês, com o mesmo “Ajustar distribuição” da aba Vendedores — aqui a meta geral é repartida entre os canais." },
          { n: 3, titulo: "Cada canal", texto: "A meta do canal, o realizado no mês (vendas pagas) e a porcentagem." },
          { n: 4, titulo: "Engrenagem", texto: "Abre a janela para definir a meta daquele canal no mês." },
          { n: 5, titulo: "Canal sem meta", texto: "Mostra “Não definida” e não mostra porcentagem — 0% de nada não quer dizer que o canal foi mal." },
          { n: 6, titulo: "Total geral", texto: "A soma das metas dos canais e quantos canais têm meta. É o resultado das metas de cada canal, não um campo para preencher." },
          { titulo: "Meta geral e soma dos canais", texto: "A meta geral é guardada à parte. A soma dos canais não precisa bater com ela; a diferença aparece na barra para você decidir." },
        ],
      },
    ],
  },
];
