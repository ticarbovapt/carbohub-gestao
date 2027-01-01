# carbohub-gestao — Instruções para o Claude

## ⚠️ Estrutura em transição: monólito → monorepo (CRM/ERP/Portais)

Este repo está sendo reorganizado em monorepo (ver `docs/ARQUITETURA-SEPARACAO.md`).
Layout atual:

```
/ (raiz)        = sistema ATUAL "controle" (monólito, VIVO no ar). src/, supabase/.
apps/crm/       = sistema novo CRM (app standalone, próprio package.json/build).
apps/erp/       = (futuro)
packages/       = compartilhados entre apps:
                  chat, call, shell (UI/infra)
                  posvenda (etapas do Rastreio de venda — Ops + Sales)
                  demandas (tipos de demanda do TI — os 6 apps + quadro do TI)
```

### `packages/posvenda` — etapas do pós-venda
Fonte ÚNICA da lista de etapas do Rastreio. Ops **controla** as etapas, Sales só
**acompanha**; antes cada um declarava a sua lista e o Sales tinha 7 das 11 —
pedido parado numa etapa ausente **sumia do quadro** em vez de aparecer numa
coluna vazia. Etapa nova entra aqui **e** no CHECK de `fulfillment_stage` em
`carboze_orders` (migração), nesta ordem.

⚠️ **Desde 29/10/2026 não existe a coluna "NF Finalizada"** (dono do processo):
a NF vinculada leva o card DIRETO a "Emitir Etiqueta" (gatilho
`carboze_orders_nf_autostage`), e gerar o PDF da etiqueta o move para
`etiqueta_emitida` ("Etiqueta emitida · aguardando despacho"). `nf_finalizada`
continua no CHECK e no tipo: o gatilho converte quem ainda a gravar, e
`colunaDaEtapa()` (`ETAPA_ANTIGA`) põe o card legado na coluna que a
substituiu — front no ar antes do SQL não esconde pedido. Etapa que deixar de
ser coluna entra em `ETAPA_ANTIGA`, nunca é só apagada da lista
(`20261137000000_rastreio_nf_vai_direto_para_etiqueta.sql`).

### `packages/demandas` — tipos de demanda do TI
Fonte ÚNICA de `KINDS`. O `BugButton.tsx` existe nos **seis** apps (arquivos byte
a byte idênticos) e o quadro do TI é o sétimo consumidor — sete cópias divergem, e
divergir aqui tira a opção da tela de alguém sem dar erro. Tipo novo entra aqui,
**e** no CHECK de `kind` em `carbo_bug_reports`, **e** em `carbo_bug_kind_label`
(senão a notificação chega como "novo bug"). Ao editar o `BugButton`, edite o do
`apps/ti` e copie para os outros cinco — eles devem continuar idênticos.

### Tela `/vender` — o CRM é a base, os outros copiam
O `pages/Vender.tsx` existe nos **sete** apps (⚠️ `atendimento` entrou em
28/08/2026) e deve ser byte a byte idêntico.
A raiz (`controle`) está fora — ela tem `/orders/new`, outra tela, congelada.

**Fonte da verdade = `apps/crm`** (o app do Sales). Edite lá e copie para
`admin`, `ops`, `ti`, `financas`, `mkt`. Junto vão os hooks que a tela usa:
`useVendas`, `useCarbozeVendas`, `useLeadOrcamento`, `useDescarbOS` — também
idênticos nos seis.

Duas armadilhas já pagas, não repita:
1. **`useOS` SIGNIFICAVA duas coisas** — no `crm`, `licenciados.service_orders`;
   no `ops`, `crm_os` (tabela vazia). Desde 20/10/2026 o do `ops` é CÓPIA do do
   `crm` (a tela de OS do Sales foi para o Ops), e os dois são idênticos. O
   Vender continua importando `useCreateOSFromSale` de `@/hooks/useDescarbOS`
   (nome neutro, idêntico nos seis), nunca de `useOS` — nos outros apps o nome
   pode voltar a significar outra coisa.
2. **`isGestor` é alias.** O Vender canônico usa `isGestor`; fora do CRM o
   `AuthContext` chamava isso de `canAdmin` (e `gestor` no financas). Os três são
   `isManager(profile, fnMap)` — a mesma expressão. O alias `isGestor` existe nos
   seis só para a tela poder ser idêntica. Não duplique a regra.

### `/vender`: CarboZé e CarboVAPT são vendas SEPARADAS (29/09/2026)
O seletor "Tipo de Operação" deixou de ser **Venda / Ação Promocional** e passou
a ser **CARBOZÉ / CARBOVAPT** — e pela primeira vez ele GOVERNA a tela. Até aqui
`mode` era decorativo: `buildOrderFields` nunca leu `input.tipo`, não há coluna
nem CHECK, e o valor só sobrevivia dentro do `quote_form_snapshot`.

```
CarboZé    Endereço de Entrega · Itens do Pedido · Como o produto sai ·
           Data de entrega combinada · Recorrência          NF-e pelo Bling
CarboVAPT  Endereço de Faturamento · Itens de Serviço ·
           Previsão de Execução                    NFS-e pelo Portal Nacional
```

Comum aos dois, no topo: responsável, busca por documento, cliente, endereço,
pagamento, dados estratégicos e observações.

1. ⚠️ **Uma venda é de UM tipo só**, porque a NF sai por caminhos diferentes.
   Medido ANTES de fechar a regra: **zero** pedidos no histórico misturam item
   de produto com item de serviço — não há passado a tratar, e foi isso que
   permitiu a regra ser dura em vez de tolerante.
2. ⚠️ **Esconder NÃO é a regra — é a aparência dela.** A regra mora em
   `erroDeModo()`, no submit, que é o único lugar por onde os três caminhos
   (orçamento, e-mail, venda) passam. `trocarModo` limpa os itens do outro tipo
   e DIZ que limpou; a guarda é o cinto. Mesmo princípio da dedução de estoque
   morar na RPC e não na tela.
3. ⚠️ **O endereço muda de RÓTULO, nunca de COLUNA.** No CarboVAPT não há
   entrega e o endereço serve para faturar, mas ele continua indo para
   `delivery_address/city/state/zip`: redirecionar serviço para
   `billing_address` mudaria o que outras telas mostram, e isso precisa ser
   medido antes, não suposto.
4. ⚠️ **Campo escondido que continua preenchido vai junto no payload.** O
   endereço de faturamento separado some no CarboVAPT (a seção inteira já é
   ele), então `enderecoFaturamentoOuNulo()` decide num lugar só, por onde os
   TRÊS usos passam — o payload e os dois PDFs. Três condições iguais em três
   lugares são três condições que divergem depois.
5. ⚠️ **"Ação Promocional" morreu, mas o valor antigo continua no snapshot.**
   `normalizarModo` o trata olhando as LINHAS, não o rótulo: `"venda"`/`"promo"`
   valiam para produto e serviço igualmente, então orçamento antigo só de
   serviço reabre em **CarboVAPT**. Sem isso a guarda de submit o recusaria e
   ele ficaria impossível de editar. `VendaTipo` e `TIPO_LABEL` guardam os
   QUATRO valores pelo mesmo motivo.
6. **O seletor B2C/B2B/Frota SAIU**, mas o VALOR ficou: `service_type` e
   `person_type` são parâmetros da RPC que cria a OS, e a OS é o que vai para o
   portal de licenciados. Quem decide agora é o DOCUMENTO — CNPJ ⇒ b2b, CPF ⇒
   b2c (`servicoPadraoPorDoc`), que já era o padrão.
   ⚠️ **Consequência ASSUMIDA:** `frota` deixou de ser escolhível, então a trava
   "Frota exige a previsão de execução" não dispara mais em venda nova. Se ela
   precisar voltar, volta como CAMPO DA OS — quem sabe se a ida tem vários
   carros é quem executa, não quem vende.
   ⚠️ `serviceTypeTocado` continua existindo e NÃO é resto: orçamento antigo
   guardou a escolha manual (inclusive `frota`), e sem essa trava o documento a
   sobrescreveria ao reabrir.
7. **Serviços que ACOMPANHAM** (Laudo de Opacidade, Medição de Ruído) são
   checkbox e entram no orçamento como **bonificação a R$ 0,00**. Lista em
   `packages/shell/src/descarb.ts` (`DESCARB_EXTRAS`).
   ⚠️ Eles são **ITEM DO PEDIDO, não campo do snapshot**: o PDF é regerado a
   partir do pedido GRAVADO (`Vendas.tsx`), então campo que só existisse no
   snapshot sumiria do papel na segunda via, calado — a família do
   `discount_amount`. Como `is_bonificacao` já atravessa aquele `map`, isto
   chega ao PDF sem uma linha de código lá.
   ⚠️ `kind: "service"`, nunca um terceiro tipo: `so_servico` é
   `items.every(i => i.kind === "service")`, e é ele que diz que o pedido nunca
   vai ser faturado nem expedido.
   ⚠️ Extra NÃO torna a venda válida — `erroDeModo()` exige
   `validServiceItems()`, senão nasceria pedido de R$ 0,00. E eles não viram
   vaga de veículo na OS: laudo não é carro para descarbonizar.
   ⭐ **Desde 21/10/2026 (dono do processo): SEMPRE bonificados, um por
   veículo, com preço de TABELA riscado** (`DescarbExtra.price`: opacidade
   R$ 200, ruído 0 = só "Bonificado"). A linha vai com o preço cheio e 100% de
   desconto (o desenho do gêmeo de produto), quantidade = veículos da venda
   (editável, `extrasQtd` no snapshot). ⚠️ Ela NÃO entra em
   `orderSubtotal`/`orderDesconto`/`orderTotal` — o desconto do PEDIDO segue
   sendo só o que o vendedor deu, e alçada, faturamento e NFS-e não mudam.
   ⚠️ O `NfseEmitirDialog` contava TODA linha de serviço como veículo; hoje só
   as com `modality`.
   **"Veículos"** (texto livre, `descricao` no item) sai abaixo do nome no PDF,
   e o PDF do CarboVAPT monta "A proposta contempla…" a partir das LINHAS —
   por isso `kind`/`modality`/`descricao` atravessam o map do `Vendas.tsx`.
8. **Itens de Serviço nasce com UMA linha**, como o `rows` do CarboZé — inclusive
   ao TROCAR de modo, senão quem volta ao CarboVAPT acha a seção fechada de novo.

9. ⭐ **DUAS CATEGORIAS, não mais P/M/G** (comunicado de 09/10/2026; Sales em
   21/10). Leves e caminhonetes **R$ 700**, pesados **R$ 1.400** — a mesma
   tabela do Licenciados (#179 de lá, `get_price_table` P=M=700, G=1.400).
   ⚠️ As LETRAS continuam no dado: são o `porte` da vaga na OS e o que o
   Licenciados usa para frascos e estoque. Leve é vendido como **M** (o único
   porte que existe no flex E no diesel — o Sales não sabe o combustível, quem
   executa escolhe na OS). **P** saiu da lista e continua LIDO como leve
   (`porteVendavel`): orçamento antigo com P reabre como M, a R$ 700. As telas
   de OS (crm·ops, `osView.ts`) dizem "8 leves · 1 pesado".
   ⚠️ O nome da linha virou `Descarbonização CarboVAPT - Pesados` (pedido
   antigo guarda o nome antigo — é texto gravado no item, não se recalcula).
   O painel de franqueados do Admin (`DashboardsFranqueados`) também: o
   gráfico "Serviços por Categoria" SOMA P+M em leves e G em pesados
   (`categoriaDoPorte`), inclusive o histórico de antes da mudança.
10. ⭐ **O PDF do CarboVAPT tem a identidade da CarboVAPT** (21/10/2026): a
   proposta comercial da Canva reproduzida no `quotePdf.ts`
   (`gerarPropostaCarbovapt`) — logo, marca d'água vertical, cartão claro com
   a tabela, valor grande em verde-água, contatos e as faixas no rodapé. Quem
   decide é o PEDIDO (`ehPropostaCarbovapt`: toda linha `kind: "service"` e ao
   menos uma com `modality`), então a segunda via sai igual. CarboZé segue no
   layout do Grupo Carbo. As imagens moram em
   `packages/shell/src/carbovaptMarca.ts` (base64, `carregarMarcaCarbovapt()`
   = import dinâmico: um pedaço de ~160 KB que só quem gera o PDF baixa).
   ⚠️ O desconto por linha é a MESMA função nos dois layouts
   (`descontosPorLinha`): o papel não pode mudar de número por mudar de cara.

⚠️ **PENDENTE (fase 2), e decidido pelo dono do processo:** vários locais de
execução moram **na OS, não na venda** — a OS do CarboVAPT vai para o portal de
licenciados, onde os funcionários registram e executam. Isso atravessa DOIS
repositórios. Pôr o local em `carboze_orders` criaria a segunda verdade sobre
onde o serviço acontece.

### `/vender`: RAZÃO SOCIAL e NOME FANTASIA são dois campos (27/11/2026)
Chamado do TI: o pedido tinha um nome só (`customer_name`), e a busca do CNPJ o
enchia com o FANTASIA — que ia ao Bling como nome do contato (destinatário da
NF) e ao tomador da NFS-e. Hoje (`20261206`):
```
customer_name        RAZÃO SOCIAL (CPF: o nome). NF, Bling "Nome", NFS-e, PDF.
customer_trade_name  NOME FANTASIA. Bling "Fantasia"; nas telas abaixo da razão.
```
1. A busca da Receita preenche os dois (sem fantasia, repete a razão); o card
   do CRM manda `legalName` na razão e o nome do card no fantasia; a busca de
   cliente da base (`carbo_clientes_busca`, troca no texto vivo) devolve e
   acha pelo fantasia.
2. ⚠️ **As listas leem `carbo_vendas_metrica`, que NÃO tem a coluna** (expandiu
   `o.*` na criação; republicá-la é a operação que já derrubou tela). O
   fantasia vem numa leitura À PARTE, só dos ids da tela: `comFantasia()` nos
   oito `useCarbozeVendas` e `useFantasiaDosPedidos` no Faturamento. Falhou ⇒
   a lista sai sem o fantasia, nunca vazia.
3. ⚠️ Nas LISTAS, só quando DIFERE da razão: `fantasiaDiferente()` (em
   `lib/quotePdf.ts`, os oito) compara sem acento, caixa e pontuação. No
   DETALHE do pedido (Vendas do Sales e Faturamento do Finanças, 02/12/2026)
   a linha "Nome fantasia" aparece SEMPRE, com "não informado" quando vazio —
   pedido do dono do processo: ausência tem de ser vista. O Faturamento também
   mostra as NOTAS INTERNAS (âmbar), as mesmas do Sales e do Rastreio.
4. ⚠️ Front antes do SQL: venda NOVA sem fantasia não manda o campo; edição
   que apaga o fantasia manda `""` (grava nulo).
5. O aviso "seguir assim RENOMEIA o cadastro" do `bling-sync` passou a ignorar
   PONTUAÇÃO: "CASSIO R FLORENTINO" × "CASSIO R. FLORENTINO" disparava.
6. Pedido antigo segue com o nome que tinha (pode ser o fantasia). Corrigir o
   histórico pela razão do Bling/NF é passo separado, e se mede antes.

### FAIXA DE PREÇO por tipo de cliente — é PRODUTO, igual à bonificação
Pedido do dono do processo em 29/09/2026: o mesmo produto tem três preços
conforme quem compra.

```
compra esporádica     R$ 15,60   CZ100        o preço de sempre
ponto de venda        R$ 13,00   CZ100-PDV    revende o nosso produto
microdistribuidor     R$ 11,50   CZ100-MD     compra em volume, revende como quiser
```

⚠️ **A exigência que define o desenho é FISCAL**, e está nas palavras dele:
*"a NF vai receber o valor de 11,50 e não 15,60 − 4,10 = 11,50, que vai dar
muito desconto na NF, e o imposto é no momento da NF"*. **Não é desconto** — o
unitário sai CHEIO na nota. Vender a 15,60 com 4,10 de desconto e vender a 11,50
dão o mesmo total e notas fiscais diferentes.

⚠️ **E o produto FÍSICO continua sendo um só:** *"quando for vendido e precisar
produzir, ainda vão produzir o CarboZé sachê ou o CarboZé 100ml"*. Logo estoque,
produção e MRP olham o PAI.

É o **mesmo mecanismo do gêmeo de bonificação** (`20260900`): um produto irmão
que aponta para o pai, com o estoque baixando do pai. A única diferença é o
preço — lá zero, aqui cheio.

```
carbo_faixa_preco                  as faixas, CADASTRO (codigo, rotulo, sufixo, hint, ordem)
mrp_products.preco_de              aponta o PAI
mrp_products.faixa_preco           qual faixa (anda SEMPRE junto com preco_de)
carbo_preco_faixa_criar(uuid,text) cria sob demanda, idempotente
supabase/migrations/20261019000000_faixa_de_preco_por_tipo_de_cliente.sql
```

1. ⚠️ **DUAS colunas, não uma.** Pôr a faixa em `bonificacao_de` faria a tela
   travar 100% de desconto na linha — o oposto do que precisa acontecer. Um
   CHECK impede as duas preenchidas juntas: seriam dois donos para "quem é o
   meu pai", o erro do `bling_nf_id`.
2. ⚠️ **As faixas são CADASTRO, nunca CHECK** — faixa nova é um INSERT, sem
   deploy. A lição de "plataforma nova entra em TRÊS CHECKs".
3. ⚠️ **`carbo_bonificacao_auto` teve de aprender a pular `preco_de`.** SEM
   ISSO A MIGRAÇÃO CRIA LIXO SOZINHA: o gatilho dispara em todo Produto Final
   novo com `bonificacao_de is null`, e a linha de faixa é exatamente isso —
   criar "CarboZé 100ml - PDV" criaria junto o "- bonificação" dele. Bonificação
   não tem faixa: é de graça nas três.
4. ⚠️ **`sale_price` NASCE NULO** — o oposto do gêmeo de bonificação, que nasce
   0. Lá zero é o preço CERTO; aqui zero seria resposta inventada e o `/vender`
   venderia de graça sem reclamar. Nulo significa NÃO PRECIFICADO e a tela
   recusa a venda. A lição do `('CZ100', 0)` da `20260969`.
5. **Criação SOB DEMANDA, produto a produto**, por botão em `/comercial/precos`.
   Criar as duas faixas para os 22 produtos de uma vez encheria o dropdown com
   44 linhas que ninguém pediu, a maioria sem preço e portanto invendáveis.
6. ⚠️ **Quem filtra `.is("bonificacao_de", null)` tem de filtrar `preco_de`
   junto** — `useStock`, `useMrpProducts`, `useSkuMapeamento` (Ops) e a view
   `vendedor_estoque`. Sem isso a grade de Suprimentos ganha uma linha ZERADA
   por produto POR FAIXA.
8. ⚠️ **TELA também tem de resolver o pai, não só o banco** (06/10/2026). A
   dedução sempre esteve certa, mas o Rastreio do Ops conferia estoque e criava
   a OP pelo `product_id` CRU: "CarboZé 100ml - PDV" aparecia com estoque 0 (o
   saldo é do pai) e o portão mandava PRODUZIR o que estava na prateleira.
   Hoje `useEstoqueDoPedido` e `ensureProductionOrderForOrder` (`usePosVenda`)
   chamam `carbo_itens_para_estoque` — a MESMA função da dedução —, e o
   `faltaNaCaixa` do `/vender` resolve `preco_de`. Lugar novo que leia item de
   pedido para estoque ou produção passa pela função, nunca pelo id do item.
9. ⚠️ **PENDENTE, e é decisão do dono do processo:** nada impede o vendedor
   escolher "Microdistribuidor" para quem compra uma vez. A faixa é propriedade
   do CLIENTE e virou propriedade do PRODUTO — foi o que ele pediu, e o custo é
   este. A trava possível é o `/vender` só oferecer a faixa compatível com o
   cadastro do cliente. Enquanto não existe, a mitigação é o hint aparecer na
   tela DEPOIS do clique ("Preço de Microdistribuidor — compra em volume…").

### `/vender`: GESTOR pode digitar o preço unitário (27/10/2026)
Pedido do dono do processo: o preço continua vindo da TABELA (padrão, PDV,
micro…), mas o gestor pode alterá-lo à mão na linha; o colaborador não. Só
TELA — a regra de preço não mudou, nenhuma coluna nem RPC nova.
1. Gestor = `isGestor` do `AuthContext` (o mesmo do "Responsável pela venda").
   A linha nasce com o preço da tabela (`onProduct`); mudou, o campo fica âmbar
   com "Tabela R$ X · voltar". Trocar de produto volta ao preço da tabela.
2. ⚠️ **Bonificação continua travada**: o preço do gêmeo espelha o do pai e a
   linha sai a 100% — editar mudaria o "tamanho do brinde" no PDF.
3. ⚠️ O preço digitado é o `unit_price` do item: vai assim para o PDF e para a
   NF (é o valor CHEIO na nota, como a faixa — não é desconto). Colaborador que
   reabre o orçamento vê o valor travado com "Preço definido pela gestão".
4. ⚠️ Preço reduzido à mão NÃO passa pela alçada de desconto (a alçada olha o
   desconto da LINHA, não a diferença para a tabela). Se precisar, a trava é
   comparar com `sale_price` no `erroDeModo`/alçada.
5. Vírgula = decimal ("13,50", "1.234,56"); só ponto também é decimal ("13.50").

### Quem APARECE no dropdown do /vender — `aparece_no_vender`
Medido em 29/09/2026: **11 produtos reais e 11 gêmeos de bonificação = 22
linhas**, mais as faixas. Metade da lista é gêmeo, e gêmeo é usado numa venda a
cada muitas. Queixa do dono do processo: *"o dropdown lotado de coisa, difícil
de achar os itens"*. Interruptor por linha em `/comercial/precos`
(`carbo_produto_no_vender`, migração `20261020`). ✅ Resultado: 24 → **10**.

1. ⚠️ **COLUNA NOVA, NUNCA `is_active`.** Aquele governa o sistema TODO — MRP,
   produção, grade de Suprimentos, caixa de vendedor, mapa de SKU. Desativar um
   produto para tirá-lo do dropdown o tiraria do ESTOQUE junto, e o saldo que
   existe na prateleira sumiria da tela sem erro nenhum.
2. ⚠️ **E não é `sale_price is null`.** "Não tem preço" é lacuna de
   configuração; "não quero na lista" é decisão. Juntar as duas faria esconder
   um produto virar apagar o preço dele.
3. ⚠️ **`default true`** — nasce APARECENDO. O contrário esconderia o catálogo
   inteiro no instante da migração e o `/vender` ficaria sem produto nenhum.
4. ⚠️ **O `/vender` NÃO filtra cegamente:** a lista é
   `p.aparece_no_vender || p.id === r.productId`. Sem o segundo termo, reabrir
   um orçamento cujo produto foi escondido depois mostraria a linha VAZIA
   carregando um produto real — e salvar perderia o item, calado.
5. **O rótulo na tela é "No /vender", não "Ativo".** Chamar de ativo faria
   alguém desligar um produto que tem saldo na prateleira achando que só estava
   limpando a lista.
6. ⚠️ **Produto novo nasce aparecendo, e o gêmeo dele também** — cada Produto
   Final cadastrado acrescenta DUAS linhas ao dropdown, não uma.

### O dropdown de produto é AGRUPADO — e a bonificação não mostra preço
1. ⚠️ **A bonificação mostrava o preço do pai e é GRÁTIS.** "CarboPRO 100ml -
   bonificação — R$ 15,60" lia-se como "custa 15,60"; a linha sai com 100% de
   desconto travado. O preço espelhado existe por um motivo bom — no PDF o
   cliente vê `R$ 133,68 × 10 · −100% · R$ 0,00`, que mostra o tamanho do brinde
   —, mas no dropdown aquele número não tem esse contexto e vira número errado
   sobre DINHEIRO. Hoje diz **"grátis"**.
2. **O nome do produto é CABEÇALHO do grupo** e sumiu das opções. Ele aparecia
   em 4 linhas e o que as distinguia era o SUFIXO — a parte mais difícil de ler.
3. ⚠️ **A ordem era ACIDENTAL.** Alfabética, então "CarboZé 1 Litro" vinha antes
   de "CarboZé 100ml"; e a bonificação cair logo abaixo do pai era SORTE
   (`- b` < `- M` < `- P`). Hoje é explícita: padrão → faixas na ordem do
   CADASTRO → bonificação por ÚLTIMO (ela não é opção de preço, é a exceção).
4. ⚠️ **UMA informação por opção, e ela é o PREÇO.** A primeira versão levava
   chip colorido + preço + a dica da faixa na mesma linha: o texto estourava a
   largura e era cortado à direita. A dica virou linha ABAIXO do campo, que
   aparece DEPOIS do clique — ali cabe, e confirma o que foi escolhido.
5. ⚠️ **O CAMPO FECHADO mostra o nome COMPLETO**, não o rótulo da opção. Sem
   isso ele dizia só "Microdistribuidor R$ 11,50" — e de qual produto? Dentro do
   menu o nome está no cabeçalho; no campo fechado não há cabeçalho nenhum.
   **Só apareceu renderizando:** nem o `tsc` nem o build sabem o que o Radix
   desenha ali.
6. `useFaixasPreco` é consulta SEPARADA, não embed: embed do PostgREST depende
   do cache de esquema e, ao falhar, derrubaria a consulta inteira — dropdown
   vazio. A reserva é o NOME do produto (reserva de APRESENTAÇÃO, nunca de
   identidade; o código cru nunca aparece na tela).

### ⚠️ CarboVAPT por PORTE: tentado, MEDIDO e removido (29/09/2026)
A ideia era segmentar o faturamento de CarboVAPT em P/M/G a partir da NFS-e.
**Não funciona, e o dado prova.** A `20261017` foi revertida e a seção saiu do
`/comercial/dashboard`.

```
total            R$ 727.615,56
classificado     R$ 110.800,00   15,2%
não classificado R$ 616.815,56   84,8%
```

1. ⚠️ **O PORTE NÃO ESTÁ NA NOTA.** A palavra nunca aparece nas 342 notas, e o
   detalhe estruturado da descrição (`texto|qtd|unit|total#`) acaba em 30/04 —
   trocaram de emissor, a numeração reiniciou (2120 → 50).
2. ⚠️ **A nota traz o TOTAL do serviço, não o preço de um veículo.** R$ 800 × 19
   notas = dois P; R$ 3.200 × 22 = oito P **ou** 400 + 4×700; R$ 4.200 = três G
   **ou** seis M. Alargar faixa não resolveria: chamaria de "um M" o que são
   dois P, e o número sairia plausível e errado.
3. ⚠️ **A seção chegou a ser MERGEADA sem o SQL ter rodado**, e ficou no ar
   lendo uma view inexistente: cabeçalho e legenda renderizando com a grade
   VAZIA, sem erro. Seção que não consegue mostrar número é pior que seção
   nenhuma — quem olha não sabe se é "não vendeu" ou "não carregou".
4. **O caminho que funciona é o porte ser GRAVADO no ato da venda.** O `/vender`
   já guarda `modality` (P/M/G) em cada linha de serviço; o que falta é essa
   informação chegar ao dashboard. Deduzir da nota depois é o que não dá.

### ⚠️ Parcela de recorrência EDITADA tem de continuar `agendado` (08/10/2026)
A ativação mensal (`carboze_ativar_parcelas_devidas`, cron 03:10 UTC) procura
`status = 'agendado'`, e o card do Rastreio mora em `fulfillment_stage`. Editar
a parcela pelo `/vender` gravava `status = 'pending'` (`useUpdateVendaFull`) e
deixava a etapa em `agendado`: o card ficava na coluna e a ativação nunca mais o
via. Medido no `order_audit_logs`: as 2 parcelas de outubro da M Construções
(editadas em 15/09) não andaram em 01/10 e foram movidas à mão em 08/10; as
outras 6 parcelas do mês andaram sozinhas às 00:10.

`trg_parcela_agendada_continua_agendada` (`20261059`) segura SÓ a transição da
edição — `agendado → pending` com a etapa ainda `agendado`. ⚠️ Ativação (status
+ etapa no mesmo update) e cancelamento passam; segurar "qualquer saída de
agendado" faria cancelar uma parcela futura reagendá-la, calado.
⚠️ Para investigar etapa que "não andou", o `order_audit_logs` tem antes/depois
e quem fez (`user_id` nulo = automático) — é ele que separa travado de manual.

### Estoque do vendedor / pronta entrega
Cada vendedor tem uma caixa física: um `warehouse` com `kind='vendedor'` e
`owner_id`. Reusar `warehouses` (e não criar tabela nova) é o que faz o fluxo
já vir pronto — `warehouse_stock`, `stock_movements`, `stock_transfers` e
`ops_stock_min` giram todos em torno de `warehouse_id`.

```
supabase/migrations/20260898000000_estoque_vendedor.sql   caixas, trigger, view (BLOCOS)
supabase/migrations/20260899000000_pronta_entrega.sql     dedução/estorno/esteira (BLOCOS)
apps/ops/src/pages/compras/EstoqueVendedores.tsx          ver e abastecer
apps/*/src/hooks/useMeuEstoque.ts                         saldo do vendedor (nos SEIS)
```

1. **As caixas ficam FORA da lista `HUBS`** do `stockData.ts`, de propósito:
   ela vira uma coluna cada na grade de Suprimentos, e quinze vendedores a
   tornariam ilegível. O `useStock.ts` ignora código desconhecido
   (`if (!hubId) continue`), então elas não aparecem lá — e não devem.
2. **O envio tem duas etapas.** `ops_transfer_register` tira de Natal e põe em
   trânsito; só `ops_transfer_confirm` credita a caixa. Creditar na saída faria
   o vendedor vender a pronta entrega o que ainda está na estrada.
3. **O estorno lê `estoque_warehouse_id`**, com fallback no HUB-RN para o
   histórico. Antes tinha `'HUB-RN'` escrito no código — cancelar uma venda de
   pronta entrega devolveria a Natal um produto que está na van do vendedor.
4. **A dedução trava a linha (`FOR UPDATE`) antes de conferir saldo.** Sem
   isso, duas vendas simultâneas do mesmo vendedor leem o mesmo saldo e as
   duas passam: estoque negativo, sem erro.
5. **`carbo_itens_para_estoque` soma `bonificacao`.** O caminho antigo
   (`pos_venda_deduct_stock`, HUB-RN) lê só `quantity` e ainda tem esse furo —
   medido: 1 pedido, 40 unidades. Corrigir isso é passo separado, porque mexe
   no saldo de todas as vendas normais.
6. **A regra mora no BANCO, não na tela**, porque o `/vender` existe em seis
   apps — na tela seriam seis cópias para divergir. A tela só avisa antes do
   clique; quem recusa é a RPC.

⚠️ **`useVendas.ts` E `useCarbozeVendas.ts` NÃO são idênticos nos sete.** O CRM
filtra venda de marketplace da tela do vendedor (`FILTRO_VENDA_DO_TIME`), e
`lib/vendaDoTime.ts` só existe lá — os **dois** hooks o importam, não só o
primeiro (medido ao criar o `atendimento`). A divergência é intencional: copiar o do CRM por cima dos outros
quebra o build deles e muda o que mostram. Edite os seis com a MESMA alteração
mínima, em vez de sobrescrever.

### Bonificação é PRODUTO, não campo
O switch "Tem bonificação" saiu do `/vender`. Cada Produto Final tem um
**gêmeo** no catálogo (`CarboZé 100ml - bonificação`), ligado ao pai por
`mrp_products.bonificacao_de`. Escolher o gêmeo aplica 100% de desconto,
travado. Antes eram dois passos — somar a quantidade e depois abater o valor —
e dois lugares de errar.

1. **O estoque baixa do PAI.** `carbo_itens_para_estoque` resolve
   `bonificacao_de`: é a mesma garrafa da mesma prateleira. Olhar o id do gêmeo
   exigiria saldo de um SKU que nunca é produzido — e toda venda de pronta
   entrega com bonificação seria recusada.
2. **O gêmeo não é produto para o resto do sistema.** Sem saldo, sem produção,
   fora do MRP. Filtrado com `.is("bonificacao_de", null)` no `useStock.ts` e
   no `useMrpProducts.ts` do Ops, e na view `vendedor_estoque`. Sem isso a
   grade ganha uma linha zerada por produto.
3. **O preço do gêmeo ESPELHA o do pai** (trigger `trg_bonificacao_espelha_preco`).
   Preço zero funcionaria, mas apagaria o que dá sentido comercial ao brinde:
   o orçamento mostra `R$ 133,68 × 10 · −100% · R$ 0,00` e o cliente vê o
   tamanho do que ganhou.
4. **A linha de bonificação sai da base de rateio no `quotePdf.ts`.** Ela já é
   grátis; mantê-la em `brutoTotal` encolheria o fator e TODAS as outras linhas
   receberiam desconto a menos — o total deixaria de fechar.
5. **`bonus_quantity` continua sendo lido.** O histórico foi gravado no modelo
   antigo, e estorno de pedido velho tem de devolver o que saiu. No modelo novo
   ele é sempre 0 e a marca é `is_bonificacao` no item — explícita, nunca
   inferida de "total zero".
6. **Serviço de descarbonização ficou fora**: não é produto de catálogo, não
   tem gêmeo e não move estoque. O switch de bonificação dele permanece.

### Envio do Hub Natal para LICENCIADO — o crédito é no ACEITE
Pedido do dono do processo em 25/09/2026. O "Registrar envio" do Ops oferece os
licenciados como destino; o saldo sai de Natal e o licenciado só conta o que
recebeu depois do aceite, na tela dele.

```
public.warehouses  kind='licenciado' + licenciado_loja_id   o armazém de cada loja
carbo_licenciado_recebimentos(uuid)   a fila do app deles (roda como DONO)
carbo_licenciado_estoque_meu(uuid)    o estoque por produto (idem)
ops_transfer_confirm                  o aceite — e o ROTEAMENTO do crédito
licenciados.app_settings              chave `reagente_product_id` (CADASTRO)
supabase/migrations/20261009000000_envio_para_licenciado.sql
supabase/migrations/20261010000000_licenciado_novo_ganha_armazem.sql
carbohub-licenciados  src/components/stock/Recebimentos.tsx   (OUTRO repo)
```

1. **Reusa `warehouses`, não cria tabela nova** — a mesma decisão das caixas de
   vendedor, e pelo mesmo motivo: `warehouse_stock`, `stock_movements` e
   `stock_transfers` já giram em torno de `warehouse_id`, então saída, trânsito,
   aceite, estorno e auditoria vêm prontos. `ops_transfer_register` resolve por
   `code` e não filtra `kind` — não precisou ser tocada.
2. ⚠️ **DUAS CASAS, e cada produto tem UMA.** Reagente vai para
   `licenciados.reagent_stock` (é o que `register_service` debita e o
   `/inventory` deles lê); os demais vão para `warehouse_stock`. Frasco de
   reagente em `warehouse_stock` a OS **nunca veria** — o licenciado receberia
   carga e continuaria "sem reagente". Creditar nos DOIS criaria o par que
   diverge. Qual produto é o reagente é CADASTRO, e **chave ausente RECUSA o
   aceite**: creditar no lugar errado some com a carga sem erro.
3. ⚠️ **A fila sai de FUNÇÃO própria, nunca de `grant` em
   `carbo_transferencias`.** Aquela view é `security_invoker` sobre
   `stock_transfers` e `warehouses`: liberá-la mostraria a logística inteira da
   Carbo a outra empresa — o furo da `bling2_esteira`, que o portal de lojas e o
   de licenciados enxergariam por usarem a MESMA `profiles`. As duas funções
   rodam como dono, se guardam no próprio corpo e **ignoram o `p_loja` de quem
   não manda**.
4. ⚠️ **TRÊS tropeços de banco, todos medidos, e todos silenciosos de um jeito
   diferente:**
   - `warehouses_owner_coerente` é um SEGUNDO CHECK ("vendedor tem dono, hub não
     tem") e um terceiro tipo **não cabe** nele. O BLOCO 0 já o mostrava — mas o
     SQL Editor exibe só o resultado da ÚLTIMA consulta do bloco, então a saída
     que importava não foi vista. **Consulta de medição acompanhada de outras no
     mesmo bloco é consulta que ninguém lê.**
   - `create or replace view` só aceita coluna nova **no fim**: no meio, ele
     recusa com `42P16 cannot change name of view column`.
   - ⚠️ `RETURNS TABLE` exige `::text` em toda coluna de texto — `warehouses.name`
     e companhia são `varchar`. Sem o cast a função é **criada sem reclamar** e
     falha só na CHAMADA, com `structure of query does not match function result
     type`.
5. ⚠️ **Falha de consulta não pode virar "nada".** A primeira versão do card
   devolvia `[]` quando a RPC errava, e a tela ficava idêntica a "não há envio
   nenhum". Três hipóteses foram gastas nesse escuro (cache de esquema, guarda,
   bundle antigo) — todas erradas. Quem resolveu foi a tela passar a MOSTRAR o
   erro do banco.
6. **O aceite mora na LINHA do licenciado**, com o selo "N a aceitar" visível
   ANTES do clique. Um card solto no meio da página não foi achado — e, sem
   envio pendente, ele nem renderizava: "não subiu" ficava igual a "não há
   nada". Uma leitura só alimenta o selo e o popup, então eles não têm como
   discordar.
7. **Licenciado novo ganha armazém sozinho** (gatilho em `licenciados.lojas`),
   e o nome do armazém acompanha o da loja. Sem isso, loja renomeada apareceria
   no seletor com o nome antigo e quem envia escolheria errado, sem erro.

### Estoque do vendedor / pronta entrega
Base: o briefing de domínio "Carbo Core · Comercial NE · v1". As fases são
ordenadas e **antecipar produz tela sem dado**. Fase 1 = registro de visita
(check-in, conferência, check-out). Roteirização, curva ABC, sell-out e
previsão são fases 3 a 6 — não implemente por conta própria.

```
supabase/migrations/20260896000000_rtm_fase1_visita.sql   tabelas, RPCs, views, RLS
supabase/migrations/20260897000000_rtm_fotos_bucket.sql   bucket privado (rode em BLOCOS)
apps/crm/src/lib/rtmFila.ts      a fila offline (IndexedDB)
apps/crm/src/lib/rtmFoto.ts      compressão na captura
apps/crm/src/hooks/useRtm.ts     leitura do banco — NUNCA escrita
apps/crm/src/pages/rtm/          Agenda.tsx · Visita.tsx
```

⚠️ **Arquivo de RTM não é replicado nos seis apps.** A visita é do vendedor em
campo, e o Sales é o app dele. Copiar para admin/ops criaria a sétima cópia de
um fluxo que ainda vai mudar toda semana.

Cinco decisões que custam caro se forem desfeitas sem entender:
1. **Geo SINALIZA, nunca bloqueia.** A distância do check-in até o PDV é
   gravada e exibida; não impede nada. GPS erra, posto tem cobertura de bomba,
   e boa parte das coordenadas veio de geocodificação de endereço — o erro mais
   provável é do CADASTRO. Sistema que acusa vendedor honesto é desinstalado.
2. **A escrita passa SÓ pela fila local.** `useRtm.ts` lê; quem grava é o
   `rtmFila.ts`. Dois caminhos de escrita criariam duas verdades sobre a mesma
   visita, e a que vale é a do bolso de quem está no PDV.
3. **A fila enfileira a VISITA, não cada ação.** Os passos são encadeados
   (fechar exige foto e checklist no servidor; foto exige o id da visita). Cada
   passo é idempotente, e o `abrir` devolve a visita já fechada quando houve
   reenvio — sem essa checagem o retry bate no trigger de congelamento e falha
   para sempre.
4. **Visita fechada é imutável, e a regra está no BANCO** (trigger, e sem
   policy de DELETE em nenhuma tabela de registro). Correção é linha nova com
   `ajuste_de_id`. Imutabilidade que mora no front é imutabilidade que o
   próximo app esquece de copiar.
5. **Motivo é lista fechada** (`rtm_motivos`), e o checklist é tabela
   (`rtm_checklist_itens`), não enum — item de campanha entra com INSERT, sem
   deploy. Desative, nunca apague: visita antiga aponta para a linha.

⚠️ Etapa nova de conferência entra em `rtm_checklist_itens`. Motivo novo entra
em `rtm_motivos`. Nenhum dos dois em código.

### Cadastro de PDV — a chave é o CNPJ, e o nome NÃO é chave
O cadastro nasceu de planilha (`20260814000000_pdvs_carga.sql`) e continua sendo
atualizado por planilha. Três regras que já custaram caro:

1. **Casar por `regexp_replace(cnpj, '\D', '', 'g')`, nos DOIS lados.** A
   planilha traz o documento em formatos diferentes — uma linha veio
   `42.431.461.0001.69`, com pontos no lugar de `/` e `-`. Comparar o texto
   formatado deixa o PDV de fora **sem erro**.
2. **Nome não identifica PDV.** Cada CNPJ é uma filial independente dentro da
   mesma rede (Posto Amigo tem 6, Via Diesel 2, Postos RCM 19), e a planilha
   renomeia: o banco tem `Posto RF Afogados`, ela escreve `Postos RCM
   (Afogados)`. Casar por nome mistura endereço de filial. Os PDVs **sem
   documento** são a única exceção — e mesmo eles só quando o nome bate com
   exatamente UMA linha; batendo com duas, a migração não escolhe e **não
   insere**, senão criaria a terceira cópia e enterraria a ambiguidade.
3. ⚠️ **A comparação de nome é sem acento e minúscula.** A carga de agosto
   gravou tudo em ASCII (`Posto Sao Francisco`, `Alem Mar`); `name = 'Posto São
   Francisco'` não casa nada, e não casar passa calado — foi assim que esse PDV
   ficou sem abertura, sem dono e sem mix na `20260816`. Hoje existe
   `public.carbo_nome_chave(text)` para isso.

**Importar planilha nunca sobrescreve com vazio** (`coalesce(planilha, banco)`
campo a campo): cinco linhas chegam sem endereço, e gravar o vazio por cima
apaga cadastro bom. `legal_name` só PREENCHE o que está nulo — a razão social
boa é a da nota fiscal (`carboze_orders.customer_name`), não a da planilha.

**PDV novo entra como `'registered'`, nunca `'active'`**: é o status criado para
"existe na planilha e ainda não vende". Marcar de ativo infla a contagem de PDVs
ativos, que é o número que a diretoria olha.

⚠️ **`pages/Pdvs.tsx` mora no `crm` (fonte) e no `atendimento` (espelho desde
08/12/2026, pedido do Atendimento)**, byte a byte, junto com `hooks/usePdvs.ts`.
Editou no `crm`, copie. A do `admin` saiu em 20/10/2026 ("já tem no sales onde
importa") e `admin…/comercial/pdvs` leva a `sales…/pdvs` — não a recrie. O
mapa de segurança (`carbo_seg_uso`) sabe que o Atendimento lê os PDVs (`20261263`).

⚠️ **Importar o dado não o coloca na tela.** A `20260941` gravou endereço em 70
PDVs e a tela continuou mostrando só cidade/UF — a coluna, a busca e a modal
não sabiam que o campo existia. Ao trazer campo novo por migração, o passo
seguinte é sempre: onde ele APARECE e onde ele é BUSCÁVEL.

⚠️ **Conferência de importação compara com a FOTO do antes.** A
`20260941000000_pdvs_enderecos.sql` guarda `cidade_antes`/`rua_antes` na tabela
de staging antes do UPDATE; sem isso o relatório compararia a planilha com o
que ela mesma acabou de gravar e diria sempre "nada mudou" — um relatório que
só sabe concordar consigo mesmo. Foi ele que expôs a troca conhecida entre
Cidade Nova e Cidade das Rosas, e `AMG Garage` cadastrada em Barueri.

### `lib/quotePdf.ts` — o PDF do orçamento, nos seis
Byte a byte idêntico nos **seis** apps. Fonte da verdade = `apps/crm`. A raiz
está fora: o `controle` tem outro template, mais simples e antigo, sem desconto
no tipo — e está congelado.

⚠️ O arquivo ficou fora de qualquer lista e o `mkt` **divergiu sozinho**: passou
meses com a bonificação como sufixo no nome do produto (`(+2 bonif.)`) enquanto
os outros cinco já mostravam linha separada a R$ 0,00. Ninguém percebeu porque
divergir aqui não dá erro — dá um PDF diferente na mão do cliente.

⚠️ **São SETE cópias desde 28/08/2026** — o `atendimento` entrou e o texto acima
dizia seis. Conferido em 10/09: as sete estavam idênticas.

⚠️ **O desconto tem DOIS modos, e o rateio é o de reserva** (corrigido em
10/09/2026). O item SEMPRE teve desconto próprio — `discount_type`,
`discount_value`, `discount_amount`, gravados no ato da venda e visíveis em
`VendaItem` —, e o PDF ignorava os três: pegava o desconto do PEDIDO e rateava
por todas as linhas. Medido no `V2026090056`: R$ 416,00 dados **só** no CarboZé
100ml saíram no papel como R$ 230,40 no 1 Litro e R$ 185,60 no 100ml. **O total
fechava e a realidade não** — e o cliente lê o papel, não o total.

Hoje: se as linhas declaram desconto e a soma delas **fecha com o do pedido**,
usa o valor de cada linha; senão, rateia. A conferência não é firula — pedido
antigo só tem desconto no cabeçalho, e sem o rateio o PDF do histórico mostraria
linha sem desconto e rodapé com desconto, que é o defeito oposto e pior.

⚠️ **O elo que faltava não estava no PDF, e sim no `Vendas.tsx`**: o mapeamento
que remonta o pedido para regerar o papel **descartava** `discount_amount` — e
`is_bonificacao` junto, o que também jogava a linha de brinde de volta na base
de rateio. Campo que o PDF passou a ler tem de atravessar esse `map`.

⚠️ **Riscar só faz sentido quando HÁ valor cheio para riscar** (29/09/2026).
`riscar` era `true` fixo para toda linha de bonificação, e isso está certo para
o gêmeo de PRODUTO — ele espelha o preço do pai, e o R$ 133,68 riscado é o que
mostra o tamanho do brinde. Mas os **serviços que acompanham** o CarboVAPT
(laudo, medição) entram a R$ 0,00 de verdade: não têm gêmeo no catálogo e não
espelham preço nenhum, e o traço sobre "R$ 0,00" diria que eles ficaram mais
baratos — exatamente o que o comentário do `didDrawCell` logo abaixo já
proibia. Hoje é `riscar.push(unit > 0)`.

⚠️ **A sobra de centavo não pode cair em linha SEM desconto.** Ela ia para a de
menor quantidade; no modo por item isso inventaria centavos de desconto num
produto que não recebeu nenhum — o mesmo defeito em miniatura. Hoje a sobra só
escolhe entre linhas que já têm desconto.

O desconto rateado (modo de reserva) é do **pedido**, não do item: distribuído
por linha na proporção do valor. ⚠️ O arredondamento
é do **unitário**, nunca do total da linha — ratear pelo total faz o "Unit. c/
desc." sair de uma divisão e não fechar com a própria linha (R$ 133,68 × 10 =
1.336,80 contra um total impresso de 1.336,78). E sobra centavo: o desconto de
uma linha é sempre múltiplo da quantidade, então nem todo desconto de pedido é
alcançável com todas as linhas exatas. A sobra cai na linha de **menor
quantidade** — erro máximo (qtd − 1) centavos, zero quando há item de 1 unidade.

### ⚠️ Como verificar de verdade (o typecheck que engana)
Os `tsconfig.json` dos apps são solution-style: `"files": []` + `references`.
Por isso `tsc --noEmit -p tsconfig.json` **passa sem checar arquivo nenhum** —
retorna 0 sempre, inclusive com a tela quebrada. Já custou um deploy: uma função
inexistente (`fmtBRL`) foi para produção com "seis apps OK" no relatório.

Use, dentro de `apps/<app>`:
```
npx tsc -b --force     # checa de verdade (segue as references)
npm run build          # o que de fato vai para o ar
```
O repo **não** passa limpo no `tsc -b`: há erros pré-existentes (tipos do Vite
para `import.meta.env` e `@/assets/*.png`). Filtre pelos arquivos que você mexeu
em vez de esperar saída vazia.

`npm run build` NÃO substitui o `tsc`: o esbuild não checa tipos e deixa passar
identificador inexistente numa boa.

### Bloquear usuário — a trava é o AUTH, o popup é só o aviso
Pedido do dono do processo em 22/09/2026: tirar o acesso de quem saiu **sem
apagar os dados**, e devolver depois **com a mesma senha**. Antes só existia
`delete_user`, irreversível, e ele era usado por falta de outro.

```
auth.users.banned_until               a TRAVA  (Admin API, `ban_duration`)
carbo_usuario_bloqueio_log            o HISTÓRICO — e o SINAL do Realtime
carbo_usuarios_bloqueados (view)      quem está bloqueado AGORA, para a tela
create-team-member  block_user/unblock_user
apps/*/src/components/BloqueioAoVivo.tsx   o popup — REPLICADO nos SETE
```

1. ⚠️ **A trava mora no Auth, nunca numa coluna de `profiles`.** Coluna de
   perfil exigiria que os sete apps, o Hub e os dois portais lembrassem de
   checá-la — e o que esquecer deixa entrar, calado. Banido no GoTrue é
   recusado ANTES de existir sessão, em todo o ecossistema. Mesma razão da
   dedução de estoque morar na RPC e não no `/vender`.
2. **A senha não é tocada**, e é isso que faz desbloquear devolver o acesso
   como era. Nada é apagado: `profiles`, `user_roles`, `org_chart_nodes`,
   vendas, leads e OS ficam onde estão.
3. ⚠️ **O log é HISTÓRICO, não estado.** Quem responde "está bloqueado?" é o
   `banned_until`. Guardar o estado ali também criaria o par que diverge — a
   tela dizendo bloqueado e o login deixando entrar, sem erro. E ele é
   append-only: **nenhuma** policy de INSERT/UPDATE/DELETE, senão dá para
   forjar auditoria (e forjar um `desbloqueado` que o Auth não tem).
4. ⚠️ **A view roda como DONO** — é como ela alcança `auth.users`, que o
   PostgREST não expõe. Por isso lista as colunas UMA A UMA (com `*` sairiam
   `encrypted_password` e tokens de recuperação) e se guarda no próprio
   `WHERE`. Ligar `security_invoker` a esvazia e a tela passa a dizer "ninguém
   bloqueado" para sempre. Mesmo molde da `ml_accounts_public`.
5. ⚠️ **O Auth NÃO avisa ninguém** — essa é a origem da janela de 1 h. O GoTrue
   só confere o banimento quando alguém bate na porta (login ou renovação de
   token), e `auth.users` não é publicada no Realtime. Por isso o aviso sai da
   tabela NOSSA, que a mesma função já escrevia no mesmo instante (`20261000`
   publicou a tabela e abriu a própria linha a cada um, com
   `user_id = auth.uid()`). Tabela separada só para avisar seria uma segunda
   verdade sobre o mesmo fato.
7. ⚠️ **O sinal NÃO substitui a trava.** Realtime fora do ar ⇒ a aba cai na
   renovação do token, como antes: o pior caso volta a ser o de ontem, nunca
   "continua entrando". Aviso que falha ABERTO é pior que aviso nenhum.
8. ⚠️ **O `BloqueioAoVivo` monta ao lado do `<App />`, dentro do
   `AuthProvider`** (`main.tsx`), NUNCA dentro do `Layout` ou de uma rota: o
   `signOut` troca a tela para o login, e lá dentro o componente desmontaria
   junto — o aviso sumiria no instante em que aparece.
9. ⚠️ **Ele escuta `onAuthStateChange`, não o `useAuth()` do app.** Os sete
   `AuthContext` divergem entre si; amarrar um deles faria as sete cópias do
   arquivo deixarem de ser idênticas.
10. ⚠️ **Realtime não reentrega o que passou.** Aba dormindo, notebook fechado
   ou queda de rede perdem o evento PARA SEMPRE — daí a conferência na volta do
   foco (`focus` **e** `visibilitychange`, porque nem todo navegador dispara os
   dois). E ela lê a ÚLTIMA linha: "existe algum bloqueio?" derrubaria quem já
   foi desbloqueado, para sempre.
10. **Bloqueado SAI da lista de Usuários e mora no chip "Bloqueados"**
   (decisão do dono do processo, 07/10/2026 — antes ficava na lista, marcado).
   Uma lista OU a outra: o clique alterna. ⚠️ O chip fica à vista com a
   contagem enquanto houver bloqueado — é o que impede quem perdeu o acesso de
   sumir da cabeça de quem revisa.
   A barra é FILTRO em tudo, com a mesma forma: abas **Ativos | Bloqueados**,
   abas **Todos os níveis | Gestores**, e pílulas de **Sistema** (uma escolha;
   cor só na bolinha). Cada número é contado com os OUTROS filtros aplicados e
   o dele solto (`passa(p, menos)`), senão a opção contaria a si mesma.
12. ⚠️ **Os dois PORTAIS ficaram de fora** (outro repo): login deles ainda
   mostraria `User is banned` em inglês, e não têm o popup. A trava vale lá
   igual — o que falta é a tradução e o aviso.
13. **Tentativa de login do bloqueado é registrada pela TELA** (`20261144`,
   30/10/2026, aba **Bloqueados** em `ti…/ultimo-acesso`). O GoTrue recusa o
   banido sem gravar nada em `auth.audit_log_entries`, então o Hub e os oito
   `AuthContext` chamam `carbo_registrar_tentativa_bloqueada` ao receber
   "banned" → `carbo_login_bloqueado_tentativas`. ⚠️ A função é de `anon` (não
   há sessão): só grava se a conta está bloqueada AGORA e não devolve nada.
   CADA Enter conta (`20261145` tirou o "ignora 30 s", que fazia dez tentativas
   virarem uma); o freio contra enxurrada é teto de 30 por minuto. A aba é AO
   VIVO (Realtime nesta tabela e no `carbo_usuario_bloqueio_log`, 15 s de rede). Tentativa por fora das telas (API direta) não
   aparece — e é recusada igual. Tela de login nova (portais, raiz) que queira
   entrar na conta: a mesma chamada. ⚠️ Bloqueado SAI das abas Internos/
   Licenciados/Lojas (pela view `carbo_usuarios_bloqueados`).

### Notificação de venda online — nos sete
Venda do e-commerce toca som e mostra toast em QUALQUER app que a pessoa esteja
usando. Três arquivos, replicados: `public/sounds/venda-online.mp3`,
`src/lib/sfxVenda.ts` e `src/hooks/useEcommerceNotifications.ts`, montado no
Layout (no CRM é o `SalesShell`).

Fonte da verdade = **raiz**. Os seis apps são idênticos entre si; a raiz difere
só pelo import do `toast` e pelo link "Ver dashboard", que aponta para uma rota
que só ela tem.

Quem decide o que é venda nova é o **banco**, e só ele:
1. **O hook escuta `notifications`, NUNCA `ecommerce_orders`.** A versão antiga
   escutava a tabela de pedidos e julgava sozinha. Não tinha como acertar: o
   Realtime não entrega o registro ANTERIOR (depende de `REPLICA IDENTITY
   FULL`), então a tela não distinguia "virou pago" de "o sync de 15 min
   regravou a linha". Dava três toasts de venda depois de um F5, para pedidos de
   dias atrás, com o sininho — corretamente — vazio. O gatilho
   `trg_ecommerce_sale_notify` tem `OLD.status` e a janela de 12h; a tela só
   reage ao que ele decidiu. Uma regra governa som, toast e sininho.
2. **Quem recebe: só quem foi LIGADO À MÃO** (`20261111`, 19/10/2026). Até
   ali era o time interno inteiro (`notify_time_interno`); com 500+ vendas por
   semana o dono do processo pediu: *"ninguém vai ser ligado a não ser
   manualmente"*. O gatilho chama `notify_venda_online`, que lê
   `carbo_aviso_venda_online`; a tela é **TI → Usuários e acessos → Notificações, aba Vendas
   online** (`/notificacoes?aba=venda_online`; o endereço antigo leva lá; RPCs `carbo_aviso_venda_online_lista`
   / `_definir`, flag do Admin).
   ⚠️ **"Head" é a AJUDA para escolher, nunca a regra**: a tela marca
   head/CEO/command (a lista do `GESTOR_FUNCOES`), e ser head não liga
   ninguém. ⚠️ Lista vazia = NINGUÉM recebe; por isso o BLOCO 2 da migração
   recusa trocar o gatilho com ninguém ligado. ⚠️ A venda INTERNA
   (`trg_venda_manual_notify`, "🎉 Nova venda!") NÃO mudou: segue para o time
   interno. Som, toast, sininho e celular saem da linha de `notifications` de
   cada um, então os quatro mudam juntos sem tocar em app.
   ⚠️ O filtro de interface interna continua no fan-out e **não é
   decoração**: o portal de lojas e o de licenciados usam a MESMA tabela
   `profiles`, e sem ele o lojista recebe o faturamento da Carbo no sininho.
3. **Um som só, num lugar só.** Havia uma moedinha **sintetizada** (Web Audio)
   nos hooks do sino (`useLiveNotifications`, `useFinanceRealtime`): era ELA que
   se ouvia, não o MP3 — e por isso parecia que o arquivo instalado estava
   errado. Hoje esses hooks só atualizam o sininho no `ecommerce_sale`. O
   `avisarVendaOnline` (em `sfxVenda.ts`) dedupe pelo id do pedido. **Não volte
   a tocar som de venda fora do `sfxVenda.ts`.**
4. **O áudio precisa ser destravado.** Navegador só toca depois de um gesto do
   usuário, e a venda chega por Realtime, fora de qualquer clique. O
   `sfxVenda.ts` destrava no primeiro clique da sessão com um play mudo; sem
   isso o `play()` é recusado **sem erro visível**. Destrava com `muted = true`,
   não `volume = 0`: a política de autoplay do Chrome olha a propriedade
   `muted`.
5. **Falha de áudio não pode ser silenciosa.** `play()` recusado e 404 no MP3
   davam o mesmo sintoma (nada) porque o `catch` era vazio. Hoje os dois
   aparecem no console, e há `__somVenda.estado()` / `__somVenda.testar()`.
6. ⚠️ **Upsell TOCA, e diz que é upsell** (`20261085` → `20261086`, 15/10/2026).
   O gatilho avisava por linha e o upsell da PayT (transação separada, mesmo
   carrinho) tocava "Nova venda" de novo — parecia outra venda. A `20261085`
   o calou (só atualizava o texto); o dono do processo corrigiu no mesmo dia:
   *"o upsell é venda… tem que tocar a venda e depois tocar o upsell sim, só
   que tem que ficar obvio que é upsell"*. Hoje: UM aviso por TRANSAÇÃO na PayT
   (por pedido nos demais, ledger `carbo_venda_avisada`); o upsell sai como
   **"⬆️ Upsell · PAYT"** com `+R$ 119,60 · compra agora R$ 179,50`, ainda
   `type = 'ecommerce_sale'` (som, toast, sininho e push valem igual). O selo
   "Upsell" dos OITO `NotificationBell` lê o TÍTULO.
   ⚠️ Quem é upsell vem do CORPO da PayT (`raw->>'type'` = `upsell`/
   `manual_upsell`, ou `transaction.upsell_from`), nunca da ordem de chegada —
   a principal do EYEZ2VV entrou DEPOIS do upsell. A ordem só decide quando o
   corpo cala. Nome do produto vai curto (`carbo_nome_curto`, corte no 1º
   " - "); o valor em `carbo_brl()` ("$119.60" era o `to_char` com `L`).
   ⚠️ O sininho cortava o texto: o `ScrollArea` do Radix alarga o conteúdo até o
   texto mais longo e o `line-clamp` nunca quebra. Os oito usam
   `[&>[data-radix-scroll-area-viewport]>div]:!block` — ScrollArea com texto
   que quebra precisa disso.
   ⚠️ O Comparativo (`useDashEcommerce`) conta compra pela MESMA chave
   (`chavePedido()`), e o status do pedido é o da linha mais avançada — upsell
   cancelado numa compra paga não vira "1 cancelado".

### Notificações: QUEM RECEBE O QUÊ, por aba e por app (28/10/2026)
Pedido do dono do processo: o sininho enchia de aviso que não era da pessoa e a
notificação real sumia. **TI → Notificações** (`/notificacoes`, ex-"Quem recebe a
venda") tem uma aba por assunto e um interruptor por pessoa. Regra de partida:
**quem tem o APP que gera o aviso recebe**.

```
carbo_notif_abas        as abas (CADASTRO): modo app | lista | pessoal + flags
carbo_notif_tipos       (tipo, reference_type) → aba (CADASTRO)
carbo_notif_escolha     o interruptor por pessoa e aba (sem linha = padrão)
carbo_notif_config      o interruptor GERAL do filtro (nasceu DESLIGADO)
trg_notificacao_filtro  BEFORE INSERT em notifications — devolve NULL e a linha não nasce
carbo_notif_painel() / carbo_notif_definir()   a tela (TI ou Admin)
supabase/migrations/20261136000000_notificacoes_por_aba_e_por_app.sql
```

1. ⚠️ **UM porteiro, não ~25 geradores mexidos.** Ele só TIRA (é um E sobre quem
   o gerador escolheu) — sininho, som, toast e celular mudam juntos porque a
   linha nem nasce (o push é por comando, com tabela de transição).
2. ⚠️ **Tipo NÃO cadastrado PASSA** e aparece na aba "Sem aba" da tela, com o
   volume. Gerador novo de notificação: cadastre o tipo em `carbo_notif_tipos`
   na MESMA migração, senão ele vai para todos e cai na lista de trabalho.
3. ⚠️ **Erro dentro do porteiro deixa passar** (`exception → new`): aviso
   perdido por defeito do filtro não volta mais.
4. ⚠️ **`ecommerce_sale` serve a DUAS coisas**: venda interna
   (`reference_type = carboze_order`) e on-line (`ecommerce_order`). Por isso a
   chave é (tipo, referência), e a referência exata vence a vazia.
5. **Modo `lista`** = o gerador já escolhe (venda online →
   `carbo_aviso_venda_online`; mensagem de cliente → `carbo_wa_notificados`): o
   porteiro não mexe, e a aba edita aquela lista (a venda online embute a tela
   antiga, `AvisoVendaOnline embutido`). **Modo `pessoal`** (menção, o próprio
   chamado, NF cancelada da própria venda, chat): padrão recebe.
6. ⚠️ **Padrão é a FLAG, não o perfil**: head/CEO sem a flag do app não recebe
   por padrão — liga-se à mão. `has_role admin` também não conta aqui (receberia
   tudo).
7. ⚠️ Voltar o interruptor ao valor do padrão APAGA a escolha (a pessoa volta a
   seguir o app); "Padrão" faz o mesmo.

### Unidades: são DUAS perguntas, e trocá-las erra nos dois sentidos
O kit não tem "um" número de unidades. Tem dois, e eles divergem:

```
display_units_per_pack   quantas unidades o CLIENTE levou    → telas de VENDA
unidades_por_venda       quantos itens saem da PRATELEIRA    → só o ESTOQUE

SKU 120 → KIT-CARB-SACH-10ML   cliente leva 10 · prateleira perde 1
SKU 124 → CZ100                cliente leva  5 · prateleira perde 5
```

O kit de sachês entrega **dez sachês** e tira **um kit fechado**, porque a
LogHouse guarda kits (saldo 1.253) e **zero** sachês soltos. No CZ100 os dois
valem 5 e a diferença some — foi essa coincidência que fez a `20260955` unificar
os campos, e o sachê desmentiu no dia seguinte. **Não volte a juntá-los.**

Trocar um pelo outro erra em direções opostas: no painel, um kit vira 1 unidade
vendida; na dedução, **10 kits baixados**.

```
carbo_ecommerce_sku_resolve        estoque    lê unidades_por_venda
carbo_ecommerce_unidades_exibidas  telas      lê display_units_per_pack
apps/admin/src/lib/skuUnidades.ts  o espelho no front (regra idêntica)
src/lib/skuUnidades.ts             cópia na raiz — fonte da verdade é o admin
```

1. **Fator desconhecido devolve `null`, nunca 1.** O `×1` que aparecia no kit de
   5 não vinha de mapa errado: a linha vinha **sem SKU**, nunca consultava o
   mapa, e um `Math.round(unidades/pedidos)` **inventava** o 1. Ausência
   disfarçada de resposta é pior que ausência — some da lista de trabalho.
2. **A chave do mapa é (plataforma, SKU).** Indexado só por SKU, o desempate era
   a ordem que o PostgREST devolvesse: o fator da Nuvemshop podia ser aplicado a
   uma linha da Shopee, e mudar entre execuções.
3. ⚠️ **Fator conhecido multiplica `quantity`, NUNCA `units_real`.** A Nuvemshop
   já multiplica na ESCRITA (`enrichUnitsReal`, em `_shared/nuvemshop.ts`);
   reusar aquele valor daria ×25 num kit de 5. `units_real` só entra quando não
   há fator.
⚠️ **O ENSAIO tem de aplicar as MESMAS travas da função** (`20260979`). Ele
nasceu perguntando "esta linha resolve para um produto?" e chamando a resposta
de "o que a dedução faria" — sem o marco zero e sem o ledger. Medido em 09/09:
**718 linhas como `deduziria`, das quais 135 já estavam no ledger e 582 eram
anteriores ao marco. 717 das 718 eram ficção.** O cron rodava havia onze dias e
deduzia uma.

Lista de trabalho que nunca esvazia é lista que ninguém abre — e é o inverso da
doença da `20260941`: em vez de só concordar consigo mesma, ela discordava para
sempre do que o sistema faz.

⚠️ **`anterior ao marco zero` e `já deduzido` são vereditos SEPARADOS**, e
juntá-los recria o erro de 31/08: um pergunta se a venda é ANTIGA (data), o
outro se a saída já foi CONTADA (ledger). Coincidem no primeiro dia e divergem
depois.

⚠️ **`deduziria` não precisa ser ZERO**: o cron roda a cada 10 min, então venda
recém-chegada aparece ali legitimamente. O que se confere é se a pendente é
RECENTE — uma de dias atrás é que é sinal.

⚠️ O texto `SEM MAPEAMENTO` é CONTRATO com a aba do Ops, que filtra por
`ilike '%SEM MAPEAMENTO%'`. Mudar a string esvazia a aba sem erro nenhum.

4. **`ecommerce_raw_summary` NÃO recebe a regra.** Ela é a visão crua do que está
   gravado, e é a **divergência** entre ela e o Histórico que denuncia mapa
   faltando. Um relatório que só sabe concordar consigo mesmo é a doença da
   `20260941`.
5. ⚠️ **A tela de cadastro só EDITA `unidades_por_venda`.** O
   `display_units_per_pack`, que é o número dos painéis, é somente leitura no
   Ops — ninguém consegue corrigi-lo pela interface, e display novo entra por
   SQL. Pendente, e é o próximo passo da tela.

Medido em 28/08/2026, agosto: o ML reportava **96** unidades e o cliente levou
**580**; a Amazon, 8 contra 50. Faturamento não mudou — o erro era só a
contagem.

### O mapa SKU→produto é CADASTRO, não código
`sku_product_mappings`, editável em **Ops → Suprimentos → CD SP → Mapeamento
SKU**. Produto novo entra por ali; nenhum deploy.

1. **`platform = null` vale para todas as plataformas**, e o mapa específico
   vence. Foi o que zerou 111 linhas órfãs de uma vez: o ML e a Amazon vendem os
   MESMOS SKUs (`124`, `120`) que a Nuvemshop, e os mapas estavam presos ao
   canal.
2. **`product_id` é o que está FISICAMENTE NA PRATELEIRA**, não o item unitário
   por princípio. `CZ100` fica avulso (kit de 5 = 5 frascos); o sachê fica em
   kit fechado (kit de 10 = 1 kit). Confira `warehouse_stock` do HUB-SP antes de
   escolher: apontar para produto com saldo sempre zero manda a dedução ao
   negativo na primeira venda.
3. ⚠️ **Não há fallback por `product_code`.** SKU sem linha não resolve, e o
   sintoma é `SEM MAPEAMENTO` no ensaio — nunca um erro. O comentário da
   `20260955` prometia essa rede; a `20260958` desfez a promessa.
4. **SKU vazio na origem é problema de CADASTRO da plataforma.** A Shopee
   passou meses com `item_sku`/`model_sku` em branco no anúncio: o código lia os
   dois campos corretamente e os dois vinham `""`. Resolveu-se preenchendo `124`
   no painel da Shopee — zero código. ⚠️ Anúncio NOVO sem SKU volta ao mesmo
   buraco, calado; a aba "SKUs vendidos sem mapa" é o único lugar onde isso
   aparece, e por isso ela MOSTRA a linha sem SKU em vez de escondê-la.

### E-commerce: dedução de estoque — por canal, com marco zero
A dedução já existiu, deduzia do mesmo HUB-SP e foi desligada em 03/08/2026
(`20260834`) sem motivo registrado. Voltou na `20260956`, com o que faltava.

```
carbo_canal_estoque      qual galpão, e se o canal deduz (nasce ativo=false)
carbo_estoque_consumo    o ledger — e o índice único é a TRAVA
carbo_estoque_ensaio     o que a dedução FARIA, sem fazer
carbo_ecommerce_deduzir_estoque / _estornar_estoque    cron 8-59/10
```

1. ⚠️ **`deduz_a_partir_de` é MARCO ZERO, e nulo NÃO deduz** mesmo com
   `ativo = true`. Sem ele a primeira rodada baixaria 90 dias de uma vez: 1.664
   unidades sobre um saldo de 345, indo a −1.319 em segundos. E 402 delas já
   saíram pelo caminho antigo — o índice único não pega isso, porque aquelas
   baixas nunca passaram pela tabela nova. Mesma lição do
   `carbo_carrinho_config.inicio_em`.
2. **Função em cron, não trigger.** Idempotente (o índice único decide) e
   re-executável: rodada interrompida se completa na seguinte. Trigger dá uma
   chance por evento. O trigger antigo continua existindo e inerte — trocá-lo
   pediria `AccessExclusiveLock` em `ecommerce_orders`, que o webhook escreve a
   qualquer hora.
3. **Saldo negativo NÃO trava.** A venda já aconteceu; recusar não devolve a
   garrafa à prateleira, só faz o espelho divergir em silêncio. O negativo é a
   informação: diz que a contagem do galpão está atrás.
4. **O estorno APAGA a linha do ledger**, não a marca. É a linha que significa
   "já contabilizado", então removê-la é o que deixa o pedido elegível de novo
   se voltar a ficar pago. Um booleano faria o pedido ressuscitado nunca mais
   deduzir.
5. **A baixa vira linha auditável em Movimentações** (`stock_movements`, aba do
   CD SP). Duas colunas existem só para isso: `ref_externa` guarda o pedido
   (`nuvemshop:1234-5678`), porque `order_id` é FK de `carboze_orders` e não
   aceita texto — e `executor` (`cron:ecommerce`) faz a tela escrever
   "Automático" em vez de "—", que é o que ela mostra quando **não se sabe**
   quem fez. A observação carrega o CÁLCULO (`3 × 5 un · SKU 124`); o
   identificador fica na coluna, para dar para filtrar e copiar.
6. **Saldo negativo em ruptura é O NÚMERO, não um defeito.** Confirmado pelo
   dono do processo em 28/08/2026: a LogHouse zerou e as vendas continuam; o
   negativo é quanto ela deve empacotar quando o lote chegar. ⚠️ Ao lançar a
   reposição, o ajuste da tela recebe o **saldo final contado**, não o que
   chegou — digitar "800" com saldo em −200 gera entrada de 1.000 e conta a
   dívida duas vezes.
7. ⚠️ **"Venda online ⇒ saiu da LogHouse" é PREMISSA, não dado.** Em ML Full e
   Amazon FBA a mercadoria já está com a plataforma e nada sai daqui. Nuvemshop,
   ML e Amazon estão ligados porque o dono do processo confirmou despacho
   próprio (28/08/2026) — **adotou Full, DESLIGA no mesmo dia**, senão a venda e
   a remessa de reposição contam a mesma saída duas vezes.
8. ⚠️ **A pegada da etiqueta do Melhor Envio só mede a Nuvemshop.** ML, Amazon e
   Shopee deram 0% e isso **não** prova Full: prova que não passam pelo Melhor
   Envio (Mercado Envios, logística da Amazon, SPX). `0 de 102` é limpo demais
   para ser comportamento comercial — é um teste que não se aplica.

### ⚠️ Três armadilhas medidas em 31/08, todas silenciosas

**1. Procurar CHECK não é procurar restrição.** A dedução ficou TRÊS DIAS
abortando a cada 10 min com `Origem de movimento inválida: ecommerce`. Eu tinha
procurado um CHECK na coluna `origem`, não achei nenhum, e concluí que não havia
restrição — ela era um TRIGGER (`validate_stock_movement`). Cheguei a ler a
função, vi que validava `tipo`, e presumi que era só isso. Trigger, RULE e
domínio fazem o mesmo trabalho por outros meios; pergunte por
`pg_get_functiondef` nos gatilhos da tabela, não só por `pg_constraint`.
⚠️ E o sintoma foi mudo do jeito conhecido: `cron.job_run_details` marcando
`failed` de 10 em 10 minutos, e ninguém olha aquilo.

**2. Campo que vem da plataforma NÃO se corrige no banco.** Preenchemos o SKU
da Shopee com `update` e ele sumiu: o `ecommerce-sync` faz upsert a cada 5 min e
regrava o vazio por cima. As linhas de 21/08 mantiveram o valor (fora da janela
que ele relê) e as de 26 e 27 voltaram a nulo — o padrão prova o mecanismo.
Correção que dura é na ORIGEM (preencher o SKU no anúncio).
O gatilho `ecommerce_nao_apaga_com_vazio` passou a impedir que vazio apague dado
bom em `product_sku`, `product_name`, `cliente_nome`, `cliente_fone`,
`cliente_email` e `platform_order_number` — é a MESMA regra que a carga de PDV
por planilha já seguia (`coalesce(planilha, banco)`), que existia no repo e não
tinha sido aplicada aqui.

**3. Marco zero precisa ANDAR quando o ponto de partida muda.** Com o gatilho
corrigido, a primeira rodada deduziu os 3 dias acumulados — em cima de um saldo
que tinha acabado de ser ajustado à mão pela contagem física da LogHouse. A
mesma saída foi contada duas vezes.

⚠️ **Mas a conclusão "o marco vai junto" estava ERRADA, e foi revista em 31/08.**
Marco zero é filtro por DATA (`ordered_at > deduz_a_partir_de`): ele pergunta se
a venda é ANTIGA, não se ela já foi contabilizada. As duas coisas coincidem no
primeiro dia e divergem depois — avançá-lo pega por engano todo pedido feito
antes da contagem que ainda **não é venda**: a mercadoria estava na prateleira,
ENTROU na contagem, e quando for paga sai de verdade **sem nunca ser
descontada**. Medido no dia: 50 pedidos pendentes, 68 itens.

Quem impede a dupla contagem é o **ledger** (`carbo_estoque_consumo`), que
pergunta a coisa certa: "esta saída já está contabilizada?". Com ele em dia
— `carbo_ecommerce_deduzir_estoque()` voltando vazio — **o marco não precisa
andar**, e andar só criaria o vazamento. Ele fica para o que foi feito: impedir
que religar um canal baixe 90 dias de uma vez.

⚠️ **E o ajuste de saldo precisa do INSTANTE da contagem.** `quantity =
<contado>` é absoluto, mas a contagem descreve a prateleira num instante e o
cron deduz a cada 10 min: contar 800 às 16:30, o cron baixar 5 às 16:38 e rodar
o ajuste às 17:10 **apaga** aquela venda. É a dupla contagem ao contrário. A
`20260969` desconta sozinha o que saiu depois do instante informado.

⚠️ **Valor de exemplo em bloco destrutivo tem de RECUSAR rodar.** A primeira
versão da `20260969` trazia `('CZ100', 0)` como exemplo; rodada sem edição,
zerou 275 e 1.145 sem reclamar — e não podia reclamar, porque `0` é um saldo
válido (`CARB-SACH-10ML` tem 0 de verdade). Exemplo indistinguível de resposta é
a mesma doença do `Math.round` inventando `×1`. Hoje o exemplo é `null`, o bloco
é plpgsql e a primeira coisa que ele faz é abortar dizendo qual produto falta.
Produto não contado: **apague a linha**, nunca escreva 0 — "não contei" e
"contei zero" são respostas diferentes.

⚠️ **A consulta que guarda as três garantias** (só venda deduz, cancelada
devolve, pendente não deduz) é uma só, e vale rodar de tempos em tempos:

```sql
select count(*) as consumos_indevidos
from public.carbo_estoque_consumo k
join public.ecommerce_orders o on o.platform || ':' || o.order_id = k.origem_chave
where k.origem_tipo = 'ecommerce'
  and not public.ecommerce_status_e_venda(o.status);
```

`ecommerce_status_e_venda` é a lista branca ÚNICA — o ensaio, o estorno, o
sininho e o resumo mensal leem dela. A `carbo_estoque_ensaio` já teve uma cópia
sem `lower()`: um status `Paid` contaria como venda no painel e não baixaria
estoque.

### ⚠️ A contagem física é um TERCEIRO relógio, e o ledger é quem o respeita
Auditoria de 28/09/2026, nos cinco canais que deduzem. O gatilho foi a Shopee:
o anúncio `58264919957` ("CarboZé Kit 5 Frascos 100ml") estava **sem SKU no
painel**, então 9 vendas não resolviam para produto nenhum — não deduziam, e os
painéis contavam 1 unidade onde o cliente levou 5.

⚠️ **Preencher o SKU do passado NÃO é a correção; é a limpeza.** O que dura é
preencher `124` no painel da Shopee — anúncio NOVO sem SKU volta ao mesmo
buraco, calado. A aba "SKUs vendidos sem mapa" é o único lugar onde isso
aparece, e é por isso que ela MOSTRA a linha sem SKU com o botão desabilitado.

⚠️ **E o `update` no banco só dura porque o `trg_ecommerce_nao_apaga_com_vazio`
existe.** Ele impede que vazio apague dado bom em `product_sku`, então o
`pullShopee` de 5 em 5 min não regrava `null` por cima. Sem ele seria agosto de
novo. **Conferido no banco (`pg_get_functiondef`), não na memória** — aquele
gatilho é citado no repo e não está definido em migração nenhuma.

⚠️ **`product_sku` é o que NÓS gravamos; `raw->'_item'` é o que a plataforma
MANDOU — e confundi-los inverteu a conclusão** (29/09/2026). O anúncio voltou
à aba "sem mapa" e eu li a coluna: 13 de 16 linhas com `124`, 3 vazias, e
concluí "o painel funcionou e regrediu". O payload cru desmentiu: `item_sku`
vem **vazio nas DEZESSEIS**, inclusive nas treze com `124`. Aqueles `124` eram
**nossos**, da limpeza da `20261014`; as três de 29/09 entraram depois dela.
Não houve regressão nem defeito de escrita — o campo sempre veio vazio da
origem. Perguntar à coluna o que a origem mandou é o relatório que só sabe
concordar consigo mesmo, na versão mais barata de cometer.

⚠️ **O anúncio tem id ESTÁVEL e ele já está gravado**: `raw->'_item'->>'item_id'`
(e `model_id` para variação), que é inclusive o sufixo do `order_id`. Se a
Shopee continuar mandando SKU vazio mesmo com o painel preenchido, o caminho é
mapear por ANÚNCIO — nunca pelo `product_name`, que é texto livre do anunciante
e muda com SEO. Mapa por nome é a lição já paga no cadastro de PDV, e a NFS-e
mostrou o mesmo com `SERVO=IÇO DE DESACRBONIZAÇÃO` digitado à mão.
⚠️ Isso **não** revoga o "sem fallback" da `20260958`: aquilo proibia inferência
implícita (casar SKU com `product_code` e torcer). Mapa por `item_id` seria
CADASTRO explícito, com a propriedade que importa mantida — anúncio novo
continua aparecendo na aba até alguém mapear.

**O que a auditoria ensinou, e vale para qualquer canal:**

1. ⚠️ **Existem TRÊS perguntas, não duas.** O marco zero pergunta se a venda é
   ANTIGA (data); o ledger, se a saída já foi CONTADA. A **contagem física** é a
   terceira, e ela responde a segunda pergunta por fora do sistema: venda que
   saiu antes do ajuste manual **já está** no saldo contado. Deduzi-la depois é
   a dupla contagem de 31/08.
   Medido: ajuste em `stock_movements` no HUB-SP em 24/09 16:19 (`saida 690`,
   `origem = 'ajuste'`). Das 8 vendas pendentes da Shopee, **6 eram anteriores**
   a ele. Proteção = linha em `carbo_estoque_consumo`, **sem tocar em
   `warehouse_stock`**: o saldo já reflete, o que faltava era o sistema saber.
2. ⚠️ **Proteção retroativa precisa de PISO no marco zero.** A primeira versão
   do insert tinha só o teto (o instante da contagem) e pegou junto 3 vendas de
   agosto — fundindo `anterior ao marco zero` com `já deduzido`, que é
   exatamente a fusão proibida. Não mudou saldo, mas o ledger passou a afirmar
   15 unidades contabilizadas que o sistema nunca deduziu.
3. ⚠️ **NUNCA mover o marco zero para resolver isso.** Ele é filtro por data e
   avançá-lo deixa passar pedido feito antes da contagem que ainda não é venda.
   Quem sabe responder é o ledger.
4. **A aritmética que fecha é a melhor conferência.** Somando os vereditos do
   ensaio com os cancelados de cada canal, bate exato com o total de linhas da
   plataforma — nos seis. Dois números que deveriam bater e batem.

✅ **Estado em 28/09/2026:** `consumos_indevidos = 0`; 125 pedidos cancelados,
**zero** ainda no ledger (o estorno funciona nos cinco); cron
`ecommerce-deduz-estoque-10min` com 432 execuções em 3 dias, todas `succeeded` —
e aqui isso SIGNIFICA algo, porque é SQL puro, não `net.http_post`.

✅ **A PayT passou a deduzir** (`20261014`), com marco zero em `now()`: ela
vendia desde 28/08 sem linha em `carbo_canal_estoque`, e o ensaio a marcava
`canal sem configuração de galpão` — veredito honesto, diferente de
"desligada". As 3 vendas antigas são anteriores à contagem de 24/09 e ficam
fora, corretamente.

⚠️ **PENDENTE, medido: o ML Full leva `429 local_rate_limited` no
`/orders/search`.** As duas contas sincronizam com ~1 s de diferença
(`15:20:09.029` e `15:20:09.975`), mesmo `client_id` — `local_rate_limited` é
limite por aplicação, então é a segunda batendo em cima da primeira. Não custa
estoque (o Full não deduz), custa PEDIDO: a chamada é feita **sem paginação**,
teto de 50 do ML, e o `last_synced_at` avança mesmo na rodada barrada — a
janela perdida não é relida. A correção é ESPAÇAR as duas contas, nunca
aumentar retry.

⚠️ **E `last_error` é GRUDENTO: só o `ml_token_trocar` o limpa.** Rodada de
sync bem-sucedida não zera nada, então o campo mede "houve erro desde a última
renovação", não "está com erro agora" — e a tela lê a segunda coisa. É a doença
conhecida ao contrário: erro velho disfarçado de erro atual.
⚠️ **Comparar `updated_at > last_synced_at` NÃO separa os dois** — tentei, e o
dado matou: a própria rodada de sync carimba os dois com 30 ms de diferença,
então a comparação é sempre verdadeira, inclusive na conta com `last_error`
nulo. Quem separa é o `last_refresh_at`: erro presente com renovação ANTERIOR a
ele significa que o erro foi escrito depois dela.

### ⚠️ Aviso de webhook não é pedido
ML e Amazon mandam só "o pedido X mudou", sem itens, valor ou SKU. O código
gravava mesmo assim uma linha com `quantity 1`, `units_real 1`, `total 0`,
contando com o sync para completá-la. Ele não completa: as duas pontas montam
`order_id` de formas diferentes (`resource` URL vs `<id>-<item>`), o upsert é
por `(platform, order_id)`, e a linha do aviso **nunca é sobrescrita**. Ficaria
para sempre valendo 1 unidade a R$ 0,00 em toda contagem — e no ML,
`ecommerce_pedido_raiz` corta no primeiro hífen, então uma URL vira um PEDIDO a
mais. Hoje as duas funções devolvem `[]`.

### PayT — checkout próprio, e o pedido é o CARRINHO
Entrou em 28/08/2026, substituindo a aba desativada do TikTok. É **push-only**:
não tem OAuth nem endpoint de consulta, então postback perdido é venda que
**nunca entra**, para sempre. Por isso `payt_eventos` guarda o corpo cru de todo
evento (append-only, `body_hash` único) antes de qualquer interpretação.

```
supabase/functions/_shared/paytPedido.ts   o parser (puro, 61 testes)
src/test/payt/fixtures/                    payloads REAIS de produção
supabase/migrations/20260963…              payt_eventos, o log cru
supabase/migrations/20260970…              o pedido passa a ser o carrinho
```

⚠️ **`platform_order_number` é o `cart_id`, NUNCA o `transaction_id`.** Medido
em 01/09 no primeiro pedido que chegou ao Bling: o Bling criou **um** pedido
(nº 615, R$ 269,10) para **duas** transações nossas — a venda (`PK2279K`,
R$ 149,50) e o order bump (`2877EQV`, R$ 119,60). O bump é transação separada na
PayT e o Bling funde as duas. Com a transação ali, a coluna "Pago" mostrava dois
cards para uma compra só.

E casar por transação **não** resolveria: sairia o `PK2279K` e o `2877EQV`
ficaria órfão para sempre, porque o Bling não o referencia em lugar nenhum —
troca de duplicado por órfão permanente, que é pior, porque duplicado alguém vê.
A transação continua no `order_id` (`<transação>-<code>`), que é a chave do
upsert.

⚠️ **O elo com o Bling é `numero_loja = 'PAYT_<seller_id>_<transação>'**
(`seller_id` = `LYK2ZA`), e o id puro aparece também em `observacoes` e em
`raw_detalhe->numeroPedidoCompra`. A `ecommerce_aguardando_bling` casa por aí
(`20260971`), exigindo o prefixo `PAYT_` — sem ele, `split_part` de um número
comum devolve a string inteira e casa por acaso. O que autorizou aplicar com UM
caso foi o total FECHAR exato (269,10 = 269,10), que é identidade e não
semelhança. ✅ **Corroborado em 04/09 com TRÊS pedidos** (`PK2279K`, `O96XVN9`,
`ZYG6M5M`), todos `situacao_id = 9` e todos casando pela terceira posição do
`split_part`. ⚠️ Se um pedido PayT não sair sozinho da coluna "Pago", o formato
mudou: **revise a regra, não afrouxe a comparação** — afrouxar sem apertar
unicidade troca "não casa nunca" por "casa errado".

⚠️ **DINHEIRO filtra por status; IDENTIDADE, nunca.** A `20260971` pôs
`ecommerce_status_e_venda` no CTE que agrega o pedido — certo para a soma — mas
o array `transacoes`, que é a CHAVE do elo com o Bling, era calculado DENTRO
desse mesmo CTE. Resultado: o carrinho `32BXNEP` ficou **100 h travado em
"Pago"** com a nota já emitida, porque o pedido no Bling se chama
`PAYT_LYK2ZA_PK2279K` e a transação `PK2279K` **foi cancelada depois** — saiu do
array, o `= any(...)` virou falso e o vínculo evaporou.

Um pedido não deixa de ser o mesmo pedido porque uma transação dele foi
cancelada. A `20260975` move o array para um CTE PRÓPRIO, sem filtro de status;
a soma continua só com linha de venda. ⚠️ Vínculo que depende de status evapora
no dia do estorno — que é justamente o dia em que alguém está olhando.

⚠️ **A view soma SÓ linha que é venda**, e isso não é detalhe da PayT. O CTE
agrega tudo e só depois filtra pelo `avanco` MÁXIMO, então transação cancelada
dentro de um pedido pago entrava de carona: medido R$ 418,60 num pedido de
R$ 269,10. Valia para qualquer canal com item cancelado no meio; só não aparecia
porque, com um card por transação, a cancelada virava card próprio e era
descartada inteira. Agrupar por carrinho a trouxe para dentro.
⚠️ Medido em 01/09: nos 30 dias, **só a PayT** tinha o caso — o risco era de
todos, o número errado era um. Um canal com cancelamento parcial teria caído
nele na primeira vez, calado.

⚠️ **Casar por valor + data é lixo, e foi medido.** Com R$ 149,50 sendo o preço
de quase tudo, a tentativa ligou `Leandro Teodolino` a `Mauro Nishimoto` e um
carrinho PayT a um pedido do ML. Mesma lição do CPF que servia a vários
destinatários na conciliação do Melhor Envio.

⚠️ **UPSELL é transação SEPARADA, postback separado, MESMO `cart_id`** (medido
em 15/10/2026: `EYEZ2VV` R$ 59,90 + upsell `ZY2OB8M` R$ 119,60, carrinho
`78BZDWW`). A junção pelo carrinho já cobre isso. O que falhou foi outra coisa:
a linha da principal NÃO entrou em `ecommerce_orders` (recusa passageira, sem
reenvio da PayT), e o log cru dizia "1 linha(s)" — escrito ANTES de gravar.
Hoje o webhook marca `payt_eventos.gravado_em`/`erro` DEPOIS da gravação, e o
cron `payt-reprocessar-10min` (`ecommerce-webhook/payt-reprocessar`, `20261084`)
relê 7 dias pelo MESMO `linhasDaPayt` e insere só a linha que falta — nunca
atualiza. ⚠️ Evento com `resultado` "N linha(s)" e `gravado_em` nulo é venda
que não entrou: é a lista de trabalho.
⚠️ **Upsell cuja principal NUNCA chegou** (`20261284`, 18/12/2026, E3MEAJZ: 193 h
no "Pago" com o pedido 5142 Atendido no Bling 2): nem em `payt_eventos` havia a
principal, então nada do carrinho casava. Hoje o "Pago" solta o pedido também
pelo `raw->'transaction'->>'upsell_from'` do upsell (identidade, a mesma do aviso
de upsell). Diagnóstico de pedido PayT parado no Pago:
`supabase/consultas/pago_parado_payt.sql`.

Três pendências conhecidas, todas medidas:
1. ✅ **`loja_id = 0`** no Bling (venda direta) — a ponte só marcava
   `segmento = 'online'` com loja ≠ 0, e a PayT somava em "Comercial
   Expansão" (medido: 25 pedidos, R$ 4.173 de 01/06 a 16/10). A `20261090`
   ensinou a ponte: `numero_loja like 'PAYT\_%'` ⇒ on-line, e reclassificou o
   histórico (só `segmento` nulo e sem vendedor).
   ⚠️ A auditoria `20261089` (A, B, C, D) é a consulta que separa "fonte
   diferente" de "número errado" entre Dashboard Comercial e Vendas Online —
   rode-a antes de concluir que uma das telas mente. Diferenças ESPERADAS: o
   Dashboard soma a NF (com frete) e só pedido faturado; a Vendas Online soma
   produto (sem frete) e toda venda paga, inclusive o ML Full sem NF.
2. ✅ **`ordered_at` está CERTO — a suspeita foi descartada com dado cru.**
   Três transações com o mesmo segundo pareciam fallback; o log mostrou
   `started_at = 09:13:10` gravado como `12:13:10+00`, exatamente Brasília. Elas
   coincidem porque são o **mesmo carrinho**, e `started_at` é do checkout, não
   da transação. O aviso `PAYT_SEM_DATA` fica como guarda e não está disparando.
   ⚠️ Repetição não é prova de invenção — confira o payload cru em
   `payt_eventos` antes de concluir, que foi o passo que faltou.
   ⚠️ **Medido em 02/12/2026 e corrigido para a FRENTE**: no relatório da
   PayT do dia, 8 de 41 transações (6 compras, R$ 1.019,60) eram carrinhos
   abertos em 28–29/11 e pagos em 02/12, e o painel os punha no dia do
   abandono (e o sininho, com janela de 12 h, não avisava). Hoje
   `ordered_at` = `transaction.created_at` (a "Data da venda" do relatório),
   com `started_at` de reserva. ✅ O HISTÓRICO foi corrigido em 03/12/2026
   (`20261252`, decisão do dono do processo: out −R$ 1.860, nov +R$ 287,30,
   dez +R$ 1.572,70; o antes em `carbo_backup_payt_ordered_at`). ⚠️ O webhook
   REGRAVA `ordered_at` a cada postback da mesma transação — regra de data
   nova no parser muda o passado sozinha, aos poucos; corrija tudo de uma vez.
3. **A PayT não está em `carbo_canal_estoque`** — venda dela não deduz nada.
   Decisão pendente, não esquecimento.

⚠️ **Quem comprou vem de `customer`** (09/12/2026, `20261269`): o parser
nunca gravou `cliente_nome`/`cliente_email`/`cliente_fone` — a coluna "Pago" da
Esteira mostrava só "Pedido BYYWMA2" e a busca não achava cliente da PayT pelo
e-mail. Hoje `clienteDaPayt()` grava os três (`fake_email: true` ⇒ e-mail nulo)
e a migração preencheu o passado pelo `raw`. Mudou a leitura, mude nos dois.
O card do Pago mostra produto, telefone e e-mail (copiáveis) e copia o nº do pedido.

⚠️ **`total_price` NÃO é faturamento**: inclui os juros do parcelamento (medido:
296.616 = 12 × 24.718, contra 233.331 de produto). A soma das linhas é que bate
com o valor dos produtos. E `product.items[]` são os COMPONENTES do kit — contá-
los multiplica quantidade e receita pelo tamanho do kit.

### Anúncios da Meta — a tela existia e NUNCA teve número (19/10/2026)
`admin.carbohub.com.br/ecommerce/anuncios` (`EcommerceAtribuicao.tsx`) lê
`meta_ads_diario`, escrita só pela `meta-ads-sync` (`20260972`). Medido: tabelas
criadas, ZERO conta, ZERO rodada, ZERO cron. Faltavam quatro coisas, cada uma
calada: a função fora da lista `dep` (nunca foi ao ar), o secret
`META_ADS_ACCESS_TOKEN`, a conta em `meta_ads_accounts` e o cron (`20261112`
(C), `meta-ads-sync-3x`, segredo copiado do `bling2-sync-incremental`).

1. **A conta se escolhe NA TELA** (`components/ContasDaMeta.tsx`): a função
   lista o que o token enxerga (`acao: "descobrir"`) e "Usar esta conta"
   cadastra e já lê 30 dias. ⚠️ `usar` só aceita conta que está na lista lida
   de novo no servidor — id digitado não entra (o token pode enxergar conta
   que não é nossa). Escolher exige a flag `carbo_admin`; sincronizar, time
   interno.
2. ⚠️ Sem token, a tela diz COMO gerar: o `chamarMeta` lê o CORPO do erro (o
   `functions.invoke` em não-2xx só diz "non-2xx status code").
3. ⚠️ "Vendas"/"ROAS" ali são a atribuição da META, nunca faturamento.
4. **O painel** (`20261113`, `carbo_meta_ads_painel(de, ate, conta)`, jsonb,
   agregado no BANCO; `components/meta/PainelMeta.tsx`): comparação com o
   período anterior nos cards, a LOJA REAL (Nuvemshop + PayT, só venda) com
   MER = faturamento ÷ investimento, o funil página → produto → carrinho →
   checkout → compra (lido de `raw->'actions'`, que sempre foi guardado) e os
   destaques por anúncio. ⚠️ Etapa do funil = o PRIMEIRO tipo que existir
   (`carbo_meta_acao`, `omni_*` antes do pixel cru), nunca a soma — a regra do
   `primeiraAcao`. ⚠️ "Investindo e sem venda" só lista objetivo de VENDA ou
   desconhecido (`objective` entrou no sync agora): engajamento não vende por
   definição. ⚠️ O cron relê só 30 dias; "usar a conta" lê 90, e é isso que dá
   o período anterior. ⚠️ Sem a função (front antes do SQL) as seções somem e
   o resto da tela segue.
   ⚠️ O funil segue o caminho MEDIDO (`20261114`): checkout (7.261) passa do
   carrinho (1.998) porque a página da PayT vai direto ao checkout. A
   sequência é cliques → página → checkout → pagamento (`add_payment_info`) →
   compra; "viu o produto" e "carrinho" aparecem À PARTE.
5. **Criativo e segmentos** (`20261115`): o sync lê, numa tentativa À PARTE do
   gasto, o criativo de cada anúncio (`meta_ads_criativos`: miniatura, status)
   e os segmentos por dia no nível de CONTA (`meta_ads_segmentos`: idade ×
   gênero, plataforma × posição, região); a tela lê
   `carbo_meta_ads_segmentos` (jsonb). ⚠️ A URL da miniatura é ASSINADA e
   vence — relida a cada rodada; imagem que não abre vira ícone. ⚠️ A Meta
   modela compra por segmento: a soma não fecha com o total, e a tela diz.
   ⚠️ Os extras gravam SEMPRE uma linha `origem = '<x>:extras'` (ok, ou
   `ok = false` com a lista das partes que falharam) e NÃO desfazem o gasto.
   O aviso da tela mostra só a falha que AINDA vale: a última rodada de cada
   tipo (gasto / extras) por conta — falha seguida de rodada boa já passou.
   ⚠️ **"Please reduce the amount of data" é a PÁGINA pesada demais**, não
   cota (`20261116`): 200 anúncios com criativo expandido e 90 dias × região
   num pedido foram recusados. Hoje: 50 anúncios por página, `lerPaginas`
   divide o `limit` sozinho até 10, segmentos em janelas de 15 dias, e
   criativos + cada dimensão são partes INDEPENDENTES.
   ⚠️ Segmento com investimento < 1% do maior mostra o ROAS sem cor e com
   nota: R$ 0,25 e uma compra davam 227x no topo da leitura.
6. **Todos os canais do on-line** (`20261260`, 05/12/2026, pedido do dono do
   processo: o anúncio também vende por fora). Seção RECOLHÍVEL abaixo da loja
   própria (`TodosOsCanais` em `PainelMeta.tsx`, `?canais=1`, só lê ABERTA):
   faturamento, pedidos, MER geral, investimento por pedido e quanto a Meta
   assume sobre TODOS os canais, mais o detalhe por canal.
   `carbo_meta_ads_todos_canais(de, ate)` (jsonb, invoker) devolve POR CANAL
   com a régua da Vendas Online (status de venda, raiz do pedido, carrinho na
   PayT, dia de Brasília); a tela soma só os canais ativos da Vendas Online
   (`CANAIS` = os ativos de `PLATFORMS`). ⚠️ Mudou a régua lá (`isSale`/
   `chavePedido`) ou entrou canal novo, mude aqui. Testado: 3.000 linhas
   sintéticas, os seis canais iguais à regra da tela.

### E-commerce também no Marketing — CÓPIA, o Admin continua (20/10/2026)
Pedido do dono do processo: *"tudo do ecommerce vai para o marketing como
copia, mesma tela, mas não sai do admin"*. Vendas Online, Esteira do On-line
(com Mensagens ao cliente), Acompanhamento de Metas e Anúncios da Meta existem
nos DOIS, nas MESMAS rotas `/ecommerce/...` (os links moram dentro dos
arquivos), byte a byte. **Fonte da verdade = `apps/admin`**; editou lá, copie:

```
pages/        EcommerceVendas · EcommerceMetas · EsteiraOnline · MensagensCliente · EcommerceAtribuicao
components/   ConexaoWhatsApp · ContasDaMeta · meta/PainelMeta · meta/SegmentosMeta
hooks/        useDashEcommerce · useMetaEcommerce · useEsteiraOnline · useMensagensCliente · useMetaAds
lib/          lerTudo · skuUnidades
```

1. ⚠️ **NÃO copiados de propósito**: `ui/dialog.tsx` e `ui/date-picker-input.tsx`
   — os do `mkt` já existiam (o date-picker é superconjunto; o dialog difere só
   no estilo do X) e servem às telas sem mudança. `client.ts` é de cada app.
2. ⚠️ **A `meta-ads-sync` ganhou CORS PRÓPRIO** (`*.carbohub.com.br`). Ela usava o
   `_shared/cors.ts`, que é a lista FECHADA das funções do WhatsApp; abrir aquela
   lista para o Marketing abriria junto quem escreve pelo número da empresa.
3. As portas do banco valem igual nos dois: leitura é time interno
   (`carbo_mkt` é interface interna); ESCOLHER a conta da Meta continua exigindo
   a flag `carbo_admin`, como no Admin.

### Seletor de período do e-commerce — "este mês" ≠ "mês fechado"
`EcommercePeriod` tem os dois, e a diferença NÃO é detalhe:

```
month  dia 1 → HOJE            mês corrente, parcial ("como vai o mês")
mes    dia 1 → ÚLTIMO dia      mês fechado, ancorado em `custom.from`
```

Chamar os dois de "mês" faz a mesma palavra valer dois números — comparar agosto
fechado com setembro-até-agora e concluir que setembro caiu 60%. Por isso o
rótulo na tela é **"Este mês (até hoje)"**, não "Este mês".

⚠️ **`mes` reusa `custom.from` como âncora** em vez de ganhar campo próprio: os
quatro hooks já dependem de `custom?.from`/`custom?.to`, então o mês refaz a
consulta pelo caminho que já existia. E a âncora é montada com `T12:00:00`, não
`T00:00:00` — à meia-noite um fuso negativo joga a data para o dia anterior e o
mês âncora vira o ANTERIOR, o mesmo erro de fuso do `ordered_at::date`.

⚠️ **A tela viva é `apps/admin` — e a CÓPIA idêntica em `apps/mkt`** (desde
20/10/2026, ver "E-commerce também no Marketing"). A raiz
(`DashEcommerceVendas.tsx`) é congelada e nem expõe `custom`;
`apps/ops/src/pages/ecommerce/VendasOnline.tsx` é mock NÃO roteado. Editou no
admin, copie para o mkt.

⚠️ **O estado da tela mora na URL**: `?aba=&periodo=&de=&ate=`. Antes era
`useState` puro e o F5 devolvia "Últimos 7 dias" — com a ABA voltando do
`localStorage`, ou seja, a mesma aba com outro período, e o número "mudando"
sozinho para quem atualizava. Também não dava para mandar "olha agosto" a
alguém.

A **aba** mantém o `localStorage` como reserva, o **período não**, e a diferença
é proposital: aba é preferência ("eu trabalho no Comparativo"), período é
pergunta ("como foi agosto"). Período grudento traria agosto meses depois com
cara de dado atual. O `de` serve aos dois modos (intervalo livre e âncora do
mês); o `ate` só existe no intervalo livre, senão haveria dois lugares dizendo
qual é o fim do mês.

⚠️ **Intervalo pela metade não existe**: `normalizarCustom()` completa as duas
pontas na troca de modo, e é a MESMA função que lê a URL. Antes os campos
nasciam vazios, o `getRange` completava com "hoje" calado (o seletor dizia "Por
período…" e a tela respondia 30 dias), e digitar só a data inicial já disparava
uma consulta `de → hoje` com número errado no meio do caminho.

⚠️ O mês corrente é derivado de `getRange("today")`, que é hora LOCAL — nunca
de `new Date().toISOString()`, que é UTC: às 21h do dia 31 o mês âncora viraria
o seguinte.

### ⚠️ Duas datas para "quando foi a venda" — e a lista escondia pedido
O filtro de `/vendas` (mês e "por período") perdia vendas, e o defeito era a
tela e o banco olharem datas DIFERENTES:

```ts
.gte("created_at", qStart)                 // o BANCO recortava por CRIAÇÃO
...
const eff = row.sale_date ?? row.created_at.substring(0,10);
return eff >= rangeStart && eff <= rangeEnd;   // a TELA, por data da VENDA
```

Enquanto as duas coincidiam, ninguém via. Desde que `sale_date` passou a
seguir o **faturamento**, elas se separaram — e o pedido que nasceu fora da
janela do banco **nunca chegava** para ser recortado. Sumia do mês em que foi
faturado *e* do mês em que foi criado.

⚠️ **No modo "por período" não havia colchão nenhum**: `qStart`/`qEnd` eram as
datas digitadas, então todo pedido criado antes do início e faturado dentro do
intervalo desaparecia. No modo mês havia ±1 mês, que só adiava o problema.

Hoje o filtro é `data_efetiva` (`coalesce(sale_date, created_at::date)`, coluna
da `carbo_vendas_metrica`) — a MESMA data nos dois lados, e o recorte em
memória foi REMOVIDO. Refiltrar no front não protegia de nada: o que faltava
nunca chegava; só mantinha viva a segunda definição de "data da venda".

⚠️ Some junto um erro de fuso: comparava `"2026-09-01T00:00:00.000Z"` (UTC)
com dia de Brasília. `data_efetiva` é DATE — não há hora para deslocar.

⚠️ São **SETE** cópias de `useCarbozeVendas.ts` e elas NÃO são idênticas (só o
CRM tem `FILTRO_VENDA_DO_TIME`). A mesma alteração mínima nas sete, nunca
sobrescrever — como já está escrito na seção do `/vender`.

### ⚠️ REGRA PERMANENTE: o sistema é feito para ESCALAR (19/10/2026)
Dito pelo dono do processo, com 500+ vendas por semana: *"o app tem que
compreender que ele é feito para escalar … não podemos criar gargalos"*. Toda
leitura nova responde a UMA destas três, e nenhuma outra resposta vale:

```
precisa de TODAS as linhas     lerSemTeto / lerPorIdsSemTeto  (@carbo/shell · _shared/lerTudo.ts)
precisa de um TOTAL            agrega no BANCO (view/RPC devolvendo o número, `jsonb` se for RPC)
mostra MUITA coisa             pagina na TELA (.range + "mostrar mais"), nunca baixa tudo
```

1. ⚠️ **Proibido o corte calado**: `.select()` de lista sem `.range()`/helper
   em tabela que cresce, `.limit(N)` com N ≥ 1.000 (o PostgREST corta igual) e
   RPC `returns setof` para lista que cresce (o teto vale para RPC — devolva
   `jsonb`). Janela pequena e DECLARADA de tela pode,
   desde que nada some/conte o resultado como se fosse tudo.
2. ⚠️ **O alarme**: os oito `client.ts` usam `fetchQueAcusaTeto` — leitura que
   volta com 1.000 linhas sem ter pedido limite cai no console e em
   `carbo_teto_atingido` (`20261108`), com app e tela. É a lista de trabalho;
   linha nova ali é tela mostrando número cortado. App novo liga o alarme no
   `client.ts`.
3. ⚠️ **Ordem estável ao paginar** (última coluna única, `id`) e `.in()` em
   lotes — lote de ids não é lote de linhas.
4. ⚠️ **"Sem teto" não é "baixar tudo"**: cada página de uma VIEW cara recalcula
   a view inteira. Função de cron que varre view pagina uma JANELA (a
   repescagem do `rastreio-sync` olha 30 dias), nunca o histórico inteiro de
   5 em 5 minutos.
5. ⚠️ **Banco**: RLS com função de usuário sempre `(select …)`; FK nova com
   índice; log nasce com faxina (`cron-log-faxina-diaria`, 7 dias); gravação
   que não muda nada numa tabela do Realtime não é de graça. A `20261109` é a
   varredura que mede as quatro coisas — rode de tempos em tempos.
   ✅ 1ª rodada (`20261110`): ~280 regras do `public` com `auth.uid()`/
   `is_admin(auth.uid())` soltos embrulhadas (regex no texto vivo, backup em
   `carbo_backup_policies`, idempotente; `licenciados`/`produtos` ficaram para
   os repos deles), índice `notifications (user_id, created_at desc)` (77 mil
   linhas sem índice, lidas pelo sininho), e a faxina diária passou a limpar
   também `bling2_sync_log` e `bling_treatment_log` (30 dias).
   ⚠️ Regras de SELECT se somam com OR: embrulhar UMA (a `20261083`) não basta
   se a outra da mesma tabela continua solta — as duas rodam por linha.
   ⚠️ **O sininho ERA o exemplo de janela declarada, e não servia** (22/10/2026):
   o `.limit(50)` escondia a 51ª notificação e o contador de não lidas parava em
   50 — nos 13 sininhos (8 apps, o Controle, Portal, md, Academy, Licenciados).
   Hoje: contagem no BANCO (`count: exact, head: true`), lista em páginas de 50
   com "Carregar mais antigas", e "Não lidas" com consulta própria. Lista que a
   pessoa precisa alcançar inteira não é janela — é paginação.
6. ⚠️ **Polling é custo por ABA, vezes o time.** O sininho relia
   `notifications` a cada 15 s em toda aba dos oito apps, com o Realtime já
   trazendo a novidade na hora. Hoje é 120 s, como rede de segurança. Tela nova
   com Realtime: `refetchInterval` é a rede, não o caminho.

Varridos em 19/10/2026: ~650 leituras sem teto nos 8 apps e nas funções; as de
tabela que cresce foram convertidas (detalhe nos PRs #803 em diante). Ficaram
para decidir: o `/vendas`/Rastreio do Sales (`usePosVenda` do crm, `.limit(500)`
sobre todas as etapas), as buscas do `useNfeLinking` (500 e filtra no
navegador), o botão de ponte do `Bling.tsx` do Finanças (regrava status dos
1.000 mais recentes) e as RPCs `setof` que crescem (`carbo_demanda_counts`,
`carbo_pdv_pedidos`, `crm_comissao_detalhe`, `carbo_all_profiles`).

### Painel Comercial soma a VENDA, sem frete — e on-line cancelado na loja sai (30/11/2026)
Queixa do dono do processo: o on-line de nov/26 dava R$ 383 mil no Painel e
menos de R$ 350 mil nas telas do e-commerce. Medido
(`supabase/consultas/online_painel_x_vendas_online.sql`): R$ 38,4 mil eram o
FRETE que a nota cobra (o Painel somava o total da nota; o e-commerce soma o
produto); sem frete, R$ 344,3 mil × R$ 346,7 mil, e o resto é mês de compra ×
mês de faturamento. Nenhuma compra contada duas vezes.
1. **O Painel, o "Ver pedidos" (Dados Comerciais) e a Análise por canal somam
   `valorDaVenda` (`valor_venda` da view, nulo cai no `total`)**, exportado de
   `useDashComercial.ts` — regra num lugar só. O frete aparece "+ frete" sob o
   cartão. ⚠️ Metas, Placar e comissão continuam sobre o total da nota.
2. **Venda on-line cancelada, devolvida ou estornada (chargeback) na
   plataforma vira `cancelled`** (`20261211`,
   `carbo_online_cancelar_pela_plataforma`, cron `carbo-online-cancelado-30min`):
   sai do faturamento, do Placar e da comissão mesmo com a NF válida, e entra
   em `carbo_online_cancelado_na_loja` — a lista das notas a cancelar no Bling
   (BLOCO 6 da consulta). ⚠️ Só quando TODAS as linhas da compra estão na lista
   explícita; na PayT a compra é o CARRINHO (bump pago segura). ⚠️ Marco
   01/11/2026: mês fechado não muda. Só cancela, nunca reabre.

### ⚠️ Consulta SEM `.limit()` não devolve tudo — devolve 1.000 e não avisa
O Dashboard Comercial (`/comercial/dashboard`) mostrava **865 pedidos de 1.170**,
com **out/25 até jun/26 zerados**, e parecia que o histórico da empresa tinha
sumido. A consulta era:

```ts
.from("carbo_vendas_metrica")
.select(...)
.order("data_efetiva", { ascending: false });   // sem .limit(), sem .range()
```

O PostgREST aplica um teto de **1.000 linhas** e **não sinaliza**: não há erro,
não há campo "truncado", a resposta parece completa. Com `ascending: false`, o
que chega são as 1.000 **mais recentes** — o histórico cai fora em silêncio.

⚠️ **O defeito é invisível até a tabela passar do teto**, e é por isso que
ninguém sabe dizer "quando quebrou". Nasceu sem teto em 31/08/2026; enquanto
havia ~500 linhas vinha tudo e a tela estava certa **por coincidência**. Os 541
pedidos de ago/26 cruzaram as 1.000 e os meses antigos começaram a cair um a um,
do mais velho para o mais novo.

A correção é `lib/lerTudo.ts` (páginas via `.range()`), replicado em `admin` e
`ti`. Três coisas para não desfazer:

1. ⚠️ **Ordem ESTÁVEL é obrigatória ao paginar.** `data_efetiva` é DATE e tem
   dezenas de empates por dia; sem um desempate único (`.order("id")`) a mesma
   linha volta em duas páginas e outra não volta nenhuma. O erro sairia como
   número **ligeiramente** errado — pior que tela vazia, porque ninguém nota.
2. ⚠️ **`ascending: true` sem teto é a MESMA doença ao contrário**, e estava no
   `useComercialCanais` (admin e ti): traz as 1.000 mais ANTIGAS, então aquela
   tela perdia os meses recentes. Mesma causa, sintomas invertidos, nenhum erro.
   Quando duas telas do mesmo dado discordam, suspeite do teto.
3. **`lerTudo` não é filtro.** Ele lê tudo o que a consulta seleciona; conjunto
   grande se encolhe no `where`. O teto de sanidade (200 mil linhas) existe para
   filtro esquecido falhar alto em vez de travar a aba.

⚠️ **E-commerce caiu no MESMO teto** (15/10/2026): o Comparativo e a aba de
cada canal (`useDashEcommerce`) e duas consultas das Metas (`useMetaEcommerce`,
uma delas sem filtro de data nenhum) liam `ecommerce_orders` sem paginar. A
tabela tem uma linha por ITEM: "junho até hoje" passava de 1.000, sem ordem
definida, e a PayT (canal mais novo) aparecia com 2 vendas em 4 meses. Hoje as
quatro usam `lerTudo` com `ordered_at` + `id`.

⚠️ Continuam sem teto e são da mesma família — medir antes de mexer:
`useFaturamento` (financas), `useCeoCockpit`, `useDashEstrategico` (estes dois só
no `ti` desde 20/10/2026 — as telas do Admin que os usavam saíram). Não caíram
ainda porque filtram por status ou por data, mas o teto não sabe disso.

⚠️ **Autoria: o rodapé `Claude-Session:` distingue SESSÕES, o nome do autor não.**
Todo commit do Claude sai como `Claude <noreply@anthropic.com>`, então "foi outra
sessão?" não se responde por `%an`. Responde-se por
`git log --format="%(trailers:key=Claude-Session,valueonly)"`.

### ⚠️ Ordem ASCENDENTE com `.limit()` devolve o COMEÇO, não o fim
O Carbo Chat mostrava o grupo Suporte TI parado em 02/09, com a lista lateral
exibindo a mensagem das 09:30 do mesmo dia. A consulta era:

```ts
.order("created_at", { ascending: true }).limit(200)   // as 200 MAIS ANTIGAS
```

⚠️ **E o defeito é invisível até o canal passar do teto.** Abaixo de 200
mensagens vem tudo e parece certo; o grupo mais movimentado congela numa data e
**nunca mais mostra mensagem nova** — nem ao vivo, porque o Realtime invalida o
cache e o refetch traz as mesmas 200 velhas. Só um canal aparece quebrado, o que
faz procurar defeito naquele canal em vez de na consulta.

O certo é `ascending: false` + `.limit()` + `reverse()` na tela — que é o que o
ramo do `focusAt`, logo acima no mesmo arquivo, sempre fez. ⚠️ E um segundo
critério (`id`): com duas mensagens no mesmo instante, `order` de coluna única
não é estável e a janela pode cortar no meio do empate.

⚠️ A contradição entre DUAS consultas da mesma tela (a lista lateral trazia a
última, o corpo não) é o sinal — quando duas visões do mesmo dado discordam, a
errada é quase sempre a que tem teto.

### ⚠️ `Select` do shadcn tem DOIS `max-h`, e a menor manda
Em `components/ui/select.tsx` a altura aparece no `SelectContent` **e** no
`Viewport`. Estavam `max-h-60` (240px) e `max-h-48` (192px): com item de ~32px,
o teto real era **seis opções**, e ninguém sabia disso. Um menu de 6 itens media
200px e rolava por **8 pixels** — o Radix ligava as duas setas de scroll e o
menu parecia cortado sem ter o que mostrar.

⚠️ **E o texto acima dizia "hoje as duas são `min(22rem,60vh)`" — era verdade
em UM app de sete** (medido em 29/09/2026). A correção tinha sido feita só no
`admin`; o `crm`, `ops`, `ti`, `financas`, `mkt` e `atendimento` seguiram com
`max-h-60`/`max-h-48`, ou seja com o teto de 192px, **inclusive o `crm`, que é
o app do VENDEDOR**. O sintoma reapareceu no dropdown de produto do `/vender`:
ele cortava "Microdistribuidor" no meio, e ninguém ligou isso ao `select.tsx`.

Hoje os **sete** têm `min(28rem,70vh)` = 448px (medido com o menu aberto no
navegador, não estimado) e os sete `select.tsx` estão byte a byte iguais.

1. **Ao mexer numa altura, mexa na outra** — deixá-las diferentes recria o teto
   invisível.
2. ⚠️ **E mexa nos SETE.** `select.tsx` não estava em lista de arquivo
   replicado nenhuma, e foi assim que ele divergiu: divergir ali não dá erro —
   dá um menu cortado num app e inteiro no outro, e nada liga uma coisa à
   outra.
3. ⚠️ **Registro que afirma estado do código envelhece.** Esta seção descrevia
   uma correção como concluída enquanto ela valia para 1/7. Ao escrever "hoje
   é X" aqui, diga **em quantos apps** — e confira, não presuma.

### Varredura de responsividade dos oito apps (20/10/2026)
Pedido do dono do processo: todas as telas e modais, do celular de 360 ao
monitor de 1920. Medido no navegador (Supabase falso), app a app.
1. ⚠️ **Com a barra lateral aberta, 768 de tela são ~528 de conteúdo.** Os
   breakpoints `sm:`/`md:` olham a JANELA, não o `<main>`: foi a causa de quase
   todo estouro (rodapé do `/vender`, KPIs, barras de filtro, cabeçalhos). Tela
   que põe coisa lado a lado em `sm:`/`md:` estoura ali — use `lg:`.
2. ⚠️ **`ui/dialog.tsx` (os oito) trocou `max-w-[calc(100%-2rem)]` por
   `w-[calc(100%-2rem)]` + `grid-cols-[minmax(0,1fr)]`.** Antes, qualquer
   `max-w-md` passado pela tela APAGAVA (tailwind-merge) a margem do celular, e
   a coluna implícita do grid crescia até o maior `<select>`/URL/`truncate` —
   diálogo de 384 px com conteúdo de 891. ⚠️ Passar `w-full` no `DialogContent`
   volta a colar o diálogo na borda; não passe.
3. Arquivos replicados mexidos nas MESMAS cópias (md5 conferido): `Vender.tsx`
   (8), `dialog.tsx` (8), `AvatarCropDialog` (8), `carbo-page-header` (8,
   `md:`→`lg:`), `Profile` (8), `MinhaEquipe` (6), `BugButton` (8, popover com
   altura máxima), `BugReports` (8), `NotificationBell` (8), Esteira/Mensagens
   (admin·atendimento·mkt), `EcommerceMetas` (admin·mkt), `OSKanban`/`OSAgenda`
   (crm·ops). Os prints da Documentação do Pré-Vendas foram refeitos.
4. ⚠️ **O check-in do RTM deixava a tela em BRANCO** (achado na mesma
   varredura): a Agenda abre a visita com `geo: null` (não espera o GPS) e
   `Visita.tsx`/`rtmFila.ts` liam `geo_checkin.lat` direto. O `tsc` não pega —
   o `crm` tem `strictNullChecks: false`. Hoje é `?.` nos dois lugares.
5. **Sales no NOTEBOOK (24/11/2026)**: queixa do time, o dono do processo usa
   27" e não via. Medido em 1024/1280/1366/1440 com a barra aberta: nenhuma
   PÁGINA rolava de lado, mas TABELAS cortavam a última coluna (Vendas 1211 px
   em 990, Pontos de Venda 1446 em 942, OS em lista 1138 em 1076) e o rodapé do
   Vender em edição empurrava a página em 1024. A regra que ficou: **abaixo de
   `2xl` a tabela junta colunas, nunca esconde dado** — Cidade sob o cliente,
   "Criado por" sob o vendedor (só quando diverge), código+CNPJ sob o PDV,
   pedidos+última compra sob o valor, status do PDV vira etiqueta (só se não é
   Ativo), portes da OS sob a barra; botões de ação só com ícone (o cartão do
   celular continua forçando o texto). A partir de **1800 px** (`min-[1800px]:`)
   volta o layout de colunas separadas; os rótulos dos botões de Vendas só em 2100.
   ⚠️ **O corte NÃO é `2xl` (1536)**: a 1ª versão usou `2xl` e não resolveu —
   notebook de 1920 com a escala de 125% do Windows (o padrão) mede **1536 px**
   no navegador e caía no layout largo. Meça em 1536 também, não só 1280/1366.
   ⚠️ Ordenar pelas colunas escondidas só existe na tela larga.
   ⚠️ Texto dentro de `Button`/`CarboButton` (`gap-2`) vai num `<span>` só: dois
   pedaços soltos ganham o `gap` entre si ("Gerar   Orçamento").
   ⚠️ Quadros (Funis, Rastreio, OS) rolam de lado POR DESENHO (`QuadroRolavel`)
   — não é defeito. Medidor: script Playwright sobre o harness `docs-prints`
   (porta 8099), `scrollWidth > clientWidth` no documento e em cada contêiner.

### Responsividade app por app — tabela que vira CARTÕES e campo sem zoom (28/11/2026)
Pedido do dono do processo: todas as telas em qualquer tamanho, sem a tela
"lotada" no celular e sem o zoom ao tocar em campo — app por app, no molde do
que foi feito no Sales. Ordem: **Ops ✅** → Finanças → Admin → Atendimento →
Marketing → TI → Pré-Vendas. ✅ **Os oito concluídos em 29/11/2026.**
1. **Medidor**: o harness `docs-prints` de cada app, com Playwright, em
   360/390/768/1024/1280/1366/1536/1920 com a barra ABERTA — rolagem do
   `<main>`, do documento e de toda caixa que rola de lado (o `QuadroRolavel`
   leva `data-quadro-rolavel` e fica de fora: rola por desenho).
2. ⭐ **`CaixaTabela` / `useTabelaAdaptavel`** (`packages/shell`): a tabela que
   NÃO CABE na caixa vira um cartão por linha ("rótulo · valor", rótulo tirado
   do `thead`); cabe ⇒ continua tabela. Quem decide é a largura da CAIXA, medida
   (no modo tabela, no mesmo quadro — não pisca), nunca breakpoint de janela.
   App ligado = `ui/table.tsx` (e `carbo-table.tsx` no Ops) com `CaixaTabela` no
   lugar do `div overflow-auto`, e tabela crua trocando o `div overflow-x-auto`.
   ⚠️ O visual mora no bloco "Tabela que vira cartões" dos OITO `index.css`
   (já em todos). ⚠️ Coluna escondida pela tela (`hidden md:table-cell`) segue
   escondida; célula só de botões não leva rótulo; linha com `colSpan` vira
   cartão inteiro. ⚠️ Ordenar pelo cabeçalho só existe no modo tabela.
   ✅ `ui/table.tsx` está IGUAL nos oito (md5 conferido em 29/11). Os
   `carbo-table.tsx` usados (Ops, Finanças, Sales, Admin) também usam
   `CaixaTabela` — o do Admin mantém o seu ajuste de alinhamento do cabeçalho.
   Tabela crua (`<table>` fora do `ui/`) troca o `div overflow-x-auto` por
   `<CaixaTabela className="overflow-x-auto">`. ⚠️ FICAM DE FORA, de propósito:
   as visões Tabela e Timeline dos Quadros do Marketing (planilha editável e
   Gantt, largas por desenho).
3. **Campo sem zoom**: bloco "Campo sem zoom no celular" nos OITO `index.css`
   — no toque e abaixo de 768 px todo campo digitável vai a 16 px (o iPhone
   amplia abaixo disso; o `maximum-scale=1` não segura em todo navegador).
4. `/vender` (os oito): o aviso "Editando o orçamento…" era `flex` com o texto
   solto — cada pedaço virava uma coluna e no celular a frase saía espremida,
   e o "Sair" passava 4 px da borda. Hoje o texto vai num `<span>` só.
5. **Rolam de lado POR DESENHO** (não é defeito, o medidor acusa e se ignora):
   faixa de chips do celular (`-mx-4 flex overflow-x-auto`, canais do
   e-commerce, filtros das Demandas e dos Funis), carrossel de KPIs com
   `snap-mandatory` do Sales, a barra de etapas do card aberto (Funis,
   Demandas), o mapa de calor dia × hora do Painel do atendimento. Barra de
   ABAS e de etapas de tela NÃO rola: quebra linha (`h-auto flex-wrap` no
   `TabsList`) — rolar escondia a última aba atrás da borda.
6. ⚠️ Grade de colunas com `1fr` não encolhe abaixo do conteúdo (um `<Select>`
   com texto longo): use `minmax(0,1fr)`. Foi o `/vender` CarboVAPT a 1024.
   Popover ancorado num botão de coluna estreita (cartão do Marketing) vira
   `fixed` com `left-3 right-3` até `lg:`, não só no celular.

### Tooltip de gráfico no tema escuro — corrigido no `index.css`, não no gráfico
As variáveis de cor são TRIPLETOS HSL; `background: var(--background)` (em ~20
gráficos) é cor inválida, descartada calada — o tooltip ficava transparente. E
o Recharts pinta o item de `#000` e o cursor da barra de `#ccc`. No claro
passava; no escuro era preto sobre escuro. O bloco "Tooltip dos gráficos" no
fim dos OITO `apps/*/src/index.css` corrige para todos (idêntico nos oito).
⚠️ Gráfico novo: use `hsl(var(--popover))`, nunca `var(--x)` cru. App novo
copia o bloco.

### Tema claro/escuro é UM para o ecossistema (08/10/2026)
`hooks/useTheme.ts`, IDÊNTICO nos oito apps. A escolha vai num cookie
`carbo-theme` com `domain=.carbohub.com.br` (a fronteira do SSO); antes era só
`localStorage`, isolado por subdomínio, e cada app lembrava o seu tema. A aba
relê o cookie ao voltar ao foco. `localStorage` fica de reserva (localhost).
⚠️ App novo copia o arquivo; Hub e portais (outros repos) ainda não leem o cookie.

### App na tela inicial do celular — os OITO (12/11/2026)
Pedido do dono do processo: o time usa os apps pelo ícone da tela inicial
(Safari → "Adicionar à Tela de Início") e o celular dava zoom ao tocar em
campo. Nos oito, igual: `index.html` com `maximum-scale=1, viewport-fit=cover`,
barra de status `black` (com `black-translucent` o cabeçalho ficava por baixo
do relógio), a div raiz do Layout com `env(safe-area-inset-*)` e o bloco "App
na tela inicial" no fim do `index.css` (`touch-action: manipulation`, sem tap
highlight, sem overscroll do body). O Sales (piloto) também é retrato no
manifesto; os outros ficam `any` (quadro e tabela se usam deitado).
⚠️ O iPhone só lê isso AO CRIAR o ícone: quem já tinha o ícone precisa apagar e
adicionar de novo. ⚠️ App novo copia os três pedaços.

### App de iPhone na App Store — `mobile/` (18/11/2026)
Pedido do dono do processo: os apps na App Store (a conta da empresa já tem
outros), começando pelo Sales e depois o Hub inteiro. `mobile/<app>` é uma casca
Capacitor 7 (SPM) que abre o SITE (`server.url`), com projeto e lockfile
PRÓPRIOS — o `apps/crm` não foi tocado. Passo a passo e limites em
`mobile/README.md`; build no Mac do GitHub (`.github/workflows/ios-app.yml`:
compila em todo PR de `mobile/`, envia ao TestFlight só à mão).
1. ⚠️ **Site no ar = app atualizado.** Build novo só muda a parte nativa.
2. ⚠️ **Sem push com o app fechado** (WKWebView não tem Web Push): é a fase 2
   (APNs no `carbo-push`). E `target=_blank` sai para o Safari, sem login.
3. ⚠️ **Download é NATIVO** (`CarboViewController.swift`): o Capacitor mandava o
   `blob:` do PDF/CSV para o Safari, que não abre — no app, nada acontecia.
4. ⚠️ **Permissão do iPhone sem texto no `Info.plist` FECHA o app** no instante
   em que o site pede (câmera/fotos do RTM, localização do check-in, microfone
   da chamada). Recurso novo do navegador no site ⇒ confira o `Info.plist`.

### Dicas (tooltip) nos botões — `aria-label` e o `Dicas` do shell (06/12/2026)
Revisão de UX: ~230 botões só de ícone nos oito apps não diziam o que faziam, e
o `Tooltip` do shadcn era usado em 3 telas. `packages/shell/src/Dicas.tsx` é
montado UMA vez no `main.tsx` de cada app e mostra a dica de quem está sob o
ponteiro (ou recebeu foco pelo teclado): `data-dica`, `title` (que ele tira do
elemento, senão a dica nativa sairia por cima) ou `aria-label` em botão/link SEM
texto visível.
1. ⚠️ **Botão só de ícone nasce com `aria-label`** — 1 a 3 palavras do que ele
   FAZ ("Editar", "Mais ações"). É a dica E o nome para leitor de tela. Nada de
   frase: tooltip longo é texto explicativo.
2. Não embrulhe botão em `<Tooltip>` por causa disso; o `Dicas` já cobre.
3. Localizador de print (`docs-prints`) que use `title=` deve aceitar também
   `data-dica=` (depois de um hover o `title` vira `data-dica`).
4. Para achar botão sem nome: dentro de `apps/`, `node ../scripts/achar-botoes-sem-nome.mjs [app…]` (tem falsos positivos: texto vindo de variável).

### Erro de leitura APARECE — `ErroDeLeitura` do shell (06/12/2026)
Revisão de UX: em quase todo app a consulta que falhava virava "Nada na fila",
"R$ 0", "Todos já têm NF", KPIs zerados ou esqueleto eterno — lido como "tudo em
dia". `packages/shell/src/ErroDeLeitura.tsx` (mensagem do banco + "Tentar de
novo"; `compacto` para cartão) é o padrão das oito telas.
1. ⚠️ `error` é testado ANTES do vazio e ANTES de `isLoading || !data`.
2. ⚠️ Hook não engole erro (`catch { return [] }`): lança, e a tela decide.
   Exceção: reserva DOCUMENTADA (PGRST202 → consulta antiga; leitura auxiliar
   que, falhando, não pode esvaziar a lista).
3. KPI de consulta própria com erro = "—" ou o compacto, nunca 0.

### Formatos pt-BR: dinheiro, número e data (06/12/2026)
Revisão de UX: "15.6" e "0.62" em campo de valor, "R$9k"/"1.2M", eixo "0k 1k
1k", "13.64%", "6905", "Out De 2026" e data nativa "mm/dd/yyyy" — cada tela com
o seu formato.
1. **Campo de valor/percentual/decimal = `DecimalInput`** (`components/ui`, os
   oito), nunca `type="number"` (ponto, sem vírgula). **Data = `DatePickerInput`**,
   nunca `type="date"` nativo (o formato muda com o navegador).
2. **Texto que a pessoa lê = `@carbo/shell` `formato.ts`**: `brl`, `brlCompacto`
   ("R$ 9,4 mil"), `numeroCompacto` (eixo de gráfico), `numero` (milhar),
   `pct` (recebe 13.64), `dataBr` (sem fuso), `mesCurto` ("jan/2026").
   Nunca `toFixed`/`String(n)` na tela.
3. ⚠️ **Nada de `capitalize` do CSS em texto de várias palavras** — ele faz
   "Out De 2026". Use `inicialMaiuscula`.

### Comportamento de app "natural" — mora no `packages/shell` (08/10/2026)
Pedido do dono do processo: polimento básico nos oito apps. Tudo o que vale
para todos mora num lugar só:

```
usePaginaAtual       título da guia por tela + rolagem do <main> ao topo   (cada Layout)
PaginaNaoEncontrada  rota inexistente diz que não existe                    (catch-all de cada App.tsx)
useParamUrl          filtro/aba/busca na URL: F5, link e Voltar             (as telas)
FecharComVoltar      o Voltar fecha diálogo/gaveta/confirmação              (ui/dialog, sheet, alert-dialog)
confirmar/pedirTexto no lugar de window.confirm/prompt                     (as telas)
brand.href           o logo da barra lateral é LINK (nova guia)             (Sidebar/MobileDrawer)
```

1. ⚠️ **Navegação é `<Link>`/`<a href>`, nunca `onClick={() => navigate(...)}`**
   — só link de verdade abre em nova guia (botão do meio, Ctrl+clique). A
   exceção é navegação com `state` do roteador, que se perde numa guia nova.
2. ⚠️ **`useParamUrl` parte de `window.location.search`, não do `prev`** do
   `setSearchParams`: no RR 6.30 o `prev` é o do último render e dois filtros
   trocados no mesmo clique apagavam um ao outro. Duas trocas no mesmo clique
   viram UMA entrada no histórico. Busca digitada usa `{ replace: true }`.
   ⚠️ **Vale para QUALQUER setter de URL, não só o `useParamUrl`** (16/10/2026):
   o `useUrlPage` do Finanças (`components/faturamento/Pager.tsx`) usava o
   `prev`, e o `resetPages()` chamado junto com a busca regravava a URL antiga
   — a busca do `/faturamento` apagava a própria letra e a lista ficava no mês.
   Setter de URL novo parte de `window.location.search`, sempre.
3. ⚠️ **O título vem do MENU** (`sections` do Layout, prefixo mais longo). Tela
   nova que entra no menu ganha título sozinha; fora do menu, o nome do app.
4. ⚠️ **`FecharComVoltar` empurra uma entrada no histórico ao abrir** e a tira
   ao fechar — só se ela ainda for a do topo (senão desfaria a navegação de um
   link clicado dentro do diálogo). O Voltar vira um Escape, então diálogo que
   recusa Escape continua recusando. Testado no navegador: aninhado fecha só o
   de cima.
5. ⚠️ **`confirmar` usa o Radix do APP** (`@radix-ui/react-alert-dialog` está no
   `dedupe` dos oito `vite.config.ts`). Com uma `div` própria, aberto por cima
   de outro diálogo, o de baixo tomava o foco e fechava no clique.
6. ⚠️ **`packages/shell` entrou no `content` do Tailwind dos oito apps.** Antes
   as classes do shell só existiam por coincidência com as do app.

### E-commerce: a tabela tem uma linha por ITEM, não por pedido
`ecommerce_orders` grava `order_id = '<pedido>-<item>'` — de propósito, porque
(platform, order_id) é a chave do upsert e assim webhook e sync podem rodar em
qualquer ordem sem duplicar. Consequência: **`count(*)` conta itens**. Um pedido
com dois produtos virava duas vendas — a loja dizia 4 no dia e o painel, 8.

Para contar pedido use `public.ecommerce_pedido_raiz(platform, order_id)` no
banco ou `pedidoRaiz()` em `useDashEcommerce.ts` (as duas são a mesma regra;
mudou uma, mude a outra). ⚠️ Não corte no último hífen: o número da Amazon já
tem hífens (`123-4567890-1234567`) e pedido de item único vai sem sufixo —
cortar cegamente funde dois pedidos Amazon diferentes.

Receita, quantidade e unidades continuam somando linha a linha. Isso sempre
esteve certo; o errado era só a contagem.

**E o dia é o de Brasília.** `ordered_at::date` e `ordered_at.slice(0, 10)` dão
o dia em UTC: pedido das 21h entra no dia seguinte, e "hoje" traz três horas de
ontem. A view usa `AT TIME ZONE 'America/Sao_Paulo'` e o front converte com
`new Date(...)` antes de comparar. O `useMetaEcommerce.ts` usa `diaLocal()` /
`mesLocal()` pelo mesmo motivo — lá o erro jogava o faturamento do dia 31 para
o mês seguinte, fechando a meta errada nas duas pontas.

### Bling 2 — espelho, MENOS os pedidos faturados
A segunda conta Bling (`bling2-sync`, tabelas `bling2_*`) é espelho: a função
não escreve fora de `bling2_*`, não emite pedido, não alimenta faturamento.
Isso continua valendo — **com uma exceção**, decidida pelo dono do processo
quando a operação online passou a rodar na conta 2: pedido ATENDIDO
(`situacao_id = 9`) atravessa para `carboze_orders` pela função
`bling2_bridge_pedidos_faturados()` (cron a cada 2 min — ver "Cadência" abaixo).

- Namespace `BLING2-*` — os dois Blings numeram do zero; sem isso, colidem.
- Canal vem de `bling2_lojas`: loja ≠ 0 e não ignorada → `segmento = 'online'`.
  Loja 0 é venda direta. ⚠️ `'online'` teve de entrar no CHECK de `segmento`,
  que só aceitava consumo/revenda — valor novo ali é INSERT falhando calado.
- **A NF manda, e o vínculo é exato.** Cancelar a NF no Bling NÃO cancela o
  pedido — ele segue "Atendido". Um cliente tinha 12 pedidos importados com 11
  notas canceladas. O vínculo está em `raw_detalhe->notaFiscal->id` (coluna
  gerada `bling2_orders.nf_bling_id`); a ponte exige situação na lista branca
  (`bling2_nf_e_valida`). ⚠️ Nota cancelada SOME da listagem `/nfe`, então o
  espelho congela em "Emitida DANFE" — é a entidade `nfe_recheck` que
  reconfere pelo id, e só `/nfe/{id}` funciona para nota cancelada.
- A ponte é SQL, não código de edge function, porque ela é banco→banco (a do
  Bling 1 também é). Entra rodando a migração, sem depender de deploy.
- Cancelamento anda numa direção só: situação 12 cancela aqui; nada tira um
  pedido de `cancelled`. Mesma lição do `bling-sync`, onde venda cancelada
  ressuscitava a cada rodada.

### Esteira do On-line — admin manda, Atendimento e Marketing espelham
**Cinco** arquivos byte a byte idênticos, em **três** apps (o `mkt` entrou em
20/10/2026, nas MESMAS rotas `/ecommerce/...` do admin). ⚠️ **O Ops SAIU no
mesmo dia** (decisão do dono do processo): os endereços dele levam à do Admin.
O que segue sobre o Ops abaixo é histórico. Fonte da
verdade = `apps/admin`. No Ops as páginas moram em `pages/logistica/` e a rota
da esteira é `/logistica/esteira`; no Atendimento (28/08/2026) as páginas ficam
em `pages/` e as rotas repetem as do admin.

```
pages/EsteiraOnline.tsx          hooks/useEsteiraOnline.ts
pages/MensagensCliente.tsx       hooks/useMensagensCliente.ts
components/ConexaoWhatsApp.tsx
```

⚠️ **A ROTA faz parte do espelho, porque os links moram DENTRO do arquivo.**
O `EsteiraOnline` linka para `/ecommerce/mensagens` e o `Conversas` linka para
`/ecommerce/esteira` — caminhos escritos no código. Montar a mesma tela noutro
caminho não dá erro: o link cai no catch-all e a **home** aparece no lugar do
pedido. Foi o que aconteceu no Ops, onde a esteira virou `/logistica/esteira` e
o chip "ver pedido" das Conversas **nunca funcionou**. O próprio Ops já
contornava isso em `/ecommerce/mensagens`, que ele manteve igual ao admin.
Por isso o Atendimento monta as duas em `/ecommerce/...` — nome estranho para o
app, e ainda assim melhor que link morto.

⚠️ **O Ops tem um APELIDO `/ecommerce/esteira` → `/logistica/esteira`** (31/08),
e ele preserva a query. O `MensagensCliente` é idêntico nos três e cai no padrão
do admin quando não recebe `?voltar=` — link direto, favorito, aba restaurada.
Sem o apelido, esse botão levava para a **home** do Ops. O redirecionamento
copia o `search` de propósito: `<Navigate>` descarta a query, e é o `?card=` que
abre o pedido.

⚠️ **O parâmetro que abre o card chama-se `pedido`** desde 29/10/2026 (era
`card`, que a Esteira CONTINUA lendo — link antigo abre). Um nome que a tela não
lê abre o card fechado e não dá erro — foi assim que o chip de Movimentações
(`Suprimentos.tsx` do Ops) nasceu quebrado uma vez. O nome é o mesmo que o
botão "Copiar link" da Esteira gera; mudou um, confira o outro. A régua
escolhida é `?quadro=` (antes `?pipeline=`, também lido).

⚠️ **Conversas do WhatsApp mudou de casa** (28/08/2026): saiu do `admin` e do
`ops`, existe SÓ em `apps/atendimento` (`/conversas`). Não é mais arquivo
replicado — se voltar a ser, volta a precisar de lista.

⚠️ Os três últimos entraram sem serem registrados aqui, e ficaram meses fora de
qualquer lista — que é **exatamente** como o `useVendas` divergiu: um arquivo
que ninguém sabe que precisa ser copiado só é copiado por acaso. Se você editar
qualquer um dos cinco, copie para o outro app na mesma tarefa.

A tela não calcula etapa: quem calcula é a view `public.bling2_esteira`. Regra
nova entra lá, e as duas telas mudam juntas.

**A BUSCA olha TODOS os pedidos, sem o período** (`20261268`, 09/12/2026, queixa
do dono do processo: cliente já vendido e tratado "não aparecia" sem trocar para
12 meses, e e-mail/código da PayT não achavam nada). Com 3+ caracteres quem
procura é o BANCO, `carbo_esteira_busca(busca, limite)` (jsonb, até 300, mais
recentes primeiro, só on-line): cartão (nome sem acento, doc, telefone pela
chave, pedido da loja/Bling, CZ, pedido do sistema, rastreio, NF, cidade) +
`ecommerce_orders` (e-mail, nome, telefone, nº/carrinho, transação da PayT),
ligado ao cartão pela régua da esteira. Na tela (`useEsteiraBusca`): o período
fica apagado, os tratados aparecem, o bloco "travados de antes" some e o filtro
de texto local NÃO roda de novo (esconderia quem casou por e-mail). ⚠️ Sem a
função (PGRST202) volta à busca na janela, como antes.

### A Esteira enxerga DUAS contas Bling desde 21/09/2026
`bling2_esteira` virou UNIÃO: o ramo do Bling 2 (filial) mais o que é **on-line
no Bling 1** (matriz). Existe porque o **ML Full fatura na matriz** — confirmado
por IDENTIDADE, não semelhança: 12 dos 14 `platform_order_number` batem exato
com `numero_loja` da loja `206270703`.

Sintoma antes: **14 cards presos na coluna "Pago"**, todos do Full, o mais antigo
de 14/09, e ZERO dele em qualquer outra etapa — enquanto os outros canais não
apareciam em "Pago". Crescia ~13 por semana.
✅ Depois: 10 confirmado · 7 em_transito · 4 entregue, **andando sozinhos**.

⚠️ **Quatro coisas que NÃO se copiam de um ramo para o outro**, e cada uma foi
medida antes de escrever:

1. **`situacao_id in (9,12)` esconderia TODOS.** No Bling 1 o Full está em
   **15** ("Em andamento", ver `mapBlingStatus`). Id de situação é cadastro de
   CADA conta — a mesma suposição que já custou caro com `bling_id` de produto.
   O ramo da conta 1 **não filtra por situação**.
2. ⚠️ **`carbo_pedido_codigo` e `melhorenvio_envio_vigente` casam por
   `bling_id`, e as duas contas numeram do zero.** O join traria rastreio do
   pedido de OUTRA empresa para dentro do card. No ramo 1 esses campos são
   **nulos** — e nulo é honesto.
3. ⚠️ **`bling_id` é chave de `carbo_msg_envios`** (`bling_id:etapa`), do card e
   do `?card=`. Colisão hoje é ZERO (medido), mas vai acontecer. Por isso o
   Bling 1 entra **NEGATIVO**: `abs()` recupera o original, e consulta que o
   leve à tabela errada não acha nada em vez de achar o pedido alheio.
4. **Lista branca de NF por conta**: `carbo_nf_valida` no ramo 1,
   `bling2_nf_e_valida` no ramo 2.

**`bling_orders` não tem `raw_detalhe`** (o `bling-sync` guarda só a listagem),
então endereço, transportadora, volumes e peso vêm nulos no ramo 1. **O card
anda mesmo assim**: quem o move é o CTE `plataforma` — o status do
`ecommerce_orders`. Foi essa a aposta do desenho, e ela se confirmou.

⚠️ **O corte é `join` (não `left`) em `bling_lojas` com `e_online is true`.**
Balcão (loja 0) e venda da equipe (`206071309`, `206071288`) estão `false` e
ficam fora; loja NOVA sem classificação também — o lado seguro.

✅ **O Full conta no faturamento pelo status da PLATAFORMA** (`20261091`,
16/10/2026). O ML emite a NF do Full dentro do ML; no Bling 1 o pedido fica em
"Em andamento" e caía em `aguardando_nf` (medido: 223 pedidos, R$ 29.398 fora
do Dashboard Comercial de 01/06 a 16/10). Decisão do dono do processo: contar
sem a nota, desde que cancelado na plataforma cancele no sistema.
`bling_lojas.plataforma_fatura` (CADASTRO) marca a loja; a
`carbo_status_pela_plataforma()` (cron `carbo-status-pela-plataforma-10min`)
dá ao pedido o status do `ecommerce_orders` — cancelado lá ⇒ `cancelled`
aqui; entregue/enviado/pago ⇒ delivered/shipped/invoiced, que a
`carbo_vendas_metrica` JÁ conta sem NF. A view não foi tocada.
⚠️ Só AVANÇA e nunca reabre cancelado. ⚠️ NUNCA volta a `confirmed`: essa
transição dispara `generate_op_from_rv` (OP) e `update_pdv_stock_on_order_confirm`
— por isso o `bling-sync` deixou de regravar status/etapa dessas lojas
(`faturaNaPlataforma`). Loja nova que fature fora do Bling: preencher a coluna.

⚠️ A coluna **"Pago"** NÃO esvazia com isso: ela vem de
`ecommerce_aguardando_bling`, outra view. Os pedidos passam a aparecer nos DOIS
lugares até alguém decidir tirá-los de lá.

### ⚠️ REGRA PERMANENTE: a Esteira do On-line mostra SÓ venda on-line
Dito pelo dono do processo mais de uma vez, e ficou meses sem estar escrito
aqui — por isso voltou. **Venda de balcão / venda direta (loja 0 no Bling) NÃO
aparece na esteira.** Não é preferência de tela: a esteira é o painel do
comércio eletrônico, e pedido que não veio de canal on-line ali é ruído que
compete com o que precisa de ação.

A PayT **é** on-line e fica, apesar de chegar com `loja_id = 0` — é a pendência
nº 1 dela, e o que a distingue de uma venda de balcão é o `numero_loja`
(`PAYT_<seller_id>_<transação>`).

⚠️ **E a regra alcança o WhatsApp junto** (`20260978`). Eu tinha separado as
duas — "sumir da tela" e "parar de avisar o cliente" — e escolhido só a
primeira, por conta própria. O dono do processo decidiu as duas: *"não é para ir
para esteira essas vendas diretas, logo, não devem receber whatsapp"*. Como
`carbo_msg_fila` lê a `bling2_esteira`, o filtro mora no **`WHERE` da view** e
as duas coisas andam juntas — que é o oposto do que a `20260976` fez.

⚠️ Isso NÃO revoga a lição da `20260976`: tirar linha do `WHERE` de uma view que
alimenta fila de mensagens **para o envio**, e ali seria acidente. Aqui é o
objetivo. A regra que sobrevive é *saber* que o `WHERE` decide as duas coisas —
não "nunca filtrar ali".

⚠️ **O corte de "só on-line" mora no `WHERE` da view** (`20260976` + `20260978`).
Venda de balcão (loja 0 no Bling) aparecia na Esteira do On-line como "Venda
direta (sem canal)", e a PayT ia junto — ela também chega com `loja_id = 0`
(pendência #1 da PayT), então herdava o nome da loja 0. A view ganhou `canal`
dizendo **PayT** quando `numero_loja like 'PAYT_%'`, e a coluna `e_online`.

A `20260976` filtrou só na TELA, para não mexer na `carbo_msg_fila`; a `20260978`
levou a MESMA expressão para o `WHERE`, por decisão do dono do processo — some
da esteira e da fila juntas. A coluna `e_online` ficou (hoje sempre `true`)
porque o hook dos três apps filtra por ela e `create or replace` não remove
coluna.

⚠️ O `e_online !== false` do hook não é estilo: numa ordem em que o front suba
antes da migração, a coluna não existe e o campo vem `undefined` — ausência tem
de MOSTRAR, nunca esvaziar a tela.

⚠️ **`justify-center` num quadro que rola CORTA a primeira coluna** (medido em
03/09, com a sidebar aberta em 1366/1440). Quando as colunas estouram a largura,
centralizar empurra a primeira para fora da borda esquerda e não há como rolar
de volta — foi isso que fatiava o card "Pago" e parecia "tela quebrada". O
quadro usa `grow basis-0` (preenche quando cabe) + `justify-start` (rola da
primeira quando estoura), NUNCA `justify-center`. No celular a coluna vai a
`~86vw` com `snap-mandatory` (uma coluna cheia por arraste); acima de `sm` volta
aos 240–400px. Os três pipelines (entrega, recompra, carrinho) compartilham
essas classes — mude os três, e a tela é espelhada nos três apps.

**Três pipelines no mesmo seletor**, e cada uma tem a SUA view de coluna:

```
Da venda à entrega        bling2_esteira            anda em minutos
Régua de recompra         carbo_recompra_pipeline   anda em dias
Recuperação de carrinho   carbo_carrinho_pipeline   anda em horas
```

A terceira só existe na **loja própria**: ML e Amazon fazem a própria
recuperação e não expõem o contato de quem abandonou. `nuvemshop_carrinhos` é
espelho de `/checkouts`, escrito só pela função `nuvemshop-carrinhos`.

⚠️ Três travas, e nenhuma é decoração — desfazer qualquer uma manda WhatsApp
para quem não pediu:
1. **Marco zero por DATA** (`carbo_carrinho_config.inicio_em`), não por marcação
   linha a linha: a tabela nasce vazia e a enxurrada viria na primeira rodada do
   sync, depois da migração.
2. **O relógio de cada passo começa no passo ANTERIOR** (1ª conta do abandono,
   2ª da 1ª, 3ª da 2ª). Contando todas do abandono, um carrinho que aparecesse
   já velho teria as três janelas vencidas juntas e a pessoa receberia três
   mensagens seguidas.
3. **`recuperado` é a primeira condição do CASE**, e o cruzamento é frouxo de
   propósito (qualquer pedido do mesmo e-mail depois do abandono). Falso
   positivo custa uma recuperação perdida; falso negativo manda "esqueceu algo?"
   para quem já pagou.

⚠️ `sem_telefone` é **coluna própria**, não um carrinho aberto qualquer: ele
nunca avança sozinho, e escondê-lo faria a conta de recuperação parecer melhor
do que é. É também a medida do que a loja perde por não pedir o telefone antes
do fim do checkout.

**A `carbo_msg_fila` tem QUATRO origens**: etapa da esteira, `saiu_entrega` (do
rastreio), régua de recompra, e os três passos do carrinho. Ela ganhou
`prioridade` — serviço (0) antes de comercial (1) — porque o `kanban-n8n` pega
20 por rodada, e uma manhã de carrinhos abandonados empurraria o "saiu para
entrega" para meia hora depois.

⚠️ Os envios do carrinho vão para `carbo_msg_envios` com `bling_id` = id do
**checkout**. Não colide: a chave é (bling_id, etapa) e as etapas `carrinho_*`
são exclusivas desta pipeline. É o oposto do erro do `bling_nf_id`, onde duas
coisas disputavam a MESMA coluna com o MESMO significado.

⚠️ **"Sai de Pago" e "entra na esteira" são a MESMA condição** (`20260991`).
`ecommerce_aguardando_bling` é o COMPLEMENTO da `bling2_esteira`, e complemento
só funciona com a mesma régua. Divergir erra dos dois lados:

```
condicao de Pago mais FROUXA   -> pedido nas DUAS colunas
condicao de Pago mais APERTADA -> pedido em NENHUMA, e some do painel
```

Aconteceu em 21/09/2026, minutos depois da `20260990`: os mesmos pedidos do ML
Full em "Pago" (14) e em "Confirmado" (5), com o contador do topo somando os
dois. Por isso o `not exists` da conta 1 é **cópia literal** do `join` do ramo 1
da esteira — e, pelo mesmo motivo, **não** herda o `situacao_id in (9,12)` do
teste do Bling 2, que é justamente o filtro que esconderia o Full (situação 15).

⚠️ **Coluna "Pago" VAZIA é resposta, não defeito.** Depois da `20260991` ela
ficou em zero — porque os 14 cards eram todos do Full e os outros canais já
casavam no Bling 2. Vazio ali significa "todo pedido pago chegou ao Bling";
encher de novo é que é sinal.

⚠️ A **primeira** coluna ("Pago") é a exceção: ela NÃO vem da `bling2_esteira`,
e sim de `ecommerce_aguardando_bling`, que lê a plataforma direto. Existe porque
a esteira só enxerga pedido `situacao_id in (9,12)` — Atendido — e pedido novo
nasce "Em aberto" no Bling; nenhuma frequência de sync resolveria isso, porque
não é latência, é estado de negócio. A view é separada de propósito: a
`bling2_esteira` alimenta `carbo_msg_fila`, e jogar esses pedidos lá dentro
seria apertar o gatilho de um envio em massa de WhatsApp.

⚠️ **O menu do Ops tem DOIS lugares** e esquecer um deixa a tela invisível sem
erro nenhum: o registro em `src/lib/opsNav.ts` **e** a lista de caminhos do
grupo em `src/components/Layout.tsx`. Já aconteceu antes.

### Alerta no sininho é MULTIPLICADO por 30 — conte antes de ligar
`notify_time_interno` faz fan-out para todo o time interno. Uma notificação por
pedido parecia razoável até a primeira rodada: **70 pedidos × 30 pessoas =
2.100 linhas** em `notifications`, e 70 itens não lidos no sininho de cada um.

Isso não é alerta — é o que ensina o time a fechar o sininho sem ler, e aí
nenhum aviso funciona, nem o novo nem o de venda online, que mora no mesmo sino.

A regra que ficou (`20260952`): **um RESUMO por dia** (quantos, quanto, o mais
antigo), e notificação individual **só quando ela nomeia uma ação** — etiqueta
morta pede "comprar outra"; "parado há 4 dias" só descreve um estado e pertence
ao resumo. **Sem nada parado, não manda nada**: aviso diário de rotina treina a
pessoa a ignorar.

⚠️ **Limiar se MEDE, não se supõe.** Escolhi 3 dias para "etiqueta comprada e
não postada" por raciocínio; a distribuição real tinha ~40 pedidos com 3-4 dias
— etiqueta gerada na sexta é postada na segunda. Com 7 sobraram 6, e os 6 eram
reais. Limiar que dispara no fluxo normal é ruído com custo extra.

Os limiares moram em `carbo_esteira_limite` (tabela) e o relógio é **por
etapa**: `nf_emitida` conta da emissão da NF, `etiqueta` de quando foi gerada,
`em_transito` da postagem. Contar da data do pedido mistura demora de
faturamento com demora de expedição.

### Tarja de status — SÃO DUAS, e a separação é a decisão inteira
Pedido do dono do processo em 28/09/2026, depois de uma queda em que os apps
ficaram girando sem explicação: *"ja sobe a tarja vermelha em cima em todos os
apps falando que há instabilidade … evitava das pessoas virem perguntar, abrir
ticket"*.

```
Supabase fora                     -> tarja AUTOMATICA  mede sozinha, nao le nada
Bling fora, manutencao, lentidao  -> tarja DECLARADA   carbo_status_aviso
```

```
packages/shell/src/StatusTarja.tsx          a tarja — arquivo ÚNICO, nos sete
apps/*/src/components/Layout.tsx            montada logo ABAIXO do <TopBar/>
apps/ti/src/pages/StatusAvisos.tsx          /status — onde o TI declara
supabase/functions/status-sonda             recebe a sonda externa
.github/workflows/status-sonda.yml          a sonda, a cada 5 min
carbohub-landing  src/pages/Status.tsx      carbohub.com.br/status (OUTRO repo)
supabase/migrations/20261011000000_status_aviso.sql
supabase/migrations/20261012000000_status_sonda.sql
supabase/migrations/20261013000000_status_aviso_normalizado.sql
```

1. ⚠️ **O aviso declarado NÃO cobre a queda do Supabase**, e isso é
   construção, não esquecimento: ele mora no Supabase, que é o que caiu. Quem
   cobre aquele caso é a detecção automática, que não pergunta nada a ninguém.
   Aviso que depende do que ele anuncia é aviso que falha calado — a mesma
   lição do `BloqueioAoVivo`, onde o sinal do Realtime não substitui a trava.
2. ⚠️ **"A minha internet caiu" e "o sistema caiu" têm a MESMA cara.** Quando a
   sonda do Supabase falha, uma SEGUNDA sonda bate no endereço do próprio app
   (outro provedor). As duas falhando = é a rede de quem olha, e a tarja diz
   isso em cinza. Acusar o sistema nesse caso manda gente abrir ticket contra
   um sistema que está de pé.
3. **Duas falhas seguidas para acender, UMA resposta para apagar.** Um pico de
   rede não pode pintar sete apps de vermelho: tarja vermelha sem motivo ensina
   o time a ignorá-la, que é a doença do sininho com 70 itens não lidos.
4. ⚠️ **Ela fica ABAIXO do cabeçalho, em FLUXO — nunca `fixed`.** A primeira
   versão era sobreposta no topo e cobria a `TopBar` dos sete apps; o dono do
   processo apontou no mesmo dia. Como o Layout de todos eles é `h-screen flex
   flex-col`, basta montá-la logo após o `<TopBar/>`: ela ocupa a própria
   altura e o corpo encolhe sozinho. Empurrar por fora (`padding-top` no
   `body`) NÃO resolve — o cabeçalho é `sticky top-0` e voltaria a passar por
   baixo dela no primeiro scroll.
5. ⚠️ **NÃO dá para fechar**, por decisão do dono do processo. Aviso de
   indisponibilidade que a pessoa esconde volta a produzir exatamente o que
   ele existe para evitar: a pergunta no chat e o ticket. Quem tira a tarja é
   o TI, encerrando — ou o próprio sistema, voltando a responder.
   ⚠️ **E encerrar não apaga na hora: vira VERDE** por `normalizado_minutos`
   (`20261013`). "Sumiu a tarja" e "nunca houve tarja" são indistinguíveis
   para quem chega depois, e quem passou a manhã travado precisa LER que
   normalizou. O prazo é do TI, nunca constante no código — incidente de 5 min
   e de meio dia não pedem a mesma permanência.
   ⚠️ A policy de leitura teve de deixar de ser `using (ativo)`, senão a linha
   sai da vista no instante do clique e o verde nunca aparece. E a janela é
   conferida DE NOVO na tela (`noVerde`): o TI enxerga o histórico inteiro por
   uma segunda policy de SELECT, e sem essa conta ele veria o verde de um
   incidente de semanas atrás.
6. ⚠️ **É UM arquivo, não sete.** Mora em `packages/shell` e cada **Layout**
   passa só a própria chave (`app="ti"`). A chave vem escrita ali e NÃO de
   `appKeyAtual()`, que devolve `null` fora de produção — em dev a tarja
   ficaria muda.
   ⚠️ O prop de cliente é ESTRUTURAL (`SupabaseLite`), não `SupabaseClient`:
   os apps têm cópias próprias de `@supabase/supabase-js` e o tipo nominal
   falharia nos sete, como já falha no `ChatProvider` ao lado.
7. ⚠️ **A lista de apps da tela do TI sai de `HUB_APPS`.** Lista própria seria
   a oitava cópia do catálogo, e app novo ficaria fora do aviso, calado.
8. ⚠️ **`apps` VAZIO = todos**, de propósito: o caso comum é o sistema inteiro,
   e obrigar a marcar dez caixinhas para o caso comum é como se esquece uma.
9. ⚠️ **`previsao_fim` é PREVISÃO, nunca interruptor.** A tarja não apaga
   sozinha na hora marcada: manutenção que se estende é exatamente quando o
   aviso mais importa, e sumir no horário combinado deixaria o sistema instável
   e a tela limpa. Quem apaga é o TI, mudando `ativo`.
10. ⚠️ **Leitura aberta a `anon`.** A tarja precisa aparecer ANTES do login —
   quem não consegue entrar é quem mais precisa saber. E **sem policy de
   DELETE**: o aviso é a prova de que o sistema esteve fora.
11. ⚠️ **A sonda externa NÃO registra a queda do Supabase** — ela grava no
   Supabase (e roda de 3 em 3 h ou mais, não de 5 em 5 min: ver "Hub: a tela
   inicial", item 11). O sinal é o BURACO na série ("sem medição desde HH:MM"), e a
   página de status lê exatamente assim. Prometer o contrário seria um
   relatório que só sabe concordar consigo mesmo (a doença da `20260941`).
12. ⚠️ **O workflow manda o `CRON_SECRET`, não a service role.** Escrever
   direto no PostgREST exigiria a chave que lê o banco inteiro — tokens do ML e
   notas fiscais inclusive — num secret do GitHub. A função `status-sonda`
   existe para o GitHub guardar o segredo MENOR, e ela FECHA sem ele
   (401/500), nunca abre.
13. ⚠️ **Falta UM passo manual:** o secret `CRON_SECRET` em GitHub → Settings →
   Secrets → Actions, com o mesmo valor que já está em Supabase → Edge
   Functions → Secrets. Sem ele o job falha ALTO a cada 5 min, que é o modo
   certo — sonda que falha calada é pior que sonda nenhuma.

### ⚠️ O destino é sempre a `main` — mergear é parte da tarefa, não um passo à parte
Dito pelo dono do processo em 21/09/2026, com estas palavras: *"manda o merge na
main, já deveria ter feito inclusive sem eu pedir — sempre na main"*.

Trabalho que fica na branch **não existe para quem usa o sistema**. É a mesma
doença do SQL que fica no arquivo em vez de ir para o chat: a tela continua a de
ontem, o app compila, builda e sobe, e ninguém vê erro nenhum. Aconteceu nesta
mesma tarefa — a aba do ML Full seguiu mostrando o cartão âmbar que eu já tinha
removido, e eu escrevi "está corrigido" sobre código que não estava no ar.

**Terminou e conferiu, mergeia.** Não pergunte, não deixe para depois, não
entregue com "falta subir para a main".

⚠️ **E isso torna a conferência OBRIGATÓRIA antes**, não opcional: o push em
`main` deploya as edge functions (abaixo). Mergear cedo é o modo de ir ao ar com
o que não foi medido.

### ⚠️ Push em `main` DEPLOYA as edge functions — não existe "só commitei"
`.github/workflows/deploy-functions.yml` roda em `push: [main]`. Toda função da
lista `dep` sobe, em sequência, com 3 tentativas. Função que **não** está na
lista nunca sobe — a lista é manual.

Consequência que já custou 20 h: o `ecommerce-sync` ganhou portaria de
`CRON_SECRET` num commit, foi ao ar no push, e o cron só recebeu a chave no dia
seguinte. No meio disso ele levou **401 a cada 5 min**, e o `pg_cron` marcou
`succeeded` o tempo todo — porque o sucesso dele é ter POSTADO.

**Mudança que fecha uma porta e mudança que entrega a chave têm de ir no MESMO
push, com a chave primeiro.** E antes de afirmar "está deployado" ou "não
está", olhe `cron.job_run_details` e os runs do Actions — não a sua memória do
que você mandou.

### `SUPABASE_ACCESS_TOKEN` mora no GitHub, não no Supabase
Três coisas com nomes parecidos, e confundi-las custa tempo:

```
Supabase → Edge Functions → Secrets   CRON_SECRET, NUVEMSHOP_CLIENT_SECRET…
                                      o que as funções leem RODANDO
GitHub → Settings → Secrets           SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_ID
                                      o que o workflow usa para DEPLOYAR
```

O deploy não depende de token na sessão do Claude: o Actions já faz.

### Conciliação do Melhor Envio — a fronteira do espelho
O espelho do Bling 2 começa em **12/06/2026**. As quatro portas da
`carbo_melhorenvio_conciliar()` partem de `bling2_orders`, então envio de pedido
da MATRIZ (Bling 1) nunca vincula — não é defeito, é fronteira. Esses ficam
`vinculo_status = 'ignorado'`, `vinculo_via = 'fora_do_espelho_bling2'`, e por
isso **`orfaos_reais` mede trabalho de verdade**: órfão novo é sinal.

⚠️ **Documento também não é chave.** Um CPF serviu a vários destinatários
(etiqueta de "Peterson Oliveira" com o CPF que no Bling é de "Pablo Chacon", com
9 pedidos). Foi o `count(distinct bling_id) = 1` da porta 4 que impediu ligar
uma etiqueta de junho a um pedido de agosto de outra pessoa — e vínculo errado
dispara fulfillment da Nuvemshop e WhatsApp para o cliente trocado. Afrouxar
comparação sem apertar unicidade troca "não casa nunca" por "casa errado".

⚠️ **`insurance_value` ≠ `total` do pedido.** A porta 4 comparava o valor
declarado do conteúdo com o total COM frete: **0 acertos em 36**. Aceita os dois
valores agora, com unicidade sobre o conjunto.

⚠️ **CHECK: pergunte ao BANCO, não à migração que criou a tabela.** Afirmei que
a porta 1 nunca gravara porque `'bling_id_ref'` faltava no CHECK — a `20260918`
já o acrescenta, e produção tinha 391 envios casados por ela. Use
`pg_get_constraintdef`, não a definição de nascimento.

### Cancelamento da LOJA — a esteira não enxergava, e o card não tinha saída
`avanco` é uma escada que só SOBE (`delivered` 3 · `shipped` 2 · `paid` 1 ·
resto 0), então `cancelled` cai no mesmo **0** de `pending` — indistinguíveis. E
o CASE só sabia cancelar por `situacao_id = 12` (no BLING) ou por NF inválida,
e nenhum dos dois acontece quando quem cancela é a **loja**. Pedido cancelado na
Nuvemshop ficava em "Confirmado" **para sempre**, igual ao `32BXNEP`. Medido em
04/09: 5 cards, o mais velho de 30/06, um deles já com etiqueta gerada.

A `20260977` exporta `cancelado_na_loja` do CTE `plataforma`. Três decisões, e
as três foram medidas:

1. ⚠️ **A POSIÇÃO no CASE é a regra inteira.** A condição entra DEPOIS de
   `entregue` e `em_transito`: carimbo de postagem e de entrega é FATO e não
   deixa de ser verdade porque cancelaram depois — a mesma lição da etiqueta
   morta (`20260947`). Medido: **2 entregues e 1 em trânsito** estão cancelados
   na Nuvemshop; subir a linha apagaria a entrega dos três.
2. ⚠️ **Lista EXPLÍCITA, nunca `not ecommerce_status_e_venda(...)`.** Aquela
   função devolve false também para `pending` — a regra marcaria como cancelado
   todo pedido ainda não pago. Medido: o vocabulário é UMA palavra (`cancelled`)
   nas cinco plataformas; `refunded`/`voided`/`estornado` ficam como rede.
3. ⚠️ **`bool_and`, nunca `bool_or`.** A tabela tem uma linha por ITEM: com
   `bool_or`, um item cancelado dentro de um pedido pago cancelaria o card
   inteiro — a mesma armadilha dos R$ 418,60 num pedido de R$ 269,10 da PayT.

⚠️ **O que isto NÃO resolve, e não pode:** pedido que o cliente refez por fora e
que ninguém cancelou na loja continua `paid` e continua na esteira (o 480, do
Miramon). Não é falha de leitura — o dado não existe. Cancelar na loja é o que o
tira daqui. É o caso "premissa, não dado".

⚠️ **Ao medir isso, `left join` com `platform_order_number` MENTE para a PayT**
(o `pedido_loja` é `PAYT_..._...` e o `platform_order_number` é o carrinho — o
join nunca casa) e para venda direta (`numero_loja` null). `not e_venda(null)`
foi contado como cancelado e inflou a primeira medição: 3 de 3 na PayT, todos
falsos. Separe `sem_correspondencia` de `cancelado` — ausência disfarçada de
resposta é a doença do `Math.round` inventando `×1`.

### Etiqueta morta na esteira — a tela mostra, a MENSAGEM não promete
A `20260946` tirou `and e.ativo` da `melhorenvio_envio_vigente` (etiqueta vencida
parou de sumir). Mas a `bling2_esteira` decide etapa por **carimbo cru**, então a
etiqueta morta passou a poder mover o card — inclusive para `em_transito`, que
dispara "saiu para entrega" com código cancelado.

A regra que ficou (`20260947`): **o CASE continua lendo carimbo** — postagem é
fato e não deixa de ser verdade porque a etiqueta foi cancelada depois. Quem cede
é a fila: `carbo_msg_fila` segura `em_transito` quando a etiqueta eleita está
`cancelado`. Mostrar na tela se desfaz; anunciar, não. **Vencida não é travada**
— etiqueta com `postado_em` foi usada.

`me_tem_ativo` na esteira separa "não vai sair e ninguém refez" (`false`) de
"pedido sem envio no ME" (`null`) — e os dois **não** são a mesma coisa.

⚠️ **Toda migração que MOVE card grava `'ignorado'` em `carbo_msg_envios` ANTES
de republicar a view.** A `20260946` esqueceu; deu sorte porque a população
exposta era pequena.

### ⚠️ A fila estourou o timeout e o WhatsApp parou por 18 DIAS, calado
Medido em 28/09/2026. `select * from carbo_msg_fila` levava **39.069 ms**
(`Buffers: shared hit=12.349.021`), e o `whatsapp-meta` devolvia, de minuto em
minuto desde **10/09**:

```
500 {"error": "fila: canceling statement due to statement timeout"}
```

⚠️ **O `pg_cron` marcou `succeeded` as 1.440 execuções do dia** — o sucesso
dele é ter POSTADO (`net.http_post` é assíncrono). Quem tinha o desfecho real
era `net._http_response`, e ninguém olha aquilo. É a terceira vez que esta
mesma cegueira custa dias neste repo (o `CRON_SECRET` sumido, os 401 do
`ecommerce-sync`). **Fonte que dispara mensagem, confira em
`net._http_response`, nunca em `cron.job_run_details`.**

O plano nomeou o culpado sem ambiguidade — 38,6 s dos 39 num só ramo:

```
Subquery Scan on "*SELECT* 3"        o ramo da RECOMPRA
  Nested Loop ... Rows Removed by Join Filter: 251909
  Index Scan using bling2_nfe_bling_id_key ... loops=299574
```

⚠️ **A `bling2_esteira` estava sendo montada DUAS vezes, uma delas dentro de um
laço.** O ramo fazia `from bling2_esteira e join carbo_recompra_pipeline p on
p.bling_id = e.bling_id` — e a pipeline **já é** a esteira (CTE `entregue`)
cruzada com `bling2_orders` e o carimbo de entrega. View é inlinada, então a
união das DUAS contas Bling (desde a `20260990`) era reavaliada por linha.

⚠️ **E o segundo `join` não trazia nada.** A pipeline já carrega `pedido_loja`,
`canal`, `cliente`, `cliente_fone`, `total`, `entrega_cidade` e `entrega_uf`, e
o template de recompra usa **uma** variável (`{{primeiro_nome}}`). A esteira
inteira era lida para devolver NF, transportadora e rastreio que a mensagem
descarta. Hoje o ramo lê SÓ a pipeline (`20261016`) — **não recoloque o join.**

⚠️ **Invisível até o volume cruzar**, como o teto de 1.000 do PostgREST e o
`.limit(200)` do chat: a esteira tinha poucas centenas de cards e hoje tem
**1.021** (427 nos últimos 30 dias, 594 mais velhos, o mais antigo de 12/06).

**E o marco zero foi JUNTO, na mesma migração** (`carbo_msg_config.inicio_em`,
molde do `carbo_carrinho_config`): a fila nunca teve data de corte, então
publicar a view rápida sozinha seria consertar o relógio e apertar o gatilho no
mesmo instante — os 594 cards antigos voltam a ser candidatos a qualquer etapa
que eles ainda não tenham em `carbo_msg_envios`.

⚠️ **O corte é de 7 dias, e "hoje" está ERRADO** — eu tinha recomendado hoje e
revi: hoje desliga a operação VIVA (pedido de ontem que emite NF amanhã nunca
mais seria anunciado, e não há nada de errado com ele). O congelamento em
`carbo_msg_envios` já cobriu os 309 que estavam parados; o marco zero é para o
que vier. Na recompra ele olha a **entrega**, não a data do pedido — a régua
conta 30 dias dali, e cortar por data de pedido esvaziaria o ramo para sempre.

### Reforma da Esteira — FOTO antes, plano em `docs/esteira/README.md` (14/11/2026)
Pedido do dono do processo: revisar a esteira inteira com rollback garantido.
O mapa das peças, os riscos priorizados (P1…P9), a ordem das fases e o
rollback moram em `docs/esteira/README.md`; o raio-x (só leitura) em
`supabase/consultas/esteira_raio_x.sql`.
1. ⚠️ **Nada da reforma vai ao ar antes da foto** (`20261155`,
   `carbo_foto_esteira_tirar('antes-reforma-2026-11-14')`): ela guarda o TEXTO
   VIVO das views (núcleo + dependentes, com reloptions e grants), das funções,
   de TODOS os crons e das linhas de config de mensagens.
2. **Volta**: `carbo_foto_esteira_restaurar(foto)` = ENSAIO (desfaz no fim);
   `(foto, false)` = de verdade, tudo ou nada. Cron novo é DESLIGADO, nunca
   apagado. View nova em cima das da foto BLOQUEIA a volta (sem cascade).
3. ⚠️ A tabela guarda o comando dos crons (com o `CRON_SECRET`): RLS sem
   policy e sem grant. Não abra.
4. Código: `main` antes da reforma = `84cbe4d9`; cada fase é um PR, e voltar é
   reverter o PR.
5. ⚠️ **A fila levava 14 s (raio-x de 15/11) e eram os CARRINHOS**: o
   `tem_mais_novo` da `carbo_carrinho_pipeline` era um `exists (e-mail OR
   telefone)` que o planejador resolvia pelo índice de DATA, rodando
   `regexp_replace` em cada carrinho mais novo — custo ao quadrado, 4,3 s por
   ramo, três ramos. `20261156`: índices por expressão (as MESMAS expressões da
   view, letra a letra) + `exists (e-mail) OR exists (telefone)` — junto, o
   planejador ignora os índices. Busca nova de "mesma pessoa" em tabela que
   cresce: uma `exists` por chave, cada uma com índice.
   ✅ Aplicada em 15/11 (17h29): fila 14.303 ms → **1.477 ms**, cada ramo de
   carrinho ~30 ms. O resto é esteira (~600 ms) + recompra (~720 ms).
   Zero timeouts confirmado em 16/11 (2 h, faixas de 10 min).
6. **Fase 1 (16/11, só tela, os três apps da Esteira):** o quadro relê a cada
   60 s (era 10 s) e ao voltar à aba; pedido encerrado na Pendências
   (resolvido/reembolsado/sem_solucao em `carbo_entrega_trato`) sai do quadro
   e volta pelo botão "Tratados" (`?tratados=1`). ⚠️ Entregue nunca sai, e
   leitura que falha MOSTRA tudo. ⚠️ A lista de situações finais é a MESMA do
   `SITUACOES` de `usePendenciasEntrega` (Atendimento) — mudou lá, mude no
   `SITUACOES_TRATADAS` do hook da Esteira.
7. ⚠️ **ESCALA DE 100× (16/11, `20261157`): a esteira é TABELA.** A view lia o
   histórico inteiro a cada leitura: 0,13 s a 1× → 17,5 s a 100× no teste local,
   e a fila (8 s) estourava por volta de 5×. Hoje `carbo_esteira_cards` guarda os
   cartões e `bling2_esteira` é um `select` dela (mesmo nome, mesmas colunas, mesmo
   objeto — fila/recompra/parados/telas não mudam). `carbo_esteira_atualizar()`
   (cron `carbo-esteira-atualizar-1min`) recalcula SÓ o que mudou, pela coluna de
   alteração de cada fonte, via `carbo_esteira_calcular(ids)` (a definição da view
   montada do TEXTO VIVO). ⚠️ Mexeu na regra da esteira? A regra mora na VIEW
   ANTIGA `bling2_esteira_calc` + na função: refaça a função pelo mesmo caminho
   (texto vivo + trocas) e confira tabela × `bling2_esteira_calc` (zero nos dois
   sentidos). ⚠️ Fonte NOVA que mude o cartão precisa de coluna de alteração na
   detecção do robô — sem isso só a varredura de 30 min a pega. ⚠️ Cron parado =
   esteira congelada: olhe `carbo_esteira_estado.ultima_leitura`. Rollback: bloco
   R da migração.
   ⚠️ **`synced_at` NÃO é "mudou"** (`20261158`, medido em produção: ~622
   cartões recalculados POR MINUTO, o `bling2-sync-incremental` regrava ~500
   pedidos e ~520 notas sem alterar nada). Para pedido e nota da filial o robô
   compara a IMPRESSÃO dos campos que o cartão lê (`carbo_esteira_hash_fonte`,
   guardada em `carbo_esteira_hash`) e só enfileira quem mudou. ⚠️ Campo novo do
   pedido/nota que mude o cartão entra NA FUNÇÃO da impressão — senão só a
   varredura de 30 min o vê. Testado a 100×: 50 mil linhas regravadas sem mudança
   = 0 detectados; mudança real é vista.
   ⚠️ **O ALARME do robô** (`20261159`, `carbo_esteira_vigiar`, cron
   `carbo-esteira-vigiar-10min`): robô sem ler há > 5 min, cartão esperando há
   > 15 min ou agendamento sumido/desligado ⇒ aviso SÓ ao TI (`carbo_ti`), a cada
   hora enquanto durar e UM "normalizada" quando acaba. Roda no mesmo pg_cron que
   vigia: se o pg_cron inteiro cair, quem cobre é a tarja de status.
   ✅ **A recompra também é TABELA** (`20261160`): `carbo_recompra_base` (uma linha por
   pedido entregue) mantida por `carbo_recompra_atualizar()` (cron
   `carbo-recompra-atualizar-1min`); `carbo_recompra_pipeline` virou `select` dela
   (mesmo nome e colunas) e só `dias_desde_entrega`/`coluna` — que dependem de
   HOJE — são calculados na leitura. A regra mora na view antiga
   `carbo_recompra_calc` + `carbo_recompra_calcular(ids)`. A 100× (local): coluna
   "ofertar" 4,2 s → 54 ms. ⚠️ "recomprou" muda quando OUTRO pedido do mesmo
   documento anda — o robô enfileira pelo cartão recente (até 30 dias), e uma
   varredura relê as linhas não vistas há 24 h. O alarme (`carbo_esteira_vigiar`)
   vigia os dois robôs.
   ✅ **Os robôs que falam com serviço EXTERNO também escalam** (16/11/2026,
   `20261164`/`20261165`): cota fixa por rodada virou ORÇAMENTO DE TEMPO.
   `rastreio-sync` escolhe a fila NO BANCO (`carbo_rastreio_fila`: nunca
   consultado primeiro, depois o mais antigo, + repescagem; antes baixava a
   esteira e todo o `rastreio_envios` a cada 5 min) e **NÃO TEM COTA**
   (`20261166`, dono do processo: *"se não está entregue, precisamos ver o
   rastreio para saber se deu problema"*): repete rodadas de 300 (consulta em
   lotes de 50, grava em grupos de 10) até a fila acabar ou o tempo (100 s)
   estourar, e cada rodada exclui o que já viu (`p_excluir`), então quem falha
   sem julgamento não gira em círculo. A resposta traz `fila_aberta`
   (abertos · `nunca_consultados` · `mais_antigo`): é a medida de "estamos
   vendo todo mundo?" — `mais_antigo` de horas atrás ou `parou_por_tempo`
   repetido é sinal de que falta capacidade, não de que sobra;
   `melhor-envio-envios` reconfere por tempo (teto de sanidade 20.000), LENDO
   paginado (teto > 1.000 sem paginar devolveria 1.000 calado; secret
   `RECONFERIR_MAX`);
   `bling2-sync` order_details usa 2 operários (~2,5 chamadas/s, abaixo dos 3/s
   do Bling) até 400 por rodada (`ORDER_DETAILS_TETO`) e índice parcial da fila;
   `ecommerce-sync` PAGINA o `/orders/search` do ML (50 por página, teto de 60
   páginas) e só avança o checkpoint se leu tudo, espaça 8 s as duas contas
   (429 é limite por aplicação) e consulta envios 3 por vez.
   ⚠️ Todos param ao estourar o tempo (`inicioDaRodada` é POR REQUISIÇÃO, nunca
   de módulo: a instância vive entre chamadas) e quem sobra não ganha carimbo,
   então volta no topo da próxima. ⚠️ **A TELA também escala** (17/11/2026): cada coluna dos quatro quadros (entrega, recompra,
   carrinho e as recolhidas) desenha no máximo 60 cards e oferece "Mostrar mais N · faltam M"
   (`Cortada`, `EsteiraOnline.tsx`, idêntico nos três apps). Contagem e valor do cabeçalho
   seguem somando TODOS; só o desenho é cortado. Testado no Chromium com 303 cards numa coluna.
   ⚠️ Ainda lê todas as linhas da janela para contar (`lerTudo`): a 100× o próximo passo é
   agregar a contagem no banco.
   ⚠️ O que NÃO é nosso e limita a 100×: cota
   diária da API do Bling, limites do Melhor Envio e do ML, faixa de envios da
   Meta e disco/CPU do banco — medir com volume real.

### Esteira: o problema que a TRANSPORTADORA registrou aparece no card (29/12/2026, `20261338`)
Queixa do dono do processo: avaria só era vista quando o cliente reclamava. O robô
`rastreio-transportadora` já lia avaria, extravio e devolução desde 28/12, mas só o
Pós-venda mostrava. Medido em 29/12 (`supabase/consultas/esteira_saude.sql`): 215 pedidos
com problema registrado, 49 avarias com o card em "Entregue".
```
carbo_esteira_problemas_transp()   jsonb, só leitura, guarda `carbo_e_time_interno()`
lib/problemaTransp.ts              regras puras (teste `src/test/esteira/problemaTransp.test.ts`)
useProblemasTransp()               em `useEsteiraOnline.ts` (PGRST202 = mapa vazio)
```
1. **Só tela e leitura**: o card NÃO muda de coluna, nada toca `bling2_esteira` nem a
   fila do WhatsApp. O alerta vem primeiro no card e vale também em "Entregue" (o card
   sobe ao topo da coluna). `?atencao=transp` (e `transp:<tipo>`) filtra; entra também em
   "Só os que precisam de atenção".
2. ⚠️ **`estado`** vem do banco: `resolvido` (tratativa final, a régua do `trato_final`
   do `carbo_posvenda`) não é alerta · `em_tratamento` (caso aberto, reenvio ativo,
   tratativa em andamento) é âmbar e não conta no botão · `pendente` é vermelho.
   Tratativa nova no CHECK de `carbo_entrega_trato` ⇒ entra na função.
3. O card aberto leva ao Pós-venda (`atendimento…/pos-venda?pedido=`), onde se trata.
4. Arquivos IDÊNTICOS em admin · mkt · atendimento, como o resto da Esteira.
5. ⚠️ PENDENTE (decisão do dono do processo): aviso no sininho quando surge um problema
   novo (quem recebe) e mensagem ao cliente. Nada disso existe.

### Esteira no celular: o topo recolhe e o quadro fica com a tela (30/12/2026, só tela)
Queixa do dono do processo: no celular os números, os filtros e a saúde ocupavam a tela
inteira e o quadro ficava com uma faixa embaixo. Abaixo de `lg` (1024 px; com a barra
lateral aberta, 768 de janela são 528 de conteúdo), no quadro Da venda à entrega:
1. Busca, canal, período, aviso, "Mensagens ao cliente" e os números do topo ficam atrás de
   **"Buscar e filtrar"** (`filtrosAbertos`, fechado; nasce aberto quando o link traz busca;
   o botão conta os filtros ligados). O `resumo` é UMA peça, desenhada no cabeçalho (`lg`)
   e dentro do painel (celular).
2. Os atalhos (Precisam de atenção · Transportadora · Tratados), os motivos e a **Saúde**
   são faixas de UMA linha que rolam de lado; na Saúde o que está com problema vem primeiro
   (`NO_CELULAR`, só `order` do CSS).
3. ⚠️ Os dois grupos de filtros são `lg:contents`: de `lg` para cima a linha é a de sempre
   (os prints da Documentação não mudaram). Controle novo na linha de filtros entra num dos
   dois grupos, nunca solto.
4. Com filtro ligado, a coluna vazia some abaixo de `sm` (cada coluna é uma tela).
5. Medido em 360×640, 390×760 e 768×1024 (barra aberta): o quadro passou de ~60 px para
   300 a 720 px. Os outros três quadros (recompra, carrinho, reenvios) só ganharam a margem menor.

### Avaria registrada segura o aviso de "entregue" (30/12/2026, `20261344`)
Queixa do dono do processo: a transportadora registra avaria e, no mesmo rastreio, marca
como entregue; o cliente recebia "seu pedido foi entregue", abria o rastreio e lia avaria.
```
carbo_aviso_entrega_conferir(itens)   o `whatsapp-meta` pergunta antes de `saiu_entrega`/`entregue`
carbo_aviso_segurado_liberar(id, etapa) + carbo_aviso_liberado   a pessoa libera na tela
carbo_posvenda_config   aviso_segura_ativo · aviso_segura_com (lista) · aviso_espera_min (20)
lib/avisoSegurado.ts · hooks/useAvisoSegurado.ts   IDÊNTICOS em admin · mkt · atendimento
supabase/consultas/aviso_segurado_por_avaria.sql
```
1. **Segurar**: o código ATUAL do card tem `problema` da lista (avaria, extravio, devolução,
   entrega parcial, recusa, apreensão) em `carbo_rastreio_transp` ⇒ `ignorado` com motivo
   "transportadora: …" (prefixo é CONTRATO com a tela e com o liberar). Tentativa de entrega
   que falhou NÃO segura.
2. **Esperar**: avaria e entrega costumam vir no MESMO dia e o robô relê de 3 em 3 h. O
   "entregue" fica `pendente` ("esperando: transportadora") até o robô ler o código DEPOIS
   de o aviso entrar na fila, no máximo `aviso_espera_min`; a `carbo_rastreio_transp_fila`
   (que mora INTEIRA na 20261344 daqui em diante) põe esses códigos na frente. Robô que já
   leu a entrega (`situacao = 'entregue'`) não faz esperar; código que o robô não lê (ML,
   Shopee…) sai como antes.
3. ⚠️ `carbo_msg_fila` NÃO foi tocada. Pergunta que falha deixa o aviso sair. Só segura ou
   atrasa aviso que já existia; nada novo é enviado ao cliente.
4. Tela: chip "aviso segurado" no card; no pedido aberto, "segurado: avaria registrada em
   DD/MM" + "Enviar mesmo assim" (apaga o `ignorado`, grava em `carbo_aviso_liberado` e a
   fila manda). O pedido já está em Pós-venda › Para tratar pelo problema.
5. Clicar no sinal "Transportadora" da Saúde abre o filtro com o período de 12 meses: o
   número da Saúde é de todas as datas e o do botão é do período.
6. ⚠️ PENDENTE (decisão do dono do processo): mensagem PRÓPRIA ao cliente quando a avaria é
   registrada ("houve um problema no transporte, vamos falar com você") precisa de modelo
   aprovado na Meta.

### Previsão de entrega: dias ÚTEIS, e a da transportadora vale (30/12/2026, `20261349`)
Queixa do dono do processo: o rastreio dizia "previsão 31/12" e o sistema "29/12", marcava
atrasado e avisava o cliente com a data errada. O prazo do Melhor Envio (`delivery_max`) é em
dias ÚTEIS e o `rastreio-sync` somava em dias corridos (21/12 + 8 = 29/12; em dias úteis, 31/12).
1. `_shared/diasUteis.ts` (`somarDiasUteis`, teste `src/test/rastreio/diasUteis.test.ts`) e o
   espelho `carbo_somar_dias_uteis(date, int)`: pulam só sábado e domingo (é a conta que
   reproduz a data da transportadora). Mudou um, mude o outro.
2. ⚠️ **A previsão da TRANSPORTADORA vence a conta**: gatilho `trg_previsao_da_transportadora`
   em `rastreio_envios` (quem grava não importa) e `…_propagar` em `carbo_rastreio_transp`.
   Os dois nunca derrubam a gravação. A `rastreio_card` e a fila NÃO foram tocadas: leem a coluna.
3. O que estava em aberto foi acertado na migração (só anda para a frente); o resultado fica em
   `carbo_migracao_log` (`20261349`). O quadro de reenvios teve a mesma soma trocada no texto vivo.

### O número dos avisos sai da tela do atendente (30/12/2026, `20261350`)
Decisão do dono do processo: o CarboZé é só de avisos automáticos; atendimento é no SAC.
`carbo_wa_numeros.so_gestor` (CADASTRO; true no `1255756280958635`): o número aparece na barra
lateral e na caixa de Conversas só para gestor (`useNumerosDaCaixa`; `useNumeros` continua
devolvendo todos os ativos para quem precisa do número do SAC). Link antigo para ele abre a
primeira caixa da pessoa. ⚠️ Recorte de TELA, não permissão. ⚠️ Conversa em número `so_gestor`
não conta como "já tem atendimento" no card da Esteira (`carbo_esteira_atendimentos`).

### Mercado Livre: o status do ENVIO é reconferido (30/12/2026, `20261348`)
Medido (`supabase/consultas/esteira_confirmado_parado.sql`): 52 pedidos do ML Full de até 35 dias
parados em "Confirmado", todos com `ecommerce_orders.status = paid`. O `ecommerce-sync` só relê
pedido cujo `date_last_updated` mudou, e despachar/entregar NÃO mexe nessa data.
```
ecommerce_envios_a_conferir(platform, limite, horas, dias)   a fila (e já marca conferido)
ecommerce_envio_aplicar(platform, itens)                     grava o status; freia os avisos antes
ecommerce_envio_conferencia                                  quando cada pedido foi conferido
```
1. A cada rodada, por conta do ML, o `pullMercadoLivre` pergunta ao ML o envio de até 25 pedidos em
   `paid`/`shipped` (de 12 horas a 90 dias), os conferidos há mais tempo primeiro; cada um volta à
   fila depois de 6 horas. Usa o `raw.shipping.id` já guardado (uma chamada por pedido).
2. ⚠️ O status só AVANÇA (paid → shipped → delivered) ou vira cancelado, e grava `synced_at`
   (é por ele que o robô da Esteira vê a mudança).
3. ⚠️ Pedido de mais de 3 dias que anda agora NÃO avisa o cliente: `ignorado` em
   `carbo_msg_envios` (em_transito, saiu_entrega, entregue) antes de o status mudar.
4. ⚠️ Nunca derruba a rodada do sincronismo; sem as funções (PGRST202) a rodada segue como era.
5. Os outros casos de "Confirmado" antigo (3 em 30/12): etiqueta vencida e pedido sem nota na
   filial. Esses são da coluna "Com problema", não de sincronismo.

### Esteira: a coluna "Com problema" (30/12/2026, só tela)
Queixa do dono do processo: avaria e etiqueta parada só apareciam como etiqueta no card ou atrás
de um filtro ("tem que estar visual"; "tem que ser visual para resolvermos ativamente").
```
lib/colunaProblema.ts          motivoNaColuna · idsComProblema · ordenarColuna (teste `src/test/esteira/colunaProblema.test.ts`)
useEsteiraPorIds(ids)          os pedidos com problema de ANTES do período da tela (até 400)
supabase/consultas/etiquetas_vencidas_sao_problema.sql   a etiqueta morta tem outra no lugar?
```
1. Primeira coluna do quadro Da venda à entrega. Entra o pedido com problema da transportadora
   `estado = pendente` (`carbo_esteira_problemas_transp`) ou com etiqueta vencida/cancelada que
   o Pós-venda julga sem tratamento (`problema` vencida/cancelada + `problemaPedeAlguem`).
   ⚠️ O card SAI da coluna da etapa (mostra a etapa numa linha) e volta sozinho quando alguém
   abre caso, registra reenvio ou tratativa. Só tela: etapa, fila e avisos não mudam.
2. ⚠️ Vale para QUALQUER data: o que está fora do período é lido por id. Com busca, filtro de
   aviso ou os filtros de atenção ligados, a coluna mostra só o que a lista filtrada tem.
3. Vazia, fica estreita ("nenhum problema registrado") e some no celular. "Travados de antes do
   período" não repete quem está na coluna. O número "entregues" do topo conta pela etapa.
4. ⚠️ Com 7 colunas o quadro deixou de caber em 1920 com a barra aberta: as colunas deste quadro
   têm mínimo de 220 px (eram 240) e o chip do canal encolhe. Medir em 1920 ao pôr coluna nova.
5. Arquivos IDÊNTICOS em admin · mkt · atendimento.
7. **Já tem atendimento?** (`20261347`, `carbo_esteira_atendimentos(ids)`, jsonb, só leitura):
   cada card da coluna diz "cliente esperando há…" (vermelho), "em atendimento · nome",
   "aguardando o cliente", "caso aberto" (azul), "já atendido"/"caso encerrado" (cinza) ou
   "sem atendimento". Vale a conversa do TELEFONE do pedido (`carbo_fone_chave`) em qualquer
   número ativo, com a situação de `carbo_wa_status_agora`, e o último caso de pós-venda.
   ⚠️ Aviso automático sozinho não é atendimento (só conversa com fala do cliente ou resposta
   de gente). `lib/atendimentoDoPedido.ts` + `hooks/useAtendimentosDosPedidos.ts`, idênticos
   nos três apps; sem a função (PGRST202) a linha não aparece. O pedido aberto tem "Abrir conversa".
8. O pedido de FORA do período abre pelo id (`useEsteiraPedido`): antes o clique num card da
   coluna ou dos "travados de antes" só mostrava "fora do período selecionado".
6. ✅ **A etiqueta comprada de novo liga ao pedido** (`20261351`, 30/12/2026; medido: de 56
   pedidos com etiqueta morta, 26 tinham outra etiqueta do mesmo destinatário, 12 já postadas
   ou entregues). `carbo_melhorenvio_casar_refeitas(p_ensaio)` (cron `melhorenvio-refeitas-5min`,
   SQL puro; a `carbo_melhorenvio_conciliar` NÃO foi tocada) liga etiqueta SEM pedido, paga ou
   gerada (rascunho de carrinho não), criada no dia do pedido ou depois, ao pedido cuja
   etiqueta eleita morreu sem ser postada. Mesmo destinatário = dois de três iguais
   (documento, nome, CEP). ⚠️ Só par ÚNICO dos dois lados: contam como dono possível também
   os pedidos do mesmo destinatário sem etiqueta nenhuma e os reenvios esperando etiqueta;
   disputa não liga e aparece no ensaio. ⚠️ NASCE DESLIGADO
   (`carbo_posvenda_config.etiqueta_refeita_casar`). Carimbo de mais de 48 h não avisa o
   cliente (`ignorado` antes de ligar). `vinculo_via = 'etiqueta_refeita'` (entrou no CHECK
   vivo); registro em `carbo_melhorenvio_refeitas`; desfazer =
   `carbo_melhorenvio_refeita_desfazer(me_id)` (o robô não liga de novo). Ensaiar, ligar,
   desfazer e ligar à mão: `supabase/consultas/etiqueta_comprada_de_novo.sql`.
   ⚠️ **Em produção ligou 4, não 26** (30/12/2026, ligado no mesmo dia). A medição por nome e
   CEP misturava o que o robô não liga de propósito. Os 52 restantes com etiqueta morta
   (BLOCO 4 da consulta): 31 têm REENVIO registrado (é assim que o time trata a etiqueta
   comprada de novo; 23 deles ainda esperam etiqueta, 12 com rascunho não pago no carrinho
   do Melhor Envio), 5 tiveram a própria etiqueta postada antes de vencer (o Pós-venda não
   os acusa: `not f_postado`) e 16 estão parados sem etiqueta nenhuma. "Outra etiqueta do
   mesmo destinatário" não é "etiqueta comprada de novo": separe reenvio, outro pedido e
   rascunho antes de contar.

### Esteira: pedido de marketplace sem desfecho sai das colunas, e o card não acusa antes do julgamento (30/12/2026, `20261352`)
Queixa do dono do processo: pedidos do Mercado Livre apareciam "parados há 94d" e cards "não
anda sozinho"; "o ML quem trata essas coisas… polui e parece problema coisa que não é".
```
carbo_esteira_canais_da_plataforma()   jsonb com os NOMES de canal: `carbo_posvenda_canais_fora` + lojas com `plataforma_fatura`
lib/canalDaPlataforma.ts               semDesfecho · ehDaPlataforma · DIAS_SEM_DESFECHO = 30 (teste `src/test/esteira/canalDaPlataforma.test.ts`)
hooks/useCanaisDaPlataforma.ts         PGRST202 = conjunto vazio (nada sai do quadro)
supabase/consultas/esteira_marketplace_sem_desfecho.sql
```
1. ⚠️ **As regras antigas da tela só valem com a função AUSENTE** (`julgamentos === null`).
   Enquanto o julgamento do Pós-venda carrega, ou se ele falha (`undefined`), o card recebe
   `{ aguardando: true }` e mostra só o que a transportadora registrou. Antes, toda abertura
   da tela mostrava por alguns segundos "parado há Nd", "não anda sozinho" e "atrasado" pelas
   regras antigas, inclusive em canal que o Pós-venda não julga.
2. **Sem desfecho** = canal da plataforma (Mercado Livre, Amazon, ML Full), compra há mais de
   30 dias, etapa diferente de entregue e cancelado. Sai das colunas, de "travados de antes do
   período" e das contagens, e fica no rodapé ("N sem desfecho · canais", recolhido, ao lado
   dos cancelados). Quem BUSCA acha o pedido no lugar dele. Só tela: etapa, fila e avisos não mudam.
3. Os nomes vêm do CADASTRO das lojas (dezenas de linhas), nunca de varredura dos cartões.
   Canal novo que fica com a plataforma: INSERT em `carbo_posvenda_canais_fora` ou
   `plataforma_fatura` na loja. O padrão do Mercado Livre passou a aceitar a loja chamada só "ML".
4. **A reconferência do envio no Mercado Livre olha até 400 dias** (era 90):
   `ecommerce_envios_a_conferir` mora inteira na 20261352. Até 90 dias a cada 6 h (vêm
   primeiro); de 90 a 400 dias a cada 72 h. O que o ML responder leva o card à coluna certa.
   ⚠️ Pedido sem linha em `ecommerce_orders` ou sem `raw.shipping.id` não é alcançado: fica no rodapé.
5. Arquivos IDÊNTICOS em admin · mkt · atendimento. O harness tem a lista `SEM_DESFECHO`
   (`fx_esteira.ts`) e o marcador 20 do print `esteira`.

### "Saiu para entrega" pela transportadora, aviso de problema e o CZ na mesma rodada (30/12/2026, `20261345`)
Medido (`supabase/consultas/avisos_confirmado_e_saiu_para_entrega.sql`): "Saiu para entrega" com
ZERO envios em 7 dias (a fila lê `rastreio_card`, que não tem esse status; o robô da
transportadora tinha 44 naquele instante) e 194 de 1.200 "Pedido confirmado" presos em
"esperando: pedido".
```
carbo_avisos_transportadora_candidatos(saiu, problema, desde)   quem entra (interna)
carbo_avisos_transportadora_enfileirar(ensaio)   cron `carbo-avisos-transportadora-1min` → `carbo_msg_disparo`
etapas `problema_transporte` (CarboZé) e `problema_transporte_sac` (SAC)   {{1}} nome · {{2}} pedido
carbo_posvenda_config   saiu_entrega_pela_transportadora (NASCE DESLIGADO) · saiu_entrega_max_horas (6)
                        aviso_problema_com (lista) · aviso_problema_desde (marco zero)
supabase/consultas/avisos_da_transportadora.sql   ensaiar, ligar, acompanhar
```
1. ⚠️ **`carbo_msg_fila` NÃO foi tocada.** Os dois avisos entram pela lista de disparos que o
   `whatsapp-meta` já lê (a do aviso de pagamento), com as travas dela. O ramo antigo de
   `saiu_entrega` da fila continua lá; a PK de `carbo_msg_envios` impede dois avisos do mesmo pedido.
2. **Saiu para entrega**: só evento de HOJE (Brasília) e das últimas `saiu_entrega_max_horas`,
   código ATUAL do card, pedido com CZ, sem problema que segura e sem aviso de entregue.
   ⚠️ O robô relê cada código a cada ~3 h: o aviso pode sair horas depois do evento, e quem
   sai e é entregue entre duas leituras não recebe.
3. **Problema no transporte são DUAS mensagens** (`20261346`, dono do processo: o CarboZé é só
   de avisos, atendimento é no SAC): `problema_transporte` (modelo
   `pedido_problema_transporte_aviso`, pelo CarboZé: avisa e diz que o SAC vai chamar) e
   `problema_transporte_sac` (modelo `pedido_problema_transporte_sac`, pelo SAC: oferece reenvio
   ou reembolso e pede a resposta). Entram juntas na lista, a do SAC dois segundos depois.
   ⚠️ Cada uma tem modelo, interruptor e marco zero próprios (`aviso_problema_desde`,
   `aviso_problema_sac_desde`, `trg_problema_aviso_marco`): ligar não manda para trás. Só
   pedido sem caso, sem reenvio e sem tratativa. Uma vez por pedido cada.
4. Tela (admin · mkt · atendimento, idênticos): o card mostra "cliente avisado do problema" e o
   pedido aberto "Aviso pelo CarboZé: …" e "Mensagem do SAC: …". As duas etapas ficam FORA de
   `ORDEM_ETAPAS`.
5. ⚠️ **O CZ é lido de `carbo_pedido_codigo` na MESMA rodada** (`whatsapp-meta`): desde a Esteira
   em tabela (20261157) o código gerado só chegava ao cartão um minuto depois, e nesse minuto o
   card mudava de etapa. Só nas seis etapas do pedido (no carrinho e no pagamento o id é outro).
   Conferir: BLOCO 7 da consulta.

### Esteira: o pedido que o Bling JÁ tem sai da coluna "Pago" (29/12/2026, `20261343`)
Queixa do dono do processo: pedidos da PayT há 170 a 246 horas no Pago, já com nota no Bling.
A coluna (`ecommerce_aguardando_bling`) só solta o pedido pelo código exato da transação que
chegou a `ecommerce_orders`. A view NÃO foi tocada; a saída é uma camada por cima.
```
carbo_pago_candidatos(min)    o que o Bling tem de cada pedido parado (interna)
carbo_pago_resolvido          quem saiu do Pago, por qual prova, e o pedido do Bling
carbo_pago_destravar(ensaio)  cron `carbo-pago-destravar-5min` (SQL puro)
carbo_pago_situacao()         a tela: quem saiu + candidatos (guarda `carbo_e_time_interno()`)
carbo_pago_resolver / _reabrir   o botão do card
lib/pagoNoBling.ts · hooks/usePagoNoBling.ts   IDÊNTICOS em admin · mkt · atendimento
```
1. **Provas**: `transacao` (código de uma transação da compra no `numero_loja`; as transações
   vêm de `ecommerce_orders`, do `upsell_from` E de `payt_eventos` do mesmo carrinho) ·
   `numero_compra` (código no `raw_detalhe.numeroPedidoCompra`, só com 6+ caracteres) ·
   `documento_valor` (mesmo CPF/CNPJ, mesmo valor, pedido do Bling na data da compra ou depois) ·
   `documento` (só o CPF: aparece no card, nunca solta).
2. ⚠️ **Só sai sozinho com o pedido do Bling em 9 ou 12 e NA ESTEIRA** (ou cancelado): sair do
   Pago sem estar em outra coluna esconderia a venda. Em aberto no Bling ou fora da Esteira
   fica no Pago e o card DIZ ("No Bling: pedido N · NF X · Em aberto").
3. ⚠️ `documento_valor` só solta com par ÚNICO dos dois lados e quando o pedido do Bling não é
   de OUTRA compra conhecida do cliente (`de_outra_compra`: a transação do `numero_loja` dele é
   de outro carrinho nosso). Desliga em `carbo_pago_config.por_documento`.
4. ⚠️ A TELA esconde quem está em `carbo_pago_resolvido` (contagem, atenção e saúde usam a lista
   sem eles); "Tratados" mostra de volta, apagado, com "Voltar ao Pago". Função ausente
   (PGRST202) = a coluna fica como era.
5. Cada igualdade num ramo do `union` (nunca `OR` no join). Medir e ensaiar:
   `supabase/consultas/pago_ja_no_bling.sql`.
6. ⚠️ PENDENTE: pedido em aberto no Bling com nota emitida continua fora das outras colunas (a
   Esteira só lê 9/12). Se a medição mostrar muitos, é a regra da Esteira que muda.

### WhatsApp: "recebemos o seu pagamento", na hora em que o cliente PAGA (29/12/2026, `20261341`)
Dono do processo: quem está na coluna "Pago" não recebia nada. O primeiro aviso
(`confirmado`, modelo `pedido_confirmado_separacao`) só sai com o pedido ATENDIDO no Bling
(PayT: até 8 h) e ainda espera o número CZ. O cliente pagava e ficava horas sem notícia.
```
etapa `pagamento`                     modelo próprio (`pagamento_confirmado`, {{1}} nome · {{2}} produto)
carbo_pagamento_aviso_compras(desde)  compras pagas de PayT e Nuvemshop, uma por COMPRA
carbo_pagamento_aviso_enfileirar(ensaio)   cron `carbo-pagamento-aviso-1min` → `carbo_msg_disparo`
carbo_pagamento_aviso_config          marco zero + janela (12 h)
supabase/consultas/aviso_de_pagamento.sql   conferir, ensaiar, ligar, acompanhar
```
1. ⚠️ **Nenhuma edge function mudou**: reaproveita o disparo que o `whatsapp-meta` já lê
   (`carbo_msg_disparo_fila`, 20261194), com as travas dela (ligado, APPROVED, número ativo).
2. ⚠️ **NASCE DESLIGADO, e ligar não manda para trás**: o gatilho
   `trg_pagamento_aviso_marco` põe o marco zero em AGORA quando `ativo` vira true (pela
   tela ou por SQL). Só compra das últimas `janela_horas`.
3. ⚠️ O `bling_id` em `carbo_msg_disparo`/`carbo_msg_envios` é SINTÉTICO (hash negativo
   da compra, 52 bits): etapa exclusiva, não colide. PayT = o CARRINHO (venda + upsell =
   uma mensagem). Nas Conversas, `pedidoDaConversa` não abre card para `pagamento`.
4. `pagamento` está em `EtapaMsg`/`GRUPO_DA_ETAPA` (aparece em Mensagens ao cliente) e
   FORA de `ORDEM_ETAPAS` de propósito: na lista de avisos do card apareceria para sempre
   como "sem registro".
5. ⚠️ Mercado Livre, Amazon e Shopee ficam de fora (a plataforma fala com o comprador).
   É aviso de serviço: não respeita "não contatar" nem janela de horário.
6. O `confirmado` continua saindo depois (com o CZ). O modelo `pagamento_confirmado`
   está aprovado na Meta e o aviso está ligado desde 30/12/2026.
7. **O card do "Pago" diz se o aviso saiu** (30/12/2026, `20261353`):
   `carbo_pagamento_aviso_situacao(p_pedidos jsonb)` (jsonb, só leitura, guarda
   `carbo_e_time_interno()`) recebe os pedidos que a coluna mostra e devolve a
   situação de cada um: lido · entregue · enviado · falhou · na_fila · e os "sem
   aviso" (sem_telefone, antes_de_ligar, desligado, nao_enviado, ignorado).
   `lib/avisoDePagamento.ts` + `hooks/useAvisoDePagamento.ts`, IDÊNTICOS em admin ·
   mkt · atendimento (teste `src/test/esteira/avisoDePagamento.test.ts`).
   ⚠️ A coluna mostra o NÚMERO do pedido e o aviso é gravado pela COMPRA (PayT: o
   carrinho; Nuvemshop: a raiz do `order_id`): a função refaz a conta do id da
   20261341. Mudou a conta lá, mude aqui. ⚠️ Situação nova na função entra em
   `SITUACOES` da lib (o teste compara). Sem a função (PGRST202) o card fica como era.
   Conferir: `supabase/consultas/aviso_de_pagamento.sql` (BLOCO 7).

### ⭐ Esteira: "precisa de atenção" é o julgamento do PÓS-VENDA (29/12/2026, `20261340`)
Queixa do dono do processo: a Esteira dizia 727 pedidos com problema e o Pós-venda, 470.
Eram duas réguas: a da Esteira morava na TELA ("atrasado" pela previsão do Melhor Envio,
"não anda sozinho", "parado há Nd" na etapa) e a do Pós-venda no banco.
```
carbo_esteira_atencao()        chama `carbo_posvenda(p_so_atencao => true)` e devolve o mínimo por pedido
lib/atencaoEsteira.ts          naFila · motivoDaFila · alertasDoJulgamento (teste `src/test/esteira/atencaoEsteira.test.ts`)
hooks/useAtencaoEsteira.ts     5 min + foco; `null` = função ausente (valem as regras antigas da tela)
```
1. ⚠️ **Uma régua só: a do banco.** Com o julgamento carregado, contagem, filtro, ordem da
   coluna e alerta do card saem dele. `naFila` = o recorte de Pós-venda › Para tratar
   (`precisaDeAtencao` sem `ehAntiga`): mudou lá, mude aqui. As regras antigas de
   `alertasDoCard`/`ehProblema` só valem enquanto a função não responde.
2. **Mais o Pago acima de 8 horas** (dono do processo): entra em "precisam de atenção"
   e tem o motivo próprio (`?motivo=pago`). `PAGO_PARADO_MIN` (em `lib/saudeEsteira.ts`)
   vale para a contagem, o filtro e o sinal "Pago" da saúde.
3. Com o filtro ligado, um botão por motivo (`?atencao=1&motivo=`): cliente esperando
   resposta · transportadora · parado · não saiu do CD · atrasado · etiqueta · cliente
   reclamou · pago. O botão "Problema na transportadora" conta pelo MESMO julgamento.
4. Pedido com reclamação pendente aparece em vermelho também em "Entregue", no topo.
5. Problema da transportadora com caso aberto ou reenvio não vem na lista do Pós-venda:
   o card mostra em âmbar pelo `carbo_esteira_problemas_transp` (`em_tratamento`).
6. ⚠️ Mercado Livre e Amazon não entram (canais fora do Pós-venda). "Etiqueta vence em Nd"
   segue como aviso âmbar e NÃO conta.

### Esteira: a SAÚDE aparece na tela (29/12/2026, `20261339`)
Dono do processo: "não quero nada em sininho, quero que fique claro na tela para ver se
está com problema". Faixa de cinco sinais no quadro Da venda à entrega (Robôs · Avisos ·
Pago · Transportadora · Etiquetas; verde, laranja, vermelho) e o detalhe no clique
(`?saude=<seção>`).
```
carbo_esteira_saude()                 jsonb, só leitura, guarda `carbo_e_time_interno()`
lib/saudeEsteira.ts                   níveis e limites, PUROS (teste `src/test/esteira/saudeEsteira.test.ts`)
hooks/useSaudeEsteira.ts              2 min + foco; PGRST202 = faixa não aparece
components/esteira/SaudeDaEsteira.tsx a faixa e o diálogo
```
1. ⚠️ **Nada de sininho para isto** (decisão dele). Problema novo da transportadora se vê
   na faixa ("N sem tratamento · M hoje") e na lista "Registrados nos últimos 14 dias".
2. ⚠️ A função lê cada parte num bloco próprio: a que falha vai em `erros` e a tela mostra
   o erro NAQUELA parte. Os alarmes são os que os vigias já mantêm
   (`carbo_esteira_alarme_fonte`, `carbo_esteira_alarme`): vigia novo aparece sozinho, só
   falta o nome em `NOME_DO_ALARME`.
3. ⚠️ A coluna "Pago" NÃO é lida pela função: a tela conta do que já leu (`resumirPago`,
   parado = mais de 8 horas, `PAGO_PARADO_MIN`).
4. Limites de falha (medidos em 29/12): avisos do pedido 2% laranja, 5% vermelho; recompra
   e carrinho 25% e 40% (o normal da Meta é 10 a 15%). "Esperando" fica laranja com 10 ou
   mais há mais de um dia pelo mesmo motivo.
5. A régua de `estado` do problema é CÓPIA da `carbo_esteira_problemas_transp` (20261338).
6. Arquivos IDÊNTICOS em admin · mkt · atendimento. ⚠️ `DialogContent` só alarga com
   `sm:max-w-[…]`: `max-w-none` não vence o `sm:max-w-lg` do componente.

### ⚠️ 667 cards parados em "Etiqueta" já entregues: o espelho só via 500 (13/11/2026)
Não era a view: era de onde ela lê o "postado"/"entregue". O
`melhor-envio-envios` lia as 500 etiquetas MAIS RECENTES do ME (~5 dias), e
o `posted_at`/`delivered_at` de etiqueta mais velha nunca chegava ao espelho;
o `rastreio-sync` fazia `.limit(500)` SEM ordem na esteira e pegava os 60
primeiros — sempre o mesmo pedaço. Teto calado nas duas, a doença conhecida.
1. **Reconferência** (`melhor-envio-envios`): todo envio EM ABERTO no espelho
   que a listagem da rodada não trouxe é reconsultado pelo
   `/shipment/tracking` (lotes de 100, 300 por rodada, os de `atualizado_em`
   mais antigo primeiro — a fila RODA). Só PREENCHE carimbo, nunca apaga.
   `?ensaio=1` mostra o que mudaria.
2. **`rastreio-sync`**: lê todos os abertos dos últimos 60 dias (paginado,
   ordem estável) e prioriza quem nunca foi consultado, depois o
   `consultado_em` mais antigo.
3. ⚠️ Destravar move centenas de cards de uma vez: o freio (`20261153`
   BLOCO 1, `ignorado` para em_transito/saiu_entrega/entregue em card com
   etiqueta de > 3 dias) roda ANTES do deploy.
4. ⚠️ A view junta `rastreio_envios` só pelo código do BLING: card cujo código
   veio só do ME anda pelo `me.*` (o espelho), nunca pelo `rastreio_envios`.

### Melhor Envio — a etiqueta que nunca voltou para o Bling
Etiqueta comprada DIRETO no painel do Melhor Envio não volta para o Bling: o
card ficava em "NF emitida" com a encomenda já a caminho (79 pedidos assim). O
espelho `melhorenvio_envios` fecha o buraco, e a `bling2_esteira` passou a ler
dele — **sem tirar o Bling do lugar**: o Bling vence quando tem o dado, o ME
preenche o silêncio.

```
supabase/migrations/20260916000000_melhorenvio_envios.sql       espelho + envio vigente
supabase/migrations/20260918000000_melhorenvio_conciliacao.sql  as 4 portas (RECONSTITUÍDA)
supabase/migrations/20260919000000_esteira_ve_o_melhor_envio.sql  a view (RECONSTITUÍDA)
supabase/functions/_shared/melhorEnvioParse.ts                  puro, testado
```

1. **Sem vínculo, o card NÃO anda.** `melhorenvio_envio_vigente` casa por
   `bling_id`, e quem preenche é `carbo_melhorenvio_conciliar()` (cron 5 min,
   SQL puro). Envio `ambiguo`/`sem_match` fica invisível para a esteira — e não
   existe tela para resolver isso: mede-se por consulta.
2. **`melhorenvio_envio_vigente`, nunca a tabela crua.** Etiqueta cancelada e
   refeita gera `me_id` novo; sem a view, o envio cancelado moveria o card.
3. **`situacao = 'gerado'`, não `gerado_em is not null`.** Etiqueta vencida
   continua tendo `generated_at` e prometeria um envio que não vai acontecer.
4. ⚠️ **Fases 2 e 4 rodaram pelo SQL Editor e ficaram FORA do repositório** por
   um dia. Os arquivos `20260918`/`20260919` são reconstituição. SQL entregue no
   chat vira arquivo na MESMA tarefa — repo que não descreve a produção é a
   mesma doença do arquivo replicado que ninguém sabe que precisa ser copiado.
5. ⚠️ **`CREATE OR REPLACE VIEW` sem `WITH` APAGA as reloptions.** Ele aplica
   `AT_ReplaceRelOptions`, e lista vazia substitui. Foi assim que a
   `bling2_esteira` perdeu o `security_invoker = true` e passou a rodar com os
   privilégios do dono, RLS ignorada, com o `grant to authenticated` intacto —
   ou seja, lojista e licenciado (mesma tabela `profiles`) lendo a esteira
   inteira da Carbo pelo PostgREST. **Toda republicação de view repete a
   cláusula.** Confira com `select relname, reloptions from pg_class`.

⚠️ **E a REGRA IRMÃ, paga em 29/09/2026: escreva a view a partir do BANCO
(`pg_get_viewdef`), nunca da migração que a criou.** A `20261019` republicava
a `vendedor_estoque` copiada da `20260900` e levou
`42P16: cannot drop columns from view` — a definição viva era a da `20260915`,
com duas colunas a mais.

**O erro foi SORTE, não cuidado**, e é isso que importa: se as colunas tivessem
batido, o `create or replace` teria PASSADO e removido, calado, as duas coisas
que a `20260915` acrescentou e que quem escrevia não sabia que existiam —
`carbo_pode_ver_caixa(w.owner_id)` (o gate de quem enxerga qual caixa) e o
`with (security_invoker = false)`. Sem o gate, qualquer autenticado passaria a
ver a caixa de estoque de todo vendedor. Um vazamento inteiro, dentro de uma
migração cujo objetivo era esconder duas linhas zeradas.

É a MESMA lição do CHECK da `20260918` ("pergunte ao `pg_get_constraintdef`,
não à definição de nascimento"), e as duas custaram o mesmo tipo de engano:
afirmar o estado de produção a partir do repositório.

### ⚠️ `security_invoker` na esteira tem OUTRO lado: quem opera precisa ler
Fechar o vazamento da `bling2_esteira` (view sem `security_invoker` roda com os
privilégios do dono e ignora RLS) fez aparecer o problema oposto: as quatro
tabelas que ela lê — `bling2_orders`, `bling2_nfe`, `bling2_contacts`,
`bling2_lojas` — nasceram com leitura só para **admin/CEO/gestor**.

Sintoma: em qualquer outro perfil a esteira mostrava **tudo travado na primeira
coluna**. Não era a tela: a view voltava vazia, e a única coluna com card era a
"Pago", que vem de `ecommerce_aguardando_bling` (lê `ecommerce_orders`, aberta a
qualquer autenticado).

A correção (migração `20260936`) é política de leitura **somada**, com
`carbo_e_time_interno()` — policies de SELECT combinam com OR, então gestor não
perde nada. ⚠️ Voltar para `using (true)` reabriria o vazamento inteiro: o
portal de lojas e o de licenciados usam a MESMA tabela `profiles`.

⚠️ Continuam abertas a qualquer autenticado, e é a mesma família de furo:
`melhorenvio_envios`, `rastreio_envios`, `carbo_pedido_codigo`. Não foram
fechadas porque a página pública de rastreio pode ler daí — cliente sem
rastreio é pior que o vazamento. Medir a origem das leituras antes de fechar.

### Shopee — canal novo, e a esteira só anda até a etiqueta
`bling2_lojas.bling_id = 206191275`. O cadastro **não é cosmético**: é ele que
faz a ponte marcar `segmento = 'online'`.

1. **A Shopee não passa pelo Melhor Envio** (logística própria, SPX). O
   `rastreio-sync` corta o canal na `montarFila()` — sem isso o código entra na
   fila, não é encontrado e grava um erro no card de hora em hora, para sempre.
   Mesmo caso da Mandaê.
2. **Sem integração de plataforma, não há `ecommerce_orders` da Shopee** — o
   CTE `plataforma` não casa, `tem_status_da_plataforma` é falso e o card
   **para em "etiqueta"**: nada o leva a em trânsito ou entregue. Enquanto a
   integração não existir, esse avanço é manual.
3. **Pedido Shopee ainda não Atendido é invisível.** A coluna "Pago" vem de
   `ecommerce_aguardando_bling`, que lê a plataforma — e a Shopee não está lá.
4. ⚠️ **A `carbo_msg_fila` não filtra canal**: pedido Shopee entra na fila de
   WhatsApp como qualquer outro. A Shopee intermedia o contato do comprador —
   confira se o telefone é real antes de deixar um template ativo alcançar o
   canal.

### Bling 2 pode parar SEM deixar log — e o cron nem percebe
Aconteceu: 15 h de espelho parado, `pg_cron` marcando `succeeded` o tempo todo,
`bling2_sync_log` sem uma linha sequer no período. A causa foi
`bling2_integration.is_active = false` com UMA linha só na tabela.

1. **Sem integração ativa, a função desiste ANTES de abrir o log.** Por isso não
   há erro para ler: o silêncio é o sintoma. Comece o diagnóstico por
   `select is_active, expires_at from bling2_integration`, não pelo log.
2. ⚠️ **`bling2-auth` desativa a conexão antiga na ENTRADA do fluxo.** Uma
   reconexão iniciada em `/integracoes/bling2` e não concluída deixa exatamente
   este estado — desativada, sem nova no lugar. O sistema não distingue
   "reconectando" de "desconectado".
3. **Reativar a linha é o teste barato**: `update bling2_integration set
   is_active = true`. Se o `refresh_token` ainda valer (duram muito mais que as
   6 h do access token), o cron do minuto seguinte volta a logar. Se ele
   morreu, o `refreshToken` desativa de novo e diz o motivo no log — e aí só
   reconectando pelo OAuth até o fim.
4. **O `order_details` para junto e do mesmo jeito** (mudo, sem log). Depois de
   religar, confira `items is null or raw_detalhe is null`: sem `raw_detalhe`
   não há `nf_bling_id` e o pedido fica preso em "Confirmado". Ele drena 60 por
   rodada de 10 min — espere UMA rodada antes de concluir que não drenou.
⚠️ **E a causa que se REPETIA era a corrida de renovação** (medido em 22/10/2026):
quatro conexões, cada uma morta em 1–2 semanas, sempre logo DEPOIS de uma
renovação bem-sucedida (`updated_at` = a renovação, `is_active = false`). Duas
rodadas do `bling2-sync` no mesmo décimo de segundo renovaram com o MESMO
`refresh_token` (uso único): uma gravou o token novo, a outra levou
invalid_grant e DESATIVOU a conexão recém-renovada. Hoje quem perde espera,
relê e usa o token do vencedor, e só desativa com `.eq("refresh_token", o que
falhou)` — no `bling2-sync` E no `bling-sync` (que também renova o da filial ao
emitir). É a lição do ML (`20260986`) que faltava aplicar aqui.
5. **A fila de mensagens NÃO acumula rajada**: `carbo_msg_fila` é view do estado
   ATUAL, uma etapa por pedido. Pedido que andou três etapas na queda gera uma
   mensagem, não três — e `saiu_entrega` exige entrega em aberto.
6. ⚠️ **O alarme de `fontes_saude` é PASSIVO**: alguém precisa abrir a esteira.
   Para uma fonte que dispara WhatsApp, 15 h é muito — ligar isso no sininho
   continua pendente.

### Mercado Livre não tem telefone — e a esteira não avisa esses clientes
Medido: **91 de 93** pedidos do ML sem `cliente_fone` (97,8%). Amazon tem em
todos os 11; Nuvemshop, 3 de 397. Os poucos do ML que têm são exceções sem
motivo conhecido — o ML anonimiza o contato do comprador.

⚠️ A `carbo_msg_fila` exige `cliente_fone` não vazio, então esses pedidos
**saem da fila em silêncio**: andam na esteira, o card fica normal, e o cliente
não recebe aviso nenhum. São ~18% dos pedidos.

Consequência para quem lê o painel: **"avisos enviados" mede menos operação do
que parece** — praticamente só a loja própria. Buscar telefone no ML foi
descartado (não existe no dado).

✅ **A ausência JÁ é visível no card** (conferido em 31/08): o `EsteiraOnline`
mostra "sem telefone" em âmbar com `BellOff`, e essa checagem vem **antes** de
"sem aviso" — a ordem é a informação, porque as duas coisas têm a mesma cara e
causas opostas. O `ignorado` por marco zero é distinguido do `ignorado` por
telefone pelo prefixo do `motivo`. A face do card também escreve "sem telefone
na plataforma" em vez de deixar o campo vazio. Não refaça isso.

⚠️ O que **não** existe é o TAMANHO do buraco num lugar só: para saber quantos
por cento da operação não pode ser avisada, é consulta, não tela — e enquanto
for consulta, ninguém olha. Se um dia o painel ganhar um número de "avisos
enviados", ele precisa vir ao lado de "não avisáveis", senão vira a mesma
doença do relatório que só sabe concordar consigo mesmo.

### Cadência das automações — a esteira dispara mensagem, então ela é ao vivo
Enquanto a esteira era painel para olhar, meia hora de atraso não custava nada.
Desde que cada mudança de etapa manda WhatsApp para o cliente, custa: "saiu para
entrega" chegando 40 min depois é pior que não chegar. E o atraso nunca foi de
um job — era a **soma de filas em série**, que ninguém mede.

```
bling2-sync-incremental      * * * * *        orders_recente + nfe_recente
bling2-order-details-10min   3-59/10 * * * *  order_details  ← sem ele não há NF
bling2-bridge                */2 * * * *      SQL puro, banco→banco
ecommerce-sync-5min          */5 * * * *      envio/entrega da plataforma
rastreio-sync-5min           */5 * * * *      rede de segurança do webhook
nuvemshop-carrinhos-15min    4-59/15 * * * *  checkouts abandonados
kanban-n8n-1min              * * * * *        Evolution: recompra e carrinho
whatsapp-meta-1min           * * * * *        Meta oficial: as seis da esteira
bling2-nfe-recheck-20min     7-59/20 * * * *  nota cancelada some da listagem
melhor-envio-envios-15min    6-59/15 * * * *  espelho das etiquetas do painel
melhorenvio-conciliar-5min   */5 * * * *      SQL puro — sem vínculo, card parado
ml-token-refresh-30min       9-59/30 * * * *  token do ML, independente do sync
ml-estoque-full-15min        11-59/15 * * * * espelho do Fulfillment do ML
```

⚠️ **O `ml-estoque-full` nasceu de hora em hora e virou 15 min** (`20260993`),
a pedido do dono do processo. E a lição não é o número: **"ao vivo" são DUAS
coisas**, e acelerar só uma piora.

```
o CRON busca no ML          ← o que torna o dado FRESCO
a TELA relê o nosso banco   ← o que faz o número MUDAR sozinho
```

Acelerar só a tela dá sensação de tempo real sobre um número de uma hora atrás
— pior que não acelerar nada, porque a pessoa passa a confiar mais num dado que
não melhorou. O `useMlFull.ts` ganhou `refetchInterval` de 1 min na MESMA tarefa.

⚠️ **Leitura pela metade NÃO apaga a cópia do Full** (28/12/2026: a tela
amanheceu vazia, "nunca sincronizado"). O `ml-estoque-full` pulava calado o
lote de `/items?ids=` que não respondia e, no fim, apagava tudo o que "não veio
nesta rodada" — com os detalhes falhando, a cópia inteira. Hoje só tira anúncio
quando a rodada leu TUDO (`rodadaCompleta`, `_shared/mlEstoqueFull.ts`, teste
`src/test/ml/estoqueFull.test.ts`): nenhum lote sem resposta, nenhum anúncio
recusado (404 é anúncio encerrado e não conta), lista não cortada. Senão a
cópia anterior FICA com a hora antiga, o motivo vai para
`ml_accounts.last_error` e a resposta traz `completa: false` + `amostra`.
Medir: `supabase/consultas/ml_full_estoque_vazio.sql`. ⚠️ Espelho que APAGA o
que não veio só pode apagar com a leitura provadamente inteira.
⚠️ **A causa era o Mercado Livre ter DESLIGADO o `/items?ids=`** (`410 Gone`
para qualquer chamada, com e sem token, medido em 28/12/2026; `/users?ids=`
vai junto). O substituto é `/items/bulk?ids=` (o `code` de cada elemento virou
`status_code`). A documentação do ML recusa leitura daqui (403), então o
formato NÃO foi lido na fonte: `entradaDoLote` aceita os dois nomes e, se o
endereço em lote responder 404/410/400/405 (`enderecoNaoExiste`), a rodada
segue um a um por `/items/{id}`. A resposta do robô diz por onde leu
(`via: bulk | unitario`). Endereço de API de terceiro que some devolve erro
PERMANENTE: não é para tentar de novo, é para trocar de caminho e dizer qual.

⚠️ **O limiar de "espelho velho" vai JUNTO com o agendamento.** Ele era 3 h,
calibrado para o cron de 1 h; mantido, a tela levaria duas horas e meia para
acusar um espelho parado. Hoje é 45 min. Mudou a cadência, mude o limiar — é a
mesma doença dos comentários de cron que já não valem.

⚠️ **Esta tabela é PARCIAL.** A grade real tinha **29 jobs** em 21/09/2026 —
`select jobid, jobname, schedule, active from cron.job order by jobname`. Dois
que faltavam e importam: **`bling-sync-morning 0 10 * * *` e
`bling-sync-afternoon 0 16 * * *`** — o Bling 1 sincroniza **duas vezes por
dia**, então toda NF de ML que chega pela matriz tem até 6 h de atraso.

⚠️ **Minuto ÍMPAR e fora da grade cheia** para job novo. Ocupados hoje: `:00` e
todos os **pares** (`bling2-bridge` é `*/2`), `:05` e múltiplos (os três `*/5`),
`:03` order_details, `:04` carrinhos, `:06` melhor-envio, `:07` nfe_recheck,
`:08` deduz-estoque. Empilhar não dá erro — dá dois picos que ninguém liga a nada.

⚠️ **O carrinho é de 15 min, não de 1.** A menor janela dessa pipeline é de 60
min; sincronizar de minuto em minuto só gastaria cota de API relendo carrinho
que não mudou, e 15 min sobre uma janela de 60 não muda nada para quem recebe.
Minuto :04 para não empilhar com o `order_details` (:03) nem com o `nfe_recheck`
(:07).

⚠️ **`order_details` é fase separada e não pode entrar no job de 1 min.** Ela é
uma chamada de API por pedido (teto 60, ~70 s); em cada minuto as rodadas se
atropelariam e dobrariam as chamadas ao Bling. E ela é indispensável: a listagem
não traz `raw_detalhe`, e sem ele não existe `nf_bling_id` — a nota chega ao
espelho órfã e o pedido fica preso em "Confirmado". Rodava 1×/dia e ninguém
tinha ligado uma coisa à outra.

⚠️ Comentários de migrações antigas explicam horários que **não valem mais**
(a `20260838` justifica ":15 e :45" para não colidir com o `bling-nfe-sync` do
minuto :00). O raciocínio era correto na época; a grade acima é a atual. Ao
mudar agendamento, marque a migração antiga como superada em vez de deixar duas
explicações vivas.

### WhatsApp: a esteira vai pela Meta, o comercial fica na Evolution
O transporte é propriedade da **etapa** (`carbo_msg_templates.canal_envio`), não
do sistema. As seis da esteira (`confirmado`, `nf_emitida`, `etiqueta`,
`em_transito`, `saiu_entrega`, `entregue`) vão pela Cloud API oficial; recompra
e os três passos do carrinho seguem na Evolution, pelo n8n.

```
WABA ID          1777955220017913   gestão de templates
Phone Number ID  1255756280958635   ENVIO   ⚠️ os dois NÃO se trocam
Graph API        v25.0 · pt_BR · categoria UTILITY
```

1. **A redação sai do nosso banco.** Aprovado o template, o texto é o da Meta.
   `carbo_msg_templates.texto` vira espelho de conferência nas etapas `meta` —
   editar na tela não muda o que sai. Sem isso a tela mostra uma coisa e o
   cliente recebe outra, que é a doença do `quotePdf.ts` no `mkt`.
2. ⚠️ **"Variável vazia apaga a linha" MORREU.** Era boa no texto livre; a Meta
   recusa parâmetro vazio (132000) e não aceita `\n`, tab ou 4+ espaços
   (132007). A substituta é `meta_variaveis`: com `fallback` manda a reserva,
   **sem `fallback` SEGURA o envio** até o dado existir. O padrão é o seguro.
   `rastreio` não tem fallback — botão apontando para URL sem código é pior que
   esperar dez minutos.
3. **O botão é POSICIONAL mesmo com o corpo nomeado** (`index: "0"`), e o
   parâmetro é só o **sufixo** do código, nunca a URL inteira.
4. ⚠️ **O PDF da NF não vai mais junto.** Os seis foram aprovados com
   `header: null`, e header se declara na APROVAÇÃO. Recuperar isso é template
   novo com header DOCUMENT e fila de aprovação de novo.
5. **`meta_status` é TRAVA, não informação.** A fila não entrega etapa `meta`
   sem `APPROVED` — ligar `ativo` cedo produz nada, em vez de uma rajada de
   132001. Mesmo padrão do "ausência FECHA" do `CRON_SECRET`.
6. **O envio vai DIRETO para o Graph API**, sem passar pelo n8n: o ganho da API
   oficial é o `wamid` e o webhook `sent → delivered → read → failed`. Pelo n8n
   o wamid fica lá e "enviado" continua significando "o POST foi aceito" — o
   mesmo sinal fraco do `pg_cron` marcando `succeeded`.
7. **O status só ANDA** (`carbo_msg_status_meta`). A Meta reentrega e não
   garante ordem; um `delivered` atrasado não pode rebaixar um `read`. `failed`
   é a única exceção, e mesmo ela não vence uma entrega já registrada.
8. **Guarde o `wa_id` que a Meta devolve**, não só o número que mandamos: no
   Brasil o 9º dígito varia por DDD e por idade do cadastro.

### Conversas do WhatsApp — a tela é o único lugar onde elas existem
Número da **Cloud API não aparece na Caixa de Entrada do Meta Business Suite**
(aquela tela só aceita número do aplicativo WhatsApp Business), e a Cloud API
**não tem endpoint de histórico**. O que o webhook não gravar existe só no
celular do cliente.

```
carbo_wa_mensagens    o conteúdo, por wamid
carbo_wa_conversas    a mensagem já ligada ao pedido de que trata
apps/atendimento/src/lib/conversas.ts      as REGRAS (puras)
apps/atendimento/src/hooks/useConversas.ts só IO
apps/atendimento/src/pages/Conversas.tsx   /conversas
supabase/functions/whatsapp-responder      texto livre, chamado pelo NAVEGADOR
```

⚠️ **Mora num app SÓ, desde 28/08/2026.** Estava replicada em `admin` e `ops`
(duas cópias idênticas) e foi movida inteira para o `apps/atendimento` — página,
hook e lib. Não é mais arquivo replicado, e não deve voltar a ser: quem atende
tem o app dele.

⚠️ `FUNCTIONS_URL` precisa existir no `client.ts` do app que hospedar a tela. O
`useConversas` o usa para foto, documento e áudio: `functions.invoke` serializa
o corpo como JSON e o `FormData` chegaria vazio do outro lado.

1. **A janela de 24 h é a regra central**, não um detalhe: texto livre só passa
   enquanto ela está aberta, e ela abre quando o **cliente** escreve. Fechada, a
   Meta recusa com 131047 e nenhum dos seis templates da esteira serve para
   responder dúvida. Por isso o relógio aparece em cada linha da lista, e o
   campo de resposta **some** quando fecha — deixá-lo ali para falhar no clique
   faria a pessoa escrever a resposta inteira antes de descobrir.
2. **Agrupa por `wa_id`, não por pedido.** A janela é da PESSOA: quem tem dois
   pedidos abertos tem uma conversa só.
3. **`vinculo_exato` não é enfeite.** O pedido vem do `context.id` da resposta
   (exato) ou, na falta, do último aviso enviado àquele número (aproximado).
   Aproximação que se passa por certeza é como alguém responde sobre o pedido
   errado.
4. **Só grava o que SAIU.** Tentativa que falhou não vira balão na tela — quem
   atende responderia como se já tivesse dito aquilo.
5. **`whatsapp-responder` sobe SEM `--no-verify-jwt`**, como a
   `evolution-instancia`: quem chama é gente logada. E confere `interface
   interna` no perfil — sem isso um lojista logado escreveria pelo número da
   CarboZé, porque o portal usa a MESMA tabela `profiles`.
6. ⚠️ **No Ops o arquivo é `pages/Conversas.tsx`, não `pages/logistica/`.** A
   rota é `/logistica/conversas` e o resto da logística mora naquela pasta, o
   que torna o engano natural — e ele custou meio dia: três commits foram
   copiados para um `pages/logistica/Conversas.tsx` que **ninguém importa**,
   enquanto a tela viva seguia com a versão antiga. Não deu erro em lugar
   nenhum: o app compila, builda e sobe, mostrando código de ontem. Confira o
   import do `App.tsx` antes de copiar, sempre.
7. **Recado interno mora em OUTRA TABELA** (`carbo_wa_notas`), não numa coluna
   `interna` em `carbo_wa_mensagens`. É isso — e não a cor âmbar na tela — que
   garante que ele nunca chegue ao cliente: nenhum caminho de envio lê essa
   tabela, então não há SELECT futuro que possa esquecer o filtro. Ele também
   funciona com a janela FECHADA, que é quando anotar mais importa.
8. **Status: DOIS calculados, DOIS clicados.** `aberto` e `em_atendimento` saem
   de quem falou por último (`statusEfetivo`, em `lib/conversas.ts`); só
   `aguardando` e `resolvido` são decisão humana, e os dois REABREM quando o
   cliente escreve depois. Dar botão para os dois primeiros criaria a doença
   conhecida dessas ferramentas — status manual brigando com a realidade, e
   fila em que ninguém confia. ⚠️ Aviso automático da esteira NÃO conta como
   atendimento: sem essa distinção toda conversa que recebeu "nota fiscal
   emitida" apareceria como "em atendimento" sem ninguém ter atendido.
9. **Reabertura é DITA na tela** (`foiReaberta` → faixa âmbar). Reabrir em
   silêncio faz quem marcou resolvido achar que o sistema desfez o trabalho
   dele — o comportamento está certo, o que faltava era o motivo aparecer.
10. **Etiqueta é TABELA** (`carbo_wa_tags` + `carbo_wa_conversa_tag`), com cor
   de paleta fechada. Texto livre viraria "orçamento", "Orçamento" e "orcamento"
   na mesma semana e o filtro passaria a mentir; enum exigiria migração por tag
   nova, e aí ninguém cria tag. Desative, nunca apague.
11. ⚠️ **`carbo_e_time_interno()`** guarda `carbo_wa_mensagens` e
   `carbo_wa_contatos`. A lista de interfaces é a mesma do `notify_time_interno`
   — duas listas divergem, e divergir aqui ABRE acesso em vez de fechar.

### ⚠️ MEDIR A TELA COMO O USUÁRIO LOGADO: sob RLS o índice por expressão não vale (17/11/2026)
O quadro de **Recuperação de carrinho** apareceu ZERADO (7 colunas, "0 sem telefone")
enquanto a régua enviava centenas de mensagens/dia e a view tinha 1.720 carrinhos.
`explain analyze` COMO `authenticated`: **17.861 ms** na `carbo_carrinho_pipeline`
contra o limite de **8 s** da API — a tela recebia erro e o hook o devolvia como lista
vazia (`data: carrinhos = []`).
1. ⚠️ **Com RLS, o Postgres só usa em índice condição LEAKPROOF**, e `lower`, `trim`,
   `regexp_replace` não são. Os índices por expressão da `20261156` (e-mail/telefone da
   "mesma pessoa") só valem para service role e dono — foi com o dono que eu os medi
   (a fila 14 s → 1,5 s), e a TELA nunca foi medida. Cada um dos 6 subplans voltou ao
   índice de data (`Rows Removed by Filter: 600+`) × ~1.500 carrinhos. Reproduzido num
   Postgres 16 local: 6 ms como dono, 726 ms sob RLS. **Toda otimização de view lida pela
   tela se mede como `authenticated`** (BLOCO 10 de `supabase/consultas/carrinho_raio_x.sql`:
   o `sub` do usuário é buscado ANTES do `set local role`, que não lê `auth.users`).
2. ⚠️ **View do dono por cima de view `security_invoker` NÃO escapa da RLS** (testado: o
   plano segue com o filtro da policy). Função `SECURITY DEFINER` escapa.
3. `20261167`: a tela lê por `carbo_carrinho_quadro(de, ate)` (jsonb em páginas, ordem
   estável, guarda `carbo_e_time_interno()` que LEVANTA 42501 — nunca devolve vazio) e o
   "na fila" de Mensagens ao cliente por `carbo_msg_fila_contar()` (contar a fila como
   usuário passava pelos três ramos de carrinho e aparecia como 0). A função LÊ a view
   viva: a regra do carrinho continua num lugar só. A view e a `carbo_msg_fila` NÃO foram
   tocadas (elas decidem quem recebe WhatsApp). Front sem a função cai na view.
4. ⚠️ **Falha de leitura APARECE**: o quadro de carrinho agora mostra o erro. Hook com
   `data = []` por padrão e sem `error` é o "falha vira nada" de sempre.
5. ⚠️ **Pendente, medido**: ~15–20% das mensagens de carrinho saem `falhou` (16/11: 28 de
   ~190). O motivo está em `carbo_msg_envios.resposta` — ainda não lido.

### Vigia das FONTES da esteira + medição das telas (17/11/2026)
`20261168`, `carbo_esteira_vigiar_fontes()` (cron `carbo-esteira-vigiar-fontes-10min`, 9-59/10):
irmão do vigia do robô (`20261159`), avisa SÓ o TI (1×/h enquanto durar, 1× "normalizada").
Cobre o que o `pg_cron` marca `succeeded` mesmo falhando: rastreio (mudo > 20 min, HTTP ≠ 200,
ou 3 rodadas seguidas com `parou_por_tempo`), sync do carrinho (robô sem resposta > 45 min ou HTTP ≠ 200 —
`20261233`; pela data da tabela dava alarme falso com a loja sem carrinho), fila
estourando o tempo (≥ 3 em 30 min), `whatsapp-meta` mudo (> 10 min), taxa de `falhou` > 40% com
≥ 30 envios em 2 h (o normal é 10–15%: 131049/131026/130472 são decisão da Meta), `ecommerce-sync`
e a conexão do Bling 2. Lê `net._http_response`, nunca `cron.job_run_details`.
1. ⚠️ **Sem evidência não alarma**: tabela do pg_net vazia ⇒ nenhuma verificação de "não responde".
2. ⚠️ **O `whatsapp-meta` tem DUAS respostas normais**: a rodada (`segurados`/`enviados`) e a fila
   VAZIA (`nada a avisar pela Meta`, linha 388) — só a primeira daria alarme toda madrugada. O teste
   local pegou isso. Mudou o corpo de resposta de uma função vigiada, mude o vigia.
3. ⚠️ **`a or b` em plpgsql NÃO garante curto-circuito**: `not found or r.created < …` lê `r` sem
   preenchimento, dá erro, e o bloco `exception when others` o engole — o alarme sumiria calado.
4. `supabase/consultas/esteira_como_usuario.sql` mede CADA leitura da tela como `authenticated` com
   o limite de 8 s (medido em 17/11: todas ok, a mais lenta é a coluna "Pago", 1,8 s para 24 linhas).
   Rode de tempos em tempos e ao mexer em view lida pela tela.

### ⚠️ A coluna "Pago" era produto cartesiano: pedidos × pedidos do Bling (17/11/2026)
`ecommerce_aguardando_bling` levava 2,3 s para 24 linhas (como usuário). Plano:
`Nested Loop Anti Join … Rows Removed by Join Filter: 6.403.254` (3.041 pedidos × 3.875 do Bling 2).
A causa era UM `NOT EXISTS` com `OR` dentro (`numero_loja = pedido OR (PayT E transação ∈ array)`):
com `OR` o Postgres não faz join por hash e compara tudo contra tudo. Local, mesmos dados:
1× 221 ms → 15 ms · 10× 12,5 s → 281 ms · 100× (horas) → 2,1 s. `20261169`.
1. ⚠️ **`NOT (A OR B)` escreve-se `NOT A AND NOT B`**, cada um por IGUALDADE; `NOT EXISTS` por chave
   vira hash anti join. Filtro que só depende da CHAVE do agrupamento (o número do pedido) entra
   ANTES do `group by`: o grupo entra ou sai inteiro, e o agrupamento pesado roda só sobre o que
   ainda espera o Bling (24 de 3.041).
2. ⚠️ **`array && array` NÃO usa hash**: a 1ª versão cruzava as transações do pedido com um array de
   ~50 mil do Bling e gastou 8 s de 10 só nesse filtro (o plano mostrava os nós de baixo em < 1 s e
   o `Hash Right Join` do topo em 8 s). "Alguma transação do pedido está no Bling" é um JOIN das
   linhas do pedido com o conjunto de transações — o array do pedido deixou de existir. Meça com
   `explain (analyze, timing on)` e olhe o nó que gasta o tempo PRÓPRIO, não só o total.
3. ⚠️ **A identidade continua sem filtro de status** (a lição da `20260975`): o conjunto PayT lê
   todas as linhas do pedido, canceladas inclusive.
4. ⚠️ A migração confere o texto vivo (tolerando `public.`), guarda o antes em `carbo_backup_viewdef`,
   escreve a view por inteiro com nomes qualificados e ABORTA se a impressão digital de TODAS as
   colunas (menos `minutos_parado`, que anda com o relógio) mudar. Testada em 21 sorteios de dados
   sintéticos + bordas (Bling vazio, `order_id` nulo, PayT com 2 transações por carrinho).
5. ⚠️ **Teste de equivalência: não compare `minutos_parado`** — ele depende de `now()` e faz toda
   linha parecer diferente (me custou uma falsa discrepância de 42 linhas).

### ⚠️ O timeout do cron tem de ser MAIOR que o orçamento do robô (17/11/2026)
68 respostas do pg_net sem código HTTP em 24 h (`status_code is null`). Duas famílias:
1. **`HTTP … 60000` (~14)** nos minutos do `rastreio-sync-5min` (:05, :10, :20…) e do
   `melhor-envio-envios-15min` (:06, :21, :36): as `20261164–66` tiraram a cota e os dois
   passaram a rodar até 100 s, mas os crons seguiam esperando 60 s. A resposta se PERDE — e
   é nela que vêm `fila_aberta` e `reconferencia` — e o vigia das fontes confundiria isso com
   "rastreio mudo". `20261170` leva os dois a 150 s (`cron.alter_job` com `replace` no texto
   vivo: só o número muda, o comando leva o `CRON_SECRET`). ⚠️ Robô novo com orçamento de tempo:
   o `timeout_milliseconds` do cron nasce MAIOR, na mesma migração. ⚠️ O `bling2-order-details`
   não entra: o `bling2-auto-sync` devolve 202 e trabalha em `EdgeRuntime.waitUntil`.
2. **`DNS time: 5000/60000` (~50)**, quase todos em :00/:15/:30/:45: o pg_net nem resolveu o
   nome da função — não é lentidão dela. É rajada: no quarto de hora disparam muitos jobs HTTP
   juntos. Não se conserta no pg_net; espalha-se o minuto dos jobs (a regra do "minuto ímpar").
3. ⚠️ Migração que só ajusta TEMPO não aborta quando o job não é o esperado: WARNING e segue
   (uma migração que aborta TRAVA as seguintes). Só aborta se o comando reescrito perder o
   segredo ou a URL.
4. ⚠️ **Job HTTP SEM `timeout_milliseconds` no comando vale 5 s** (padrão do `net.http_post`):
   `bling-nfe-sync` (:00) e `vindi-sync-15min` (:00/:15/:30/:45) eram os ~50 `Timeout of 5000 ms`
   do pg_net (`20261171`: 150 s e 60 s, acrescentados ao texto vivo depois do `body :=`). O
   timeout só decide até quando o cron ESPERA a resposta; a função roda do mesmo jeito. Job com
   `url` nulo em `cron.job` é SQL puro e não entra. Job HTTP novo nasce com timeout explícito.
   ⚠️ `vindi-sync` não está na lista `dep` do deploy — nunca sobe pelo push.

### Pós-venda (ex-Pendências de entrega) — TODO pedido, semana a semana (17/11/2026)
`atendimento…/pos-venda` (o `/pendencias` antigo redireciona), `carbo_posvenda(de, ate, corte)`
(`20261172`). Pedido do dono do processo: todo pedido aparece, MESMO entregue ("depois de
entregue pode ter problema também"), MENOS o ML Full (logística e pós-venda são do Mercado
Livre); navegar SEMANA A SEMANA (domingo a sábado) pelas setas ‹ semana › (sem faixa de chips: o dono do processo recusou), nas duas abas (antes/a partir de
06/11), com Mês e Período como alternativa.
1. ⚠️ **Full = cadastro**: ramo do Bling 1 cuja loja tem `bling_lojas.plataforma_fatura`, nunca
   `canal = 'ML Full'` (texto do cadastro).
2. ⚠️ **O julgamento de problema é CÓPIA da `carbo_entrega_pendencias`** (20261154), que continua
   no banco e a tela não usa mais. Mudou a régua, mude nas duas.
3. O rastreio casa pelo código do Bling OU pelo da transportadora (o do ME) — antes, card cujo
   código veio só do ME não tinha previsão nem "problema na transportadora" (P7).
4. **O período é a página**: a função devolve o período (teto 400 dias) + o resumo do histórico
   (selo das abas = problemas sem trato final; `semanas` = onde estão, para a faixa marcar).
   Medido local: 500 mil pedidos, uma semana com 8,7 mil = 2,5 s. Estado na URL
   (`?aba&modo&de&ate&status&problema&tratativa&canal&busca&pedido`).
5. A semana que atravessa o corte aparece nas duas abas, cada uma com a sua parte.
6. **CASOS com roteiro do CDC** (`20261173`, pedido do dono do processo): no pedido aberto escolhe-se o
   TIPO (faltante, avaria, defeito, produto errado, arrependimento, entregue e não recebido, atraso,
   devolvido ao remetente, outro) e o roteiro guia passo a passo até o desfecho (troca, reenvio,
   reembolso parcial/integral, recusa justificada). Roteiros em `apps/atendimento/src/lib/posvendaCasos.ts`
   (PURO, testado em `src/test/posvenda/casos.test.ts`: todo passo alcançável, todo caminho termina);
   tela em `components/posvenda/CasoPosVenda.tsx`; modo "Casos abertos" (`?modo=casos`) lista os de
   qualquer data. ⚠️ O banco NÃO conhece a árvore: guarda caso + passo + histórico
   (`carbo_posvenda_casos`/`_caso_hist`, escrita só pelas funções `carbo_posvenda_caso_*`, que recusam
   resposta a passo que outra pessoa já respondeu). ⚠️ NUNCA renomeie id de passo/tipo já usado (caso
   parado nele perderia o passo). ⚠️ Desfecho novo: CHECK da tabela + de-para do gatilho
   `trg_posvenda_caso_trato` + `DESFECHOS` no código (o teste compara código × lista do banco).
   ⚠️ O caso MANTÉM a `carbo_entrega_trato` (aberto ⇒ em_contato; encerrado ⇒ reembolsado/resolvido/
   sem_solucao), que é o que a Esteira lê para "Tratados"; a observação escrita à mão não é tocada.
   ⚠️ "Arrependimento: produto aberto sem defeito ⇒ recusa" segue o fluxo do dono do processo
   (consumível aberto não volta à venda) — o art. 49 não traz essa exceção por escrito.
7. **Reclamação do WhatsApp na linha + Painel do pós-venda** (`20261174`, pedido do dono do
   processo: "se o cliente reclamar lá, a linha já fica sinalizada"). `carbo_posvenda_reclamacoes`
   (interna) junta as mensagens do cliente com assunto do grupo `reclamacao` (a MESMA
   classificação do painel do atendimento, `carbo_wa_assuntos_janela`) ao pedido pela chave do
   telefone (`carbo_fone_chave`), escolhendo o pedido mais recente ANTES da mensagem; o que não
   casa conta como "sem pedido". ⚠️ `pendente` = reclamou e não há caso aberto, ou o último caso
   foi cancelado, ou foi encerrado ANTES da última reclamação (voltou a reclamar).
   - `carbo_posvenda` ganhou `p_so_casos` e `p_pedido` (abre UM pedido fora do período — o diálogo
     de "Casos abertos" e os links do painel); a assinatura de 4 argumentos foi APAGADA (sobrecarga
     = `function is not unique`). Filtro `?reclamou=todas|pendente` na tela.
   - No caso, os tipos que casam com o assunto da reclamação vêm primeiro (`TIPO_DO_ASSUNTO` em
     `posvendaCasos.ts`). Assunto novo de reclamação: mapear ali, senão não sugere nada.
   - Conversas: cartão "Pós-venda" no painel lateral (`carbo_posvenda_do_cliente`, pedidos do
     telefone com o caso de cada um).
   - `/pos-venda/acompanhamento` (`carbo_posvenda_painel(de, ate, corte)`, jsonb, agregado no
     banco): casos abertos/vencidos agora, abertos e encerrados no período, tempo até resolver
     (mediana/p90), no prazo de 30 dias (só vícios: faltante, avaria, defeito, errado — a MESMA
     lista do `prazoDias`), reembolsado, casos por tipo × desfecho, reclamações por assunto,
     reclamações SEM caso (a lista de trabalho) e quem tratou. Mês ou período na URL.
8. **O REEMBOLSO passa pelo Financeiro** (`20261175`, pedido do dono do processo: "o atendente não
   pode fazer reembolso"). Todo reembolso do roteiro são TRÊS passos (`reembolso()` em
   `posvendaCasos.ts`): `reembolso_<tipo>` (o atendente pede: valor, Pix/estorno/transferência e os
   dados) → `reembolso_<tipo>_financeiro` (o caso ESPERA; sem opções) → `reembolso_<tipo>_comprovante`
   (o atendente manda o comprovante ao cliente — "Enviar pelo WhatsApp" sobe o arquivo pela
   `whatsapp-midia`, ou "Já enviei por outro meio" — e só aí o caso encerra como reembolso).
   `carbo_posvenda_reembolsos` + `carbo_posvenda_reembolso_solicitar` (Atendimento) /
   `_pagar` (Finanças, comprovante OBRIGATÓRIO no bucket privado `posvenda-comprovantes`, pasta do
   reembolso) / `_devolver` (Finanças, motivo; desfaz o passo de pedir). Tela do Financeiro:
   `finance…/reembolsos` (`carbo_posvenda_reembolsos_lista`, jsonb paginada).
   ⚠️ O banco não conhece a árvore: o código diz no pedido onde o caso espera (`passo_aguarda`) e para
   onde vai quando pago (`passo_depois`). Os ids são CONTRATO — não renomeie.
   ⚠️ Com pedido esperando o Financeiro, `responder`/`encerrar` recusam; "Voltar passo" CANCELA o pedido
   não pago; o pagamento (`opcao = pago_financeiro`) não se desfaz pelo Atendimento.
   ⚠️ Avisos: `posvenda_reembolso` (quem tem `carbo_financas`, aba "financas") e
   `posvenda_reembolso_pago`/`_devolvido` (quem pediu). O clique vai a `finance…/reembolsos?reembolso=`
   ou `atendimento…/pos-venda?pedido=` — nos OITO `NotificationBell` e no `destino()` do `carbo-push`.
   ⚠️ O Finanças é **finance**.carbohub.com.br (não "financas").
   Teste ponta a ponta: `supabase/consultas/posvenda_teste_reembolso.sql` (pedido e reclamação
   FICTÍCIOS, bling_id -9900000000001, telefone com DDD 00; BLOCO 1 cria/reseta, BLOCO 2 apaga).
8b. **Compensação / reembolso avulso** (`20261272`, 12/12/2026, pedido do dono do processo: o
   cliente comprou pelo link sem o desconto e o reembolso foi feito por fora, sem onde anotar).
   Tipo `compensacao`: motivo (sem desconto/cupom, cobrado a mais, compensação, outro) → "já foi
   feito?" → NÃO segue o reembolso do Financeiro (os 3 passos); SIM registra valor, forma e quem
   fez e encerra com o desfecho PRÓPRIO `reembolso_fora` ("Reembolso feito por fora"), que vira
   `reembolsado` na tratativa e soma no "reembolsado" do painel. ⚠️ Nunca `reembolso_parcial`
   fora do passo do comprovante (o teste garante): reembolso que o Financeiro não pagou não se
   passa por um que pagou.
   **E entra na fila do Financeiro** (`20261273`, 14/12/2026): gatilho
   `trg_posvenda_reembolso_fora` no caso cria a linha `status = 'fora_do_fluxo'`
   em `carbo_posvenda_reembolsos` (valor do caso; `forma`/`quem`/`quando` dos campos
   do passo `registrar` — ids são CONTRATO, o teste confere) e avisa o Financeiro
   (`posvenda_reembolso_fora`); "Voltar passo" a cancela. Finanças → Reembolsos →
   aba "Feitos por fora": o Financeiro só CONFERE (`carbo_posvenda_reembolso_conferir`),
   nunca vira 'pago' (o CHECK `pago_coerente` exige comprovante do Financeiro). ⚠️ Erro
   ao criar a linha DERRUBA o registro do caso; só o aviso é melhor-esforço.

8c. **Estorno na PayT continua MANUAL** (decisão do dono do processo, 29/12/2026): a PayT
   não aceita pedido de estorno pelo sistema e o caso NÃO fecha sozinho quando ela avisa o
   estorno. Quem fecha o caso parado em "enviar comprovante" é a pessoa ("Já enviei por
   outro meio"). O passo de pedir o reembolso mostra o PRAZO da PayT quando o pedido é dela
   (`lib/posvendaReembolso.ts`, teste `reembolsoPayt.test.ts`): Pix 89 dias e cartão 180
   dias depois da compra; passado o do cartão, "o reembolso é feito por fora". Só aviso.
   ⚠️ A página para o cliente digitar a própria chave Pix (seção 5 do documento) NÃO
   será feita, por decisão do dono do processo em 29/12/2026: a chave é pedida na
   conversa e o atendente a copia para o pedido de reembolso. Não propor de novo.

9. **Fluxogramas** (`docs/posvenda/fluxos/*.png`, 17/11/2026, pedido do dono do processo): um por
   tipo de caso + visão geral + reembolso, GERADOS do `posvendaCasos.ts` por
   `node docs/posvenda/gerar-fluxos.mjs` (graphviz). ⚠️ Roteiro mudou ⇒ rode de novo na MESMA tarefa;
   o gerador recusa passo que ficou fora do desenho. O arrependimento ganhou "Pedir fotos" antes de
   julgar o lacre e "Reembolso ou troca?" depois de conferir — como no diagrama do dono do processo.
   **O PowerPoint** (`docs/posvenda/fluxos-pos-venda.pptx`, 18/11/2026): um slide por fluxo, SEM
   rolagem, em colunas de cima para baixo; o que se repete vira conector CLICÁVEL "→ pág. N"
   (o reembolso tem slide próprio; "vira caso de X" aponta o slide de X). Gerado do MESMO arquivo por
   `node docs/posvenda/gerar-pptx.mjs` (graphviz mede, pptxgenjs desenha formas editáveis; `npm ci`
   em `docs/posvenda`). Fluxo que não cabe é dividido em `PARTES` (Defeito 2, Arrependimento 3).
   ⚠️ A seta casa com a nossa pelo `id` da aresta, nunca pela ordem do json: na ordem, o "Não" ia
   para a seta do "Sim". Passo novo num fluxo dividido: ponha-o numa das `PARTES` (o gerador
   RECUSA passo que não está em nenhuma).
   **Os fluxos DENTRO dos apps** (18/11/2026): `atendimento…/pos-venda/fluxos` (menu, "Fluxos" ao
   abrir caso e "Ver o fluxo deste caso" no ⋯ do caso → `?tipo=`) e `finance…/reembolsos/fluxos`
   (botão "Fluxo do reembolso"). `pages/FluxosPosVenda.tsx` e `lib/fluxosPosVenda.ts` são
   IDÊNTICOS nos dois apps: um JPG por slide em `public/fluxos-posvenda/`, os conectores "→ pág. N"
   viram `<Link>` por cima da imagem (`?pagina=N`, setas do teclado), e o .pptx para baixar.
   ⚠️ Tudo GERADO: `node docs/posvenda/gerar-pptx.mjs && node docs/posvenda/publicar-nos-apps.mjs`
   (soffice + pdftoppm). Roteiro mudou ⇒ os DOIS na mesma tarefa, senão a tela mostra o fluxo de
   ontem. O `gerar-pptx` grava `fluxos-pos-venda.json` (título e conectores de cada slide, em
   polegadas) — conector desenhado sem passar pelo `anotar()` não fica clicável no app.
9b. **Desenho dos slides e MENSAGENS PADRÃO** (23/11/2026, pedido do dono do processo: "melhorar a
   visualização, não mudar os fluxos"). Mesmas páginas e mesmos recortes (`PARTES`); o layout é o ELK
   (`elkjs`, em `docs/posvenda`, sem graphviz): linhas em ângulo reto, de cima para baixo, em até 3
   colunas; passos NUMERADOS na ordem de leitura; seta que voltaria para cima ou mudaria de coluna
   vira "→ vá ao passo N" (no app, clicar/passar o mouse ACENDE o passo: `vai`/`caixas` do mapa).
   Entre as divisões possíveis fica a de MENOS saltos com texto grande o bastante.
   Cada passo mostra os ATALHOS de barra da mensagem padrão (`/fotos_produto`…), pílulas verdes no
   rodapé da caixa; no app, clicar abre a mensagem para copiar. Textos e onde cada um é usado moram em
   `apps/atendimento/src/lib/posvendaAtalhos.ts` (ATALHOS + ATALHOS_DO_PASSO; o teste recusa atalho
   usado e não cadastrado, cadastrado e não usado, e variável desconhecida). ⚠️ Os textos de 23/11 são
   EXEMPLOS: quando chegarem os oficiais, troque SÓ esse arquivo e rode os dois geradores. ⚠️ O campo
   `mensagem` do passo (a "mensagem pronta" do caso aberto) continua separado — ao trocar pelas
   oficiais, decida se o caso passa a ler do atalho.
   **As mesmas mensagens são respostas rápidas nas CONVERSAS** (`20261180`, gerada por
   `node docs/posvenda/gerar-sql-atalhos.mjs <prefixo>`): `carbo_wa_respostas.fonte =
   'posvenda'`, sincronizada por inteiro (texto muda, atalho que saiu é apagado); resposta do
   TIME com o mesmo nome nunca é tocada (WARNING). `criado_por` nulo = ninguém edita pela tela.
   Ao colar, `{nome}` vira o primeiro nome do cliente (`preencherResposta`) e o resto vira
   `[pedido]`… — o pedido NÃO é preenchido (o vínculo da conversa pode ser aproximado).
   ⚠️ Mudou o texto ⇒ migração NOVA na mesma tarefa (o teste compara a mais nova com o código).
10. **O pedido aberto é uma tela de chamado** (18/11/2026, queixa do dono do processo: "feio e
   esquisito, precisa ser mais profissional"): cabeçalho fixo, o CASO no centro (cabeça com ícone
   do tipo, linha do tempo e o PASSO ATUAL em cartão com as ações no rodapé) e uma coluna com
   cliente, reclamação, pedido, entrega e anotações. Ações que não são o passo (cliente não
   respondeu, aberto por engano, ver o fluxo) moram no ⋯; "Voltar passo" fica à vista. Histórico
   com mais de 4 itens mostra os 3 últimos ("Mostrar N passos anteriores"). Caso encerrado vem
   ANTES de "Abrir novo caso". ⚠️ Campo `escolha` do roteiro é GRUPO, nunca `<label>`: o label
   rotulava o primeiro botão e clicar no rótulo marcava "Pix".
11. **Reembolsos do Finanças no MESMO desenho** (18/11/2026): lista em linhas (cliente, caso,
   forma, data, valor, situação), busca (`?busca=`: cliente, pedido, NF, telefone) e o reembolso
   aberto como chamado — "Pagar e confirmar" (dados para pagar com copiar, valor, data,
   comprovante, observação; Confirmar/Devolver no rodapé) + linha do tempo, e ao lado cliente,
   pedido e o caso ("Abrir" no Atendimento).
   **O clique vai ao lugar CERTO** (pedido do dono do processo): `?reembolso=<id>` abre aquele
   reembolso em QUALQUER aba (`carbo_posvenda_reembolsos_lista` ganhou `p_id` e `p_busca`,
   `20261176`; a de 3 argumentos foi APAGADA — sobrecarga dá `function is not unique`; sem a
   migração o hook cai na assinatura antiga). O caso esperando o Financeiro e o do comprovante
   têm "Ver no Finanças" para o reembolso exato. "Ver o fluxo deste caso" abre a PÁGINA DO
   PASSO atual com "O caso está aqui" (`?tipo=&passo=`): o `gerar-pptx` grava `passos`
   (tipo → passo → slide) e a caixa de cada passo em cada slide; no slide do reembolso os passos
   do roteiro apontam para as caixas dele ("pedir", "aviso", "comprovante").
12b. **Três abas: Para tratar · Casos abertos · Todos os pedidos** (23/11/2026, queixa do dono do
   processo: "muita informação, cheio de botões, confuso"). **Todos os pedidos** é a primeira aba e a
   padrão (colunas Cliente · Situação+caso · Entrega (transportadora/rastreio) · Valor); páginas de 50
   numeradas (`?pagina=`), nunca "mostrar mais". **Para tratar** — problema sem caso
   aberto nem tratativa encerrada, ou reclamação do WhatsApp pendente, de QUALQUER data
   (`carbo_posvenda(p_so_atencao)`, `20261181`, reclamações dos últimos 90 dias), com o passivo de antes
   de 06/11 numa segunda lista (saiu na 12c: a fila ordena por prioridade). A divisão antes/a partir de 06/11 deixou de ser aba. Os 7 chips, o filtro
   de tratativa e a coluna Entrega saíram; situação/caso/canal moram no botão "Filtros" de "Todos os
   pedidos"; planilha e Fluxos no ⋯. ⚠️ `precisaDeAtencao` (tela) = a condição do banco — mudou um, mude
   o outro. Links antigos (`?modo=casos`, `?aba=antes|novos`) continuam abrindo.
12c. **Pós-venda "de verdade"** (23/11/2026, `20261182`, decisões do dono do processo):
   - **A fila esvazia**: reclamação com mais de 30 dias sem caso vai para "Antigas"
     (`reclamacao.antiga`, `?antigas=1`); conversa marcada RESOLVIDA depois da reclamação
     (instante do SERVIDOR, `carbo_wa_atendimento_hist.em`) tira a reclamação da fila
     (`resolvida_na_conversa`, entra no `pendente` — nos DOIS lugares da função);
     `sem_resposta` e `embalagem` saíram de `carbo_posvenda_reclamacoes` (o painel do
     ATENDIMENTO não muda). ⚠️ "Dispensar" da fila NÃO existe (decisão).
   - **Prazo de 1ª resposta: 24 h úteis** (seg–sex, Brasília), de `aguarda_desde` (1ª
     reclamação sem resposta de GENTE); `respondida_em` = 1ª resposta humana depois da
     última. Motivo (risco, não recebeu, avaria, faltou, atraso, cobrança, entrega parada)
     e prioridade (risco → prazo que vence primeiro → mais antigo). Regras PURAS em
     `apps/atendimento/src/lib/posvendaFila.ts` (teste `src/test/posvenda/fila.test.ts`).
   - **O caso tem dono e estado**: `responsavel` (nasce = quem abriu, gatilho
     `trg_posvenda_caso_dono`; "Pegar"/transferir por `carbo_posvenda_caso_atribuir`) e
     `estado` (em_atendimento · aguardando_cliente · aguardando_terceiro,
     `carbo_posvenda_caso_estado`); o caso ANDAR (passo/tipo/status) volta o estado a
     em_atendimento. "Aguardando Financeiro" é DERIVADO do passo, nunca gravado. Casos
     abertos filtra por Comigo / Sem responsável / Aguardando… (`?casos=`).
   - **O caso nasce nas Conversas**: "Abrir caso" no cartão Pós-venda do contato (o mesmo
     `AbrirCaso` exportado de `CasoPosVenda.tsx`).
12. **A lista do `/pos-venda` também** (18/11/2026): a tabela com botão "Tratar" virou linhas
   clicáveis num cartão (cliente · situação · entrega · caso · valor, `LinhaPedido` + `GRADE`),
   com o cabeçalho de semana como faixa dentro da lista; aba, modo e período numa barra só
   (`Segmentos`, o controle dos Reembolsos — no celular rola de lado, não quebra). Só TELA:
   filtros, contagens e URL não mudaram. Mudou o desenho de um, confira o outro.
12d. ⭐ **"Para tratar" só com o que pede ação AGORA** (28/12/2026, `20261319`, etapa 1 do
   documento do dono do processo: a aba tinha 595 pedidos e ~100 a 150 pediam ação). O plano
   das sete etapas e o que já foi feito: `docs/posvenda/PLANO-2026-12-28.md`. Medir:
   `supabase/consultas/posvenda_para_tratar.sql`.
   ```
   carbo_feriados / carbo_dias_uteis(de, ate)   dias ÚTEIS depois da compra (feriado é CADASTRO)
   carbo_posvenda_config                        prazo do CD 5 · parado 7 · folga da previsão 2
   carbo_posvenda_canais_fora                   canais que o pós-venda não atende (Amazon, Mercado Livre)
   carbo_rastreio_transp (+ _fila)              o que a TRANSPORTADORA diz; robô `rastreio-transportadora`
   _shared/rastreioTransportadora.ts            a leitura dos eventos (pura, `src/test/rastreio`)
   ```
   - **A fila é do BANCO**: cada pedido chega com `atencao` (`responder` = o cliente espera
     resposta · `agir` = nós precisamos agir) e `aguardando` (`transportadora` · `reenvio`).
     `precisaDeAtencao`/`filaDe` só repetem a regra antiga enquanto o campo não vem.
     `resumo` conta o que ficou FORA (no prazo do CD, outros canais).
   - **Ainda com a gente** (sem NF, sem etiqueta, nunca postado) só é problema depois de 5
     dias ÚTEIS desde a COMPRA; antes disso o pedido leva `prazo_cd`. Os limiares por etapa
     da `carbo_esteira_limite` deixaram de valer AQUI (a `carbo_entrega_pendencias` antiga
     continua com eles e nenhuma tela a lê).
   - ⚠️ **O Melhor Envio só dá marcos; os eventos vêm do Melhor Rastreio**
     (`melhor-rastreio-api.melhorrastreio.com.br/graphql`, `searchParcel`, pública, sem
     contrato; o `type` da transportadora é obrigatório — `tipoDoCodigo`). Coletado ⇒ não é
     "nunca postado"; entregue ⇒ não é problema, nem com etiqueta vencida; avaria, extravio,
     devolução ⇒ problema MESMO com aviso de entregue (e o pedido entregue entra na fila).
     "Parado" (7 dias sem evento) só existe quando a transportadora informa eventos.
   - ⚠️ **A `flag` do evento ENGANA** ("será devolvido" vem POSTED, "devolvido ao remetente"
     vem DELIVERED): a leitura é pelo `translatedEventId` (dicionário lido em 28/12/2026).
     ID novo cai na flag; evento sem tradução (999) só acusa problema pelo texto.
   - ⚠️ **O número do evento nem sempre vem** (29/12/2026: 136 pedidos com "coletado pela
     transportadora" lidos como "aguardando coleta", e por isso em "não postado"). Sem o
     número vale o TÍTULO inteiro do dicionário (`POR_TITULO`, em
     `_shared/rastreioTransportadora.ts`; o dicionário de 29/12 está em
     `src/test/rastreio/dicionario.json` e o teste compara título × número); só depois a
     flag. Fora o 999 (o texto vem na descrição). Dicionário mudou ⇒ regere o arquivo e o mapa.
     O `received` do Melhor Envio é "recebida num ponto de distribuição": já saiu do CD.
   - ⚠️ **`carbo_rastreio_transp` NÃO move card da Esteira nem dispara mensagem.** Ligar os
     eventos à Esteira avisa cliente no WhatsApp: é outra decisão.
   - ⚠️ O robô vai devagar (1 código por ~1,3 s, 80 s por rodada, cron `4-59/5`) e PARA em
     429/403. A primeira volta em todos os pedidos abertos leva horas.
   - A fila do `rastreio-sync` olhava só 60 dias (pedido mais velho ficava "em trânsito" para
     sempre): foi a 400, com os avisos desses pedidos FREADOS antes (`ignorado`).
   - Tratativa nova `aguardando_transportadora` (CHECK das duas tabelas + `SITUACOES`).
   - ⚠️ `carbo_posvenda` foi reescrita POR INTEIRO, guardada pela impressão do texto vivo
     (a cadeia 20261174 → 81 → 82). Daqui em diante a função inteira mora na `20261319`:
     mudança nova = arquivo novo com o corpo inteiro e a MESMA guarda de impressão
     (regerar: aplicar a cadeia num banco local e ler o `prosrc`).
   - ⚠️ Para medir no SQL Editor: `set_config('request.jwt.claims', …, true)` num subselect
     com `offset 0` empresta um usuário só naquela consulta (a função recusa sem usuário).

12d2. **Reclamação respondida e SEM RETORNO do cliente sai do contador** (29/12/2026,
   `20261321`). Medido: dos 72 "só reclamação" em "Precisamos agir", 49 já tinham resposta
   de gente e o cliente calado há mais de 7 dias. Hoje: respondida + a ÚLTIMA palavra da
   conversa é nossa (mensagem com autor) + sem retorno há
   `carbo_posvenda_config.sem_retorno_dias` (7) ⇒ `aguardando = 'cliente'` (segmento
   "Aguardando", chip "Sem retorno há N dias"); volta a "agir" se o cliente escrever. Com
   problema de entrega em aberto continua em "agir" pelo problema; reclamação de mais de 30
   dias segue em "Antigas". `resumo.sem_retorno` conta. ⚠️ O corpo INTEIRO da
   `carbo_posvenda` mora na `20261321` daqui em diante (guarda: impressão do texto vivo da
   20261319, `18ec1eaa…`); a próxima mudança parte dela.
   Os 72 "transportadora" medidos no mesmo dia são trabalho de verdade (extravio 17,
   devolução 16, avaria 10 pela transportadora; 29 "undelivered" do Melhor Envio).
12e. **O card da Esteira anda pelo que a transportadora diz** (28/12/2026, `20261320`, decisão do
   dono do processo). `carbo_rastreio_transp_aplicar(p_ensaio)` (cron
   `carbo-rastreio-transp-aplicar-5min`, SQL puro) PREENCHE `postado_em`/`entregue_em` vazios de
   `melhorenvio_envios` (pelo código) e de `rastreio_envios` com a coleta e a entrega lidas pelo
   robô. A regra da Esteira não mudou: ela já lia esses carimbos, e Recompra e Pós-venda leem os
   mesmos. Conferir, ensaiar e ligar: `supabase/consultas/esteira_pela_transportadora.sql`.
   - ⚠️ **NASCE DESLIGADO** (`carbo_posvenda_config.esteira_pela_transportadora`).
   - ⚠️ A sincronização do Melhor Envio regrava a linha com o carimbo vazio: o gatilho
     `carbo_carimbo_da_transportadora` (nas duas tabelas) segura o que tem
     `postado_fonte`/`entregue_fonte = 'transportadora'`; quando o Melhor Envio passa a informar,
     o valor dele entra e a marca sai. Quem grava pela aplicação liga `carbo.transp_aplica`.
   - ⚠️ Carimbo de mais de 48 h NÃO avisa o cliente (`ignorado` em `carbo_msg_envios` antes de o
     card andar); o recente avisa.
   - ⚠️ Evento sem tradução é atividade, não coleta (classe `incerto`); devolução depois de
     "entregue" não preenche entrega.
   - ⚠️ Pedido que passa a "entregue" com data antiga entra na régua de recompra pelas regras
     dela (o ensaio conta `entregues_ha_mais_de_30_dias`).
   **Caso aberto por gestor fica com "Ninguém"** (mesma migração): `carbo_atend_distribuir` só
   distribui caso sem responsável quando quem abriu é atendente da equipe (ou o sistema).

12f. **Etapa 2, primeira parte** (29/12/2026, `20261323`): a pesquisa de satisfação NÃO sai com
   problema em aberto (`carbo_atend_csat_problema_aberto`: etiqueta do grupo "em andamento" na
   conversa, ou caso de pós-venda aberto num pedido do mesmo telefone; troca no texto vivo da
   `carbo_atend_csat_reservar`). Busca das Conversas: celular de nove dígitos sem DDD casa pelos
   oito finais e o zero na frente do DDD não conta (`termoDeBusca`/`buscaCasaNumero`); nome com
   letra "enfeitada" é desfeito com NFKC na tela (`nomeLegivel`) e no banco
   (`carbo_wa_texto_chave_busca`). Linha da lista leva `data-conversa` e `aria-current`. No
   Pós-venda as setas dizem o que andam ("Próxima página" × "Próximo período"): as duas se
   chamavam "Seguinte". ⚠️ Bugs 9, 10 e 11 (texto do modelo, "#" no rastreio, áudio) esperam
   medição em produção; a regra de lida do gestor ("fantasma") não mudou.

12g. **Etapa 3: o pedido inteiro na conversa** (29/12/2026, `20261326`). O cartão Pós-venda do
   painel do contato (`components/posvenda/PosVendaDoCliente.tsx`) mostra, por pedido do
   telefone: etapa, valor, NF, transportadora e rastreio (copiar/abrir), o que a transportadora
   diz, "No prazo do CD · n/5 dias úteis" ou "Fora do prazo do CD" (só com o pedido ainda com a
   gente) e o aviso de canal fora com o texto para copiar. `carbo_posvenda_do_cliente` ganhou os
   campos (só ACRESCENTA; mesmas fontes e contas da `carbo_posvenda` — mudou lá, mude aqui).
   Em cima, `carbo_posvenda_compras_do_cliente(wa_id)`: compras do telefone nos últimos 45 dias
   (PayT pelo carrinho, as outras pelo número do pedido) que ainda NÃO têm pedido na Esteira —
   a régua do "Pago" (`pedido_loja`; na PayT a transação). Sem a função a lista vem vazia.
   ⚠️ Faltam da seção 1 do documento: histórico das duas caixas junto e "iniciar conversa com
   modelo a partir do pedido". Medir os bugs 9, 10 e 11:
   `supabase/consultas/posvenda_etapa2_medir.sql`.

12h. ⭐ **Quadro de REENVIOS na Esteira** (29/12/2026, `20261327`, etapa 4; pedido do dono do
   processo: acompanhar o reenvio pelo Melhor Envio, "o problema é só o casamento").
   `?quadro=reenvios` na Esteira (admin · mkt · atendimento, IDÊNTICOS:
   `components/esteira/QuadroReenvios.tsx`, `hooks/useReenvios.ts`, `lib/reenvios.ts`,
   `docs-prints/fx_reenvios.ts`; teste `src/test/esteira/reenvios.test.ts`). Medir e ensaiar:
   `supabase/consultas/reenvios_quadro.sql`.
   ```
   carbo_reenvios (+ _recusas)   um reenvio = o pedido ORIGINAL + o caso + a etiqueta (me_id)
   carbo_reenvios_casar(ensaio)  cron `carbo-reenvios-casar-5min` (SQL puro)
   carbo_reenvios_quadro()       a tela (jsonb; a COLUNA é derivada aqui, nunca gravada)
   carbo_reenvio_vincular / _desvincular / _nao_enviar / _criar / _candidatas
   carbo_reenvios_codigos        os códigos que o robô `rastreio-transportadora` passa a ler
   ```
   - **Como entra**: caso de pós-venda no passo de envio (`reenvio`/`troca` —
     `carbo_reenvio_passo_de_envio`, CONTRATO com os passos `enviar(...)` do `posvendaCasos.ts`,
     o teste compara) · tratativa "Reenviado" · segunda etiqueta do MESMO pedido criada depois
     de a primeira ser POSTADA (etiqueta refeita porque a primeira venceu NÃO entra) · à mão,
     pelo número do pedido. Os gatilhos nunca derrubam o caso (erro = WARNING).
   - **Como casa** (só par ÚNICO dos dois lados, na porta mais forte; o resto a pessoa escolhe
     na tela): `codigo` (o rastreio digitado no caso é o da etiqueta) → `mesmo_pedido` (outra
     etiqueta do pedido, que não é a primeira) → `documento` (etiqueta SEM pedido, mesmo
     CPF/CNPJ, criada perto do reenvio). Compra NOVA do mesmo cliente não casa: a etiqueta
     dela é a primeira do pedido dela. "Desfazer vínculo" grava a recusa e o robô não religa.
   - **Colunas**: Aguardando etiqueta · Etiqueta gerada · Em trânsito · Com problema (avaria,
     extravio, devolução, atrasado = previsão + folga, parado = `parado_dias`, etiqueta
     cancelada/vencida antes de postar) · Entregue (30 dias) · Não enviar (recolhida).
   - **Trava de duplicidade** = AVISO: reenvio que ainda vai sair em pedido com caso encerrado
     em reembolso mostra "Pedido com reembolso" no card e na faixa do topo.
   - ⚠️ A etiqueta continua sendo comprada no painel do Melhor Envio; nada aqui compra,
     move card da Esteira ou manda mensagem. ⚠️ Os códigos de reenvio vão ao robô SEM
     `bling_id` (o problema do reenvio não pode virar problema do envio ORIGINAL no Pós-venda).
     ⚠️ `carbo_rastreio_transp_fila` mora INTEIRA na `20261327` daqui em diante.
   - ⚠️ **"Etiqueta gerada" só com etiqueta de verdade** (`20261328`, 29/12/2026, 1º uso: 80
     reenvios em "Etiqueta gerada" com tudo enviado). O casamento não liga RASCUNHO de carrinho
     (nem paga, nem gerada, nem postada); a coluna exige etiqueta paga/gerada ou código; o card
     diz o que o Melhor Envio diz ("Melhor Envio: gerada 22/12, sem postagem") e o reenvio
     aberto mostra protocolo e quando a cópia foi conferida. E a reconferência do
     `melhor-envio-envios` passou a PREENCHER código de rastreio, pagamento e geração (antes só
     postagem/entrega) e a reler etiqueta paga ainda não gerada: sem código o robô da
     transportadora não lê nada. Medir: `supabase/consultas/reenvios_etiqueta_gerada.sql`.
     ⚠️ E relê também o item de CARRINHO criado nos últimos 120 dias: a etiqueta que entrou na
     cópia antes de ser paga e só foi paga depois de sair da listagem recente ficava "no
     carrinho" para sempre (as ~80 eram isso: blocos 1 e 2 da consulta voltaram vazios depois
     de os vínculos com rascunho saírem).
   - **O problema à vista** (29/12/2026, queixa do dono do processo: "identificar problemas
     mais rápido… muita informação quando clica no card"). O card diz o PROBLEMA com os dias
     (`problemaDoReenvio`: "Atrasado 6 dias" pela previsão, "Parado há 19 dias" pelo último
     evento) e não leva mais o MOTIVO do reenvio (os dois juntos se confundiam: "Atrasado" +
     "Devolvido ao remetente"); a coluna "Com problema" põe o mais grave em cima
     (`ORDEM_DO_PROBLEMA`); um botão por tipo de problema filtra o quadro (`?problema=`). O
     reenvio aberto abre com a SITUAÇÃO numa faixa (`situacaoDoReenvio`, `data-situacao`) e três
     linhas (rastreio, último evento, motivo); datas, protocolo do Melhor Envio e "Desfazer
     vínculo" ficam em "Detalhes da etiqueta", fechado.
   - **Anotação do reenvio** (`20261331`, `carbo_reenvio_anotar(id, texto)`): o PORQUÊ do
     problema, escrito no reenvio aberto e mostrado no card (faixa âmbar, até 3 linhas); a
     busca também a lê. É a coluna `observacao` que já existia. Só texto: não muda coluna.
   - **Encerrar reenvio** (29/12/2026, só tela): o reenvio JÁ POSTADO também sai do quadro com
     motivo (devolução pedida por nós, reembolso, acordo). É o MESMO `carbo_reenvio_nao_enviar`:
     antes da postagem o botão diz "Não enviar", depois "Encerrar reenvio" (`podeEncerrar`,
     `jaFoiPostado`); a coluna recolhida passou a se chamar "Encerrados" (a chave continua
     `nao_enviar`). Encerrado sai da leitura do robô da transportadora; "Voltar ao quadro" desfaz.
   - ⭐ **"Cliente escolheu" na conversa** (`20261332`, 29/12/2026, etapa 4): no cartão Pós-venda
     da conversa, cada pedido tem "Cliente escolheu" → motivo + Novo envio (ou Reposição) ou
     Reembolso (+ endereço novo, opcional). `carbo_posvenda_cliente_escolheu(bling_id, tipo,
     passo, escolha, endereco)` abre o caso JÁ no passo de destino ou leva o caso aberto até ele
     (pelas funções de sempre: valem as travas delas); novo envio entra no quadro pelo gatilho do
     caso e o endereço novo vai para a anotação do reenvio; reembolso para no passo de pedir ao
     Financeiro. O destino no roteiro e a regra da oferta são do código
     (`apps/atendimento/src/lib/posvendaEscolha.ts`, teste `src/test/posvenda/escolha.test.ts`;
     tela `components/posvenda/EscolhaDoCliente.tsx`). ⚠️ Oferta por ATRASO com o pedido dentro
     do prazo do CD ou com o pacote em movimento (evento há menos de 7 dias e previsão + 48 h não
     vencida) mostra o motivo e só o GESTOR registra (`bloqueioDaOferta`; a trava é de tela).
     ⚠️ Motivo novo na lista: `MOTIVOS_DA_ESCOLHA`, e o roteiro dele precisa de um passo
     `reenvio`/`troca` e do `reembolso_integral` (o teste confere).
   - **"O original foi entregue"** (bug 13): no ⋯ do caso parado no passo de envio, encerra como
     `resolvido` sem reenviar (`responder` com `opcao = original_entregue`); o reenvio sem
     etiqueta sai do quadro pelo gatilho. Fora da árvore do roteiro: os fluxogramas não mudam.
   - **Importar a planilha** (`20261333`, `carbo_reenvios_importar(linhas jsonb, ensaio)`, só SQL
     Editor): recebe as linhas da aba "Pendentes de envio" (lidas do Drive e montadas num
     arquivo .sql FORA do repositório: têm endereço e telefone), acha o pedido (CZ → código da
     PayT → rastreio original → protocolo do Melhor Envio → número da loja; só achado único),
     cria o reenvio que falta, grava o rastreio do que foi postado, encerra o "não enviar" e
     DEVOLVE o que não bate, sem escolher um lado (`etiqueta_ligada_com_outro_codigo`,
     `planilha_aguardando_sistema_postado`, `pedido_nao_encontrado`…), mais os reenvios em aberto
     que a planilha não tem. `p_ensaio` nasce TRUE (grava num sub-bloco e desfaz). Idempotente.
   - **Fotos e vídeos da conversa no caso** (`20261335`, 29/12/2026, etapa 6):
     `carbo_posvenda_caso_anexos` guarda a REFERÊNCIA à mensagem (wamid + id da mídia); o
     arquivo fica no cofre das conversas e chega pelo `useMidia` do balão. "Anexar fotos" no
     cartão Pós-venda da conversa (pedido com caso aberto) abre `AnexarDaConversa`; o caso
     mostra `AnexosDoCaso` (`components/posvenda/AnexosDoCaso.tsx`, `hooks/useAnexosDoCaso.ts`).
     Funções `carbo_posvenda_caso_anexar(caso, wamids[])` (até 30; grava uma nota no
     histórico), `_anexo_remover(id)` e `_anexos_lista(caso)`. ⚠️ Tirar do caso não apaga
     nada da conversa. ⚠️ O Finanças ainda não mostra os anexos no reembolso.
   - Faltam da etapa 4: texto de oferta por motivo com a data vigente dos reenvios e mensagem ao
     cliente quando a etiqueta casa (nasce desligada, precisa de modelo aprovado).

### Conversas — fase 1 da varredura (23/11/2026)
Chamados do Atendimento ("mensagens não carregam", "histórico some", "mensagem
amarela", "não consigo mandar PNG/JPG") + varredura do front e do banco. Plano
em fases: 1 tela/robustez (esta), 2 várias atendentes (Assumir com trava,
template não conta como resposta, "sem responsável" só com cliente escrevendo,
fila por risco), 3 escala (tabela-resumo por conversa, molde da esteira), 4
webhook com log cru e reprocessamento.
1. ⚠️ **`carbo_wa_conversa_mensagens` (20261125) NUNCA chegou ao banco** — foi
   da época de colar à mão. Cada conversa aberta dava 404 e caía na view sob a
   RLS (~150 ms por mensagem). A `20261183` é a mesma função de novo. Medido
   antes: a caixa (`carbo_wa_caixa`) leva 0,6–2,3 s e 85 mil buffers para ~60
   conversas/dia — é o alvo da fase 3.
2. **Mídia no NOSSO storage** (`wa-midia`, privado, `m/<media_id>`,
   `_shared/waMidiaCofre.ts`): o webhook guarda o que chega (depois de
   responder, `waitUntil`), o `whatsapp-midia` guarda o que enviamos, o
   `whatsapp-midia-baixar` lê o cofre PRIMEIRO e guarda o que ainda não estava.
   ⚠️ A Meta diz "expirou" também com 400/code 100 ("Unsupported get
   request…"), que chegava cru na tela: `ehMidiaExpirada`.
   ⚠️ O cache do `useMidia` guarda o BLOB; a URL é de quem desenha (a URL
   revogada era a imagem quebrada ao voltar à conversa).
3. **A conversa aberta não troca sozinha** (fixa na primeira sem `?de=`), e
   `?de=` fora da caixa abre ESSA conversa (`conversaAvulsa`) — nunca mais
   `lista[0]`, que abria outro cliente. Ao vivo: canal filtrado pelo número e
   a conversa aberta só recarrega com evento DELA. Leitura auxiliar que falha
   SOBE (a caixa anterior fica na tela). Rascunho por conversa; rola para o fim
   só se já estava no fim ("N novas ↓"). Recados, agendadas, busca, galeria e
   tirar etiqueta filtram pelo número.
4. **Foto**: `image/jpg`, sem tipo ou `octet-stream` viram o tipo certo
   (`mimeDoArquivo` no servidor, `tipoDaImagem` na tela); webp/gif/foto > 5 MB
   viram JPEG no navegador (`lib/imagemParaEnvio.ts`). HEIC segue recusado.
5. **Retomar atendimento** (janela fechada): `carbo_wa_modelos_atendimento`
   (CADASTRO, 20261185 — não é `carbo_msg_templates`, que é da fila) +
   `whatsapp-responder` com `modelo`. ⚠️ Comercial respeita "Não contatar";
   uma vez por 24 h por conversa (o servidor recusa a segunda).
   ⚠️ **Modelo POR NÚMERO** (`numeros`, 20261257; nulo = todos): o
   `retomada_atendimento` ("Aqui é do CarboZé") só no CarboZé; CarboVAPT, SAC
   e Grupo Carbo usam o `retomada_atendimento_neutro`, que existe nas DUAS
   contas (CarboZé e Carboflix) com o mesmo nome. Tela (`modeloDoNumero`) e
   servidor filtram pela mesma coluna; a conta continua com `carbo_wa_modelo_cabe`.
6. ⚠️ O alarme do teto (`packages/shell/src/leitura.ts`, os 8 apps) só olha
   GET: a contagem `head: true` é HEAD e volta `Content-Range: 0-999/N` — era o
   "notifications CORTADO" falso no console.
7. **Fase 2 — várias atendentes** (`20261186`):
   - ⚠️ A espera do cliente só acaba com resposta de GENTE (`ehRespostaDeGente`:
     saída que não é template, ou template com autor — a retomada). Aviso
     automático não responde ninguém. A MESMA regra na `carbo_wa_caixa` (que
     passou a devolver `enviado_por_nome`) e no `agruparConversas`.
   - "Sem responsável" = cliente escreveu, não resolvida, sem dono
     (`semDonoDeVerdade`); antes contava quem só recebeu aviso.
   - Resposta automática do WhatsApp do cliente ("agradece seu contato") vira
     SUGESTÃO (`sugestao: "automatica"`), como o agradecimento, e vai para o
     fim da fila. ⚠️ Só na tela — o `carbo_wa_pede_resposta` do Painel tem a
     regra dele (divergência assumida, como a do `pareceEncerramento`).
   - ⚠️ **Desde 05/12/2026 a lista é UMA só, pela mensagem mais recente**
     (`ordem` ausente na URL = recentes; `?ordem=antigas|espera` continuam;
     pedido do dono do processo, no molde do ChatGuru). Ela não é mais
     dividida em grupos por situação: marcar Resolvida/Aguardando só troca o
     chip, a conversa não muda de lugar. Abas e o filtro Status continuam
     recortando. A linha não tem mais a bolinha das iniciais (sem foto).
   - ⚠️ **Sem `?de=` não abre conversa nenhuma**: o lugar dela mostra o
     RESUMO do número (`components/conversas/ResumoConversas.tsx`, 05/12/2026):
     "Agora" sai da PRÓPRIA lista (mesma régua das abas; clicar filtra) e "No
     período" (Hoje/Ontem/Esta semana/Este mês, `?resumo=`) do
     `carbo_atendimento_painel` filtrado pelo número, com a linha de quem olha
     sempre presente. "Marcar como não lida" FECHA a conversa (só depois de
     gravar).
   - **Histórico de antes dos 30 dias** (`20261261`,
     `carbo_wa_caixa_antigas`, `useConversasAntigas`): a caixa continua de 30
     dias (abre rápido); no fim da aba Todas, depois das quietas, "Carregar
     conversas de antes dos últimos 30 dias" traz páginas de 300 por keyset
     `(ultima_em, wa_id)`. ⚠️ Só na aba Todas e sem busca; as abas, o "Todas",
     o placar, o aviso de paradas e o Resumo contam SÓ a janela
     (`listaJanela`). A `carbo_wa_caixa_v2` NÃO foi tocada.
   - Status e dono pelo BANCO: `carbo_wa_definir_status` (relógio do servidor;
     recusa `mensagem_nova` quando o cliente escreveu depois do que a tela
     mostrava; recusa `ja_tem_dono` ao assumir) e
     `carbo_wa_definir_responsavel` (trava pelo dono que a tela mostrava;
     tirar de outra pessoa pede confirmação). Sem as funções, cai na gravação
     antiga. Quem responde conversa sem dono vira o dono (desde a `20261222`, só ATENDENTE da equipe)
     (`carbo_wa_assumir_ao_responder`, só service role, chamada pelo
     `whatsapp-responder` e pelo `whatsapp-midia`).
   - Áudio carrega sozinho (vem do cofre); erro tem "tentar de novo"; player
     que não toca diz isso e oferece baixar.
8. **Fase 3a — a lista lê um RESUMO por conversa** (`20261187`,
   `carbo_wa_resumo`): uma linha por (número, cliente), recalculada pelos
   gatilhos em `carbo_wa_mensagens` (insert/edição, NUNCA status) e em
   `carbo_msg_envios` (quando o aviso SAI), mais a fila + cron
   `carbo-wa-resumo-1min` (recalcula de novo o tocado nos últimos 3 min —
   corrida entre transações). `carbo_wa_resumo_calcular` lê a VIEW viva
   (`carbo_wa_conversas`): a regra de nome/pedido/vínculo continua num lugar só.
   A lista = `carbo_wa_caixa_resumo` (janela, status, dono e etiquetas só das
   conversas da lista); a tela monta a conversa com `conversaDoResumo` (a mesma
   regra do `agruparConversas`; a marca de resolvida é aplicada na leitura, por
   isso o resumo guarda os INSTANTES das pendentes). Realtime da lista =
   `carbo_wa_resumo` filtrado pelo número (1,5 s).
   ⚠️ Medido local (6 mil conversas): lista 654 ms → 61 ms; recalcular um par
   4–8 ms; carga inicial 1,7 s; equivalência com o caminho antigo: 2.000
   conversas, ZERO diferenças de campo.
   ⚠️ O cálculo do par é SQL DINÂMICO com igualdade simples — assim o filtro
   entra na view (UNION) e usa o índice. `p is null or …` calcularia a view
   inteira a cada mensagem, dentro da transação do webhook.
   ⚠️ Os gatilhos nunca derrubam a mensagem (erro = WARNING + fila).
   ⚠️ Mudou a regra da conversa (o que é pendente, nome, pedido)? Mude o
   `agruparConversas` E o `carbo_wa_resumo_calcular`, e rode de novo a
   comparação (o caminho antigo `carbo_wa_caixa` continua no banco).
   ✅ Em produção (23/11): 4.373 conversas no resumo; a lista medida como o
   Lorran caiu de 622–2.327 ms (85 mil buffers) para 97 ms (7,7 mil).
9. **Fase 3b — o TRABALHO inteiro, o resto em página** (`20261188`,
   `carbo_wa_caixa_v2`): `ativas` = tudo cujo status da tela NÃO é resolvido
   nem nulo, mais janela aberta e as do próprio usuário — as abas só contam
   daqui, por isso as contagens não mudam. `quietas` (resolvidas sem mensagem
   depois, e as que só receberam aviso) vêm das mais recentes, em página de
   300 ("Carregar mais antigas", só na aba Todas); busca (normalizada como a
   tela, `carbo_wa_texto_chave_busca`), dono, etiqueta e etapa também filtram
   as quietas NO BANCO. "Todas" conta no banco (`total`).
   ⚠️ A régua de "quieta" ESPELHA o `statusEfetivo`. Errar para trazer a mais
   só custa bytes; para menos, esconde trabalho. Mudou o `statusEfetivo`,
   confira o `where` da `carbo_wa_caixa_v2`.
   ⚠️ `coalesce` em cada parte da régua: sem linha de atendimento o status é
   nulo, e NULL tirava a conversa das DUAS listas (achado no teste local).
   Testado: 2.000 conversas, nenhuma que pede alguém fora das ativas; conversa
   só com aviso fica quieta.
10. **Recado interno com imagem e PDF** (`20261189`): `carbo_wa_notas.anexos`
   (lista de `{path, nome, mime, tamanho}`, até 10) e o bucket PRIVADO
   `wa-recados` (`<numero>/<wa_id>/<uuid>.<ext>`, 10 MB, imagem ou PDF; ler e
   subir = time interno; sem UPDATE/DELETE). Recado pode ser só a imagem. Clipe
   ou Ctrl+V na aba Recado interno (com a janela aberta OU fechada); imagem passa
   pelo `prepararImagem`. A tela lê por URL assinada (`useUrlDoRecado`, 1 h).
   ⚠️ Separado do `wa-midia` (arquivo do CLIENTE, só a edge function entrega).
   ⚠️ O arquivo sobe ANTES da linha; a linha falhando deixa arquivo solto no
   bucket privado (o lado barato do erro).
11. **Rolagem**: quem está no fim continua no fim quando o conteúdo cresce
   DEPOIS (recados chegam numa consulta à parte, imagens carregam depois) —
   `ResizeObserver` num ref de CALLBACK (a área não existe na 1ª montagem; com
   `useRef` + `useEffect([])` ele nunca ligava). ⚠️ "Estava no fim" é medido
   contra a altura de ANTES de crescer, sem o `pertoDoFim`: a ancoragem de
   rolagem do navegador dispara um `scroll` entre o crescimento e o aviso e
   marcava "longe do fim" (medido no Chromium). E cada DIA é um `<section>`: o
   chip da data gruda só dentro do dia dele (antes todos grudavam no topo, um
   sobre o outro).
12. **Responder citando e reagir** (`20261198`, 26/11/2026, sugestão do time
   pelo app do TI). Os dois são da Cloud API e o CLIENTE vê: a citação é
   `context.message_id` no envio (`whatsapp-responder` texto, `whatsapp-midia`
   foto/áudio/documento; grava `responde_a`), a reação é mensagem
   `type: reaction` (emoji vazio tira). Regras puras em `_shared/waCitacao.ts`
   e no fim de `lib/conversas.ts` (teste `src/test/whatsapp-meta/citacao.test.ts`).
   - ⚠️ A mensagem citada/reagida tem de ser DESTA conversa (wamid + número +
     cliente, em `carbo_wa_mensagens` ou `carbo_msg_envios`); erro de leitura
     aparece como erro, nunca como "não é desta conversa".
   - ⚠️ **Reação nossa NÃO é linha em `carbo_wa_mensagens`** — lá toda saída de
     gente conta como resposta (lista, resumo, painel, SLA) e um 👍 fecharia a
     espera do cliente sem ninguém responder. Mora em `carbo_wa_reacoes` (uma
     por mensagem, emoji nulo = tirada, só a função escreve) e não assume a
     conversa sem dono. Só se reage a mensagem do CLIENTE.
   - A leitura da conversa aberta (`carbo_wa_conversa_mensagens`) passou a
     trazer `responde_a`, `reage_a` (do payload da reação do cliente),
     `nossa_reacao`/`_por`. A VIEW `carbo_wa_conversas` não foi tocada.
   - ⚠️ Reação TIRADA pelo cliente chega como `reaction` sem emoji: apaga a
     anterior (`reacoesDoCliente`), e a pílula diz "tirou a reação".
   - ⚠️ Os botões do balão FLUTUAM (absolute) ao lado dele: dentro da linha
     roubavam largura, o texto quebrava antes e o player de áudio vazava.
     O seletor de emoji ancora no balão, não nos botões (era cortado à direita).

13. **Os números moram na BARRA LATERAL, com a bolinha de "sem resposta"**
   (`20261204`, 27/11/2026, pedido do dono do processo: 694 não respondidas,
   muitas de semanas atrás). Cada número ativo é subitem de Conversas
   (`/conversas?numero=`); a contagem vem de `carbo_wa_pendentes_por_numero()`
   (`usePendentesPorNumero`), ESPELHO da aba "Não respondidas"
   (`conversaDoResumo`/`statusEfetivo`, janela de 30 dias) — mudou a regra lá,
   mude a função. Na tela de Conversas a bolinha recebe a contagem que a tela
   já tem (`setQueryData`). O seletor de número do topo saiu (ficou a etiqueta).
   ⚠️ Item de menu que difere só pela QUERY precisa de `ativo` no
   `ShellNavItem` (`packages/shell`, os oito apps): o `NavLink` olha só o
   caminho e acenderia os três números juntos.
   - **A tela abre em "Todas"** — as outras abas são filtro (antes abria em
     "Não respondidas" quando havia pendência).
   - **Aviso ao abrir o número** (`conversasParadas` em `lib/conversas.ts`,
     testado): sem resposta há > 24 h ou "em atendimento" parada há > 2 dias ⇒
     diálogo com os dois números (clicáveis), as TRÊS que esperam há mais tempo
     (clicar abre a conversa), o "Para manter a caixa limpa" (Resolvida ·
     Aguardando · a mais antiga primeiro) e "Agora não" / "Ver as N sem
     resposta". Tudo fica em `carbo_wa_aviso_ciente` (quem, quando, quantas,
     o que fez; "Agora não" e o X gravam `ciente`).
     ⚠️ **No MÁXIMO 1× POR HORA por pessoa e número** (29/11/2026, dono do
     processo: aparecia a cada troca de aba e virava clique sem ler).
     `avisoParadasPodeVoltar` decide pela marca do navegador
     (`localStorage`, `carbo:conversas:aviso-paradas:<user>:<número>`) e pelo
     último registro dela no banco (`ultimoAvisoParadas`, vale entre
     aparelhos); leitura do banco que falha decide só pela marca local.
     "Aguardando" fica fora (foi decisão de alguém).
     ⚠️ **A espera conta da 1ª mensagem que PEDE resposta** (`20261251`,
     02/12/2026: o aviso dizia "há 43 dias" porque o "obrigado" ao aviso do
     dia da compra virava o início). `carbo_wa_resumo.pendentes_pede_em`
     (gatilho no resumo, `carbo_wa_pede_resposta`) e, no front, `pedeResposta`
     — vale para o aviso e para a ordem "Esperando há mais tempo". Mais
     mensagens depois não mudam o início; só "ok"/👍 pendente = não espera.
   - **Limpeza** (`carbo_wa_resolver_antigas(corte, ensaio)`, só SQL Editor,
     `supabase/consultas/conversas_limpeza_antigas.sql`): resolve o que parou
     antes do corte e a tela ainda mostra como trabalho. ⚠️ No histórico vai
     `origem = 'limpeza'` e `marca = false` (marca local
     `carbo.origem_atendimento` no gatilho, troca no texto vivo): o Painel não
     conta "fechada sem resposta" de ninguém e o Pós-venda não tira reclamação
     da fila ("resolvida na conversa" lê `marca`).

13b. **"Aguardando" só muda À MÃO, e etiquetas padrão** (`20261253` +
   `20261254`, 03/12/2026, dono do processo: "se marcar aguardando só deve mudar
   manualmente para resolvido ou para aberto"). A mensagem nova do cliente
   aparece na conversa, mas a marca fica; sai só por Retomar (→ aberto) ou
   Resolver. ⚠️ Resolvido CONTINUA reabrindo quando o cliente escreve depois.
   ⚠️ A regra estava COPIADA no banco (`carbo_wa_status_agora`, contagem do
   menu, carga/Minha fila/redistribuir, Ao vivo): a `20261254` trocou o padrão
   no TEXTO VIVO de toda função que o tinha (log em `carbo_migracao_log`). O
   espelho na tela é `statusEfetivo`/`foiReaberta`. ⚠️ O "Assumir" muda só o
   DONO (`carbo_wa_definir_responsavel`), nunca o status.
   **Etiquetas**: `carbo_wa_tags.padrao` = do sistema, em TRÊS grupos
   (`grupo`, `20261255`, dono do processo: "etiqueta problema e não etiqueta
   resolução"): PROBLEMA vermelho (extravio, avaria, defeito, faltando,
   errado, atraso, devolvido, arrependimento, reclamação) · EM ANDAMENTO âmbar
   (aguardando transportadora/financeiro, reenvio/troca/estorno/reembolso
   PENDENTE) · RESOLUÇÃO verde (reenvio/troca/estorno/reembolso FEITO, recusa
   justificada, problema resolvido). `encerra` liga o feito à pendente:
   marcar "Reembolso feito" tira "Reembolso pendente" (na tela). As antigas
   "Novo envio/Troca/Estorno/Reembolso" foram RENOMEADAS para "… pendente"
   (mesmo id). As criadas na tela valem para todo o time, sem grupo ("Do
   time"), com cor da paleta. `components/conversas/Etiquetas.tsx` é o bloco
   ÚNICO (painel e, abaixo do `xl`, o topo da conversa): aplicadas à vista,
   lista ABERTA por padrão (no painel; no topo nasce recolhida), recolhida
   pelo cabeçalho que diz "Recolher"/"Mostrar N" (a escolha fica no
   `localStorage`), com busca e os grupos, e a etiqueta aparece no CLIQUE
   (volta se o banco recusar). A lista mostra até 2.
   **Grupo VENDA (azul) e 13 etiquetas novas** (`20261271`, 10/12/2026, pedido
   do Atendimento): problema — Não coletado (LogHouse), Entrega não reconhecida,
   Endereço incorreto, Embalagem violada, Compra adicional sem querer; andamento
   — Aguardando cliente, Aguardando decisão (Lucas), Devolução pendente, Chamado
   ME aberto; resolução — Devolução recebida (`encerra` a pendente); venda —
   Comercial – Anderson, PDV indicado, Brinde/compensação. Grupo novo entra no
   CHECK `carbo_wa_tags_grupo_valido`, no tipo `TagConversa.grupo` e no `GRUPOS`
   de `Etiquetas.tsx`. Etiqueta do time com o mesmo nome é PROMOVIDA (mesmo id).
   ⚠️ Conversa em Aguardando NÃO conta como "não respondida" em lugar nenhum
   da tela (aba, placar do cabeçalho, negrito da linha); o contador de
   mensagens novas aparece em VIOLETA. O placar "N esperando resposta" é a
   MESMA conta da aba (`status === "aberto"`). O "Resolver"/"Reabrir" do
   cabeçalho só existe ABAIXO do `xl` (lá não há painel); no `xl` mora no painel.
13c. **Lida / não lida, do TIME** (`20261256`, 03/12/2026, dono do processo).
   `carbo_wa_leitura` (lido_ate, nao_lida_em por número + cliente), escrita só
   por `carbo_wa_marcar_leitura`, lida por `carbo_wa_leituras` (jsonb). ATENDENTE
   abre ⇒ lida para todos; GESTOR que não é atendente da equipe é "fantasma"
   (abrir não marca; `p_automatico` devolve `fantasma`); responder lê. "Marcar
   como não lida"/"como lida" no cabeçalho. A regra é `conversaNaoLida`
   (`lib/conversas.ts`, teste `lida.test.ts`) e vira o NEGRITO da lista (bolinha
   verde = não lida à mão sem nada esperando). ⚠️ A BOLINHA com número
   também é de não lida: lida, ela some (o chip de situação e a aba seguem
   dizendo que a conversa espera resposta).
   ⚠️ Ler NÃO tira da fila "Não respondidas" nem do tempo de resposta
   (decisão do dono do processo: a opção que tirava virava forma de burlar).
13d. **Retomar contato num dia** (`20261263`, 08/12/2026, chamado do
   Atendimento). No painel do contato (e no topo abaixo do `xl`,
   `components/conversas/RetomarContato.tsx`) marca-se o dia; a partir dele a
   conversa fica FIXA no topo da lista (`fixarRetomadas`, partição estável, em
   qualquer ordem) até alguém do time escrever. `carbo_wa_retomar` (uma linha
   por número + cliente), `carbo_wa_retomar_definir` (dia nulo = tira; dia
   passado recusa) e `carbo_wa_retomadas(numero)` (jsonb: os lembretes e as
   conversas vencidas no formato da caixa — entram na lista mesmo fora dos 30
   dias). ⚠️ "Feito" NÃO se grava: é `ultima_resposta_em` (resposta de GENTE)
   a partir do começo do dia em Brasília — mensagem de antes do dia não tira o
   lembrete; o modelo de retomada (tem autor) tira. Espelho na tela:
   `retomadaFeita`/`retomadaVencida` (teste `src/test/whatsapp-meta/retomar.test.ts`).
   ⚠️ Não manda nada sozinho: enviar o modelo de retomada na data
   automaticamente seria um robô novo (template, "Não contatar", 1×/24 h).
   ⚠️ **Editar/apagar mensagem enviada NÃO existe na Cloud API** (conferido em
   08/12/2026): só há o webhook de edição/apagamento do CLIENTE, e só em
   coexistência. Erro se corrige com nova mensagem (de preferência citando).
27. **Produção = o dia da RESPOSTA; o Resumo das Conversas lê a mesma conta**
   (`20261287`, 21/12/2026). `carbo_atend_producao_base(de, ate, numero)`
   (interna) serve `carbo_atend_producao` (Admin → Ao vivo, gestão) e
   `carbo_atendimento_producao` (tabela "Por atendente" do Resumo das Conversas,
   quem tem o app; `useProducaoConversas`, sem a função cai na lista do
   painel). ⚠️ São DUAS perguntas: PROCURA (o que houve com quem escreveu no
   período — `carbo_atendimento_painel`, cartões "No período", Painel da
   célula) e PRODUÇÃO (o que cada pessoa respondeu no período — esta). A soma
   da tabela pode diferir do cartão "Respondidas", e a documentação diz.
   ⚠️ O item 26 dizia "as contas do painel": vale para enviadas, conversas e
   resolvidas; respondidas e tempo passaram a ser pelo dia da resposta.
   E os rótulos que colidiam: tabela do Painel da célula "Fechadas sem
   resposta" (o cartão "Sem resposta" soma as perdidas) e "Casos encerrados";
   Ao vivo "casos abertos"; no 1:1 o "Dentro da meta" divide só pelas
   respondidas do WhatsApp (`respondidas_whatsapp`; foto antiga não tem).
29. ⭐ **UMA regra para "quais números contam para a célula": a FILA**
   (`20261289`, 21/12/2026, dono do processo: "só o SAC").
   `carbo_wa_numeros.atendimento` virou DERIVADO: verdadeiro só para o número
   com fila de WhatsApp ATIVA em `carbo_atend_filas`; o gatilho
   `trg_atend_filas_sinc_numeros` mantém. Com isso Ao vivo, alertas,
   Dimensionamento, Motivos, Tela da célula e a marca "fora da célula" da
   Produção contam os MESMOS números do Painel da célula, das metas, do 1:1 e
   da monitoria. ⚠️ Número novo na célula entra criando a FILA, nunca marcando
   a coluna à mão (o gatilho a reescreve). ⚠️ CarboVAPT e Grupo Carbo seguem
   como caixas nas Conversas (`ativo`), fora dos números e dos alertas da
   célula. ⚠️ Sem fila de WhatsApp ativa a sincronização não faz nada (não
   zera). ⚠️ O que o item 12 e a Etapa 7a dizem ("SAC, CarboVAPT e Grupo
   Carbo") vale até 21/12.
28. **Série do "esperando", números dos escalados e tempo em pausa**
   (`20261288`, 21/12/2026, o que os sistemas consolidados têm e faltava).
   - `carbo_atend_esperando_hist`: uma FOTO por hora (cron
     `carbo-atend-esperando-foto-1h`, minuto 43, SQL puro) com a régua do Ao
     vivo (`carbo_atend_esperando`, sem os escalados). Ao vivo → "Esperando ao
     fim do dia" (`SerieEsperando.tsx`, `carbo_atend_esperando_serie`): como o
     dia FECHOU (última foto até o fim do horário de atendimento) e o pico.
     ⚠️ Começou em 21/12/2026; com menos de dois dias a seção não aparece.
     ⚠️ Mudou a régua do Ao vivo, a série muda de sentido a partir dali.
   - Escalados → cartões dos últimos 30 dias
     (`carbo_atend_escalados_numeros`): escalados, resolvidos, tempo até
     resolver (mediana e p90), aguardando agora, quem escalou e de onde.
   - Produção → "em pausa X" sob o nome (`pausa_min`): do `pausado` até o
     próximo evento em `carbo_atend_equipe_hist`, só no horário de
     atendimento. ⚠️ Tempo ONLINE não existe (não há registro de presença).
   ⚠️ Front antes do SQL: as três leituras devolvem nulo (PGRST202) e a seção
   some; outro erro aparece.
   ⚠️ **"No limite" do Ao vivo = a carga da Equipe** (21/12/2026, só tela): o
   cartão lê `carbo_atend_cargas` (`useDistribuicao`), a conta que a
   distribuição usa, e mostra "Abertos: N de M". Não some esperando + em
   atendimento + casos na tela: caso aguardando cliente não é carga. E o
   período do Dimensionamento se chama "Últimos N dias" (blocos de 7 dias
   inteiros até ontem), não "semanas".
30. **Presença: o tempo ONLINE** (`20261290`, 21/12/2026, decisão do dono do
   processo). `apps/atendimento` → `hooks/usePresenca.ts` (no Layout) chama
   `carbo_atend_presenca_bater()` de minuto em minuto enquanto a aba está à
   vista ou houve mexida nos últimos 5 min (`lib/presenca.ts`, `devoBater`;
   as abas da mesma pessoa dividem a batida pelo `localStorage`). O banco
   guarda INTERVALOS (`carbo_atend_presenca`; 3 min de silêncio abrem outro),
   só para a equipe ATIVA (os outros recebem `membro = false` e param). Admin:
   `carbo_atend_presenca_resumo(de, ate)` (jsonb, gestão; `usePresencaEquipe`,
   `lib/presencaAtendimento.ts`) → cartão do Ao vivo ("app aberto" / "fora do
   app há X" / "app não aberto") e "online X" na Produção. Teste em
   `src/test/atendimento/presenca.test.ts`.
   ⚠️ É MEDIDA: não entra em `carbo_atend_disponivel`, distribuição nem
   alertas. Ligar uma coisa à outra é decisão do dono do processo.
   ⚠️ Dia anterior ao começo do registro (`desde`) não tem medida: a tela não
   mostra zero. ⚠️ Fora do Realtime (uma gravação por pessoa por minuto).
   ⚠️ O item 28 dizia "tempo ONLINE não existe": vale até 21/12.
   ⚠️ Falha da batida é muda de propósito (não pode atrapalhar o atendimento).
31. **Jornada dia a dia** (`20261291`, 21/12/2026, dono do processo: quantas
   horas a pessoa ficou no app dentro da jornada, se atende fora do horário
   ou não atende). `carbo_atend_jornada(de, ate)` (jsonb, gestão, ≤ 31 dias):
   por pessoa e dia, a escala que valia, app aberto dentro (`online_min` de
   `decorrida_min`) e fora da jornada, `sem_app_min`, entrou/saiu e mensagens
   enviadas dentro e fora (a base da coluna Enviadas da Produção + respostas
   de ML/Shopee). Admin → Ao vivo: seção "Jornada" (`?jornada=14|30`,
   `components/atendimento/JornadaDaEquipe.tsx`, `lib/jornadaAtendimento.ts`,
   teste `src/test/atendimento/jornada.test.ts`) e a linha "Jornada …: app X
   de Y" no cartão. Com mais de uma pessoa a seção é o resumo; `?pessoa=`
   abre os dias.
   ⚠️ SEM PAUSA na conta, por decisão dele ("não quero que o cara tenha que
   dizer se está em pausa"): só o que o sistema enxerga sozinho. O almoço cai
   em "sem o app" (a escala não tem intervalo).
   ⚠️ Só leitura: não muda distribuição nem alerta. ⚠️ Dia de `desde` conta só
   do começo do registro em diante (`parcial`); antes dele o app é "—", mas as
   mensagens valem. ⚠️ Mudou a base de Enviadas na Produção, confira aqui.
32. **Transferir conversas em LOTE** (`20261292`, 21/12/2026, dono do
   processo: o que está sem dono ou com ele, gestor, passa ao atendente nos
   quatro números). `carbo_wa_transferir_conversas(de, para, sem_dono, ensaio)`
   e `carbo_wa_transferir_lista(de, sem_dono)`, só pelo SQL Editor; blocos em
   `supabase/consultas/conversas_transferir_para_atendente.sql`.
   "Com a pessoa" = TUDO o que está no nome dela (o resolvido reabre com o
   mesmo dono); "sem dono" = só o que é trabalho agora nos números ativos
   (`carbo_wa_status_agora`: aberta, em atendimento, aguardando).
   ⚠️ Só troca o RESPONSÁVEL (status e `desde` ficam) e só de quem ainda está
   sem dono ou com a pessoa de origem. ⚠️ No histórico entra com
   `origem = 'transferencia'` (nova no CHECK): não é decisão de status, mas é
   por ela que o Painel da célula sabe o dono dali em diante — o que espera
   resposta passa a contar para quem recebe. ⚠️ Origem nova do histórico: CHECK
   `carbo_wa_atendimento_hist_origem_check` (recriado `not valid`).
13e. ⭐ **A bolinha do menu conta as NÃO LIDAS, e a aba chama "Abertas"**
   (`20261286`, 21/12/2026, dono do processo: "a ideia é sempre ter zero não
   lidas; não adianta ter 0 abertas e 100 não lidas"). A bolinha de cada número
   lê `carbo_wa_nao_lidas_por_numero()` (`useNaoLidasPorNumero`), ESPELHO da aba
   "Não lidas" (`conversaDoResumo` + `conversaNaoLida`): mudou a regra na tela,
   mude a função. Conferido com 2.000 conversas sorteadas: função × tela, zero
   diferenças. Na tela de Conversas a bolinha recebe a contagem que a tela já
   tem — ⚠️ só com as leituras carregadas (sem elas a conta dá zero). A aba
   "Não respondidas" virou **"Abertas"** (o status aberto; o `id` continua
   `pendentes`). ⚠️ `carbo_wa_pendentes_por_numero` (as abertas) NÃO mudou:
   carga, Minha fila e distribuição leem a régua dela. ⚠️ O que os itens 13 e
   13c dizem sobre "bolinha de sem resposta" vale até 21/12. ⚠️ Gestor que não
   é atendente da equipe continua "fantasma": abrir não marca lida — para ele a
   bolinha só cai com "Marcar como lida" ou quando um atendente abre.
   ⚠️ **A tela só escreve na bolinha com dado NOVO** (21/12/2026, queixa do dono
   do processo: o número subia para um valor errado e descia sozinho ao voltar
   para Conversas ou trocar de número). A tela mostra primeiro a lista GUARDADA
   (de minutos atrás, ou do número anterior) e a conta dela ia para o menu.
   `contagemDaTelaVale` (`lib/conversas.ts`, teste `bolinhaNaoLidas.test.ts`):
   caixa lida depois de abrir no número, leituras desta lista, sem busca.
   Bolinha nova alimentada por tela: a mesma regra.
14. **Áudio em 1x · 1,5x · 2x** (27/11/2026, pedido do dono do processo): botão
   ao lado da barra do `Reprodutor` (`Conversas.tsx`), como no WhatsApp. A
   escolhida vale para os próximos áudios e fica no `localStorage` do navegador
   (`carbo:conversas:velocidade-audio`) — preferência pessoal, não dado.
   ⚠️ Trocar o `src` volta o navegador a 1x: a velocidade é reaplicada no
   `loadedmetadata`.

15. **A busca olha o histórico INTEIRO do número e casa o telefone pela
   CHAVE** (`20261241`, 01/12/2026, chamado: "(81) 99294-0838" dava "0 de 277"
   com o cliente na base). A `carbo_wa_caixa_v2` só olhava os 30 dias também na
   busca, e o número casava por TRECHO do `wa_id` — que vem com o 55 e, em parte
   dos números, SEM o 9º dígito. Hoje, com busca: um segundo ramo lê o resto do
   histórico (sem busca ele nem abre — medido: 4 ms igual a antes) e o telefone
   com 10+ dígitos casa por `carbo_fone_chave`. `total`/`ativas` seguem SÓ da
   janela (as abas não mudam com a busca). Na tela, `buscaCasaNumero`
   (`lib/conversas.ts`, ESPELHO da chave; teste em
   `src/test/whatsapp-meta/buscaNumero.test.ts`). Nada casou ⇒
   `carbo_wa_busca_outros_numeros` diz em qual OUTRO número o contato está
   ("Achei em: CarboZé SAC · 1 conversa", link com a busca).
   ⚠️ A troca é no NÚCLEO quando a segurança embrulhou a função
   (`__nucleo`); `create or replace` na original apagaria a casca.
16. **Aba "Não lidas" e a busca em TODAS as abas** (09/12/2026, dono do
   processo: "não acho alguns"). A aba é o negrito da lista (`c.nao_lida`,
   `conversaNaoLida`) e divide a última linha com "Todas". Com 2+ letras
   (`BUSCA_MINIMA`, a régua do `semBuscaServidor`) a lista é a de "Todas"
   (`abaLista`): o banco já buscava no histórico inteiro do número e a aba
   escondia o que voltava. As abas ficam apagadas; clicar numa apaga a busca.

17. ⭐ **"Em atendimento por X", a pergunta antes de enviar e o recado em destaque**
   (`20261334`, 29/12/2026, etapa 7 do documento do pós-venda).
   ```
   carbo_wa_em_atendimento (+ _config.minutos = 10)   quem escreve ou respondeu há pouco, por conversa
   carbo_wa_em_atendimento_bater / _soltar            a tela (no máximo 1 batida por minuto ao digitar)
   carbo_wa_antes_de_enviar(numero, wa_id)            chamada ANTES de cada envio
   carbo_wa_notas.destaque + carbo_wa_nota_destacar   o recado no topo ("não conduzir")
   carbo_wa_caixa_avisos(numero)                      a lista: quem atende o quê e quem tem destaque
   lib/emAtendimento.ts · hooks/useEmAtendimento.ts   regras puras (teste `emAtendimento.test.ts`) e IO
   ```
   - Quem ESCREVE ou envia fica com a conversa por `minutos`; sair sem enviar solta na hora.
     ⚠️ Isto NÃO é o dono: o responsável (distribuição) não muda. Na tela o aviso diz
     "<nome> está respondendo agora" e, na lista, aparece AO LADO do responsável, nunca no
     lugar dele (o dono do processo leu "fica com a conversa" como troca de dono).
     Abrir a conversa não pega nada.
   - `podeEnviar()` (em `Conversa`) vale para texto, arquivo, áudio e modelo de retomada: se
     outra pessoa está na conversa, ou a ÚLTIMA resposta de gente depois da última mensagem do
     cliente é de outra pessoa, a tela pergunta ("Enviar mesmo assim") mostrando o que foi dito.
     O mesmo aviso não é perguntado de novo na visita (`chaveDoAviso`). Envio novo nas
     Conversas: chame `podeEnviar()` antes.
   - ⚠️ É AVISO entre colegas, não permissão: leitura que falha ou função ausente deixa enviar.
     As edge functions de envio NÃO foram tocadas.
   - ⚠️ Não muda dono, status, fila nem métrica. Aviso automático (sem autor) não conta como
     resposta; reação do cliente não conta como mensagem dele.
   - ⚠️ `useAvisosDaCaixa(numero, aoVivo)`: o canal do Realtime é aberto SÓ pela página; a
     conversa aberta passa `false` (dois canais com o mesmo nome brigam).
   - O recado nasce com o id gerado na tela (`useAnotar` devolve o id) para poder ser
     destacado logo depois de gravar.
   - **Ordem "Janela fechando primeiro"** (`?ordem=janela`, `aplicarFiltrosDaCaixa`): quem
     espera resposta ou está não lida (também em Aguardando) com a janela aberta, pela
     janela que fecha antes; depois quem espera com a janela fechada; o resto no fim.

18. ⭐ **O mesmo cliente em outro número, e chamar o cliente a partir do pedido**
   (`20261336`, 29/12/2026, etapa 3 do documento do pós-venda).
   ```
   carbo_wa_conversas_do_fone(p_fone)   jsonb {chave, nao_contatar, conversas[]}: as conversas do
                                        telefone (DDD + 8 finais) nos números ativos. Só leitura.
   lib/contatoDoCliente.ts              regras puras (teste `contatoDoCliente.test.ts`)
   hooks/useConversasDoFone.ts          aceita o telefone do pedido ou o wa_id da conversa
   components/posvenda/ContatoDoPedido.tsx   o botão do bloco Cliente do pedido aberto
   _shared/waDestino.ts                 as duas formas do número e o wa_id que a Meta devolve
   ```
   - **Na conversa aberta**: a faixa "Também falou no <número>" e "Ver junto", que põe as
     mensagens da outra caixa na MESMA linha do tempo (`juntarMensagens`), só para leitura
     (o `Balao` vai sem `ctx`: sem citar nem reagir). ⚠️ Só a LISTA desenhada muda;
     `c.mensagens` (janela, rolagem, pendências) continua sendo só desta caixa.
   - **No pedido aberto do Pós-venda**: "Conversa" abre a conversa certa (a do número
     `funcao = 'sac'`; sem ela, a mais recente); sem conversa nenhuma, "Chamar no WhatsApp"
     envia o modelo de atendimento do SAC pelo `whatsapp-responder` (as travas dele: uma vez
     por 24 h, "Não contatar", modelo aprovado na conta). Sem a função no banco, o link de
     antes (`?busca=`).
   - ⚠️ **O `whatsapp-responder` grava a conversa no `wa_id` que a META devolve**
     (`waIdDoEnvio`), e o "uma vez por 24 h" olha as duas formas do número
     (`variantesDoWaId`): chamado pelo telefone do pedido (com o nono dígito), o cliente
     responde no `wa_id` da Meta, e gravar o mandado partiria a conversa em duas.
   - ⚠️ O texto do modelo de retomada fala em "atendimento em aberto". Modelo próprio para
     o primeiro contato = INSERT em `carbo_wa_modelos_atendimento` (o botão usa o primeiro
     modelo do número), depois de aprovado na Meta.

19. ⭐ **Transcrição dos áudios** (`20261337`, 29/12/2026, bug 11 do documento do pós-venda; o
   assistente que ajuda no atendimento lê a tela e não ouve áudio).
   ```
   carbo_wa_transcricao_config   ativo (NASCE DESLIGADO) · inicio_em (marco zero) · limite_dia (400)
   carbo_wa_transcricoes         uma linha por áudio (wamid): pendente · feito · sem_fala · falhou
   carbo_wa_transcricao_pendente/_pegar/_reservar/_gravar   só service role
   supabase/functions/whatsapp-transcrever   cron `whatsapp-transcrever-1min` + a tela ({ wamid })
   _shared/transcricao.ts        regras puras (teste `src/test/whatsapp-meta/transcricao.test.ts`)
   apps/atendimento  lib/transcricao.ts · hooks/useTranscricoes.ts · components/conversas/TranscricaoDoAudio.tsx
   supabase/consultas/transcricao_de_audio.sql   conferir, LIGAR, acompanhar
   ```
   - O áudio que CHEGA depois de `inicio_em` é transcrito sozinho (o cron só chama o robô
     quando há áudio esperando); áudio antigo ou enviado pelo time tem o botão "Transcrever".
     O texto aparece embaixo do player (`data-transcricao`).
   - ⚠️ O áudio do cliente vai para um serviço de FORA (OpenAI, `POST /v1/audio/transcriptions`,
     modelo `gpt-transcribe`; secret `OPENAI_API_KEY`, modelo em `TRANSCRICAO_MODELO`). Sem a
     chave ou com `ativo = false`, nada sai. Os modelos antigos (`whisper-1`…) saem do ar em
     26/02/2027: o nome do modelo é configuração.
   - **Dois serviços, lista FECHADA** (30/12/2026, o dono do processo quer sem custo): `SERVICOS`
     em `_shared/transcricao.ts` = `openai` (pago por uso) e `groq` (Whisper, plano gratuito com
     teto de áudio por hora e por dia). Escolhe o secret `TRANSCRICAO_SERVICO`; sem ele vale quem
     tem chave (`OPENAI_API_KEY`, depois `GROQ_API_KEY`). ⚠️ Nada de endereço livre em secret: o
     áudio é do cliente. Serviço novo entra na lista e no teste `transcricaoServico.test.ts`.
   - ⚠️ Chave recusada, conta sem saldo ou modelo inexistente PARAM a rodada e DEVOLVEM o áudio
     à fila sem gastar tentativa; erro passageiro tenta até 3 vezes; áudio recusado vira `falhou`.
   - ⚠️ Não é mensagem: não muda dono, status, fila, resumo nem métrica. A leitura da conversa
     (`carbo_wa_conversa_mensagens`) NÃO foi tocada; a tela lê a tabela à parte, pelos wamids.
   - ⚠️ Nunca foi testada contra o serviço de verdade (não havia chave): o primeiro áudio depois
     de ligar é o teste. BLOCO 4 da consulta mostra a resposta do robô.

### O número dos DISPAROS manda o cliente para o SAC (30/11/2026, `20261214`)
Decisão do gestor do pós-venda: a célula atende SÓ o **CarboZé SAC**; o CarboZé
(1255756280958635) é dos avisos, recompra e carrinho. Quem escreve nele recebe
uma mensagem padrão com o link do SAC (`carbo_wa_redirecionamento`, texto com
`{nome}`/`{link}`, LIGADO em 21/12/2026; acompanhar/desligar em
`supabase/consultas/carboze_redireciona_sac.sql`).
1. Quem DECIDE é o banco (`carbo_wa_redirecionar_decidir`, só service role):
   1x a cada 24 h por pessoa, nunca a quem responde a OFERTA (recompra/carrinho
   nos últimos 7 dias — é venda), nunca se alguém do time falou ali nas últimas
   24 h, só mensagem de até 30 min, reação não. Trava por pessoa (advisory
   lock) + `wamid_gatilho` único: reentrega da Meta não manda duas.
2. Quem ENVIA é o `whatsapp-meta-webhook`, depois de responder à Meta
   (`waitUntil`). A mensagem aparece na conversa sem autor
   (`payload.automatico = 'redireciona_sac'`).
3. Enviado ⇒ a conversa vai a RESOLVIDA com `origem = 'automatico'` e
   `marca = false` (molde da limpeza): não conta no Painel como "fechada sem
   resposta" nem tira reclamação do Pós-venda. Escreveu de novo no dia ⇒ reabre.

**Recesso** (31/12/2026, só dado): `supabase/consultas/recesso_mensagens_automaticas.sql`
troca o TEXTO das duas mensagens automáticas (este aviso e a saudação do SAC)
para dizer o dia em que o atendimento volta, e agenda a volta dos textos de
antes (`recesso-mensagens-voltar`, meia-noite de Brasília do dia da volta; o
texto de antes mora no comando do agendamento, que se apaga depois de rodar).
Não muda quem recebe nem quando.
Em 01/01/2027 foi aplicado por MIGRAÇÃO (`20261354`, volta em 04/01/2027), porque
o dono do processo não tinha como rodar os blocos: mesma troca, nunca aborta, e o
desfecho fica em `carbo_migracao_log`. Recesso novo: a consulta, ou migração nova
no mesmo molde com a data nova.

### Saudação de quem chega no SAC (05/12/2026, `20261259`)
Pedido do Marketing: quem escreve no **CarboZé SAC** não fica sem resposta até
uma pessoa pegar a conversa. `carbo_wa_saudacao` (texto por número, NASCE
DESLIGADA; ligar em `supabase/consultas/sac_saudacao.sql`), decide
`carbo_wa_saudacao_decidir` (1x a cada 24 h por pessoa, só mensagem que
`carbo_wa_pede_resposta`, nunca se alguém do time falou nas últimas 24 h, só
mensagem de até 30 min), envia o `whatsapp-meta-webhook` (`saudar`).
1. ⚠️ **A saudação NÃO é resposta**: é gravada como AVISO AUTOMÁTICO
   (`tipo = 'template'`, sem autor, `payload.automatico = 'saudacao'`) — a marca
   que `ehRespostaDeGente`, o `carbo_wa_resumo`, a caixa e o Painel já leem
   como "não é gente". Como texto comum ela tiraria o cliente de "Não
   respondidas" e zeraria o tempo de resposta. Mensagem automática nova nas
   Conversas que NÃO encerra a espera: grave assim.
2. Não muda status nem dono da conversa.

### Célula de atendimento e pós-venda — PLANO VIVO em `docs/atendimento-celula/PLANO.md` (30/11/2026)
O dono do processo virou líder da célula (1 atendente, mais vindo). Etapas 0–6
(aviso do número dos disparos → SAC, equipe, distribuição, monitoria, painel,
ML Full, Shopee), com o que foi feito, como, e o que falta: **leia e atualize
o PLANO a cada passo** — é a memória do projeto quando a conversa compacta.
1. **Gestão mora no ADMIN** (`carbo_atend_gestao_pode()` = flag `carbo_admin`);
   o trabalho do atendente mora no Atendimento. O Painel do atendimento que já
   existe no Atendimento NÃO muda (tudo é aditivo).
2. **Pronto para 50 atendentes**: tabelas `carbo_atend_*` com RLS e SEM
   policy; a tela só fala com funções `jsonb` paginadas no banco; filas são
   CADASTRO (`carbo_atend_filas`; ML Full e Shopee entram com INSERT).
3. ⚠️ "Pode receber agora" é UMA regra: `carbo_atend_disponivel` (ativo, sem
   pausa, sem ausência hoje em Brasília). A situação da tela
   (`carbo_atend_equipe`) a espelha — mudou uma, mude a outra.
4. ✅ **A célula está LIGADA desde 21/12/2026, 10h43** (dono do processo, tudo
   no mesmo instante para as métricas terem um marco só,
   `supabase/consultas/celula_ligar_tudo.sql`): aviso "fale com o SAC"
   (Etapa 0), distribuição das quatro filas (`distribuir_desde` = esse
   instante), alertas, CSAT, motivo e desfecho e resumo semanal. Antes já
   estavam a saudação do SAC, o sorteio da monitoria e o responder do ML e da
   Shopee. ⚠️ Número da célula ANTES de 21/12 10h43 é de outra operação: não
   compare semana de antes com semana de depois sem dizer isso.
5. **Distribuição** (Etapa 2, `20261216`, regra do dono do processo): cron
   `carbo-atend-distribuir-1min` dá dono ao que é NOVO depois de ligar a fila
   (`distribuir_desde` é o marco), rodízio ou menos ocupado, respeitando o
   limite; o Líder só recebe como reserva. AUSÊNCIA ou saída da equipe ⇒ o
   aberto volta ao rodízio (conversa só se o cliente espera resposta); PAUSA
   mantém. Admin → Equipe: interruptor por fila, "Redistribuir abertos";
   Atendimento → Minha fila (`/minha-fila`). ⚠️ A carga (`carbo_atend_carga`)
   e a Minha fila contam conversa pela régua de "esperando" do
   `carbo_wa_pendentes_por_numero`: mudou uma, confira as outras.
6. **Monitoria** (Etapa 3, `20261217`): sorteio semanal (cron
   `carbo-atend-monitoria-semanal`, segunda 06:23) de N atendimentos ENCERRADOS
   por atendente (conversa RESOLVIDA pela pessoa · caso que ela ENCERROU);
   avaliação no Admin (`/atendimento/monitoria`) por checklist CADASTRADO;
   ciência no Atendimento (`/monitoria`). ⚠️ A nota mora em
   `carbo_atend_monit_nota`; `apps/admin/src/lib/monitoriaNota.ts` é o
   espelho da prévia. ⚠️ Os critérios ficam CONGELADOS na avaliação.
7. **Painel da célula** (Etapa 4, `20261218`, Admin `/atendimento/painel`):
   `carbo_atend_celula_painel` agrega por pessoa × semana a MESMA base do
   Painel do atendimento (`carbo_atendimento_rodadas`, horário/meta, FCR
   maduro). ⚠️ Mudou uma definição lá (rodada, FCR, reabertura), confira aqui.
8. **Pós-venda do Mercado Livre** (Etapa 5): a sonda (`ml-posvenda
   {"sonda":true}`) provou que o token das duas contas lê tudo. 5b
   (`20261219`): ESPELHO `ml_posvenda_*` (reclamações + `/detail` + mensagens
   delas, conversas pós-venda), cron `ml-posvenda-15min`, tela de LEITURA
   `atendimento…/mercado-livre`. ⚠️ `mark_as_read=false` SEMPRE — ler aqui
   não pode tirar o "não lida" do painel do ML. ⚠️ Só LÊ do ML; responder
   (5c) escreve lá e é decisão do dono do processo. ⚠️ O pedido vem de
   `ecommerce_orders` na leitura (`ml_posvenda_pedidos`), nunca copiado.
   ⚠️ As filas do robô moram no banco (`_claims_a_detalhar`,
   `_packs_a_verificar`): o que não coube nos 100 s volta na próxima rodada.
   5c (`20261220`): a LogHouse SAIU (`ml_posvenda_config.contas`, só o Full);
   dono (`responsavel`, "Assumir" com trava `mudou_de_dono`), RESPOSTA pelo
   sistema (`ml-posvenda` `acao: "responder"` com o JWT de quem clicou →
   `carbo_ml_posvenda_preparar_resposta` → POST no ML → `ml_posvenda_respostas`)
   e a fila `ml_full` (tipo `marketplace`) na distribuição. ⚠️ `responder_ativo`
   e a fila NASCEM DESLIGADOS. ⚠️ "Esperando a gente" = reclamação `opened` com
   a vez do vendedor, ou conversa cuja última mensagem é do comprador (30 dias)
   — UMA definição na lista, carga, distribuição e Minha fila. ⚠️ A
   reclamação do ML NÃO vira caso do roteiro do pós-venda (o ML a conduz).
   ⚠️ **Reclamação com `resource = shipment` aponta o ENVIO, não o pedido**
   (`20261226`, medido em 01/12: todo `cancel_purchase` e 1 mediação). O
   pedido de verdade mora em `ml_posvenda_claims.pedido_ref` (gatilho, pelo
   `raw -> 'shipping' ->> 'id'` do `ecommerce_orders`, indexado); quem lê a
   reclamação usa `coalesce(pedido_ref, resource_id)`. O ML não tem `/detail`
   de cancelamento (500): não é erro, e a tela mostra "Compra cancelada" com o
   motivo e a `resolution` por extenso.
   ⚠️ **Para quem dá para escrever na reclamação é o ML que diz, AGORA**
   (`20261239`, 01/12: "Invalid action send_message_to_complainant for
   player" depois de o ML aplicar a devolução). `players[respondent]
   .available_actions`: lista presente sem ação de mensagem = NINGUÉM (antes
   virava "comprador" por palpite). O `ml-posvenda` relê a reclamação antes de
   enviar e traduz a recusa (`_shared/mlReclamacao.ts`, ESPELHO de
   `ml_posvenda_destinos` — mudou um, mude o outro); contestar a decisão do ML
   é mensagem para a MEDIAÇÃO. O rascunho fica no `localStorage`
   (`carbo:ml:rascunho:<tipo>:<ref>`) até o ML aceitar.
9. **Shopee** (Etapa 6, `20261221`): sonda + ESPELHO `shopee_posvenda_*`
   (devoluções e chat), cron `shopee-posvenda-15min`, tela
   `atendimento…/shopee`, dono e fila `shopee` (DESLIGADA). ⚠️ NUNCA renova o
   token (refresh rotativo; quem renova é o `ecommerce-sync`). ⚠️ O robô
   manda o corpo cru e o banco grava por FUNÇÃO (upsert em lote apagaria o
   dono). 6c (`20261223`): responder pelo CHAT (`acao: "responder"`, JWT de
   quem clicou, POST uma vez, `responder_ativo` NASCE DESLIGADO); devolução
   (aceitar/contestar) fica no painel da Shopee — mexe no reembolso.
   ⚠️ QUEM FALOU é o `from_id` (= comprador da conversa ⇒ comprador), NUNCA
   `from_shop_id > 0`: na Shopee todo usuário tem loja (`20261224`, achado pelo
   dono do processo: a tela mostrava o comprador como "Você"). Aviso
   `notification` não é fala de ninguém. ⚠️ A conversa de ML e Shopee é o
   MESMO componente (`components/marketplace/ChatMarketplace.tsx`).
   ⚠️ A célula lê os itens de marketplace de UMA visão,
   `carbo_atend_mkt_itens` (ML + Shopee): marketplace novo entra ali e em
   `carbo_atend_dar_mkt`.
   ⭐ **Mensagens da Shopee: UMA regra de quem espera** (`20261307`, 22/12/2026,
   queixa do dono do processo: "bem amador"). `shopee_conversa_situacao(c)` →
   responder · tratada · bloqueada · antiga · so_cartao · respondida · sem_fala;
   a tela, a carga, a Minha fila, a distribuição e a bolinha leem dela (a visão
   chama `shopee_conversa_espera`, troca do último ramo no texto vivo).
   - Cartão do anúncio (`item`/`product`/`product_new`, o que a Shopee manda
     quando o comprador abre o chat) e figurinha NÃO pedem resposta
     (`shopee_msg_pede`); resposta AUTOMÁTICA da loja não encerra a espera
     (`shopee_msg_automatica`: `status` auto_reply/offwork_autoreply, `source`
     chatbot/crm/server; `openapi` é a NOSSA resposta e conta como gente).
   - As mensagens mandam quando em dia (`msgs_ate >= ultima_em`); senão vale a
     linha da lista. `resumir` grava `comprador_pede_em`, `ultima_loja_em`,
     `espera_desde`.
   - "Marcar como tratada" (`carbo_shopee_posvenda_conversa_tratar`, motivo
     obrigatório, histórico em `shopee_posvenda_conversa_hist`) e comprador que
     BLOQUEOU a loja (`bloqueada_em`, gravado quando a Shopee recusa o envio)
     saem da fila; os dois voltam se o comprador escrever depois.
   - A função `shopee-posvenda` ganhou `atualizar` (relê a lista ou UMA
     conversa na hora; freio `shopee_posvenda_tela_marca`, 25 s / 8 s), `lida`
     e `tratar`; responder e tratar marcam como lida NA SHOPEE
     (`read_conversation`); ABRIR não marca. ⚠️ `conversation_id` é int64: o
     corpo é escrito à mão (`corpoMarcarLida`), nunca `Number()`.
   - A recusa do envio vem em português (`_shared/shopeeChat.ts`,
     `erroDaShopee`; teste `src/test/shopee/chat.test.ts`) e FICA na tela
     (`CaixaResposta`, compartilhada com o ML). ⚠️ A Shopee só aceita mensagem
     pela integração se o comprador escreveu nos últimos 7 dias, tem pedido nos
     últimos 30 ou devolução em andamento (`user_is_forbidden`); limite de 600
     caracteres e de 5 mensagens seguidas.
   - Robô de 5 em 5 min (o nome do job continua `shopee-posvenda-15min`); a aba
     Mensagens pede leitura a cada minuto e a conversa aberta a cada 20 s.
   - Conferir: `supabase/consultas/shopee_mensagens_conferencia.sql` (o BLOCO 4
     mostra como a Shopee marca as mensagens da loja — é por ele que se confere
     a lista de "automática"). ⚠️ Aviso por push da Shopee (código 10) NÃO está
     ligado: exige cadastrar o endereço no console da Shopee.
   **Fotos e arquivos** (`20261248`, 02/12/2026): `carbo_mkt_midias(canal, tipo,
   ref, seller)` lista o que já estava no espelho (anexos do ML; fotos/vídeos da
   devolução e imagens do chat da Shopee), com a chave da mensagem que a tela já
   recebe (ML conversa `id`, ML reclamação `em`, Shopee `id`). O arquivo do ML só
   abre com o token: `ml-posvenda` acao `anexo` (JWT; `carbo_ml_anexo_conferir`
   prova que o arquivo é do item) baixa UMA vez, guarda no bucket PRIVADO
   `marketplace-anexos` e devolve URL assinada de 1 h. A URL da Shopee vai direto.
   ⚠️ O caminho de download do ML é MEDIDO pela sonda
   (`supabase/consultas/ml_fotos_e_codigo_sonda.sql`), não lido da doc (403).
   ⚠️ Funções NOVAS: as `carbo_ml_posvenda_*`/`carbo_shopee_posvenda_*` não
   foram tocadas. Componente: `components/marketplace/Midias.tsx`.
10. ⚠️ **Só ATENDENTE vira dono sozinho** (`20261222`, dono do processo: "eu
   sou o gestor… não faz sentido"): responder (WhatsApp, ML) ou abrir caso só
   dá o dono a quem é atendente ativo da equipe (`carbo_atend_e_atendente`);
   gestor e líder não. "Assumir"/"Pegar"/"Atribuir" seguem valendo para todos.
   "Por atendente" do painel = só a equipe. Dropdown de responsável
   (`carbo_wa_atendentes`) = só quem tem o app Atendimento.
12. **Painel da CÉLULA, por atendente** (`20261227`, Etapa 7a; chave "Tela atual |
   Tela da célula" em `atendimento…/painel?tela=celula`, `?atendente=`). Conta só
   os números com `carbo_wa_numeros.atendimento` (CADASTRO: SAC, CarboVAPT, Grupo
   Carbo — o CarboZé é dos disparos). `carbo_atendimento_painel_celula` é GERADA
   do texto vivo de `carbo_atendimento_painel` (trocas conferidas; não bateu ⇒ a
   função não nasce e vai a `carbo_migracao_log`). ⚠️ Mudou a regra do painel
   antigo? Gere a da célula de novo pela mesma migração. ⚠️ Em PRODUÇÃO a geração
   NÃO bateu (o painel de lá foi colado à mão e difere do arquivo): a `20261230`
   a criou pelo TEXTO FIXO (a geração rodada sobre o repositório, testada local).
   Mudou o painel atual? Mude a célula junto. ⚠️ "Aguardando o cliente", "Em
   atendimento" e o status da fila leem `carbo_wa_status_agora()` (`20261231`),
   o espelho do `statusEfetivo` das Conversas: mudou um, mude o outro.
   ⚠️ DONO DA RODADA = o
   responsável da conversa no instante que a decidiu (resposta, resolvido, fim
   da janela; a que espera, agora), pelo `carbo_wa_atendimento_hist`. Quem não é
   gestor vê só o próprio (o banco ignora `p_pessoa`); a lista é a EQUIPE.
   A tela atual (todos os números) NÃO mudou — até o marco.
14. **Gestão no ADMIN, canais na barra, monitoria PEDIDA** (`20261229`, 01/12/2026):
   "Horário e metas" e "Escalados" saíram do Atendimento — Admin → Atendimento
   → Painel da célula (botão) e → Escalados (com a bolinha); as funções aceitam
   `carbo_atend_gestao_pode()` além do gestor do app. O `/escalados` do
   Atendimento ficou como DESVIO (`?escalado=` abre o próprio atendimento, pela
   `carbo_atend_escalado_item`); o aviso ao gestor abre o Admin e o
   "resolvido" (a quem escalou) abre o atendimento — nos oito `NotificationBell`
   e no `carbo-push`. Barra do Atendimento: "Atendimento" = Minha fila,
   Conversas (números), Mercado Livre e Shopee com a bolinha
   (`carbo_atend_canais_pendentes`, a régua `esperando` da
   `carbo_atend_mkt_itens`); "Pedidos e pós-venda" = o resto.
   Monitoria: botão "Pedir" (`carbo_atend_monit_pedir`): resolvidas, EM
   ATENDIMENTO agora (FOTO até o instante) e nota do CSAT, N por atendente, de
   quem o gestor marcar; coluna `pedido` vira etiqueta. O sorteio semanal
   continua igual.
13. **CSAT do SAC** (`20261228`, Etapa 7b; NASCE DESLIGADO —
   `carbo_atend_csat_config.ativo`, liga no Admin → Atendimento → CSAT ou por
   `supabase/consultas/csat_sac.sql`). Robô `whatsapp-csat` (cron
   `whatsapp-csat-2min`): conversa do número da pesquisa marcada RESOLVIDA por
   alguém do time, com resposta de gente nas 24 h antes, cliente calado
   depois e janela aberta ⇒ pergunta como mensagem de LISTA (`csat:<id>:<nota>`,
   sem modelo aprovado). ⚠️ Uma por resolução e no máximo uma por cliente a
   cada `intervalo_dias`. ⚠️ A NOTA não vira mensagem da conversa: o webhook a
   entrega a `carbo_atend_csat_responder` e não grava (senão reabriria a
   conversa resolvida); o agradecimento automático é que aparece nela.
   ⚠️ A nota é de quem RESOLVEU. Telas: aba CSAT da tela da célula
   (`components/csat/CsatResumo.tsx` + `hooks/useCsat.ts`, IDÊNTICOS no
   Atendimento e no Admin) e `admin…/atendimento/csat`.
15. **Ao vivo e alertas do gestor** (`20261236`, Admin → Atendimento → Ao
   vivo): `carbo_atend_esperando()` é a régua da Minha fila (mudou lá, mude
   aqui); a tela é `carbo_atend_ao_vivo()` (jsonb) e troca o responsável por
   `carbo_atend_ao_vivo_transferir` (trava `mudou`). Alertas NASCEM DESLIGADOS
   (`carbo_atend_alerta_config`, ligam na tela); recebem os gestores com o app
   Atendimento que não são atendentes da equipe. Cron
   `carbo-atend-alertas-5min`: risco (um por mensagem, ≤ 1 por conversa em
   6 h) e resumo de espera, só no horário. `reference_type = atend_ao_vivo`
   nos oito `NotificationBell` e no `carbo-push`.
16. **Meta por atendente** (`20261237`): `carbo_atend_metas`, CADASTRO por semana
   (`vigente_desde` domingo; `user_id` nulo = equipe; a pessoa vence campo a
   campo). Volume (respondidas, casos) proporcional aos dias disponíveis
   (`carbo_atend_meta_dias`: ausências e entrada/saída). ⚠️ Só desta semana em
   diante: o passado é julgado pela meta que valia. As MEDIDAS são as do Painel
   da célula; a comparação é `apps/admin/src/lib/metaAtendente.ts`. ⚠️ No jsonb,
   `-> campo` de valor nulo é o jsonb `'null'`, que NÃO cai no `coalesce`:
   `nullif(..., 'null'::jsonb)` (o 1º teste escondia a meta da equipe).
17. **Jornada/escala** (`20261238`): `carbo_atend_escala` (CADASTRO por pessoa,
   vigência, dias + horário de Brasília; `dias` nulo = sem escala). Quem diz
   "está no horário" é `carbo_atend_no_horario`, e ela está DENTRO de
   `carbo_atend_disponivel`. ⚠️ Fora do horário = como a PAUSA (fica com o que
   tem); NÃO entra em `carbo_atend_motivo_troca`, senão todo fim de turno jogaria
   a carteira no rodízio. Situação `fora_horario` na Equipe, Ao vivo e Minha fila
   (mudou a ordem das situações, mude nas três). `lib/escalaAtendente.ts` é
   IDÊNTICO no Admin e no Atendimento.
18. **Retorno da monitoria** (`20261240`): avaliação pronta ou revista avisa o
   atendente (`atend_monitoria`, gatilho em `carbo_atend_monitorias`; com
   contestação aberta quem avisa é a resposta). Contestar
   (`carbo_atend_monit_contestar`) conta como ciência e avisa os gestores dos
   alertas + quem avaliou (`atend_monit_contestada`, abre o Admin). Responder =
   MANTER (resposta obrigatória) ou REVISAR (salvar a nova avaliação e então
   `carbo_atend_monit_contestacao_responder('revisada')`, que exige a avaliação
   editada depois da contestação). ⚠️ Uma contestação por VERSÃO da avaliação;
   o histórico mora em `carbo_atend_monit_contestacoes`, nunca sobrescrito.
   Os três tipos estão nos oito `NotificationBell` e no `carbo-push`.
19. **Exportar o Painel da célula** (só tela, `lib/relatorioCelula.ts` no
   Admin): a planilha sai dos MESMOS dados já na tela (painel + metas), nunca de
   consulta própria — senão o arquivo e a tela divergem. CSV `;` + vírgula
   decimal + BOM; vazio = não há medida (nunca zero). Coluna nova no painel ⇒
   coluna nova no `CABECALHO` e no `linhaCsv`, na mesma ordem.
20. **ML e Shopee no placar** (`20261242`, Etapa 9.1): o Painel da célula, a
   meta de "Respondidas" e a planilha contam as respostas que SAÍRAM pelo
   sistema no Mercado Livre e na Shopee (`carbo_atend_mkt_respostas`, interna),
   com o tempo em minutos úteis desde a 1ª mensagem do comprador que esperava.
   `respondidasTotal` (`lib/metaAtendente.ts`) = WhatsApp + marketplace; as
   outras metas seguem do WhatsApp. ⚠️ Marketplace novo entra na função E no
   painel. ⚠️ Resposta dada no painel do ML/Shopee não tem dono e não conta.
21. **Nota baixa no CSAT vira tarefa** (`20261243`, Etapa 9.2): nota até
   `carbo_atend_csat_config.detrator_ate` (padrão 2) avisa os gestores dos
   alertas (`atend_csat_nota_baixa`, `reference_type = atend_csat`, nos oito
   `NotificationBell` e no `carbo-push`) e entra em Admin → Atendimento →
   CSAT → Notas baixas (`?ver=notas&nota=<id>`, `components/csat/NotasBaixas.tsx`
   + `hooks/useCsatNotasBaixas.ts`, só no Admin — o `useCsat.ts` é o idêntico).
   `carbo_atend_csat_detratores` (lista) e `carbo_atend_csat_tratar`
   (em_contato · encerrar com desfecho · reabrir · anotar, trava `p_esperado`).
   ⚠️ "A tratar" é a AUSÊNCIA de linha em `carbo_atend_csat_trato`. ⚠️ O aviso
   sai na transição para nota baixa (4→2 avisa; 2→1 não).
22. **Motivo e desfecho ao resolver** (`20261244`, Etapa 9.3; NASCE DESLIGADO —
   `carbo_atend_tab_config`, liga em Admin → Atendimento → Motivos). Lista é
   CADASTRO (`carbo_atend_tab_itens`, desativar nunca apaga). Os TRÊS "Resolver"
   das Conversas passam por `useResolverConversa`
   (`components/conversas/ResolverComMotivo.tsx`): desligado, resolve direto;
   ligado, diálogo → `carbo_wa_resolver_tabulado` (chama a
   `carbo_wa_definir_status` e grava na mesma transação). ⚠️ A chave da
   resolução é o `desde` do servidor (= `carbo_wa_atendimento_hist.desde`):
   é por ele que o relatório (`carbo_atend_tab_resumo`) acha as SEM
   classificar. Botão de resolver novo nas Conversas: use o hook, nunca o
   `useDefinirStatus` direto.
23. **Resumo semanal ao gestor** (`20261245`, Etapa 9.4; NASCE DESLIGADO —
   `carbo_atend_resumo_config`, liga no botão "Resumo semanal" do Painel da
   célula, `?resumo=1`). Cron `carbo-atend-resumo-semanal` (segunda 8h37):
   uma notificação `atend_resumo_semanal` (`reference_type = atend_resumo`,
   id = o domingo; nos oito `NotificationBell` e no `carbo-push`) para
   `carbo_atend_alerta_destinatarios`, abrindo o painel em `?semana=`.
   ⚠️ Os números vêm do PRÓPRIO `carbo_atend_celula_painel`, nunca de conta
   paralela: a guarda `carbo_atend_exige_gestao` aceita a marca LOCAL
   `carbo.atend_resumo = on` só SEM requisição do PostgREST (quem liga é
   `carbo_atend_resumo_montar`). Mudou a guarda, mantenha a exceção.
   ⚠️ Uma vez por semana: linha com `enviado_em` em `carbo_atend_resumos`.
24. **Feedback 1:1** (`20261246`, Etapa 9.5): `carbo_atend_feedbacks` +
   `carbo_atend_feedback_acoes` (combinados com prazo), escrita só por função.
   Admin → Atendimento → Feedback 1:1 registra (`carbo_atend_fb_salvar`);
   Atendimento → Meus 1:1 lê (`carbo_atend_fb_meus`, SEM a nota privada), marca
   combinado (`carbo_atend_fb_acao`, o dono ou a gestão) e dá ciência. Avisos
   `atend_feedback` (ao atendente) e `atend_feedback_ciente` (a quem registrou),
   `reference_type = atend_feedback`, nos oito `NotificationBell` e no
   `carbo-push`. ⚠️ Os números são FOTO do dia do registro (4 semanas fechadas do
   `carbo_atend_celula_painel` + CSAT 28 dias, `carbo_atend_fb_numeros`).
   ⚠️ Depois da ciência o registro congela. `components/feedback/Feedback1a1Ui.tsx`
   é IDÊNTICO no Admin e no Atendimento — mudou um, copie o outro.
   Conferência da Etapa 9: `supabase/consultas/celula_etapa9_conferencia.sql`.
25. **Trilha de treinamento no Academy** (01/12/2026, Etapa 9.6): o curso
   "Atendimento e pós-venda CarboZé" sai de `docs/treinamento-atendimento/`
   (vídeos narrados com `gerar-videos.mjs`, SQL do curso com `gerar-sql.mjs`
   → `carbohub-produtos/supabase/_aplicar_manual/200`). ⚠️ Fluxo do pós-venda
   ou tela do Atendimento mudou ⇒ o vídeo que a mostra fica velho: gere de novo
   e troque o MP4 na aula. Questões com âncora de apoio usam a MESMA `ancora()`
   do `Markdown.tsx` do Academy.
   **O curso do GESTOR** (02/12/2026, "Gestão da célula de atendimento",
   `docs/treinamento-atendimento/gestor/`, `TRILHA=gestor` nos dois geradores →
   `carbohub-produtos/supabase/_aplicar_manual/201`): rotina, equipe/escala/
   distribuição, dimensionamento, Ao vivo/alertas/escalados, números e
   monitoria/1:1, com os prints do Admin. Mudou o Admin → Atendimento ⇒ revise.
   **Dimensionamento** (`20261247`, Admin → Atendimento → Dimensionamento):
   `carbo_atend_dimensionamento(semanas)` (jsonb, gestão) = chegadas por dia ×
   hora (rodadas que pedem resposta nos números da célula + ML/Shopee
   respondidos pelo sistema) × minutos (PARÂMETRO, estimado) ÷ 60 ÷ ocupação,
   para cima com folga de 0,25, contra a escala vigente hoje (fração da hora).
   ⚠️ A régua de "chegada" é a do Painel da célula (`carbo_atendimento_rodadas`
   com `pede`) e a do placar do marketplace (`carbo_atend_mkt_respostas`):
   mudou lá, confira aqui. ⚠️ Sem escala = fora da conta (listado na tela).
26. **Produção do dia por pessoa** (`20261285`, 21/12/2026, Admin → Atendimento
   → Ao vivo, seção "Produção", `?producao=ontem`; `components/atendimento/
   ProducaoDoDia.tsx`, `lib/producaoAtendimento.ts`): respondidas, tempo,
   conversas, enviadas, por conversa, resolvidas, marketplace e a faixa por
   hora. `carbo_atend_producao(de, ate)` (jsonb, gestão) repete as contas do
   `carbo_atendimento_painel` (o Resumo das Conversas), com a MESMA janela de
   contexto das rodadas: mudou lá, mude aqui — as duas telas são comparadas
   lado a lado. ⚠️ Conta TODOS os números de WhatsApp (o Painel da célula só os
   da célula) e mostra "N no CarboZé" sob Enviadas. ⚠️ Enviadas nunca vira
   ranking nem meta: vai sempre com "Por conversa" (o mesmo total pode ser
   muitos clientes ou muito vai-e-vem). ⚠️ As telas do Admin → Atendimento usam
   TRÊS conjuntos de números diferentes (filas · `atendimento` · CSAT) e não
   fecham entre si — os achados da revisão estão na Etapa 10 do PLANO. Antes
   de aplicar o plano de segurança por app, regere o `carbo_seg_uso`.
11. **Escalar para o gestor** (`20261225`): `carbo_atend_escalados`; o
   atendente escala (motivo), os gestores (`carbo_is_gestor` + app) recebem
   `atend_escalado`, a aba `atendimento…/escalados` lista, só GESTOR resolve.
   O escalado sai da carga/Minha fila de quem escalou e das MÉTRICAS.
   ⚠️ `carbo_atendimento_rodadas` agora é um WRAPPER que filtra os escalados
   sobre `carbo_atendimento_rodadas_todas` (a regra das rodadas mora LÁ): troca
   no texto vivo da regra é na `_todas`, nunca no wrapper.
   ⚠️ Decisão da devolução da Shopee (aceitar = reembolso, propor, aceitar
   proposta, contestar) só para gestor, no banco
   (`carbo_shopee_posvenda_preparar_acao`) e na tela; log em `shopee_posvenda_acoes`.
   **Retorno ao atendente** (`20261270`, 09/12/2026, chamado do TI): o
   `atendimento…/escalados` voltou a ser TELA — "Meus escalados" (menu
   Atendimento), SÓ o que a pessoa escalou, gestor inclusive
   (`carbo_atend_escalados_meus`, `?aba=abertos|retorno&escalado=`); o aviso
   "resolvido" abre nela com o item no topo. A gestão de todos segue no Admin.
   Escalado de CONVERSA vira recado interno (`carbo_wa_notas`) ao escalar,
   resolver (o retorno) e desfazer — gatilho `trg_escalado_recado`, que nunca
   derruba a escalada. ML e Shopee não têm recado: o retorno mora só na tela.

### ⚠️ Conversas e Esteira a 500 vendas/semana: o teto e o índice (19/10/2026)
Queixa do dono do processo: *"demora para abrir"* e *"diz que foi enviada
mensagem mas o cara não aparece aqui quando pesquisa"* (Deividi Rodrigues: NF
LIDA em 12/10, "0 de 435" na busca). Três causas, todas já conhecidas do repo:

```
Conversas  .limit(1000) em carbo_wa_conversas (1 linha por MENSAGEM)   = 2–3 dias
           a view cruzava a bling2_esteira inteira só para o NOME
           vínculo aproximado sem índice em carbo_msg_envios      custo ao QUADRADO
Esteira    .limit(1000) no quadro · lotes de 200 pedidos nos AVISOS (até 7
           linhas por pedido ⇒ >1.000, "sem registro de envio" em aviso LIDO)
           · recompra, carrinho, parados e rastreio sem paginar
```

`20261099`: três índices, a view sem a esteira (nome das tabelas do pedido,
troca no texto vivo com backup) e `carbo_wa_caixa(numero, dias)`. Medido num
Postgres local com o volume deles: **49 s → 0,3 s** a consulta da tela; a caixa
de 30 dias (4.494 conversas) em 0,6 s.

1. ⚠️ **A lista é RESUMO, a conversa aberta é INTEIRA.** `carbo_wa_caixa`
   devolve por conversa só as mensagens que o `agruparConversas` lê; a linha do
   tempo vem de `useMensagensDaConversa`. Conferido rodando o `agruparConversas`
   nas duas entradas: 317 conversas, ZERO diferenças. ⚠️ Campo novo que a lista
   passe a ler em `MensagemConversa` tem de entrar no `jsonb_build_object` da
   função — senão chega nulo na lista, calado.
2. ⚠️ **`jsonb`, nunca `setof`**: o teto de 1.000 do PostgREST vale para RPC.
3. **A lista desenha 100 por grupo** ("Mostrar mais"); busca e filtros valem
   sobre TODAS.
4. ⚠️ **O Realtime da lista é ADIADO (8 s)**: cada aviso muda de status três
   vezes, e cada evento recarregava a caixa inteira. A conversa aberta
   recarrega na hora.
5. **Front antes do SQL não quebra**: sem a função (`PGRST202`) a lista cai na
   consulta antiga, com o teto, e avisa no console.
6. ⚠️ **Toda leitura da Esteira pagina** (`lerTudo`, ordem estável) e `.in()`
   vai em lotes de 100 ids **paginados** (`lerPorIds`): lote de ids não é lote
   de linhas. `lib/lerTudo.ts` entrou no `ops` e no `atendimento` (cópia do
   `admin`), porque o hook é idêntico nos três.
7. ⚠️ **"esperando: rastreio" na etapa `etiqueta` NÃO é falha de envio**: desde
   a `20260928` as mensagens com rastreio exigem o código da TRANSPORTADORA, e a
   Jadlog só o gera na coleta. Etiqueta gerada e nunca postada segura o aviso —
   é a logística parada, não o WhatsApp. O BLOCO 5 da `20261099` mede quanto.
8. ⚠️ **O `whatsapp-meta` NÃO regrava linha já segurada pelo mesmo motivo**
   (19/10/2026). A fila tinha 34 linhas, todas seguradas, regravadas a cada
   minuto: update idêntico é evento de Realtime, e cada evento recarregava as
   abas de Conversas/Esteira — com a tela antiga (49 s) aberta numa segunda de
   manhã, a fila foi a 25,9 s (11,8 s de PLANEJAMENTO) e às 9h não saiu aviso
   nenhum. ⚠️ Gravação que não muda nada numa tabela publicada no Realtime NÃO
   é de graça. ⚠️ E aba aberta antes do deploy continua com o código velho
   até o F5.
9. ⚠️ **O `whatsapp-meta` gera o código CZ antes de ler a fila**
   (`carbo_gerar_codigos_pedido`, idempotente, advisory lock). Medido: 116
   "confirmado" perdidos, e nos 116 o código chegou em até 5 min — mas o card
   já tinha ido para "NF emitida", e a fila só oferece a etapa ATUAL. Etapa que
   dura menos que o cron de que ela depende nunca é avisada, calada.
   ⚠️ `"enviados"` no `net._http_response` sai de QUATRO funções (meta,
   kanban-n8n, agendadas, carbo-push); a do `whatsapp-meta` é a única com
   `"nao_contatar"` — filtre por ela (`20261102`).
10. ⚠️ **A fila é a consulta mais cara do banco** (27,7% do tempo em 19/10,
   `pg_stat_statements`), e quem a montava eram TRÊS: o `whatsapp-meta`
   (precisa), o `kanban-n8n` (lia de minuto em minuto sem ter etapa na
   Evolution) e o contador "na fila" de CADA aba de Mensagens ao cliente. Hoje o
   `kanban-n8n` só lê a fila se houver template ATIVO com `canal_envio =
   'evolution'`, e o contador relê de 5 em 5 min, sem reler no foco. ⚠️ Leitura
   nova da `carbo_msg_fila` (tela ou função) é custo somado ao do envio: com o
   banco ocupado é a leitura do `whatsapp-meta` que estoura os 8 s, e naquele
   minuto nenhum aviso sai. Timeout ATRASA (a fila é estado), mas etapa curta
   some.

### Painel do atendimento — a tela do GESTOR no Atendimento (06/11/2026)
⚠️ **Desde 16/11/2026 (dono do processo) o painel e a aba Assuntos valem para QUEM TEM O APP**,
não só gestor (`20261162`: `carbo_atendimento_painel_pode()` nas quatro consultas de leitura;
menu "Acompanhamento", atalho no Início). ⚠️ Isso inclui os números POR PESSOA: quem atende
vê os colegas. **ALTERAR horário e metas continua só do gestor** (`carbo_atendimento_gestor()`
em `carbo_atendimento_config_definir`, e o botão só aparece para `isGestor`). O texto abaixo
que diz "gestor" descreve a origem da tela.
Pedido do dono do processo: TMA, TMPR etc. *"para gestores acompanharem … e
poderem cobrar quem atende"*. Medido no dia anterior: ~15 de cada 100
mensagens que pediam resposta tinham resposta; Loja e Clube sem resposta havia
4 semanas, e nenhuma tela mostrava.

```
supabase/migrations/20261148000000_painel_do_atendimento.sql
  carbo_atendimento_gestor()        carbo_is_gestor E o app (= isGestor da tela)
  carbo_atendimento_config          horário de atendimento e metas (CADASTRO, linha única)
  carbo_wa_atendimento_hist         histórico de status (gatilho em carbo_wa_atendimento)
  carbo_wa_pede_resposta(tipo,txt)  "ok"/👍/resposta automática do cliente NÃO pedem
  carbo_wa_tema / carbo_wa_risco    assunto e risco (Procon, golpe…) por palavra-chave
  carbo_minutos_uteis(...)          tempo só dentro do horário de atendimento
  carbo_atendimento_rodadas(...)    a BASE (interna, sem execute para authenticated)
  carbo_atendimento_painel(de,ate,numero)       jsonb, tudo agregado
  carbo_atendimento_pessoa(de,ate,pessoa,numero) o detalhe para cobrar
apps/atendimento/src/hooks/usePainelAtendimento.ts · pages/PainelAtendimento.tsx  (/painel)
```

1. ⚠️ **O cálculo mora no BANCO, a tela só divide e formata.** É o número que
   o gestor cobra; duas definições de "respondida" dariam duas cobranças.
2. **As definições** (cabeçalho da migração): RODADA = mensagens do cliente
   desde a última resposta de GENTE (aviso automático não encerra; silêncio de
   24 h encerra). TMR = toda rodada que pede; TMPR = só a 1ª de cada
   atendimento (episódio sem silêncio > 24 h); TMA = 1ª mensagem do cliente →
   última resposta de gente, com "mensagens por atendimento" ao lado (em
   assíncrono o TMA não mede esforço). Mediana e p90 sempre; tempo corrido E
   útil (`carbo_atendimento_config`). FCR = 1 rodada, respondida, cliente não
   voltou pedindo nada em 7 dias.
3. ⚠️ **"Fechada sem resposta" é métrica PRÓPRIA**: rodada que pedia, ninguém
   escreveu, alguém marcou resolvido/aguardando. Sem ela, fechar sem responder
   MELHORA o tempo de resposta (a armadilha da Intercom). SLA = dentro da meta
   ÷ que PEDEM (não ÷ respondidas), pelo mesmo motivo.
4. ⚠️ **`carbo_wa_pede_resposta` é ESPELHO de `pareceEncerramento`**
   (`apps/atendimento/src/lib/conversas.ts`): a mesma lista de palavras e de
   emoji. Mudou uma, mude a outra (há teste em
   `src/test/whatsapp-meta/conversas.test.ts`). É SUBTRATIVA — sobrou palavra,
   pede. ⚠️ "dia/tarde/noite" e "sem/problema/avaria/entrega" ficam FORA da
   lista: "Bom dia" abre conversa, "sem entrega"/"avaria" são reclamação. A
   resposta automática do WhatsApp Business do CLIENTE ("agradece seu
   contato. Como podemos ajudar?") só existe no SQL.
5. ⚠️ **O histórico de quem resolveu começa em 06/11/2026.**
   `carbo_wa_atendimento` só guardava o estado ATUAL; o gatilho passou a
   gravar cada troca (erro nele vira WARNING, nunca derruba o clique). Antes
   disso só há o `retrato` (o estado de cada conversa no dia) e as linhas de
   `carbo_wa_resolvidas`. Reabertas/resolvidas por pessoa leem só `origem =
   'tela'`; a tela diz "desde 06/11".
6. ⚠️ **`numero_id = numero_id`, nunca `is not distinct from`**: com ele o
   lateral do histórico virou seq scan por rodada (0,94 s → 0,35 s medido).
   `numero_id` é NOT NULL nas duas tabelas.
7. ⚠️ **No SQL Editor as funções do painel RECUSAM** (sem usuário não há
   gestor) — está certo. Confira pela base:
   `carbo_atendimento_rodadas(now() - interval '30 days', null)`.
8. Medido num Postgres local: ~0,25 s no volume real (30 dias), ~1,8 s com 4×.
   A tela relê de minuto em minuto (é a fila de AGORA), uma consulta por
   gestor, nunca por time.
9. ⚠️ **O que a revisão do SQL pegou, e não se desfaz:**
   - a resposta casa com o EPISÓDIO DA RODADA (`ep_resp`), não com o dela:
     resposta dada > 24 h depois (modelo da Meta) virava "perdida" e a demora
     sumia do TMR;
   - empate de instante: a mensagem de GENTE vem antes (senão o desempate era
     o wamid, aleatório);
   - `carbo_wa_atendimento_hist.marca` = DECISÃO de status; trocar responsável
     não é resolver (1 resolução + 2 trocas davam 3 "resolvidas");
   - marca comparada pelo `em` (servidor), nunca pelo `desde` (navegador), e
     com a última mensagem que PEDE (um 👍 depois não anula o fechamento);
   - autoria = `auth.uid()` antes de `atualizado_por` (o navegador manda o
     campo; confiar nele deixava lançar "fechou sem responder" em nome alheio);
   - BASES: taxa = respondidas ÷ `pedem_encerradas`; SLA = dentro da meta ÷
     `sla_base` (a que espera só entra depois de passar da meta); FCR e
     reabertura só julgam o que tem 7 dias (`fcr_base`, `*_maduras`) — o de
     ontem sairia sempre perfeito;
   - "nada", "ate" e "foi" saíram da lista de agradecimento ("até agora nada",
     "chegou nada"), e a resposta automática fraca exige DUAS frases.

### Assuntos do atendimento — aba "Assuntos" do /painel (06/11/2026)
Pedido do dono do processo: saber o que os clientes falam (reclamação dividida
em "não recebeu", "não funcionou"…, elogio, dúvida), para mensurar problema e
achar elogio rápido. A lista NÃO foi inventada: saiu da leitura das 2.286
mensagens de cliente de 22/08 a 06/11 (os três números).

```
supabase/migrations/20261149000000_assuntos_do_atendimento.sql
  carbo_wa_assunto_grupos / carbo_wa_assuntos   CADASTRO (6 grupos, ~40 assuntos, regex por assunto)
  carbo_wa_texto_chave(text)        a normalização que as regras leem
  carbo_wa_assuntos_calcular(...)   classifica um CONJUNTO (interna)
  carbo_wa_msg_assunto + _versao    o CACHE; cron `atendimento-assuntos-classificar` (17 * * * *)
  carbo_wa_assuntos_janela(...)     a leitura: cache + o que falta, calculado na hora
  carbo_atendimento_assuntos(de,ate,numero)            a aba (jsonb)
  carbo_atendimento_assunto_clientes(de,ate,filtro,…)  quem falou (paginado)
apps/atendimento/src/components/painel/Assuntos.tsx   (?aba=assuntos&grupo=&topico=)
```

1. ⚠️ **Assunto é CADASTRO**: regra nova/corrigida = UPDATE em
   `carbo_wa_assuntos.padrao`, sem deploy. O gatilho RECUSA expressão inválida
   e sobe a versão; o cache se refaz no cron seguinte.
2. ⚠️ **Classifique REGRA POR REGRA, nunca mensagem por mensagem.** O Postgres
   guarda só 32 regex compiladas: percorrer ~40 regras por mensagem recompila
   todas, toda vez — 34 s nas 2.286; regra por regra (`cross join lateral …
   offset 0`) 0,9 s. Sem o `offset 0` o planejador inverte e volta aos 34 s.
3. **UM assunto por grupo** (vence a menor `ordem`), vários grupos por
   mensagem. `exclusivo` (resposta automática de outra empresa) vale sozinho;
   `so_se_vazio` (cumprimento, "ok obrigado", pedido genérico de ajuda) só
   quando nada mais casou; `suprime` tira assunto/grupo (toda reclamação tira
   o elogio; as de produto e entrega tiram "onde está o pedido").
4. ⚠️ **"ml" é mililitro.** Mercado Livre só com preposição (`no|pelo|via ml`):
   "10 ml" era lido como compra no Mercado Livre.
5. ⚠️ **O cache ACELERA, nunca decide**: cron parado deixa a aba mais lenta,
   não errada. Medido local com os índices de produção: ~0,35 s (30 dias), ~0,85 s com 4×.
6. ⚠️ **Isto CORRIGE o "pede resposta" das RODADAS** (20261148): resposta
   automática, "chegou tudo certo", "ainda tenho 4 frascos" e "comprei no ML"
   contavam como esperando resposta. A `carbo_atendimento_rodadas` ganhou
   a troca em TRÊS trechos do texto VIVO (BLOCO 3). ⚠️ A 1ª versão conferia o
   md5 do corpo inteiro contra o repo e produção diferia: troque trecho, nunca corpo. ⚠️ A tela de Conversas
   continua com `pareceEncerramento` (só palavras) — divergência ASSUMIDA.
7. A conta da aba é CLIENTE, não mensagem. `carbo_wa_tema` (os temas grossos
   da fila) continua por palavra: derivá-lo do cadastro seria regex por chamada.
   A tabela "Assuntos" antiga (por tema) saiu da Visão geral e de Horários.

### Segredo de função: FECHE quando ele não existe
Padrão obrigatório em toda edge function chamada por máquina:

```ts
if (!SEGREDO || informado !== SEGREDO) return 401;   // certo
if (SEGREDO && informado !== SEGREDO) return 401;    // ERRADO: sem secret, aceita tudo
```

O `CRON_SECRET` já sumiu uma vez neste projeto — 25 h de sincronismo morto, com
`pg_cron` marcando `succeeded` o tempo todo, porque `net.http_post` é assíncrono
e o sucesso dele é ter POSTADO. Naquela vez a ausência travou tudo, que é o modo
seguro. Na forma errada acima ela **abriria** — e no `kanban-n8n` isso é
qualquer pessoa disparando WhatsApp para a base.

Separe as recusas: **401** para segredo errado (problema de quem chama), **500**
com mensagem explícita para segredo ausente no servidor (problema nosso). Um 401
para os dois faz a falha de configuração se disfarçar de chamada indevida — foi
esse disfarce que custou o dia de diagnóstico.

⚠️ **`WEBHOOK_OBSERVAR=1` é a porta destrancada do `ecommerce-webhook`**, e ela
existe de propósito: os cinco validadores hoje FECHAM sem segredo, e virar isso
às cegas derrubaria a entrada de pedido de quem está vendendo. O modo de
observação registra a recusa e deixa passar, para se ler o log antes de fechar.

O defeito era o INCENTIVO INVERTIDO: só havia rastro quando algo era recusado —
ou seja, o sinal aparecia exatamente quando ainda **não** se devia fechar, e
sumia quando se **devia**. Um dia limpo era indistinguível de "a variável já foi
removida", e é assim que provisório vira definitivo. Desde 31/08 a porta se
anuncia a cada requisição: **`grep PORTA_ABERTA` nos logs responde "está
ligado?"** sem abrir o painel do Supabase.

Fechar = remover o secret e fazer deploy. ⚠️ E o deploy é o push em `main`
(`ecommerce-webhook` está na lista `dep`) — remover o secret sozinho não basta
se a função no ar for antiga.

### Importar quadro do Trello — Quadros do Marketing (08/10/2026)
Botão **"Importar do Trello"** em `mkt.carbohub.com.br/quadros`: lê o JSON de
export do Trello e cria um quadro NOVO. `apps/mkt/src/lib/trelloImport.ts` é
PURO (monta as linhas e o resumo); `components/board/ImportarTrello.tsx` mostra
o resumo ANTES e grava na ordem das FKs. Falhou no meio ⇒ apaga o quadro criado.

1. ⚠️ **Arquivado entra arquivado, nada é descartado** — o pedido foi "não
   perder os dados". O primeiro quadro tinha 37 cartões visíveis e 471 de
   histórico.
2. ⚠️ **Anexo enviado ao Trello (`isUpload`) vira LINK para o Trello**: abre só
   com login lá e morre com o quadro de lá (no primeiro quadro: 481 arquivos,
   2,3 GB). Trazer o arquivo exigiria a chave de API do Trello. O resumo AVISA.
3. ⚠️ **O export traz só as últimas 1.000 ações**, e é de lá que vêm os
   comentários — o resumo diz a data de corte.
4. Pessoa casa por PRIMEIRO NOME e só se o casamento for ÚNICO (desempate:
   sobrenome, usuário do Trello, time de quem importa); comentário de quem não
   casou entra com o nome no texto, em nome de quem importou. ⚠️ A lista é o
   time INTERNO inteiro (`profiles` com departamento) — só o departamento de
   quem importa deixou a Mirian (Marketing) de fora quando importou alguém do
   TI. E o diálogo deixa ESCOLHER a pessoa à mão antes de gravar.
5. ⚠️ **Toda linha leva TODAS as colunas**: no insert em lote o PostgREST usa a
   união das chaves, e coluna ausente numa linha vira NULL, não o default.

⚠️ **Importar não basta: o quadro chegou ILEGÍVEL**, e só renderizando se viu.
Três defeitos, todos de EXIBIÇÃO, nenhum de dado:
1. Descrição e comentário do Trello são MARKDOWN, com link no formato
   `[url](url "smartCard-inline")`. Mostrado cru, virava parede de colchetes.
   Hoje `lib/textoRico.tsx` renderiza (sem HTML injetado, sem biblioteca) e dá
   NOME ao link sem rótulo ("Planilha Google", "Pasta no Drive").
2. A capa guarda a CHAVE da paleta e o cartão pintava a chave crua:
   `"lime"` = verde-néon, `"sky"` = faixa INVISÍVEL. Hoje passa por `LABEL_COLORS`.
3. Os 4 campos personalizados eram `cardFront: true` no Trello e aqui só
   apareciam no detalhe — parecia dado perdido. Hoje vão para a FRENTE do
   cartão (`CamposNaFrente`, por contexto). Vale para todo quadro, não só o
   importado: campo preenchido aparece na frente.
E o checklist mostrava data + responsável VAZIOS em cada item (88 campos num
checklist de 44): agora só aparecem preenchidos ou ao passar o mouse.

⚠️ **Segunda rodada (08/10/2026), comparando lado a lado com o Trello:**
1. ⚠️ **Cartão de LISTA ARQUIVADA aparecia na Tabela** — 382 das 419 linhas. O
   cartão em si não estava arquivado; a LISTA estava. `useBoard`, `useAllCards` e
   `useWorkspace` agora só trazem cartão de lista ativa, então Quadro, Tabela,
   Calendário, Timeline, Dashboard e Mapa concordam.
2. **Filtro de membros = pessoas do QUADRO** (`pessoasDoQuadro`), com o time do
   departamento só de reserva. A lista do departamento não tinha a Mirian nem a
   Emmily, que são exatamente quem trabalha no quadro.
3. **Capa CHEIA** é `cover = 'full:<cor>'` (sem migração): cartão inteiro na cor,
   só o título. Capa e lista usam o TOM (`tomDaCapa`/`fundoDaLista`, `color-mix`
   com o fundo do cartão) — a cor cheia da paleta gritava mais que o título.
4. **Etiqueta é BARRINHA**; clicar abre o texto de todas (preferência no
   `localStorage`, como no Trello).
5. ⚠️ **Empate de `pos`** existe no Trello (Eloi × Formulário na lista Mirian) e
   ele desempata pela ORDEM do arquivo — o import soma `ordem × 1e-6`.
6. ⚠️ **Comentário além das 1.000 ações** (no primeiro quadro: 1.245 em 255
   cartões) só vem pela API do Trello — junto com a cópia dos anexos.

⚠️ **Terceira rodada: os ARQUIVOS e os comentários vêm pela API** (botão
**"Trello"** no cabeçalho do quadro, só aparece em quadro importado). Objetivo
do dono do processo: *tudo no nosso banco*, o Trello deixa de ser necessário.

```
supabase/functions/trello-migrar           a ÚNICA que fala com o Trello
apps/mkt/src/components/board/TrazerDoTrello.tsx
supabase/migrations/20261060000000_mkt_anexos_e_comentarios_do_trello.sql
bucket mkt-anexos (PRIVADO, sem limite próprio desde a 20261097; o global é 5 GB)   Secrets TRELLO_KEY / TRELLO_TOKEN
```

1. ⚠️ **Chave e token só na função.** Destino FIXO (`trello.com/1/cards/…/
   download/…` e `api.trello.com/1/boards/<id>/actions`), sem URL livre — senão
   vira proxy que leva o token para qualquer servidor. O "Segredo" da tela do
   Trello NÃO é usado. Terminada a migração, revogar o token e remover a função.
2. **Upload em partes de 6 MB (TUS)** — o maior arquivo tem 243 MB e não cabe
   na memória da função. O limite GLOBAL do Storage (Settings) tem de ser
   ≥ 300 MB, senão os 8 maiores falham.
   ⚠️ **Desde 16/10/2026 o bucket NÃO tem limite próprio** (`20261097`, dono do
   processo: "pode deixar sem limite isso por card"): um vídeo de anúncio passou
   dos 300 MB e levou 413. Manda o GLOBAL, hoje **5 GB** (teto do plano com o
   spend cap ligado). A tela espelha em `LIMITE_BYTES` (`lib/mktArquivos.ts`)
   para recusar ANTES de subir, e traduz o 413 — sem isso o arquivo subia
   inteiro, em partes, e só no fim vinha "Maximum size exceeded" em inglês.
3. ⚠️ **A linha só vira `kind='arquivo'` DEPOIS de o arquivo estar no bucket.**
   Marcar antes tiraria da lista de pendentes um anexo que não abre. Rodar de
   novo é o jeito de retomar.
4. **Comentário casa pelo INSTANTE de criação do cartão** (o id do Trello o
   carrega, e o import gravou exatamente ele) — o nome pode ter mudado depois.
   Empate no mesmo segundo sem nome que desempate: não escolhe. Duplicata cai
   por `trello_action_id` (índice único) ou, nos 104 que vieram no JSON, por
   cartão + instante.
5. **`casarPessoas` é a MESMA regra do import** (extraída de
   `montarImportacao`). Duas cópias divergiriam e o mesmo autor sairia com
   nomes diferentes no mesmo cartão.

**"Sincronizar com o Trello"** (09/10/2026, `20261065`, botão **Trello** do
quadro): até a virada o time segue no Trello, e o quadro daqui ACOMPANHA.
`lib/trelloSync.ts` (PURO) compara o quadro vivo — lido pela ação `quadro` da
`trello-migrar` — com o daqui e devolve o plano; `SincronizarTrello.tsx`
mostra cartão a cartão o que muda e só grava no "Aplicar".
1. ⚠️ **O Trello vence no que veio de lá; o que NASCEU AQUI fica.** "Veio do
   Trello" = tem `trello_id`, ou foi gravado pela importação (até 30 min depois
   de o quadro nascer). Sem essa separação, cartão criado aqui seria lido como
   "apagado no Trello".
2. ⚠️ **Apagado no Trello é ARQUIVADO aqui, nunca apagado** — comentário, anexo
   e histórico ficam.
3. ⚠️ **O import não guardou o id do Trello.** A 1ª sincronização liga pelo
   instante de criação (só casamento ÚNICO) e grava `trello_id` em listas,
   cartões, etiquetas, campos, checklists e itens; dali em diante o elo é o id.
4. ⚠️ **Membro só SAI se for pessoa casada com alguém do Trello** — falha de
   casamento por nome não pode tirar gente do cartão. Anexo nunca sai; só entra.
5. Posição: diferença ≤ 0,5 não conta (o import somou fração de desempate).
6. Comentários e arquivos continuam nas seções "Comentários" e "Arquivos" do
   mesmo diálogo — rode depois de sincronizar.

**Itens arquivados** (09/10/2026, botão **Arquivados** do quadro,
`components/board/ItensArquivados.tsx`): cartões e listas arquivados, com busca,
Restaurar e Excluir. ⚠️ Cartão de LISTA arquivada não está arquivado — restaurar
a lista traz os cartões dela; restaurar um cartão cuja lista está arquivada
restaura a lista JUNTO (senão voltaria para um lugar que ninguém vê). ⚠️ Excluir
segue a regra do "Excluir quadro": arquivos (atual, capa, web e versões) saem
do bucket ANTES da linha, e recusa se outro quadro ESPELHA o cartão. O cartão
arquivado aberto pelo painel mostra a faixa "arquivado" com Restaurar.

**Menu do cartão, edição rápida e filtro completo** (09/10/2026, `20261066`) —
as três ALTA que faltavam do mapeamento Trello × sistema:
1. **Mover** (`mkt_cartao_mover`, ATÔMICA) e **Copiar** (`lib/cartaoCopiar.ts`)
   para qualquer lista de qualquer quadro, com posição. ⚠️ Entre quadros,
   etiqueta casa por nome + cor (criada no destino se faltar) e campo por
   nome + tipo (sem par, o valor sai) — sem isso o cartão chegaria com
   etiquetas que a tela do destino não pinta. ⚠️ Copiar COPIA o objeto no
   bucket, nunca compartilha: excluir um cartão apaga os arquivos dele. ⚠️
   Cartão movido para outro quadro leva o `trello_id`; a sincronização do
   quadro de origem o PULA (`movidosParaFora`), senão ele voltaria duplicado.
2. **Seguir** (`mkt_card_seguidores`): OPT-IN, avisa no sininho
   (`mkt_seguindo`) comentário, mudança de lista e arquivamento — nunca para
   quem fez. ⚠️ Membro NÃO segue sozinho (no Trello segue): passar a avisar
   todo membro de todo cartão de uma vez é o sininho com 70 itens. Os gatilhos
   nunca derrubam a gravação. `mkt_seguindo` está no `TYPE_CONFIG` dos OITO.
   **Ingressar/Sair** e **Copiar link** (`/cartao/<id>`) não precisam de banco.
3. **Edição rápida** (`components/board/EdicaoRapida.tsx`): lápis no hover ou
   tecla **E** sobre o cartão. ⚠️ Em ESPELHO, conteúdo edita o ORIGINAL; Mover
   e Arquivar agem sobre o próprio espelho. O **círculo de concluído** na frente
   é o MESMO `is_complete` da data.
4. **Filtro** (`lib/mktFilter.ts`): palavra-chave em título E descrição, sem
   membros, atribuídos a mim, vários membros, concluído, sem datas, atrasado,
   entrega em 1 dia/semana/mês, sem etiquetas, atividade, Qualquer/Todas e
   recolher listas vazias. ⚠️ Busca SALVA antiga não tem `modo` e vale como
   "todas" — era o que ela fazia. ⚠️ Palavra-chave e De/Até são SEMPRE E. ⚠️
   Opções que dependem de descrição/concluído/atividade só aparecem no filtro
   do QUADRO (`completo`): a busca entre quadros não lê esses campos.
   ⚠️ "Atividade" lê `mkt_cards.updated_at` — cartão importado nasceu com a data
   da IMPORTAÇÃO, e comentário não mexe nela.

**Ações da lista e capa no cartão aberto** (09/10/2026, `20261067`):
1. Menu da lista (`components/board/AcoesDaLista.tsx`): copiar lista, mover
   lista (inclusive para outro quadro), mover todos os cartões, ordenar por
   (criação, nome, entrega), seguir lista e arquivar todos os cartões.
   ⚠️ `mkt_lista_mover` e `mkt_lista_mover_cartoes` chamam a
   `mkt_cartao_mover` cartão a cartão — a regra de remapear etiqueta/campo
   entre quadros mora num lugar só. ⚠️ Mover LISTA leva os ARQUIVADOS junto
   (senão ficariam no quadro antigo apontando para lista de outro); mover os
   CARTÕES leva só os ativos. ⚠️ Copiar lista nasce ARQUIVADA e só aparece no
   fim: falhou no meio, a cópia parcial fica em "Arquivados" e a mensagem diz.
   Espelho copiado continua espelho do MESMO original.
   ⚠️ Lista movida leva o `trello_id`; a sincronização do quadro de origem a
   PULA (`listasMovidasParaFora`), como já fazia com cartão.
   Seguir lista (`mkt_lista_seguidores`) avisa quando um cartão ENTRA nela —
   criado ou movido —, opt-in, nunca quem fez.
2. **A capa tem botão no cartão aberto** (pedido do time, 09/10/2026): faixa da
   cor no topo do modal e o painel "Capa" (tamanho faixa/cheia, cores,
   remover). Antes só existia na edição rápida e ninguém achava.
   `components/board/CapaPainel.tsx` é o MESMO nos dois lugares.

**Datas: calendário, LEMBRETE e REPETIR** (09/10/2026, `20261068`):
`components/board/DatasPainel.tsx`, o MESMO no cartão aberto e na edição
rápida, grava só no "Salvar". Colunas `mkt_cards.lembrete_minutos` e
`mkt_cards.recorrencia` (`diaria|semanal|mensal|anual`).
1. **Lembrete** = `mkt_avisar_lembretes()`, cron `mkt-lembretes-5min`
   (`1-59/5`), notificação `mkt_prazo` (já está nos oito sininhos). Dedupe na
   MESMA `mkt_aviso_prazo` (tipo `lembrete`): mudar o prazo avisa de novo.
   ⚠️ Não avisa lembrete de prazo vencido há mais de 30 min — atrasado é do
   aviso diário. Recebe quem é membro; sem membro, quem criou.
2. **Repetir** = gatilho `trg_mkt_recorrencia`: CONCLUIR cria a próxima
   ocorrência logo abaixo (data a partir da ENTREGA, pulando o que já passou;
   etiquetas, membros, campos e checklist DESMARCADO; sem comentários, anexos
   nem `trello_id`). ⚠️ A recorrência MUDA DE DONO para o cartão novo —
   desmarcar e marcar de novo não duplica. ⚠️ Gatilho, não tela: o círculo,
   o "Concluído" e a edição rápida concluem por caminhos diferentes.
   ⚠️ Falha na cópia FALHA a conclusão — engolir seria a recorrência sumindo.
3. ⚠️ `useCardDetail` e o original dos espelhos em `useBoard` passaram a
   `select("*")`: lista explícita com coluna nova quebraria abrir cartão no
   intervalo entre o deploy e a migração.

**Comentários: reações, formatação e link do comentário** (10/10/2026, `20261069`):
1. **Reações** (`components/board/Reacoes.tsx`, `mkt_comment_reacoes`): uma linha
   por (comentário, pessoa, emoji) — jsonb no comentário perderia reação em
   corrida. Cada um mexe só na sua; ler é do time interno. ⚠️ Reação NÃO avisa
   no sininho (no Trello também não). Uma consulta por CARTÃO, em lotes de 150.
2. **Barra de formatação** (`BarraFormatacao.tsx`) no novo comentário e na
   edição: escreve MARKDOWN no texto (o que o `TextoRico` lê). ⚠️ Itálico é
   `*x*`, não `_x_`. Os botões usam `onMouseDown` + `preventDefault` para não
   tirar o foco e perder a seleção.
3. **Link do comentário**: `/cartao/<id>?comentario=<cid>`. O `AbrirCartao`
   repassa o parâmetro; o `useCartaoDaUrl` o guarda num valor de MÓDULO
   (`pegarComentarioPendente`), e o cartão rola até ele e o destaca 4 s.
   ⚠️ Módulo, não prop: seis páginas abrem o cartão.

**Sinais pessoais na frente do cartão** (10/10/2026, sem migração): sininho com
os avisos NÃO LIDOS do cartão e olho de "você segue" (`hooks/useMeusSinais.ts`).
Abrir o cartão marca os avisos dele como lidos (`lerAvisosDoCartao`), como no
Trello. ⚠️ A chave da consulta começa com `["notifications", meuId]`: toda
mutação do sininho invalida esse prefixo, então marcar lido lá apaga o selo
aqui. Espelho mostra os sinais do ORIGINAL. O sininho já tinha "Não lidas" e
"Marcar lidas" nos oito apps — não refaça.

**Capa com IMAGEM** (10/10/2026, sem migração): `cover = 'anexo:<id>'` (imagem no
topo) ou `'full:anexo:<id>'` (imagem ocupando o cartão, título sobre degradê).
O painel "Capa" (`CapaPainel`) lista as imagens dos anexos e tem "Carregar uma
imagem de capa", que cria um ANEXO de verdade (`criarAnexoDeArquivo`, o mesmo
caminho da seção Anexos). `lib/mktCapaImagem.ts` assina as URLs em lote.
1. ⚠️ **A capa aponta o ANEXO, nunca uma URL**: o bucket é privado (URL vale
   1 h) e substituir o anexo troca a capa junto.
2. ⚠️ **Usa a capa LEVE do anexo** (`poster_path`, 480 px), e o original só
   quando ela falta e o anexo é imagem — 30 fotos de vários MB num quadro não.
3. ⚠️ **Quatro lugares que sabem disso**: excluir o anexo tira a capa
   (`Anexos.tsx`); copiar cartão REMAPEIA para o anexo copiado (ou tira, se o
   anexo não foi); modelo NÃO leva capa de imagem; a sincronização com o
   Trello NÃO apaga capa de imagem (o Trello só manda cor).
   ⚠️ A recorrência (`trg_mkt_recorrencia`) copia a capa como está: a
   ocorrência nova mostra a imagem do anexo da anterior até alguém trocar.
4. ⚠️ **A capa vai até a borda por margem INLINE** (`SANGRIA` em `Board.tsx`),
   não `-m-3`: a regra `.mkt-card > * + *` vencia o Tailwind, e o botão de
   edição rápida, antes no DOM, dava 8 px de folga em cima da capa.

**Membros do quadro e Compartilhar** (10/10/2026, `20261070`): fotos no
cabeçalho e o diálogo "Compartilhar" (`components/board/MembrosDoQuadro.tsx`),
tabela `mkt_board_membros` (papel `admin`|`membro`). Quem cria o quadro entra
como admin (gatilho + backfill por `created_by`). Adicionar avisa no sininho
(`mkt_quadro`, `reference_type = 'mkt_board'` → `/quadros/<id>`): está no
`TYPE_CONFIG` e no clique dos OITO sininhos e no `destino()` do `carbo-push`.
1. ⚠️ **Membro é QUEM PARTICIPA, não QUEM PODE VER.** O papel não trava nada,
   e o diálogo diz isso — tirar alguém não tira o acesso.
2. ⚠️ **As tabelas do Marketing nasceram com `USING (true)`** (`20260723`):
   qualquer logado lia E escrevia os quadros, inclusive sessão de portal.
   Medido em 10/10/2026: 14 tabelas abertas; as novas já nasciam fechadas.
   A `20261071` troca as 14 por `carbo_e_time_interno()` — a MESMA regra das
   novas. ⚠️ O BLOCO 0 (a) dela lista quem USA o Marketing e não é time
   interno: essa pessoa perderia o quadro inteiro, calada (tela vazia). Só se
   roda o BLOCO 1 com ele VAZIO. Tabela nova do Marketing nasce com
   `carbo_e_time_interno()`, nunca `using (true)`. Quadro PRIVADO é outra
   decisão, e só faz sentido depois disto.

**Menu do quadro** (10/10/2026, `20261072` = `mkt_boards.descricao`): botão
"Menu" no cabeçalho (`components/board/MenuDoQuadro.tsx`), painel lateral com
Sobre (descrição em markdown + quem criou), Atividade (`mkt_activity` + os
comentários, que são a maior parte do que acontece), Etiquetas (criar,
renomear, cor, excluir — a confirmação diz de quantos cartões ela sai), Cor do
quadro (o ACENTO, não fundo: `BOARD_BG` está aposentado), Campos, Arquivados,
recolher/expandir todas, Exportar CSV (`;` + BOM, abre no Excel) e JSON, e
Imprimir. ⚠️ Exportar e imprimir leem do BANCO paginando de 1.000 em 1.000 —
o quadro importado passa de 1.000 comentários e o teto calado entregaria
arquivo "completo" pela metade. ⚠️ Imprimir abre a janela NO CLIQUE (antes do
`await`), senão o navegador bloqueia como popup.

**Botão do quadro muda a tela NO CLIQUE** (10/10/2026, `lib/mktOtimista.ts`).
O time sentiu "um delayzinho" na capa: todo botão do cartão esperava o banco
gravar E o quadro INTEIRO recarregar para só então mudar. Arrastar cartão já
era otimista e por isso parecia instantâneo. Hoje capa, título, datas,
concluído, descrição, etiqueta, membro, item de checklist, campo, excluir item/
checklist/anexo (`useCardMutations`) e renomear/colorir/arquivar lista,
arquivar/renomear cartão e datas na Tabela/Calendário (`useBoardMutations`)
mudam o cache primeiro — o cartão aberto, o quadro, os ESPELHOS e as visões da
área (`["mkt","workspace"]`). ⚠️ Errou no banco ⇒ DESFAZ e avisa (toast);
otimista que falha calado é a tela dizendo uma coisa e o banco outra. ⚠️ O
recarregamento continua no `onSettled`, em segundo plano. Testado com banco
falso de 2 s: a tela mudou em ~100 ms e a recusa voltou ao estado anterior.
⚠️ Mutação nova que só troca campo: passe o `otimista` do `run`.
**Criar também é instantâneo** (cartão, lista, checklist, item, comentário,
etiqueta): o id nasce no NAVEGADOR (`idNovo(variaveis)`, `crypto.randomUUID`) e
vai junto no insert — o item aparece já com o id DEFINITIVO, e clicar nele logo
depois abre. ⚠️ Comentário recusado VOLTA para a caixa: texto digitado não some.
Seguir, Compartilhar (membros do quadro) e reações também mudam no clique.

**Leitura SEM TETO** (`lib/mktLerTudo.ts`): `useBoard`, `useWorkspace` e
`useAllCards` liam comentários, anexos, etiquetas, membros e itens com `.in()` sem
`.range()` — o PostgREST corta em 1.000 calado, e o quadro importado do Trello
passa disso só em comentários. Hoje `lerTudo` (páginas de 1.000, ordem ESTÁVEL
obrigatória) e `lerPorIds` (`.in()` em lotes de 150, que senão estoura a URL).
⚠️ Erro SOBE: contagem que falha não vira zero. Leitura nova de lista no
Marketing passa por eles.

**O cartão é no formato do Trello** (08/10/2026, pedido do dono do processo):
conteúdo à esquerda (botões de ação numa linha, resumo membros · etiquetas ·
datas, descrição longa recolhida em "Mostrar mais", campos em grade) e
**"Comentários e atividade" numa coluna própria à direita**, cada lado com
rolagem própria. Comentário: Enter quebra linha (envia no botão ou Ctrl+Enter),
Responder/Editar/Excluir — editar e excluir só no PRÓPRIO na tela (a RLS de
`mkt_comments` é aberta ao time). "Mostrar detalhes" mistura o `mkt_activity`
na linha do tempo, sem o `comment.add` (repetiria o comentário).

**A descrição tem editor VISUAL** (`components/board/EditorDescricao.tsx`,
TipTap + `@tiptap/markdown`), com barra igual à do Trello e o **M↓** para o
texto cru. ⚠️ O que se GRAVA continua MARKDOWN — é o formato importado e o que
o `TextoRico` lê. Conferido no navegador: ida e volta preserva título, listas,
citação, linha e até o `"smartCard-inline"` dos links do Trello. ⚠️ Sublinhado
está DESLIGADO de propósito: markdown não o guarda, e ele sumiria ao salvar.

**O time SOBE, SUBSTITUI e EXCLUI arquivo no cartão** (`20261061`,
`components/board/Anexos.tsx` + `Visualizador.tsx` + `lib/mktArquivos.ts`). É o
diferencial pedido: acabar com "subir no Drive, voltar ao cartão, trocar o link
em todo lugar". O "Copiar link" leva a `?card=…&anexo=…` e continua valendo
depois de substituir — o ANEXO é o mesmo, só o conteúdo muda.
1. ⚠️ **Substituir grava objeto NOVO e NÃO apaga o antigo** (desde a `20261062`):
   a anterior vira VERSÃO. Sem policy de UPDATE no bucket, de propósito: objeto
   novo = cache do navegador nunca serve a versão velha.
2. ⚠️ **Excluir apaga os OBJETOS (o atual e os de TODAS as versões) antes da
   linha** — ao contrário sobraria arquivo no bucket que tela nenhuma mostra.
3. ⚠️ **O ORIGINAL NÃO é recomprimido**: é a entrega do designer, e recomprimir
   no navegador pioraria a peça. Leve é o que a tela CARREGA: a lista mostra só
   a CAPA (`poster_path`, jpeg de 480 px gerado no navegador); o vídeo só é
   pedido quando alguém clica, e vem em faixas de bytes. Anexo sem capa (os do
   Trello) ganha uma na PRIMEIRA abertura.
4. Envio acima de 6 MB vai em partes (TUS, `tus-js-client`), com progresso e
   retomada; o Storage exige exatamente 6 MB por parte.
5. ⚠️ **.MOV de iPhone (HEVC) não toca no Chrome** — resolvido pelo conversor
   (abaixo). Enquanto a cópia não existe, o player diz que ela está a caminho.

**Versões, menção, prazo, modelos, vídeo e excluir quadro** (`20261062`,
09/10/2026, pedido do dono do processo como "o diferencial de verdade"):

```
mkt_anexo_versoes            as ANTERIORES; a atual mora no próprio anexo (versao)
mkt_anexo_substituir/_restaurar   RPCs atômicas — o navegador sobe, o banco troca
mkt_notificar_mencao         @menção → sininho, SÓ de quem foi mencionado
mkt_avisar_prazos + mkt_aviso_prazo   cron 11:17 UTC; dedupe (cartão, tipo, prazo)
mkt_card_templates           modelos por QUADRO
mkt_quadro_para_excluir      contagem, espelhos de fora e a lista de arquivos
mkt-video-web + mkt-transcodificar.yml + .github/scripts/mkt-transcodificar.sh
pages/AbrirCartao.tsx        /cartao/:id — o endereço que o sininho usa
```

1. ⚠️ **A versão ATUAL mora no anexo; só as anteriores vão para a tabela.** Uma
   tabela com todas obrigaria toda tela a escolher "a última", e a que
   esquecesse mostraria o arquivo velho. O anexo continua sendo a identidade —
   é o que mantém o link copiado.
2. ⚠️ **Restaurar cria versão NOVA** (v4 = conteúdo da v2) e TIRA a linha da v2
   do histórico: duas linhas apontando o MESMO objeto fariam excluir uma apagar
   o arquivo da outra.
3. **Comparar**: vídeo lado a lado, sincronizado (a atual manda, a anterior é
   corrigida se escorregar > 0,15 s), som só da atual. Os menus do visualizador
   são `<select>` nativo: o `DropdownMenu` abre em z-50, ABAIXO do z-70 dele.
4. ⚠️ **Menção avisa SÓ quem foi mencionado**, nunca o time (`notify_time_interno`
   multiplica por 30). E só quem continua no TEXTO ao salvar — apagar a menção
   desfaz o aviso. A lista é o time interno inteiro (`profiles` com
   departamento), não só o do quadro: chamar alguém de fora é o uso da menção.
5. ⚠️ **Prazo: "atrasou" é só o de ONTEM** (dia de Brasília). Avisar todo
   atrasado todo dia seria o sininho com 70 itens. Recebe quem é MEMBRO; sem
   membro, quem criou. Fora: concluído, arquivado (cartão, lista ou quadro) e
   ESPELHO (repetiria o original). Mudar o prazo gera aviso novo — a chave do
   dedupe inclui `due_date`.
6. **O sininho dos OITO apps** abre `reference_type = 'mkt_card'` em
   `https://mkt.carbohub.com.br/cartao/<id>` (ou navega, se já está no mkt). O
   link é pelo CARTÃO, não pelo quadro: cartão que muda de quadro continua
   abrindo. Tipo novo de notificação do mkt: entra no `TYPE_CONFIG` dos oito.
7. **Modelo guarda CONTEÚDO, nunca estado**: checklist volta desmarcado;
   membros, datas e anexos não vão. Etiqueta ou campo apagado do quadro depois
   fica de fora em vez de derrubar a criação. Criação falhou no meio ⇒ apaga o
   cartão (cascata leva o resto).
8. ⚠️ **O conversor roda no GitHub Actions** (cada 15 min, ffmpeg), não numa
   edge function: 243 MB não cabem nela. O GitHub guarda só o `CRON_SECRET`; a
   função `mkt-video-web` tem destinos FIXOS (`web/<id>/`, `capas/<id>/`). H.264
   8 bits em .mov só troca o envelope; HEVC/10 bits/ProRes converte até 1080p.
   O ORIGINAL nunca é tocado ("Baixar" entrega o que subiu). Três falhas e para,
   com `web_erro`. ⚠️ `concluir` só grava se o anexo AINDA aponta o arquivo
   convertido — substituído no meio, a cópia é descartada.
   ⚠️ HDR do iPhone (HLG) vira 8 bits sem tonemapping: as cores podem sair
   lavadas na cópia. O original fica certo.
   ⚠️ O Chromium do harness não toca H.264 (codec proprietário): teste de tela
   com vídeo usa VP9/WebM, senão "não toca" é do harness, não do código.
9. ⚠️ **Excluir quadro RECUSA quando outro quadro espelha um cartão dele** — a FK
   do espelho é ON DELETE CASCADE e levaria o cartão de lá, calado. Confirmação
   é DIGITAR o nome. Arquivos saem do bucket antes da linha. Só gestor ou quem
   criou vê o botão.

### ⚠️ `profiles`: NINGUÉM SE PROMOVE SOZINHO (10/10/2026, `20261073`)
Achado auditando o Marketing, e vale para o ECOSSISTEMA inteiro: toda porta
"time interno" (`carbo_e_time_interno()`, RLS do Marketing, bucket, esteira,
WhatsApp, NFS-e) confia em `profiles.allowed_interfaces` — e a policy de
UPDATE deixava cada um editar a PRÓPRIA linha sem limite de coluna. Um lojista
ou licenciado (a MESMA `profiles`) podia se dar `carbo_mkt` pelo PostgREST, ou
`department = 'command'` (o `seesEverything` dos apps).

`trg_profiles_acesso_protegido` recusa mudar `allowed_interfaces`,
`department`, `secondary_department`, `funcao`, `secondary_funcao`, `escopo`,
`manager_user_id` e `status` para quem não é admin
(`carbo_pode_editar_acesso()`: sem usuário, service role ou `has_role admin` —
as MESMAS pessoas que a RLS já deixava editar perfil alheio). Foto, telefone e senha seguem livres.
1. ⚠️ **A policy NÃO foi tocada**: os oito `Profile.tsx` e o
   `PasswordChangeModal` dependem do self-update.
2. ⚠️ **Compara pelo JSON da linha** (`to_jsonb(new) -> col`), nunca por
   `new.col`: coluna ausente em produção faria TODO update de perfil falhar.
3. ⚠️ **Recusa FALA** (exception 42501), nunca reverte calado.
4. ⚠️ Coluna nova de ACESSO em `profiles` entra na lista `v_cols` do gatilho.

✅ **`bling-sync` e `send-email` só aceitam o TIME INTERNO** (10/10/2026). A
primeira aceitava QUALQUER logado e EMITE nota; a segunda usava `is_employee`,
que é "tem linha em profiles" — o licenciado tem. As duas usam `ehTimeInterno`
(`_shared/interfacesInternas.ts`). Apertado só depois de o BLOCO 0 (f) voltar
VAZIO: nenhum funcionário sem interface interna perdeu a emissão.
⚠️ `carbo_user_roles` NÃO existe em produção (0 (e)) — a `20260408` que a cita
nunca chegou lá. Admin de perfil é `has_role(uid,'admin')`, e só.
⚠️ Medido no 0 (d): 13 pessoas ENTRAM no app do Marketing, 33 leem os quadros
pelo banco — 24 leem sem ter o app. Fechar isso é decisão (quadro privado ou
"só quem tem carbo_mkt").

### ⚠️ AUDITORIA DE SEGURANÇA DOS 8 APPS (10/10/2026) — o que vazava e onde
Medido no banco vivo (`20261074`, só leitura). **Telas por slug: nenhuma vaza**
— nenhum app esconde do menu uma rota aberta. O vazamento era o DADO, pelo
banco e pelas edge functions, que não sabem qual app a pessoa tem.

**Rodada 1 — o que a INTERNET alcançava** (`20261075` + `create-team-member`):
1. ⚠️ `carboze_orders` tinha "Service role full access" = `ALL · {public} ·
   true`: o nome diz servidor, o papel diz TODOS — `anon` (só a chave pública
   do JavaScript) lia, alterava e apagava os 1.798 pedidos. Hoje ela é
   `to service_role`, e o time interno ganhou a MESMA abertura por
   `carboze_orders_time_interno` (nada mudou na tela de ninguém).
   **Regra com nome de "service" e `roles = {public}` é regra para todo mundo.**
2. ~100 funções SECURITY DEFINER executáveis por `anon`. Saiu o EXECUTE de
   `anon`/`public` de todas, MENOS `get_user_email_by_username` (o LOGIN a usa
   antes da sessão — a única, medido nos 5 repos) e as que alguma REGRA de
   tabela/view chama. ⚠️ O GRANT explícito a `authenticated`/`service_role`
   vem ANTES do revoke: função antiga chega ao app logado só pelo PUBLIC.
   ⚠️ Função NOVA nasce executável por `anon` (default privileges do Supabase
   nunca foram revogados): SECURITY DEFINER nova = `revoke … from anon, public`
   explícito, sempre.
3. `notifications`/`notification_log` aceitavam gravação de `anon`; a matriz de
   telas do controle era reescrevível sem login; o token do Bling 1 era lido
   por qualquer perfil — hoje o time lê só as colunas de ESTADO (`grant select`
   por coluna, sem `token`), e o token fica só para a edge function.
4. `create-team-member`: o head de QUALQUER departamento, ou qualquer staff do
   TI, resetava a senha de qualquer conta (inclusive do CEO) para `Carbo@2026`
   e reescrevia interfaces — por cima da trava de `profiles` (service role).
   Hoje exige a flag `carbo_admin` ou `carbo_ti`.
5. Toda permissão tirada está em `carbo_backup_grants` — desfazer uma linha é
   um GRANT.

**Rodada 2a — conta de FORA da empresa** (`20261076` + `20261078`, aplicadas):
o login é UM para o ecossistema, então lojista, frentista, staff do md e
licenciado são `authenticated` como qualquer funcionário — e liam/alteravam
contas a pagar, carteira de licenciado, MRP, rastreio com telefone. 258 regras
`true` / `auth.uid() IS NOT NULL` / `auth.role()='authenticated'` /
`is_employee` viraram `carbo_e_time_interno()` (troca só o PEDAÇO: regra
composta nunca alarga). Ficaram de fora, de propósito: as 4 tabelas que o
Portal de Vendas lê (`carbo_bug_reports`, `carbo_departments`,
`carbo_functions`, `notifications`), a tarja, e o INSERT de formulário público
(`nps_responses`, `vip_registrations`, `flamme_leads`, `b2b_leads`). Backup
inteiro em `carbo_backup_policies`. ⚠️ **Regra nova: nunca `using (true)` nem
`auth.uid() IS NOT NULL` — é o portal lendo. Use `(select carbo_e_time_interno())`.**
⚠️ **E EMBRULHADA EM SELECT** (`20261083`, 15/10/2026). Solta, a função —
SECURITY DEFINER, que o Postgres não embute — roda UMA VEZ POR LINHA LIDA, cada
vez uma busca em `profiles`. A Esteira (view `security_invoker` que cruza seis
tabelas em laço) passou a estourar o timeout cinco dias depois da `20261078`,
e só a TELA: as edge functions usam service role e não passam pela RLS.
Medido local: 6,9 s → 0,3 s. Vale para `carbo_tem_app(...)` e qualquer função
que só dependa de quem está logado. Quando uma tela que lê view começar a dar
`statement timeout` sem mudança nela, olhe a RLS das tabelas por baixo.
⚠️ `apps/mkt/src/hooks` tem hooks de finanças (`usePayables`,
`useReceivables`…) SEM rota — código morto copiado, não tela vazando.

**Rodada 2b — Finanças só para quem tem o app** (`20261079` + `20261080`,
aplicadas, decisão do dono do processo): `carbo_tem_app(flags[])` (flag OU
`has_role admin`) substituiu `carbo_e_time_interno()` em receivables,
payment_methods, commission_*, purchase_payables (+ Ops e raiz, que a usam),
comissao_faixas/vendedor_comissao (+ raiz). E `carbo_is_gestor` — que é
"gestor de QUALQUER área", não olha departamento — passou a exigir o Finanças
nas regras de commission_* e employee_finance (salário). ⚠️ NÃO mexer na
própria `carbo_is_gestor`: ela governa o `isGestor` das telas de vários apps.
⚠️ Medido: `carbo_functions` classifica `ops/estagiario` como nível gestor
(Leticia Rosado) — cadastro a revisar.

⚠️ **PENDENTE — rodada 2b, o resto do que vaza DENTRO do time** (muda o que as telas
mostram, medir antes): qualquer interno lê e grava contas a pagar/receber,
compras, comissões, metas, estoque, produção, viagens e licenciados (regras
`true`/`is_employee`/`auth.role()` — várias tabelas têm DUAS regras abertas,
e fechar exige tirar as duas). Funções de dados (`fin_*`, `crm_comissao_*`,
`carbo_all_profiles`, `carbo_clientes_busca`) seguem chamáveis por qualquer
logado. Porta dos apps: Ops/Finanças/Marketing deixam entrar head/CEO/TI sem a
flag e abrem SEM checar fora de `*.carbohub.com.br`; o Sales aceita flag de
portal — o BLOCO E da `20261074` lista quem perderia o app ao fechar.
`bling-auth`/`bling2-auth` aceitam qualquer logado; `evolution-instancia` não
confere quem chama. Senha de reset ainda é fixa (`Carbo@2026`).

### ⚠️ Incidente 03/12/2026: o SIGNUP PÚBLICO estava ligado
Um script (IP de nuvem) criou 4 contas pelo `auth/v1/signup` com a chave
pública; uma confirmou o e-mail e logou. `handle_new_user` dá a toda conta
uma linha em `profiles`, e ela apareceu em Usuários do TI sem sistema nenhum.
Medido como anon e como a conta (simulando o papel no banco, `set local role`
+ claims): tabelas, tokens e views voltaram 0/negado — só o STORAGE vazava
(`is_employee` = "tem linha em profiles"; `viagem-comprovantes` aberto a
qualquer logado, inclusive para APAGAR). `20261258` trocou as 11 regras por
`carbo_e_time_interno()`. Nenhuma chamada a `/storage/v1/` com o token dela.
1. ⚠️ **"Allow new users to sign up" fica DESLIGADO** (Supabase → Auth). Nenhuma
   tela usa o signup: todo usuário nasce pelo servidor (`create-team-member`,
   `create-licensee-access`, portais), que não depende dele.
2. ⚠️ **Regra nova de Storage nunca usa `is_employee` nem só `bucket_id = …`**:
   `(select public.carbo_e_time_interno())` (ou a flag do app), como nas tabelas.
3. Para medir "o que essa conta veria": `pg_temp` + `set local role` + claims,
   dentro de `begin … rollback` (o bloco está no histórico do incidente).
4. **Os avisos do Security Advisor** (e-mail do Supabase, 06/12/2026,
   `20261264`): `teste_carboze_codigos` (40 linhas, em nenhum repositório)
   estava SEM RLS e com escrita para `anon` — RLS ligada, grants tirados, NÃO
   apagada. E a `carbo_usuarios_bloqueados` (view sobre `auth.users`) saiu do
   PostgREST: o TI lê `carbo_usuarios_bloqueados_lista()` (`lerIdsBloqueados`).
   ⚠️ View nova sobre `auth.users` dispara o aviso mesmo com guarda: use função.
   Para achar tabela aberta: `public` com `not relrowsecurity` e
   `has_table_privilege('anon', …)`.

### ⭐ Cada um só lê e grava o que o APP DELE usa (30/11/2026, `20261208000001`)
Pedido do dono do processo ("não tem regras para quem é flegado no admin…
corrija e faça uma varredura completa"). Fecha a pendência da rodada 2b acima.
```
carbo_seg_uso            o que cada app USA: nomes no código ALCANÇÁVEL do main.tsx (8 apps,
                         raiz, portais, edge functions) — gerado por script, vai na migração
carbo_seg_calcular()     grafo (visão invoker → tabelas, função invoker → o que ela lê,
                         tabela → gatilho/regra/padrão) e o PLANO por tabela e por função
carbo_seg_aplicar(bool)  ensaio (padrão, desfaz no fim) ou de verdade; SEMPRE recalcula antes
carbo_seg_desfazer()     devolve tudo (o antes fica em carbo_seg_aplicado)
carbo_exige_app(flags)   a guarda: passa cron/SQL Editor (sem requisição) e service role
supabase/consultas/seguranca_acesso_por_app.sql   o plano e QUEM PERDE (ler antes de aplicar)
```
1. **Tabela**: troca SÓ o pedaço `carbo_e_time_interno()` da regra por
   `carbo_tem_app(flags dos apps que usam)` — "dono da linha OR …" continua.
   Nenhuma tela usa ⇒ admin + TI. ⚠️ FICAM como estão: o que portal/Hub usa,
   o que os 9 apps usam, o que não nasceu de migração (fora do mapa).
2. **Função SECURITY DEFINER das telas**: a original vira `<nome>__nucleo`
   (só o servidor executa) e no lugar nasce uma CASCA sql com a MESMA
   assinatura que chama `carbo_exige_app` e o núcleo. Usada só pelo servidor
   ⇒ o login perde o EXECUTE. ⚠️ FICAM: as usadas por regra, gatilho, padrão,
   visão, portal ou edge function.
3. ⚠️ **Mexer numa função protegida**: edite e depois rode
   `select public.carbo_seg_aplicar(false);` — um `create or replace` passa
   POR CIMA da casca (some a guarda); a aplicação seguinte reconhece, apaga o
   núcleo velho e protege a versão nova (testado). Tela NOVA que usa tabela/
   função de outro app: regere o mapa (`carbo_seg_uso`, `docs/seguranca/README.md`) e reaplique.
   ✅ Regerado em 02/12/2026 (`20261249`, só dados, NÃO aplicou): a célula de
   atendimento e o Academy entraram. O plano CONTINUA só ensaiado — aplicar é
   decisão do dono do processo, depois do BLOCO 5 da consulta.
4. ⚠️ A ENTRADA dos apps passa a seguir SÓ a flag (Ops/Finanças/Marketing
   deixavam head/CEO/TI sem flag; o Sales aceitava `portal_pdv`): dado e porta
   dizem a mesma coisa. O BLOCO 5 da consulta lista quem perde antes.

### Slugs: em português e IGUAIS ao nome do menu (29/10/2026)
Pedido do dono do processo: *"slugs sempre em português… precisa se comunicar
com o nome da barra… rastreio de venda ta como logistica/posvenda não faz
sentido"*. Os oito apps foram revisados de uma vez (`/rastreio`, `/funis`,
`/os`, `/painel-comercial`, `/dados-comerciais`, `/aprovacoes`,
`/tabela-de-precos`, `/chamados`, `/departamentos`, `/fornecedores`…).
Ficam em inglês, por decisão: `chat`, `ecommerce`, `login`; e siglas/marcas
(`mrp`, `os`, `rtm`, `pdvs`, `academy`, `bling`, `nfse`).
1. ⚠️ **Endereço antigo NUNCA some**: vira `<Route path="<antigo>"
   element={<IrPara para="<novo>" />} />` (`packages/shell/src/redireciona.tsx`,
   leva query e hash e troca `:params`). Favorito, link do chat, do sininho e
   do celular continuam abrindo. Redirecionamento aponta DIRETO ao destino
   final, sem cadeia.
2. ⚠️ **Retorno de OAuth não muda** (`/integracoes/bling/callback`,
   `/bling2/callback`): está cadastrado no Bling.
3. **Estado da tela mora na URL** (`useParamUrl`): aba, página (`pagina`),
   período (`periodo`, `de`, `ate`, `mes`), filtros, busca (`replace`),
   ordem e o item aberto (`pedido`, `pdv`, `lead`, `demanda`…). Chaves em
   PORTUGUÊS; a chave antiga em inglês continua LIDA (`tab`, `card`, `q`…).
   Tela nova nasce assim — F5 e link compartilhado têm de devolver a mesma tela.
4. ⚠️ Rota nova ou renomeada: o nome sai do MENU, curto, sem prefixo que não
   diz nada. Mudou rota, mude junto: menu (Ops e Finanças têm DOIS lugares),
   cards da home, `rota:` da Documentação, `url:` dos `docs-prints`, e quem
   linka de fora (`carbo-push`, `NotificationBell`, Hub).

### ⚠️ REGRA PERMANENTE: tela sem texto explicativo (30/10/2026)
Pedido do dono do processo: *"tirar a cara de app feito por ia do sistema
inteiro … esses comentarios que ficaram aparecendo nas telas explicando
botões, dizendo o que é a tela"*. Os oito apps e `packages/` foram varridos.
Na tela fica: rótulo, dado, ação, erro, confirmação destrutiva (uma frase de
consequência) e aviso CONDICIONAL sobre o registro atual que pede ação ("sem
telefone", "falta a NF de venda", "Preço definido pela gestão") — curto.
NÃO entra: subtítulo dizendo o que a tela é, caixa "como funciona", rodapé
explicando de onde vem o número, `DialogDescription` que repete o título,
tooltip longo, emoji decorativo. A explicação mora na DOCUMENTAÇÃO do app
(`src/docs/`), nunca na tela. Tela nova nasce assim.

### Regras anti-confusão (OBRIGATÓRIAS)
1. **Todo pedido nomeia o alvo.** "no CRM" → `apps/crm`; "no controle"/"atual" → raiz (`src/`).
2. **Na dúvida, PERGUNTE — nunca adivinhe.** Se a tela existe em mais de um app, liste os candidatos antes de mexer.
3. **Congelamento do `controle`:** raiz só recebe correção crítica. Funcionalidade nova vai pros apps novos.
   ⚠️ **A raiz NÃO conhece PayT nem Shopee, e isso é decisão, não esquecimento**
   (medido em 31/08). Ela lista os canais em seis arquivos
   (`useDashEcommerce`, `useMetaEcommerce`, `skuUnidades`, `SkuMappingConfig`,
   `DashEcommerceVendas`, `MetaEcommercePage`) e o `DashEcommerceVendas` marca
   `tiktok` e `shopee` como `disabled: true`. **Nenhum número da raiz fica
   errado por causa disso**: não existe visão "todos os canais" — cada tela é de
   UM canal (`useDashEcommerce(platform, …)`) e o Comparativo só soma o que foi
   selecionado. Ou seja, a falta aparece como **aba ausente**, não como total
   menor — que é o estado aceitável para um app congelado. Acrescentar canal ali
   seria funcionalidade nova em seis arquivos de um monólito vivo, para uma tela
   que o `apps/admin` já cobre melhor. Se um dia a raiz ganhar um total geral,
   isso deixa de valer e vira número mentindo.
4. **Mudança em `packages/`** → avise que afeta vários apps antes de aplicar.
5. **Cada app é autossuficiente.** `apps/crm` tem build/lockfile próprio; NÃO mexer no `package.json` da raiz (3 lockfiles frágeis — risco ao deploy do controle).

### Sales: Funis, Dashboard Comercial e Território SAÍRAM (20/10/2026)
Decisão do dono do processo. `/funis`, `/comercial`, `/territorio/mapa`,
`/territorio/rede` e `/territorio/expansao` foram apagados do `apps/crm`, com o
que só eles usavam (`useTerritorio`, `useEcommerceUnidade`, `RequireGestor`).
Os endereços antigos (e o `/dashboard-comercial`) caem em `/crm/pipelines`, a
home do Sales. O Dashboard Comercial de verdade é o do Admin
(`admin.carbohub.com.br/comercial/dashboard`).

### Sales: Ordens de Serviço com Quadro · Lista · Agenda (20/10/2026)
`/descarbonizacao/os` ganhou três visões (`?ver=quadro|lista|agenda`) e a
tela de Agendamentos virou a visão **Agenda** — `/descarbonizacao/agendamentos`
redireciona para `?ver=agenda`. Peças em `components/os/` (`osView.ts` é a
conversão ÚNICA de `OSRow`, as três visões leem dela).
⚠️ **Coluna do quadro tem ALTURA FIXA e rola por dentro**; o painel lateral da
agenda acompanha a altura do calendário (`lg:h-0 lg:min-h-full`). Sem isso, uma
etapa com muitas OS estica a página inteira — foi a queixa do dono do processo.

### Ops: Operação de Campo = a tela de OS do Sales (20/10/2026)
Decisão do dono do processo. `ops.carbohub.com.br/campo/os` passou a ser a
MESMA tela de `/descarbonizacao/os` do Sales — byte a byte: `pages/campo/
OrdensServico.tsx` (no crm, `pages/descarbonizacao/`), `components/os/*`,
`components/NovaDescarbonizacaoDialog.tsx` e `hooks/useOS.ts`. **Fonte da
verdade = `apps/crm`**; editou lá, copie. A antiga lia `crm_os`, que estava vazia.
1. ⚠️ **O banco só deixava ver a OS do portal com a flag `carbo_crm`**
   (`licenciados.is_carbo_sales()`). A `20261118` faz a função aceitar
   `carbo_crm` OU `carbo_ops` — sem ela a tela do Ops abre VAZIA para quem só
   tem o Ops, calada. Vale para criar OS também (o `/vender` do Ops já criava
   OS da venda e era recusado para quem não tinha o Sales).
2. **Saíram do Ops**: Agendamentos (virou a visão Agenda; `/campo/agendamentos`
   → `/campo/os?ver=agenda`), Máquinas (`/campo/maquinas` → `/campo/os`), Metas
   de Vendedores (`/acompanhamento/metas`) e a Esteira do On-line com as
   Mensagens ao cliente (`/logistica/esteira`, `/ecommerce/esteira` e
   `/ecommerce/mensagens` levam à do ADMIN, com a query — o `?card=` continua
   abrindo o pedido). O chip de Movimentações do Suprimentos aponta para o
   Admin. ⚠️ Quem não tem a flag do Admin leva "Acesso restrito" ali.
3. **Alertas Operacionais** (`/campo/alertas`) refeita: cartões por área que
   filtram (Estoque, Pedidos, Produção, OS de campo), prioridade e busca na URL,
   grupos com "Mostrar mais". Entraram as **vendas de descarbonização sem OS**
   (crítico) e a OS lida do portal; o "Ver estoque" ia para `/estoque/<hub>`,
   rota que não existe — hoje `/suprimentos/<hub>/estoque`.
   ⚠️ Fonte que falha APARECE ("Não foi possível ler: …") — sem isso, "não
   carregou" teria a cara de "tudo certo".
   ⚠️ A data da OS é `timestamptz`: dia por hora LOCAL, nunca `toISOString()`.

### Quadros (kanban): UM jeito de andar e de arrastar, em todos (28/10/2026)
Queixa do dono do processo no Rastreio do Ops (arrastar "travado", rolar para o
lado difícil — a "bolinha" do botão do meio não andava em cima de coluna), e o
pedido seguinte: *"verifique todos os kanbans… padronizar, todos sem exceção"*.

`QuadroRolavel` mora no **`packages/shell`** (cópia ÚNICA) e embrulha o
contêiner que rola de TODO quadro dos oito apps:

```
ops    Rastreio (logistica/PosVenda) · Ordens de Produção · Logística (shipments) · OS (os/OSKanban)
crm    Pipelines (crm/KanbanBoard) · Acompanhamento do Rastreio (PosVenda) · OS (os/OSKanban)
prevendas  Pipeline (crm/KanbanBoard)          ti   Demandas (Demandas + DemandaBoard)
mkt    Quadros (Board)                          admin·mkt·atendimento  Esteira do On-line (3 pipelines)
atendimento  Assistente do site (AssistenteSite, sem arrastar: a etapa vem do chat)
```

1. **Setas nas bordas** (passar o mouse rola acelerando, clicar pula ~uma
   tela; só com mouse e só do lado que tem mais), **botão do meio próprio**
   (lado = quadro, vertical = a coluna clicada; clique rápido fixa até o
   próximo clique; Esc para) e **arrastar o que não é card/controle**.
   ⚠️ O pan ignora card arrastável (`aria-roledescription` do dnd-kit,
   `draggable`, `[data-card]`) e controles; se começou num card só clicável,
   o clique de soltar é engolido.
2. **Padrão do dnd-kit**: alvo = a coluna sob o ponteiro (`pointerWithin`,
   com `closestCorners` de reserva — `colunaSobOPonteiro`, repetido em cada
   quadro porque o shell não depende do dnd-kit) e `DragOverlay` com
   `pointer-events-none` (senão as setas não recebem o ponteiro durante o
   arraste). ⚠️ O Board do Marketing fica com `closestCorners`: é SORTABLE
   (reordena cards dentro da lista), e lá ele é o certo.
3. ⚠️ **A etapa muda NO SOLTAR.** O Rastreio do Ops esperava gravar, deduzir e
   reler tudo com o card de volta na origem; hoje é `onMutate` otimista no
   `useUpdateFulfillmentStage`, e os portões (estoque, NF, volumes) seguem
   ANTES, no `requestStage`. Pipelines e Demandas já eram otimistas; OP abre
   confirmação (não muda antes dela, de propósito).
4. Quadro NOVO: embrulhe com `QuadroRolavel` (`envolve="relative"` quando o
   quadro não ocupa a altura que sobra) e siga o item 2. Quadro que só rola em
   tela pequena (OS: grade no `lg:`) não mostra seta onde não há o que rolar.
5. Fora deste repo: CÓPIA IDÊNTICA no md (`carbohub-produtos`,
   `apps/micro/src/shared/ui/QuadroRolavel.tsx`, funil de leads) — o md não
   usa o shell; mudou um, copie o outro. O quadro de OS do Portal de
   Licenciados é grade que QUEBRA LINHA (não rola de lado, sem arraste) e
   ficou como está. ⚠️ Tipos ESTRUTURAIS no componente (`style: object`,
   `rolaRef` sem `Ref` do React): os apps têm cópias próprias de
   `@types/react`, e o tipo nominal falha no app.
6. ⚠️ A RAIZ (controle, congelada) tem quatro quadros (`CRMKanbanBoard`,
   `LogisticsKanban`, `OSKanbanBoard`, `OPKanbanBoard`) e NÃO foi tocada.

### Admin: Mapa da Conquista ganhou "Vendas por estado" (26/11/2026)
Pedido do dono do processo: ver estado a estado quanto se vende (cidades,
pedidos, unidades, produto por embalagem) com B2B e on-line SEPARADOS, para
decidir se despachar de Natal sai mais barato que do CD de SP. `?ver=vendas`
em `/mapa-da-conquista` (`components/mapa/VendasPorEstado.tsx`, `?canal=`,
`?medida=`; período e `?uf=` são os do mapa). Dados:
`carbo_mapa_vendas(de, ate, uf)` (`20261199`, jsonb, guarda `carbo_admin`).
1. ⚠️ **Todo número vem em `_b2b` e `_online`** e a tela soma ou escolhe
   (`noCanal`). On-line = `segmento = 'online'`. "Tudo" mostra a barra empilhada
   — é o que impede 99 mil de B2B de esconder mil de on-line.
2. ⚠️ **A base é a do `mapa_conquista`** (sem orçamento/cancelado/
   `excluir_metricas`, cidade pela `carbo_cidade_canonica`, data efetiva).
   On-line só entra FATURADO (atravessou do Bling); o resto do e-commerce mora
   em `ecommerce_orders` e não está aqui.
3. **Unidade = o que o cliente LEVOU**: item → `product_id` (sobe ao pai de
   bonificação/faixa) → `sku_product_mappings` (genérico vence; pack =
   `display_units_per_pack`) → código único do catálogo → senão `conhecido =
   false`, 1 por item, e a tela MOSTRA ("sem cadastro"). Serviço vem à parte.
   ⚠️ Kit B2B vendido por `product_id` conta 1 por item (o catálogo não guarda
   o tamanho do kit) — não medido em produção.

### Admin: Mapa ao vivo — a gota que cai na cidade (08/12/2026)
Pedido do dono do processo: o Brasil travado (sem arrastar nem zoom), as
cidades que JÁ venderam em VERDE (o `tem_venda` do `mapa_conquista`), cada
venda nova cai como uma gota do CarboZé na cidade e a cidade pisca em AMARELO
até o fim do dia — também a que já era verde. `admin…/mapa-da-conquista/ao-vivo` (`pages/MapaAoVivo.tsx`,
`components/mapa/MapaAoVivoCanvas.tsx` = um `<canvas>` só, `lib/mapaAoVivo.ts`
= regras puras). Dados: `carbo_mapa_ao_vivo(p_dia)` (`20261262`, jsonb,
SECURITY DEFINER com a guarda `carbo_admin`), relida a cada 15 s.
1. **Venda** = on-line PAGO no dia por PEDIDO (`ecommerce_status_e_venda`,
   `ecommerce_pedido_raiz`, carrinho na PayT — a régua da Vendas Online) +
   B2B CRIADO no dia (fora quote/cancelled/agendado, `excluir_metricas`, e
   SEM `segmento = 'online'`, que já entrou pelo e-commerce).
2. ⚠️ **A cidade do on-line mora no `raw`, em caminho por plataforma**
   (Amazon `ShippingAddress`, PayT `shipping.address`/`estate`, Shopee
   `recipient_address`, Nuvemshop `shipping_address`). ML e linha de produto da
   Nuvemshop não tinham endereço: o sync passou a guardar `raw._entrega`
   ({cidade, uf}) — dentro do raw, sem coluna, para não haver corrida entre
   deploy e migração. Sem nada disso, a Esteira (`carbo_esteira_cards.pedido_loja`).
   UF por extenso/`BR-RN` → `carbo_uf_sigla`.
3. **Onde cai**: município do IBGE (`public/mapa/municipios.json`, nome
   normalizado + UF, com a `carbo_cidade_canonica` do banco) ou, só com a UF,
   o centro do estado (pisca mais fraco). Sem cidade nem UF: só no painel.
   O desenho é `public/mapa/brasil-malha.json` (país, UFs e os 5.570
   municípios, anéis em inteiros com diferença), gerado por
   `docs/mapa-ao-vivo/gerar.py` (malha do IBGE + lista de municípios).
   ⚠️ A 1ª versão era de PONTOS e o dono do processo pediu "mais estilo mapa"
   no mesmo dia.
4. ⚠️ **"Nova" = id que a tela ainda não viu.** Primeira leitura e virada do
   dia acendem tudo de uma vez, sem gota (senão abrir às 18h = cem meteoros).
5. A gota oficial entra por ARQUIVO: `apps/admin/public/mapa/gota.png` (ponta
   para cima, fundo transparente) substitui a gota vetorial, sem código.
6. **O mês e as plataformas** (`20261265`, pedido do time no mesmo dia): o
   painel troca "Por hora"/"Últimas vendas" pelo faturamento POR PLATAFORMA
   (hoje e mês) e mostra o "Mês até aqui"; abaixo da data, "Última venda há X"
   (laranja depois de 1 h). `carbo_mapa_ao_vivo_mes(p_dia)` (jsonb, guarda
   `carbo_admin`, relida a cada 1 min) repete a régua da `carbo_mapa_ao_vivo`,
   que NÃO foi tocada — mudou a régua lá, mude aqui. Regras puras em
   `lib/mapaAoVivoMes.ts` (teste `src/test/mapa/mapaAoVivo.test.ts`). Sem a
   função (PGRST202) o mês some da tela, nunca aparece zero.

### Admin: Projeção — a tela da TV que troca sozinha (18/12/2026)
Pedido do dono do processo: uma tela que alterna, a cada 30 s (era 60 até
23/12/2026: "para não demorar tanto cada tela"), entre telas do
sistema — Mapa ao vivo → Metas dos vendedores → Rastreio de vendas —, SEM mudar
as telas originais. `admin…/projecao` (menu Dashboards), `?tela=mapa|faturamento|metas|rastreio|atendimento`
(a troca grava com `replace`, não empilha histórico) e `?tempo=` (10–600 s).
```
pages/Projecao.tsx                     a troca, o rodapé (nomes, tempo, pausar, tela cheia), o teclado
components/projecao/MetasProjecao.tsx  metas compactas (time + pódio à esquerda, uma linha por vendedor)
components/projecao/RastreioProjecao.tsx  rastreio em 7 colunas, sem rolagem ("+ N")
lib/projecao.ts                        regras PURAS (teste `src/test/projecao/projecao.test.ts`)
hooks/useProjecaoRastreio.ts           a leitura dos pedidos
```
1. ⚠️ **Sempre no tema ESCURO** (`dark` na raiz da página, qualquer que seja o
   tema do app): o mapa é escuro, e alternar claro/escuro a cada minuto cansa.
   ⚠️ **Mora FORA do `Layout`** (rota própria no `App.tsx`, atrás do mesmo
   `ProtectedRoute`): sem menu nem cabeçalho, ocupa a janela inteira. Por isso
   o título da guia, o "Sair da projeção" e o `[data-projecao]` (não há
   `<main>`; os shots da Documentação localizam por ele) são da própria página.
   Mouse parado 4 s ⇒ somem os botões e o ponteiro.
8. **AO VIVO** (`hooks/useProjecaoAoVivo.ts`): Realtime em `carboze_orders`
   (relê rastreio, metas e mapa) e em `ecommerce_orders` (relê o mapa), com os
   avisos juntados em 1,5 s — o sync regrava dezenas de linhas de uma vez.
   ⚠️ O Realtime não reentrega o que passou: cada leitura mantém o intervalo
   dela (rastreio 30 s, mapa 15 s, metas 60 s) e ao reconectar relê tudo. O
   rodapé diz "Ao vivo" ou "Reconectando" (`data-ao-vivo`). Leitura nova na
   Projeção: ponha a chave dela nas listas do hook.
   ⚠️ Tela cheia pelo botão (API do navegador) cai num F5; na TV, F11.
2. **As três telas ficam MONTADAS**; só a visível aparece. O mapa é a PRÓPRIA
   página (`MapaAoVivo` com a prop `projecao={{ ativa }}`): sem os botões de
   tela cheia/voltar e, fora de cena, não solta gota — as vendas que chegaram
   caem quando ele volta (em até ~30 s). Sem a prop, a tela do mapa é a de sempre.
3. ⚠️ **As 12 etapas do Rastreio cabem em 7 colunas e nenhuma some**
   (`COLUNA_DA_ETAPA`): Pedido recebido → Nova venda; Criar OP e Em separação →
   Produzindo; Emitir etiqueta (e a legada `nf_finalizada`) → Etiqueta emitida
   com "Falta emitir"; o card diz a etapa de verdade. `agendado` e `cancelado`
   são contador. Etapa nova no `packages/posvenda` entra ali (o teste recusa
   etapa sem destino); etapa desconhecida cai na 1ª coluna com o nome cru.
4. ⚠️ **O recorte dos pedidos é CÓPIA do `usePosVendaOrders` do Ops** (vendas
   manuais, sem orçamento); entregue e cancelado = últimos 7 dias. Mudou lá,
   mude aqui.
5. As metas são as do Placar (`crm_metas_board` + filial + sem meta) mais o
   Vendido (`useMetasVendido`, agora também no hook do Admin), só do mês
   corrente; relê cada vez que a tela entra em cena. ⚠️ Regra nova de meta:
   Placar (`DashboardsMetas.tsx`) E `MetasProjecao.tsx`.
6. ⚠️ **O relógio da troca**: a diferença de tempo é calculada FORA do
   `setState` (dentro, a função roda depois e somava zero), e o tempo corrido
   guarda de QUAL tela ele é — senão o "acabou" da tela anterior disparava de
   novo na seguinte e pulava uma (pego no teste do navegador).
7. Antes de APLICAR o plano de segurança por app, regere o mapa
   (`carbo_seg_uso`): o Admin passou a usar `crm_metas_vendido`.
9. **Faturamento do mês** (`20261294`, 22/12/2026, pedido do dono do processo:
   quanto já foi faturado no mês pelas NOTAS, em On-line, B2B e CarboVAPT, e a
   soma). Quarta tela, depois do Mapa (`?tela=faturamento`;
   `components/projecao/FaturamentoProjecao.tsx`, `lib/projecaoFaturamento.ts`,
   `hooks/useProjecaoFaturamento.ts`, teste `src/test/projecao/faturamento.test.ts`).
   `carbo_projecao_faturamento(de, ate)` (jsonb, DONO, guarda `carbo_admin`,
   ≤ 62 dias) devolve valor e notas por DIA e CANAL: a conta é a do Finanças →
   NFs do mês (nota de venda que soma, dia da emissão, valor da nota).
   ⚠️ **A regra das NFs do mês mora nas `_base`**: `carbo_nfs_do_mes` e
   `carbo_nfse_do_mes` viraram casca (guarda do Finanças + chamada) sobre
   `carbo_nfs_do_mes_base`/`carbo_nfse_do_mes_base` (só o servidor executa).
   Mexer na regra = mexer na `_base`; `create or replace` com o corpo inteiro na
   de fora cria a segunda cópia e a Projeção fica com a regra velha, calada.
   ⚠️ A comparação é com o mês anterior ATÉ O MESMO DIA (`resumirFaturamento`).
   ⚠️ Duas leituras: o mês corrente a cada minuto em cena (e ao entrar em cena),
   o anterior de hora em hora. Fica FORA do `useProjecaoAoVivo` (a função lê as
   notas do mês inteiro; reler a cada pedido que muda seria custo sem ganho).
   ⚠️ O On-line daqui é só o que tem NOTA no Bling: o ML Full (nota no ML) e a
   venda paga ainda sem nota não entram — é menor que a Vendas Online.
   Conferir: `supabase/consultas/projecao_faturamento.sql` (no SQL Editor a
   função recusa; o bloco faz a conta pelas `_base`). Regere o `carbo_seg_uso`
   antes de aplicar o plano de segurança (o Admin usa a função nova).
9b. ⭐ **O On-line soma o ML Full, e a tela mostra o VENDIDO** (`20261342`, 29/12/2026, queixa do
   dono do processo: R$ 242 mil na Projeção × R$ 290 mil na Meta Ecommerce). Medido: as notas
   on-line do Bling eram só PayT e Shopee; os R$ 40,6 mil do ML Full não têm nota no Bling.
   `carbo_projecao_faturamento` soma no canal `online`, por dia da compra, a venda paga das
   plataformas de `bling_lojas.plataforma_fatura` (a decisão de 16/10, 20261091) e devolve
   `valor_plataforma`/`pedidos_plataforma` por linha e `vendido_online` (a régua da Meta
   Ecommerce: venda paga, soma de `total`, dia de Brasília). `notas` segue só nota do Bling.
   ⚠️ Faturado ≠ vendido (pago sem nota, nota de compra do mês anterior): a linha "Vendido
   no mês" é o número que bate com a Meta Ecommerce. ⚠️ As duas partes novas rodam em bloco
   próprio: falhou, vai em `erros` e a tela diz; as notas continuam saindo. ⚠️ O Finanças ›
   NFs do mês NÃO mudou (as `_base` não foram tocadas). Loja nova que fature na plataforma:
   preencher `plataforma_fatura` e ela entra sozinha.
10. **Atendimento** (quinta tela, `?tela=atendimento`; REFEITA em 23/12/2026,
   `20261310`, com as decisões do dono do processo): a FRASE do topo ("Tudo em
   dia" / "N clientes além do prazo" / "N conversas com risco"), quem espera
   (por canal, prazos do ML/Shopee), o dia, a satisfação, o pós-venda agora,
   chegaram × respondidas por hora e as RECLAMAÇÕES dos últimos 7 dias por
   assunto (`components/projecao/AtendimentoProjecao.tsx`,
   `lib/projecaoAtendimento.ts`, `hooks/useProjecaoAtendimento.ts`, teste
   `src/test/projecao/atendimento.test.ts`).
   ```
   carbo_atend_ao_vivo          quem espera agora, a equipe, a fila (prazo do marketplace)
   carbo_projecao_atendimento   o dia × o dia útil anterior ATÉ A MESMA HORA, chegaram ×
                                respondidas por hora, reembolsos no Financeiro, escalados
   carbo_posvenda_painel        casos abertos e reclamações por assunto (7 dias × 7 antes)
   carbo_atend_csat_resumo      satisfação (30 dias)   carbo_atend_tab_resumo  "também procuram"
   ```
   ⚠️ **Nada por PESSOA na TV** (dono do processo): da equipe só a situação
   (acima de 6 pessoas, só a contagem). Saíram os números por atendente, as
   últimas notas e a série de 14 dias. Sem nome de cliente nem texto.
   ⚠️ **O prazo de espera é em HORÁRIO DE ATENDIMENTO**:
   `carbo_atend_alem_do_prazo(desde, min)` (`carbo_minutos_uteis` +
   `carbo_atendimento_config`). A migração trocou isso no TEXTO VIVO de
   `carbo_atend_ao_vivo` (2 trechos; tolerante, log `20261310`) — vale para a
   TV e para o Admin → Ao vivo. ⚠️ Os ALERTAS do gestor e a série "esperando ao
   fim do dia" continuam pelo relógio corrido.
   ⚠️ **"No prazo" = dentro da meta ÷ as que PEDIRAM** (`sla_base` do Painel do
   atendimento: a que espera só entra depois de passar da meta), nunca ÷
   respondidas. "Pediram" e "respondidas" são da MESMA base (rodadas que pedem,
   números da célula); a soma das barras do gráfico é igual aos dois números.
   "Respondidas" é PRODUÇÃO (resposta dada hoje, também a quem escreveu ontem).
   ⚠️ `carbo_projecao_atendimento()` lê cada pedaço num bloco próprio: o que
   falha vai em `erros` e a tela mostra o erro NAQUELE bloco. A hora de "agora"
   do gráfico é a do servidor. Guarda: `carbo_atend_exige_gestao`.
   ⚠️ As reclamações vêm de `carbo_posvenda_painel` (assuntos lidos das
   MENSAGENS, por cliente), não dos motivos marcados ao resolver — esses
   ficaram na linha "Também procuram". Nome curto do assunto: `ROTULO_CURTO`
   (assunto novo no cadastro aparece com o rótulo do cadastro).
   ⚠️ Tela mais baixa que 1000 px (notebook) é compacta: sem o bloco da equipe
   e sem as barras de nota de 1 a 5. Medir em 1920×1080 E 1366×768.
   Em cena: 30 s (agora) e 60 s (dia), relidos ao entrar em cena; pós-venda e
   reclamações 5 min; o período anterior, 1 h. Conferir:
   `supabase/consultas/projecao_atendimento.sql`. Regere o `carbo_seg_uso` antes
   de aplicar o plano de segurança (o Admin usa a função nova e o painel do pós-venda).
11. **O pódio das Metas é pela % da meta** (22/12/2026, queixa do dono do
   processo: 461% da meta mal se distinguia do 2º e 3º). `escalaDoPodio`
   (`lib/projecao.ts`, testada): altura LINEAR do zero até o líder, com teto de
   3× a meta (`TETO_DO_PODIO`); quem passa bate no teto com as setas e o número
   de verdade escrito em cima ("4,6× a meta"). Linha tracejada = a meta (e 2×,
   3×); sem ninguém na meta, não há linha. ⚠️ Não troque por escala comprimida
   (raiz/log): o degrau deixaria de ser proporcional. O topo do 1º é MEDIDO
   (`topoRef`), não estimado.

### Admin: o tema "cara do Hub" foi TENTADO e RETIRADO (18/12/2026)
O dono do processo escolheu a prévia "cara do Hub" para o Admin (fundo escuro
com luz, títulos em caixa alta na fonte das marcas, cartões translúcidos), usou
e pediu de volta no mesmo dia: *"volta ao que era antes, vê se pode deixar mais
normal só, ficou muito esquisito"*. O tema (PR #1079: `tema-hub.css`, fontes,
classe `tema-palco`) saiu inteiro.
1. ⚠️ **A identidade visual dos apps NÃO muda** — fontes, cores, cartões e
   cabeçalho (`CarboPageHeader` com o ícone) ficam como estão. Modernizar =
   ORGANIZAR a tela dentro dessa identidade, tela a tela; nada de tema novo.
   O visual do Hub é do Hub (`carbohub-landing`).
2. **Dashboard Comercial** ficou com a organização nova NA identidade antiga:
   faturamento total em destaque com vendas e ticket ao lado, um cartão por
   origem + maior venda e maior recorrência, e o "mês contra o anterior" como
   TABELA (uma linha por origem). Cartões sem faixa nem ícone colorido; cor só
   em subiu/caiu e nas séries dos gráficos (as cores de antes).
3. Prints da Documentação do Admin: voltaram os de antes do tema; refeitos só
   os do Dashboard (`pc-dash-*`) e o `inicio`. O `captura.mjs` precisa de
   `CHROME=/opt/pw-browsers/chromium` neste ambiente.

### Admin: Visão Geral e Estratégico SAÍRAM (20/10/2026)
`/dashboards/comercial` e `/dashboards/estrategico` foram apagados, por decisão do
dono do processo: o Dashboard Comercial (`/comercial/dashboard`) cobre os dois,
mais completo. Os dois endereços redirecionam para ele. Hooks e componentes que
só eles usavam saíram junto (`useCeoCockpit`, `useDashEstrategico`,
`useComercialExtras`, `cockpit/*`, `VendedorFilter`) — no Admin; o `ti` tem
cópias próprias que não foram tocadas.

### Usuários, estrutura, aviso de venda e Auditoria moram no TI (20/10/2026)
Pedido do dono do processo: *"mesma tela, mesma lógica, idêntico, nada novo,
nada se perde"*. Saíram do **Admin** e entraram no **TI**, byte a byte:

```
/usuarios                    Usuários (no Admin era a home "/")
/estrutura                   Departamentos e funções
/ecommerce/avisos-de-venda   Quem recebe a venda
/auditoria · /acompanhamento · /ultimo-acesso · /chat/adocao
```

1. ⚠️ **O Admin REDIRECIONA os endereços antigos** (`IrParaTi`, com a query) —
   favorito e link mandado a alguém continuam abrindo. A home do Admin virou a
   o Dashboard Comercial (`/comercial/dashboard`), e a seção Comercial veio para cima de Dashboards.
2. ⚠️ **Os arquivos SAÍRAM do Admin** (páginas, `EditUserDialog`,
   `useAdminUsers`, `useStructure`, `lib/interfaces.ts`…): cópia morta é cópia
   que diverge. Não há mais `interfaces.ts` no Admin — a caixinha é a do TI.
3. ⚠️ **Duas portas do banco perguntavam pela flag do APP Admin**, e no TI
   recusariam quem só tem `carbo_ti`: `carbo_aviso_venda_online_lista/_definir`
   e `chat_adoption_can_view`. A `20261117` SOMOU `carbo_ti` (o Admin continua
   passando). As outras telas perguntam pelo PERFIL (gestor/CEO/admin) e valem
   em qualquer app.
4. ⚠️ **`create-team-member` só aceitava o Admin no CORS** — no TI a tela de
   Usuários diria "Failed to fetch". Hoje aceita qualquer
   `https://*.carbohub.com.br`. A porta de verdade continua sendo o JWT + as
   flags `carbo_admin`/`carbo_ti`.
5. ⚠️ **Quem tinha só o Admin perdeu essas telas** — o BLOCO A da `20261117`
   lista quem (`tem_ti = false`).

### Finanças: "Financeiro & Suprimentos" virou SEIS áreas (21/10/2026)
Queixa do dono do processo sobre `/compras/requisicoes`: *"tem coisa demais aqui
em botões… muita coisa incompleta, sem nexo"*. Era UMA página com onze abas
(compras, contas a pagar, a receber, fluxo, cadastros, painel), cinco cartões e o
botão "Nova Requisição" em todas. Hoje cada área tem rota e item de menu:

```
/compras/requisicoes|ordens|recebimento|notas   pages/Compras.tsx (abas são <Link>)
/pagar · /pagar/assinaturas                     pages/TelasFinanceiras.tsx
/receber · /fluxo-caixa                         pages/Recebiveis.tsx · FluxoCaixa.tsx
/cadastros/fornecedores|formas-pagamento        pages/TelasFinanceiras.tsx
/painel-financeiro (gestor; os outros LEEM o porquê, não caem calados noutra aba)
```

1. ⚠️ **Os endereços antigos redirecionam COM a query** (`IrPara` no `App.tsx`):
   `/compras/pagar?status=atrasado` chega em `/pagar?status=atrasado`. `<Navigate>`
   puro descarta a query.
2. ⚠️ **Dia é o de Brasília, num lugar só: `src/lib/datas.ts`.** `toISOString()`
   virava "amanhã" depois das 21h e `new Date("AAAA-MM-DD")` mostrava a data UM
   DIA ANTES. Data pura é texto; instante sai em `America/Sao_Paulo`.
3. ⚠️ **"Vencido" = em aberto E vencimento < hoje (`estaVencido`), NUNCA o status
   gravado.** Medido: 44 títulos do Bling gravados `atrasado` e 170 `programado`
   já vencidos — o cartão contava uns, a pílula da aba outros.
4. **Fila de trabalho é a tela padrão** (vencidos + hoje + 7 dias, SEM recorte de
   mês) em pagar e receber; mês e De/Até são filtro opcional. Filtros na URL
   (`useParamUrl`), nunca no localStorage.
5. ⚠️ **O `<Toaster/>` do shadcn NUNCA esteve montado no Finanças** — todo aviso de
   `@/hooks/use-toast` (salvo, erro) era invisível. Hoje ele convive com o do
   `sonner` no `main.tsx`.
6. **Contas a pagar é 100% espelho do Bling 1** (medido: zero título interno; os
   1.135 pagos com `paid_at` NULO; o `bling_raw` só traz id, valor, contato,
   situação, vencimento e forma). A baixa feita aqui NÃO volta ao Bling, e a tela
   diz isso. ⚠️ **O Bling não traz NADA de boleto** (linha digitável, nosso
   número, data de pagamento): a conciliação bancária só pode vir do ARQUIVO do
   banco (OFX + retorno CNAB), nunca do espelho.
7. **Contas a receber da matriz está VAZIA** (medido); a filial (Bling 2) tem
   2.634 títulos em `bling2_contas_receber` que nenhuma tela mostra — decisão
   pendente do dono do processo.
8. **"Gerar de pedidos faturados" abre SEM nada marcado e cria UM título por
   parcela** (`lib/parcelas.ts`; aceita `30/60`, `30\60`, `30 60`, `30/60 dias`,
   `Cartão de crédito Nx`). Prazo não reconhecido devolve `null` e a tela pede o
   vencimento — nunca inventa. Antes, "Cartão 3x" virava vencimento em 3 DIAS.
9. **Compras (só tela)**: rascunho ganhou "Enviar para aprovação" e cancelar
   (`hooks/useRequisicaoAcoes.ts`); cotação travada depois da aprovação; gestor
   não aprova a PRÓPRIA RC (só na TELA — o banco ainda aceita); recebimento
   parcial volta à fila pelo SALDO.
10. ✅ **Fase 3 — as compras gravam pelo BANCO** (`20261126`, 21/10/2026):
   numeração por CONTADOR (`carbo_numeracao` + `carbo_numero_proximo`, índice
   único em rc/oc_number; `lpad` com largura MÍNIMA — o `lpad(n,5)` cortava a
   partir de 100.000); a regra de transição em GATILHO (`fin_rc_guarda`,
   `fin_oc_guarda`, `fin_cotacao_guarda`), valendo para qualquer caminho, inclusive
   a raiz; e as operações de vários passos em funções ATÔMICAS: `fin_rc_enviar/
   _decidir/_cancelar`, `fin_cotacao_escolher`, `fin_oc_gerar` (todas as OCs ou
   nenhuma; total calculado no banco), `fin_oc_registrar_compra` ("já paga" vira
   título PAGO em contas a pagar), `fin_oc_cancelar`, `fin_recebimento_registrar`
   (saldo, divergência e status calculados no banco) e `fin_nf_lancar` (NF + N
   parcelas que têm de FECHAR com a NF; OC paga na compra não gera conta).
   ⚠️ Recebimento, NF, OC e conta a pagar NASCEM só pelas funções (gatilho recusa
   insert de usuário). Sem usuário (cron, service role, SQL Editor) passa — é o
   espelho do Bling. ⚠️ "Via função" é `set_config('carbo.compras_rpc','on',true)`,
   local da transação: cada pedido do PostgREST é uma transação, ninguém o liga de fora.
   ⚠️ ALÇADA é cadastro (`fin_compras_alcada`, `fin_pode_aprovar_compra`): nasce
   com UMA faixa "qualquer gestor, sem teto" = o comportamento de antes. Faixa nova
   = INSERT. `purchase_approval_config` (antiga, papéis legados) continua sem uso.
   ⚠️ A tela de Suprimentos não monta mais Recebimento/NF: são links para
   `/compras/...` (o `?aba=` antigo redireciona). Hooks de compras mortos saíram do
   Finanças e do Marketing.
   ✅ O bucket `purchase-invoices` é PRIVADO desde 02/12/2026 (`20261250`; ler e
   gravar = app Finanças). `file_url` continua guardando a URL pública antiga; o
   `InvoicesList` tira dela o caminho e pede URL ASSINADA no clique.
   **(Fase 4)**: conta a pagar manual, campos do boleto, conta bancária de saída,
   valor pago. **(Fase 5)**: contas bancárias + importação de extrato/retorno e
   casamento por IDENTIDADE (nosso número, código de barras, txid).
   ⚠️ `Suprimentos.tsx` ainda monta Recebimento e NF de compra como abas próprias
   (segunda cópia da mesma tela) — virar link para `/compras/...` é o próximo passo.

### Faturamento: a nota de TODO pedido, com a SÉRIE (29/10/2026)
Pedido do dono do processo: a aba NF Online dizia "Sem NF" para venda com nota,
e o número sozinho não identifica a nota (*"a 450 pode ser da série 1, da 2 ou
da 10"*). `hooks/useNotasDosPedidos.ts` resolve, para os pedidos da PÁGINA, a
nota de venda nas DUAS contas — colunas do pedido (`bling_nf_id`/`bling2_nf_id`),
pedido importado da filial (`external_ref 'bling2-<id>'` → `bling2_orders.nf_bling_id`)
e importado da matriz (`bling_nfe.order_id`) — com número, SÉRIE, situação e links.
1. ⚠️ **A ponte do Bling 2 NUNCA grava a nota no pedido** (`20260861`): ler só as
   colunas de `carboze_orders` é o que fazia a aba on-line inteira dizer "Sem NF".
2. ⚠️ **Baixar respeita a CONTA** (`BaixarNFButton conta=`): a busca ao vivo
   (`nfe_links` do `bling-sync`) só conhece a matriz; a filial abre o link do
   espelho `bling2_nfe` e, sem ele, DIZ que ainda não tem arquivo.
3. ML Full fatura no próprio ML: sem nota no Bling, continua "Sem NF" — é o dado.

### NFs do mês — o faturamento pela NOTA (16/12/2026, `20261279`)
`finance…/nfs-do-mes` (menu Vendas). Pedido do dono do processo: o faturamento do
mês e as notas que o compõem. `carbo_nfs_do_mes(de, ate)` (jsonb, invoker): uma
linha por NOTA válida emitida no período, matriz e filial, ligada ao pedido, com o
`papel` (venda · bonificacao · remessa) e o `motivo` de não somar. A tela agrupa
por pedido (`lib/nfsDoMes.ts`, teste `src/test/financas/nfsDoMes.test.ts`).
1. ⚠️ **O mês é o da EMISSÃO da nota**, não a `data_efetiva`: o gatilho da
   `20260850` só move o `sale_date` para a data da NF na MATRIZ e com a nota em
   até 45 dias. Por isso esta tela pode divergir do Painel Comercial no pedido
   faturado tarde e na filial — é a nota que manda aqui.
2. **Total = valor da NOTA de venda** (com frete). Bonificação e remessa
   aparecem e não somam; pedido cancelado, orçamento, `excluir_metricas` e nota
   sem pedido aparecem riscados com o motivo. "pedido R$ …" quando o pedido
   difere da nota.
3. O elo nota → pedido é o do `useNotasDosPedidos` (colunas do pedido por conta,
   `bling_nfe.order_id`, `bling2_orders.nf_bling_id` → `external_ref`). A natureza
   é a MESMA leitura da `carbo_vendas_metrica`. Mudou a regra lá, mude aqui.
4. O detalhe da linha (`components/faturamento/DetalheDoPedido.tsx`) é o desenho
   do detalhe do Sales (`apps/crm/src/pages/Vendas.tsx`), sem as ações.
   ⚠️ **Roda como DONO, guardada por `carbo_exige_app(['carbo_financas'])`**
   (`20261283`, 17/12/2026: nov/26 dava `statement timeout` para quem não é
   admin — em `security invoker` as regras de acesso das cinco tabelas entravam
   linha a linha). E o pedido de cada nota é achado em LOTE (CTEs por igualdade),
   nunca por `lateral` com `OR` entre as contas. Medido local, 6.000 notas:
   3,3 s → 0,55 s, jsonb idêntico.
5. ⚠️ **B2B e On-line são ABAS, nunca somadas** (`?canal=online`, `daAba`; dono
   do processo: "são faturamentos diferentes"). On-line = `segmento = 'online'`;
   nota SEM pedido no sistema vai para o On-line (venda B2B nasce sempre no
   sistema). Pedido cancelado deixa a linha VERMELHA.
   Na aba On-line o CANAL é FILTRO, não aba (`?loja=`, `20261280`: a função
   devolve `canal` = loja do Bling da conta do pedido; `PAYT_…` ⇒ PayT).
6. ⚠️ **Não bate com o Faturado das Metas, e não é para bater**: as Metas
   contam pela data da VENDA, só a nota da MATRIZ (`bling_nf_id`), só quem é
   vendedor, e o total do pedido sem serviço. A conta que separa a diferença
   por motivo: `supabase/consultas/nfs_do_mes_x_metas.sql`.
   ✅ **A nota de venda da FILIAL conta nas Metas** (`20261281`, dono do
   processo: "entra para o faturamento… deixar claro que é da filial"):
   `crm_metas_board` aceita matriz OU `carbo_pedido_nf_filial_de_venda`
   (coluna `bling2_nf_id` ou `external_ref` → `bling2_orders.nf_bling_id`;
   válida, sem bonificação nem remessa), troca no texto vivo. Quanto veio da
   filial: `crm_metas_filial` (jsonb), em roxo "da Filial SP" no Metas do
   Sales e no Placar do Admin. ⚠️ A COMISSÃO continua só com a matriz.
   ✅ **Venda de quem NÃO tem meta soma no TIME** (`20261282`, dono do
   processo: "foi vendido e faturado, só não vai contar como meta de
   alguém"): `crm_metas_sem_meta` (jsonb) = B2B de vendedor não marcado ou
   sem vendedor, com as regras do Placar e do Vendido; a tela soma ao total
   e ao % do time (Sales e Admin) e diz "sem meta individual". A
   `crm_metas_board` e as linhas de vendedor não mudam.

7. **Aba CarboVAPT: as NFS-e do Portal Nacional** (`20261293`, 21/12/2026,
   dono do processo: "preciso ter também as NFs do portal nacional… para baixar
   e ver a série e o número"). `?canal=carbovapt`, terceiro faturamento, nunca
   somado ao B2B nem ao On-line. `carbo_nfse_do_mes(de, ate)` (jsonb, DONO com
   `carbo_exige_app(['carbo_financas'])`; a `carbo_nfs_do_mes` NÃO foi tocada):
   NFS-e EMITIDA pela empresa, válida (sem evento de cancelamento), em produção,
   pelo dia da emissão — do espelho (`carbo_nfse_notas_mat`) + a emissão do
   sistema que ainda não chegou (`no_espelho = false`, PDF só depois de lida).
   Pedido = o da emissão (`carbo_nfse_emissoes`, pela chave) ou o `V…` do rodapé.
   ⚠️ Nota SEM pedido SOMA (serviço faturado no emissor do portal), e a aba
   separa as duas origens (dono do processo, 21/12: "soma mas deixa claro o que
   está no sistema e o que foi por fora"): `origemDaLinha` = `sistema` (tem
   pedido) ou `fora`; cartões "No sistema" e "Por fora do sistema"
   (`resumir().noSistema + porFora = faturamento`), filtro Origem (`?origem=`;
   o antigo `?situacao=sempedido` continua abrindo), etiqueta na linha e coluna
   Origem na planilha. ⚠️ Decide o PEDIDO, não a série. Pedido cancelado não soma.
   ⚠️ Número = o da NFS-e; série = a da DPS (2 = sistema, 70000 = portal).
   Valor = `vServ`; "líquido" só quando há retenção. Na tela a NFS-e é uma
   `NotaDoMes` com `nfse` preenchido (`normalizarNfse`, `chaveDaNota`,
   `rotuloNfse`); baixar = `BaixarNfseButton` (PDF do `lib/nfsePdf.ts`, XML do
   espelho ou da emissão). Conferir: `supabase/consultas/nfse_no_nfs_do_mes.sql`.
8. ⚠️ **Desde a `20261294` (22/12/2026) a regra mora em `carbo_nfs_do_mes_base` e
   `carbo_nfse_do_mes_base`**; as duas de fora são só a guarda do Finanças. A
   Projeção do Admin lê as mesmas bases (ver "Admin: Projeção", item 9).

### Contas a receber NASCE da NF — e o banco dá baixa por IDENTIDADE (21/10/2026)
Decisão do dono do processo: *"quando é faturado (emitido a NF) já gera o contas
a receber … de acordo com o prazo/parcelas … e pronto para quando o banco mandar
as coisas da integração"*. Hoje (medido) o time cadastra o título no Bling, olha
no internet banking e marca "recebido" à mão no Bling; `receivables` da matriz
estava VAZIA.

```
carbo_prazos_do_texto(text)        prazo → dias  (espelho de apps/financas/src/lib/parcelas.ts)
fin_receber_gerar_da_nf(p_ensaio)  cron `fin-receber-da-nf-10min` (21-59/10), SQL puro
fin_receber_config                 o MARCO ZERO (`gerar_a_partir_de`) e o interruptor
fin_contas_bancarias               cadastro das contas da empresa
fin_banco_eventos                  o CRU que a integração do banco mandar (append-only)
fin_banco_conciliar()              a baixa automática — parada até existir integração
supabase/migrations/20261120000000_contas_a_receber_nasce_da_nf.sql
```

1. **Fonte**: NF de VENDA válida pelo Bling (matriz `bling_nf_id` ou filial
   `bling2_nf_id`, pela `carbo_vendas_metrica` — bonificação e remessa ficam de
   fora) **ou** NFS-e autorizada em PRODUÇÃO (CarboVAPT). ⚠️ `segmento = 'online'`
   fica de fora: é pago na plataforma, não há boleto.
2. **Um título por parcela**, `source = 'nf'`, colunas `parcela`/`parcelas_total`/
   `empresa`/`nf_numero`/`documento`. Valor = o da NOTA (com frete), centavos da
   sobra na última. Base = data de emissão.
3. ⚠️ **A trava contra título em dobro é índice** (`receivables_nf_parcela_uq`,
   parcial: cancelado sai dele, e é isso que deixa pedido RE-faturado ganhar
   título novo). Pedido que já tem QUALQUER título vivo (manual, de antes) é pulado.
4. ⚠️ **Prazo não reconhecido NÃO vira título** — vai para `sem_prazo` no retorno
   e para o diálogo "Gerar de pedidos faturados", que pede o vencimento.
5. ⚠️ **Marco zero nasce HOJE.** Voltá-lo cria título para boleto que talvez já
   foi pago no banco, e ele aparece como VENCIDO. Decisão consciente, nunca padrão.
6. **Cancelamento anda sozinho**: pedido cancelado ou NF que deixou de valer
   cancela o que está ABERTO. ⚠️ Recebido nunca é tocado.
7. **Baixa pelo banco**: `fin_banco_conciliar` casa evento de `liquidacao` com
   título por `nosso_numero` (+ conta), `linha_digitavel` ou `txid`, e SÓ com
   casamento ÚNICO (`ambíguo` e `sem título` ficam anotados no evento). Grava
   `recebido_via = 'banco'`, `valor_recebido` e a data do banco. ⚠️ Valor + data
   nunca é chave. ⚠️ Os índices únicos de identidade em `receivables` são o
   que permite isso — não os afrouxe.
8. ⚠️ **PENDENTE**: o título nasce SEM boleto (o boleto continua sendo emitido no
   banco à mão). A integração vai (a) emitir o boleto pelo banco ao nascer o
   título e gravar `nosso_numero`/`linha_digitavel`, e (b) gravar o retorno em
   `fin_banco_eventos` e chamar `fin_banco_conciliar`. Qual banco: pendente.
   ⚠️ E o Bling continua com o contas a receber MANUAL dele — se o espelho de
   contas a receber do Bling 1 voltar a gravar em `receivables` (`source = 'bling'`),
   cada venda aparecerá DUAS vezes. Medir antes de religar.
9. **A filial (Bling 2) aparece SEGMENTADA** nas telas de pagar e receber
   (`?empresa=filial`), só leitura, lendo `bling2_contas_*` — liberadas a quem tem
   o Finanças por policy SOMADA. Baixa e cancelamento: qualquer um com o app
   (decisão do dono do processo, "por hora").

### Espelho das contas do Bling 1 — ACRÉSCIMO, e nunca renova o token (21/10/2026)
Medido no código: o `bling-sync` sabe ler `/contas/pagar` e `/contas/receber`, mas o
cron (`bling-auto-sync`) NUNCA roda essas fases — `receivables` (Bling) estava vazia
e as 1.455 contas a pagar eram de UMA carga manual, nunca atualizada.

```
supabase/functions/bling-contas-espelho          cron `bling-contas-espelho-10min` (23-59/10)
bling_contas_receber · bling_contas_pagar        o espelho (listagem + detalhe CRUS)
bling_contas_espelho_log                         o DESFECHO de cada rodada (faxina de 7 dias)
supabase/migrations/20261121000000_espelho_contas_bling1.sql
```

1. ⚠️ **É ACRÉSCIMO, por ordem do dono do processo** ("não é para quebrar nada que
   funciona"): não toca `bling-sync` (a EMISSÃO DE NF mora lá), `receivables` nem
   `purchase_payables`. Grava só nas tabelas dela.
2. ⚠️ **NUNCA RENOVA o token do Bling.** O `refresh_token` troca a cada renovação e
   o `bling-sync` DESATIVA a integração quando a renovação falha: duas funções
   renovando = a corrida do ML (`20260986`), e aqui ela parava a emissão de NF.
   Token a < 10 min de vencer ⇒ a rodada PULA e diz no log. 401 ⇒ registra e para.
3. A listagem do Bling é magra; a DATA DE PAGAMENTO e a ORIGEM (pedido) vêm do
   detalhe, pedido só para título novo ou que mudou de situação (60 por rodada,
   o resto drena).
4. ⚠️ **Desfecho no `bling_contas_espelho_log`**, nunca no `cron.job_run_details`
   (`net.http_post` é assíncrono; `succeeded` = o POST saiu).
5. ✅ **As TELAS leem o Bling 1** (`20261122`, `fin_bling1_contas_aplicar`, cron
   `fin-bling1-contas-10min` 27-59/10, SQL puro): o espelho atualiza
   `purchase_payables`/`receivables` (`source = 'bling'`), que telas, fluxo,
   Início e `fin_*` já liam. Medido antes: dos 320 "em aberto" a pagar, 128 já
   estavam PAGOS no Bling (R$ 404 mil) e 59 tinham sumido de lá; 458 títulos do
   Bling nunca tinham chegado (136 em aberto, R$ 343 mil).
   ⚠️ O Bling manda no que veio dele, MAS baixa feita aqui (`paid_by`/
   `received_by`) e cancelamento feito aqui ficam. ⚠️ "Sumiu do Bling" só cancela
   com o espelho em dia (rodada boa < 1 h e ≥ 100 linhas). ⚠️ Só grava o que
   MUDA (`is distinct from`) — a tabela está no Realtime e na auditoria.
   ⚠️ `p_ensaio` nasce TRUE e o ensaio é EXATO: grava num sub-bloco e o desfaz
   com uma exceção própria (`__ensaio__`); as variáveis sobrevivem ao rollback.
   ⚠️ **A DATA DE PAGAMENTO não vem** — nem listagem nem detalhe a trazem (fica no
   BORDERÔ, `detalhe->'borderos'`). A tela diz "no Bling"; filtro de recebidos
   por mês não os acha. Pendente.
   ⚠️ **O título do Bling NÃO diz o pedido de origem** (`origem.id = 0` no
   medido), então a geração pela NF (`fin_receber_gerar_da_nf`) foi DESLIGADA e
   o "Gerar de pedidos faturados" saiu da tela: os dois duplicariam os títulos
   do Bling sem ter como saber. Ficam no radar (decisão do dono do processo).
   A filial passou de 1×/dia para 30 min (`bling2-contas-30min`, 17,47).
6. **A baixa feita no Finanças VAI para o Bling** (`20261123`, função
   `bling-contas-baixar`, chamada pela TELA logo depois da baixa local;
   `lib/blingBaixa.ts` + `components/financeiro/BaixaNoBling.tsx`). E a data do
   pagamento do Bling chega: o espelho lê o BORDERÔ (`GET /borderos/{id}`,
   fase própria, 40 por tipo por rodada) e o aplicador a põe em `paid_at`/
   `received_at` (12:00 de Brasília).
   ⚠️ **Nasce DESLIGADA** (`fin_bling_baixa_config.ativo`), e `teste_ids`
   libera títulos UM A UM para o teste. Sem escrita pela API: liga pelo SQL.
   ⚠️ A baixa LOCAL vem primeiro e a recusa do Bling NÃO a desfaz
   (`bling_baixa_erro` + "Tentar de novo" na linha). O ESTORNO é o contrário:
   Bling PRIMEIRO, e só o borderô NOSSO e de UM título (borderô pode cobrir
   vários — apagá-lo estornaria os outros). Baixa feita no Bling se desfaz no
   Bling; a tela recusa estornar aqui (senão o aplicador a traria de volta).
   ⚠️ Reconfere o título no Bling antes de baixar: já pago lá ⇒ só registra
   (borderô em dobro é o erro a evitar). Exige o portador (do título ou o
   PADRÃO da config); categoria só a do PRÓPRIO título — medido: 160 de 161
   abertos não têm, e padrão único misturaria receita com despesa. Valor só no parcial — o nome do campo no pagar
   (`valorPago`) não está medido.
   ⚠️ **Quem manda depois do envio é o Bling**: lido de novo DEPOIS de
   `bling_baixa_em` e aberto ⇒ estornaram lá ⇒ o aplicador reabre aqui. Antes do
   envio (desligado ou recusado), a baixa daqui fica, como sempre ficou.
   ⚠️ A função atualiza o ESPELHO na hora (situação + `detalhe_em` nulo):
   senão o aplicador dos 10 min leria o Bling velho e desfaria o que acabou de
   acontecer. Nunca renova o token: perto de vencer, chama o `bling-sync`.
   **ENSAIO sem mexer em nada** (`supabase/consultas/ensaio_baixa_bling.sql`):
   com `X-Cron-Secret` e `{"ensaio": true}`, a função lê os títulos em aberto
   no Bling e devolve o corpo EXATO do POST (a mesma `decidirBaixa` do envio de
   verdade), mais um borderô de título quitado (a data do sentido inverso).
   Não escreve no Bling nem aqui. ⚠️ Não prova o Bling ACEITAR o POST. Por
   causa dele a função sobe com `--no-verify-jwt` — o JWT do caminho de
   verdade é conferido por dentro (`auth.getUser`).
   ⚠️ A fase do borderô do espelho NUNCA derruba a rodada (falha vira
   `resumo.<tipo>.bordero.erros`) e a fila é SORTEADA: em ordem fixa, os mesmos
   40 títulos sem data voltariam toda rodada.

### Filial (Bling 2): baixa nos dois sentidos e espelho que ESCALA (22/10/2026)
Pedido do dono do processo: a baixa da filial *"ao vivo nos dois caminhos,
indo e voltando"*, e *"pronto para escala, sem retrabalho"*.

```
supabase/functions/bling2-contas             espelho (cron) · baixar/estornar (tela) · ensaio
supabase/functions/_shared/blingContasRegra.ts   decidirBaixa · planejarEspelho (PURO, testado)
fin_bling2_baixa_config                      interruptor (nasce DESLIGADO) + teste_ids + filtro
fin_bling2_baixa_log                         quem baixou/desfez, append-only
bling2_contas_espelho_log                    o desfecho de cada rodada (faxina de 7 dias)
cron `bling2-contas-ao-vivo-10min`           19-59/10
apps/financas … FilialBling2.tsx + lib/bling2Baixa.ts
supabase/migrations/20261131000000_filial_baixa_e_espelho_ao_vivo.sql
```

1. ⚠️ **O espelho lê só os ABERTOS**, nunca o histórico: o custo segue o
   volume em aberto, não os anos de título quitado. Quem SAIU da lista de
   abertos ganha o detalhe (um a um, 60 por rodada) e a data vem do borderô.
   ⚠️ **"Sumiu da lista" só significa "foi pago" se a lista É a de abertos**:
   se o Bling ignorar o filtro (vier título quitado), `planejarEspelho` devolve
   plano VAZIO e a rodada diz `O Bling ignorou o filtro` no log — nunca marca o
   resto como pago. Lista cortada no teto (`MAX_PAGINAS`) também não conta
   "sumidos". O filtro é CADASTRO (`filtro_abertos`), conferido pelo ENSAIO.
2. ⚠️ **É ACRÉSCIMO**: o `bling2-sync` (fases contas_*, `bling2-contas-30min`)
   continua como varredura completa. A listagem dele não traz data de pagamento
   (e às vezes nem saldo) e o upsert gravaria NULO por cima — o gatilho
   `bling2_contas_nao_apaga_pagamento` impede (exceção: título que voltou a
   aberto perde a data). Quando o espelho novo estiver provado, a varredura
   pode ir para 1×/dia — decisão, não feita.
3. ⚠️ **A baixa vai PRIMEIRO ao Bling**, ao contrário da matriz: a filial não
   tem título próprio aqui, só o espelho. Recusou ⇒ nada mudou, e a tela diz.
   Aceitou ⇒ o espelho muda NA HORA (situação 2, data escolhida), sem esperar a
   rodada. A data é escolhida na tela (padrão hoje, nunca futura).
4. **A regra da baixa é UMA para as duas contas** (`decidirBaixa`, mesmo
   arquivo que o `bling-contas-baixar` importa): já pago lá ⇒ não baixa de
   novo; cancelado ⇒ recusa; portador do título ou o padrão; parcial manda o
   saldo. ⚠️ Mudou a regra, muda para as duas — e o teste
   `src/test/bling/contasRegra.test.ts` carrega o corpo do ensaio real de 22/10.
5. ⚠️ **Desfazer só o borderô NOSSO e de UM título** (`cb_baixa_bordero`), e
   depois RELÊ o título no Bling (pode voltar parcial). Baixa feita no próprio
   Bling 2 não ganha "Desfazer" aqui.
6. ⚠️ **NUNCA renova o token do Bling 2** — quem renova é o `bling2-sync`
   (o incremental de 1 min renova com < 5 min). Perto de vencer: o espelho
   PULA (e loga), a baixa pede "tente em 1 minuto".
7. ⚠️ **Nasce DESLIGADA** e se testa com UM título (BLOCO 6: o número do título,
   que tem de casar com EXATAMENTE um aberto a receber). Front no ar antes do
   SQL: a lista relê sem as colunas `cb_baixa_*` e o botão não aparece.
8. ⚠️ **Título que o Bling não acha (404) vira `situacao = 'excluido'`**, nunca
   é só pulado. Medido na 1ª rodada (22/10/2026): o espelho tinha 1.352
   "abertos" a receber e o Bling, 754 — ~600 excluídos lá que a varredura do
   `bling2-sync` (que só ACRESCENTA) nunca tirou daqui. Pulando, os mesmos 60
   voltavam toda rodada e a fila parava; e o cartão "Em aberto" da filial
   somava título que não existe. A tela diz "Excluído no Bling".

### Contas a pagar e a receber IGUAIS ao Bling (22/12/2026, `20261295`)
Pedido do dono do processo: *"quero que fique exatamente igual ao Bling… divergência
de valores, datas das baixas… o Bling é nossa fonte… sempre vai ser feita a
comparação Bling × Hub"*. Quatro furos achados no código, nenhum dava erro:
```
matriz   título EXCLUÍDO no Bling nunca saía daqui (a listagem só acrescenta)
os dois  o detalhe (saldo, nº do documento, histórico, conta, borderôs) era lido UMA vez:
         2ª baixa parcial, título editado e baixa refeita com outra data ficavam velhos
matriz   a data da baixa daqui vencia a do Bling (`coalesce(paid_at, …)`)
filial   quitado antes de 22/10 sem borderô lido (sem data de baixa); a varredura do
         `bling2-sync` regravava `numero = id` e `historico = null` a cada 30 min
```
1. **Fila de RELEITURA do detalhe em toda rodada** (`planejarReleitura` em
   `_shared/blingContasRegra.ts`, testada): novo/mudou → nunca detalhado → fora
   da listagem completa → quitado sem data → rodízio (em aberto a cada 30 min,
   o resto a cada 12 h; 70/30, senão o histórico nunca seria relido). Matriz:
   80 por tipo por rodada; filial: `historico()` com o tempo que sobra dos
   abertos, fila do BANCO por `detalhe_em`. ⚠️ Campo novo que só o detalhe traz
   entra no `campos` do robô, senão fica nulo calado.
2. ⚠️ **`situacao = 'excluido'`** = o Bling devolveu 404 para um título que a
   listagem COMPLETA não trouxe (matriz) ou que saiu da lista de abertos
   (filial). Lista cortada não prova nada (`listagem_completa` no log).
   `listagem_suspeita` = mais de 10% fora da lista: a listagem pode não ser a
   inteira — os 404 continuam valendo, mas olhe o log.
3. **O borderô é guardado cru** (`bordero`, `bordero_em` nos quatro espelhos) e
   só é buscado quando é OUTRO borderô ou a data falta. `baixaDoBordero` acha a
   linha do título (uma linha só, ou nº do documento + contato com casamento
   ÚNICO); sem isso só a DATA vale. ⚠️ As funções gravam sem as colunas se a
   migração ainda não chegou (`guardaBordero`).
4. ⚠️ **"O Bling é a fonte" nasce DESLIGADO** (`fin_bling_baixa_config.
   bling_e_a_fonte`). Ligado, o `fin_bling1_contas_aplicar`: excluído no Bling ⇒
   `cancelado` aqui com a nota; o DIA da baixa passa a ser o do borderô quando
   difere (mesmo dia mantém a hora daqui; parcial no Bling não troca nada).
   A função ganhou `p_bling_manda` (2º argumento, só para o ENSAIO:
   `fin_bling1_contas_aplicar(true, true)`); a de um argumento foi APAGADA
   (o cron chama `(false)` e a sobrecarga seria ambígua). O texto de antes ficou
   em `carbo_migracao_log`.
5. ⚠️ **Continuam valendo e aparecem na conferência, sem mudar sozinhos**: baixa
   feita aqui que não chegou ao Bling, cancelado só aqui, título que nasceu
   aqui fora do Bling (`source <> 'bling'`). Resolver é decisão, com a lista na mão.
6. **`fin_contas_conferencia(empresa, tipo, por_motivo)`** (jsonb, só leitura,
   DONO com `carbo_exige_app(['carbo_financas'])`): matriz = Hub × espelho por
   id do título, com o motivo de cada diferença (`so_no_bling`, `so_no_hub`,
   `excluido_no_bling`, `baixado_aqui_aberto_no_bling`, `valor_diferente`,
   `data_da_baixa_diferente`…) e os totais dos dois lados; filial = o que o
   espelho ainda não sabe (a tela lê o próprio espelho). Blocos prontos em
   `supabase/consultas/contas_iguais_ao_bling.sql` (medir, ensaiar, ligar).
   ⚠️ Ainda sem tela: é consulta. ⚠️ Motivo novo entra na função e no arquivo.
7. O gatilho `bling2_contas_nao_apaga_pagamento` passou a segurar também
   `numero` (o id não apaga o nº do documento), `historico` e `data_emissao`.
   O `bling2-sync` NÃO foi tocado (é quem renova o token).
8. ⚠️ Custo: a matriz relê até 80 títulos por tipo por rodada de 10 min,
   limitada pelo tempo (~100 no total, mais os borderôs novos); a filial ~120. Cabe na cota do Bling; se o
   log mostrar 429 repetido, baixe `DETALHES_POR_RODADA`/`HISTORICO_POR_RODADA`.

8b. **Os cartões do topo somam o SALDO na baixa parcial** (22/12/2026):
   `useParciaisMatriz` + `valorEmAberto` (`lib/baixaDialogo.ts`) nas duas telas
   da matriz. A 1ª conferência de produção fechou em títulos (312 = 312 a pagar)
   e não em valor: R$ 30 mil a mais no Hub, de 6 títulos com baixa parcial somados
   pelo valor cheio. ⚠️ Na conferência, "baixado/cancelado aqui e aberto no Bling"
   só vale com o título NO espelho (`20261297`): sem linha, o CASE dizia
   "programado" e 60 cancelados antigos viravam divergência falsa.
8b2. **Os cartões seguem os FILTROS da tela** (22/12/2026, pedido do dono do
   processo): origem, banco, vencimento e busca, nas quatro listas. O cartão é
   "o que está EM ABERTO dentro do filtro" — a situação escolhida não entra,
   porque os cartões SÃO a situação. ⚠️ Não têm consulta própria: releem a
   MESMA função da lista com `soAbertos` (`usePagarAbertasDoFiltro`,
   `useReceberAbertasDoFiltro`, `useBling2Resumo(tipo, filtros)`, via
   `lib/lerPaginas.ts`). Filtro novo na lista vale nos cartões sozinho.
   Clicar no cartão só troca a situação (mantém os outros filtros); com busca
   digitada a lista ignora a situação, então o cartão não é clicável.
8c. ⭐ **Cancelado aqui e em aberto no Bling REABRE; o Cancelar da matriz EXCLUI
   no Bling** (22/12/2026, `20261298`, dono do processo: "o Bling é a fonte de
   verdade… daqui para trás usa o Bling"). Medido: 9 a receber cancelados aqui
   em 17 e 21/12, sem nota, abertos no Bling — o aplicador tratava todo
   cancelado daqui como definitivo. Com `bling_e_a_fonte` ligado ele reabre
   (nota "reaberto: em aberto no Bling 1"). ⚠️ Isso REVOGA o "cancelamento
   feito aqui fica" da seção do espelho. Para o botão não virar ação que se
   desfaz sozinha, o ⋯ da matriz mostra "Excluir no Bling" para todo título que
   vive no Bling (`viveNoBling`), e a `fin-contas-pagar` aceita excluir título
   vindo do Bling na MATRIZ (prova: linha no espelho; travas de sempre: em
   aberto e sem baixa). A filial segue só com o que nasceu aqui. ⚠️ O contas a
   receber não tem auditoria (`fn_audit_changes` cobre só o a pagar): não dá
   para saber quem cancelou os 9. ⚠️ Os prints da Documentação do Finanças
   ainda mostram "Cancelar conta" no ⋯ (texto atualizado, print não).
9. **Mutirão de releitura** (`20261296`, mesmo dia: o Financeiro precisava até
   o meio-dia): modo `{"acao":"mutirao","marco":…}` nas duas funções (só relê,
   em aberto primeiro, 100 s por chamada, a MESMA `relerUm`/`relerTitulo` da
   rodada) e dois crons TEMPORÁRIOS (`contas-mutirao-matriz|filial`, a cada
   2 min) que se apagam quando não sobra título anterior ao marco, ou em 10 h.
   O tempo de cada chamada (108 s) é dividido pelo que FALTA de cada tipo
   (`prazosDoMutirao`): com tempo fixo por tipo, o que zerou primeiro deixava
   metade da chamada parada. ⚠️ Mutirão que PULA (token da matriz vencido) grava
   `mutirao.pulado` — sem a chave a linha sumia do acompanhamento e "pulou"
   parecia "parou"; destrava em Finanças → Integrações → Bling → Renovar.
   Acompanhar: BLOCO 7 da consulta (`faltam` descendo). ⚠️ Releitura em massa
   de novo (regra de leitura mudou): migração nova no mesmo molde, com marco novo.

### Contas a pagar e a receber: UMA cara para matriz e filial (22/10/2026)
Queixa do dono do processo: *"muito feio… filial e matriz coisas diferentes…
poluído, cheio de comentário de IA"*. Só FRONT — nenhuma consulta mudou.
`components/financeiro/ContasUI.tsx` tem as peças que as QUATRO telas usam
(cartões, busca, `FiltroSelect` com o rótulo dentro do campo, `FiltroPeriodo`
= mês OU intervalo num botão só, vencimento com o prazo embaixo, etiqueta de
situação, menu ⋯ e paginação). Tela nova de contas usa essas peças; peça nova
entra lá, nunca numa cópia.
1. ⚠️ **Texto explicativo saiu da tela**: a regra continua nos comentários do
   código, e na tela fica só a linha "Bling N · sincronizado…" ao lado das abas.
2. A ação principal (Pagar/Receber) é botão; as perigosas (cancelar, estornar,
   excluir no Bling, desfazer) ficam no ⋯ — e as confirmações continuam.
3. ⚠️ O menu ⋯ abre a confirmação ADIADA (`setTimeout`): abrir o diálogo no
   mesmo tique em que o menu fecha faz os dois brigarem pelo foco.
4. **Ordenar** (`?ordem=valor` / `?ordem=-valor`, `useOrdemUrl`): clique no
   cabeçalho (Nome, Vencimento, Valor, Pago/Recebido em) ou "Ordenar" na barra
   — os dois são o MESMO estado. ⚠️ Quem ordena é a CONSULTA (`ordem` nos três
   hooks paginados), nunca a tela: a lista é paginada no banco, e ordenar a
   página mostraria "o maior valor" dos 20 que vieram. Sem `ordem`, cada tela
   segue a ordem padrão de antes. A filial ganhou o mesmo filtro de período.
5. **Data é clicada, nunca digitada**: o período usa o `Calendar` em faixa e os
   diálogos usam `DatePickerInput` (dia ISO ↔ Date ao MEIO-DIA local).

### Planilha no Contas a pagar e a receber (21/12/2026)
Pedido do dono do processo: o botão "Planilha" das NFs do mês nas quatro listas
(pagar e receber, matriz e filial), baixando o que os filtros mostram.
`lib/planilhaContas.ts` (puro, teste `src/test/financas/planilhaContas.test.ts`)
+ `components/financeiro/BotaoPlanilha.tsx`.
1. ⚠️ **A planilha não tem filtro próprio**: relê a MESMA consulta da lista
   (`buscarPaginaPagar` · `buscarPaginaReceber` · `buscarPaginaBling2`, que os
   hooks paginados também chamam), página a página até o fim
   (`lerTodasAsPaginas`). Filtro novo na lista entra na função e vale nos dois.
   Com busca digitada vale a regra da tela (a busca procura em tudo).
2. Lê TODAS as linhas do filtro, não só a página; acima de 20.000 recusa e
   pede um período menor. Erro de leitura vira aviso, nunca arquivo vazio.
3. ⚠️ O botão fica no CABEÇALHO (`<SlotPlanilha />` nas `actions`), mas quem
   sabe os filtros é a lista: ela desenha o botão dentro do slot (portal).
   Tela nova de contas: ponha o slot no cabeçalho e o `BotaoPlanilha` na lista.
4. "Vencido" na planilha = em aberto com vencimento antes de hoje, como nas
   listas. Banco sai pelo NOME (`useContasFinanceiras`); a filial passou a ler
   `portador_id` (coluna opcional na cadeia de tentativas do `useBling2Contas`).
   CSV `;`, vírgula decimal e BOM; vazio = não há o dado.

### Baixa com CONTA (banco), juros, multa, desconto, tarifa e PARCIAL (22/10/2026)
Pedido do time do Finanças: no Bling elas marcam o BANCO ao dar baixa (é o que
faz "pagos/recebidos no Bradesco" bater) e há valor diferente (parcial, juros).
`components/financeiro/DialogoBaixa.tsx` é o diálogo das QUATRO telas, no
desenho da "Baixa de lançamentos" do Bling; `lib/baixaDialogo.ts`; a regra é a
única `decidirBaixa` + `conferirBaixa` (`_shared/blingContasRegra.ts`); colunas
`baixa_ajustes` (20261133).
1. **Conta escolhida > conta do título > padrão da config.** A lista é a
   `opcoes` da `fin-contas-pagar` (`/contas-contabeis`), que passou a responder
   ANTES do interruptor de "criar conta" — é só leitura.
2. **`valor` é o que saiu/entrou de fato** (juros e multa somados, desconto
   abatido); abate do título `valor − juros − multa + desconto`. Menor que o
   saldo = PARCIAL; maior = RECUSA ("entra como juros ou multa"). Sem ajuste e
   sem parcial o corpo é o de sempre (sem valor) — o do ensaio de 22/10.
3. ⚠️ **Nomes `juros`/`desconto`/`acrescimo` (= multa)/`tarifa` são da doc da
   API v3 e o Bling IGNORA CALADO campo desconhecido** (medido por terceiros:
   valor parcial mal nomeado quitou o título inteiro com 200). Por isso as duas
   funções RELEEM o título depois do POST e comparam com o esperado; divergiu ⇒
   desfazem o borderô NOSSO (só se ele cobrir UM título) e a tela diz por quê.
   ⚠️ A conferência prova SITUAÇÃO e SALDO, não que o juros foi registrado — a
   resposta traz `bordero_lido` para medir isso no 1º teste.
4. ⚠️ **PARCIAL vai ao Bling PRIMEIRO e não marca nada pago aqui** (matriz
   também): o título fica aberto com o saldo do Bling, e o borderô dela NÃO vai
   para o título (senão a baixa do resto viraria "já enviado"). Desfaz-se no
   Bling. Na matriz só existe com o envio ao Bling ligado.
5. **A matriz mostra o saldo da parcial** lendo `bling_contas_*` da página
   (`useEspelhoMatriz`) — a tabela local não guarda saldo.
6. ⚠️ Front e funções sobem ANTES do SQL sem quebrar: quem lê/grava
   `baixa_ajustes` tolera a ausência (a baixa segue; só os ajustes não ficam).
6b. ✅ **Nomes MEDIDOS nos borderôs reais** (raio-x do ensaio, `{"borderos": N}`,
   `supabase/consultas/raio_x_baixa_bling.sql`, 22/10/2026, matriz): o Bling
   devolve `pagamentos[].juros/tarifa/desconto/acrescimo/valorPago` e
   `historico`/`portador` no topo — os nomes que a baixa manda.
   ⚠️ **TARIFA é o que foi RETIDO e abate do valor**: 28,26 recebidos + 11,64
   de tarifa quitam 39,90 (24 de 30 borderôs a receber, ML). A 1ª versão a
   tratava como neutra e chamaria isso de parcial. Tarifa só no RECEBIMENTO:
   nenhum borderô a pagar a usou, e o servidor recusa no pagar.
   ⚠️ Vão `valorPago` **e** `valorRecebido` (mesmo valor), nos DOIS tipos: o
   borderô diz `valorPago` (pagar e receber) e a especificação da API v3 (SDK
   `bling-erp-api`) diz `valorRecebido` no /baixar — inclusive do pagar. Nome
   ignorado com tarifa quitaria pelo valor cheio — saldo certo, banco errado,
   e a conferência não veria.
   ⚠️ O raio-x da FILIAL voltou vazio (o espelho dela não tinha borderô a ler);
   a API é a mesma, e a filial já tinha baixa real aceita.
7. **Histórico** (pedido do time, 22/10/2026): o texto que elas escrevem para
   achar a baixa depois vai no `historico` do borderô, nos dois Blings. Vem
   PRÉ-PREENCHIDO com o histórico do título (espelho `bling_contas_*` /
   `bling2_contas_*`), como na tela do Bling; limite 2.000 (`MAX_HISTORICO`,
   cortado no servidor também). Vazio ⇒ "Baixa pelo CarboHub Finanças (quem)".
   Fica em `baixa_ajustes.historico` — o "Tentar de novo" manda o mesmo texto.

### Conta a pagar NASCE no Finanças e é criada NO BLING (22/10/2026)
"Nova conta a pagar" em `/pagar`, para a matriz (Bling 1) ou a filial (Bling 2)
conforme o seletor de empresa. Função `fin-contas-pagar` (opcoes · fornecedores ·
criar · excluir · ensaio), `lib/contaPagarBling.ts`,
`components/financeiro/NovaContaPagar.tsx`, migração `20261132`.

1. ⚠️ **O BLING PRIMEIRO, e o id dele é a identidade.** A linha daqui nasce com o
   `bling_id` devolvido (`source = 'bling'`) e o espelho a ATUALIZA. Criar aqui
   e mandar depois daria título em dobro na primeira rodada do espelho.
2. ⚠️ **O espelho é escrito NA HORA** (`bling_contas_pagar` / `bling2_contas_pagar`):
   sem ele o `fin_bling1_contas_aplicar` leria "não está mais no Bling 1" e
   CANCELARIA a conta recém-criada.
3. **Parcelada = N contas de ocorrência ÚNICA** (`ocorrencia.tipo = 1`, a forma
   de 1.342 das contas medidas; 2 = parcelada do Bling, 3 = recorrente). A forma
   do corpo veio de conta REAL aceita pelo Bling (`corpoContaPagar`, testado).
   ⚠️ Falhou no meio ⇒ as já criadas são EXCLUÍDAS de volta: todas ou nenhuma.
4. **Fornecedor = cadastro de contatos do Bling DAQUELA conta** (`bling_contacts`
   1.282 · `bling2_contacts` 1.824). ⚠️ `is_supplier` não filtra nada na matriz
   (os 1.282 são `true`). CNPJ casa por dígitos nos DOIS lados.
5. **Portador** (conta de saída) é lido do Bling (`/contas-contabeis`), os mais
   usados primeiro; sem a lista, os usados aparecem pelo id. Não é obrigatório
   (73 contas reais não têm).
6. ⚠️ **Excluir daqui só conta que NASCEU aqui** (prova: linha `criar` ok em
   `fin_contas_pagar_log`) e ainda em aberto, sem borderô, lá. Na matriz o
   "Cancelar" da linha dessas contas EXCLUI no Bling — cancelar só aqui a
   deixaria aberta lá.
7. ⚠️ **Nasce DESLIGADA por empresa** (`fin_contas_pagar_config`); nunca renova
   token (matriz perto de vencer pede ao `bling-sync`; filial, "tente em 1 min").
8. ✅ **E a conta a RECEBER também** (23/10/2026, `20261134`, pedido do time):
   o formulário é o do BLING, campo a campo — contato, valor, emissão,
   competência, vencimento, histórico (2.000), forma de pagamento, conta
   financeira, categoria, nº do documento e, só no receber, vendedor — e tem
   **"Salvar e dar baixa"**. `components/financeiro/NovaConta.tsx` serve os
   dois tipos (o `NovaContaPagar` saiu); a função ganhou `tipo` (ausente =
   pagar) e a ação `cadastros` (formas, categorias, vendedores, os mais usados
   do espelho primeiro). O interruptor é o MESMO por empresa. Sem ele ligado, a
   matriz do receber mantém o "Novo título" só daqui.
   ⚠️ **Juros mensal (%) e multa (%) são DA FORMA DE PAGAMENTO**, não da conta:
   o POST /contas/{tipo} da API v3 não tem esses campos (conferido no SDK
   gerado da especificação, `bling-erp-api` 6.0.0) e `/formas-pagamentos` os
   traz. A tela os MOSTRA da forma escolhida, só leitura — como o Bling ao
   escolher a forma. Mandá-los seria ignorado calado.
   ⚠️ **Depois de criar, a função RELÊ cada conta** (`camposNaoGuardados`):
   forma, conta financeira, categoria ou vendedor que o Bling não guardou vira
   aviso na tela; o detalhe relido vai para o espelho.
   ⚠️ **"Salvar e dar baixa" não tem baixa própria**: a função devolve a linha
   criada (`locais`) e a tela abre a MESMA baixa da linha (`DialogoBaixa`,
   matriz pelo `abrirBaixa` de `PayablesMatriz`/`RecebiveisMatriz`, filial
   pelo `DialogoBaixaFilial`). Só em conta ÚNICA.
   ⚠️ A categoria filtra pelo `tipo` que a empresa JÁ usa naquele lado (o código
   receita/despesa não está medido); sem uso, a lista inteira.
   ⚠️ `receivables` tem índice único PARCIAL em `bling_id`: o título nasce por
   INSERT, nunca upsert por ele.

### Caixas e Bancos — a tela do Bling, ao vivo (14/12/2026, `20261274`)
Pedido do dono do processo: "incluir essa tela com o mesmo nome, caixas e
bancos, refletindo no bling ao vivo". `finance…/caixas-e-bancos`
(`pages/CaixasBancos.tsx`, `hooks/useCaixas.ts`), função `fin-caixas`, regras
puras em `_shared/blingCaixas.ts` (teste `src/test/bling/caixas.test.ts`),
medir/ligar em `supabase/consultas/caixas_e_bancos.sql`.
1. **A API v3 do Bling tem `/caixas`** (listar por período/conta, detalhe,
   incluir, editar, excluir) e **NÃO tem** saldo de conta, transferência entre
   contas, ajuste de saldo nem conciliação (SDK `bling-erp-api` 6.0.0). Ajuste e
   conciliação ficam no Bling; a transferência é montada aqui (item 7).
2. **"Ao vivo" = a tela pede `sincronizar`** (ao abrir, a cada 30 s, no foco e
   no botão): a função relê no Bling o período e a conta que a tela mostra e
   grava no espelho `fin_caixas_lancamentos`; a lista lê `fin_caixas_lista`
   (jsonb, com o saldo de cada linha). Janela lida INTEIRA ⇒ o que sumiu foi
   excluído lá (`excluido_em`, nunca apaga); leitura incompleta não marca nada.
3. ⚠️ **O saldo é a SOMA do espelho** (entradas − saídas desde o primeiro
   lançamento) e só vale com o histórico lido (`fin_caixas_estado.terminou`,
   o cron `fin-caixas-espelho-20min` volta de 60 em 60 dias enquanto couber no
   tempo, metade para cada empresa); a tela diz
   "saldo parcial" antes. ⚠️ Confira com o Bling (BLOCO 4 da consulta): conta
   com saldo inicial que não é lançamento não fecha.
4. A lista do Bling não traz a CATEGORIA: o cron a completa pelo detalhe, 200
   por rodada; vazio da lista nunca apaga a do detalhe (`fin_caixas_gravar`).
5. ⚠️ **Incluir/Editar/Excluir vão PRIMEIRO ao Bling** (POST/PUT/DELETE) e só
   existem com `fin_caixas_config.escrita_ativa` — LIGADA nas duas empresas pela
   `20261275`, a pedido do dono do processo ("os lançamentos devem ser feitos
   pelo sistema e espelhar no Bling"). Editar/Excluir só lançamento de origem
   `caixa` e que não é transferência; depois de gravar, relê o detalhe para o
   espelho. NUNCA renova token.
6. ⚠️ **Valor NEGATIVO é SAÍDA** (`lancamentoDoBling`), qualquer que seja o
   `debCred`. A 1ª versão "virava o lado" do negativo e o Bradesco de dezembro
   saiu com 62 entradas e zero saídas (frete pago como entrada, saldo inflado);
   a `20261275` apagou o espelho para ser relido certo. ⚠️ O cru não é guardado:
   regra de parse errada se corrige apagando e relendo, nunca linha a linha.
7. **Transferência entre contas** (`20261276`, `acao: "transferir"`): a API NÃO
   tem transferência (o `transferencia` do `/caixas` é só leitura), então são
   DOIS lançamentos de caixa no Bling da MESMA empresa — saída "Transferência
   para X" na origem, entrada "Transferência de Y" no destino (data + float
   bancário, nunca no futuro) — e o PAR mora em `fin_caixas_transferencias`.
   ⚠️ Os dois ou nenhum: entrada recusada ⇒ a saída é apagada no Bling. Excluir
   um lado exclui os dois; editar um lado é recusado (a lista marca
   `par_transferencia`). As duas contas são conferidas na lista de contas DAQUELA
   empresa: id de conta é cadastro de cada Bling. No Bling aparecem sem o
   selo nem a categoria automática de transferência — o limite da API.
   **Matriz ↔ Filial no MESMO botão** (`20261277`, pedido do dono do processo):
   "Empresa de destino" no diálogo; na outra, a saída vai ao Bling da empresa
   aberta e a entrada ao Bling da outra (`contaDestino`), juntas, e a tela DIZ
   isso. "Lançar separado" abre só a saída daqui, já preenchida. O par guarda
   `conta_entrada` (nula = a mesma empresa); ⚠️ a unicidade da entrada é por
   (`coalesce(conta_entrada, conta)`, id) — os dois Blings numeram do zero.
   Excluir um lado exclui os dois, cada um com o token do Bling dele.

### Boleto Bradesco (híbrido: boleto + Pix) no contas a receber — SANDBOX (06/11/2026)
Pedido do dono do processo: emitir boleto pelo sistema (matriz e filial, cada
uma com a sua carteira), multa 2% e juros 1% a.m., e enviar por e-mail; hoje
sai à mão pelo Net Empresa. Fases: 1 conexão ✅ · 2 emissão ✅ · 3 tela ✅ ·
4 baixa automática (liquidados + webhook) · Pix avulso depois.

```
supabase/functions/bradesco-cobranca      emitir · consultar · cancelar (navegador, JWT, app do Finanças)
supabase/functions/bradesco-teste         a sonda da fase 1 (SQL Editor, X-Cron-Secret)
supabase/functions/_shared/bradescoCobranca.ts  REGRAS puras (src/test/bradesco, 28 testes)
supabase/functions/_shared/bradescoApi.ts       rede: mTLS, token de 1 h guardado
supabase/functions/_shared/bradescoSandbox.ts   os corpos FIXOS que o sandbox aceita
supabase/migrations/20261150000000_boleto_bradesco.sql
apps/financas … components/financeiro/Boleto.tsx · hooks/useBoletos.ts · lib/boletoPdf.ts
docs/bradesco/                            o manual lido do portal + as collections do sandbox
```

1. ⚠️ **O boleto PENDURA no título, nunca cria título**: matriz →
   `receivables`, filial → `bling2_contas_receber` (pelo `bling_id`). Criar
   título junto duplicaria o contas a receber que o Bling já tem.
2. ⚠️ **Inteiro de 18 dígitos não cabe no JavaScript.** A negociação
   (`cnegocCobr` = agência 4 + zeros 7 + conta 7) passa de 2^53: medido no 1º
   teste, `111111111111111111` saiu `…100`, e a resposta voltou arredondada
   também. `jsonBancario` (bigint sai como número) e `lerJsonBancario` (16+
   dígitos viram texto antes do parse); os corpos vão ao banco como TEXTO e
   viram jsonb no Postgres.
3. ⚠️ **O sandbox responde por CENÁRIO FIXO**: qualquer dado nosso volta 422.
   No sandbox a função manda o corpo do cenário "Sucesso" e guarda ao lado o que
   montou com o título real (`fin_boletos.corpo_montado`) — é ELE que se confere.
   Quem decide o ambiente é a CARTEIRA ativa (`fin_cobranca_carteiras`), nunca a
   requisição. Produção = cadastrar a carteira de verdade + secrets
   `BRADESCO_CERT_PEM/KEY_PEM/CLIENT_ID/CLIENT_SECRET` (o A1 da empresa), e é
   decisão do dono do processo.
4. ⚠️ **O nosso número é NOSSO no híbrido** (o banco não gera) e tem de ser
   único por carteira + negociação, inclusive contra o Net Empresa: em produção
   o contador (`nosso_numero_ultimo`) começa acima do maior já usado. Colisão
   volta como erro 69 e o clique seguinte usa o próximo.
5. ⚠️ **Um boleto vivo por título é ÍNDICE** (`enviando`/`registrado`/
   `indeterminado`/`pago`). `indeterminado` = o banco PODE ter registrado: só a
   consulta o libera (título inexistente ⇒ `falha`). `enviando` parado há 5 min
   vale como `indeterminado` na consulta — na reserva a recusa desfaria a
   conversão (medido no Postgres local).
6. **Multa e juros vão em VALOR (centavos)**, não em percentual: o manual
   escreve o formato do percentual de três jeitos e não diz se `ptxJuroVcto` é
   ao mês ou ao dia. Juros do dia = valor × 1% ÷ 30, truncado.
7. **O PDF é nosso** (o Bradesco não devolve PDF): ficha de compensação +
   QR do Pix. O código de barras (44) sai da LINHA, com os quatro dígitos
   conferidos — lido por leitor (zbar) no teste, bate dígito a dígito. ⚠️ A
   linha do HÍBRIDO do sandbox é fictícia (R$ 0,00) e o dígito geral não fecha:
   lá o PDF sai sem as barras e diz por quê.
8. ⚠️ `cindcdEconmMoeda: 9` é o que o sandbox aceitou; o manual escreve "Fixo
   = 00006". Conferir no 1º registro de produção pela consulta.
9. ⚠️ **O endereço vem da NF do Bling, não de digitação** (`20261151`, queixa
   do 1º teste: "não faz sentido eu precisar preencher"). Ordem: último boleto do
   cliente → JSON da NF (`contato.endereco`, contas 1 e 2) → CADASTRO do contato
   no Bling (`GET /contatos/{id}`, endereço de cobrança; `20261152` — o contato
   sai do PRÓPRIO título: `bling_contas_receber.contato_id` / `bling2_contas_receber.cliente_id`)
   → XML da NF (`<enderDest>`) → endereço de ENTREGA do pedido. Tudo pela ação
   `endereco_nf` da função; a tela não manda id nem URL. A tela diz de onde veio.
   ⚠️ O espelho de contatos vem da LISTAGEM do Bling, que NÃO traz endereço — e a
   NF do 1º cliente testado não casava pelo CNPJ (`[]`): por isso o cadastro ao vivo.
   ⚠️ O token do Bling é só LIDO (perto de vencer, pula).
10. PENDENTE (fase 4): pago pela consulta só marca o BOLETO; a baixa do título
   (e o envio ao Bling) vem com a lista de liquidados/webhook, via
   `fin_banco_eventos` + `fin_banco_conciliar` (que hoje casa por `receivables`
   e terá de olhar `fin_boletos`). Documentação do Finanças: quando for a produção.

### App novo no hub — os QUATRO lugares que precisam aprender a interface
Criar a pasta do app é a parte fácil. O que faz um app existir é a flag em
`profiles.allowed_interfaces` (ex.: `carbo_atendimento`) ser reconhecida em
quatro lugares — e **cada um falha calado de um jeito diferente**:

```
apps/ti/src/lib/interfaces.ts                  a caixinha na tela de Usuários (no TI desde 20/10/2026)
packages/shell/src/apps.ts                     o seletor de apps
carbohub-landing/src/lib/apps.ts               o azulejo do Hub (OUTRO repo)
carbo_interface_e_interna()  (migração)        quem é "time interno"
```

1. **Sem o `interfaces.ts`**, ninguém consegue liberar o acesso a ninguém: o app
   sobe e fica inacessível. ⚠️ As cópias do `admin` e do `ti` **já estavam
   divergentes** — a do `ti` não tinha `carbo_ti`, então pelo app do TI não dava
   para liberar o próprio TI. Mesma doença do `quotePdf.ts` do `mkt`.
2. **Sem `INTERFACE_TO_APPS`** (nos dois repos), a resolução é ESTRITA: a pessoa
   tem a flag e o app não aparece no switcher nem no Hub. Sem erro.
3. ⚠️ **Sem entrar em `carbo_interface_e_interna`**, quem só tem aquele app não
   recebe notificação nenhuma **e é barrado pela RLS** em `carbo_wa_mensagens`,
   `sku_product_mappings`, `carbo_canal_estoque` e outras — a tela abre e volta
   **vazia**. Mesmo sintoma da `bling2_esteira`.
4. ⚠️ **A lista de internos também vivia COPIADA em TypeScript** nas três edge
   functions do WhatsApp (`whatsapp-responder`, `-midia`, `-midia-baixar`), com
   um comentário dizendo que duplicar ali era "inevitável (o SQL não alcança
   daqui)". Não era: elas têm cliente com service role e o Postgres responde por
   RPC. Hoje as três usam `_shared/interfacesInternas.ts`, que pergunta ao banco
   e **só nega** quando cai na rede local — rede que abre transforma falha de
   rede em porta destrancada.

⚠️ **O azulejo do ADMIN era a EXCEÇÃO do mapa, e ninguém sabia** (corrigido em
09/09/2026). Ele não estava em `INTERFACE_TO_APPS`: o Hub o mostrava por PERFIL
(`seesEverything` — department `command`/`ti_suporte`, funcao `head`/`ceo`),
enquanto o `ProtectedRoute` do app Admin exige só a flag `carbo_admin`. Duas
regras para a MESMA porta, discordando nos dois sentidos e sempre calado:

```
flag sem perfil → o azulejo nunca aparece; liberar no Admin não adianta nada
perfil sem flag → o azulejo aparece e o clique dá "Acesso restrito"
```

Medido: Leticia (`ops`/`estagiario`) e Lígia (`ops`/`gerente`), as duas com
`carbo_admin` gravado e sem entrada nenhuma.

⚠️ E eram **TRÊS** cópias da mesma pergunta, não duas — o seletor de apps do
`packages/shell` tinha o MESMO `seesEverything`, então o Admin também não
aparecia no switcher de nenhum dos sete. Hoje as três leem a flag:

```
apps/admin/src/contexts/AuthContext.tsx   hasAdminInterface   ENTRADA no app
packages/shell/src/apps.ts                temFlagAdmin        seletor de apps
carbohub-landing/src/lib/apps.ts          mostraAdmin         azulejo do Hub
```

Mudou uma, confira as outras duas. ⚠️ E `seesEverything` continua existindo nos
três arquivos para outras perguntas — ela **não** governa mais o Admin.

⚠️ E o comentário do `apps/admin/src/lib/interfaces.ts` afirmava o OPOSTO do
código: dizia que a flag "controla APENAS a exibição do card" e que a entrada
vinha do perfil. Descrevia um `ProtectedRoute` que já não existia. Quem foi
liberar acesso leu na própria tela que marcar não adiantava.

### O md entrou no Hub em 10/09/2026 — e por que só em TRÊS dos quatro

O `md.carbohub.com.br` estava no ar desde 02/09 sem azulejo em lugar
nenhum. O custo apareceu ao investigar por que o Peterson não acessava:
ele tem `portal_pdv`, passa em TODAS as portas do banco, e mesmo assim
não tinha por onde chegar — o `LoginPage` do md barra interno de
propósito ("entre pelo Hub") e o Hub não mostrava o md. Chave no bolso,
nenhuma fechadura.

Feitos: `packages/shell/src/apps.ts`, `carbohub-landing/src/lib/apps.ts`
e o rótulo da caixinha nas duas cópias do `interfaces.ts`.

⚠️ **O quarto lugar NÃO foi feito, e é decisão.** Não existe flag
`portal_micro`, e não se criou uma: o md nunca ganhou chave própria —
quem não tem linha em `produtos.profiles` entra lá por
`produtos.is_carbo_admin()`, que lê exatamente `portal_pdv`. Uma
caixinha nova no Admin abriria porta nenhuma, que é o defeito descrito
no comentário do `mostraAdmin` do Hub. **O azulejo espelha o portão**;
quando o md ganhar chave própria, os dois mudam no mesmo dia.

⚠️ E `carbo_interface_e_interna()` continua sem o md pelo mesmo motivo
que exclui `portal_pdv` e `portal_licenciado`: são portais de PARCEIRO,
não interfaces internas. Microdistribuidor não é time interno.

⚠️ **A cor do md é `#C2410C`, e NÃO o `#F97316` do app.** É o mesmo
tropeço registrado abaixo, e desta vez foi medido em duas rodadas: na
grade de três colunas do Hub o Ops e o md caem um EM CIMA do outro, e
com `#EA580C` ainda liam como o mesmo laranja. Com `#C2410C` o Ops fica
dourado e o md, terracota. Precedente de que a cor do azulejo não
precisa ser a do app: o Portal de Vendas é verde no Hub e laranja
dentro dele.

**A cor do app aparece em quatro lugares** (acento do app, chip do
`interfaces.ts` nas três cópias, `packages/shell`, azulejo do Hub) e os quatro
têm de concordar. Escolha por MEDIDA, não por gosto: laranja `#F97316` foi
descartado no `atendimento` porque o Ops já é âmbar `#F59E0B` e, lado a lado no
switcher, são a mesma cor a um metro.

⚠️ **`ProtectedRoute` tem de barrar `profile == null`, não só a flag ausente.**
O portal de lojas e o de licenciados usam a MESMA tabela `profiles`. O
`apps/atendimento` cobre; ✅ conferido em 02/12/2026: os oito `ProtectedRoute`
testam `!profile` junto com a flag.

### Modelo de acesso dos sistemas novos (NÃO usar Role Matrix)
- Sem matriz tela-a-tela. Nível decide: **gestor** (vê tudo + botões de gestão) vs **membro** (próprio escopo).
- Escopo de dado reaproveitado: `proprio | equipe | departamento | global`.
- Crescimento via **capabilities** (`apps/crm/src/lib/access.ts`), nunca telas numa matriz.
- App Admin (futuro) espelha cada sistema via `access.manifest`.

---

## Regra obrigatória (LEGADO — só vale na raiz/controle): novas telas → Role Matrix

**Sempre que criar uma nova página com controle de acesso**, três arquivos devem ser atualizados juntos — sem exceção:

### 1. `src/App.tsx`
Adicionar rota com `screenId`:
```tsx
<Route path="/minha/rota"
  element={<ProtectedRoute screenId="meu-screen-id"><MinhaPage /></ProtectedRoute>}
/>
```

### 2. `src/constants/functionAccessConfig.ts` ← NUNCA ESQUECER
Registrar no grupo adequado dentro de `SCREEN_GROUPS`:
```ts
{
  id: "meu-grupo",
  label: "Meu Grupo",
  screens: [
    { id: "meu-screen-id", label: "Nome visível no Role Matrix", path: "/minha/rota" },
  ],
},
```
**Sem este passo a tela não aparece em `/role-matrix`** e o admin não consegue liberar o acesso para nenhum usuário.

### 3. Avisar o usuário
Após o deploy, informar que a nova tela aparece no `/role-matrix` no grupo correspondente para o admin liberar os acessos.

---

## Stack
- React + TypeScript + Vite
- Supabase (Postgres + Auth + RLS + Realtime)
- TanStack Query para data fetching
- shadcn/ui + Tailwind CSS
- Recharts para gráficos
- dnd-kit para kanban drag-and-drop
- Branch de desenvolvimento: `claude/pensive-hamilton-7ijq0`

## Estrutura de acesso
- `ProtectedRoute` com `screenId` → verifica `function_screen_access` no banco
- `src/constants/functionAccessConfig.ts` → lista todas as telas disponíveis no Role Matrix
- `/role-matrix` → interface do admin para liberar telas por departamento/função
- Telas **sem** `screenId` são acessíveis a qualquer usuário autenticado (sem controle)
- **`ti_suporte/head` é superusuário**: bypass total de `useCanSeeScreen` — vê todas as telas sem configuração, inclusive futuras. Implementado em `src/hooks/useFunctionAccess.ts`.

## Warehouses
- `HUB-RN` = Hub Natal (produção, estoque de insumos)
- `HUB-SP` = CD SP LogHouse
- `HUB-SP-VENDAS` = CD SP Vendas
- `warehouse_stock` é a fonte de verdade de estoque por hub (nunca usar `mrp_products.current_stock_qty` como fallback de exibição)

## Migrações
- Sempre criar arquivo em `supabase/migrations/` com timestamp sequencial
- Passar o SQL para o usuário rodar no Supabase SQL Editor quando necessário

### Migrações vão ao banco pelo MERGE — integração GitHub ↔ Supabase (16/11/2026)
Arquivo novo em `supabase/migrations/` mergeado na `main` é aplicado em produção pelo
Supabase (Integrations → GitHub: repositório `carbohub-gestao`, diretório `.`, **Deploy to
production** em `main`). **Automatic branching fica DESLIGADO**: o custo não entra no teto
de gastos e o banco de teste de cada PR rodaria as 715 migrações do zero e falharia.
1. ⚠️ **Versão = 14 dígitos ÚNICOS**: `AAAAMMDDHHMMSS_descricao.sql`. O Supabase identifica
   a migração pelo prefixo; prefixo curto (`20260405_`) ou repetido quebra o deploy. 33
   arquivos antigos foram renomeados por isso (já aplicados à mão — nada mudou no banco).
2. **Cada arquivo roda como UMA transação**: falhou, nada muda e o erro aparece no PR.
3. ⚠️ **Roda SEM ninguém ler resultado.** Bloco de medição/ensaio que precisa de LEITURA
   antes de seguir NÃO entra em `migrations/` — vai em `supabase/consultas/` e o usuário
   cola no SQL Editor. Migração que muda dado tem de ABORTAR sozinha quando a conferência
   diverge (o padrão da `20261157`: compara, e só troca se fechar). `RAISE NOTICE` não é
   leitura: ninguém vê.
3b. ⚠️ **Mais de uma sessão cria migração ao mesmo tempo** (29/12/2026): duas sessões
   escolheram `20261329` com minutos de diferença; a segunda a mergear levou
   `duplicate key … schema_migrations_pkey`, a migração NÃO entrou, e dois arquivos com a
   mesma versão travam os deploys seguintes. Antes de mergear migração:
   `git fetch origin main && ls supabase/migrations | tail` de novo (não só ao criar o
   arquivo), e o número é o maior de `origin/main` + 1.
4. ⚠️ **PROIBIDO aplicar pelo painel, pelo assistente de IA do painel ou por MCP.** Cada
   um cria uma versão no histórico SEM arquivo, e o Supabase recusa o próximo deploy
   (a limpeza de 16/11 achou 85 dessas, de 04/05 a 04/11, sem arquivo em nenhum dos 4
   repos). Aconteceu mesmo assim: a linha entra no repo com o MESMO prefixo, ou sai do
   histórico (`supabase_migrations.schema_migrations`) com backup.
   ⚠️ **Aconteceu de novo em 23/12/2026**: a migração do Mapa ao vivo foi
   commitada como `20261308` e aplicada à mão; o histórico guardou
   `20261223122419` e o check "Supabase Preview" passou a falhar em TODO
   commit com "Remote migration versions not found in local migrations
   directory" — nenhuma migração entrava. O arquivo foi renomeado para a
   versão do banco. ⚠️ A versão aplicada à mão é DATA E HORA (`202612DD…`) e
   ordena ABAIXO das nossas (`2026129x`, `2026130x`): não aparece no topo do
   histórico. A consulta que acha:
   `select version, name from supabase_migrations.schema_migrations where
   version >= '20261100000000' and version !~ '0{5}[0-9]$' order by version;`
   ⚠️ Migração não leva bloco de conferência que CHAMA função guardada (sem
   usuário ela recusa e a migração aborta): conferência vai em `consultas/`.
5. **Só o gestao.** A integração liga UM repositório por projeto: as migrações do controle,
   licenciados e produtos (mesmo projeto Supabase) continuam manuais.
6. Histórico: baseline de 714 versões (`supabase/consultas/baseline_historico_migracoes.sql`)
   e as 91 sem arquivo foram copiadas para `public.carbo_backup_historico_migracoes`
   (`limpar_historico_migracoes.sql`). A primeira migração aplicada pela integração é a
   `20261160` (recompra em tabela).
7. Edge functions continuam pelo `deploy-functions.yml` (push em `main`), não por aqui.
7b. ⚠️ **Troca no TEXTO VIVO não pode ABORTAR** (30/11/2026): a `20261208000000`
   exigia um join que existia no repositório e não em produção, abortou na
   integração (check "Supabase Preview" com `failure` no commit da `main`) e
   travou as migrações seguintes — o plano de segurança e o state do OAuth
   ficaram fora sem ninguém ver. Hoje a troca que não bate AVISA em
   `carbo_migracao_log` e segue; a conferência (`supabase/consultas/
   regras_faturamento_conferencia.sql`) é que lê. Depois de mergear migração,
   olhe o check do Supabase no commit (`gh api repos/<repo>/commits/<sha>/check-runs`).
7c. ⚠️ **"failed to bundle function" no check do Supabase** (30/11/2026, PR #960,
   que não tocava edge function nenhuma): a integração também empacota as
   funções, e a falha dela NÃO diz se a migração entrou. Confira no banco
   (`schema_migrations` / `carbo_migracao_log`) antes de concluir; um commit
   novo na `main` faz a integração rodar de novo (pelo proxy não dá para
   pedir a reexecução do check).
8. ⚠️ **SQL Editor NÃO deixa rastro no histórico de migrações** — só o que passa pelo fluxo de
   migração entra lá. Quem cola SQL no painel desfaz, calado, o que o deploy espera. Por isso
   o banco anota TODA mudança de ESTRUTURA (`20261161`: gatilhos de evento
   `carbo_ddl_fim`/`carbo_ddl_queda` → `carbo_ddl_log`, com programa, hora e o TEXTO do
   comando) e `carbo_ddl_vigiar()` (cron 10 min) avisa o TI do que não é o deploy. ⚠️ O deploy
   chega com `application_name` VAZIO e o SQL Editor como `supabase/dashboard-query-editor`
   (medido em 16/11): por isso DDL sem nome só é do deploy se uma VERSÃO NOVA apareceu no
   histórico desde a última rodada (`20261163`); DDL com nome avisa sempre, salvo em
   `carbo_ddl_origens_ok`. Cadastrar o vazio como origem esperada silenciaria qualquer
   conexão sem nome. ⚠️ Responde O QUÊ e QUANDO, nunca QUEM:
   todos entram pela mesma conta do painel. ⚠️ Só vê DDL: `update`/`delete` de dados e
   `cron.schedule` escapam. ⚠️ O gatilho de evento NUNCA pode derrubar um DDL (corpo inteiro
   em `exception when others then null`). Cuidado ao mexer: erro ali trava toda mudança.

### ⚠️ ENTREGAR SQL É MANDAR OS BLOCOS, NÃO AVISAR QUE ELES EXISTEM
O Claude **não tem acesso ao banco** — não há connection string, `.env` nem
service role neste ambiente. Quem roda é sempre o usuário, colando no SQL
Editor. Isso não é detalhe de logística: é o passo em que o trabalho ou vira
realidade ou não vira.

**Regra:** criou migração, **mande os blocos prontos para colar, na ordem, na
mesma mensagem.** Não escreva "a migração está no arquivo X, rode quando
quiser", não pergunte "quer que eu mande?", não mande um bloco e espere pedirem
o próximo. Já custou tempo mais de uma vez, e o usuário teve de cobrar duas
vezes com estas palavras: *"vc n mandou as coisas para rodar, n entendi"* e
*"manda o resto ai de uma vez, pare de me fazer pedir"*.

Cada bloco vai com: **o que ele faz**, **o que esperar de volta**, e **o que
significa se vier diferente**. Bloco destrutivo diz o que é preciso EDITAR antes.

⚠️ **Valor de exemplo em bloco destrutivo tem de RECUSAR rodar** (ver a
`20260969`): `0` é um saldo válido, então o exemplo `('CZ100', 0)` zerou 275
unidades sem reclamar. Use `null` + `plpgsql` que aborta dizendo o que falta.

⚠️ **Ler antes de escrever, sempre.** Todo bloco que altera dado vem depois de
um bloco que MEDE o estado — e o resultado da medição pode mudar o plano. Já
mudou três vezes numa tarde: o ensaio vazio apagou metade da `20260969`, e o
`0.d` (50 pedidos pendentes) inverteu a decisão sobre o marco zero.

### ⚠️ TDZ no `Vender.tsx`: `useMemo` roda no render
Derrubou o `/vender` em produção nos seis apps (`Cannot access '$i' before
initialization`). O callback de `useMemo`/`useCallback` executa **durante o
render**, então qualquer `const` que ele chame precisa estar declarado ACIMA.

O `tsc` **não pega**: ele não sabe quando o callback roda. O `npm run build`
também não — esbuild não checa nada disso. Passou por typecheck e por seis
builds antes de quebrar na tela.

Ao mexer no `Vender.tsx`, rode a checagem: para cada `useMemo`/`useCallback`,
confira se algum identificador usado no corpo é um `const` declarado depois.
`ehBonificacao` fica logo após `useProdutos()` por esse motivo, e
`faltaNaCaixa` fica depois de `validItems`.

⚠️ **E a lista de dependências do `useMemo` tem de incluir o que a função
chamada LÊ** (29/10/2026). O memo do total dependia só de `rows`, mas
`ehBonificacao` lê `produtos`: ao reabrir uma venda, o total era calculado
antes de o catálogo chegar (brinde contado cheio) e nunca refeito. Salvar
gravava desconto 0 e total com o brinde, enquanto as LINHAS (montadas na hora
do submit) saíam certas — `V2026100075`, +R$ 192,00, corrigido à mão. A
consulta que acusa o defeito: `total` ≠ soma de `items[].total`.

### ⚠️ Nota de BONIFICAÇÃO não é faturamento — e a marca `-BON` não alcança tudo
Medido em 21/09/2026: **4 pedidos, R$ 5.523,00** somando dentro do faturamento
desde 06/11/2025. Sobre os R$ 899.540,38 que contavam, é **0,61%** — pequeno o
bastante para nunca chamar atenção, que é por que durou dez meses.
✅ Aplicada em 21/09: de 1.174 pedidos / R$ 899.540,38 para **1.170 /
R$ 894.017,38**.

⚠️ **E o número de conferência que eu escrevi estava errado** — dizia esperar
1.166 / R$ 888.494,38, porque subtraí os 4 de 1.170 sem notar que aquele 1.170
era o grupo `e_bonificacao = false` da medição inicial, que já os excluía. A
conferência voltou certa e eu quase a li como "não mudou nada". **Número de
referência copiado de um agrupamento tem de vir com o que aquele grupo
continha**, senão a conferência passa a testar a minha aritmética em vez do
sistema.

A `20260903` montou a arquitetura certa (pedido e NF próprios, nota em
`bling_nf_bonificacao_id`, gatilho `trg_bloqueia_remessa_bonificacao`). ⚠️ Mas a
marca daquela guarda é o **sufixo `-BON`**, e ela só alcança o que o NOSSO
sistema criou: não pega o que é anterior a 03/09/2026, nem pedido faturado
direto no painel do Bling — o `V2026090052` entrou em **11/09**, oito dias
DEPOIS do gatilho. Nos quatro, a nota de bonificação foi parar em `bling_nf_id`,
a coluna da nota PRINCIPAL, e por isso o valor contava.

**A régua passou a perguntar à NATUREZA** (`20260981`), via
`carbo_natureza_e_bonificacao(text)` + `carbo_config_fiscal`:

1. ⚠️ **O CFOP foi cogitado primeiro e o dado o descartou**: `naturezaOperacao`
   vem em **828/828** e **369/369** das notas; `itens` (onde mora o CFOP), em
   **219/828** e **11/369**. Sinal que falta em 3 de cada 4 notas não é sinal.
2. ⚠️ **A natureza SEPARA sem zona cinzenta**: dos 1.170 pedidos que contavam,
   **zero** usavam a natureza de bonificação. Foi essa medição que autorizou
   aplicar a regra a todos, e não só aos quatro conhecidos.
3. **Na VIEW, não marcando `excluir_metricas`.** A coluna existe (`20260630`) e
   as sete cópias de `useCarbozeVendas.ts` já a respeitam — marcar resolveria
   hoje. Não amanhã: a nota chega DEPOIS do pedido, então o gatilho moraria em
   `bling_nfe`, mais uma peça móvel que falha calada. Em `conta_metrica` a regra
   é calculada na LEITURA: vale para o passado e o futuro, sem nada rodar.
4. ⚠️ **A função é `SECURITY DEFINER` e isso não é folga.** `carbo_config_fiscal`
   tem RLS e a view é `security_invoker` — em invoker, um perfil sem leitura da
   config receberia "nenhuma natureza configurada" e veria o faturamento
   **inflado**, enquanto o gestor veria o certo. Dois valores para o mesmo
   número, conforme quem olha, é pior que o furo original.
5. ⚠️ **Casa por PADRÃO de chave** (`%natureza_bonificacao%`), nunca por lista de
   nomes: já são três chaves nessa família (`bling_`, `bling1_`, `bling2_`) e a
   quarta conta entraria com nome novo. Lista escrita no código é mais uma cópia
   de cadastro, e divergir dela não dá erro — dá bonificação contando receita.
6. ⚠️ **Aqui NÃO existe "ausência FECHA".** Sem natureza cadastrada a função
   devolve `false` e tudo continua contando; fechar significaria tratar toda
   nota como bonificação e **zerar o faturamento**. Quem protege é a conferência
   `(a)` da migração, que conta quantas naturezas estão configuradas — uma
   migração que não fez nada, sem erro, é o modo de falhar mais caro deste repo.
7. **A POSIÇÃO no `motivo_fora`**: depois de `orcamento`/`cancelado` (estado do
   PEDIDO) e antes de `nf_invalida`/`aguardando_nf` (estado da NOTA). Nota de
   bonificação válida não tem nada de inválida, e "aguardando emissão" mandaria
   alguém emitir a segunda.
8. ⚠️ **O número do PASSADO muda** — nov/25 −510, jan −1.950, mar −975, set
   −2.088. É o objetivo, mas quem fechou aqueles meses vê outro número. Nada é
   apagado: `total` fica, o pedido fica na lista, reverter é republicar a view.
9. ⚠️ **`motivo_fora` novo precisa de rótulo em DUAS telas** (`ComercialDados.tsx`
   do `admin` e do `ti`). O render tem fallback (`MOTIVO_FORA[x] ?? x`), então
   não quebra nem some — aparece cru, em linguagem de banco.

⚠️ Republicar `carbo_vendas_metrica` exige **DROP + recreate** (o `o.*` expandido
na criação) e derruba junto as dependentes. `CASCADE` as apagaria em silêncio e a
busca global do Sales sumiria sem motivo aparente. E **repita o
`with (security_invoker = true)`** — `CREATE VIEW` sem `WITH` apaga as reloptions.

⚠️ **São TRÊS dependentes, e a lista da `20260911` diz duas.** A
`carbo_vendas_nf_cancelada` nasceu na `20260912`, depois dela, e derrubou a
primeira tentativa da `20260981` com `2BP01`. Erro barato — a transação abortou
inteira — mas ele só aconteceu porque a lista foi lida do REPOSITÓRIO.
**Pergunte ao banco** (`pg_depend` + `pg_rewrite`, e `prorettype` para as funções
`returns setof`); o BLOCO 0 da `20260981` é essa consulta, pronta.
⚠️ E um `join` dentro de uma view **É** dependência: procurar só por
`create/replace view <alvo>` nas migrações posteriores deixa passar quem apenas
a lê — foi exatamente assim que essa escapou.

⚠️ **`motivo_fora` é RÓTULO de tela, não chave de filtro em SQL.** Ele é um CASE
com PRECEDÊNCIA: a `carbo_vendas_nf_cancelada` filtrava
`motivo_fora = 'nf_invalida'`, e inserir `'bonificacao'` acima disso tiraria
dela, calado, todo pedido de bonificação com nota cancelada — mudando o que
aquela lista significa por causa de um caso vizinho. A view expõe `nf_invalida`
como **coluna booleana própria**, calculada fora do CASE e imune à ordem; é por
ela que se filtra. Caso novo no CASE ⇒ confira quem filtra por string.

### ⚠️ O pedido de BRINDE que criamos no Bling voltava como VENDA (29/10/2026)
A emissão cria DOIS pedidos na matriz (venda + remessa de bonificação) e grava o
id do segundo em `bling_pedido_bonificacao_id`. A ponte do `bling-sync`
(`bridgeOrdersToCarbohub`) importava esse segundo como `BLING-<n>` próprio,
"entregue", e ele contava no faturamento sem nota — medido: **20 pedidos,
R$ 2.132,80, de ago/26 a out/26** (sete deles a R$ 0,00, só inflando a
contagem). As notas sempre estiveram certas no V….
1. A ponte agora PULA o `bling_id` que for `bling_pedido_bonificacao_id` de
   algum pedido (leitura separada; falhou, a ponte segue como era).
2. Os 20 ganharam `excluir_metricas = true` (`20261138`): saem do
   faturamento/comissão e FICAM na lista. ⚠️ `conta_metrica` NÃO olha
   `excluir_metricas` — quem soma filtra `conta_metrica and not excluir_metricas`.
3. A filial (`bling2_pedido_bonificacao_id`) foi medida junto: zero casos.

### ⚠️ O Bling NÃO devolve a observação que mandamos — e isso quebrou as DUAS notas
Medido em 22/09/2026, investigando por que a logística não conseguia imprimir a
nota de remessa no Rastreio.

Venda com brinde gera **duas notas**: a de venda, com valor cheio, e a remessa
em bonificação, que acompanha a caixa separada. A `20260903` desenhou o fluxo
certo — pedido `-BON` próprio no Bling, e o `bling-sync` lendo esse sufixo na
observação da NF para decidir em qual coluna gravar.

**O Bling não herda a observação.** Ele a substitui pelo texto fiscal padrão da
natureza, e o número do pedido reaparece no fim, em formatos variados:

```
REMESSA DE MERCADORIA EM BONIFICACAO,CONCEDIDA…COBRANCA.V2026090052 -
…COBRANCA. V2026090044 Vendedor: Weider Moura
…COBRANCA. <br />V2026080089-Vendedor: Weider Moura
```

Medição: **14 pedidos com remessa criada, `-BON` em ZERO notas.**

⚠️ **Um defeito, dois erros OPOSTOS, e qual aparecia era sorte.**
`bling_nf_bonificacao_id` ficou nulo em 100% dos casos (a logística nunca teve a
segunda nota) — e, quando as duas notas casavam com o mesmo pedido, **qual
ficava em `bling_nf_id` dependia da ordem em que o sync as encontrava**. Sete
pedidos deram sorte; no `V2026090052` a nota de bonificação (R$ 208,80) tomou o
lugar da de venda (R$ 2.088,00) e o pedido **caiu do faturamento** — porque a
régua da natureza, corretamente, exclui bonificação. O comentário do próprio
código previa esse modo de falha e ninguém tinha medido se ele acontecia.

Hoje quem decide é a **NATUREZA** (`bling-sync` + `20260996`): ela vem em 100%
das notas, é cadastro do Bling e **já governava o faturamento**. Um sinal para as
duas decisões, em vez de dois que podem discordar. O sufixo fica como rede.

1. ⚠️ **Sinal que depende de o terceiro devolver texto NOSSO é frágil por
   construção.** Não havia como o `-BON` sobreviver: ele competia com o campo que
   o próprio Bling preenche a partir do cadastro fiscal.
2. ✅ **A `20260996` corrigiu o passado e o faturamento SUBIU**: 1.196 →
   **1.197 pedidos**, R$ 897.977,02 → **R$ 900.065,02** (+R$ 2.088,00, o
   `V2026090052`). Migração de bonificação que aumenta faturamento parece
   contraditória — e é o sinal de que o defeito tinha dois lados.
3. ⚠️ **Ela só age onde há UMA nota de cada tipo.** Pedido com duas notas de
   venda é ambiguidade, e escolher uma enterraria a dúvida — a mesma regra da
   carga de PDV que não insere quando o nome bate com duas linhas.
4. ⚠️ **"ESPERADO: ZERO" na conferência estava errado** e voltaram três
   (`BLING-21`, `BLING-61`, `BLING-72`): pedidos **só de bonificação**, com uma
   nota e nenhuma de venda. Não há o que devolver, e eles seguem fora do
   faturamento corretamente. Número esperado escrito sem enumerar os casos vira
   falso alarme.
5. **A tela era a terceira vítima, não a causa.** `usePosVenda` monta a lista de
   colunas à mão e não trazia as três de bonificação — coluna ausente ali não dá
   erro, dá campo vazio. Hoje o Rastreio mostra as duas notas com DANFE e XML, e
   **diz em âmbar** quando o pedido tem item bonificado e a nota de remessa não
   está vinculada: despachar assim manda a caixa sem documento.
   ⚠️ O código de barras da etiqueta continua sendo o da nota de **venda** — a
   etiqueta identifica a carga faturada, a bonificação viaja junto.
6. **As NOTAS INTERNAS da venda aparecem no Rastreio do Ops** (29/11/2026,
   pedido do dono do processo: "para o pessoal da produção ver"). No card, o
   texto das "Notas internas" do `/vender` (quadro azul, até 3 linhas); a linha
   `[Estratégico] …` (dado comercial que a MESMA coluna `internal_notes` leva)
   fica só no detalhe, que mostra tudo em âmbar ("não mostrar ao cliente").
   ⚠️ `internal_notes` entrou na lista ESCRITA À MÃO do `usePosVenda` —
   coluna fora dela chega vazia, calada.
   O Rastreio do **Sales** (`apps/crm/src/pages/PosVenda.tsx`) mostra o mesmo
   (29/11/2026): quadro azul no card, texto inteiro no detalhe. O `SELECT_COLS`
   do `usePosVenda` do crm é OUTRA lista escrita à mão — mudou uma, confira a outra.

### REMESSA de entrega futura — e o CATÁLOGO, que é a parte que importa
Achado em 01/10/2026 olhando um card parado da Brisanet, e o pedido do dono do
processo foi literal: *"consegue verificar para casos assim no futuro? dai não
fazemos algo apenas pontual, pq isso passa despercebido"*.

A nota **MÃE** fatura o contrato inteiro e as **FILHAS** só movimentam a
mercadoria, mês a mês, descontando dela. As duas contavam:

```
15110465964   MÃE      000232 R$ 55.380 · 000234 R$ 21.840      = R$ 77.220
15110465968   REMESSA  6 notas já emitidas                      = R$ 11.050  ← em dobro
                       14 parcelas até abr/27                   = R$ 25.480  ← viriam
```

✅ Aplicado: **1.303 → 1.297 pedidos**, R$ 941.094,52 → **R$ 930.044,52**.

O sinal que denunciou está no RODAPÉ e é identidade, não semelhança:
`NOTA FISCAL REFERENCIADA: ... 55 001 000000232`. **Nenhuma venda comum
referencia outra nota.**

1. ⚠️ **NÃO reusar `carbo_natureza_e_bonificacao`.** Mecanicamente bastava
   cadastrar o id sob uma chave `%natureza_bonificacao%` — sem mexer em view
   nenhuma. E seria errado: o `motivo_fora` passaria a dizer **"bonificacao"**
   para uma remessa de entrega futura, e esta tela é lida por quem fecha o mês.
   São conceitos IRMÃOS: `carbo_natureza_sem_faturamento()` é gêmea em forma e
   diferente em significado. Os dois tiram do faturamento, por razões
   diferentes, e a tela precisa dizer QUAL.
2. ⚠️ **`carbo_naturezas_fiscais` é a lista de trabalho, e é o entregável de
   verdade.** A bonificação levou DEZ meses para aparecer (0,61% do
   faturamento); a entrega futura, cinco (1,2%). **As duas foram achadas por
   acaso, olhando outra coisa.** O que faltava não era régua — era um lugar onde
   natureza NOVA aparece sozinha, com o dinheiro ao lado. Molde do
   `carbo_nfse_eventos_tipos`: desconhecido não faz nada e APARECE.
   `suspeita_de_remessa` marca natureza não classificada cujas notas referenciam
   outra nota. A consulta que vale rodar de tempos em tempos:

```sql
select * from public.carbo_naturezas_fiscais
where suspeita_de_remessa order by valor desc;
```

3. ⚠️ **Lista BRANCA, e aqui "ausência FECHA" NÃO vale.** Sem natureza
   cadastrada a função devolve `false` e tudo continua contando. Fechar
   significaria tratar toda natureza não classificada como remessa e **zerar o
   faturamento**. Quem protege contra o esquecimento é o catálogo, não a régua —
   é o oposto do `CRON_SECRET`, e de propósito.
4. ⚠️ **A view NÃO LIA a natureza da FILIAL**, e isso só apareceu em
   `pg_get_viewdef`: ela fazia `coalesce(n.raw_data->..., n2.raw_data->...)`, e o
   detalhe da conta 2 **nunca** traz `naturezaOperacao` (medido: 884 notas,
   zero). A natureza da filial mora em `n2.natureza_operacao`, do `<natOp>` do
   XML. Ou seja, a regra da `20260981` valia só para a matriz sem ninguém saber.
   ⚠️ **E a correção não consertou o passado — fechou uma porta.** As 2 notas de
   bonificação da filial estão em `bling2_nf_bonificacao_id`, a coluna certa, e
   o faturamento caiu exatamente os R$ 11.050 da remessa, nem um centavo da
   bonificação. O furo era FUTURO: vínculo manual em `bling2_nf_id` — que às
   vezes é legítimo — teria levado R$ 1.908,80 para dentro da receita, calado.
5. ⚠️ **A natureza é resolvida num `left join lateral` ÚNICO.** Ela aparecia
   QUATRO vezes no corpo da view (em `e_bonificacao`, em `conta_metrica` e duas
   no CASE). Quatro cópias de uma regra fiscal são quatro lugares para divergir,
   e divergir aqui não dá erro: dá dinheiro contado diferente conforme a coluna.
   A ORDEM do coalesce importa — `n2.natureza_operacao` vem ANTES do
   `n2.raw_data`, que fica como rede para o dia em que o Bling mandá-la.
6. ⚠️ **A POSIÇÃO no `motivo_fora`:** depois de `bonificacao` e antes de
   `nf_invalida`/`aguardando_nf`. Remessa não tem nada de inválida, e
   "aguardando emissão" mandaria alguém emitir uma segunda.
7. **Cadastro, nunca CHECK**: natureza nova entra com um INSERT em
   `carbo_config_fiscal` sob chave `%natureza_sem_faturamento%`, sem deploy.
   ⚠️ Chave fora do padrão entra na tabela sem erro e **não é lida por ninguém**
   — cadastro que parece feito e não vale nada.

### ⚠️ Nota NOSSA e nota de TERCEIRO: o catálogo acusou, e eu quase errei o rótulo
Dia seguinte ao catálogo nascer, e ele já valeu: apontou as duas naturezas acima.
Eu classifiquei **as duas** como `sem_faturamento`. O CNPJ dentro da chave
referenciada desmentiu metade.

```
nossos CNPJs     36060692000100 (matriz) · 36060692000291 (filial)

000003 · 000005  →  36060692000100  NOSSA     15110656619  remessa   ✅ fica
000120           →  03793451000111  TERCEIRO  15109234302  devolução ❌ saiu
```

```
referencia nota NOSSA      a mãe é nossa e já faturou   remessa, entrega futura
referencia nota de TERCEIRO a nota é do fornecedor       devolução, retorno, conserto
```

1. ⚠️ **As duas saem do faturamento, e é por isso que confundi-las é caro.** O
   número ficaria certo e o `motivo_fora` diria `remessa_entrega_futura` para
   uma DEVOLUÇÃO — o mesmo rótulo mentindo que me fez recusar reusar
   `carbo_natureza_e_bonificacao` dois dias antes. **Rótulo errado com total
   certo não dá erro nenhum e é lido como fato meses depois.**
2. ⚠️ **O `delete` que eu ofereci primeiro apagava AS DUAS.** Ele teria levado a
   classificação certa junto com a errada, e o dono do processo não rodou porque
   não sabia o que era — acerto dele, não meu. Desfazer é cirúrgico: só a chave
   errada.
3. **Voltar para a lista de trabalho NÃO é regressão.** "Não classificado" é um
   estado honesto, e carregar o que ninguém decidiu é a função do catálogo.
4. ⚠️ **O que salvou foi ter medido o IMPACTO antes:** zero pedidos que contavam
   estavam nessas notas, então o faturamento ficou nos mesmos 1.297 /
   R$ 930.044,52 nas duas direções. Foi por caber tempo que deu para fazer a
   coisa certa em vez da conveniente. Sem a medição eu teria descoberto o erro
   pelo número mudando, e aí consertar é mexer em mês fechado.
5. ⚠️ **E o truque virou COLUNA, que é o ponto.** A pergunta que resolveu isto
   em uma consulta não podia ficar na cabeça de quem a fez:

```
carbo_nossos_cnpjs()                   derivado das posições 7..20 da chave
carbo_nf_referencia_nota_nossa(text)   true · false · NULL
suspeita_de_remessa                    APERTADO: exige nota nossa
suspeita_de_devolucao                  a segunda lista, outra decisão
```

6. ⚠️ **A lista de CNPJ é DERIVADA, nunca escrita no código.** Conta nova, CNPJ
   novo ou filial nova entram sozinhos ao emitir a primeira nota. Lista à mão
   seria mais uma cópia de cadastro, e divergir dela não daria erro — daria nota
   **nossa** classificada como de terceiro, calada.
7. ⚠️ **`null` NÃO é "terceiro".** Sem rodapé não há o que ler, e colapsar
   ausência em resposta é o `Math.round` inventando `×1`.
8. ⚠️ **Compara por CONTEÚDO, não por posição.** O rodapé é texto livre e o
   número da nota vem junto da chave (`NF 024.630: 2425 1203 ...`), então tirar
   os não-dígitos dá **50** dígitos e não 44 — corte por posição erraria. O
   risco aceito é um CNPJ de 14 dígitos coincidir dentro da tira, e o erro
   possível é no sentido de "achar que é nossa", que **mantém** a nota numa lista
   que alguém olha em vez de escondê-la.
9. ⚠️ **Coluna nova em `create or replace view` vai NO FIM** — no meio dá `42P16
   cannot change name of view column`. E `security_invoker = true` repetido.

⚠️ **PENDENTE, e é decisão fiscal do dono do processo:** `15109234302`
(1 nota, R$ 315,00, 15/12/2025) está em `suspeita_de_devolucao`. Se for
devolução, ela precisa de rótulo PRÓPRIO no `motivo_fora` — não do de remessa.
Não vale inventar um terceiro `when` antes de saber: R$ 315 em dez meses não
justifica adivinhar, e adivinhar é o que esta seção existe para não repetir.

### ⚠️ A remessa chegou e a nota de VENDA não — o aviso OPOSTO do que existia
Medido em 01/10/2026 no `V2026090001`: **R$ 2.600** (CarboPRO 100ml × 200, linha
**paga**), `fulfillment_stage = 'em_transporte'`, com a remessa de bonificação
`000940` vinculada e `bling2_nf_id` **nulo**. A carga saiu com nota de brinde e
sem nota de venda, e alguém moveu o card à mão passando por cima disso.

O aviso que já existia cobre *"tem item bonificado e falta a REMESSA"*. Mesma
dupla de notas, **faltas opostas** — um aviso só nunca ia pegar os dois.

1. ⚠️ **`temLinhaDeVenda` é a condição que importa, não "tem nota?".** Existem
   pedidos que NUNCA vão ter nota de venda: `BLING-21`, `BLING-61` e `BLING-72`
   são 100% bonificação, têm uma nota só e estão CERTOS assim (a `20260996` os
   deixou fora do faturamento de propósito). Sem essa condição o aviso piscaria
   nos três para sempre, e aviso que sempre pisca é aviso que ninguém lê — a
   doença do sininho com 70 itens.
2. ⚠️ **Mora no CARD, não na modal de etiqueta.** Aquela é de UMA etapa, e este
   pedido já tinha passado dela. Aviso que só aparece na etapa em que o erro
   ainda não aconteceu chega tarde.
3. **VERMELHO, não âmbar.** O aviso de cima é procedimento ("embale separado");
   este é documento fiscal faltando numa carga que pode já estar na rua. Mesma
   cor para as duas coisas faria a segunda ler como rotina.

### Nota sem pedido, pedido sem nota — e a lista que nasce MORTA
Pedido do dono do processo em 01/10/2026: *"verifica as nfs do bling 1 e 2, e os
pedidos que estão parados… verifica se tem nf fora que não está vinculada e
travando isso"*.

```
carbo_nf_sem_pedido    nota solta, com o veredito do porquê
carbo_pedido_sem_nota  a outra ponta, com o que poderia ser dela
carbo_nf_filial_vincular(text, bigint, text)   o vínculo manual
```

⚠️ **"Nota não ligada a `carboze_orders`" NÃO é "nota órfã".** A maioria
esmagadora das notas das duas contas é venda ON-LINE, que vive em
`bling_orders`/`bling2_orders` e nunca teve pedido nosso. Medido: **1.062 de
1.118** são `sem_codigo_no_rodape`. O que separa é o RODAPÉ — nota emitida pelo
NOSSO sistema carrega `V2026090081`.

⚠️ **E eu apliquei esse cuidado a UMA ponta só.** A fila de pedidos nasceu com
**1.108 linhas**, quase todas `BLING-*`/`BLING2-*` — pedido IMPORTADO, cuja nota
mora em `bling_orders.nf_bling_id`. O padrão denunciou sozinho: `BLING2-2 →
000027`, `BLING2-3 → 000028`, numeração sequencial e valor idêntico ao centavo.
A régua certa é a MESMA dos dois lados (`order_number ~ '^(V[0-9]{10}|…)$'`):
**a nota cita o pedido pelo NÚMERO dele**, então pedido com outro formato é
pedido que nota nenhuma consegue citar. Resultado: 1.108 → **54**.

1. ⚠️ **Nota EM VOO não é nota CANCELADA.** `Pendente` lida como cancelada fez a
   view dizer *"falta EMITIR"* para o `V2026090074`, cuja nota de R$ 6.900 estava
   sendo autorizada no mesmo minuto — e mandar emitir para quem acabou de emitir
   é como nasce a segunda nota do mesmo pedido. A régua JÁ EXISTIA na `20260813`
   (`carbo_nf_valida` **e** `carbo_nf_invalida`) e eu usei só a primeira; o que
   sobra entre as duas listas brancas é o balde `em_voo`, onde situação NOVA do
   Bling aparece em vez de ser classificada em silêncio.
2. ⚠️ **Unicidade dos DOIS lados.** A trava perguntava *"há uma nota solta para
   este documento?"* e nunca *"quantos pedidos disputam esta nota?"*. Medido: a
   NF 000107 (R$ 4.480) era oferecida a CINCO pedidos da M Construções e a
   000209 (R$ 28.000) a SEIS da Luck/NLAT — **onze pedidos, duas notas**. É o
   `count(distinct bling_id) = 1` do Melhor Envio aplicado pela metade. Disputa
   vira `AMBIGUO` e NÃO elege nenhuma: escolher enterraria a dúvida.
3. ⚠️ **VALOR não entra na régua** — casar por valor + data já ligou `Leandro
   Teodolino` a `Mauro Nishimoto` aqui. O valor aparece na saída para a pessoa
   CONFERIR, que é outra coisa.
4. ⚠️ **`carbo_nf_filial_vincular` tem TRÊS argumentos em produção** (`p_como`
   com default), e a migração no repo declara dois. E ela **recusa do SQL
   Editor**: ele roda como `postgres` sem JWT, `auth.uid()` é nulo e a guarda
   devolve `Sem permissão` — igual à `carbo_nfse_visao` voltar vazia por lá.
   Isso está CERTO; o caminho é a tela, ou um `update` que repita as travas
   (`bling2_nf_id is null`, situação lida AGORA, `bling_conta = 2` junto).

⚠️ **E o selo mentia ao lado do chip.** O `🧾 Liberado no Faturamento —
aguardando NF` lia só `fulfillment_stage`, então aparecia na mesma pilha do chip
`NF 000303`. **Destravar os cards não conserta isso** — o selo voltaria a mentir
no próximo pedido preso. Quando dois elementos da mesma pilha discordam, o
errado é o que não olhou o FATO.

⚠️ E a `20261027` destravou só a FILIAL porque a queixa daquele momento era
sobre a conta 2; os da MATRIZ ficaram presos — não por regra, por **recorte da
pergunta**.

### Entrega futura: o SALDO, e a mãe é DERIVADA
Confirmado pelo dono do processo: *"são duas notas mães"*. Dois contratos, cada
um com o próprio cronograma — a view agrupa por mãe e **nunca soma as duas**.

```
000232  BRISANET  R$ 55.380  6 remessas  R$ 27.690  saldo 27.690  50,00%
000234  BRISANET  R$ 21.840  6 remessas  R$ 10.920  saldo 10.920  50,00%
000247  CARBO     R$  1.930  1 remessa   R$  1.930  saldo      0  100%
000251  CARBO     R$  2.384  1 remessa   R$  2.384  saldo      0  100%
```

Os dois contratos na **metade exata** e a soma fechando com a contagem
independente das remessas: identidade, não semelhança. E as duas últimas são as
operações internas da natureza `15110656619` classificada no mesmo dia — a view
nasceu provando a decisão de três horas antes.

1. ⚠️ **A MÃE não é cadastro.** O caminho óbvio seria cadastrar a natureza dela
   ao lado da de remessa; seria pior. A mãe **se anuncia** — é a nota cuja chave
   as remessas referenciam. Derivar faz contrato NOVO aparecer sozinho, no dia
   da primeira remessa. Mesma decisão de `carbo_nossos_cnpjs()`. Só a natureza
   de REMESSA é cadastro, porque é ela que tira do faturamento.
2. ⚠️ **A chave casa por CONTEÚDO, nunca por posição.** Os rodapés reais trazem
   a chave em TRÊS formatos, e um deles põe o número da nota **com pontos** antes
   dela (`NF 024.630: 2425 1203 …`) — ancorar em `REFERENCIADA:` falha nesse caso
   **em silêncio**, devolvendo null como se não houvesse referência.
3. ⚠️ **A remessa não pode ser mãe de si mesma**: o rodapé contém a própria
   chave em alguns formatos, e sem o `is distinct from` o saldo se cancelaria.
4. **A aritmética que fecha é a conferência**: toda remessa válida em
   exatamente UMA mãe (14 = 14). Órfã e contada-duas-vezes passam caladas.
5. ⚠️ **O que isto NÃO responde:** qual pedido é qual parcela. As 14 vendas de
   R$ 1.820 são indistinguíveis por valor — o saldo diz quanto falta do
   CONTRATO, não a quem cada parcela pertence.

### ⚠️ "Parou de dar erro" pode significar "TROCOU de erro"
Três causas empilhadas sobre o MESMO sintoma (fila de natureza parada em 934), e
cada uma só apareceu quando a de cima saiu:

```
segredo errado no cron       401   20261036
fase ausente no PORTEIRO     400   bling2-auto-sync FASES
deploy ainda no ar           400   o cron disparou 30s depois do push
```

1. ⚠️ **O cron chama `bling2-auto-sync`, não `bling2-sync`.** Eu registrei a
   entidade `nfe_detalhe` no SEGUNDO (quem executa) e esqueci do PRIMEIRO (o
   porteiro) — e o aviso estava escrito DUAS LINHAS acima de onde eu devia ter
   mexido: *"Sem estar nesta lista, o auto-sync FILTRA a fase em silêncio"*.
2. ⚠️ **Segredo de cron se COPIA do banco, nunca se digita.** O valor é lido de
   um job que provadamente devolve 202 (`bling2-sync-incremental`), com `%L` em
   tudo — nunca impresso em consulta, nunca colado no chat. A conferência
   devolve BOOLEANO por job: `false` em mais de um é mais fonte muda levando 401.
   ⚠️ E o bloco **ABORTA** se não conseguir ler: reagendar com segredo nulo troca
   um job que falha ALTO por um que falha calado.
3. ⚠️ **Nesse ponto regerar backup de função é IMPOSSÍVEL** — as funções já não
   existem, `pg_get_functiondef` não tem o que devolver. A tabela é a ÚNICA
   cópia, e o conserto é `replace` no texto JÁ GRAVADO. **Rede que só funciona
   enquanto o que ela protege ainda existe não é rede.**
4. ⚠️ **`PUBLIC` não é um role com nome.** `role_routine_grants` o reporta como a
   string `PUBLIC` e `format('%I')` produz `"PUBLIC"` → `42704`. O `do` é
   atômico, então isso derrubou a recriação das DUAS funções com a view já
   republicada, e a busca global do Sales ficou fora do ar.
5. ⚠️ **Push em `main` deploya, e o cron não espera.** O deploy levou 89 s e a
   rodada do minuto seguinte pegou a função ANTIGA. Conferência feita antes do
   Actions terminar não mede nada — olhe o run, não o relógio.
6. ⚠️ **O número de ANTES envelhece em horas.** 1.302/R$ 940.937,41 num dia e
   1.303/R$ 941.094,52 no outro. Meça imediatamente antes.

⚠️ **E o padrão que se repetiu TRÊS vezes em um dia: metade do cuidado é zero
cuidado.** Filtro no lado da nota e não no do pedido (1.108 linhas);
`carbo_nf_valida` sem `carbo_nf_invalida` (nota em voo lida como cancelada);
unicidade de um lado só (uma nota oferecida a cinco pedidos). Nas três, a metade
que faltou era exatamente onde o erro morava.

### ⚠️ Republicar `carbo_vendas_metrica`: são TRÊS dependentes, e duas são FUNÇÃO
Pago duas vezes no mesmo dia (01/10/2026), e a segunda derrubou tela em
produção. O `CLAUDE.md` já dizia *"e `prorettype` para as funções `returns
setof`"* — eu perguntei só por `pg_depend` + `pg_rewrite`, que acha VIEWS.

```
carbo_vendas_nf_cancelada          view
carbo_vendas_busca(text, integer)  a busca global do Sales
carbo_pdv_pedidos(text)            os pedidos de um PDV
```

Esse erro é barato: `2BP01` aborta a transação inteira e nada muda. **E
`DROP ... CASCADE` continua fora de questão**, mesmo com o `HINT` do Postgres
sugerindo — cascade apaga as duas funções em silêncio e a busca do Sales sumiria
sem motivo aparente.

1. ⚠️ **NÃO transcreva corpo de função à mão.** Os dois são regex densos (`\s+`,
   `\D`, `\m`), e uma barra a mais quebra a busca de um jeito que nenhum build
   pega. O BANCO copia melhor: guarde `pg_get_functiondef` numa **tabela real**
   (não `temp` — o SQL Editor pode rodar cada bloco numa sessão diferente, e a
   temp levaria a única cópia) e reexecute com `execute`.
2. ⚠️ **Os GRANTS vão junto**, senão o PostgREST devolve "permission denied"
   para uma função que EXISTE. Casam por `specific_name` (= `proname || '_' ||
   oid`), nunca pelo nome — com sobrecarga o nome traz os grants da errada.
3. ⚠️ **`PUBLIC` não é um role com nome.** `role_routine_grants` reporta o
   grantee de um grant público como a string `PUBLIC`, e `format('%I')` a
   transforma em `"PUBLIC"` → `42704 role "PUBLIC" does not exist`. O `do` é
   atômico, então a falha no PRIMEIRO grant **derrubou a recriação das DUAS
   funções, com a view já republicada**: a busca global do Sales ficou fora do
   ar. Use `quote_ident` para role de verdade e a palavra crua para `PUBLIC`.
4. ⚠️ **E a lição é sobre a RECUPERAÇÃO, não sobre o `%I`:** nesse ponto regerar
   o backup é IMPOSSÍVEL — as funções já não existem, `pg_get_functiondef` não
   tem o que devolver e `role_routine_grants` não tem o que listar. A tabela é a
   ÚNICA cópia, e o conserto é um `replace` no texto JÁ GRAVADO. **Rede que só
   funciona enquanto o que ela protege ainda existe não é rede.**
5. ⚠️ **O número de ANTES envelhece em horas.** Medi 1.302 / R$ 940.937,41 num
   dia e 1.303 / R$ 941.094,52 no outro — entrou um pedido de R$ 157,11 no meio.
   Conferência contra número de ontem acusa diferença que não é a sua. Meça
   imediatamente antes.

### ⚠️ O Rastreio avança com a NF da FILIAL também
O gatilho `carboze_orders_nf_autostage` olhava SÓ `bling_nf_id` — é de
julho/2026, de quando só existia uma conta Bling, e o comentário dele dizia
"imune a por qual caminho a NF foi vinculada", o que era verdade na época.
Oito pedidos ficaram presos em "Gerar Nota Fiscal" com a nota já vinculada.

1. ⚠️ **Só a nota de VENDA avança o card.** `bling2_nf_bonificacao_id` está de
   fora de propósito: a remessa acompanha a carga mas não é o documento que
   libera a expedição, e a etiqueta carrega o número da nota de venda.
2. ⚠️ **Republicar a função não reprocessa o passado** — o gatilho é BEFORE
   UPDATE e reage à TRANSIÇÃO de nulo para preenchido, que já aconteceu. Precisa
   do `update` de destravamento, e ele exige `fulfillment_stage = 'gerar_nf'`:
   pedido que a logística já moveu à mão NÃO pode voltar.
3. **Um pedido pode ter DUAS notas** no mesmo pedido do sistema — uma de venda e
   uma de bonificação —, então o vínculo manual não pode recusar a segunda por
   já existir a primeira. Ele recusa **sobrescrever**, e diz qual nota já está
   lá. ⚠️ Isso só funciona porque a natureza da filial passou a ser reconhecida
   (`20261026`): sem isso a nota de bonificação caía no ramo de venda, encontrava
   a outra e era bloqueada — a recusa estava certa, a classificação é que não.
4. ⚠️ **O vínculo ia e voltava a cada 5 min** (`20261107`, 19/10/2026). O passo
   1 da `carbo_vincula_nf_filial` tratava "o pedido no Bling não tem nota" como
   "a nota foi cancelada" e APAGAVA o vínculo; o passo 2 (rodapé) o refazia na
   mesma transação. Ninguém via na tela, mas eram ~2.300 updates/dia: 266 MB
   de `order_audit_logs` (~97% do que a auditoria grava sozinha), dois eventos
   de Realtime por pedido a cada rodada — e vínculo MANUAL sem rodapé sumia em
   5 min, calado. Hoje o passo 1 só desfaz nota sabidamente inválida
   (`carbo_nf_invalida`). ⚠️ Ausência não é cancelamento. ⚠️ O sinal foi o
   `updated_at` mudar em EXATAMENTE metade das vezes: dois updates na mesma
   transação têm o mesmo `now()`.

### ⚠️ A COMISSÃO tem definição PRÓPRIA de "pedido faturado"
`/comissionamento` não lê `carbo_vendas_metrica`. As duas RPCs
(`crm_comissao_agregado`, `crm_comissao_detalhe`) leem `carboze_orders` direto:

```sql
where o.vendedor_id is not null
  and o.bling_nf_id is not null          -- ⚠️ é ISTO que significa "faturado"
  and o.status not in ('quote','cancelled')
  and coalesce(o.excluir_metricas,false) = false
```

Consequência medida em 21/09/2026: a `20260981` tirou a bonificação do
faturamento e **não alcançou a comissão**. Nos quatro pedidos, a nota de
bonificação ocupa `bling_nf_id` — a coluna da nota PRINCIPAL —, e para a
comissão isso lê como venda faturada. Um deles comissionava de verdade
(`V2026090052`, Anderson Bruno, R$ 2.088,00); os outros três não têm vendedor.
Corrigido na `20260982`, com a MESMA regra nas duas funções.

1. ⚠️ **As DUAS, sempre.** O agregado alimenta os cartões e o detalhe vira
   `commission_statement_items` no fechamento. Filtrar só num faz o cartão e o
   extrato mostrarem números diferentes — e quem fecha o mês não sabe qual vale.
2. ⚠️ **`left join` no espelho de NF, nunca `join`.** A nota pode ainda não ter
   chegado ao espelho; join interno tiraria da comissão todo pedido cujo sync
   está atrasado. Aqui ausência tem de DEIXAR PASSAR — o oposto do CRON_SECRET,
   porque "fechar" aqui é não pagar quem vendeu.
3. **Só `bling_nfe` (conta 1)**, porque a função exige `bling_nf_id is not
   null`: pedido faturado só na filial nunca entra nessa base. Acrescentar
   `bling2_nfe` seria código morto disfarçado de cuidado.

4. **A tela mostra QUAIS NFs** (07/10/2026), nas duas abas: em Calcular pelo
   `crm_comissao_detalhe` (a MESMA lista que vira memória ao gerar), em
   Pagamentos pelos `commission_statement_items` CONGELADOS — nunca recalculado,
   senão o fechamento antigo mostraria nota que entrou depois. O número sai de
   `bling_nfe.numero` via `carboze_orders.bling_nf_id` (`useComissao.ts`).
   É um BOTÃO "N NF(s)" que abre a lista com DANFE e XML por nota (pedido do
   dono do processo — ver o número não basta, é preciso BAIXAR). O link usa o
   guardado em `bling_nfe` e, faltando, busca ao vivo (`useNfeLinks`).

5. ✅ **A descarbonização comissiona pela NFS-e** (`20261139`, 30/10/2026,
   pedido do dono do processo). `crm_comissao_descarb_base` é a regra ÚNICA:
   NFS-e `autorizada` em PRODUÇÃO (`carbo_nfse_emissoes`, a régua de
   `nfseValida`), sem evento de cancelamento no ADN, pedido válido com
   vendedor; valor = o da nota, data = a da EMISSÃO (Brasília). O agregado
   (`crm_comissao_descarb`, mesma assinatura) e o detalhe
   (`crm_comissao_descarb_detalhe`) leem dela, e o detalhe entra na memória
   do fechamento junto com as NFs. A tela mostra "N NFS-e" com PDF (o do
   CarboHub, pela `carbo_nfse_visao` — chega do ADN em até 1 h) e XML (o
   `nfse_xml` da emissão). ⚠️ Venda de serviço SEM nota saiu da base;
   fechamento antigo não muda (é congelado).

⚠️ **PENDÊNCIA MEDIDA, não resolvida: a comissão paga sobre NF CANCELADA.** Ela
só testa se `bling_nf_id` está preenchido, nunca se a nota vale — enquanto o
faturamento tem `carbo_vendas_nf_cancelada` justamente para isso. Trocar a base
da comissão para a view resolveria os dois de uma vez, mas mexeria em comissão
já paga; é decisão do dono do processo, não efeito colateral de outra tarefa.

### Bling 1 também vende on-line (ML) — e a regra do Bling 2 NÃO serve aqui
Desde 28/08/2026 a matriz vende no Mercado Livre. O `bling-sync` **não gravava
`segmento`** — não errado: o campo não existia no insert. Canal nulo é
invisível para o `FILTRO_VENDA_DO_TIME` (`apps/crm/src/lib/vendaDoTime.ts`), que
só tira da tela o que é `segmento = 'online'` **E** sem vendedor. Resultado:
venda de marketplace aparecia no `/vendas` do vendedor, sem cidade e sem
vendedor, e somava no faturamento do TIME em vez de no do on-line.

⚠️ **Meu plano era copiar `loja ≠ 0 → online` do Bling 2, e a medição matou.**
Censo de `bling_orders.raw_data->'loja'->>'id'` em 21/09/2026:

```
0            176 ped.  R$ 437.217,80  numero_loja nulo   venda direta
206071309    145 ped.  R$ 398.081,88  numero_loja nulo   NAO e marketplace (PJ)
206071288     15 ped.  R$  43.078,40  numero_loja nulo   NAO e marketplace
206270703     19 ped.  R$   2.916,22  2000014753124269   Mercado Livre
206097294      2 ped.  R$     308,98  2000016905854286   formato de ML
206097284      1 ped.  R$      59,90  701-5334182-4091438 formato de Amazon
206093728     20 ped.  R$   3.059,91  100                nao classificada
```

`≠ 0` teria marcado **R$ 441 mil de venda da equipe** como on-line, sumindo com
ela da tela de quem vendeu. As duas contas numeram lojas do zero e têm cadastros
diferentes — "a regra que funciona lá funciona aqui" é a mesma suposição que já
custou caro com `bling_id` de produto e de contato.

A `20260983` faz o canal ser **DECLARADO** em `public.bling_lojas`:

1. **`e_online` tem TRÊS estados.** `true` vira `'online'`; `false` e `null` não
   mexem no canal — mas significam coisas diferentes: `false` é "olhei, não é",
   `null` é "ninguém olhou". Colapsar os dois faria loja nova nascer parecendo
   decidida, e é a loja nova que precisa aparecer na lista de trabalho.
2. ⚠️ **O lado seguro aqui é NÃO classificar.** Errar para on-line esconde venda
   do time da tela de quem a fez; errar para "não sei" gera ruído visível.
   Ruído se vê, venda sumida não. Por isso loja desconhecida segue como hoje.
3. **`bling_lojas_pendentes` parte de `bling_orders`, não do cadastro** — loja
   nova entra sozinha. Sem isso, canal novo repetiria este mesmo problema em
   silêncio.
4. ⚠️ **`raw_data` guarda o payload inteiro da listagem** (`raw_data: order`),
   então o id da loja **já está em todo pedido, inclusive nos antigos**. Não
   precisou re-sincronizar nada.
   ✅ **Histórico classificado em 21/09/2026** (`20260984`): 18 pedidos,
   R$ 2.766,72 — ago/26 −R$ 632,64 e set/26 −R$ 2.134,08, saindo do faturamento
   do TIME para o on-line. Total do canal ML na matriz: 19 pedidos /
   R$ 2.916,22.
   ⚠️ **Um deles já estava `online` antes**, e não foi a ponte: veio da herança
   de canal pelo histórico do CNPJ. É por isso que o backfill exige
   `segmento is null` — a mesma regra que a `20260814100000` já avisava ser
   OBRIGATÓRIA. Havia classificação viva nesses dados.
   ⚠️ E ele aborta se achar pedido **com vendedor**: marcar `online` tiraria a
   venda da tela de quem a fez. Medido: zero nos dois meses.
5. ⚠️ **O canal é gravado só no INSERT da ponte.** Regravar a cada rodada
   atropelaria classificação manual. E `null` ali é o valor certo: é ele que
   deixa `carbo_set_segmento_pdv` (BEFORE INSERT, só preenche quando nulo)
   continuar inferindo revenda pelo CNPJ.
6. **`bling-sync` está na lista `dep`** — o push em `main` deploya. A função é
   INERTE sem a tabela (`select` falha, `lojas` vem null, nada é classificado),
   então a ordem entre migração e deploy não quebra nada.

⚠️ **ML Full é outro canal, e não pode deduzir estoque.** Ao integrar a segunda
conta do Mercado Livre, ela precisa de `platform` PRÓPRIA em
`carbo_canal_estoque`, nascendo `ativo = false`: no Full a mercadoria já está no
galpão do ML, e quem tira da LogHouse é a REMESSA de reposição. Sob a mesma
chave `mercadolivre`, a venda e a remessa contariam a mesma saída duas vezes —
o erro de 31/08.

### ⚠️ Plataforma nova entra em TRÊS CHECKs, não um
Medido em 21/09/2026: acrescentei `mercadolivre_full` ao CHECK de
`ecommerce_orders`, presumi que era o único, e o bloco seguinte falhou com
`23514 … carbo_canal_estoque_platform_check`. São três tabelas, e **cada uma
falha num momento diferente**:

```
ecommerce_orders      ecommerce_orders_platform_check   o pedido nao entra    → na hora
carbo_canal_estoque   carbo_canal_estoque_platform_check o canal nao cadastra → na hora
sku_product_mappings  sku_platform_valida                o mapa nao salva     → MESES depois
```

⚠️ **A terceira é a perigosa.** Ninguém mapeia SKU no dia em que abre o canal: o
erro apareceria em Ops → Suprimentos → Mapeamento SKU, semanas depois, sem
ligação visível com a migração que o causou.

⚠️ E a busca certa procura pelo **VALOR**, não pelo nome da coluna — o nome do
constraint e o da coluna mudam de tabela para tabela:

```sql
select c.relname, con.conname, pg_get_constraintdef(con.oid)
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and con.contype = 'c'
  and pg_get_constraintdef(con.oid) ilike '%mercadolivre%'
order by 1;
```

⚠️ Ao reescrever o de `sku_product_mappings`, **mantenha `platform is null or …`**:
mapa com plataforma nula vale para TODAS as plataformas e foi ele que zerou 111
linhas órfãs de uma vez. Perder essa cláusula quebraria todo mapa genérico.

### Mercado Livre são DUAS contas — LogHouse e Full (21/09/2026)
`mercadolivre` = despacho NOSSO, sai da LogHouse. `mercadolivre_full` = a
mercadoria já está no galpão do ML.

**`platform` própria, não coluna de conta.** Todas as telas de e-commerce são
chaveadas por `platform` (`useDashEcommerce(platform, …)`, `PLATFORMS`,
`useMetaEcommerce`, mapas de taxa e rótulo); coluna de conta obrigaria a
agrupar por `(platform, conta)` em todas elas. ⚠️ O que se PERDE: o sistema
deixa de saber sozinho que os dois são o mesmo marketplace — somar "tudo que é
ML" exige listar as duas chaves. Numa terceira conta, reconsidere.

1. ⚠️ **O Full NÃO deduz estoque, e é essa a razão de ser canal separado.** A
   venda no Full não tira nada da LogHouse: quem tira é a REMESSA de reposição.
   Sob a mesma chave, venda e remessa contam a mesma saída duas vezes — o erro
   de 31/08. Nasce `ativo = false` **e** `deduz_a_partir_de` nulo em
   `carbo_canal_estoque` (duas travas independentes, de propósito).
2. ⚠️ **A taxa do Full é `null`, NUNCA o 0,16 do ML.** O Full cobra fulfillment
   além da comissão, e número plausível aparece na tela como comissão apurada —
   é literalmente o erro do `shopee: 0.12` que já foi corrigido. Entra pelo
   cartão "Comissão da Plataforma", que guarda a data de vigência.
3. ⚠️ **`MetaPlatform` é tipo PARALELO a `EcommercePlatform`**, e isso já mordeu:
   ao acrescentar o canal no `useDashEcommerce`, o `tsc` **não acusou nada** no
   `useMetaEcommerce` — as Metas ficariam sem o canal, caladas. Canal novo entra
   nos dois, na mesma tarefa, mais o `ROTULO_CURTO` do `EcommerceMetas.tsx`.
4. ⚠️ **A conta viaja no `state` do OAuth, nunca no `redirect_uri`.** O ML exige
   que o `redirect_uri` da troca de código seja idêntico ao do authorize;
   pendurar `?conta=` ali quebra a troca com erro genérico. E o padrão do
   `state` é a conta ANTIGA, para link já salvo não reconectar a conta errada.
5. ⚠️ **Guarda de vendedor duplicado no `saveTokens`.** Um app do ML aceita
   vários vendedores, então o mesmo `client_id` serve às duas contas — e nada
   impede autorizar a LogHouse na tela do Full. Sem a guarda, as vendas dela
   passariam a gravar como `mercadolivre_full`: canal errado e estoque deixando
   de ser deduzido. Sintoma: uma conta "parou de vender", a outra "dobrou".
6. **Checkpoint por conta** (`last_synced_at` em `system_tokens`, por `id`).
   Compartilhado, a conta que sincroniza primeiro avança o relógio da outra e a
   segunda perde a janela — pedido nunca buscado, sem erro.
7. **Conta não conectada não é erro**: o puller devolve `[]` e loga. Falhar ali
   derrubaria a rodada e levaria junto a conta que funciona.
8. **`ecommerce_pedido_raiz` não muda** — o Full cai no `else` (corte no 1º
   hífen), que já é a regra do ML. E `fonte: 'mercadolivre'` no rastreio também
   fica: ele identifica Mercado Envios, não a conta vendedora.
9. **Cor `#8B5CF6` (violeta), não um segundo amarelo.** Dois amarelos lado a
   lado leem como a mesma cor a um metro — a lição do laranja do `atendimento`
   contra o âmbar do Ops. Quem diz que os dois são ML é o RÓTULO.

⚠️ **PENDENTE e medido: a esteira só enxerga o Bling 2.** A coluna "Pago" vem de
`ecommerce_aguardando_bling` (lê a plataforma direto) e funciona para o Full
assim que ele sincronizar. O RESTO da esteira vem de `bling2_esteira`, que lê
`bling2_orders` — se o Full faturar no Bling **1**, o card fica preso em "Pago"
para sempre, exatamente como a Shopee. Decidir antes de prometer a tela.

### ⚠️ O `refresh_token` do ML é de USO ÚNICO — e isso derrubava a conta
Achado em 21/09/2026 a partir de um briefing externo, e **era um defeito vivo
com UMA conta só**. Cada renovação devolve um `refresh_token` novo e invalida o
anterior. Duas funções renovavam sem coordenação nenhuma:

```
ecommerce-sync   cron de 5 min, renova faltando < 5 min para expirar
ml-auth          renova a cada vez que alguém abre a tela de integrações
```

Lendo a linha antes de qualquer uma gravar, a segunda manda um token queimado e
recebe `invalid_grant`. ⚠️ E o desfecho era pior que a falha: o `ml-auth`
reagia **apagando a linha** (`// Refresh failed — mark as disconnected`). Uma
corrida de segundos desconectava a integração, e só voltava com OAuth manual.

A correção (`20260986` + `_shared/ml.ts`):

1. **Troca CONDICIONAL** (`ml_token_trocar`): o update só acerta a linha se ela
   ainda tiver o `refresh_token` que o chamador leu. Quem perde recebe `false` e
   **relê** — nunca tenta renovar de novo.
   ⚠️ Não é `advisory lock` de propósito: o lock exigiria manter uma transação
   ABERTA durante uma chamada HTTP ao ML, prendendo conexão do pool por dezenas
   de segundos — e isso só se descobre no dia do pico.
2. **Falha MARCA, nunca apaga** (`ml_conta_marcar_erro`). O `refresh_token` é a
   única coisa capaz de recuperar a conexão sozinha; apagá-lo troca "tente de
   novo" por "refaça o OAuth". E `invalid_grant` pode ser só a corrida — por
   isso o helper **relê antes de desistir**: se a linha já tem token novo e
   válido, não houve problema nenhum.
3. **`reauth_required` existe para PARAR de tentar.** Sem esse estado, conta com
   refresh morto bate na API a cada 5 min para sempre e o log vira ruído que
   ninguém lê — o mesmo mecanismo que escondeu o `CRON_SECRET` ausente por 25 h.
4. **Uma implementação só do refresh**, em `_shared/ml.ts`. Duas eram o defeito.
5. **`ml-token-refresh` (cron 30 min, janela de 90 min)** para o token não
   depender do sync estar rodando. Antes, sync parado = token vencendo calado, e
   o diagnóstico virava duplo: "por que o sync parou" e "por que desconectou",
   sendo a segunda consequência da primeira.

### ⚠️ "Nunca tentou" e "a API recusou" tinham a MESMA cara
Primeiro dia do ML Full (21/09/2026): a conta recém-conectada aparecia com
`last_synced_at` **nulo** e `last_error` **nulo**, e eu li isso como falha de
integração. Não era — ela tinha conectado 38 s DEPOIS da rodada das 15:15, e
simplesmente ainda não tivera um ciclo. Na rodada seguinte sincronizou.

⚠️ **O erro de método foi comparar um retrato contra um relógio que eu não
tinha.** Só vejo o que é colado no chat; `now()` tem de vir na MESMA consulta,
senão "o carimbo está em 15:15" vira "está congelado desde 15:15" sem base.

Mas o susto expôs um defeito verdadeiro: `pullMercadoLivre` fazia `return []`
mudo quando a API recusava, e o `marcarSync` fica no FIM da função — então
falha de API deixava exatamente os mesmos dois nulos. **Ausência disfarçada de
resposta**, a doença do `Math.round` inventando `×1`. Hoje o erro grava
`last_error` na conta, com `p_fatal: false` (429/500/rede não pedem OAuth
manual — só `invalid_grant`, e quem decide isso é o `getMlToken`).

**A prova de que a API respondeu é o próprio `last_synced_at`**: ele só é
gravado depois da chamada dar certo. Carimbo preenchido ⇒ o ML respondeu.

### `ml_accounts` — multi-conta, e por que NÃO uma coluna em `ecommerce_orders`
`system_tokens.id` é chave de texto com uma linha por plataforma. Conectar a
segunda conta pelo fluxo antigo **sobrescrevia a primeira**, calada.

⚠️ A proposta alternativa (manter `platform = 'mercadolivre'` e distinguir por
`seller_account`) **quebra o estoque**: `carbo_canal_estoque` é chaveada por
`platform`, então a venda do Full deduziria da LogHouse — e como a REMESSA
também deduz, a mesma saída contaria duas vezes (o erro de 31/08). Para ela
funcionar, `carbo_canal_estoque`, `carbo_estoque_consumo`, o ensaio e o estorno
teriam TODOS de virar `(platform, seller_account)`.

A síntese: `ml_accounts` governa CONTA e TOKEN; `platform_key` (UNIQUE) liga
cada conta ao CANAL que o resto do sistema já entende.

1. ⚠️ **`ml_accounts` NÃO tem policy de SELECT para `authenticated`.** Ela
   guarda `access_token` e `refresh_token`: qualquer leitura ali entregaria a
   credencial do ML pelo PostgREST — e lojista e licenciado usam a MESMA tabela
   `profiles`. O front lê `ml_accounts_public`.
2. ⚠️ **A view lista as colunas UMA A UMA, nunca `select *`.** Com `*`, coluna
   de credencial criada amanhã entra sozinha e vaza sem ninguém escrever código.
3. **A migração só LÊ `system_tokens`** — a linha antiga fica como rollback — e
   o `_shared/ml.ts` tem **reserva** para ela. Assim a ordem entre rodar a
   migração e fazer o push não desconecta nada.
   ⚠️ Mas a reserva **não renova**: renovar ali seria a segunda implementação do
   refresh outra vez. Token vencido nessa janela significa "rode a migração", e
   o log diz isso com essas palavras.
4. **`on conflict do nothing` na cópia**: rodar de novo não sobrescreve um token
   já renovado pelo código novo com um mais velho da tabela antiga. Migração
   idempotente que anda para trás é pior que migração que falha.

⚠️ **Criar a tabela nova é METADE do trabalho — a outra metade é quem lia a
antiga** (medido em 21/09/2026, `20260992`). A aba ML Full mostrava
**"Aguardando integração"** com 13 vendas e R$ 1.944 exibidos logo abaixo, na
mesma tela. `platform_connection_status` é view sobre `system_tokens`, e a conta
Full **nunca passou pelo fluxo antigo** — sem linha lá, a plataforma não aparece
na view, e o front lê **ausência como desconectado**. A LogHouse não expôs isso
porque a linha velha dela continua existindo.

1. ⚠️ **O ramo antigo passou a EXCLUIR o que já está em `ml_accounts`.** Sem
   isso o `mercadolivre` viria nos dois ramos, e duplicata não deixa o selo
   errado — faz o `maybeSingle()` do front devolver **erro**, e o selo some nos
   DOIS canais de ML de uma vez. É o mesmo `where not exists` da `20260964`,
   na direção oposta.
2. ⚠️ **`status` entra na conta, não só o token.** `reauth_required` tem
   `access_token` ainda dentro da validade e está morta — o `refresh_token` é
   que queimou. Olhar só o token diria "Conectado" até o access vencer, que é
   exatamente o engano das 20 h de 401 da `20260954`.
3. ⚠️ **A view roda como DONO de propósito, e isso virou garantia.**
   `ml_accounts` não tem policy de SELECT para `authenticated` porque guarda
   credencial; é por rodar como dono que a view consegue lê-la. Por isso ela
   lista as colunas **uma a uma** — com `select *`, coluna de credencial criada
   amanhã entra sozinha. Ligar `security_invoker` aqui esvaziaria o selo para
   todo mundo (ver `20260954`/`20260964`).

⚠️ **Canal novo nasce SEM HISTÓRICO, e o card para sem erro nenhum** (medido em
21/09/2026). Sete cards do ML Full ficaram em "Confirmado" por até 24 dias —
28/08 a 12/09 — enquanto os outros 14 andavam normalmente. Não era a esteira: o
`ecommerce_orders` do Full **começava em 14/09**, que é quando a conta foi
conectada. Sem linha na plataforma, o CTE `plataforma` não casa, o card não tem
o que o mova, e fica. É o mesmo mecanismo da Shopee, com outra origem.

⚠️ **"Não tem linha" e "tem linha e está `paid`" têm a MESMA cara na tela** e
pedem coisas opostas — uma é buraco de sincronismo, a outra é o ML ainda não ter
despachado. A consulta que separa é um `left join` de `bling2_esteira` com
`ecommerce_orders` por `platform_order_number`, contando `sem_linha`. Medido: 7
sem linha, 3 legitimamente `paid`.

A correção é **rebobinar o checkpoint da conta**, sem deploy e sem código:

```sql
update public.ml_accounts set last_synced_at = '<data>'
where platform_key = 'mercadolivre_full';
```

✅ Resultado: 14 → 21 pedidos, e os cards se redistribuíram sozinhos
(confirmado 10 → 4, em_transito 7 → 8, entregue 4 → 9, `sem_linha` a zero).

1. **Ele se restaura sozinho**: o `pullMercadoLivre` grava `last_synced_at =
   now()` no fim da própria rodada. Não há o que desfazer.
2. ⚠️ **O teto é de 30 dias** (`maxLookback`), então isso NÃO recupera canal
   parado há mais tempo — ali seria paginação por data, outro caminho.
3. ⚠️ **Sem rajada de notificação**: `trg_ecommerce_sale_notify` tem janela de
   12 h sobre `ordered_at`, então pedido antigo não toca som nem enche o
   sininho — que é ×30 pessoas. Conferir essa janela é **obrigatório** antes de
   rebobinar qualquer canal; num canal sem essa guarda, o backfill vira spam.
4. ⚠️ **Sem dedução de estoque** porque o Full tem `ativo = false` e
   `deduz_a_partir_de` nulo. Num canal que DEDUZ, rebobinar o checkpoint baixa
   o histórico inteiro de uma vez — é o erro de 31/08 esperando acontecer.
5. ⚠️ **`/orders/search` é chamado SEM paginação** (teto de 50 pedidos do ML).
   21 cabe; canal com mais movimento perde o excedente **em silêncio**. Ao
   rebobinar, confira se a contagem fecha com o esperado.

⚠️ **A grade real de cron tem 29 jobs** (conferida em 21/09/2026 por
`select … from cron.job`) e a tabela de "Cadência" acima lista só parte dela.
Dois que faltavam e importam: **`bling-sync-morning 0 10 * * *` e
`bling-sync-afternoon 0 16 * * *`** — ou seja, **o Bling 1 sincroniza DUAS VEZES
POR DIA**. Toda NF de ML que chega pela matriz (inclusive a classificação de
canal da `20260983`) tem até 6 h de atraso. Não é defeito: era um sync de
faturamento. Vira defeito no dia em que alguém esperar a esteira ao vivo a
partir dele.

### Duas contas Bling na emissão — matriz e filial SP
`bling-sync` emite nas DUAS contas. O mapa `CONTAS` (no topo da função) resolve
tabela de apoio, token, natureza e colunas de destino por conta. Bling 1 =
matriz, Bling 2 = filial SP.

1. **Um mapa, nunca `if (conta === 2)` espalhado.** Cada conta tem catálogo de
   produtos, cadastro de contatos e naturezas próprios, e as duas numeram do
   zero — `bling_id` de uma não significa nada na outra. Tabela esquecida = NF
   com o produto (ou o cliente) de outra empresa.
2. **`external_ref` leva o prefixo da conta** (`bling-` / `bling2-`). É o que
   impede a ponte do Bling 2 de reimportar o pedido faturado em SP como pedido
   NOVO, com valor cheio — duplicaria faturamento dentro do cron, sem log.
   O gatilho `carbo_bloqueia_remessa_bonificacao` é o cinto disso.
3. **A NF da filial vai para colunas PRÓPRIAS** (`bling2_nf_id` etc.), nunca em
   `bling_nf_id`. Já foi tentado e revertido: `carbo_vendas_metrica` junta
   `bling_nfe` por esse id, e um id da conta 2 casaria com nota real da conta 1
   — nota cancelada de uma empresa derrubando venda da outra.
4. **O casamento da filial é por ID EXATO**, não regex: as notas da conta 2
   chegam com observação vazia. Caminho: `external_ref` → `bling2_orders` →
   `nf_bling_id` → `bling2_nfe` (`carbo_vincula_nf_filial`, cron 5 min).
   Depende do `bling2-order-details-10min`, que é quem traz `raw_detalhe`.
   ⚠️ **E ele lê cada pedido UMA vez** (fila = `items`/`raw_detalhe` nulos):
   pedido B2B lido no dia da venda, antes da nota, ficava com `nf_bling_id`
   nulo PARA SEMPRE (V2026110001, NF 000005 série 2, 24/11/2026: "Sem NF" no
   Faturamento, card parado em "Gerar NF"). `20261190`: o cron
   `bling2-reler-pedido-sem-nf-10min` (:01) devolve à fila
   (`raw_detalhe = null`) os pedidos do NOSSO sistema na filial que ainda
   esperam nota — 30 min entre releituras (6 h depois de 30 dias, nada depois
   de 90), registro em `carbo_bling2_releitura`. ⚠️ Nunca pedido on-line: a
   esteira lê o `raw_detalhe` deles.
   ⚠️ Duas que o 1º uso pegou (`20261191`): `carboze_orders.status` é ENUM —
   `coalesce(o.status, '')` dá 22P02, use `o.status::text`; e o Bling devolve
   `notaFiscal.id = 0` (não nulo) no pedido sem nota — "sem nota" é
   `coalesce(nf_bling_id, 0) = 0`. Teste local com tipo de texto não pega o enum.
   ⚠️ **A NOTA também era lida uma vez só** (`20261192`): o `detalharNfe` (fila
   `raw_detalhe is null`) lia a NF B2B ainda "Pendente", SEM XML, e ela ficava
   sem rodapé e sem natureza para sempre — o casamento pelo rodapé não a via
   (NF 000005, que tem "V2026110001 Vendedor: …" no Bling). O cron
   `bling2-reler-nfe-sem-natureza-10min` devolve à fila a nota JÁ VÁLIDA dos
   últimos 60 dias sem natureza: 30 min entre tentativas, no máximo 6
   (`carbo_bling2_nfe_releitura`). Leitura única de algo que MUDA depois é a
   doença: pedido e nota da filial nascem antes de estarem prontos.
   `20261193`: a releitura da nota e o `vincula-nf-filial` rodam a CADA MINUTO
   (o nome do job continua "-10min"): a nota liga em ~3 min, não ~20 — a
   logística espera por ela para imprimir a etiqueta. Os dois são SQL puro.
   ⚠️ **A ponte cancelava venda com nota EM AUTORIZAÇÃO** (`20261202`,
   26/11/2026, V2026110025, R$ 26.000): o ramo de cancelamento usava `not
   bling2_nf_e_valida` (lista do que é FATURAMENTO), e Pendente não está nela.
   Com a releitura a cada minuto a ponte passou a ver a nota em voo. Hoje
   cancela só com `carbo_nf_invalida` (Cancelada/Denegada/Rejeitada/Bloqueada)
   ou pedido situação 12. Quem foi cancelado assim reabre arrastando o card no
   Rastreio (`supabase/consultas/ponte_bling2_cancelou_nota_em_voo.sql` dá a
   etapa de antes).
   ⭐ **CONFERÊNCIA DE NF das vendas** (`20261203`, pedido do dono do processo:
   "nota perdida é comissão que o vendedor não recebe"):
   `carbo_nf_reconferir_vendas(p_ensaio)`, cron `carbo-nf-reconferir-30min`
   (:29/:59). Venda V cancelada por ROTINA (último cancelamento no
   `order_audit_logs` com `user_id` nulo, até 60 dias) cuja nota hoje VALE
   (matriz ou filial, pedido no Bling ≠ 12) é REABERTA no status/etapa de
   antes (`gerar_nf` → `emitir_etiqueta`) e avisa vendedor e TI; se o
   cancelamento devolveu estoque (`stock_deducted` mudou) só AVISA
   ("reabrir à mão" — reabrir não deduz de novo). Cancelamento automático
   recente (< 2 dias) por nota inválida ou pedido 12 também avisa. Registro em
   `carbo_nf_reconferencia` (uma vez por pedido/ação/cancelamento).
   ⚠️ A trava `carbo_cancelamento_nao_ressuscita` aceita SÓ a marca local
   `carbo.reabre_por_nf` (troca no texto vivo). Cancelamento por GENTE nunca
   é desfeito. Ensaio: `select jsonb_pretty(public.carbo_nf_reconferir_vendas(true));`
5. **A conta é sempre EXPLÍCITA**, no front e no servidor. Errar emite no CNPJ
   errado, e só se desfaz com cancelamento depois de o documento circular.

### NFS-e Nacional (ADN gov.br) — nota de serviço, emitida E recebida
Pedido do dono do processo em 23/09/2026: *"preciso integrar o portal nacional
com o sistema, fica no finanças igual com o bling"*, com as duas pontas.

```
supabase/functions/nfse-nacional      sonda + ingestão (o ÚNICO que escreve é ?ingerir=1)
carbo_nfse_dfe                        o log CRU, append-only, uma linha por NSU
carbo_nfse_notas / _eventos           leitura do XML (xpath com namespace do SPED)
carbo_nfse_visao                      papel + cancelamento + par de substituição
carbo_nfse_eventos_tipos              lista de trabalho: tipo de evento desconhecido
carbo_nfse_sync_log · _saude          a rodada, inclusive quando FALHA
apps/financas/src/pages/integracoes/NfseNacional.tsx    /integracoes/nfse
cron `nfse-nacional-1h`  13 * * * *
```

⚠️ **NÃO é webhook — é NSU, e isso muda tudo.** O ADN guarda uma fila por
interessado e devolve o que veio DEPOIS do número pedido. Quem guarda o último
lido é a gente, e aqui isso é `max(nsu)` do próprio log: tabela de checkpoint
à parte criaria o par que diverge, mudo nos DOIS sentidos — atrás reprocessa,
à frente **pula documento para sempre**.

⚠️ **A autenticação é o CERTIFICADO A1** (mTLS), não chave de API.
`NFSE_KEY_PEM` é a chave privada **sem senha** — quem a tem assina documento
fiscal no CNPJ da empresa. Ela mora só em Supabase → Edge Functions → Secrets.
O Deno não abre chave cifrada, e o sintoma disso é erro de TLS genérico que
manda procurar no ADN em vez de aqui; por isso a função testa `ENCRYPTED` e
recusa dizendo o que fazer.

Seis coisas que o XML REAL desmentiu, e cada uma mudou o desenho (medidas em
23/09 antes de existir qualquer tabela — foi para isso que a sonda existiu):

1. ⚠️ **O EVENTO não diz de quem é a nota.** Só tem `CNPJAutor` e `chNFSe` —
   sem `emit`, sem `toma`. Ele não se julga sozinho; só ganha sentido ligado à
   NFS-e pela chave. Logo, evento cuja nota não chegou é ÓRFÃO e é guardado
   assim mesmo (`carbo_nfse_eventos_orfaos`). Descartá-lo deixaria a nota
   valendo na tela depois de cancelada.
2. ⚠️ **`ChaveAcesso` NÃO é única** — o evento repete a chave da nota. Quem
   identifica a linha é o NSU. Índice único na chave recusaria o cancelamento.
3. ⚠️ **NSU não é ordem de emissão**: o NSU 1 é nota de fev/23 que o ADN gerou
   em mai/23. Checkpoint por DATA pularia documento antigo que chega hoje.
4. ⚠️ **Nome não identifica a empresa, CNPJ sim.** O `toma` vem com a razão
   social ANTIGA (`PPDB ASSESSORIA ADMINISTRATIVA LTDA`) enquanto o certificado
   diz `CARBO SOLUCOES LTDA` — e não é histórico: um fornecedor emitiu assim em
   **21/09/2026**. Mesma lição já paga no cadastro de PDV.
5. ⚠️ **São DOIS valores**: `vLiq` (líquido da nota) e `vServ` (do serviço).
   Divergem em **7 das 696**, com R$ 6.541,77 de retenção — coincidem no resto,
   e é a coincidência que convida a unificá-los, como no
   `display_units_per_pack`. Ficam separados.
6. ⚠️ **`ambGer` não separa produção de teste** (1 numa nota, 2 num evento, as
   duas com `TipoAmbiente: PRODUCAO`). Quem responde isso é o ambiente da
   CONSULTA.

⚠️ **São TRÊS tipos de evento, e DOIS cancelam.** Censo de 23/09:
`CONFIRMACAO_TOMADOR` 31 · `CANCELAMENTO` 27 · `CANCELAMENTO_POR_SUBSTITUICAO`
8. A primeira versão só conhecia o segundo — **8 notas apareciam válidas depois
de canceladas**, sem erro nenhum, e a mais recente era **do mesmo dia**.

O sinal que denunciou foi uma **aritmética que não fechou**: 66 eventos para 27
notas marcadas. Dois números que deveriam bater e não batiam. Sem essa
conferência a tela nasceria mostrando nota cancelada como boa.

⚠️ **Lista BRANCA explícita** (`carbo_nfse_evento_cancela`), nunca "tudo que não
é CONFIRMACAO_TOMADOR": a regra negativa faria tipo de evento novo cancelar nota
sozinho, calado — a lição de `cancelado_na_loja`. Tipo desconhecido não faz nada
e aparece em `carbo_nfse_eventos_tipos` com `conhecido = false`.
⚠️ E `CONFIRMACAO_TOMADOR` é o **oposto** de cancelamento; tratá-lo como um
inverteria o significado de 31 notas boas.

⚠️ **O erro da substituição era DUPLA CONTAGEM, não "contar algo cancelado".**
Substituição gera nota NOVA, e o ADN entrega as duas: a view antiga somava o par.
Medido — 6 das 8 tinham a substituta na base:

```
dupla contagem real      R$ 32.005,84   (o mesmo serviço, duas vezes)
cancelada sem substituta R$ 10.951,50   (1543 e 1544, de 16/04)
                         ────────────
                         R$ 42.957,34
```

⚠️ **O elo NÃO está no evento** — está na nota SUBSTITUTA, em `subst/chSubstda`,
apontando para trás. A alternativa seria casar por valor + data, que é lixo já
medido neste projeto (ligou `Leandro Teodolino` a `Mauro Nishimoto`).
⚠️ O xpath é `//n:subst`, não caminho fixo: o schema é nacional, mas cada
prefeitura preenche o que usa, e caminho fixo errado devolve null **sem erro** —
a coluna ficaria vazia parecendo "não houve substituição".

⚠️ **Emitida e recebida se comportam DIFERENTE na substituição** (medido):
emitida mantém o valor (5.000→5.000, 400→400) — corrige dado; recebida **abaixa**
(22.121,00→20.193,00 · 884,84→807,72), R$ 2.005,12 a menos em duas notas de
fornecedor. **Se alguém pagou o valor original, pagou a mais** — pendente de
cruzar com o contas a pagar.

⚠️ **As EMITIDAS só existem a partir de 07/01/2026**; as recebidas vão a
03/02/2023. Não é a empresa que não faturava — é quando ela passou a emitir pelo
sistema nacional. A tela AVISA isso ao filtrar ano anterior, porque zero se lê
como "não vendemos" e não como "o dado não existe no portal". Consequência: esta
tela **não serve** para comparar faturamento de serviço ano a ano.

Outras decisões que não se desfazem sem entender:
1. **Guarda o CRU, interpreta na LEITURA** (molde do `conta_metrica`): corrigir
   um entendimento é republicar view, sem rebuscar nada no gov.br — e o ADN
   entrega por NSU, que é justamente o que ele não facilita.
2. ⚠️ **HTTP 404 do ADN é FIM DA FILA, não falha** (`NENHUM_DOCUMENTO_LOCALIZADO`
   / `E2220` no corpo). Tratá-lo como erro geraria 24 linhas de erro por dia num
   log que existe para ser olhado quando algo quebra — o mecanismo que escondeu
   o `CRON_SECRET` ausente por 25 h. E o que separa isso de "o endereço mudou"
   é o CORPO, nunca o status.
3. ⚠️ **Teto de 20 lotes por rodada.** Não é medo de laço: a fila tem anos de
   histórico e o ADN pune consulta repetida. A fila se completa sozinha nas
   rodadas seguintes.
4. ⚠️ **Próximo NSU = o MAIOR do lote**, nunca `nsu + lote.length`: o ADN pula
   números, e somar o tamanho travaria o ponteiro antes do buraco — a integração
   pararia de avançar sem erro nenhum.
5. **`xml_ok`, não coluna do tipo `xml`**: documento malformado abortaria o lote
   e travaria o NSU naquele ponto, calado. Ele entra, sai das views, e é
   ANUNCIADO no cartão de saúde.
6. **`on conflict do nothing`**, nunca `do update`: documento fiscal não é
   reescrito; correção vem como evento, em linha nova.
7. ⚠️ **RLS: SELECT só para o time interno, e NENHUMA policy de escrita.** A nota
   traz CNPJ, endereço e telefone; o portal de lojas e o de licenciados usam a
   MESMA `profiles`. Quem grava é a service role, que passa por cima da RLS —
   sem policy não existe caminho pelo PostgREST para forjar documento fiscal.
8. ⚠️ **`carbo_nfse_cnpj()` é SECURITY DEFINER** pela razão da
   `carbo_natureza_e_bonificacao`: em invoker, quem não lê `carbo_config_fiscal`
   veria TODA nota como `indefinido` e o total mudaria conforme quem olha.
9. **`papel` tem TRÊS estados** — `indefinido` aparece. Colapsá-lo em "recebida"
   (o palpite natural) inventaria nota de fornecedor a partir de ausência. Hoje
   é zero em 696, e foi essa medição que autorizou confiar na régua.
10. ⚠️ **`lerTudo` desde o primeiro dia**, com 696 linhas — abaixo do teto de
   1.000 do PostgREST. São ~700 notas/ano: cruza em meses, e o defeito dessa
   família é invisível até cruzar.
11. **Nota cancelada sai do TOTAL mas FICA na lista.** Escondê-la faria o número
   fechar e a conferência ficar impossível — a razão de o usuário bloqueado não
   sumir da tela de Usuários.

⚠️ **Desde ~31/10/2026 a consulta precisa de `cnpjConsulta`** (27/11/2026).
O ADN passou a recusar `/contribuintes/DFe/{NSU}` puro (consulta "pela
inscrição do certificado") com 400 `REJEICAO` e `Erros: []` — intermitente
até 05/11, contínuo desde 06/11; o espelho parou no NSU 834 por três semanas
e só apareceu porque outra investigação olhou a tela. Com
`?cnpjConsulta=<carbo_nfse_cnpj()>&lote=true` volta 200 (`TipoConsulta:
CnpjBase`), medido pela sonda. ⚠️ O log tinha a resposta o tempo todo
(`carbo_nfse_sync_log.erro`): fonte com erro em TODAS as rodadas por dias é
alarme que ninguém ligou — candidato ao vigia das fontes.

⚠️ **O parse do XML é MATERIALIZADO** (`carbo_nfse_notas_mat`,
`carbo_nfse_eventos_mat`), e isso corrigiu um timeout real: com 697 notas a
tela dava `canceling statement due to statement timeout`. A conta que eu não
tinha feito ao defender "interpreta na leitura": ~20 `xpath` × 697 notas é
~14 mil parses por abertura, **mais** três `left join lateral` sobre uma view
que também parseia XML — reavaliada POR LINHA. É a família dos tetos
silenciosos daqui (`lerTudo`, o `.limit(200)` do chat): funciona até o volume
cruzar. Na sonda eram 50 documentos e era instantâneo.

Isso **não revoga** a regra: o guardado continua sendo o XML CRU e a
interpretação continua DERIVADA. Mudou o MOMENTO — na ingestão, não a cada
clique. O que se perde: a correção só vale depois de `carbo_nfse_atualizar()`,
e por isso o `carbo_nfse_gravar_lote` o chama **quando grava algo** (o cron é
de 1 h e quase sempre volta vazio; recalcular à toa pegaria o lock por nada).

⚠️ **MATVIEW NÃO TEM RLS nem aceita `security_invoker`.** Grant ali é
vazamento direto pelo PostgREST — CNPJ, endereço e telefone de fornecedor para
o portal de lojas e o de licenciados, que usam a MESMA `profiles`. Por isso as
matviews não têm grant nenhum, e as views de leitura **rodam como DONO** e se
guardam no próprio `WHERE` com `carbo_e_time_interno()` — molde de
`carbo_usuarios_bloqueados` e `ml_accounts_public`. É o INVERSO do que valia
antes nesta mesma integração, e inverter sem entender reabre o furo.

⚠️ **E os `lateral` leem as MATVIEWS, não as views.** View sobre view faria a
guarda ser avaliada por linha — exatamente a reavaliação que causou o timeout.

⚠️ **Consequência prática: `carbo_nfse_visao` volta VAZIA no SQL Editor**, e
isso NÃO é defeito. O editor roda como `postgres`, sem JWT, então `auth.uid()`
é nulo e a guarda devolve false. Para conferir por lá, pergunte à matview
(`carbo_nfse_notas_mat`), que o editor lê como dono. Confundir isso com "a
integração quebrou" é meia hora perdida.

⚠️ **`refresh` SEM `concurrently`**: função plpgsql já é uma transação, e o
`concurrently` é recusado dentro de bloco transacional. O índice único existe
assim mesmo, para o dia em que valer chamar de fora de uma função.

⚠️ **O menu do Finanças tem DOIS lugares, igual ao do Ops** — e eu caí nessa no
mesmo dia em que escrevi a regra para o Ops. Rota nova precisa de
`src/lib/financasNav.ts` (ícone e rótulo) **e** da lista de grupos em
`src/components/Layout.tsx`, que é quem realmente monta o menu. Só o primeiro:
a tela existe, a rota responde, o build passa — e **ninguém a encontra**. Foi o
que aconteceu com a `/integracoes/nfse`.

⚠️ **PENDENTE:** a raiz (`controle`) tem `/admin/nfse` com importação MANUAL de
XML (`nfse_imports`). Agora há duas telas sobre nota de serviço, com conjuntos
diferentes — nenhuma com defeito, e é o caso conhecido de duas telas discordando
sobre o mesmo dado. Decidir qual manda antes que alguém feche um mês por uma.

### ⏸️ CarboVAPT emitir NFS-e pelo DPS — PAUSADO em 02/10/2026, e por quê
Pedido do dono do processo: *"os pedidos de carbovapt no sistema não são como os
de carbozé/carbopro… quando for carbovapt não deve ir para o rastreio de venda,
ele deve apenas gerar no carbohub finanças para gerar a nf, mas essa nf não é no
bling, é a nf do portal nacional"*, e depois, mais estreito: *"o botão emitir no
portal nacional mande todos os dados preenchidos que já estão no sistema para o
usuário apenas confirmar no portal nacional e emitir a nf, preciso disso apenas,
nada a mais / além de enviar o rodapé com o número da venda e nome do vendedor
para fazer o cruzamento"*.

**Pausado porque o gov.br está com erro e não está sendo possível emitir NF.**
Retomar com o serviço de pé — ver "o que falta medir" no fim.

```
supabase/functions/nfse-dps-teste/index.ts                     a sonda (JÁ NO AR)
supabase/migrations/20261040000000_chamar_a_sonda_do_dps_pelo_sql_editor.sql
                                                   como disparar pelo SQL Editor
```

⚠️ **A ORDEM DAS FASES FOI CORRIGIDA PELO DONO DO PROCESSO, e ele estava certo:**
*"não teríamos que validar se é possível a fase 4 antes de fazer o restante? pq
se o 4 não for possível, o 1 ao 3 é desnecessário"*. Assinar o DPS é a pergunta
BINÁRIA e barata; tela, botão e cruzamento só existem se ela der sim. Eu tinha
montado da ponta errada.

⚠️ **O que NÃO se mexe enquanto isso: o CarboZé funciona como está.** Eu li
*"meu sistema já funciona"* como se valesse para os dois e ele corrigiu — *"eu
falei que funciona para o carbozé… realmente o carbovapt não funciona como está,
pq como está não funciona, se não eu não ia fazer isso"*. As 6 vendas de serviço
(R$ 50.400) estão `conta_metrica = false` com `motivo_fora = aguardando_nf`,
esperando uma NF do **Bling** que nunca vai sair — a nota delas é NFS-e.

#### O que JÁ está medido, e não precisa ser remedido
1. **A forma do `infDPS` veio do GABARITO, não de manual.** O ADN embute o DPS
   ORIGINAL dentro da NFS-e que devolve, então o `carbo_nfse_dfe` já tinha um
   DPS que o Sistema Nacional ACEITOU, do nosso CNPJ, para o serviço certo.
   Dali: `cTribNac 140101`, `cNBS 120013110`, `cLocEmi 2408102` (Natal),
   `regTrib` do Simples (`opSimpNac 3 · regApTribSN 1 · regEspTrib 0`) e — o que
   eu jamais teria adivinhado — o bloco **`IBSCBS`** da reforma tributária, hoje
   obrigatório. Sem ele a rejeição seria por schema, sem dizer o que falta.
2. ⚠️ **O `Id` tem forma fixa**, confirmada contra nota real:
   `DPS + município(7) + tipoInscrição(1) + CNPJ(14) + série(5) + nDPS(15)`.
3. ⚠️ **`infoCompl/xInfComp` mora DENTRO de `<serv>`, depois de `<cServ>`** — e
   já é usado para o pedido do cliente (`"Pedido 4500787362"`) e texto de CPOM.
   O rodapé do cruzamento **ACRESCENTA**, nunca substitui.
4. ⚠️ **`ja_citam_o_pedido = 0` nas 353 notas nossas.** Nenhuma NFS-e emitida até
   hoje cita o número da venda — é por isso que o cruzamento precisa ser
   construído, e não descoberto.
5. ⚠️ **Série na faixa 00001–49999 (aplicativo próprio/API), NUNCA 90000.**
   Medido em 08/10/2026, no primeiro envio que chegou ao SEFIN: `E1235 … The
   value '90000' is invalid according to its datatype TSSerieDPS`. As faixas
   são por TIPO DE EMISSOR (50000–69999 móvel, 70000–79999 emissor web), e a
   série errada é recusada no ESQUEMA. A sonda usa a série **1**.
   Antes: **Série 90000, NÃO a 70000 do emissor web.** `nDPS` é sequencial POR SÉRIE:
   usar a mesma faria o nosso contador competir com o de quem digita no portal,
   e duas fontes incrementando o mesmo número é nota duplicada no pior caso.
6. ⚠️ **Eu quase construí a assinatura com os algoritmos do GOVERNO.** Medi
   `exc-c14n#WithComments` + `rsa-sha256` no XML devolvido — e aquilo é a
   assinatura **do ADN** (cert CN `APP10853.PRODUCAO.NFSE.GOV.BR`, SERPRO): ele
   REMOVE a do contribuinte e põe a dele. O manual do contribuinte pede c14n
   **INCLUSIVA** (`REC-xml-c14n-20010315`). **Medir a coisa certa e ler como se
   respondesse outra pergunta é o erro mais barato de cometer e o mais caro de
   descobrir.**
7. ⚠️ **O hash é a ÚNICA coisa que não consegui medir** — NF-e/CT-e usam SHA-1
   historicamente, o ADN usa SHA-256, os dois são plausíveis. Por isso `algo`
   é PARÂMETRO e a sonda testa os dois: quem responde é a rejeição, não a minha
   opinião.
8. **O XML é gerado JÁ CANÔNICO**, com o `xmlns` MATERIALIZADO no `infDPS`. Não
   existe C14N pronto no Deno e canonicalização genérica erra em silêncio
   (digest diferente, rejeição que não diz onde) — gerando eu o XML, a
   canonicalização vira quase identidade.

#### Os três erros de rede, em ordem, e o que cada um PROVOU
```
1  endpoint requires HTTP/1.1              o Deno negocia h2 por ALPN; o SEFIN só fala 1.1
2  Connection reset by peer (os error 104) depois de http1: true, http2: false
3  ← e é AQUI que paramos
```
⚠️ **O erro nº 1 provou QUATRO coisas funcionando**, e é por isso que ele vale
mais que um sucesso vago: a `etapa` foi `fetch` e não `assinar`, e o erro é de
PROTOCOLO e não de TLS. Logo a `NFSE_KEY_PEM` está em PKCS#8 e importou, o
`SignedInfo` foi assinado, o cliente mTLS subiu e o **handshake TLS COMPLETOU**
com `189.9.67.145:443` — certificado recusado teria vindo como erro de TLS.

⚠️ **E o nº 2 NÃO está interpretado — essa é a pendência.** `Connection reset`
tem TRÊS causas com a MESMA cara (certificado recusado · caminho que não existe
· corpo do POST) e agora uma QUARTA: **o gov estar fora**, que é o que foi
informado no mesmo dia. Chamar o reset de "a nossa assinatura está errada" seria
inventar resposta a partir de ausência — a doença do `Math.round` inventando
`×1`.

#### ⚠️ A minha consulta de conferência ENTERROU a resposta, e isso é lição
`select … from net._http_response order by created desc limit 4`, **sem filtro**,
trouxe os quatro crons de minuto (`kanban-n8n`, `whatsapp-meta`,
`bling2-auto-sync`) e a resposta da sonda nunca apareceu. Quatro `200` que não
tinham nada a ver com a pergunta. **Resposta plausível sobre a coisa errada é
pior que resposta nenhuma.** Hoje filtra pela URL, com `left join
net.http_request_queue` (a tabela de resposta não guarda a URL).

#### O que falta medir ao RETOMAR, e já está pronto para rodar
`{"diagnostico": true}` roda 12 casos numa chamada só, e o que os torna
mensuráveis são os CONTROLES — sem eles o reset não prova nada:
```
A  CONTROLE+   adn/contribuintes/DFe/0 GET com cert   ← o que JÁ funciona
B  CONTROLE-   o mesmo, SEM cert                      ← o par que isola
C/D/E          o host do DPS fala HTTP com o cert?
F/G/H          o POST que reseta: corpo cheio / {} / sem cert
I/J/K/L        variações de CAMINHO e de HOST
```
**A leitura não é "qual deu 200" — é o PADRÃO:**
```
A responde e C/F resetam      o cert está OK; é host, caminho ou corpo
A resetar também              é a rede do Supabase OU o gov fora — nada abaixo prova nada
H/E responder e F/C resetar   o servidor está RECUSANDO o nosso certificado
A e B iguais                  a leitura não exige mTLS, e A não serve de controle
```
⚠️ **Rode o diagnóstico ANTES de qualquer conclusão**, e com o gov de pé —
medição feita durante indisponibilidade mede a indisponibilidade.

#### Travas que NÃO se afrouxam
1. ⚠️ **DUAS travas independentes contra emitir de verdade:** a URL é a de
   produção restrita (a de produção fica **COMENTADA** no código, para
   descomentar ser gesto deliberado e não parâmetro passado por engano) e
   `tpAmb = 2` dentro do XML. `producao: true` no corpo é **RECUSADO**. **DPS
   aceito em produção É NOTA FISCAL COM NÚMERO**, que só se desfaz com
   cancelamento.
2. ⚠️ **A lista de hosts é FECHADA**, como na `nfse-nacional`, e não é zelo:
   esta função APRESENTA O CERTIFICADO A1 DA EMPRESA em cada requisição. Um
   `&host=` livre a transformaria num proxy que assina, no CNPJ da Carbo, contra
   qualquer servidor que alguém escolher. E só hosts de produção RESTRITA —
   sondar produção com o certificado é bater na porta de quem emite de verdade.
3. ⚠️ **`nDPS` DIFERENTE a cada tentativa.** Repetir o número faz o ADN recusar
   por DUPLICIDADE em vez de por assinatura — responderia a pergunta errada com
   cara de resposta. Já usados: 1, 2 (sha256/sha1), 3, 4, e 900 no diagnóstico.
4. **A sonda não entra em cron nenhum**, e não deve entrar.

#### ✅ O reset foi DESVENDADO em 08/10/2026 — e não era o gov.br nem a nossa nota
O `{"diagnostico": true}` rodou com o gov de pé e o padrão foi limpo: leitura do
ADN com cert 200 e sem cert recusada no TLS (controle válido); `sefin` raiz 403
e `/dps` 404 (o host responde); **todo `/SefinNacional/...` reseta, com e sem
cert, com e sem corpo**. Uma medição por fora (Actions, curl/OpenSSL, SEM cert
e sem segredo) mostrou o mecanismo:

```
/SefinNacional/*  →  HelloRequest  →  ClientHello  →  CertificateRequest
                     (IIS pede o certificado por RENEGOCIAÇÃO TLS 1.2)
TLS 1.3           →  reset já no ClientHello
```

⚠️ **O Deno (rustls) NÃO renegocia, por decisão de projeto** — daí o reset em
6–40 ms. O OpenSSL renegocia e chega ao 403 de "sem certificado". Não há flag
no Deno que resolva: o envio TEM de sair de um runtime com OpenSSL.

Por isso existe **`apps/financas/api/nfse-relay.js`** (função Node no Vercel do
Finanças, decidido pelo dono do processo em 08/10):
1. ⚠️ **Só TRANSPORTA.** Monta e assina continua na edge function; o relay
   recebe `dpsXmlGZipB64` pronto e devolve a resposta CRUA.
2. ⚠️ **Destino FIXO** (`/SefinNacional/nfse`, produção restrita; a de produção
   COMENTADA). Sem parâmetro de host: ele apresenta o certificado A1.
3. ⚠️ **O certificado mora em DOIS lugares** (Supabase e Vercel), e esse foi o
   custo aceito. `NFSE_RELAY_SECRET` nos dois; ausente FECHA (500), errado 401.
4. ⚠️ **`vercel.json` exclui `api/` do rewrite do SPA**, senão `/api/*` volta o
   `index.html` com 200 e a chamada "funciona" sem ter ido a lugar nenhum.
5. Testado localmente: o `https` do Node apresenta o certificado na
   renegociação (771 bytes contra 3 sem cert — o mesmo vazio que o curl mandou
   ao gov.br). ⚠️ Teste com servidor Node precisa de
   `SSL_OP_NO_SESSION_RESUMPTION_ON_RENEGOTIATION`, senão a renegociação vira
   retomada de sessão, sem `CertificateRequest`, e o teste não prova nada.
6. ⚠️ O caminho de emissão é **`/SefinNacional/nfse`** (POST), não
   `/sefinnacional/dps` — `/dps/{id}` é consulta.

#### ✅ EMITIU — 08/10/2026, 12:03, produção restrita
Os dois DPS de teste voltaram **201** com `chaveAcesso` e `nfseXmlGZipB64`:
`sha256` (nDPS 202610081) **e** `sha1` (202610082) — o SEFIN aceita os dois.
**Use `sha256`.** A pergunta binária da fase 4 está respondida: montar,
assinar e enviar pela API FUNCIONA, com o transporte pelo `nfse-relay`.

Tropeços do caminho, em ordem:
1. `E1235` série 90000 fora do `TSSerieDPS` → série **1**.
2. `E0014` "conjunto série/número já existe" — a homologação é COMPARTILHADA e
   alguém já tinha usado 1 e 2 na série 1 com o nosso CNPJ. ⚠️ Em produção o
   próximo número tem de vir de um CONTADOR NOSSO, e o `E0014` é a rede: ele
   recusa em vez de duplicar.
3. Segredos: o `.pfx` vira PEM com `openssl pkcs12 … | openssl x509` (cert) e
   `… -nocerts -nodes | openssl pkcs8 -topk8 -nocrypt` (chave). ⚠️ No Git Bash,
   colar várias linhas depois de um `read -rsp` faz a linha seguinte virar a
   senha — um comando por vez.

#### O plano B, se a assinatura não for viável
Mandar o DPS **pré-preenchido para o emissor web** em vez de assinar. É mais
perto do que foi pedido (*"apenas confirmar no portal nacional e emitir"*) e
**não exige a chave privada no servidor** — o que elimina o segredo mais
sensível do projeto de um caminho novo. Só não foi o caminho de partida porque
ninguém mediu se o emissor web aceita entrada pré-preenchida.

### NFS-e do CarboVAPT: a EMISSÃO pela tela (16/10/2026) — EM PRODUÇÃO
Finanças → Faturamento: pedido só de serviço (`soServico`, todo item
`kind = 'service'`) troca "Criar no Bling" por **"Emitir NFS-e"**, que abre a
confirmação com tudo pré-preenchido. Molde do DANFSe que o Finanças mandou
(nota 189, série 70000, emitida no emissor web).

```
supabase/migrations/20261096000000_nfse_emissao_carbovapt.sql
  carbo_nfse_emissoes            uma linha por TENTATIVA (sem policy de escrita)
  carbo_nfse_serie_contador      nDPS por (ambiente, série)
  carbo_nfse_emissao_preparar    a tela lê (Finanças: carbo_tem_app)
  carbo_nfse_emissao_reservar    SÓ service_role — reserva o número
  carbo_nfse_emissao_concluir    SÓ service_role — grava o desfecho
supabase/functions/_shared/nfseDps.ts    montar/assinar/gzip (PURO)
supabase/functions/nfse-emitir           chamada pelo navegador (com JWT)
apps/financas/src/components/faturamento/NfseEmitirDialog.tsx
apps/financas/src/hooks/useNfseEmissao.ts
```

1. ⚠️ **EM PRODUÇÃO desde 16/10/2026** (ok do dono do processo depois do teste
   na restrita: V2026100012, CPF, autorizada na 1ª tentativa). `AMBIENTE = 1`
   na função, o destino do `nfse-relay` é `sefin.nfse.gov.br`, e
   `NFSE_AMBIENTE_TELA` espelha isso na tela. Os TRÊS andam juntos; um sem o
   outro o SEFIN recusa (tpAmb ≠ ambiente). Nota de teste NÃO conta como NF do
   pedido (`nfseValida` exige ambiente 1).
   ⚠️ **O NÚMERO DA NFS-e é do PORTAL**, na sequência da empresa — a MESMA do
   emissor web (medido: série 70000 com NFS-e 80→195, 116 notas contínuas, de
   julho a 09/10). A série 2 numera só a DPS. "Não iniciar outra sequência"
   (pedido do dono do processo) já é como o portal funciona: não há o que
   configurar.
   ⚠️ A sonda `nfse-dps-teste` passou a cair na PRODUÇÃO pelo relay e manda
   tpAmb=2: o SEFIN recusa. Não use mais; teste novo exige o relay de volta à
   restrita.
2. ⚠️ **Série 2, contador NOSSO.** Medido: 00001 tem 170 notas (até 2169),
   70000 é o emissor web (194, até 410), 80000 tem 1. A API só aceita
   00001–49999. A 70000 "que falaram" é a do portal, e é por isso que não serve.
3. ⚠️ **Nome, documento e VALOR vêm do PEDIDO, lidos no servidor.** A tela
   edita endereço, fone, e-mail, descrição, competência e o indicador.
4. ⚠️ **`cIndOp` nasce VAZIO** — varia por serviço (050101–050104), e padrão
   por omissão é código errado que ninguém decidiu.
5. **O rodapé (`xInfComp`)**: `PEDIDO: V…. Vendedor: Nome.` + o pedido de
   compra do cliente quando houver. ⚠️ O PO foi para o rodapé, e NÃO para o
   `xPed`: a posição desse elemento no XSD não está medida, e é o texto que as
   notas antigas já usavam ("Pedido 4500787362"). Mudar depois de um teste
   na restrita, nunca antes.
6. **Descrição** = `SERVIÇO DE DESCARBONIZAÇÃO. CARBOVAPT. VEICULO: MODELO,
   ANO, PLACA.` a partir de `licenciados.os_vehicles` (pelo `descarb_os_id`).
   Vaga sem placa (o Carbox preenche NA EXECUÇÃO) fica de fora; sem nenhuma,
   sai `N VEÍCULOS.` e a tela avisa. Editável.
7. **Código IBGE** do tomador: ViaCEP (`ibge`) e, de reserva, a lista do IBGE
   por nome + UF com casamento ÚNICO. Não achou ⇒ campo vazio, nunca chute.
8. ⚠️ **`indeterminado` é estado, não erro.** Timeout, queda do relay, 5xx do
   SEFIN, 500 em HTML do Vercel: a nota PODE ter saído. O botão de emitir
   TRAVA e só se oferece "Reenviar com o MESMO número" — se a primeira emitiu,
   o SEFIN responde E0014 e a função diz isso em vez de criar a segunda.
   `enviando` parado há 5 min vira `indeterminado` (função caiu no meio).
   ⚠️ Só é `falha` (nada saiu) quando o RELAY diz, em JSON dele, que recusou
   antes de falar com o SEFIN.
9. ⚠️ **E0014 na RESTRITA avança o número** (até 8×): o ambiente é
   compartilhado e outros já usaram números com o nosso CNPJ. Em PRODUÇÃO
   nunca — lá E0014 significa que o número já virou nota.
10. ⚠️ **Uma nota viva por pedido em produção mora no BANCO** (índice único
    parcial), não no botão: duas abas passam pelo botão.
11. Testado: o XML do tomador CNPJ sai BYTE A BYTE igual ao da sonda que o
    SEFIN aceitou; assinatura conferida com `openssl dgst -verify`; os nove
    desfechos do relay simulados. ⚠️ O que NÃO foi testado é o SEFIN recebendo
    tomador CPF, fone e e-mail — é o primeiro teste na restrita.
11b. ⚠️ **A hora de emissão sai com 2 MINUTOS DE FOLGA** (23/12/2026). O portal
    recusa com **E0008** ("a data de emissão da DPS não pode ser posterior à
    data do seu processamento") quando a `dhEmi` passa do relógio DELE, e o
    relógio dele anda atrasado: medido pelo cabeçalho `Date`,
    `sefin.nfse.gov.br` estava 5–6 s atrás do nosso e do Google, e toda
    emissão de 22 e 23/12 foi recusada (V2026120056, DPS 2/10 a 2/16). Não era
    erro de quem emitia. `agoraBrasilia(folgaS)` (`FOLGA_EMISSAO_S = 120`), a
    hora é a de CADA tentativa, e E0008 ganha UMA tentativa a mais sozinha, com
    outro número e 15 min de folga (recusa limpa: nada saiu). Teste em
    `src/test/nfse/horaDeEmissao.test.ts`. ⚠️ Nos 2 primeiros minutos do dia a
    competência de hoje não cabe: a função pede para esperar.
12. ⚠️ **PENDENTE:** `carbo_vendas_metrica` ainda não conta venda CarboVAPT
    com NFS-e (elas seguem `aguardando_nf`). Republicar aquela view é a
    operação que já derrubou tela duas vezes — fica para depois da produção.
    A sonda `nfse-dps-teste` cumpriu o papel e pode sair do `dep`.

### TRÊS números no mesmo WABA — e a janela de 24 h é por PAR
Pedido do dono do processo em 02/10/2026: *"vou precisar colocar mais um número
aqui no Carbo atendimento que também é api oficial… vai haver um botão para
variar entre os números"*, e depois, com todas as letras: *"não pode se misturar
as conversas desse número com esse outro que já funciona"*.

```
98876-9187  CarboZé              serviço   1255756280958635  ativo
98174-7452  CarboZé Clube        recompra  1274076859132981  ativo
98175-8713  CarboZé Atendimento  carrinho  1347087218483622  DESLIGADO, não registrado
```

⭐ **Desde 26/11/2026 UM número dispara tudo** (`20261197`, dono do processo:
*"concentrar tudo em um só número"*): recompra e carrinho saem pelo CarboZé,
junto com os avisos do pedido. O Clube virou **CarboVAPT** (`funcao =
'carbovapt'`, caixa do outro produto) e o de carrinho virou **CarboZé SAC**
(`funcao = 'sac'`, dúvidas/ajuda/pós-venda) — os dois continuam ATIVOS, como
caixas. O que decide de onde sai a mensagem automática é
`carbo_msg_templates.numero_id`; nada no código roteia por `funcao`, e o nome
na tela é o `rotulo`. ⚠️ Régua no meio do caminho troca de número e segue: as
respostas casam (wa_id + número) com CADA envio. ⚠️ O risco ASSUMIDO: oferta
pelo número dos avisos — se a nota cair, a Meta corta o limite dele; a trava é
a `pausa_qualidade` (AMARELO) do CarboZé, que pausa só o comercial. ⚠️ O nome
que o cliente vê é o de exibição na Meta, não o `rotulo`.
⭐ **As conversas ANTIGAS dos dois foram trazidas para o CarboZé** (`20261200`,
`carbo_wa_trazer_conversas_antigas(corte, ensaio, limite)`, rodada pelo SQL
Editor com `supabase/consultas/conversas_antigas_para_o_carboze.sql`): a
conversa inteira vai quando nada dela aconteceu depois da troca, a janela com o
número antigo está fechada e não há agendada pendente. ⚠️ A JANELA não viaja (o
contato do CarboZé nasce sem `last_inbound_at`; a Meta recusaria o texto
livre). ⚠️ `numero_original` (mensagens e envios) guarda o número de verdade, e
as duas réguas casam a resposta por `coalesce(numero_original, numero_id)` —
resposta nova no número antigo continua parando a régua; ela cai na caixa
daquele número, só com a mensagem nova. ⚠️ Status/dono só viajam se o CarboZé
não tem linha própria nem pergunta do cliente pendente.

Mesmo WABA (`1777955220017913`) ⇒ **mesmo token, MESMO webhook**, e template
aprovado vale para os três. Quem separa no webhook é `metadata.phone_number_id`.

```
carbo_wa_numeros                       o CADASTRO (migração 20261041)
carbo_wa_mensagens.numero_id           por qual número NOSSO passou
carbo_msg_templates.numero_id          de qual número a ETAPA sai
apps/atendimento … useNumeros()        o seletor
```

1. ⚠️ **A JANELA DE 24 H É POR PAR** (nosso número ↔ cliente), e ela mora em
   `carbo_wa_contatos`, cuja PK era só `wa_id`. Com dois números vivos, o
   cliente que responde à OFERTA abriria no nosso banco a janela do número de
   SERVIÇO — e a tela ofereceria texto livre que a Meta recusa com **131047**,
   depois de a pessoa ter escrito a resposta inteira. As PKs de
   `carbo_wa_contatos`, `_atendimento`, `_resolvidas` viraram `(numero_id,
   wa_id)`, e a de `_conversa_tag`, `(numero_id, wa_id, tag_id)`.
2. ⚠️ **O `metadata` NUNCA foi gravado, e não dava para recuperar.** Ele fica no
   nível do `change.value`, não dentro da mensagem — medido: nulo nas **456**
   linhas, e as chaves presentes eram as da mensagem (`type`, `text`, `id`,
   `from`). O backfill por constante foi a única resposta honesta, e vale porque
   até 02/10/2026 só existia um número.
3. ⚠️ **A troca de chave e a troca de código NÃO cabem no mesmo momento.** O
   webhook gravava com `onConflict: "wa_id"`: trocar a PK antes do deploy quebra
   o upsert (e o que ele não grava existe só no celular do cliente); trocar o
   código antes do SQL aponta para um índice que não existe. A saída foi **a
   chave primeiro** — índice composto CONVIVENDO com a PK antiga, deploy, e só
   então o `drop constraint`.
   ⚠️ A janela em que a PK antiga ainda vivia era segura **só porque o Clube
   ainda não enviava nada**. Fazer isso depois de ligar a recompra seria perder
   mensagem de cliente.
4. ⚠️ **A CHAVE é o `phone_number_id` da META, nunca um uuid nosso**: é ele que
   chega no webhook e é ele que vai na URL de envio. Id sintético criaria uma
   segunda identidade com um mapa no meio para divergir.
5. ⚠️ **CADASTRO, nunca constante.** O id estava escrito em QUATRO edge
   functions (`whatsapp-meta`, `-responder`, `-midia`, `-agendadas`) com o mesmo
   `?? "1255756280958635"`. Hoje: a FILA decide no `whatsapp-meta`, a TELA nas
   duas do navegador, e a LINHA agendada na quarta.
   ⚠️ **A reserva ABRE, não fecha** — o INVERSO do `CRON_SECRET`. Lá a ausência
   trava porque o segredo é portaria; aqui "fechar" é não responder cliente por
   causa de um campo novo do front, ou parar o aviso de entrega por uma coluna
   nova. Quem FECHA sem número é o cadastro (`n.ativo` no `WHERE` da fila).
6. ⚠️ **`ativo` nasce FALSE e `registrado` é separado dele.** O número de
   carrinho está conectado e NÃO registrado na Cloud API, e enviar por número
   não registrado falha com erro genérico da Graph API — que manda procurar no
   lugar errado. "Não registrei" e "registrei e não quero usar" são respostas
   diferentes: a lição dos TRÊS estados de `e_online`.
   Índice único **parcial** em `funcao` (só onde `ativo`): dois ativos para a
   mesma função fariam o roteamento escolher por acaso.
7. ⚠️ **Duas coisas que só apareceram no `pg_get_viewdef`**, e que eu teria
   quebrado calado:
   - a `carbo_wa_conversas` casava o contato por `wa_id` — passou a casar pelo
     PAR, senão traria o nome e a janela do outro número;
   - o vínculo **aproximado** ("o último aviso enviado a este número") passou a
     exigir o MESMO número nosso. Sem isso, uma resposta no Clube seria ligada
     ao pedido anunciado pelo SERVIÇO — aproximação que atravessa canal e se
     passa por certeza.
8. ⚠️ **E a `carbo_wa_agendadas_fila` ia DUPLICAR mensagem.** Ela fazia `left
   join carbo_wa_contatos on c.wa_id = a.wa_id`; com a PK composta isso casa
   DUAS linhas quando a mesma pessoa escreve para dois números, a view devolve a
   agendada duas vezes e o cliente recebe duas vezes. Invisível até o Clube
   receber a primeira resposta de quem já falou com o serviço.
9. **Na TELA, a caixa é de UM número só**, e o seletor escolhe qual — assim o
   `wa_id` volta a ser único dentro da caixa e o `agruparConversas` não mudou.
   ⚠️ **AS QUATRO consultas** filtram pelo mesmo número; filtrar só a primeira
   traz a janela, o status e as etiquetas do outro número — o "balde de sobra"
   do `carbohub-produtos`. ⚠️ `numeroId` nulo **não é "todos"**: é "ainda não
   escolheu", e o hook tem `enabled`.
   ⚠️ **Trocar de número FECHA a conversa aberta**: `?de=` é um `wa_id`, e o
   mesmo `wa_id` no outro número é outra conversa.
10. ⚠️ **Cadastro vazio não pode virar tela branca.** `carbo_wa_numeros` é
   guardada por `carbo_e_time_interno()` e devolve ZERO linhas, sem erro, para
   quem está fora — e com o `enabled` a tela ficaria vazia para sempre. Por isso
   há um aviso explícito dizendo que o problema é o acesso, não a caixa. Mesmo
   sintoma da `bling2_esteira` "travada na primeira coluna".
11. **O seletor só aparece com DOIS ou mais**, e mostra TODOS — "qual caixa
   estou vendo?" e "quais caixas existem?" são a mesma pergunta para quem
   atende. A cor vem do cadastro, não de um mapa na tela.

### QUATRO números e DUAS contas: o Grupo Carbo (29/11/2026, `20261207`)
`973490422516674` · (11) 4000-2112 · "Grupo Carbo" · `funcao = 'descarbonizacao'`
(agendamento, confirmação e pós-atendimento) · WABA **865968932866347**
(Carboflix), compartilhada com o portfólio Carbozé. Mesmo app, token e webhook.
```
carbo_wa_numeros.waba_id      a conta de cada número (os três antigos: 1777955220017913)
carbo_wa_modelos_meta         que modelo existe em que conta (o CATÁLOGO)
carbo_wa_modelo_cabe(n, m)    nulo = pode; texto = por que não
whatsapp-meta?modelos=1       relê da Meta os modelos de cada conta
whatsapp-meta?teste=&modelo=&numero_id=   manda um modelo SEM variável por nome
supabase/consultas/numero_grupo_carbo_teste.sql
```
1. ⚠️ **Modelo pertence à CONTA**: os 11 da Carboflix (confirm, pos, promo1…)
   só saem pelo Grupo Carbo; os da CarboZé (pedido_*, carboze_recompra_*,
   carrinho_lembrete_*, retomada_atendimento) só pelos outros três. A fila,
   o teste e o "retomar atendimento" perguntam ao banco ANTES da Meta: na fila
   o errado fica `pendente` com "modelo de outra conta: …" (corrigir o cadastro
   da etapa o solta), no `whatsapp-responder` é 409 `modelo_de_outra_conta`.
2. ⚠️ **Conta com catálogo é ESTRITA; conta vazia não é julgada.** O catálogo
   nasceu com os 11 e com o que o sistema JÁ usava da CarboZé (etapas,
   retomada, `hello_world` en_US). Modelo que o catálogo não conhece é
   procurado na Meta UMA vez pela fila e entra sozinho — modelo novo não fica
   preso esperando o `?modelos=1`.
3. ⚠️ **`hello_world` existe nas DUAS contas**: o status de modelo do webhook
   passou a valer pela conta do evento (`entry.id` →
   `carbo_wa_modelo_status`), nunca só pelo nome.
4. O webhook já separava por `metadata.phone_number_id`: o número novo ganha
   caixa própria em Conversas (barra lateral) por estar ATIVO no cadastro, e
   nenhuma etapa automática aponta para ele.
5. ⚠️ Erro de permissão do token na conta nova (code 200/10, "does not have
   permission", "Object … does not exist") volta com `como_resolver`: atribuir
   a WABA ao usuário do sistema no portfólio Carbozé (Adicionar ativos →
   Contas do WhatsApp). Não é token novo.

### A recompra pela Meta — o que segura, e o que o número REALMENTE é
`recompra` saiu da Evolution e passou a sair pela Cloud API, pelo Clube, com o
`recompra_lembrete` (MARKETING, aprovado, variável `primeiro_nome`).

⚠️ **SÃO TRÊS NÚMEROS DIFERENTES, e planejar pelo primeiro é planejar por um que
não vai acontecer** (medido em 02/10/2026):

```
361  o que a Esteira mostra em "Hora de ofertar"
268  quem tem TELEFONE e ainda não recebeu — os ~93 que faltam são o
     "91 sem telefone" do próprio cabeçalho da Esteira, quase todo ML
  0  o que sairia ligando só o `ativo`
```

⚠️ **Ligar o `ativo` sozinho NÃO MANDA NADA**, e a tela diria "ligado" com a
fila vazia. São DOIS interruptores:

```sql
update public.carbo_msg_templates
   set liberar_anteriores = true, ativo = true
 where etapa = 'recompra';
```

1. ⚠️ **`liberar_anteriores` existe porque o marco zero exclui os 268 PARA
   SEMPRE.** O corte de 21/09 foi posto pela `20261016` para a fila travada não
   disparar de uma vez; o efeito colateral — excluir quem foi entregue antes —
   foi **herdado, nunca decidido**. A régua conta 30 dias da ENTREGA, e as 268
   entregas são de 30/06 a 02/09.
2. ⚠️ **O `teto_diario` foi uma hipótese minha que o DADO desmentiu.** Eu pus 40
   raciocinando que número novo começa no patamar de 250 da Meta e que 268 não
   caberia. O painel mostra **2.000/24 h** — e esse número estava a um clique no
   WhatsApp Manager. *Limiar se MEDE, não se supõe*, de novo.
   Hoje `teto_diario` é **null** na recompra. Ele continua existindo porque é a
   trava certa quando o patamar for o problema.
3. ⚠️ **A JANELA DE HORÁRIO não existia, e o dono do processo a expôs sem
   querer:** *"hoje é sexta 16h, o expediente encerra 17h… não posso disparar
   nada agora"*. Nada impedia a fila de disparar no sábado ou às 3h da manhã.
   `hora_inicio`/`hora_fim`/`dias_uteis` em `carbo_msg_templates`; recompra 9–18
   em dias úteis, carrinho 8–22 **sem** `dias_uteis` (carrinho abandonado no
   sábado é quando a loja vende).
   ⚠️ **A janela ATRASA, NUNCA PULA**: a fila é view do estado ATUAL e só ganha
   linha em `carbo_msg_envios` quando o envio acontece — quem não sai às 3h
   continua elegível às 9h. Ninguém é perdido.
   ⚠️ **As SEIS da esteira ficam SEM janela**, de propósito: "saiu para entrega"
   às 20h é serviço e é esperado; segurá-lo até as 9h é pior que mandá-lo. A
   janela é para o COMERCIAL, onde falar é uma ESCOLHA — mesma separação do
   teto.
4. ⚠️ **A oferta NÃO TEM LINK.** Ela termina em *"Bora repor?"*, e quem manda o
   link é uma PESSOA, dentro da janela de 24 h. Por isso a tela do Clube tinha
   de existir ANTES do envio — foi exatamente a condição que o dono do processo
   impôs: *"só podemos enviar as mensagens aos clientes quando essa tela estiver
   disponível, pois precisaremos ver as respostas"*. 268 ofertas são até 268
   conversas para responder, e cliente que respondeu "bora" e foi ignorado é
   pior que cliente não contactado.
5. ⚠️ **Template enviado NÃO abre a janela de 24 h** — quem abre é o CLIENTE
   respondendo. Então a conversa não aparece na tela só por ter sido enviada.
   Isso confunde no primeiro teste e precisa ser dito antes, não depois.
6. **`&etapa=` no `whatsapp-meta` manda a mensagem DE VERDADE para um número.**
   `hello_world` não serve para treinar: o time precisa ver o que o cliente vê.
   Ele passa pelo `montarPayload` real, então também testa variável nomeada,
   `fallback` e idioma — **teste que usa outro caminho prova o caminho errado**.
   ⚠️ A trava continua forte: só template que existe em `carbo_msg_templates` E
   está `APPROVED`. Mesmo com o segredo, o mais que se consegue é mandar uma
   mensagem NOSSA, já aprovada, para um número por vez.
   ⚠️ E o número sai do CADASTRO da etapa, não do `&numero_id=`: o treino tem de
   acontecer na MESMA caixa da operação.
   ✅ Conferido em 02/10/2026 às 16:22 — a oferta chegou pelo Clube com o
   `primeiro_nome` resolvido, antes de qualquer cliente real.
7. ⚠️ **Prove que um número novo FALA antes de ligar a etapa dele**
   (`?teste=<fone>&numero_id=<id>`, que manda `hello_world`). Sem isso, a
   primeira mensagem por um número novo é uma oferta real para um cliente real —
   e descobrir ali que ele não está registrado é descobrir tarde.

### ⚠️ A conversa nasce no ENVIO — mas a janela só abre quando o cliente escreve
Duas coisas que parecem uma, e confundi-las faz alguém achar que a tela quebrou.
Pergunta literal do dono do processo em 02/10/2026: *"espero que para os
clientes de verdade fique assim também, e não precise que eles respondam para
abrir a conversa"*.

```
a CONVERSA aparece   no instante do ENVIO     — e o balão da oferta junto
a JANELA de 24 h     só com a mensagem DELE   — a nossa NUNCA abre
```

Conferido no código, não suposto: o envio real grava em `carbo_msg_envios` com
`wamid`, `wa_id` e `numero_id`, e é o **segundo ramo** da `carbo_wa_conversas`
que lê dali. E o NOME também aparece — `agruparConversas` usa
`cliente_pedido ?? nome_whatsapp`, e `cliente_pedido` vem do pedido na esteira,
existindo muito antes de a pessoa escrever. A lista não vira "268 números
soltos".

⚠️ **Consequência para o TREINAMENTO, e ela precisa ser a primeira frase:** no
segundo seguinte ao disparo a tela tem 268 conversas **sem campo de resposta** —
e isso está CERTO. O campo some de propósito, porque a Meta recusa texto livre
com 131047 e deixá-lo ali faria a pessoa escrever a resposta inteira antes de
descobrir. O time **não responde a oferta**: ele espera. O trabalho começa
quando o cliente escreve.

⚠️ **A conta que prova que a tela não está mentindo por omissão**, e vale rodar
depois de ligar — os dois têm de BATER:

```sql
select count(*) from public.carbo_msg_envios
where etapa = 'recompra' and status in ('enviado','entregue','lido');

select count(distinct wa_id) from public.carbo_wa_conversas
where numero_id = '1274076859132981';
```

Ofertas subindo e conversas não = `wa_id` ou `numero_id` faltando no registro do
envio. ⚠️ Antes de ligar eles **não** batem de propósito (0 × 1): o modo de teste
grava em `carbo_wa_mensagens`, não no ledger.

### ⚠️ `&etapa=` — o teste manda a mensagem REAL, e os TRÊS erros que ele custou
`whatsapp-meta?teste=<fone>&etapa=<etapa>&nome=<nome>` manda o template de
verdade para UM número, pelo `montarPayload` da produção. Existe porque
`hello_world` não treina ninguém: o time precisa ver o que o CLIENTE vê.

⚠️ **Ele grava em `carbo_wa_mensagens`, NUNCA em `carbo_msg_envios`.** A PK
daquela é `(bling_id, etapa)` — *"uma mensagem por etapa por pedido, para
sempre"* — então o teste precisaria inventar um `bling_id`, e o inventado
**bloquearia o envio real daquele pedido** depois. Teste que consome a vaga do
que ele testa é pior que teste nenhum.
⚠️ Custo aceito: no teste o rótulo fica "aviso automático" sem o nome da etapa,
porque a etapa vem do ledger. No envio real sai `automático · recompra`.

**Os três erros, em ordem, e o terceiro escondia o segundo:**

1. **O balão não aparecia.** O modo mandava pelo Graph e não registrava em lugar
   nenhum — a conversa abria com a RESPOSTA do cliente e sem a oferta que a
   provocou. Treinar numa conversa a que falta o que NÓS dissemos é treinar para
   ler pela metade.
2. ⚠️ **O balão saiu VAZIO: `texto` não estava no `select`.** Eu fiz a função
   passar a LER `tpl.texto` e não acrescentei a coluna à consulta. Veio
   `undefined`, virou `""`, e a substituição das variáveis rodou sobre nada.
   **Campo que a função passou a ler tem de atravessar o `select`** — a mesma
   família do `map` do `Vendas.tsx` que descartava `discount_amount`.
3. ⚠️ **`sobre_a_etapa` NÃO É COLUNA de `carbo_wa_mensagens`** — ela é DERIVADA
   na `carbo_wa_conversas`, a partir de `carbo_msg_envios` pelos `lateral`. Eu a
   pus no `insert` achando que era coluna, e **o custo não foi o `42703`: foi o
   silêncio.** O insert falhava, o `console.error` engolia, a função devolvia
   `ok: true` e o balão simplesmente não era gravado — com tudo parecendo certo.
   Supor coluna é perguntar à migração em vez de ao banco; `console.error`
   sozinho é o `catch` vazio do `sfxVenda` outra vez.

Hoje as duas falhas APARECEM na resposta: texto vazio RECUSA dizendo o que
preencher, e falha de gravação volta `ok: false` com a frase que importa — *a
mensagem já foi para o cliente e quem ficou sem ela foi a tela*.

### ⏸️ Recompra: pronta e DESLIGADA — o que rodar na segunda
Decisão do dono do processo em 02/10/2026 (sexta, 16h): *"update só segunda"*.
Tudo configurado, **nada enviando**.

```
recompra  meta · 1274076859132981 · recompra_lembrete · APPROVED
          teto_diario NULL · 9–18 · dias_uteis · ativo FALSE
```

**O interruptor, com o time na mesa:**

```sql
update public.carbo_msg_templates
   set liberar_anteriores = true, ativo = true
 where etapa = 'recompra';
```

⚠️ **São DOIS, e ligar só o `ativo` manda ZERO** — o marco zero de 21/09 exclui
as 268 entregas de 30/06 a 02/09. Isso já está na seção acima e se repete aqui
porque é o erro que vai acontecer se alguém ligar com pressa.

Saem **268**, do mais antigo primeiro (Kristel SOUZA, entregue 30/06), ~20 por
rodada de 1 min ⇒ cerca de 15 minutos.

⚠️ **Rodar num sábado não manda nada** e a fila espera segunda: `dias_uteis` com
9–18. A janela ATRASA, NUNCA PULA.

⚠️ **E alguém precisa atender.** A oferta termina em *"Bora repor?"* sem link —
quem manda o link é uma pessoa, dentro da janela de 24 h.

### Recompra vira RÉGUA DE 7 DIAS, em dois fluxos (19/11/2026)
Pedido do dono do processo com o PDF "CarboZé · Recompra no WhatsApp": 14
templates MARKETING (Sachês e Frascos, Dia 1 a Dia 7), textos EXATOS do PDF.
Fonte única dos textos: `docs/whatsapp/recompra/textos.mjs` (`gerar.mjs` produz o
JSON da Meta, o prompt de cadastro e o espelho do banco; ver o README da pasta).

```
carbo_recompra_fluxos           CADASTRO: frasco (45 dias, padrão) · sache (30 dias)
carbo_recompra_base.fluxo       sai dos ITENS do pedido no Bling (gatilho no insert)
carbo_recompra_pipeline         coluna ganha dia_1…dia_7; + fluxo, passo, d1_em, dia_da_regua
carbo_recompra_devido           o passo que sai HOJE (um por pedido) — a fila lê daqui
carbo_recompra_definir_link     o link da Payt de cada fluxo (reserva de {{link_checkout}})
carbo_wa_optout_automatico()    "parar"/"sair"/"não quero mais" e o 131050 → não contatar
supabase/migrations/20261177000000_recompra_regua_de_7_dias.sql
supabase/consultas/recompra_7_dias.sql   conferir, cadastrar os links, ligar
```

1. ⚠️ **Dia 6 e Dia 7 têm dia FIXO** (N = 5 e 6 desde o Dia 1, data de Brasília);
   2 a 5 escorregam quando a Meta devolve 131049 (reenvio no dia seguinte: a
   fila aceita de novo o `falhou` 131049 de um dia ANTERIOR). O que não couber
   antes do Dia 6 não sai. Um passo por dia; do Dia 2 em diante, a partir da HORA
   em que o Dia 1 saiu. Sem `dias_uteis` (são 7 dias seguidos), janela 9–18.
2. ⚠️ **Enquanto o Dia 1 de um fluxo não está ligado E APPROVED, o passo 1 sai
   como a oferta ANTIGA (`recompra`)** — a troca não deixa buraco. Ligou o Dia 1
   novo, a antiga para sozinha para aquele fluxo.
3. ⚠️ **Marco zero da régua nova**: `carbo_recompra_config.inicio_regua_7`
   (nasceu dois dias antes da migração). Pedido cuja entrada (entrega + 30/45) é
   anterior vai para "Sem retorno" e não recebe nada — sem isso, ligar mandaria
   o Dia 1 a todo o estoque de "Hora de ofertar". Voltar a data é decisão.
4. ⚠️ **Sem o link, a fila SEGURA** (`link_checkout` sem `fallback` =
   obrigatório, "esperando: link_checkout"). Nunca sai mensagem sem link.
5. **Param a régua**: recompra (robô, pelo CPF no Bling), compra na loja
   (`ecommerce_orders` pago, mesmo telefone, depois do Dia 1 — "sai na hora",
   antes do Bling), carrinho aberto do mesmo telefone (PAUSA,
   `pausa_carrinho_dias` = 4) e "não contatar". ⚠️ As chaves de telefone dessas
   travas vêm PRÉ-AGRUPADAS em CTE materializado: comparando linha a linha, o
   teste a 100× foi a 7,9 s (laço aninhado); agrupado, a fila inteira 0,36 s.
6. ⚠️ **"Pediu para parar" só conta a mensagem INTEIRA** ("parar", "sair",
   "não quero mais", "me tira da lista"…, `carbo_wa_texto_pede_parar`); "pode
   parar de mandar o boleto?" não conta. Desmarcar à mão vale contra mensagem
   antiga; pedido NOVO marca de novo. Cron `wa-optout-automatico-10min`.
7. ⚠️ **O `whatsapp-meta` trava a mesma PESSOA só no que COMEÇA uma régua**
   (`recompra` ou um Dia 1) e só olhando 10 dias. Antes olhava a vida inteira:
   quem recebeu oferta em outubro nunca mais entrava, nem depois de comprar de
   novo ("comprou: reinicia o gatilho").
8. A troca na `carbo_msg_fila` é no TEXTO VIVO com trava (o viewdef escreve
   `'recompra'::text AS text,` — o primeiro teste local abortou por isso, que é
   o comportamento certo). Teste: `docs/whatsapp/recompra/teste-local/rodar.sh`
   (55 cenários com a 20261178, cada migração aplicada duas vezes).
9. A tela: Esteira (admin·mkt·atendimento, idêntica) com Hora do Dia 1 · Dia 1…7
   · Recomprou · Sem retorno, chip do kit e "dia N de 7" no card; Mensagens ao
   cliente lista os 14 na aba Recompra; Conversas nomeia a etapa.
10. ⭐ **O cliente RESPONDEU ⇒ a régua PARA** (`20261178`, pedido do dono do
   processo: "independente do que seja a resposta, para não spamar"). Qualquer
   mensagem do cliente depois do 1º envio, casada por IDENTIDADE (o `wa_id`
   devolvido pela Meta + o mesmo `numero_id`), vai para
   `carbo_recompra_respostas` (cron `recompra-respostas-1min`, SQL puro). A
   pipeline põe o pedido em `respondeu` por 7 dias e depois em `sem_retorno`
   (na tela: **"Não comprou"**); recomprar vence os dois. Quem PARA é a própria
   pipeline (a `devido` só tira passo de `ofertar`/`dia_N`) — sem linha
   `ignorado`, ao contrário do carrinho. O card mostra "respondeu há Xh · abrir
   conversa". ⚠️ A migração só reescreve a view se a viva for EXATAMENTE a da
   20261177 (compara `pg_get_viewdef` com uma cópia criada na hora); senão
   aborta. Volta: desligar o cron e esvaziar a tabela.
   E o rodapé "Zé, do CarboZé 💚" SAIU dos 14 (dono do processo): `textos.mjs`
   não tem mais `RODAPE`, e a 20261178 corta o espelho no banco. O envio nunca
   o mandou — quem mostra rodapé é o template cadastrado na Meta.
11. ⭐ **A NOTA do número na Meta PAUSA o comercial** (`20261179`, pedido do
   dono do processo: "garantir a qualidade do número"). O `whatsapp-meta` relê
   a cada 15 min o `quality_rating` de cada número ativo e grava em
   `carbo_wa_numeros` (`carbo_wa_qualidade_registrar`, histórico em
   `carbo_wa_qualidade_hist`). Nota em `pausa_qualidade` ou pior (padrão
   AMARELO) ⇒ recompra e carrinho DAQUELE número esperam na fila, sem gravar
   nada, até a nota voltar; os avisos do pedido seguem. `comercial_pausado` é a
   pausa MANUAL. Cada troca de nota avisa SÓ o TI (tipos do vigia da esteira,
   sem tipo novo). Regra pura em `_shared/metaQualidade.ts` (testada).
   ⚠️ Leitura que FALHA não pausa (fica em `qualidade_erro`): fechar ali
   pararia a régua calada toda vez que o token não lesse a nota.
   ⚠️ Dias 1–5 escorregam com a pausa; Dia 6 e 7 têm dia FIXO e o que não
   couber não sai.
   **Conferir os modelos**: `whatsapp-meta?conferir=1[&etapa=recompra_]` lê
   cada modelo APROVADO na Meta e compara com o que o envio manda (status,
   idioma, variáveis nomeadas × por número, cabeçalho, botão, rodapé, espelho)
   — não envia nada. Blocos prontos em
   `supabase/consultas/whatsapp_qualidade_e_modelos.sql` (conferência, nota
   dos números, teste real no próprio celular, quando frasco/sachê entram,
   pausa manual). Teste do banco: `docs/whatsapp/recompra/teste-local/qualidade.sql`.

### Disparos de WhatsApp — campanha para um PÚBLICO, pela tela (22/12/2026, `20261299`)
Pedido do dono do processo: tela no Admin para escolher um modelo aprovado na
Meta, o público (carrinho abandonado não recuperado, clientes, recompra),
testar no próprio celular e disparar; o que sai aparece nas Conversas.
`admin…/ecommerce/disparos` (`pages/Disparos.tsx`, `hooks/useDisparos.ts`,
`lib/disparos.ts`; `?novo=1`, `?disparo=<id>`), função `whatsapp-disparo`,
regras puras em `_shared/disparoRegra.ts` (teste `src/test/disparos/`),
conferir em `supabase/consultas/disparos_whatsapp.sql`.
```
carbo_campanhas                   o disparo (rascunho → enviando → pausado/concluido/cancelado)
carbo_campanha_destinatarios      a FOTO do público: uma linha por PESSOA (carbo_fone_chave)
carbo_campanha_publico_base       quem é cada público (só Nuvemshop e PayT)
carbo_campanha_previa/_criar/_acao/_lista/_detalhe/_pessoas   a tela (guarda carbo_admin)
carbo_campanha_pegar/_registrar/_devolver                     o robô (só service role)
cron `whatsapp-disparo-1min`      só chama a função quando há disparo `enviando`
```
1. ⚠️ **Tabelas PRÓPRIAS, nunca `carbo_msg_envios`/`carbo_msg_fila`.** A campanha
   é por pessoa, não por pedido; etapa nova no CHECK e `bling_id` inventado
   seriam lidos como pedido pela fila, pela Esteira e pelas Conversas. O
   disparo pontual da `20261194` (lista dada pelo time) continua como é.
2. **Nada dispara sozinho**: criar grava o RASCUNHO com a foto do público; só o
   "Iniciar" (confirmação com o tamanho da lista, conferido no banco) envia.
3. **O balão** vai para `carbo_wa_mensagens` como aviso automático (saída,
   `template`, sem autor, `payload.automatico = 'campanha'`): não é resposta de
   gente e a conversa fica nas quietas até o cliente escrever. Entregue, lido e
   falhou chegam pelo webhook de sempre (`carbo_msg_status_meta`, pelo wamid) —
   os números do disparo aberto leem de lá.
4. **Travas**: "não contatar" na criação E antes de cada rodada; número com a
   nota caindo ou `comercial_pausado` ESPERA (`comercialPausado`, a regra da
   fila); janela 8h–21h de Brasília (`hora_inicio`/`hora_fim`); erro do
   DISPARO (modelo, token, conta — `classificarEnvio`) pausa sozinho e devolve
   a leva; a Meta recusando ≥ 60% das últimas 100 (≥ 50 medidas) pausa sozinho;
   pego e não registrado em 10 min vira `falhou` (indeterminado), nunca reenvia;
   15 recusas SEGUIDAS da Meta com o mesmo código, sem envio aceito no meio,
   pausam o disparo (código que `classificarEnvio` não conhece não queima a lista).
5. ⚠️ **Quem responde a um disparo NÃO recebe o "fale com o SAC"**: a
   `carbo_wa_redirecionar_decidir` ganhou `carbo_campanha_ofertou(...)` (troca
   no texto vivo; não bateu ⇒ `carbo_migracao_log` 20261299 com ok = false, e a
   resposta ao disparo recebe o aviso do SAC e é resolvida sozinha).
6. ⚠️ **Só modelo com variável no CORPO** (`suporteDoModelo`): cabeçalho com
   vídeo/documento ou variável e botão de link variável aparecem desabilitados
   com o motivo. **Cabeçalho de IMAGEM sai** (31/12/2026): o disparo manda a
   MESMA imagem aprovada com o modelo (`imagemDoCabecalho` = o exemplo que a
   Meta guarda; `imagemDoModelo` relê o modelo na hora, sobe a imagem ao número
   e manda o id; se subir falhar, manda o endereço). Sem imagem o disparo PARA
   (a Meta recusaria a lista inteira). Trocar a imagem = modelo novo.
   Lista dada à mão (sorteio, aviso a poucos): `publico = 'lista'`, criada por
   SQL (`supabase/consultas/disparo_para_lista.sql`), sai pelo mesmo robô. As variáveis do corpo têm de bater com as dadas (`criar` recusa:
   é o 132000). Origem = primeiro nome, nome ou texto fixo (o fixo é o
   `fallback` de uma origem que não existe, formato do `montarPayload`).
7. ⚠️ A lista de modelos é lida da Meta AGORA e regrava o catálogo
   (`carbo_wa_modelos_meta_gravar`): é o que faz modelo aprovado há pouco
   passar no `carbo_wa_modelo_cabe`.
8. Público novo: `carbo_campanha_publico_base` (+ a lista de ids nas funções
   `_previa`/`_criar`) **e** `PUBLICOS` em `lib/disparos.ts`. Cada cruzamento
   por IGUALDADE (telefone, e-mail), nunca `OR` num join.
8b. **Ritmo e reenvio** (`20261300`, mesmo dia, depois do 1º teste): `por_minuto`
   padrão 300, teto 600 (a tela espelha em `RITMO_PADRAO`/`RITMO_MAXIMO`). O
   que protege o número não é a lentidão: a PRIMEIRA leva de cada disparo é de
   100 e a pausa automática olha o que saiu há mais de 45 s. "Reenviar"
   (`carbo_campanha_acao(id, 'reenviar')`) devolve à fila só o 131049 (limite
   de marketing por pessoa) de dia ANTERIOR, no máximo 2 vezes por pessoa
   (`reenvios`), e põe o disparo de volta em `enviando`. O botão do formulário
   é "Salvar rascunho": salvar nunca envia.
8c. **O disparo aberto não despeja a lista** (`20261302`, queixa do dono do
   processo: 50 pessoas na tela e mensagem longa obrigavam a rolar): resumo,
   mensagem recolhida ("Ver a mensagem inteira") e as PESSOAS só abrem ao
   clicar numa situação (as pílulas levam a contagem) ou buscar (nome, ou
   telefone com 4+ dígitos, `p_busca`), 10 por página; "Planilha" baixa todas
   as do filtro (`lerTodasAsPessoas`, páginas de 200). ⚠️ `p_busca` é
   assinatura nova: a de 4 argumentos foi APAGADA; o hook cai nela sem a busca
   se a migração ainda não chegou (PGRST202).
8d. **Modelos pela tela** (aba "Modelos", `?aba=modelos`;
   `components/disparos/ModelosDaMeta.tsx`; documento do dono do processo de
   22/12/2026): lista TODOS os modelos da conta do número, lidos da Meta na
   hora (situação, motivo da recusa e qualidade vêm numa leitura à parte, que
   pode faltar), com busca, filtros por situação e categoria, prévia,
   **Testar** (aprovado: celular + valor de cada variável), **Duplicar** e
   **Novo modelo**: cabeçalho de texto, corpo com `{{1}}`… ("Inserir variável"
   numera sozinho), exemplo e "o que é" de cada variável, rodapé e botões
   FIXOS (resposta rápida, link, telefone), com contadores, prévia em balão e
   a lista de erros antes de enviar (`whatsapp-disparo` `criar_modelo`,
   `allow_category_change: false`).
   ⚠️ **`modeloMeta.ts` é IDÊNTICO em `supabase/functions/_shared/` e em
   `apps/admin/src/lib/`** (sem imports; o teste compara os dois): mudou um,
   copie o outro. `example.body_text` é lista de LISTAS.
   ⚠️ **O que é cada variável** fica em `carbo_wa_modelos_meta.variaveis`
   (`20261304`; a releitura da Meta não toca a coluna) e o "Novo disparo" já
   chega com a origem (`variaveisIniciais(nomes, origens)`).
   ⚠️ Enquanto houver modelo em análise a aba relê de minuto em minuto; o
   webhook (`carbo_wa_modelo_status`) segue atualizando o catálogo. Não há
   aviso no sininho.
   ⚠️ FORA, de propósito: cabeçalho com mídia e variável em cabeçalho/botão (o
   disparo não monta esses parâmetros — `suporteDoModelo`), EDITAR e EXCLUIR
   modelo (excluir um modelo que a fila usa derrubaria os avisos do pedido;
   só com trava contra `carbo_msg_templates`/`carbo_wa_modelos_atendimento`).
8e. **Custo e resultado do disparo** (`20261306`, pedido do dono do processo
   depois do 1º disparo: 1.564 pessoas, 88% entregues): bloco no disparo
   aberto (`components/disparos/ResultadoDoDisparo.tsx`, `?janela=1|3|7|15|30`).
   `carbo_campanha_resultado(p_id, p_dias)` (jsonb, guarda `carbo_admin`):
   base = quem RECEBEU (entregue ou lido); compra = pedido PAGO na loja própria
   (Nuvemshop/PayT) da mesma pessoa (`carbo_fone_chave`) DEPOIS da mensagem
   dela e dentro da janela; pedido e valor pela régua da Vendas Online (raiz,
   carrinho na PayT, só linha que é venda, sem frete). Também: aguardando
   pagamento (`pending`, não soma), quem abriu carrinho depois e não concluiu,
   por produto, por dia e a lista de quem comprou (200 mais recentes).
   ⚠️ Custo = ENTREGUES × `carbo_campanhas.custo_msg` (padrão 0,40; campo na
   tela, `carbo_campanha_custo_definir`); retorno, saldo e conversão são conta
   da tela (`lib/disparoResultado.ts`, testado). O saldo só desconta as
   mensagens — não produto, frete nem taxa.
   ⚠️ É OBSERVAÇÃO, não atribuição (recebeu e comprou depois). Só casa por
   telefone: pedido sem telefone não entra. Mudou a régua de pedido da Vendas
   Online (`chavePedido`, `ecommerce_status_e_venda`), confira aqui.
   ⚠️ Front antes do SQL: sem a função (PGRST202) o bloco não aparece.
8f. ⭐ **O público do disparo, em linhas** (29/12/2026, `20261322` · `20261324` · `20261325`, dono
   do processo: "confuso ter Clientes e Recompra… selecionar melhor e ter a tela mais organizada").
   O bloco Público é `components/disparos/PublicoDoDisparo.tsx` (só desenho); o que a pessoa
   preenche é `CamposPublico`, e `paramsDoPublico`/`faltaNoPublico`/`rotuloDoPublico`
   (`lib/disparos.ts`, testados) fazem a conta. Linhas: **Quem recebe** (Clientes · Carrinhos ·
   Clientes + carrinhos) · **Última compra** (qualquer data · no período `comprou_de`/`comprou_ate`,
   dia de Brasília inclusive · há mais de N dias, que vira `comprou_ate` = hoje − N) ·
   **Carrinhos** dos últimos N dias (`carrinho_dias`, só o lado carrinho) · **Disparo anterior**
   (`ref_quem`: só quem respondeu · só quem recebeu e não respondeu · só quem recebeu · tirar
   quem respondeu · tirar quem recebeu; de `ref_modelo`, `ref_disparo` ou qualquer; `ref_dias`)
   · **Não repetir** (`pular_dias`). A prévia diz quem ficou de fora (`fora_do_filtro`).
   ⚠️ "Recompra" saiu da lista: é Clientes com "há mais de N dias"; o id `recompra` e o `dias`
   antigo continuam LIDOS (disparos de antes). ⚠️ O filtro por disparo anterior mora em
   `carbo_campanha_publico_marcado` (prévia e criação passam por ela; `carbo_campanha_criar`
   não foi tocada). "Recebeu" = saiu (status enviado); "respondeu" = a régua do disparo aberto.
   ⚠️ Quem comprou depois do dia e abandonou carrinho DEPOIS da compra entra pelo carrinho.
   ⚠️ Sem os parâmetros novos o público é o de antes. Recorte novo: banco (`publico_base` ou
   `_marcado`) + `CamposPublico` + uma `Linha` no componente + o teste.
9. PENDENTE: 131050 (a pessoa desligou marketing na Meta) vindo de disparo não
   vira "não contatar" sozinho (o `carbo_wa_optout_automatico` lê
   `carbo_msg_envios`); o "parar/sair" digitado vira. Documentação do Admin
   sem a seção dos Disparos. Antes de aplicar o plano de segurança por app,
   regere o `carbo_seg_uso` (o Admin usa as funções novas).

### Recuperação e recompra, dia a dia (22/12/2026, `20261301`)
Pedido do dono do processo: ver a recuperação de carrinho e a recompra por dia,
semana, mês e período, contra o período anterior. `admin…/ecommerce/recuperacao`
(`pages/RecuperacaoRecompra.tsx`, `hooks/useRecuperacao.ts`,
`lib/recuperacao.ts`, teste `src/test/recuperacao/`; `?aba=carrinho|recompra`,
`?de&ate`, `?por=dia|semana|mes`). `carbo_recuperacao_painel(de, ate)` (jsonb,
DONO com `carbo_exige_app(['carbo_admin','carbo_mkt'])`, ≤ 400 dias) devolve as
séries DIÁRIAS do período e do anterior de mesmo tamanho; a tela junta e soma.
1. ⚠️ **Carrinho conta PESSOAS**, pelo ÚLTIMO carrinho de cada uma no período
   (telefone; sem telefone, e-mail), no dia do abandono. "Recuperado" =
   checkout concluído OU compra paga na loja própria depois daquele carrinho,
   por telefone ou e-mail — a régua do público "Carrinho abandonado" dos
   Disparos. NÃO é a coluna "Recuperado" da Esteira (carrinhos, só e-mail): os
   dois números não são para bater. Medido em 22/12: 271 de 1.838 pessoas com
   carrinho aberto já tinham comprado depois.
2. "Após mensagem" = recebeu mensagem da régua ANTES de comprar. É observação,
   não atribuição (a mesma ressalva do "recomprou").
3. **Recompra conta CLIENTES ofertados**, no dia da 1ª mensagem da régua
   (`recompra` ou `recompra_*`); recomprou = pedido novo Atendido do mesmo
   CPF/CNPJ no Bling 2 com data ≥ a da oferta; valor = o desse pedido.
4. ⚠️ Os dias recentes ainda sobem (quem abandonou ontem ainda pode comprar).
   Taxa sem base é "—", nunca 0%.
5. **A taxa em destaque** (`20261303`): este período × período anterior ×
   HISTÓRICO na mesma régua (`carbo_recuperacao_historico()`, leitura à parte:
   falhou ou sem a migração, a barra fica "—" e a tela segue). "Todo o
   período" = `?de=tudo` (do primeiro dado até hoje, sem comparação). Recompra
   ganhou ticket, receita por ofertado, dias até recomprar (média,
   `soma_dias`), recompra entre quem respondeu e "Por kit" (`recompra_fluxo`).

### Disparo PONTUAL de template para uma lista (24/11/2026, `20261194`)
Pedido do dono do processo: os pedidos que atrasaram muito e estão saindo agora
recebem UM aviso (template aprovado, `{{1}}` nome · `{{2}}` link do rastreio ·
`{{3}}` checkout com 20% off), e SÓ quem está na lista que o time manda.

```
carbo_msg_disparo         a LISTA (etapa, bling_id do card, telefone, nome, dados jsonb)
carbo_msg_disparo_fila    o que falta mandar (mesmas travas da fila: ligado, aprovado, número ativo)
etapa `aviso_atraso`      número de SERVIÇO; nasce desligada e sem nome do modelo
supabase/consultas/aviso_pedido_atrasado.sql   A nome+link · B/C conferir · D teste · E localizar · F carregar · G ensaio · H ligar · I acompanhar
```

1. ⚠️ **Não é etapa da `carbo_msg_fila`** (a consulta mais cara do banco e o
   gatilho de todo aviso). O `whatsapp-meta` lê a view à parte e junta as linhas
   DEPOIS da fila, no MESMO laço (registro antes da chamada, `pendente` no
   transitório, wa_id conhecido, TETO). Falha ao ler a lista não derruba a fila.
   `dados` vira coluna da linha, sem pisar nas colunas da view.
2. ⚠️ **Uma vez por pedido, para sempre**: a PK `(bling_id, etapa)` de
   `carbo_msg_envios`. Carregar a lista de novo não duplica. A mesma PESSOA com
   dois pedidos entra uma vez (o BLOCO F escolhe o mais recente); busca que casa
   com mais de um pedido fica FORA até alguém escolher.
3. ⚠️ **Variável POSICIONAL**: `meta_variaveis` com `nome` só de número ("1",
   "2"…) faz o `montarPayload` mandar SEM `parameter_name`, na ordem do número
   (`ehPosicional`); a Meta proíbe nome nomeado começando por dígito, então não
   há ambiguidade. Nunca misturado. O `?conferir=1` aceita os dois formatos e o
   balão da conversa (`carbo_wa_texto_do_template`) substitui `{{N}}` pela
   posição.
4. O teste (`?teste=&etapa=`) aceita qualquer variável pelo nome da coluna
   (`&link_rastreio=…`).
5. ⚠️ É aviso do PEDIDO (sai pelo serviço); a régua da Esteira não filtra
   "não contatar", mas o carregamento da lista (BLOCO L3) deixa de fora quem
   pediu para não receber — a mensagem tem oferta. Disparo novo de outro tipo: etapa nova
   no CHECK de `carbo_msg_templates` + linha no template + `NOME_ETAPA` das
   Conversas; a tabela e a view servem para qualquer um.
6. **A lista que o time manda entra CRUA** em `carbo_msg_disparo_entrada`
   (`lote`, pedido da loja, NF, pedido do Bling, primeiro nome, rastreio — sem
   CPF nem nome completo), por migração (`20261195`, lote `atraso_2026_11_23`,
   438 pedidos). Os BLOCOS L1/L2 localizam na esteira (pedido da loja; reserva:
   pedido do Bling) e o L3 carrega `carbo_msg_disparo` só com quem casou sem
   dúvida; telefone da esteira, reserva no pedido da PayT.
   Lotes: `atraso_2026_11_23` (438, enviado em 24/11), `atraso_2026_11_24`
   (259, `20261196`) e `atraso_2026_11_25` (226, `20261201`; fora as 3 que o
   CSV marcou como já avisadas e 1 sem pedido). Lote novo = migração nova + o
   nome do lote nos três L.
7. ⚠️ **Uma mensagem por PESSOA, não por pedido.** A PK de `carbo_msg_envios`
   só trava o MESMO pedido; quem já está em `carbo_msg_disparo` por OUTRO
   pedido (mesma `carbo_fone_chave`) fica fora no L3 ("já recebeu por outro
   pedido" no L1/L2). O BLOCO R devolve à fila só o 131049 de dia ANTERIOR
   (limite de marketing por pessoa, libera no dia seguinte); 131026 e 130472
   não voltam.

### ⏸️ Carrinho abandonado pela Meta: pronto e DESLIGADO (05/10/2026)
A terceira pipeline saiu da Evolution e passou a sair pela Cloud API, pelo
número da LOJA. Testado com os três templates reais no celular do dono do
processo — os três chegaram, e o `R$ 149,00` do segundo saiu formatado.

```
carrinho_1  carrinho_lembrete_1  primeiro_nome · produtos · link_carrinho
carrinho_2  carrinho_lembrete_2  primeiro_nome · valor(brl) · produtos · link_carrinho
carrinho_3  carrinho_lembrete_3  primeiro_nome · link_carrinho
número      1347087218483622 · (84) 98175-8713 · "CarboZé Loja" no nosso cadastro
supabase/migrations/20261045000000_carrinho_sai_pela_meta.sql
```

**O interruptor, quando o dono do processo pedir:**

```sql
update public.carbo_carrinho_config
   set inicio_em = now() - interval '24 hours'
 where id;

update public.carbo_msg_templates
   set ativo = true
 where etapa in ('carrinho_1','carrinho_2','carrinho_3');
```

1. ⚠️ **O MARCO ZERO ANDA JUNTO, e sem ele saem 157 mensagens.** Carrinho com
   telefone que nunca recebeu aviso fica em `aberto` PARA SEMPRE — não há
   prazo de validade —, e o `inicio_em` era o de quando a tabela nasceu.
   Medido em 05/10: **157 abertos, o mais antigo de 08/08; com o marco em
   24 h, saem 2.** "Vi que você começou um pedido" sobre um carrinho de dois
   meses é spam com o nome da loja.
   ⚠️ Isto NÃO contradiz o "nunca mover o marco zero" da dedução de estoque:
   lá ele compete com o ledger; aqui ele é, por definição na própria tabela,
   "o que impede a primeira sincronização de virar rajada". E só foi seguro
   porque **nenhum carrinho estava no meio da sequência** (medido: zero linhas
   `carrinho_*` em `carbo_msg_envios`) — `historico` vem ANTES de `msg1`/`msg2`
   no CASE da pipeline, e um carrinho já avisado anterior ao marco perderia as
   próximas mensagens. **Mova o marco de novo só depois de medir isso de novo.**
2. ⚠️ **`valor` saía `149.00` pela Meta.** A fila entrega `numeric(12,2)` cru e
   a Evolution formatava à mão no `kanban-n8n`. Hoje `meta_variaveis` aceita
   `"formato": "brl"` POR VARIÁVEL (`_shared/metaTemplate.ts`). Declarado,
   nunca deduzido: "é número, logo é dinheiro" formataria quantidade e pedido.
3. **Reservas escolhidas lendo a frase inteira:** nome → "tudo bem", produtos →
   "os produtos que você escolheu", valor → "compras" ("Seu carrinho de compras
   continua salvo"). ⚠️ `link_carrinho` **não tem** reserva, de propósito: sem
   link a mensagem não serve, e o envio espera.
4. ⚠️ **O cliente vê "CarboZé Atendimento"**, que é o nome de exibição na
   META. "CarboZé Loja" é só o nosso rótulo (seletor de Conversas, aba de
   mensagens). Trocar o que o cliente vê é no WhatsApp Manager, com revisão.
5. ⚠️ **Na conversa de carrinho, `bling_id` é o id do CHECKOUT.** A tela de
   Conversas não abre card de pedido para etapa `carrinho_*`
   (`pedidoDaConversa`) — antes, toda conversa da caixa nova abriria com
   "Este pedido não está na Esteira". O carrinho está no próprio balão.
5b. ⚠️ **E o NOME também não vem da view.** `carbo_wa_conversas` busca o nome
   do cliente na esteira pelo `bling_id`, e checkout não está lá — a conversa
   nascia "Sem nome" até a pessoa responder. O `useConversas` completa
   `cliente_pedido` lendo `nuvemshop_carrinhos.cliente` para as etapas
   `carrinho_*`. O nome do WhatsApp só existe depois que o cliente ESCREVE
   (vem do webhook de entrada; a resposta do envio não traz perfil).
   ⚠️ **E a reserva GERAL é o telefone** (`carbo_wa_nomes_por_fone`,
   `20261057`): conversa sem nome por nenhum caminho (envio de teste, cliente
   que não respondeu) ganha o nome mais recente do mesmo `carbo_fone_chave` em
   `nuvemshop_carrinhos`/`ecommerce_orders`. Vale nas TRÊS caixas. Só
   apresentação — não liga a conversa a pedido. SECURITY DEFINER, guardada por
   `carbo_e_time_interno()` (no SQL Editor volta vazia, e está certo).
6. **O teste** é o `&etapa=carrinho_N` do `whatsapp-meta`, com exemplos
   coerentes (Kit 5 Frascos · R$ 149 · link Payt do mesmo kit), trocáveis por
   `&produtos=`, `&valor=`, `&link=`. Não grava no ledger, então não ocupa a
   vaga de carrinho nenhum.
7. `teto_diario = 60` por etapa veio de antes e ficou: com ~2 carrinhos novos
   por dia, nunca segura nada.

⚠️ **Com isso, NADA mais sai pela Evolution.** O cartão "Desconectado" da
Evolution em Mensagens ao cliente só aparece enquanto alguma etapa tiver
`canal_envio <> 'meta'` — e a linha "Sai pelo número" passou a ler `numero_id`
para etapa da Meta (ela dizia "carbo-comercial" na aba da Recompra enquanto as
ofertas saíam pelo Clube).

### Réguas de recompra e carrinho — o que a TELA calcula e o que o BANCO trava (07/10/2026)
Uma rodada de pedidos do dono do processo no mesmo dia. A regra que atravessa
todos: **a `carbo_recompra_pipeline`, a `carbo_carrinho_pipeline` e a
`carbo_msg_fila` NÃO foram republicadas** — as três alimentam o WhatsApp, e
mexer nelas é mexer no gatilho. O que mudou de lugar foi a TELA; o que mudou
de comportamento usa o freio que a fila JÁ respeita: linha `ignorado` em
`carbo_msg_envios` (a fila não entrega etapa com linha ≠ `pendente`).

```
colunas recolhidas     tela   Sem telefone · Erro ao enviar · Não contatar
Respondeu (carrinho)   20261051  carbo_carrinho_respostas + cron 1 min
PayT no carrinho       20261052  lost_cart → nuvemshop_carrinhos, cron 5 min
Não contatar           20261053  carbo_wa_nao_contatar + trava no whatsapp-meta
comprou na outra loja  20261053  passo 3 do carbo_payt_carrinhos_sincronizar
?pipeline=             tela   a régua escolhida mora na URL
```

1. **As colunas recolhidas são calculadas na TELA** (`colunaRecompraNaTela`,
   `colunaCarrinhoNaTela`, em `useEsteiraOnline.ts`), lendo `carbo_msg_envios`,
   `carbo_carrinho_respostas` e `carbo_wa_nao_contatar`. ⚠️ `recomprou`,
   `recuperado` e `historico` nunca mudam de lugar — comprar é desfecho. O
   trilho é um componente só (`ColunasRecolhidas`) para as duas réguas, e as
   fechadas dividem UM trilho estreito (lado a lado, a segunda caía fora da tela
   em 1366/1440).
2. ⚠️ **Por que a tela, e não a view, decide "Respondeu"**: o freio grava
   `ignorado` nas etapas que faltavam, e a view lê isso como mensagem enviada
   (`msg2_em = coalesce(enviado_em, detectado_em)`) — o card "andaria" para
   3ª mensagem e Perdido. Quem diz onde ele aparece é a tabela de respostas.
3. **Respondeu = qualquer resposta**, sem ler "sim/não" (a leitura erra, e o
   erro é uma mensagem a mais para quem disse não). Casamento por IDENTIDADE:
   `wa_id` devolvido pela Meta no envio + mesmo `numero_id` + resposta depois do
   primeiro envio. Cron, não gatilho em `carbo_wa_mensagens`: erro no gatilho
   abortaria a gravação da mensagem do cliente, que só existe no celular dele.
   Só na régua de CARRINHO — na recompra é uma mensagem só (decisão do dono).
4. **PayT no carrinho entra NA MESMA TABELA** (`nuvemshop_carrinhos`), com
   `checkout_id` NEGATIVO (hash do `cart_id`, mascarado em 52 bits — a tela é
   JavaScript e número acima de 2^53 perde dígitos calado) e `token =
   payt:<cart_id>`. ⚠️ Contato = o mais recente PREENCHIDO entre os avisos;
   abandono = o PRIMEIRO (reenvio não pode empurrar o relógio). A tela diz a
   loja pelo sinal do id. A recompra já tinha a PayT (ela passa pelo Bling 2).
5. **Não contatar vale para o COMERCIAL** (`recompra`, `carrinho_*`), nunca para
   os avisos do pedido. A trava mora no `whatsapp-meta` (único ponto por onde
   toda mensagem automática passa), e ⚠️ **lista ilegível SEGURA o comercial**,
   nunca o envia sem conferir — inclusive no intervalo entre o deploy e a
   migração. ⚠️ A chave é DDD + últimos 8 dígitos e é FROUXA DE PROPÓSITO: o 9º
   dígito varia entre o cadastro e o `wa_id`, e aqui errar é deixar de mandar,
   o lado seguro. Ela existe em TRÊS cópias: `carbo_fone_chave` (SQL),
   `chaveDoFone` em `_shared/metaTemplate.ts` e em `useEsteiraOnline.ts`.
   Mudou uma, mude as três. O botão mora em Conversas (app Atendimento), com
   confirmação na tela; desmarcar grava `removido_em`, nunca apaga.
   ⚠️ O prefixo `não contatar:` no `motivo` é CONTRATO com a Esteira.
6. **Comprou na outra loja**: a view só reconhecia compra NUVEMSHOP pelo e-mail.
   O passo 3 do `carbo_payt_carrinhos_sincronizar` preenche `completado_em` de
   qualquer carrinho cujo dono comprou pela PayT depois do abandono (e-mail ou
   chave do telefone). ⚠️ E `trg_carrinho_nao_descompleta` impede o sync da
   Nuvemshop (upsert a cada 15 min, sem saber da PayT) de apagar a marca — sem
   ele ela sumiria e voltaria 5 min depois, e nesse intervalo a mensagem saía.
7. `dias_para_desistir` foi para **2** (dono do processo, 07/10). Ele só decide
   a COLUNA (Ofertado → Sem retorno); nenhum envio depende dele.
9. **Cadência por HORA DO DIA** (`20261054`, pedido do dono do processo): 1ª
   15 min após o abandono · 2ª às 9h do dia seguinte ao da 1ª · 3ª às 9h de
   2 dias depois da 2ª (= D+1 e D+3 no caso comum). ⚠️ O dia conta da mensagem
   ANTERIOR, não do abandono: quem abandona às 22h30 recebe a 1ª às 8h, e
   contando do abandono a 2ª sairia uma hora depois. A conta mora em
   `carbo_carrinho_horas_ate()` e as DUAS views a usam no lugar de
   `horas_2`/`horas_3` — trocado no texto VIVO (`pg_get_viewdef`), com o antes
   guardado em `carbo_backup_viewdef`. `hora_2`/`hora_3` nulos voltam às horas
   corridas. O sync da Nuvemshop foi para 5 min (`alter_job`; o NOME do job
   continua "-15min"), senão a 1ª sairia com até ~30 min.
   ⚠️ **REVERTIDO no mesmo dia (`20261055`) — a fila estourou o timeout.** A
   função tem FROM no corpo, o planejador não a embute, e chamada por linha
   dentro da `carbo_msg_fila` levou a consulta de ~8 s para além do limite:
   23 timeouts em 30 min, e com a fila em timeout NENHUMA mensagem da Meta
   sai, nem as da esteira. **Fonte que dispara mensagem não ganha função por
   linha sem medir o tempo da fila antes e depois** (`explain analyze`).
   ⚠️ E a medição mostrou que a fila JÁ beirava o limite antes (1 a 4
   timeouts por meia hora desde a manhã) — é a doença dos 18 dias voltando.
   ✅ **A causa de fundo estava no `explain analyze`** (`20261056`): o CTE
   `base` da fila (esteira + recompra + carrinho) era reavaliado UMA VEZ POR
   TEMPLATE ATIVO (`Append ... loops=7`, ~430 ms cada, 3 s no total) — cada
   etapa ligada MULTIPLICAVA o custo. Hoje é `base AS MATERIALIZED`, e a
   cadência das 9h voltou escrita na consulta (subselect sobre `cfg`, sem
   função). ⚠️ **Etapa nova na fila: meça a fila com o template LIGADO.**
10. **Fora da régua vai para "Perdido" e só** (dono do processo, 07/10/2026):
   `historico`, `ignorado` e `duplicado` são desviados na TELA
   (`colunaCarrinhoNaTela`); a faixa "N fora da régua" e o aviso de "colunas
   vazias por causa do marco zero" saíram — poluíam a tela. A view não mudou,
   então a fila continua sem mandar nada para eles.
8. ⚠️ **Ligar a recuperação de carrinho** continua sendo os dois interruptores
   da seção "Carrinho abandonado pela Meta" (marco zero em 24 h + `ativo`). Os
   carrinhos da PayT anteriores ao marco caem em "fora da régua" junto com os
   da Nuvemshop.

### Esteira de carrinho: quem comprou sai do "Perdido", e uma pessoa é um cartão (22/12/2026, `20261305`)
Pedido do dono do processo ("ajeita a esteira de carrinho"), depois de medir que
271 de 1.838 pessoas com carrinho em aberto já tinham comprado.
1. **`carbo_carrinho_marcar_compras()`** (cron `carbo-carrinho-marcar-compras-5min`,
   2-59/5, SQL puro): preenche `completado_em` do carrinho cujo dono comprou na
   loja própria (Nuvemshop ou PayT) depois do abandono, por telefone
   (`carbo_fone_chave`) ou e-mail — o MESMO campo e o mesmo critério frouxo do
   passo 3 do sync da PayT (que só olhava compra da PayT). ⚠️ A view e a fila
   NÃO foram tocadas: `completado_em` já é "Recuperado" antes de tudo, então a
   Esteira e as mensagens mudam juntas (quem comprou para de receber).
2. **Uma pessoa, um cartão** (`lib/carrinhoPessoa.ts`, PURO e IDÊNTICO em
   admin·mkt·atendimento, teste `src/test/esteira/`): as tentativas antigas
   que estão em "Perdido" (ou na mesma coluna) se juntam ao carrinho mais novo
   da pessoa, que diz "N tentativas". Carrinho antigo recuperado, respondido
   ou com erro continua aparecendo. As contagens das colunas e o "recuperados"
   do topo passam a ser de PESSOAS, com a taxa ao lado.
3. Coluna sem ninguém fica estreita (só no quadro de carrinho).

### Hub: a tela inicial (`carbohub-landing`, `/home`) — 18/12/2026
Pedido do dono do processo: tela "moderna de verdade, com efeitos", sem
dashboard, com o acesso aos sistemas como é hoje. ⚠️ **É a tela inicial do
SISTEMA INTERNO, não página de divulgação** (ele interrompeu para dizer): nada
de chamada, de bloco de produto nem de link para os sites das marcas.
```
src/pages/Home.tsx            saudação · busca · "Continuar em" · tema
src/components/FluxoFundo.tsx     canvas 2D: linhas de fluxo que contornam o ponteiro
src/components/PapelDeParede.tsx  as duas marcas em faixas inclinadas (FUNDO, sem clique)
src/components/DocaDeApps.tsx     os sistemas: doca de vidro, parada (ampliação no ponteiro)
src/home.css                  tudo da home (prefixo `hb-`); o styles.css ficou sem ela
src/assets/fonts/             Basement Grotesque Black + Archivo variável (OFL, no repo)
```
1. **A linguagem é a das marcas**, lida dos brandbooks do Drive e dos sites:
   Basement Grotesque em caixa alta (títulos) + Archivo (texto) são as fontes
   oficiais do CarboZé e do CarboVAPT; paleta CarboZé `#093a30/#83ce0d/#a9da00`,
   CarboVAPT `#111523/#505c9f/#67a8a3`; a inclinação das faixas (−13,7°) é a
   das barras do símbolo do CarboVAPT. O Grupo Carbo NÃO tem brandbook visual
   no Drive (só o manual de conduta): as cores do grupo saem do próprio símbolo.
   ⚠️ O manual proíbe alterar/redesenhar logo: use só arquivo oficial.
2. ⚠️ **A coluna da grade é `minmax(0, 1fr)`**: com `auto` ela cresce até a
   faixa de sistemas inteira (2.700 px) e tudo à direita (botões, busca) sai da
   tela, sem erro.
3. **A saudação cabe com qualquer nome**: `--letras` (a linha mais longa) e
   `font-size` em `cqi`; a coluna é metade da tela para não entrar nas faixas.
4. A luz da tela muda com a hora (`data-periodo`: manhã limão, tarde o degradê
   do símbolo, noite índigo); o canvas lê as cores do CSS (`--fluxo-a/-b`).
5. **Busca**: digitar em qualquer lugar filtra, `/` foca, Enter abre o
   primeiro, Esc limpa. "Continuar em" = últimos 3 abertos POR AQUI
   (`localStorage` `carbohub-recentes` — preferência do aparelho, não dado).
6. ⚠️ **Desempenho**: sem animação infinita nas fotos; canvas com densidade
   ≤ 1,5; com "reduzir movimento" o fundo é desenhado UMA vez, parado.
   `backdrop-filter` só em elemento PARADO (a placa da doca, o cartão do login).
6b. **Os sistemas são uma DOCA parada** (18/12/2026, queixa do dono do
   processo: a faixa que passava sozinha "era crua"). Placa de vidro com todos
   à vista; o ícone sob o ponteiro (ou sob o foco do teclado) cresce e os
   vizinhos abrem espaço. ⚠️ Só `transform`, e a conta parte da posição de
   REPOUSO (`offsetLeft`), senão o ícone foge do ponteiro. ⚠️ Nada anda sozinho
   e nada rola (a regra de 28/10/2026). Toque, ou não cabe numa fila ⇒ grade.
7. No celular (toque) os sistemas são grade de 4 por linha e o papel de parede
   some; os 13 cabem em 390×844 sem rolar.
8. Para ver sem login: harness temporário com o Supabase falso (plugin do Vite
   que troca `lib/supabase`), apagado antes do commit. ⚠️ `fullPage` do
   Playwright desliga a emulação de toque — tire a captura da janela.
9. **Login e Primeiro acesso usam o mesmo palco** (`components/Entrada.tsx` +
   `src/entrada.css`, 18/12/2026): fundo, barras e tipografia da home, o
   formulário como `children`. Só desenho — a autenticação mora nas páginas.
   ⚠️ É sempre página que ROLA (o primeiro acesso é mais alto que a janela de
   notebook; com altura fixa o rodapé passava por cima do cartão).
   `saudacao()`/`periodo()` moram em `lib/hora.ts`.
10. **Status, Privacidade e Suporte no mesmo palco** (`components/Pagina.tsx` +
   `src/paginas.css`, 18/12/2026). Na /status o título diz o estado e a COR DA
   TELA acompanha (`data-estado` no palco troca `--luz-a/-b`: normal = hora do
   dia, instável âmbar, fora vermelho; o `FluxoFundo` relê as cores quando o
   atributo muda). ⚠️ Só desenho: medições, avisos do TI e a frase da sonda
   externa ("o sinal é a interrupção das medições") não mudaram, e a página
   continua sem depender de sessão. ⚠️ Privacidade e Suporte usam o CSS da
   Status: mexeu num, confira os outros. Com isso o Hub inteiro está no visual novo.
11. ⚠️ **A /status tem de abrir e acusar com o Supabase FORA** (18/12/2026,
   medido com o cliente de verdade e o Supabase simulado fora). Quatro coisas
   que estavam erradas e não se desfazem:
   - as páginas públicas ficam FORA do `ComSessao` (`App.tsx`): o portão espera
     o cliente renovar o token, e logado com token vencido a página não abria
     (45 s em "Carregando...");
   - nada ali usa `lib/supabase`: as leituras são `fetch` com a chave pública e
     PRAZO de 10 s (`lib/estadoDoSistema.ts`) — Supabase que não responde nem
     recusa deixava "Medindo" para sempre;
   - "Banco de dados" é uma CONSULTA (a leitura dos avisos) e "Login" é
     `/auth/v1/health`. Bater em `/rest/v1/` sem chave dá 401 do PORTEIRO com o
     banco parado — a página dizia "Tudo no ar";
   - tudo fora de uma vez confere o endereço da própria página (HEAD, que o
     service worker não intercepta): se nem ele responde, é "Sem conexão".
   O ponto do rodapé da home e do login mede (`useEstadoDoSistema`); era verde
   fixo. ⚠️ Limite: a medição dos apps é `no-cors` (resposta opaca) — app que
   responde erro 500 conta como de pé.
   ⚠️ **A sonda externa NÃO roda de 5 em 5 min**: o GitHub atrasa o
   agendamento (medido: 319 execuções em 81 dias, de 3 em 3 h ou mais, todas
   com sucesso). Ela é histórico, nunca alarme; a página diz só "há quanto
   tempo". E a view `carbo_status_ultimo` perdeu a permissão de visitante
   (a página lê a tabela `carbo_status_sonda`).

### O sininho no CELULAR — Web Push de toda notificação (09/10/2026)
Pedido do dono do processo: a venda on-line aparecer no Android "como o
WhatsApp", com o app fechado — o CEO precisa ver. Reusa o push do Carbo Chat.

```
trg_notificacao_push (20261064)   gatilho POR COMANDO em notifications → carbo-push
supabase/functions/carbo-push     envia (VAPID), um aviso por pessoa por notificação
carbo_push_teste()                o botão de teste: grava UMA notificação real
carbohub-landing  AtivarNotificacoes.tsx + public/sw.js   onde se ATIVA (Hub)
apps/*/public/sw.js               o clique abre `data.url` (absoluta) nos oito
```

1. ⚠️ **Por COMANDO, nunca por linha**: a venda chega pelo `notify_time_interno`
   como um insert de ~30 linhas; por linha seriam 30 POSTs por venda.
2. ⚠️ **`chat_message` fica FORA** — o chat tem o próprio `chat-push`; pelos dois
   caminhos cada mensagem chegaria duas vezes.
3. **Só recebe quem ATIVOU no aparelho** (linha em `chat_push_subscriptions`).
   O sininho continua igual para todos.
4. **UM aparelho por pessoa**, preferindo o do HUB (`origin =
   https://carbohub.com.br`), que é o "app do celular" do ecossistema. Sem Hub,
   o usado mais recentemente. Aparelho morto (404/410) sai e o próximo é tentado.
5. ⚠️ **O toque abre por URL ABSOLUTA** (`destino()` no `carbo-push`): venda →
   Admin, cartão → Marketing, bug → TI. Tipo novo sem regra cai no Hub, nunca
   em link morto. Tipo novo que mereça tela própria: entra no `destino()`.
6. ⚠️ **Best-effort**: falha de rede/config nunca desfaz a notificação — o
   sininho é a verdade, o celular é o aviso. URL e segredo são os do chat
   (`chat_push_config`, `x-chat-push-secret`): config em dois lugares diverge.
7. ⚠️ **O teste passa pelo MESMO caminho da venda** (insert em `notifications`),
   senão provaria o caminho errado.
8. ⚠️ Mensagem do CHAT que cai na assinatura do Hub abre `/home` do Hub (o Hub
   não tem `/chat`) — limitação conhecida.

### Pedido de acesso ao Carbo Academy → sininho e toast do TI (16/10/2026)
O banco (carbohub-produtos `20261102120000`) grava `type = 'academy_acesso'` em
`public.notifications` para quem tem a flag `carbo_ti`, com `reference_id =
'<user_id>:<curso_id>'`. Daqui:

```
packages/shell/src/academyAcesso.ts   toastDoPedidoAcademy (Liberar/Negar) · abrirFilaDoAcademy
apps/*/src/hooks/useLiveNotifications.ts (+ financas useFinanceRealtime)   o toast ao vivo
apps/*/src/components/NotificationBell.tsx   TYPE_CONFIG + clique → ti…/academy/acessos
supabase/functions/carbo-push   destino() → a mesma fila
```

1. ⚠️ **O botão do toast decide de verdade** (`produtos.academy_decidir_acesso`,
   que recusa sem a flag). A regra mora UMA vez no `packages/shell`; os apps só
   chamam `toast(t.titulo, t.opcoes)` com o sonner deles.
2. ⚠️ **Estilo dos botões é INLINE** (`actionButtonStyle`): no padrão do sonner
   Negar e Liberar saíam brancos e iguais, lado a lado.
3. Negar pelo toast vai sem motivo; com motivo, pela fila.
4. **O outro lado** (`20261103120000` no produtos): liberado ⇒ `type =
   'academy_liberado'`, `reference_type = 'academy_curso'` para QUEM PEDIU.
   Sininho "Curso liberado", toast com "Abrir curso" (`toastDeCursoLiberado`)
   e push — os três levam a `academy.carbohub.com.br/academy/curso/<id>`.
5. ⚠️ **O Marketing não tinha `useLiveNotifications`** — era o único dos oito: o
   sininho só mudava a cada 15 s e nenhum aviso virava toast lá. Hoje tem
   (cópia idêntica à dos outros seis).

### Documentação do Pré-Vendas — `/documentacao`, tela a tela (16/10/2026)
Pedido do dono do processo: o manual "igual aos dos sites", com prints
circulados, dentro do app (item **Documentação** na barra lateral, seção
"Ajuda", e atalho na Visão geral). Por enquanto só o Pré-Vendas; os outros
apps vêm depois, com calma.

```
src/pages/Documentacao.tsx            a tela (índice, busca, ?secao=, ?busca=)
src/components/docs/PrintAnotado.tsx  print + marcadores numerados, Ampliar
src/docs/conteudo.ts                  o TEXTO — seção › bloco › print › itens
src/docs/marcadores.ts                GERADO: onde cada número cai, em %
public/docs/*.jpg                     os prints (34, ~3 MB)
docs-prints/                          o gerador (fora do build) — ver o README
```

1. ⚠️ **Gestor vê as duas versões; colaborador só a dele** (`vale()` em
   `docs/tipos.ts`, `papel: "gestor"` em seção, bloco, print ou item). Pedido
   do dono do processo: o colaborador não precisa saber o que o gestor faz —
   MAS sabe que o gestor comenta no card dele, porque isso ele vê.
   ⚠️ É RECORTE DE TELA, não segredo: o texto vai no mesmo pacote. O dado
   continua protegido pela RLS.
2. ⚠️ **O marcador é MEDIDO, nunca posto à mão.** `docs-prints/captura.mjs`
   sobe o app com o Supabase falso (dados FICTÍCIOS, nenhum cliente real),
   localiza cada botão e grava a caixa em % da imagem. O `n` do item em
   `conteudo.ts` é o MESMO número da entrada em `docs-prints/shots.mjs`.
   ⚠️ Espera a FONTE carregar antes de medir — sem isso todos os marcadores
   saem deslocados uma linha.
3. ⚠️ **Tela mudou ⇒ print refeito na MESMA tarefa.** Manual que descreve a
   tela de ontem é pior que manual nenhum: a pessoa procura o botão que o
   número aponta e não acha. Tela nova ⇒ entrada em `shots.mjs` + seção em
   `conteudo.ts` (+ fixture, senão o print sai vazio).
4. O print usa a largura DELE (`w-fit`), não a da coluna: card e diálogo
   esticados ficavam enormes. Os marcadores ficam na camada do mesmo tamanho
   da imagem — é o que mantém o % certo no celular.

### Assistente do CarboZé (o Zé) no Sales e no Atendimento (29/12/2026)
O Zé é uma página estática (repo `landing-grupocarbo`, `index.html`). Pedido do
dono do processo: cada caminho cai no lugar de quem trata, e quem precisa do SAC
é chamado PELO NOSSO número (muita gente não percebia que tinha de abrir o
WhatsApp e escrever).

```
landing-grupocarbo   index.html           gravarLead() · irProSac() · ENVIO_LIGADO
supabase/functions   ze-chat-lead         recebe (navegador, sem login, sem segredo) e manda a mensagem
                     _shared/zeChat.ts    TODA a regra: origem, limpeza, assuntos (vitest: src/test/ze-chat)
                     _shared/zeMensagem.ts  o que vai no WhatsApp e o "Não fui eu"
migrações            20261329             f16 · carbo_assistente_envios · _lead · _lead_pegar
                     20261330             SAC: _sac · _mensagem_reservar/_concluir · _engano · _sac_quadro
apps/crm             /assistente/contatos   Pipelines com `funilFixo` (menu Assistente › Contatos)
apps/atendimento     /assistente-carboze    quadro dos pedidos do SAC
```

**Comercial (Sales)**: `parceiro` ("Quero ser parceiro") e `litragem` (500 mL e 1 L).
1. **É o funil `f16`** em `crm_sales_leads`, com as etapas do Inbound. ⚠️ Fica
   fora de `FUNIS_VISIVEIS` e do "Todos" (`recorteDoApp`): a tela é própria.
   `/funis?funil=f16` (link do Admin) redireciona.
2. ⚠️ **O card nasce sem dono e sem criador** (`created_by` nulo, `source =
   'assistente_ze'`): fila aberta a quem tem o Carbo Sales. São policies NOVAS
   (`crm_sales_leads_assistente_fila_*`), somadas às antigas. Assumir é
   `carbo_assistente_lead_pegar`; mover o card sem dono também assume (gatilho),
   menos para o gestor.
3. ⚠️ O chat só diz "recebemos" com 200, e 200 só sai com o card GRAVADO. Sem
   rede, no freio (100 por hora por origem) ou com erro: "Tentar de novo", com o
   mesmo id de conversa, que não duplica.
4. Mesmo WhatsApp com card f16 aberto ⇒ anotação no card que existe, não outro.

**SAC (Atendimento)**: `sac`, com o `assunto` numa lista fechada (dúvida, FDS,
pedido, produto, troca, outro e os três de "Já sou parceiro").
5. ⚠️ **O que liga é a APROVAÇÃO do modelo na Meta** (`ze_sac_atendimento`,
   `ze_sac_fotos`, `ze_comercial_recebido`, conta do CarboZé). A função relê a
   Meta sozinha, no máximo a cada 5 minutos. Sem modelo, o pedido fica gravado, o
   cartão nasce em "Falta chamar" e o Zé mostra o botão do WhatsApp de antes.
   Desligar tudo: `carbo_assistente_mensagem_config.ativo = false`.
   ⚠️ No `index.html` do Zé há DUAS chaves: `ENVIO_LIGADO` (grava o contato; só
   depois da função no ar) e `SAC_LIGADO` (pede o WhatsApp e usa o SAC ativo; só
   depois dos modelos aprovados). As duas nasceram desligadas.
6. ⚠️ **NADA do que a pessoa digitou vai na mensagem**, só o primeiro nome limpo
   e o assunto da NOSSA lista: quem digita pode pôr o telefone de outra pessoa. O
   resto (CPF, mensagem, empresa) é recado interno na conversa (`carbo_wa_notas`).
7. ⚠️ **Envia UMA vez** (`_reservar` antes, `_concluir` depois): resposta perdida
   da Meta vira falha, nunca reenvio. Quem pede de novo em 12 h sem ter respondido
   não recebe outra; freios de 10 por hora por origem e 300 por dia.
8. **"Não fui eu"** (botão do modelo) encerra o pedido e a conversa sem saudação e
   sem fila, no `whatsapp-meta-webhook`, e aquele telefone não é chamado de novo
   por 30 dias.
9. ⚠️ A SITUAÇÃO do cartão é calculada da conversa
   (`carbo_assistente_sac_situacoes`); ninguém arrasta. Situação nova ⇒ `COLUNAS`
   em `apps/atendimento/src/lib/assistenteCarboze.ts`, senão o cartão some.

**Para mexer**
10. **Endereço novo do Zé** ⇒ `ORIGENS_DO_ZE` em `zeChat.ts`. Hoje passam
    `assistente.` e `asistente.grupocarbo.com.br` e `lp-grupocarbo.vercel.app`.
11. **Origem nova de lead** precisa entrar no CHECK `crm_sales_leads_source_ck`
    além de `SOURCES`; funil novo, no `crm_sales_leads_funnel_type_check`.
12. **Caminho novo do chat** ⇒ `limparEnvio` (`zeChat.ts`), o CHECK de
    `carbo_assistente_envios.caminho`, a função de destino e a tela. **Assunto novo
    do SAC** ⇒ `ASSUNTOS` (`zeChat.ts`), `carbo_assistente_sac` e `ASSUNTO` da tela.

### Documentação do Sales — `/documentacao` (26/10/2026)
Mesmo molde da do Pré-Vendas (seção acima), com o motor COPIADO para `apps/crm`
(`pages/Documentacao.tsx`, `components/docs/PrintAnotado.tsx`, `docs/tipos.ts`,
`docs-prints/`). Item "Documentação" na seção "Ajuda" do menu.
1. **Uma seção por tela, em `src/docs/secoes/*.ts`**; `conteudo.ts` só junta e
   ordena pelo menu (`ORDEM`). `comuns.ts` = telas idênticas em vários apps
   (Vender, Bugs, Perfil): o texto veio do Pré-Vendas — mudou a tela, mude nos dois.
2. ⚠️ **O harness é por ÁREA**: `fx_<área>.ts` + `shots_<área>.mjs` +
   `m_<área>.json` (registro em `areas.ts`), para duas áreas serem feitas ao
   mesmo tempo sem mexer no mesmo arquivo. `gerar.mjs` junta os `m_*.json`.
   `DOCS_PORT`/`BASE` deixam rodar mais de um vite.
3. ⚠️ O mock entrega o `SUBSCRIBED` do canal ASSÍNCRONO (síncrono dava TDZ
   `Cannot access 'ch'` no Sales) e tem `schema()` (a OS lê `licenciados`).
4. ⚠️ Vite recarregando no meio da captura dá `useAuth deve ser usado dentro de
   AuthProvider` — não é defeito, refaça o print.
5. ✅ **Metas (01/12/2026, `20261235`)**: o vendedor vê os R$ da PRÓPRIA linha
   (meta, falta, R$/dia, mês anterior) e o cartão "Sua meta do mês" é a meta
   dele; dos colegas, só o %. A `crm_metas_board` libera os valores da linha
   `r.id = auth.uid()`.
   **Vendido (09/12/2026, `20261266`)**: o cartão do topo ganhou a linha AZUL
   "Vendido" = faturado + aguardando faturamento, contra a mesma meta
   (`crm_metas_vendido(ano, mes)`, jsonb; R$ do time só gestor, R$ da própria
   linha para a pessoa, % sempre). A barra de cima continua o faturado da
   `crm_metas_board`, que NÃO foi tocada. ⚠️ O vendido exclui o pedido cuja
   nota principal é de bonificação (como o Placar) — assim todo faturado está
   dentro dele e ele nunca fica abaixo; parcela `agendado` fica fora.
   A LISTA (pódio, ranking, linhas) troca entre Faturado e Vendido
   (`?base=vendido`, `20261267`: `vendedores` no jsonb, mesma privacidade); o
   cartão do topo e o "na meta" seguem o faturado. A semana é só faturado.
   Achados na leitura, NÃO corrigidos: o rodapé das Metas diz "status pedido" e
   a RPC conta só faturado sem serviço; o vendedor cria PDV e não edita.

### Documentação do Ops — `/documentacao` (26/10/2026)
Mesmo motor do Sales, copiado para `apps/ops` (item "Documentação" na seção Ajuda
do `Layout.tsx`). 20 seções, 88 prints. `comuns.ts` (Vender, Bugs, Perfil),
`campo.ts` (Ordens de Serviço) e `comercial.ts` (Minha Equipe, Chat) são as
MESMAS telas do Sales, com o texto vindo de lá — mudou a tela, mude nos dois.
1. ⚠️ **Fixture de tabela que várias áreas leem responde por ROTA** (`porRota` em
   `fx_logistica.ts`, `daProducao` em `fx_suprimentos.ts`): `warehouse_stock`,
   `carboze_orders`, `production_orders`… Sem isso a área que vem por último em
   `areas.ts` atropela as outras (a Produção mostrava "falta insumo" em tudo).
2. ⚠️ O mock ignora `.not()`/`.or()`: o print do Rastreio data entregues e
   cancelados com mais de 30 dias para não saírem em dobro.
3. Achados na leitura, NÃO corrigidos: Produção, Suprimentos e Logística não
   mudam para gestor (`canManage` fixo `true` na Produção; Aprovar/Reprovar das
   Viagens à vista de qualquer usuário do Ops); o Dashboard de Produção mostra
   `envase`/`rotulagem` sem rótulo, em minúsculo.

### Documentação do Marketing — `/documentacao` (26/10/2026)
Mesmo motor, em `apps/mkt` (item na seção Ajuda do `Layout.tsx`). 19 seções, 79
prints. `ecommerce.ts` e `esteira.ts` documentam as telas IDÊNTICAS do Admin (e a
Esteira/Mensagens do Atendimento): o texto foi escrito para ser copiado para lá.
Ordem combinada dos próximos (a do seletor de apps): TI, Atendimento, Admin,
Academy; Finanças por último.
1. ✅ **Corrigido no caminho: o pino do Mapa do quadro saía QUEBRADO, também em
   produção** — o Leaflet 1.9 prefixa o caminho detectado pelo CSS ao PNG
   importado. `delete L.Icon.Default.prototype._getIconUrl` antes do
   `mergeOptions` (`BoardMap.tsx`). Componente novo com Leaflet: o mesmo par.
2. ⚠️ O `client.ts` do mkt exporta `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY`, e o
   mock do harness também precisa exportá-las.
3. Achados na leitura, NÃO corrigidos: a home do Marketing ainda é a tela
   provisória ("Estamos montando…", dois atalhos); Campanhas é "Em construção";
   na Esteira, "Últimos envios" não tem ícone para lido/entregue/falhou, a
   Régua de recompra mostra os números do quadro de entrega no topo, e o
   contador "N/6 ligadas" soma recompra e carrinho mas divide por 6.

### Documentação do TI — `/documentacao` (26/10/2026)
Mesmo motor, em `apps/ti` (item na seção Ajuda do `Layout.tsx`). Áreas do
harness: demandas (Visão geral + quadro), sistema (Status + Academy), usuarios
(Usuários, Estrutura, Quem recebe a venda), auditoria (Central, Acompanhamento,
Último acesso, Adoção do Chat). `comuns.ts`/`comercial.ts` são os do Sales/Ops/Mkt.
1. ⚠️ Usuários, Estrutura, Status e Academy NÃO mudam para gestor; Auditoria,
   Acompanhamento e Último acesso só RESPONDEM a gestor (o banco recusa o resto) —
   por isso os prints dessas três são todos do gestor.
2. ⚠️ `carbo_status_aviso` e `academy_acessos_fila` respondem por ROTA no harness:
   fora de `/status` e `/academy` voltam vazias, senão a tarja e o selo aparecem em
   todo print. `profiles`/`carbo_bug_reports` idem (usuarios, demandas).
3. Sem print de "Conta criada!" (o mock devolve null nas edge functions).

### Documentação do Atendimento — `/documentacao` (26/10/2026)
Mesmo motor, em `apps/atendimento` (item na seção Ajuda). 11 seções, 44 prints.
`esteira.ts`/`fx_esteira.ts`/`shots_esteira.mjs` são CÓPIA do Marketing (a mesma
tela); a área própria é `conversas` (a lista e a conversa aberta). Sem Minha Equipe
(o app não tem a tela).
1. ⚠️ O campo de data do "Agendar" só sai em pt-BR com `LANG=pt_BR.UTF-8
   LANGUAGE=pt_BR` na captura; sem isso o Chromium mostra `10/26/2026 PM`.
2. Achado, NÃO corrigido: em 1440 px o painel "Respostas rápidas" fica em parte
   atrás da coluna da lista (o print foi feito em 1920).
3. **Painel do atendimento e aba Assuntos** (06/11/2026): `secoes/painel.ts`
   (seções `painel` e `painel-assuntos`, `papel: "gestor"`), prints em
   `shots_painel.mjs` (área `painel`, fixtures `fx_painel.ts`/`fx_assuntos.ts`,
   marcadores em `m_painel.json`). O bloco "Como as contas funcionam" espelha as
   DEFINIÇÕES do cabeçalho da `20261148` — mudou a conta lá, mude o texto.
   ⚠️ O `<main>` do painel rola por dentro: `fullPage` não pega; use viewport
   alta para o elemento estar na tela no recorte.
4. **Pós-venda** (29/12/2026): `secoes/posvenda.ts` (seções `pos-venda`,
   `pos-venda-caso`, `pos-venda-painel`), prints em `shots_posvenda.mjs`
   (fixtures `fx_pendencias.ts`, marcadores em `m_posvenda.json`). O print do
   passo do reembolso chega lá pelo "Cliente escolheu" da conversa (o caso do
   harness vive na memória da página). ⚠️ O pedido aberto rola por dentro:
   role o cartão do passo ao topo antes de recortar.
   O status cru do Melhor Envio ("released", "received") sai em português por
   `lib/rastreioStatus.ts` (`statusDoMelhorEnvio`); palavra desconhecida
   aparece como veio.

### Documentação do Admin — `/documentacao` (26/10/2026)
Mesmo motor, em `apps/admin` (item na seção Ajuda). Áreas próprias: `painelcom`
(Dashboard Comercial, Dados Comerciais, Aprovações, Tabela de preços) e `paineis`
(Mapa da Conquista, Portal de Vendas, Licenciados, Placar de Metas, Suprimentos,
Configurar Metas). `ecommerce.ts`/`esteira.ts` são CÓPIA do Marketing (as mesmas telas).
Com isso os OITO apps + Academy/Portal/md têm documentação; falta só o Finanças.
1. ⚠️ O mock ignora `.range()`: `lerTudo`/`lerSemTeto` relê PARA SEMPRE quando a
   fixture tem ≥ 1.000 linhas (tela presa no esqueleto, sem erro). Fixture < 1.000.
2. ⚠️ O mapa do Mapa da Conquista lê o IBGE (bloqueado no harness): o shot o
   intercepta e serve `public/data/brazil-states.geojson`.
3. Achados, NÃO corrigidos: no Configurar Metas o diálogo abre com Vendedor em
   branco ao editar e "+ Meta padrão" sem vendedores (`activeMembers` filtra campos
   que `carbo_team_members` não devolve); o realizado de lá conta `quote` (o Placar
   não); o rodapé do Placar diz "configuração no Carbo Ops"; Licenciados escreve
   "Leves E Caminhonetes"; na Aprovações a 1440 px o ✕ de recusar sai cortado.

### Documentação do Finanças — `/documentacao` (27/10/2026)
Mesmo motor, em `apps/financas` (item na seção Ajuda). 29 seções, 105 prints.
Áreas do harness: contas (pagar, receber, conta nova no Bling, baixa,
assinaturas, fluxo, painel, cadastros), vendasfin (faturamento, criar no Bling,
NFS-e, comissão, pedidos), compras (compras e suprimentos) e config
(Funcionários, Bling 1/2, NFS-e Nacional). Com isso os OITO apps têm documentação.
1. **"Bling desconectou? Como conectar de novo"** (`bling-conexao`, pedido do dono
   do processo para o time não depender dele): conferir a empresa no Bling antes,
   o passo a passo com print de cada estado (`?mock=desconectado|expirado|falhou`
   no harness) e os erros do retorno. Tela de integração mudou ⇒ refaça os prints.
2. **"Conta nova no Bling"** (`nova-conta`) e **"Criar o pedido e a NF no Bling"**
   (`criar-no-bling`) explicam campo a campo, com "Antes de salvar/confirmar,
   confira" no fim. ⚠️ Tom neutro: o checklist diz o que conferir, nunca que
   alguém costuma errar (pedido do dono do processo).
3. O `mockClient.ts` daqui responde `functions.invoke` por `FIXTURES["fn:<nome>"]`
   e aplica `.lt`/`.gt` — copie para os outros harnesses se precisar.
4. Achados, NÃO corrigidos (o "Renovar" do Bling 1/2 já tem a trava
   `.eq("refresh_token", …)` e relê o vencedor — conferido em 02/12/2026): conectar o
   Bling 1 não exige gestor; Suprimentos deixa qualquer um ajustar estoque (clique
   na barra do hub) e editar o mínimo; NF de compra abre com 1 parcela mesmo com
   prazo 30/60/90 da OC; Movimentações mostram o produto pelo id; NFS-e Nacional
   corta a coluna Arquivos a 1440 px; meses partidos no calendário de aniversários.

### Carbo Pré-Vendas — o OITAVO app (06/10/2026)
`prevendas.carbohub.com.br`, flag `carbo_prevendas`, cor lima `#65A30D`. É o
app dos SDRs: qualificam o lead e repassam ao closer (que trabalha no Sales).
Nasceu como o `atendimento` nasceu: **só a casca**, sem tela de pré-venda —
as telas entram quando o dono do processo descrever a lógica.

```
apps/prevendas/                      cópia do atendimento SEM Conversas/Esteira/Mensagens
packages/shell/src/apps.ts           seletor (antes do Sales: pré-venda → venda)
apps/ti/src/lib/interfaces.ts        a caixinha de acesso
carbohub-landing/src/lib/apps.ts     o azulejo do Hub (OUTRO repo)
supabase/migrations/20261046…        carbo_interface_e_interna: É time interno
```

1. ⚠️ **Ele CARREGA cópias dos arquivos replicados**, e eles passam a ser
   OITO, não sete: `pages/Vender.tsx`, `lib/quotePdf.ts`, `useVendas`,
   `useCarbozeVendas`, `useLeadOrcamento`, `useDescarbOS`, `useMeuEstoque`,
   `BugButton`, `BloqueioAoVivo`, `sfxVenda`, `useEcommerceNotifications`,
   `ui/select.tsx` e `lib/sso.ts` — todos byte a byte iguais aos do
   `atendimento` no dia da criação (conferido por md5). As seções acima ainda
   dizem "sete"; **onde disser sete, conte este também.**
2. **A entrada é o MESMO portão do `atendimento`**: exige cadastro em `profiles`
   **e** a flag. `profile == null` não entra — lojista e licenciado usam a MESMA
   tabela. Liberar alguém é marcar "Carbo Pré-Vendas" no Admin; não há regra
   por perfil (head/TI) aqui, igual ao atendimento.
3. **Sem `lib/interfaces.ts` no app**, de propósito: a cópia do `atendimento`
   não é importada por nada (código morto, e já divergente das do admin/ti).
   Uma terceira cópia morta seria mais uma para divergir.
4. ⚠️ **Passos FORA do código, sem os quais ele não abre:** projeto no Vercel
   com Root Directory `apps/prevendas`; o DNS do subdomínio; e
   `https://prevendas.carbohub.com.br` em Supabase → Auth → URL Configuration →
   Redirect URLs.
5. A cor foi escolhida por MEDIDA de matiz (lima a 47° do Ops e 57° do Portal
   de Vendas; ciano caía a 10° do TI). Ela aparece em quatro lugares — Home do
   app, chip do `interfaces.ts`, `packages/shell`, azulejo do Hub — e os quatro
   têm de concordar.
6. ⚠️ **Conferido 1:1 contra o `atendimento` no dia seguinte, e havia um
   QUINTO lugar.** Edge function chamada pelo NAVEGADOR tem lista própria de
   origens (CORS), e duas que todo app usa estavam paradas no tempo:
   `call-token` (chamada de voz do Carbo Chat) e `send-email` ("enviar
   orçamento por e-mail" no `/vender`). Recusavam TI, Marketing, Atendimento e
   Pré-Vendas — `Failed to fetch`, sem linha no log. Hoje aceitam qualquer
   `https://*.carbohub.com.br` (a fronteira do SSO), como o `bling-sync` já
   fazia. As duas estavam FORA da lista `dep` — por isso a lista não aprendia
   app novo, e o `call-token` do repo nem compilava. ⚠️ O `_shared/cors.ts` do
   WhatsApp continua FECHADO de propósito (escreve pelo número da empresa); o
   Pré-Vendas não o usa.
7. **A pipeline dos SDRs é o `f14`, na MESMA tabela do Sales** (`crm_sales_leads`)
   — é isso que faz a coluna "Oportunidade Qualificada" repassar ao closer sem
   código novo (RPC `crm_sales_lead_repassar` → card no Inbound/f11).
   ```
   Prospecção · Primeiro Contato · Qualificação · Conexão com Decisor ·
   Agendamento · Reunião Realizada · Oportunidade Qualificada · Follow-up · Descartado
   ```
   ⚠️ **Os arquivos do CRM são IDÊNTICOS no `crm` e no `prevendas`** (14,
   conferidos por `cmp`): `types/crm.ts`, `pages/Pipelines.tsx`,
   `components/crm/*` (menos `LeadDrawer`), `components/kanban/KanbanDnd.tsx`,
   `useCRMLeads`, `useRepasse`, `useLeadPorId`, `useArquivarLead`, `lib/sfx.ts`.
   Fonte da verdade = `apps/crm`; editou lá, copie. A ÚNICA diferença mora em
   `lib/funisDoApp.ts`, PRÓPRIO de cada app: quais pipelines aparecem, a padrão,
   e o recorte da visão "Todos" (o Sales exclui o f14; o Pré-Vendas só o f14).
   ⚠️ Dois ids reaproveitados de propósito: `repassado` (= "Oportunidade
   Qualificada", é o que dispara o repasse) e `descartado` (pede motivo). Id novo
   ali daria a coluna sem o comportamento, calado.
   ⚠️ `funnel === "f12"` virou `isFunilDeSdr()` — descarte em vez de perda e o
   bloco de qualificação valem para os DOIS funis de SDR.
   ⚠️ Sem linha em `crm_stage_sla` para o f14: prazo por etapa é do gerente.
   ⚠️ **DESDE 09/10/2026 QUATRO deles DIVERGEM, por decisão do dono do
   processo** (*"não é para mexer no crm, apenas no prevendas, crm é interno
   100% e já está consolidado"*): `types/crm.ts`, `components/crm/LeadForm.tsx`,
   `components/crm/DealDetail.tsx` e `pages/Pipelines.tsx` do `prevendas`
   ganharam a QUALIFICAÇÃO DE POSTO (`perguntasDeQualificacao`). **Não copie o
   `crm` por cima deles**, nem o contrário; correção que valha para os dois
   entra nos dois à mão. Os outros dez continuam idênticos.
   ⚠️ **Desde 13/10/2026 são CINCO**: `components/crm/KanbanBoard.tsx` do
   `prevendas` ganhou colunas `86vw` + snap no celular (passada mobile), e o
   do `crm` ficou como estava pela mesma regra. Os outros nove, idênticos.
   **A qualificação do Pré-Vendas** (f14 e o closer f15): o lead é POSTO já
   cliente de quem indica, nunca prospecção a frio nem PDV do nosso cadastro.
   Perguntas: Quantos postos (rede) · Quem decide no posto · Movimento do
   posto · Como o posto reagiu à indicação · Próximo passo combinado. Origem
   nasce "Indicação". ⚠️ As quatro últimas reusam as colunas `qual_volume`,
   `qual_decisor`, `qual_dor`, `qual_prazo` (só o RÓTULO muda); só
   `qual_postos` é coluna nova (`20261063`, int) — é o POTENCIAL: rede de 20
   postos (RCM) começou com R$ 70 mil, rede de 4, bem menor. A RPC de repasse
   (compartilhada) passou a copiá-la; no Outbound do Sales ela vem nula.
8. **O closer do Pré-Vendas é o `f15`** — as MESMAS etapas do Inbound
   (`STAGES_INBOUND`), numa pipeline independente do Sales. O repasse do f14
   cai no f15, nunca no Inbound: a RPC `crm_sales_lead_repassar` ganhou um
   CASE no destino (`20261048`, trocado no texto VIVO da função, com trava que
   aborta se ele não for o esperado), espelhado por `funilDoCloser()` em
   `types/crm.ts`. ⚠️ Mudou um, mude o outro. O Sales exclui f14 **e** f15 da
   visão "Todos" (`recorteDoApp`).
9. **"Dados de faturamento" do card = os campos do `/vender`**, na mesma ordem,
   inclusive Cidade e UF (antes: "ficam em Cliente / Contato", onde eram só
   leitura — não havia onde preenchê-las). E o "Gerar venda" do detalhe mandava
   endereço VAZIO escrito no código; hoje os dois caminhos usam
   `leadParaVender()`. Campo novo no faturamento precisa atravessar essa função
   e o efeito `fromLead` do `Vender.tsx`.
10. **`/vendas` do Pré-Vendas = a tela do Sales PORTADA**, com três diferenças e
    só elas: os dados vêm da RPC `carbo_prevendas_vendas` (`20261049`) — só o
    pedido ligado por `crm_lead_orders` a card f14/f15 —, as colunas "Vendedor /
    Criado por" viram **SDR / Closer**, e as duas aparecem para TODOS.
    ⚠️ **A tela do Sales NÃO muda**: a venda do Pré-Vendas aparece lá como
    qualquer outra (dono do processo, 06/10/2026).
    ⚠️ O recorte mora no BANCO, não na tela: a RLS de `carboze_orders` mostra ao
    colaborador só o que ele vendeu, e o SDR não é o vendedor — sem a função ele
    nunca veria a venda que originou. Gestor vê todas, SDR as que repassou,
    closer as que fechou. SECURITY DEFINER guardada por `carbo_e_time_interno()`.
    ⚠️ Ela é plpgsql e devolve `jsonb` para NÃO virar dependente da
    `carbo_vendas_metrica` (republicá-la já derrubou tela). Chamada no SQL
    Editor volta VAZIA — sem usuário, a guarda devolve nada; isso está certo.
    ⚠️ `pages/Vendas.tsx` do Pré-Vendas é CÓPIA divergente da do `crm`, não
    idêntica: corrigiu algo lá, traga para cá. A chave do hook começa com
    `carboze_vendas` para as mutações do `useCarbozeVendas` a invalidarem.
11. **`/resultados` do Pré-Vendas** — repassados, fechados, conversão, receita e
    tempo até fechar, por closer e por SDR. RPC `carbo_prevendas_repasses`
    (`20261050`), mesmo recorte e mesma guarda da `carbo_prevendas_vendas`.
    ⚠️ É COORTE pela data do REPASSE (o `created_at` do card f15): "dos que
    repassei em outubro, quantos fecharam", mesmo fechando em novembro. Filtrar
    pela data do fechamento misturaria meses e a taxa passaria de 100%.
    ⚠️ Quem não é gestor vê só o que ELE repassou, mesmo que a função também
    devolva o que ele pegou como closer — a visão do closer é outra tela,
    combinada para depois.
12. **Gestor vê TUDO, colaborador só o PRÓPRIO** (dono do processo, 14/10/2026,
    `20261081`). Gestor = `carbo_prevendas_gestor()` = `carbo_is_gestor` (a
    MESMA flag de função do Admin que o `isGestor` da tela usa) **e** o app
    (`carbo_tem_app(['carbo_prevendas'])`, admin passa). Antes o banco
    perguntava `crm_is_gestor()` (head/command/ti), e um gerente marcado gestor
    via tela de gestor com os dados de colaborador.
    ⚠️ É SOMADA (OR) a `crm_is_gestor()` em `carbo_prevendas_vendas`,
    `carbo_prevendas_repasses`, `crm_list_vendedores` e nas regras de SELECT/
    UPDATE de `crm_sales_leads` — e nos cards **só para f14/f15**: o Sales não
    muda. Textos trocados a partir do banco; o antes está em
    `carbo_backup_funcoes` e `carbo_backup_policies`.
    ⚠️ Os cartões do topo do Pipeline saem da MESMA lista do quadro (já no
    escopo), não do `useCRMStats`, que lia o funil inteiro.
    ⚠️ **SDR vê no f15 SÓ o que ELE repassou** (`20261082`): o card do closer
    nasce com `created_by` = o SDR, e a FILA aberta do repasse
    (`origin_lead_id` sem `assigned_to`) deixou de valer para o f15 — antes
    o banco entregava a qualquer SDR os repasses dos colegas ainda sem
    closer. Quem pega card do f15 é o closer, que é GESTOR (desenho do dono:
    quem opera pipeline é colaborador, closer é gestor). No Sales a fila
    continua aberta: lá o closer pode ser colaborador.
    ⚠️ **Ver não bastava: AGIR também** (`20261093`, 16/10/2026). As ações do
    card perguntavam só `crm_is_gestor()`, então o gestor-por-flag via o card
    e levava "sem permissão" em timeline, fixar, histórico de responsáveis,
    transferir, arquivar/desarquivar, repassar, comentar e abrir por link.
    Hoje todas somam `carbo_prevendas_gestor_do_lead(p_lead)` (gestor do
    Pré-Vendas E card f14/f15). `crm_sales_lead_pegar` recusa o f15 a quem não
    é gestor (o SDR pegava o próprio repasse), e o `crm_lead_detalhe` perdeu a
    fila aberta no f15 (a `20261082` só a tirou das policies).
    ⚠️ **NULL num `if not (...)` LIBERA.** `crm_lead_detalhe` e
    `crm_lead_comentar` guardavam com `... or assigned_to = auth.uid()`: card
    sem responsável dá NULL, `not NULL` não dispara o `raise`, e qualquer
    interno abria/comentava o card por link — no Sales também. Hoje é
    `if not coalesce((...), false)`. Guarda nova em plpgsql: coalesce, sempre.
    ⚠️ Arrastar o card para Oportunidade Qualificada/Descartado abre diálogo:
    o `onDragMove` devolve `false` e o quadro DESFAZ o movimento otimista
    (cancelar deixava o card na coluna errada na tela); recusa do banco
    desfaz pela promise. Só no `prevendas` — o `KanbanBoard` do `crm` é outro.
    ⚠️ **O card do closer (f15) só o closer e o gestor ALTERAM** (`20261094`).
    O repasse grava o SDR em `created_by`, e `created_by = eu` é o que as
    regras de escrita perguntam — pela API o SDR movia, editava, arquivava,
    apagava e repassava de novo o card do closer. Hoje há policy RESTRITIVA
    de UPDATE/DELETE (`crm_sales_leads_f15_so_closer_*`: responsável, gestor
    antigo ou gestor do Pré-Vendas) e `arquivar`/`repassar` não aceitam mais
    "criei" no f15. Restritiva soma com E: só tira, nunca abre; fora do f15 é
    `true`. Comentar continua livre. A tela espelha com `somenteLeitura`
    (`DealDetail`) e `podeMover` (`KanbanBoard`/`Pipelines`, só `prevendas`).
12b. **Repassar é UM gesto, sem diálogo** (dono do processo, 19/10/2026: *"preciso
    que não seja difícil passar o lead"*). Soltar em "Oportunidade
    Qualificada", Avançar a partir de Reunião Realizada, clicar na etapa no
    card aberto ou CRIAR o lead pelo "+" da coluna chamam
    `crm_sales_lead_repassar` direto. O diálogo "Passar ao closer" saiu — o
    aviso de qualificação faltando se lia como formulário obrigatório. A
    qualificação continua OPCIONAL; recado ao closer vira comentário.
    ⚠️ **Criar na coluna nasce na etapa ANTERIOR e a RPC repassa**: antes o card
    ganhava só a etapa e o closer nunca recebia. Se a RPC recusar, ele fica
    visível em Reunião Realizada, não parado numa coluna que mente.
    ⚠️ **Repassar DE NOVO volta o card** (`20261098`): a RPC é idempotente e
    devolvia a cópia existente ANTES do `update stage = 'repassado'` — o SDR
    tirava o card da coluna e ele nunca mais voltava. Hoje o ramo "já existe"
    move o card de volta, tira a cópia do closer do arquivo se estava lá, e
    marca "Repassado de novo" nas DUAS timelines. A cópia NÃO é recriada (tem o
    trabalho do closer). A RPC é a mesma do Sales: lá o bug era igual.
    ✅ Aplicada em 19/10/2026 (`corrigida = true`). ⚠️ A 1ª tentativa ABORTOU:
    a âncora em texto exato achou 0 no texto vivo — produção difere do repo no
    espaçamento. Troca por texto vivo casa por PADRÃO (`\s+`), sempre exigindo
    UMA ocorrência; e o BLOCO 0 mostra o `trecho` para não adivinhar.
    Só no `prevendas` (`Pipelines`, `DealDetail`, `LeadForm`, já divergentes);
    o Sales segue com o diálogo.
13. **Sem Carbo Chat** (dono do processo, 14/10/2026): sem menu, sem card na
    home, sem `ChatProvider`; `/chat` volta para a home.
14. **`/atendimento` é a CASCA da tela de Conversas, sempre vazia** (dono do
    processo, 14/10/2026): o time atende pelo WhatsApp Web, e a tela mostra
    onde isso vai morar ("Nenhum número de WhatsApp ativo para o Pré-Vendas").
    ⚠️ Ela NÃO lê banco: `carbo_wa_numeros`/`carbo_wa_conversas` são as caixas
    da EMPRESA, e ligá-la a elas mostraria ao SDR as conversas dos clientes do
    e-commerce. Número próprio do Pré-Vendas entra com `funcao` própria e a
    leitura filtra por ele.

### Assistente do site do CarboVapt — o chat de carbovapt.com grava aqui (23/12/2026)
Pedido do dono do processo: o Roberto (o chat da landing page, repo
`LandingPage_carbovapt`, `assets/assistente.js`) atendia e nada chegava ao
sistema; quem informava o WhatsApp e saía no meio sumia.

```
LandingPage_carbovapt  assets/assistente.js      o chat; manda um evento por etapa
                       index.html                window.CARBOVAPT_CONFIG.webhook = a função abaixo
supabase/functions     vapt-chat-eventos         recebe (navegador, sem login, sem segredo)
                       _shared/vaptChat.ts       TODA a regra: origem, limpeza, etapa (vitest: src/test/vapt-chat)
migrações              20261311                  carbo_vapt_chat_conversas · _eventos · _registrar · _faxina
                       20261312                  carbo_vapt_chat_quadro · _detalhe · _marcar (o quadro)
apps/atendimento       /assistente-do-site       AssistenteSite + ConversaAberta + useAssistenteSite + lib/assistenteSite
```

1. ⚠️ **Quem chama é o navegador de um desconhecido.** Não cabe segredo numa
   página pública, então a guarda é: só as origens do site, corpo de 16 KB,
   SÓ campos conhecidos com teto, e freio no banco (80 eventos por conversa,
   3.000 em 10 min e 600 conversas novas por hora por origem, `20261313`). A
   origem é um resumo do IP (`cf-connecting-ip`), nunca o IP.
   ⚠️ O freio por origem é de ABUSO, não de uso: sem o endereço, todo mundo
   divide a mesma origem, e um limite apertado descarta lead calado (429 que
   ninguém vê, com o chat funcionando).
2. ⚠️ **A ETAPA é do TIPO do evento, nunca do corpo, e só anda para a frente**
   (`etapa_ordem`). Etapa nova entra em `ETAPAS` (`vaptChat.ts`), no CHECK da
   tabela e numa COLUNA de `lib/assistenteSite.ts` — a função do quadro só
   devolve as etapas que a tela pede, então etapa sem coluna some da tela.
3. ⚠️ **`pago` NUNCA vem do chat.** O `pagamento_aprovado` do navegador vira a
   etapa `pagamento_informado` ("Diz que pagou"). `pago`/`pago_em` só mudam em
   `carbo_vapt_chat_pagamento_marcar` (`20261315`), com o que o ASAAS disse.
3c. **Confirmação no WhatsApp** (`20261316`, `_shared/vaptConfirmacao.ts`,
   `vapt-chat-confirmacao`, cron `vapt-chat-confirmacao-1min`): quando a
   conversa do site termina, a CarboVapt manda pelo número do CarboVapt
   (`1274076859132981`) um MODELO com pergunta e botões —
   `vapt_confirmacao_agendamento` ({{1}} nome, {{2}} veículo, {{3}} Centro,
   {{4}} preferência, {{5}} pagamento) para quem terminou o agendamento, e
   `vapt_contato_consultor` ({{1}} nome, {{2}} veículo) para quem saiu pela
   dúvida ao consultor. A resposta abre a conversa na caixa do Atendimento.
   ⚠️ Só sai com o modelo APPROVED na conta do número
   (`carbo_wa_modelos_meta`): aprovar o modelo é o que liga, e
   `carbo_vapt_chat_confirmacao_config.ativo` é o interruptor de emergência.
   ⚠️ Sem fila antiga: só conversa terminada há menos de 30 minutos e quieta
   há 90 segundos. Uma por conversa, uma por telefone a cada 12 h; fora
   teste, "não contatar" e conversa já atendida. Envia uma vez, nunca reenvia.
   O chat pergunta a `vapt-chat-eventos` (GET) se a confirmação daquele tipo
   está valendo, e SÓ então diz ao cliente "vamos te enviar uma mensagem";
   sem modelo aprovado ele mantém o botão de abrir o WhatsApp.
3d. **Retomada no WhatsApp** (`20261317`): quem deixou o telefone e parou no
   meio recebe, 1 hora depois, o modelo `vapt_retomada_atendimento` ({{1}}
   nome), pelo mesmo robô. A regra de QUEM recebe (confirmação e retomada)
   mora numa função só, `carbo_vapt_chat_confirmacao_candidatas`; o cron
   pergunta `carbo_vapt_chat_confirmacao_pendente()` antes de chamar o envio.
   ⚠️ Só entre `retomada_das` e `retomada_ate` (8h–21h de Natal); parado há
   mais de 18 h não recebe. Fica de fora quem terminou, pediu o consultor,
   caiu em "sem Centro", abriu o WhatsApp pelo botão, voltou ao site em outra
   conversa, ou recebeu qualquer mensagem nossa em 24 h. A chave das
   confirmações é (conversa, tipo): quem recebeu a retomada e voltou para
   terminar ainda recebe a confirmação.
3e. **Os modelos do assistente são lidos na Meta** (`20261318`): eles foram
   criados direto no WhatsApp Manager, e o aviso de status da Meta só
   ATUALIZA linha que já existe no catálogo. Enquanto faltar algum dos três
   como APPROVED (`carbo_vapt_chat_modelos_faltando()`), o cron
   `vapt-chat-modelos-5min` chama `vapt-chat-confirmacao?modelos=1`, que lê
   os três na Meta e grava em `carbo_wa_modelos_meta`. Com os três
   aprovados, para sozinho.
3b. **Pagamento pelo Asaas** (`20261315`, `_shared/vaptPagamento.ts`), com
   validade de 30 minutos. **Cartão**: `vapt-chat-cobranca` abre um checkout
   hospedado (`POST /v3/checkouts`; o cliente preenche CPF, e-mail, endereço
   e cartão LÁ). ⚠️ Essa página proíbe abrir embutida (`frame-ancestors
   'none'`): é sempre outra aba. **Pix**: sai DENTRO da conversa — o chat
   pede o CPF/CNPJ, e a função cria uma cobrança Pix direta (`/v3/customers`
   + `/v3/payments` + `pixQrCode`) e devolve o copia e cola e o QR Code. O
   documento vai SÓ ao Asaas, não ao nosso banco; o id da cobrança (`pay_…`)
   é guardado em `checkout_id`. A função também responde ao chat se já pagou;
   `asaas-webhook` recebe o aviso.
   **Cartão dentro da conversa** (quando o chat manda `cartao`): o formulário
   é do chat e a função cobra na hora (`POST /v3/payments` com `creditCard`,
   `remoteIp` = IP do pagador). ⚠️ DADO DE CARTÃO NÃO SE GUARDA E NÃO VAI PARA
   LOG: entra no pedido, vai ao Asaas e some. ⚠️ Cobrar cartão não é
   idempotente: sem resposta clara do Asaas (tempo esgotado, 5xx) NÃO se
   tenta de novo; a cobrança fica "aguardando" e o aviso do Asaas, achado
   pela conversa, marca como paga. Recusa do Asaas (400) volta 402 ao chat. ⚠️ O VALOR é do banco
   (Leve 700, Pesado 1.400, pela categoria do orçamento), nunca do pedido.
   ⚠️ Pago é final: recusa/expiração atrasada não desfaz. ⚠️ Pago chega por
   DOIS caminhos — o aviso, e a nossa pergunta ao Asaas quando o chat consulta
   (no máximo uma a cada 6 s por cobrança) — porque o aviso pode atrasar ou
   nem estar cadastrado. ⚠️ O webhook devolve **200** até para o que não
   interessa: outro código conta como falha e 15 seguidas pausam a fila do
   Asaas. Segredos: `ASAAS_API_KEY` (o ambiente sai do prefixo da chave) e
   `ASAAS_WEBHOOK_TOKEN`; sem a chave a cobrança responde 503 e o chat segue
   pelo consultor. Checkout recusado pelo Asaas com 400 é tentado de novo SEM
   os dados do cliente (telefone digitado errado não pode impedir o
   pagamento); se ainda falhar, o 502 leva em `detalhe` o motivo que o Asaas
   deu (`motivoSemChave`), que também fica em `carbo_vapt_chat_cobrancas.erro`.
4. `teste = true` é o cliente de teste da equipe: fica fora do quadro normal
   (botão "Testes") e a faxina o apaga depois de 30 dias.
5. O quadro NÃO tem arrastar: a coluna é o último passo que a pessoa deu. O que
   o time faz é "Marcar como atendida" (`atendida_em/por/nota`), que NÃO mexe em
   `atualizado_em` — ele é a última atividade do CLIENTE, e é por ele que o
   quadro ordena e a janela de dias conta.
6. Tabelas sem policy ⇒ sem Realtime: a tela relê a cada 60 s.
7. O fim da conversa no site continua sendo o botão do WhatsApp. O encerramento
   automático ("entraremos em contato") só liga com
   `confirmacaoAutomatica: true` no `CARBOVAPT_CONFIG`, quando o sistema enviar
   a confirmação sozinho (evento `confirmacao_whatsapp`).
