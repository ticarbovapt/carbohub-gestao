// Prints da área "conversas" (ver shots.mjs): a tela /conversas.
const btn = (t) => (p) => p.getByRole("button", { name: t });
const sel = (s) => (p) => p.locator(s);
const TELA = { width: 1440, height: 1000 };
const ALTA = { width: 1440, height: 1350 };
const LUANA = "5584991231007";
const RODRIGO = "558488123456";
const PATRICIA = "5584991231003";
const BEATRIZ = "5584991231009";
const GUSTAVO = "5584991231010";
const DEBORA = "5584998761234";

/** As três colunas: a lista (1ª), a conversa (2ª) e o painel do contato (3ª). */
const grade = (p) => p.locator("main div.grid.min-h-0.flex-1").first();
const coluna = (i) => (p) => grade(p).locator(":scope > div").nth(i);
const lista = coluna(0);
const conversa = coluna(1);
const painel = coluna(2);
/** Uma linha da lista pelo nome do cliente. */
const linha = (nome) => (p) => lista(p).locator("button").filter({ hasText: nome }).first();
const naConversa = (t) => (p) => conversa(p).getByText(t, { exact: false }).first();
const noPainel = (t) => (p) => painel(p).getByText(t, { exact: false }).first();
/** O balão (a caixa arredondada) que contém o texto. */
const balao = (t) => (p) => conversa(p).locator("div.rounded-lg").filter({ hasText: t }).last();

/** Uma "foto" de caixa amassada, desenhada (o harness não tem arquivo de cliente). */
const FOTO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240"><rect width="320" height="240" fill="#d9d2c5"/><rect y="170" width="320" height="70" fill="#b9b0a0"/><path d="M70 90 L170 70 L262 96 L250 190 L160 214 L78 186 Z" fill="#c69c6d"/><path d="M70 90 L160 116 L262 96" fill="none" stroke="#8a6a44" stroke-width="3"/><path d="M160 116 L160 214" stroke="#8a6a44" stroke-width="3"/><path d="M92 128 L128 150 L104 172" fill="none" stroke="#6f5334" stroke-width="4"/><path d="M190 136 L226 128 L214 168" fill="none" stroke="#6f5334" stroke-width="4"/><rect x="176" y="150" width="46" height="22" fill="#f4f1ea"/></svg>`;

