import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  COLUNAS_REENVIO, COLUNA_NAO_ENVIAR, diasCorridos, jaFoiPostado, podeEncerrar, diasDesde, porColunaDeReenvio, problemaDoReenvio, problemasDoQuadro, reenvioCasaBusca, resumoDosReenvios, rotuloDaEtiqueta, rotuloDoAlerta, rotuloDoMotivo, semPostagem,
  type Reenvio,
} from "../../../apps/admin/src/lib/reenvios";
import { FLUXOS } from "../../../apps/atendimento/src/lib/posvendaCasos";

const R = (extra: Partial<Reenvio>): Reenvio => ({
  id: "r", bling_id: 1, coluna: "aguardando", alerta: null, alerta_titulo: null, origem: "caso", motivo: null, observacao: null,
  criado_em: "2026-12-20T12:00:00Z", pedido: "CZ2026120001", canal: "PayT", cliente: "João da Silva", cliente_fone: "5584991230001",
  cidade: "Natal", uf: "RN", data_pedido: "2026-12-01", me_id: null, vinculo: null, rastreio_digitado: null, codigo: null,
  transportadora: null, url_rastreio: null, etiqueta_em: null, postado_em: null, entregue_em: null, previsao: null,
  ultimo_titulo: null, ultimo_em: null, ultimo_local: null, consultado_em: null, nao_enviar_em: null, nao_enviar_motivo: null,
  caso: null, reembolso: null, ...extra,
});

