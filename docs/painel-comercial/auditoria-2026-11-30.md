# Painel Comercial (admin.carbohub.com.br/painel-comercial) — auditoria de números

Auditoria só de leitura, feita no código em 30/11/2026. Nenhum arquivo do repositório foi alterado.
Rota: `apps/admin/src/App.tsx:97` → `pages/DashboardComercial.tsx`. Os endereços antigos `/comercial/dashboard`, `/dashboards/comercial`, `/dashboards/estrategico` e `/` levam para ela (linhas 68, 112, 125, 126).

Fontes que a tela usa:

| hook | lê | data | regra |
|---|---|---|---|
| `useDashComercial` | `carbo_vendas_metrica` (paginado com `lerTudo`) + `carboze_orders.customer_doc` | `data_efetiva` | `conta_metrica` no navegador. **Não olha `excluir_metricas`.** |
| `useComercialCanais` | `carbo_vendas_metrica` (lerTudo) + `carbo_pdvs_serie_mensal` | `sale_date ?? created_at` (texto UTC) | `conta_metrica` e status ≠ cancelado. Seleciona `excluir_metricas` e **não usa**. |
| `useServicosNfse` | `carbo_nfse_visao` (lerTudo) | `emitida_em.slice(0,10)` = **dia UTC** | papel `emitida`, não cancelada, `valor_liquido` (vLiq) |
| `useUnidadesVendidas` | `ecommerce_orders` (ordered_at, BRT) + `carbo_vendas_metrica` (data_efetiva) | duas datas diferentes | on-line: paid/shipped/delivered; equipe: `conta_metrica`, segmento ≠ online |
| `useConsumoEstabilizador` | `useUnidadesVendidas({})` + `mrp_bom` | todo o histórico | ignora os filtros, de propósito |
| `useCanalMetas` / `crm_metas_resolvidas_ano` | `canal_metas` / metas dos vendedores | ano corrente | duas metas diferentes na mesma tela |

Definição de `conta_metrica` (definição viva em `20261029000000_faturamento_exclui_remessa_de_entrega_futura.sql:163-170`; a `20261135` só acrescentou `valor_venda`/`valor_frete`):
status ∉ {quote, cancelled} E não é natureza de bonificação E não é natureza de remessa/entrega futura E (NF da matriz válida OU NF da filial válida OU **status ∈ {invoiced, shipped, delivered}**).
`data_efetiva = coalesce(sale_date, created_at::date)`. O `::date` usa o fuso da sessão (UTC no Supabase).
Nada ali olha `excluir_metricas`.

---

## (a) Os números da tela e a definição exata de cada um

Filtros do topo (`?de=&ate=&vendedor=&canal=`, `useFiltrosComerciaisUrl`). **Sem filtro = todo o histórico.** O filtro de Canal só chega ao `useDashComercial`. O de Vendedor chega ao `useDashComercial` e ao `useComercialCanais`, nunca à NFS-e.

