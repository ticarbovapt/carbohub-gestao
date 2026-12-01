import { describe, it, expect } from "vitest";
import {
  CABECALHO, campoCsv, montarRelatorio, nomeArquivo, numeroCsv, paraCsv,
} from "../../../apps/admin/src/lib/relatorioCelula";
import type { LinhaCelula, PainelCelula } from "../../../apps/admin/src/hooks/usePainelCelula";

const L = (semana: string, chave: string, x: Partial<LinhaCelula> = {}): LinhaCelula => ({
  semana, chave, respondidas: 0, primeiras: 0, dentro_meta: 0, tmr_util_mediana: null,
  tmr_util_p90: null, tmr_mediana: null, pedem: 0, pedem_encerradas: 0, sla_base: 0, perdidas: 0,
  fechadas_sem_resposta: 0, fcr: 0, fcr_base: 0, mensagens: 0, falharam: 0, resolvidas: 0,
  resolvidas_maduras: 0, reabertas_maduras: 0, casos_abertos: 0, casos_encerrados: 0, caso_horas_mediana: null,
  reembolsos: 0, reembolsos_valor: 0, monit_avaliadas: 0, monit_media: null, monit_falhas: 0,
  mkt_respondidas: 0, mkt_ml: 0, mkt_shopee: 0, mkt_tmr_util_mediana: null, ...x,
});

const D: PainelCelula = {
  gerado_em: "", hoje: "2026-12-01", semanas: ["2026-11-22", "2026-11-29"],
  config: { meta_resposta_min: 15, meta_sla_pct: 90, hora_inicio: "08:00", hora_fim: "18:00" },
  numeros: [], numero: null,
  pessoas: [
    { user_id: "a", nome: "Ana; Souza", avatar_url: null, papel: "atendente", ativo: true, na_equipe: true },
    { user_id: "b", nome: "Bruno", avatar_url: null, papel: null, ativo: null, na_equipe: false },
  ],
  linhas: [],
};
const dados: Record<string, LinhaCelula> = {
  "2026-11-22|a": L("2026-11-22", "a", { respondidas: 40, dentro_meta: 30, tmr_util_mediana: 12.345, reembolsos_valor: 1234.5,
                                      mkt_respondidas: 6, mkt_ml: 4, mkt_shopee: 2, mkt_tmr_util_mediana: 33.33 }),
  "2026-11-22|*": L("2026-11-22", "*", { respondidas: 50, dentro_meta: 45, sla_base: 60 }),
};
const linha = (s: string, c: string) => dados[`${s}|${c}`] ?? L(s, c);
const metaDe = (_s: string, c: string) => (c === "a" ? { meta: { respondidas: 35, dentro_meta_pct: 80 }, fator: 1 } : null);
const col = (nome: string) => CABECALHO.indexOf(nome);

describe("relatório do painel da célula", () => {
  it("uma linha por semana × pessoa e o Time", () => {
    const r = montarRelatorio(D, linha, metaDe);
    expect(r.length).toBe(1 + 2 * 3);
    expect(r[0]).toBe(CABECALHO);
    expect(r[1][3]).toBe("Ana; Souza");
    expect(r[2][4]).toBe("Fora da equipe");
    expect(r[3][3]).toBe("Time");
  });

  it("números crus, vírgula decimal, vazio quando não há medida", () => {
    const r = montarRelatorio(D, linha, metaDe);
    expect(r[1][col("Respondidas")]).toBe("46");              // WhatsApp + marketplace
    expect(r[1][col("Respondidas no WhatsApp")]).toBe("40");
    expect(r[1][col("Respostas no Mercado Livre")]).toBe("4");
    expect(r[1][col("Respostas na Shopee")]).toBe("2");
    expect(r[1][col("Tempo de resposta no marketplace (min, mediana útil)")]).toBe("33,3");
    expect(r[1][col("Tempo de resposta (min, mediana útil)")]).toBe("12,3");
    expect(r[1][col("Dentro da meta (%)")]).toBe("75");        // pessoa: ÷ respondidas
    expect(r[3][col("Dentro da meta (%)")]).toBe("75");        // time: ÷ base do SLA (45/60)
    expect(r[1][col("Reembolsos (R$)")]).toBe("1234,5");
    expect(r[1][col("Nota da monitoria")]).toBe("");
  });

  it("meta julgada na semana fechada e não na em andamento", () => {
    const r = montarRelatorio(D, linha, metaDe);
    expect(r[1][col("Meta · Respondidas")]).toBe("35");
    expect(r[1][col("Atingiu · Respondidas")]).toBe("sim");
    expect(r[1][col("Atingiu · Dentro da meta")]).toBe("não");
    expect(r[1][col("Metas batidas")]).toBe("1");
    expect(r[1][col("Metas avaliadas")]).toBe("2");
    expect(r[4][2]).toBe("em andamento");
    expect(r[4][col("Atingiu · Respondidas")]).toBe("");
    expect(r[4][col("Metas avaliadas")]).toBe("");
  });

  it("só a semana pedida", () => {
    expect(montarRelatorio(D, linha, metaDe, ["2026-11-22"]).length).toBe(4);
  });

  it("CSV que o Excel abre", () => {
    expect(campoCsv('a;b')).toBe('"a;b"');
    expect(campoCsv('diz "oi"')).toBe('"diz ""oi"""');
    const csv = paraCsv([["x", "1,5"], ["Ana; Souza", ""]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toBe('﻿x;1,5\r\n"Ana; Souza";\r\n');
    expect(numeroCsv(null)).toBe("");
    expect(numeroCsv(100, 1)).toBe("100");
  });

  it("nome do arquivo com período e número", () => {
    expect(nomeArquivo(["2026-11-22", "2026-11-29"], null)).toBe("painel-celula-2026-11-22-a-2026-12-05.csv");
    expect(nomeArquivo(["2026-11-22"], "CarboZé SAC")).toBe("painel-celula-carboze-sac-2026-11-22-a-2026-11-28.csv");
  });
});
