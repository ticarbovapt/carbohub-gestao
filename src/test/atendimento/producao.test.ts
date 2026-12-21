import { describe, it, expect } from "vitest";
import {
  fmtMinutos, foraDaCelula, horasDaFaixa, linhasDaProducao, porConversa, totalDaProducao,
} from "../../../apps/admin/src/lib/producaoAtendimento";
import type { ProducaoPessoa } from "../../../apps/admin/src/hooks/useProducaoAtendimento";

const P = (x: Partial<ProducaoPessoa>): ProducaoPessoa => ({
  chave: "a", nome: "A", avatar_url: null, papel: "atendente", na_equipe: true,
  respondidas: 0, dentro_meta: 0, tmr_mediana: null, tmr_util_mediana: null,
  mensagens: 0, falharam: 0, conversas: 0, primeira_hora: null, ultima_hora: null,
  resolvidas: 0, mkt_ml: 0, mkt_shopee: 0, por_hora: {}, por_numero: [], ...x,
});
const NUMS = { numeros: [
  { id: "CZ", rotulo: "CarboZé", celula: false, pedem: 0, respondidas: 0, aguardando: 0, mensagens: 0 },
  { id: "SAC", rotulo: "CarboZé SAC", celula: true, pedem: 0, respondidas: 0, aguardando: 0, mensagens: 0 },
  { id: "GC", rotulo: "Grupo Carbo", celula: false, pedem: 0, respondidas: 0, aguardando: 0, mensagens: 0 },
] };
const N = (numero_id: string, mensagens: number) => ({ numero_id, mensagens, conversas: 1, respondidas: 0, resolvidas: 0 });

describe("produção do dia (Admin → Atendimento → Ao vivo)", () => {
  it("minutos: sem medida é traço, nunca zero", () => {
    expect(fmtMinutos(null)).toBe("—");
    expect(fmtMinutos(undefined)).toBe("—");
    expect(fmtMinutos(0)).toBe("<1 min");
    expect(fmtMinutos(0.4)).toBe("<1 min");
    expect(fmtMinutos(12.4)).toBe("12 min");
    expect(fmtMinutos(116)).toBe("1h56");
    expect(fmtMinutos(125)).toBe("2h05");
    expect(fmtMinutos(59.6)).toBe("1h00");
  });

  it("mensagens por conversa: sem conversa não há razão", () => {
    expect(porConversa({ mensagens: 0, conversas: 0 })).toBeNull();
    expect(porConversa({ mensagens: 31, conversas: 3 })).toBe(10.3);
    expect(porConversa({ mensagens: 69, conversas: 23 })).toBe(3);
  });

  it("fora da célula: um número diz o nome, dois não escolhem", () => {
    expect(foraDaCelula(P({ por_numero: [N("SAC", 5)] }), NUMS)).toEqual({ mensagens: 0, rotulo: null });
    expect(foraDaCelula(P({ por_numero: [N("SAC", 5), N("CZ", 31)] }), NUMS)).toEqual({ mensagens: 31, rotulo: "CarboZé" });
    expect(foraDaCelula(P({ por_numero: [N("GC", 2), N("CZ", 31)] }), NUMS)).toEqual({ mensagens: 33, rotulo: null });
    // número que a lista não traz conta como fora, sem nome
    expect(foraDaCelula(P({ por_numero: [N("X", 4)] }), NUMS)).toEqual({ mensagens: 4, rotulo: null });
    // linha só com respondida/resolvida (zero mensagem) não vira "fora"
    expect(foraDaCelula(P({ por_numero: [N("CZ", 0)] }), NUMS)).toEqual({ mensagens: 0, rotulo: null });
  });

  it("faixa de horas: o horário de atendimento, alargado até onde houve envio", () => {
    expect(horasDaFaixa([], "08:00", "18:00")).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    const h = horasDaFaixa([P({ por_hora: { "6": 1, "23": 2, "30": 9, x: 1 } as Record<string, number> })], "08:00", "18:00");
    expect(h[0]).toBe(6);
    expect(h[h.length - 1]).toBe(23);
    // hora com zero não alarga
    expect(horasDaFaixa([P({ por_hora: { "5": 0 } })], "08:00", "18:00")[0]).toBe(8);
    // horário ilegível cai na reserva, nunca em lista vazia
    expect(horasDaFaixa([], "", "").length).toBeGreaterThan(0);
  });

  it("total soma só o que se pode somar", () => {
    const t = totalDaProducao([
      P({ respondidas: 19, mensagens: 69, resolvidas: 60, falharam: 1 }),
      P({ respondidas: 3, mensagens: 31, resolvidas: 6, mkt_ml: 2, mkt_shopee: 1 }),
    ]);
    expect(t).toEqual({ respondidas: 22, mensagens: 100, falharam: 1, resolvidas: 66, mkt: 3 });
  });

  it("linhas: membro ativo aparece com zero; quem é de fora só se fez algo", () => {
    const l = linhasDaProducao([
      P({ chave: "membro-zero" }),
      P({ chave: "fora-zero", na_equipe: false }),
      P({ chave: "fora-msg", na_equipe: false, mensagens: 1 }),
      P({ chave: "fora-mkt", na_equipe: false, mkt_shopee: 1 }),
      P({ chave: "fora-resolveu", na_equipe: false, resolvidas: 1 }),
    ]);
    expect(l.map((x) => x.chave)).toEqual(["membro-zero", "fora-msg", "fora-mkt", "fora-resolveu"]);
  });
});
