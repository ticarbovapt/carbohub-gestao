// Prints da área "shopee" (ver shots.mjs): a tela /shopee. Fixtures: fx_shopee.ts.
const main = (p) => p.locator("main");
const dlg = (p) => p.locator('[role="dialog"]').last();
const TELA = { width: 1280, height: 900 };

export const SHOTS = [
  { chave: "shopee", url: "/shopee", viewport: TELA, pad: 8,
    clip: (p) => [p.getByRole("heading", { name: "Shopee" }), main(p).locator("section").first()], marcas: [
    [1, (p) => main(p).getByRole("button", { name: /Devoluções abertas/ })],
    [2, (p) => main(p).getByRole("button", { name: /^Mensagens/ })],
    [3, (p) => main(p).getByRole("combobox").first()],
    [4, (p) => main(p).getByPlaceholder("Pedido, produto, comprador…")],
    [5, (p) => main(p).getByText(/^lido há/)],
    [6, (p) => main(p).locator("section li").first().getByText("Você responde")],
    [7, (p) => main(p).locator("section li").first().getByText(/^até /)],
    [8, (p) => main(p).locator("section li").first().getByText("com você")],
  ] },
  { chave: "shopee-devolucao", url: "/shopee?devolucao=2611300ABCDE01", viewport: { width: 1440, height: 1300 }, espera: 600,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByText("Pedida", { exact: true })],
    [2, (p) => dlg(p).getByText("Prazo", { exact: true })],
    [3, (p) => dlg(p).getByText(/na Shopee$/)],
    [4, (p) => dlg(p).getByRole("button", { name: "Assumir" })],
    [5, (p) => dlg(p).getByText("Itens devolvidos")],
    [6, (p) => dlg(p).getByRole("button", { name: /Conversa com o comprador/ })],
  ] },
  { chave: "shopee-conversa", url: "/shopee?aba=mensagens&conversa=4706615164342644702", viewport: { width: 1440, height: 1400 }, espera: 600,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByRole("button", { name: /Produto danificado/ })],
    [2, (p) => dlg(p).getByText("[pedido 261125XYZ001]")],
    [3, (p) => dlg(p).getByRole("button", { name: "Enviar" })],
  ] },
];