| # | Rótulo na tela | Definição |
|---|---|---|
| 1 | **CarboZé on-line** (+ "Venda X · Frete Y") | Σ`total` das linhas de `carbo_vendas_metrica` com `conta_metrica` E `segmento='online'`, com `data_efetiva` no período. É o bruto com frete; a quebra usa `valor_venda`/`valor_frete` da view. Subtítulo = nº de pedidos. |
| 2 | **Comercial Expansão** | O mesmo conjunto com `segmento ≠ 'online'`, inclusive nulo (= Consumo + Revenda + Não classificado). |
| 3 | **CarboVAPT** | Σ`valor_liquido` das NFS-e EMITIDAS, não canceladas, código 140101, com dia de emissão **em UTC** no período. Ignora vendedor e canal. Subtítulo = notas 140101, mais "outros serviços". |
| 4 | **Faturamento total** | (1)+(2) + **todas** as NFS-e emitidas válidas, inclusive os "outros" (170101 = comissão). Contagem = pedidos + notas. |
| 5 | **Total de Vendas** | nº de pedidos `conta_metrica` + nº de NFS-e (todos os códigos). |
| 6 | **Maior Venda** | max(`total` do pedido, `valor_liquido` da nota). |
| 7 | **Top Recorrência** | cliente com mais operações: pedidos (chave `carboze_orders.customer_doc`) + notas (chave `toma_doc`). |
| 8 | **Ticket Médio** (cartão) | (Σ produto + Σ serviço) ÷ (pedidos + notas). A linha "ticket de venda" é Σ`valor_venda` ÷ pedidos (só produto). |
| 9 | **Crescimento mês a mês** (4 cartões) | último mês da série (= **mês CORRENTE, parcial**) contra o anterior (fechado). Total = produto + serviço (outros inclusos); on-line, Comercial Expansão e CarboVAPT (valor 140101, mas QUANTIDADE = todas as notas). |
| 10 | **Evolução Mensal** — cabeçalho "N pedidos · R$ acumulado" | **só produto** (k.totalVendas, k.totalBRL). |
| 11 | 8 gráficos "Faturado · …" e "Vendas · …" | barras dos **últimos 12 meses contados a partir de hoje**, sempre; o número grande ("acumulado") é o do PERÍODO filtrado, ou de todo o histórico sem filtro. |
| 12 | **Crescimento Anual** (barra Real × linha Meta) | Real = total do mês (produto + serviço). Meta = soma de `crm_metas_resolvidas_ano` (metas dos VENDEDORES) do ano corrente. |
| 13 | **Evolução do Ticket Médio** — cabeçalho "média geral" | `k.ticketMedio` = **só produto**. O gráfico "Ticket · TOTAL" ao lado mostra outro valor (#8). |
| 14 | **Vendas por Canal** (5 linhas + %) | `useComercialCanais`: conta_metrica, por segmento; a linha CarboVAPT = `servicos.total` (com outros) e TODAS as notas. % sobre produto + serviço. **Ignora o filtro de Canal.** |
| 15 | **Crescimento de Clientes por Canal** | B2B e On-line: clientes distintos (`cnpj` da view, ou o nome) por mês, ativos/novos/acumulado, calculados **dentro do período filtrado**. PDV: `carbo_pdvs_serie_mensal` (cadastro, sem filtro nenhum). CarboVAPT: tomadores de NFS-e, com "novo" calculado sobre a base INTEIRA. |
| 16 | **Metas por Canal** (Consumo, Revenda, On-line) | Real = Σ`total` por segmento/mês do ano corrente, recortado também pelo período filtrado. Meta = `canal_metas`. Consumo sem meta cadastrada recebe **115% do mês anterior**, calculado na tela. |
| 17 | **Unidades · On-line** | `ecommerce_orders` paid/shipped/delivered por `ordered_at` (BRT), packs/unidades pelo mapa de SKU, receita = Σ total das linhas (produto, sem frete, inclui ML Full sem NF). |
| 18 | **Unidades · Comercial Expansão** + "Cobertura" | itens de produto final dos pedidos `conta_metrica` com segmento ≠ online, por `data_efetiva`. Cobertura = conta ÷ (conta + aguardando_nf/nf_invalida), sem as datas futuras. |
| 19 | **Estabilizador consumido** | todo o histórico, convertido pela BOM (INS-LIQ-CARBO). |

---

## (b) BUGS (com arquivo:linha e correção sugerida)

**B1 — `excluir_metricas` é ignorado no Painel (alta).**
`apps/admin/src/hooks/useDashComercial.ts:189` não seleciona a coluna e `:229` filtra só `conta_metrica`. O mesmo vale para `useComercialCanais.ts:99/124` (seleciona e não usa), `useUnidadesVendidas.ts:274` e `useComercialOrders.ts` (Dados Comerciais, cartões em `ComercialDados.tsx:445-453`).
A view não inclui a coluna em `conta_metrica`: o CLAUDE.md da `20261138` manda filtrar `conta_metrica and not excluir_metricas`. Resultado: os 20 pedidos de brinde (R$ 2.132,80, ago–out/26) e qualquer exclusão manual continuam somando no Painel, mas saem do Sales `/vendas` (`useCarbozeVendas` faz `.neq("excluir_metricas", true)`), do Placar e da comissão.
Correção: acrescentar `excluir_metricas` ao select e `&& !v.excluir_metricas` nos quatro hooks. Melhor ainda: fazer `conta_metrica` já incluir isso, numa republicação da view, ou criar uma coluna `conta_faturamento`.

**B2 — "Ver pedidos →" abre outro conjunto (alta).**
`useComercialOrders.ts:82-86` recorta `?de=&ate=` por `created_at` (instante, no fuso do navegador). O Painel recorta por `data_efetiva`, e o comentário no topo do hook diz "mesma base, mesmos filtros". É o defeito "duas datas para quando foi a venda" que o CLAUDE.md já registrou para o `/vendas`.
Consequências:
- um pedido faturado num mês e criado em outro aparece num lado e não no outro;
- todo pedido do Bling 1 tem `created_at = 'AAAA-MM-DDT00:00Z'` (`bling-sync/index.ts:2268`), ou seja 21h do dia ANTERIOR em Brasília. O do dia 1º cai no mês anterior nos Dados Comerciais e no mês certo no Painel.

Correção: filtrar por `data_efetiva` (no servidor, com `.gte/.lte` dentro do `lerTudo`), como o `useCarbozeVendas` já faz.

**B3 — `data_efetiva` é dia UTC para pedido sem `sale_date` (média).**
`coalesce(o.sale_date, o.created_at::date)` (view, linha 161 da `20261029`). Com o fuso UTC, um pedido feito pelo `/vender` entre 21h e 23h59 de Brasília cai no dia seguinte, e no último dia do mês cai no MÊS seguinte. `useComercialCanais.ts:47/130` replica isso com `created_at.slice`.
Correção: `coalesce(sale_date, (created_at at time zone 'America/Sao_Paulo')::date)` na view. Isso exige DROP + recriar, com os três dependentes. Antes, meça o impacto com o Bloco 5.

**B4 — NFS-e (CarboVAPT) recortada pelo dia UTC (média).**
`useServicosNfse.ts:155,166,188`: `emitida_em` é `timestamptz` e o PostgREST o devolve em UTC, então `.slice(0,10)` dá o dia UTC. Nota emitida depois das 21h no último dia do mês vai para o mês seguinte, no cartão, na série e nos clientes.
Correção: `new Date(emitida_em)` → dia local (o mesmo `diaLocal()` do `useMetaEcommerce`).

**B5 — Filtros que não alcançam todos os blocos da mesma tela (média).**
- Vendedor e Canal não chegam à NFS-e (`DashboardComercial.tsx:314`). Com "Vendedor = X", o "Faturamento total", o "Total de Vendas", o "Ticket", o "Maior Venda", o Crescimento Anual e o "Faturado · TOTAL" somam TODO o CarboVAPT da empresa à venda desse vendedor. Com "Canal = On-line", o CarboVAPT continua somado.
- Canal não chega ao `useComercialCanais` (`:315`): "Vendas por Canal", "Clientes por Canal" e "Metas por Canal" ignoram o canal escolhido no topo.
- O PDV de "Clientes por Canal" (`useComercialCanais.ts:109-112`) ignora vendedor e período.

Correção: com Vendedor ou Canal ativo, esconder o serviço ou mostrar 0 com "NFS-e sem vendedor", e passar `segmento` ao `useComercialCanais`.

**B6 — Crescimento mês a mês compara mês PARCIAL com mês FECHADO (média).**
`DashboardComercial.tsx:469-486`, com `useDashComercial.ts:271-286` montando a série até o mês corrente. No dia 5, o cartão mostra −80%. É a confusão "este mês ≠ mês fechado" do CLAUDE.md, e só o gráfico do estabilizador avisa "mês corrente parcial".
Também: se o filtro for um período passado, a série continua ancorada em hoje e o "mês atual vs anterior" sai 0 contra 0, ou com valor sem sentido.
Correção: comparar com o mesmo intervalo do mês anterior (dia 1 até o mesmo dia), ou dizer "parcial" no cartão. Ancorar a série no `ate` do filtro.

**B7 — O "acumulado" não é a soma das barras (média).**
`DashboardComercial.tsx:684-704`, e o cabeçalho em `:670`. O número grande é o do período, e sem filtro é o histórico inteiro (desde out/25). As barras são sempre os últimos 12 meses. Hoje (nov/26) out/25 e nov/25 entram no número e não aparecem nas barras.
Além disso, `hasData` (`:522`) olha só os 12 meses: com um filtro antigo, a tela diz "Nenhum dado encontrado" enquanto os cartões mostram valores.
Correção: montar `monthly` a partir do intervalo filtrado, ou mostrar a soma do que está desenhado.

**B8 — Dois "ticket médio geral" e dois "acumulado" diferentes na mesma tela (média).**
- Cartão "Ticket Médio" e gráfico "Ticket · TOTAL" = produto + serviço (`:426-430`, `:755`). Cabeçalho "média geral" da Evolução do Ticket = só produto (`:747`).
- Cabeçalho da Evolução Mensal = só produto (`:670`). "Faturado · TOTAL" = produto + serviço (`:684`).

Correção: usar `ticketGeral` e `totalBRL + servicos.total` nos cabeçalhos, ou rotulá-los "produto".

**B9 — CarboVAPT com três definições dentro da tela (baixa/média).**
- Cartão: valor 140101 e notas 140101 (`:564`).
- "Vendas por Canal" → linha CarboVAPT: total com os OUTROS (comissão 170101) e todas as notas (`:791-793`).
- Série `dsQtd`: todas as notas (`:446`), enquanto `dsFat` é só 140101. Então `dsTicket` divide descarbonização pelo nº de notas de todos os serviços, e o "Volume" do MoM CarboVAPT conta notas de comissão.

Correção: `descQtd = sv?.notas` deveria contar só as notas 140101 (falta um campo `notasDescarbonizacao` por mês). A linha do canal deveria usar `descarbonizacao` / `notasDescarbonizacao`, com os "outros" numa linha à parte.

**B10 — O Placar de Metas e as Metas do Sales não receberam as correções da comissão (alta, regra divergente).**
`crm_metas_board`, cuja versão mais recente é `20260728000000_comissao_base_produto_sem_servico.sql:124-132`, considera faturado = `bling_nf_id is not null` e nada mais. A comissão (`crm_comissao_agregado/_detalhe`) ganhou o filtro de natureza de bonificação (`20260982`) e o de NF inválida (`20261208`); o Placar não. O mesmo "faturado do vendedor" sai com dois números, e a meta é batida contra o valor maior.
Correção: aplicar ao `crm_metas_board` a mesma troca no texto vivo que a `20261208` aplicou, mais o `carbo_natureza_e_bonificacao`. Avaliar também `carbo_natureza_sem_faturamento`, que nenhum dos dois exclui (a remessa da entrega futura comissiona e conta na meta).

**B11 — `conta_metrica` aceita pedido com NF cancelada quando o status é invoiced/shipped/delivered (média, a medir).**
O terceiro ramo da regra (`20261029:169`) não confere a nota. Com isso a linha sai com `conta_metrica = true` E `motivo_fora = 'nf_invalida'`, e entra ao mesmo tempo no faturamento e na lista `carbo_vendas_nf_cancelada`. O ramo existe para o ML Full sem NF (`20261091`).
Correção: `… or (status in (…) and not nf_invalida)`. O Bloco 12 mede o tamanho.

**B12 — Meta inventada (baixa).**
`DashboardComercial.tsx:359`: sem meta de consumo cadastrada, a linha "Meta" mostra 115% do realizado do mês anterior. É um número inventado com cara de dado. Correção: `null`.

**B13 — "Novos" de clientes B2B/On-line calculados dentro do período (baixa/média).**
`useComercialCanais.ts:176-188` calcula o primeiro mês sobre `active`, que já está filtrado. Com filtro de período, todo cliente antigo aparece como "novo" no primeiro mês do recorte, e o "acumulado" começa do zero. A linha CarboVAPT do MESMO gráfico calcula sobre a base inteira (`useServicosNfse.ts:145-158`).
Correção: calcular `firstMonth` antes do filtro de período.
Também: `.slice(-12)` (`:212`) pega as 12 últimas CHAVES com atividade, e não 12 meses de calendário.

**B14 — Metas por Canal recortadas pelo período (baixa).**
`useComercialCanais.ts:157-165`: `realByCanal` usa os pedidos já filtrados pelo período. Com "mês fechado", o gráfico anual mostra um mês só. E o ano é sempre o corrente, mesmo com um filtro de outro ano.

**B15 — Crescimento Anual compara bases diferentes (média, regra).**
`DashboardComercial.tsx:491-498`. Meta = soma das metas dos vendedores (`crm_metas_resolvidas_ano`). Real = produto + on-line sem vendedor + CarboVAPT + "outros". O comentário diz "a meta foi configurada contra o faturamento de produto", mas o real nem é só produto de vendedor.
Correção: Real = Σ dos pedidos com `vendedor_id` (a régua do Placar), ou a meta passa a ser `canal_metas`.

**B16 — Dois documentos para o mesmo cliente (baixa).**
"Top Recorrência" usa `carboze_orders.customer_doc` (`useDashComercial.ts:206-221`). "Clientes por Canal" usa `cnpj` da view (`useComercialCanais.ts:38-42`). O Bloco 12 conta quantos pedidos divergem.

**B17 — "Faturamento" em Finanças → Pedidos (média, tela diferente).**
`apps/financas/src/hooks/useCarbozeOrders.ts:260-283`: TODO o histórico, status invoiced/shipped/delivered, sem NF, sem `excluir_metricas`, sem bonificação, e sem respeitar os filtros da página. É uma 15ª definição de faturamento.
`apps/financas/src/pages/Orders.tsx:127-132` usa `new Date("AAAA-MM-DD")`, que é meia-noite **UTC** (21h do dia anterior em Brasília), para os filtros de/até.
Correção: ler `conta_metrica and not excluir_metricas` de `carbo_vendas_metrica` com o período da tela, e montar a data com `T00:00:00` local.

**B18 — Menores.**
- `useUnidadesVendidas.ts:297`: `hoje = new Date().toISOString().slice(0,10)` é a data UTC. Depois das 21h, o pedido de "amanhã" deixa de ser futuro.
- A memória da comissão (`crm_comissao_detalhe`, `20260982:114`) grava o `total` cheio do pedido (com serviço e frete), enquanto o cartão (`crm_comissao_agregado`) usa total − serviço e descarta o pedido de valor 0. O extrato não fecha com a base.
- Cópias MORTAS no TI: `apps/ti/src/hooks/useDashComercial.ts`, `useComercialCanais.ts` e `pages/ComercialDados.tsx` estão divergentes (agrupam por `created_at` UTC, cliente por NOME) e não têm rota em `apps/ti/src/App.tsx`. Não mostram nada hoje, mas são a cópia que diverge; apagar.

Não encontrei corte de 1.000 linhas no Painel: as consultas de lista usam `lerTudo` com ordem estável. As leituras sem paginação (`canal_metas`, `carbo_pdvs_serie_mensal`, `sku_product_mappings`, `mrp_products`, `mrp_bom`, `carbo_produto_alias`) são cadastros pequenos. Também não há dupla contagem de itens: o e-commerce soma receita por linha (certo) e não conta pedido aqui.

---

## (c) Diferenças INTENCIONAIS contra as outras telas (uma linha cada)

- **Vendas Online / Comparativo (admin e mkt, `useDashEcommerce`)**: fonte é `ecommerce_orders` (status da plataforma, data da COMPRA `ordered_at`, valor de PRODUTO sem frete, pedido = `ecommerce_pedido_raiz`/carrinho PayT, ML Full sem NF incluso). O Painel usa a NF do Bling, a data de faturamento e o total COM frete. A auditoria `20261089` A–D separa as duas.
- **Unidades · On-line no próprio Painel**: lê `ecommerce_orders`, então a sua receita ≠ "CarboZé on-line" do cartão de cima, na mesma tela (mesma razão da linha anterior).
- **Metas e-commerce (`useMetaEcommerce`, `meta_ecommerce`)**: o realizado on-line vem da plataforma. "Metas por Canal · On-line" do Painel vem do Bling e da `canal_metas`. São duas metas on-line, com dois realizados.
- **Sales `/vendas` "Total faturado" (crm)**: mesma base `conta_metrica` + `data_efetiva`, mas tira `excluir_metricas` e o on-line sem vendedor (`vendaDoTime`), e aplica a RLS do colaborador. Inclui on-line COM vendedor. Não tem CarboVAPT, que fica em "Aguardando faturamento" (pedido 100% serviço nunca tem NF-e).
- **Placar de Metas (admin) e Metas (crm) — `crm_metas_board`**: só pedidos COM vendedor `is_vendedor`, só NF da MATRIZ (`bling_nf_id`), valor de produto sem o serviço (com frete), mês por `sale_date`/`created_at::date`. A venda de vendedor faturada só na filial fica de fora (o Bloco 7 mede quanto).
- **Comissionamento (financas, `crm_comissao_agregado`)**: a mesma régua do Placar, mais bonificação e NF inválida. CarboVAPT comissiona pela NFS-e emitida PELO SISTEMA (`carbo_nfse_emissoes`), com vendedor. O Painel conta TODA NFS-e do CNPJ no ADN, inclusive a emitida no portal web.
- **Mapa da Conquista (`mapa_conquista` / `carbo_mapa_vendas`)**: status ∉ {quote, cancelled} e não `excluir_metricas`. **Não** exige `conta_metrica` (conta pedido sem NF, NF cancelada, bonificação, remessa e CarboVAPT), e só pedido com cidade/UF.
- **Dados Comerciais (admin)**: diz ser a "fonte" do Painel, mas recorta por `created_at` (bug B2). Fora isso a regra é a mesma, com o mesmo bug B1.
- **Faturamento (financas `/faturamento`)**: é FILA de emissão de NF, não faturamento. Recorta pelo mês de `created_at` e soma pedidos ainda sem nota ("Valor (sistema/Bling)").
- **Finanças → Pedidos "Faturamento"**: status-only, todo o histórico (bug B17).
- **CarboVAPT no Painel × no Sales**: no Painel ele entra pela NFS-e emitida (dia de emissão). No Sales o pedido fica "aguardando NF" para sempre (pendência da `carbo_vendas_metrica`, registrada no CLAUDE.md).
- **"Outros serviços" (170101, comissão)** entram no "Faturamento total" do Painel e não entram em lugar nenhum nas outras telas.
- **NFS-e usa `valor_liquido` (vLiq)**, que é menor que `vServ` quando há retenção (7 notas, R$ 6,5 mil medidos), enquanto a NF-e usa o total bruto.

---

## (d) O que o arquivo `conferencia.sql` verifica

Arquivo: `/tmp/claude-0/-home-user/66c2332a-0065-583f-8db9-e435d627994a/scratchpad/painel/conferencia.sql`. Só `SELECT`. Cada bloco é independente e calcula o mês corrente e o anterior em dia de Brasília. A sintaxe foi conferida num Postgres 16 local com tabelas falsas; os dados reais não foram vistos. As funções guardadas por `auth.uid()` foram trocadas por réplicas da regra.

| bloco | o que mede |
|---|---|
| 0 | Fuso da sessão e do banco. Decide se `data_efetiva` é UTC. |
| 1 | Cartões de produto (on-line, Comercial Expansão, venda/frete, ticket, maior venda) pela regra da tela, mais `qtd_excluir`/`total_excluir` = tamanho do B1. |
| 1b | Vendas por Canal por segmento. |
| 2 | CarboVAPT pela NFS-e: dia UTC (tela) × dia de Brasília (certo), descarbonização × outros, vLiq × vServ, ambientes. |
| 3 | Cartões combinados: Faturamento total, Total de Vendas, os DOIS tickets e o "acumulado" só-produto do cabeçalho. |
| 4 | Painel (`data_efetiva`) × Dados Comerciais (`created_at`) com o mesmo período. Tamanho do B2. |
| 5 | Pedidos sem `sale_date` cujo dia ou mês muda entre UTC e Brasília, por origem. B3. |
| 6 | Sales `/vendas` "Total faturado" × "Comercial Expansão", com as colunas que reconciliam (on-line com vendedor, `excluir_metricas`, CarboVAPT parado na fila). |
| 7 | Placar (`crm_metas_board`) × base da comissão × Painel com vendedor. Mostra quanto o Placar conta de NF cancelada, de bonificação e de remessa futura, e quanto da venda de vendedor é só da filial. B10. |
| 8 | Regra do Mapa da Conquista × Painel, e quanto do mapa está fora da métrica (com os motivos). |
| 9 / 9b | Vendas Online por plataforma (pedidos, linhas por item, faturamento). Para o on-line do Painel: o que a plataforma diz de cada pedido (cancelado contando = defeito). |
| 10 | "Faturamento" de Finanças → Pedidos × Painel no histórico inteiro. B17. |
| 11 | O "acumulado" mostrado × a soma das 12 barras desenhadas (B7), e `conta_metrica` com data futura. |
| 12 | Anomalias que deveriam ser 0: `conta_metrica` + `excluir_metricas`, `conta_metrica` + `nf_invalida` (B11), `conta_metrica` em pedido 100% serviço (risco de contar CarboVAPT duas vezes), data futura, `customer_doc` ≠ `cnpj`, NFS-e com papel indefinido, NFS-e fora do ambiente 1. |
| 13 | As duas metas do ano (`canal_metas` × metas dos vendedores), contra o real de produto e o real com vendedor. B15. |

---

## Corrigido na tela (30/11/2026)

B1 (excluir_metricas nos quatro hooks), B2 (Dados Comerciais recorta por `data_efetiva` e mostra o dia da venda), B4 (NFS-e pelo dia de Brasília), B5 (com Vendedor ou Canal o CarboVAPT sai da tela; o Canal chega a Vendas/Clientes/Metas por Canal), B6 (mês a mês nos mesmos dias, ancorado no fim do período, lendo a base sem o recorte), B7 (a série é o período e o acumulado é a soma das barras), B8 (cabeçalhos com produto + serviço), B9 (CarboVAPT = só 140101; "Outros serviços" em linha própria), B12 (sem meta inventada), B13 (novos sobre a base inteira), B14 (metas por canal: o ano inteiro do fim do período), B18 (`hoje` local).

Pendentes, porque mudam regra no banco: B3 (`data_efetiva` em UTC na view), B10 (Placar sem os filtros da comissão), B11 (`conta_metrica` com NF cancelada). Decisão: B15 (Crescimento Anual: real total × meta dos vendedores). Outra tela: B17 (Finanças → Pedidos).
