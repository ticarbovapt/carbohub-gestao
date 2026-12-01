// Prints da área "escalados" (ver shots.mjs). Fixtures: fx_escalados.ts.
const main = (p) => p.locator("main");
const dlg = (p) => p.locator('[role="dialog"]').last();
const TELA = { width: 1280, height: 900 };

export const SHOTS = [
  { chave: "escalados", url: "/escalados?gestor=1", viewport: TELA, pad: 8,
    clip: (p) => [p.getByRole("heading", { name: "Escalados" }), main(p).locator("section").first()], marcas: [
    [1, (p) => main(p).getByRole("button", { name: /Aguardando/ })],
    [2, (p) => main(p).locator("section li").first().getByText(/reembolso total/)],
    [3, (p) => main(p).locator("section li").first().getByText(/escalou há/)],
    [4, (p) => main(p).locator("section li").first().getByRole("link", { name: "Abrir" })],
    [5, (p) => main(p).locator("section li").first().getByRole("button", { name: "Resolver" })],
    [6, (p) => main(p).locator("section li").first().getByRole("button", { name: "Desfazer" })],
  ] },
  { chave: "escalar-botao", url: "/shopee?devolucao=2611300ABCDE01", viewport: { width: 1440, height: 1300 }, espera: 600,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByRole("button", { name: "Escalar para o gestor" })],
  ] },
  { chave: "escalado-gestor", url: "/shopee?devolucao=2611300ABCDE01&gestor=1", viewport: { width: 1440, height: 1500 }, espera: 800,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByText("Escalado para o gestor")],
    [2, (p) => dlg(p).getByRole("button", { name: "Resolver" })],
    [3, (p) => dlg(p).getByRole("button", { name: "Aceitar devolução" })],
    [4, (p) => dlg(p).getByRole("button", { name: "Propor solução" })],
    [5, (p) => dlg(p).getByRole("button", { name: "Contestar" })],
  ] },
];
