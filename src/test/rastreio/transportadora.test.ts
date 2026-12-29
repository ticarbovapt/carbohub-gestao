import { describe, expect, it } from "vitest";
import {
  chaveDoTitulo, classificar, dataPrevista, interpretar, tipoDoCodigo, type EventoMR,
} from "../../../supabase/functions/_shared/rastreioTransportadora";
import DICIONARIO from "./dicionario.json";

const ev = (dia: string, id: number, title = "", flag?: string): EventoMR =>
  ({ createdAt: `2026-12-${dia}T12:00:00.000Z`, translatedEventId: id, title, flag });

describe("tipoDoCodigo", () => {
  it("reconhece pelo formato", () => {
    expect(tipoDoCodigo("888030012345678")).toBe("jet");
    expect(tipoDoCodigo("aa123456789br")).toBe("correios");
    expect(tipoDoCodigo("ME26ABCDEF123BR")).toBe("melhorenvio");
    expect(tipoDoCodigo("LGI-AB123456789CD")).toBe("loggi");
  });
  it("só números: quem desempata é a transportadora", () => {
    expect(tipoDoCodigo("10081234567890", "Jadlog")).toBe("jadlog");
    expect(tipoDoCodigo("123456789012", "J&T Express")).toBe("jet");
    expect(tipoDoCodigo("123456789012", null)).toBe("jadlog");
  });
  it("não inventa tipo", () => {
    expect(tipoDoCodigo("", "Jadlog")).toBeNull();
    expect(tipoDoCodigo("XYZ", null)).toBeNull();
  });
});

