import { describe, it, expect } from "vitest";
import {
  canalDaOrigem, csatDeAntes, esperaCurta, esperandoPorCanal, estadoDaFila, fraseDeEstado, horasDoDia, maisProcurados,
  minutosDeEspera, pctNoPrazo, periodoDoCsat, periodosDasReclamacoes, prazosDoMarketplace, primeiroNome, reclamacoesComVariacao,
  rotuloDoDiaAntes, rotuloDoPrazo, saldoDoDia, situacaoDaMeta,
} from "../../../apps/admin/src/lib/projecaoAtendimento";

const AGORA = Date.parse("2026-12-22T15:00:00Z");
const ha = (min: number) => new Date(AGORA - min * 60000).toISOString();
const item = (ref: string, min: number | null, risco = false) => ({
  origem: "whatsapp" as const, ref, nome: "Maria da Silva", onde: "CarboZé SAC", texto: "mensagem",
  espera_desde: min == null ? null : ha(min), responsavel: null, responsavel_nome: null, risco, prazo: null,
});

describe("projeção · atendimento: a espera", () => {
  it("diz a espera curta, como a tela Ao vivo", () => {
    expect(esperaCurta(ha(12), AGORA)).toBe("12 min");
    expect(esperaCurta(ha(60), AGORA)).toBe("1 h");
    expect(esperaCurta(ha(130), AGORA)).toBe("2 h 10");
    expect(esperaCurta(ha(60 * 28), AGORA)).toBe("1 d 4 h");
    expect(esperaCurta(null, AGORA)).toBe("—");
    expect(esperaCurta("ontem", AGORA)).toBe("—");
    // relógio da TV atrás do servidor: nunca negativo
    expect(esperaCurta(new Date(AGORA + 90_000).toISOString(), AGORA)).toBe("0 min");
  });
  it("minutos de espera e o rótulo do prazo", () => {
    expect(minutosDeEspera(ha(45), AGORA)).toBe(45);
    expect(minutosDeEspera(null, AGORA)).toBe(0);
    expect(rotuloDoPrazo(30)).toBe("30 min");
    expect(rotuloDoPrazo(120)).toBe("2 h");
    expect(rotuloDoPrazo(90)).toBe("90 min");
  });
  it("divide quem espera por canal, e só quando a fila veio inteira", () => {
    expect(canalDaOrigem("whatsapp")).toBe("whatsapp");
    expect(canalDaOrigem("ml_reclamacao")).toBe("ml");
    expect(canalDaOrigem("ml_conversa")).toBe("ml");
    expect(canalDaOrigem("shopee_devolucao")).toBe("shopee");
    expect(canalDaOrigem("shopee_conversa")).toBe("shopee");
    const fila = [item("a", 1), { ...item("b", 2), origem: "ml_conversa" as const }, { ...item("c", 3), origem: "shopee_conversa" as const }, item("d", 4)];
    expect(esperandoPorCanal(fila, 4)).toEqual({ canais: { whatsapp: 2, ml: 1, shopee: 1 }, completo: true });
    expect(esperandoPorCanal(fila, 40).completo).toBe(false);
    expect(esperandoPorCanal([], 0)).toEqual({ canais: { whatsapp: 0, ml: 0, shopee: 0 }, completo: true });
  });
});

describe("projeção · atendimento: o que vai para a TV", () => {
  it("só o primeiro nome do cliente", () => {
    expect(primeiroNome("Maria da Silva")).toBe("Maria");
    expect(primeiroNome("  joão ")).toBe("joão");
    expect(primeiroNome(null)).toBe("Cliente");
    expect(primeiroNome("")).toBe("Cliente");
  });
  it("a cor do número: risco vence atraso, que vence em dia", () => {
    expect(estadoDaFila({ esperando: 0, acima: 0, risco: 0 })).toBe("vazia");
    expect(estadoDaFila({ esperando: 3, acima: 0, risco: 0 })).toBe("em_dia");
    expect(estadoDaFila({ esperando: 3, acima: 1, risco: 0 })).toBe("atrasada");
    expect(estadoDaFila({ esperando: 3, acima: 1, risco: 1 })).toBe("risco");
  });
});

