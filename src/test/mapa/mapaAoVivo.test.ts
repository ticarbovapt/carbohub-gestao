import { describe, it, expect } from "vitest";
import { faturamentoPorCanal, tempoDesde, ultimaVenda } from "../../../apps/admin/src/lib/mapaAoVivoMes";

const v = (canal: string, valor: number, hora: string, online = true) =>
  ({ id: `${canal}:${hora}`, canal, online, hora, valor, cidade: null, chave_cidade: null, uf: null });

describe("mapa ao vivo: o mês e as plataformas", () => {
  it("tempoDesde fala minutos, horas e dias", () => {
    const agora = Date.parse("2026-12-08T19:40:00Z");
    expect(tempoDesde("2026-12-08T19:39:40Z", agora)).toBe("menos de 1 min");
    expect(tempoDesde("2026-12-08T19:28:00Z", agora)).toBe("12 min");
    expect(tempoDesde("2026-12-08T18:35:00Z", agora)).toBe("1 h 05 min");
    expect(tempoDesde("2026-12-08T17:40:00Z", agora)).toBe("2 h");
    expect(tempoDesde("2026-12-06T19:00:00Z", agora)).toBe("2 dias");
  });

  it("junta hoje (da tela) e mês (do banco), maior mês primeiro", () => {
    const hoje = [v("payt", 149.5, "2026-12-08T19:00:00Z"), v("payt", 142, "2026-12-08T18:00:00Z"),
                  v("shopee", 149.5, "2026-12-08T17:00:00Z")];
    const mes = [
      { canal: "mercadolivre_full", online: true, pedidos: 300, valor: 20000, ultima: "2026-12-08T18:39:00Z" },
      { canal: "payt", online: true, pedidos: 200, valor: 30000, ultima: "2026-12-08T19:00:00Z" },
    ];
    const l = faturamentoPorCanal(hoje, mes);
    expect(l.map((x) => x.canal)).toEqual(["payt", "mercadolivre_full", "shopee"]);
    expect(l[0]).toMatchObject({ hojePedidos: 2, hojeValor: 291.5, mesPedidos: 200, mesValor: 30000 });
    expect(l[1]).toMatchObject({ hojePedidos: 0, hojeValor: 0 });
    // vendeu hoje e o mês (do banco) ainda não sabe: aparece com o mês zerado, nunca some
    expect(l[2]).toMatchObject({ hojePedidos: 1, mesPedidos: 0, mesValor: 0 });
  });

  it("sem a função do mês (nulo), o mês fica em branco, nunca zero", () => {
    const l = faturamentoPorCanal([v("payt", 10, "2026-12-08T19:00:00Z")], null);
    expect(l[0].mesValor).toBeNull();
    expect(l[0].mesPedidos).toBeNull();
  });

  it("a última venda é a mais nova entre hoje e o mês; nada = nulo", () => {
    const mes = [{ canal: "b2b", online: false, pedidos: 1, valor: 10, ultima: "2026-12-07T12:00:00Z" }];
    expect(ultimaVenda([], mes)).toBe("2026-12-07T12:00:00.000Z");
    expect(ultimaVenda([v("payt", 1, "2026-12-08T10:00:00Z")], mes)).toBe("2026-12-08T10:00:00.000Z");
    expect(ultimaVenda([], null)).toBeNull();
  });
});
