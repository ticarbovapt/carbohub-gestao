// O bloco "Público" do Novo disparo (Admin → E-commerce → Disparos).
//
// Só desenho: o que a pessoa preenche mora em `CamposPublico`, quem transforma
// isso no que vai ao banco é `paramsDoPublico` (`lib/disparos.ts`), e quem
// decide o público é o banco (`carbo_campanha_publico_marcado`). A contagem que
// aparece aqui é a MESMA lista que o "Salvar rascunho" grava.
import { Loader2 } from "lucide-react";
import { ErroDeLeitura, numero as fmtNumero } from "@carbo/shell";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import {
  FILTROS_REF, MODOS_COMPRA, PUBLICOS, REF_MODELO, REF_QUALQUER, temCarrinhos, temClientes,
  type CamposPublico, type ModoCompra, type Publico, type RefQuem,
} from "@/lib/disparos";
import type { DisparoLinha, Previa } from "@/hooks/useDisparos";

const SEM_FILTRO = "nenhum";

const diaMes = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" })
  : "");

/** Uma linha do bloco: o nome do recorte à esquerda, os controles à direita. */
function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-1.5 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:items-start">
      <span className="text-sm font-medium text-muted-foreground sm:pt-2">{rotulo}</span>
      <div className="min-w-0 space-y-2">{children}</div>
    </div>
  );
}

