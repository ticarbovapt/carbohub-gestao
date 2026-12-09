// Prints da área "escalados" (ver shots.mjs). Fixtures: fx_escalados.ts.
const main = (p) => p.locator("main");
const dlg = (p) => p.locator('[role="dialog"]').last();
const TELA = { width: 1280, height: 900 };

export const SHOTS = [
  { chave: "meus-escalados", url: "/escalados?aba=retorno&escalado=e5", viewport: TELA, espera: 800,
    clip: (p) => main(p), marcas: [
    [1, (p) => main(p).getByRole("button", { name: /Aguardando o gestor/ })],
    [2, (p) => main(p).getByRole("button", { name: "Com retorno" })],
    [3, (p) => main(p).getByText("Retorno de Marina Alves").first()],
    [4, (p) => main(p).getByRole("link", { name: "Abrir atendimento" }).first()],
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
