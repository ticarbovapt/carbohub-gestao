// ─────────────────────────────────────────────────────────────────────────────
// Feedback 1:1 (migração 20261246, Etapa 9.5): os tipos e as peças de leitura.
// ⚠️ IDÊNTICO no Admin e no Atendimento (`components/feedback/Feedback1a1Ui.tsx`):
//    o gestor e o atendente leem o MESMO registro do mesmo jeito. Mudou um,
//    copie para o outro.
// ─────────────────────────────────────────────────────────────────────────────
import type { ReactNode } from "react";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Checkbox } from "@/components/ui/checkbox";

export interface SemanaNumeros {
  semana: string; respondidas: number; dentro_meta: number; tmr_util_mediana: number | null;
  /** Só o WhatsApp (20261287): o divisor do "Dentro da meta" — o marketplace não tem meta de tempo. Foto antiga não tem. */
  respondidas_whatsapp?: number;
  fechadas_sem_resposta: number; casos_encerrados: number; monit_media: number | null;
}
export interface Numeros1a1 { ate: string; semanas: SemanaNumeros[]; csat_notas: number; csat_media: number | null }
export interface Acao1a1 { id: string; texto: string; prazo: string | null; feita_em: string | null; feita_por_nome: string | null }
export interface Feedback1a1 {
  id: string; user_id: string; data: string; pontos_fortes: string | null; a_melhorar: string | null;
  /** Só a gestão recebe; na leitura do atendente vem nulo. */
  nota_privada: string | null;
  proximo_em: string | null; numeros: Numeros1a1 | null;
  criado_por_nome: string | null; criado_em: string; editado_em: string | null;
  ciente_em: string | null; comentario_atendente: string | null; acoes: Acao1a1[];
}

export const dataBR = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
};
const diaMes = (iso: string) => { const [, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}`; };
const somaDias = (iso: string, n: number) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};
/** Hoje em Brasília (AAAA-MM-DD). */
export const hojeBR = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const num = (n: number | null | undefined, casas = 0) =>
  n == null ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
function fmtMin(m: number | null | undefined) {
  if (m == null) return "—";
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60); const r = Math.round(m % 60);
  return r ? `${h} h ${String(r).padStart(2, "0")}` : `${h} h`;
}

/** As 4 semanas fechadas antes do 1:1 (e o CSAT de 28 dias). */
export function TabelaNumeros({ numeros }: { numeros: Numeros1a1 }) {
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Semana</th>
              <th className="px-3 py-2 text-right font-medium">Respondidas</th>
              <th className="px-3 py-2 text-right font-medium">Dentro da meta</th>
              <th className="px-3 py-2 text-right font-medium">Tempo de resposta</th>
              <th className="px-3 py-2 text-right font-medium">Fechadas sem resposta</th>
              <th className="px-3 py-2 text-right font-medium">Casos encerrados</th>
              <th className="px-3 py-2 text-right font-medium">Monitoria</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {numeros.semanas.map((s) => (
              <tr key={s.semana}>
                <td className="px-3 py-2 whitespace-nowrap">{diaMes(s.semana)} a {diaMes(somaDias(s.semana, 6))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{num(s.respondidas)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {(s.respondidas_whatsapp ?? s.respondidas) > 0
                    ? `${Math.min(100, Math.round((100 * s.dentro_meta) / (s.respondidas_whatsapp ?? s.respondidas)))}%` : "—"}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtMin(s.tmr_util_mediana)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${s.fechadas_sem_resposta > 0 ? "text-destructive" : ""}`}>
                  {num(s.fechadas_sem_resposta)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{num(s.casos_encerrados)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{num(s.monit_media, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        CSAT dos 28 dias: {numeros.csat_notas > 0
          ? `${num(numeros.csat_media, 1)} (${numeros.csat_notas} ${numeros.csat_notas === 1 ? "nota" : "notas"})`
          : "sem notas"}
      </p>
    </div>
  );
}

export function ListaCombinados({ acoes, onMarcar, desabilitado }: {
  acoes: Acao1a1[]; onMarcar?: (id: string, feita: boolean) => void; desabilitado?: boolean;
}) {
  const hoje = hojeBR();
  return (
    <ul className="space-y-1.5">
      {acoes.map((a) => {
        const atrasado = !a.feita_em && !!a.prazo && a.prazo < hoje;
        return (
          <li key={a.id} className="flex items-start gap-2 text-sm">
            <Checkbox className="mt-0.5" checked={!!a.feita_em} disabled={!onMarcar || desabilitado}
              onCheckedChange={(v) => onMarcar?.(a.id, v === true)} aria-label={a.texto} />
            <div className="min-w-0 flex-1">
              <span className={a.feita_em ? "text-muted-foreground line-through" : ""}>{a.texto}</span>
              {(a.prazo || a.feita_em) && (
                <span className={`ml-2 text-xs ${atrasado ? "text-destructive" : "text-muted-foreground"}`}>
                  {a.feita_em
                    ? `feito em ${dataBR(a.feita_em)}${a.feita_por_nome ? ` · ${a.feita_por_nome}` : ""}`
                    : `até ${dataBR(a.prazo)}`}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{titulo}</p>
      {children}
    </div>
  );
}

/** Um 1:1 registrado. `acoes` no topo à direita (menu da gestão); `rodape` embaixo. */
export function CartaoFeedback({ f, destaque, onMarcar, marcando, acoes, rodape }: {
  f: Feedback1a1; destaque?: boolean;
  onMarcar?: (id: string, feita: boolean) => void; marcando?: boolean;
  acoes?: ReactNode; rodape?: ReactNode;
}) {
  return (
    <article id={`fb-${f.id}`}
      className={`rounded-lg border p-4 space-y-3 ${destaque ? "ring-2 ring-primary/50" : ""}`}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">1:1 de {dataBR(f.data)}</p>
          <p className="text-xs text-muted-foreground">
            {f.criado_por_nome ?? "Gestão"}
            {f.proximo_em ? ` · próximo em ${dataBR(f.proximo_em)}` : ""}
            {f.editado_em ? " · editado" : ""}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {f.ciente_em
            ? <CarboBadge variant="completed">Ciente {dataBR(f.ciente_em).slice(0, 5)}</CarboBadge>
            : <CarboBadge variant="warning">Aguardando ciência</CarboBadge>}
          {acoes}
        </div>
      </header>
      {f.pontos_fortes && <Bloco titulo="O que foi bem"><p className="whitespace-pre-wrap text-sm">{f.pontos_fortes}</p></Bloco>}
      {f.a_melhorar && <Bloco titulo="O que melhorar"><p className="whitespace-pre-wrap text-sm">{f.a_melhorar}</p></Bloco>}
      {f.acoes.length > 0 && (
        <Bloco titulo="Combinados"><ListaCombinados acoes={f.acoes} onMarcar={onMarcar} desabilitado={marcando} /></Bloco>
      )}
      {f.nota_privada && (
        <div className="rounded-md border border-dashed bg-muted/30 p-2">
          <p className="text-xs font-medium text-muted-foreground">Nota privada</p>
          <p className="whitespace-pre-wrap text-sm">{f.nota_privada}</p>
        </div>
      )}
      {f.comentario_atendente && (
        <Bloco titulo="Comentário do atendente"><p className="whitespace-pre-wrap text-sm">{f.comentario_atendente}</p></Bloco>
      )}
      {rodape}
    </article>
  );
}
