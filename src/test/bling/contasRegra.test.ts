import { describe, it, expect } from "vitest";
import {
  censoBorderos, ultimoBordero,
  decidirBaixa, dataDaBaixa, planejarEspelho, idsDeBordero, diaBrasilia, conferirBaixa, lerAjustes,
  planejarReleitura, baixaDoBordero,
  type LocalConta, type ListadaConta, type LinhaEspelho,
} from "../../../supabase/functions/_shared/blingContasRegra";

/**
 * ⚠️ O primeiro caso é o do ENSAIO real de 22/10/2026 (Bling 1, título a
 * receber 27180852028, R$ 832): o corpo que o ensaio mostrou é o que esta regra
 * tem de continuar produzindo — a mesma função serve à matriz e à filial.
 */
describe("decidirBaixa — a mesma regra para matriz e filial", () => {
  it("título em aberto com portador próprio: o corpo que o ensaio de 22/10 mostrou", () => {
    const d = { situacao: 1, valor: 832, saldo: 832, portador: { id: 14890150954 }, categoria: { id: 0 } };
    expect(decidirBaixa("receber", d, null, "2026-10-22", "nome de quem baixou")).toEqual({
      decisao: "enviar",
      corpo: {
        data: "2026-10-22",
        usarDataVencimento: false,
        portador: { id: 14890150954 },
        historico: "Baixa pelo CarboHub Finanças (nome de quem baixou)",
      },
      esperado: { saldoAntes: 832, principal: 832, valor: 832, parcial: false, saldoDepois: 0 },
    });
  });

  it("já pago no Bling: NÃO envia (borderô em dobro é o erro a evitar)", () => {
    expect(decidirBaixa("pagar", { situacao: 2 }, 1, "2026-10-22", null).decisao).toBe("ja_pago_no_bling");
  });

  it("devolvido ou cancelado: recusa", () => {
    expect(decidirBaixa("pagar", { situacao: 4, portador: { id: 1 } }, null, "2026-10-22", null).decisao).toBe("cancelado_no_bling");
    expect(decidirBaixa("pagar", { situacao: "5", portador: { id: 1 } }, null, "2026-10-22", null).decisao).toBe("cancelado_no_bling");
  });

  it("sem portador no título nem padrão: recusa dizendo o que falta", () => {
    const r = decidirBaixa("receber", { situacao: 1 }, null, "2026-10-22", null);
    expect(r.decisao).toBe("sem_portador");
  });

  it("sem portador no título usa o padrão da configuração", () => {
    const r = decidirBaixa("receber", { situacao: 1 }, 777, "2026-10-22", null);
    expect(r.decisao === "enviar" && r.corpo.portador).toEqual({ id: 777 });
  });

  it("parcial manda o SALDO, com o nome de campo do tipo", () => {
    const rec = decidirBaixa("receber", { situacao: 3, saldo: 100, portador: { id: 1 } }, null, "2026-10-22", null);
    const pag = decidirBaixa("pagar", { situacao: 3, saldo: 50, portador: { id: 1 } }, null, "2026-10-22", null);
    expect(rec.decisao === "enviar" && rec.corpo.valorRecebido).toBe(100);
    expect(pag.decisao === "enviar" && pag.corpo.valorPago).toBe(50);
  });

  it("categoria só a do próprio título", () => {
    const r = decidirBaixa("pagar", { situacao: 1, portador: { id: 1 }, categoria: { id: 9 } }, null, "2026-10-22", null);
    expect(r.decisao === "enviar" && r.corpo.categoria).toEqual({ id: 9 });
  });
});

