// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Ao vivo: a PRODUÇÃO DO DIA por pessoa (21/12/2026).
// Hoje ou ontem (`?producao=ontem`): respondidas, tempo, conversas, enviadas,
// mensagens por conversa, resolvidas, marketplace e a faixa de atividade por
// hora. As contas vêm do banco (`carbo_atend_producao`); a tela só divide,
// soma e formata (`lib/producaoAtendimento.ts`).
// ⚠️ É por PESSOA em TODOS os números: o que foi enviado fora da célula aparece
// embaixo do número ("31 no CarboZé"), não some.
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo } from "react";
import { CaixaTabela, ErroDeLeitura, intervaloDoAtalho, numero, useParamUrl } from "@carbo/shell";
import { Loader2 } from "lucide-react";
import { useProducaoAtendimento, type Producao, type ProducaoPessoa } from "@/hooks/useProducaoAtendimento";
import { usePresencaEquipe } from "@/hooks/usePresencaEquipe";
import { onlineMin, type PresencaEquipe } from "@/lib/presencaAtendimento";
import {
  fmtMinutos, foraDaCelula, horasDaFaixa, linhasDaProducao, porConversa, totalDaProducao,
} from "@/lib/producaoAtendimento";

const DIAS = [
  { id: "hoje", rotulo: "Hoje" },
  { id: "ontem", rotulo: "Ontem" },
] as const;

