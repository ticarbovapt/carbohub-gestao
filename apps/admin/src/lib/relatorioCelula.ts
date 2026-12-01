// ─────────────────────────────────────────────────────────────────────────────
// O relatório do Painel da célula em planilha (botão "Exportar"). Uma linha por
// semana × atendente (e o Time), com os MESMOS números da tela: as medidas vêm
// do banco (20261218) e as metas de `metaAtendente.ts` (20261237).
// PURO — testado em src/test/atendimento/relatorioCelula.test.ts.
//
// ⚠️ CSV com `;` e vírgula decimal, com BOM: é o que o Excel em português abre
//    direto, com acento e coluna certos (o mesmo do "Exportar CSV" dos Quadros).
// ⚠️ Os números saem CRUS (minutos, %, R$ sem símbolo), para dar para somar e
//    filtrar na planilha. Vazio = não há o que medir, nunca zero inventado.
// ⚠️ Semana em andamento sai, marcada, e sem julgar meta (como na tela).
// ⚠️ "Respondidas" = WhatsApp + marketplace (a mesma conta da meta); as partes
//    vêm ao lado. "Dentro da meta" continua sobre as do WhatsApp.
// ─────────────────────────────────────────────────────────────────────────────
import type { LinhaCelula, PainelCelula } from "@/hooks/usePainelCelula";
import { CAMPOS_META, alvo, avaliar, placar, realizado, respondidasTotal, type MetaSemana } from "./metaAtendente";

type MetaDaLinha = Pick<MetaSemana, "meta" | "fator"> | null;

const pct = (a: number, b: number) => (b > 0 ? (100 * a) / b : null);
const somaDias = (iso: string, n: number) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};
const dataBR = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${a}`; };

/** Número para a planilha: vírgula decimal, sem milhar; nulo = vazio. */
export function numeroCsv(v: number | null | undefined, casas = 0): string {
  if (v == null || !Number.isFinite(v)) return "";
  const f = Number(v.toFixed(casas));
  return String(f).replace(".", ",");
}

/** Um campo de CSV com `;`: aspas quando precisa, e aspas dobradas dentro. */
export function campoCsv(v: string): string {
  return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function paraCsv(linhas: string[][]): string {
  return "﻿" + linhas.map((l) => l.map(campoCsv).join(";")).join("\r\n") + "\r\n";
}

export const CABECALHO = [
  "Semana (início)", "Semana (fim)", "Situação da semana", "Atendente", "Papel",
  "Respondidas", "Respondidas no WhatsApp", "Respostas no Mercado Livre", "Respostas na Shopee",
  "Pediram resposta", "Tempo de resposta (min, mediana útil)", "90% respondidas em até (min)",
  "Tempo de resposta no marketplace (min, mediana útil)",
  "Dentro da meta (%)", "Perdidas", "Fechadas sem resposta", "Resolvidas no 1º contato (%)",
  "Conversas resolvidas", "Reabertas (%)", "Mensagens enviadas", "Mensagens que falharam",
  "Casos abertos", "Casos encerrados", "Tempo do caso (h, mediana)", "Reembolsos pedidos", "Reembolsos (R$)",
  "Monitorias avaliadas", "Nota da monitoria", "Falhas críticas",
  ...CAMPOS_META.flatMap((c) => [`Meta · ${c.curto}`, `Atingiu · ${c.curto}`]),
  "Metas batidas", "Metas avaliadas",
];

function linhaCsv(semana: string, andamento: boolean, nome: string, papel: string,
                  l: LinhaCelula, time: boolean, meta: MetaDaLinha): string[] {
  const metas = CAMPOS_META.flatMap((c) => {
    const m = alvo(c.campo, meta);
    const r = andamento ? null : avaliar(c.campo, realizado(c.campo, l, time), m);
    return [numeroCsv(m, 1), r === "atingiu" ? "sim" : r === "faltou" ? "não" : ""];
  });
  const pl = andamento ? null : placar(l, meta, time);
  return [
    dataBR(semana), dataBR(somaDias(semana, 6)), andamento ? "em andamento" : "fechada", nome, papel,
    numeroCsv(respondidasTotal(l)), numeroCsv(l.respondidas), numeroCsv(l.mkt_ml ?? 0), numeroCsv(l.mkt_shopee ?? 0),
    numeroCsv(l.pedem), numeroCsv(l.tmr_util_mediana, 1), numeroCsv(l.tmr_util_p90, 1),
    numeroCsv(l.mkt_tmr_util_mediana, 1),
    numeroCsv(pct(l.dentro_meta, time ? l.sla_base : l.respondidas), 1), numeroCsv(l.perdidas),
    numeroCsv(l.fechadas_sem_resposta), numeroCsv(pct(l.fcr, l.fcr_base), 1),
    numeroCsv(l.resolvidas), numeroCsv(pct(l.reabertas_maduras, l.resolvidas_maduras), 1),
    numeroCsv(l.mensagens), numeroCsv(l.falharam),
    numeroCsv(l.casos_abertos), numeroCsv(l.casos_encerrados), numeroCsv(l.caso_horas_mediana, 1),
    numeroCsv(l.reembolsos), numeroCsv(l.reembolsos_valor, 2),
    numeroCsv(l.monit_avaliadas), numeroCsv(l.monit_media, 1), numeroCsv(l.monit_falhas),
    ...metas,
    pl ? String(pl.atingiu) : "", pl ? String(pl.total) : "",
  ];
}

const PAPEL: Record<string, string> = { atendente: "Atendente", lider: "Líder" };

/**
 * As linhas da planilha (com o cabeçalho). `semanas` = quais semanas do painel
 * entram (todas, por padrão). A semana em andamento é a ÚLTIMA do painel.
 */
export function montarRelatorio(
  d: PainelCelula,
  linha: (semana: string, chave: string) => LinhaCelula,
  metaDe: (semana: string, chave: string) => MetaDaLinha,
  semanas: string[] = d.semanas,
): string[][] {
  const ultima = d.semanas[d.semanas.length - 1];
  const out: string[][] = [CABECALHO];
  for (const s of semanas) {
    const andamento = s === ultima;
    for (const p of d.pessoas) {
      const papel = !p.na_equipe ? "Fora da equipe" : p.ativo === false ? "Saiu da equipe" : PAPEL[p.papel ?? ""] ?? "";
      const meta = p.na_equipe && p.papel === "atendente" ? metaDe(s, p.user_id) : null;
      out.push(linhaCsv(s, andamento, p.nome, papel, linha(s, p.user_id), false, meta));
    }
    out.push(linhaCsv(s, andamento, "Time", "", linha(s, "*"), true, metaDe(s, "*")));
  }
  return out;
}

/** O nome do arquivo: período e, se houver filtro, o número. */
export function nomeArquivo(semanas: string[], numeroRotulo: string | null): string {
  const ini = semanas[0] ?? "";
  const fim = semanas.length ? somaDias(semanas[semanas.length - 1], 6) : "";
  const num = numeroRotulo
    ? "-" + numeroRotulo.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase()
    : "";
  return `painel-celula${num}-${ini}-a-${fim}.csv`;
}
