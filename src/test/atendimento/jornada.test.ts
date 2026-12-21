// Jornada da equipe de atendimento (migração 20261291): as regras puras da
// leitura do Admin (`apps/admin/src/lib/jornadaAtendimento.ts`).
import { describe, expect, it } from "vitest";
import {
  diaCurto, diaMenos, horaBr, jornadaDeHoje, pctComApp, porPessoa, temJornada, totalDaJornada,
  type JornadaEquipe, type JornadaLinha,
} from "../../../apps/admin/src/lib/jornadaAtendimento";

const linha = (x: Partial<JornadaLinha>): JornadaLinha => ({
  user_id: "a", nome: "Ana", dia: "2026-12-21", ausencia: null,
  escala_inicio: "08:00", escala_fim: "17:00", medida: true, parcial: false,
  prevista_min: 540, decorrida_min: 540, online_min: 470, sem_app_min: 70, online_fora_min: 30,
  entrou: "2026-12-21T11:10:00Z", saiu: "2026-12-21T20:30:00Z", online_agora: false,
  enviadas_dentro: 4, enviadas_fora: 4, primeira_msg: "2026-12-21T10:50:00Z", ultima_msg: "2026-12-22T01:00:00Z",
  ...x,
});
const semJornada = (x: Partial<JornadaLinha>) => linha({
  escala_inicio: null, escala_fim: null, prevista_min: null, decorrida_min: null,
  online_min: null, sem_app_min: null, enviadas_dentro: null, ...x,
});

describe("datas e horas", () => {
  it("volta dias sem depender do fuso", () => {
    expect(diaMenos("2026-12-21", 6)).toBe("2026-12-15");
    expect(diaMenos("2026-03-01", 1)).toBe("2026-02-28");
    expect(diaMenos("2027-01-02", 3)).toBe("2026-12-30");
  });
  it("escreve o dia curto com o dia da semana", () => {
    expect(diaCurto("2026-12-21")).toBe("seg 21/12");
    expect(diaCurto("2026-12-20")).toBe("dom 20/12");
  });
  it("mostra a hora de Brasília, inclusive a que cai no dia seguinte em UTC", () => {
    expect(horaBr("2026-12-21T11:10:00Z")).toBe("08:10");
    expect(horaBr("2026-12-22T01:00:00Z")).toBe("22:00");
    expect(horaBr(null)).toBe("—");
  });
});

describe("percentual com o app", () => {
  it("divide o tempo com o app pela jornada decorrida", () => {
    expect(pctComApp(linha({}))).toBe(87);
  });
  it("não inventa número sem medida, sem jornada ou sem tempo decorrido", () => {
    expect(pctComApp(linha({ medida: false }))).toBeNull();
    expect(pctComApp(semJornada({}))).toBeNull();
    expect(pctComApp(linha({ decorrida_min: 0, online_min: 0 }))).toBeNull();
  });
  it("não passa de 100", () => {
    expect(pctComApp(linha({ decorrida_min: 10, online_min: 10.4 }))).toBe(100);
  });
});

describe("total do período", () => {
  const linhas = [
    linha({ dia: "2026-12-21", decorrida_min: 300, online_min: 200, sem_app_min: 100, online_fora_min: 0, enviadas_dentro: 10, enviadas_fora: 0 }),
    linha({ dia: "2026-12-20" }),
    semJornada({ dia: "2026-12-19", ausencia: "folga", online_fora_min: 30, enviadas_fora: 1 }),
    // antes do registro do app: sem medida, mas as mensagens valem
    linha({ dia: "2026-12-17", medida: false, decorrida_min: 0, online_min: 0, sem_app_min: 0, online_fora_min: 0, enviadas_dentro: 7, enviadas_fora: 2 }),
    linha({ dia: "2026-12-16", medida: false, decorrida_min: 0, online_min: 0, sem_app_min: 0, online_fora_min: 0, enviadas_dentro: 0, enviadas_fora: 0 }),
  ];
  const t = totalDaJornada(linhas);
  it("soma o tempo de app só dos dias com jornada E medida", () => {
    expect(t.dias).toBe(2);
    expect(t.decorrida_min).toBe(840);
    expect(t.online_min).toBe(670);
    expect(t.sem_app_min).toBe(170);
    expect(t.pct).toBe(80);
  });
  it("soma as mensagens de todos os dias, inclusive antes do registro do app", () => {
    expect(t.enviadas_dentro).toBe(21);
    expect(t.enviadas_fora).toBe(7);
  });
  it("soma o app fora da jornada, inclusive em dia sem jornada", () => {
    expect(t.online_fora_min).toBe(60);
  });
  it("dia sem mensagem só conta com jornada já decorrida", () => {
    // 16/12 não tem medida de app (decorrida 0): não entra.
    expect(t.dias_sem_mensagem).toBe(0);
    expect(totalDaJornada([linha({ enviadas_dentro: 0 })]).dias_sem_mensagem).toBe(1);
  });
  it("período vazio não tem percentual", () => {
    expect(totalDaJornada([]).pct).toBeNull();
    expect(totalDaJornada([semJornada({})]).dias).toBe(0);
  });
});

describe("agrupar por pessoa", () => {
  const j: JornadaEquipe = {
    agora: "2026-12-21T16:00:00Z", hoje: "2026-12-21", de: "2026-12-20", ate: "2026-12-21", desde: "2026-12-18T13:00:00Z",
    linhas: [
      linha({ user_id: "b", nome: "Bia", dia: "2026-12-20" }),
      linha({ user_id: "a", nome: "Ana", dia: "2026-12-20" }),
      linha({ user_id: "a", nome: "Ana", dia: "2026-12-21" }),
      linha({ user_id: "b", nome: "Bia", dia: "2026-12-21" }),
    ],
  };
  it("ordena as pessoas pelo nome e os dias do mais recente ao mais antigo", () => {
    const p = porPessoa(j);
    expect(p.map((x) => x.nome)).toEqual(["Ana", "Bia"]);
    expect(p[0].linhas.map((l) => l.dia)).toEqual(["2026-12-21", "2026-12-20"]);
  });
  it("acha a linha de hoje da pessoa", () => {
    expect(jornadaDeHoje(j, "b")?.dia).toBe("2026-12-21");
    expect(jornadaDeHoje(j, "x")).toBeNull();
    expect(jornadaDeHoje(null, "a")).toBeNull();
  });
  it("sem leitura não há pessoas", () => {
    expect(porPessoa(null)).toEqual([]);
  });
  it("dia sem jornada é reconhecido", () => {
    expect(temJornada(linha({}))).toBe(true);
    expect(temJornada(semJornada({}))).toBe(false);
  });
});
