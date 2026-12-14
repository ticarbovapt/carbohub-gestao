import { describe, it, expect } from "vitest";
import {
  FLUXOS, FLUXO, DESFECHOS, passoDe, faltando, lerValor, preencherMensagem, prazoDoCaso, proximosDe, etapaDoReembolso,
} from "../../../apps/atendimento/src/lib/posvendaCasos";

// Os desfechos que o banco aceita (CHECK de carbo_posvenda_casos, 20261173).
const DESFECHOS_DO_BANCO = [
  "troca", "reenvio", "reembolso_integral", "reembolso_parcial", "reembolso_fora",
  "resolvido", "recusado", "sem_retorno", "sem_solucao", "cancelado",
];

describe("roteiros do pós-venda", () => {
  it("todo tipo e todo id respeitam o formato que o banco aceita", () => {
    for (const f of FLUXOS) {
      expect(f.tipo).toMatch(/^[a-z_]{2,40}$/);
      for (const p of f.passos) expect(p.id).toMatch(/^[a-z0-9_]{1,60}$/);
    }
  });

  it("os desfechos do código são os do banco", () => {
    expect(Object.keys(DESFECHOS).sort()).toEqual([...DESFECHOS_DO_BANCO].sort());
  });

  for (const f of FLUXOS) {
    describe(f.rotulo, () => {
      const ids = new Set(f.passos.map((p) => p.id));

      it("ids de passo únicos e início existente", () => {
        expect(ids.size).toBe(f.passos.length);
        expect(ids.has(f.inicio)).toBe(true);
      });

      it("toda opção leva a algum lugar, e a um só", () => {
        for (const p of f.passos) {
          // Só o passo do Financeiro não tem opção: quem o move é o banco.
          if (p.financeiro) expect(p.opcoes).toHaveLength(0);
          else expect(p.opcoes.length).toBeGreaterThan(0);
          for (const o of p.opcoes) {
            const destinos = [o.proximo, o.desfecho, o.mudaPara].filter(Boolean);
            expect(destinos, `${f.tipo}.${p.id}.${o.id}`).toHaveLength(1);
            if (o.proximo) expect(ids.has(o.proximo), `${f.tipo}.${p.id} → ${o.proximo}`).toBe(true);
            if (o.mudaPara) {
              expect(FLUXO[o.mudaPara]).toBeDefined();
              expect(o.mudaPara).not.toBe(f.tipo);
            }
          }
          expect(new Set(p.opcoes.map((o) => o.id)).size).toBe(p.opcoes.length);
        }
      });

      it("todo passo é alcançável a partir do início", () => {
        const vistos = new Set<string>();
        const fila = [f.inicio];
        while (fila.length) {
          const id = fila.pop()!;
          if (vistos.has(id)) continue;
          vistos.add(id);
          fila.push(...proximosDe(passoDe(f.tipo, id)!));
        }
        expect([...ids].filter((i) => !vistos.has(i))).toEqual([]);
      });

      it("de todo passo dá para chegar a um fim (desfecho ou outro roteiro)", () => {
        const termina = new Map<string, boolean>();
        const chega = (id: string, pilha: Set<string>): boolean => {
          if (termina.has(id)) return termina.get(id)!;
          if (pilha.has(id)) return false;
          pilha.add(id);
          const p = passoDe(f.tipo, id)!;
          const ok = p.opcoes.some((o) => o.desfecho || o.mudaPara || (o.proximo && chega(o.proximo, pilha)))
            || (!!p.financeiro && chega(p.financeiro.pago, pilha));
          pilha.delete(id);
          termina.set(id, ok);
          return ok;
        };
        for (const id of ids) expect(chega(id, new Set()), `${f.tipo}.${id}`).toBe(true);
      });
    });
  }
});

