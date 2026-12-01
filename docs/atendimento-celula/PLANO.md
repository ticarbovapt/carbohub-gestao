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

### Etapa 0 — Número dos disparos manda para o SAC ✅ (DESLIGADA)
- Feito: PR #973, migração `20261214000000_carboze_redireciona_para_o_sac.sql`,
  webhook `whatsapp-meta-webhook`. Detalhe no `CLAUDE.md` ("O número dos
  DISPAROS manda o cliente para o SAC").
- ⚠️ **Decisão de 30/11: fica DESLIGADA** até o dono do processo apresentar a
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

### Etapa 2 — Distribuição automática + "Minha fila" ✅ (DESLIGADA; PR desta etapa, 30/11)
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

### Etapa 3 — Monitoria de qualidade ⬜
- Sorteio semanal de 5 atendimentos ENCERRADOS por atendente (conversas do
  SAC + casos), checklist CADASTRADO pelo gestor, nota 0–100 e comentário.
  Avaliação no Admin; o atendente vê só as dele no Atendimento e dá ciência.

### Etapa 4 — Painel da célula (Admin) ⬜
- Por atendente e por semana: volume, tempo de resposta, resolvido no 1º
  contato, SLA, fechadas sem resposta, nota da monitoria, casos e reembolsos.
  Reaproveita as funções do Painel do atendimento (`20261148`, `20261149`).

### Etapa 5 — Mercado Livre Full ⬜
- Reclamações (`/post-purchase/v1/claims`) e mensagens pós-venda dos
  pedidos Full viram casos na fila do pós-venda; resposta por aqui com as
  regras do ML (uma mensagem por vez, 48 h úteis).
- Altera: o Pós-venda hoje EXCLUI o Full de propósito (`20261172`, 17/11).
- Antes: conferir se o token das contas do ML tem permissão de ler/responder.

### Etapa 6 — Shopee ⬜
- Devoluções/reembolsos como casos; chat se a Shopee liberar (API restrita).
- Antes: o dono do processo conferir as permissões do app na Shopee Open
  Platform.

## Pendências e perguntas em aberto
- Resultado do prompt do Business Manager (WABA Carboflix para o número
  Grupo Carbo) — o dono do processo ainda vai mandar.

## Diário (mais recente em cima)
- 30/11 — Etapa 2 (distribuição + Minha fila) no ar, DESLIGADA (migração `20261216000000`). Ligar pela tela do Admin.
- PRÓXIMO: Etapa 3 (monitoria: 5 por atendente por semana).
- 30/11 — Etapa 1 no ar (PR #974; migração `20261215000000`, tela `/atendimento/equipe`). Check do Supabase veio `skipped`: conferir no banco com o bloco do chat.
- 30/11 — Plano escrito. Decisões: Etapa 0 desligada; Painel do atendimento
  fica; gestão no Admin; começar pela Etapa 1.
