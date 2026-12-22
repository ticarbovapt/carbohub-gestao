import { describe, it, expect } from "vitest";
import {
  canalDaOrigem, csatDeAntes, diaDeComparacao, esperaCurta, esperandoPorCanal, estadoDaFila, hojeNoAtendimento, mensagensPorHora,
  minutosDeEspera, periodoDoCsat, primeiroNome, rotuloDoPrazo,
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

describe("projeção · atendimento: hoje", () => {
  const pessoa = (chave: string, x: Record<string, unknown>) => ({
    chave, nome: chave, avatar_url: null, papel: "atendente" as const, na_equipe: true,
    respondidas: 0, dentro_meta: 0, tmr_mediana: null, tmr_util_mediana: null, mensagens: 0, falharam: 0, conversas: 0,
    primeira_hora: null, ultima_hora: null, resolvidas: 0, mkt_ml: 0, mkt_shopee: 0, por_hora: {}, por_numero: [], ...x,
  });
  const num = (id: string, celula: boolean, pedem: number, aguardando: number) => ({ id, rotulo: id, celula, pedem, respondidas: 0, aguardando, mensagens: 0 });
  const base = { gerado_em: "", de: "2026-12-22", ate: "2026-12-22", config: { meta_resposta_min: 15, hora_inicio: "08:00", hora_fim: "17:00" }, numeros: [] as ReturnType<typeof num>[] };

  it("soma WhatsApp e marketplace; o prazo é só do WhatsApp", () => {
    const h = hojeNoAtendimento({ ...base, numeros: [num("sac", true, 34, 3), num("disparos", false, 21, 5)], pessoas: [
      pessoa("a", { respondidas: 20, dentro_meta: 15, resolvidas: 12, mkt_ml: 3, mkt_shopee: 1, mensagens: 70, tmr_mediana: 12, tmr_util_mediana: 9 }),
      pessoa("b", { respondidas: 10, dentro_meta: 9, resolvidas: 4, mensagens: 30, tmr_mediana: 20 }),
    ] });
    expect(h.respondidas).toBe(34);
    expect(h.marketplace).toBe(4);
    expect(h.resolvidas).toBe(16);
    expect(h.mensagens).toBe(100);
    expect(h.noPrazo).toBe(80); // 24 de 30
    expect(h.metaMin).toBe(15);
    // só os números da célula contam em "pediram resposta"
    expect(h.pediram).toBe(34);
    expect(h.aguardando).toBe(3);
    // o tempo da pessoa é o útil; sem ele, o corrido
    expect(h.porPessoa.a).toEqual({ respondidas: 24, resolvidas: 12, mensagens: 70, tempo: 9 });
    expect(h.porPessoa.b.tempo).toBe(20);
  });
  it("dia sem resposta: zero, e o prazo não vira 0% nem 100%", () => {
    const h = hojeNoAtendimento({ ...base, pessoas: [pessoa("a", {})] });
    expect(h.respondidas).toBe(0);
    expect(h.noPrazo).toBeNull();
    // sem número marcado como da célula, "pediram" não é zero: não há medida
    expect(h.pediram).toBeNull();
    expect(hojeNoAtendimento(null)).toMatchObject({ respondidas: 0, resolvidas: 0, noPrazo: null, metaMin: null, pediram: null });
  });
  it("o dia de comparação é o dia útil anterior", () => {
    expect(diaDeComparacao("2026-12-22")).toEqual({ dia: "2026-12-21", rotulo: "ontem" }); // terça
    expect(diaDeComparacao("2026-12-21")).toEqual({ dia: "2026-12-18", rotulo: "sexta" }); // segunda
    expect(diaDeComparacao("2026-12-20")).toEqual({ dia: "2026-12-18", rotulo: "sexta" }); // domingo
    expect(diaDeComparacao("2027-01-01")).toEqual({ dia: "2026-12-31", rotulo: "ontem" });
  });
  it("mensagens por hora: hoje contra o dia de comparação, na mesma faixa", () => {
    const h = { ...base, pessoas: [pessoa("a", { por_hora: { 8: 4, 9: 6 } }), pessoa("b", { por_hora: { 9: 1 } })] };
    const o = { ...base, pessoas: [pessoa("a", { por_hora: { 9: 5, 18: 2 } })] };
    const p = mensagensPorHora(h, o);
    expect(p[0]).toEqual({ hora: 8, rotulo: "8h", hoje: 4, antes: 0 });
    expect(p[1]).toEqual({ hora: 9, rotulo: "9h", hoje: 7, antes: 5 });
    // a faixa alarga até onde houve envio no outro dia (18h), além do horário (até 16h)
    expect(p[p.length - 1]).toEqual({ hora: 18, rotulo: "18h", hoje: 0, antes: 2 });
    expect(mensagensPorHora(h, null)[0].antes).toBeNull();
    expect(mensagensPorHora(null, o)).toEqual([]);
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