describe("quadro de reenvios", () => {
  it("encerrar: vale para o que ainda não foi entregue nem encerrado, postado ou não", () => {
    expect(COLUNA_NAO_ENVIAR.label).toBe("Encerrados");
    expect(podeEncerrar(R({ coluna: "aguardando" }))).toBe(true);
    const comProblema = R({ coluna: "problema", alerta: "devolucao", postado_em: "2026-12-10T15:00:00Z" });
    expect(podeEncerrar(comProblema)).toBe(true);
    expect(jaFoiPostado(comProblema)).toBe(true);
    expect(jaFoiPostado(R({ coluna: "etiqueta", me_id: "me-1" }))).toBe(false);
    expect(podeEncerrar(R({ coluna: "entregue", entregue_em: "2026-12-20T15:00:00Z" }))).toBe(false);
    expect(podeEncerrar(R({ coluna: "nao_enviar", nao_enviar_em: "2026-12-20T15:00:00Z" }))).toBe(false);
  });
  it("o problema vem com os dias, e a coluna põe o mais grave em cima", () => {
    const agora = new Date("2026-12-29T15:00:00Z");
    expect(diasCorridos("2026-12-23", agora)).toBe(6);
    // 02h de Brasília do dia 29 ainda é dia 29 (05h UTC), e 23h do dia 28 é dia 28.
    expect(diasCorridos("2026-12-29T02:30:00Z", agora)).toBe(1);
    const atrasado = R({ id: "a", coluna: "problema", alerta: "atrasado", previsao: "2026-12-23" });
    const atrasadoPouco = R({ id: "b", coluna: "problema", alerta: "atrasado", previsao: "2026-12-28" });
    const parado = R({ id: "c", coluna: "problema", alerta: "parado", ultimo_em: "2026-12-10T15:00:00Z" });
    const avaria = R({ id: "d", coluna: "problema", alerta: "avaria" });
    expect(problemaDoReenvio(atrasado, agora)).toBe("Atrasado 6 dias");
    expect(problemaDoReenvio(atrasadoPouco, agora)).toBe("Atrasado 1 dia");
    expect(problemaDoReenvio(parado, agora)).toBe("Parado há 19 dias");
    expect(problemaDoReenvio(avaria, agora)).toBe("Avaria");
    // Sem a data, não inventa número.
    expect(problemaDoReenvio(R({ coluna: "problema", alerta: "atrasado" }), agora)).toBe("Atrasado");
    const col = porColunaDeReenvio([parado, atrasadoPouco, atrasado, avaria], agora).get("problema")!;
    expect(col.map((r) => r.id)).toEqual(["d", "a", "b", "c"]);
    expect(problemasDoQuadro([parado, atrasadoPouco, atrasado, avaria, R({ alerta: null })])).toEqual([
      { alerta: "avaria", rotulo: "Avaria", n: 1 }, { alerta: "atrasado", rotulo: "Atrasado", n: 2 }, { alerta: "parado", rotulo: "Parado", n: 1 },
    ]);
    expect(rotuloDoMotivo("nao_recebido")).toBe("Não recebeu");
  });
  it("diz o que o Melhor Envio diz da etiqueta, e quando ela está sem postagem", () => {
    expect(rotuloDaEtiqueta("gerado")).toBe("Gerada");
    expect(rotuloDaEtiqueta("pago")).toBe("Paga, ainda não gerada");
    expect(rotuloDaEtiqueta("situacao_nova")).toBe("situacao_nova");
    expect(rotuloDaEtiqueta(null)).toBeNull();
    expect(semPostagem(R({ coluna: "etiqueta", me_id: "me-1" }))).toBe(true);
    // Código digitado sem etiqueta ligada: não há o que o Melhor Envio diga.
    expect(semPostagem(R({ coluna: "etiqueta", codigo: "AB123456789BR" }))).toBe(false);
    expect(semPostagem(R({ coluna: "em_transito", me_id: "me-1", postado_em: "2026-12-22T12:00:00Z" }))).toBe(false);
  });
  it("busca por nome sem acento, pedido, rastreio e telefone", () => {
    const r = R({ codigo: "ME261234567BR" });
    expect(reenvioCasaBusca(r, "")).toBe(true);
    expect(reenvioCasaBusca(r, "joao")).toBe(true);
    expect(reenvioCasaBusca(R({ observacao: "Cliente preferiu o reembolso" }), "reembolso")).toBe(true);
    expect(reenvioCasaBusca(r, "cz2026120001")).toBe(true);
    expect(reenvioCasaBusca(r, "me2612")).toBe(true);
    expect(reenvioCasaBusca(r, "(84) 99123")).toBe(true);
    expect(reenvioCasaBusca(r, "maria")).toBe(false);
    // Menos de 4 dígitos não procura no telefone (casaria com quase todo mundo).
    expect(reenvioCasaBusca(R({ pedido: null }), "849")).toBe(false);
  });

  it("agrupa por coluna: quem espera há mais tempo primeiro; entregue, o mais recente", () => {
    const m = porColunaDeReenvio([
      R({ id: "novo", criado_em: "2026-12-28T10:00:00Z" }),
      R({ id: "velho", criado_em: "2026-12-10T10:00:00Z" }),
      R({ id: "e1", coluna: "entregue", entregue_em: "2026-12-20T10:00:00Z" }),
      R({ id: "e2", coluna: "entregue", entregue_em: "2026-12-27T10:00:00Z" }),
    ]);
    expect(m.get("aguardando")!.map((x) => x.id)).toEqual(["velho", "novo"]);
    expect(m.get("entregue")!.map((x) => x.id)).toEqual(["e2", "e1"]);
    expect(m.get("problema")).toBeUndefined();
  });

  it("resume o quadro e acusa reenvio pendente em pedido com reembolso", () => {
    const r = resumoDosReenvios([
      R({ coluna: "aguardando", reembolso: "reembolso_integral" }),
      R({ coluna: "etiqueta" }),
      R({ coluna: "em_transito", reembolso: "reembolso_parcial" }),   // já saiu: não é mais trava
      R({ coluna: "problema" }),
      R({ coluna: "entregue" }),
      R({ coluna: "nao_enviar", reembolso: "reembolso_integral" }),
    ]);
    expect(r).toEqual({ abertos: 4, semEtiqueta: 1, comProblema: 1, entregues: 1, comReembolso: 1 });
  });

  it("rótulos e dias", () => {
    expect(rotuloDoAlerta("avaria")).toBe("Avaria");
    expect(rotuloDoAlerta("novo_problema")).toBe("novo_problema");
    expect(rotuloDoAlerta(null)).toBe("");
    expect(rotuloDoMotivo("nao_recebeu")).toBe("Não recebeu");
    expect(rotuloDoMotivo("cortesia")).toBe("cortesia");
    expect(diasDesde("2026-12-20T12:00:00Z", new Date("2026-12-23T13:00:00Z"))).toBe(3);
    expect(diasDesde("2026-12-25T12:00:00Z", new Date("2026-12-23T13:00:00Z"))).toBe(0);
    expect(diasDesde(null)).toBeNull();
    expect(COLUNAS_REENVIO.map((c) => c.key)).toEqual(["aguardando", "etiqueta", "em_transito", "problema", "entregue"]);
  });

  it("os passos de envio do roteiro são os que o banco conhece", () => {
    // Passo de envio = o que encerra o caso com reenvio ou troca (os criados por `enviar(...)`).
    const doRoteiro = new Set<string>();
    for (const t of FLUXOS) {
      for (const p of t.passos) {
        if ((p.opcoes ?? []).some((o) => o.desfecho === "reenvio" || o.desfecho === "troca")) doRoteiro.add(p.id);
      }
    }
    const dir = join(__dirname, "../../../supabase/migrations");
    const arquivo = readdirSync(dir).filter((f) => /carbo_reenvio_passo_de_envio|quadro_de_reenvios/.test(f) || readFileSync(join(dir, f), "utf8").includes("function public.carbo_reenvio_passo_de_envio")).sort().pop()!;
    const sql = readFileSync(join(dir, arquivo), "utf8");
    const lista = sql.match(/carbo_reenvio_passo_de_envio\(p_passo text\)[\s\S]*?in \(([^)]*)\)/)![1];
    const doBanco = new Set([...lista.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]));
    expect([...doBanco].sort()).toEqual([...doRoteiro].sort());
  });
});
