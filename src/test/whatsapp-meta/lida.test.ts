import { describe, it, expect } from "vitest";
import { conversaNaoLida } from "../../../apps/atendimento/src/lib/conversas";

const T = (h: number) => new Date(Date.UTC(2026, 11, 3, h)).toISOString();

describe("conversaNaoLida — lida/não lida do time (20261256)", () => {
  it("sem leitura: mensagem sem resposta é não lida (como antes)", () => {
    expect(conversaNaoLida({ aguardando: 1, ultima_entrada_em: T(10), ultima_resposta_em: null }, null)).toBe(true);
  });
  it("sem leitura e sem nada esperando: lida", () => {
    expect(conversaNaoLida({ aguardando: 0, ultima_entrada_em: T(10), ultima_resposta_em: T(11) }, null)).toBe(false);
  });
  it("atendente abriu depois da última mensagem do cliente: lida, mesmo sem resposta", () => {
    expect(conversaNaoLida({ aguardando: 2, ultima_entrada_em: T(10), ultima_resposta_em: null },
      { lido_ate: T(11), nao_lida_em: null })).toBe(false);
  });
  it("cliente escreveu de novo depois da leitura: não lida", () => {
    expect(conversaNaoLida({ aguardando: 2, ultima_entrada_em: T(12), ultima_resposta_em: null },
      { lido_ate: T(11), nao_lida_em: null })).toBe(true);
  });
  it("marcada não lida à mão depois de ler: não lida, mesmo sem nada esperando", () => {
    expect(conversaNaoLida({ aguardando: 0, ultima_entrada_em: T(9), ultima_resposta_em: T(10) },
      { lido_ate: T(11), nao_lida_em: T(12) })).toBe(true);
  });
  it("marcada não lida e depois lida: lida", () => {
    expect(conversaNaoLida({ aguardando: 1, ultima_entrada_em: T(10), ultima_resposta_em: null },
      { lido_ate: T(13), nao_lida_em: T(12) })).toBe(false);
  });
  it("marcada não lida e alguém respondeu depois (o gestor, que é fantasma): lida", () => {
    expect(conversaNaoLida({ aguardando: 0, ultima_entrada_em: T(10), ultima_resposta_em: T(13) },
      { lido_ate: T(11), nao_lida_em: T(12) })).toBe(false);
  });
});