describe("interpretar", () => {
  it("sem evento útil é sem_eventos", () => {
    expect(interpretar([]).situacao).toBe("sem_eventos");
    expect(interpretar([ev("01", 1, "Rastreio adicionado")]).situacao).toBe("sem_eventos");
    expect(interpretar(null).n_eventos).toBe(0);
  });
  it("aguardando postagem não é coleta", () => {
    const r = interpretar([ev("01", 1), ev("02", 31, "Aguardando postagem")]);
    expect(r.situacao).toBe("aguardando_coleta");
    expect(r.coletado_em).toBeNull();
    expect(r.problema).toBeNull();
  });
  it("coletado pela transportadora conta como postado (o bug do 'Nunca postado')", () => {
    const r = interpretar([ev("02", 31), ev("11", 33, "Seu pacote foi coletado pela transportadora")]);
    expect(r.situacao).toBe("em_transito");
    expect(r.coletado_em).toBe("2026-12-11T12:00:00.000Z");
  });
  it("entregue", () => {
    const r = interpretar([ev("11", 33), ev("12", 82), ev("15", 15), ev("16", 23, "Seu pacote foi entregue")]);
    expect(r.situacao).toBe("entregue");
    expect(r.entregue_em).toBe("2026-12-16T12:00:00.000Z");
    expect(r.problema).toBeNull();
  });
  it("avariado FICA mesmo com aviso de entregue (antes ou depois)", () => {
    const a = interpretar([ev("11", 33), ev("14", 58, "Seu pacote foi avariado"), ev("16", 23)]);
    expect(a.problema).toBe("avaria");
    expect(a.situacao).toBe("entregue");
    const b = interpretar([ev("11", 33), ev("16", 23), ev("17", 58, "Seu pacote foi avariado")]);
    expect(b.problema).toBe("avaria");
    expect(b.problema_titulo).toBe("Seu pacote foi avariado");
  });
  it("extravio cai se o pacote for entregue depois", () => {
    const r = interpretar([ev("11", 33), ev("13", 29, "Seu pacote foi extraviado"), ev("18", 23)]);
    expect(r.problema).toBeNull();
    expect(r.situacao).toBe("entregue");
  });
  it("'será devolvido' vem com flag POSTED e é devolução", () => {
    const r = interpretar([ev("11", 33), ev("14", 27, "Seu pacote será devolvido", "POSTED")]);
    expect(r.situacao).toBe("devolucao");
    expect(r.problema).toBe("devolucao");
  });
  it("'devolvido ao remetente' vem com flag DELIVERED e NÃO é entrega", () => {
    const r = interpretar([ev("11", 33), ev("20", 20, "Pacote devolvido ao remetente", "DELIVERED")]);
    expect(r.situacao).toBe("devolucao");
    expect(r.entregue_em).toBeNull();
  });
  it("devolução depois de entregue desfaz a entrega", () => {
    const r = interpretar([ev("11", 33), ev("16", 23), ev("18", 28, "Seu pacote saiu para devolução ao remetente")]);
    expect(r.situacao).toBe("devolucao");
    expect(r.entregue_em).toBeNull();
  });
  it("'desconsidere a informação anterior' apaga o evento de antes", () => {
    const r = interpretar([ev("11", 33), ev("13", 29, "extraviado"), ev("14", 30), ev("15", 82)]);
    expect(r.problema).toBeNull();
    expect(r.situacao).toBe("em_transito");
  });
  it("problema de coleta só vale enquanto não coletou", () => {
    expect(interpretar([ev("02", 31), ev("05", 70, "Não foi possível coletar seu pacote")]).problema).toBe("coleta");
    expect(interpretar([ev("02", 31), ev("05", 70), ev("06", 33)]).problema).toBeNull();
    expect(interpretar([ev("02", 31), ev("09", 110, "A etiqueta de postagem expirou")]).problema).toBe("etiqueta_expirada");
  });
  it("tentativa de entrega: só a terceira vira problema", () => {
    const duas = interpretar([ev("11", 33), ev("15", 79), ev("16", 17)]);
    expect(duas.situacao).toBe("tentativa_falhou");
    expect(duas.problema).toBeNull();
    const tres = interpretar([ev("11", 33), ev("15", 79), ev("16", 17), ev("17", 19, "A entrega não pôde ser efetuada")]);
    expect(tres.problema).toBe("entrega_falhou");
    expect(interpretar([ev("11", 33), ev("15", 79), ev("16", 17), ev("17", 19), ev("18", 23)]).problema).toBeNull();
  });
  it("evento sem tradução: a palavra só acusa problema", () => {
    expect(classificar({ translatedEventId: 999, title: "Mercadoria AVARIADA no transporte" })).toEqual({ problema: "avaria" });
    expect(classificar({ translatedEventId: 999, title: "Objeto entregue ao destinatário" })).toBe("incerto");
    expect(classificar({ translatedEventId: 999, title: "" })).toBe("nada");
  });
  it("evento sem tradução conta como atividade, mas não prova coleta", () => {
    const r = interpretar([ev("02", 31), ev("09", 999, "Etiqueta gerada pelo remetente")]);
    expect(r.coletado_em).toBeNull();
    expect(r.situacao).toBe("aguardando_coleta");
    expect(r.ultimo_titulo).toBe("Etiqueta gerada pelo remetente");
  });
  it("ID desconhecido cai na flag", () => {
    expect(classificar({ translatedEventId: 4321, flag: "DELIVERED", title: "x" })).toBe("entregue");
    expect(classificar({ translatedEventId: 4321, flag: "BADMOVEMENT", title: "x" })).toEqual({ problema: "outro" });
  });
  it("o último evento e a ordem dos eventos", () => {
    const r = interpretar([
      { createdAt: "2026-12-15T10:00:00Z", translatedEventId: 82, title: "Em movimentação", location: { city: "Cajamar", state: "SP" } },
      ev("11", 33, "Coletado"),
    ]);
    expect(r.ultimo_titulo).toBe("Em movimentação");
    expect(r.ultimo_local).toBe("Cajamar/SP");
    expect(r.eventos[0].titulo).toBe("Em movimentação");
    expect(r.n_eventos).toBe(2);
  });
  it("data inválida é ignorada", () => {
    expect(interpretar([{ createdAt: "ontem", translatedEventId: 23 }]).situacao).toBe("sem_eventos");
  });
});

