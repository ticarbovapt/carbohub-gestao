// Prints da área "minhafila" (ver shots.mjs): a tela /minha-fila. Fixtures: fx_minhafila.ts.
const main = (p) => p.locator("main");
const secao = (t) => (p) => p.locator("section").filter({ has: p.locator("h2", { hasText: t }) }).first();
const TELA = { width: 1280, height: 900 };

export const SHOTS = [
  { chave: "minha-fila", url: "/minha-fila", viewport: TELA, pad: 8,
    clip: (p) => [p.getByRole("heading", { name: "Minha fila" }), secao("Casos de pós-venda")(p)], marcas: [
    [1, (p) => p.getByRole("button", { name: "Pausar" })],
    [2, (p) => main(p).getByText("Recebendo", { exact: true })],
    [3, (p) => main(p).getByText(/de 15 abertos/)],
    [4, (p) => main(p).getByText(/esperando resposta$/)],
    [5, (p) => main(p).getByText(/^esperando há/).first()],
    [6, (p) => secao("Casos de pós-venda")(p).locator("li").first()],
    [7, (p) => main(p).getByText("Aguardando cliente")],
    [8, (p) => secao("Mercado Livre")(p).locator("li").first()],
    [9, (p) => secao("Shopee")(p).locator("li").first()],
  ] },
];

const dlg = (p) => p.locator('[role="dialog"]').last();
SHOTS.push(
  { chave: "minhas-monitorias", url: "/monitoria", viewport: TELA, pad: 8,
    clip: (p) => [p.getByRole("heading", { name: "Minhas monitorias" }), main(p).locator("ul").first()], marcas: [
    [1, (p) => main(p).getByText("Média das últimas 4 semanas")],
    [2, (p) => main(p).getByText("Esperando sua ciência")],
    [3, (p) => main(p).locator("ul li").first()],
    [4, (p) => main(p).getByText("Dar ciência").first()],
    [5, (p) => main(p).locator("ul li").nth(3).locator("span.tabular-nums").first()],
    [6, (p) => main(p).getByText("Nota mantida").first()],
  ] },
  { chave: "minhas-monitorias-item", url: "/monitoria?item=mm1", viewport: { width: 1440, height: 1200 }, espera: 600,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).locator(".bg-muted\\/30").first()],
    [2, (p) => dlg(p).getByText("Nota", { exact: true })],
    [3, (p) => dlg(p).locator("ol li").nth(1)],
    [4, (p) => dlg(p).getByText("Comentário", { exact: true })],
    [5, (p) => dlg(p).getByLabel("Sua resposta (opcional)")],
    [6, (p) => dlg(p).getByRole("button", { name: "Dar ciência" })],
    [7, (p) => dlg(p).getByRole("button", { name: "Contestar" })],
  ] },
  { chave: "minhas-monitorias-contestar", url: "/monitoria?item=mm1", viewport: { width: 1440, height: 1200 }, espera: 600,
    antes: async (p) => {
      await dlg(p).getByRole("button", { name: "Contestar" }).click();
      await dlg(p).getByLabel("Por que você discorda?").fill("O cliente já tinha mandado o número do pedido na primeira mensagem, por isso fui direto procurar.");
      await p.waitForTimeout(200);
    },
    clip: (p) => dlg(p).locator(".lg\\:overflow-auto").last(), marcas: [
    [1, (p) => dlg(p).getByLabel("Por que você discorda?")],
    [2, (p) => dlg(p).getByRole("button", { name: "Enviar contestação" })],
  ] },
  { chave: "minhas-monitorias-respondida", url: "/monitoria?item=mm3", viewport: { width: 1440, height: 1200 }, espera: 600,
    clip: (p) => dlg(p).locator(".lg\\:overflow-auto").last(), marcas: [
    [1, (p) => dlg(p).getByText("Sua contestação", { exact: false })],
    [2, (p) => dlg(p).getByText("Nota mantida").first()],
    [3, (p) => dlg(p).locator(".bg-muted\\/50").last()],
  ] },
  { chave: "meus-1a1", url: "/feedbacks", viewport: { width: 1280, height: 1500 }, espera: 600, pad: 8,
    antes: async (p) => { await main(p).locator("#fb-fb-2").getByRole("button", { name: /Seus números/ }).click(); await p.waitForTimeout(200); },
    clip: (p) => [p.getByRole("heading", { name: "Meus 1:1" }), main(p).locator("#fb-fb-2")], marcas: [
    [1, (p) => main(p).getByText("Esperando sua ciência")],
    [2, (p) => main(p).getByText("Combinados em aberto")],
    [3, (p) => main(p).getByText("Próximo 1:1", { exact: true })],
    [4, (p) => main(p).locator("#fb-fb-2").getByText("Combinados", { exact: true })],
    [5, (p) => main(p).locator("#fb-fb-2").getByRole("button", { name: /Seus números/ })],
    [6, (p) => main(p).locator("#fb-fb-2").getByRole("button", { name: "Dar ciência" })],
  ] },
);
