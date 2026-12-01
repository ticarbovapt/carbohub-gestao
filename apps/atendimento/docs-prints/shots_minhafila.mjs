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
  ] },
];
