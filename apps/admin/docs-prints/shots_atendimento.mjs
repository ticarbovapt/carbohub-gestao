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
    [3, (p) => p.locator('main [role="tablist"]')],
    [4, (p) => p.getByPlaceholder("Buscar pessoa")],
    [5, (p) => linha("Marina Alves")(p).locator("td").nth(0)],
    [6, (p) => linha("Rafael Costa")(p).locator("td").nth(1)],
    [7, (p) => linha("Ana Souza")(p).locator("td").nth(2)],
    [8, (p) => linha("Bruno Lima")(p).locator("td").nth(3)],
    [9, (p) => linha("Bruno Lima")(p).getByRole("button", { name: /Retomar/ })],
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
