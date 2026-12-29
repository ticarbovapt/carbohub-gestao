// "O cliente escolheu" (Conversas → cartão Pós-venda): regras PURAS.
//
// Etapa 4 do documento de 28/12/2026: o atendente diz o motivo e o que o
// cliente escolheu, e o caso nasce (ou avança) já no passo certo. Quem grava é
// `carbo_posvenda_cliente_escolheu` (20261332); aqui se decide o DESTINO no
// roteiro (`FLUXOS`) e se a oferta podia ter sido feita.
// Teste: `src/test/posvenda/escolha.test.ts`.
import { FLUXOS, type TipoCaso } from "./posvendaCasos";

export type Escolha = "reenvio" | "reembolso";

/** Os motivos em que existe a oferta "novo envio ou reembolso", na ordem de uso. */
export const MOTIVOS_DA_ESCOLHA: { tipo: TipoCaso; rotulo: string }[] = [
  { tipo: "atraso", rotulo: "Atraso ou extravio" },
  { tipo: "devolvido", rotulo: "Devolvido ao remetente" },
  { tipo: "nao_recebido", rotulo: "Consta entregue, não recebeu" },
  { tipo: "avaria", rotulo: "Avaria" },
  { tipo: "faltante", rotulo: "Faltou item" },
  { tipo: "defeito", rotulo: "Defeito" },
];

// ⚠️ CONTRATO com o banco: `carbo_reenvio_passo_de_envio` (reenvio, troca) e o
// passo de pedir o reembolso (`reembolso_integral`). O teste confere que cada
// motivo tem os dois passos no roteiro dele.
const PASSOS_DE_ENVIO = ["reenvio", "troca"];
const PASSO_DE_REEMBOLSO = "reembolso_integral";

/** Em que passo do roteiro do motivo o caso tem de estar depois da escolha. */
export function destinoDaEscolha(tipo: TipoCaso, escolha: Escolha): { tipo: TipoCaso; passo: string } | null {
  const fluxo = FLUXOS.find((f) => f.tipo === tipo);
  if (!fluxo) return null;
  const passo = escolha === "reenvio"
    ? fluxo.passos.find((p) => PASSOS_DE_ENVIO.includes(p.id))?.id
    : fluxo.passos.find((p) => p.id === PASSO_DE_REEMBOLSO)?.id;
  return passo ? { tipo, passo } : null;
}

/** Avaria, falta e defeito repõem o produto; os outros mandam o pedido de novo. */
export const rotuloDoEnvio = (tipo: TipoCaso) => (["avaria", "faltante", "defeito"].includes(tipo) ? "Reposição" : "Novo envio");

export interface PedidoParaEscolha {
  etapa: string;
  data_pedido?: string | null;
  previsao?: string | null;
  prazo_cd?: { dias: number; limite: number; dentro: boolean } | null;
  transp?: { situacao: string; em: string | null; problema: string | null } | null;
  caso?: { tipo: string; status: string } | null;
}

const diaBr = (quando: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(quando);
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000);
const diaDe = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : diaBr(new Date(iso)));
const diaMes = (iso: string) => { const [, m, d] = diaDe(iso).split("-"); return `${d}/${m}`; };

/** Pacote parado: sem evento da transportadora há tantos dias (regra 5 do documento). */
export const DIAS_PARADO = 7;
/** Folga depois da previsão de entrega (48 h). */
export const FOLGA_DA_PREVISAO = 2;

/**
 * Por que a oferta "novo envio ou reembolso" NÃO cabe agora, ou nulo se cabe.
 * Só julga o ATRASO: avaria, falta, defeito e devolução não dependem de prazo.
 * Foi o erro mais repetido do pós-venda (oferta com o pedido dentro do prazo
 * do CD ou com o pacote andando).
 */
export function bloqueioDaOferta(p: PedidoParaEscolha, tipo: TipoCaso, agora: Date = new Date()): string | null {
  if (tipo !== "atraso") return null;
  const hoje = diaBr(agora);
  const t = p.transp ?? null;
  if (p.etapa === "entregue" || t?.situacao === "entregue") return "O pedido consta como entregue. Use \"Consta entregue, não recebeu\".";
  if (t?.problema || t?.situacao === "devolucao") return null;
  if (p.prazo_cd?.dentro) return `Dentro do prazo do CD: ${p.prazo_cd.dias} de ${p.prazo_cd.limite} dias úteis desde a compra.`;
  const andando = t && ["em_transito", "saiu_entrega"].includes(t.situacao);
  if (andando && t?.em) {
    const parado = diasEntre(diaDe(t.em), hoje);
    const passouDaPrevisao = p.previsao ? diasEntre(diaDe(p.previsao), hoje) > FOLGA_DA_PREVISAO : false;
    if (parado < DIAS_PARADO && !passouDaPrevisao) {
      return `Pacote em movimento: último evento em ${diaMes(t.em)}${p.previsao ? `, previsão ${diaMes(p.previsao)}` : ""}.`;
    }
  }
  return null;
}

/** O motivo que a tela sugere ao abrir: o do caso aberto, ou o que o rastreio indica. */
export function motivoSugerido(p: PedidoParaEscolha): TipoCaso {
  const doCaso = p.caso?.status === "aberto" ? MOTIVOS_DA_ESCOLHA.find((m) => m.tipo === p.caso?.tipo)?.tipo : undefined;
  if (doCaso) return doCaso;
  const t = p.transp ?? null;
  if (t?.situacao === "devolucao" || t?.problema === "devolucao") return "devolvido";
  if (t?.problema === "avaria") return "avaria";
  if (p.etapa === "entregue" || t?.situacao === "entregue") return "nao_recebido";
  return "atraso";
}