describe("projeção · atendimento: a frase do topo", () => {
  it("risco vence atraso, que vence em dia", () => {
    expect(fraseDeEstado({ esperando: 0, acima: 0, risco: 0 }, 30)).toMatchObject({ estado: "vazia", titulo: "Ninguém esperando" });
    expect(fraseDeEstado({ esperando: 4, acima: 0, risco: 0 }, 30)).toEqual({ estado: "em_dia", titulo: "Tudo em dia", detalhe: "4 clientes esperando, dentro do prazo de 30 min" });
    expect(fraseDeEstado({ esperando: 1, acima: 0, risco: 0 }, 120).detalhe).toBe("1 cliente esperando, dentro do prazo de 2 h");
    expect(fraseDeEstado({ esperando: 5, acima: 3, risco: 0 }, 30)).toEqual({ estado: "atrasada", titulo: "3 clientes além do prazo", detalhe: "esperando há mais de 30 min de atendimento" });
    expect(fraseDeEstado({ esperando: 5, acima: 1, risco: 0 }, 30).titulo).toBe("1 cliente além do prazo");
    expect(fraseDeEstado({ esperando: 5, acima: 2, risco: 1 }, 30)).toEqual({ estado: "risco", titulo: "1 conversa com risco", detalhe: "2 clientes além do prazo de 30 min" });
    expect(fraseDeEstado({ esperando: 5, acima: 0, risco: 2 }, 30)).toMatchObject({ titulo: "2 conversas com risco", detalhe: "5 esperando resposta" });
  });
});

describe("projeção · atendimento: prazos do marketplace", () => {
  it("conta o vencido e o que vence hoje, no dia de Brasília", () => {
    const agora = Date.parse("2026-12-23T15:00:00Z"); // 12h em Brasília
    const r = prazosDoMarketplace([
      { prazo: "2026-12-23T14:00:00Z" },       // venceu há 1 h
      { prazo: "2026-12-23T20:00:00Z" },       // 17h de hoje
      { prazo: "2026-12-24T02:30:00Z" },       // 23h30 de hoje em Brasília
      { prazo: "2026-12-24T04:00:00Z" },       // 1h de amanhã
      { prazo: null }, { prazo: "lixo" },
    ], agora);
    expect(r).toEqual({ vencidos: 1, vencemHoje: 2 });
    expect(prazosDoMarketplace([], agora)).toEqual({ vencidos: 0, vencemHoje: 0 });
  });
});

describe("projeção · atendimento: o dia", () => {
  it("no prazo divide pela base; sem base não há percentual", () => {
    expect(pctNoPrazo(1, 4)).toBe(25);
    expect(pctNoPrazo(9, 10)).toBe(90);
    expect(pctNoPrazo(0, 3)).toBe(0);
    expect(pctNoPrazo(0, 0)).toBeNull();
    expect(pctNoPrazo(null, null)).toBeNull();
  });
  it("contra a meta: bateu, perto (até 10 pontos) ou abaixo", () => {
    expect(situacaoDaMeta(92, 90)).toBe("ok");
    expect(situacaoDaMeta(90, 90)).toBe("ok");
    expect(situacaoDaMeta(80, 90)).toBe("perto");
    expect(situacaoDaMeta(79, 90)).toBe("abaixo");
    expect(situacaoDaMeta(null, 90)).toBeNull();
  });
  it("o dia de comparação: ontem, ou o dia da semana", () => {
    expect(rotuloDoDiaAntes("2026-12-23", "2026-12-22")).toBe("ontem");
    expect(rotuloDoDiaAntes("2026-12-21", "2026-12-18")).toBe("sexta"); // segunda
    expect(rotuloDoDiaAntes("2027-01-01", "2026-12-31")).toBe("ontem");
    expect(rotuloDoDiaAntes("2026-12-28", "2026-12-23")).toBe("quarta");
  });
  const cfg = { hora_inicio: "08:00:00", hora_fim: "18:00:00", dias: [1, 2, 3, 4, 5], meta_resposta_min: 15, meta_sla_pct: 90, meta_taxa_resposta_pct: 95 };
  const hora = (h: number, c: number, r: number) => ({ hora: h, chegaram: c, respondidas: r, chegaram_antes: 0, respondidas_antes: 0 });
  it("as horas: o horário de atendimento, e a hora que não chegou vai sem valor", () => {
    const p = horasDoDia({ config: cfg, horas: [hora(8, 2, 2), hora(9, 1, 0), hora(10, 0, 1)] }, 10);
    expect(p[0]).toEqual({ hora: 8, rotulo: "8h", chegaram: 2, respondidas: 2 });
    expect(p[2]).toEqual({ hora: 10, rotulo: "10h", chegaram: 0, respondidas: 1 });
    expect(p[3]).toEqual({ hora: 11, rotulo: "11h", chegaram: null, respondidas: null });
    // 18:00 fecha a hora das 17h
    expect(p[p.length - 1].hora).toBe(17);
    expect(p).toHaveLength(10);
  });
  it("as horas alargam até onde houve movimento fora do horário", () => {
    const p = horasDoDia({ config: cfg, horas: [hora(6, 1, 0), hora(20, 0, 2)] }, 21);
    expect(p[0].hora).toBe(6);
    expect(p[p.length - 1]).toEqual({ hora: 20, rotulo: "20h", chegaram: 0, respondidas: 2 });
    expect(horasDoDia({ config: { ...cfg, hora_fim: "18:30:00" }, horas: [] }, 23).at(-1)?.hora).toBe(18);
    expect(horasDoDia(null, 10)).toEqual([]);
  });
  it("o saldo do dia: chegaram menos respondidas", () => {
    expect(saldoDoDia({ pediram: 12, respostas: 9 })).toBe(3);
    expect(saldoDoDia({ pediram: 5, respostas: 8 })).toBe(-3);
    expect(saldoDoDia(null)).toBeNull();
  });
});

