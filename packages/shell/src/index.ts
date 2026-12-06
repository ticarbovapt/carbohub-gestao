export { Sidebar, Sidebar as default } from "./Sidebar";
export { MobileDrawer } from "./MobileDrawer";
export { AppSwitcher } from "./AppSwitcher";
export { useAppSwitcher } from "./useAppSwitcher";
export {
  HUB_APPS, ADMIN_APP, ACADEMY_APP, HUB_HOME, HUB_URL,
  resolveAllowedApps, seesEverything, temFlagAdmin, buildSwitcherApps,
  appKeyAtual,
} from "./apps";
export type { AppKey, EcoApp, SwitcherApp, Identity, SwitcherProfile } from "./apps";
export type { AppSwitcherProps } from "./AppSwitcher";
export { StatusTarja } from "./StatusTarja";
export { NovaVersao } from "./NovaVersao";
export type { StatusTarjaProps, StatusAviso, StatusSeveridade } from "./StatusTarja";
export { cn } from "./cn";
export { lerSemTeto, lerPorIdsSemTeto, fetchQueAcusaTeto, TETO_POSTGREST } from "./leitura";
export { usePaginaAtual, PaginaNaoEncontrada, tituloDaRota } from "./pagina";
export { useParamUrl } from "./urlState";
export { IrPara } from "./redireciona";
export { useVoltarFecha, FecharComVoltar } from "./voltarFecha";
export { confirmar, pedirTexto } from "./confirmar";
export {
  DESCARB_MODALIDADES, DESCARB_SERVICE_TYPES, DESCARB_EXTRAS,
  modalidadePrice, modalidadeLabel, modalidadeHint, categoriaLabel, porteVendavel, extraLabel, extraPrice,
  servicoPadraoPorDoc, totalVagas,
} from "./descarb";
export type {
  DescarbPorte, DescarbFuel, DescarbModalidade,
  DescarbServiceType, DescarbItemRpc, DescarbExtra,
} from "./descarb";
export type {
  ShellNavItem,
  ShellNavSection,
  ShellBrand,
  SidebarProps,
} from "./types";
export {
  ACADEMY_FILA_URL, ACADEMY_URL, chaveDoPedido, abrirFilaDoAcademy, toastDoPedidoAcademy,
  abrirCursoDoAcademy, toastDeCursoLiberado,
} from "./academyAcesso";
// Identidade CarboVAPT do PDF — import dinâmico: o base64 vira um pedaço à
// parte e só é baixado por quem gera a proposta.
export const carregarMarcaCarbovapt = () => import("./carbovaptMarca");
export { QuadroRolavel } from "./QuadroRolavel";
export {
  intervaloDoAtalho, detectarAtalho, mesesParaEscolher, diasDoPeriodo, periodoAnterior, rotuloDoPeriodo, diaIso,
} from "./periodo";
export type { Periodo, AtalhoPeriodo } from "./periodo";
export { useTabelaAdaptavel, CaixaTabela } from "./tabelaAdaptavel";
export { Dicas } from "./Dicas";
export { ErroDeLeitura, mensagemDoErro } from "./ErroDeLeitura";
export { brl, brlCompacto, numeroCompacto, numero, pct, inicialMaiuscula, dataBr, mesCurto } from "./formato";
