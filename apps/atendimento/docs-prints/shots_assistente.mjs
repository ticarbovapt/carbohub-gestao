// Prints da área "assistente" (ver shots.mjs). Fixtures: fx_assistente.ts.
const main = (p) => p.locator("main");
const dlg = (p) => p.locator('[role="dialog"]').last();

export const SHOTS = [
  { chave: "assistente-do-site", url: "/assistente-do-site", viewport: { width: 1680, height: 900 }, espera: 800,
    clip: (p) => main(p), marcas: [
    [1, (p) => main(p).getByRole("button", { name: /A atender/ })],
    [2, (p) => main(p).getByRole("button", { name: "30 dias" })],
    [3, (p) => main(p).getByPlaceholder("Nome ou telefone")],
    [4, (p) => main(p).getByRole("button", { name: "Testes" })],
    [5, (p) => main(p).getByRole("heading", { name: "Deixou o contato" })],
    [6, (p) => main(p).getByText("Carla Mendes")],
    [7, (p) => main(p).getByText("Não abriu o WhatsApp").first()],
  ] },
  { chave: "assistente-conversa", url: "/assistente-do-site?conversa=a9", viewport: { width: 1280, height: 1250 }, espera: 800,
    clip: (p) => dlg(p), marcas: [
    [1, (p) => dlg(p).getByRole("link", { name: "Conversas" })],
    [2, (p) => dlg(p).getByText("Veículo e agendamento")],
    [3, (p) => dlg(p).getByText("Mensagem que levou ao WhatsApp")],
    [4, (p) => dlg(p).getByText("Linha do tempo")],
    [5, (p) => dlg(p).getByRole("button", { name: "Marcar como atendida" })],
  ] },
];
