// Prints da área "posvenda" (ver shots.mjs): as telas /pos-venda, o pedido
// aberto com o caso, /pos-venda/acompanhamento e /pos-venda/fluxos.
// Fixtures: fx_pendencias.ts (pedidos, casos, reclamações, reembolsos).
const main = (p) => p.locator("main");
const dlg = (p) => p.locator('[role="dialog"]').last();
const aba = (t) => (p) => main(p).getByRole("tab", { name: t });
const passo = (p) => dlg(p).getByText("Passo atual").locator("xpath=ancestor::div[contains(@class,\"rounded-xl\")][1]");
const TELA = { width: 1440, height: 1000 };
const FOTO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240"><rect width="320" height="240" fill="#d9d2c5"/><path d="M70 90 L170 70 L262 96 L250 190 L160 214 L78 186 Z" fill="#c69c6d"/><path d="M70 90 L160 116 L262 96 M160 116 L160 214" stroke="#8a6a44" stroke-width="3" fill="none"/></svg>`;
// Mais casos abertos (de outras pessoas, sem dono), para a aba Casos abertos.
const maisCasos = async (p) => {
  await p.evaluate(() => localStorage.setItem("mock-mais-casos", "1"));
  await p.reload(); await p.waitForTimeout(2200);
};

export const SHOTS = [
  { chave: "posvenda", papel: "colaborador", url: "/pos-venda?aba=tratar", viewport: TELA, pad: 8,
    clip: (p) => [p.getByRole("heading", { name: "Pós-venda" }), main(p).getByRole("button", { name: "Mais" }), main(p).locator('[role="button"]').filter({ hasText: "Beatriz Nogueira" })], marcas: [
    [1, (p) => main(p).getByRole("tablist").first()],
    [2, aba(/Cliente espera resposta/)],
    [3, aba(/Precisamos agir/)],
    [4, aba(/^Aguardando/)],
    [5, (p) => main(p).getByText(/No prazo do CD/)],
    [6, (p) => main(p).getByText("Risco", { exact: true }).locator("xpath=ancestor::button[1]")],
    [7, (p) => main(p).locator("button,[role=combobox]").filter({ hasText: /Ordenar/ })],
    [8, (p) => main(p).getByText(/^Antigas/)],
    [9, (p) => main(p).locator('[role="button"]').filter({ hasText: "Patrícia Gomes" })],
    [10, (p) => main(p).getByText(/atrasada/).first()],
    [11, (p) => main(p).getByRole("button", { name: /Acompanhamento/ }).or(main(p).getByRole("link", { name: /Acompanhamento/ }))],
    [12, (p) => main(p).getByRole("button", { name: "Mais" })],
  ] },
  { chave: "posvenda-todos", papel: "colaborador", url: "/pos-venda", viewport: TELA, pad: 8,
    clip: (p) => [p.getByRole("heading", { name: "Pós-venda" }), main(p).getByRole("button", { name: "Mais" }), main(p).locator('[role="button"]').filter({ hasText: "Cliente 2" }).first()], marcas: [
    [1, (p) => main(p).getByPlaceholder(/Cliente, telefone/)],
    [2, (p) => main(p).getByRole("button", { name: /Período anterior/ })],
    [3, (p) => main(p).getByRole("button", { name: /Filtros/ })],
    [4, (p) => main(p).locator('[role="button"]').filter({ hasText: "Cliente 3" }).first()],
    [5, (p) => main(p).getByText("Entregue", { exact: true }).first()],
  ] },
  { chave: "posvenda-casos", papel: "gestor", url: "/pos-venda?aba=casos", viewport: TELA, pad: 8, antes: maisCasos,
    clip: (p) => [p.getByRole("heading", { name: "Pós-venda" }), main(p).getByRole("button", { name: "Mais" }), main(p).locator('[role="button"]').filter({ hasText: "Sérgio Paiva" })], marcas: [
    [1, aba(/^Comigo/)],
    [2, aba(/Sem responsável/)],
    [3, aba(/Aguardando Financeiro/)],
    [4, (p) => main(p).locator("button,[role=combobox]").filter({ hasText: /Tipo:/ })],
    [5, (p) => main(p).locator('[role="button"]').filter({ hasText: "Renata Cavalcanti" })],
    [6, (p) => main(p).getByText("Aguardando cliente", { exact: true }).last()],
    [7, (p) => main(p).getByText("Cliente respondeu")],
    [8, (p) => main(p).getByRole("button", { name: "Pegar" })],
    [9, (p) => main(p).getByText(/^prazo:/).first()],
  ] },
  { chave: "posvenda-pedido", papel: "gestor", url: "/pos-venda?pedido=900002&demo=anexos", viewport: { width: 1440, height: 1100 }, pad: 0,
    antes: async (p) => {
      await p.route(/whatsapp-midia-baixar\?media_id=foto/, (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: FOTO }));
      await p.reload(); await p.locator("[data-anexos-do-caso] img").first().waitFor({ timeout: 15000 });
    },
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByText("Nunca postado")],
    [2, (p) => dlg(p).getByText("Entregue e não recebido").first()],
    [3, (p) => dlg(p).getByRole("button", { name: "Voltar passo" })],
    [4, (p) => dlg(p).getByRole("button", { name: "Mais ações" })],
    [5, (p) => dlg(p).getByText("Responsável", { exact: true })],
    [6, (p) => dlg(p).getByText("Estado", { exact: true })],
    [7, (p) => dlg(p).locator("[data-anexos-do-caso]")],
    [8, (p) => dlg(p).getByText("Conferir o comprovante de entrega")],
    [9, (p) => dlg(p).getByText("Passo atual")],
    [10, (p) => dlg(p).getByRole("button", { name: "Sim, encontrou" })],
    [11, (p) => dlg(p).getByRole("link", { name: "Conversa" }).or(dlg(p).getByRole("button", { name: "Conversa" }))],
    [12, (p) => dlg(p).getByText("Reclamação no WhatsApp")],
    [13, (p) => dlg(p).getByRole("link", { name: "Esteira" }).or(dlg(p).getByRole("button", { name: "Esteira" }))],
    [14, (p) => dlg(p).getByText("Anotações anteriores")],
  ] },
  { chave: "posvenda-abrir-caso", papel: "colaborador", url: "/pos-venda?pedido=900006", viewport: { width: 1440, height: 1100 }, pad: 0,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByText("Produto faltante").first().locator("xpath=ancestor::button[1]")],
    [2, (p) => dlg(p).getByText("Cliente reclamou disso")],
    [3, (p) => dlg(p).getByText("Compensação / reembolso avulso").locator("xpath=ancestor::button[1]")],
    [4, (p) => dlg(p).getByRole("link", { name: "Fluxos" }).or(dlg(p).getByRole("button", { name: "Fluxos" }))],
    [5, (p) => dlg(p).getByText("Reclamação no WhatsApp")],
  ] },
  { chave: "posvenda-caso-menu", papel: "gestor", url: "/pos-venda?pedido=900002", viewport: { width: 1440, height: 1100 }, pad: 10,
    antes: async (p) => { await dlg(p).getByRole("button", { name: "Mais ações" }).click(); await p.locator('[role="menu"]').waitFor(); await p.mouse.move(5, 5); },
    clip: (p) => [p.locator('[role="dialog"]').getByText("Entregue e não recebido").first(), p.locator('[role="menu"]')], marcas: [
    [1, (p) => p.locator('[role="menu"] [role="menuitem"]').nth(0)],
    [2, (p) => p.locator('[role="menu"] [role="menuitem"]').nth(1)],
    [3, (p) => p.locator('[role="menu"] [role="menuitem"]').nth(2)],
  ] },
  { chave: "posvenda-chamar", papel: "colaborador", url: "/pos-venda?pedido=900008&demo=chamar", viewport: { width: 1440, height: 1100 }, pad: 12,
    clip: (p) => [dlg(p).getByText("Cliente", { exact: true }), dlg(p).locator("[data-chamar-no-whatsapp]"), dlg(p).getByText("Natal / RN")], marcas: [
    [1, (p) => dlg(p).locator("[data-chamar-no-whatsapp]")],
  ] },
  { chave: "posvenda-reembolso", papel: "colaborador", url: "/conversas?de=558488123456", viewport: { width: 1440, height: 1500 }, pad: 10,
    antes: async (p) => {
      await p.getByRole("button", { name: /Cliente escolheu/ }).nth(1).click();
      const d = p.getByRole("dialog");
      await d.getByRole("radio", { name: "Reembolso" }).click();
      await d.getByRole("button", { name: "Registrar" }).click();
      await p.waitForTimeout(800);
      await p.locator('a[href*="/pos-venda?pedido=900002"]').first().click();
      await p.locator("[data-prazo-payt]").waitFor({ timeout: 15000 });
      await p.mouse.move(5, 5);
      await p.waitForTimeout(5500); // o aviso "Caso no passo do reembolso" some
      await passo(p).evaluate((el) => el.scrollIntoView({ block: "start" }));
      await p.waitForTimeout(300);
    },
    clip: (p) => passo(p), marcas: [
    [1, (p) => passo(p).getByText("Pedir o reembolso integral ao Financeiro")],
    [2, (p) => dlg(p).locator("[data-prazo-payt]")],
    [3, (p) => passo(p).getByText(/Valor a devolver/)],
    [4, (p) => passo(p).getByText(/Como devolver/)],
    [5, (p) => passo(p).getByText(/Chave Pix ou dados/)],
    [6, (p) => passo(p).getByRole("button").last()],
  ] },
  { chave: "posvenda-painel", papel: "gestor", url: "/pos-venda/acompanhamento", viewport: { width: 1440, height: 1250 }, pad: 8,
    clip: (p) => [p.getByRole("heading", { name: "Painel do pós-venda" }), main(p).getByText("Desfechos no período"), main(p).getByText("Atraso / extravio").first(), main(p).getByText("Recusado com justificativa").last()], marcas: [
    [1, (p) => main(p).getByRole("button", { name: "Mês", exact: true }).or(main(p).getByRole("tab", { name: "Mês", exact: true }))],
    [2, (p) => main(p).getByText("Casos abertos agora")],
    [3, (p) => main(p).getByText("Tempo até resolver")],
    [4, (p) => main(p).getByText(/Resolvidos no prazo/)],
    [5, (p) => main(p).getByText("Reembolsado", { exact: true }).first()],
    [6, (p) => main(p).getByText("Reclamações sem caso")],
    [7, (p) => main(p).getByText("Casos por tipo e como foram resolvidos")],
    [8, (p) => main(p).getByText("Desfechos no período")],
  ] },
];
