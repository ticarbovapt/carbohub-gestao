/**
 * Prazos de estorno da PayT (etapa 5 do documento do pós-venda, 29/12/2026):
 * Pix até 89 dias e cartão até 180 dias depois da compra. Depois disso o
 * estorno não sai pela PayT e o reembolso é feito por fora.
 *
 * ⚠️ O estorno continua sendo feito À MÃO no painel da PayT e o caso NÃO fecha
 * sozinho (decisão do dono do processo em 29/12/2026). Isto só AVISA o prazo.
 */
export const PAYT_PIX_DIAS = 89;
export const PAYT_CARTAO_DIAS = 180;

export interface PrazoPayt {
  pixAte: string;
  cartaoAte: string;
  pixVencido: boolean;
  cartaoVencido: boolean;
  /** Dias que faltam para o prazo do Pix (negativo = venceu). */
  pixFaltam: number;
}

const DIA = 86_400_000;
const meioDia = (dia: string) => new Date(`${dia.slice(0, 10)}T12:00:00Z`).getTime();
const emDia = (t: number) => new Date(t).toISOString().slice(0, 10);

/** O dia de hoje em Brasília, como AAAA-MM-DD. */
export function hojeEmBrasilia(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
}

export function ehPayt(canal: string | null | undefined): boolean {
  return (canal ?? "").trim().toLowerCase() === "payt";
}

/** Nulo quando o pedido não é da PayT ou não tem data. */
export function prazoPayt(
  canal: string | null | undefined, dataPedido: string | null | undefined, hoje: string = hojeEmBrasilia(),
): PrazoPayt | null {
  if (!ehPayt(canal) || !dataPedido || !/^\d{4}-\d{2}-\d{2}/.test(dataPedido)) return null;
  const compra = meioDia(dataPedido);
  const h = meioDia(hoje);
  const pix = compra + PAYT_PIX_DIAS * DIA;
  const cartao = compra + PAYT_CARTAO_DIAS * DIA;
  return {
    pixAte: emDia(pix), cartaoAte: emDia(cartao),
    pixVencido: h > pix, cartaoVencido: h > cartao,
    pixFaltam: Math.round((pix - h) / DIA),
  };
}
