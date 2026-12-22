// Custo × resultado de um disparo. Os números vêm de `carbo_campanha_resultado`
// (20261306); aqui só as contas que dependem do preço da mensagem. PURO — teste
// em `src/test/disparos/resultado.test.ts`.

export interface CompraDoDisparo {
  nome: string | null; telefone: string | null; quando: string; valor: number;
  produtos: string | null; plataforma: string; horas: number;
}
export interface ResultadoDisparo {
  janela_dias: number; custo_msg: number; desde: string | null; ate: string | null; encerrada: boolean;
  aceitos: number; entregues: number; lidos: number;
  compradores: number; compradores_leram: number; compradores_responderam: number;
  pedidos: number; valor: number;
  pendentes: { pedidos: number; valor: number };
  carrinhos: number;
  produtos: { nome: string; qtd: number; valor: number; pedidos: number }[];
  dias: { dia: string; pedidos: number; valor: number }[];
  compras: CompraDoDisparo[];
}

export const JANELAS = [1, 3, 7, 15, 30] as const;
export const JANELA_PADRAO = 7;
export function janelaValida(v: string | number | null | undefined): number {
  const n = Number(v);
  return (JANELAS as readonly number[]).includes(n) ? n : JANELA_PADRAO;
}

export interface ContaDoDisparo {
  /** Entregues × preço da mensagem (a Meta cobra a mensagem de marketing entregue). */
  custo: number;
  /** Faturado menos o custo das mensagens. Não desconta produto, frete nem taxa. */
  saldo: number;
  /** Faturado ÷ custo: quantos reais voltaram para cada real gasto. null = sem custo. */
  retorno: number | null;
  /** Compradores ÷ entregues, em %. null = ninguém recebeu. */
  conversao: number | null;
  /** Compradores que leram ÷ lidos, em %. */
  conversaoDeQuemLeu: number | null;
  custoPorPedido: number | null;
  ticket: number | null;
  /** Quantos pedidos pagam as mensagens, pelo ticket deste disparo. */
  pedidosParaPagar: number | null;
}

const divide = (a: number, b: number) => (b > 0 ? a / b : null);
const arred = (n: number) => Math.round(n * 100) / 100;

export function contaDoDisparo(r: Pick<ResultadoDisparo, "entregues" | "lidos" | "compradores" | "compradores_leram" | "pedidos" | "valor">, custoMsg: number): ContaDoDisparo {
  const custo = arred(Math.max(0, r.entregues) * Math.max(0, custoMsg));
  const ticket = divide(r.valor, r.pedidos);
  const pc = (a: number, b: number) => { const d = divide(a, b); return d === null ? null : d * 100; };
  return {
    custo,
    saldo: arred(r.valor - custo),
    retorno: divide(r.valor, custo),
    conversao: pc(r.compradores, r.entregues),
    conversaoDeQuemLeu: pc(r.compradores_leram, r.lidos),
    custoPorPedido: divide(custo, r.pedidos),
    ticket,
    pedidosParaPagar: ticket && ticket > 0 && custo > 0 ? Math.ceil(custo / ticket) : null,
  };
}

/** "há 3 h", "1 dia depois"… quanto tempo entre a mensagem e a compra. */
export function tempoAteComprar(horas: number): string {
  if (!Number.isFinite(horas) || horas < 0) return "—";
  if (horas < 1) return `${Math.max(1, Math.round(horas * 60))} min depois`;
  if (horas < 48) return `${Math.round(horas)} h depois`;
  return `${Math.round(horas / 24)} dias depois`;
}