describe("projeção · atendimento: reclamações por assunto", () => {
  const a = (codigo: string, clientes: number, pedidos = clientes, com_caso = 0) => ({ codigo, rotulo: `cadastro ${codigo}`, clientes, pedidos, com_caso });
  const rec = (por_assunto: ReturnType<typeof a>[]) => ({ clientes: 0, pedidos: 0, com_caso: 0, sem_caso_total: 0, ameacas: 0, por_assunto });
  it("da maior para a menor, com o período anterior e os pedidos sem caso", () => {
    const l = reclamacoesComVariacao(rec([a("avaria", 3, 3, 3), a("atraso", 12, 10, 4), a("xpto", 1)]), rec([a("atraso", 7), a("avaria", 5)]));
    expect(l.map((x) => x.codigo)).toEqual(["atraso", "avaria", "xpto"]);
    expect(l[0]).toEqual({ codigo: "atraso", rotulo: "Atraso na entrega", clientes: 12, antes: 7, semCaso: 6 });
    expect(l[1]).toMatchObject({ clientes: 3, antes: 5, semCaso: 0 });
    // assunto sem nome curto usa o do cadastro; não existia antes = zero
    expect(l[2]).toMatchObject({ rotulo: "cadastro xpto", antes: 0 });
  });
  it("assunto que só existiu antes aparece com zero; sem a leitura de antes não há comparação", () => {
    const l = reclamacoesComVariacao(rec([a("atraso", 2)]), rec([a("entrega_falhou", 4)]));
    expect(l).toHaveLength(2);
    expect(l[1]).toEqual({ codigo: "entrega_falhou", rotulo: "Consta entregue e não recebeu", clientes: 0, antes: 4, semCaso: 0 });
    expect(reclamacoesComVariacao(rec([a("atraso", 2)]), null)[0].antes).toBeNull();
    expect(reclamacoesComVariacao(null, null)).toEqual([]);
  });
  it("o que mais procuram: sem o Outro e sem os zerados", () => {
    expect(maisProcurados([{ rotulo: "Onde está meu pedido", total: 87 }, { rotulo: "Outro", total: 78 }, { rotulo: "Quer comprar", total: 60 }, { rotulo: "Dúvida", total: 32 }, { rotulo: "Troca", total: 0 }], 3))
      .toEqual([{ rotulo: "Onde está meu pedido", total: 87 }, { rotulo: "Quer comprar", total: 60 }, { rotulo: "Dúvida", total: 32 }]);
    expect(maisProcurados(null)).toEqual([]);
  });
  it("os dois períodos de 7 dias", () => {
    expect(periodosDasReclamacoes("2026-12-23")).toEqual({ atual: { de: "2026-12-17", ate: "2026-12-23" }, antes: { de: "2026-12-10", ate: "2026-12-16" } });
    expect(periodosDasReclamacoes("2027-01-03").antes).toEqual({ de: "2026-12-21", ate: "2026-12-27" });
  });
});

describe("projeção · atendimento: a satisfação de antes", () => {
  const k = (respondidos: number, satisfeitos: number) => ({ enviados: 10, falharam: 0, respondidos, satisfeitos, insatisfeitos: 0, media: 4 });
  it("só existe quando houve resposta no período anterior", () => {
    expect(csatDeAntes(k(20, 18))).toBe(90);
    expect(csatDeAntes(k(0, 0))).toBeNull();
    expect(csatDeAntes(undefined)).toBeNull();
  });
});

describe("projeção · atendimento: o período do CSAT", () => {
  it("os últimos 30 dias, com hoje", () => {
    expect(periodoDoCsat("2026-12-22")).toEqual({ de: "2026-11-23", ate: "2026-12-22" });
    expect(periodoDoCsat("2027-01-05")).toEqual({ de: "2026-12-07", ate: "2027-01-05" });
    expect(periodoDoCsat("2026-03-01", 1)).toEqual({ de: "2026-03-01", ate: "2026-03-01" });
  });
});
