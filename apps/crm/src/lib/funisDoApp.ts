// ─────────────────────────────────────────────────────────────────────────────
// Quais pipelines ESTE app mostra — o único pedaço do CRM que é próprio de cada
// app. `types/crm.ts`, `pages/Pipelines.tsx`, os componentes de `crm/` e os
// hooks são IDÊNTICOS no Sales e no Pré-Vendas; a diferença mora só aqui, no
// mesmo molde do `appKey.ts` do carbohub-produtos.
//
// ⚠️ Sales: as 9 antigas (f1..f9) viraram SEGMENTO dentro da Comercial
// Expansão, mas continuam em FUNNEL_CONFIG: links antigos e a timeline ainda
// resolvem nome/ícone. Apagá-las deixaria o detalhe do lead em tela branca.
//
// ⚠️ O f14 e o f15 (SDR e closer do Pré-Vendas) ficam FORA daqui, inclusive da
// visão "Todos": a pipeline deles "não tem nada a ver com o Sales" (dono do
// processo, 06/10/2026). Nem o repasse cruza: o SDR do Pré-Vendas repassa ao
// closer do Pré-Vendas (f15), e o Outbound do Sales ao Inbound do Sales (f11).
// ─────────────────────────────────────────────────────────────────────────────
import type { FunnelType } from "@/types/crm";

export const FUNIS_VISIVEIS: FunnelType[] = ["f13", "f12", "f11", "f10"];
export const funilVisivel = (id: FunnelType) => FUNIS_VISIVEIS.includes(id);

/** Pipeline aberta quando a URL não diz qual. */
export const FUNIL_PADRAO: FunnelType = "f13";

/** O funil do assistente do CarboZé ("Quero ser parceiro" e compra de 500 mL ou 1 L): tela própria, no menu Assistente. */
export const FUNIL_ASSISTENTE: FunnelType = "f16";

/**
 * Funil cujo card SEM DONO é fila aberta: todo vendedor vê e pode assumir. A
 * policy do banco (20261329) é quem libera; aqui é só para o recorte "só os
 * meus" do colaborador não esconder a fila.
 */
export const temFilaAberta = (id: string | null | undefined) => id === FUNIL_ASSISTENTE;

/** Endereço da tela que mostra o card. */
export const telaDoFunil = (id: string | null | undefined) =>
  id === FUNIL_ASSISTENTE ? "/assistente/contatos" : "/funis";

/**
 * Recorte da visão "Todos" (e da contagem das abas). No Sales é tudo MENOS o
 * Pré-Vendas e o assistente — e não "só as visíveis", porque lead remanescente de f1..f9 ainda
 * aparecia ali, e esconder isso agora seria mudar o Sales de lambuja.
 */
export function recorteDoApp<Q extends { not: (c: string, op: string, v: string) => Q }>(q: Q): Q {
  // f14 (SDR) e f15 (closer) são do Pré-Vendas; o f16 tem tela própria.
  return q.not("funnel_type", "in", "(f14,f15,f16)");
}

/**
 * O lead tem SEGMENTO (PDV, frotista, licenciado…)? No Sales sim: é o que
 * substituiu as 9 pipelines por tipo. No Pré-Vendas não — o lead vem sempre do
 * SDR, e escolher segmento ali era um campo obrigatório que não decidia nada.
 * Desligado, some do formulário, do card, do detalhe e do filtro; o valor
 * gravado continua `a_definir`, e o closer o define no Sales depois do repasse.
 */
export const USA_SEGMENTO = true;

/**
 * Os cartões "Quentes" e "Média Tentativas" no topo da pipeline. Desligados no
 * Pré-Vendas a pedido do dono do processo (06/10/2026): a etapa do SDR não tem
 * como dizer que um lead é quente, e "tentativas" só é contada nas colunas
 * Tentativa 1/2 do Sales — lá o número existe; aqui seria sempre zero.
 */
export const MOSTRA_QUENTES_E_TENTATIVAS = true;
