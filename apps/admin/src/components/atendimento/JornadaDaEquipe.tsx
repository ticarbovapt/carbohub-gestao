// ─────────────────────────────────────────────────────────────────────────────
// Admin → Atendimento → Ao vivo: a JORNADA dia a dia (21/12/2026, 20261291).
// Pedido do dono do processo: quanto da jornada cadastrada a pessoa ficou com
// o app aberto, e se ela atende dentro e fora do horário.
// Por dia: a jornada, quando abriu e fechou o app, o tempo com e sem o app
// dentro da jornada, as mensagens enviadas dentro dela e o que houve fora.
// ⚠️ Sem pausa: ninguém sinaliza pausa (decisão dele). As contas vêm do banco
// (`carbo_atend_jornada`); aqui só se soma e formata (`lib/jornadaAtendimento`).
// ⚠️ Com mais de uma pessoa e nenhuma escolhida, a tabela é o RESUMO por pessoa;
// clicar na linha (ou no cartão do atendente) abre os dias dela.
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo } from "react";
import { CaixaTabela, ErroDeLeitura, intervaloDoAtalho, numero, useParamUrl } from "@carbo/shell";
import { Loader2, X } from "lucide-react";
import { useJornadaEquipe } from "@/hooks/useJornadaEquipe";
import {
  diaCurto, diaMenos, horaBr, pctComApp, porPessoa, temJornada, totalDaJornada,
  type JornadaLinha, type JornadaPessoa,
} from "@/lib/jornadaAtendimento";
import { fmtMinutos } from "@/lib/producaoAtendimento";

const PERIODOS = [7, 14, 30] as const;
const AUSENCIA: Record<string, string> = { folga: "Folga", ferias: "Férias", atestado: "Atestado", outro: "Ausente" };

const thBase = "px-3 py-2 text-xs font-medium text-muted-foreground";
const th = `${thBase} text-right`;
const thEsq = `${thBase} text-left`;
const td = "px-3 py-2.5 text-right align-top tabular-nums";
const tdEsq = "px-3 py-2.5 text-left align-top tabular-nums";
const sub = "block text-[11px] font-normal text-muted-foreground";

