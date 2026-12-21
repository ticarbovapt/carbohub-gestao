// Prints da área "atendimento" (ver shots.mjs): Admin → Atendimento → Equipe.
// O número de cada marcador é o `n` do item em src/docs/secoes/atendimento.ts.
// Os diálogos abrem pela URL (?painel=…), como abre um link compartilhado.
const dlg = (p) => p.locator('[role="dialog"]').last();
const MEDIO = { width: 1440, height: 1100 };
const U = "/atendimento/equipe";
const linha = (t) => (p) => p.locator("tbody tr").filter({ hasText: t }).first();

export const SHOTS = [
  { chave: "atend-equipe", papel: "gestor", url: U, viewport: MEDIO, espera: 900,
    clip: (p) => [p.locator("main h1").first(), p.locator("main table").first()], marcas: [
    [1, (p) => p.getByRole("button", { name: "Adicionar à equipe" })],
    [2, (p) => p.locator("main button[aria-pressed]").first()],
    [11, (p) => p.getByRole("switch").first()],
    [12, (p) => p.locator("main button[role=combobox]").first()],
    [13, (p) => p.getByRole("button", { name: "Metas da equipe" })],
    [3, (p) => p.locator('main [role="tablist"]')],
    [4, (p) => p.getByPlaceholder("Buscar pessoa")],
    [5, (p) => linha("Marina Alves")(p).locator("td").nth(0)],
    [6, (p) => linha("Rafael Costa")(p).locator("td").nth(1)],
    [7, (p) => linha("Ana Souza")(p).locator("td").nth(2)],
    [8, (p) => linha("Bruno Lima")(p).locator("td").nth(3)],
    [9, (p) => linha("Bruno Lima")(p).getByRole("button", { name: /Retomar/ })],
    [14, (p) => linha("Caio Ribeiro")(p).locator("td").nth(2)],
    [10, (p) => linha("Rafael Costa")(p).getByRole("button", { name: "Mais ações" })],
  ] },
  { chave: "atend-equipe-menu", papel: "gestor", url: U, viewport: MEDIO, espera: 600,
    antes: async (p) => { await linha("Rafael Costa")(p).getByRole("button", { name: "Mais ações" }).click(); await p.waitForTimeout(500); },
    clip: (p) => [linha("Rafael Costa")(p), p.locator('[role="menu"]')], marcas: [
    [1, (p) => p.getByRole("menuitem", { name: "Editar" })],
    [2, (p) => p.getByRole("menuitem", { name: "Ausências" })],
    [3, (p) => p.getByRole("menuitem", { name: "Histórico" })],
    [4, (p) => p.getByRole("menuitem", { name: "Redistribuir abertos" })],
    [5, (p) => p.getByRole("menuitem", { name: "Tirar da equipe" })],
    [6, (p) => p.getByRole("menuitem", { name: "Metas" })],
    [7, (p) => p.getByRole("menuitem", { name: "Escala" })],
  ] },
  { chave: "atend-equipe-escala", papel: "gestor", url: U + "?pessoa=u-colab&painel=escala", viewport: MEDIO, espera: 900,
    antes: async (p) => { await dlg(p).getByText(/Vigências/).click(); await p.waitForTimeout(300); },
    clip: (p) => [dlg(p)], marcas: [
    [1, (p) => dlg(p).getByText("no horário agora").locator("..")],
    [2, (p) => dlg(p).getByRole("group", { name: "Dias da escala" })],
    [3, (p) => dlg(p).getByRole("switch", { name: "O dia todo" })],
    [4, (p) => dlg(p).locator("#escala-inicio").locator("..").locator("..")],
    [5, (p) => dlg(p).getByText("A partir de", { exact: true }).locator("..")],
    [6, (p) => dlg(p).getByText(/Vigências/)],
  ] },
  { chave: "atend-equipe-novo", papel: "gestor", url: U + "?painel=novo", viewport: MEDIO, espera: 900,
    clip: (p) => [dlg(p)], marcas: [
    [1, (p) => dlg(p).getByPlaceholder(/Nome de quem tem/)],
    [2, (p) => dlg(p).getByText("já foi da equipe")],
    [3, (p) => dlg(p).locator("button[role=combobox]").first()],
    [4, (p) => dlg(p).getByText("Casos de pós-venda").locator("..")],
    [5, (p) => dlg(p).locator("#limite")],
  ] },
  { chave: "atend-equipe-ausencias", papel: "gestor", url: U + "?pessoa=u-colab&painel=ausencias", viewport: MEDIO, espera: 900,
    clip: (p) => [dlg(p)], marcas: [
    [1, (p) => dlg(p).getByRole("button", { name: "Cancelar" }).first()],
    [2, (p) => dlg(p).getByText("Anteriores")],
    [3, (p) => dlg(p).locator("button[role=combobox]").first()],
    [4, (p) => dlg(p).getByText("De", { exact: true }).locator("..")],
    [5, (p) => dlg(p).getByRole("button", { name: "Registrar ausência" })],
  ] },
  { chave: "atend-equipe-historico", papel: "gestor", url: U + "?pessoa=u-colab&painel=historico", viewport: MEDIO, espera: 900,
    clip: (p) => [dlg(p)], marcas: [] },
];

