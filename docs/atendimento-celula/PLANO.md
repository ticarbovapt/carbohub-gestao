# Célula de atendimento e pós-venda — PLANO VIVO

> ⚠️ **Este arquivo é a memória do projeto.** Atualize-o a CADA passo: o que
> foi feito, como, o que falta. Se a conversa compactar, é daqui que se
> retoma — nunca da memória. Não escreva aqui o que não foi feito/medido.

Início: 30/11/2026. Dono do processo: o gestor da célula (líder) — ele é
também criador/admin do sistema e tem a flag do Admin.

## O pedido, nas palavras do dono do processo

- Vai gerir a célula de pós-venda como líder, com 1 atendente hoje e um 2º
  sendo contratado. *"Quero que tudo isso inicie pronto para escalar, 1, 2,
  10, 50 atendentes… as telas funcionarem com coisas grandes… para não
  precisar ser remodelado depois."*
- Acompanhar os atendimentos, sortear casos para MONITORIA de qualidade,
  METRIFICAR, e trazer o atendimento da **Shopee** e do **Mercado Livre
  Full** para dentro do sistema, para atender quando o bot da plataforma não
  bastar.
- A célula atende SÓ o número **CarboZé SAC**. O número CarboZé é dos
  disparos (avisos do pedido, recompra, carrinho); quem escreve lá recebe a
  mensagem padrão com o link do SAC (Etapa 0).
- **Gestão mora no ADMIN** (o atendente não tem o Admin, então não precisa
  de regra para esconder). O trabalho do atendente mora no **Atendimento**.
- O **Painel do atendimento** que existe hoje no Atendimento FICA como está
  (todo atendente vê todos; quem usa é o atendente). Tudo aqui é ADITIVO.
- Distribuição: *"hoje só temos 1 atendente… preparar o terreno para a
  contratação… dai pode ter o rodízio, desativa o rodízio e entra só para um
  dos atendentes se o outro não estiver disponível ou estiver de atestado"*.
- Monitoria: **5 por atendente por semana**.

## Regras que valem para TODAS as etapas

1. **Escala desde o 1º dia**: nenhuma lista sem paginação no banco; RPC
   devolve `jsonb` (nunca `setof`, o teto de 1.000 do PostgREST); filtros e
   página na URL (chaves em português); contagens agregadas no banco.
   Cadastro (tabela), nunca CHECK/constante, para o que cresce (filas, itens
   do checklist, motivos).
2. **Gestão = Admin** (`carbo_tem_app(['carbo_admin'])` nas RPCs de escrita
   e leitura de gestão). **Atendente = Atendimento**, e só o que é DELE.
3. Tabelas novas: RLS ligada, SEM policy para `authenticated` — tudo passa
   por função SECURITY DEFINER que se guarda (recusa FALA, 42501, nunca
   devolve vazio) e `revoke … from anon, public`.
4. Migração tolerante (nada de abortar no deploy), testada num Postgres 16
   local antes do PR. Leitura/medição vai em `supabase/consultas/`.
5. Tela mudou ⇒ Documentação do app + prints refeitos na mesma tarefa.
6. Nada liga sozinho: o que muda comportamento existente nasce DESLIGADO.

## As etapas

Legenda: ⬜ não começada · 🟨 em andamento · ✅ no ar (merge na `main`)