export function JornadaDaEquipe({ pessoa, onPessoa }: { pessoa: string; onPessoa: (id: string | null) => void }) {
  const [diasUrl, setDias] = useParamUrl("jornada", "7", { replace: true });
  const dias = PERIODOS.find((n) => String(n) === diasUrl) ?? 7;
  const hoje = intervaloDoAtalho("today").from;
  const q = useJornadaEquipe(diaMenos(hoje, dias - 1), hoje);
  const d = q.data;
  const pessoas = useMemo(() => porPessoa(d), [d]);
  const escolhida = pessoas.find((p) => p.user_id === pessoa) ?? (pessoas.length === 1 ? pessoas[0] : null);

  // Front antes do SQL: sem a função não há o que mostrar.
  if (!q.error && !q.isLoading && d === null) return null;

  return (
    <div className="space-y-2" data-jornada>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-semibold text-muted-foreground">Jornada</h2>
        <div className="inline-flex rounded-lg border p-0.5 text-xs" role="tablist" aria-label="Período da jornada">
          {PERIODOS.map((n) => (
            <button key={n} type="button" role="tab" aria-selected={n === dias}
              onClick={() => setDias(n === 7 ? null : String(n))}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${n === dias ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              {n} dias
            </button>
          ))}
        </div>
        {escolhida && pessoas.length > 1 && (
          <button type="button" onClick={() => onPessoa(null)}
            className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs text-primary hover:bg-primary/20">
            {escolhida.nome ?? "Sem nome"}<X className="h-3 w-3" />
          </button>
        )}
        {q.isFetching && d && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="Atualizando" />}
      </div>

      {q.error ? (
        <ErroDeLeitura erro={q.error} tentar={() => q.refetch()} o="a jornada" />
      ) : !d ? (
        <div className="flex items-center gap-2 rounded-lg border p-4 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />Carregando…
        </div>
      ) : pessoas.length === 0 ? (
        <div className="rounded-lg border p-4 text-sm text-muted-foreground">Ninguém na equipe da célula.</div>
      ) : escolhida ? (
        <DiasDaPessoa p={escolhida} hoje={d.hoje} />
      ) : (
        <ResumoPorPessoa pessoas={pessoas} onPessoa={onPessoa} />
      )}
    </div>
  );
}

/** "7h50 de 9h00" + "87%". Sem medida = "—". */
function ComApp({ online, decorrida, pct, nota }: { online: number | null; decorrida: number | null; pct: number | null; nota?: string | null }) {
  if (online == null || decorrida == null) return <>—</>;
  return (
    <>
      {online > 0 ? fmtMinutos(online) : "0 min"} <span className="font-normal text-muted-foreground">de {fmtMinutos(decorrida)}</span>
      {(pct != null || nota) && <span className={sub}>{[pct != null ? `${pct}%` : null, nota].filter(Boolean).join(" · ")}</span>}
    </>
  );
}

function Fora({ min, msgs, medida }: { min: number; msgs: number; medida: boolean }) {
  const app = medida && min >= 1;
  if (!app && msgs === 0) return <>—</>;
  return (
    <>
      {msgs > 0 ? `${numero(msgs)} ${msgs === 1 ? "mensagem" : "mensagens"}` : "0 mensagens"}
      {app && <span className={sub}>{fmtMinutos(min)} de app</span>}
    </>
  );
}

function DiasDaPessoa({ p, hoje }: { p: JornadaPessoa; hoje: string }) {
  const total = useMemo(() => totalDaJornada(p.linhas), [p.linhas]);
  return (
    <CaixaTabela className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/30">
            <th className={thEsq}>Dia</th>
            <th className={thEsq}>Jornada</th>
            <th className={thEsq}>App aberto</th>
            <th className={th}>Com o app</th>
            <th className={th}>Sem o app</th>
            <th className={th}>Mensagens na jornada</th>
            <th className={th}>Fora da jornada</th>
            <th className={thEsq}>1ª e última mensagem</th>
          </tr>
        </thead>
        <tbody>
          {p.linhas.map((l) => <LinhaDia key={l.dia} l={l} hoje={hoje} />)}
          {p.linhas.length > 1 && (
            <tr className="border-t bg-muted/20 font-medium" data-jornada-total>
              <td className={tdEsq}>Período</td>
              <td className={tdEsq}>{total.dias} {total.dias === 1 ? "dia medido" : "dias medidos"}</td>
              <td />
              <td className={td}>
                {total.dias > 0 ? <ComApp online={total.online_min} decorrida={total.decorrida_min} pct={total.pct} /> : "—"}
              </td>
              <td className={td}>{total.dias > 0 ? fmtMinutos(total.sem_app_min) : "—"}</td>
              <td className={td}>{numero(total.enviadas_dentro)}</td>
              <td className={td}><Fora min={total.online_fora_min} msgs={total.enviadas_fora} medida /></td>
              <td />
            </tr>
          )}
        </tbody>
      </table>
    </CaixaTabela>
  );
}

function LinhaDia({ l, hoje }: { l: JornadaLinha; hoje: string }) {
  const jornada = temJornada(l);
  const semMsg = jornada && (l.enviadas_dentro ?? 0) === 0 && (l.decorrida_min ?? 0) > 0;
  return (
    <tr className="border-b last:border-b-0" data-jornada-dia={l.dia}>
      <td className={tdEsq}>
        {diaCurto(l.dia)}
        {l.dia === hoje && <span className={sub}>hoje</span>}
      </td>
      <td className={tdEsq}>
        {l.ausencia ? AUSENCIA[l.ausencia] ?? "Ausente"
          : l.escala_inicio ? `${l.escala_inicio} – ${l.escala_fim}` : "Sem jornada"}
      </td>
      <td className={tdEsq}>
        {!l.medida ? "—" : l.entrou ? `${horaBr(l.entrou)} – ${l.online_agora ? "agora" : horaBr(l.saiu)}` : "Não abriu"}
      </td>
      <td className={td}>
        {jornada && l.medida
          ? <ComApp online={l.online_min} decorrida={l.decorrida_min} pct={pctComApp(l)} nota={l.parcial ? "medido em parte" : null} />
          : "—"}
      </td>
      <td className={td}>{jornada && l.medida ? fmtMinutos(l.sem_app_min ?? 0).replace("<1 min", "0 min") : "—"}</td>
      <td className={`${td} ${semMsg ? "text-amber-600" : ""}`}>{jornada ? numero(l.enviadas_dentro ?? 0) : "—"}</td>
      <td className={td}><Fora min={l.online_fora_min} msgs={l.enviadas_fora} medida={l.medida} /></td>
      <td className={tdEsq}>{l.primeira_msg ? `${horaBr(l.primeira_msg)} – ${horaBr(l.ultima_msg)}` : "—"}</td>
    </tr>
  );
}

function ResumoPorPessoa({ pessoas, onPessoa }: { pessoas: JornadaPessoa[]; onPessoa: (id: string | null) => void }) {
  return (
    <CaixaTabela className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/30">
            <th className={thEsq}>Atendente</th>
            <th className={th}>Dias medidos</th>
            <th className={th}>Com o app</th>
            <th className={th}>Sem o app</th>
            <th className={th}>Mensagens na jornada</th>
            <th className={th}>Fora da jornada</th>
            <th className={th}>Dias sem mensagem</th>
          </tr>
        </thead>
        <tbody>
          {pessoas.map((p) => {
            const t = totalDaJornada(p.linhas);
            return (
              <tr key={p.user_id} className="cursor-pointer border-b transition-colors last:border-b-0 hover:bg-muted/40"
                data-jornada-pessoa={p.user_id} onClick={() => onPessoa(p.user_id)}>
                <td className="px-3 py-2.5 text-left align-top">
                  <button type="button" className="font-medium hover:underline">{p.nome ?? "Sem nome"}</button>
                </td>
                <td className={td}>{t.dias}</td>
                <td className={td}>{t.dias > 0 ? <ComApp online={t.online_min} decorrida={t.decorrida_min} pct={t.pct} /> : "—"}</td>
                <td className={td}>{t.dias > 0 ? fmtMinutos(t.sem_app_min) : "—"}</td>
                <td className={td}>{numero(t.enviadas_dentro)}</td>
                <td className={td}><Fora min={t.online_fora_min} msgs={t.enviadas_fora} medida /></td>
                <td className={`${td} ${t.dias_sem_mensagem > 0 ? "text-amber-600" : ""}`}>{t.dias_sem_mensagem}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </CaixaTabela>
  );
}