describe("decidirBaixa com o que a pessoa escolheu no diálogo", () => {
  const aberto = { situacao: 1, valor: 250, saldo: 250, portador: { id: 1 } };

  it("a conta escolhida na tela vence a do título", () => {
    const r = decidirBaixa("pagar", aberto, 9, "2026-10-22", null, { portadorId: 55 });
    expect(r.decisao === "enviar" && r.corpo.portador).toEqual({ id: 55 });
  });

  it("juros e multa somam no valor pago e vão nos campos do Bling (multa = acrescimo)", () => {
    const r = decidirBaixa("pagar", aberto, null, "2026-10-22", null, { juros: 5, multa: 2.5 });
    expect(r.decisao).toBe("enviar");
    if (r.decisao !== "enviar") return;
    expect(r.corpo).toMatchObject({ juros: 5, acrescimo: 2.5, valorPago: 257.5 });
    expect(r.esperado).toEqual({ saldoAntes: 250, principal: 250, valor: 257.5, parcial: false, saldoDepois: 0 });
  });

  it("desconto abate do valor recebido e quita o título", () => {
    const r = decidirBaixa("receber", aberto, null, "2026-10-22", null, { desconto: 10 });
    expect(r.decisao === "enviar" && r.corpo).toMatchObject({ desconto: 10, valorRecebido: 240 });
    expect(r.decisao === "enviar" && r.esperado.parcial).toBe(false);
  });

  it("tarifa é o que foi RETIDO: abate do valor recebido e ainda quita (borderô real do ML)", () => {
    const ml = { situacao: 1, valor: 39.9, saldo: 39.9, portador: { id: 1 } };
    const r = decidirBaixa("receber", ml, null, "2026-10-19", null, { tarifa: 11.64 });
    expect(r.decisao === "enviar" && r.corpo).toMatchObject({ tarifa: 11.64, valorPago: 28.26, valorRecebido: 28.26 });
    expect(r.decisao === "enviar" && r.esperado).toEqual({ saldoAntes: 39.9, principal: 39.9, valor: 28.26, parcial: false, saldoDepois: 0 });
    // Informando o valor que entrou (28,26) com a tarifa, também quita.
    const r2 = decidirBaixa("receber", ml, null, "2026-10-19", null, { tarifa: 11.64, valor: 28.26 });
    expect(r2.decisao === "enviar" && r2.esperado.parcial).toBe(false);
  });

  it("tarifa no pagamento é recusada (o sentido dela ali não foi medido)", () => {
    expect(decidirBaixa("pagar", aberto, null, "2026-10-22", null, { tarifa: 2 }).decisao).toBe("ajuste_invalido");
  });

  it("juros no pagamento como no borderô real: 534,87 pagos quitam 520 com 14,87 de juros", () => {
    const t = { situacao: 1, valor: 520, saldo: 520, portador: { id: 1 } };
    const r = decidirBaixa("pagar", t, null, "2026-10-19", null, { juros: 14.87 });
    expect(r.decisao === "enviar" && r.corpo).toMatchObject({ juros: 14.87, valorPago: 534.87 });
    expect(r.decisao === "enviar" && r.corpo.valorRecebido).toBe(534.87);
  });

  it("valor menor que o saldo é PARCIAL, e o esperado diz quanto fica em aberto", () => {
    const r = decidirBaixa("receber", aberto, null, "2026-10-22", null, { valor: 100 });
    expect(r.decisao === "enviar" && r.corpo.valorRecebido).toBe(100);
    expect(r.decisao === "enviar" && r.esperado).toEqual({ saldoAntes: 250, principal: 100, valor: 100, parcial: true, saldoDepois: 150 });
  });

  it("parcial sobre título JÁ parcial parte do saldo, não do valor original", () => {
    const r = decidirBaixa("pagar", { situacao: 3, valor: 250, saldo: 90, portador: { id: 1 } }, null, "2026-10-22", null, { valor: 40 });
    expect(r.decisao === "enviar" && r.esperado.saldoDepois).toBe(50);
  });

  it("recusa, nunca corrige: valor acima do saldo, valor que não cobre os juros, ajuste negativo", () => {
    expect(decidirBaixa("pagar", aberto, null, "2026-10-22", null, { valor: 300 }).decisao).toBe("ajuste_invalido");
    expect(decidirBaixa("pagar", aberto, null, "2026-10-22", null, { juros: 50, valor: 40 }).decisao).toBe("ajuste_invalido");
    expect(decidirBaixa("pagar", aberto, null, "2026-10-22", null, { desconto: -1 }).decisao).toBe("ajuste_invalido");
    expect(decidirBaixa("pagar", aberto, null, "2026-10-22", null, { juros: 1.005 }).decisao).toBe("ajuste_invalido");
  });

  it("lerAjustes aceita o JSON da tela e ignora o resto", () => {
    expect(lerAjustes({ portador_id: "77", juros: "1.5", lixo: 1 })).toEqual({ portadorId: 77, juros: 1.5, multa: null, desconto: null, tarifa: null, valor: null, historico: null });
    expect(lerAjustes(undefined)).toEqual({ portadorId: null, juros: null, multa: null, desconto: null, tarifa: null, valor: null, historico: null });
  });

  it("o histórico escrito na tela vai como está; vazio usa a marca padrão", () => {
    const com = decidirBaixa("receber", aberto, null, "2026-10-22", "Ana", { historico: "  Ref. ao pedido 219 | pix  " });
    const sem = decidirBaixa("receber", aberto, null, "2026-10-22", "Ana", { historico: "   " });
    expect(com.decisao === "enviar" && com.corpo.historico).toBe("Ref. ao pedido 219 | pix");
    expect(sem.decisao === "enviar" && sem.corpo.historico).toBe("Baixa pelo CarboHub Finanças (Ana)");
    const longo = decidirBaixa("pagar", aberto, null, "2026-10-22", null, { historico: "x".repeat(2100) });
    expect(longo.decisao === "enviar" && String(longo.corpo.historico).length).toBe(2000);
  });
});