// ── Monitoria (Etapa 3) ─────────────────────────────────────────────────────
const M = "/atendimento/monitoria";
const ld = (t) => (p) => p.locator("main table").nth(1).locator("tbody tr").filter({ hasText: t }).first();
SHOTS.push(
  { chave: "atend-monitoria", papel: "gestor", url: `${M}?status=todas`, viewport: MEDIO, espera: 900,
    clip: (p) => [p.locator("main h1").first(), p.locator("main table").nth(1)], marcas: [
    [1, (p) => p.getByRole("button", { name: "Sortear" })],
    [2, (p) => p.getByRole("button", { name: "Checklist" })],
    [3, (p) => p.getByRole("button", { name: "Semana anterior" })],
    [4, (p) => p.locator("main table").first().locator("tbody tr").first()],
    [5, (p) => p.locator("main table").first().locator("thead th").nth(4)],
    [6, (p) => p.locator('main [role="tablist"]')],
    [7, (p) => ld("Carla Mendes")(p).locator("td").nth(3)],
    [8, (p) => ld("Igor Nunes")(p).locator("td").nth(3)],
    [9, (p) => ld("Fernanda Luz")(p).locator("td").nth(4)],
    [10, (p) => p.getByRole("button", { name: /Contestações/ })],
    [11, (p) => ld("Gustavo Rocha")(p).locator("td").nth(4)],
  ] },
  { chave: "atend-monitoria-avaliar", papel: "gestor", url: `${M}?item=mo1`, viewport: { width: 1440, height: 1500 }, espera: 900,
    antes: async (p) => {
      const d = dlg(p);
      const grupos = d.locator('[role="radiogroup"]');
      const n = await grupos.count();
      for (let i = 0; i < n; i++) await grupos.nth(i).getByRole("radio", { name: i === 1 ? "Não" : i === 3 ? "Não se aplica" : "Sim", exact: true }).click();
      await d.getByPlaceholder("O que faltou").fill("Não perguntou o número do pedido antes de procurar.");
      await d.getByLabel("Comentário para o atendente").fill("Boa condução. Antes de procurar, peça o número do pedido.");
      await p.waitForTimeout(300);
    },
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByRole("link", { name: /Abrir no Atendimento/ })],
    [2, (p) => dlg(p).locator(".bg-muted\\/30").first()],
    [3, (p) => dlg(p).locator('[role="radiogroup"]').first()],
    [4, (p) => dlg(p).getByText("crítico", { exact: true }).first()],
    [5, (p) => dlg(p).getByPlaceholder("O que faltou")],
    [6, (p) => dlg(p).getByLabel("Comentário para o atendente")],
    [7, (p) => dlg(p).getByText(/^Nota/).first()],
    [8, (p) => dlg(p).getByRole("button", { name: "Descartar" })],
    [9, (p) => dlg(p).getByRole("button", { name: /Salvar avaliação/ })],
  ] },
  { chave: "atend-monitoria-contestacoes", papel: "gestor", url: `${M}?painel=contestacoes`, viewport: { width: 1440, height: 1000 }, espera: 900,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).locator('[role="tablist"]')],
    [2, (p) => dlg(p).locator("ul li").first()],
    [3, (p) => dlg(p).locator("ul li").first().getByText("Aberta")],
  ] },
  { chave: "atend-monitoria-contestada", papel: "gestor", url: `${M}?item=mo5`, viewport: { width: 1440, height: 1500 }, espera: 900,
    antes: async (p) => {
      await dlg(p).getByLabel("Resposta").fill("Ela mandou o número de um pedido antigo. Confirmar o número antes de procurar continua valendo.");
      await p.waitForTimeout(200);
    },
    clip: (p) => dlg(p).locator(".lg\\:overflow-auto").last(), marcas: [
    [1, (p) => dlg(p).getByText(/contestou$/).first()],
    [2, (p) => dlg(p).getByLabel("Resposta")],
    [3, (p) => dlg(p).getByRole("button", { name: "Manter a nota" })],
    [4, (p) => dlg(p).locator('[role="radiogroup"]').nth(1)],
    [5, (p) => dlg(p).getByRole("button", { name: "Revisar a nota" })],
  ] },
  { chave: "atend-monitoria-checklist", papel: "gestor", url: `${M}?painel=checklist`, viewport: { width: 1440, height: 1100 }, espera: 700,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByLabel("Por atendente, por semana")],
    [2, (p) => dlg(p).getByRole("switch").first()],
    [3, (p) => dlg(p).getByRole("button", { name: "Novo critério" })],
    [4, (p) => dlg(p).getByRole("button", { name: "Descer" }).first()],
    [5, (p) => dlg(p).getByText("crítico", { exact: true }).first()],
    [6, (p) => dlg(p).getByRole("button", { name: "Editar" }).first()],
    [7, (p) => dlg(p).getByText("Desativados")],
  ] },
);