### Etapa 0 — Número dos disparos manda para o SAC ✅ (LIGADA em 21/12/2026)
- Feito: PR #973, migração `20261214000000_carboze_redireciona_para_o_sac.sql`,
  webhook `whatsapp-meta-webhook`. Detalhe no `CLAUDE.md` ("O número dos
  DISPAROS manda o cliente para o SAC").
- ✅ **Ligada em 21/12/2026, 10h43**, junto com todo o resto (ver o Diário).
  Antes — decisão de 30/11: ficava desligada até o dono do processo apresentar a
  equipe e montar as rotinas (quando escalar casos para ele etc.). Ligar =
  BLOCO 2 de `supabase/consultas/carboze_redireciona_sac.sql`. Ligar marca o
  início da operação real da célula.

### Etapa 1 — Equipe da célula (Admin) ✅ (PR #974, 30/11)
- **O que faz**: Admin → Atendimento → Equipe. Quem é da célula, em quais
  FILAS atende, papel (atendente/líder), limite de conversas abertas,
  pausa manual e AUSÊNCIAS com período (folga, férias, atestado).
- **Altera algo existente?** Não. Tabelas e tela novas.
- **Desenho** (migração `20261215000000_atendimento_equipe_da_celula.sql`):
  ```
  carbo_atend_filas          CADASTRO das filas: sac (WhatsApp SAC), posvenda (casos);
                             depois ml_full, shopee. distribuicao_ativa nasce FALSE.
  carbo_atend_membros        uma linha por pessoa: papel, ativo, pausado, capacidade
  carbo_atend_membro_filas   pessoa × fila
  carbo_atend_ausencias      período (de/ate, dia de Brasília), motivo; cancelar ≠ apagar
  carbo_atend_equipe_hist    append-only: quem mudou o quê
  carbo_atend_disponivel(uid, quando)   a regra ÚNICA de "pode receber agora"
  carbo_atend_gestao_pode()  = carbo_tem_app(['carbo_admin'])
  RPCs da tela: carbo_atend_equipe (jsonb paginado + contagens),
    carbo_atend_candidatos (busca), carbo_atend_membro_salvar,
    carbo_atend_membro_pausar, carbo_atend_membro_remover,
    carbo_atend_ausencia_registrar, carbo_atend_ausencia_cancelar
  ```
- Tela: `apps/admin/src/pages/AtendimentoEquipe.tsx` (rota
  `/atendimento/equipe`), hook `useAtendimentoEquipe.ts`.
- Feito (30/11):
  - Migração testada num Postgres 16 local (aplicada 2×): permissões
    (atendente sem Admin recusa 42501; anon/authenticated sem acesso às
    tabelas e às internas), sem app recusa, fila desconhecida recusa,
    ausência sobreposta recusa, fim antes do início recusa, pausar/retomar,
    sair/voltar (histórico "voltou"), cancelar ausência, paginação, busca sem
    acento, filtro por fila. Escala: 5.000 pessoas = ~170 ms por leitura.
  - Tela com estado na URL (`?busca&fila&situacao&pagina&pessoa&painel`),
    cartões das filas (filtram), abas de situação com contagem, tabela que
    vira cartão no celular, diálogos Adicionar/Editar, Ausências, Histórico
    (páginas de 30, "Carregar mais"). Menu: seção "Atendimento" → Equipe.
  - Documentação do Admin: seção `atendimento-equipe` (5 prints), print
    `inicio` refeito (menu novo).
- Decisões tomadas sem perguntar (revisáveis):
  - A situação ESPELHA `carbo_atend_disponivel` (função interna); mudou uma,
    mude a outra.
  - Pessoa nova nasce marcada em TODAS as filas ativas.
  - Tirar da equipe NÃO cancela as ausências futuras (voltar as mantém).
  - O atendente não vê nada disso ainda (é a Etapa 2: "Minha fila").
- Falta: nada da Etapa 1. O dono do processo monta a equipe pela tela.

### Etapa 2 — Distribuição automática + "Minha fila" ✅ (LIGADA em 21/12/2026 nas quatro filas; PR de 30/11)
- **Decisão do dono do processo (regra C)**: quem entra em AUSÊNCIA ou sai da
  equipe tem o que está aberto devolvido ao rodízio; PAUSA mantém o que está
  com a pessoa. E o gestor pode redistribuir à mão ("jogar na fila de novo").
- **Desenho** (migração `20261216000000_atendimento_distribuicao.sql`):
  ```
  carbo_atend_filas  + modo (rodizio|menor_carga), distribuir_desde (o MARCO), atualizado_*
  carbo_atend_membro_filas.ultima_atribuicao_em   o relógio do rodízio
  carbo_atend_atribuicoes   append-only: cada dono dado (nova|ausente|fora_da_equipe|redistribuida)
  carbo_atend_filas_hist    quem ligou/desligou/mudou o modo
  carbo_atend_motivo_troca(uid)   'ausente' | 'fora_da_equipe' | null (pausado = null)
  carbo_atend_carga(uid)          conversas (30 d, não aguardando/resolvida) + casos em_atendimento
  carbo_atend_escolher(fila, excluir)   disponível, abaixo do limite; Líder por ÚLTIMO
  carbo_atend_distribuir(ensaio)  cron `carbo-atend-distribuir-1min` (advisory lock, 300/fila)
  Admin:       carbo_atend_fila_configurar, carbo_atend_cargas, carbo_atend_redistribuir(user, ensaio)
  Atendimento: carbo_atend_minha_fila, carbo_atend_eu_pausar   (guarda: o app do Atendimento)
  ```
- Telas: Admin → Atendimento → Equipe ganhou, em cada fila, o interruptor
  "Distribuição automática" (pede confirmação), o modo (Rodízio / Menos
  ocupado) e o "desde"; a coluna Abertos (carga / limite, vermelho no
  limite); ⋯ → "Redistribuir abertos" (ensaio primeiro, diz quantos vão e se
  algum fica sem dono). Atendimento ganhou **Minha fila** (`/minha-fila`, menu
  Cliente): situação, filas, abertos, conversas (esperando primeiro) e casos,
  e o botão Pausar/Voltar a receber.
- Testado num Postgres 16 local: desligada não faz nada; o que esperava ANTES
  de ligar não é distribuído; limite respeitado; Líder só como reserva;
  ausente perde casos e conversas esperando (aguardando fica); pausado e quem
  não é da equipe mantêm; 2ª rodada não faz nada; histórico com origem
  automática (`marca = false`); redistribuir ensaio/real; Minha fila e pausa
  própria; sem o app recusa (42501); não-gestor não configura.
- Decisões tomadas sem perguntar (revisáveis):
  - Ligar marca o MARCO (`distribuir_desde`): o atraso de antes não é jogado
    em ninguém; fica em "Sem responsável".
  - O Líder é a RESERVA: só recebe quando nenhum atendente pode.
  - Na ausência, conversa só é tirada se o cliente espera resposta; caso
    aberto sempre. Dono que não é da célula (nunca foi membro) mantém o item.
  - Ninguém disponível: o item fica sem dono (como hoje); na ausência o dono
    ausente é retirado.
  - O próprio atendente pode se pausar (Minha fila).
- Docs: Admin (`atendimento-equipe`, prints refeitos) e Atendimento (seção
  `minha-fila`, print novo).
- **Ligar**: Admin → Atendimento → Equipe → interruptor da fila. Ensaio pelo
  SQL Editor: `select public.carbo_atend_distribuir(true);`.
- Falta: nada da Etapa 2. Transferir conversa/caso a um colega já existe nas
  Conversas (dono) e no Pós-venda (Pegar/transferir).

### Etapa 3 — Monitoria de qualidade ✅ (PR desta etapa, 01/12)
- **O que faz**: toda segunda 06:23 (Brasília) sorteia N (padrão 5) atendimentos
  ENCERRADOS na semana anterior (domingo a sábado) por ATENDENTE: conversa que
  a pessoa marcou RESOLVIDA (histórico de status, origem 'tela', num número de
  fila do WhatsApp) e caso de pós-venda que ela ENCERROU (menos o cancelado).
  O gestor avalia no Admin (Atendimento → Monitoria) por um CHECKLIST
  cadastrado (peso 1–10, crítico); o atendente vê as dele em Atendimento →
  Minhas monitorias e dá ciência (com resposta opcional). Minha fila mostra a
  faixa "N monitorias esperando sua ciência".
- **Desenho** (migração `20261217000000_atendimento_monitoria.sql`):
  ```
  carbo_atend_monit_config     linha única: por_semana (5), sorteio_automatico (true)
  carbo_atend_monit_criterios  o CHECKLIST (8 de partida; desativar, nunca apagar)
  carbo_atend_monitorias       um item sorteado; item_ref único ('conv:<hist_id>' | 'caso:<id>')
                               respostas CONGELADAS na avaliação; nota/falha_critica; ciência
  carbo_atend_semana(d)        o domingo da semana
  carbo_atend_monit_candidatos(semana, user)   o que pode ser sorteado (interna)
  carbo_atend_monit_nota(jsonb)   a regra ÚNICA da nota (a tela espelha em lib/monitoriaNota.ts)
  carbo_atend_monit_sortear_interno / _sorteio_semanal   cron `carbo-atend-monitoria-semanal` (23 9 * * 1)
  Admin: carbo_atend_monit_painel, _sortear, _item, _avaliar, _descartar,
         _criterios_lista, _criterio_salvar, _criterio_ordem, _config_salvar
  Atendimento: carbo_atend_minhas_monitorias, carbo_atend_monit_ciente
               (+ carbo_atend_monit_item: o atendente lê só a DELE, já avaliada)
  ```
- **Nota** = peso dos "Sim" ÷ peso dos "Sim"+"Não" × 100; "Não se aplica" fora;
  "Não" em crítico ⇒ 0 (falha crítica).
- Testado num Postgres 16 local: candidatos (uma por conversa na semana, a
  última resolução; caso cancelado fora; resolução automática fora; número
  fora das filas fora), sorteio completa até N e não duplica, Líder fora,
  descartar sorteia outro no lugar, avaliar vazio/tudo N/A recusa, nota 85,7 e
  0 (crítico) conferidas, reavaliar usa os critérios congelados e pede ciência
  de novo, atendente não vê pendente nem a de colega, sem o app recusa, a
  tabela fechada para `authenticated`. Escala: 50 atendentes × 300 resoluções
  na semana ⇒ sorteio 164 ms, painel 90 ms.
- Decisões tomadas sem perguntar (revisáveis):
  - Semana de DOMINGO a sábado (a mesma do Pós-venda).
  - Conversa conta pela RESOLUÇÃO feita pela pessoa; a janela lida vai da
    resolução anterior (até 14 dias) até ela. Conversa que a pessoa só
    respondeu, sem resolver, não entra.
  - O Líder não é sorteado; o gestor não avalia o próprio atendimento.
  - Sorteio automático nasce LIGADO (não muda nada que existe; sem equipe,
    não sorteia nada). Desliga no Checklist.
  - 8 critérios de partida (editáveis): cumprimento, entendeu a necessidade,
    informação correta (CRÍTICO), roteiro do caso, português/tom, tempo,
    resolveu/próximo passo, encerrou confirmando.
  - Sem aviso no sininho por enquanto (gerador novo exige cadastro em
    `carbo_notif_tipos` + os 8 `NotificationBell`): o aviso é a faixa na Minha fila.
- Falta: nada da Etapa 3. Possível depois: aviso no sininho; contestar a nota.

### Etapa 4 — Painel da célula (Admin) ✅ (PR desta etapa, 01/12)
- **O que faz**: Admin → Atendimento → Painel da célula (`/atendimento/painel`).
  Por PESSOA e por SEMANA (domingo a sábado), e o total do TIME: respondidas,
  tempo de resposta (mediana útil e p90), dentro da meta, resolvidas no 1º
  contato (FCR), fechadas sem resposta e perdidas, resolvidas, reabertas,
  mensagens, casos abertos/encerrados com horas até encerrar, reembolsos
  pedidos (quantidade e valor) e nota da monitoria. Cartões da semana com a
  variação sobre a anterior; tabela "Semana a semana" com indicador escolhido.
- **Desenho** (migração `20261218000000_atendimento_painel_da_celula.sql`): UMA
  função `carbo_atend_celula_painel(p_ate, p_semanas ≤ 26, p_numero)` jsonb,
  guarda de gestão. Base = `carbo_atendimento_rodadas` (a MESMA do Painel do
  atendimento) + `carbo_atendimento_config` (horário e meta) + as mesmas regras
  de FCR maduro e reabertura; `grouping sets` dão pessoa e time na mesma
  passada (o tempo do time é a mediana de todas, não a média das pessoas).
- Testado num Postgres 16 local (com a função de rodadas substituída por uma
  tabela — a de verdade já roda em produção): respondidas/primeiras/dentro da
  meta/mediana por pessoa, resposta de número fora da célula ignorada, fechada
  sem resposta para quem fechou, resposta antiga sem id ("nome:") só no time,
  quem trabalhou sem estar na equipe aparece marcado, reembolso, monitoria,
  atendente recusado (42501).
- Decisões tomadas sem perguntar (revisáveis):
  - Conversa conta só nos números das filas de WhatsApp da célula (SAC).
  - FCR da pessoa = atendimento cuja PRIMEIRA resposta foi dela.
  - "Dentro da meta" da pessoa ÷ as respondidas dela; do time ÷ a base do SLA
    do Painel do atendimento.
  - Abre na última semana COMPLETA; casos e reembolsos contam toda a célula
    (o pós-venda não tem número).
- Falta: nada da Etapa 4. O Painel do atendimento (Atendimento) não mudou.

### Etapa 5 — Mercado Livre Full ✅ (5a sonda ✅ · 5b espelho ✅ · 5c responder ✅)
- Objetivo: reclamações (`/post-purchase/v1/claims`) e mensagens pós-venda dos
  pedidos Full virando casos na fila do pós-venda; resposta por aqui com as
  regras do ML (uma mensagem por vez, 48 h úteis).
- Altera: o Pós-venda hoje EXCLUI o Full de propósito (`20261172`, 17/11).
- **5a (01/12) — a SONDA**: edge function `ml-posvenda` (`{"sonda": true}`,
  portaria CRON_SECRET, `--no-verify-jwt`, na lista `dep`). Para cada conta
  ativa do ML lê: `/users/me`; claims abertas (com e sem `player_role`) e as
  mais recentes; o detalhe, as mensagens e o `detail` de UMA claim; mensagens
  não lidas (`/messages/unread?tag=post_sale`); a conversa de um pedido
  recente (`/messages/packs/…`). Devolve código HTTP, total, NOMES dos campos e
  ids — nenhum texto nem dado de comprador. Não grava nada.
  Rodar: `supabase/consultas/ml_posvenda_sonda.sql` (BLOCO 1 dispara, BLOCO 2 lê).
- Resultado da sonda (01/12): as DUAS contas leem tudo (claims, `/detail`
  206, `/messages`, `/messages/unread`, conversa do pack) — nenhum escopo a
  ajustar. Sellers: LogHouse 3328857938, Full 3644714010.
- **5b (01/12) — o ESPELHO** (migração `20261219000000`):
  - Tabelas `ml_posvenda_claims` (item da busca + o `/detail`: quem age, prazo,
    título, problema), `ml_posvenda_claim_msgs` (PK claim + `hash`),
    `ml_posvenda_packs` (uma por conversa; `nao_lidas` vem do `/messages/unread`),
    `ml_posvenda_pack_msgs`, `ml_posvenda_sync_log` (faxina 14 dias). RLS sem
    policy; a tela lê por `carbo_ml_posvenda_lista/_reclamacao/_conversa`
    (jsonb, paginadas, guarda `carbo_atend_exige_app`).
  - `ml-posvenda {"sincronizar": true}`, cron `ml-posvenda-15min` (13-59/15,
    timeout 150 s, orçamento 100 s, contas 8 s afastadas). Reclamações da mais
    atualizada até o checkpoint (− 2 h; 1ª vez 90 dias, 10 páginas); detalhe e
    mensagens de quem mudou ou está aberta há 6 h (fila no banco, 25/conta);
    conversas: as não lidas sempre + 40 da fila do banco (pedidos de 30 dias e
    conversas de 14, nunca vistas primeiro, revisita a cada 3 h).
    ⚠️ `mark_as_read=false` sempre. ⚠️ Só LÊ do ML.
  - O pedido (produto, comprador, total) vem de `ecommerce_orders` NA LEITURA
    (`ml_posvenda_pedidos`: raiz do `order_id` ou `platform_order_number`).
  - Tela `atendimento…/mercado-livre` (menu Cliente): Reclamações abertas
    (quem espera VOCÊ primeiro, prazo mais curto no topo) · Todas · Mensagens;
    conta, busca, detalhe da reclamação e da conversa. Só leitura.
  - Conferir: `supabase/consultas/ml_posvenda_espelho.sql`.
- **5c (01/12) — RESPONDER, DONO e DISTRIBUIÇÃO** (migração `20261220000000`;
  decisão do dono do processo: "a LogHouse pode retirar… segue com o 5c"):
  - A LogHouse SAIU: `ml_posvenda_config.contas` = `{mercadolivre_full}`; o
    robô só lê essas contas e a cópia da LogHouse foi apagada (anotado em
    `carbo_migracao_log`). Com uma conta só, a tela esconde o seletor e a
    etiqueta de conta. Conta nova = UPDATE no `contas`.
  - "Esperando a gente" (UMA definição em lista, carga, distribuição e Minha
    fila): reclamação `opened` com `acao_responsavel = 'seller'`; conversa cuja
    ÚLTIMA mensagem é do comprador, nos últimos 30 dias (`ultima_de_vendedor`,
    `ultimo_comprador_em`, calculados no `ml_posvenda_pack_resumir`). ⚠️ Não é o
    "não lida" do ML.
  - DONO: `responsavel` em claims e packs; "Assumir" na tela
    (`carbo_ml_posvenda_assumir`, trava pelo dono que a tela mostrava →
    `mudou_de_dono`), e quem responde sem dono vira o dono — desde a `20261222`, só se for ATENDENTE da equipe.
  - RESPONDER: `ml-posvenda` com o JWT de quem clicou (`acao: "responder"`) →
    `carbo_ml_posvenda_preparar_resposta` (app + interruptor + destinos) → POST
    no ML (conversa: `/messages/packs/{pack}/sellers/{sid}?tag=post_sale`, até o
    `max_caracteres` do ML; reclamação: `/claims/{id}/actions/send-message`, só
    para os destinos que o ML libera, até 2.000) → `ml_posvenda_respostas` →
    relê a conversa/reclamação na hora. ⚠️ `responder_ativo` NASCE DESLIGADO.
  - DISTRIBUIÇÃO: fila `ml_full` (tipo `marketplace`, `plataforma =
    mercadolivre_full`), desligada; `carbo_atend_distribuir` ganhou o ramo
    marketplace; carga, redistribuir e Minha fila contam os itens do ML.
  - ⚠️ A reclamação do ML NÃO vira caso do roteiro do pós-venda: o ML conduz a
    reclamação; um caso paralelo seria a segunda verdade.
  - Conferir/ligar: `supabase/consultas/ml_posvenda_responder.sql`.
- PENDENTE da 5: anexos (fotos) só se veem no ML; ligar `responder_ativo` e a
  distribuição da fila é decisão do dono do processo.
- Se a sonda der 401/403 nos endpoints de claims/mensagens: a autorização do
  app do ML precisa do escopo de pós-venda/mensagens — reconectar a conta em
  /integracoes depois de ajustar o app no painel de desenvolvedores do ML.

### Etapa 6 — Shopee ✅ (6a sonda ✅ · 6b espelho, dono e distribuição ✅ · 6c responder ✅)
- Objetivo: devoluções/reembolsos e cancelamentos pedidos pelo comprador como
  itens da célula (dono, fila, Minha fila), no molde do ML; chat só se a
  Shopee liberar a API do chat do vendedor (restrita a parceiros).
- **6a (01/12) — a SONDA**: edge function `shopee-posvenda` (`{"sonda": true}`,
  portaria CRON_SECRET, `--no-verify-jwt`, na lista `dep`). Lê, sem gravar:
  `shop/get_shop_info` (controle), `returns/get_return_list` (sem filtro e nos
  últimos 15 dias), `get_return_detail` e `get_available_solutions` de UMA
  devolução, `order/get_order_list` com `IN_CANCEL`, e o chat
  (`sellerchat/get_unread_conversation_count`, `get_conversation_list`,
  `get_message`). Devolve código HTTP, o `error` da Shopee, totais, NOMES dos
  campos e ids — nenhum texto nem dado de comprador.
  ⚠️ NUNCA renova o token (refresh rotativo; quem renova é o `ecommerce-sync`):
  perto de vencer, diz "rode de novo em 5 min".
  Rodar: `supabase/consultas/shopee_posvenda_sonda.sql` (BLOCO 1 dispara, BLOCO 2 lê).
- Resultado da sonda (01/12): TUDO lê, inclusive o chat (14 não lidas). 5
  devoluções no histórico, todas ACEITAS; nenhum `IN_CANCEL`.
- **6b (01/12) — ESPELHO, DONO e DISTRIBUIÇÃO** (migração `20261221000000`):
  - Tabelas `shopee_posvenda_devolucoes`, `_conversas`, `_msgs`, `_estado`,
    `_sync_log`. O robô manda o corpo CRU e o banco grava por função
    (`_devolucoes_gravar`, `_conversas_gravar`, `_msgs_gravar`): upsert em
    lote pelo PostgREST apagaria dono e a última fala do comprador.
  - Robô `shopee-posvenda {"sincronizar": true}`, cron `shopee-posvenda-15min`
    (1-59/15, timeout 150 s, orçamento 100 s). Devoluções: 1ª vez o histórico
    inteiro, depois o que mudou (− 2 h, fatias de 15 dias). Conversas: as mais
    recentes até passar do visto (1ª vez 30 dias); mensagens só das que mudaram
    (fila no banco). ⚠️ Nunca renova o token. ⚠️ Timestamps: a lista de
    conversas vem em NANOssegundos, o resto em segundos (`shopee_ts`).
  - "Esperando a gente": devolução pedida (REQUESTED), negociação esperando o
    vendedor (PENDING_RESPOND) ou prova do vendedor pendente
    (`shopee_devolucao_esperando`); conversa com a última fala do comprador
    em 30 dias.
  - A célula lê UMA visão para marketplace: `carbo_atend_mkt_itens` (ML +
    Shopee) — carga, distribuir, redistribuir e Minha fila. Marketplace novo =
    mais um `union all` ali + `carbo_atend_dar_mkt`.
  - Fila `shopee` (tipo marketplace), DESLIGADA. Tela `atendimento…/shopee`
    (Devoluções abertas · Todas · Mensagens, dono, Assumir). Minha fila com uma
    seção por marketplace.
- **Correção (01/12, migração `20261222000000`), pedido do dono do processo**:
  "eu sou o gestor… não faz sentido" virar dono por responder. Hoje SÓ ATENDENTE
  da equipe (ativo, papel atendente — `carbo_atend_e_atendente`) vira dono ao
  responder (WhatsApp, ML) ou ao abrir caso; gestor/líder não. "Assumir",
  "Pegar" e "Atribuir" continuam valendo para todos (são escolha). O painel da
  célula mostra em "Por atendente" só a equipe; o "Time" continua sendo tudo o
  que a célula respondeu. Os dropdowns de responsável (`carbo_wa_atendentes`)
  só oferecem quem tem o app Atendimento. O que já está no nome de quem não é
  atendente: `supabase/consultas/celula_donos_fora_da_equipe.sql` mostra e libera.
- **6c (01/12) — RESPONDER pelo chat** (migração `20261223000000`; "pode
  fazer a 6c"): `shopee-posvenda` com o JWT de quem clicou (`acao:
  "responder"`) → `carbo_shopee_posvenda_preparar_resposta` (app + interruptor
  + comprador) → `POST /sellerchat/send_message` UMA vez → 
  `shopee_posvenda_respostas` → relê as mensagens. Atendente sem dono vira
  dono; gestor e líder não. ⚠️ `responder_ativo` NASCE DESLIGADO
  (`supabase/consultas/shopee_posvenda_responder.sql`). ⚠️ Devolução (aceitar,
  propor, contestar) NÃO: mexe no reembolso, continua no painel da Shopee.
- **Correção (01/12, migração `20261224000000`)**: a conversa mostrava as
  mensagens do COMPRADOR como nossas. Na Shopee todo usuário tem loja, então
  `from_shop_id > 0` não quer dizer "veio da loja": quem decide é o remetente
  (`from_id` = comprador da conversa ⇒ comprador). Aviso automático
  (`notification`) não é fala de ninguém nem "Você responde"; aparece como
  "[aviso da Shopee]". Refez o gravado.
- **A conversa virou CHAT** (ML e Shopee, `components/marketplace/ChatMarketplace.tsx`):
  bolhas, dia, aviso da plataforma no centro, caixa de resposta fixa embaixo
  (Ctrl+Enter), e responsável/pedido/reclamações numa coluna à direita.
- **ESCALAR PARA O GESTOR + decisão da devolução só do gestor** (migração
  `20261225000000`; dono do processo: "quero os botões mas só quem pode usar é
  gestor, o atendente escala… as métricas não vão fuder ele nesses casos"):
  - `carbo_atend_escalados` (aberto · resolvido · cancelado), chave por origem
    (`whatsapp` = numero:wa_id · `ml_reclamacao` · `ml_conversa` = pack:seller ·
    `shopee_devolucao` · `shopee_conversa`). Escalar pede o motivo e avisa os
    GESTORES com o app (`carbo_is_gestor` + flag; aviso `atend_escalado`, aba
    "Avisos para você"); resolver é só gestor e avisa quem escalou
    (`atend_escalado_resolvido`); quem escalou (ou o gestor) desfaz.
  - O escalado sai da CARGA e da MINHA FILA de quem escalou, e as MÉTRICAS
    ignoram a rodada que esperou com ele escalado: `carbo_atendimento_rodadas`
    virou wrapper sobre `carbo_atendimento_rodadas_todas`.
  - Tela: aba **Escalados** (menu Cliente, bolinha roxa; Aguardando ·
    Resolvidos), botão "Escalar para o gestor" nas Conversas (caixa de ação),
    no ML (reclamação e conversa) e na Shopee (devolução e chat); a etiqueta
    roxa mostra motivo e Resolver/Desfazer.
  - Shopee: "Decisão do gestor" na devolução — aceitar (`/returns/confirm` =
    reembolso), propor (`/returns/offer`), aceitar proposta (`/returns/accept_offer`),
    contestar (`/returns/dispute`, motivo da lista da Shopee + texto + e-mail;
    fotos pelo painel). Só gestor (banco + tela), UMA vez, log em
    `shopee_posvenda_acoes`. Conferir: `supabase/consultas/atend_escalados.sql`.
- PENDENTE: as ações da reclamação do ML (reembolso, devolução) — os endpoints
  precisam de sonda antes; hoje o gestor decide pelo painel do ML. Depois:
  polimento da célula.

### Etapa 8 — Ferramentas do gestor (pedido de 01/12)
Pergunta do dono do processo: "o que o sistema de atendimento ainda não tem
para o gestor?". Ordem combinada: 1+2 primeiro, depois 3 a 7.
1. ✅ **Alertas ativos** e 2. ✅ **Ao vivo** (`20261236000000`, Admin →
   Atendimento → Ao vivo, `/atendimento/ao-vivo`):
   - `carbo_atend_esperando()` = a régua da Minha fila (WhatsApp dos números da
     célula + `carbo_atend_mkt_itens.esperando`), com risco e responsável.
     ⚠️ Mudou a régua da Minha fila/`carbo_wa_pendentes_por_numero`, mude aqui.
   - `carbo_atend_ao_vivo()` (jsonb): resumo, a equipe agora (situação,
     esperando, em atendimento, casos, última resposta), a fila (até 300).
     Trocar o responsável na linha: `carbo_atend_ao_vivo_transferir` (trava
     `mudou` se outro mexeu antes).
   - Alertas NASCEM DESLIGADOS (`carbo_atend_alerta_config`), ligam na tela.
     Recebem: gestores (`carbo_is_gestor`) com o app Atendimento que NÃO são
     atendentes da equipe — hoje o dono do processo ("eu sou o gestor/líder").
     Cron `carbo-atend-alertas-5min` (`carbo_atend_alertar`): risco (um por
     mensagem, uma conversa no máximo a cada 6 h, só depois de ligar) e resumo
     de espera (além de `espera_min`, a cada `repetir_min`), só no horário de
     atendimento. Tipos `atend_alerta_risco`/`atend_alerta_espera`
     (`reference_type = atend_ao_vivo`) nos oito sininhos e no `carbo-push`.
     Ensaio: `select jsonb_pretty(public.carbo_atend_alertar(true));`
3. ✅ **Meta por atendente** (`20261237000000`): `carbo_atend_metas` (CADASTRO por
   semana, `vigente_desde` = domingo; `user_id` nulo = a da equipe; a da pessoa
   vence CAMPO A CAMPO). Sete metas: respondidas, dentro da meta %, tempo de
   resposta máx., 1º contato %, fechadas sem resposta máx., casos encerrados,
   nota da monitoria. ⚠️ Respondidas e casos são PROPORCIONAIS aos dias
   disponíveis (`carbo_atend_meta_dias`: dias de atendimento, entrada/saída da
   equipe, ausências); semana inteira fora ⇒ sem meta de volume. ⚠️ Só vale a
   partir desta semana ou da próxima: o passado é julgado pela meta de então.
   Telas: Admin → Equipe ("Metas da equipe" e ⋯ → Metas) e Painel da célula
   (coluna "Metas", a meta sob cada número, verde/vermelho só em semana
   fechada; Time = soma das metas de volume). Regra pura em
   `apps/admin/src/lib/metaAtendente.ts` (teste `src/test/atendimento/`).
   Nasce SEM meta nenhuma.
4. ✅ **Jornada / escala** (`20261238000000`): `carbo_atend_escala`, CADASTRO
   por pessoa com vigência (dias isodow + horário de Brasília; `dias` nulo =
   sem escala = recebe a qualquer hora). `carbo_atend_no_horario(user, quando)`
   entrou em `carbo_atend_disponivel` (troca no texto vivo): FORA DO HORÁRIO =
   como a PAUSA — não recebe nada novo e FICA com o que tem
   (`carbo_atend_motivo_troca` NÃO mudou: fim de turno não redistribui). Situação
   `fora_horario` na Equipe (aba "Fora do horário"), no Ao vivo e na Minha fila,
   pela MESMA função. A meta de volume conta os dias da escala
   (`carbo_atend_meta_dias`). Tela: Admin → Equipe → ⋯ → Escala (`?painel=escala`);
   escala futura pode ser desfeita, a passada fica. Nasce sem escala nenhuma.
5. ✅ **Retorno da monitoria** (`20261240000000`): o atendente é avisado no
   sininho quando a avaliação fica pronta ou é revista (`atend_monitoria`,
   gatilho em `carbo_atend_monitorias`). Ele dá ciência OU contesta com o motivo
   (`carbo_atend_monit_contestar`, conta como ciência); os gestores dos alertas
   + quem avaliou recebem `atend_monit_contestada`. No Admin → Monitoria:
   botão "Contestações" (todas as semanas, com o número das abertas) e, na
   avaliação, "Manter a nota" (resposta obrigatória) ou "Revisar a nota" (salvar
   a nova avaliação fecha a contestação como revisada). Quem contestou recebe
   `atend_monit_contestacao_respondida`. Uma contestação por versão da
   avaliação; o histórico fica em `carbo_atend_monit_contestacoes`.
6. ✅ **Exportar relatório** (só tela): Admin → Painel da célula → "Exportar"
   (a semana escolhida ou todas do período, com o número do topo). CSV com `;`,
   vírgula decimal e BOM (abre direto no Excel), uma linha por semana ×
   atendente + Time, com os MESMOS números da tela e cada meta com sim/não
   (`apps/admin/src/lib/relatorioCelula.ts`, testado). Semana em andamento vem
   marcada e sem julgar meta.
7. ⏳ Ações do ML nos Escalados (precisa de sonda antes). Passo 1 (só leitura):
   `supabase/consultas/ml_acoes_da_reclamacao.sql` — quais ações o ML oferece ao
   vendedor (`players[respondent].available_actions`), em que etapa e quantas
   chegaram aos Escalados. Medido antes: a reclamação em MEDIAÇÃO (`dispute`)
   veio com a lista VAZIA — ali o ML decide e não há botão a fazer. Passo 2:
   sonda dos endpoints das ações que aparecerem (corpo e resposta reais, numa
   reclamação de teste ou só leitura). Passo 3: botões no Admin → Escalados, só
   gestor, uma vez, com log, NASCENDO DESLIGADOS.
   ⏸️ **ADIADO em 01/12, pela medição**: 1 reclamação aberta, em MEDIAÇÃO,
   sem nenhuma ação para o vendedor; ZERO reclamações do ML nos Escalados;
   o BLOCO 1 voltou vazio (nenhuma ação, nem de mensagem). Não há o que
   construir. Retomar quando o BLOCO 1 mostrar ação de reembolso/devolução
   em `stage = claim` e houver reclamação escalada (rodar de tempos em tempos).

### Etapa 9 — Ferramentas do gestor, 2ª rodada (pedido de 01/12)
Pergunta do dono do processo: "o que mais o atendimento ainda não tem para o
gestor?". Ordem combinada: 1, depois 2 e 3, depois 4; 5 e 6 quando a equipe crescer.
1. ✅ **Mercado Livre e Shopee no placar** (`20261242000000`):
   `carbo_atend_mkt_respostas(de, fim)` (interna) = uma linha por resposta que
   SAIU pelo sistema (`ml_posvenda_respostas` / `shopee_posvenda_respostas`,
   `ok`, com `por`), com `espera_desde` = 1ª mensagem do comprador desde a
   última fala do vendedor. O `carbo_atend_celula_painel` ganhou (troca no
   texto vivo, no `__nucleo` se houver) `mkt_respondidas`, `mkt_ml`,
   `mkt_shopee` e `mkt_tmr_util_mediana` (minutos úteis). Na tela:
   "Respondidas" = WhatsApp + marketplace (com ML/Shopee embaixo), o tempo do
   marketplace embaixo do tempo de resposta, dois indicadores novos no "Semana
   a semana", e colunas próprias na planilha. A META de respondidas soma os
   dois (`respondidasTotal`); as outras metas continuam do WhatsApp.
   ⚠️ Resposta dada direto no painel do ML/Shopee não tem dono e não conta.
   ⚠️ Monitoria ainda não sorteia atendimento de marketplace.
2. ✅ Nota baixa no CSAT vira tarefa do gestor (`20261243000000`). Nota até
   `carbo_atend_csat_config.detrator_ate` (padrão 2) avisa os gestores dos
   alertas (`atend_csat_nota_baixa`, gatilho na TRANSIÇÃO para nota baixa) e
   entra em Admin → Atendimento → CSAT → Notas baixas (`?ver=notas&nota=`):
   a tratar → em contato → encerrada com desfecho (recuperado · sem retorno ·
   não procede, com motivo · virou caso), reabrir e anotar; histórico em
   `carbo_atend_csat_trato_hist`. Bolinha vermelha no item CSAT do menu.
   ⚠️ "A tratar" = SEM linha em `carbo_atend_csat_trato`. ⚠️ A troca exige a
   situação que a tela mostrava (`p_esperado`).
3. ✅ Motivo e desfecho ao resolver (`20261244000000`). Cadastro
   `carbo_atend_tab_itens` (motivo | desfecho, editável no Admin → Atendimento
   → Motivos, "Editar lista"; desativar, nunca apagar), interruptor
   `carbo_atend_tab_config` (NASCE DESLIGADO; "Obrigatório" tira o "Resolver
   sem classificar"). Ligado, os TRÊS "Resolver" das Conversas abrem o
   diálogo (`components/conversas/ResolverComMotivo.tsx`) e chamam
   `carbo_wa_resolver_tabulado`, que resolve pela `carbo_wa_definir_status`
   (as travas continuam lá) e grava a classificação na mesma transação.
   Classificar depois: painel do contato da conversa resolvida
   (`carbo_wa_tabular`). Relatório `carbo_atend_tab_resumo`: motivos ×
   desfechos, por atendente e resolvidas SEM classificar (o histórico casa
   pelo `desde`).
4. ✅ Resumo semanal automático ao gestor (`20261245000000`). Toda segunda
   às 8h37 (cron `carbo-atend-resumo-semanal`, `37 11 * * 1` UTC) quem recebe
   os alertas (`carbo_atend_alerta_destinatarios`) ganha UMA notificação
   (`atend_resumo_semanal`, `reference_type = atend_resumo`, id = o domingo)
   com a semana que acabou; o clique abre o Painel da célula em `?semana=`.
   Os números SAEM do próprio `carbo_atend_celula_painel` (a guarda
   `carbo_atend_exige_gestao` aceita a marca local `carbo.atend_resumo = on`
   sem requisição do PostgREST). NASCE DESLIGADO
   (`carbo_atend_resumo_config`); liga no botão "Resumo semanal" do Painel da
   célula (`?resumo=1`), que mostra a prévia e os enviados
   (`carbo_atend_resumos`, uma linha por semana = a trava contra repetir).
5. ✅ Registro de feedback 1:1 por atendente (`20261246000000`). Admin →
   Atendimento → Feedback 1:1 (`/atendimento/feedbacks`, `?pessoa=`, `?item=`,
   `?registrar=1`; também pela Equipe, ⋯ → Feedback 1:1): a equipe com último e
   próximo 1:1 (atrasado em vermelho), combinados em aberto e 1:1 sem ciência; a
   página da pessoa com os números das 4 semanas fechadas (os do Painel da
   célula) + CSAT de 28 dias, os combinados em aberto e o histórico. Registro:
   data, o que foi bem, o que melhorar, combinados com prazo, próximo 1:1 e nota
   privada. O atendente recebe `atend_feedback` e lê em Atendimento → Meus 1:1
   (`/feedbacks`), marca combinados e dá ciência (com comentário), que avisa
   quem registrou (`atend_feedback_ciente`). ⚠️ O registro guarda a FOTO dos
   números do dia; a nota privada nunca sai na leitura do atendente; depois da
   ciência não se edita nem exclui. `components/feedback/Feedback1a1Ui.tsx` é
   IDÊNTICO no Admin e no Atendimento.
6. ✅ Trilha de treinamento no Academy (01/12): curso "Atendimento e pós-venda
   CarboZé" — 5 módulos, 9 vídeos narrados (voz pt-BR-AntonioNeural, casos
   fictícios sobre os fluxos e as telas), 5 leituras e 5 exercícios (55
   questões: casos simulados, tipificação que chegou errada, prova final com
   nota 80). Gerado de `docs/treinamento-atendimento/` (ver o README). O
   Academy ganhou as aulas de leitura e de exercício (produtos PR #421,
   `199`); o curso é o `200`, em rascunho até os MP4 subirem pelo editor.
   ✅ **Dimensionamento** (`20261247`, Admin → Atendimento → Dimensionamento,
   `/atendimento/dimensionamento`, `?semanas=` `?ver=chegadas` `?parametros=1`):
   `carbo_atend_dimensionamento(semanas)` (jsonb, gestão) monta a grade dia ×
   hora das últimas N semanas inteiras: chegadas (rodadas que PEDEM resposta nos
   números da célula + mensagens de comprador do ML/Shopee respondidas pelo
   sistema) × minutos de trabalho ÷ 60 ÷ ocupação, para cima com folga de 0,25
   = pessoas que a hora pede; contra a escala vigente HOJE de cada atendente
   ativo (fração da hora coberta). Parâmetros em `carbo_atend_dim_config`
   (4 min · 5 min · 75% · 4 semanas). ⚠️ Os minutos são ESTIMATIVA (o esforço
   não aparece nos dados); quem não tem escala fica FORA da conta e aparece
   listado. Conferência: `supabase/consultas/celula_dimensionamento_conferencia.sql`.

### Etapa 10 — Produção do dia e revisão das telas do gestor (21/12)
Pedido do dono do processo: ver no Admin quantas mensagens cada atendente envia
no dia, e uma revisão crítica do Admin → Atendimento contra sistemas
consolidados (Zendesk, Intercom, Front, Gorgias, Freshdesk, HubSpot, Zenvia;
ICMI e HDI para o risco de gerir por contagem).
1. ✅ **Produção do dia** (`20261285000000`, Admin → Ao vivo, seção "Produção",
   `?producao=ontem`): `carbo_atend_producao(de, ate)` (jsonb, gestão) devolve
   por PESSOA respondidas, na meta, tempo, conversas, enviadas (com as que
   falharam), resolvidas, marketplace, mensagens por hora e o recorte por
   número; e por número o dia (pediram · respondidas · esperando · enviadas).
   ⚠️ As contas são as do `carbo_atendimento_painel` (Resumo das Conversas), com
   a MESMA janela de contexto das rodadas — mudou lá, mude aqui. ⚠️ Conta TODOS
   os números (o Painel da célula conta só os da célula): "N no CarboZé" sob
   Enviadas mostra o que foi fora. ⚠️ Aparece quem fez algo, da equipe ou não
   (o gestor pelo nome), e o membro ativo com zero. Regras puras em
   `apps/admin/src/lib/producaoAtendimento.ts` (teste
   `src/test/atendimento/producao.test.ts`). Referência: os sistemas põem o
   "hoje por agente" na visão ao vivo, e o período no relatório.
2. **Achados da revisão (NÃO corrigidos; decisão do dono do processo):**
   - TRÊS conjuntos de números: filas (só SAC: Painel da célula, metas, 1:1,
     resumo semanal, monitoria, "Abertos" da Equipe) · `atendimento` (SAC,
     CarboVAPT, Grupo Carbo: Ao vivo, Dimensionamento, Motivos) · CSAT (só
     SAC). Nenhum inclui o CarboZé (disparos), onde em 21/12 estava a maior
     parte do trabalho. As telas não fecham entre si.
   - O trabalho de quem não é membro (o gestor) entra só em "Time" no Painel da
     célula; em CSAT e Motivos aparece pelo nome.
   - Mesmo rótulo, contas diferentes: "Sem resposta" (cartão = perdidas +
     fechadas; coluna = só fechadas) · "Dentro da meta" (três denominadores; no
     1:1 o marketplace entra no divisor) · "Casos" (encerrados no Painel,
     abertos no Ao vivo) · "semana" (domingo a sábado × N×7 dias corridos no
     Dimensionamento) · carga (Equipe × "No limite" do Ao vivo).
   - "Respondidas" entra pelo dia em que o cliente ESCREVEU e "Enviadas" pelo
     dia do envio: na mesma linha, duas datas.
   - Rodada escalada some das métricas de todos, inclusive do gestor que a
     resolveu.
   - Marketplace entra pela metade (respondidas e tempo; fora de meta de tempo,
     1º contato, monitoria, CSAT, motivos).
   - Não existe: tempo online/em pausa somado, evolução do "esperando" (não há
     série guardada), métricas de escalados, idade dos casos abertos na tela.
3. Possíveis próximos passos, na ordem sugerida: (a) uma régua ÚNICA de "quais
   números são da célula" para todas as telas; (b) os rótulos que colidem;
   (c) a série diária do "esperando"; (d) números de escalados.

## Pendências e perguntas em aberto
- Resultado do prompt do Business Manager (WABA Carboflix para o número
  Grupo Carbo) — o dono do processo ainda vai mandar.

## Diário (mais recente em cima)
- 21/12 — Transferência em lote do responsável das conversas (migração `20261292000000`, `carbo_wa_transferir_conversas`, só SQL Editor; blocos em `supabase/consultas/conversas_transferir_para_atendente.sql`). Pedido: o que está sem dono ou com o gestor passa ao atendente. RODAR é com o dono do processo (ensaio primeiro).
- 21/12 — Jornada dia a dia no Ao vivo (migração `20261291000000`, `carbo_atend_jornada`): app aberto dentro e fora da jornada cadastrada e mensagens enviadas dentro e fora dela, por pessoa e dia. SEM pausa na conta (decisão do dono do processo: ninguém sinaliza pausa). Só leitura.
- 21/12 — O check do Supabase do merge da `20261290000000` (#1094) veio `skipped` (como no #974 e no #993). Este registro é o commit que faz a integração rodar de novo; a prova de que a migração entrou é a tabela existir: `select to_regclass('public.carbo_atend_presenca') is not null as criada;`.
- 21/12 — PRESENÇA (`20261290000000`, decisão do dono do processo: "Registrar presença"). O app Atendimento avisa de minuto em minuto que está aberto e em uso (aba à vista, ou mexida nos últimos 5 min; `usePresenca` no Layout); o banco junta as batidas em intervalos (`carbo_atend_presenca`, só equipe ativa; 3 min de silêncio encerram). Admin → Ao vivo: o cartão diz "app aberto" / "fora do app há X" (laranja se a pessoa está disponível) / "app não aberto", e a Produção mostra "online X" sob o nome. NÃO muda distribuição nem alertas. Começa a valer quando cada atendente recarregar o app. Conferir: `select user_id, inicio, fim from public.carbo_atend_presenca order by fim desc limit 5;`. Avisado na Documentação do Atendimento (Minha fila). EM ABERTO: se a distribuição deve olhar a presença (hoje não olha) e o opcional de contar mensagens seguidas como uma resposta. Antes de aplicar o plano de segurança por app, regerar o `carbo_seg_uso` (função nova usada pelo Atendimento e pelo Admin).
- 21/12 — Revisão, o que faltava do item 4 (só tela, sem migração): o "No limite" do Ao vivo passou a ler a MESMA carga da coluna Abertos da Equipe (`carbo_atend_cargas`, a conta que a distribuição usa) e mostra "Abertos: N de M"; antes somava esperando + em atendimento + casos, que contava caso aguardando cliente e divergia da Equipe. No Dimensionamento o período passou a se chamar "Últimos N dias" (são blocos de 7 dias inteiros até ontem, não a semana de domingo a sábado). Confirmado no banco pelo dono do processo: a `20261289000000` entrou (antes: CarboVAPT, CarboZé SAC, Grupo Carbo · depois: CarboZé SAC). AINDA EM ABERTO, e é decisão dele: registrar presença para ter tempo online; contar mensagens seguidas como uma resposta só.
- 21/12 — O check do Supabase do merge da `20261289000000` (#1091) falhou com "unexpected update function status 502" (etapa das funções, não da migração — o caso 7c do CLAUDE.md). Este registro é o commit que faz a integração rodar de novo; a prova de que a migração entrou é a linha em `carbo_migracao_log`.
- 21/12 — Decisão do dono do processo: SÓ o SAC conta nos números da célula. `20261289000000`: `carbo_wa_numeros.atendimento` passa a ser derivado das filas de WhatsApp ativas (gatilho em `carbo_atend_filas`); Ao vivo, alertas, Dimensionamento, Motivos e Tela da célula passam a contar o mesmo conjunto do Painel da célula. Conferir: `select ok, detalhe from public.carbo_migracao_log where migracao = '20261289000000';`. Conferido no banco pelo dono do processo: o ajuste do 1:1 entrou, o cron da foto está ativo e a primeira foto saiu às 11h35. AINDA EM ABERTO: carga calculada de dois jeitos (Equipe × Ao vivo) e a "semana" do Dimensionamento.
- 21/12 — Revisão, item 7 (`20261288000000`): série do "esperando" (foto de hora em hora, cron `carbo-atend-esperando-foto-1h`; Ao vivo → "Esperando ao fim do dia"), números dos escalados (cartões dos últimos 30 dias) e tempo em pausa na Produção. Conferir o cron: `select jobname, schedule, active from cron.job where jobname = 'carbo-atend-esperando-foto-1h';` e a primeira foto: `select * from public.carbo_atend_esperando_hist order by em desc limit 3;`. AINDA EM ABERTO: a régua única de quais números contam para a célula (SAC × SAC+CarboVAPT+Grupo Carbo), a carga calculada de dois jeitos (Equipe × Ao vivo) e a "semana" do Dimensionamento.
- 21/12 — Revisão, itens 4 e 5 (`20261287000000`): a Produção conta a resposta no dia em que foi DADA e a tabela "Por atendente" do Resumo das Conversas lê a mesma conta (`carbo_atendimento_producao`); rótulos do Painel da célula e do Ao vivo acertados; o "Dentro da meta" do 1:1 deixa de dividir pelo marketplace. Conferir no banco: `select * from public.carbo_migracao_log where migracao = '20261287000000';` (esperado ok = true). FALTA do item 7: evolução do "esperando", números dos escalados, tempo em pausa.
- 21/12 — Conversas: a bolinha de cada número no menu passou a contar as NÃO LIDAS (`20261286000000`, `carbo_wa_nao_lidas_por_numero`, espelho da aba "Não lidas"; 2.000 conversas sorteadas, função × tela, zero diferenças) e a aba "Não respondidas" virou "Abertas". Respostas do dono do processo à revisão: o CarboZé fica FORA da célula de propósito (o aviso manda ao SAC); ele é gestor, não atendente (aparecer só no Time está certo).
- 21/12 — Etapa 10: Produção do dia por pessoa no Ao vivo (`20261285000000`, `carbo_atend_producao`) e a revisão das nove telas contra sistemas consolidados; achados e próximos passos na Etapa 10. PENDENTE: o dono do processo decidir a régua única dos números da célula.
- 21/12 — **TUDO LIGADO às 10h43 (13:43:53 UTC)**, pelo BLOCO 2 de `celula_ligar_tudo.sql`, conferido pelo BLOCO 3: aviso do SAC, distribuição das quatro filas (SAC, pós-venda, ML Full, Shopee), alertas, CSAT, motivos e resumo semanal, todos com o mesmo marco. Equipe no instante: 1 atendente (Lorran Barba, as quatro filas, sem limite, seg–sex 08:00–17:00), sem Líder — fora do horário o que chega fica sem dono. Alertas e resumo vão para três gestores (Emmily Moreira, Lucas Padilha, Peterson Oliveira): conferir com o dono do processo se são esses. Primeiro resumo semanal: segunda 28/12.
- 21/12 — Estado medido: ligados a saudação do SAC, o sorteio da monitoria e o responder do ML e da Shopee; desligados o aviso do SAC (Etapa 0), a distribuição das quatro filas, alertas, CSAT, motivos e resumo semanal; 1 atendente ativo. Decisão do dono do processo: ligar TUDO no mesmo instante (marcos iguais para as métricas). Blocos em `supabase/consultas/celula_ligar_tudo.sql` (conferir antes, ligar, conferir depois, desligar). PENDENTE: ele rodar o BLOCO 2. O texto do aviso do SAC ficou sem travessão.
- 02/12 — Minicurso "Gestão da célula de atendimento" no Academy (`docs/treinamento-atendimento/gestor`, SQL `201` no produtos, 6 vídeos). Documentação do Admin: a meta proporcional dizia "vira 40" — o certo é 60 (3 de 5 dias).
- 02/12 — Fotos e arquivos do ML e da Shopee na tela (`20261248000000`, `ml-posvenda` acao `anexo`, cofre `marketplace-anexos`). Sonda 2 do ML: caminho do download e busca do código diário de devolução (`supabase/consultas/ml_fotos_e_codigo_sonda.sql`).
- 02/12 — Etapa 9.6: Dimensionamento (`20261247000000`): grade dia × hora no Admin, precisa × escala, parâmetros. Com isso a Etapa 9 está completa.
- 01/12 — Etapa 9.6: trilha de treinamento no Academy (aulas de leitura e exercício no Academy + curso gerado de `docs/treinamento-atendimento`). Vídeos sobem pelo editor.
- 01/12 — Etapa 9.5: feedback 1:1 (`20261246000000`): Admin → Atendimento → Feedback 1:1 e Atendimento → Meus 1:1. Conferência dos itens 3, 4 e 5 em `supabase/consultas/celula_etapa9_conferencia.sql` (o dono do processo roda no fim).
- 01/12 — Etapa 9.4: resumo semanal ao gestor (`20261245000000`): notificação toda segunda, botão "Resumo semanal" no Painel da célula. Nasce desligado.
- 01/12 — Etapa 9.3: motivo e desfecho ao resolver (`20261244000000`): diálogo nas Conversas, relatório e lista no Admin → Atendimento → Motivos. Nasce desligado.
- 01/12 — Etapa 9.2: nota baixa no CSAT vira tarefa do gestor (`20261243000000`): aviso, lista "Notas baixas" e desfecho no Admin.
- 01/12 — Etapa 9.1: ML e Shopee no placar do atendente (`20261242000000`): painel da célula, meta de respondidas e planilha.
- 01/12 — Conversas: busca no histórico inteiro e telefone com/sem o 9 (`20261241000000`, #1007). Item 7 ADIADO pela medição (1 aberta, em mediação, sem ação do vendedor; nada escalado).
- 01/12 — Etapa 8.6: exportar o Painel da célula em planilha (só tela). PRÓXIMO: ações do ML nos Escalados (sonda antes).
- 01/12 — Etapa 8.5: retorno da monitoria (`20261240000000`): aviso no sininho, contestar no Atendimento, responder (manter/revisar) no Admin. PRÓXIMO: exportar relatório.
- 01/12 — Etapa 8.4: jornada/escala (`20261238000000`); fora do horário = como pausa. PRÓXIMO: retorno da monitoria.
- 01/12 — Etapa 8.3: meta por atendente (`20261237000000`), por semana, proporcional às ausências; Equipe e Painel da célula. PRÓXIMO: jornada/escala.
- 01/12 — Etapa 8 (1+2): Ao vivo e alertas do gestor (`20261236000000`). Alertas nascem DESLIGADOS; ligar em Admin → Atendimento → Ao vivo → Alertas. PRÓXIMO: meta por atendente.
- 01/12 — Tela da célula não nasceu em produção: o log da `20261227` disse `declare` e "quem e quais números" sem casar (o painel de lá foi colado à mão e difere do arquivo nessas linhas; as outras 12 trocas casaram). `20261230000000` cria a função pelo TEXTO FIXO. A integração não rodou no merge (#993); este registro é o commit que a dispara de novo.
- 01/12 — Polimentos (`20261229000000`): Horário e metas e Escalados no Admin; barra do Atendimento com Mercado Livre e Shopee como canais (bolinha); monitoria PEDIDA (resolvidas, em atendimento, nota do CSAT; quantas e de quem). Diagnóstico do "esperando": volume do CarboZé (cliente volta a escrever, conversas sem dono); conferir os textos com `supabase/consultas/painel_esperando_textos.sql`. PENDENTE: a tela da célula não nasceu em produção — ler `carbo_migracao_log` (20261227).
- 01/12 — Etapa 7b: CSAT do CarboZé SAC (`20261228000000`, robô `whatsapp-csat`, cron `whatsapp-csat-2min`), NASCE DESLIGADO. Pesquisa por lista dentro da janela depois do "resolvido"; a nota não reabre a conversa. Telas: aba CSAT na tela da célula (Atendimento, cada um o seu) e Admin → Atendimento → CSAT (com o interruptor). Ligar/conferir: `supabase/consultas/csat_sac.sql`.
- 01/12 — Etapa 7a: painel da CÉLULA por atendente (`20261227000000`): só SAC, CarboVAPT e Grupo Carbo (`carbo_wa_numeros.atendimento`), dono da rodada pelo histórico, gestor escolhe o atendente, atendente vê só o dele; chave "Tela atual | Tela da célula" no `/painel`. Feedback do time ("esperando não diminui"): a tela atual soma o CarboZé, que ninguém atende — conferir com `supabase/consultas/painel_esperando_por_numero.sql`. PRÓXIMO: 7b, CSAT do SAC.
- 01/12 — ML: reclamação de CANCELAMENTO aponta o ENVIO (`resource = shipment`); 13 abriam com "Internal Server Error" e sem pedido. `20261226000000`: `pedido_ref` (pedido pelo envio, gatilho + índice), o 500 do `/detail` de cancelamento deixa de ser erro, tela com "Compra cancelada", motivo e como terminou. O Escalar das Conversas foi para o cabeçalho (#988). Diagnóstico: `supabase/consultas/ml_posvenda_erros_detalhe.sql`.
- 01/12 — Escalar para o gestor + decisão da devolução da Shopee só do gestor (migração `20261225000000`); a conversa de marketplace virou chat; Shopee: quem falou pelo remetente (`20261224000000`).
- 01/12 — Etapa 6c: responder o comprador da Shopee pelo chat (migração `20261223000000`), nasce DESLIGADO. Com isso as etapas 0–6 estão no ar; próximo: polimentos.
- 01/12 — Etapa 6b (Shopee: espelho, tela, dono, fila) e a correção "só atendente vira dono" (migrações `20261221000000` e `20261222000000`).
- 01/12 — Etapa 6a: sonda `shopee-posvenda` (devoluções, cancelamentos, chat). PRÓXIMO: o dono do processo roda `supabase/consultas/shopee_posvenda_sonda.sql` e cola o BLOCO 2.
- 01/12 — Etapa 5c: LogHouse fora; dono, "Assumir", responder pelo sistema e fila `ml_full` na distribuição (migração `20261220000000`). Responder e distribuição nascem DESLIGADOS. Ligar com `supabase/consultas/ml_posvenda_responder.sql` e Admin → Equipe.
- 01/12 — 5b conferida em produção: 5/5 no BLOCO 1; 1ª rodada leu 17 reclamações (LogHouse) e 23 (Full), detalhou as 40, 16 mensagens de reclamação, 3 conversas não lidas; rodadas seguintes sem erro. A fila de conversas do Full ainda drena 40 por rodada (muitos pedidos em 30 dias). PRÓXIMO: 5c (responder pelo sistema) depende de confirmação do dono do processo.
- 01/12 — Etapa 5b: espelho do pós-venda do ML + tela `/mercado-livre` no Atendimento (migração `20261219000000`). Conferir com `supabase/consultas/ml_posvenda_espelho.sql`.
- 30/11 — Etapa 2 (distribuição + Minha fila) no ar, DESLIGADA (migração `20261216000000`). Ligar pela tela do Admin.
- 01/12 — Etapa 3 (monitoria) no ar (migração `20261217000000`).
- 01/12 — Etapa 4 (painel da célula) no ar (migração `20261218000000`).
- 01/12 — Etapa 5a: sonda `ml-posvenda` no ar. PRÓXIMO: o dono do processo roda `supabase/consultas/ml_posvenda_sonda.sql` e cola o BLOCO 2; com ele, desenhar o espelho (5b).
- 30/11 — Etapa 1 no ar (PR #974; migração `20261215000000`, tela `/atendimento/equipe`). Check do Supabase veio `skipped`: conferir no banco com o bloco do chat.
- 30/11 — Plano escrito. Decisões: Etapa 0 desligada; Painel do atendimento
  fica; gestão no Admin; começar pela Etapa 1.
- **6d (22/12) — a aba Mensagens com a regra certa** (`20261307`, PR desta data):
  quem espera resposta é `shopee_conversa_situacao` (cartão do anúncio e
  resposta automática não contam; tratada e comprador que bloqueou saem da
  fila), a tela relê a Shopee ao vivo (`acao: "atualizar"`), responder e tratar
  marcam como lida na Shopee, a recusa do envio vem em português e fica na
  tela, limite de 600 caracteres. Documentação e prints refeitos. Conferência:
  `supabase/consultas/shopee_mensagens_conferencia.sql`. NÃO feito: push da
  Shopee (código 10), enviar imagem pelo chat, fixar/silenciar conversa.

### Projeção · Atendimento refeita (23/12/2026, `20261310`)
Pedido do dono do processo, com sugestões de revisão de painel de TV: a tela da
TV ganhou a frase de estado no topo, o pós-venda agora, a meta ao lado do "no
prazo", chegaram × respondidas por hora, prazos do marketplace e escalados, e
as reclamações dos últimos 7 dias por assunto (atraso, consta entregue e não
recebeu, faltando, avaria…) contra os 7 anteriores. Saíram: números por pessoa,
últimas notas e a série de 14 dias. O prazo de espera passou a contar horário
de atendimento (`carbo_atend_alem_do_prazo`), na TV e no Ao vivo; alertas e
série seguem pelo relógio (decisão pendente). Detalhe no CLAUDE.md, "Admin:
Projeção", item 10.

