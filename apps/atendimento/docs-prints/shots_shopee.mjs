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
    [5, (p) => main(p).getByText(/^Atualizado /)],
    [6, (p) => main(p).locator("section li").first().getByText("Você responde")],
    [7, (p) => main(p).locator("section li").first().getByText(/^até /)],
    [8, (p) => main(p).locator("section li").first().getByText("com você")],
  ] },
  { chave: "shopee-devolucao", url: "/shopee?devolucao=2611300ABCDE01", viewport: { width: 1440, height: 1300 }, espera: 600,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByText("Pedida", { exact: true })],
    [2, (p) => dlg(p).getByText("Prazo", { exact: true })],
    [3, (p) => dlg(p).getByTitle("Foto 1")],
    [4, (p) => dlg(p).getByRole("button", { name: "Assumir" })],
    [5, (p) => dlg(p).getByText("Itens devolvidos")],
    [6, (p) => dlg(p).getByRole("button", { name: /Conversa com o comprador/ })],
  ] },
  { chave: "shopee-mensagens", url: "/shopee?aba=mensagens", viewport: TELA, pad: 8, espera: 500,
    clip: (p) => [p.getByRole("heading", { name: "Shopee" }), main(p).locator("section").first()], marcas: [
    [1, (p) => main(p).getByRole("button", { name: /^Para responder/ })],
    [2, (p) => main(p).getByRole("button", { name: "Atualizar agora" })],
    [3, (p) => main(p).locator("section li").first().getByText(/^Responder · /)],
    [4, (p) => main(p).locator("section li").first().getByTitle("Não lidas no painel da Shopee")],
    [5, (p) => main(p).locator("section li").nth(2).getByText("Só abriu o chat")],
    [6, (p) => main(p).locator("section li").nth(4).getByText("Tratada", { exact: true })],
    [7, (p) => main(p).locator("section li").nth(5).getByText("Comprador bloqueou a loja")],
  ] },
  { chave: "shopee-conversa", url: "/shopee?aba=mensagens&conversa=4706615164342644702", viewport: { width: 1440, height: 1400 }, espera: 600,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByRole("button", { name: /Produto danificado/ })],
    [2, (p) => dlg(p).getByText("Pedido 261125XYZ001").last()],
    [3, (p) => dlg(p).getByRole("button", { name: "Enviar" })],
  ] },
  { chave: "shopee-conversa-fila", url: "/shopee?aba=mensagens&conversa=4706615164342644701", viewport: { width: 1440, height: 1100 }, espera: 600,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByText("Anúncio: CarboZé Kit 5 Frascos 100ml")],
    [2, (p) => dlg(p).getByText("Resposta automática da loja")],
    [3, (p) => dlg(p).getByRole("button", { name: "Marcar como tratada" })],
    [4, (p) => dlg(p).getByRole("button", { name: "Marcar como lida na Shopee" })],
  ] },
];