// ── Painel da célula (Etapa 4) ──────────────────────────────────────────────
const P = "/atendimento/painel";
const secaoP = (t) => (p) => p.locator("section").filter({ has: p.locator("h2", { hasText: t }) }).first();
SHOTS.push(
  { chave: "atend-painel", papel: "gestor", url: P, viewport: { width: 1440, height: 1300 }, espera: 900,
    clip: (p) => [p.locator("main h1").first(), secaoP("Por atendente")(p)], marcas: [
    [1, (p) => p.getByRole("combobox", { name: "Período" })],
    [2, (p) => p.getByRole("button", { name: "Semana anterior" })],
    [3, (p) => p.locator("main .grid > div").filter({ hasText: "Respondidas" }).first()],
    [4, (p) => p.locator("main .grid > div").filter({ hasText: "Dentro da meta" }).first()],
    [5, (p) => p.locator("main .grid > div").filter({ hasText: "Resolvidas no 1º contato" }).first()],
    [6, (p) => p.locator("main .grid > div").filter({ hasText: "Nota da monitoria" }).first()],
    [7, (p) => secaoP("Por atendente")(p).locator("tbody tr").filter({ hasText: "Ana Souza" }).first()],
    [8, (p) => secaoP("Por atendente")(p).locator("tbody tr").last()],
    [9, (p) => secaoP("Por atendente")(p).locator("tbody tr").filter({ hasText: "Rafael Costa" }).first().locator("td").nth(1)],
    [10, (p) => secaoP("Por atendente")(p).locator("tbody tr").filter({ hasText: "Rafael Costa" }).first().locator("td").nth(2)],
    [11, (p) => p.getByRole("button", { name: "Metas", exact: true })],
    [12, (p) => p.getByRole("button", { name: "Exportar" })],
  ] },
  { chave: "atend-painel-exportar", papel: "gestor", url: P, viewport: { width: 1440, height: 700 }, espera: 900,
    antes: async (p) => { await p.getByRole("button", { name: "Exportar" }).click(); await p.waitForTimeout(300); },
    clip: (p) => [p.locator("main button", { hasText: "Exportar" }), p.locator('[role="menu"]')], marcas: [
    [1, (p) => p.getByRole("menuitem", { name: /^Semana de/ })],
    [2, (p) => p.getByRole("menuitem", { name: /^Todas as/ })],
  ] },
  { chave: "atend-painel-semanas", papel: "gestor", url: `${P}?indicador=tempo`, viewport: { width: 1440, height: 1500 }, espera: 900,
    clip: (p) => secaoP("Semana a semana")(p), marcas: [
    [1, (p) => p.getByRole("combobox", { name: "Indicador" })],
    [2, (p) => secaoP("Semana a semana")(p).locator("thead th").nth(7)],
    [3, (p) => secaoP("Semana a semana")(p).locator("tbody tr").last()],
  ] },
);