describe("dataPrevista", () => {
  it("dia puro fica; instante vira o dia de Brasília", () => {
    expect(dataPrevista("2026-12-30")).toBe("2026-12-30");
    expect(dataPrevista("2026-12-31T02:00:00.000Z")).toBe("2026-12-30");
    expect(dataPrevista("")).toBeNull();
    expect(dataPrevista("xx")).toBeNull();
  });
});

// O Melhor Rastreio nem sempre manda o número do evento (29/12/2026: 136
// pedidos com "coletado pela transportadora" lidos como "aguardando coleta").
describe("evento sem o número do dicionário", () => {
  const semId = (dia: string, title: string, flag: string, id: number | null = null): EventoMR =>
    ({ createdAt: `2026-12-${dia}T12:00:00.000Z`, translatedEventId: id, title, flag });

  it("coletado pela transportadora, sem número, conta como coleta", () => {
    for (const id of [null, 0, 999, 4321]) {
      const r = interpretar([
        semId("20", "Aguardando postagem", "POSTING", 31),
        semId("24", "Seu pacote foi coletado pela transportadora", "POSTING", id),
      ]);
      expect(r.situacao, `id ${id}`).toBe("em_transito");
      expect(r.coletado_em, `id ${id}`).toBe("2026-12-24T12:00:00.000Z");
    }
  });
  it("recebido no Ponto, sem número, também saiu do CD", () => {
    const r = interpretar([semId("29", "Seu pacote foi recebido no Ponto", "POSTING")]);
    expect(r.situacao).toBe("em_transito");
    expect(r.coletado_em).toBe("2026-12-29T12:00:00.000Z");
  });
  it("aguardando postagem, sem número, continua não sendo coleta", () => {
    const r = interpretar([semId("20", "Aguardando postagem", "POSTING")]);
    expect(r.situacao).toBe("aguardando_coleta");
    expect(r.coletado_em).toBeNull();
  });
  it("só o título inteiro vale: trecho de texto não prova coleta nem entrega", () => {
    expect(classificar(semId("20", "Coletado", "POSTING"))).toBe("pre");
    expect(classificar(semId("20", "Seu pacote foi coletado pela transportadora ontem", "POSTING"))).toBe("pre");
    expect(classificar(semId("20", "Pacote entregue", "", 999))).toBe("incerto");
  });
  it("caixa, acento e pontuação do título não importam", () => {
    expect(classificar(semId("20", "  SEU PACOTE FOI COLETADO PELA TRANSPORTADORA. ", "POSTING"))).toBe("coletado");
    expect(chaveDoTitulo("A entrega não pôde ser efetuada!")).toBe("a entrega nao pode ser efetuada");
  });
  it("o número, quando vem e é conhecido, continua mandando", () => {
    // 31 = aguardando postagem, mesmo que o título diga outra coisa.
    expect(classificar(semId("20", "Seu pacote foi coletado pela transportadora", "POSTING", 31))).toBe("pre");
  });
  it("todo título do dicionário, sem número, lê igual ao número dele", () => {
    const lista = DICIONARIO as { referenceId: number; title: string; flag: string }[];
    expect(lista.length).toBeGreaterThan(130);
    for (const d of lista) {
      // 999 e os eventos de teste deles ficam fora da leitura pelo título.
      if ([999, 125, 127, 128].includes(d.referenceId)) continue;
      const comId = classificar({ translatedEventId: d.referenceId, title: d.title, flag: d.flag });
      const sem = classificar({ translatedEventId: null, title: d.title, flag: d.flag });
      expect(sem, `${d.referenceId} ${d.title}`).toEqual(comId);
    }
  });
  it("evento sem tradução com o texto na descrição continua lido pela palavra", () => {
    const e = { translatedEventId: 999, title: "Este evento ainda não está traduzido", flag: "INFO" };
    expect(classificar({ ...e, description: "Objeto avariado na unidade" })).toEqual({ problema: "avaria" });
    expect(classificar({ ...e, description: "Objeto em rota" })).toBe("incerto");
  });
});
