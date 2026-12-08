import type { Secao } from "../tipos";

// ─────────────────────────────────────────────────────────────────────────────
// Pontos de Venda (/pdvs) — CÓPIA da tela do Sales (08/12/2026), e o texto é o
// de lá (`apps/crm/src/docs/secoes/comercial.ts`). Mudou a tela, mude nos dois.
//
// ⚠️ O `n` de cada item é o MESMO marcador do print (`chave`), medido pelo
// harness (docs-prints/shots_pdvs.mjs).
// ─────────────────────────────────────────────────────────────────────────────

export const SECOES_PDVS: Secao[] = [
  // ── Pontos de Venda ─────────────────────────────────────────────────────────
  {
    id: "pdvs",
    titulo: "Pontos de Venda",
    rota: "/pdvs",
    resumo:
      "O cadastro dos PDVs — postos e lojas que revendem o CarboZé. Venda feita para um CNPJ daqui entra sozinha como canal Revenda. Cada PDV mostra também o que ele compra e o que ele vende na prateleira.",
    regras: {
      colaborador: [
        "Vê todos os PDVs do cadastro e o histórico de pedidos de cada um.",
        "Pode cadastrar PDV novo: quem acha a loja na rua cadastra na hora.",
        "Não edita, não pausa e não desativa PDV — peça ao seu gestor.",
      ],
      gestor: [
        "Edita qualquer PDV: dados, endereço, dono da carteira e mix de produto.",
        "Pausa, reativa e desativa PDV.",
      ],
    },
    blocos: [
      {
        titulo: "A lista",
        print: { chave: "pdvs", legenda: "Pontos de Venda, visão do colaborador." },
        itens: [
          { n: 1, titulo: "Novo PDV", texto: "Cadastra um ponto de venda. Veja “Cadastrar um PDV”, abaixo." },
          { n: 2, titulo: "Contadores", texto: "Total, Ativos, Cadastrados, Pausados e Inativos. Clique num deles para filtrar a lista. “Cadastrado” é o ponto que existe mas ainda não vende — ele não conta como ativo." },
          { n: 3, titulo: "Buscar", texto: "Procura por nome, razão social, CNPJ, rua, cidade, CEP, código do PDV ou nome do dono. Para CNPJ e CEP, basta digitar os números." },
          { n: 4, titulo: "UF", texto: "Mostra só os PDVs de um estado." },
          { n: 5, titulo: "Dono", texto: "Mostra só a carteira de um vendedor." },
          { n: 6, titulo: "Resumo", texto: "Quantos aparecem com os filtros, quantos já compraram, quantos estão sem documento e sem dono." },
          { n: 7, titulo: "Ordenar", texto: "Clique no nome de qualquer coluna para ordenar; clique de novo para inverter. Pedidos, Comprado e Última começam do maior/mais recente. No notebook, código e CNPJ aparecem embaixo do nome, e pedidos e última compra embaixo do valor comprado; as colunas separadas (e a ordenação por elas) aparecem só em tela grande." },
          { n: 8, titulo: "Sem documento", texto: "PDV sem CNPJ/CPF. As vendas dele não viram Revenda sozinhas e o histórico de pedidos não aparece. Preencha o documento." },
          { n: 9, titulo: "Mix", texto: "O que o ponto revende: 10ml (sachê), 100ml e 1L. Verde = vende, cinza = não vende, laranja = a confirmar (ninguém conferiu ainda — é onde falta visita). Passe o mouse para ver o preço." },
          { n: 10, titulo: "Microdistribuidor", texto: "Etiqueta do PDV que também é microdistribuidor. Ele continua sendo ponto de venda e contando na base." },
          { n: 11, titulo: "Linha do PDV", texto: "Clique em qualquer lugar da linha para abrir o PDV. PDV que não está ativo aparece mais claro." },
        ],
      },
      {
        papel: "gestor",
        titulo: "Ações do gestor",
        print: { chave: "pdvs-gestor", legenda: "A coluna Ações, que só o gestor vê.", papel: "gestor" },
        itens: [
          { n: 1, titulo: "Editar", texto: "Abre o cadastro do PDV para alterar dados, endereço, dono e mix." },
          { n: 2, titulo: "Pausar", texto: "Marca o PDV como pausado (parou por um tempo)." },
          { n: 3, titulo: "Reativar", texto: "Volta o PDV pausado, cadastrado ou inativo para ativo." },
          { n: 4, titulo: "Desativar", texto: "Marca o PDV como inativo. Nada é apagado: o PDV continua na lista e os pedidos continuam ligados a ele." },
          { titulo: "Pausar não muda o passado", texto: "Pausar ou desativar não reclassifica vendas antigas: o que foi comprado enquanto era PDV continua contando como Revenda." },
        ],
      },
      {
        titulo: "Abrir um PDV",
        print: { chave: "pdv-detalhe", legenda: "O PDV aberto, com o histórico de pedidos." },
        itens: [
          { n: 1, titulo: "Cabeçalho", texto: "Nome, situação e código do PDV; embaixo, razão social, CNPJ e cidade." },
          { n: 2, titulo: "Números", texto: "Pedidos, total comprado, primeira e última compra, data de abertura do ponto e o vendedor dono da carteira." },
          { n: 3, titulo: "Abrir no mapa", texto: "Abre o endereço no Google Maps. Só aparece quando a rua está cadastrada. Sem endereço, o quadro avisa — edite o PDV para preencher." },
          { n: 4, titulo: "Mix de produto", texto: "O que o ponto vende e o preço ao consumidor final. “Preço não registrado” quer dizer que ninguém anotou — não que é de graça." },
          { n: 5, titulo: "Pedidos", texto: "Todas as compras feitas com o CNPJ deste PDV: número, data, vendedor, nota fiscal e total." },
          { n: 6, titulo: "Conta?", texto: "“Conta” = o pedido entra no faturamento. “Não conta” = orçamento, cancelado ou ainda sem nota fiscal." },
        ],
      },
      {
        titulo: "Cadastrar um PDV",
        print: { chave: "pdv-novo", legenda: "O formulário de PDV novo." },
        itens: [
          { n: 1, titulo: "Nome comercial", texto: "Como o time chama o ponto. É o único campo obrigatório." },
          { n: 2, titulo: "Razão social", texto: "Como sai na nota fiscal." },
          { n: 3, titulo: "CNPJ / CPF", texto: "O campo mais importante: é ele que liga o PDV às vendas. Pode digitar com ou sem pontuação. Cada CNPJ é um PDV — filiais da mesma rede são PDVs separados, e o nome não serve para identificar o ponto." },
          { n: 4, titulo: "Status", texto: "Ativo (já vende), Cadastrado (existe, mas ainda não vende), Pausado ou Inativo. Ponto que você acabou de conhecer e ainda não comprou entra como Cadastrado." },
          { n: 5, titulo: "Vendedor dono", texto: "De quem é a carteira do ponto. Não muda o vendedor das vendas já feitas nem a comissão." },
          { n: 6, titulo: "Também é microdistribuidor", texto: "Marque se o ponto também revende para outras lojas, e informe desde quando. Essa data é diferente da Abertura do ponto." },
          { n: 7, titulo: "Endereço", texto: "Rua, número e bairro; depois cidade, UF e CEP. É o endereço que a agenda de visitas e o mapa usam." },
          { n: 8, titulo: "Mix de produto", texto: "Para cada produto: Vende, Não vende ou A confirmar, e o preço de revenda. Deixe o preço em branco se não sabe — em branco fica vazio, não R$ 0,00." },
          { n: 9, titulo: "Cadastrar", texto: "Salva o PDV. Depois de salvo, só o gestor consegue alterar." },
        ],
      },
    ],
  },
];