// CSAT (Etapa 7b): a pesquisa de satisfação.
SHOTS.push(
  { chave: "atend-csat", papel: "gestor", url: "/atendimento/csat", viewport: { width: 1440, height: 1500 }, espera: 900,
    clip: (p) => [p.locator("main h1").first(), p.locator("main").getByText("Últimas avaliações").first()], marcas: [
    [1, (p) => p.locator("main label").filter({ hasText: /Pesquisa/ }).first()],
    [2, (p) => p.getByRole("combobox", { name: "Atendente" })],
    [3, (p) => p.locator("main").getByText("CSAT", { exact: true }).nth(1)],
    [4, (p) => p.getByRole("heading", { name: "Por atendente" })],
    [5, (p) => p.getByRole("heading", { name: /Últimas avaliações/ })],
    [6, (p) => p.locator("main").getByRole("button", { name: /Notas baixas/ })],
  ] },
  { chave: "atend-csat-notas", papel: "gestor", url: "/atendimento/csat?ver=notas", viewport: { width: 1280, height: 900 }, espera: 900,
    clip: (p) => [p.locator("main h1").first(), p.locator("main section").first()], marcas: [
    [1, (p) => p.locator("main").getByRole("button", { name: /Abertas/ })],
    [2, (p) => p.locator("main section li").first().locator("button span").first()],
    [3, (p) => p.locator("main section li").first().getByText("Ana Souza")],
    [4, (p) => p.locator("main section li").first().getByText("A tratar")],
  ] },
  { chave: "atend-csat-nota", papel: "gestor", url: "/atendimento/csat?ver=notas&nota=nb-2", viewport: { width: 1280, height: 900 }, espera: 900,
    antes: async (p) => { await p.getByRole("button", { name: "Encerrar" }).click(); await p.waitForTimeout(300); await p.getByRole("radio", { name: "Cliente recuperado" }).click(); },
    clip: (p) => p.locator('[role="dialog"]').last(), pad: 0, marcas: [
    [1, (p) => p.locator('[role="dialog"]').getByRole("link", { name: /Abrir a conversa/ })],
    [2, (p) => p.locator('[role="dialog"] ol')],
    [3, (p) => p.locator('[role="dialog"] [role="radiogroup"]')],
    [4, (p) => p.locator('[role="dialog"] textarea')],
    [5, (p) => p.locator('[role="dialog"]').getByRole("button", { name: "Encerrar" })],
  ] },
);

