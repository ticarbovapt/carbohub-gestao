// Prints da área "pdvs" (ver shots.mjs): Pontos de Venda, cópia da tela do Sales.
// O número de cada marcador é o MESMO `n` do item em src/docs/secoes/pdvs.ts.
const btn = (t) => (p) => p.getByRole("button", { name: t });
const sel = (s) => (p) => p.locator(s);
const dlg = (p) => p.locator('[role="dialog"]').last();
const linhaPdv = (nome) => (p) => p.locator("tbody tr").filter({ hasText: nome }).first();
const LARGO = { width: 1920, height: 1000 };

export const SHOTS = [
  // ── Pontos de Venda ──
  { chave: "pdvs", papel: "colaborador", url: "/pdvs", viewport: LARGO, marcas: [
    [1, btn("Novo PDV")],
    [2, (p) => p.getByRole("button", { name: /Ativos/ }).locator("..")],
    [3, sel('input[placeholder="Buscar PDV…"]')],
    [4, (p) => p.getByRole("combobox").filter({ hasText: /UF/ })],
    [5, (p) => p.getByRole("combobox").filter({ hasText: "Todos os donos" })],
    [6, (p) => p.getByText(/já compraram/)],
    [7, (p) => p.locator("thead button").filter({ hasText: "Comprado" })],
    [8, (p) => linhaPdv("Serra Verde")(p).getByText("sem documento").last()],
    [9, (p) => linhaPdv("Auto Posto Planalto")(p).locator("td").nth(5)],
    [10, (p) => linhaPdv("Caminho do Sol")(p).getByText("Microdistribuidor")],
    [11, linhaPdv("Posto Ponta Negra")],
  ] },
  { chave: "pdvs-gestor", papel: "gestor", url: "/pdvs", viewport: LARGO,
    clip: (p) => [p.locator("thead"), p.locator("tbody")], pad: 10, marcas: [
    [1, (p) => linhaPdv("Posto Ponta Negra")(p).locator('button[title="Editar"]')],
    [2, (p) => linhaPdv("Posto Ponta Negra")(p).locator('button[title="Pausar"]')],
    [3, (p) => linhaPdv("Posto Boa Viagem")(p).locator('button[title="Reativar"]')],
    [4, (p) => linhaPdv("Posto Ponta Negra")(p).locator('button[title="Desativar"]')],
  ] },
  { chave: "pdv-detalhe", papel: "colaborador", url: "/pdvs", viewport: { width: 1440, height: 1300 },
    antes: async (p) => { await linhaPdv("Posto Ponta Negra")(p).click(); },
    clip: (p) => dlg(p), pad: 6, marcas: [
    [1, (p) => dlg(p).locator("h2")],
    [2, (p) => dlg(p).getByText("Vendedor dono").locator("xpath=ancestor::div[contains(@class,'grid')][1]")],
    [3, (p) => dlg(p).getByText("Abrir no mapa")],
    [4, (p) => dlg(p).getByText("Mix de produto").locator("..").locator("div.grid")],
    [5, (p) => dlg(p).locator("table")],
    [6, (p) => dlg(p).getByText("Não conta").first()],
  ] },
  { chave: "pdv-novo", papel: "colaborador", url: "/pdvs", viewport: { width: 1440, height: 1700 },
    antes: async (p) => { await p.getByRole("button", { name: "Novo PDV" }).click(); },
    clip: (p) => dlg(p), pad: 6, marcas: [
    [1, sel('input[placeholder="Como o time chama o PDV"]')],
    [2, sel('input[placeholder="Como sai na nota fiscal"]')],
    [3, sel('input[placeholder="só números"]')],
    [4, (p) => dlg(p).getByRole("combobox").filter({ hasText: "Ativo" })],
    [5, (p) => dlg(p).getByRole("combobox").filter({ hasText: "Sem dono" })],
    [6, (p) => dlg(p).getByText("Também é microdistribuidor").locator("..").locator("..")],
    [7, sel('input[placeholder="Rua, número, bairro"]')],
    [8, (p) => dlg(p).getByText("Mix de produto").locator("..").locator("..")],
    [9, (p) => dlg(p).getByRole("button", { name: "Cadastrar" })],
  ] },
];
