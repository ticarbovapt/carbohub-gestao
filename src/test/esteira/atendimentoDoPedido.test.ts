import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { haQuanto, linkDaConversa, mapaDeAtendimentos, resumoDoAtendimento, type AtendimentoDoPedido } from "../../../apps/admin/src/lib/atendimentoDoPedido";

const AGORA = new Date("2026-12-30T15:00:00Z").getTime();
const conv = (extra: Record<string, unknown>) => ({
  numero_id: "1", numero: "CarboZé SAC", wa_id: "5584999990001", status: null, responsavel: null,
  cliente_em: null, resposta_em: null, ...extra,
});
const a = (conversa: unknown, caso: unknown = null) =>
  mapaDeAtendimentos([{ bling_id: 7, conversa, caso }]).get(7) as AtendimentoDoPedido;

describe("já tem atendimento?", () => {
  it("sem conversa e sem caso: sem atendimento", () => {
    expect(resumoDoAtendimento(undefined, AGORA)).toEqual({ nivel: "nenhum", texto: "sem atendimento" });
    expect(resumoDoAtendimento(null, AGORA).nivel).toBe("nenhum");
  });

  it("cliente esperando resposta vem antes de tudo, com o tempo", () => {
    const r = resumoDoAtendimento(a(conv({ status: "aberto", cliente_em: "2026-12-30T10:00:00Z" }),
      { status: "aberto", tipo: "avaria", desfecho: null, aberto_em: "2026-12-29T10:00:00Z", encerrado_em: null }), AGORA);
    expect(r).toEqual({ nivel: "espera", texto: "cliente esperando há 5 h" });
  });

  it("em atendimento e aguardando dizem com quem", () => {
    expect(resumoDoAtendimento(a(conv({ status: "em_atendimento", responsavel: "Marina Lopes" })), AGORA))
      .toEqual({ nivel: "andando", texto: "em atendimento · Marina" });
    expect(resumoDoAtendimento(a(conv({ status: "aguardando", responsavel: "Marina Lopes" })), AGORA).texto)
      .toBe("aguardando o cliente · Marina");
  });

  it("caso aberto conta como atendimento em andamento", () => {
    const r = resumoDoAtendimento(a(null, { status: "aberto", tipo: "avaria", desfecho: null, aberto_em: "2026-12-28T15:00:00Z", encerrado_em: null }), AGORA);
    expect(r).toEqual({ nivel: "andando", texto: "caso aberto em 28/12" });
  });

  it("o que já passou fica em cinza: conversa resolvida e caso encerrado", () => {
    expect(resumoDoAtendimento(a(conv({ status: "resolvido", responsavel: "Marina Lopes", resposta_em: "2026-12-22T15:00:00Z" })), AGORA))
      .toEqual({ nivel: "passado", texto: "já atendido · Marina · 22/12" });
    expect(resumoDoAtendimento(a(null, { status: "encerrado", tipo: "avaria", desfecho: "reembolso_integral", aberto_em: null, encerrado_em: "2026-12-20T15:00:00Z" }), AGORA))
      .toEqual({ nivel: "passado", texto: "caso encerrado: reembolso · 20/12" });
  });

  it("conversa sem situação (o cliente só escreveu, há muito tempo) ainda aparece", () => {
    expect(resumoDoAtendimento(a(conv({ cliente_em: "2026-11-02T15:00:00Z" })), AGORA).texto).toBe("já conversou em 02/11");
  });

  it("há quanto tempo, em minutos, horas e dias", () => {
    expect(haQuanto("2026-12-30T14:59:30Z", AGORA)).toBe("agora");
    expect(haQuanto("2026-12-30T14:20:00Z", AGORA)).toBe("há 40 min");
    expect(haQuanto("2026-12-29T15:00:00Z", AGORA)).toBe("há 24 h");
    expect(haQuanto("2026-12-27T15:00:00Z", AGORA)).toBe("há 3 d");
    expect(haQuanto(null, AGORA)).toBeNull();
  });

  it("o link abre a conversa certa no Atendimento", () => {
    expect(linkDaConversa(conv({ numero_id: "123", wa_id: "5584999990001" }) as never))
      .toBe("https://atendimento.carbohub.com.br/conversas?numero=123&de=5584999990001");
  });

  it("linha sem número ou sem cliente não vira conversa", () => {
    expect(mapaDeAtendimentos([{ bling_id: 1, conversa: { wa_id: "", numero_id: "1" }, caso: null }]).get(1)?.conversa).toBeNull();
    expect(mapaDeAtendimentos("x").size).toBe(0);
  });

  it("os arquivos são idênticos nos três apps", () => {
    for (const f of ["lib/atendimentoDoPedido.ts", "hooks/useAtendimentosDosPedidos.ts"]) {
      const ler = (app: string) => readFileSync(`apps/${app}/src/${f}`, "utf8");
      expect(ler("mkt")).toBe(ler("admin"));
      expect(ler("atendimento")).toBe(ler("admin"));
    }
  });
});