// Motivo e desfecho ao resolver (Etapa 9.3).
SHOTS.push(
  { chave: "atend-motivos", papel: "gestor", url: "/atendimento/motivos", viewport: { width: 1440, height: 1200 }, espera: 900,
    clip: (p) => [p.locator("main h1").first(), p.locator("main section").last()], marcas: [
    [1, (p) => p.locator("main label").filter({ hasText: /Pedindo ao resolver|Desligado/ }).first()],
    [2, (p) => p.locator("main label").filter({ hasText: /Obrigatório/ }).first()],
    [3, (p) => p.getByRole("button", { name: /Editar lista/ })],
    [4, (p) => p.locator("main").getByText("Sem classificar", { exact: true }).locator("..")],
    [5, (p) => p.getByRole("heading", { name: "Do que o cliente tratou" })],
    [6, (p) => p.getByRole("heading", { name: "Como terminou" })],
    [7, (p) => p.getByRole("heading", { name: "Por atendente" })],
  ] },
  { chave: "atend-motivos-lista", papel: "gestor", url: "/atendimento/motivos?lista=1", viewport: { width: 1440, height: 1100 }, espera: 900,
    clip: (p) => p.locator('[role="dialog"]').last(), pad: 0, marcas: [
    [1, (p) => p.locator('[role="dialog"]').getByRole("button", { name: "Renomear" }).first()],
    [2, (p) => p.locator('[role="dialog"] button[role="switch"]').first()],
    [3, (p) => p.locator('[role="dialog"]').getByRole("button", { name: /Adicionar/ }).first()],
  ] },
);

// Feedback 1:1 (Etapa 9.5).
SHOTS.push(
  { chave: "atend-feedbacks", papel: "gestor", url: "/atendimento/feedbacks", viewport: { width: 1440, height: 800 }, espera: 800,
    clip: (p) => [p.locator("main h1").first(), p.locator("main ul").first()], marcas: [
    [1, (p) => p.locator("main ul li").first().locator("button > div").first()],
    [2, (p) => p.locator("main ul li").nth(1).getByText(/atrasado/)],
    [3, (p) => p.locator("main ul li").first().getByText(/combinados?/)],
    [4, (p) => p.locator("main ul li").first().getByText(/sem ciência/)],
  ] },
  { chave: "atend-feedbacks-pessoa", papel: "gestor", url: "/atendimento/feedbacks?pessoa=u-ana", viewport: { width: 1440, height: 1600 }, espera: 900,
    clip: (p) => [p.locator("main > div").first(), p.locator("main article").last()], marcas: [
    [1, (p) => p.getByRole("button", { name: /Registrar 1:1/ })],
    [2, (p) => p.getByRole("heading", { name: "Últimas 4 semanas" })],
    [3, (p) => p.getByRole("heading", { name: "Combinados em aberto" })],
    [4, (p) => p.locator("#fb-fb-2 header")],
    [5, (p) => p.locator("#fb-fb-2").getByText("Nota privada", { exact: true })],
    [6, (p) => p.locator("#fb-fb-2").getByRole("button", { name: "Mais ações" })],
    [7, (p) => p.locator("#fb-fb-1").getByText("Comentário do atendente")],
  ] },
  { chave: "atend-feedbacks-registrar", papel: "gestor", url: "/atendimento/feedbacks?pessoa=u-ana&registrar=1", viewport: { width: 1440, height: 1200 }, espera: 900,
    antes: async (p) => { await p.locator('[role="dialog"] h2').click(); },
    clip: (p) => p.locator('[role="dialog"]').last(), pad: 0, marcas: [
    [1, (p) => p.locator('[role="dialog"]').getByText("Data do 1:1").locator("..")],
    [2, (p) => p.locator('[role="dialog"]').getByText("Próximo 1:1").locator("..")],
    [3, (p) => p.locator("#fb-fortes")],
    [4, (p) => p.locator("#fb-melhorar")],
    [5, (p) => p.locator('[role="dialog"]').getByRole("button", { name: /^Combinado$/ })],
    [6, (p) => p.locator("#fb-privada")],
  ] },
);

