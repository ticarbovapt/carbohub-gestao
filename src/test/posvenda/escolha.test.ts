import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { FLUXOS } from "../../../apps/atendimento/src/lib/posvendaCasos";
import {
  MOTIVOS_DA_ESCOLHA, bloqueioDaOferta, destinoDaEscolha, motivoSugerido, rotuloDoEnvio, type PedidoParaEscolha,
} from "../../../apps/atendimento/src/lib/posvendaEscolha";

const agora = new Date("2026-12-29T15:00:00Z");
const P = (x: Partial<PedidoParaEscolha>): PedidoParaEscolha => ({ etapa: "em_transito", ...x });

describe("o cliente escolheu (conversa → caso)", () => {
  it("todo motivo tem os dois destinos no roteiro dele, e o banco aceita o passo", () => {
    const dir = join(__dirname, "../../../supabase/migrations");
    const sql = readFileSync(join(dir, readdirSync(dir).find((f) => f.includes("posvenda_cliente_escolheu"))!), "utf8");
    expect(sql).toContain("carbo_reenvio_passo_de_envio(p_passo)");
    expect(sql).toContain("'^reembolso_(integral|parcial)$'");
    for (const m of MOTIVOS_DA_ESCOLHA) {
      const fluxo = FLUXOS.find((f) => f.tipo === m.tipo)!;
      expect(fluxo, m.tipo).toBeTruthy();
      const envio = destinoDaEscolha(m.tipo, "reenvio");
      const reembolso = destinoDaEscolha(m.tipo, "reembolso");
      expect(envio && ["reenvio", "troca"].includes(envio.passo), `${m.tipo} envio`).toBe(true);
      expect(reembolso?.passo, `${m.tipo} reembolso`).toBe("reembolso_integral");
      expect(fluxo.passos.some((p) => p.id === envio!.passo)).toBe(true);
      expect(fluxo.passos.some((p) => p.id === reembolso!.passo)).toBe(true);
    }
    expect(destinoDaEscolha("compensacao", "reenvio")).toBeNull();
    expect(rotuloDoEnvio("avaria")).toBe("Reposição");
    expect(rotuloDoEnvio("atraso")).toBe("Novo envio");
  });

  it("não deixa ofertar no atraso com o pedido dentro do prazo do CD", () => {
    const p = P({ etapa: "etiqueta", prazo_cd: { dias: 3, limite: 5, dentro: true } });
    expect(bloqueioDaOferta(p, "atraso", agora)).toMatch(/Dentro do prazo do CD: 3 de 5/);
    expect(bloqueioDaOferta(P({ etapa: "etiqueta", prazo_cd: { dias: 8, limite: 5, dentro: false } }), "atraso", agora)).toBeNull();
    // Avaria, falta e devolução não dependem de prazo.
    expect(bloqueioDaOferta(p, "avaria", agora)).toBeNull();
    expect(bloqueioDaOferta(p, "devolvido", agora)).toBeNull();
  });

  it("não deixa ofertar com o pacote andando; libera parado há 7 dias ou 48 h depois da previsão", () => {
    const andando = P({ previsao: "2026-12-31", transp: { situacao: "em_transito", em: "2026-12-27T12:00:00Z", problema: null } });
    expect(bloqueioDaOferta(andando, "atraso", agora)).toMatch(/Pacote em movimento: último evento em 27\/12, previsão 31\/12/);
    const parado = P({ previsao: "2026-12-31", transp: { situacao: "em_transito", em: "2026-12-20T12:00:00Z", problema: null } });
    expect(bloqueioDaOferta(parado, "atraso", agora)).toBeNull();
    const vencido = P({ previsao: "2026-12-26", transp: { situacao: "em_transito", em: "2026-12-28T12:00:00Z", problema: null } });
    expect(bloqueioDaOferta(vencido, "atraso", agora)).toBeNull();
    // 48 h de folga: previsão há 2 dias ainda segura.
    const naFolga = P({ previsao: "2026-12-27", transp: { situacao: "em_transito", em: "2026-12-28T12:00:00Z", problema: null } });
    expect(bloqueioDaOferta(naFolga, "atraso", agora)).toMatch(/Pacote em movimento/);
    // Problema acusado pela transportadora libera.
    const extravio = P({ transp: { situacao: "em_transito", em: "2026-12-28T12:00:00Z", problema: "extravio" } });
    expect(bloqueioDaOferta(extravio, "atraso", agora)).toBeNull();
    // Sem leitura da transportadora, não inventa bloqueio.
    expect(bloqueioDaOferta(P({}), "atraso", agora)).toBeNull();
  });

  it("entregue não é atraso, e o motivo sugerido segue o rastreio ou o caso aberto", () => {
    expect(bloqueioDaOferta(P({ etapa: "entregue" }), "atraso", agora)).toMatch(/consta como entregue/);
    expect(bloqueioDaOferta(P({ etapa: "entregue" }), "nao_recebido", agora)).toBeNull();
    expect(motivoSugerido(P({ etapa: "entregue" }))).toBe("nao_recebido");
    expect(motivoSugerido(P({ transp: { situacao: "devolucao", em: null, problema: null } }))).toBe("devolvido");
    expect(motivoSugerido(P({ transp: { situacao: "em_transito", em: null, problema: "avaria" } }))).toBe("avaria");
    expect(motivoSugerido(P({}))).toBe("atraso");
    expect(motivoSugerido(P({ caso: { tipo: "faltante", status: "aberto" } }))).toBe("faltante");
    // Caso de tipo sem oferta (ou encerrado) não manda no motivo.
    expect(motivoSugerido(P({ caso: { tipo: "outro", status: "aberto" } }))).toBe("atraso");
    expect(motivoSugerido(P({ etapa: "entregue", caso: { tipo: "faltante", status: "encerrado" } }))).toBe("nao_recebido");
  });
});
