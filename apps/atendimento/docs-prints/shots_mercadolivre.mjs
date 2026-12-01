// Prints da área "mercadolivre" (ver shots.mjs): a tela /mercado-livre.
// Fixtures: fx_mercadolivre.ts.
const main = (p) => p.locator("main");
const dlg = (p) => p.locator('[role="dialog"]').last();
const TELA = { width: 1280, height: 900 };

export const SHOTS = [
  { chave: "mercado-livre", url: "/mercado-livre", viewport: TELA, pad: 8,
    clip: (p) => [p.getByRole("heading", { name: "Mercado Livre" }), main(p).locator("section").first()], marcas: [
    [1, (p) => main(p).getByRole("button", { name: /Reclamações abertas/ })],
    [2, (p) => main(p).getByRole("button", { name: /^Mensagens/ })],
    [3, (p) => main(p).getByRole("combobox").first()],
    [4, (p) => main(p).getByPlaceholder("Pedido, produto, comprador…")],
    [5, (p) => main(p).getByText(/^lido há/)],
    [6, (p) => main(p).locator("section li").first().getByText("Você responde")],
    [7, (p) => main(p).locator("section li").first().getByText(/^até /)],
    [8, (p) => main(p).locator("section li").nth(2).getByText("Mediação")],
    [9, (p) => main(p).locator("section li").first().getByText("com você")],
  ] },
  { chave: "mercado-livre-reclamacao", url: "/mercado-livre?reclamacao=5300000001", viewport: { width: 1440, height: 1500 }, espera: 600,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByText("Você responde")],
    [2, (p) => dlg(p).getByText("Prazo", { exact: true })],
    [3, (p) => dlg(p).getByText("O frasco chegou vazado")],
    [4, (p) => dlg(p).getByText("Pedido", { exact: true })],
    [5, (p) => dlg(p).getByText("Mensagens da reclamação")],
    [6, (p) => dlg(p).getByRole("button", { name: /Conversa do pedido/ })],
    [7, (p) => dlg(p).getByRole("button", { name: "Assumir" })],
    [8, (p) => dlg(p).getByRole("combobox").first()],
    [9, (p) => dlg(p).getByRole("button", { name: "Enviar" })],
  ] },
  { chave: "mercado-livre-cancelamento", url: "/mercado-livre?aba=reclamacoes&reclamacao=5299999992", viewport: { width: 1440, height: 1100 }, espera: 600,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByRole("heading", { name: "Compra cancelada" })],
    [2, (p) => dlg(p).getByText("Produto não recebido")],
    [3, (p) => dlg(p).getByText(/^Encerrada pelo Mercado Livre/)],
    [4, (p) => dlg(p).getByText("COMPRADOR_TESTE9")],
  ] },
  { chave: "mercado-livre-mensagens", url: "/mercado-livre?aba=mensagens", viewport: TELA, pad: 8,
    clip: (p) => [p.getByRole("heading", { name: "Mercado Livre" }), main(p).locator("section").first()], marcas: [
    [1, (p) => main(p).locator("section li").first().getByText("não lida")],
    [3, (p) => main(p).locator("section li").first().getByText("Você responde")],
    [2, (p) => main(p).locator("section li").nth(1).getByText(/^Você:/)],
  ] },
  { chave: "mercado-livre-conversa", url: "/mercado-livre?aba=mensagens&conversa=2000006655443:3644714010", viewport: { width: 1440, height: 1200 }, espera: 600,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByText("não lida no ML")],
    [2, (p) => dlg(p).getByText("Loja", { exact: true }).first()],
    [3, (p) => dlg(p).getByText(/^0\/350$/)],
  ] },
];