// Polimentos (01/12/2026): escalados e horário e metas no Admin; pedir monitorias.
SHOTS.push(
  { chave: "atend-escalados", papel: "gestor", url: "/atendimento/escalados", viewport: { width: 1280, height: 900 }, espera: 800,
    clip: (p) => [p.locator("main h1").first(), p.locator("main section").first()], marcas: [
    [1, (p) => p.locator("main").getByRole("button", { name: /Aguardando/ })],
    [2, (p) => p.locator("main section li").first().getByText(/reembolso total/)],
    [3, (p) => p.locator("main section li").first().getByText(/escalou há/)],
    [4, (p) => p.locator("main section li").first().getByRole("link", { name: "Abrir" })],
    [5, (p) => p.locator("main section li").first().getByRole("button", { name: "Resolver" })],
    [6, (p) => p.locator("main section li").first().getByRole("button", { name: "Desfazer" })],
  ] },
  { chave: "atend-painel-config", papel: "gestor", url: "/atendimento/painel", viewport: { width: 1440, height: 1000 }, espera: 900,
    antes: async (p) => { await p.getByRole("button", { name: /Horário e metas/ }).click(); await p.waitForTimeout(400); await p.locator('[role="dialog"] h2').click(); },
    clip: (p) => p.locator('[role="dialog"]').last(), pad: 0, marcas: [
    [1, (p) => p.locator("#cfg-ini").locator("../..")],
    [2, (p) => p.locator('[role="dialog"] button[aria-pressed]').first().locator("..")],
    [3, (p) => p.locator("#cfg-meta-min").locator("../..")],
    [4, (p) => p.locator("#cfg-meta-sla").locator("../..")],
    [5, (p) => p.locator("#cfg-meta-taxa").locator("../..")],
  ] },
  { chave: "atend-painel-resumo", papel: "gestor", url: "/atendimento/painel?resumo=1", viewport: { width: 1440, height: 1000 }, espera: 900,
    antes: async (p) => { await p.locator('[role="dialog"] h2').click(); },
    clip: (p) => p.locator('[role="dialog"]').last(), pad: 0, marcas: [
    [1, (p) => p.locator('[role="dialog"] label').filter({ hasText: "Enviar toda segunda" })],
    [2, (p) => p.locator('[role="dialog"]').getByText("Recebem").locator("..")],
    [3, (p) => p.locator('[role="dialog"] .rounded-lg.border').first()],
    [4, (p) => p.locator('[role="dialog"] li').first()],
  ] },
  { chave: "atend-monitoria-pedir", papel: "gestor", url: "/atendimento/monitoria?painel=pedir", viewport: { width: 1440, height: 1000 }, espera: 900,
    antes: async (p) => {
      await p.getByRole("button", { name: /Adicionar linha/ }).click();
      await p.getByRole("button", { name: /Adicionar linha/ }).click();
      await p.locator('[role="dialog"] select').nth(1).selectOption("em_atendimento");
      await p.locator('[role="dialog"] select').nth(2).selectOption("csat:1");
    },
    clip: (p) => p.locator('[role="dialog"]').last(), pad: 0, marcas: [
    [1, (p) => p.locator('[role="dialog"] select').first()],
    [2, (p) => p.locator('[role="dialog"] input[type="number"]').first()],
    [3, (p) => p.getByRole("button", { name: /Adicionar linha/ })],
    [4, (p) => p.getByRole("button", { name: "Toda a equipe" })],
    [5, (p) => p.locator('[role="dialog"]').getByRole("button", { name: "Pedir" })],
  ] },
);

