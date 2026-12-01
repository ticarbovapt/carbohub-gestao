import { describe, it, expect } from "vitest";
import {
  alvo, avaliar, metaDoTime, placar, realizado, lerNumero, type MetaSemana,
} from "../../../apps/admin/src/lib/metaAtendente";
import type { LinhaCelula } from "../../../apps/admin/src/hooks/usePainelCelula";

const L = (x: Partial<LinhaCelula>): LinhaCelula => ({
  semana: "2026-11-15", chave: "a", respondidas: 0, primeiras: 0, dentro_meta: 0, tmr_util_mediana: null,
  tmr_util_p90: null, tmr_mediana: null, pedem: 0, pedem_encerradas: 0, sla_base: 0, perdidas: 0,
  fechadas_sem_resposta: 0, fcr: 0, fcr_base: 0, mensagens: 0, falharam: 0, resolvidas: 0,
  resolvidas_maduras: 0, reabertas_maduras: 0, casos_abertos: 0, casos_encerrados: 0, caso_horas_mediana: null,
  reembolsos: 0, reembolsos_valor: 0, monit_avaliadas: 0, monit_media: null, monit_falhas: 0,
  mkt_respondidas: 0, mkt_ml: 0, mkt_shopee: 0, mkt_tmr_util_mediana: null, ...x,
});
const M = (x: Partial<MetaSemana>): MetaSemana => ({
  semana: "2026-11-15", chave: "a", meta: {}, proprios: [], dias_semana: 5, dias_pessoa: 5, fator: 1, ...x,
});

describe("meta por atendente", () => {
  it("volume é proporcional aos dias da pessoa", () => {
    expect(alvo("respondidas", M({ meta: { respondidas: 100 }, fator: 0.4 }))).toBe(40);
    expect(alvo("respondidas", M({ meta: { respondidas: 100 }, fator: 0 }))).toBeNull();
    // taxa não é proporcional
    expect(alvo("dentro_meta_pct", M({ meta: { dentro_meta_pct: 90 }, fator: 0.4 }))).toBe(90);
  });
  it("máximo e mínimo", () => {
    expect(avaliar("tmr_util_max", 12, 15)).toBe("atingiu");
    expect(avaliar("tmr_util_max", 20, 15)).toBe("faltou");
    expect(avaliar("respondidas", 99, 100)).toBe("faltou");
    expect(avaliar("sem_resposta_max", 0, 0)).toBe("atingiu");
    expect(avaliar("fcr_pct", null, 60)).toBeNull();
    expect(avaliar("respondidas", 10, null)).toBeNull();
  });
  it("dentro da meta: pessoa ÷ respondidas, time ÷ base do SLA", () => {
    const l = L({ respondidas: 10, dentro_meta: 9, sla_base: 12 });
    expect(realizado("dentro_meta_pct", l, false)).toBe(90);
    expect(realizado("dentro_meta_pct", l, true)).toBe(75);
  });
  it("time: volume soma as pessoas, taxa é a da equipe", () => {
    const metas = [
      M({ chave: "*", meta: { respondidas: 80, dentro_meta_pct: 90 } }),
      M({ chave: "a", meta: { respondidas: 120, dentro_meta_pct: 90 }, fator: 0.4 }),
      M({ chave: "b", meta: { respondidas: 80, dentro_meta_pct: 90 } }),
      M({ semana: "2026-11-22", chave: "*", meta: { respondidas: 1 } }),
    ];
    const t = metaDoTime("2026-11-15", metas)!;
    expect(t.meta.respondidas).toBe(48 + 80);
    expect(t.meta.dentro_meta_pct).toBe(90);
    expect(metaDoTime("2026-11-01", metas)).toBeNull();
  });
  it("placar conta só o que dá para julgar", () => {
    const m = M({ meta: { respondidas: 100, tmr_util_max: 15, monit_nota: 80 } });
    expect(placar(L({ respondidas: 120, tmr_util_mediana: 20 }), m, false)).toEqual({ atingiu: 1, total: 2 });
    expect(placar(L({}), M({}), false)).toBeNull();
  });
  it("respondidas somam WhatsApp e marketplace; dentro da meta segue o WhatsApp", () => {
    const l = L({ respondidas: 30, mkt_respondidas: 12, dentro_meta: 15 });
    expect(realizado("respondidas", l, false)).toBe(42);
    expect(realizado("dentro_meta_pct", l, false)).toBe(50);
    expect(avaliar("respondidas", realizado("respondidas", l, false), 40)).toBe("atingiu");
  });
  it("lê o número digitado", () => {
    expect(lerNumero("")).toBeNull();
    expect(lerNumero("13,5")).toBe(13.5);
    expect(lerNumero("-1")).toBe("invalido");
    expect(lerNumero("abc")).toBe("invalido");
  });
});