export function ProducaoDoDia() {
  const [diaUrl, setDia] = useParamUrl("producao", "hoje", { replace: true });
  const ontem = diaUrl === "ontem";
  const dia = intervaloDoAtalho(ontem ? "yesterday" : "today").from;
  const q = useProducaoAtendimento(dia, !ontem);
  const presenca = usePresencaEquipe(dia, !ontem).data ?? null;
  const d = q.data;

  return (
    <section className="space-y-2" data-producao>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-semibold text-muted-foreground">Produção</h2>
        <div className="inline-flex rounded-lg border p-0.5 text-xs" role="tablist" aria-label="Dia da produção">
          {DIAS.map((x) => {
            const ativo = (x.id === "ontem") === ontem;
            return (
              <button key={x.id} type="button" role="tab" aria-selected={ativo}
                onClick={() => setDia(x.id === "hoje" ? null : x.id)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${ativo ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                {x.rotulo}
              </button>
            );
          })}
        </div>
        {q.isFetching && d && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="Atualizando" />}
      </div>

      {q.error ? (
        <ErroDeLeitura erro={q.error} tentar={() => q.refetch()} o="a produção" />
      ) : !d ? (
        <div className="flex items-center gap-2 rounded-lg border p-4 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />Carregando…
        </div>
      ) : (
        <>
          <Numeros d={d} />
          <Tabela d={d} presenca={presenca} />
        </>
      )}
    </section>
  );
}

/** O dia de cada número: quanto pediu resposta, quanto foi respondido e quanto ainda espera. */
function Numeros({ d }: { d: Producao }) {
  const lista = d.numeros.filter((n) => n.pedem > 0 || n.mensagens > 0);
  if (lista.length === 0) return null;
  return (
    <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(100%,15rem),1fr))]">
      {lista.map((n) => (
        <div key={n.id} className="rounded-lg border p-3" data-producao-numero={n.id}>
          <p className="flex items-center gap-2 text-sm font-medium">
            <span className="min-w-0 truncate">{n.rotulo}</span>
            {!n.celula && <span className="shrink-0 rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">fora da célula</span>}
          </p>
          <dl className="mt-2 grid grid-cols-4 gap-1 text-center">
            {[
              ["pediram", n.pedem, ""],
              ["respondidas", n.respondidas, ""],
              ["esperando", n.aguardando, n.aguardando > 0 ? "text-amber-600" : ""],
              ["enviadas", n.mensagens, ""],
            ].map(([rotulo, valor, cor]) => (
              <div key={rotulo as string}>
                <dd className={`text-base font-semibold tabular-nums ${cor}`}>{numero(valor as number)}</dd>
                <dt className="text-[10px] text-muted-foreground">{rotulo}</dt>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

function Tabela({ d, presenca }: { d: Producao; presenca: PresencaEquipe | null }) {
  const linhas = useMemo(() => linhasDaProducao(d.pessoas), [d.pessoas]);
  const horas = useMemo(() => horasDaFaixa(linhas, d.config.hora_inicio, d.config.hora_fim), [linhas, d.config]);
  const total = useMemo(() => totalDaProducao(linhas), [linhas]);
  const temMkt = total.mkt > 0;

  if (linhas.length === 0) {
    return <div className="rounded-lg border p-4 text-sm text-muted-foreground">Nenhuma atividade.</div>;
  }
  const thBase = "px-3 py-2 text-xs font-medium text-muted-foreground";
  const th = `${thBase} text-right`;
  const thEsq = `${thBase} text-left`;
  const td = "px-3 py-2.5 text-right align-top tabular-nums";
  return (
    <CaixaTabela className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/30">
            <th className={thEsq}>Pessoa</th>
            <th className={th}>Respondidas</th>
            <th className={th}>Tempo de resposta</th>
            <th className={th}>Conversas</th>
            <th className={th}>Enviadas</th>
            <th className={th}>Por conversa</th>
            <th className={th}>Resolvidas</th>
            {temMkt && <th className={th}>Marketplace</th>}
            <th className={thEsq}>Atividade por hora</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((p) => <Linha key={p.chave} p={p} d={d} horas={horas} temMkt={temMkt} td={td} online={p.na_equipe ? onlineMin(presenca, p.chave) : null} />)}
          {linhas.length > 1 && (
            <tr className="border-t bg-muted/20 font-medium" data-producao-total>
              <td className="px-3 py-2.5 text-left">Total</td>
              <td className={td}>{numero(total.respondidas)}</td>
              <td className={`${td} text-muted-foreground`}>—</td>
              <td className={`${td} text-muted-foreground`}>—</td>
              <td className={td}>{numero(total.mensagens)}</td>
              <td className={`${td} text-muted-foreground`}>—</td>
              <td className={td}>{numero(total.resolvidas)}</td>
              {temMkt && <td className={td}>{numero(total.mkt)}</td>}
              <td />
            </tr>
          )}
        </tbody>
      </table>
    </CaixaTabela>
  );
}

function Linha({ p, d, horas, temMkt, td, online }: { p: ProducaoPessoa; d: Producao; horas: number[]; temMkt: boolean; td: string; online: number | null }) {
  const fora = foraDaCelula(p, d);
  const razao = porConversa(p);
  const sub = "block text-[11px] font-normal text-muted-foreground";
  return (
    <tr className="border-b last:border-b-0" data-producao-pessoa={p.chave}>
      <td className="px-3 py-2.5 text-left align-top">
        <span className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-[11px] font-semibold">
            {p.avatar_url ? <img src={p.avatar_url} alt="" className="h-full w-full object-cover" /> : (p.nome ?? "?").slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{p.nome ?? "Sem nome"}</span>
            {!p.na_equipe && <span className={sub}>fora da equipe</span>}
            {online != null && <span className={sub} data-producao-online>online {online > 0 ? fmtMinutos(online) : "0 min"}</span>}
            {(p.pausa_min ?? 0) > 0 && <span className={sub}>em pausa {fmtMinutos(p.pausa_min)}</span>}
          </span>
        </span>
      </td>
      <td className={td}>
        {numero(p.respondidas)}
        {p.respondidas > 0 && <span className={sub}>{numero(p.dentro_meta)} na meta</span>}
      </td>
      <td className={td}>{fmtMinutos(p.tmr_util_mediana ?? p.tmr_mediana)}</td>
      <td className={td}>{numero(p.conversas)}</td>
      <td className={td}>
        {numero(p.mensagens)}
        {fora.mensagens > 0 && (
          <span className={`${sub} text-amber-700 dark:text-amber-400`}>
            {numero(fora.mensagens)} {fora.rotulo ? `no ${fora.rotulo}` : "fora da célula"}
          </span>
        )}
        {p.falharam > 0 && <span className={`${sub} text-red-600`}>{numero(p.falharam)} {p.falharam === 1 ? "falhou" : "falharam"}</span>}
      </td>
      <td className={td}>{razao == null ? "—" : razao.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td>
      <td className={td}>{numero(p.resolvidas)}</td>
      {temMkt && (
        <td className={td}>
          {p.mkt_ml + p.mkt_shopee > 0 ? numero(p.mkt_ml + p.mkt_shopee) : "—"}
          {p.mkt_ml + p.mkt_shopee > 0 && (
            <span className={sub}>
              {[p.mkt_ml > 0 ? `${numero(p.mkt_ml)} ML` : null, p.mkt_shopee > 0 ? `${numero(p.mkt_shopee)} Shopee` : null].filter(Boolean).join(" · ")}
            </span>
          )}
        </td>
      )}
      <td className="px-3 py-2.5 align-top">
        <FaixaDeHoras p={p} horas={horas} />
      </td>
    </tr>
  );
}

/** Uma barra por hora do dia (Brasília), da altura das mensagens enviadas naquela hora. */
function FaixaDeHoras({ p, horas }: { p: ProducaoPessoa; horas: number[] }) {
  const max = Math.max(1, ...horas.map((h) => p.por_hora[String(h)] ?? 0));
  if (p.mensagens === 0) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <div className="min-w-[9rem]">
      <div className="flex h-7 items-end gap-px" role="img"
        aria-label={`Mensagens por hora: ${horas.filter((h) => p.por_hora[String(h)]).map((h) => `${h}h ${p.por_hora[String(h)]}`).join(", ")}`}>
        {horas.map((h) => {
          const n = p.por_hora[String(h)] ?? 0;
          return (
            <span key={h} data-dica={`${h}h · ${n}`}
              className={`flex-1 rounded-sm ${n > 0 ? "bg-primary/70" : "bg-muted"}`}
              style={{ height: n > 0 ? `${Math.max(18, Math.round((n / max) * 100))}%` : "3px" }} />
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[10px] tabular-nums text-muted-foreground">
        <span>{horas[0]}h</span>
        <span>{p.primeira_hora} – {p.ultima_hora}</span>
        <span>{horas[horas.length - 1] + 1}h</span>
      </div>
    </div>
  );
}