/** Escolha única em botões lado a lado. */
function Escolha<T extends string>({ nome, valor, opcoes, onMudar }: {
  nome: string; valor: T | ""; opcoes: { id: T; rotulo: string }[]; onMudar: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={nome} className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border bg-muted/40 p-1">
      {opcoes.map((o) => {
        const ativo = o.id === valor;
        return (
          <button
            key={o.id} type="button" role="radio" aria-checked={ativo} onClick={() => onMudar(o.id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              ativo ? "bg-primary/15 text-primary ring-1 ring-inset ring-primary/40" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.rotulo}
          </button>
        );
      })}
    </div>
  );
}

/** Um número de dias dentro de uma frase ("nos últimos [ ] dias"). */
function Dias({ id, nome, valor, vazio, onMudar }: { id: string; nome: string; valor: string; vazio: string; onMudar: (v: string) => void }) {
  return (
    <Input
      id={id} aria-label={nome} inputMode="numeric" placeholder={vazio} value={valor}
      onChange={(e) => onMudar(e.target.value.replace(/\D/g, "").slice(0, 4))}
      className="h-9 w-20 text-center tabular-nums"
    />
  );
}

const frase = "text-sm text-muted-foreground";

/** Uma frase com campos no meio; cada pedaço (`Junto`) quebra de linha inteiro. */
function Frase({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2">{children}</div>;
}
function Junto({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-2 whitespace-nowrap">{children}</span>;
}

export function PublicoDoDisparo({ publico, campos, onPublico, onCampos, modelo, disparos, previa, limite, aviso }: {
  publico: Publico | "";
  campos: CamposPublico;
  onPublico: (p: Publico) => void;
  onCampos: (troca: Partial<CamposPublico>) => void;
  /** O modelo escolhido no disparo (para "disparos com este modelo"). */
  modelo: string | null;
  /** Os disparos que já enviaram alguma mensagem. */
  disparos: DisparoLinha[];
  previa: { data?: Previa; error: unknown; isFetching: boolean; refetch: () => void };
  /** O limite diário do número na Meta, quando conhecido. */
  limite: number | null;
  /** O que falta preencher neste bloco; com isso não há contagem. */
  aviso: string | null;
}) {
  const p = previa.data;
  const deFora = p ? [
    p.nao_contatar ? `${fmtNumero(p.nao_contatar)} em "não contatar"` : null,
    p.recebeu_recente ? `${fmtNumero(p.recebeu_recente)} já receberam disparo` : null,
    p.fora_do_filtro ? `${fmtNumero(p.fora_do_filtro)} pelo filtro de disparo anterior` : null,
  ].filter(Boolean) : [];

  return (
    <div>
      <div className="divide-y">
        <Linha rotulo="Quem recebe">
          <Escolha nome="Quem recebe" valor={publico} opcoes={PUBLICOS} onMudar={onPublico} />
        </Linha>

        {temClientes(publico) && (
          <Linha rotulo="Última compra">
            <Escolha<ModoCompra> nome="Última compra" valor={campos.compra} opcoes={MODOS_COMPRA} onMudar={(compra) => onCampos({ compra })} />
            {campos.compra === "periodo" && (
              <Frase>
                <Junto>
                  <span className={frase}>de</span>
                  <DatePickerInput value={campos.comprouDe} onChange={(comprouDe) => onCampos({ comprouDe })} placeholder="início" disableFuture />
                </Junto>
                <Junto>
                  <span className={frase}>até</span>
                  <DatePickerInput value={campos.comprouAte} onChange={(comprouAte) => onCampos({ comprouAte })} placeholder="fim" disableFuture />
                </Junto>
              </Frase>
            )}
            {campos.compra === "sem_comprar" && (
              <Frase>
                <Junto>
                  <Dias id="pub-sem" nome="Dias sem comprar" valor={campos.semComprar} vazio="30" onMudar={(semComprar) => onCampos({ semComprar })} />
                  <span className={frase}>dias</span>
                </Junto>
              </Frase>
            )}
          </Linha>
        )}

        {temCarrinhos(publico) && (
          <Linha rotulo="Carrinhos">
            <Frase>
              <span className={frase}>abandonados nos últimos</span>
              <Junto>
                <Dias id="pub-carr" nome="Carrinhos dos últimos dias" valor={campos.carrinhoDias} vazio="todos" onMudar={(carrinhoDias) => onCampos({ carrinhoDias })} />
                <span className={frase}>dias</span>
              </Junto>
            </Frase>
          </Linha>
        )}

        {publico && (
          <Linha rotulo="Disparo anterior">
            <div className="grid gap-2 sm:grid-cols-2">
            <Select
              value={campos.refQuem || SEM_FILTRO}
              onValueChange={(v) => onCampos({ refQuem: v === SEM_FILTRO ? "" : (v as RefQuem) })}
            >
              <SelectTrigger aria-label="Filtro por disparo anterior" className="h-9 min-w-0"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_FILTRO}>Não filtrar</SelectItem>
                {FILTROS_REF.map((f) => <SelectItem key={f.id} value={f.id}>{f.rotulo}</SelectItem>)}
              </SelectContent>
            </Select>
            {campos.refQuem && (
                <Select value={campos.refAlvo} onValueChange={(refAlvo) => onCampos({ refAlvo })}>
                  <SelectTrigger aria-label="Qual disparo" className="h-9 min-w-0"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={REF_MODELO}>{modelo ? `Disparos com o modelo ${modelo}` : "Disparos com este modelo"}</SelectItem>
                    <SelectItem value={REF_QUALQUER}>Qualquer disparo</SelectItem>
                    {disparos.map((d) => (
                      <SelectItem key={d.id} value={d.id}>{d.nome}{d.iniciado_em ? ` · ${diaMes(d.iniciado_em)}` : ""}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
            )}
            </div>
            {campos.refQuem && (
              <Frase>
                <span className={frase}>enviado nos últimos</span>
                <Junto>
                  <Dias id="pub-ref-dias" nome="Disparo anterior nos últimos dias" valor={campos.refDias} vazio="todos" onMudar={(refDias) => onCampos({ refDias })} />
                  <span className={frase}>dias</span>
                </Junto>
              </Frase>
            )}
          </Linha>
        )}

        {publico && (
          <Linha rotulo="Não repetir">
            <Frase>
              <span className={frase}>tirar quem recebeu qualquer disparo nos últimos</span>
              <Junto>
                <Dias id="pub-pular" nome="Tirar quem recebeu disparo nos últimos dias" valor={campos.pular} vazio="—" onMudar={(pular) => onCampos({ pular })} />
                <span className={frase}>dias</span>
              </Junto>
            </Frase>
          </Linha>
        )}
      </div>

      {publico && (
        <div className="mt-1 rounded-lg bg-muted/40 p-4" data-publico-resultado>
          {aviso ? <p className="text-sm text-amber-600 dark:text-amber-400">{aviso}</p>
            : previa.error ? <ErroDeLeitura erro={previa.error} tentar={() => previa.refetch()} o="o público" />
            : !p ? <Skeleton className="h-16 w-full" /> : (
              <>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-3xl font-semibold tabular-nums">{fmtNumero(p.total)}</span>
                  <span className="text-sm text-muted-foreground">{p.total === 1 ? "pessoa recebe" : "pessoas recebem"}</span>
                  {previa.isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                  {publico === "todos" && (
                    <span className="text-sm tabular-nums text-muted-foreground sm:ml-auto">
                      {fmtNumero(p.clientes)} clientes · {fmtNumero(p.carrinhos)} carrinhos
                    </span>
                  )}
                </div>
                {deFora.length > 0 && <p className="mt-1.5 text-xs text-muted-foreground">De fora: {deFora.join(" · ")}</p>}
                {limite != null && p.total > limite && (
                  <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                    Passa do limite diário deste número na Meta ({fmtNumero(limite)}).
                  </p>
                )}
                {p.amostra.length > 0 && (
                  <ul className="mt-3 grid gap-x-6 gap-y-1 border-t pt-3 text-xs text-muted-foreground sm:grid-cols-2">
                    {p.amostra.map((a) => (
                      <li key={a.telefone} className="flex justify-between gap-3">
                        <span className="truncate">{a.nome ?? "Sem nome"}</span>
                        <span className="shrink-0 tabular-nums">{a.telefone}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
        </div>
      )}
    </div>
  );
}