// Ao vivo e alertas (20261236).
const AV = "/atendimento/ao-vivo";
const lf = (t) => (p) => p.locator("main ul li").filter({ hasText: t }).first();
SHOTS.push(
  { chave: "atend-ao-vivo", papel: "gestor", url: AV, viewport: { width: 1440, height: 1000 }, espera: 900,
    clip: (p) => [p.locator("main h1").first(), p.locator("main ul").first()], marcas: [
    [1, (p) => p.getByRole("button", { name: /Alertas ligados/ })],
    [2, (p) => p.locator("main").getByText(/^Há mais de/).locator("..")],
    [3, (p) => p.locator("main").getByRole("button", { name: /Sem dono/ }).first()],
    [4, (p) => p.locator("main section").first().locator("button").first()],
    [5, (p) => lf("Carla Mendes")(p).getByText("Risco")],
    [6, (p) => lf("Carla Mendes")(p).getByRole("combobox")],
    [7, (p) => lf("Carla Mendes")(p).getByRole("link", { name: "Abrir" })],
  ] },
  { chave: "atend-ao-vivo-alertas", papel: "gestor", url: AV, viewport: { width: 1440, height: 1000 }, espera: 900,
    antes: async (p) => { await p.getByRole("button", { name: /Alertas ligados/ }).click(); await p.waitForTimeout(400); },
    clip: (p) => p.locator('[role="dialog"]').last(), pad: 0, marcas: [
    [1, (p) => p.locator('[role="dialog"]').getByText("Alertas ligados").locator("..")],
    [2, (p) => p.locator('[role="dialog"]').getByText("Cliente esperando há mais de").locator("..")],
    [3, (p) => p.locator('[role="dialog"]').getByText("Repetir o resumo a cada").locator("..")],
    [4, (p) => p.locator('[role="dialog"]').getByText(/Avisar mensagem de risco/).locator("..")],
    [5, (p) => p.locator('[role="dialog"]').getByText("Só no horário de atendimento").locator("..")],
    [6, (p) => p.locator('[role="dialog"]').getByText("Recebem").locator("..")],
  ] },
);

// Produção do dia (20261285).
const pr = (p) => p.locator("[data-producao]");
SHOTS.push(
  { chave: "atend-ao-vivo-producao", papel: "gestor", url: AV, viewport: { width: 1440, height: 1100 }, espera: 900,
    clip: (p) => pr(p), marcas: [
    [1, (p) => pr(p).getByRole("tablist")],
    [2, (p) => pr(p).locator("[data-producao-numero]").first()],
    [3, (p) => pr(p).locator("tbody tr").first().locator("td").nth(1)],
    [4, (p) => pr(p).locator("tbody tr").first().locator("td").nth(2)],
    [5, (p) => pr(p).locator("tbody tr").first().locator("td").nth(4)],
    [6, (p) => pr(p).locator("tbody tr").first().locator("td").nth(5)],
    [7, (p) => pr(p).locator("tbody tr").first().locator("td").nth(7)],
    [8, (p) => pr(p).locator("tbody tr").first().locator("td").last()],
    [9, (p) => pr(p).locator("tbody tr").filter({ hasText: "fora da equipe" }).first().locator("td").first()],
  ] },
);

// Jornada dia a dia (20261291).
const jo = (p) => p.locator("[data-jornada]");
const jd = (p) => jo(p).locator("tbody tr").nth(1);
SHOTS.push(
  { chave: "atend-ao-vivo-jornada", papel: "gestor", url: `${AV}?pessoa=u-colab`, viewport: { width: 1440, height: 2000 }, espera: 900,
    clip: (p) => jo(p), marcas: [
    [1, (p) => jo(p).getByRole("tablist")],
    [2, (p) => jd(p).locator("td").nth(1)],
    [3, (p) => jd(p).locator("td").nth(2)],
    [4, (p) => jd(p).locator("td").nth(3)],
    [5, (p) => jd(p).locator("td").nth(4)],
    [6, (p) => jd(p).locator("td").nth(5)],
    [7, (p) => jd(p).locator("td").nth(6)],
    [8, (p) => jd(p).locator("td").nth(7)],
    [9, (p) => jo(p).locator("[data-jornada-total] td").first()],
  ] },
  { chave: "atend-ao-vivo-jornada-resumo", papel: "gestor", url: AV, viewport: { width: 1440, height: 2000 }, espera: 900,
    clip: (p) => jo(p), marcas: [
    [1, (p) => jo(p).locator("tbody tr").first().locator("td").first()],
    [2, (p) => jo(p).locator("tbody tr").first().locator("td").last()],
  ] },
);