describe("conferirBaixa — o Bling ignora campo que não conhece, então se confere", () => {
  const total = { saldoAntes: 250, principal: 250, valor: 250, parcial: false, saldoDepois: 0 };
  const parcial = { saldoAntes: 250, principal: 100, valor: 100, parcial: true, saldoDepois: 150 };
  it("quitou como esperado", () => expect(conferirBaixa(total, { situacao: 2, saldo: 0 })).toBeNull());
  it("parcial como esperado", () => expect(conferirBaixa(parcial, { situacao: "3", saldo: 150 })).toBeNull());
  it("⚠️ pediu parcial e o Bling quitou tudo: divergência", () => expect(conferirBaixa(parcial, { situacao: 2, saldo: 0 })).toMatch(/inteiro/));
  it("parcial com saldo diferente do esperado", () => expect(conferirBaixa(parcial, { situacao: 3, saldo: 200 })).toMatch(/esperado/));
  it("pediu quitar e o Bling deixou saldo", () => expect(conferirBaixa(total, { situacao: 3, saldo: 10 })).toMatch(/em aberto/));
  it("continuou em aberto", () => expect(conferirBaixa(total, { situacao: 1 })).toMatch(/não ficou baixado/));
});

describe("dataDaBaixa — a data escolhida na tela", () => {
  const hoje = "2026-10-22";
  it("vazia = hoje", () => { expect(dataDaBaixa(undefined, hoje)).toBe(hoje); expect(dataDaBaixa("", hoje)).toBe(hoje); });
  it("passada vale", () => expect(dataDaBaixa("2026-10-15", hoje)).toBe("2026-10-15"));
  it("futura é RECUSADA, nunca trocada por hoje", () => expect(dataDaBaixa("2026-10-23", hoje)).toBeNull());
  it("data impossível é recusada", () => { expect(dataDaBaixa("2026-02-30", hoje)).toBeNull(); expect(dataDaBaixa("15/10/2026", hoje)).toBeNull(); });
});

describe("diaBrasilia", () => {
  it("21h de Brasília ainda é o mesmo dia (não o UTC seguinte)", () => {
    expect(diaBrasilia("2026-10-23T00:30:00Z")).toBe("2026-10-22");
  });
});

describe("idsDeBordero", () => {
  it("aceita [{id}] e [id], ignora lixo", () => {
    expect(idsDeBordero([{ id: 5 }, 7, null, { id: "x" }])).toEqual([5, 7]);
    expect(idsDeBordero(undefined)).toEqual([]);
  });
});

