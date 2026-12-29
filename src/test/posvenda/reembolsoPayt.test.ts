import { describe, expect, it } from "vitest";
import { ehPayt, prazoPayt } from "../../../apps/atendimento/src/lib/posvendaReembolso";

describe("prazo de estorno da PayT", () => {
  it("só vale para pedido da PayT com data", () => {
    expect(prazoPayt("Nuvemshop", "2026-12-01", "2026-12-29")).toBeNull();
    expect(prazoPayt("PayT", null, "2026-12-29")).toBeNull();
    expect(ehPayt(" payt ")).toBe(true);
  });
  it("Pix até 89 dias e cartão até 180 dias depois da compra", () => {
    const p = prazoPayt("PayT", "2026-10-01", "2026-12-29")!;
    expect(p.pixAte).toBe("2026-12-29");
    expect(p.cartaoAte).toBe("2027-03-30");
    expect(p.pixVencido).toBe(false);
    expect(p.pixFaltam).toBe(0);
  });
  it("um dia depois o Pix venceu e o cartão ainda vale", () => {
    const p = prazoPayt("PayT", "2026-10-01", "2026-12-30")!;
    expect(p.pixVencido).toBe(true);
    expect(p.cartaoVencido).toBe(false);
  });
  it("depois de 180 dias, nenhum dos dois", () => {
    const p = prazoPayt("PayT", "2026-06-01", "2026-12-29")!;
    expect(p.pixVencido && p.cartaoVencido).toBe(true);
  });
});