// Evolução do esperando e números dos escalados (20261288).
SHOTS.push(
  { chave: "atend-ao-vivo-serie", papel: "gestor", url: AV, viewport: { width: 1440, height: 2000 }, espera: 900,
    clip: (p) => p.locator("[data-serie-esperando]"), marcas: [
    [1, (p) => p.locator("[data-serie-esperando] [data-dica]").nth(3)],
    [2, (p) => p.locator("[data-serie-esperando] [data-dica]").last()],
  ] },
  { chave: "atend-escalados-numeros", papel: "gestor", url: "/atendimento/escalados", viewport: { width: 1440, height: 900 }, espera: 900,
    clip: (p) => p.locator("[data-escalados-numeros]"), marcas: [
    [1, (p) => p.locator("[data-escalados-numeros]").getByText("Escalados", { exact: true }).locator("..")],
    [2, (p) => p.locator("[data-escalados-numeros]").getByText("Tempo até resolver").locator("..")],
    [3, (p) => p.locator("[data-escalados-numeros]").getByText("Aguardando agora").locator("..")],
    [4, (p) => p.locator("[data-escalados-numeros]").getByText("Quem escalou:").locator("..")],
  ] },
);

// Meta por atendente (20261237).
SHOTS.push(
  { chave: "atend-metas", papel: "gestor", url: "/atendimento/equipe?painel=metas", viewport: { width: 1440, height: 1000 }, espera: 900,
    clip: (p) => dlg(p), pad: 0, marcas: [
    [1, (p) => dlg(p).locator("#meta-desde")],
    [2, (p) => dlg(p).locator("#meta-respondidas").locator("..")],
    [3, (p) => dlg(p).locator("#meta-tmr_util_max").locator("..")],
    [4, (p) => dlg(p).locator("#meta-monit_nota").locator("..")],
    [5, (p) => dlg(p).getByText(/^Vigências/)],
  ] },
  { chave: "atend-metas-pessoa", papel: "gestor", url: "/atendimento/equipe?pessoa=u-colab&painel=metas", viewport: { width: 1440, height: 1000 }, espera: 900,
    clip: (p) => dlg(p), pad: 0, marcas: [
    [1, (p) => dlg(p).locator("#meta-respondidas")],
    [2, (p) => dlg(p).locator("#meta-dentro_meta_pct")],
  ] },
);

// Dimensionamento da célula (Etapa 9.6).
SHOTS.push(
  { chave: "atend-dimensionamento", papel: "gestor", url: "/atendimento/dimensionamento", viewport: { width: 1440, height: 1500 }, espera: 900,
    clip: (p) => [p.locator("main h1").first(), p.locator("main section").last()], marcas: [
    [1, (p) => p.getByRole("button", { name: /Parâmetros/ })],
    [2, (p) => p.locator('main [aria-label="Dias de base"]')],
    [3, (p) => p.locator('main [role="tablist"]')],
    [4, (p) => p.locator("main").getByText("Chegadas por semana", { exact: true }).locator("..")],
    [5, (p) => p.locator("main").getByText("Pico", { exact: true }).locator("..")],
    [6, (p) => p.locator("main").getByText("Horas-pessoa por semana", { exact: true }).locator("..")],
    [7, (p) => p.locator("main").getByText("Horas sem gente suficiente", { exact: true }).locator("..")],
    [8, (p) => p.locator("main table")],
    [9, (p) => p.getByRole("heading", { name: "Escala da equipe" })],
  ] },
  { chave: "atend-dimensionamento-parametros", papel: "gestor", url: "/atendimento/dimensionamento?parametros=1", viewport: { width: 1440, height: 900 }, espera: 900,
    clip: (p) => p.locator('[role="dialog"]').last(), pad: 0, marcas: [
    [1, (p) => p.locator("#dim-rodada")],
    [2, (p) => p.locator("#dim-mkt")],
    [3, (p) => p.locator("#dim-ocup")],
    [4, (p) => p.locator("#dim-sem")],
  ] },
);