export const SHOTS = [
  // ── A tela inteira ──
  { chave: "conversas", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: TELA, marcas: [
    // Os números moram na barra lateral desde 27/11/2026.
    [1, (p) => p.getByRole("link", { name: /CarboVAPT/ }).locator("..")],
    [2, (p) => p.locator("main").getByText(/esperando resposta/).locator("..")],
    [3, btn(/recebem aviso|recebe aviso|Ninguém recebe aviso/)],
    [4, (p) => p.getByRole("link", { name: "Voltar" })],
    [5, lista],
    [6, conversa],
    [7, painel],
  ] },
  // ── A lista, de perto ──
  { chave: "conversas-lista", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: ALTA, pad: 4,
    antes: async (p) => { await btn(/^Todas/)(p).click(); },
    clip: (p) => lista(p), marcas: [
    [1, sel('input[placeholder="Buscar por nome ou número…"]')],
    [2, btn(/^Abertas/)],
    [3, btn(/^Minhas/)],
    [4, btn(/^Sem responsável/)],
    [5, btn(/^Janela aberta/)],
    [6, btn(/^Todas/)],
    [7, btn(/^Filtros/)],
    [8, (p) => lista(p).locator("div.overflow-y-auto > button").first()],
    [9, (p) => linha("Luana Ribeiro")(p).locator("span.tabular-nums").first()],
    [10, (p) => linha("Patrícia Lopes")(p).locator("span.tabular-nums").first()],
    [11, (p) => linha("Gustavo Pereira")(p).locator('[aria-label="Janela de 24 h fechada"]')],
    [12, (p) => linha("Patrícia Lopes")(p).locator("p svg").first()],
    [13, (p) => linha("Rodrigo Alves")(p).getByText("Em atendimento", { exact: true })],
    [14, (p) => linha("Luana Ribeiro")(p).getByText("Prazo de entrega", { exact: true })],
    [15, (p) => linha("Luana Ribeiro")(p).getByText("sem dono", { exact: true })],
    [16, (p) => linha("Rodrigo Alves")(p).getByText("Rafael", { exact: true })],
    [17, (p) => linha("Renato Dias")(p).locator("span.rounded-full.bg-amber-500")],
    [18, btn(/^Não lidas/)],
  ] },
  // ── Sem conversa aberta: o resumo ──
  { chave: "conversas-resumo", papel: "colaborador", url: `/conversas`, viewport: { width: 1440, height: 1100 }, pad: 4,
    clip: (p) => conversa(p), marcas: [
    [1, (p) => conversa(p).getByText("Agora", { exact: true }).locator("xpath=following-sibling::div[1]")],
    [2, (p) => conversa(p).getByRole("button", { name: "Esta semana" }).locator("..")],
    [3, (p) => conversa(p).getByText("Pediram resposta").locator("xpath=ancestor::div[contains(@class,'grid')][1]")],
    [4, (p) => conversa(p).getByText("Por atendente").locator("xpath=../following-sibling::div[1]")],
  ] },
  // ── Filtros abertos ──
  { chave: "conversas-filtros", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: TELA, pad: 6,
    antes: async (p) => { await btn(/^Filtros/)(p).click(); },
    clip: (p) => lista(p).locator("div.shrink-0.border-b").first(), marcas: [
    [1, sel('select[aria-label="Responsável"]')],
    [2, sel('select[aria-label="Etiqueta"]')],
    [3, sel('select[aria-label="Etapa do aviso"]')],
    [4, sel('select[aria-label="Status"]')],
    [5, sel('select[aria-label="Ordenar"]')],
  ] },
  // ── A conversa aberta ──
  { chave: "conversa-aberta", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: { width: 1440, height: 1500 }, pad: 4,
    clip: (p) => conversa(p), marcas: [
    [1, (p) => conversa(p).locator('button[title="Procurar nesta conversa"]')],
    [2, (p) => conversa(p).locator('button[title="Arquivos da conversa"]')],
    [3, (p) => conversa(p).getByRole("button", { name: /Marcar como (não )?lida/ })],
    [4, (p) => conversa(p).getByText(/de janela/).locator("xpath=ancestor::div[contains(@class,'w-[9.5rem]')][1]")],
    [5, (p) => conversa(p).getByText(/^Ontem$|^Hoje$/).first()],
    [6, balao("a caminho! Previsão")],
    [7, (p) => conversa(p).getByText("Acompanhar pedido").locator("..").locator("..")],
    [8, balao("Recebi o aviso, obrigada")],
    [9, balao("Qualquer dúvida é só chamar")],
    [10, (p) => conversa(p).getByRole("button", { name: "Tocar" }).locator("..")],
    [11, (p) => conversa(p).getByText("A Jadlog confirmou").locator("xpath=ancestor::div[contains(@class,'border-dashed')][1]")],
    [12, btn("Responder")],
    [13, btn("Recado interno")],
    [14, sel('textarea[placeholder="Responder…"]')],
    [15, btn("Respostas rápidas")],
    [16, sel('button[title="Enviar foto ou documento"]')],
    [17, sel('button[title="Gravar áudio"]')],
    [18, btn(/Agendar/)],
    [19, sel('button[title^="Enviar —"]')],
    [20, sel("[data-transcricao]")],
  ] },
  // ── O painel do contato ──
  { chave: "conversa-painel", papel: "colaborador", url: `/conversas?de=${RODRIGO}`, viewport: { width: 1440, height: 2600 }, pad: 4,
    clip: (p) => painel(p), marcas: [
    [1, (p) => painel(p).locator("p.text-\\[15px\\]").first()],
    [2, sel('button[aria-label="Copiar número"]')],
    [3, (p) => painel(p).getByText("Em atendimento", { exact: true })],
    [4, (p) => painel(p).getByRole("button", { name: /^Aguardando$/ })],
    [5, (p) => painel(p).getByRole("button", { name: /^Resolver$/ })],
    [6, noPainel("Você é o responsável")],
    [7, sel('button[aria-label="Passar para outra pessoa"]')],
    [8, (p) => painel(p).getByRole("button", { name: /Parar de enviar ofertas/ })],
    [9, (p) => painel(p).locator('button[title="Tirar esta etiqueta"]').first()],
    [10, (p) => painel(p).locator("[data-etiquetas] > button").first()],
    [11, (p) => painel(p).locator("button").filter({ hasText: "#9004" })],
    [12, (p) => painel(p).getByText("Links de checkout").locator("..")],
    [13, (p) => painel(p).getByText("Pós-venda", { exact: true }).first()],
    [14, (p) => painel(p).locator("[data-retomar]").getByText("Retomar contato", { exact: true })],
    [15, (p) => painel(p).getByRole("button", { name: /Cliente escolheu/ }).first()],
  ] },
  // ── O cliente escolheu (20261332) ──
  { chave: "conversa-cliente-escolheu", papel: "colaborador", url: `/conversas?de=${RODRIGO}`, viewport: { width: 1440, height: 1100 }, pad: 8,
    antes: async (p) => {
      await painel(p).getByRole("button", { name: /Cliente escolheu/ }).first().click();
      await p.getByRole("dialog").getByRole("radio", { name: "Novo envio" }).click();
      await p.locator("#escolha-endereco").fill("Rua das Acácias, 120, ap. 302, Lagoa Nova, Natal/RN, 59075-000");
      await p.waitForTimeout(300);
    },
    clip: (p) => p.getByRole("dialog"), marcas: [
    [1, (p) => p.getByRole("dialog").getByRole("radiogroup", { name: "Motivo" })],
    [2, (p) => p.getByRole("dialog").getByRole("radiogroup", { name: "Escolha" })],
    [3, (p) => p.locator("#escolha-endereco")],
    [4, (p) => p.getByRole("dialog").getByRole("button", { name: "Registrar" })],
  ] },
  // ── Anexar fotos da conversa ao caso (20261335) ──
  { chave: "conversa-anexar-ao-caso", papel: "colaborador", url: `/conversas?de=${RODRIGO}&demo=anexos`, viewport: { width: 1440, height: 1100 }, pad: 8,
    antes: async (p) => {
      await p.route(/whatsapp-midia-baixar\?media_id=foto/, (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: FOTO }));
      await painel(p).getByRole("button", { name: /Anexar fotos/ }).first().click();
      const d = p.locator("[data-anexar-da-conversa]");
      await d.locator("img").first().waitFor();
      await d.getByRole("checkbox").nth(0).click();
      await d.getByRole("checkbox").nth(1).click();
      await p.waitForTimeout(300);
    },
    clip: (p) => p.locator("[data-anexar-da-conversa]"), marcas: [
    [1, (p) => p.locator("[data-anexar-da-conversa]").getByRole("checkbox").nth(0)],
    [2, (p) => p.locator("[data-anexar-da-conversa]").getByRole("checkbox").nth(3)],
    [3, (p) => p.locator("[data-anexar-da-conversa]").getByRole("button", { name: /^Anexar/ })],
  ] },
  // ── O mesmo cliente em outro número (20261336) ──
  { chave: "conversa-duas-caixas", papel: "colaborador", url: `/conversas?de=${RODRIGO}&demo=duascaixas`, viewport: { width: 1440, height: 1000 }, pad: 6,
    antes: async (p) => {
      await p.locator("[data-outras-caixas] button").click();
      await p.locator("[data-de-outra-caixa]").first().waitFor();
      await p.locator("[data-de-outra-caixa]").first().scrollIntoViewIfNeeded();
      await p.mouse.move(5, 5); await p.waitForTimeout(400);
    },
    clip: (p) => coluna(1)(p), marcas: [
    [1, (p) => p.locator("[data-outras-caixas] a").first()],
    [2, (p) => p.locator("[data-outras-caixas] button")],
    [3, (p) => p.locator("[data-de-outra-caixa] p").first()],
  ] },
  // ── Retomar contato (20261263) ──
  { chave: "conversa-retomar-rapido", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: ALTA, pad: 6,
    clip: (p) => painel(p).locator("[data-retomar]"),
    marcas: [
    [1, (p) => painel(p).locator("[data-retomar]").getByRole("button", { name: "Amanhã" })],
    [2, (p) => painel(p).locator("[data-retomar]").getByRole("button", { name: "Outro dia…" })],
  ] },
  { chave: "conversa-retomar", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: ALTA, pad: 6,
    antes: async (p) => { await painel(p).locator("[data-retomar]").getByRole("button", { name: "Outro dia…" }).click(); },
    clip: (p) => painel(p).locator("[data-retomar]"),
    marcas: [
    [1, (p) => painel(p).getByRole("button", { name: "Amanhã" }).locator("..")],
    [2, (p) => painel(p).getByRole("button", { name: /\d{2}\/\d{2}\/\d{4}/ })],
    [3, (p) => painel(p).locator('input[placeholder="Motivo (opcional)"]')],
    [4, (p) => painel(p).getByRole("button", { name: "Salvar" })],
  ] },
  { chave: "conversa-retomar-marcado", papel: "colaborador", url: `/conversas?de=${RODRIGO}`, viewport: ALTA, pad: 6,
    clip: (p) => painel(p).locator("[data-retomar]"),
    marcas: [
    [1, (p) => painel(p).locator("[data-retomar] p.text-sm")],
    [2, (p) => painel(p).locator("[data-retomar]").getByRole("button", { name: "Alterar" })],
    [3, (p) => painel(p).locator("[data-retomar]").getByRole("button", { name: "Tirar lembrete" })],
  ] },
  { chave: "conversas-fixada", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: ALTA, pad: 4,
    clip: (p) => lista(p).locator("button").filter({ has: p.locator('svg[aria-label="Retomar contato"]') }).first(),
    marcas: [
    [1, (p) => lista(p).locator('svg[aria-label="Retomar contato"]').first()],
    [2, (p) => lista(p).locator('span[title="Retomar contato"]').first()],
  ] },
  // ── Etiquetas: a lista aberta, em grupos (20261253, 20261255) ──
  { chave: "conversa-etiquetas", papel: "colaborador", url: `/conversas?de=${RODRIGO}`, viewport: { width: 1440, height: 1800 }, pad: 4,
    clip: (p) => painel(p).locator("[data-etiquetas]"), marcas: [
    [1, (p) => painel(p).locator('button[title="Tirar esta etiqueta"]').first()],
    [2, (p) => painel(p).locator('input[placeholder="Procurar ou criar"]')],
    [3, (p) => painel(p).getByText("Problema", { exact: true })],
    [4, (p) => painel(p).getByText("Em andamento", { exact: true })],
    [5, (p) => painel(p).getByText("Resolução", { exact: true })],
    [6, (p) => painel(p).getByText("Venda", { exact: true })],
    [7, (p) => painel(p).getByText("Do time", { exact: true })],
    [8, (p) => painel(p).getByText("Recolher", { exact: true })],
  ] },
  // ── Resolver com motivo e desfecho (20261244) ──
  { chave: "conversa-resolver-motivo", papel: "colaborador", url: `/conversas?de=${RODRIGO}`, viewport: ALTA, pad: 0,
    antes: async (p) => {
      await painel(p).getByRole("button", { name: /^Resolver$/ }).click();
      await p.waitForTimeout(400);
      await p.getByRole("radio", { name: "Onde está meu pedido" }).click();
      await p.getByRole("radio", { name: "Resolvido no atendimento" }).click();
      await p.locator('[role="dialog"] h2').click();
    },
    clip: (p) => p.locator('[role="dialog"]').last(), marcas: [
    [1, (p) => p.getByRole("radiogroup", { name: "Do que o cliente tratou" })],
    [2, (p) => p.getByRole("radiogroup", { name: "Como terminou" })],
    [3, (p) => p.locator('[role="dialog"] textarea')],
    [4, (p) => p.locator('[role="dialog"]').getByRole("button", { name: /^Resolver$/ })],
  ] },
  // ── Agendar e mensagem agendada (Rodrigo, em atendimento) ──
  { chave: "conversa-agendar", papel: "colaborador", url: `/conversas?de=${RODRIGO}`, viewport: ALTA, pad: 4,
    antes: async (p) => {
      await sel('textarea[placeholder="Responder…"]')(p).fill("Rodrigo, consegui a troca! O kit de sachês sai amanhã.");
      await btn(/Agendar/)(p).click();
    },
    clip: (p) => conversa(p), marcas: [
    [1, (p) => conversa(p).getByText("toque para abrir").locator("xpath=ancestor::button[1]")],
    [2, (p) => conversa(p).getByText(/Agendada para/).locator("..")],
    [3, (p) => conversa(p).locator('input[type="datetime-local"]')],
    [4, btn(/Confirmar/)],
  ] },
  // ── Responder citando e reagir (26/11/2026) ──
  { chave: "conversa-citar", papel: "colaborador", url: `/conversas?de=${RODRIGO}`, viewport: ALTA, pad: 6,
    antes: async (p) => {
      const pergunta = conversa(p).locator("div.group\\/balao").filter({ hasText: "Boa tarde! Dá pra trocar" }).first();
      await pergunta.hover();
      await pergunta.locator('button[title="Responder citando"]').click();
      await p.waitForTimeout(300);
      await conversa(p).locator("div.group\\/balao").filter({ hasText: "comprovante-pix.pdf" }).last().hover();
      await p.waitForTimeout(300);
    },
    clip: (p) => [conversa(p).locator("div.group\\/balao").filter({ hasText: "Boa tarde! Dá pra trocar" }).first(),
                  conversa(p).locator("div.rounded-lg.border.bg-muted\\/40.p-2").last()], marcas: [
    [1, (p) => conversa(p).locator("div.group\\/balao").filter({ hasText: "comprovante-pix.pdf" }).last().locator('button[title="Reagir"]')],
    [2, (p) => conversa(p).locator("div.group\\/balao").filter({ hasText: "comprovante-pix.pdf" }).last().locator('button[title="Responder citando"]')],
    [3, (p) => conversa(p).locator('button[title^="Reagimos"]').first()],
    [4, (p) => conversa(p).locator("div.group\\/balao").filter({ hasText: "Dá sim, Rodrigo" }).last().locator("button").filter({ hasText: "Rodrigo Alves" }).first()],
    [5, (p) => conversa(p).getByText("Respondendo Rodrigo Alves").locator("../..")],
  ] },
  { chave: "conversa-reagir", papel: "colaborador", url: `/conversas?de=${RODRIGO}`, viewport: ALTA, pad: 6,
    antes: async (p) => {
      const pergunta = conversa(p).locator("div.group\\/balao").filter({ hasText: "Boa tarde! Dá pra trocar" }).first();
      await pergunta.hover();
      await pergunta.locator('button[title="Reagir"]').click();
      await p.waitForTimeout(300);
    },
    clip: (p) => [conversa(p).locator("div.group\\/balao").filter({ hasText: "Boa tarde! Dá pra trocar" }).first().locator("div.bg-popover"),
                  conversa(p).locator("div.group\\/balao").filter({ hasText: "comprovante-pix.pdf" }).last()], marcas: [
    [1, (p) => conversa(p).locator("div.bg-popover").filter({ hasText: "👍" }).first()],
  ] },
  { chave: "conversa-reacao-cliente", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: ALTA, pad: 6,
    clip: (p) => [conversa(p).locator("div.group\\/balao").filter({ hasText: "Imagina, Luana" }).last(),
                  conversa(p).getByText(/reagiu a/).first().locator("..")], marcas: [
    [1, (p) => conversa(p).locator('span[title$="reagiu"]').first()],
    [2, (p) => conversa(p).getByText(/reagiu a/).first().locator("..")],
  ] },
  // ── Recado interno ──
  { chave: "conversa-recado", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: TELA, pad: 6,
    antes: async (p) => {
      await btn("Recado interno")(p).click();
      await sel('textarea[placeholder="Recado para o time…"]')(p).fill("Cliente vai viajar no sábado — priorizar a resposta.");
      await p.locator('input[type=file][multiple]').setInputFiles("public/docs/conversa-painel.jpg");
      await p.waitForTimeout(600);
    },
    clip: (p) => [btn("Responder")(p), conversa(p).locator("div.border-dashed.border-amber-500\\/40").last()], marcas: [
    [1, btn("Recado interno")],
    [2, sel('textarea[placeholder="Recado para o time…"]')],
    [3, (p) => conversa(p).getByText("não vai para o WhatsApp")],
    [4, btn(/^Anotar$/)],
    [5, sel('button[title="Anexar imagem ou PDF"]')],
    [6, sel("[data-destacar-recado]")],
  ] },
  // ── Em atendimento por X + recado em destaque (20261334) ──
  { chave: "conversa-em-atendimento", papel: "colaborador", url: `/conversas?de=${RODRIGO}&demo=atendendo`, viewport: TELA, pad: 4,
    marcas: [
    [1, sel("[data-linha-atendendo]")],
    [2, sel("[data-linha-destaque]")],
    [3, sel("[data-destaque-da-conversa]")],
    [4, sel("[data-em-atendimento]")],
  ] },
  { chave: "conversa-enviar-aviso", papel: "colaborador", url: `/conversas?de=${RODRIGO}&demo=atendendo`, viewport: TELA, pad: 10,
    antes: async (p) => {
      await sel('textarea[placeholder="Responder…"]')(p).fill("Rodrigo, a troca foi aprovada!");
      await btn(/^Enviar$/)(p).click();
      await p.locator('[role="alertdialog"]').waitFor();
      await p.waitForTimeout(300);
    },
    clip: (p) => p.locator('[role="alertdialog"]'), marcas: [
    [1, (p) => p.locator('[role="alertdialog"]').getByText(/respondeu às/)],
    [2, btn("Enviar mesmo assim")],
  ] },
  // ── Barra de respostas rápidas (/) ──
  { chave: "conversa-barra", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: TELA, pad: 6,
    antes: async (p) => { await sel('textarea[placeholder="Responder…"]')(p).fill("/p"); },
    clip: (p) => conversa(p).locator("div.rounded-lg.border.bg-muted\\/40.p-2").last(), marcas: [
    [1, sel('textarea[placeholder="Responder…"]')],
    [2, (p) => conversa(p).locator("button[data-i='0']")],
  ] },
  { chave: "respostas-rapidas", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: { width: 1920, height: 1100 }, pad: 6,
    antes: async (p) => {
      await btn("Respostas rápidas")(p).click(); await btn(/^Nova$/)(p).click();
      await sel('input[placeholder="frete"]')(p).fill("endereco");
      await sel('textarea[placeholder^="Me manda o CEP"]')(p).fill("Consigo mudar o endereço enquanto o pedido não sai. Me manda o novo CEP e o número, por favor.");
    },
    clip: (p) => conversa(p).locator("div.absolute.bottom-10"), marcas: [
    [1, btn(/^Cancelar$/)],
    [2, sel('input[placeholder="frete"]')],
    [3, (p) => conversa(p).locator('textarea[placeholder^="Me manda o CEP"]')],
    [4, btn(/^Salvar$/)],
    [5, (p) => conversa(p).locator("div.absolute.bottom-10 div.group").first()],
  ] },
  // ── Sinais da conversa: agradecimento + janela fechando ──
  { chave: "conversa-sinais", papel: "colaborador", url: `/conversas?de=${PATRICIA}`, viewport: TELA, pad: 4,
    clip: (p) => conversa(p), marcas: [
    [1, (p) => conversa(p).getByText(/de janela/).locator("xpath=ancestor::div[contains(@class,'w-[9.5rem]')][1]")],
    [2, naConversa("parece só um agradecimento")],
    [3, (p) => conversa(p).getByRole("button", { name: /Marcar como (não )?lida/ })],
  ] },
  // ── Reaberta + vínculo provável ──
  { chave: "conversa-reaberta", papel: "colaborador", url: `/conversas?de=${BEATRIZ}`, viewport: TELA, pad: 4,
    clip: (p) => conversa(p), marcas: [
    [1, (p) => conversa(p).getByText(/Reaberta — o cliente escreveu/)],
    [2, (p) => conversa(p).getByRole("button", { name: /vínculo provável/ })],
  ] },
  // ── Janela fechada ──
  { chave: "conversa-fechada", papel: "colaborador", url: `/conversas?de=${GUSTAVO}`,
    // Abaixo do `xl` (sem o painel da direita): é onde o Reabrir fica no topo.
    viewport: { width: 1200, height: 1000 }, pad: 4,
    clip: (p) => conversa(p), marcas: [
    [1, (p) => conversa(p).getByText("janela fechada", { exact: true })],
    [2, (p) => conversa(p).getByRole("button", { name: /Reabrir/ })],
    [3, (p) => conversa(p).getByText(/Janela de 24 h fechada/).locator("xpath=ancestor::div[contains(@class,'rounded-lg')][1]")],
  ] },
  // ── Não contatar (confirmação) ──
  { chave: "nao-contatar", papel: "colaborador", url: `/conversas?de=5582998761212`, viewport: TELA, pad: 6,
    antes: async (p) => { await painel(p).getByRole("button", { name: /Parar de enviar ofertas/ }).click(); },
    clip: (p) => painel(p).locator("div.space-y-2\\.5").first(), marcas: [
    [1, (p) => painel(p).getByText(/deixa de receber oferta/)],
    [2, (p) => painel(p).getByRole("button", { name: /^Parar ofertas$/ })],
  ] },
  // ── A oferta (recompra/carrinho) na caixa do CarboZé, com quem já não recebe ofertas ──
  { chave: "conversas-ofertas", papel: "colaborador", url: `/conversas?de=${DEBORA}`, viewport: TELA,
    antes: async (p) => { await btn(/^Todas/)(p).click(); },
    marcas: [
    [1, (p) => p.getByRole("link", { name: /CarboZé SAC/ })],
    [2, linha("Débora Freire")],
    [3, (p) => conversa(p).getByText(/automático · Hora de repor/).first()],
    [4, noPainel("Não recebe ofertas desde")],
    [5, (p) => painel(p).getByRole("button", { name: /Voltar a enviar/ })],
  ] },
  // ── O aviso das conversas paradas: o relógio anda 3 dias DEPOIS de os dados
  //    (relativos a "agora") carregarem, e a caixa é aberta pelo menu. ──
  { chave: "conversas-paradas", papel: "colaborador", url: "/painel", viewport: TELA, pad: 10, relogio: true,
    antes: async (p) => {
      await p.clock.setSystemTime(new Date(Date.now() + 3 * 86400000));
      await p.getByRole("link", { name: "CarboZé" }).first().click();
      await p.waitForTimeout(2500);
    },
    clip: (p) => p.locator('[role="dialog"]'), marcas: [
    [1, (p) => p.locator('[role="dialog"]').getByRole("button", { name: /sem resposta há mais de 24 h/ })],
    [2, (p) => p.locator('[role="dialog"]').getByRole("button", { name: /abertas há mais de 2 dias/ })],
    [3, (p) => p.locator('[role="dialog"]').getByText("Esperando há mais tempo")],
    [4, (p) => p.locator('[role="dialog"]').getByText("Para manter a caixa limpa").locator("xpath=..")],
    [5, (p) => p.locator('[role="dialog"]').getByRole("button", { name: "Agora não" })],
    [6, (p) => p.locator('[role="dialog"]').getByRole("button", { name: /^Ver as / })],
  ] },
  // ── Quem recebe o aviso ──
  { chave: "quem-recebe", papel: "colaborador", url: `/conversas?de=${LUANA}`, viewport: TELA, pad: 6,
    antes: async (p) => { await btn(/recebem aviso/)(p).click(); },
    clip: (p) => p.locator("main").getByText("Quem recebe o aviso").locator("xpath=ancestor::div[contains(@class,'rounded')][last()]"), marcas: [
    [1, (p) => p.locator('input[placeholder="Buscar pessoa…"]')],
    [2, (p) => p.locator("main").getByRole("button", { name: /Marina Alves/ }).first()],
    [3, (p) => p.locator("main").getByRole("button", { name: /Ana Souza/ }).first()],
    [4, btn(/^Fechar$/)],
  ] },
];
