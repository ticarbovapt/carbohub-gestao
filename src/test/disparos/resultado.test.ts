import { describe, it, expect } from "vitest";
import { contaDoDisparo, janelaValida, tempoAteComprar } from "../../../apps/admin/src/lib/disparoResultado";

const base = { entregues: 1373, lidos: 453, compradores: 20, compradores_leram: 12, pedidos: 22, valor: 2631.2 };

describe("custo × resultado do disparo", () => {
  it("custo = entregues × preço; retorno, saldo e conversão", () => {
    const c = contaDoDisparo(base, 0.4);
    expect(c.custo).toBe(549.2);
    expect(c.saldo).toBe(2082);
    expect(c.retorno).toBeCloseTo(4.79, 2);
    expect(c.conversao).toBeCloseTo(1.4567, 3);
    expect(c.conversaoDeQuemLeu).toBeCloseTo(2.649, 2);
    expect(c.custoPorPedido).toBeCloseTo(24.96, 2);
    expect(c.ticket).toBeCloseTo(119.6, 2);
    expect(c.pedidosParaPagar).toBe(5);
  });
  it("sem venda: retorno zero, saldo negativo, sem ticket", () => {
    const c = contaDoDisparo({ ...base, compradores: 0, compradores_leram: 0, pedidos: 0, valor: 0 }, 0.4);
    expect(c.retorno).toBe(0);
    expect(c.saldo).toBe(-549.2);
    expect(c.ticket).toBeNull();
    expect(c.custoPorPedido).toBeNull();
    expect(c.pedidosParaPagar).toBeNull();
  });
  it("sem base não inventa número", () => {
    const c = contaDoDisparo({ entregues: 0, lidos: 0, compradores: 0, compradores_leram: 0, pedidos: 0, valor: 0 }, 0.4);
    expect(c.custo).toBe(0);
    expect(c.retorno).toBeNull();
    expect(c.conversao).toBeNull();
    expect(c.conversaoDeQuemLeu).toBeNull();
  });
  it("janela e tempo até comprar", () => {
    expect(janelaValida("15")).toBe(15);
    expect(janelaValida("8")).toBe(7);
    expect(janelaValida(null)).toBe(7);
    expect(tempoAteComprar(0.2)).toBe("12 min depois");
    expect(tempoAteComprar(5.4)).toBe("5 h depois");
    expect(tempoAteComprar(72)).toBe("3 dias depois");
  });
});