describe("planejarEspelho — a rodada que só lê os ABERTOS", () => {
  const loc = (situacao: string, valor = 10, saldo: number | null = null, vencimento = "2026-11-01"): LocalConta =>
    ({ situacao, valor, saldo, vencimento });
  const lis = (bling_id: number, situacao: string, valor = 10, saldo: number | null = null, vencimento = "2026-11-01"): ListadaConta =>
    ({ bling_id, situacao, valor, saldo, vencimento });

  it("⚠️ o Bling IGNOROU o filtro: plano VAZIO, nunca 'todo o resto foi pago'", () => {
    const locais = new Map([[1, loc("1")], [2, loc("1")]]);
    const p = planejarEspelho(locais, [lis(1, "1"), lis(99, "2")]);
    expect(p).toEqual({ filtroIgnorado: true, novos: [], mudaram: [], sumiram: [] });
  });

  it("novo, mudou e sumiu, cada um no seu balde", () => {
    const locais = new Map([[1, loc("1")], [2, loc("1", 10)], [3, loc("3", 10, 4)]]);
    const p = planejarEspelho(locais, [lis(1, "1"), lis(2, "1", 12), lis(4, "1")]);
    expect(p.filtroIgnorado).toBe(false);
    expect(p.novos).toEqual([4]);
    expect(p.mudaram).toEqual([2]);
    expect(p.sumiram).toEqual([3]);
  });

  it("título quitado aqui que reaparece aberto (estornado no Bling) é MUDANÇA", () => {
    const p = planejarEspelho(new Map([[5, loc("2")]]), [lis(5, "1")]);
    expect(p.mudaram).toEqual([5]);
    expect(p.sumiram).toEqual([]);
  });

  it("⚠️ saldo/vencimento ausentes na listagem NÃO contam como mudança", () => {
    const p = planejarEspelho(new Map([[1, loc("3", 10, 4)]]), [{ bling_id: 1, situacao: "3", valor: 10, saldo: null, vencimento: null }]);
    expect(p.mudaram).toEqual([]);
  });

  it("quitado aqui que não está na lista de abertos não é 'sumiu'", () => {
    const p = planejarEspelho(new Map([[1, loc("2")]]), []);
    expect(p.sumiram).toEqual([]);
  });

  it("centavo de arredondamento não é mudança", () => {
    const p = planejarEspelho(new Map([[1, loc("1", 10.001)]]), [lis(1, "1", 10)]);
    expect(p.mudaram).toEqual([]);
  });
});

import { erroDaContaNova, corpoContaPagar, dividirEmParcelas, camposNaoGuardados } from "../../../supabase/functions/_shared/blingContasRegra";