describe("reembolso pelo Financeiro (20261175)", () => {
  it("todo reembolso é pedir → esperar o Financeiro → mandar o comprovante, com ids fixos", () => {
    let n = 0;
    for (const f of FLUXOS) {
      for (const p of f.passos.filter((x) => x.reembolso)) {
        n++;
        const r = p.reembolso!;
        expect(p.id).toBe(`reembolso_${r.tipo}`);
        expect(r.aguarda).toBe(`${p.id}_financeiro`);
        expect(r.depois).toBe(`${p.id}_comprovante`);
        // Uma opção só, e ela leva ao passo de espera (é ele que o banco guarda).
        expect(p.opcoes.map((o) => o.proximo)).toEqual([r.aguarda]);
        const aguarda = passoDe(f.tipo, r.aguarda)!;
        expect(aguarda.financeiro).toEqual({ pago: r.depois, volta: p.id });
        const comp = passoDe(f.tipo, r.depois)!;
        expect(comp.comprovante).toBe(true);
        expect(comp.opcoes.every((o) => o.desfecho === `reembolso_${r.tipo}`)).toBe(true);
        expect(etapaDoReembolso(f.tipo, r.aguarda)).toBe("financeiro");
        expect(etapaDoReembolso(f.tipo, r.depois)).toBe("comprovante");
      }
    }
    expect(n).toBeGreaterThanOrEqual(10);
  });

  it("nenhum passo fora do roteiro do Financeiro encerra como reembolso", () => {
    for (const f of FLUXOS) for (const p of f.passos) for (const o of p.opcoes) {
      if (o.desfecho === "reembolso_parcial" || o.desfecho === "reembolso_integral") {
        expect(p.comprovante, `${f.tipo}.${p.id}`).toBe(true);
      }
    }
  });

  it("reembolso feito por fora só se registra na compensação, com valor, forma e quem fez", () => {
    for (const f of FLUXOS) for (const p of f.passos) for (const o of p.opcoes) {
      if (o.desfecho === "reembolso_fora") expect(`${f.tipo}.${p.id}`).toBe("compensacao.registrar");
    }
    const p = passoDe("compensacao", "registrar")!;
    expect(faltando(p, {})).toEqual(["Valor devolvido (R$)", "Como foi devolvido", "Quem fez", "Data do reembolso"]);
    expect(faltando(p, { valor: "20", forma: "pix", quem: "Lucas", quando: "2026-12-12" })).toEqual([]);
    // Os ids são CONTRATO com o gatilho da 20261273 (lê campos->>'forma'/'quem'/'quando').
    expect(p.campos!.map((c) => c.id)).toEqual(["valor", "forma", "quem", "quando"]);
    // Ainda não feito: vai ao Financeiro como qualquer reembolso.
    expect(passoDe("compensacao", "feito")!.opcoes.map((o) => o.proximo)).toEqual(["reembolso_parcial", "registrar"]);
  });

  it("os campos do pedido de reembolso", () => {
    const p = passoDe("faltante", "reembolso_parcial")!;
    expect(faltando(p, {})).toEqual(["Valor a devolver (R$)", "Como devolver"]);
    expect(faltando(p, { valor: "12,30", forma: "pix" })).toEqual(["Chave Pix ou dados bancários"]);
    expect(faltando(p, { valor: "12,30", forma: "pix", dados: "chave@x.com" })).toEqual([]);
    expect(faltando(p, { valor: "12,30", forma: "estorno" })).toEqual([]);
  });
});

describe("ajudantes", () => {
  it("campos obrigatórios faltando", () => {
    const p = passoDe("faltante", "conferir")!;
    expect(faltando(p, {})).toEqual([]);
    expect(faltando(passoDe("faltante", "transportadora")!, {})).toEqual(["Protocolo da reclamação"]);
  });

  it("valor em reais", () => {
    expect(lerValor("13,50")).toBe(13.5);
    expect(lerValor("1.234,56")).toBe(1234.56);
    expect(lerValor("13.50")).toBe(13.5);
    expect(lerValor("R$ 149,00")).toBe(149);
    expect(lerValor("abc")).toBeNull();
    expect(lerValor("")).toBeNull();
    expect(lerValor("-3")).toBeNull();
  });

  it("mensagem com e sem nome", () => {
    const m = passoDe("faltante", "fotos")!.mensagem!;
    const cheia = preencherMensagem(m, { nome: "MARIA da silva", pedido: "CZ123" });
    expect(cheia.startsWith("Olá, Maria!")).toBe(true);
    expect(cheia).toContain("pedido CZ123");
    expect(preencherMensagem(m, { nome: null, pedido: "CZ1" }).startsWith("Olá! ")).toBe(true);
    expect(preencherMensagem(passoDe("nao_recebido", "vizinhos")!.mensagem!, { nome: "Ana" }))
      .toContain("entregue em [data da entrega]");
  });

  it("prazo de 30 dias só nos vícios", () => {
    const aberto = "2026-11-01T12:00:00Z";
    const p = prazoDoCaso("defeito", aberto, new Date("2026-11-21T12:00:00Z").getTime())!;
    expect(p.restam).toBe(10);
    expect(p.vencido).toBe(false);
    expect(prazoDoCaso("defeito", aberto, new Date("2026-12-05T12:00:00Z").getTime())!.vencido).toBe(true);
    expect(prazoDoCaso("arrependimento", aberto)).toBeNull();
  });
});

describe("assunto do WhatsApp → tipo sugerido", () => {
  it("todo tipo sugerido existe", async () => {
    const { TIPO_DO_ASSUNTO } = await import("../../../apps/atendimento/src/lib/posvendaCasos");
    for (const t of Object.values(TIPO_DO_ASSUNTO)) expect(FLUXO[t]).toBeDefined();
  });
  it("sem repetir e na ordem", async () => {
    const { tiposSugeridos } = await import("../../../apps/atendimento/src/lib/posvendaCasos");
    expect(tiposSugeridos(["avaria", "embalagem", "ameaca", "faltou_item"])).toEqual(["avaria", "faltante"]);
    expect(tiposSugeridos(["ameaca"])).toEqual([]);
  });
});

