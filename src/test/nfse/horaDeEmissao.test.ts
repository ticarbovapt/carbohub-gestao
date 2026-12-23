// NFS-e: a hora de emissão sai com folga, porque o portal recusa (E0008) a DPS
// "posterior ao processamento" e o relógio dele anda atrás do nosso (23/12/2026).
import { describe, it, expect } from "vitest";
import { agoraBrasilia, FOLGA_EMISSAO_S, FOLGA_EMISSAO_LONGA_S, lerResposta } from "../../../supabase/functions/_shared/nfseDps";

const em = (iso: string) => Date.parse(iso);

describe("hora de emissão da DPS", () => {
  it("sai em Brasília, com o fuso declarado e 2 minutos de folga", () => {
    const r = agoraBrasilia(undefined, em("2026-12-23T13:30:02.417Z"));
    expect(FOLGA_EMISSAO_S).toBe(120);
    expect(r.dhEmi).toBe("2026-12-23T10:28:02-03:00");
    expect(r.hoje).toBe("2026-12-23");
    expect(r.hojeReal).toBe("2026-12-23");
  });
  it("fica ANTES do relógio do portal mesmo com ele 6 s atrasado", () => {
    const agora = em("2026-12-23T13:30:02Z");
    const portal = agora - 6_000;
    expect(Date.parse(agoraBrasilia(undefined, agora).dhEmi)).toBeLessThan(portal);
    // sem folga (como era) a nota saía "no futuro" para o portal
    expect(Date.parse(agoraBrasilia(0, agora).dhEmi)).toBeGreaterThan(portal);
  });
  it("a segunda tentativa recua 15 minutos", () => {
    expect(FOLGA_EMISSAO_LONGA_S).toBe(900);
    expect(agoraBrasilia(FOLGA_EMISSAO_LONGA_S, em("2026-12-23T13:30:02Z")).dhEmi).toBe("2026-12-23T10:15:02-03:00");
  });
  it("logo depois da meia-noite a hora ainda é de ontem, e a função diz os dois dias", () => {
    const r = agoraBrasilia(undefined, em("2026-12-24T03:01:00Z")); // 00:01 em Brasília
    expect(r.dhEmi).toBe("2026-12-23T23:59:00-03:00");
    expect(r.hoje).toBe("2026-12-23");
    expect(r.hojeReal).toBe("2026-12-24");
  });
  it("21h de Brasília não vira o dia seguinte", () => {
    const r = agoraBrasilia(undefined, em("2026-12-24T00:30:00Z"));
    expect(r.dhEmi).toBe("2026-12-23T21:28:00-03:00");
    expect(r.hojeReal).toBe("2026-12-23");
  });
  it("folga negativa não adianta a hora", () => {
    expect(agoraBrasilia(-50, em("2026-12-23T13:30:00Z")).dhEmi).toBe("2026-12-23T10:30:00-03:00");
  });
});

describe("a recusa pelo relógio é reconhecida", () => {
  it("E0008 sai da resposta do portal", () => {
    const r = lerResposta('{"erros":[{"Codigo":"E0008","Descricao":"A data de emissão da DPS não pode ser posterior à data do seu processamento."}]}');
    expect(r.codigos).toContain("E0008");
    expect(r.chave).toBeNull();
    expect(r.mensagem).toMatch(/^E0008: A data de emissão/);
  });
});