describe("conta a pagar criada pelo sistema no Bling", () => {
  const base = { contatoId: 18466371935, portadorId: 14890756828, historico: "LOCAÇÃO", numeroDocumento: null,
                 parcelas: [{ vencimento: "2026-11-16", valor: 2500 }] };

  it("o corpo segue a forma de uma conta real que o Bling aceitou (ocorrência única)", () => {
    expect(corpoContaPagar(base, 0, "2026-10-22")).toEqual({
      vencimento: "2026-11-16", valor: 2500, contato: { id: 18466371935 }, portador: { id: 14890756828 },
      historico: "LOCAÇÃO", dataEmissao: "2026-10-22", competencia: "2026-10-22", ocorrencia: { tipo: 1 },
    });
  });

  it("sem portador o campo não vai (73 contas reais não têm); número só se preenchido", () => {
    const c = corpoContaPagar({ ...base, portadorId: null, numeroDocumento: " 123 " }, 0, "2026-10-22");
    expect(c.portador).toBeUndefined();
    expect(c.numeroDocumento).toBe("123");
  });

  it("parcelada: cada parcela diz qual é no histórico", () => {
    const c = { ...base, parcelas: dividirEmParcelas(1000, 3, "2026-11-10") };
    expect(corpoContaPagar(c, 1, "2026-10-22").historico).toBe("LOCAÇÃO — parcela 2/3");
  });

  it("campos do formulário do Bling: forma, categoria, emissão, competência; vendedor só no receber", () => {
    const c = { ...base, formaPagamentoId: 77, categoriaId: 88, vendedorId: 99, emissao: "2026-10-20", competencia: "2026-10-01" };
    const pagar = corpoContaPagar(c, 0, "2026-10-22");
    expect(pagar).toMatchObject({ formaPagamento: { id: 77 }, categoria: { id: 88 }, dataEmissao: "2026-10-20", competencia: "2026-10-01" });
    expect(pagar.vendedor).toBeUndefined();
    expect(corpoContaPagar(c, 0, "2026-10-22", "receber").vendedor).toEqual({ id: 99 });
    expect(erroDaContaNova({ ...base, vendedorId: 5 }, "2026-10-22", "pagar")).toMatch(/Vendedor/);
    expect(erroDaContaNova({ ...base, contatoId: 0 }, "2026-10-22", "receber")).toMatch(/cliente/);
    expect(erroDaContaNova({ ...base, emissao: "2026-13-01" }, "2026-10-22")).toMatch(/emissão/);
  });

  it("parcelada sem histórico: cada parcela ainda diz qual é", () => {
    expect(corpoContaPagar({ ...base, historico: "", parcelas: dividirEmParcelas(100, 2, "2026-11-10") }, 1, "2026-10-22").historico).toBe("Parcela 2/2");
  });

  it("o que o Bling não guardou é dito, campo a campo", () => {
    const corpo = { formaPagamento: { id: 1 }, portador: { id: 2 }, categoria: { id: 3 } };
    expect(camposNaoGuardados(corpo, { formaPagamento: { id: 1 }, portador: { id: 2 }, categoria: { id: 0 } })).toEqual(["categoria"]);
    expect(camposNaoGuardados({ historico: "x" }, {})).toEqual([]);
  });

  it("dividir: a sobra de centavo vai na última, e a soma FECHA", () => {
    const p = dividirEmParcelas(100, 3, "2026-11-10");
    expect(p.map((x) => x.valor)).toEqual([33.33, 33.33, 33.34]);
    expect(Math.round(p.reduce((s, x) => s + x.valor, 0) * 100)).toBe(10000);
    expect(p.map((x) => x.vencimento)).toEqual(["2026-11-10", "2026-12-10", "2027-01-10"]);
  });

  it("dividir: dia 31 em mês curto vira o último dia DAQUELE mês", () => {
    expect(dividirEmParcelas(300, 3, "2027-01-31").map((x) => x.vencimento)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
  });

  it("recusa, nunca corrige: sem fornecedor, sem histórico, valor zero, data impossível, parcelas demais", () => {
    const h = "2026-10-22";
    expect(erroDaContaNova(base, h)).toBeNull();
    expect(erroDaContaNova({ ...base, contatoId: 0 }, h)).toMatch(/fornecedor/);
    // Histórico é opcional, como no Bling; só não passa de 2.000.
    expect(erroDaContaNova({ ...base, historico: "  " }, h)).toBeNull();
    expect(erroDaContaNova({ ...base, historico: "x".repeat(2001) }, h)).toMatch(/2\.000/);
    expect(erroDaContaNova({ ...base, parcelas: [{ vencimento: "2026-11-16", valor: 0 }] }, h)).toMatch(/Valor/);
    expect(erroDaContaNova({ ...base, parcelas: [{ vencimento: "2026-02-30", valor: 1 }] }, h)).toMatch(/Vencimento/);
    expect(erroDaContaNova({ ...base, parcelas: dividirEmParcelas(370, 37, "2026-11-01") }, h)).toMatch(/máximo/);
    expect(erroDaContaNova({ ...base, parcelas: [{ vencimento: "2026-11-16", valor: 1.005 }] }, h)).toMatch(/2 casas/);
  });
});

describe("censoBorderos (raio-x do ensaio)", () => {
  it("conta os campos com valor e separa exemplos com ajuste e parciais", () => {
    const r = censoBorderos([
      { titulo: 1, situacao: "2", bordero: { id: 9, historico: "Baixa pelo CarboHub Finanças (Ana)", pagamentos: [{ valorPago: 100, juros: 2.5, desconto: 0 }] } },
      { titulo: 2, situacao: "3", bordero: { id: 8, historico: "pix", pagamentos: [{ valorPago: 40, juros: 0 }] } },
      { titulo: 3, situacao: "2", bordero: { id: 7, pagamentos: [{ valorPago: 10 }] } },
    ]);
    expect(r.campos_com_valor).toEqual({ valorPago: 3, juros: 1 });
    expect(r.historicos_do_carbohub).toBe(1);
    expect(r.exemplos_com_ajuste).toHaveLength(1);
    expect(r.exemplos_parcial).toHaveLength(1);
    expect(r.chaves_dos_pagamentos.juros).toBe(2);
  });
  it("último borderô = o maior id, aceitando objeto ou número", () => {
    expect(ultimoBordero([{ id: 5 }, { id: 12 }, 3])).toBe(12);
    expect(ultimoBordero(null)).toBeNull();
  });
});

describe("planejarReleitura — o que o espelho relê em cada rodada", () => {
  const AGORA = "2026-12-22T15:00:00.000Z";
  const INICIO = "2026-12-22T14:59:00.000Z";
  const ha = (min: number) => new Date(new Date(AGORA).getTime() - min * 60000).toISOString();
  const l = (id: number, situacao: string | null, detalheHaMin: number | null, x: Partial<LinhaEspelho> = {}): LinhaEspelho => ({
    bling_id: id, situacao, detalhe_em: detalheHaMin == null ? null : ha(detalheHaMin), visto_em: AGORA, data_pagamento: null, ...x,
  });
  const base = { urgentes: [] as number[], listagemCompleta: true, inicioDaListagem: INICIO, agora: AGORA, teto: 80 };

  it("ordem: urgente, nunca detalhado, não visto, quitado sem data, e só então o rodízio", () => {
    const linhas = [
      l(1, "1", 600), l(2, "2", 60, { data_pagamento: null }), l(3, "1", 45, { visto_em: ha(30) }),
      l(4, "1", null), l(5, "2", 800, { data_pagamento: "2026-12-01" }), l(6, "1", 40),
    ];
    const p = planejarReleitura({ ...base, linhas, urgentes: [6] });
    expect(p.fila).toEqual([6, 4, 3, 2, 1, 5]);
    expect(p.naoVistos).toEqual([3]);
    expect(p.suspeita).toBe(false);
  });

  it("título em aberto relido há menos de 30 min e quitado há menos de 12 h ficam de fora", () => {
    const linhas = [l(1, "1", 10), l(2, "1", 31), l(3, "2", 11 * 60, { data_pagamento: "2026-12-01" }), l(4, "2", 13 * 60, { data_pagamento: "2026-12-01" })];
    expect(planejarReleitura({ ...base, linhas }).fila).toEqual([2, 4]);
  });

  it("segunda baixa parcial: a situação continua 3 e mesmo assim o título volta à fila", () => {
    const linhas = [l(1, "3", 45, { data_pagamento: "2026-12-10" })];
    expect(planejarReleitura({ ...base, linhas }).fila).toEqual([1]);
  });

  it("muitos em aberto não deixam o histórico quitado sem releitura (cota de 70/30)", () => {
    const linhas = [
      ...Array.from({ length: 50 }, (_, i) => l(100 + i, "1", 120 + i)),
      ...Array.from({ length: 50 }, (_, i) => l(500 + i, "2", 20 * 60 + i, { data_pagamento: "2026-11-01" })),
    ];
    const p = planejarReleitura({ ...base, linhas, teto: 10 });
    expect(p.fila).toHaveLength(10);
    expect(p.fila.filter((id) => id < 500)).toHaveLength(7);
    expect(p.fila.filter((id) => id >= 500)).toHaveLength(3);
    // do detalhe mais antigo para o mais novo
    expect(p.fila.slice(0, 3)).toEqual([149, 148, 147]);
  });

  it("a cota que sobra de um grupo vai para o outro", () => {
    const linhas = [l(1, "1", 60), ...Array.from({ length: 9 }, (_, i) => l(500 + i, "2", 20 * 60 + i, { data_pagamento: "2026-11-01" }))];
    expect(planejarReleitura({ ...base, linhas, teto: 6 }).fila).toHaveLength(6);
  });

  it("listagem cortada não acusa ninguém de ter sumido", () => {
    const linhas = [l(1, "1", 10, { visto_em: ha(600) })];
    const p = planejarReleitura({ ...base, linhas, listagemCompleta: false });
    expect(p.naoVistos).toEqual([]);
    expect(p.fila).toEqual([]);
  });

  it("excluído no Bling não volta à fila", () => {
    const linhas = [l(1, "excluido", 9000, { visto_em: ha(9000) })];
    const p = planejarReleitura({ ...base, linhas });
    expect(p.fila).toEqual([]);
    expect(p.naoVistos).toEqual([]);
  });

  it("muita coisa fora da listagem vira suspeita, e só 15 são conferidos por rodada", () => {
    const linhas = Array.from({ length: 100 }, (_, i) => l(i + 1, "2", 60, { visto_em: ha(500), data_pagamento: "2026-11-01" }));
    const p = planejarReleitura({ ...base, linhas });
    expect(p.suspeita).toBe(true);
    expect(p.naoVistos).toHaveLength(100);
    expect(p.fila).toHaveLength(15);
  });

  it("nunca passa do teto, nem com urgentes demais", () => {
    const p = planejarReleitura({ ...base, linhas: [], urgentes: Array.from({ length: 200 }, (_, i) => i + 1), teto: 80 });
    expect(p.fila).toHaveLength(80);
  });
});

describe("baixaDoBordero — a data e os valores da baixa", () => {
  it("borderô de um título só: a linha é dele", () => {
    const bo = { id: 9, data: "2026-12-05", pagamentos: [{ contato: { id: 1 }, numeroDocumento: "A1", valorPago: 28.26, juros: 0, desconto: 0, acrescimo: 0, tarifa: 11.64 }] };
    expect(baixaDoBordero(bo, { numero: "outro" })).toEqual({ id: 9, data: "2026-12-05", valorPago: 28.26, juros: 0, desconto: 0, acrescimo: 0, tarifa: 11.64 });
  });

  it("borderô de vários títulos: só a linha que casa pelo número do documento", () => {
    const bo = { id: 9, data: "2026-12-05", pagamentos: [
      { contato: { id: 1 }, numeroDocumento: "A1", valorPago: 10 },
      { contato: { id: 2 }, numeroDocumento: "B2", valorPago: 20 },
    ] };
    expect(baixaDoBordero(bo, { numero: "B2" }).valorPago).toBe(20);
  });

  it("número repetido desempata pelo contato; sem casamento único, só a data vale", () => {
    const bo = { id: 9, data: "2026-12-05", pagamentos: [
      { contato: { id: 1 }, numeroDocumento: "X", valorPago: 10 },
      { contato: { id: 2 }, numeroDocumento: "X", valorPago: 20 },
    ] };
    expect(baixaDoBordero(bo, { numero: "X", contato_id: 2 }).valorPago).toBe(20);
    const semPar = baixaDoBordero(bo, { numero: "X" });
    expect(semPar.valorPago).toBeNull();
    expect(semPar.data).toBe("2026-12-05");
    expect(baixaDoBordero(bo, { numero: null }).valorPago).toBeNull();
  });

  it("data inválida ou zerada vira nula", () => {
    expect(baixaDoBordero({ id: 1, data: "0000-00-00", pagamentos: [] }, {}).data).toBeNull();
    expect(baixaDoBordero({}, {}).data).toBeNull();
    expect(baixaDoBordero(null, {}).id).toBeNull();
  });
});