describe("arrependimento segue o fluxo do dono do processo", () => {
  const prox = (passo: string, opcao: string) =>
    passoDe("arrependimento", passo)!.opcoes.find((o) => o.id === opcao)!;
  it("dentro do prazo pede fotos ANTES de decidir se está lacrado", () => {
    expect(prox("prazo", "sim").proximo).toBe("fotos");
    expect(prox("fotos", "recebidas").proximo).toBe("estado");
  });
  it("produto conferido: o cliente escolhe reembolso ou troca", () => {
    expect(prox("conferir", "sim").proximo).toBe("escolha");
    expect(prox("escolha", "integral").proximo).toBe("reembolso_integral");
    expect(prox("escolha", "troca").proximo).toBe("troca");
    expect(prox("troca", "enviado").desfecho).toBe("troca");
  });
  it("aberto e sem defeito continua recusado; com defeito vira caso de defeito", () => {
    expect(prox("aberto", "nao").proximo).toBe("recusa_aberto");
    expect(prox("aberto", "sim").mudaPara).toBe("defeito");
  });
});

// ── Atalhos de mensagem (23/11/2026) ─────────────────────────────────────────
import { ATALHOS, ATALHOS_DO_PASSO, atalhosDoPasso } from "../../../apps/atendimento/src/lib/posvendaAtalhos";

describe("atalhos de mensagem do pós-venda", () => {
  it("o nome da barra é minúsculo, sem acento, com _", () => {
    for (const b of Object.keys(ATALHOS)) expect(b).toMatch(/^[a-z0-9_]{2,40}$/);
  });

  it("todo atalho usado num passo está cadastrado, e todo cadastrado é usado", () => {
    const usados = new Set(Object.values(ATALHOS_DO_PASSO).flatMap((m) => Object.values(m).flat()));
    for (const b of usados) expect(ATALHOS[b], `/${b} usado e não cadastrado`).toBeTruthy();
    for (const b of Object.keys(ATALHOS)) expect(usados.has(b), `/${b} cadastrado e nunca usado`).toBe(true);
  });

  it("todo passo citado existe no roteiro daquele tipo", () => {
    for (const [tipo, passos] of Object.entries(ATALHOS_DO_PASSO)) {
      for (const id of Object.keys(passos)) {
        if (tipo === "*") expect(FLUXOS.some((f) => f.passos.some((p) => p.id === id)), id).toBe(true);
        else expect(FLUXO[tipo as keyof typeof FLUXO]?.passos.some((p) => p.id === id), `${tipo}.${id}`).toBe(true);
      }
    }
  });

  it("os passos que já têm mensagem pronta também têm atalho", () => {
    for (const f of FLUXOS) for (const p of f.passos) {
      if (p.mensagem) expect(atalhosDoPasso(f.tipo, p.id).length, `${f.tipo}.${p.id}`).toBeGreaterThan(0);
    }
  });

  it("as variáveis das mensagens são as que o atendimento conhece", () => {
    const conhecidas = new Set(["nome", "pedido", "entregue", "previsao", "rastreio", "valor"]);
    for (const [b, a] of Object.entries(ATALHOS)) {
      for (const m of a.texto.matchAll(/\{(\w+)\}/g)) expect(conhecidas.has(m[1]), `/${b}: {${m[1]}}`).toBe(true);
    }
  });
});

describe("as mensagens padrão na barra / das Conversas", () => {
  it("a migração mais nova tem EXATAMENTE os textos do código (senão rode gerar-sql-atalhos.mjs)", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { ATALHOS } = await import("../../../apps/atendimento/src/lib/posvendaAtalhos");
    const dir = join(__dirname, "../../../supabase/migrations");
    const ultima = readdirSync(dir).filter((f) => f.endsWith("_atalhos_posvenda_nas_conversas.sql")).sort().pop();
    expect(ultima, "nenhuma migração _atalhos_posvenda_nas_conversas.sql").toBeTruthy();
    const sql = readFileSync(join(dir, ultima!), "utf8");
    const m = /\$atalhos\$\n([\s\S]*?)\n\$atalhos\$/.exec(sql);
    expect(m).toBeTruthy();
    const doBanco = JSON.parse(m![1]) as Record<string, string>;
    const doCodigo = Object.fromEntries(Object.entries(ATALHOS).map(([k, a]) => [k, a.texto]));
    expect(doBanco).toEqual(doCodigo);
    // o CHECK de carbo_wa_respostas
    for (const k of Object.keys(doCodigo)) expect(k).toMatch(/^[a-z0-9_-]{1,24}$/);
  });
});
